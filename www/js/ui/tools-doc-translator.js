import { CHUNKS_PER_PAGE, MAX_GLOSSARY_ITEMS, TARGET_LANGUAGES, getTargetLanguageLabel, normalizeGlossaryArray, glossaryToLines, parseGlossaryLines, mergeGlossaryEntries, sleepAbortable, resolveModelAttemptOrder, buildBookTranslationSystemPrompt, buildChunkPromptPayload, stripOuterFences, parseTranslatedChunkResponse } from '../ai/doc-translator-engine.js';
import { ensureDocTranslatorStyles } from './tools-doc-translator-styles.js';
import { createDocTranslatorViews } from './tools-doc-translator-views.js';
export { ensureDocTranslatorStyles };
/**
 * Interface e Orquestrador do Tradutor de PDF e EPUB por IA (Fase 17D — atualizado).
 * - Etapas Preparar, Traduzir e Remontar controladas exclusivamente pela 2ª caixa da barra superior.
 * - Seletor de arquivos com atalhos de pasta funcionais e destaque visual da pasta ativa.
 * - Tradução sequencial via `callGeminiGenerateContent` com suporte Dual-Instance (Pro + Free),
 *   memória contínua de contexto, glossário consistente, proteção de termos antigos/Strong
 *   e salvamento atômico bloco a bloco para pausa e retomada.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { eventBus, EVENTS } from '../core/events.js';
import { appLogger } from '../core/logger.js';
import { renderUiIcon } from './ui-icons.js';
import { startBackgroundTask } from '../ai/ai-background-controller.js';
import { callGeminiGenerateContent } from '../ai/gemini-client.js';
import {
  FREE_TIER_MODELS,
  getGeminiConfig,
  hasGeminiApiKey,
  getDualInstanceStatusSnapshot,
  getBackgroundPacingDelayMs
} from '../ai/gemini-config.js';
import {
  SOURCE_LANGUAGES,
  getSourceLanguageLabel,
  protectAncientTerms,
  restoreAncientTerms
} from '../ai/gemini-screen-translator.js';

const ANDROID_DOWNLOAD_DIR = '/storage/emulated/0/Download';
const ANDROID_DOCUMENTS_DIR = '/storage/emulated/0/Documents';
const DEFAULT_INBOX_DIR = '/storage/emulated/0/EstudoBiblico/Download';
const DEFAULT_LIBRARY_DIR = '/storage/emulated/0/EstudoBiblico/Modulos/Biblioteca';
const DEFAULT_EXPORTS_DIR = '/storage/emulated/0/EstudoBiblico/Exportacoes';
const PICKER_SHORTCUTS = Object.freeze([
  { label: 'Download', path: ANDROID_DOWNLOAD_DIR },
  { label: 'Documentos', path: ANDROID_DOCUMENTS_DIR },
  { label: 'Inbox', path: DEFAULT_INBOX_DIR },
  { label: 'Biblioteca', path: DEFAULT_LIBRARY_DIR },
  { label: 'Exportações', path: DEFAULT_EXPORTS_DIR },
  { label: 'Interno', path: '/storage/emulated/0' }
]);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizePathSimple(p) {
  const s = String(p || '').trim().replace(/\\+/g, '/');
  if (!s) return '';
  return s.length > 1 ? s.replace(/\/+$/, '') : s;
}

function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(n / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

function formatDateBr(ts) {
  const n = Number(ts) || 0;
  if (n <= 0) return '—';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(n));
  } catch (err) {
    return new Date(n).toLocaleDateString();
  }
}

function parentDirOf(filePath) {
  const s = String(filePath || '').trim().replace(/[\\/]+$/, '');
  const idx = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return idx > 0 ? s.slice(0, idx) : ANDROID_DOWNLOAD_DIR;
}

function shortFileName(filePath) {
  const s = String(filePath || '').trim();
  if (!s) return '';
  const parts = s.split(/[\\/]/);
  return parts[parts.length - 1] || s;
}

function getExtLower(name) {
  const s = String(name || '').trim();
  const dot = s.lastIndexOf('.');
  if (dot <= 0 || dot >= s.length - 1) return '';
  return s.slice(dot + 1).toLowerCase();
}

export function createToolsDocTranslator({
  hostEl,
  initialFilePath = '',
  onToast = null,
  onTopbarStateChange = null,
  onSwitchTab = null
} = {}) {
  ensureDocTranslatorStyles();

  const notify = (msg) => {
    if (!msg) return;
    if (typeof onToast === 'function') onToast(msg);
    else eventBus.emit(EVENTS.TOAST, msg);
  };

  const emitTopbarChange = () => {
    if (typeof onTopbarStateChange === 'function') {
      onTopbarStateChange();
    }
  };

  let activeStep = 'setup'; // setup | translate | export
  let jobsList = [];
  let loadingJobs = false;
  let activeJob = null;

  let selectedPath = String(initialFilePath || '').trim();
  let sourceLang = 'auto';
  let customLang = '';
  let targetLang = 'pt-BR';
  let maxChunkChars = 3600;
  let pdfStartPage = 1;
  let pdfEndPage = 0;
  let creatingJob = false;

  let preferredModel = 'auto';
  let running = false;
  let abortController = null;
  let bgTask = null;
  let activeChunkIndex = -1;
  let liveStatusText = '';
  let lastUsedModel = '';
  let lastUsedInstance = '';
  let lastFailoverNote = '';
  let inspectedChunkIndex = -1;
  let chunkPage = 1;

  let showContextEditor = false;
  let contextDraftText = '';
  let glossaryDraftText = '';
  let savingContext = false;

  let exportFormat = 'epub';
  let exportDirPreset = 'exports';
  let exportPdfSize = '14x21';
  let exportPdfPaper = 'scanned';
  let exporting = false;
  let lastExportResult = null;

  let pickerOpen = false;
  let pickerPath = ANDROID_DOWNLOAD_DIR;
  let pickerParent = '';
  let pickerEntries = [];
  let pickerLoading = false;
  let pickerSeq = 0;

  let armedDeleteJobId = '';
  let armedDeleteTimer = null;
  let destroyed = false;

  // Host das vistas extraídas do Tradutor (lote A25f): getters/setters
  // sobre as mesmas variáveis e ajudantes por referência.
  const translatorHost = {
    get activeStep() { return activeStep; }, set activeStep(v) { activeStep = v; },
    get jobsList() { return jobsList; }, set jobsList(v) { jobsList = v; },
    get loadingJobs() { return loadingJobs; }, set loadingJobs(v) { loadingJobs = v; },
    get activeJob() { return activeJob; }, set activeJob(v) { activeJob = v; },
    get selectedPath() { return selectedPath; }, set selectedPath(v) { selectedPath = v; },
    get sourceLang() { return sourceLang; }, set sourceLang(v) { sourceLang = v; },
    get customLang() { return customLang; }, set customLang(v) { customLang = v; },
    get targetLang() { return targetLang; }, set targetLang(v) { targetLang = v; },
    get maxChunkChars() { return maxChunkChars; }, set maxChunkChars(v) { maxChunkChars = v; },
    get pdfStartPage() { return pdfStartPage; }, set pdfStartPage(v) { pdfStartPage = v; },
    get pdfEndPage() { return pdfEndPage; }, set pdfEndPage(v) { pdfEndPage = v; },
    get creatingJob() { return creatingJob; }, set creatingJob(v) { creatingJob = v; },
    get preferredModel() { return preferredModel; }, set preferredModel(v) { preferredModel = v; },
    get running() { return running; }, set running(v) { running = v; },
    get abortController() { return abortController; }, set abortController(v) { abortController = v; },
    get bgTask() { return bgTask; }, set bgTask(v) { bgTask = v; },
    get activeChunkIndex() { return activeChunkIndex; }, set activeChunkIndex(v) { activeChunkIndex = v; },
    get liveStatusText() { return liveStatusText; }, set liveStatusText(v) { liveStatusText = v; },
    get lastUsedModel() { return lastUsedModel; }, set lastUsedModel(v) { lastUsedModel = v; },
    get lastUsedInstance() { return lastUsedInstance; }, set lastUsedInstance(v) { lastUsedInstance = v; },
    get lastFailoverNote() { return lastFailoverNote; }, set lastFailoverNote(v) { lastFailoverNote = v; },
    get inspectedChunkIndex() { return inspectedChunkIndex; }, set inspectedChunkIndex(v) { inspectedChunkIndex = v; },
    get chunkPage() { return chunkPage; }, set chunkPage(v) { chunkPage = v; },
    get showContextEditor() { return showContextEditor; }, set showContextEditor(v) { showContextEditor = v; },
    get contextDraftText() { return contextDraftText; }, set contextDraftText(v) { contextDraftText = v; },
    get glossaryDraftText() { return glossaryDraftText; }, set glossaryDraftText(v) { glossaryDraftText = v; },
    get savingContext() { return savingContext; }, set savingContext(v) { savingContext = v; },
    get exportFormat() { return exportFormat; }, set exportFormat(v) { exportFormat = v; },
    get exportDirPreset() { return exportDirPreset; }, set exportDirPreset(v) { exportDirPreset = v; },
    get exportPdfSize() { return exportPdfSize; }, set exportPdfSize(v) { exportPdfSize = v; },
    get exportPdfPaper() { return exportPdfPaper; }, set exportPdfPaper(v) { exportPdfPaper = v; },
    get exporting() { return exporting; }, set exporting(v) { exporting = v; },
    get lastExportResult() { return lastExportResult; }, set lastExportResult(v) { lastExportResult = v; },
    get pickerOpen() { return pickerOpen; }, set pickerOpen(v) { pickerOpen = v; },
    get pickerPath() { return pickerPath; }, set pickerPath(v) { pickerPath = v; },
    get pickerParent() { return pickerParent; }, set pickerParent(v) { pickerParent = v; },
    get pickerEntries() { return pickerEntries; }, set pickerEntries(v) { pickerEntries = v; },
    get pickerLoading() { return pickerLoading; }, set pickerLoading(v) { pickerLoading = v; },
    get pickerSeq() { return pickerSeq; }, set pickerSeq(v) { pickerSeq = v; },
    get armedDeleteJobId() { return armedDeleteJobId; }, set armedDeleteJobId(v) { armedDeleteJobId = v; },
    get armedDeleteTimer() { return armedDeleteTimer; }, set armedDeleteTimer(v) { armedDeleteTimer = v; },
    get destroyed() { return destroyed; }, set destroyed(v) { destroyed = v; },
    get s() { return s; },
    get n() { return n; },
    get idx() { return idx; },
    get parts() { return parts; },
    get dot() { return dot; },
    get notify() { return notify; },
    get emitTopbarChange() { return emitTopbarChange; },
    get hostEl() { return hostEl; },
    get initialFilePath() { return initialFilePath; },
    get onToast() { return onToast; },
    get onTopbarStateChange() { return onTopbarStateChange; },
    get onSwitchTab() { return onSwitchTab; },
    syncDraftsFromActiveJob,
    recomputeActiveJobStats,
    refreshJobsList,
    loadJobById,
    deleteJobById,
    createNewJobFromSelectedFile,
    getPreviousTailText,
    callAiForChunk,
    translateSingleChunkAt,
    startTranslationLoop,
    pauseTranslationLoop,
    saveContextAndGlossaryEdits,
    saveMetadataEdits,
    runExportBook,
    loadPickerFolder,
    resetErrorChunks,
    render,
    onHostClick,
    onHostInput,
    onHostChange,
    get ANDROID_DOWNLOAD_DIR() { return ANDROID_DOWNLOAD_DIR; },
    get ANDROID_DOCUMENTS_DIR() { return ANDROID_DOCUMENTS_DIR; },
    get DEFAULT_INBOX_DIR() { return DEFAULT_INBOX_DIR; },
    get DEFAULT_LIBRARY_DIR() { return DEFAULT_LIBRARY_DIR; },
    get DEFAULT_EXPORTS_DIR() { return DEFAULT_EXPORTS_DIR; },
    get PICKER_SHORTCUTS() { return PICKER_SHORTCUTS; },
    get escapeHtml() { return escapeHtml; },
    get normalizePathSimple() { return normalizePathSimple; },
    get formatBytes() { return formatBytes; },
    get formatDateBr() { return formatDateBr; },
    get parentDirOf() { return parentDirOf; },
    get shortFileName() { return shortFileName; },
    get getExtLower() { return getExtLower; },
    get createToolsDocTranslator() { return createToolsDocTranslator; },
    renderAiStatusBannerHtml: (...args) => renderAiStatusBannerHtml(...args),
    renderSetupStepHtml: (...args) => renderSetupStepHtml(...args),
    renderInspectedChunkHtml: (...args) => renderInspectedChunkHtml(...args),
    renderTranslateStepHtml: (...args) => renderTranslateStepHtml(...args),
    renderExportStepHtml: (...args) => renderExportStepHtml(...args),
    renderPickerHtml: (...args) => renderPickerHtml(...args),
  };
  const docTranslatorViews = createDocTranslatorViews(translatorHost);
  const { renderAiStatusBannerHtml, renderSetupStepHtml, renderInspectedChunkHtml, renderTranslateStepHtml, renderExportStepHtml, renderPickerHtml } = docTranslatorViews;

  function syncDraftsFromActiveJob() {
    if (!activeJob) {
      contextDraftText = '';
      glossaryDraftText = '';
      return;
    }
    contextDraftText = String(activeJob.contextSummary || '');
    glossaryDraftText = glossaryToLines(activeJob.glossary);
  }

  function recomputeActiveJobStats() {
    if (!activeJob) return;
    const chunks = Array.isArray(activeJob.chunks) ? activeJob.chunks : [];
    activeJob.totalChunks = chunks.length;
    activeJob.completedChunks = chunks.filter((c) => c && c.status === 'done').length;
    activeJob.errorChunks = chunks.filter((c) => c && c.status === 'error').length;
    emitTopbarChange();
  }

  async function refreshJobsList() {
    loadingJobs = true;
    render();
    try {
      const res = await nativeBridge.dtListJobs();
      if (destroyed) return;
      jobsList = Array.isArray(res && res.jobs) ? res.jobs : [];
    } catch (err) {
      if (destroyed) return;
      jobsList = [];
    } finally {
      loadingJobs = false;
      if (!destroyed) render();
    }
  }

  async function loadJobById(jobId, goToTranslateStep = true) {
    if (!jobId || running) return;
    try {
      const res = await nativeBridge.dtLoadJob(jobId);
      if (destroyed) return;
      if (res && res.ok && res.job) {
        activeJob = res.job;
        recomputeActiveJobStats();
        syncDraftsFromActiveJob();
        inspectedChunkIndex = -1;
        chunkPage = 1;
        lastExportResult = null;
        if (goToTranslateStep) activeStep = 'translate';
        emitTopbarChange();
        notify(`Trabalho "${activeJob.translatedTitle || activeJob.title}" carregado (${activeJob.completedChunks}/${activeJob.totalChunks} blocos).`);
        render();
      }
    } catch (err) {
      notify((err && err.message) || 'Erro ao abrir trabalho salvo.');
    }
  }

  async function deleteJobById(jobId) {
    if (!jobId || running) return;
    if (armedDeleteJobId !== jobId) {
      armedDeleteJobId = jobId;
      if (armedDeleteTimer) window.clearTimeout(armedDeleteTimer);
      armedDeleteTimer = window.setTimeout(() => {
        armedDeleteJobId = '';
        armedDeleteTimer = null;
        if (!destroyed) render();
      }, 4500);
      render();
      notify('Toque novamente em "Confirmar?" para apagar este trabalho.');
      return;
    }

    armedDeleteJobId = '';
    try {
      await nativeBridge.dtDeleteJob(jobId);
      if (destroyed) return;
      if (activeJob && activeJob.id === jobId) {
        activeJob = null;
        syncDraftsFromActiveJob();
        emitTopbarChange();
      }
      notify('Trabalho de tradução excluído.');
      await refreshJobsList();
    } catch (err) {
      notify((err && err.message) || 'Erro ao excluir trabalho.');
    }
  }

  async function createNewJobFromSelectedFile() {
    if (!selectedPath || creatingJob || running) return;
    creatingJob = true;
    render();
    try {
      const res = await nativeBridge.dtCreateJob(selectedPath, {
        sourceLang,
        customLang: customLang.trim(),
        targetLang,
        maxChunkChars: Number(maxChunkChars) || 3600,
        startPage: Math.max(1, Number(pdfStartPage) || 1),
        endPage: Math.max(0, Number(pdfEndPage) || 0)
      });
      if (destroyed) return;
      if (res && res.ok && res.job) {
        activeJob = res.job;
        recomputeActiveJobStats();
        syncDraftsFromActiveJob();
        inspectedChunkIndex = -1;
        chunkPage = 1;
        lastExportResult = null;
        activeStep = 'translate';
        emitTopbarChange();
        notify(`Livro dividido em ${activeJob.totalChunks} ${Number(activeJob.totalChunks)===1?'bloco':'blocos'} e salvo para tradução retomável.`);
        refreshJobsList();
      }
    } catch (err) {
      notify((err && err.message) || 'Não foi possível preparar o documento para tradução.');
    } finally {
      creatingJob = false;
      if (!destroyed) render();
    }
  }

  function getPreviousTailText(chunks, currentIndex) {
    for (let i = currentIndex - 1; i >= 0; i--) {
      const prev = chunks[i];
      if (!prev || prev.status !== 'done') continue;
      const tr = Array.isArray(prev.translatedParagraphs) ? prev.translatedParagraphs : [];
      const nonEmpty = tr.filter((s) => typeof s === 'string' && s.trim().length > 0);
      if (nonEmpty.length) {
        return nonEmpty.slice(-2).join('\n').slice(-480);
      }
    }
    return '';
  }

  async function callAiForChunk(job, chunk, signal) {
    const chunks = Array.isArray(job.chunks) ? job.chunks : [];
    const prevTail = getPreviousTailText(chunks, chunk.index);
    const needBookTitle = !String(job.translatedTitle || '').trim() && chunk.index === 0;
    const sysPrompt = buildBookTranslationSystemPrompt(job);
    const { promptText, protectedParas } = buildChunkPromptPayload(job, chunk, prevTail, needBookTitle);
    const modelOrder = resolveModelAttemptOrder(preferredModel);

    let lastErr = null;
    let retriedLastModel = false;
    for (let mIdx = 0; mIdx < modelOrder.length; mIdx++) {
      const modelId = modelOrder[mIdx];
      const thinkingLevel = modelId === 'gemini-3.5-flash-lite' ? 'MINIMAL' : 'LOW';
      try {
        const res = await callGeminiGenerateContent({
          modelId,
          systemInstruction: sysPrompt,
          contents: [{ role: 'user', parts: [{ text: promptText }] }],
          thinkingLevel,
          maxOutputTokens: 16384,
          taskKind: 'background',
          signal
        });

        const parsed = parseTranslatedChunkResponse(res.text, protectedParas.length);
        const minExpected = Math.max(1, Math.ceil(protectedParas.length * 0.6));
        if (parsed.hitCount < minExpected && mIdx < modelOrder.length - 1) {
          appLogger.warn(
            'DOC_TR',
            `Bloco #${chunk.index + 1} devolveu formato incompleto (${parsed.hitCount}/${protectedParas.length}) em ${modelId}; tentando próximo modelo.`,
            String(res.text || '').slice(0, 320)
          );
          continue;
        }
        if (parsed.hitCount === 0) {
          throw new Error('A IA respondeu fora do formato esperado para este bloco.');
        }

        const restoredParas = protectedParas.map((it, idx) => {
          const rawTr = parsed.paragraphs[idx];
          if (rawTr && rawTr.trim()) {
            return restoreAncientTerms(rawTr.trim(), it.tokens);
          }
          const orig = Array.isArray(chunk.paragraphs) && chunk.paragraphs[idx]
            ? String(chunk.paragraphs[idx].text || '')
            : '';
          return orig;
        });

        return {
          modelId: res.modelId || modelId,
          instance: res.instance || 'free',
          usedFailover: Boolean(res.usedFailover),
          failoverReason: res.failoverReason || '',
          bookTitle: parsed.bookTitle,
          chapterTitle: parsed.chapterTitle,
          contextSummary: parsed.contextSummary,
          glossaryPairs: parsed.glossaryPairs,
          translatedParagraphs: restoredParas
        };
      } catch (err) {
        lastErr = err;
        if (err && (err.code === 'ABORTED' || err.name === 'AbortError')) {
          throw err;
        }
        if (err && (err.status === 429 || err.status === 503)) {
          const waitSec = Math.max(5, Math.min(45, Number(err.retryAfterSec) || 12));
          if (mIdx < modelOrder.length - 1) {
            liveStatusText = `Modelo ${modelId} ocupado (${err.status}). Alternando para ${modelOrder[mIdx + 1]}...`;
            render();
            await sleepAbortable(2500, signal);
            continue;
          }
          liveStatusText = `Cota temporária atingida. Aguardando ${waitSec}s antes de retentar...`;
          render();
          await sleepAbortable(waitSec * 1000, signal);
          // Lote A14b: depois de esperar o backoff, tentar de verdade
          // 1 nova chamada no último modelo (antes dormia e desistia,
          // jogando fora o tempo esperado).
          if (!retriedLastModel) {
            retriedLastModel = true;
            mIdx -= 1;
            continue;
          }
        } else {
          throw err;
        }
      }
    }

    throw lastErr || new Error('Não foi possível traduzir este bloco com os modelos disponíveis.');
  }

  async function translateSingleChunkAt(chunkIdx) {
    if (!activeJob) return false;
    const chunks = Array.isArray(activeJob.chunks) ? activeJob.chunks : [];
    const chunk = chunks[chunkIdx];
    if (!chunk) return false;

    activeChunkIndex = chunkIdx;
    liveStatusText = `Traduzindo bloco ${chunkIdx + 1} de ${chunks.length} (${chunk.chapterTitle || 'Capítulo'})...`;
    render();

    try {
      const result = await callAiForChunk(activeJob, chunk, abortController.signal);
      if (destroyed) return false;

      lastUsedModel = result.modelId;
      lastUsedInstance = result.instance;
      if (result.usedFailover && result.failoverReason) {
        lastFailoverNote = result.failoverReason;
      }

      chunk.status = 'done';
      chunk.error = '';
      chunk.modelId = result.modelId;
      chunk.translatedParagraphs = result.translatedParagraphs;
      if (result.chapterTitle) {
        chunk.translatedChapterTitle = result.chapterTitle;
      }
      chunk.updatedAt = Date.now();

      const savePayload = {
        status: 'done',
        translatedParagraphs: result.translatedParagraphs,
        translatedChapterTitle: chunk.translatedChapterTitle || '',
        error: '',
        modelId: result.modelId
      };

      if (result.bookTitle && !String(activeJob.translatedTitle || '').trim()) {
        activeJob.translatedTitle = result.bookTitle;
        savePayload.translatedTitle = result.bookTitle;
      }
      if (result.contextSummary) {
        activeJob.contextSummary = result.contextSummary.slice(0, 1200);
        savePayload.contextSummary = activeJob.contextSummary;
      }
      if (result.glossaryPairs && result.glossaryPairs.length) {
        activeJob.glossary = mergeGlossaryEntries(activeJob.glossary, result.glossaryPairs);
        savePayload.glossary = activeJob.glossary;
      }

      await nativeBridge.dtSaveChunk(activeJob.id, chunkIdx, savePayload);
      recomputeActiveJobStats();
      syncDraftsFromActiveJob();
      return true;
    } catch (err) {
      if (err && (err.code === 'ABORTED' || err.name === 'AbortError')) {
        throw err;
      }
      const errMsg = (err && err.message) || 'Erro na chamada à IA.';
      chunk.status = 'error';
      chunk.error = errMsg;
      chunk.updatedAt = Date.now();
      await nativeBridge.dtSaveChunk(activeJob.id, chunkIdx, {
        status: 'error',
        error: errMsg
      }).catch(() => {});
      recomputeActiveJobStats();

      if (err && (err.code === 'NO_API_KEY' || err.code === 'PRO_BUDGET_REACHED' || err.code === 'NETWORK_ERROR' || err.status === 400 || err.status === 403)) {
        throw err;
      }
      return false;
    }
  }

  async function startTranslationLoop({ onlyIndex = -1 } = {}) {
    if (!activeJob || running) return;
    if (!hasGeminiApiKey()) {
      notify('Configure uma chave da API Gemini (Pro ou Free) em Configurações → Assistente IA antes de traduzir.');
      return;
    }

    // Registra no controlador global: notificação/serviço nativo e
    // fixação da aba Ferramentas ficam com ele. Se outra tarefa já
    // estiver rodando, não inicia por cima nem derruba a outra.
    bgTask = startBackgroundTask({
      title: 'Tradutor de Documentos',
      kind: 'doc_translator',
      instance: lastUsedInstance === 'pro' ? 'pro' : 'free',
      total: Array.isArray(activeJob.chunks) ? activeJob.chunks.length : 0,
      detail: 'Traduzindo bloco a bloco, com salvamento a cada bloco.',
      canPause: true,
      onPause: () => {
        liveStatusText = 'Tradução pausada pela notificação. O bloco atual termina e o próximo aguarda.';
        if (!destroyed) render();
      },
      onResume: () => {
        liveStatusText = 'Tradução retomada.';
        if (!destroyed) render();
      },
      onStop: () => {
        if (abortController) abortController.abort();
      }
    });
    if (bgTask.blocked) {
      liveStatusText = `Não iniciou: já há uma tarefa em segundo plano ("${bgTask.blockedByTitle}"). ` +
        'Pause ou pare essa tarefa antes de traduzir.';
      bgTask = null;
      notify(liveStatusText);
      render();
      return;
    }

    running = true;
    abortController = new AbortController();
    const loopSignal = abortController.signal;
    lastFailoverNote = '';
    emitTopbarChange();
    render();
    let bgOutcome = 'finish';
    let bgOutcomeMsg = 'Tradução encerrada. Todo progresso anterior foi salvo.';

    try {
      const chunks = Array.isArray(activeJob.chunks) ? activeJob.chunks : [];
      const queue = onlyIndex >= 0
        ? [onlyIndex]
        : chunks
            .map((c, idx) => ({ c, idx }))
            .filter(({ c }) => c && c.status !== 'done')
            .map(({ idx }) => idx);

      if (!queue.length) {
        notify('Todos os blocos deste livro já estão traduzidos!');
        return;
      }

      for (let q = 0; q < queue.length; q++) {
        if (destroyed || loopSignal.aborted) break;
        // Pausa pela notificação segura aqui, entre blocos.
        await bgTask.waitIfPaused(loopSignal);
        if (destroyed || loopSignal.aborted) break;
        const idx = queue[q];
        await translateSingleChunkAt(idx);
        bgTask.update({
          done: Number(activeJob.completedChunks) || 0,
          total: Number(activeJob.totalChunks) || queue.length,
          instance: lastUsedInstance === 'pro' ? 'pro' : 'free',
          modelId: lastUsedModel || '',
          currentItem: `Bloco ${idx + 1} de ${activeJob.totalChunks || queue.length}`,
          detail: liveStatusText
        });
        if (destroyed || loopSignal.aborted) break;

        if (q < queue.length - 1) {
          const delayMs = getBackgroundPacingDelayMs(lastUsedInstance || 'free');
          liveStatusText = `Bloco ${idx + 1} salvo! Pausa segura de ${(delayMs / 1000).toFixed(1).replace('.', ',')}s antes do próximo...`;
          render();
          await bgTask.sleepWithControls(delayMs, {
            cooldownReason: `Ritmo seguro: aguardando ${(delayMs / 1000).toFixed(1).replace('.', ',')}s para não estourar o limite da API.`,
            externalSignal: loopSignal
          });
        }
      }

      if (!destroyed && !loopSignal.aborted) {
        recomputeActiveJobStats();
        if (activeJob.completedChunks >= activeJob.totalChunks) {
          bgOutcomeMsg = 'Tradução concluída. Selecione "Remontar" na etapa de exportação.';
          liveStatusText = 'Tradução concluída! Selecione "Remontar" na 2ª caixa da barra superior.';
          notify('Livro traduzido por completo! Escolha "Remontar" na 2ª caixa da barra superior.');
        } else {
          liveStatusText = `Ciclo finalizado (${activeJob.completedChunks}/${activeJob.totalChunks} blocos concluídos).`;
        }
      }
    } catch (err) {
      if (err && (err.code === 'ABORTED' || err.name === 'AbortError')) {
        bgOutcomeMsg = 'Tradução pausada com segurança. Todo progresso anterior foi salvo.';
        liveStatusText = 'Tradução pausada com segurança. Todo progresso anterior foi salvo.';
        notify('Tradução pausada. Você pode retomar quando quiser.');
      } else {
        const msg = (err && err.message) || 'Tradução interrompida por erro na IA.';
        bgOutcome = 'fail';
        bgOutcomeMsg = msg;
        liveStatusText = msg;
        notify(msg);
      }
    } finally {
      running = false;
      activeChunkIndex = -1;
      abortController = null;
      // Encerra só esta tarefa no controlador; a desfixação da aba
      // Ferramentas é dele, e só acontece se nenhuma outra tarefa
      // estiver usando a aba.
      if (bgTask && !bgTask.isStopped()) {
        if (bgOutcome === 'fail') bgTask.fail(bgOutcomeMsg);
        else bgTask.finish(bgOutcomeMsg);
      }
      bgTask = null;
      emitTopbarChange();
      if (!destroyed) {
        render();
        refreshJobsList();
      }
    }
  }

  function pauseTranslationLoop() {
    if (abortController) {
      abortController.abort();
    }
  }

  async function saveContextAndGlossaryEdits() {
    if (!activeJob || savingContext) return;
    savingContext = true;
    render();
    try {
      const nextGlossary = parseGlossaryLines(glossaryDraftText);
      const nextContext = String(contextDraftText || '').trim();
      activeJob.contextSummary = nextContext;
      activeJob.glossary = nextGlossary;
      await nativeBridge.dtSaveChunk(activeJob.id, -1, {
        contextSummary: nextContext,
        glossary: nextGlossary
      });
      glossaryDraftText = glossaryToLines(nextGlossary);
      notify(`Contexto e glossário salvos (${nextGlossary.length} ${Number(nextGlossary.length)===1?'termo':'termos'}).`);
    } catch (err) {
      notify((err && err.message) || 'Erro ao salvar contexto/glossário.');
    } finally {
      savingContext = false;
      if (!destroyed) render();
    }
  }

  async function saveMetadataEdits() {
    if (!activeJob) return;
    try {
      await nativeBridge.dtSaveChunk(activeJob.id, -1, {
        translatedTitle: String(activeJob.translatedTitle || '').trim(),
        author: String(activeJob.author || '').trim(),
        publisher: String(activeJob.publisher || '').trim()
      });
    } catch (err) {
      // ignora silenciosamente no auto-save
    }
  }

  async function runExportBook() {
    if (!activeJob || exporting || running) return;
    exporting = true;
    lastExportResult = null;
    render();
    try {
      await saveMetadataEdits();
      const res = await nativeBridge.dtExportJob(
        activeJob.id,
        exportFormat,
        exportDirPreset,
        {
          pageSize: exportPdfSize,
          paperStyle: exportPdfPaper,
          mirroredMargins: true,
          justifyText: true,
          dropCap: true,
          runningHeader: true,
          pageNumbers: true,
          includeCover: true,
          includeTitlePage: true,
          includeToc: true
        }
      );
      if (destroyed) return;
      if (res && res.ok) {
        lastExportResult = res;
        activeJob.lastOutputPath = res.outputPath || '';
        activeJob.lastOutputFormat = res.format || exportFormat;
        notify(`Arquivo traduzido remontado com sucesso: ${res.fileName}`);
        refreshJobsList();
      }
    } catch (err) {
      notify((err && err.message) || 'Falha ao remontar o livro traduzido.');
    } finally {
      exporting = false;
      if (!destroyed) render();
    }
  }

  async function loadPickerFolder(targetPath) {
    const seq = ++pickerSeq;
    const reqPath = normalizePathSimple(targetPath) || '/storage/emulated/0';
    pickerPath = reqPath;
    pickerLoading = true;
    render();
    try {
      const res = await nativeBridge.fmListDirectory({
        path: reqPath,
        showHidden: false,
        sortBy: 'name',
        sortDir: 'asc'
      });
      if (destroyed || seq !== pickerSeq) return;
      pickerPath = normalizePathSimple((res && res.currentPath) || reqPath);
      pickerParent = (res && res.parentPath) || '';
      const raw = Array.isArray(res && res.entries) ? res.entries : [];
      pickerEntries = raw.filter((e) => e && (e.isDirectory || e.isPdf || e.isEpub));
    } catch (err) {
      if (destroyed || seq !== pickerSeq) return;
      if (reqPath !== '/storage/emulated/0') {
        await loadPickerFolder('/storage/emulated/0');
        return;
      }
      pickerEntries = [];
    } finally {
      if (!destroyed && seq === pickerSeq) {
        pickerLoading = false;
        render();
      }
    }
  }

  async function resetErrorChunks() {
    if (!activeJob || running) return;
    const chunks = Array.isArray(activeJob.chunks) ? activeJob.chunks : [];
    let count = 0;
    for (const c of chunks) {
      if (c && c.status === 'error') {
        c.status = 'pending';
        c.error = '';
        count++;
      }
    }
    if (!count) {
      notify('Nenhum bloco com erro para reabrir.');
      return;
    }
    try {
      await nativeBridge.dtSaveChunk(activeJob.id, -1, { resetErrors: true });
      recomputeActiveJobStats();
      notify(`${count} ${Number(count)===1?'bloco':'blocos'} com erro reaberto(s) para nova tentativa.`);
      render();
    } catch (err) {
      notify((err && err.message) || 'Erro ao reabrir blocos com falha.');
    }
  }
  function render() {
    if (!hostEl || destroyed) return;
    const prevScroll = hostEl.querySelector('#tdt-scroll')?.scrollTop || 0;

    let stepBody = '';
    if (activeStep === 'setup') stepBody = renderSetupStepHtml();
    else if (activeStep === 'translate') stepBody = renderTranslateStepHtml();
    else stepBody = renderExportStepHtml();

    hostEl.innerHTML = `
      <div class="tdt-root">
        <div class="tdt-scroll" id="tdt-scroll">
          <div class="tdt-shell">
            ${stepBody}
          </div>
        </div>
        ${renderPickerHtml()}
      </div>
    `;

    const newScroll = hostEl.querySelector('#tdt-scroll');
    if (newScroll && prevScroll > 0) newScroll.scrollTop = prevScroll;
  }

  function onHostClick(ev) {
    if (destroyed) return;

    // Fecha o seletor SOMENTE se clicar exatamente no fundo escuro ou no botão "Fechar"
    if (ev.target && ev.target.id === 'tdt-picker-backdrop') {
      pickerOpen = false;
      render();
      return;
    }
    if (ev.target.closest('[data-tdt-picker-close]')) {
      pickerOpen = false;
      render();
      return;
    }

    const pickNav = ev.target.closest('[data-tdt-pick-nav]');
    if (pickNav) {
      const target = pickNav.getAttribute('data-tdt-pick-nav') || '';
      if (target) loadPickerFolder(target);
      return;
    }

    const pickFile = ev.target.closest('[data-tdt-pick-file]');
    if (pickFile) {
      const fPath = pickFile.getAttribute('data-tdt-pick-file') || '';
      pickerOpen = false;
      if (fPath) {
        selectedPath = fPath;
        pdfStartPage = 1;
        pdfEndPage = 0;
      }
      render();
      return;
    }

    if (ev.target.closest('#tdt-btn-pick')) {
      pickerOpen = true;
      loadPickerFolder(selectedPath ? parentDirOf(selectedPath) : pickerPath);
      return;
    }

    if (ev.target.closest('#tdt-btn-create-job')) {
      createNewJobFromSelectedFile();
      return;
    }

    if (ev.target.closest('#tdt-btn-reload-jobs')) {
      refreshJobsList();
      return;
    }

    const delJobBtn = ev.target.closest('[data-tdt-del-job]');
    if (delJobBtn) {
      ev.stopPropagation();
      deleteJobById(delJobBtn.getAttribute('data-tdt-del-job') || '');
      return;
    }

    const loadJobEl = ev.target.closest('[data-tdt-load-job]');
    if (loadJobEl) {
      loadJobById(loadJobEl.getAttribute('data-tdt-load-job') || '', true);
      return;
    }

    if (ev.target.closest('#tdt-btn-start')) {
      startTranslationLoop();
      return;
    }

    if (ev.target.closest('#tdt-btn-pause')) {
      pauseTranslationLoop();
      return;
    }

    if (ev.target.closest('#tdt-btn-reset-errors')) {
      resetErrorChunks();
      return;
    }

    if (ev.target.closest('#tdt-btn-toggle-ctx')) {
      showContextEditor = !showContextEditor;
      if (showContextEditor) syncDraftsFromActiveJob();
      render();
      return;
    }

    if (ev.target.closest('#tdt-btn-save-ctx')) {
      saveContextAndGlossaryEdits();
      return;
    }

    const retranslateBtn = ev.target.closest('[data-tdt-retranslate]');
    if (retranslateBtn && !running) {
      const idx = Number(retranslateBtn.getAttribute('data-tdt-retranslate'));
      if (Number.isInteger(idx) && idx >= 0) {
        startTranslationLoop({ onlyIndex: idx });
      }
      return;
    }

    if (ev.target.closest('#tdt-close-preview')) {
      inspectedChunkIndex = -1;
      render();
      return;
    }

    const inspectEl = ev.target.closest('[data-tdt-inspect]');
    if (inspectEl) {
      const idx = Number(inspectEl.getAttribute('data-tdt-inspect'));
      if (Number.isInteger(idx) && idx >= 0) {
        inspectedChunkIndex = idx;
        render();
        window.requestAnimationFrame(() => {
          hostEl?.querySelector('#tdt-chunk-preview')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
      return;
    }

    if (ev.target.closest('#tdt-chunk-prev') && chunkPage > 1) {
      chunkPage--;
      render();
      return;
    }

    if (ev.target.closest('#tdt-chunk-next')) {
      chunkPage++;
      render();
      return;
    }

    if (ev.target.closest('#tdt-btn-export')) {
      runExportBook();
      return;
    }

    if (ev.target.closest('#tdt-btn-open-explorer')) {
      if (typeof onSwitchTab === 'function') onSwitchTab('explorer');
    }
  }

  function onHostInput(ev) {
    if (destroyed) return;
    const t = ev.target;
    if (!t || !t.id) return;

    if (t.id === 'tdt-inp-custom-lang') { customLang = t.value || ''; return; }
    if (t.id === 'tdt-pdf-start') { pdfStartPage = Math.max(1, Number(t.value) || 1); return; }
    if (t.id === 'tdt-pdf-end') { pdfEndPage = Math.max(0, Number(t.value) || 0); return; }
    if (t.id === 'tdt-ctx-summary') { contextDraftText = t.value || ''; return; }
    if (t.id === 'tdt-ctx-glossary') { glossaryDraftText = t.value || ''; return; }

    if (activeJob) {
      if (t.id === 'tdt-exp-title') { activeJob.translatedTitle = t.value || ''; return; }
      if (t.id === 'tdt-exp-author') { activeJob.author = t.value || ''; return; }
    }
  }

  function onHostChange(ev) {
    if (destroyed) return;
    const t = ev.target;
    if (!t || !t.id) return;

    if (t.id === 'tdt-sel-src-lang') {
      sourceLang = t.value || 'auto';
      render();
      return;
    }
    if (t.id === 'tdt-sel-tgt-lang') {
      targetLang = t.value || 'pt-BR';
      return;
    }
    if (t.id === 'tdt-sel-chunk-size') {
      maxChunkChars = Number(t.value) || 3600;
      return;
    }
    if (t.id === 'tdt-sel-model') {
      preferredModel = t.value || 'auto';
      return;
    }
    if (t.id === 'tdt-exp-format') {
      exportFormat = t.value || 'epub';
      render();
      return;
    }
    if (t.id === 'tdt-exp-dir') {
      exportDirPreset = t.value || 'exports';
      return;
    }
    if (t.id === 'tdt-exp-pdf-size') {
      exportPdfSize = t.value || '14x21';
      return;
    }
    if (t.id === 'tdt-exp-pdf-paper') {
      exportPdfPaper = t.value || 'scanned';
    }
  }

  if (hostEl) {
    hostEl.addEventListener('click', onHostClick);
    hostEl.addEventListener('input', onHostInput);
    hostEl.addEventListener('change', onHostChange);
  }

  render();
  refreshJobsList();

  return {
    getTopbarState() {
      return {
        activeStep,
        running,
        completedChunks: activeJob ? (Number(activeJob.completedChunks) || 0) : 0,
        totalChunks: activeJob ? (Number(activeJob.totalChunks) || 0) : 0
      };
    },
    setStep(nextStep) {
      const valid = ['setup', 'translate', 'export'];
      if (!valid.includes(nextStep)) return;
      if (running && nextStep !== 'translate') {
        notify('Pause a tradução antes de sair da etapa Traduzir.');
        return;
      }
      activeStep = nextStep;
      render();
      emitTopbarChange();
    },
    destroy() {
      destroyed = true;
      if (abortController) {
        try { abortController.abort(); } catch (err) { /* noop */ }
        abortController = null;
      }
      if (armedDeleteTimer) {
        window.clearTimeout(armedDeleteTimer);
        armedDeleteTimer = null;
      }
      if (hostEl) {
        hostEl.removeEventListener('click', onHostClick);
        hostEl.removeEventListener('input', onHostInput);
        hostEl.removeEventListener('change', onHostChange);
        hostEl.innerHTML = '';
      }
    }
  };
}

// FIM tools-doc-translator.js

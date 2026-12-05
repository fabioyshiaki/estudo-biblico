/**
 * Motor de Auditoria Off-line de OCR, Orientação, Correção de Páginas Duplas em Lote
 * e Recuperação OCR via IA para os PDFs da Biblioteca (v6.2).
 * - Nunca altera arquivos .pdf originais do usuário.
 * - Suporta acervos acima de 8.000 PDFs (até 200.000 itens).
 * - Na migração v6.2, reanalisa automaticamente todos os PDFs já verificados antes da
 *   detecção de orientação (`rotationChecked === false`), priorizando-os no início da fila.
 * - Corrige orientação (90°/180°/270°) + separa páginas duplas ("livro aberto") em 1 passo
 *   salvando o novo PDF vertical na Biblioteca e auditando o novo arquivo automaticamente.
 * - Pula livros com orientação incorreta ou páginas duplas no lote de OCR para evitar
 *   desperdício de tempo e baixa precisão antes da correção.
 * - Encaminha automaticamente para `needs_ai` ("Enviar p/ IA") qualquer PDF com >= 1 página
 *   com tinta visual ilegível no OCR off-line ou que apresente erro de leitura.
 */

import { appLogger } from '../core/logger.js';
import { eventBus, EVENTS } from '../core/events.js';
import { callGeminiGenerateContent } from './gemini-client.js';
import {
  hasGeminiApiKey,
  getGeminiConfig,
  getBackgroundPacingDelayMs,
  resolveExecutionInstanceOrder
} from './gemini-config.js';
import {
  startBackgroundTask,
  pauseBackgroundTask,
  resumeBackgroundTask,
  stopBackgroundTask
} from './ai-background-controller.js';
import {
  queryLibraryBooks,
  openPdfBook,
  renderPdfBookPage,
  closePdfBook
} from '../formats/library-service.js';
import {
  isPdfGeometryAvailable,
  auditPdfOffline,
  markPdfAuditStatus,
  listPdfAuditStatuses,
  indexPdfBookForSearchWithControls,
  getPdfFailedPages,
  saveAiOcrPageText,
  fixPdfOrientationAndSpreads
} from '../formats/library-pdf-ocr-service.js';

const AI_OCR_SYSTEM_PROMPT = [
  'Você é um transcritor OCR de alta precisão para livros teológicos, acadêmicos e bíblicos.',
  'Transcreva fielmente TODO o texto legível visível na imagem desta página, preservando idiomas originais (português, grego politônico, hebraico com ou sem vogais, aramaico, latim, inglês etc.), acentuação, parágrafos e notas de rodapé.',
  'Regras obrigatórias:',
  '1. Retorne APENAS o texto transcrito puro (sem explicações, sem comentários, sem cercas de código Markdown).',
  '2. Não invente palavras nem resuma o conteúdo.',
  '3. Mantenha quebras de linha naturais entre títulos, parágrafos e itens de lista.',
  '4. Se a página for puramente em branco ou tiver apenas uma ilustração sem texto legível, responda exatamente: [PAGINA_SEM_TEXTO]'
].join('\n');

const FETCH_PAGE_SIZE = 200;
const MAX_FETCH_BATCHES = 1000; // Cobre até 200.000 PDFs no catálogo

const jobState = {
  running: false,
  paused: false,
  mode: '',          // '' | 'audit' | 'ocr_batch' | 'layout_fix_batch' | 'ai_ocr'
  done: 0,
  target: 0,
  ok: 0,
  skipped: 0,
  needsAiCount: 0,
  errors: 0,
  currentTitle: '',
  statusMsg: '',
  activeInstance: 'free',
  sessionTokens: 0,
  recentLogs: [],
  lastAuditUpdateSeq: 0,
  lastAuditUpdate: null,
  catalogMutatedSeq: 0
};

let activeBgTask = null;
const jobListeners = new Set();

export function normalizePdfPathKey(rawPath) {
  let p = String(rawPath || '').trim();
  if (p.startsWith('/storage/emulated/0/')) {
    p = `/sdcard/${p.slice('/storage/emulated/0/'.length)}`;
  }
  return p.toLowerCase();
}

export function getPdfOcrAuditJobState() {
  return {
    ...jobState,
    recentLogs: jobState.recentLogs.slice(),
    lastAuditUpdate: jobState.lastAuditUpdate ? { ...jobState.lastAuditUpdate } : null
  };
}

export function subscribePdfOcrAuditJob(fn) {
  if (typeof fn !== 'function') return () => {};
  jobListeners.add(fn);
  try {
    fn(getPdfOcrAuditJobState());
  } catch (err) {
    // ignora falha de assinante
  }
  return () => jobListeners.delete(fn);
}

function notifyJobListeners() {
  const snap = getPdfOcrAuditJobState();
  for (const fn of jobListeners) {
    try {
      fn(snap);
    } catch (err) {
      // ignora
    }
  }
}

function recordLiveAuditUpdate(path, patch = {}) {
  jobState.lastAuditUpdateSeq += 1;
  jobState.lastAuditUpdate = {
    path: String(path || ''),
    ocrStatus: String(patch.ocrStatus || 'unchecked'),
    hasSpreadPages: Boolean(patch.hasSpreadPages),
    spreadPagesCount: Number(patch.spreadPagesCount) || 0,
    needsRotation: Boolean(patch.needsRotation),
    rotatedPagesCount: Number(patch.rotatedPagesCount) || 0,
    rotationChecked: patch.rotationChecked !== undefined ? Boolean(patch.rotationChecked) : true,
    failedPages: Number(patch.failedPages) || 0,
    pageCount: Number(patch.pageCount) || 0,
    note: String(patch.note || '')
  };
}

function pushJobLog({ ok = true, title = '', detail = '' } = {}) {
  const prefix = ok ? '✓' : '✗';
  const text = `${prefix} ${title}${detail ? `: ${detail}` : ''}`;
  jobState.recentLogs.unshift({
    ok: Boolean(ok),
    err: !ok,
    title: String(title || ''),
    detail: String(detail || ''),
    text
  });
  if (jobState.recentLogs.length > 30) {
    jobState.recentLogs.length = 30;
  }
}

export function pausePdfOcrAuditJob() {
  if (!jobState.running || !activeBgTask) return false;
  return pauseBackgroundTask();
}

export function resumePdfOcrAuditJob() {
  if (!jobState.running || !activeBgTask) return false;
  return resumeBackgroundTask();
}

export function stopPdfOcrAuditJob() {
  if (!activeBgTask) return false;
  return stopBackgroundTask();
}

async function fetchAllLibraryPdfs({ personalFilter = '', searchQuery = '' } = {}) {
  const all = [];
  let offset = 0;
  let guard = 0;

  while (guard++ < MAX_FETCH_BATCHES) {
    const res = await queryLibraryBooks({
      tab: 'all',
      categoryPath: String(personalFilter || '').trim(),
      includeSubgroups: true,
      format: 'pdf',
      query: String(searchQuery || '').trim(),
      sortBy: 'title',
      metaStatus: 'all',
      limit: FETCH_PAGE_SIZE,
      offset
    });
    const items = Array.isArray(res && res.items) ? res.items : [];
    if (!items.length) break;
    for (const it of items) all.push(it);
    offset += items.length;
    const total = Number(res && res.total) || 0;
    if (total > 0 && all.length >= total) break;
  }
  return all;
}

/**
 * Carrega todos os PDFs da Biblioteca cruzados com os resultados persistidos da auditoria off-line.
 */
export async function loadPdfBooksWithAudit({
  personalFilter = '',
  searchQuery = ''
} = {}) {
  const [books, auditRes] = await Promise.all([
    fetchAllLibraryPdfs({ personalFilter, searchQuery }),
    listPdfAuditStatuses('all').catch(() => ({ ok: false, items: [] }))
  ]);

  const auditMap = new Map();
  const auditItems = Array.isArray(auditRes && auditRes.items) ? auditRes.items : [];
  for (const a of auditItems) {
    if (a && a.path) {
      auditMap.set(normalizePdfPathKey(a.path), a);
    }
  }

  const counts = {
    totalPdfs: books.length,
    ready: 0,                // digital + ocr_cached
    digital: 0,
    ocrCached: 0,
    needsOcr: 0,
    needsAi: 0,
    unchecked: 0,            // nunca auditados
    pendingRotationCheck: 0, // já auditados antes da v6.2 (aguardando checagem de orientação)
    pendingAuditTotal: 0,    // unchecked + pendingRotationCheck
    hasSpread: 0,
    needsRotation: 0,
    needsLayoutFix: 0        // needsRotation || hasSpread
  };

  const merged = books.map((book) => {
    const audit = auditMap.get(normalizePdfPathKey(book.path)) || null;
    const status = (audit && audit.ocrStatus) ? String(audit.ocrStatus) : 'unchecked';
    const hasSpread = Boolean(audit && audit.hasSpreadPages);
    const needsRotation = Boolean(audit && audit.needsRotation);
    const rotationChecked = Boolean(audit && audit.rotationChecked);
    const needsLayoutFix = needsRotation || hasSpread;

    if (status === 'digital') {
      counts.digital++;
      counts.ready++;
    } else if (status === 'ocr_cached') {
      counts.ocrCached++;
      counts.ready++;
    } else if (status === 'needs_ocr') {
      counts.needsOcr++;
    } else if (status === 'needs_ai') {
      counts.needsAi++;
    } else {
      counts.unchecked++;
    }

    if (audit && status !== 'unchecked' && !rotationChecked) {
      counts.pendingRotationCheck++;
    }
    if (hasSpread) counts.hasSpread++;
    if (needsRotation) counts.needsRotation++;
    if (needsLayoutFix) counts.needsLayoutFix++;

    return {
      ...book,
      audit,
      ocrStatus: status,
      hasSpreadPages: hasSpread,
      spreadPagesCount: Number(audit && audit.spreadPagesCount) || 0,
      needsRotation,
      rotatedPagesCount: Number(audit && audit.rotatedPagesCount) || 0,
      rotationChecked,
      needsLayoutFix,
      failedPages: Number(audit && audit.failedPages) || 0,
      auditPageCount: Number(audit && audit.pageCount) || Number(book.totalPages) || 0,
      auditNote: String((audit && audit.note) || '')
    };
  });

  counts.pendingAuditTotal = counts.unchecked + counts.pendingRotationCheck;
  return { items: merged, counts };
}

function buildSyntheticBoxesFromLines(rawText) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return '[]';

  const count = lines.length;
  const topPad = 0.05;
  const usableH = 0.9;
  const stepH = Math.min(0.042, usableH / Math.max(1, count));
  const boxH = Math.max(0.012, stepH * 0.82);

  const boxes = lines.map((line, idx) => ({
    t: line,
    x: 0.06,
    y: Number((topPad + (idx * stepH)).toFixed(4)),
    w: 0.88,
    h: Number(Math.min(0.045, boxH).toFixed(4))
  }));
  return JSON.stringify(boxes);
}

function extractBase64FromDataUrl(dataUrl) {
  const s = String(dataUrl || '');
  const idx = s.indexOf(',');
  return idx >= 0 ? s.slice(idx + 1) : s;
}

// ============================================================================
// 1. VARREDURA OFF-LINE DE AUDITORIA + ORIENTAÇÃO (0 TOKENS IA)
// ============================================================================

export async function startOfflinePdfAuditScan({
  personalFilter = '',
  searchQuery = '',
  forceRefresh = false,
  onlyRecheckOld = false
} = {}) {
  if (jobState.running) return false;
  if (!isPdfGeometryAvailable()) {
    eventBus.emit(EVENTS.TOAST, 'A auditoria off-line de PDFs está disponível apenas no APK Android instalado.');
    return false;
  }

  const { items } = await loadPdfBooksWithAudit({ personalFilter, searchQuery });
  let queue;
  let forceFlag = Boolean(forceRefresh);

  if (onlyRecheckOld) {
    queue = items.filter((b) => b.audit && b.ocrStatus !== 'unchecked' && !b.rotationChecked);
    forceFlag = true;
  } else if (forceRefresh) {
    queue = items.slice();
  } else {
    // Prioriza primeiro os PDFs já analisados antes da v6.2 (para revisar orientação/duplas neles imediatamente)
    // e em seguida continua nos novos ainda não verificados.
    const oldPending = items.filter((b) => b.audit && b.ocrStatus !== 'unchecked' && !b.rotationChecked);
    const brandNew = items.filter((b) => !b.audit || b.ocrStatus === 'unchecked');
    queue = [...oldPending, ...brandNew];
  }

  if (!queue.length) {
    eventBus.emit(EVENTS.TOAST, 'Todos os PDFs deste filtro já foram verificados quanto a OCR, orientação e páginas duplas.');
    return false;
  }

  jobState.running = true;
  jobState.paused = false;
  jobState.mode = 'audit';
  jobState.done = 0;
  jobState.target = queue.length;
  jobState.ok = 0;
  jobState.skipped = 0;
  jobState.needsAiCount = 0;
  jobState.errors = 0;
  jobState.currentTitle = '';
  jobState.statusMsg = onlyRecheckOld
    ? 'Reverificando orientação e duplas nos PDFs já analisados (0 tokens IA)...'
    : 'Iniciando auditoria off-line de OCR, orientação e páginas duplas (0 tokens IA)...';
  jobState.activeInstance = 'free';
  jobState.sessionTokens = 0;
  jobState.recentLogs = [];

  const bgTask = startBackgroundTask({
    title: onlyRecheckOld ? 'Reverificar Orientação (PDFs)' : 'Auditoria Off-line (OCR & Orientação)',
    kind: 'pdf_ocr_audit',
    instance: 'free',
    total: queue.length,
    detail: 'Verificando texto/OCR, orientação de página e páginas duplas (0 tokens IA)...',
    canPause: true,
    onPause: () => {
      jobState.paused = true;
      jobState.statusMsg = 'Auditoria off-line pausada.';
      notifyJobListeners();
    },
    onResume: () => {
      jobState.paused = false;
      jobState.statusMsg = 'Retomando auditoria off-line...';
      notifyJobListeners();
    },
    onStop: () => {
      jobState.running = false;
      jobState.paused = false;
      jobState.statusMsg = `Auditoria parada em ${jobState.done}/${jobState.target}.`;
      jobState.currentTitle = '';
      activeBgTask = null;
      notifyJobListeners();
    }
  });

  activeBgTask = bgTask;
  notifyJobListeners();

  (async () => {
    let foundLayoutFix = 0;
    try {
      for (let i = 0; i < queue.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;

        const book = queue[i];
        const title = book.title || book.fileName || `PDF ${i + 1}`;
        const shouldForce = forceFlag || !book.rotationChecked;

        jobState.currentTitle = title;
        jobState.statusMsg = `Verificando ${i + 1}/${queue.length} (OCR + orientação • 0 tokens)...`;
        bgTask.update({
          done: i,
          total: queue.length,
          currentItem: title,
          detail: jobState.statusMsg
        });
        notifyJobListeners();

        try {
          const res = await auditPdfOffline(book.path, { forceRefresh: shouldForce });
          const st = (res && res.ocrStatus) || 'unknown';
          const needsRot = Boolean(res && res.needsRotation);
          const hasSpread = Boolean(res && res.hasSpreadPages);
          jobState.ok++;
          if (st === 'needs_ai') jobState.needsAiCount++;
          if (needsRot || hasSpread) foundLayoutFix++;

          recordLiveAuditUpdate(book.path, {
            ocrStatus: st,
            hasSpreadPages: hasSpread,
            spreadPagesCount: Number(res && res.spreadPagesCount) || 0,
            needsRotation: needsRot,
            rotatedPagesCount: Number(res && res.rotatedPagesCount) || 0,
            rotationChecked: true,
            failedPages: Number(res && res.failedPages) || 0,
            pageCount: Number(res && res.pageCount) || book.auditPageCount || 0,
            note: String((res && res.note) || '')
          });

          const labelMap = {
            digital: 'Digital OK',
            ocr_cached: 'OCR Local OK',
            needs_ocr: 'Precisa OCR',
            needs_ai: 'Enviar p/ IA'
          };
          const tags = [labelMap[st] || st];
          if (needsRot) tags.push(`Girado (~${res.rotatedPagesCount || 1} pág.)`);
          if (hasSpread) tags.push(`${res.spreadPagesCount} pág. dupla(s)`);
          pushJobLog({
            ok: st !== 'needs_ai',
            title,
            detail: tags.join(' • ')
          });
        } catch (err) {
          jobState.errors++;
          jobState.needsAiCount++;
          const errMsg = (err && err.message) || 'Falha na verificação off-line';
          const errNote = `Erro na verificação off-line: ${errMsg}`;
          await markPdfAuditStatus(book.path, {
            ocrStatus: 'needs_ai',
            note: errNote,
            clearRotation: true
          }).catch(() => null);
          recordLiveAuditUpdate(book.path, {
            ocrStatus: 'needs_ai',
            hasSpreadPages: false,
            spreadPagesCount: 0,
            needsRotation: false,
            rotatedPagesCount: 0,
            rotationChecked: true,
            failedPages: 0,
            pageCount: book.auditPageCount || 0,
            note: errNote
          });
          pushJobLog({
            ok: false,
            title,
            detail: `Encaminhado p/ IA (erro): ${errMsg}`
          });
        }

        jobState.done = i + 1;
        bgTask.update({
          done: jobState.done,
          total: queue.length,
          detail: `${jobState.ok} verificado(s) • ${foundLayoutFix} orient./duplas • ${jobState.needsAiCount} p/ IA`
        });
        notifyJobListeners();
      }

      if (!bgTask.isStopped()) {
        const msg = `Auditoria off-line concluída: ${jobState.ok} PDF(s) analisados, ${foundLayoutFix} p/ corrigir orient./duplas, ${jobState.needsAiCount} p/ IA (0 tokens).`;
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = msg;
        activeBgTask = null;
        bgTask.finish(msg);
        eventBus.emit(EVENTS.TOAST, msg);
        notifyJobListeners();
      }
    } catch (err) {
      if (err && err.code === 'ABORTED') {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `Auditoria parada em ${jobState.done}/${jobState.target}.`;
        activeBgTask = null;
        notifyJobListeners();
        return;
      }
      const msg = (err && err.message) || 'Erro na auditoria off-line de PDFs.';
      jobState.running = false;
      jobState.paused = false;
      jobState.currentTitle = '';
      jobState.statusMsg = msg;
      activeBgTask = null;
      bgTask.fail(msg);
      eventBus.emit(EVENTS.TOAST, msg);
      notifyJobListeners();
    }
  })();

  return true;
}

// ============================================================================
// 2. OCR LOCAL OFF-LINE EM LOTE (0 TOKENS — SOMENTE NOS QUE PRECISAM)
// ============================================================================

export async function startOfflineOcrBatch({
  books = [],
  personalFilter = '',
  searchQuery = '',
  limit = 10,
  skipLayoutIssues = true,
  skipDoublePages = undefined
} = {}) {
  if (jobState.running) return false;
  if (!isPdfGeometryAvailable()) {
    eventBus.emit(EVENTS.TOAST, 'O OCR local off-line está disponível apenas no APK Android instalado.');
    return false;
  }

  const skipLayout = skipDoublePages !== undefined ? Boolean(skipDoublePages) : Boolean(skipLayoutIssues);
  const isExplicitBooks = Array.isArray(books) && books.length > 0;
  let queue = isExplicitBooks ? books.slice() : [];

  if (!queue.length) {
    const loaded = await loadPdfBooksWithAudit({ personalFilter, searchQuery });
    const allNeedsOcr = loaded.items.filter((b) => b.ocrStatus === 'needs_ocr');
    const eligible = skipLayout
      ? allNeedsOcr.filter((b) => !b.hasSpreadPages && !b.needsRotation)
      : allNeedsOcr;

    if (!eligible.length && allNeedsOcr.length > 0 && skipLayout) {
      eventBus.emit(
        EVENTS.TOAST,
        `Os ${allNeedsOcr.length} PDF(s) pendentes neste filtro têm orientação incorreta ou páginas duplas. Corrija-os primeiro ou desmarque "Pular orient./duplas".`
      );
      return false;
    }

    queue = eligible.slice(0, Math.max(1, Math.min(50, Number(limit) || 10)));
  }

  if (!queue.length) {
    eventBus.emit(EVENTS.TOAST, 'Nenhum PDF precisando de OCR off-line neste filtro. Execute a auditoria primeiro.');
    return false;
  }

  jobState.running = true;
  jobState.paused = false;
  jobState.mode = 'ocr_batch';
  jobState.done = 0;
  jobState.target = queue.length;
  jobState.ok = 0;
  jobState.skipped = 0;
  jobState.needsAiCount = 0;
  jobState.errors = 0;
  jobState.currentTitle = '';
  jobState.statusMsg = 'Preparando OCR local off-line (0 tokens IA)...';
  jobState.activeInstance = 'free';
  jobState.sessionTokens = 0;
  jobState.recentLogs = [];

  const bgTask = startBackgroundTask({
    title: 'OCR Local Off-line (Biblioteca)',
    kind: 'pdf_ocr_batch',
    instance: 'free',
    total: queue.length,
    detail: 'Processando somente PDFs sem texto/OCR (0 tokens IA)...',
    canPause: true,
    onPause: () => {
      jobState.paused = true;
      jobState.statusMsg = 'OCR off-line pausado.';
      notifyJobListeners();
    },
    onResume: () => {
      jobState.paused = false;
      jobState.statusMsg = 'Retomando OCR off-line...';
      notifyJobListeners();
    },
    onStop: () => {
      jobState.running = false;
      jobState.paused = false;
      jobState.statusMsg = `OCR off-line parado em ${jobState.done}/${jobState.target}.`;
      jobState.currentTitle = '';
      activeBgTask = null;
      notifyJobListeners();
    }
  });

  activeBgTask = bgTask;
  notifyJobListeners();

  (async () => {
    try {
      for (let i = 0; i < queue.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;

        const book = queue[i];
        const title = book.title || book.fileName || `PDF ${i + 1}`;
        jobState.currentTitle = title;

        const preAudit = await auditPdfOffline(book.path, { forceRefresh: false }).catch(() => null);
        if (!isExplicitBooks && preAudit && (preAudit.ocrStatus === 'digital' || preAudit.ocrStatus === 'ocr_cached')) {
          jobState.skipped++;
          jobState.done = i + 1;
          recordLiveAuditUpdate(book.path, {
            ocrStatus: preAudit.ocrStatus,
            hasSpreadPages: Boolean(preAudit.hasSpreadPages),
            spreadPagesCount: Number(preAudit.spreadPagesCount) || 0,
            needsRotation: Boolean(preAudit.needsRotation),
            rotatedPagesCount: Number(preAudit.rotatedPagesCount) || 0,
            rotationChecked: Boolean(preAudit.rotationChecked),
            failedPages: Number(preAudit.failedPages) || 0,
            pageCount: Number(preAudit.pageCount) || book.auditPageCount || 0,
            note: String(preAudit.note || '')
          });
          pushJobLog({
            ok: true,
            title,
            detail: 'Pulado automaticamente (já possui texto/OCR pronto)'
          });
          bgTask.update({ done: jobState.done, total: queue.length, currentItem: title });
          notifyJobListeners();
          continue;
        }

        jobState.statusMsg = `OCR off-line ${i + 1}/${queue.length}: ${title}`;
        bgTask.update({
          done: i,
          total: queue.length,
          currentItem: title,
          detail: jobState.statusMsg
        });
        notifyJobListeners();

        try {
          const res = await indexPdfBookForSearchWithControls(book.path, {
            bookTitle: title,
            totalPages: (preAudit && preAudit.pageCount) || book.auditPageCount || 0,
            useOcrFallback: true,
            externalBgTask: bgTask,
            onStep: (st) => {
              jobState.statusMsg = `Livro ${i + 1}/${queue.length} • Págs. ${st.startPage}–${st.endPage}/${st.pageCount} (OCR: ${st.ocrPages}${st.failedPages ? ` • Falhas: ${st.failedPages}` : ''})`;
              bgTask.update({ detail: jobState.statusMsg });
              notifyJobListeners();
            }
          });

          const totalFailed = Number(res && res.failedPages) || 0;
          const nextStatus = totalFailed > 0
            ? 'needs_ai'
            : ((res && res.ocrStatus) || 'ocr_cached');

          recordLiveAuditUpdate(book.path, {
            ocrStatus: nextStatus,
            hasSpreadPages: Boolean((preAudit && preAudit.hasSpreadPages) || book.hasSpreadPages),
            spreadPagesCount: Number((preAudit && preAudit.spreadPagesCount) || book.spreadPagesCount) || 0,
            needsRotation: Boolean((preAudit && preAudit.needsRotation) || book.needsRotation),
            rotatedPagesCount: Number((preAudit && preAudit.rotatedPagesCount) || book.rotatedPagesCount) || 0,
            rotationChecked: Boolean((preAudit && preAudit.rotationChecked) || book.rotationChecked),
            failedPages: totalFailed,
            pageCount: Number(res && res.pageCount) || book.auditPageCount || 0,
            note: String((res && (res.note || res.summary)) || '')
          });

          if (nextStatus === 'needs_ai') {
            jobState.needsAiCount++;
            pushJobLog({
              ok: false,
              title,
              detail: `Movido para "Enviar p/ IA" (${totalFailed || 1} pág. sem leitura off-line)`
            });
          } else {
            jobState.ok++;
            pushJobLog({
              ok: true,
              title,
              detail: `OCR pronto (${res.digitalPages} dig., ${res.ocrPages} OCR local)`
            });
          }
        } catch (err) {
          if (err && err.code === 'ABORTED') throw err;
          jobState.errors++;
          jobState.needsAiCount++;
          const msg = (err && err.message) || 'Falha no OCR off-line';
          const errNote = `Erro no OCR off-line: ${msg}`;
          appLogger.warn('PDF_OCR_BATCH', `${title}: ${msg}`);

          await markPdfAuditStatus(book.path, { ocrStatus: 'needs_ai', note: errNote }).catch(() => null);
          recordLiveAuditUpdate(book.path, {
            ocrStatus: 'needs_ai',
            hasSpreadPages: Boolean((preAudit && preAudit.hasSpreadPages) || book.hasSpreadPages),
            spreadPagesCount: Number((preAudit && preAudit.spreadPagesCount) || book.spreadPagesCount) || 0,
            needsRotation: Boolean((preAudit && preAudit.needsRotation) || book.needsRotation),
            rotatedPagesCount: Number((preAudit && preAudit.rotatedPagesCount) || book.rotatedPagesCount) || 0,
            rotationChecked: Boolean((preAudit && preAudit.rotationChecked) || book.rotationChecked),
            failedPages: Math.max(1, Number(book.failedPages) || 0),
            pageCount: Number((preAudit && preAudit.pageCount) || book.auditPageCount) || 0,
            note: errNote
          });
          pushJobLog({
            ok: false,
            title,
            detail: `Movido para "Enviar p/ IA" (erro): ${msg}`
          });
        }

        jobState.done = i + 1;
        bgTask.update({
          done: jobState.done,
          total: queue.length,
          detail: `${jobState.ok} pronto(s) • ${jobState.needsAiCount} p/ IA • ${jobState.skipped} pulado(s)`
        });
        notifyJobListeners();
      }

      if (!bgTask.isStopped()) {
        const errTag = jobState.errors > 0 ? ` (${jobState.errors} erro(s))` : '';
        const msg = `OCR off-line concluído: ${jobState.ok} pronto(s), ${jobState.needsAiCount} encaminhado(s) p/ IA${errTag}, ${jobState.skipped} pulado(s).`;
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = msg;
        activeBgTask = null;
        bgTask.finish(msg);
        eventBus.emit(EVENTS.TOAST, msg);
        notifyJobListeners();
      }
    } catch (err) {
      if (err && err.code === 'ABORTED') {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `OCR off-line parado em ${jobState.done}/${jobState.target}.`;
        activeBgTask = null;
        notifyJobListeners();
        return;
      }
      const msg = (err && err.message) || 'Erro no lote de OCR off-line.';
      jobState.running = false;
      jobState.paused = false;
      jobState.currentTitle = '';
      jobState.statusMsg = msg;
      activeBgTask = null;
      bgTask.fail(msg);
      eventBus.emit(EVENTS.TOAST, msg);
      notifyJobListeners();
    }
  })();

  return true;
}

// ============================================================================
// 3. CORRIGIR ORIENTAÇÃO + SEPARAR PÁGINAS DUPLAS EM LOTE (0 TOKENS — ORIGINAIS INTACTOS)
// ============================================================================

export async function startFixOrientationAndSpreadsBatch({
  books = [],
  personalFilter = '',
  searchQuery = '',
  limit = 10,
  rightToLeft = false,
  fixOrientation = true,
  splitDoublePages = true
} = {}) {
  if (jobState.running) return false;
  if (!isPdfGeometryAvailable()) {
    eventBus.emit(EVENTS.TOAST, 'O corretor de orientação e páginas duplas está disponível apenas no APK Android instalado.');
    return false;
  }

  let queue = Array.isArray(books) && books.length ? books.slice() : [];
  if (!queue.length) {
    const loaded = await loadPdfBooksWithAudit({ personalFilter, searchQuery });
    queue = loaded.items
      .filter((b) => Boolean(b.needsRotation || b.hasSpreadPages))
      .slice(0, Math.max(1, Math.min(50, Number(limit) || 10)));
  }

  if (!queue.length) {
    eventBus.emit(EVENTS.TOAST, 'Nenhum PDF com orientação incorreta ou páginas duplas pendente neste filtro.');
    return false;
  }

  jobState.running = true;
  jobState.paused = false;
  jobState.mode = 'layout_fix_batch';
  jobState.done = 0;
  jobState.target = queue.length;
  jobState.ok = 0;
  jobState.skipped = 0;
  jobState.needsAiCount = 0;
  jobState.errors = 0;
  jobState.currentTitle = '';
  jobState.statusMsg = 'Preparando correção de orientação e páginas duplas (originais preservados)...';
  jobState.activeInstance = 'free';
  jobState.sessionTokens = 0;
  jobState.recentLogs = [];

  const bgTask = startBackgroundTask({
    title: 'Corrigir Orientação & Duplas (PDFs)',
    kind: 'pdf_layout_fix_batch',
    instance: 'free',
    total: queue.length,
    detail: 'Colocando páginas em pé e dividindo folhas duplas na ordem correta...',
    canPause: true,
    onPause: () => {
      jobState.paused = true;
      jobState.statusMsg = 'Correção de orientação/duplas pausada.';
      notifyJobListeners();
    },
    onResume: () => {
      jobState.paused = false;
      jobState.statusMsg = 'Retomando correção de orientação/duplas...';
      notifyJobListeners();
    },
    onStop: () => {
      jobState.running = false;
      jobState.paused = false;
      jobState.statusMsg = `Correção parada em ${jobState.done}/${jobState.target} (${jobState.ok} novo(s) PDF(s)).`;
      jobState.currentTitle = '';
      activeBgTask = null;
      notifyJobListeners();
    }
  });

  activeBgTask = bgTask;
  notifyJobListeners();

  (async () => {
    try {
      for (let i = 0; i < queue.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;

        const book = queue[i];
        const title = book.title || book.fileName || `PDF ${i + 1}`;
        jobState.currentTitle = title;
        jobState.statusMsg = `Corrigindo orientação/duplas ${i + 1}/${queue.length}...`;
        bgTask.update({
          done: i,
          total: queue.length,
          currentItem: title,
          detail: jobState.statusMsg
        });
        notifyJobListeners();

        try {
          const res = await fixPdfOrientationAndSpreads(book.path, {
            fixOrientation: fixOrientation !== false,
            splitDoublePages: splitDoublePages !== false,
            rightToLeft: Boolean(rightToLeft),
            registerInCatalog: true,
            categoryPath: book.categoryPath || ''
          });

          if (res && res.created) {
            jobState.ok++;
            jobState.catalogMutatedSeq += 1;

            // Audita rapidamente o novo PDF já corrigido para entrar pronto na aba correta
            if (res.outputPath) {
              await auditPdfOffline(res.outputPath, { forceRefresh: true }).catch(() => null);
            }

            const rotCnt = Number(res.rotatedPages) || 0;
            const splitCnt = Number(res.splitSourcePages) || 0;
            const note = `PDF corrigido salvo em: ${res.fileName} (${res.outputPages} págs. • ${rotCnt} girada(s) • ${splitCnt} dupla(s)).`;
            recordLiveAuditUpdate(book.path, {
              ocrStatus: book.ocrStatus || 'unchecked',
              hasSpreadPages: false,
              spreadPagesCount: 0,
              needsRotation: false,
              rotatedPagesCount: 0,
              rotationChecked: true,
              failedPages: Number(book.failedPages) || 0,
              pageCount: Number(res.originalPages) || book.auditPageCount || 0,
              note
            });
            pushJobLog({
              ok: true,
              title,
              detail: `Salvo (${res.originalPages} → ${res.outputPages} págs. • ${rotCnt} girada(s) • ${splitCnt} dupla(s))`
            });
          } else {
            jobState.skipped++;
            recordLiveAuditUpdate(book.path, {
              ocrStatus: book.ocrStatus || 'unchecked',
              hasSpreadPages: false,
              spreadPagesCount: 0,
              needsRotation: false,
              rotatedPagesCount: 0,
              rotationChecked: true,
              failedPages: Number(book.failedPages) || 0,
              pageCount: book.auditPageCount || 0,
              note: (res && res.message) || 'Orientação e páginas já estão corretas.'
            });
            pushJobLog({
              ok: true,
              title,
              detail: 'Já estava correto (removido da fila)'
            });
          }
        } catch (err) {
          if (err && err.code === 'ABORTED') throw err;
          jobState.errors++;
          const msg = (err && err.message) || 'Falha ao corrigir orientação/páginas duplas.';
          appLogger.warn('PDF_LAYOUT_FIX_BATCH', `${title}: ${msg}`);
          pushJobLog({
            ok: false,
            title,
            detail: msg
          });
        }

        jobState.done = i + 1;
        bgTask.update({
          done: jobState.done,
          total: queue.length,
          detail: `${jobState.ok} novo(s) PDF(s) • ${jobState.errors} erro(s)`
        });
        notifyJobListeners();
      }

      if (!bgTask.isStopped()) {
        const msg = `Orientação e duplas concluídas: ${jobState.ok} novo(s) PDF(s) salvos na Biblioteca, ${jobState.skipped} já corretos, ${jobState.errors} erro(s).`;
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = msg;
        activeBgTask = null;
        bgTask.finish(msg);
        eventBus.emit(EVENTS.TOAST, msg);
        notifyJobListeners();
      }
    } catch (err) {
      if (err && err.code === 'ABORTED') {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `Correção parada em ${jobState.done}/${jobState.target}.`;
        activeBgTask = null;
        notifyJobListeners();
        return;
      }
      const msg = (err && err.message) || 'Erro ao corrigir orientação/páginas duplas em lote.';
      jobState.running = false;
      jobState.paused = false;
      jobState.currentTitle = '';
      jobState.statusMsg = msg;
      activeBgTask = null;
      bgTask.fail(msg);
      eventBus.emit(EVENTS.TOAST, msg);
      notifyJobListeners();
    }
  })();

  return true;
}

export async function startSplitDoublePagesBatch(options = {}) {
  return startFixOrientationAndSpreadsBatch({
    ...options,
    fixOrientation: true,
    splitDoublePages: true
  });
}

// ============================================================================
// 4. RECUPERAÇÃO OCR VIA IA (SOMENTE PARA PÁGINAS/LIVROS DA ÁREA "ENVIAR PARA IA")
// ============================================================================

export async function startAiOcrRecoveryForBook(book, {
  modelId = '',
  maxPagesLimit = 40
} = {}) {
  if (!book || !book.path || jobState.running) return false;
  if (!hasGeminiApiKey()) {
    eventBus.emit(EVENTS.TOAST, 'Configure uma chave de API em Configurações → IA para enviar páginas difíceis à IA.');
    return false;
  }

  const title = book.title || book.fileName || 'PDF';
  const cfg = getGeminiConfig();
  const chosenModel = modelId || (cfg.routingMode && cfg.routingMode !== 'auto' ? cfg.routingMode : 'gemini-3.5-flash-lite');
  const instRes = resolveExecutionInstanceOrder({ taskKind: 'background' });
  let activeInst = instRes.order[0] || 'free';

  let targetPages = [];
  try {
    const failInfo = await getPdfFailedPages(book.path);
    if (failInfo && Array.isArray(failInfo.failedPageNumbers)) {
      targetPages = failInfo.failedPageNumbers
        .map((n) => Math.trunc(Number(n)))
        .filter((n) => n >= 1);
    }
  } catch (err) {
    targetPages = [];
  }

  if (!targetPages.length) {
    try {
      const pdfInfo = await openPdfBook(book.path);
      const total = Math.max(0, Number(pdfInfo && pdfInfo.pageCount) || 0);
      const cap = Math.min(total, Math.max(1, Math.min(80, Number(maxPagesLimit) || 40)));
      for (let p = 1; p <= cap; p++) targetPages.push(p);
    } catch (err) {
      eventBus.emit(EVENTS.TOAST, 'Não foi possível renderizar páginas deste PDF (pode estar protegido por senha ou corrompido).');
      return false;
    }
  } else {
    const cap = Math.max(1, Math.min(80, Number(maxPagesLimit) || 40));
    targetPages = targetPages.slice(0, cap);
  }

  if (!targetPages.length) {
    eventBus.emit(EVENTS.TOAST, 'Nenhuma página pendente de recuperação IA neste PDF.');
    return false;
  }

  jobState.running = true;
  jobState.paused = false;
  jobState.mode = 'ai_ocr';
  jobState.done = 0;
  jobState.target = targetPages.length;
  jobState.ok = 0;
  jobState.skipped = 0;
  jobState.needsAiCount = 0;
  jobState.errors = 0;
  jobState.currentTitle = title;
  jobState.statusMsg = `Enviando ${targetPages.length} página(s) difícil(is) para OCR via IA...`;
  jobState.activeInstance = activeInst;
  jobState.sessionTokens = 0;
  jobState.recentLogs = [];

  const bgTask = startBackgroundTask({
    title: `OCR via IA: ${title}`,
    kind: 'pdf_ai_ocr_recovery',
    instance: activeInst,
    modelId: chosenModel,
    total: targetPages.length,
    detail: `Recuperando ${targetPages.length} página(s) que falharam no OCR off-line...`,
    canPause: true,
    onPause: () => {
      jobState.paused = true;
      jobState.statusMsg = 'Recuperação OCR via IA pausada.';
      notifyJobListeners();
    },
    onResume: () => {
      jobState.paused = false;
      jobState.statusMsg = 'Retomando recuperação OCR via IA...';
      notifyJobListeners();
    },
    onStop: () => {
      jobState.running = false;
      jobState.paused = false;
      jobState.statusMsg = `Recuperação IA parada em ${jobState.done}/${jobState.target}.`;
      jobState.currentTitle = '';
      activeBgTask = null;
      notifyJobListeners();
    }
  });

  activeBgTask = bgTask;
  notifyJobListeners();

  (async () => {
    try {
      for (let i = 0; i < targetPages.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;

        const pageNum = targetPages[i];
        jobState.statusMsg = `OCR via IA: página ${pageNum} (${i + 1}/${targetPages.length})...`;
        bgTask.update({
          done: i,
          total: targetPages.length,
          instance: activeInst,
          currentItem: `${title} • Pág. ${pageNum}`,
          detail: jobState.statusMsg
        });
        notifyJobListeners();

        try {
          const rendered = await renderPdfBookPage(book.path, pageNum - 1, {
            maxWidth: 1220,
            quality: 82
          });
          const b64 = extractBase64FromDataUrl(rendered && rendered.dataUrl);
          if (!b64) throw new Error('Falha ao renderizar imagem da página.');

          let aiRes = null;
          for (let attempt = 0; attempt < 3; attempt++) {
            await bgTask.waitIfPaused();
            if (bgTask.isStopped()) {
              const ab = new Error('Interrompido pelo usuário.');
              ab.code = 'ABORTED';
              throw ab;
            }
            try {
              aiRes = await callGeminiGenerateContent({
                modelId: chosenModel,
                systemInstruction: AI_OCR_SYSTEM_PROMPT,
                contents: [{
                  role: 'user',
                  parts: [
                    { text: `Transcreva fielmente todo o texto legível desta página ${pageNum} do livro "${title}".` },
                    { inlineData: { mimeType: 'image/jpeg', data: b64 } }
                  ]
                }],
                thinkingLevel: 'LOW',
                maxOutputTokens: 4096,
                taskKind: 'background',
                signal: bgTask.signal
              });
              break;
            } catch (callErr) {
              if (callErr && callErr.code === 'ABORTED') throw callErr;
              const status = Number(callErr && callErr.status) || 0;
              const rawMsg = String((callErr && callErr.message) || '');
              const retryable = status === 429 || status === 500 || status === 502 || status === 503 || status === 504 ||
                /high\s*demand|overloaded|unavailable|try\s*again\s*later|network|fetch/i.test(rawMsg);
              if (!retryable || attempt >= 2) throw callErr;
              const waitSec = Math.max(15, Math.min(60, Number(callErr && callErr.retryAfterSec) || (attempt === 0 ? 15 : 30)));
              await bgTask.sleepWithControls(waitSec * 1000, {
                cooldownReason: `Servidor ocupado (HTTP ${status || '?'}). Nova tentativa na pág. ${pageNum} em ${waitSec}s...`
              });
            }
          }

          if (aiRes) {
            activeInst = aiRes.instance || activeInst;
            const u = aiRes.usageMetadata || {};
            const tok = Number(u.totalTokenCount) || ((Number(u.promptTokenCount) || 0) + (Number(u.candidatesTokenCount) || 0));
            jobState.sessionTokens += tok;
            jobState.activeInstance = activeInst;

            const rawText = String(aiRes.text || '').trim();
            const finalText = rawText === '[PAGINA_SEM_TEXTO]' ? '' : rawText;
            const boxesJson = buildSyntheticBoxesFromLines(finalText);
            await saveAiOcrPageText(book.path, pageNum, finalText, { boxesJson });

            jobState.ok++;
            bgTask.update({ instance: activeInst, addTokens: tok });
            pushJobLog({
              ok: true,
              title: `Página ${pageNum}`,
              detail: finalText ? `${finalText.length} caracteres transcritos [${activeInst === 'pro' ? 'Pro' : 'Free'}]` : 'Sem texto visível'
            });
          }
        } catch (pageErr) {
          if (pageErr && pageErr.code === 'ABORTED') throw pageErr;
          jobState.errors++;
          const msg = (pageErr && pageErr.message) || 'Falha na página.';
          pushJobLog({ ok: false, title: `Página ${pageNum}`, detail: msg });
        }

        jobState.done = i + 1;
        bgTask.update({
          done: jobState.done,
          total: targetPages.length,
          detail: `${jobState.ok} recuperada(s) • ${jobState.errors} erro(s)`
        });
        notifyJobListeners();

        if (i < targetPages.length - 1 && !bgTask.isStopped()) {
          const paceMs = getBackgroundPacingDelayMs(activeInst);
          await bgTask.sleepWithControls(paceMs, {
            cooldownReason: `Ritmo seguro (${activeInst === 'pro' ? 'Pro' : 'Free'}): aguardando ${Math.max(1, Math.round(paceMs / 1000))}s...`
          });
        }
      }

      if (!bgTask.isStopped()) {
        const msg = `OCR via IA concluído para "${title}": ${jobState.ok}/${targetPages.length} pág. salvas no índice local.`;
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = msg;
        activeBgTask = null;
        bgTask.finish(msg);
        eventBus.emit(EVENTS.TOAST, msg);
        notifyJobListeners();
      }
    } catch (err) {
      if (err && err.code === 'ABORTED') {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `OCR via IA parado em ${jobState.done}/${jobState.target}.`;
        activeBgTask = null;
        notifyJobListeners();
        return;
      }
      const msg = (err && err.message) || 'Erro na recuperação OCR via IA.';
      jobState.running = false;
      jobState.paused = false;
      jobState.currentTitle = '';
      jobState.statusMsg = msg;
      activeBgTask = null;
      bgTask.fail(msg);
      eventBus.emit(EVENTS.TOAST, msg);
      notifyJobListeners();
    } finally {
      closePdfBook().catch(() => {});
    }
  })();

  return true;
}

// FIM library-pdf-ocr-audit-engine.js

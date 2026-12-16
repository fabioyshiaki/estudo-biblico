/**
 * Motor de Auditoria Off-line (somente DETECÇÃO) e Correção via IA gratuita
 * para PDFs da Biblioteca (v6.5). O tablet só detecta texto vertical, páginas
 * duplas e sem OCR; a CORREÇÃO é somente pela IA gratuita (contrato 4.7).
 * A correção geométrica local foi desligada: cortava páginas simples ao meio.
 * - Nunca altera arquivos .pdf originais do usuário.
 * - Suporta acervos acima de 8.000 PDFs (até 200.000 itens).
 * - No APK Android, a Auditoria Off-line (`startOfflinePdfAuditScan`) roda em thread Java nativa
 *   dentro do `AiBackgroundService`, continuando sem pausar ao sair do app ou desligar a tela.
 * - Fila única "Enviar p/ IA": texto vertical, páginas duplas, sem OCR e
 *   falhas do OCR off-line entram na mesma fila de correção por IA gratuita.
 * - Os antigos lotes locais (vertical/duplas/OCR off-line) estão desligados.
 */

import { appLogger } from '../core/logger.js';
import { eventBus, EVENTS } from '../core/events.js';
import { callGeminiGenerateContent } from './gemini-client.js';
import {
  getGeminiConfig,
  getBackgroundPacingDelayMs,
  isFreeAvailableNow,
  getDailyUsageSnapshot,
  getModelMeta,
  FREE_TIER_MODELS
} from './gemini-config.js';
import {
  startBackgroundTask,
  pauseBackgroundTask,
  resumeBackgroundTask,
  stopBackgroundTask
} from './ai-background-controller.js';
import {
  isNativePdfAuditAvailable,
  bindNativeAuditUpdateListener,
  startNativePdfAudit,
  pauseNativePdfAudit,
  resumeNativePdfAudit,
  stopNativePdfAudit,
  getNativePdfAuditStatus,
  isBatteryOptimizationIgnored,
  requestIgnoreBatteryOptimizations
} from './ai-background-native.js';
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
  getAiTranscribedPages,
  getPdfFailedPages,
  saveAiOcrPageText,
  createAiCorrectedPdf,
  getEffectivePdfOutputDir
} from '../formats/library-pdf-ocr-service.js';

const AI_OCR_SYSTEM_PROMPT = [
  'Você é um transcritor OCR de alta precisão para livros teológicos, acadêmicos e bíblicos.',
  'Transcreva fielmente TODO o texto legível visível na imagem desta página, preservando idiomas originais (português, grego politônico, hebraico com ou sem vogais, aramaico, latim, inglês etc.), acentuação, parágrafos e notas de rodapé.',
  'Regras obrigatórias:',
  '1. Retorne APENAS o texto transcrito puro (sem explicações, sem comentários, sem cercas de código Markdown).',
  '2. Não invente palavras nem resuma o conteúdo.',
  '3. Mantenha quebras de linha naturais entre títulos, parágrafos e itens de lista.',
  '4. Se a página for puramente em branco ou tiver apenas uma ilustração sem texto legível, responda exatamente: [PAGINA_SEM_TEXTO]',
  '5. Se o texto estiver na vertical, deitado ou invertido, transcreva já na orientação correta de leitura, como se a página estivesse em pé.',
  '6. Se a imagem mostrar duas páginas lado a lado (livro aberto), transcreva primeiro a página da esquerda inteira, depois uma linha contendo exatamente [[NOVA_PAGINA]], e então a página da direita inteira. Nunca misture as duas páginas.'
].join('\n');

const BATTERY_OPT_PROMPT_KEY = 'estudo_biblico_battery_opt_prompted_v1';
const AUDIT_FILE_TIMEOUT_MS = 60_000;

function withFileTimeout(promise, timeoutMs, label = 'processamento do PDF') {
  let timerId = null;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = window.setTimeout(() => {
      const err = new Error(`Tempo limite de espera (${Math.round(timeoutMs / 1000)}s) excedido em ${label}. Arquivo pulado.`);
      err.code = 'FILE_TIMEOUT';
      reject(err);
    }, Math.max(5000, Number(timeoutMs) || 60000));
  });
  return Promise.race([
    Promise.resolve(promise).finally(() => {
      if (timerId !== null) window.clearTimeout(timerId);
    }),
    timeoutPromise
  ]);
}

const NATIVE_AUDIT_BG_KIND = 'pdf_ocr_audit_native';
const FETCH_PAGE_SIZE = 200;
const MAX_FETCH_BATCHES = 1000; // Cobre até 200.000 PDFs no catálogo

const jobState = {
  running: false,
  paused: false,
  mode: '',          // '' | 'audit' | 'ocr_batch' | 'vertical_fix_batch' | 'split_spreads_batch' | 'layout_fix_batch' | 'ai_ocr'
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
let nativeAuditActive = false;
let nativeHooksInstalled = false;
let syncingFromNative = false;
let lastNativeUpdateSeqSeen = 0;
let lastNativeFinishedAtHandled = 0;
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
  ensureNativeAuditHooks();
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

// ============================================================================
// SINCRONIZAÇÃO COM O WORKER NATIVO DA AUDITORIA OFF-LINE (FOREGROUND SERVICE)
// ============================================================================

function ensureNativeAuditBgTaskAttached(title, total) {
  if (activeBgTask && nativeAuditActive) return activeBgTask;

  nativeAuditActive = true;
  const bgTask = startBackgroundTask({
    title: String(title || 'Auditoria Off-line (OCR, Vertical & Duplas)'),
    kind: NATIVE_AUDIT_BG_KIND,
    instance: 'free',
    total: Math.max(0, Number(total) || 0),
    detail: 'Executando nativamente em 2º plano (continua com a tela desligada • 0 tokens IA).',
    canPause: true,
    onPause: () => {
      jobState.paused = true;
      jobState.statusMsg = 'Auditoria off-line pausada.';
      if (!syncingFromNative && nativeAuditActive) {
        pauseNativePdfAudit().catch(() => {});
      }
      notifyJobListeners();
    },
    onResume: () => {
      jobState.paused = false;
      jobState.statusMsg = 'Retomando auditoria off-line...';
      if (!syncingFromNative && nativeAuditActive) {
        resumeNativePdfAudit().catch(() => {});
      }
      notifyJobListeners();
    },
    onStop: () => {
      const wasNative = nativeAuditActive;
      nativeAuditActive = false;
      jobState.running = false;
      jobState.paused = false;
      jobState.statusMsg = `Auditoria parada em ${jobState.done}/${jobState.target}.`;
      jobState.currentTitle = '';
      activeBgTask = null;
      if (!syncingFromNative && wasNative) {
        stopNativePdfAudit().catch(() => {});
      }
      notifyJobListeners();
    }
  });

  activeBgTask = bgTask;
  return bgTask;
}

function applyNativeAuditSnapshot(snap, { fromManualSync = false } = {}) {
  if (!snap || typeof snap !== 'object') return;

  const isRunning = Boolean(snap.running);
  const isPaused = Boolean(snap.paused);
  const total = Math.max(0, Number(snap.total ?? snap.target) || 0);
  const done = Math.max(0, Number(snap.done) || 0);
  const finishedAt = Number(snap.finishedAt) || 0;

  if (!isRunning && !nativeAuditActive) {
    if (!fromManualSync || finishedAt <= 0 || finishedAt === lastNativeFinishedAtHandled) {
      return;
    }
    lastNativeFinishedAtHandled = finishedAt;
    jobState.done = done;
    jobState.target = total;
    jobState.ok = Math.max(0, Number(snap.ok) || 0);
    jobState.needsAiCount = Math.max(0, Number(snap.needsAiCount) || 0);
    jobState.errors = Math.max(0, Number(snap.errors) || 0);
    jobState.statusMsg = String(snap.statusMsg || '');
    if (Array.isArray(snap.recentLogs)) {
      jobState.recentLogs = snap.recentLogs.slice(0, 30);
    }
    notifyJobListeners();
    return;
  }

  const prevPaused = jobState.paused;

  jobState.mode = isRunning ? 'audit' : jobState.mode;
  jobState.running = isRunning;
  jobState.paused = isRunning && isPaused;
  jobState.done = done;
  jobState.target = total;
  jobState.ok = Math.max(0, Number(snap.ok) || 0);
  jobState.needsAiCount = Math.max(0, Number(snap.needsAiCount) || 0);
  jobState.errors = Math.max(0, Number(snap.errors) || 0);
  jobState.currentTitle = isRunning ? String(snap.currentTitle || '') : '';
  jobState.statusMsg = String(snap.statusMsg || '');
  jobState.activeInstance = 'free';

  if (Array.isArray(snap.recentLogs)) {
    jobState.recentLogs = snap.recentLogs.slice(0, 30);
  }

  const nativeUpdSeq = Number(snap.lastAuditUpdateSeq) || 0;
  if (snap.lastAuditUpdate && snap.lastAuditUpdate.path && nativeUpdSeq > lastNativeUpdateSeqSeen) {
    lastNativeUpdateSeqSeen = nativeUpdSeq;
    recordLiveAuditUpdate(snap.lastAuditUpdate.path, snap.lastAuditUpdate);
  }

  if (isRunning) {
    const bgTask = ensureNativeAuditBgTaskAttached(snap.title, total);
    syncingFromNative = true;
    try {
      bgTask.update({
        done,
        total,
        currentItem: jobState.currentTitle,
        detail: jobState.statusMsg
      });
      if (isPaused && !prevPaused) {
        pauseBackgroundTask();
      } else if (!isPaused && prevPaused) {
        resumeBackgroundTask();
      }
    } finally {
      syncingFromNative = false;
    }
    notifyJobListeners();
    return;
  }

  const bgToClose = activeBgTask;
  const finishReason = String(snap.finishReason || 'completed');
  const finalMsg = String(snap.statusMsg || `Auditoria off-line concluída (${done}/${total}).`);
  if (finishedAt > 0) {
    lastNativeFinishedAtHandled = finishedAt;
  }

  nativeAuditActive = false;
  activeBgTask = null;
  jobState.running = false;
  jobState.paused = false;
  jobState.currentTitle = '';

  if (bgToClose) {
    syncingFromNative = true;
    try {
      if (finishReason === 'stopped') {
        stopBackgroundTask();
      } else if (finishReason === 'error') {
        bgToClose.fail(finalMsg);
      } else {
        bgToClose.finish(finalMsg);
      }
    } finally {
      syncingFromNative = false;
    }
  }

  if (finishReason !== 'stopped' && finalMsg) {
    eventBus.emit(EVENTS.TOAST, finalMsg);
  }
  notifyJobListeners();
}

export async function syncNativePdfAuditStatus() {
  if (!isNativePdfAuditAvailable()) return null;
  const snap = await getNativePdfAuditStatus();
  if (snap) {
    applyNativeAuditSnapshot(snap, { fromManualSync: true });
  }
  return snap;
}

function ensureNativeAuditHooks() {
  if (nativeHooksInstalled) return;
  nativeHooksInstalled = true;

  if (!isNativePdfAuditAvailable()) return;

  bindNativeAuditUpdateListener((snap) => {
    applyNativeAuditSnapshot(snap, { fromManualSync: false });
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        syncNativePdfAuditStatus().catch(() => {});
      }
    });
  }

  syncNativePdfAuditStatus().catch(() => {});
}

async function promptBatteryExemptionOnceIfNeeded(queueLength) {
  if (queueLength < 10 || typeof localStorage === 'undefined') return;
  try {
    if (localStorage.getItem(BATTERY_OPT_PROMPT_KEY) === '1') return;
    const ignored = await isBatteryOptimizationIgnored();
    if (ignored) {
      localStorage.setItem(BATTERY_OPT_PROMPT_KEY, '1');
      return;
    }
    localStorage.setItem(BATTERY_OPT_PROMPT_KEY, '1');
    await requestIgnoreBatteryOptimizations();
  } catch (err) {
    // ignora caso o sistema bloqueie a tela de bateria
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
  if (!activeBgTask) {
    if (nativeAuditActive) {
      nativeAuditActive = false;
      stopNativePdfAudit().catch(() => {});
      return true;
    }
    return false;
  }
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
  ensureNativeAuditHooks();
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
    ready: 0,
    digital: 0,
    ocrCached: 0,
    needsOcr: 0,
    needsAi: 0,
    unchecked: 0,
    pendingRotationCheck: 0,
    pendingAuditTotal: 0,
    hasSpread: 0,
    needsRotation: 0,
    needsLayoutFix: 0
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
    } else if (status === 'unchecked') {
      counts.unchecked++;
    }

    if (audit && status !== 'unchecked' && !rotationChecked) {
      counts.pendingRotationCheck++;
    }
    if (hasSpread) counts.hasSpread++;
    if (needsRotation) counts.needsRotation++;
    if (needsLayoutFix) counts.needsLayoutFix++;
    // Fila única de correção por IA gratuita.
    const aiQueue = status === 'needs_ai' || status === 'needs_ocr' || needsLayoutFix;
    if (aiQueue) counts.needsAi++;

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
      aiQueue,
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
// 1. VARREDURA OFF-LINE DE AUDITORIA (OCR + TEXTO VERTICAL + PÁGINAS DUPLAS)
// ============================================================================

export async function startOfflinePdfAuditScan({
  personalFilter = '',
  searchQuery = '',
  forceRefresh = false,
  onlyRecheckOld = false
} = {}) {
  ensureNativeAuditHooks();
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
    const oldPending = items.filter((b) => b.audit && b.ocrStatus !== 'unchecked' && !b.rotationChecked);
    const brandNew = items.filter((b) => !b.audit || b.ocrStatus === 'unchecked');
    queue = [...oldPending, ...brandNew];
  }

  if (!queue.length) {
    eventBus.emit(EVENTS.TOAST, 'Todos os PDFs deste filtro já foram verificados. Use "Reverificar todos" se quiser reanalisar.');
    return false;
  }

  const taskTitle = forceRefresh
    ? 'Reverificar PDFs (Texto Vertical & Duplas)'
    : (onlyRecheckOld ? 'Reverificar Texto Vertical (PDFs)' : 'Auditoria Off-line (OCR, Vertical & Duplas)');

  if (isNativePdfAuditAvailable()) {
    const nativeItems = queue.map((book, idx) => ({
      path: String(book.path || ''),
      title: String(book.title || book.fileName || `PDF ${idx + 1}`),
      forceRefresh: Boolean(forceFlag || !book.rotationChecked),
      pageCount: Number(book.auditPageCount) || 0
    }));

    try {
      const startRes = await startNativePdfAudit({
        title: taskTitle,
        items: nativeItems
      });

      if (startRes && startRes.alreadyRunning && startRes.snapshot) {
        applyNativeAuditSnapshot(startRes.snapshot, { fromManualSync: true });
        return true;
      }

      if (startRes && startRes.started) {
        lastNativeUpdateSeqSeen = 0;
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
        jobState.statusMsg = forceRefresh
          ? 'Reverificando texto vertical, páginas duplas e OCR em 2º plano (0 tokens IA)...'
          : 'Iniciando auditoria off-line nativa em 2º plano (continua com tela desligada)...';
        jobState.activeInstance = 'free';
        jobState.sessionTokens = 0;
        jobState.recentLogs = [];

        ensureNativeAuditBgTaskAttached(taskTitle, queue.length);
        notifyJobListeners();
        promptBatteryExemptionOnceIfNeeded(queue.length);
        return true;
      }
    } catch (nativeErr) {
      appLogger.warn('PDF_AUDIT', 'Fallback para auditoria JS após falha ao iniciar worker nativo', nativeErr);
    }
  }

  // Fallback JS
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
  jobState.statusMsg = forceRefresh
    ? 'Reverificando texto vertical, páginas duplas e OCR (0 tokens IA)...'
    : 'Iniciando auditoria off-line de OCR, texto vertical e páginas duplas (0 tokens IA)...';
  jobState.activeInstance = 'free';
  jobState.sessionTokens = 0;
  jobState.recentLogs = [];

  const bgTask = startBackgroundTask({
    title: taskTitle,
    kind: 'pdf_ocr_audit',
    instance: 'free',
    total: queue.length,
    detail: 'Verificando texto/OCR, texto na vertical e páginas duplas (0 tokens IA)...',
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
    let foundVertical = 0;
    let foundSpreads = 0;
    try {
      for (let i = 0; i < queue.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;

        const book = queue[i];
        const title = book.title || book.fileName || `PDF ${i + 1}`;
        const shouldForce = forceFlag || !book.rotationChecked;

        jobState.currentTitle = title;
        jobState.statusMsg = `Verificando ${i + 1}/${queue.length} (OCR + vertical + duplas • 0 tokens)...`;
        bgTask.update({
          done: i,
          total: queue.length,
          currentItem: title,
          detail: jobState.statusMsg
        });
        notifyJobListeners();

        try {
          const res = await withFileTimeout(
            auditPdfOffline(book.path, { forceRefresh: shouldForce }),
            AUDIT_FILE_TIMEOUT_MS,
            `auditoria de "${title}"`
          );
          const st = (res && res.ocrStatus) || 'unknown';
          const needsRot = Boolean(res && res.needsRotation);
          const hasSpread = Boolean(res && res.hasSpreadPages);
          jobState.ok++;
          if (st === 'needs_ai') jobState.needsAiCount++;
          if (needsRot) foundVertical++;
          if (hasSpread) foundSpreads++;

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
          if (needsRot) tags.push(`Vertical (~${res.rotatedPagesCount || 1} pág.)`);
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
          detail: `${jobState.ok} analisado(s) • ${foundVertical} vertical • ${foundSpreads} duplas • ${jobState.needsAiCount} p/ IA`
        });
        notifyJobListeners();
      }

      if (!bgTask.isStopped()) {
        const msg = `Auditoria off-line concluída: ${jobState.ok} PDF(s), ${foundVertical} texto vertical, ${foundSpreads} páginas duplas, ${jobState.needsAiCount} p/ IA.`;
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
// 2. CORREÇÃO LOCAL DESLIGADA (NADA PELO TABLET)
// O OCR local em lote e a correção geométrica (girar vertical / separar
// duplas) foram desligados a pedido do usuário: a correção geométrica cortava
// páginas simples verticais ao meio. O tablet só DETECTA (auditoria off-line,
// 0 tokens); texto vertical, páginas duplas e sem OCR são corrigidos somente
// pela IA gratuita, na fila única "Enviar p/ IA" (seção 4).
// ============================================================================

const LOCAL_FIX_DISABLED_MSG =
  'Correção pelo tablet desligada. Texto vertical, páginas duplas e sem OCR são corrigidos somente pela IA gratuita, na fila "Enviar p/ IA".';

export async function startOfflineOcrBatch() {
  eventBus.emit(EVENTS.TOAST, LOCAL_FIX_DISABLED_MSG);
  return false;
}

export async function startFixOrientationAndSpreadsBatch() {
  eventBus.emit(EVENTS.TOAST, LOCAL_FIX_DISABLED_MSG);
  return false;
}

export async function startFixVerticalTextBatch() {
  eventBus.emit(EVENTS.TOAST, LOCAL_FIX_DISABLED_MSG);
  return false;
}

export async function startSplitDoublePagesBatch() {
  eventBus.emit(EVENTS.TOAST, LOCAL_FIX_DISABLED_MSG);
  return false;
}

// ============================================================================
// 4. RECUPERAÇÃO OCR VIA IA — SOMENTE CRÉDITOS GRATUITOS (FREE TIER)
// Contrato de custo zero: este fluxo NUNCA usa a Instância Pro (paga), nem
// como contingência. Sem chave gratuita, ou com a cota gratuita esgotada,
// o processo para com mensagem clara em pt-BR.
// ============================================================================

const AI_OCR_FREE_ONLY_MSG = 'OCR por IA usa somente créditos gratuitos (Free Tier) e nunca a Instância Pro paga.';

/**
 * Garante que só a instância gratuita pode ser usada neste fluxo.
 * Retorna { ok, reason } — sem chave gratuita ativa, nada é enviado.
 */
function checkFreeOnlyAvailable() {
  const freeCheck = isFreeAvailableNow();
  if (!freeCheck.ok) {
    return {
      ok: false,
      reason: freeCheck.inCooldown
        ? `Cota gratuita em espera temporária. ${AI_OCR_FREE_ONLY_MSG} Aguarde e tente de novo.`
        : `Nenhuma chave gratuita (Free Tier) configurada ou ativa em Configurações → IA. ${AI_OCR_FREE_ONLY_MSG} Configure a chave gratuita para continuar sem gastar.`
    };
  }
  return { ok: true, reason: '' };
}

function resolveFreeOcrModel(modelId = '') {
  const cfg = getGeminiConfig();
  const wanted = modelId || (cfg.routingMode && cfg.routingMode !== 'auto' ? cfg.routingMode : 'gemini-3.5-flash-lite');
  // Só modelos com Free Tier conhecido; qualquer outro cai no mais econômico.
  return FREE_TIER_MODELS.some((m) => m.id === wanted) ? wanted : 'gemini-3.5-flash-lite';
}

/**
 * Limite diário gratuito já pré-estabelecido no app para este modelo,
 * descontada a reserva de fundo configurada (bgReserveFreePct).
 * Retorna { usedToday, capToday, dailyLimit }.
 */
function getFreeDailyQuotaState(modelId) {
  const cfg = getGeminiConfig();
  const meta = getModelMeta(modelId);
  const dailyLimit = Math.max(10, Number(meta && meta.estDailyLimit) || 500);
  const reservePct = Math.max(0, Math.min(80, Number(cfg.bgReserveFreePct) || 0));
  const capToday = Math.max(1, Math.floor(dailyLimit * (1 - reservePct / 100)));
  const snap = getDailyUsageSnapshot();
  const freeBucket = (snap && snap.byInstance && snap.byInstance.free) || {};
  const modelBucket = (freeBucket.byModel && freeBucket.byModel[modelId]) || null;
  const usedToday = Math.max(0, Number(modelBucket && modelBucket.requests) || 0);
  return { usedToday, capToday, dailyLimit };
}

function bookNeedsFullAiTranscription(book) {
  return Boolean(
    book && (book.needsRotation || book.hasSpreadPages || book.needsLayoutFix ||
      book.ocrStatus === 'needs_ocr')
  );
}

/**
 * Páginas-alvo da IA. Livro com texto vertical, páginas duplas ou sem OCR:
 * transcrição do livro INTEIRO (retomando das páginas já feitas pela IA em
 * rodadas anteriores, respeitando o teto por rodada), para gerar o PDF
 * corrigido ao completar. Livro só com falhas pontuais (needs_ai): apenas as
 * páginas que falharam, para recuperar o texto no índice local.
 */
async function resolveAiOcrTargetPages(book, maxPagesLimit) {
  const cap = Math.max(1, Math.min(80, Number(maxPagesLimit) || 40));
  const fullBook = bookNeedsFullAiTranscription(book);
  let totalBookPages = Math.max(0, Number(book && book.auditPageCount) || 0);
  if (!totalBookPages) {
    const pdfInfo = await openPdfBook(book.path);
    totalBookPages = Math.max(0, Number(pdfInfo && pdfInfo.pageCount) || 0);
  }

  if (fullBook) {
    let done = new Set();
    try {
      const res = await getAiTranscribedPages(book.path);
      const nums = Array.isArray(res && res.pageNumbers) ? res.pageNumbers : [];
      done = new Set(nums.map((n) => Math.trunc(Number(n))).filter((n) => n >= 1));
    } catch (err) {
      done = new Set();
    }
    const pending = [];
    for (let pg = 1; pg <= totalBookPages; pg++) {
      if (!done.has(pg)) pending.push(pg);
    }
    return {
      targetPages: pending.slice(0, cap),
      totalBookPages,
      fullBook: true,
      alreadyDone: done.size,
      pendingTotal: pending.length
    };
  }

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
  if (!targetPages.length && totalBookPages > 0) {
    const upto = Math.min(totalBookPages, cap);
    for (let pg = 1; pg <= upto; pg++) targetPages.push(pg);
    return { targetPages, totalBookPages, fullBook: false, alreadyDone: 0, pendingTotal: targetPages.length };
  }
  return {
    targetPages: targetPages.slice(0, cap),
    totalBookPages,
    fullBook: false,
    alreadyDone: 0,
    pendingTotal: targetPages.length
  };
}

/**
 * Núcleo reutilizável: transcreve as páginas pendentes de UM livro usando
 * somente a instância gratuita. Usado pelo envio individual e pelo lote.
 * Retorna { ok, errors, tokens, quotaStop, quotaReason }.
 * quotaStop=true quando a cota gratuita acabou (teto diário local ou 429
 * persistente): quem chama deve parar o lote inteiro, sem tentar a Pro.
 */
async function runAiOcrForBook(book, bgTask, {
  modelId,
  maxPagesLimit = 40,
  bookLabel = '',
  onPageProgress = null
} = {}) {
  const title = book.title || book.fileName || 'PDF';
  const plan = await resolveAiOcrTargetPages(book, maxPagesLimit);
  const targetPages = plan.targetPages;
  const result = {
    ok: 0, errors: 0, tokens: 0, quotaStop: false, quotaReason: '',
    totalPages: targetPages.length, totalBookPages: plan.totalBookPages,
    fullBook: plan.fullBook, alreadyDone: plan.alreadyDone,
    pendingTotal: plan.pendingTotal, correctedPdf: null
  };
  if (!targetPages.length) {
    // Nada pendente nesta rodada: tenta fechar o PDF corrigido se o livro
    // inteiro já foi transcrito pela IA em rodadas anteriores.
    if (plan.fullBook && plan.totalBookPages > 0) {
      result.correctedPdf = await tryCreateAiCorrectedPdf(book, plan.totalBookPages);
    }
    return result;
  }

  for (let i = 0; i < targetPages.length; i++) {
    await bgTask.waitIfPaused();
    if (bgTask.isStopped()) {
      const ab = new Error('Interrompido pelo usuário.');
      ab.code = 'ABORTED';
      throw ab;
    }

    // Trava de custo zero conferida antes de CADA página:
    // 1) chave gratuita ativa; 2) teto diário gratuito (com a reserva já configurada).
    const freeCheck = checkFreeOnlyAvailable();
    if (!freeCheck.ok) {
      result.quotaStop = true;
      result.quotaReason = freeCheck.reason;
      return result;
    }
    const quota = getFreeDailyQuotaState(modelId);
    if (quota.usedToday >= quota.capToday) {
      result.quotaStop = true;
      result.quotaReason = `Limite diário gratuito atingido para hoje (${quota.usedToday}/${quota.capToday} requisições, já descontada a reserva configurada). ${AI_OCR_FREE_ONLY_MSG} Continue amanhã ou aumente a reserva em Configurações → IA.`;
      return result;
    }

    const pageNum = targetPages[i];
    jobState.statusMsg = `OCR por IA (gratuito)${bookLabel ? ` • ${bookLabel}` : ''}: página ${pageNum} (${i + 1}/${targetPages.length})...`;
    bgTask.update({
      instance: 'free',
      currentItem: `${title} • Pág. ${pageNum}`,
      detail: jobState.statusMsg
    });
    if (typeof onPageProgress === 'function') onPageProgress(i, targetPages.length);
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
            modelId,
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
            // CUSTO ZERO: força somente a instância gratuita; sem fallback para a Pro.
            forceInstance: 'free',
            callerSource: 'library_ocr_ai_free',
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
        // Defesa extra: se algo responder fora da instância gratuita, não salva e para.
        if (aiRes.instance && aiRes.instance !== 'free') {
          result.quotaStop = true;
          result.quotaReason = `Resposta fora da instância gratuita detectada e descartada. ${AI_OCR_FREE_ONLY_MSG}`;
          return result;
        }
        const u = aiRes.usageMetadata || {};
        const tok = Number(u.totalTokenCount) || ((Number(u.promptTokenCount) || 0) + (Number(u.candidatesTokenCount) || 0));
        result.tokens += tok;
        jobState.sessionTokens += tok;
        jobState.activeInstance = 'free';

        const rawText = String(aiRes.text || '').trim();
        const finalText = rawText === '[PAGINA_SEM_TEXTO]' ? '' : rawText;
        const boxesJson = buildSyntheticBoxesFromLines(finalText);
        await saveAiOcrPageText(book.path, pageNum, finalText, { boxesJson });

        result.ok++;
        bgTask.update({ instance: 'free', addTokens: tok });
        pushJobLog({
          ok: true,
          title: `${title} • Página ${pageNum}`,
          detail: finalText ? `${finalText.length} caracteres transcritos [Gratuito]` : 'Sem texto visível'
        });
      }
    } catch (pageErr) {
      if (pageErr && pageErr.code === 'ABORTED') throw pageErr;
      const status = Number(pageErr && pageErr.status) || 0;
      // Cota gratuita esgotada no servidor: para tudo, sem tentar instância paga.
      if (status === 429 || status === 402) {
        result.quotaStop = true;
        result.quotaReason = `Cota gratuita esgotada por agora (HTTP ${status}). ${AI_OCR_FREE_ONLY_MSG} Tente de novo mais tarde ou amanhã.`;
        pushJobLog({ ok: false, title: `${title} • Página ${pageNum}`, detail: result.quotaReason });
        return result;
      }
      result.errors++;
      const msg = (pageErr && pageErr.message) || 'Falha na página.';
      pushJobLog({ ok: false, title: `${title} • Página ${pageNum}`, detail: msg });
    }

    if (i < targetPages.length - 1 && !bgTask.isStopped()) {
      const paceMs = getBackgroundPacingDelayMs('free');
      await bgTask.sleepWithControls(paceMs, {
        cooldownReason: `Ritmo seguro gratuito: aguardando ${Math.max(1, Math.round(paceMs / 1000))}s...`
      });
    }
  }
  if (plan.fullBook && plan.totalBookPages > 0 && !bgTask.isStopped()) {
    result.correctedPdf = await tryCreateAiCorrectedPdf(book, plan.totalBookPages);
  }
  return result;
}

/**
 * Gera o PDF corrigido na pasta escolhida quando a transcrição da IA está
 * completa; se incompleta, apenas registra o progresso (sem PDF parcial,
 * sem ocultar o original). Nunca usa correção geométrica local.
 */
async function tryCreateAiCorrectedPdf(book, totalBookPages) {
  try {
    const res = await createAiCorrectedPdf(book.path, {
      title: book.title || book.fileName || '',
      totalPages: totalBookPages,
      outputDir: getEffectivePdfOutputDir(),
      categoryPath: book.categoryPath || ''
    });
    if (res && res.created) {
      jobState.catalogMutatedSeq += 1;
      await markPdfAuditStatus(book.path, {
        ocrStatus: 'ocr_cached',
        note: `PDF corrigido pela IA gratuita salvo em: ${res.fileName || ''}. Original preservado no tablet e oculto nas listas da Biblioteca.`,
        clearSpread: true,
        clearRotation: true
      }).catch(() => null);
      recordLiveAuditUpdate(book.path, {
        ocrStatus: 'ocr_cached',
        hasSpreadPages: false,
        spreadPagesCount: 0,
        needsRotation: false,
        rotatedPagesCount: 0,
        rotationChecked: true,
        failedPages: 0,
        pageCount: totalBookPages,
        note: `PDF corrigido pela IA gratuita salvo em: ${res.fileName || ''}.`
      });
      pushJobLog({
        ok: true,
        title: book.title || book.fileName || 'PDF',
        detail: `PDF corrigido pela IA salvo na pasta de destino (${res.outputPages || totalBookPages} pág.)`
      });
    }
    return res;
  } catch (err) {
    const msg = (err && err.message) || 'Falha ao gerar o PDF corrigido.';
    pushJobLog({ ok: false, title: book.title || book.fileName || 'PDF', detail: msg });
    return { created: false, error: msg };
  }
}

function beginAiOcrJob({ title, total, detail, modelId }) {
  jobState.running = true;
  jobState.paused = false;
  jobState.mode = 'ai_ocr';
  jobState.done = 0;
  jobState.target = total;
  jobState.ok = 0;
  jobState.skipped = 0;
  jobState.needsAiCount = 0;
  jobState.errors = 0;
  jobState.currentTitle = '';
  jobState.statusMsg = detail;
  jobState.activeInstance = 'free';
  jobState.sessionTokens = 0;
  jobState.recentLogs = [];

  const bgTask = startBackgroundTask({
    title,
    kind: 'pdf_ai_ocr_recovery',
    instance: 'free',
    modelId,
    total,
    detail,
    canPause: true,
    onPause: () => {
      jobState.paused = true;
      jobState.statusMsg = 'OCR por IA (gratuito) pausado.';
      notifyJobListeners();
    },
    onResume: () => {
      jobState.paused = false;
      jobState.statusMsg = 'Retomando OCR por IA (gratuito)...';
      notifyJobListeners();
    },
    onStop: () => {
      jobState.running = false;
      jobState.paused = false;
      jobState.statusMsg = `OCR por IA parado em ${jobState.done}/${jobState.target}.`;
      jobState.currentTitle = '';
      activeBgTask = null;
      notifyJobListeners();
    }
  });
  activeBgTask = bgTask;
  notifyJobListeners();
  return bgTask;
}

function finishAiOcrJob(bgTask, msg, { failed = false } = {}) {
  jobState.running = false;
  jobState.paused = false;
  jobState.currentTitle = '';
  jobState.statusMsg = msg;
  activeBgTask = null;
  if (failed) bgTask.fail(msg);
  else bgTask.finish(msg);
  eventBus.emit(EVENTS.TOAST, msg);
  notifyJobListeners();
}

export async function startAiOcrRecoveryForBook(book, {
  modelId = '',
  maxPagesLimit = 40
} = {}) {
  if (!book || !book.path || jobState.running) return false;
  const freeCheck = checkFreeOnlyAvailable();
  if (!freeCheck.ok) {
    eventBus.emit(EVENTS.TOAST, freeCheck.reason);
    return false;
  }

  const title = book.title || book.fileName || 'PDF';
  const chosenModel = resolveFreeOcrModel(modelId);

  let targetCount = 0;
  try {
    targetCount = (await resolveAiOcrTargetPages(book, maxPagesLimit)).targetPages.length;
  } catch (err) {
    eventBus.emit(EVENTS.TOAST, 'Não foi possível renderizar páginas deste PDF (pode estar protegido por senha ou corrompido).');
    return false;
  }
  if (!targetCount && !bookNeedsFullAiTranscription(book)) {
    eventBus.emit(EVENTS.TOAST, 'Nenhuma página pendente de correção por IA neste PDF.');
    return false;
  }
  // Livro de layout/sem OCR já todo transcrito: targetCount pode ser 0 e a
  // rodada só fecha o PDF corrigido (sem gastar cota).

  const bgTask = beginAiOcrJob({
    title: `Correção por IA (gratuito): ${title}`,
    total: Math.max(1, targetCount),
    detail: `Corrigindo ${targetCount} página(s) só com créditos gratuitos (texto vertical, duplas ou sem OCR)...`,
    modelId: chosenModel
  });
  jobState.currentTitle = title;
  jobState.statusMsg = `Enviando ${targetCount} página(s) para correção por IA gratuita...`;
  notifyJobListeners();

  (async () => {
    try {
      const res = await runAiOcrForBook(book, bgTask, {
        modelId: chosenModel,
        maxPagesLimit,
        onPageProgress: (i) => {
          jobState.done = i;
          bgTask.update({ done: i, total: targetCount });
        }
      });
      jobState.ok = res.ok;
      jobState.errors = res.errors;
      jobState.done = res.ok + res.errors;
      bgTask.update({ done: jobState.done, total: targetCount });

      if (bgTask.isStopped()) return;
      if (res.quotaStop) {
        finishAiOcrJob(bgTask, `${res.quotaReason} Salvas ${res.ok} página(s) de "${title}" antes de parar.`);
        return;
      }
      if (res.correctedPdf && res.correctedPdf.created) {
        finishAiOcrJob(bgTask, `PDF corrigido pela IA gratuita salvo para "${title}" na pasta de destino. O original continua no tablet, oculto nas listas da Biblioteca.`);
        return;
      }
      if (res.fullBook) {
        const doneTotal = (res.alreadyDone || 0) + res.ok;
        finishAiOcrJob(bgTask, `Correção por IA de "${title}" em andamento: ${doneTotal}/${res.totalBookPages} pág. transcritas. O PDF corrigido será gerado ao completar o livro (limite gratuito por rodada).`);
        return;
      }
      finishAiOcrJob(bgTask, `OCR por IA gratuito concluído para "${title}": ${res.ok}/${res.totalPages} pág. salvas no índice local.`);
    } catch (err) {
      if (err && err.code === 'ABORTED') {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `OCR por IA parado em ${jobState.done}/${jobState.target}.`;
        activeBgTask = null;
        notifyJobListeners();
        return;
      }
      finishAiOcrJob(bgTask, (err && err.message) || 'Erro na recuperação OCR por IA.', { failed: true });
    } finally {
      closePdfBook().catch(() => {});
    }
  })();

  return true;
}

/**
 * OCR por IA em lote para os livros da aba "Enviar p/ IA" (needs_ai).
 * Somente créditos gratuitos: para o lote inteiro quando a cota gratuita
 * acaba, sem nunca cair na Instância Pro. `limit` segue o limite de lote
 * já existente na tela (0 = contínuo/todos, ainda assim limitado pela cota).
 */
export async function startAiOcrRecoveryBatch({
  books = [],
  personalFilter = '',
  searchQuery = '',
  limit = 10,
  modelId = '',
  maxPagesLimit = 40
} = {}) {
  if (jobState.running) return false;
  const freeCheck = checkFreeOnlyAvailable();
  if (!freeCheck.ok) {
    eventBus.emit(EVENTS.TOAST, freeCheck.reason);
    return false;
  }

  let queue = Array.isArray(books) && books.length ? books.slice() : [];
  if (!queue.length) {
    const loaded = await loadPdfBooksWithAudit({ personalFilter, searchQuery });
    queue = loaded.items.filter((b) => b.aiQueue || b.ocrStatus === 'needs_ai' || b.ocrStatus === 'needs_ocr' || b.needsLayoutFix);
    const numericLimit = Number(limit);
    const isContinuous = numericLimit === 0 || limit === 'continuous' || limit === 'all';
    if (!isContinuous) {
      queue = queue.slice(0, Math.max(1, Math.min(200, numericLimit || 10)));
    }
  }

  if (!queue.length) {
    eventBus.emit(EVENTS.TOAST, 'Nenhum PDF aguardando correção por IA neste filtro.');
    return false;
  }

  const chosenModel = resolveFreeOcrModel(modelId);
  const quota = getFreeDailyQuotaState(chosenModel);
  if (quota.usedToday >= quota.capToday) {
    eventBus.emit(EVENTS.TOAST, `Limite diário gratuito já atingido hoje (${quota.usedToday}/${quota.capToday} requisições). ${AI_OCR_FREE_ONLY_MSG} Continue amanhã.`);
    return false;
  }

  const bgTask = beginAiOcrJob({
    title: 'Correção por IA em lote (gratuito)',
    total: queue.length,
    detail: `Corrigindo ${queue.length} livro(s) da fila "Enviar p/ IA" (vertical, duplas, sem OCR), só com créditos gratuitos...`,
    modelId: chosenModel
  });

  (async () => {
    let quotaReason = '';
    try {
      for (let i = 0; i < queue.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;

        const book = queue[i];
        const title = book.title || book.fileName || `PDF ${i + 1}`;
        jobState.currentTitle = title;
        jobState.statusMsg = `OCR por IA gratuito: livro ${i + 1}/${queue.length} — ${title}`;
        bgTask.update({
          done: i,
          total: queue.length,
          instance: 'free',
          currentItem: title,
          detail: jobState.statusMsg
        });
        notifyJobListeners();

        try {
          const res = await runAiOcrForBook(book, bgTask, {
            modelId: chosenModel,
            maxPagesLimit,
            bookLabel: `livro ${i + 1}/${queue.length}`
          });
          jobState.ok += res.ok;
          jobState.errors += res.errors;
          if (res.correctedPdf && res.correctedPdf.created) {
            // tryCreateAiCorrectedPdf já atualizou a auditoria e o catálogo.
          } else if (!res.fullBook && res.ok > 0 && res.errors === 0 && !res.quotaStop) {
            recordLiveAuditUpdate(book.path, {
              ocrStatus: 'ocr_cached',
              hasSpreadPages: Boolean(book.hasSpreadPages),
              spreadPagesCount: Number(book.spreadPagesCount) || 0,
              needsRotation: Boolean(book.needsRotation),
              rotatedPagesCount: Number(book.rotatedPagesCount) || 0,
              rotationChecked: Boolean(book.rotationChecked),
              failedPages: 0,
              pageCount: Number(book.auditPageCount) || 0,
              note: `OCR por IA gratuito concluído (${res.ok} pág. recuperada(s)).`
            });
          } else if (res.fullBook && res.ok > 0 && !res.quotaStop) {
            const doneTotal = (res.alreadyDone || 0) + res.ok;
            pushJobLog({
              ok: true,
              title,
              detail: `Transcrição por IA: ${doneTotal}/${res.totalBookPages} pág. (PDF corrigido ao completar)`
            });
          }
          if (res.quotaStop) {
            quotaReason = res.quotaReason;
            jobState.done = i + 1;
            break;
          }
        } catch (bookErr) {
          if (bookErr && bookErr.code === 'ABORTED') throw bookErr;
          jobState.errors++;
          pushJobLog({
            ok: false,
            title,
            detail: (bookErr && bookErr.message) || 'Falha ao recuperar este livro.'
          });
        }

        jobState.done = i + 1;
        bgTask.update({
          done: jobState.done,
          total: queue.length,
          detail: `${jobState.ok} página(s) recuperada(s) • ${jobState.errors} erro(s) • gratuito`
        });
        notifyJobListeners();
      }

      if (bgTask.isStopped()) return;
      if (quotaReason) {
        finishAiOcrJob(bgTask, `${quotaReason} Lote parado em ${jobState.done}/${queue.length} livro(s), com ${jobState.ok} página(s) salva(s).`);
        return;
      }
      finishAiOcrJob(bgTask, `Correção por IA gratuita em lote concluída: ${queue.length} livro(s), ${jobState.ok} página(s) transcrita(s), ${jobState.errors} erro(s).`);
    } catch (err) {
      if (err && err.code === 'ABORTED') {
        jobState.running = false;
        jobState.paused = false;
        jobState.currentTitle = '';
        jobState.statusMsg = `OCR por IA parado em ${jobState.done}/${jobState.target}.`;
        activeBgTask = null;
        notifyJobListeners();
        return;
      }
      finishAiOcrJob(bgTask, (err && err.message) || 'Erro no lote de OCR por IA.', { failed: true });
    } finally {
      closePdfBook().catch(() => {});
    }
  })();

  return true;
}

// FIM library-pdf-ocr-audit-engine.js

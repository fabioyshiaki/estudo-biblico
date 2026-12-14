/**
 * Motor de Auditoria Off-line de OCR, Texto Vertical (Orientação), Divisão de Páginas Duplas
 * em funções independentes e Recuperação OCR via IA para PDFs da Biblioteca (v6.4).
 * - Nunca altera arquivos .pdf originais do usuário.
 * - Suporta acervos acima de 8.000 PDFs (até 200.000 itens).
 * - No APK Android, a Auditoria Off-line (`startOfflinePdfAuditScan`) roda em thread Java nativa
 *   dentro do `AiBackgroundService`, continuando sem pausar ao sair do app ou desligar a tela.
 * - Separa completamente os lotes de:
 *   1. `startFixVerticalTextBatch` — Corrige somente PDFs com texto na vertical/rotacionado.
 *   2. `startSplitDoublePagesBatch` — Divide somente PDFs com páginas duplas ("livro aberto").
 * - Mantém `startFixOrientationAndSpreadsBatch` para retrocompatibilidade.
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

const BATTERY_OPT_PROMPT_KEY = 'estudo_biblico_battery_opt_prompted_v1';
const AUDIT_FILE_TIMEOUT_MS = 60_000;
const FIX_LAYOUT_FILE_TIMEOUT_MS = 135_000;
const OCR_BOOK_TIMEOUT_MS = 240_000;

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
        `Os ${allNeedsOcr.length} PDF(s) pendentes neste filtro têm texto vertical ou páginas duplas. Corrija-os primeiro ou desmarque a opção de pular.`
      );
      return false;
    }

    const numericLimit = Number(limit);
    const isContinuous = numericLimit === 0 || limit === 'continuous' || limit === 'all';
    queue = isContinuous
      ? eligible.slice()
      : eligible.slice(0, Math.max(1, Math.min(200, numericLimit || 10)));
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

        const preAudit = await withFileTimeout(
          auditPdfOffline(book.path, { forceRefresh: false }),
          AUDIT_FILE_TIMEOUT_MS,
          `pré-auditoria de "${title}"`
        ).catch(() => null);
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
          const res = await withFileTimeout(
            indexPdfBookForSearchWithControls(book.path, {
              bookTitle: title,
              totalPages: (preAudit && preAudit.pageCount) || book.auditPageCount || 0,
              useOcrFallback: true,
              externalBgTask: bgTask,
              onStep: (st) => {
                jobState.statusMsg = `Livro ${i + 1}/${queue.length} • Págs. ${st.startPage}–${st.endPage}/${st.pageCount} (OCR: ${st.ocrPages}${st.failedPages ? ` • Falhas: ${st.failedPages}` : ''})`;
                bgTask.update({ detail: jobState.statusMsg });
                notifyJobListeners();
              }
            }),
            OCR_BOOK_TIMEOUT_MS,
            `OCR de "${title}"`
          );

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
// 3. FUNÇÕES INDEPENDENTES EM LOTE: TEXTO VERTICAL × PÁGINAS DUPLAS (ORIGINAIS INTACTOS)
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
  const doOrient = Boolean(fixOrientation);
  const doSplit = Boolean(splitDoublePages);
  if (!doOrient && !doSplit) return false;
  if (jobState.running) return false;

  if (!isPdfGeometryAvailable()) {
    eventBus.emit(EVENTS.TOAST, 'Esta ferramenta de PDF está disponível apenas no APK Android instalado.');
    return false;
  }

  const onlyVertical = doOrient && !doSplit;
  const onlySpreads = !doOrient && doSplit;

  let queue = Array.isArray(books) && books.length ? books.slice() : [];
  if (!queue.length) {
    const loaded = await loadPdfBooksWithAudit({ personalFilter, searchQuery });
    const filtered = onlyVertical
      ? loaded.items.filter((b) => Boolean(b.needsRotation))
      : (onlySpreads
          ? loaded.items.filter((b) => Boolean(b.hasSpreadPages))
          : loaded.items.filter((b) => Boolean(b.needsRotation || b.hasSpreadPages)));
    const numericLimit = Number(limit);
    const isContinuous = numericLimit === 0 || limit === 'continuous' || limit === 'all';
    queue = isContinuous
      ? filtered.slice()
      : filtered.slice(0, Math.max(1, Math.min(200, numericLimit || 10)));
  }

  if (!queue.length) {
    const emptyMsg = onlyVertical
      ? 'Nenhum PDF com texto na vertical pendente neste filtro.'
      : (onlySpreads
          ? 'Nenhum PDF com páginas duplas pendente neste filtro.'
          : 'Nenhum PDF com texto vertical ou páginas duplas pendente neste filtro.');
    eventBus.emit(EVENTS.TOAST, emptyMsg);
    return false;
  }

  const modeId = onlyVertical
    ? 'vertical_fix_batch'
    : (onlySpreads ? 'split_spreads_batch' : 'layout_fix_batch');
  const taskTitle = onlyVertical
    ? 'Corrigir Texto Vertical (PDFs)'
    : (onlySpreads ? 'Dividir Páginas Duplas (PDFs)' : 'Corrigir Orientação & Duplas (PDFs)');
  const taskDetail = onlyVertical
    ? 'Girando páginas com texto na vertical/invertido para leitura em pé (originais intactos)...'
    : (onlySpreads
        ? 'Detectando calha central e separando folhas duplas em páginas simples (originais intactos)...'
        : 'Colocando páginas em pé e dividindo folhas duplas...');

  jobState.running = true;
  jobState.paused = false;
  jobState.mode = modeId;
  jobState.done = 0;
  jobState.target = queue.length;
  jobState.ok = 0;
  jobState.skipped = 0;
  jobState.needsAiCount = 0;
  jobState.errors = 0;
  jobState.currentTitle = '';
  jobState.statusMsg = taskDetail;
  jobState.activeInstance = 'free';
  jobState.sessionTokens = 0;
  jobState.recentLogs = [];

  const bgTask = startBackgroundTask({
    title: taskTitle,
    kind: modeId,
    instance: 'free',
    total: queue.length,
    detail: taskDetail,
    canPause: true,
    onPause: () => {
      jobState.paused = true;
      jobState.statusMsg = `${taskTitle} pausado.`;
      notifyJobListeners();
    },
    onResume: () => {
      jobState.paused = false;
      jobState.statusMsg = `Retomando ${taskTitle}...`;
      notifyJobListeners();
    },
    onStop: () => {
      jobState.running = false;
      jobState.paused = false;
      jobState.statusMsg = `Parado em ${jobState.done}/${jobState.target} (${jobState.ok} novo(s) PDF(s)).`;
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
        jobState.statusMsg = onlyVertical
          ? `Corrigindo texto vertical ${i + 1}/${queue.length}...`
          : (onlySpreads
              ? `Dividindo páginas duplas ${i + 1}/${queue.length}...`
              : `Corrigindo ${i + 1}/${queue.length}...`);
        bgTask.update({
          done: i,
          total: queue.length,
          currentItem: title,
          detail: jobState.statusMsg
        });
        notifyJobListeners();

        try {
          const res = await withFileTimeout(
            fixPdfOrientationAndSpreads(book.path, {
              fixOrientation: doOrient,
              splitDoublePages: doSplit,
              rightToLeft: Boolean(rightToLeft),
              registerInCatalog: true,
              categoryPath: book.categoryPath || ''
            }),
            FIX_LAYOUT_FILE_TIMEOUT_MS,
            `${taskTitle} ("${title}")`
          );

          if (res && res.created) {
            jobState.ok++;
            jobState.catalogMutatedSeq += 1;

            if (res.outputPath) {
              await withFileTimeout(
                auditPdfOffline(res.outputPath, { forceRefresh: true }),
                AUDIT_FILE_TIMEOUT_MS,
                `auditoria de "${res.fileName || title}"`
              ).catch(() => null);
            }

            const rotCnt = Number(res.rotatedPages) || 0;
            const splitCnt = Number(res.splitSourcePages) || 0;
            const detailSummary = onlyVertical
              ? `${rotCnt} página(s) girada(s) em pé`
              : (onlySpreads
                  ? `${res.originalPages} → ${res.outputPages} págs. (${splitCnt} dupla(s) separada(s))`
                  : `${res.originalPages} → ${res.outputPages} págs. • ${rotCnt} girada(s) • ${splitCnt} dupla(s)`);
            const note = `Novo PDF salvo em: ${res.fileName} (${detailSummary}).`;

            recordLiveAuditUpdate(book.path, {
              ocrStatus: book.ocrStatus || 'unchecked',
              hasSpreadPages: doSplit ? false : Boolean(book.hasSpreadPages),
              spreadPagesCount: doSplit ? 0 : (Number(book.spreadPagesCount) || 0),
              needsRotation: doOrient ? false : Boolean(book.needsRotation),
              rotatedPagesCount: doOrient ? 0 : (Number(book.rotatedPagesCount) || 0),
              rotationChecked: true,
              failedPages: Number(book.failedPages) || 0,
              pageCount: Number(res.originalPages) || book.auditPageCount || 0,
              note
            });
            pushJobLog({
              ok: true,
              title,
              detail: `Salvo (${detailSummary})`
            });
          } else {
            jobState.skipped++;
            recordLiveAuditUpdate(book.path, {
              ocrStatus: book.ocrStatus || 'unchecked',
              hasSpreadPages: doSplit ? false : Boolean(book.hasSpreadPages),
              spreadPagesCount: doSplit ? 0 : (Number(book.spreadPagesCount) || 0),
              needsRotation: doOrient ? false : Boolean(book.needsRotation),
              rotatedPagesCount: doOrient ? 0 : (Number(book.rotatedPagesCount) || 0),
              rotationChecked: true,
              failedPages: Number(book.failedPages) || 0,
              pageCount: book.auditPageCount || 0,
              note: (res && res.message) || 'Nenhum ajuste necessário.'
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
          jobState.needsAiCount++;
          const msg = (err && err.message) || 'Falha ao processar PDF.';
          const errNote = `Pulado por erro (${onlyVertical ? 'Texto Vertical' : (onlySpreads ? 'Páginas Duplas' : 'Ajuste')}): ${msg}`;
          appLogger.warn('PDF_LAYOUT_FIX_BATCH', `${title}: ${msg}`);

          // Marca o arquivo com erro no banco e retira da fila atual para continuar nos próximos PDFs
          await markPdfAuditStatus(book.path, {
            ocrStatus: 'needs_ai',
            note: errNote,
            clearSpread: doSplit,
            clearRotation: doOrient
          }).catch(() => null);
          recordLiveAuditUpdate(book.path, {
            ocrStatus: 'needs_ai',
            hasSpreadPages: doSplit ? false : Boolean(book.hasSpreadPages),
            spreadPagesCount: doSplit ? 0 : (Number(book.spreadPagesCount) || 0),
            needsRotation: doOrient ? false : Boolean(book.needsRotation),
            rotatedPagesCount: doOrient ? 0 : (Number(book.rotatedPagesCount) || 0),
            rotationChecked: true,
            failedPages: Math.max(1, Number(book.failedPages) || 0),
            pageCount: book.auditPageCount || 0,
            note: errNote
          });
          pushJobLog({
            ok: false,
            title,
            detail: `Pulado e marcado com erro: ${msg}`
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
        const msg = onlyVertical
          ? `Texto vertical corrigido: ${jobState.ok} novo(s) PDF(s) salvo(s), ${jobState.skipped} já corretos, ${jobState.errors} erro(s).`
          : (onlySpreads
              ? `Páginas duplas separadas: ${jobState.ok} novo(s) PDF(s) salvo(s), ${jobState.skipped} já simples, ${jobState.errors} erro(s).`
              : `Concluído: ${jobState.ok} novo(s) PDF(s) salvo(s), ${jobState.skipped} já corretos, ${jobState.errors} erro(s).`);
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
        jobState.statusMsg = `Parado em ${jobState.done}/${jobState.target}.`;
        activeBgTask = null;
        notifyJobListeners();
        return;
      }
      const msg = (err && err.message) || 'Erro ao processar PDFs em lote.';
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

/**
 * Função dedicada e independente: corrige SOMENTE PDFs com texto na vertical / invertido.
 */
export async function startFixVerticalTextBatch(options = {}) {
  return startFixOrientationAndSpreadsBatch({
    ...options,
    fixOrientation: true,
    splitDoublePages: false
  });
}

/**
 * Função dedicada e independente: divide SOMENTE PDFs com páginas duplas ("livro aberto").
 */
export async function startSplitDoublePagesBatch(options = {}) {
  return startFixOrientationAndSpreadsBatch({
    ...options,
    fixOrientation: false,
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

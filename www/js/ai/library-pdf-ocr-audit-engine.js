/**
 * Motor de Auditoria Off-line de OCR, OCR em Lote (0 tokens) e Recuperação OCR via IA
 * para os PDFs da Biblioteca (v6.1.1 — suporte a acervos acima de 8.000 PDFs).
 * - Nunca altera arquivos .pdf originais do usuário.
 * - Usa o controlador global de segundo plano (`ai-background-controller.js`) com
 *   Pausar / Retomar / Parar e notificação Android nativa (tela desligada).
 * - Pula automaticamente livros que já possuem texto digital ou OCR local concluído.
 * - Isola na fila `needs_ai` os PDFs cujas páginas não puderam ser lidas pelo OCR off-line
 *   e permite enviar somente as páginas com falha para a IA (Dual-Instance Pro/Free).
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
  listPdfAuditStatuses,
  indexPdfBookForSearchWithControls,
  getPdfFailedPages,
  saveAiOcrPageText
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
  mode: '',          // '' | 'audit' | 'ocr_batch' | 'ai_ocr'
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
  lastAuditUpdate: null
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
    ready: 0,       // digital + ocr_cached
    digital: 0,
    ocrCached: 0,
    needsOcr: 0,
    needsAi: 0,
    unchecked: 0,
    hasSpread: 0
  };

  const merged = books.map((book) => {
    const audit = auditMap.get(normalizePdfPathKey(book.path)) || null;
    const status = (audit && audit.ocrStatus) ? String(audit.ocrStatus) : 'unchecked';
    const hasSpread = Boolean(audit && audit.hasSpreadPages);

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
    if (hasSpread) counts.hasSpread++;

    return {
      ...book,
      audit,
      ocrStatus: status,
      hasSpreadPages: hasSpread,
      spreadPagesCount: Number(audit && audit.spreadPagesCount) || 0,
      failedPages: Number(audit && audit.failedPages) || 0,
      auditPageCount: Number(audit && audit.pageCount) || Number(book.totalPages) || 0,
      auditNote: String((audit && audit.note) || '')
    };
  });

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
// 1. VARREDURA OFF-LINE DE AUDITORIA (0 TOKENS IA)
// ============================================================================

export async function startOfflinePdfAuditScan({
  personalFilter = '',
  searchQuery = '',
  forceRefresh = false
} = {}) {
  if (jobState.running) return false;
  if (!isPdfGeometryAvailable()) {
    eventBus.emit(EVENTS.TOAST, 'A auditoria off-line de PDFs está disponível apenas no APK Android instalado.');
    return false;
  }

  const { items } = await loadPdfBooksWithAudit({ personalFilter, searchQuery });
  const queue = forceRefresh
    ? items
    : items.filter((b) => !b.audit || b.ocrStatus === 'unchecked');

  if (!queue.length) {
    eventBus.emit(EVENTS.TOAST, 'Todos os PDFs deste filtro já foram verificados off-line.');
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
  jobState.statusMsg = 'Iniciando auditoria off-line de PDFs (0 tokens IA)...';
  jobState.activeInstance = 'free';
  jobState.sessionTokens = 0;
  jobState.recentLogs = [];

  const bgTask = startBackgroundTask({
    title: 'Auditoria Off-line de PDFs (OCR)',
    kind: 'pdf_ocr_audit',
    instance: 'free',
    total: queue.length,
    detail: 'Verificando quais PDFs já têm OCR/texto selecionável (0 tokens IA)...',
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
    try {
      for (let i = 0; i < queue.length; i++) {
        await bgTask.waitIfPaused();
        if (bgTask.isStopped()) break;

        const book = queue[i];
        const title = book.title || book.fileName || `PDF ${i + 1}`;
        jobState.currentTitle = title;
        jobState.statusMsg = `Verificando ${i + 1}/${queue.length} (0 tokens IA)...`;
        bgTask.update({
          done: i,
          total: queue.length,
          currentItem: title,
          detail: jobState.statusMsg
        });
        notifyJobListeners();

        try {
          const res = await auditPdfOffline(book.path, { forceRefresh });
          const st = (res && res.ocrStatus) || 'unknown';
          jobState.ok++;
          if (st === 'needs_ai') jobState.needsAiCount++;

          recordLiveAuditUpdate(book.path, {
            ocrStatus: st,
            hasSpreadPages: Boolean(res && res.hasSpreadPages),
            spreadPagesCount: Number(res && res.spreadPagesCount) || 0,
            failedPages: Number(res && res.failedPages) || 0,
            pageCount: Number(res && res.pageCount) || book.auditPageCount || 0,
            note: String((res && res.note) || '')
          });

          const labelMap = {
            digital: 'Texto digital pronto',
            ocr_cached: 'OCR local pronto',
            needs_ocr: 'Precisa OCR off-line',
            needs_ai: 'Encaminhado p/ IA'
          };
          const spreadTag = res && res.hasSpreadPages ? ` • ${res.spreadPagesCount} pág. dupla(s)` : '';
          pushJobLog({
            ok: st !== 'needs_ai',
            title,
            detail: `${labelMap[st] || st}${spreadTag}`
          });
        } catch (err) {
          jobState.errors++;
          pushJobLog({
            ok: false,
            title,
            detail: (err && err.message) || 'Falha na verificação'
          });
        }

        jobState.done = i + 1;
        bgTask.update({
          done: jobState.done,
          total: queue.length,
          detail: `${jobState.ok} verificado(s) • ${jobState.needsAiCount} p/ IA`
        });
        notifyJobListeners();
      }

      if (!bgTask.isStopped()) {
        const msg = `Auditoria off-line concluída: ${jobState.ok} PDF(s) analisados (0 tokens IA).`;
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
  limit = 10
} = {}) {
  if (jobState.running) return false;
  if (!isPdfGeometryAvailable()) {
    eventBus.emit(EVENTS.TOAST, 'O OCR local off-line está disponível apenas no APK Android instalado.');
    return false;
  }

  let queue = Array.isArray(books) && books.length ? books.slice() : [];
  if (!queue.length) {
    const loaded = await loadPdfBooksWithAudit({ personalFilter, searchQuery });
    queue = loaded.items
      .filter((b) => b.ocrStatus === 'needs_ocr')
      .slice(0, Math.max(1, Math.min(50, Number(limit) || 10)));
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

        // Confirma novamente se já não possui texto digital pronto para não desperdiçar tempo
        const preAudit = await auditPdfOffline(book.path, { forceRefresh: false }).catch(() => null);
        if (preAudit && (preAudit.ocrStatus === 'digital' || preAudit.ocrStatus === 'ocr_cached')) {
          jobState.skipped++;
          jobState.done = i + 1;
          recordLiveAuditUpdate(book.path, {
            ocrStatus: preAudit.ocrStatus,
            hasSpreadPages: Boolean(preAudit.hasSpreadPages),
            spreadPagesCount: Number(preAudit.spreadPagesCount) || 0,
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

          const nextStatus = (res && res.ocrStatus) || 'ocr_cached';
          recordLiveAuditUpdate(book.path, {
            ocrStatus: nextStatus,
            hasSpreadPages: Boolean((preAudit && preAudit.hasSpreadPages) || book.hasSpreadPages),
            spreadPagesCount: Number((preAudit && preAudit.spreadPagesCount) || book.spreadPagesCount) || 0,
            failedPages: Number(res && res.failedPages) || 0,
            pageCount: Number(res && res.pageCount) || book.auditPageCount || 0,
            note: String((res && res.summary) || '')
          });

          if (nextStatus === 'needs_ai') {
            jobState.needsAiCount++;
            pushJobLog({
              ok: false,
              title,
              detail: `Movido para "Enviar para IA" (${res.failedPages} pág. sem leitura off-line)`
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
          appLogger.warn('PDF_OCR_BATCH', `${title}: ${(err && err.message) || err}`);
          pushJobLog({
            ok: false,
            title,
            detail: (err && err.message) || 'Falha no OCR off-line'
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
        const msg = `OCR off-line concluído: ${jobState.ok} pronto(s), ${jobState.needsAiCount} encaminhado(s) para IA, ${jobState.skipped} pulado(s).`;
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
// 3. RECUPERAÇÃO OCR VIA IA (SOMENTE PARA PÁGINAS/LIVROS DA ÁREA "ENVIAR PARA IA")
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

  // Descobre exatamente quais páginas falharam no OCR off-line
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

  // Se o PDF falhou ainda na auditoria inicial (sem páginas individuais marcadas), abre via PdfRenderer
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

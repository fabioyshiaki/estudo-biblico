/**
 * Gerenciador Singleton de Fila Persistente de Conversão EPUB -> PDF (Lote + Segundo Plano).
 * - Persiste a fila completa em localStorage (`estudo_biblico_epub_pdf_queue_v1`).
 * - Caso o app ou o aparelho seja desligado durante uma conversão, o item que estava
 *   em andamento (`running`) volta automaticamente para `pending` no início da fila
 *   e é refeito do zero ao retomar.
 * - Mantém o Foreground Service nativo do Android (`AiBackgroundService`) com
 *   `PARTIAL_WAKE_LOCK` e notificação persistente (Pausar / Retomar / Parar),
 *   permitindo trabalhar em segundo plano e com a tela desligada.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { eventBus, EVENTS } from '../core/events.js';
import {
  startBackgroundTask,
  pauseBackgroundTask,
  resumeBackgroundTask,
  stopBackgroundTask
} from '../ai/ai-background-controller.js';

export const EPUB_QUEUE_STORAGE_KEY = 'estudo_biblico_epub_pdf_queue_v1';
const PREFS_KEY = 'estudo_biblico_tools_epub_pdf_prefs_v1';
const DEFAULT_EXPORTS_DIR = '/storage/emulated/0/EstudoBiblico/Exportacoes';
const DEFAULT_LIBRARY_DIR = '/storage/emulated/0/EstudoBiblico/Modulos/Biblioteca';

const DEFAULT_OPTS = Object.freeze({
  preset: 'publisher',      // publisher | tablet_y700 | comfort_cream | large_print | academic_a4
  outputPreset: 'library'   // library | exports | same
});

let state = {
  items: [],
  running: false,
  paused: false,
  wasRunning: false,
  currentItemId: '',
  startedBatchAt: 0,
  lastUpdatedAt: 0
};

let loopActive = false;
let stopRequested = false;
let bgTask = null;
// Teto por arquivo: conversão travada vira erro do item e a fila segue,
// em vez de segurar o lote inteiro para sempre.
const EPUB_ITEM_TIMEOUT_MS = 30 * 60 * 1000;
let initialized = false;
const listeners = new Set();

function shortFileName(filePath) {
  const s = String(filePath || '').trim();
  if (!s) return '';
  const parts = s.split(/[\\/]/);
  return parts[parts.length - 1] || s;
}

function parentDirOf(filePath) {
  const s = String(filePath || '').trim().replace(/[\\/]+$/, '');
  const idx = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return idx > 0 ? s.slice(0, idx) : DEFAULT_EXPORTS_DIR;
}

function genItemId() {
  return `eq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function loadCurrentOptions() {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_OPTS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_OPTS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch (_) {
    return { ...DEFAULT_OPTS };
  }
}

function resolveOutDirFor(filePath, opts) {
  if (opts.outputPreset === 'library') return DEFAULT_LIBRARY_DIR;
  if (opts.outputPreset === 'same' && filePath) return parentDirOf(filePath);
  return DEFAULT_EXPORTS_DIR;
}

function emitChange() {
  const snap = getEpubQueueSnapshot();
  for (const fn of listeners) {
    try { fn(snap); } catch (_) { /* noop */ }
  }
}

function persistQueue() {
  state.lastUpdatedAt = Date.now();
  try {
    const payload = {
      items: state.items,
      wasRunning: Boolean(state.running && !state.paused),
      paused: Boolean(state.paused),
      lastUpdatedAt: state.lastUpdatedAt
    };
    window.localStorage.setItem(EPUB_QUEUE_STORAGE_KEY, JSON.stringify(payload));
  } catch (_) { /* noop */ }
}

function loadPersistedQueue() {
  if (initialized) return;
  initialized = true;
  try {
    const raw = window.localStorage.getItem(EPUB_QUEUE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    const items = Array.isArray(parsed && parsed.items) ? parsed.items : [];
    const interrupted = [];
    const others = [];
    for (const it of items) {
      if (!it || !it.path) continue;
      const clean = {
        id: String(it.id || genItemId()),
        path: String(it.path),
        fileName: String(it.fileName || shortFileName(it.path)),
        status: String(it.status || 'pending'),
        addedAt: Number(it.addedAt) || Date.now(),
        startedAt: Number(it.startedAt) || 0,
        finishedAt: Number(it.finishedAt) || 0,
        outputPath: String(it.outputPath || ''),
        pageCount: Number(it.pageCount) || 0,
        sizeBytes: Number(it.sizeBytes) || 0,
        elapsedMs: Number(it.elapsedMs) || 0,
        error: String(it.error || ''),
        overrides: it.overrides && typeof it.overrides === 'object' ? it.overrides : null
      };
      // Se o app/aparelho desligou no meio da conversão, volta para o início da fila como pendente
      if (clean.status === 'running') {
        clean.status = 'pending';
        clean.startedAt = 0;
        clean.error = '';
        interrupted.push(clean);
      } else {
        others.push(clean);
      }
    }
    state.items = [...interrupted, ...others];
    state.wasRunning = Boolean(parsed && parsed.wasRunning);
    state.paused = Boolean(parsed && parsed.paused);
    state.running = false;
    state.currentItemId = '';
    persistQueue();
  } catch (_) {
    state.items = [];
  }
}

function getBatchCounts() {
  let pending = 0;
  let running = 0;
  let done = 0;
  let errors = 0;
  for (const it of state.items) {
    if (it.status === 'pending') pending++;
    else if (it.status === 'running') running++;
    else if (it.status === 'done') done++;
    else if (it.status === 'error') errors++;
  }
  return {
    total: state.items.length,
    pending,
    running,
    done,
    errors,
    completed: done + errors
  };
}

function syncNotification(currentName = '') {
  // Quem fala com a notificação/serviço nativo é o controlador global:
  // assim esta fila não sequestra os botões Pausar/Parar de outra tarefa
  // nem derruba o serviço dela ao terminar.
  if (!bgTask || bgTask.isStopped()) return;
  const counts = getBatchCounts();
  bgTask.update({
    currentItem: currentName || '',
    detail: state.paused
      ? `Pausado (${counts.done}/${counts.total} concluídos)`
      : `Convertendo em lote (${counts.done}/${counts.total})`,
    done: counts.done,
    total: counts.total
  });
}

export function getEpubQueueSnapshot() {
  loadPersistedQueue();
  return {
    items: state.items.map((it) => ({ ...it })),
    running: state.running,
    paused: state.paused,
    wasRunning: state.wasRunning,
    currentItemId: state.currentItemId,
    counts: getBatchCounts()
  };
}

export function subscribeEpubQueue(callback) {
  loadPersistedQueue();
  if (typeof callback === 'function') {
    listeners.add(callback);
    try { callback(getEpubQueueSnapshot()); } catch (_) { /* noop */ }
  }
  return () => {
    if (typeof callback === 'function') listeners.delete(callback);
  };
}

export function enqueueEpubFiles(paths = [], { overridesByPath = null, autoStart = false } = {}) {
  loadPersistedQueue();
  const list = Array.isArray(paths) ? paths : [paths];
  let added = 0;
  for (const rawPath of list) {
    const clean = String(rawPath || '').trim();
    if (!clean) continue;
    const alreadyActive = state.items.some(
      (it) => it.path === clean && (it.status === 'pending' || it.status === 'running')
    );
    if (alreadyActive) continue;
    state.items.push({
      id: genItemId(),
      path: clean,
      fileName: shortFileName(clean),
      status: 'pending',
      addedAt: Date.now(),
      startedAt: 0,
      finishedAt: 0,
      outputPath: '',
      pageCount: 0,
      sizeBytes: 0,
      elapsedMs: 0,
      error: '',
      overrides: (overridesByPath && overridesByPath[clean]) || null
    });
    added++;
  }
  if (added > 0) {
    persistQueue();
    emitChange();
  }
  if (autoStart && !state.running) {
    startEpubQueue();
  }
  return added;
}

export function removeEpubQueueItem(itemId) {
  loadPersistedQueue();
  const target = state.items.find((it) => it.id === itemId);
  if (!target || target.status === 'running') return false;
  state.items = state.items.filter((it) => it.id !== itemId);
  persistQueue();
  emitChange();
  return true;
}

export function moveEpubQueueItemTop(itemId) {
  loadPersistedQueue();
  const idx = state.items.findIndex((it) => it.id === itemId);
  if (idx <= 0) return false;
  const item = state.items[idx];
  if (item.status !== 'pending') return false;
  state.items.splice(idx, 1);
  const firstPendingIdx = state.items.findIndex((it) => it.status === 'pending');
  state.items.splice(firstPendingIdx >= 0 ? firstPendingIdx : 0, 0, item);
  persistQueue();
  emitChange();
  return true;
}

export function retryEpubQueueItem(itemId) {
  loadPersistedQueue();
  const item = state.items.find((it) => it.id === itemId);
  if (!item || item.status === 'running') return false;
  item.status = 'pending';
  item.error = '';
  item.outputPath = '';
  item.pageCount = 0;
  item.finishedAt = 0;
  persistQueue();
  emitChange();
  return true;
}

export function retryAllFailedEpubItems() {
  loadPersistedQueue();
  let count = 0;
  for (const it of state.items) {
    if (it.status === 'error') {
      it.status = 'pending';
      it.error = '';
      count++;
    }
  }
  if (count > 0) {
    persistQueue();
    emitChange();
  }
  return count;
}

export function clearFinishedEpubQueue() {
  loadPersistedQueue();
  state.items = state.items.filter((it) => it.status === 'pending' || it.status === 'running');
  persistQueue();
  emitChange();
}

export function clearAllEpubQueue() {
  loadPersistedQueue();
  stopEpubQueue();
  state.items = state.items.filter((it) => it.status === 'running');
  state.wasRunning = false;
  state.paused = false;
  persistQueue();
  emitChange();
}

function applyPausedLocally(paused) {
  state.paused = paused;
  persistQueue();
  syncNotification('');
  emitChange();
}

export function pauseEpubQueue() {
  if (!state.running || state.paused) return;
  // Pausa pelo controlador: o onPause dele aplica o estado local e a
  // notificação mostra "pausado" sem sequestrar botão de outra tarefa.
  if (bgTask && !bgTask.isStopped() && pauseBackgroundTask()) return;
  applyPausedLocally(true);
  eventBus.emit(EVENTS.TOAST, 'Fila EPUB → PDF pausada (o arquivo atual terminará antes de parar).');
}

export function resumeEpubQueue() {
  loadPersistedQueue();
  if (state.running && state.paused) {
    if (bgTask && !bgTask.isStopped() && resumeBackgroundTask()) return;
    applyPausedLocally(false);
    return;
  }
  startEpubQueue();
}

function applyStopLocally() {
  stopRequested = true;
  state.paused = false;
  state.wasRunning = false;
  if (!loopActive) {
    state.running = false;
    state.currentItemId = '';
  }
  persistQueue();
  emitChange();
}

export function stopEpubQueue() {
  // Parar pelo controlador encerra só esta tarefa (onStop aplica o
  // estado local); nunca derruba o serviço de outra tarefa ativa.
  if (bgTask && !bgTask.isStopped() && stopBackgroundTask()) return;
  applyStopLocally();
}

async function waitWhilePaused() {
  while (state.paused && !stopRequested) {
    await new Promise((r) => window.setTimeout(r, 450));
  }
}

export async function startEpubQueue() {
  loadPersistedQueue();
  const hasPending = state.items.some((it) => it.status === 'pending');
  if (!hasPending) {
    eventBus.emit(EVENTS.TOAST, 'Não há arquivos EPUB pendentes na fila.');
    return;
  }

  if (loopActive) {
    if (state.paused) resumeEpubQueue();
    return;
  }

  const initialCounts = getBatchCounts();
  bgTask = startBackgroundTask({
    kind: 'epub_pdf_batch',
    title: 'Conversor EPUB → PDF',
    instance: 'free',
    total: initialCounts.total,
    detail: `Iniciando lote (${initialCounts.pending} ${Number(initialCounts.pending)===1?'pendente':'pendentes'})`,
    canPause: true,
    onPause: () => {
      applyPausedLocally(true);
      eventBus.emit(EVENTS.TOAST, 'Fila EPUB → PDF pausada (o arquivo atual terminará antes de parar).');
    },
    onResume: () => applyPausedLocally(false),
    onStop: () => applyStopLocally()
  });
  if (bgTask.blocked) {
    // Outra tarefa está rodando: o controlador já avisou qual é.
    // A fila fica pendente e nada é iniciado por cima.
    bgTask = null;
    return;
  }
  bgTask.update({ done: initialCounts.done, total: initialCounts.total });

  loopActive = true;
  stopRequested = false;
  state.running = true;
  state.paused = false;
  state.wasRunning = true;
  state.startedBatchAt = Date.now();
  persistQueue();
  emitChange();

  try {
    while (!stopRequested) {
      await waitWhilePaused();
      if (stopRequested) break;

      const next = state.items.find((it) => it.status === 'pending');
      if (!next) break;

      next.status = 'running';
      next.startedAt = Date.now();
      next.error = '';
      state.currentItemId = next.id;
      persistQueue();
      syncNotification(next.fileName);
      emitChange();

      try {
        const opts = loadCurrentOptions();
        const outDir = resolveOutDirFor(next.path, opts);
        const payloadOpts = {
          preset: opts.preset || 'publisher',
          title: (next.overrides && next.overrides.title) || '',
          author: (next.overrides && next.overrides.author) || '',
          publisher: (next.overrides && next.overrides.publisher) || ''
        };

        let itemTimer = null;
        const res = await Promise.race([
          nativeBridge.epubConvertToPdf(next.path, outDir, payloadOpts),
          new Promise((_, reject) => {
            itemTimer = window.setTimeout(() => {
              const err = new Error(
                `Tempo limite de ${Math.round(EPUB_ITEM_TIMEOUT_MS / 60000)} min excedido convertendo "${next.fileName}". Item pulado; a fila continua.`);
              err.code = 'FILE_TIMEOUT';
              reject(err);
            }, EPUB_ITEM_TIMEOUT_MS);
          })
        ]).finally(() => {
          if (itemTimer !== null) window.clearTimeout(itemTimer);
        });
        if (res && res.ok) {
          next.status = 'done';
          next.outputPath = String(res.outputPath || '');
          next.pageCount = Number(res.pageCount) || 0;
          next.sizeBytes = Number(res.sizeBytes) || 0;
          next.elapsedMs = Number(res.elapsedMs) || 0;
          next.finishedAt = Date.now();
        } else {
          next.status = 'error';
          next.error = (res && res.error) || 'Não foi possível converter este EPUB.';
          next.finishedAt = Date.now();
        }
      } catch (err) {
        next.status = 'error';
        next.error = (err && err.message) || 'Erro durante a conversão para PDF.';
        next.finishedAt = Date.now();
      }

      state.currentItemId = '';
      persistQueue();
      syncNotification(next.fileName);
      emitChange();
    }
  } finally {
    const finalCounts = getBatchCounts();
    loopActive = false;
    state.running = false;
    state.currentItemId = '';
    if (!stopRequested && finalCounts.pending === 0) {
      state.wasRunning = false;
      state.paused = false;
      eventBus.emit(
        EVENTS.TOAST,
        `Fila EPUB → PDF concluída: ${finalCounts.done} ${Number(finalCounts.done)===1?'convertido':'convertidos'}${finalCounts.errors ? `, ${finalCounts.errors} ${Number(finalCounts.errors)===1?'erro':'erros'}` : ''}.`
      );
    }
    stopRequested = false;
    persistQueue();
    if (bgTask && !bgTask.isStopped()) {
      bgTask.finish(
        `Fila EPUB → PDF: ${finalCounts.done} ${Number(finalCounts.done)===1?'convertido':'convertidos'}` +
        `${finalCounts.errors ? `, ${finalCounts.errors} ${Number(finalCounts.errors)===1?'erro':'erros'}` : ''}.`);
    }
    bgTask = null;
    emitChange();
  }
}

/**
 * Chamado no boot do aplicativo: se o app ou o aparelho foi desligado no meio
 * de uma fila de conversão, refaz o item interrompido do início e retoma automaticamente.
 */
export function initEpubPdfQueueAutoResume() {
  loadPersistedQueue();
  const counts = getBatchCounts();
  if (state.wasRunning && !state.paused && counts.pending > 0) {
    window.setTimeout(() => {
      eventBus.emit(EVENTS.TOAST, `Retomando fila EPUB → PDF (${counts.pending} ${Number(counts.pending)===1?'pendente':'pendentes'})...`);
      startEpubQueue();
    }, 1800);
  }
}

/**
 * Sincronização nativa da auditoria OCR/PDF (lote A25g): tarefa em
 * segundo plano no Android, instantâneos do serviço nativo e
 * pausar/retomar/parar, extraídos de library-pdf-ocr-audit-engine.js
 * com corpos idênticos. Tudo local, sem IA.
 * Entrada: estado nativo. Saída: estado do trabalho sincronizado.
 */

import { pauseBackgroundTask, resumeBackgroundTask, startBackgroundTask, stopBackgroundTask } from '../../ai/ai-background-controller.js';
import { bindNativeAuditUpdateListener, getNativePdfAuditStatus, isBatteryOptimizationIgnored, isNativePdfAuditAvailable, pauseNativePdfAudit, requestIgnoreBatteryOptimizations, resumeNativePdfAudit, stopNativePdfAudit } from '../../ai/ai-background-native.js';
import { EVENTS, eventBus } from '../../core/events.js';
import { sanitizeUserMessage } from '../../core/user-facing-error.js';
import { BATTERY_OPT_PROMPT_KEY, NATIVE_AUDIT_BG_KIND, auditRuntime, cleanLogEntry, cleanStatusMsg, jobState, notifyJobListeners, recordLiveAuditUpdate, registerNativeHooksEnsurer } from './pdf-audit-state-store.js';

registerNativeHooksEnsurer(ensureNativeAuditHooks);

export function ensureNativeAuditBgTaskAttached(title, total) {
  if (auditRuntime.activeBgTask && auditRuntime.nativeAuditActive) return auditRuntime.activeBgTask;

  auditRuntime.nativeAuditActive = true;
  const bgTask = startBackgroundTask({
    title: String(title || 'Etapas 1-3: folha girada, duplas e OCR nativo'),
    kind: NATIVE_AUDIT_BG_KIND,
    instance: 'free',
    total: Math.max(0, Number(total) || 0),
    detail: 'Executando nativamente em 2º plano (continua com a tela desligada • 0 tokens).',
    canPause: true,
    onPause: () => {
      jobState.paused = true;
      jobState.statusMsg = 'Auditoria off-line pausada.';
      if (!auditRuntime.syncingFromNative && auditRuntime.nativeAuditActive) {
        pauseNativePdfAudit().catch(() => {});
      }
      notifyJobListeners();
    },
    onResume: () => {
      jobState.paused = false;
      jobState.statusMsg = 'Retomando auditoria off-line...';
      if (!auditRuntime.syncingFromNative && auditRuntime.nativeAuditActive) {
        resumeNativePdfAudit().catch(() => {});
      }
      notifyJobListeners();
    },
    onStop: () => {
      const wasNative = auditRuntime.nativeAuditActive;
      auditRuntime.nativeAuditActive = false;
      jobState.running = false;
      jobState.paused = false;
      jobState.statusMsg = `Auditoria parada em ${jobState.done}/${jobState.target}.`;
      jobState.currentTitle = '';
      auditRuntime.activeBgTask = null;
      if (!auditRuntime.syncingFromNative && wasNative) {
        stopNativePdfAudit().catch(() => {});
      }
      notifyJobListeners();
    }
  });

  auditRuntime.activeBgTask = bgTask;
  return bgTask;
}

export function applyNativeAuditSnapshot(snap, { fromManualSync = false } = {}) {
  if (!snap || typeof snap !== 'object') return;

  const isRunning = Boolean(snap.running);
  const isPaused = Boolean(snap.paused);
  const total = Math.max(0, Number(snap.total ?? snap.target) || 0);
  const done = Math.max(0, Number(snap.done) || 0);
  const finishedAt = Number(snap.finishedAt) || 0;

  if (!isRunning && !auditRuntime.nativeAuditActive) {
    if (!fromManualSync || finishedAt <= 0 || finishedAt === auditRuntime.lastNativeFinishedAtHandled) {
      return;
    }
    auditRuntime.lastNativeFinishedAtHandled = finishedAt;
    jobState.done = done;
    jobState.target = total;
    jobState.ok = Math.max(0, Number(snap.ok) || 0);
    jobState.needsLocalCount = Math.max(0, Number((snap.needsLocalCount ?? snap.needsAiCount)) || 0);
    jobState.errors = Math.max(0, Number(snap.errors) || 0);
    jobState.statusMsg = cleanStatusMsg(snap.statusMsg,
      'A auditoria off-line falhou. Tente de novo; os livros pendentes continuam na fila.');
    if (Array.isArray(snap.recentLogs)) {
      jobState.recentLogs = snap.recentLogs.slice(0, 30).map(cleanLogEntry);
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
  jobState.needsLocalCount = Math.max(0, Number((snap.needsLocalCount ?? snap.needsAiCount)) || 0);
  jobState.errors = Math.max(0, Number(snap.errors) || 0);
  jobState.currentTitle = isRunning ? String(snap.currentTitle || '') : '';
  jobState.statusMsg = cleanStatusMsg(snap.statusMsg,
    'A auditoria off-line falhou. Tente de novo; os livros pendentes continuam na fila.');
  jobState.activeInstance = 'free';

  if (Array.isArray(snap.recentLogs)) {
    jobState.recentLogs = snap.recentLogs.slice(0, 30).map(cleanLogEntry);
  }

  const nativeUpdSeq = Number(snap.lastAuditUpdateSeq) || 0;
  if (snap.lastAuditUpdate && snap.lastAuditUpdate.path && nativeUpdSeq > auditRuntime.lastNativeUpdateSeqSeen) {
    auditRuntime.lastNativeUpdateSeqSeen = nativeUpdSeq;
    recordLiveAuditUpdate(snap.lastAuditUpdate.path, snap.lastAuditUpdate);
  }

  if (isRunning) {
    const bgTask = ensureNativeAuditBgTaskAttached(snap.title, total);
    auditRuntime.syncingFromNative = true;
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
      auditRuntime.syncingFromNative = false;
    }
    notifyJobListeners();
    return;
  }

  const bgToClose = auditRuntime.activeBgTask;
  const finishReason = String(snap.finishReason || 'completed');
  const finalMsg = sanitizeUserMessage(snap.statusMsg, {
    fallback: finishReason === 'error'
      ? 'A auditoria off-line falhou. Tente de novo; os livros pendentes continuam na fila.'
      : `Auditoria off-line concluída (${done}/${total}).`
  });
  if (finishedAt > 0) {
    auditRuntime.lastNativeFinishedAtHandled = finishedAt;
  }

  auditRuntime.nativeAuditActive = false;
  auditRuntime.activeBgTask = null;
  jobState.running = false;
  jobState.paused = false;
  jobState.currentTitle = '';

  if (bgToClose) {
    auditRuntime.syncingFromNative = true;
    try {
      if (finishReason === 'stopped') {
        stopBackgroundTask();
      } else if (finishReason === 'error') {
        bgToClose.fail(finalMsg);
      } else {
        bgToClose.finish(finalMsg);
      }
    } finally {
      auditRuntime.syncingFromNative = false;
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

export function ensureNativeAuditHooks() {
  if (auditRuntime.nativeHooksInstalled) return;
  auditRuntime.nativeHooksInstalled = true;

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

export async function promptBatteryExemptionOnceIfNeeded(queueLength) {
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
  if (!jobState.running || !auditRuntime.activeBgTask) return false;
  return pauseBackgroundTask();
}

export function resumePdfOcrAuditJob() {
  if (!jobState.running || !auditRuntime.activeBgTask) return false;
  return resumeBackgroundTask();
}

export function stopPdfOcrAuditJob() {
  if (!auditRuntime.activeBgTask) {
    if (auditRuntime.nativeAuditActive) {
      auditRuntime.nativeAuditActive = false;
      stopNativePdfAudit().catch(() => {});
      return true;
    }
    return false;
  }
  return stopBackgroundTask();
}

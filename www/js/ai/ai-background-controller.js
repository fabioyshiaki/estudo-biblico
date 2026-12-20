/**
 * Controlador global de tarefas de IA em segundo plano (Fase 0 + Fase 4 Nativa + Persistência de Diagnóstico).
 * - Gerencia ciclo de vida: idle | running | cooldown | paused | stopping
 * - Sincroniza automaticamente com o Android Foreground Service (`ai-background-native.js`)
 *   para manter a tarefa rodando mesmo com a tela desligada e responder aos botões
 *   Pausar / Retomar / Parar diretamente da barra de notificações do Android.
 * - Anima o ícone da estrela da IA na barra superior (#btn-ai-quick-top)
 *   com brilho pulsante enquanto trabalha (dourado = Pro, verde = Free,
 *   pulso lento = espera de cota/RPM, ponto âmbar = pausado, ponto vermelho = alerta não visto).
 * - Persiste no localStorage o resumo da última execução e detecta se o Android encerrou
 *   ou recarregou o WebView enquanto uma tarefa estava em andamento.
 * - Intercepta automaticamente o toque em #btn-ai-quick-top SOMENTE quando há tarefa ativa,
 *   pausada ou alerta não visto de falha/interrupção em 2º plano, oferecendo sempre
 *   atalho de 1 toque para abrir o Assistente IA Global normalmente.
 */

import { eventBus, EVENTS } from '../core/events.js';
import { renderUiIcon } from '../ui/ui-icons.js';
import { updateTabMeta } from '../ui/app-tabs-manager.js';
import {
  bindNativeBackgroundControlListener,
  startNativeBackgroundService,
  updateNativeBackgroundService,
  stopNativeBackgroundService
} from './ai-background-native.js';

const LAST_SUMMARY_KEY = 'estudo_biblico_ai_bg_last_v1';
const INFLIGHT_KEY = 'estudo_biblico_ai_bg_inflight_v1';

const ICON_PAUSE_SVG =
  '<svg class="ui-ic" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">' +
  '<rect x="6" y="4" width="4.5" height="16" rx="1.2"></rect>' +
  '<rect x="13.5" y="4" width="4.5" height="16" rx="1.2"></rect></svg>';

const ICON_PLAY_SVG =
  '<svg class="ui-ic" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">' +
  '<polygon points="6 4 20 12 6 20 6 4"></polygon></svg>';

const ICON_STOP_SVG =
  '<svg class="ui-ic" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">' +
  '<rect x="5" y="5" width="14" height="14" rx="2"></rect></svg>';

let activeTask = null;
let lastFinishedSummary = null;
let pauseResolvers = [];
let cooldownTimer = null;
let activeSheetCleanup = null;
let topbarHookInstalled = false;
let visibilityHookInstalled = false;
let bypassTopbarHookOnce = false;
let storageInitialized = false;
const listeners = new Set();

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatNumber(n) {
  const num = Number(n) || 0;
  try {
    return num.toLocaleString('pt-BR');
  } catch (err) {
    return String(num);
  }
}

function formatTimestampPt(ts) {
  const num = Number(ts) || 0;
  if (!num) return '';
  try {
    return new Date(num).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch (err) {
    return '';
  }
}

function formatCountdown(targetTs) {
  const diffSec = Math.max(0, Math.ceil((Number(targetTs) - Date.now()) / 1000));
  if (diffSec <= 0) return 'retomando...';
  if (diffSec < 60) return `${diffSec}s`;
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}m ${secs}s`;
}

function readJsonStorage(key) {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    return null;
  }
}

function writeJsonStorage(key, value) {
  if (typeof localStorage === 'undefined') return;
  try {
    if (value === null || value === undefined) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(value));
    }
  } catch (err) {
    // ignora cota de localStorage
  }
}

function persistLastSummary(summary) {
  lastFinishedSummary = summary || null;
  writeJsonStorage(LAST_SUMMARY_KEY, lastFinishedSummary);
}

function persistInflightMarker(task) {
  if (!task) {
    writeJsonStorage(INFLIGHT_KEY, null);
    return;
  }
  writeJsonStorage(INFLIGHT_KEY, {
    id: task.id,
    title: task.title,
    kind: task.kind,
    instance: task.instance,
    modelId: task.modelId,
    done: task.done,
    total: task.total,
    currentItem: task.currentItem,
    tokensUsed: task.tokensUsed,
    updatedAt: Date.now()
  });
}

function initStorageStateOnce() {
  if (storageInitialized) return;
  storageInitialized = true;

  const savedLast = readJsonStorage(LAST_SUMMARY_KEY);
  if (savedLast && typeof savedLast === 'object') {
    lastFinishedSummary = savedLast;
  }

  // Se existir marcador inflight sem activeTask, o Android encerrou/recarregou o WebView no meio da tarefa
  const inflight = readJsonStorage(INFLIGHT_KEY);
  if (inflight && typeof inflight === 'object' && !activeTask) {
    const isNotebookBook = inflight.kind === 'notebook_full_book';
    const detail = isNotebookBook
      ? 'O Android encerrou ou recarregou o WebView enquanto a leitura rodava em 2º plano. O checkpoint salvo foi mantido no aparelho.'
      : 'O Android encerrou ou recarregou o WebView enquanto a tarefa rodava em 2º plano. Confira em Bateria do Android se o app está como "Sem restrições".';

    console.warn('[AiBackgroundController] Tarefa interrompida por recarga do WebView em 2º plano:', {
      title: inflight.title,
      kind: inflight.kind,
      done: inflight.done,
      total: inflight.total,
      currentItem: inflight.currentItem
    });

    persistLastSummary({
      title: String(inflight.title || 'Tarefa da IA'),
      kind: String(inflight.kind || 'generic'),
      instance: inflight.instance === 'pro' ? 'pro' : 'free',
      modelId: String(inflight.modelId || ''),
      status: 'interrupted_webview',
      done: Math.max(0, Number(inflight.done) || 0),
      total: Math.max(0, Number(inflight.total) || 0),
      tokensUsed: Math.max(0, Number(inflight.tokensUsed) || 0),
      detail,
      unseenAlert: true,
      finishedAt: Date.now()
    });
    persistInflightMarker(null);
  }
}

function createAbortError(msg = 'Tarefa interrompida pelo usuário.') {
  const err = new Error(msg);
  err.code = 'ABORTED';
  return err;
}

function emitToast(msg, onToast = null) {
  if (!msg) return;
  if (typeof onToast === 'function') {
    onToast(msg);
  } else {
    eventBus.emit(EVENTS.TOAST, msg);
  }
}

function ensureNativeControlBridge() {
  bindNativeBackgroundControlListener({
    onPause: () => {
      if (pauseBackgroundTask()) {
        emitToast('Tarefa da IA pausada pela notificação.');
      }
    },
    onResume: () => {
      if (resumeBackgroundTask()) {
        emitToast('Tarefa da IA retomada pela notificação.');
      }
    },
    onStop: () => {
      if (stopBackgroundTask()) {
        emitToast('Tarefa da IA interrompida pela notificação.');
      }
    }
  });
}

function installVisibilityResyncHook() {
  if (visibilityHookInstalled || typeof document === 'undefined') return;
  visibilityHookInstalled = true;

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    syncTopbarAiButton();
    if (activeTask) {
      updateNativeBackgroundService(activeTask, { force: true });
    }
  });
}

function hasUnseenBackgroundAlert() {
  initStorageStateOnce();
  return Boolean(
    !activeTask &&
    lastFinishedSummary &&
    lastFinishedSummary.unseenAlert &&
    (lastFinishedSummary.status === 'error' || lastFinishedSummary.status === 'interrupted_webview')
  );
}

export function acknowledgeBackgroundAlert() {
  initStorageStateOnce();
  if (lastFinishedSummary && lastFinishedSummary.unseenAlert) {
    persistLastSummary({
      ...lastFinishedSummary,
      unseenAlert: false
    });
    syncTopbarAiButton();
  }
}

export function getLastFinishedBackgroundTask() {
  initStorageStateOnce();
  return lastFinishedSummary ? { ...lastFinishedSummary } : null;
}

function installTopbarClickHook() {
  if (topbarHookInstalled || typeof document === 'undefined') return;
  topbarHookInstalled = true;

  document.addEventListener('click', (ev) => {
    const target = ev.target && typeof ev.target.closest === 'function'
      ? ev.target.closest('#btn-ai-quick-top')
      : null;
    if (!target) return;

    if (bypassTopbarHookOnce) {
      bypassTopbarHookOnce = false;
      return;
    }

    if (!hasActiveOrPausedBackgroundTask() && !hasUnseenBackgroundAlert()) return;

    ev.preventDefault();
    ev.stopPropagation();
    ev.stopImmediatePropagation();

    openAiBackgroundControlSheet({
      onOpenAssistant: () => {
        const btn = document.getElementById('btn-ai-quick-top');
        if (btn) {
          bypassTopbarHookOnce = true;
          btn.click();
        }
      }
    });
  }, true);
}

export function ensureBackgroundIndicatorStyles() {
  initStorageStateOnce();
  if (typeof document === 'undefined') return;
  installTopbarClickHook();
  installVisibilityResyncHook();
  ensureNativeControlBridge();
  if (document.getElementById('ai-bg-indicator-styles')) return;

  const style = document.createElement('style');
  style.id = 'ai-bg-indicator-styles';
  style.textContent = `
    @keyframes aiBgStarGlow {
      0%, 100% {
        transform: scale(1);
        filter: drop-shadow(0 0 2px var(--ai-bg-glow-color, #2563eb));
        opacity: 1;
      }
      50% {
        transform: scale(1.14);
        filter: drop-shadow(0 0 8px var(--ai-bg-glow-color, #2563eb)) drop-shadow(0 0 14px var(--ai-bg-glow-color, #2563eb));
        opacity: 0.92;
      }
    }

    @keyframes aiBgCooldownGlow {
      0%, 100% {
        transform: scale(1);
        filter: drop-shadow(0 0 2px var(--ai-bg-glow-color, #0284c7));
        opacity: 0.88;
      }
      50% {
        transform: scale(1.06);
        filter: drop-shadow(0 0 6px var(--ai-bg-glow-color, #0284c7));
        opacity: 0.62;
      }
    }

    #btn-ai-quick-top {
      position: relative;
      overflow: visible;
    }

    #btn-ai-quick-top.is-ai-bg-inst-pro {
      --ai-bg-glow-color: #d97706;
      --ai-bg-dot-color: #f59e0b;
    }
    [data-theme="dark"] #btn-ai-quick-top.is-ai-bg-inst-pro {
      --ai-bg-glow-color: #fbbf24;
      --ai-bg-dot-color: #fbbf24;
    }

    #btn-ai-quick-top.is-ai-bg-inst-free {
      --ai-bg-glow-color: #15803d;
      --ai-bg-dot-color: #22c55e;
    }
    [data-theme="dark"] #btn-ai-quick-top.is-ai-bg-inst-free {
      --ai-bg-glow-color: #4ade80;
      --ai-bg-dot-color: #4ade80;
    }

    #btn-ai-quick-top.is-ai-bg-running {
      color: var(--ai-bg-glow-color, var(--accent, #274c77)) !important;
      border-color: var(--ai-bg-glow-color, var(--accent, #274c77)) !important;
    }
    #btn-ai-quick-top.is-ai-bg-running svg {
      animation: aiBgStarGlow 1.55s ease-in-out infinite;
    }

    #btn-ai-quick-top.is-ai-bg-cooldown {
      color: var(--ai-bg-glow-color, var(--accent, #274c77)) !important;
    }
    #btn-ai-quick-top.is-ai-bg-cooldown svg {
      animation: aiBgCooldownGlow 2.8s ease-in-out infinite;
    }

    #btn-ai-quick-top.is-ai-bg-paused {
      --ai-bg-dot-color: #d97706;
      border-color: rgba(217, 119, 6, 0.55) !important;
    }

    #btn-ai-quick-top.is-ai-bg-alert {
      --ai-bg-dot-color: #dc2626;
      border-color: rgba(220, 38, 38, 0.55) !important;
    }

    #btn-ai-quick-top.is-ai-bg-running::after,
    #btn-ai-quick-top.is-ai-bg-cooldown::after,
    #btn-ai-quick-top.is-ai-bg-paused::after,
    #btn-ai-quick-top.is-ai-bg-alert::after {
      content: '';
      position: absolute;
      top: 4px;
      right: 4px;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--ai-bg-dot-color, #22c55e);
      border: 1.5px solid var(--bg-surface, #fbf9f4);
      box-shadow: 0 0 6px var(--ai-bg-dot-color, #22c55e);
      pointer-events: none;
    }

    .ai-bg-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1570;
      background: rgba(15, 18, 24, 0.45);
      display: flex;
      align-items: flex-start;
      justify-content: flex-end;
      padding: calc(var(--app-topbar-h, 56px) + 8px) 10px 14px;
      font-family: var(--font-ui, system-ui, sans-serif);
    }

    .ai-bg-sheet {
      width: min(100%, 410px);
      border-radius: var(--ui-radius-lg, 14px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-elevated, #fdfcf9);
      color: var(--text-main, #1f2328);
      box-shadow: 0 18px 44px rgba(15, 20, 28, 0.3);
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }

    .ai-bg-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 11px 13px;
      background: var(--bg-surface, #fbf9f4);
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
    }

    .ai-bg-title-wrap {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
      flex: 1;
    }

    .ai-bg-title {
      font-size: 14.5px;
      font-weight: 700;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .ai-bg-body {
      padding: 12px 13px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .ai-bg-pill-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .ai-bg-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: var(--v3-radius-tag, 6px);
      font-size: 11.4px;
      font-weight: 700;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.15));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
    }

    .ai-bg-pill--pro {
      border-color: rgba(217, 119, 6, 0.45);
      background: rgba(245, 158, 11, 0.14);
      color: #b45309;
    }
    [data-theme="dark"] .ai-bg-pill--pro {
      color: #fcd34d;
    }

    .ai-bg-pill--free {
      border-color: rgba(21, 128, 61, 0.42);
      background: rgba(34, 197, 94, 0.13);
      color: #166534;
    }
    [data-theme="dark"] .ai-bg-pill--free {
      color: #86efac;
    }

    .ai-bg-pill--paused {
      border-color: rgba(217, 119, 6, 0.45);
      background: rgba(217, 119, 6, 0.15);
      color: #b45309;
    }
    [data-theme="dark"] .ai-bg-pill--paused {
      color: #fbbf24;
    }

    .ai-bg-pill--error {
      border-color: rgba(185, 28, 28, 0.45);
      background: rgba(220, 38, 38, 0.14);
      color: #b91c1c;
    }
    [data-theme="dark"] .ai-bg-pill--error {
      color: #fca5a5;
    }

    .ai-bg-prog-track {
      width: 100%;
      height: 7px;
      border-radius: 99px;
      background: var(--border, rgba(31, 35, 40, 0.14));
      overflow: hidden;
    }

    .ai-bg-prog-fill {
      height: 100%;
      background: var(--accent, #274c77);
      border-radius: 99px;
      transition: width 0.25s ease;
    }

    .ai-bg-meta {
      font-size: 12.6px;
      line-height: 1.45;
      color: var(--text-muted, #5d646d);
      word-break: break-word;
    }

    .ai-bg-actions {
      display: flex;
      align-items: center;
      gap: 7px;
      flex-wrap: wrap;
      padding-top: 4px;
    }

    .ai-bg-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-height: 34px;
      padding: 0 12px;
      border-radius: var(--v3-radius-ctrl, 8px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }

    .ai-bg-btn--primary {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }

    .ai-bg-btn--warn {
      background: rgba(217, 119, 6, 0.14);
      border-color: rgba(217, 119, 6, 0.45);
      color: #b45309;
    }
    [data-theme="dark"] .ai-bg-btn--warn {
      color: #fcd34d;
    }

    .ai-bg-btn--danger {
      background: rgba(185, 28, 28, 0.12);
      border-color: rgba(185, 28, 28, 0.36);
      color: #b91c1c;
    }
    [data-theme="dark"] .ai-bg-btn--danger {
      color: #fca5a5;
    }

    .ai-bg-footer {
      padding: 9px 13px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.1));
      background: var(--bg-surface, #fbf9f4);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
  `;
  document.head.appendChild(style);
}

function flushPauseResolvers(aborted = false) {
  const list = pauseResolvers.splice(0, pauseResolvers.length);
  for (const item of list) {
    try {
      if (aborted) item.reject(createAbortError());
      else item.resolve();
    } catch (err) {
      // ignora
    }
  }
}

export function getBackgroundSnapshot() {
  initStorageStateOnce();
  if (!activeTask) {
    return {
      status: 'idle',
      task: null,
      lastFinished: lastFinishedSummary ? { ...lastFinishedSummary } : null
    };
  }
  const done = Math.max(0, Number(activeTask.done) || 0);
  const total = Math.max(0, Number(activeTask.total) || 0);
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;

  return {
    status: activeTask.status,
    task: {
      id: activeTask.id,
      title: activeTask.title,
      kind: activeTask.kind,
      instance: activeTask.instance,
      modelId: activeTask.modelId,
      status: activeTask.status,
      done,
      total,
      pct,
      currentItem: activeTask.currentItem,
      detail: activeTask.detail,
      startedAt: activeTask.startedAt,
      cooldownUntil: activeTask.cooldownUntil,
      cooldownReason: activeTask.cooldownReason,
      tokensUsed: activeTask.tokensUsed,
      canPause: activeTask.canPause !== false
    },
    lastFinished: lastFinishedSummary ? { ...lastFinishedSummary } : null
  };
}

export function syncTopbarAiButton() {
  initStorageStateOnce();
  if (typeof document === 'undefined') return;
  const btn = document.getElementById('btn-ai-quick-top');
  if (!btn) return;

  btn.classList.remove(
    'is-ai-bg-running',
    'is-ai-bg-cooldown',
    'is-ai-bg-paused',
    'is-ai-bg-alert',
    'is-ai-bg-inst-pro',
    'is-ai-bg-inst-free'
  );

  if (!activeTask) {
    if (hasUnseenBackgroundAlert()) {
      btn.classList.add('is-ai-bg-alert');
      const alertTip = `Aviso da última tarefa em 2º plano: ${lastFinishedSummary.title} — Toque para ver o motivo`;
      btn.title = alertTip;
      btn.setAttribute('aria-label', alertTip);
      return;
    }
    btn.title = 'Assistente IA (Traduzir, Ajuda e Manutenção)';
    btn.setAttribute('aria-label', 'Assistente IA');
    return;
  }

  const instClass = activeTask.instance === 'pro' ? 'is-ai-bg-inst-pro' : 'is-ai-bg-inst-free';
  btn.classList.add(instClass);

  if (activeTask.status === 'paused') {
    btn.classList.add('is-ai-bg-paused');
  } else if (activeTask.status === 'cooldown') {
    btn.classList.add('is-ai-bg-cooldown');
  } else {
    btn.classList.add('is-ai-bg-running');
  }

  const instLbl = activeTask.instance === 'pro' ? 'Pro' : 'Free';
  const stateLbl = activeTask.status === 'paused'
    ? 'PAUSADO'
    : (activeTask.status === 'cooldown' ? 'Aguardando cota' : 'Trabalhando');
  const prog = activeTask.total > 0 ? ` (${activeTask.done}/${activeTask.total})` : '';
  const tip = `IA [${instLbl}] • ${stateLbl}: ${activeTask.title}${prog} — Toque para Pausar ou Parar`;
  btn.title = tip;
  btn.setAttribute('aria-label', tip);
}

let lastPinnedTabId = '';

function resolveTabIdForBackgroundTask(task) {
  if (!task || !task.kind) return '';
  const k = String(task.kind);
  if (k === 'notebook_full_book') return 'ws:gemini_ai';
  if (k === 'pdf_ocr' || k === 'pdf_ocr_index') return 'ws:library';
  if (
    k === 'library_organizer' ||
    k === 'library_split_pdf_offline' ||
    k === 'pdf_local_correction' ||
    k.startsWith('pdf_ocr') ||
    k.startsWith('pdf_fix') ||
    k.startsWith('pdf_split')
  ) {
    return 'panel:lib-ai-organizer';
  }
  // Ferramentas: a aba fica fixada enquanto a tarefa roda; quem desfixa
  // é este controlador (pausar/terminar), nunca a ferramenta sozinha,
  // para não derrubar a fixação de outra tarefa ativa.
  if (k === 'epub_pdf_batch' || k === 'doc_translator') return 'ws:tools';
  return '';
}

function syncBackgroundTaskPinnedTab() {
  const targetTabId = resolveTabIdForBackgroundTask(activeTask);
  const isRunningNow = Boolean(
    activeTask &&
    (activeTask.status === 'running' || activeTask.status === 'cooldown')
  );

  if (lastPinnedTabId && (lastPinnedTabId !== targetTabId || !isRunningNow)) {
    updateTabMeta(lastPinnedTabId, { pinned: false });
    lastPinnedTabId = '';
  }

  if (targetTabId && isRunningNow) {
    updateTabMeta(targetTabId, { pinned: true, pinnedLabel: '2º plano' });
    lastPinnedTabId = targetTabId;
  }
}

function notifyListeners({ forceNative = false } = {}) {
  syncTopbarAiButton();
  syncBackgroundTaskPinnedTab();
  if (activeTask) {
    persistInflightMarker(activeTask);
    updateNativeBackgroundService(activeTask, { force: forceNative });
  }
  const snap = getBackgroundSnapshot();
  for (const fn of listeners) {
    try {
      fn(snap);
    } catch (err) {
      // ignora falha de assinante
    }
  }
}

export function subscribeBackgroundState(fn) {
  initStorageStateOnce();
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  try {
    fn(getBackgroundSnapshot());
  } catch (err) {
    // ignora
  }
  return () => listeners.delete(fn);
}

export function hasActiveOrPausedBackgroundTask() {
  return Boolean(activeTask && activeTask.status !== 'idle');
}

export function pauseBackgroundTask() {
  if (!activeTask || activeTask.status === 'paused' || activeTask.status === 'stopping') return false;
  if (activeTask.canPause === false) return false;
  activeTask.status = 'paused';
  activeTask.pausedAt = Date.now();
  if (typeof activeTask.onPause === 'function') {
    try { activeTask.onPause(); } catch (err) { /* noop */ }
  }
  notifyListeners({ forceNative: true });
  return true;
}

export function resumeBackgroundTask() {
  if (!activeTask || activeTask.status !== 'paused') return false;
  activeTask.status = (activeTask.cooldownUntil && activeTask.cooldownUntil > Date.now())
    ? 'cooldown'
    : 'running';
  activeTask.pausedAt = 0;
  flushPauseResolvers(false);
  if (typeof activeTask.onResume === 'function') {
    try { activeTask.onResume(); } catch (err) { /* noop */ }
  }
  notifyListeners({ forceNative: true });
  return true;
}

export function stopBackgroundTask() {
  if (!activeTask) return false;
  const target = activeTask;
  target.status = 'stopping';
  if (cooldownTimer) {
    window.clearTimeout(cooldownTimer);
    cooldownTimer = null;
  }
  try {
    target.abortController.abort();
  } catch (err) {
    // ignora
  }
  flushPauseResolvers(true);
  if (typeof target.onStop === 'function') {
    try { target.onStop(); } catch (err) { /* noop */ }
  }

  console.info('[AiBackgroundController] Tarefa interrompida pelo usuário:', {
    title: target.title,
    kind: target.kind,
    done: target.done,
    total: target.total
  });

  persistLastSummary({
    title: target.title,
    kind: target.kind,
    instance: target.instance,
    modelId: target.modelId,
    status: 'stopped',
    done: target.done,
    total: target.total,
    tokensUsed: target.tokensUsed,
    detail: 'Interrompida manualmente pelo usuário.',
    unseenAlert: false,
    finishedAt: Date.now()
  });
  activeTask = null;
  persistInflightMarker(null);
  stopNativeBackgroundService();
  notifyListeners();
  return true;
}

export function startBackgroundTask({
  title = 'Tarefa da IA',
  kind = 'generic',
  instance = 'free',
  modelId = '',
  total = 0,
  detail = '',
  canPause = true,
  onPause = null,
  onResume = null,
  onStop = null,
  replaceActive = false
} = {}) {
  ensureBackgroundIndicatorStyles();
  if (activeTask && replaceActive) {
    // Substituição só quando o chamador pede explicitamente.
    stopBackgroundTask();
  } else if (activeTask) {
    // Nunca matar em silêncio a tarefa que está rodando: avisa qual é
    // e devolve um controle bloqueado (isStopped/sinal abortado), para
    // o chamador parar limpo sem derrubar a tarefa ativa.
    const busyTitle = String(activeTask.title || 'Tarefa em segundo plano');
    const busyMsg = `Já há uma tarefa em segundo plano: "${busyTitle}". ` +
      'Pause ou pare essa tarefa antes de iniciar outra.';
    emitToast(busyMsg);
    const busyError = () => {
      const err = new Error(busyMsg);
      err.code = 'BACKGROUND_TASK_BUSY';
      err.activeTitle = busyTitle;
      err.activeKind = String(activeTask.kind || '');
      return err;
    };
    const blockedController = new AbortController();
    blockedController.abort();
    return {
      id: '',
      blocked: true,
      blockedByTitle: busyTitle,
      signal: blockedController.signal,
      isStopped: () => true,
      update() {},
      waitIfPaused: async () => { throw busyError(); },
      sleepWithControls: async () => { throw busyError(); },
      finish() {},
      fail() {}
    };
  }

  const id = `bg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const abortController = new AbortController();

  activeTask = {
    id,
    title: String(title || 'Tarefa da IA'),
    kind: String(kind || 'generic'),
    instance: instance === 'pro' ? 'pro' : 'free',
    modelId: String(modelId || ''),
    status: 'running',
    done: 0,
    total: Math.max(0, Number(total) || 0),
    currentItem: '',
    detail: String(detail || ''),
    startedAt: Date.now(),
    pausedAt: 0,
    cooldownUntil: 0,
    cooldownReason: '',
    tokensUsed: 0,
    canPause: canPause !== false,
    abortController,
    onPause,
    onResume,
    onStop
  };

  persistInflightMarker(activeTask);
  startNativeBackgroundService(activeTask);
  notifyListeners();

  const isCurrent = () => Boolean(activeTask && activeTask.id === id);

  const waitIfPaused = async (externalSignal = null) => {
    const checkAborted = () => {
      if (!isCurrent() || abortController.signal.aborted || (externalSignal && externalSignal.aborted)) {
        throw createAbortError();
      }
    };
    checkAborted();
    while (isCurrent() && activeTask.status === 'paused') {
      let onExtAbort = null;
      try {
        await new Promise((resolve, reject) => {
          const entry = { resolve, reject };
          pauseResolvers.push(entry);

          onExtAbort = () => {
            pauseResolvers = pauseResolvers.filter((x) => x !== entry);
            reject(createAbortError());
          };
          if (externalSignal) {
            externalSignal.addEventListener('abort', onExtAbort, { once: true });
          }
        });
      } finally {
        // Sem isto, cada espera deixava um listener pendurado no sinal
        // externo do chamador (vazamento em lotes longos).
        if (externalSignal && onExtAbort) {
          externalSignal.removeEventListener('abort', onExtAbort);
        }
      }
      checkAborted();
    }
    checkAborted();
  };

  const sleepWithControls = async (ms, { cooldownReason = '', externalSignal = null } = {}) => {
    const waitMs = Math.max(0, Number(ms) || 0);
    if (waitMs <= 0) {
      await waitIfPaused(externalSignal);
      return;
    }

    if (isCurrent() && cooldownReason) {
      activeTask.status = 'cooldown';
      activeTask.cooldownUntil = Date.now() + waitMs;
      activeTask.cooldownReason = cooldownReason;
      notifyListeners({ forceNative: true });
    }

    await new Promise((resolve, reject) => {
      const done = () => {
        cleanup();
        resolve();
      };
      const fail = () => {
        cleanup();
        reject(createAbortError());
      };
      const timer = window.setTimeout(done, waitMs);
      cooldownTimer = timer;

      const cleanup = () => {
        window.clearTimeout(timer);
        if (cooldownTimer === timer) cooldownTimer = null;
        abortController.signal.removeEventListener('abort', fail);
        if (externalSignal) externalSignal.removeEventListener('abort', fail);
      };

      if (abortController.signal.aborted || (externalSignal && externalSignal.aborted)) {
        fail();
        return;
      }
      abortController.signal.addEventListener('abort', fail, { once: true });
      if (externalSignal) externalSignal.addEventListener('abort', fail, { once: true });
    });

    if (isCurrent()) {
      activeTask.cooldownUntil = 0;
      activeTask.cooldownReason = '';
      if (activeTask.status === 'cooldown') {
        activeTask.status = 'running';
      }
      notifyListeners({ forceNative: true });
    }
    await waitIfPaused(externalSignal);
  };

  return {
    id,
    signal: abortController.signal,
    isStopped: () => !isCurrent() || abortController.signal.aborted,
    update(patch = {}) {
      if (!isCurrent() || !patch || typeof patch !== 'object') return;
      if (patch.title !== undefined) activeTask.title = String(patch.title);
      if (patch.instance !== undefined) activeTask.instance = patch.instance === 'pro' ? 'pro' : 'free';
      if (patch.modelId !== undefined) activeTask.modelId = String(patch.modelId);
      if (patch.done !== undefined) activeTask.done = Math.max(0, Number(patch.done) || 0);
      if (patch.total !== undefined) activeTask.total = Math.max(0, Number(patch.total) || 0);
      if (patch.currentItem !== undefined) activeTask.currentItem = String(patch.currentItem);
      if (patch.detail !== undefined) activeTask.detail = String(patch.detail);
      if (patch.addTokens !== undefined) activeTask.tokensUsed += Math.max(0, Number(patch.addTokens) || 0);
      notifyListeners();
    },
    waitIfPaused,
    sleepWithControls,
    finish(summaryText = '') {
      if (!isCurrent()) return;
      persistLastSummary({
        title: activeTask.title,
        kind: activeTask.kind,
        instance: activeTask.instance,
        modelId: activeTask.modelId,
        status: 'completed',
        done: activeTask.done,
        total: activeTask.total,
        tokensUsed: activeTask.tokensUsed,
        detail: String(summaryText || activeTask.detail || ''),
        unseenAlert: false,
        finishedAt: Date.now()
      });
      activeTask = null;
      persistInflightMarker(null);
      flushPauseResolvers(false);
      stopNativeBackgroundService();
      notifyListeners();
    },
    fail(errMsg = '') {
      if (!isCurrent()) return;
      const reason = String(errMsg || 'Falha na tarefa em segundo plano.');
      console.error('[AiBackgroundController] Tarefa encerrada com erro:', {
        title: activeTask.title,
        kind: activeTask.kind,
        done: activeTask.done,
        total: activeTask.total,
        currentItem: activeTask.currentItem,
        reason
      });
      persistLastSummary({
        title: activeTask.title,
        kind: activeTask.kind,
        instance: activeTask.instance,
        modelId: activeTask.modelId,
        status: 'error',
        done: activeTask.done,
        total: activeTask.total,
        tokensUsed: activeTask.tokensUsed,
        detail: reason,
        unseenAlert: true,
        finishedAt: Date.now()
      });
      activeTask = null;
      persistInflightMarker(null);
      flushPauseResolvers(true);
      stopNativeBackgroundService();
      notifyListeners();
    }
  };
}

export function closeAiBackgroundControlSheet() {
  if (typeof activeSheetCleanup === 'function') {
    const fn = activeSheetCleanup;
    activeSheetCleanup = null;
    try { fn(); } catch (err) { /* noop */ }
  }
}

function getLastStatusBadgeHtml(status) {
  if (status === 'completed') {
    return '<span class="ai-bg-pill ai-bg-pill--free">Concluída</span>';
  }
  if (status === 'stopped') {
    return '<span class="ai-bg-pill ai-bg-pill--paused">Interrompida</span>';
  }
  if (status === 'interrupted_webview') {
    return '<span class="ai-bg-pill ai-bg-pill--error">Recarga do WebView</span>';
  }
  return '<span class="ai-bg-pill ai-bg-pill--error">Interrompida com erro</span>';
}

export function openAiBackgroundControlSheet({
  onOpenAssistant = null,
  onToast = null
} = {}) {
  ensureBackgroundIndicatorStyles();
  closeAiBackgroundControlSheet();

  if (!activeTask && hasUnseenBackgroundAlert()) {
    acknowledgeBackgroundAlert();
  }

  const backdrop = document.createElement('div');
  backdrop.className = 'ai-bg-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Controle da IA em Segundo Plano');
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');
  document.body.appendChild(backdrop);

  let tickTimer = null;
  let unsub = null;

  function renderSheet(snap) {
    const t = snap && snap.task;
    if (!t) {
      const lf = snap && snap.lastFinished;
      const when = lf ? formatTimestampPt(lf.finishedAt) : '';
      backdrop.innerHTML = `
        <div class="ai-bg-sheet">
          <div class="ai-bg-head">
            <div class="ai-bg-title-wrap">
              <span style="color:var(--accent);display:inline-flex;">${renderUiIcon('geminiAi', { size: 17 })}</span>
              <span class="ai-bg-title">Tarefas da IA</span>
            </div>
            <button type="button" class="ai-bg-btn" id="ai-bg-close" aria-label="Fechar tarefas da IA" style="min-height:30px;padding:0 8px;">${renderUiIcon('close', { size: 14 })}</button>
          </div>
          <div class="ai-bg-body">
            ${lf ? `
              <div class="ai-bg-pill-row">
                ${getLastStatusBadgeHtml(lf.status)}
                ${lf.instance ? `<span class="ai-bg-pill">${lf.instance === 'pro' ? 'Pro' : 'Free Tier'}</span>` : ''}
                ${when ? `<span class="ai-bg-pill">${escapeHtml(when)}</span>` : ''}
              </div>
              <div class="ai-bg-meta">
                <div><strong>Última execução:</strong> ${escapeHtml(lf.title)}</div>
                ${lf.total > 0 ? `<div><strong>Progresso alcançado:</strong> ${formatNumber(lf.done)} / ${formatNumber(lf.total)}</div>` : ''}
                ${lf.detail ? `<div style="margin-top:4px;">${escapeHtml(lf.detail)}</div>` : ''}
              </div>
            ` : `
              <div class="ai-bg-meta">
                Nenhuma tarefa de IA está rodando em segundo plano agora.
              </div>
            `}
          </div>
          <div class="ai-bg-footer">
            <span class="ai-bg-meta">Assistente Global</span>
            <button type="button" class="ai-bg-btn ai-bg-btn--primary" id="ai-bg-open-qa">Abrir Assistente IA</button>
          </div>
        </div>
      `;
      bindSheetEvents();
      return;
    }

    const isPaused = t.status === 'paused';
    const isCooldown = t.status === 'cooldown';
    const instPill = t.instance === 'pro'
      ? '<span class="ai-bg-pill ai-bg-pill--pro">Instância Pro (Créditos)</span>'
      : '<span class="ai-bg-pill ai-bg-pill--free">Instância Free Tier</span>';
    const statusPill = isPaused
      ? '<span class="ai-bg-pill ai-bg-pill--paused">Pausada</span>'
      : (isCooldown
          ? `<span class="ai-bg-pill">Aguardando cota (${escapeHtml(formatCountdown(t.cooldownUntil))})</span>`
          : '<span class="ai-bg-pill">Em execução</span>');

    backdrop.innerHTML = `
      <div class="ai-bg-sheet">
        <div class="ai-bg-head">
          <div class="ai-bg-title-wrap">
            <span style="color:var(--accent);display:inline-flex;">${renderUiIcon('geminiAi', { size: 17 })}</span>
            <span class="ai-bg-title">${escapeHtml(t.title)}</span>
          </div>
          <button type="button" class="ai-bg-btn" id="ai-bg-close" style="min-height:30px;padding:0 8px;" aria-label="Fechar">${renderUiIcon('close', { size: 14 })}</button>
        </div>

        <div class="ai-bg-body">
          <div class="ai-bg-pill-row">
            ${instPill}
            ${statusPill}
            ${t.modelId ? `<span class="ai-bg-pill">${escapeHtml(t.modelId)}</span>` : ''}
          </div>

          ${t.total > 0 ? `
            <div>
              <div style="display:flex;justify-content:space-between;font-size:12.4px;font-weight:700;margin-bottom:5px;">
                <span>Progresso</span>
                <span>${formatNumber(t.done)} / ${formatNumber(t.total)} (${t.pct}%)</span>
              </div>
              <div class="ai-bg-prog-track">
                <div class="ai-bg-prog-fill" style="width:${t.pct}%;"></div>
              </div>
            </div>
          ` : ''}

          <div class="ai-bg-meta">
            ${t.currentItem ? `<div><strong>Atual:</strong> ${escapeHtml(t.currentItem)}</div>` : ''}
            ${t.detail ? `<div>${escapeHtml(t.detail)}</div>` : ''}
            ${isCooldown && t.cooldownReason ? `<div style="margin-top:3px;color:var(--accent);">${escapeHtml(t.cooldownReason)}</div>` : ''}
            ${t.tokensUsed > 0 ? `<div style="margin-top:3px;">Tokens nesta tarefa: <strong>${formatNumber(t.tokensUsed)}</strong></div>` : ''}
          </div>

          <div class="ai-bg-actions">
            ${t.canPause ? (isPaused ? `
              <button type="button" class="ai-bg-btn ai-bg-btn--primary" id="ai-bg-resume">
                ${ICON_PLAY_SVG}<span>Retomar</span>
              </button>
            ` : `
              <button type="button" class="ai-bg-btn ai-bg-btn--warn" id="ai-bg-pause">
                ${ICON_PAUSE_SVG}<span>Pausar</span>
              </button>
            `) : ''}
            <button type="button" class="ai-bg-btn ai-bg-btn--danger" id="ai-bg-stop">
              ${ICON_STOP_SVG}<span>Parar</span>
            </button>
          </div>
        </div>

        <div class="ai-bg-footer">
          <span class="ai-bg-meta">Tradutor, Ajuda e Manutenção</span>
          <button type="button" class="ai-bg-btn" id="ai-bg-open-qa" style="min-height:30px;font-size:12.2px;">Abrir Assistente IA</button>
        </div>
      </div>
    `;
    bindSheetEvents();
  }

  function bindSheetEvents() {
    backdrop.querySelector('#ai-bg-close')?.addEventListener('click', closeAiBackgroundControlSheet);
    backdrop.querySelector('#ai-bg-pause')?.addEventListener('click', () => {
      if (pauseBackgroundTask()) {
        emitToast('Tarefa da IA pausada. O tablet está livre; toque no ícone ou na notificação para retomar.', onToast);
      }
    });
    backdrop.querySelector('#ai-bg-resume')?.addEventListener('click', () => {
      if (resumeBackgroundTask()) {
        emitToast('Tarefa da IA retomada.', onToast);
      }
    });
    backdrop.querySelector('#ai-bg-stop')?.addEventListener('click', () => {
      if (stopBackgroundTask()) {
        emitToast('Tarefa da IA interrompida.', onToast);
      }
    });
    backdrop.querySelector('#ai-bg-open-qa')?.addEventListener('click', () => {
      closeAiBackgroundControlSheet();
      if (typeof onOpenAssistant === 'function') {
        onOpenAssistant();
      } else {
        const btn = document.getElementById('btn-ai-quick-top');
        if (btn) {
          bypassTopbarHookOnce = true;
          btn.click();
        }
      }
    });
  }

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) closeAiBackgroundControlSheet();
  });

  const onKey = (ev) => {
    if (ev.key === 'Escape') closeAiBackgroundControlSheet();
  };
  window.addEventListener('keydown', onKey);

  unsub = subscribeBackgroundState((snap) => renderSheet(snap));
  tickTimer = window.setInterval(() => {
    if (activeTask && activeTask.status === 'cooldown') {
      renderSheet(getBackgroundSnapshot());
    }
  }, 1000);

  activeSheetCleanup = () => {
    if (tickTimer) window.clearInterval(tickTimer);
    if (unsub) unsub();
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
  };
}

export function initAiBackgroundIndicator() {
  ensureBackgroundIndicatorStyles();
  syncTopbarAiButton();
}

// FIM ai-background-controller.js

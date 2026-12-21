import { nativeBridge } from '../bridge/native-bridge.js';
import { hasGeminiApiKey } from '../ai/gemini-config.js';
import {
  ensureGeminiUiStyles,
  renderGeminiMarkdown
} from './gemini-ui-renderer.js';
import {
  SOURCE_LANGUAGES,
  getActiveTranslationSession,
  subscribeTranslationSession,
  subscribeSavedTranslationsIndex,
  ensureSavedTranslationsIndexLoaded,
  isSavedTranslationKeyCached,
  getSavedSourceLangPref,
  saveSourceLangPref,
  setTranslationViewMode,
  clearActiveTranslationFromDom,
  saveActiveTranslation,
  removeSavedActiveTranslation,
  findSavedTranslationForCurrentScreen,
  applySavedTranslationToCurrentScreen,
  translateCurrentScreen,
  listSavedTranslations,
  deleteSavedTranslation,
  detectActiveScreenContext,
  extractTranslatableNodes,
  computeScreenContentKey
} from '../ai/gemini-screen-translator.js';
import { askContextualScreenAssistant } from '../ai/gemini-screen-guide.js';
import {
  buildUserProblemReport,
  executeExternalAiInstruction,
  runReadOnlyHealthChecks,
  redactSensitiveText
} from '../ai/gemini-maintenance-agent.js';
import { formatAiBlueprintReport } from '../core/app-ai-blueprint.js';
import { renderUiIcon } from './ui-icons.js';
import { claimMenu, registerMenuCloser } from './menu-coordinator.js';

let activeAssistantClose = null;
let floatBarEl = null;
let floatBarUnsub = null;
let savedIndexUnsub = null;
let floatBarObserver = null;
let badgeDomObservers = [];
let badgeSyncTimer = null;
let isSyncingBadge = false;
let badgeWatcherInstalled = false;
let floatBarCallbacks = {
  getWorkspaceHint: () => '',
  onOpenFullAi: null,
  onOpenSettings: null,
  onToast: null
};

const GUIDE_PRESETS = Object.freeze([
  {
    id: 'offers',
    label: 'O que este recurso disponibiliza?',
    prompt: 'Liste de forma clara e objetiva tudo o que este recurso / tela atual disponibiliza no aplicativo.'
  },
  {
    id: 'how',
    label: 'O que esta tela faz e como usar?',
    prompt: 'Explique o que esta tela faz, qual a finalidade dos controles visíveis aqui e como aproveitar melhor na prática.'
  },
  {
    id: 'ai_deliver',
    label: 'O que a IA pode me entregar aqui?',
    prompt: 'Explique o que a IA do aplicativo consegue fazer e entregar especificamente nesta página atual.'
  }
]);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function copyTextSafe(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) { /* fallback */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch (err) {
    return false;
  }
}

async function readClipboardSafe() {
  try {
    if (nativeBridge && typeof nativeBridge.readClipboard === 'function' && nativeBridge.isNative()) {
      const res = await nativeBridge.readClipboard();
      if (res && res.ok && typeof res.text === 'string') return res.text;
    }
  } catch (err) { /* fallback abaixo */ }
  try {
    if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
      return await navigator.clipboard.readText();
    }
  } catch (err) { /* indisponível no WebView */ }
  return null;
}

function isSessionDomAlive(sess) {
  // A tela pode redesenhar o conteúdo (ex.: expandir categoria nos Tópicos
  // de Nave troca todos os nós de texto); a sessão continua viva enquanto a
  // raiz estiver na tela — o tradutor reaplica pelo mapa de textos.
  return Boolean(sess && sess.rootEl && sess.rootEl.isConnected);
}

function getLiveTranslationSession() {
  const sess = getActiveTranslationSession();
  if (!sess) return null;
  if (!isSessionDomAlive(sess)) {
    clearActiveTranslationFromDom();
    return null;
  }
  return sess;
}

function ensureAiQuickAssistantStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('ai-quick-assistant-styles')) return;

  const style = document.createElement('style');
  style.id = 'ai-quick-assistant-styles';
  style.textContent = `
    .ai-qa-overlay {
      position: fixed;
      inset: 0;
      z-index: 1580;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 14px;
      background: rgba(15, 18, 24, 0.48);
      backdrop-filter: blur(2px);
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .ai-qa-sheet {
      width: min(100%, 660px);
      max-height: min(89dvh, 780px);
      display: flex;
      flex-direction: column;
      border-radius: var(--ui-radius-lg, 14px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-elevated, #fdfcf9);
      color: var(--text-main, #1f2328);
      box-shadow: 0 18px 46px rgba(15, 20, 28, 0.30);
      overflow: hidden;
    }
    .ai-qa-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 15px;
      background: var(--bg-surface, #fbf9f4);
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      flex-shrink: 0;
    }
    .ai-qa-head-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      flex: 1;
    }
    .ai-qa-ic-badge {
      width: 34px;
      height: 34px;
      border-radius: var(--v3-radius-ctrl, 8px);
      background: var(--accent-soft, rgba(39, 76, 119, 0.12));
      color: var(--accent, #274c77);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .ai-qa-title-wrap {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .ai-qa-title {
      margin: 0;
      font-size: 16.5px;
      font-weight: 700;
      line-height: 1.2;
      color: var(--text-main, #1f2328);
    }
    .ai-qa-sub {
      font-size: 12.5px;
      color: var(--text-muted, #5a616a);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ai-qa-head-actions {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    .ai-qa-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-height: 36px;
      padding: 5px 12px;
      border-radius: var(--v3-radius-ctrl, 8px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13.5px;
      font-weight: 600;
      line-height: 1.2;
      cursor: pointer;
    }
    .ai-qa-btn:disabled {
      opacity: 0.55;
      cursor: default;
    }
    .ai-qa-btn--primary {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    .ai-qa-btn--soft {
      background: var(--accent-soft, rgba(39, 76, 119, 0.11));
      border-color: var(--accent, #274c77);
      color: var(--accent, #274c77);
    }
    .ai-qa-btn--danger {
      background: rgba(185, 28, 28, 0.10);
      border-color: rgba(185, 28, 28, 0.30);
      color: #b91c1c;
    }
    [data-theme="dark"] .ai-qa-btn--danger {
      background: rgba(248, 113, 113, 0.14);
      border-color: rgba(248, 113, 113, 0.32);
      color: #fca5a5;
    }
    .ai-qa-btn--icon {
      width: 36px;
      padding: 0;
    }
    .ai-qa-tabs {
      display: flex;
      gap: 6px;
      padding: 9px 15px;
      background: var(--bg-surface, #fbf9f4);
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      flex-shrink: 0;
    }
    .ai-qa-tab {
      flex: 1;
      min-height: 38px;
      padding: 6px 8px;
      border-radius: var(--v3-radius-ctrl, 8px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13.5px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ai-qa-tab.is-active {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    .ai-qa-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 14px 15px 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      -webkit-overflow-scrolling: touch;
    }
    .ai-qa-card {
      padding: 13px 14px;
      border-radius: var(--v3-radius-card, 10px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .ai-qa-card--accent {
      border-color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.08));
    }
    .ai-qa-card-title {
      font-size: 14.5px;
      font-weight: 700;
      color: var(--text-main, #1f2328);
    }
    .ai-qa-muted {
      font-size: 13px;
      line-height: 1.48;
      color: var(--text-muted, #5a616a);
    }
    .ai-qa-field {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .ai-qa-label {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: var(--text-muted, #5a616a);
    }
    .ai-qa-select,
    .ai-qa-input,
    .ai-qa-textarea {
      width: 100%;
      box-sizing: border-box;
      border-radius: var(--v3-radius-ctrl, 8px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 14.5px;
    }
    .ai-qa-select,
    .ai-qa-input {
      min-height: 40px;
      padding: 0 12px;
    }
    .ai-qa-textarea {
      min-height: 68px;
      padding: 9px 12px;
      line-height: 1.45;
      resize: vertical;
    }
    .ai-qa-textarea--mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12.6px;
      line-height: 1.45;
    }
    .ai-qa-code-out {
      width: 100%;
      min-height: 180px;
      max-height: 320px;
      box-sizing: border-box;
      padding: 10px 11px;
      border-radius: var(--v3-radius-ctrl, 8px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
      line-height: 1.45;
      resize: vertical;
      white-space: pre;
      overflow: auto;
    }
    .ai-qa-part-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ai-qa-part-tag {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: var(--v3-radius-tag, 6px);
      background: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
      font-size: 11.5px;
      font-weight: 700;
      letter-spacing: 0.02em;
      text-transform: uppercase;
    }
    .ai-qa-ro-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 8px 11px;
      border-radius: var(--v3-radius-ctrl, 8px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--accent-soft, rgba(39, 76, 119, 0.09));
      color: var(--text-main, #1f2328);
      font-size: 12.5px;
      line-height: 1.4;
    }
    .ai-qa-check-row {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 13.2px;
      color: var(--text-main, #1f2328);
      cursor: pointer;
    }
    .ai-qa-check-row input[type="checkbox"] {
      width: 17px;
      height: 17px;
      flex-shrink: 0;
    }
    .ai-qa-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ai-qa-presets {
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .ai-qa-preset-btn {
      width: 100%;
      padding: 10px 12px;
      border-radius: var(--v3-radius-ctrl, 8px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 14px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .ai-qa-preset-btn:active {
      border-color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.10));
    }
    .ai-qa-answer {
      padding: 13px 14px;
      border-radius: var(--v3-radius-card, 10px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #fbf9f4);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .ai-qa-answer-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 12px;
      color: var(--text-muted, #5a616a);
      padding-bottom: 6px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.10));
    }
    .ai-qa-saved-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 9px 10px;
      border-radius: var(--v3-radius-ctrl, 8px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.11));
      background: var(--bg-app, #f5f1e8);
    }
    .ai-qa-saved-info {
      min-width: 0;
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .ai-qa-saved-title {
      font-size: 13.5px;
      font-weight: 600;
      color: var(--text-main, #1f2328);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ai-qa-saved-meta {
      font-size: 11.8px;
      color: var(--text-muted, #5a616a);
    }
    .ai-qa-err {
      padding: 10px 12px;
      border-radius: var(--v3-radius-ctrl, 8px);
      border: 1px solid rgba(185, 28, 28, 0.35);
      background: rgba(185, 28, 28, 0.08);
      color: #b91c1c;
      font-size: 13.5px;
      font-weight: 600;
    }
    [data-theme="dark"] .ai-qa-err {
      color: #fca5a5;
      background: rgba(248, 113, 113, 0.14);
    }

    /* Etiqueta padronizada (Nível 3) para textos com tradução disponível */
    .ai-tr-badge-bar {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      margin: 6px 0 4px;
    }
    .ai-tr-avail-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-height: 0;
      padding: 2px 8px;
      border-radius: var(--v3-radius-tag, 6px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--accent-soft, rgba(39, 76, 119, 0.11));
      color: var(--accent, #274c77);
      font-family: var(--font-ui, system-ui, sans-serif);
      font-size: 11.8px;
      font-weight: 600;
      line-height: 1.3;
      letter-spacing: 0.005em;
      cursor: pointer;
      white-space: nowrap;
      vertical-align: middle;
      flex-shrink: 0;
      transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
    }
    .ai-tr-avail-badge:active {
      transform: scale(0.97);
    }
    .ai-tr-avail-badge.is-translated {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    .ai-tr-avail-badge--inline-end {
      margin-left: auto;
    }

    /* Barra flutuante compacta para alternar Traduzido / Original e Salvar */
    .ai-tr-floatbar {
      position: fixed;
      left: 50%;
      bottom: calc(14px + env(safe-area-inset-bottom, 0px));
      transform: translateX(-50%);
      z-index: 1490;
      max-width: calc(100vw - 20px);
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 8px;
      border-radius: var(--ui-radius-md, 10px);
      border: 1px solid var(--accent, #274c77);
      background: var(--bg-elevated, #fdfcf9);
      color: var(--text-main, #1f2328);
      box-shadow: 0 10px 28px rgba(15, 20, 28, 0.24);
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .ai-tr-seg {
      display: inline-flex;
      padding: 2px;
      border-radius: var(--v3-radius-sub, 7px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      gap: 2px;
    }
    .ai-tr-seg-btn {
      min-height: 30px;
      padding: 0 10px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--text-muted, #5a616a);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
    }
    .ai-tr-seg-btn.is-active {
      background: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    .ai-tr-mini-btn {
      min-height: 34px;
      padding: 0 10px;
      border-radius: var(--v3-radius-sub, 7px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      white-space: nowrap;
    }
    .ai-tr-mini-btn.is-saved {
      border-color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.12));
      color: var(--accent, #274c77);
    }
    .ai-tr-mini-btn--close {
      width: 32px;
      padding: 0;
      font-size: 16px;
    }
  `;
  document.head.appendChild(style);
}

// ============================================================================
// ETIQUETA AUTOMÁTICA NOS TEXTOS COM TRADUÇÃO DISPONÍVEL
// ============================================================================

function removeInjectedTranslationBadges() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('[data-ai-tr-badge-host="1"]').forEach((el) => {
    el.remove();
  });
}

function isOwnAiMutation(mutation) {
  const isOwnNode = (node) => {
    if (!node || node.nodeType !== 1) return false;
    return Boolean(
      node.id === 'ai-quick-overlay' ||
      node.id === 'toast-box' ||
      node.getAttribute('data-ai-tr-badge-host') === '1' ||
      node.classList.contains('ai-tr-floatbar') ||
      node.classList.contains('ai-tr-avail-badge') ||
      node.classList.contains('ai-tr-badge-bar') ||
      node.classList.contains('ai-qa-overlay')
    );
  };

  if (isOwnNode(mutation.target)) return true;

  const added = Array.from(mutation.addedNodes || []);
  const removed = Array.from(mutation.removedNodes || []);
  if (!added.length && !removed.length) return false;

  const allNodes = [...added, ...removed];
  return allNodes.every(isOwnNode);
}

function createTranslationBadgeButton({ isTranslated, workspaceHint }) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `ai-tr-avail-badge${isTranslated ? ' is-translated' : ''}`;
  btn.setAttribute('data-ai-no-translate', '1');
  btn.setAttribute('data-bref-skip', '1');
  btn.title = isTranslated
    ? 'Exibindo tradução em Português do Brasil • toque para voltar ao original'
    : 'Tradução salva disponível em Português do Brasil • toque para exibir';
  btn.innerHTML =
    `${renderUiIcon('geminiAi', { size: 12 })}` +
    `<span>${isTranslated ? 'Traduzido PT-BR' : 'Tradução PT-BR'}</span>`;

  btn.addEventListener('click', async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();

    const live = getLiveTranslationSession();
    const ctx = detectActiveScreenContext(workspaceHint);
    if (live && ctx && ctx.rootEl && live.rootEl === ctx.rootEl) {
      setTranslationViewMode(live.mode === 'translated' ? 'original' : 'translated');
      return;
    }

    const sess = await applySavedTranslationToCurrentScreen(workspaceHint);
    if (sess) {
      renderTranslationFloatBar();
      if (typeof floatBarCallbacks.onToast === 'function') {
        floatBarCallbacks.onToast('Tradução salva exibida (original preservado).');
      }
    }
  });

  return btn;
}

function mountTranslationBadge(ctx, btn) {
  const rootEl = ctx && ctx.rootEl;
  if (!rootEl || !rootEl.isConnected) return;

  if (ctx.screenId === 'commentary') {
    const cmtHead = rootEl.querySelector('.cmt-entry-head');
    if (cmtHead) {
      btn.setAttribute('data-ai-tr-badge-host', '1');
      btn.classList.add('ai-tr-avail-badge--inline-end');
      const scopeBadge = cmtHead.querySelector('.cmt-scope-badge');
      if (scopeBadge) cmtHead.insertBefore(btn, scopeBadge);
      else cmtHead.appendChild(btn);
      return;
    }
  }

  if (ctx.screenId === 'dictionary') {
    const dictHead = rootEl.querySelector('.dict-entry-header, .dct-entry-head');
    if (dictHead) {
      const bar = document.createElement('div');
      bar.className = 'ai-tr-badge-bar';
      bar.setAttribute('data-ai-tr-badge-host', '1');
      bar.setAttribute('data-ai-no-translate', '1');
      bar.appendChild(btn);
      dictHead.appendChild(bar);
      return;
    }
  }

  if (ctx.screenId === 'bible') {
    const chapHead = rootEl.querySelector('.chapter-header');
    if (chapHead) {
      const bar = document.createElement('div');
      bar.className = 'ai-tr-badge-bar';
      bar.setAttribute('data-ai-tr-badge-host', '1');
      bar.setAttribute('data-ai-no-translate', '1');
      bar.appendChild(btn);
      chapHead.appendChild(bar);
      return;
    }
  }

  if (ctx.screenId === 'people') {
    const badgesRow = rootEl.querySelector('.pt-badges-row');
    if (badgesRow) {
      btn.setAttribute('data-ai-tr-badge-host', '1');
      badgesRow.appendChild(btn);
      return;
    }
  }

  if (ctx.screenId === 'timeline') {
    const evBadges = rootEl.querySelector('.ev-hero-badges');
    if (evBadges) {
      btn.setAttribute('data-ai-tr-badge-host', '1');
      evBadges.appendChild(btn);
      return;
    }
  }

  if (ctx.screenId === 'photos') {
    const captionBox = rootEl.querySelector('.photo-caption-box');
    if (captionBox) {
      const bar = document.createElement('div');
      bar.className = 'ai-tr-badge-bar';
      bar.setAttribute('data-ai-tr-badge-host', '1');
      bar.setAttribute('data-ai-no-translate', '1');
      bar.appendChild(btn);
      captionBox.prepend(bar);
      return;
    }
  }

  const bar = document.createElement('div');
  bar.className = 'ai-tr-badge-bar';
  bar.setAttribute('data-ai-tr-badge-host', '1');
  bar.setAttribute('data-ai-no-translate', '1');
  bar.appendChild(btn);
  rootEl.prepend(bar);
}

export function syncTranslationAvailabilityBadge() {
  if (isSyncingBadge || typeof document === 'undefined') return;
  isSyncingBadge = true;

  try {
    const workspaceHint = typeof floatBarCallbacks.getWorkspaceHint === 'function'
      ? floatBarCallbacks.getWorkspaceHint()
      : '';
    const ctx = detectActiveScreenContext(workspaceHint);

    removeInjectedTranslationBadges();

    if (!ctx || !ctx.rootEl) return;

    const liveSess = getLiveTranslationSession();
    const isLiveHere = Boolean(liveSess && liveSess.rootEl === ctx.rootEl);

    let hasAvailableTranslation = false;
    let isCurrentlyTranslated = false;

    if (isLiveHere) {
      hasAvailableTranslation = Boolean(liveSess.isSaved || liveSess.mode === 'translated');
      isCurrentlyTranslated = liveSess.mode === 'translated';
    } else {
      const nodes = extractTranslatableNodes(ctx.rootEl);
      if (nodes.length) {
        const key = computeScreenContentKey(ctx, nodes);
        hasAvailableTranslation = isSavedTranslationKeyCached(key);
      }
    }

    if (!hasAvailableTranslation) return;

    ensureAiQuickAssistantStyles();
    const btn = createTranslationBadgeButton({
      isTranslated: isCurrentlyTranslated,
      workspaceHint
    });
    mountTranslationBadge(ctx, btn);
  } finally {
    isSyncingBadge = false;
  }
}

function scheduleTranslationBadgeSync(delayMs = 140) {
  if (badgeSyncTimer) {
    window.clearTimeout(badgeSyncTimer);
  }
  badgeSyncTimer = window.setTimeout(() => {
    badgeSyncTimer = null;
    syncTranslationAvailabilityBadge();
  }, delayMs);
}

function installBadgeWatchers() {
  if (badgeWatcherInstalled || typeof document === 'undefined') return;
  badgeWatcherInstalled = true;

  if (typeof MutationObserver !== 'undefined') {
    const handleMutations = (mutations) => {
      if (isSyncingBadge) return;
      if (mutations.every(isOwnAiMutation)) return;
      scheduleTranslationBadgeSync(150);
    };

    const readerEl = document.getElementById('reader-content');
    if (readerEl) {
      const obs = new MutationObserver(handleMutations);
      obs.observe(readerEl, { childList: true, subtree: true });
      badgeDomObservers.push(obs);
    }

    const modalRoot = document.getElementById('modal-root');
    if (modalRoot) {
      const obs = new MutationObserver(handleMutations);
      obs.observe(modalRoot, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class']
      });
      badgeDomObservers.push(obs);
    }

    const bodyObs = new MutationObserver(handleMutations);
    bodyObs.observe(document.body, { childList: true });
    badgeDomObservers.push(bodyObs);
  }

  document.addEventListener('click', (ev) => {
    const target = ev.target;
    if (target && target.closest && (
      target.closest('#ai-quick-overlay') ||
      target.closest('.ai-tr-floatbar') ||
      target.closest('[data-ai-tr-badge-host="1"]')
    )) {
      return;
    }
    scheduleTranslationBadgeSync(240);
  }, { passive: true });
}

// ============================================================================
// BARRA FLUTUANTE DE ALTERNÂNCIA (TRADUZIDO / ORIGINAL / SALVAR)
// ============================================================================

function stopFloatBarObserver() {
  if (floatBarObserver) {
    try { floatBarObserver.disconnect(); } catch (err) { /* noop */ }
    floatBarObserver = null;
  }
}

function removeFloatBar() {
  stopFloatBarObserver();
  if (floatBarEl) {
    floatBarEl.remove();
    floatBarEl = null;
  }
}

function renderTranslationFloatBar() {
  const sess = getLiveTranslationSession();
  if (!sess) {
    removeFloatBar();
    return;
  }

  ensureAiQuickAssistantStyles();

  if (!floatBarEl || !floatBarEl.isConnected) {
    floatBarEl = document.createElement('div');
    floatBarEl.className = 'ai-tr-floatbar';
    floatBarEl.setAttribute('data-ai-no-translate', '1');
    floatBarEl.setAttribute('data-bref-skip', '1');
    document.body.appendChild(floatBarEl);
  }

  stopFloatBarObserver();
  if (typeof MutationObserver !== 'undefined' && sess.rootEl) {
    floatBarObserver = new MutationObserver(() => {
      if (!isSessionDomAlive(sess)) {
        clearActiveTranslationFromDom();
        removeFloatBar();
      }
    });
    try {
      floatBarObserver.observe(sess.rootEl, { childList: true, subtree: true });
    } catch (err) { /* noop */ }
  }

  const isTranslated = sess.mode === 'translated';
  const isSaved = Boolean(sess.isSaved);

  floatBarEl.innerHTML = `
    <div class="ai-tr-seg" role="group" aria-label="Alternar original e tradução">
      <button type="button" class="ai-tr-seg-btn${isTranslated ? ' is-active' : ''}" data-tr-mode="translated">Traduzido</button>
      <button type="button" class="ai-tr-seg-btn${!isTranslated ? ' is-active' : ''}" data-tr-mode="original">Original</button>
    </div>
    <button type="button" class="ai-tr-mini-btn${isSaved ? ' is-saved' : ''}" id="ai-tr-float-save" title="${isSaved ? 'Tradução salva neste aparelho' : 'Salvar tradução localmente'}">
      ${isSaved ? 'Salva &#10003;' : 'Salvar'}
    </button>
    <button type="button" class="ai-tr-mini-btn" id="ai-tr-float-open" title="Abrir opções do tradutor IA" aria-label="Opções de tradução">
      ${renderUiIcon('geminiAi', { size: 14 })}
    </button>
    <button type="button" class="ai-tr-mini-btn ai-tr-mini-btn--close" id="ai-tr-float-close" title="Voltar ao original e fechar barra" aria-label="Restaurar original e fechar barra">&times;</button>
  `;

  floatBarEl.querySelectorAll('[data-tr-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.getAttribute('data-tr-mode') || 'translated';
      setTranslationViewMode(nextMode);
    });
  });

  floatBarEl.querySelector('#ai-tr-float-save')?.addEventListener('click', async () => {
    const live = getLiveTranslationSession();
    if (!live) return;
    if (live.isSaved) {
      if (typeof floatBarCallbacks.onToast === 'function') {
        floatBarCallbacks.onToast('Esta tradução já está salva. Toque no ícone da IA para gerenciar.');
      }
      return;
    }
    const ok = await saveActiveTranslation();
    if (typeof floatBarCallbacks.onToast === 'function') {
      floatBarCallbacks.onToast(ok ? 'Tradução salva neste aparelho (original preservado).' : 'Não foi possível salvar a tradução.');
    }
  });

  floatBarEl.querySelector('#ai-tr-float-open')?.addEventListener('click', () => {
    openAiQuickAssistant({
      workspaceHint: typeof floatBarCallbacks.getWorkspaceHint === 'function'
        ? floatBarCallbacks.getWorkspaceHint()
        : '',
      initialTab: 'translate',
      onOpenFullAi: floatBarCallbacks.onOpenFullAi,
      onOpenSettings: floatBarCallbacks.onOpenSettings,
      onToast: floatBarCallbacks.onToast
    });
  });

  floatBarEl.querySelector('#ai-tr-float-close')?.addEventListener('click', () => {
    clearActiveTranslationFromDom();
    removeFloatBar();
  });
}

export function initAiQuickAssistantBar({
  getWorkspaceHint = () => '',
  onOpenFullAi = null,
  onOpenSettings = null,
  onToast = null
} = {}) {
  floatBarCallbacks = {
    getWorkspaceHint,
    onOpenFullAi,
    onOpenSettings,
    onToast
  };
  if (typeof floatBarUnsub === 'function') {
    floatBarUnsub();
  }
  floatBarUnsub = subscribeTranslationSession(() => {
    renderTranslationFloatBar();
    scheduleTranslationBadgeSync(40);
  });

  if (typeof savedIndexUnsub === 'function') {
    savedIndexUnsub();
  }
  savedIndexUnsub = subscribeSavedTranslationsIndex(() => {
    scheduleTranslationBadgeSync(60);
  });

  installBadgeWatchers();
  ensureSavedTranslationsIndexLoaded().then(() => {
    scheduleTranslationBadgeSync(80);
  });
}

export function closeAiQuickAssistant() {
  if (typeof activeAssistantClose === 'function') {
    const fn = activeAssistantClose;
    activeAssistantClose = null;
    fn();
  }
}

registerMenuCloser('ai-quick', closeAiQuickAssistant,
  () => document.getElementById('ai-quick-overlay'));

export function openAiQuickAssistant({
  workspaceHint = '',
  initialTab = '',
  onOpenFullAi = null,
  onOpenSettings = null,
  onToast = null
} = {}) {
  closeAiQuickAssistant();
  claimMenu('ai-quick');
  ensureGeminiUiStyles();
  ensureAiQuickAssistantStyles();

  if (typeof onOpenFullAi === 'function') floatBarCallbacks.onOpenFullAi = onOpenFullAi;
  if (typeof onOpenSettings === 'function') floatBarCallbacks.onOpenSettings = onOpenSettings;
  if (typeof onToast === 'function') floatBarCallbacks.onToast = onToast;
  if (!floatBarUnsub) {
    floatBarUnsub = subscribeTranslationSession(() => {
      renderTranslationFloatBar();
      scheduleTranslationBadgeSync(40);
    });
  }

  const screenCtx = detectActiveScreenContext(workspaceHint);
  const langPref = getSavedSourceLangPref();

  let activeTab = (initialTab === 'guide' || initialTab === 'translate' || initialTab === 'maintenance')
    ? initialTab
    : (screenCtx.screenId === 'settings' ? 'guide' : 'translate');

  let sourceLang = langPref.langId || 'auto';
  let customLang = langPref.customLang || '';
  let savedForCurrent = null;
  let allSavedList = [];
  let showSavedList = false;

  let isTranslating = false;
  let trProgressMsg = '';
  let trError = '';
  let trAbort = null;

  let guideQuestion = '';
  let guideBusy = false;
  let guideAnswer = '';
  let guideModel = '';
  let guideError = '';
  let guideAbort = null;

  // Estado da aba Manutenção (3 partes — somente leitura)
  let maintProblemText = '';
  let maintIncludeAiTriage = true;
  let maintIncludeBlueprint = false;
  let maintInstructionText = '';
  let maintOutputText = '';
  let maintOutputOrigin = '';
  let maintOutputModel = '';
  let maintBusy = false;
  let maintBusySource = '';
  let maintProgressMsg = '';
  let maintError = '';
  let maintAbort = null;

  let destroyed = false;

  const notify = (msg) => {
    if (typeof onToast === 'function' && msg) onToast(msg);
    else if (typeof floatBarCallbacks.onToast === 'function' && msg) floatBarCallbacks.onToast(msg);
  };

  const overlay = document.createElement('div');
  overlay.id = 'ai-quick-overlay';
  overlay.className = 'ai-qa-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Assistente IA');
  overlay.setAttribute('data-ai-no-translate', '1');
  overlay.setAttribute('data-bref-skip', '1');
  document.body.appendChild(overlay);

  const unsubSession = subscribeTranslationSession(() => {
    if (!destroyed) render();
  });

  function close() {
    if (destroyed) return;
    destroyed = true;
    if (trAbort) { try { trAbort.abort(); } catch (err) { /* noop */ } trAbort = null; }
    if (guideAbort) { try { guideAbort.abort(); } catch (err) { /* noop */ } guideAbort = null; }
    if (maintAbort) { try { maintAbort.abort(); } catch (err) { /* noop */ } maintAbort = null; }
    unsubSession();
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
    if (activeAssistantClose === close) activeAssistantClose = null;
  }

  function onKeyDown(ev) {
    if (ev.key === 'Escape') {
      ev.stopPropagation();
      close();
    }
  }

  activeAssistantClose = close;
  window.addEventListener('keydown', onKeyDown);

  function scrollToMaintenanceOutput() {
    window.requestAnimationFrame(() => {
      const part3 = overlay.querySelector('#qa-maint-part3');
      if (part3 && typeof part3.scrollIntoView === 'function') {
        part3.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  }

  async function refreshSavedMetadata() {
    try {
      const [curRes, listRes] = await Promise.all([
        findSavedTranslationForCurrentScreen(workspaceHint),
        listSavedTranslations()
      ]);
      if (destroyed) return;
      savedForCurrent = (curRes && curRes.saved) || null;
      allSavedList = Array.isArray(listRes) ? listRes : [];
      if (activeTab === 'translate') render();
    } catch (err) { /* noop */ }
  }

  async function handleStartTranslation(forceRetranslate = false) {
    if (isTranslating || destroyed) return;
    if (!hasGeminiApiKey()) {
      trError = 'Nenhuma chave da API Gemini configurada. Cadastre sua chave gratuita em Configurações → Assistente IA.';
      render();
      return;
    }

    saveSourceLangPref(sourceLang, customLang);
    trError = '';
    isTranslating = true;
    trProgressMsg = 'Preparando conteúdo da tela e protegendo termos em grego/hebraico...';
    trAbort = new AbortController();
    render();

    try {
      const sess = await translateCurrentScreen({
        sourceLang,
        customLang,
        workspaceHint,
        forceRetranslate,
        signal: trAbort.signal,
        onProgress: (info) => {
          if (destroyed) return;
          trProgressMsg = (info && info.message) || 'Traduzindo...';
          render();
        }
      });
      if (destroyed) return;
      isTranslating = false;
      trProgressMsg = '';
      trAbort = null;
      renderTranslationFloatBar();
      scheduleTranslationBadgeSync(40);
      await refreshSavedMetadata();
      notify(sess && sess.isSaved
        ? 'Tradução aplicada (salva neste aparelho).'
        : 'Tradução aplicada em Português do Brasil. Use "Salvar" se desejar guardá-la.');
    } catch (err) {
      if (destroyed) return;
      isTranslating = false;
      trProgressMsg = '';
      trAbort = null;
      trError = (err && err.code === 'ABORTED')
        ? 'Tradução cancelada.'
        : ((err && err.message) || 'Falha ao traduzir o conteúdo.');
      render();
    }
  }

  async function handleAskGuide({ question = '', presetKind = '' } = {}) {
    if (guideBusy || destroyed) return;
    const cleanQ = String(question || guideQuestion || '').trim();
    if (!cleanQ && !presetKind) return;

    guideError = '';
    guideBusy = true;
    guideAbort = new AbortController();
    render();

    try {
      const res = await askContextualScreenAssistant({
        question: cleanQ,
        presetKind,
        workspaceHint,
        signal: guideAbort.signal
      });
      if (destroyed) return;
      guideBusy = false;
      guideAbort = null;
      guideAnswer = (res && res.text) || '';
      guideModel = (res && res.modelId) || '';
      if (!presetKind) guideQuestion = '';
      render();
    } catch (err) {
      if (destroyed) return;
      guideBusy = false;
      guideAbort = null;
      guideError = (err && err.code === 'ABORTED')
        ? 'Consulta cancelada.'
        : ((err && err.message) || 'Não foi possível consultar a IA agora.');
      render();
    }
  }

  async function handleBuildUserProblemReport() {
    if (maintBusy || destroyed) return;
    maintError = '';
    maintBusy = true;
    maintBusySource = 'problem';
    maintProgressMsg = 'Coletando diagnóstico técnico da tela aberta (somente leitura)...';
    maintAbort = new AbortController();
    render();

    try {
      const res = await buildUserProblemReport({
        problemDescription: maintProblemText,
        workspaceHint,
        includeBlueprint: maintIncludeBlueprint,
        includeAiTriage: maintIncludeAiTriage,
        signal: maintAbort.signal,
        onProgress: (msg) => {
          if (destroyed) return;
          maintProgressMsg = msg || 'Coletando informações...';
          render();
        }
      });
      if (destroyed) return;
      maintBusy = false;
      maintBusySource = '';
      maintProgressMsg = '';
      maintAbort = null;
      maintOutputText = (res && res.reportText) || '';
      maintOutputOrigin = 'Relatório do problema (Parte 1)';
      maintOutputModel = (res && res.modelId) || 'Coleta local';
      render();
      scrollToMaintenanceOutput();
      notify('Relatório técnico pronto na Parte 3.');
    } catch (err) {
      if (destroyed) return;
      maintBusy = false;
      maintBusySource = '';
      maintProgressMsg = '';
      maintAbort = null;
      maintError = (err && err.code === 'ABORTED')
        ? 'Coleta cancelada.'
        : ((err && err.message) || 'Falha ao montar relatório de diagnóstico.');
      render();
    }
  }

  async function handleExecuteAiInstruction() {
    if (maintBusy || destroyed) return;
    const cleanInstr = String(maintInstructionText || '').trim();
    if (!cleanInstr) {
      maintError = 'Cole na Parte 2 o comando ou a instrução enviada pela outra IA.';
      render();
      return;
    }

    maintError = '';
    maintBusy = true;
    maintBusySource = 'instruction';
    maintProgressMsg = 'Executando inspeção solicitada pela outra IA (somente leitura)...';
    maintAbort = new AbortController();
    render();

    try {
      const res = await executeExternalAiInstruction({
        instructionText: cleanInstr,
        workspaceHint,
        signal: maintAbort.signal,
        onProgress: (msg) => {
          if (destroyed) return;
          maintProgressMsg = msg || 'Inspecionando aplicativo...';
          render();
        }
      });
      if (destroyed) return;
      maintBusy = false;
      maintBusySource = '';
      maintProgressMsg = '';
      maintAbort = null;
      maintOutputText = (res && res.reportText) || '';
      maintOutputOrigin = 'Resposta à outra IA (Parte 2)';
      maintOutputModel = (res && res.modelId) || '';
      render();
      scrollToMaintenanceOutput();
      notify('Informações coletadas e prontas na Parte 3.');
    } catch (err) {
      if (destroyed) return;
      maintBusy = false;
      maintBusySource = '';
      maintProgressMsg = '';
      maintAbort = null;
      maintError = (err && err.code === 'ABORTED')
        ? 'Inspeção cancelada.'
        : ((err && err.message) || 'Falha ao executar instrução de manutenção.');
      render();
    }
  }

  async function handleQuickReadOnlyHealth() {
    if (maintBusy || destroyed) return;
    maintError = '';
    maintBusy = true;
    maintBusySource = 'quick';
    maintProgressMsg = 'Verificando módulos internos em modo somente leitura...';
    render();
    try {
      const res = await runReadOnlyHealthChecks();
      if (destroyed) return;
      maintBusy = false;
      maintBusySource = '';
      maintProgressMsg = '';
      maintOutputText = redactSensitiveText([
        '=== VERIFICAÇÃO DE INTEGRIDADE (SOMENTE LEITURA) ===',
        `Resultado: ${res.passed}/${res.total} módulos OK • ${res.checkedAt}`,
        '',
        JSON.stringify(res.checks, null, 2)
      ].join('\n'));
      maintOutputOrigin = 'Verificação de integridade';
      maintOutputModel = 'Somente leitura local';
      render();
      scrollToMaintenanceOutput();
    } catch (err) {
      if (destroyed) return;
      maintBusy = false;
      maintBusySource = '';
      maintProgressMsg = '';
      maintError = (err && err.message) || 'Falha na verificação de módulos.';
      render();
    }
  }

  function handleExportHiddenBlueprint() {
    if (maintBusy || destroyed) return;
    maintError = '';
    maintOutputText = redactSensitiveText(formatAiBlueprintReport({ section: 'all' }));
    maintOutputOrigin = 'Blueprint Técnico Oculto (Backup para IA)';
    maintOutputModel = 'Código interno';
    render();
    scrollToMaintenanceOutput();
    notify('Blueprint Técnico Oculto carregado na Parte 3.');
  }

  function buildTranslateTabHtml() {
    const liveSess = getLiveTranslationSession();
    const isCurrentTranslated = Boolean(liveSess && screenCtx.rootEl && liveSess.rootEl === screenCtx.rootEl);
    const hasKey = hasGeminiApiKey();

    const noKeyHtml = !hasKey
      ? `
        <div class="ai-qa-card ai-qa-card--accent">
          <div class="ai-qa-card-title">Chave gratuita do Gemini não configurada</div>
          <div class="ai-qa-muted">Configure sua chave gratuita em <strong>Configurações → Assistente IA</strong> para traduzir páginas com a IA.</div>
          <div class="ai-qa-row">
            <button type="button" class="ai-qa-btn ai-qa-btn--primary" data-qa-open-settings="1">Configurar Chave</button>
          </div>
        </div>
      `
      : '';

    const activeBarCardHtml = isCurrentTranslated
      ? `
        <div class="ai-qa-card ai-qa-card--accent">
          <div class="ai-qa-card-title">Tradução ativa nesta tela (${liveSess.mode === 'translated' ? 'Exibindo Traduzido' : 'Exibindo Original'})</div>
          <div class="ai-qa-muted">
            Origem: <strong>${escapeHtml(liveSess.sourceLangLabel || 'Automático')}</strong> &rarr; <strong>Português (BR)</strong>
            ${liveSess.modelId ? ` • ${escapeHtml(liveSess.modelId)}` : ''}
          </div>
          <div class="ai-qa-row">
            <button type="button" class="ai-qa-btn${liveSess.mode === 'translated' ? ' ai-qa-btn--primary' : ''}" data-qa-tr-mode="translated">Ver Traduzido</button>
            <button type="button" class="ai-qa-btn${liveSess.mode === 'original' ? ' ai-qa-btn--primary' : ''}" data-qa-tr-mode="original">Ver Original</button>
            ${liveSess.isSaved
              ? '<button type="button" class="ai-qa-btn ai-qa-btn--danger" id="qa-btn-unsave">Remover salva</button>'
              : '<button type="button" class="ai-qa-btn ai-qa-btn--soft" id="qa-btn-save">Salvar tradução</button>'}
            <button type="button" class="ai-qa-btn" id="qa-btn-clear-tr">Fechar tradução</button>
          </div>
        </div>
      `
      : '';

    const savedBannerHtml = (!isCurrentTranslated && savedForCurrent)
      ? `
        <div class="ai-qa-card ai-qa-card--accent">
          <div class="ai-qa-card-title">Existe uma tradução salva para esta página</div>
          <div class="ai-qa-muted">
            Salva em ${new Date(savedForCurrent.savedAt || Date.now()).toLocaleString('pt-BR')} (${escapeHtml(savedForCurrent.sourceLangLabel || 'Automático')} &rarr; PT-BR). Carregue sem gastar cota da IA.
          </div>
          <div class="ai-qa-row">
            <button type="button" class="ai-qa-btn ai-qa-btn--primary" id="qa-btn-apply-saved">Mostrar tradução salva</button>
            <button type="button" class="ai-qa-btn ai-qa-btn--danger" id="qa-btn-del-cur-saved">Apagar salva</button>
          </div>
        </div>
      `
      : '';

    const savedListHtml = allSavedList.length
      ? `
        <div class="ai-qa-card">
          <div class="ai-qa-row" style="justify-content:space-between;">
            <span class="ai-qa-card-title">Traduções salvas (${allSavedList.length})</span>
            <button type="button" class="ai-qa-btn" id="qa-btn-toggle-saved">${showSavedList ? 'Ocultar' : 'Ver lista'}</button>
          </div>
          ${showSavedList ? `
            <div style="display:flex;flex-direction:column;gap:6px;">
              ${allSavedList.slice(0, 30).map((item) => `
                <div class="ai-qa-saved-item">
                  <div class="ai-qa-saved-info">
                    <span class="ai-qa-saved-title">${escapeHtml(item.title || item.screenLabel || 'Página')}</span>
                    <span class="ai-qa-saved-meta">${escapeHtml(item.sourceLangLabel || 'Automático')} &rarr; PT-BR • ${new Date(item.savedAt || Date.now()).toLocaleDateString('pt-BR')}</span>
                  </div>
                  <button type="button" class="ai-qa-btn ai-qa-btn--danger" data-qa-del-saved-key="${escapeHtml(item.key)}" style="min-height:32px;padding:0 10px;font-size:12px;">Excluir</button>
                </div>
              `).join('')}
            </div>
          ` : '<div class="ai-qa-muted">Suas traduções ficam guardadas apenas no seu aparelho, sem modificar nenhum módulo original.</div>'}
        </div>
      `
      : '';

    return `
      ${noKeyHtml}
      ${activeBarCardHtml}
      ${savedBannerHtml}

      <div class="ai-qa-card">
        <div class="ai-qa-card-title">Traduzir conteúdo desta tela</div>
        <div class="ai-qa-muted">
          Destino fixo: <strong>Português do Brasil (pt-BR)</strong>. Palavras em <strong>grego, hebraico, aramaico, siríaco</strong>, transliterações teológicas e códigos Strong/Morfologia são preservados intactos.
        </div>

        <div class="ai-qa-field">
          <label class="ai-qa-label" for="qa-source-lang">Idioma do texto a traduzir</label>
          <select id="qa-source-lang" class="ai-qa-select" ${isTranslating ? 'disabled' : ''}>
            ${SOURCE_LANGUAGES.map((l) => (
              `<option value="${escapeHtml(l.id)}"${sourceLang === l.id ? ' selected' : ''}>${escapeHtml(l.label)}</option>`
            )).join('')}
          </select>
        </div>

        ${sourceLang === 'other' ? `
          <div class="ai-qa-field">
            <label class="ai-qa-label" for="qa-custom-lang">Informe o idioma de origem</label>
            <input
              type="text"
              id="qa-custom-lang"
              class="ai-qa-input"
              placeholder="Ex.: Russo, Polonês, Sueco, Chinês..."
              value="${escapeHtml(customLang)}"
              ${isTranslating ? 'disabled' : ''}
            />
          </div>
        ` : ''}

        <div class="ai-qa-row">
          <button type="button" class="ai-qa-btn ai-qa-btn--primary" id="qa-btn-translate" ${isTranslating ? 'disabled' : ''}>
            ${isTranslating ? 'Traduzindo...' : (isCurrentTranslated ? 'Refazer tradução (→ PT-BR)' : 'Traduzir página (→ PT-BR)')}
          </button>
          ${isTranslating ? '<button type="button" class="ai-qa-btn ai-qa-btn--danger" id="qa-btn-stop-tr">Cancelar</button>' : ''}
        </div>

        ${trProgressMsg ? `<div class="ai-qa-muted" style="color:var(--accent);font-weight:600;">${escapeHtml(trProgressMsg)}</div>` : ''}
        ${trError ? `<div class="ai-qa-err">${escapeHtml(trError)}</div>` : ''}
      </div>

      ${savedListHtml}
    `;
  }

  function buildGuideTabHtml() {
    const hasKey = hasGeminiApiKey();

    return `
      <div class="ai-qa-card">
        <div class="ai-qa-card-title">Guia contextual: ${escapeHtml(screenCtx.title || screenCtx.screenLabel)}</div>
        <div class="ai-qa-muted">
          Toque em uma pergunta rápida sobre esta tela ou escreva o que deseja saber${!hasKey ? ' (os 3 atalhos abaixo funcionam mesmo sem chave da API)' : ''}:
        </div>
        <div class="ai-qa-presets">
          ${GUIDE_PRESETS.map((p) => `
            <button type="button" class="ai-qa-preset-btn" data-qa-preset="${escapeHtml(p.id)}" ${guideBusy ? 'disabled' : ''}>
              <span>${escapeHtml(p.label)}</span>
              <span style="color:var(--text-muted);">&rsaquo;</span>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="ai-qa-card">
        <label class="ai-qa-label" for="qa-guide-input">Perguntar algo específico sobre esta tela</label>
        <textarea
          id="qa-guide-input"
          class="ai-qa-textarea"
          placeholder="Ex.: Para que serve esta opção? O que posso estudar com os dados exibidos aqui?"
          ${guideBusy ? 'disabled' : ''}
        >${escapeHtml(guideQuestion)}</textarea>
        <div class="ai-qa-row" style="justify-content:space-between;">
          <div class="ai-qa-row">
            <button type="button" class="ai-qa-btn ai-qa-btn--primary" id="qa-btn-ask" ${guideBusy ? 'disabled' : ''}>
              ${guideBusy ? 'Consultando...' : 'Perguntar à IA'}
            </button>
            ${guideBusy ? '<button type="button" class="ai-qa-btn ai-qa-btn--danger" id="qa-btn-stop-guide">Cancelar</button>' : ''}
          </div>
          ${!hasKey ? '<button type="button" class="ai-qa-btn" data-qa-open-settings="1">Configurar Chave</button>' : ''}
        </div>
        ${guideError ? `<div class="ai-qa-err">${escapeHtml(guideError)}</div>` : ''}
      </div>

      ${guideAnswer ? `
        <div class="ai-qa-answer">
          <div class="ai-qa-answer-head">
            <strong>Resposta${guideModel ? ` • ${escapeHtml(guideModel)}` : ''}</strong>
            <button type="button" class="ai-qa-btn" id="qa-btn-copy-ans" style="min-height:30px;padding:0 10px;font-size:12px;">Copiar</button>
          </div>
          ${renderGeminiMarkdown(guideAnswer)}
        </div>
      ` : ''}
    `;
  }

  function buildMaintenanceTabHtml() {
    const outLines = maintOutputText ? maintOutputText.split(/\r?\n/).length : 0;
    const outChars = maintOutputText ? maintOutputText.length : 0;
    const hasOut = Boolean(maintOutputText);

    return `
      <div class="ai-qa-ro-banner">
        <span><strong>Modo 100% somente leitura:</strong> inspeciona esta tela e todo o app sem alterar dados, arquivos ou configurações.</span>
        <span style="color:var(--accent);font-weight:700;">Chave API protegida</span>
      </div>

      ${maintProgressMsg ? `<div class="ai-qa-card ai-qa-card--accent"><div class="ai-qa-muted" style="color:var(--accent);font-weight:700;">${escapeHtml(maintProgressMsg)}</div></div>` : ''}
      ${maintError ? `<div class="ai-qa-err">${escapeHtml(maintError)}</div>` : ''}

      <!-- PARTE 1: RELATAR PROBLEMA DO USUÁRIO -->
      <section class="ai-qa-card">
        <div class="ai-qa-part-head">
          <span class="ai-qa-card-title">Relatar problema nesta tela</span>
          <span class="ai-qa-part-tag">Parte 1</span>
        </div>
        <div class="ai-qa-muted">
          Descreva o problema que você viu em <strong>${escapeHtml(screenCtx.title || screenCtx.screenLabel)}</strong>. O app coleta automaticamente layout, DOM, estado, módulos e logs para você enviar para outra IA analisar.
        </div>
        <textarea
          id="qa-maint-problem"
          class="ai-qa-textarea"
          placeholder="Ex.: O botão fica cortado no rodapé, o texto não traduziu ou o tema noturno ficou com fundo claro..."
          ${maintBusy ? 'disabled' : ''}
        >${escapeHtml(maintProblemText)}</textarea>
        <label class="ai-qa-check-row">
          <input type="checkbox" id="qa-maint-chk-triage" ${maintIncludeAiTriage ? 'checked' : ''} ${maintBusy ? 'disabled' : ''} />
          <span>Incluir triagem preliminar da IA local${hasGeminiApiKey() ? '' : ' (requer chave configurada)'}</span>
        </label>
        <label class="ai-qa-check-row">
          <input type="checkbox" id="qa-maint-chk-bp" ${maintIncludeBlueprint ? 'checked' : ''} ${maintBusy ? 'disabled' : ''} />
          <span>Anexar Blueprint Técnico Oculto completo (arquitetura do app para chats longos)</span>
        </label>
        <div class="ai-qa-row">
          <button type="button" class="ai-qa-btn ai-qa-btn--primary" id="qa-btn-maint-problem" ${maintBusy ? 'disabled' : ''}>
            ${maintBusy && maintBusySource === 'problem' ? 'Coletando...' : 'Analisar e preparar relatório'}
          </button>
          ${maintBusy && maintBusySource === 'problem' ? '<button type="button" class="ai-qa-btn ai-qa-btn--danger" id="qa-btn-maint-stop">Cancelar</button>' : ''}
        </div>
      </section>

      <!-- PARTE 2: RECEBER INSTRUÇÕES DE OUTRA IA -->
      <section class="ai-qa-card">
        <div class="ai-qa-part-head">
          <span class="ai-qa-card-title">Instruções de outra IA</span>
          <span class="ai-qa-part-tag">Parte 2</span>
        </div>
        <div class="ai-qa-muted">
          Cole aqui o comando estruturado (<code>&lt;&lt;&lt;MAINT_CMD&gt;&gt;&gt;</code>) ou o pedido em texto livre enviado pela outra IA para coletar arquivos, regras CSS, DOM, estado, logs ou consultar bancos em modo somente leitura.
        </div>
        <textarea
          id="qa-maint-instruction"
          class="ai-qa-textarea ai-qa-textarea--mono"
          placeholder="Cole aqui o comando ou instrução enviada pela outra IA..."
          ${maintBusy ? 'disabled' : ''}
        >${escapeHtml(maintInstructionText)}</textarea>
        <div class="ai-qa-row">
          <button type="button" class="ai-qa-btn ai-qa-btn--primary" id="qa-btn-maint-exec" ${maintBusy ? 'disabled' : ''}>
            ${maintBusy && maintBusySource === 'instruction' ? 'Inspecionando...' : 'Executar inspeção'}
          </button>
          <button type="button" class="ai-qa-btn" id="qa-btn-maint-paste" ${maintBusy ? 'disabled' : ''}>Colar</button>
          <button type="button" class="ai-qa-btn" id="qa-btn-maint-clear-instr" ${maintBusy || !maintInstructionText ? 'disabled' : ''}>Limpar</button>
          ${maintBusy && maintBusySource === 'instruction' ? '<button type="button" class="ai-qa-btn ai-qa-btn--danger" id="qa-btn-maint-stop-2">Cancelar</button>' : ''}
        </div>
        <div class="ai-qa-row" style="padding-top:4px;border-top:1px solid var(--border);">
          <button type="button" class="ai-qa-btn" id="qa-btn-maint-bp" ${maintBusy ? 'disabled' : ''} title="Carrega o Blueprint Técnico Oculto salvo no código na Parte 3">
            Exportar Blueprint Oculto
          </button>
          <button type="button" class="ai-qa-btn" id="qa-btn-maint-health" ${maintBusy ? 'disabled' : ''} title="Executa checagem somente leitura de todos os módulos">
            Verificar módulos
          </button>
        </div>
      </section>

      <!-- PARTE 3: ENTREGA DAS INFORMAÇÕES COLETADAS -->
      <section class="ai-qa-card${hasOut ? ' ai-qa-card--accent' : ''}" id="qa-maint-part3">
        <div class="ai-qa-part-head">
          <span class="ai-qa-card-title">Entrega das informações</span>
          <span class="ai-qa-part-tag">Parte 3</span>
        </div>
        <div class="ai-qa-muted">
          ${hasOut
            ? `<strong>${escapeHtml(maintOutputOrigin || 'Relatório pronto')}</strong>${maintOutputModel ? ` • ${escapeHtml(maintOutputModel)}` : ''} • ${outLines} ${Number(outLines)===1?'linha':'linhas'} (${outChars.toLocaleString('pt-BR')} caracteres)`
            : 'O relatório coletado pela Parte 1 ou pela Parte 2 aparecerá aqui pronto para copiar e enviar no chat.'}
        </div>
        <textarea
          id="qa-maint-output"
          class="ai-qa-code-out"
          readonly
          placeholder="Nenhuma coleta executada ainda..."
        >${escapeHtml(maintOutputText)}</textarea>
        <div class="ai-qa-row">
          <button type="button" class="ai-qa-btn ai-qa-btn--primary" id="qa-btn-maint-copy" ${hasOut ? '' : 'disabled'}>Copiar tudo</button>
          <button type="button" class="ai-qa-btn" id="qa-btn-maint-clear-out" ${hasOut ? '' : 'disabled'}>Limpar saída</button>
        </div>
      </section>
    `;
  }

  function render() {
    if (destroyed) return;
    const canOpenFull = typeof onOpenFullAi === 'function' && screenCtx.screenId !== 'gemini_ai';

    let tabBodyHtml = '';
    if (activeTab === 'guide') tabBodyHtml = buildGuideTabHtml();
    else if (activeTab === 'maintenance') tabBodyHtml = buildMaintenanceTabHtml();
    else tabBodyHtml = buildTranslateTabHtml();

    overlay.innerHTML = `
      <div class="ai-qa-sheet">
        <header class="ai-qa-head">
          <div class="ai-qa-head-left">
            <span class="ai-qa-ic-badge">${renderUiIcon('geminiAi', { size: 18 })}</span>
            <div class="ai-qa-title-wrap">
              <h2 class="ai-qa-title">Assistente IA</h2>
              <span class="ai-qa-sub">${escapeHtml(screenCtx.title || screenCtx.screenLabel)}</span>
            </div>
          </div>
          <div class="ai-qa-head-actions">
            ${canOpenFull ? '<button type="button" class="ai-qa-btn" id="qa-btn-full-ai" title="Abrir chat completo da IA Gemini">Chat IA</button>' : ''}
            <button type="button" class="ai-qa-btn ai-qa-btn--icon" id="qa-btn-close" aria-label="Fechar Assistente IA">
              ${renderUiIcon('close', { size: 17 })}
            </button>
          </div>
        </header>

        <div class="ai-qa-tabs" role="tablist">
          <button type="button" class="ai-qa-tab${activeTab === 'translate' ? ' is-active' : ''}" data-qa-tab="translate">Traduzir (&rarr; PT-BR)</button>
          <button type="button" class="ai-qa-tab${activeTab === 'guide' ? ' is-active' : ''}" data-qa-tab="guide">Ajuda desta tela</button>
          <button type="button" class="ai-qa-tab${activeTab === 'maintenance' ? ' is-active' : ''}" data-qa-tab="maintenance">Manutenção</button>
        </div>

        <div class="ai-qa-body" id="qa-body">
          ${tabBodyHtml}
        </div>
      </div>
    `;

    bindEvents();
  }

  function bindEvents() {
    overlay.onclick = (ev) => {
      if (ev.target === overlay) close();
    };

    overlay.querySelector('#qa-btn-close')?.addEventListener('click', close);

    overlay.querySelector('#qa-btn-full-ai')?.addEventListener('click', () => {
      close();
      if (typeof onOpenFullAi === 'function') onOpenFullAi();
    });

    overlay.querySelectorAll('[data-qa-open-settings]').forEach((btn) => {
      btn.addEventListener('click', () => {
        close();
        if (typeof onOpenSettings === 'function') onOpenSettings({ initialTab: 'gemini' });
      });
    });

    overlay.querySelectorAll('[data-qa-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-qa-tab');
        if (next === 'translate' || next === 'guide' || next === 'maintenance') {
          activeTab = next;
          render();
        }
      });
    });

    // Eventos da aba Traduzir
    overlay.querySelector('#qa-source-lang')?.addEventListener('change', (ev) => {
      sourceLang = ev.target.value || 'auto';
      saveSourceLangPref(sourceLang, customLang);
      render();
    });

    overlay.querySelector('#qa-custom-lang')?.addEventListener('input', (ev) => {
      customLang = ev.target.value || '';
      saveSourceLangPref(sourceLang, customLang);
    });

    overlay.querySelector('#qa-btn-translate')?.addEventListener('click', () => {
      const liveSess = getLiveTranslationSession();
      const isRetranslate = Boolean(liveSess && screenCtx.rootEl && liveSess.rootEl === screenCtx.rootEl);
      handleStartTranslation(isRetranslate);
    });

    overlay.querySelector('#qa-btn-stop-tr')?.addEventListener('click', () => {
      if (trAbort) { try { trAbort.abort(); } catch (err) { /* noop */ } }
    });

    overlay.querySelectorAll('[data-qa-tr-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setTranslationViewMode(btn.getAttribute('data-qa-tr-mode') || 'translated');
      });
    });

    overlay.querySelector('#qa-btn-save')?.addEventListener('click', async () => {
      const ok = await saveActiveTranslation();
      await refreshSavedMetadata();
      notify(ok ? 'Tradução salva neste aparelho.' : 'Não foi possível salvar a tradução.');
    });

    overlay.querySelector('#qa-btn-unsave')?.addEventListener('click', async () => {
      const ok = await removeSavedActiveTranslation();
      await refreshSavedMetadata();
      notify(ok ? 'Tradução removida dos salvos.' : 'Não foi possível remover.');
    });

    overlay.querySelector('#qa-btn-clear-tr')?.addEventListener('click', () => {
      clearActiveTranslationFromDom();
      removeFloatBar();
      notify('Conteúdo original restaurado.');
    });

    overlay.querySelector('#qa-btn-apply-saved')?.addEventListener('click', async () => {
      const sess = await applySavedTranslationToCurrentScreen(workspaceHint);
      if (sess) {
        renderTranslationFloatBar();
        notify('Tradução salva carregada.');
        render();
      }
    });

    overlay.querySelector('#qa-btn-del-cur-saved')?.addEventListener('click', async () => {
      if (!savedForCurrent || !savedForCurrent.key) return;
      await deleteSavedTranslation(savedForCurrent.key);
      await refreshSavedMetadata();
      notify('Tradução salva apagada.');
    });

    overlay.querySelector('#qa-btn-toggle-saved')?.addEventListener('click', () => {
      showSavedList = !showSavedList;
      render();
    });

    overlay.querySelectorAll('[data-qa-del-saved-key]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.getAttribute('data-qa-del-saved-key') || '';
        if (!key) return;
        const live = getLiveTranslationSession();
        if (live && live.key === key) {
          await removeSavedActiveTranslation();
        } else {
          await deleteSavedTranslation(key);
        }
        await refreshSavedMetadata();
        notify('Tradução removida dos salvos.');
      });
    });

    // Eventos da aba Ajuda desta tela
    overlay.querySelectorAll('[data-qa-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.getAttribute('data-qa-preset') || '';
        const preset = GUIDE_PRESETS.find((p) => p.id === pid);
        if (!preset) return;
        handleAskGuide({ question: preset.prompt, presetKind: preset.id });
      });
    });

    const guideInp = overlay.querySelector('#qa-guide-input');
    guideInp?.addEventListener('input', () => {
      guideQuestion = guideInp.value || '';
    });
    guideInp?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        handleAskGuide({ question: guideQuestion });
      }
    });

    overlay.querySelector('#qa-btn-ask')?.addEventListener('click', () => {
      handleAskGuide({ question: guideQuestion });
    });

    overlay.querySelector('#qa-btn-stop-guide')?.addEventListener('click', () => {
      if (guideAbort) { try { guideAbort.abort(); } catch (err) { /* noop */ } }
    });

    overlay.querySelector('#qa-btn-copy-ans')?.addEventListener('click', async () => {
      if (!guideAnswer) return;
      const ok = await copyTextSafe(guideAnswer);
      notify(ok ? 'Resposta copiada.' : 'Não foi possível copiar.');
    });

    // Eventos da aba Manutenção (Partes 1, 2 e 3)
    const maintProbInp = overlay.querySelector('#qa-maint-problem');
    maintProbInp?.addEventListener('input', () => {
      maintProblemText = maintProbInp.value || '';
    });

    overlay.querySelector('#qa-maint-chk-triage')?.addEventListener('change', (ev) => {
      maintIncludeAiTriage = Boolean(ev.target.checked);
    });

    overlay.querySelector('#qa-maint-chk-bp')?.addEventListener('change', (ev) => {
      maintIncludeBlueprint = Boolean(ev.target.checked);
    });

    overlay.querySelector('#qa-btn-maint-problem')?.addEventListener('click', () => {
      handleBuildUserProblemReport();
    });

    const maintInstrInp = overlay.querySelector('#qa-maint-instruction');
    maintInstrInp?.addEventListener('input', () => {
      maintInstructionText = maintInstrInp.value || '';
      const clearInstrBtn = overlay.querySelector('#qa-btn-maint-clear-instr');
      if (clearInstrBtn) clearInstrBtn.disabled = !maintInstructionText.length;
    });

    overlay.querySelector('#qa-btn-maint-exec')?.addEventListener('click', () => {
      handleExecuteAiInstruction();
    });

    overlay.querySelector('#qa-btn-maint-paste')?.addEventListener('click', async () => {
      const text = await readClipboardSafe();
      if (text !== null) {
        maintInstructionText = text;
        render();
        notify(text ? 'Instrução colada na Parte 2.' : 'Área de transferência vazia.');
      } else {
        maintInstrInp?.focus();
        notify('Toque e segure no campo da Parte 2 para colar.');
      }
    });

    overlay.querySelector('#qa-btn-maint-clear-instr')?.addEventListener('click', () => {
      maintInstructionText = '';
      render();
    });

    const stopMaint = () => {
      if (maintAbort) { try { maintAbort.abort(); } catch (err) { /* noop */ } }
    };
    overlay.querySelector('#qa-btn-maint-stop')?.addEventListener('click', stopMaint);
    overlay.querySelector('#qa-btn-maint-stop-2')?.addEventListener('click', stopMaint);

    overlay.querySelector('#qa-btn-maint-bp')?.addEventListener('click', () => {
      handleExportHiddenBlueprint();
    });

    overlay.querySelector('#qa-btn-maint-health')?.addEventListener('click', () => {
      handleQuickReadOnlyHealth();
    });

    overlay.querySelector('#qa-btn-maint-copy')?.addEventListener('click', async () => {
      if (!maintOutputText) return;
      const ok = await copyTextSafe(maintOutputText);
      notify(ok ? 'Informações copiadas! Agora é só colar no chat.' : 'Selecione o texto na Parte 3 para copiar.');
    });

    overlay.querySelector('#qa-btn-maint-clear-out')?.addEventListener('click', () => {
      maintOutputText = '';
      maintOutputOrigin = '';
      maintOutputModel = '';
      render();
    });
  }

  render();
  refreshSavedMetadata();
}

// FIM ai-quick-assistant.js

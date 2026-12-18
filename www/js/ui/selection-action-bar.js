/**
 * Barra flutuante própria de seleção de texto (substitui a barra nativa do Android).
 * - Visual editorial discreto, harmonizado aos 10 temas do aplicativo.
 * - Leitura: Copiar | Pesquisar (Bíblia, Dicionários, Comentários, Unificada) | Enviar (Nota, Estudo, IA).
 * - Campos editáveis (<input> / <textarea>): Recortar | Copiar | Colar | Pesquisar.
 * - Execução nativa no `touchend` (Android WebView) + `click` (mouse/teclado) sem perder a seleção.
 * - Ativa tanto nos leitores principais quanto na Mesa Exegética (#exegesis-overlay),
 *   ignorando apenas áreas de edição rica (`contenteditable="true"` como Notas e Estudo).
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { registerMenuCloser } from './menu-coordinator.js';

let initialized = false;
let barEl = null;
let submenuEl = null;
let openSubmenu = ''; // '' | 'search' | 'send'
let currentSelectionText = '';
let currentEditableEl = null;
let currentEditableRange = null;
let currentEditableCaretOnly = false;
let debounceTimer = null;
let lastTouchActionAt = 0;
let lastBarTouchStartAt = 0;
let lastLongPressOpenAt = 0;
let longPressTimer = null;
let longPressOrigin = null;
let touchStartInfo = null;
let lastInternalCopiedText = '';

let callbacks = {
  onSearchBible: () => {},
  onSearchDictionary: () => {},
  onSearchCommentary: () => {},
  onSearchUnified: () => {},
  onSendToNote: () => {},
  onSendToStudy: () => {},
  onSendToAi: () => {},
  onToast: () => {}
};

function isEditableElement(el) {
  if (!el || el.nodeType !== 1) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA') return !el.readOnly && !el.disabled;
  if (tag === 'INPUT') {
    const type = String(el.type || 'text').toLowerCase();
    const textTypes = new Set(['text', 'search', 'url', 'email', 'tel', 'password', 'number']);
    return textTypes.has(type) && !el.readOnly && !el.disabled;
  }
  return Boolean(el.isContentEditable);
}

function isPlainTextInput(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return false;
  return isEditableElement(el) && !el.closest('[data-sab-skip="1"]');
}

function isInsideSelectionUi(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return Boolean(target.closest('#selection-action-bar, #selection-action-submenu'));
}

async function copyToClipboard(text) {
  const val = String(text || '');
  if (!val) return false;
  lastInternalCopiedText = val;
  try {
    if (nativeBridge && typeof nativeBridge.writeClipboard === 'function' && nativeBridge.isNative()) {
      const res = await nativeBridge.writeClipboard(val);
      if (res && res.ok) return true;
    }
  } catch (err) { /* fallback abaixo */ }
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(val);
      return true;
    }
  } catch (err) { /* fallback abaixo */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = val;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch (err) {
    return false;
  }
}

async function readFromClipboard() {
  try {
    if (nativeBridge && typeof nativeBridge.readClipboard === 'function' && nativeBridge.isNative()) {
      const res = await nativeBridge.readClipboard();
      if (res && res.ok && typeof res.text === 'string') {
        return res.text;
      }
    }
  } catch (err) { /* fallback abaixo */ }
  try {
    if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
      return await navigator.clipboard.readText();
    }
  } catch (err) { /* sem permissão ou indisponível */ }
  if (lastInternalCopiedText) return lastInternalCopiedText;
  return null;
}

function clearBrowserSelection() {
  try {
    const sel = window.getSelection ? window.getSelection() : null;
    if (sel && typeof sel.removeAllRanges === 'function') {
      sel.removeAllRanges();
    }
  } catch (err) { /* noop */ }
}

export function ensureSelectionActionBarStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('selection-action-bar-styles')) return;

  const st = document.createElement('style');
  st.id = 'selection-action-bar-styles';
  st.textContent = `
    .sab-bar {
      position: fixed;
      z-index: 1680;
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 4px 5px;
      border-radius: 12px;
      border: 1px solid var(--border);
      background: var(--bg-elevated, var(--bg-surface));
      color: var(--text-main);
      box-shadow: 0 10px 28px rgba(15, 18, 24, 0.16), 0 2px 6px rgba(15, 18, 24, 0.08);
      font-family: var(--font-ui);
      user-select: none;
      -webkit-user-select: none;
      touch-action: manipulation;
    }
    .sab-bar.hidden {
      display: none !important;
    }
    .sab-btn {
      min-height: 36px;
      padding: 0 12px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: var(--text-main);
      font-family: inherit;
      font-size: 13.6px;
      font-weight: 500;
      line-height: 1;
      cursor: pointer;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      touch-action: manipulation;
      -webkit-tap-highlight-color: transparent;
      transition: background 0.12s ease, color 0.12s ease;
    }
    .sab-btn:active,
    .sab-btn.is-active {
      background: var(--accent-soft);
      color: var(--accent);
    }
    .sab-sep {
      width: 1px;
      height: 18px;
      background: var(--border);
      margin: 0 1px;
      flex-shrink: 0;
    }
    .sab-caret {
      font-size: 10px;
      opacity: 0.65;
    }
    .sab-menu {
      position: fixed;
      z-index: 1685;
      min-width: 214px;
      max-width: min(272px, calc(100vw - 20px));
      padding: 5px 0;
      border-radius: 12px;
      border: 1px solid var(--border);
      background: var(--bg-elevated, var(--bg-surface));
      color: var(--text-main);
      box-shadow: 0 12px 30px rgba(15, 18, 24, 0.18), 0 2px 6px rgba(15, 18, 24, 0.08);
      font-family: var(--font-ui);
      user-select: none;
      -webkit-user-select: none;
      touch-action: manipulation;
    }
    .sab-menu.hidden {
      display: none !important;
    }
    .sab-menu-item {
      width: 100%;
      min-height: 41px;
      padding: 8px 16px;
      border: 0;
      background: transparent;
      color: var(--text-main);
      font-family: inherit;
      font-size: 14px;
      font-weight: 400;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      touch-action: manipulation;
      -webkit-tap-highlight-color: transparent;
    }
    .sab-menu-item:active {
      background: var(--accent-soft);
      color: var(--accent);
    }
  `;
  document.head.appendChild(st);
}

export function hideSelectionActionBar() {
  openSubmenu = '';
  if (barEl) barEl.classList.add('hidden');
  if (submenuEl) {
    submenuEl.classList.add('hidden');
    submenuEl.innerHTML = '';
  }
}

registerMenuCloser('selection-bar', hideSelectionActionBar, () => submenuEl);

function getSelectionRectAndInfo() {
  const activeEl = document.activeElement;

  // 1. Seleção dentro de <input> ou <textarea>
  if (isEditableElement(activeEl) && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
    if (activeEl.closest('[data-sab-skip="1"]')) return null;
    const start = Number(activeEl.selectionStart) || 0;
    const end = Number(activeEl.selectionEnd) || 0;
    const text = end > start ? String(activeEl.value || '').slice(start, end) : '';
    if (!text.trim()) return null;
    const rect = activeEl.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return null;
    return {
      text: text.trim(),
      rawText: text,
      rect,
      editableEl: activeEl,
      editableRange: { start, end }
    };
  }

  // 2. Seleção em texto de leitura (aplicações principais, Exegese e Popups)
  const sel = window.getSelection ? window.getSelection() : null;
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;

  const text = String(sel.toString() || '').replace(/\s+/g, ' ').trim();
  if (!text) return null;

  const anchorNode = sel.anchorNode;
  const anchorEl = anchorNode && anchorNode.nodeType === 1 ? anchorNode : anchorNode?.parentElement;
  if (!anchorEl) return null;

  if (anchorEl.closest('.sab-bar, .sab-menu, [data-sab-skip="1"], [contenteditable="true"]')) {
    return null;
  }

  const range = sel.getRangeAt(0);
  let rect = range.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) {
    const rects = range.getClientRects();
    if (rects && rects.length) rect = rects[0];
  }
  if (!rect || (rect.width === 0 && rect.height === 0)) return null;

  return {
    text,
    rawText: String(sel.toString() || ''),
    rect,
    editableEl: null,
    editableRange: null
  };
}

function positionBarNearRect(rect) {
  if (!barEl || !rect) return;
  barEl.classList.remove('hidden');

  const vw = window.innerWidth || 360;
  const vh = window.innerHeight || 640;
  const bw = barEl.offsetWidth || 240;
  const bh = barEl.offsetHeight || 44;

  const centerX = rect.left + rect.width / 2;
  const left = Math.max(10, Math.min(vw - bw - 10, Math.round(centerX - bw / 2)));

  let top = Math.round(rect.top - bh - 12);
  if (top < 58) {
    top = Math.min(vh - bh - 12, Math.round(rect.bottom + 14));
  }

  barEl.style.left = `${left}px`;
  barEl.style.top = `${Math.max(54, top)}px`;
}

function positionSubmenuNearBar() {
  if (!submenuEl || !barEl || submenuEl.classList.contains('hidden')) return;
  const vw = window.innerWidth || 360;
  const vh = window.innerHeight || 640;
  const bRect = barEl.getBoundingClientRect();
  const mw = submenuEl.offsetWidth || 220;
  const mh = submenuEl.offsetHeight || 165;

  let left = Math.round(bRect.left + (bRect.width - mw) / 2);
  left = Math.max(10, Math.min(vw - mw - 10, left));

  let top = Math.round(bRect.bottom + 6);
  if (top + mh > vh - 12) {
    top = Math.max(56, Math.round(bRect.top - mh - 6));
  }

  submenuEl.style.left = `${left}px`;
  submenuEl.style.top = `${top}px`;
}

function renderBarButtons() {
  if (!barEl) return;
  const isEdit = Boolean(currentEditableEl);

  if (isEdit && currentEditableCaretOnly) {
    const hasValue = Boolean(currentEditableEl && String(currentEditableEl.value || '').length > 0);
    barEl.innerHTML = `
      <button type="button" class="sab-btn" data-sab-act="paste">Colar</button>
      ${hasValue ? `
        <span class="sab-sep" aria-hidden="true"></span>
        <button type="button" class="sab-btn" data-sab-act="select_all">Selecionar tudo</button>
      ` : ''}
    `;
    return;
  }

  if (isEdit) {
    barEl.innerHTML = `
      <button type="button" class="sab-btn" data-sab-act="cut">Recortar</button>
      <span class="sab-sep" aria-hidden="true"></span>
      <button type="button" class="sab-btn" data-sab-act="copy">Copiar</button>
      <span class="sab-sep" aria-hidden="true"></span>
      <button type="button" class="sab-btn" data-sab-act="paste">Colar</button>
      <span class="sab-sep" aria-hidden="true"></span>
      <button type="button" class="sab-btn${openSubmenu === 'search' ? ' is-active' : ''}" data-sab-act="toggle_search">
        <span>Pesquisar</span><span class="sab-caret">▾</span>
      </button>
    `;
    return;
  }

  barEl.innerHTML = `
    <button type="button" class="sab-btn" data-sab-act="copy">Copiar</button>
    <span class="sab-sep" aria-hidden="true"></span>
    <button type="button" class="sab-btn${openSubmenu === 'search' ? ' is-active' : ''}" data-sab-act="toggle_search">
      <span>Pesquisar</span><span class="sab-caret">▾</span>
    </button>
    <span class="sab-sep" aria-hidden="true"></span>
    <button type="button" class="sab-btn${openSubmenu === 'send' ? ' is-active' : ''}" data-sab-act="toggle_send">
      <span>Enviar</span><span class="sab-caret">▾</span>
    </button>
  `;
}

function renderSubmenu() {
  if (!submenuEl) return;
  if (!openSubmenu) {
    submenuEl.classList.add('hidden');
    submenuEl.innerHTML = '';
    return;
  }

  if (openSubmenu === 'search') {
    submenuEl.innerHTML = `
      <button type="button" class="sab-menu-item" data-sab-sub="search_bible">Pesquisar na Bíblia</button>
      <button type="button" class="sab-menu-item" data-sab-sub="search_dict">Buscar nos Dicionários</button>
      <button type="button" class="sab-menu-item" data-sab-sub="search_cmt">Pesquisar nos Comentários</button>
      <button type="button" class="sab-menu-item" data-sab-sub="search_unified">Busca Global</button>
    `;
  } else if (openSubmenu === 'send') {
    submenuEl.innerHTML = `
      <button type="button" class="sab-menu-item" data-sab-sub="send_note">Enviar para Nota</button>
      <button type="button" class="sab-menu-item" data-sab-sub="send_study">Enviar para Estudo</button>
      <button type="button" class="sab-menu-item" data-sab-sub="send_ai">Enviar para a IA</button>
    `;
  }

  submenuEl.classList.remove('hidden');
  positionSubmenuNearBar();
}

function openPasteBarForEditable(el) {
  if (!isPlainTextInput(el)) return;
  const rect = el.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) return;
  try {
    if (document.activeElement !== el) el.focus();
  } catch (err) { /* noop */ }
  const start = Number.isFinite(el.selectionStart) ? Number(el.selectionStart) : String(el.value || '').length;
  const end = Number.isFinite(el.selectionEnd) ? Number(el.selectionEnd) : start;
  const selected = end > start ? String(el.value || '').slice(start, end) : '';

  currentEditableEl = el;
  currentEditableRange = { start, end };
  currentSelectionText = selected.trim();
  currentEditableCaretOnly = !selected.trim();
  openSubmenu = '';
  lastLongPressOpenAt = Date.now();

  renderBarButtons();
  renderSubmenu();
  positionBarNearRect(rect);
}

function updateFromSelection() {
  if (Date.now() - lastBarTouchStartAt < 380) return;

  const info = getSelectionRectAndInfo();
  if (!info) {
    if (currentEditableCaretOnly && Date.now() - lastLongPressOpenAt < 900) return;
    currentEditableCaretOnly = false;
    hideSelectionActionBar();
    return;
  }

  const sameSelection =
    barEl &&
    !barEl.classList.contains('hidden') &&
    !currentEditableCaretOnly &&
    info.text === currentSelectionText &&
    info.editableEl === currentEditableEl;

  currentSelectionText = info.text;
  currentEditableEl = info.editableEl;
  currentEditableRange = info.editableRange;
  currentEditableCaretOnly = false;

  if (!sameSelection) {
    openSubmenu = '';
    renderBarButtons();
    renderSubmenu();
  }

  positionBarNearRect(info.rect);
  if (openSubmenu) positionSubmenuNearBar();
}

function scheduleSelectionUpdate() {
  if (debounceTimer) window.clearTimeout(debounceTimer);
  debounceTimer = window.setTimeout(() => {
    debounceTimer = null;
    updateFromSelection();
  }, 130);
}

function replaceEditableRange(el, range, replacement) {
  if (!el) return;
  const val = String(el.value || '');
  const start = range && Number.isFinite(range.start) ? range.start : val.length;
  const end = range && Number.isFinite(range.end) ? range.end : start;
  const nextVal = val.slice(0, start) + replacement + val.slice(end);
  el.value = nextVal;
  const caret = start + replacement.length;
  try {
    el.focus();
    el.setSelectionRange(caret, caret);
  } catch (err) { /* noop */ }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

async function executeBarAction(act) {
  if (!act) return;
  const text = currentSelectionText;

  if (act === 'copy') {
    const ok = await copyToClipboard(text);
    hideSelectionActionBar();
    clearBrowserSelection();
    callbacks.onToast(ok ? 'Texto copiado.' : 'Não foi possível copiar.');
    return;
  }

  if (act === 'cut' && currentEditableEl && currentEditableRange) {
    const ok = await copyToClipboard(text);
    if (ok) {
      replaceEditableRange(currentEditableEl, currentEditableRange, '');
      callbacks.onToast('Texto recortado.');
    } else {
      callbacks.onToast('Não foi possível recortar.');
    }
    hideSelectionActionBar();
    return;
  }

  if (act === 'select_all' && currentEditableEl) {
    const el = currentEditableEl;
    const len = String(el.value || '').length;
    try {
      el.focus();
      el.setSelectionRange(0, len);
    } catch (err) { /* noop */ }
    currentEditableCaretOnly = false;
    currentSelectionText = String(el.value || '').trim();
    currentEditableRange = { start: 0, end: len };
    renderBarButtons();
    positionBarNearRect(el.getBoundingClientRect());
    return;
  }

  if (act === 'paste' && currentEditableEl) {
    const el = currentEditableEl;
    const range = currentEditableRange || {
      start: Number.isFinite(el.selectionStart) ? Number(el.selectionStart) : String(el.value || '').length,
      end: Number.isFinite(el.selectionEnd) ? Number(el.selectionEnd) : String(el.value || '').length
    };
    const clip = await readFromClipboard();
    if (typeof clip === 'string' && clip.length > 0) {
      replaceEditableRange(el, range, clip);
    } else if (clip === '') {
      callbacks.onToast('Área de transferência vazia.');
    } else {
      callbacks.onToast('Não foi possível ler a área de transferência.');
    }
    currentEditableCaretOnly = false;
    hideSelectionActionBar();
    return;
  }

  if (act === 'toggle_search') {
    openSubmenu = openSubmenu === 'search' ? '' : 'search';
    renderBarButtons();
    renderSubmenu();
    return;
  }

  if (act === 'toggle_send') {
    openSubmenu = openSubmenu === 'send' ? '' : 'send';
    renderBarButtons();
    renderSubmenu();
  }
}

function executeSubmenuAction(sub) {
  if (!sub) return;
  const text = currentSelectionText;
  hideSelectionActionBar();
  clearBrowserSelection();

  if (!text) return;

  if (sub === 'search_bible') callbacks.onSearchBible(text);
  else if (sub === 'search_dict') callbacks.onSearchDictionary(text);
  else if (sub === 'search_cmt') callbacks.onSearchCommentary(text);
  else if (sub === 'search_unified') callbacks.onSearchUnified(text);
  else if (sub === 'send_note') callbacks.onSendToNote(text);
  else if (sub === 'send_study') callbacks.onSendToStudy(text);
  else if (sub === 'send_ai') callbacks.onSendToAi(text);
}

function resolveTouchButton(ev, selector) {
  const direct = ev.target && typeof ev.target.closest === 'function'
    ? ev.target.closest(selector)
    : null;
  if (direct) return direct;
  const t = ev.changedTouches && ev.changedTouches[0];
  if (t && typeof document.elementFromPoint === 'function') {
    const el = document.elementFromPoint(t.clientX, t.clientY);
    if (el && typeof el.closest === 'function') return el.closest(selector);
  }
  return null;
}

export function initSelectionActionBar(opts = {}) {
  callbacks = { ...callbacks, ...opts };
  ensureSelectionActionBarStyles();

  if (initialized) return;
  initialized = true;

  barEl = document.createElement('div');
  barEl.id = 'selection-action-bar';
  barEl.className = 'sab-bar hidden';
  barEl.setAttribute('role', 'toolbar');
  barEl.setAttribute('aria-label', 'Ações do texto selecionado');
  barEl.setAttribute('data-bref-skip', '1');
  barEl.setAttribute('data-ai-no-translate', '1');

  submenuEl = document.createElement('div');
  submenuEl.id = 'selection-action-submenu';
  submenuEl.className = 'sab-menu hidden';
  submenuEl.setAttribute('role', 'menu');
  submenuEl.setAttribute('data-bref-skip', '1');
  submenuEl.setAttribute('data-ai-no-translate', '1');

  document.body.appendChild(barEl);
  document.body.appendChild(submenuEl);

  const onMouseDownKeepSelection = (ev) => {
    lastBarTouchStartAt = Date.now();
    ev.preventDefault();
  };
  barEl.addEventListener('mousedown', onMouseDownKeepSelection);
  submenuEl.addEventListener('mousedown', onMouseDownKeepSelection);

  const onTouchStartRecord = (ev) => {
    lastBarTouchStartAt = Date.now();
    ev.preventDefault();
    ev.stopPropagation();
    const t = ev.touches && ev.touches[0];
    touchStartInfo = t ? { x: t.clientX, y: t.clientY } : { x: 0, y: 0 };
  };
  barEl.addEventListener('touchstart', onTouchStartRecord, { passive: false });
  submenuEl.addEventListener('touchstart', onTouchStartRecord, { passive: false });

  barEl.addEventListener('touchend', (ev) => {
    lastBarTouchStartAt = Date.now();
    ev.preventDefault();
    ev.stopPropagation();
    const t = ev.changedTouches && ev.changedTouches[0];
    if (t && touchStartInfo) {
      const dist = Math.hypot(t.clientX - touchStartInfo.x, t.clientY - touchStartInfo.y);
      if (dist > 22) {
        touchStartInfo = null;
        return;
      }
    }
    touchStartInfo = null;
    const btn = resolveTouchButton(ev, '[data-sab-act]');
    if (!btn) return;
    lastTouchActionAt = Date.now();
    executeBarAction(btn.getAttribute('data-sab-act'));
  }, { passive: false });

  submenuEl.addEventListener('touchend', (ev) => {
    lastBarTouchStartAt = Date.now();
    ev.preventDefault();
    ev.stopPropagation();
    const t = ev.changedTouches && ev.changedTouches[0];
    if (t && touchStartInfo) {
      const dist = Math.hypot(t.clientX - touchStartInfo.x, t.clientY - touchStartInfo.y);
      if (dist > 22) {
        touchStartInfo = null;
        return;
      }
    }
    touchStartInfo = null;
    const item = resolveTouchButton(ev, '[data-sab-sub]');
    if (!item) return;
    lastTouchActionAt = Date.now();
    executeSubmenuAction(item.getAttribute('data-sab-sub'));
  }, { passive: false });

  barEl.addEventListener('click', (ev) => {
    if (Date.now() - lastTouchActionAt < 500) return;
    const btn = ev.target.closest('[data-sab-act]');
    if (!btn) return;
    ev.stopPropagation();
    executeBarAction(btn.getAttribute('data-sab-act'));
  });

  submenuEl.addEventListener('click', (ev) => {
    if (Date.now() - lastTouchActionAt < 500) return;
    const item = ev.target.closest('[data-sab-sub]');
    if (!item) return;
    ev.stopPropagation();
    executeSubmenuAction(item.getAttribute('data-sab-sub'));
  });

  const cancelLongPress = () => {
    if (longPressTimer) {
      window.clearTimeout(longPressTimer);
      longPressTimer = null;
    }
    longPressOrigin = null;
  };

  document.addEventListener('touchstart', (ev) => {
    cancelLongPress();
    if (isInsideSelectionUi(ev.target)) return;
    const target = ev.target && ev.target.nodeType === 1 ? ev.target : ev.target?.parentElement;
    if (!isPlainTextInput(target)) return;
    const t = ev.touches && ev.touches[0];
    if (!t) return;
    longPressOrigin = { x: t.clientX, y: t.clientY, el: target };
    longPressTimer = window.setTimeout(() => {
      longPressTimer = null;
      const origin = longPressOrigin;
      longPressOrigin = null;
      if (origin && origin.el && origin.el.isConnected) {
        openPasteBarForEditable(origin.el);
      }
    }, 420);
  }, { passive: true });

  document.addEventListener('touchmove', (ev) => {
    if (!longPressTimer || !longPressOrigin) return;
    const t = ev.touches && ev.touches[0];
    if (!t) return;
    if (Math.hypot(t.clientX - longPressOrigin.x, t.clientY - longPressOrigin.y) > 14) {
      cancelLongPress();
    }
  }, { passive: true });

  document.addEventListener('touchcancel', cancelLongPress, { passive: true });

  document.addEventListener('contextmenu', (ev) => {
    if (isInsideSelectionUi(ev.target)) return;
    const target = ev.target && ev.target.nodeType === 1 ? ev.target : ev.target?.parentElement;
    if (!isPlainTextInput(target)) return;
    ev.preventDefault();
    cancelLongPress();
    openPasteBarForEditable(target);
  });

  document.addEventListener('selectionchange', scheduleSelectionUpdate);
  document.addEventListener('mouseup', (ev) => {
    if (isInsideSelectionUi(ev.target)) return;
    scheduleSelectionUpdate();
  });
  document.addEventListener('touchend', (ev) => {
    cancelLongPress();
    if (isInsideSelectionUi(ev.target)) return;
    if (Date.now() - lastLongPressOpenAt < 450) return;
    scheduleSelectionUpdate();
  }, { passive: true });

  document.addEventListener('pointerdown', (ev) => {
    if (!barEl || barEl.classList.contains('hidden')) return;
    if (isInsideSelectionUi(ev.target)) return;
    openSubmenu = '';
    if (submenuEl) submenuEl.classList.add('hidden');
    if (currentEditableCaretOnly && ev.target !== currentEditableEl) {
      currentEditableCaretOnly = false;
      hideSelectionActionBar();
    }
  });

  window.addEventListener('scroll', (ev) => {
    if (isInsideSelectionUi(ev.target)) return;
    cancelLongPress();
    hideSelectionActionBar();
  }, true);
  window.addEventListener('resize', () => {
    cancelLongPress();
    hideSelectionActionBar();
  });
}

// FIM selection-action-bar.js

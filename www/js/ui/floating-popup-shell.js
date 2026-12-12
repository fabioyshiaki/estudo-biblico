/**
 * Motor de Janelas Popup Flutuantes, Móveis e Redimensionáveis (v1.0).
 * Base idêntica para os popups de Bíblia, Comentários e Dicionários:
 * - Tocar e segurar no topo (cabeçalho): arrasta a janela para qualquer lugar da tela.
 * - Tocar e segurar nos cantos inferiores (esquerdo ou direito): aumenta ou encolhe livremente.
 * - Registra cada janela automaticamente no Gerenciador de Abas (sem duplicatas).
 * - Compatível com dedo (touch), caneta Lenovo (pen) e mouse via Pointer Events.
 */

import { renderUiIcon } from './ui-icons.js';
import {
  registerOrActivateTab,
  removeTab,
  updateTabMeta
} from './app-tabs-manager.js';

const HOLD_DELAY_TOUCH_MS = 140;
const MIN_POPUP_W = 270;
const MIN_POPUP_H = 240;

const openPopups = new Map(); // id -> PopupInstance
let zCounter = 1750;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ensureFloatingPopupStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('floating-popup-shell-styles')) return;

  const st = document.createElement('style');
  st.id = 'floating-popup-shell-styles';
  st.textContent = `
    .fpop-win {
      position: fixed;
      display: flex;
      flex-direction: column;
      border-radius: 14px;
      border: 1.5px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-main);
      box-shadow: 0 18px 44px rgba(10, 14, 22, 0.28), 0 4px 12px rgba(10, 14, 22, 0.14);
      overflow: hidden;
      box-sizing: border-box;
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .fpop-win.hidden {
      display: none !important;
    }
    .fpop-win.is-dragging,
    .fpop-win.is-resizing {
      border-color: var(--accent);
      box-shadow: 0 22px 54px rgba(10, 14, 22, 0.36), 0 0 0 2px var(--accent-soft);
      user-select: none;
      -webkit-user-select: none;
    }
    .fpop-header {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 42px;
      padding: 6px 8px 6px 10px;
      border-bottom: 1px solid var(--border);
      background: var(--bg-elevated, var(--bg-app));
      cursor: grab;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      flex-shrink: 0;
    }
    .fpop-win.is-dragging .fpop-header {
      cursor: grabbing;
      background: var(--accent-soft);
    }
    .fpop-header-ic {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--accent);
      flex-shrink: 0;
    }
    .fpop-header-titles {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    .fpop-header-title {
      font-size: 13.4px;
      font-weight: 700;
      color: var(--text-main);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .fpop-header-sub {
      font-size: 11.2px;
      color: var(--text-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .fpop-header-actions {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      flex-shrink: 0;
    }
    .fpop-hdr-btn {
      width: 30px;
      height: 30px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: var(--text-main);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      font-size: 15px;
      -webkit-tap-highlight-color: transparent;
    }
    .fpop-hdr-btn:active {
      background: var(--accent-soft);
      color: var(--accent);
    }
    .fpop-toolbar {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 10px;
      border-bottom: 1px solid var(--border);
      background: var(--bg-surface);
      flex-shrink: 0;
      flex-wrap: wrap;
    }
    .fpop-toolbar:empty {
      display: none;
    }
    .fpop-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      overflow-x: hidden;
      overscroll-behavior: contain;
      -webkit-overflow-scrolling: touch;
      padding: 12px 14px 24px;
      box-sizing: border-box;
      user-select: text;
      -webkit-user-select: text;
    }
    /* Alças dos cantos inferiores (esquerdo e direito) para redimensionar segurando */
    .fpop-resize {
      position: absolute;
      bottom: 0;
      width: 28px;
      height: 28px;
      z-index: 6;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      display: flex;
      align-items: flex-end;
      padding: 5px;
      box-sizing: border-box;
    }
    .fpop-resize--br {
      right: 0;
      justify-content: flex-end;
      cursor: nwse-resize;
    }
    .fpop-resize--bl {
      left: 0;
      justify-content: flex-start;
      cursor: nesw-resize;
    }
    .fpop-resize-grip {
      width: 12px;
      height: 12px;
      opacity: 0.48;
      pointer-events: none;
    }
    .fpop-resize--br .fpop-resize-grip {
      border-right: 2.2px solid var(--text-muted);
      border-bottom: 2.2px solid var(--text-muted);
      border-bottom-right-radius: 3px;
    }
    .fpop-resize--bl .fpop-resize-grip {
      border-left: 2.2px solid var(--text-muted);
      border-bottom: 2.2px solid var(--text-muted);
      border-bottom-left-radius: 3px;
    }
    .fpop-win.is-resizing .fpop-resize-grip {
      opacity: 1;
      border-color: var(--accent);
    }
  `;
  document.head.appendChild(st);
}

function clampRectToViewport(rect) {
  const vw = window.innerWidth || 360;
  const vh = window.innerHeight || 640;
  const maxW = Math.max(MIN_POPUP_W, vw - 12);
  const maxH = Math.max(MIN_POPUP_H, vh - 60);

  const width = Math.max(MIN_POPUP_W, Math.min(maxW, Math.round(rect.width)));
  const height = Math.max(MIN_POPUP_H, Math.min(maxH, Math.round(rect.height)));
  const left = Math.max(6, Math.min(vw - width - 6, Math.round(rect.left)));
  const top = Math.max(50, Math.min(vh - height - 8, Math.round(rect.top)));

  return { left, top, width, height };
}

function attachHoldGesture(handleEl, {
  onActivate,
  onMove,
  onEnd,
  ignoreSelector = ''
}) {
  let activePointerId = null;
  let holdTimer = null;
  let engaged = false;
  let startX = 0;
  let startY = 0;

  const cancel = () => {
    if (holdTimer) {
      window.clearTimeout(holdTimer);
      holdTimer = null;
    }
    if (engaged && typeof onEnd === 'function') {
      onEnd();
    }
    engaged = false;
    activePointerId = null;
  };

  handleEl.addEventListener('pointerdown', (ev) => {
    if (ignoreSelector && ev.target && typeof ev.target.closest === 'function' && ev.target.closest(ignoreSelector)) {
      return;
    }
    if (ev.button !== undefined && ev.button !== 0) return;

    activePointerId = ev.pointerId;
    startX = ev.clientX;
    startY = ev.clientY;
    engaged = false;

    try { handleEl.setPointerCapture(ev.pointerId); } catch (err) { /* noop */ }

    const startEngaged = () => {
      if (activePointerId !== ev.pointerId || engaged) return;
      engaged = true;
      if (typeof onActivate === 'function') {
        onActivate({ startX, startY });
      }
    };

    if (ev.pointerType === 'mouse') {
      startEngaged();
    } else {
      holdTimer = window.setTimeout(startEngaged, HOLD_DELAY_TOUCH_MS);
    }
  });

  handleEl.addEventListener('pointermove', (ev) => {
    if (ev.pointerId !== activePointerId) return;
    const dx = ev.clientX - startX;
    const dy = ev.clientY - startY;

    // Se o usuário começar a arrastar com firmeza no handle de redimensionamento ou topo, ativa imediatamente
    if (!engaged && Math.hypot(dx, dy) >= 12) {
      if (holdTimer) {
        window.clearTimeout(holdTimer);
        holdTimer = null;
      }
      engaged = true;
      if (typeof onActivate === 'function') {
        onActivate({ startX, startY });
      }
    }

    if (engaged) {
      ev.preventDefault();
      if (typeof onMove === 'function') {
        onMove({ dx, dy, clientX: ev.clientX, clientY: ev.clientY });
      }
    }
  });

  handleEl.addEventListener('pointerup', (ev) => {
    if (ev.pointerId !== activePointerId) return;
    try { handleEl.releasePointerCapture(ev.pointerId); } catch (err) { /* noop */ }
    cancel();
  });

  handleEl.addEventListener('pointercancel', (ev) => {
    if (ev.pointerId !== activePointerId) return;
    cancel();
  });
}

export function getFloatingPopupWindow(id) {
  return openPopups.get(String(id || '').trim()) || null;
}

export function hasVisibleFloatingPopup() {
  for (const inst of openPopups.values()) {
    if (inst && inst.el && inst.el.isConnected && !inst.el.classList.contains('hidden')) {
      return true;
    }
  }
  return false;
}

export function focusFloatingPopupWindow(id) {
  const inst = openPopups.get(String(id || '').trim());
  if (!inst || !inst.el) return false;
  inst.el.classList.remove('hidden');
  inst.el.style.zIndex = String(++zCounter);
  return true;
}

export function minimizeFloatingPopupWindow(id) {
  const inst = openPopups.get(String(id || '').trim());
  if (!inst || !inst.el) return false;
  inst.el.classList.add('hidden');
  return true;
}

export function closeFloatingPopupWindow(id, { removeFromTabs = true } = {}) {
  const key = String(id || '').trim();
  const inst = openPopups.get(key);
  if (!inst) return false;

  openPopups.delete(key);
  if (typeof inst.onCloseCallback === 'function') {
    try { inst.onCloseCallback(); } catch (err) { /* noop */ }
  }
  if (inst.el && inst.el.isConnected) {
    inst.el.remove();
  }
  if (removeFromTabs) {
    removeTab(inst.tabId, { invokeOnClose: false, activatePrevious: true });
  }
  return true;
}

export function closeTopFloatingPopupWindow() {
  let topInst = null;
  let topZ = -1;
  for (const inst of openPopups.values()) {
    if (!inst || !inst.el || inst.el.classList.contains('hidden')) continue;
    const z = Number(inst.el.style.zIndex) || 0;
    if (z >= topZ) {
      topZ = z;
      topInst = inst;
    }
  }
  if (!topInst) return false;
  minimizeFloatingPopupWindow(topInst.id);
  return true;
}

/**
 * Abre (ou traz para frente sem duplicar) uma janela Popup móvel e redimensionável.
 */
export function openFloatingPopupWindow({
  id,
  tabId = '',
  tabTitle = '',
  title = 'Janela',
  subtitle = '',
  icon = 'bible',
  initialWidth = 460,
  initialHeight = 440,
  onOpenFullApp = null,
  onClose = null
} = {}) {
  ensureFloatingPopupStyles();
  const key = String(id || '').trim();
  if (!key) throw new Error('ID de popup obrigatório.');

  const resolvedTabId = String(tabId || `popup:${key}`).trim();
  const existing = openPopups.get(key);

  if (existing && existing.el && existing.el.isConnected) {
    existing.setHeader({ title, subtitle });
    existing.onOpenFullApp = typeof onOpenFullApp === 'function' ? onOpenFullApp : existing.onOpenFullApp;
    existing.syncOpenFullBtn();
    focusFloatingPopupWindow(key);
    registerOrActivateTab({
      id: resolvedTabId,
      kind: 'popup',
      title: tabTitle || title,
      subtitle,
      icon,
      activate: true,
      onActivate: () => focusFloatingPopupWindow(key),
      onClose: ({ keepTab = false } = {}) => {
        if (keepTab) minimizeFloatingPopupWindow(key);
        else closeFloatingPopupWindow(key, { removeFromTabs: false });
      },
      getPreviewEl: () => existing.el,
      getSubtitle: () => existing.subtitle
    });
    return existing;
  }

  const vw = window.innerWidth || 360;
  const vh = window.innerHeight || 640;
  const offsetIndex = openPopups.size % 4;
  const w = Math.min(vw - 24, Math.max(MIN_POPUP_W, initialWidth));
  const h = Math.min(vh - 96, Math.max(MIN_POPUP_H, initialHeight));
  let rect = clampRectToViewport({
    left: Math.round((vw - w) / 2) + (offsetIndex * 14),
    top: Math.max(58, Math.round((vh - h) / 2)) + (offsetIndex * 14),
    width: w,
    height: h
  });

  const win = document.createElement('section');
  win.className = 'fpop-win';
  win.setAttribute('role', 'dialog');
  win.setAttribute('aria-modal', 'false');
  win.setAttribute('aria-label', title);
  win.setAttribute('data-fpop-id', key);
  win.style.zIndex = String(++zCounter);

  const applyRect = (r) => {
    rect = clampRectToViewport(r);
    win.style.left = `${rect.left}px`;
    win.style.top = `${rect.top}px`;
    win.style.width = `${rect.width}px`;
    win.style.height = `${rect.height}px`;
  };
  applyRect(rect);

  win.innerHTML = `
    <header class="fpop-header" data-bref-skip="1" data-ai-no-translate="1" title="Segure e arraste para mover">
      <span class="fpop-header-ic">${renderUiIcon(icon, { size: 16 })}</span>
      <div class="fpop-header-titles">
        <span class="fpop-header-title">${escapeHtml(title)}</span>
        <span class="fpop-header-sub">${escapeHtml(subtitle)}</span>
      </div>
      <div class="fpop-header-actions">
        <button type="button" class="fpop-hdr-btn hidden" data-fpop-act="expand" title="Abrir em tela inteira" aria-label="Abrir em tela inteira">&#8599;</button>
        <button type="button" class="fpop-hdr-btn" data-fpop-act="minimize" title="Minimizar para Abas" aria-label="Minimizar">&minus;</button>
        <button type="button" class="fpop-hdr-btn" data-fpop-act="close" title="Fechar janela" aria-label="Fechar">&times;</button>
      </div>
    </header>
    <div class="fpop-toolbar" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="fpop-body"></div>
    <div class="fpop-resize fpop-resize--bl" data-bref-skip="1" title="Segure e arraste para redimensionar"><span class="fpop-resize-grip"></span></div>
    <div class="fpop-resize fpop-resize--br" data-bref-skip="1" title="Segure e arraste para redimensionar"><span class="fpop-resize-grip"></span></div>
  `;

  document.body.appendChild(win);

  const headerEl = win.querySelector('.fpop-header');
  const titleEl = win.querySelector('.fpop-header-title');
  const subEl = win.querySelector('.fpop-header-sub');
  const expandBtn = win.querySelector('[data-fpop-act="expand"]');
  const toolbarEl = win.querySelector('.fpop-toolbar');
  const bodyEl = win.querySelector('.fpop-body');
  const resizeBlEl = win.querySelector('.fpop-resize--bl');
  const resizeBrEl = win.querySelector('.fpop-resize--br');

  const inst = {
    id: key,
    tabId: resolvedTabId,
    el: win,
    headerEl,
    toolbarEl,
    bodyEl,
    title: String(title || ''),
    subtitle: String(subtitle || ''),
    onOpenFullApp: typeof onOpenFullApp === 'function' ? onOpenFullApp : null,
    onCloseCallback: typeof onClose === 'function' ? onClose : null,
    syncOpenFullBtn() {
      if (expandBtn) expandBtn.classList.toggle('hidden', typeof inst.onOpenFullApp !== 'function');
    },
    setHeader({ title: nextTitle, subtitle: nextSub } = {}) {
      if (typeof nextTitle === 'string') {
        inst.title = nextTitle;
        if (titleEl) titleEl.textContent = nextTitle;
      }
      if (typeof nextSub === 'string') {
        inst.subtitle = nextSub;
        if (subEl) subEl.textContent = nextSub;
      }
      updateTabMeta(resolvedTabId, {
        title: tabTitle || inst.title,
        subtitle: inst.subtitle
      });
    },
    focus: () => focusFloatingPopupWindow(key),
    minimize: () => minimizeFloatingPopupWindow(key),
    close: () => closeFloatingPopupWindow(key, { removeFromTabs: true })
  };

  inst.syncOpenFullBtn();
  openPopups.set(key, inst);

  // Traz para frente ao tocar em qualquer parte da janela
  win.addEventListener('pointerdown', () => {
    win.style.zIndex = String(++zCounter);
  });

  // Botões do topo
  win.querySelector('[data-fpop-act="expand"]')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (typeof inst.onOpenFullApp === 'function') {
      minimizeFloatingPopupWindow(key);
      inst.onOpenFullApp();
    }
  });
  win.querySelector('[data-fpop-act="minimize"]')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    minimizeFloatingPopupWindow(key);
  });
  win.querySelector('[data-fpop-act="close"]')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    closeFloatingPopupWindow(key, { removeFromTabs: true });
  });

  // 1. Mover segurando no topo
  let dragOrigin = null;
  attachHoldGesture(headerEl, {
    ignoreSelector: '.fpop-hdr-btn',
    onActivate: () => {
      dragOrigin = { ...rect };
      win.classList.add('is-dragging');
    },
    onMove: ({ dx, dy }) => {
      if (!dragOrigin) return;
      applyRect({
        left: dragOrigin.left + dx,
        top: dragOrigin.top + dy,
        width: dragOrigin.width,
        height: dragOrigin.height
      });
    },
    onEnd: () => {
      dragOrigin = null;
      win.classList.remove('is-dragging');
    }
  });

  // 2. Redimensionar segurando no canto inferior direito
  let resizeBrOrigin = null;
  attachHoldGesture(resizeBrEl, {
    onActivate: () => {
      resizeBrOrigin = { ...rect };
      win.classList.add('is-resizing');
    },
    onMove: ({ dx, dy }) => {
      if (!resizeBrOrigin) return;
      applyRect({
        left: resizeBrOrigin.left,
        top: resizeBrOrigin.top,
        width: resizeBrOrigin.width + dx,
        height: resizeBrOrigin.height + dy
      });
    },
    onEnd: () => {
      resizeBrOrigin = null;
      win.classList.remove('is-resizing');
    }
  });

  // 3. Redimensionar segurando no canto inferior esquerdo
  let resizeBlOrigin = null;
  attachHoldGesture(resizeBlEl, {
    onActivate: () => {
      resizeBlOrigin = { ...rect };
      win.classList.add('is-resizing');
    },
    onMove: ({ dx, dy }) => {
      if (!resizeBlOrigin) return;
      const rightEdge = resizeBlOrigin.left + resizeBlOrigin.width;
      const nextW = Math.max(MIN_POPUP_W, Math.min(rightEdge - 6, resizeBlOrigin.width - dx));
      const nextLeft = rightEdge - nextW;
      applyRect({
        left: nextLeft,
        top: resizeBlOrigin.top,
        width: nextW,
        height: resizeBlOrigin.height + dy
      });
    },
    onEnd: () => {
      resizeBlOrigin = null;
      win.classList.remove('is-resizing');
    }
  });

  registerOrActivateTab({
    id: resolvedTabId,
    kind: 'popup',
    title: tabTitle || title,
    subtitle,
    icon,
    activate: true,
    onActivate: () => focusFloatingPopupWindow(key),
    onClose: ({ keepTab = false } = {}) => {
      if (keepTab) minimizeFloatingPopupWindow(key);
      else closeFloatingPopupWindow(key, { removeFromTabs: false });
    },
    getPreviewEl: () => win,
    getSubtitle: () => inst.subtitle
  });

  return inst;
}

// FIM floating-popup-shell.js

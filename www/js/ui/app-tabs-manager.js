/**
 * Gerenciador Global de Abas em Segundo Plano + Pilha da Tecla Voltar do Android (v1.1).
 * - Corrige o bug de ocultação de cartões quando uma miniatura tinha HTML longo:
 *   cada miniatura é injetada isoladamente no seu próprio contêiner `.app-tab-thumb-scale`.
 * - Posiciona o botão de Abas na barra superior entre a 2ª caixa e o botão da IA (#btn-ai-quick-top).
 * - Exibe contador numérico dentro do ícone somente quando houver >= 2 abas abertas.
 * - Integra-se à tecla Voltar nativa do Android (Capacitor App).
 */

import { renderUiIcon } from './ui-icons.js';
import {
  claimMenu,
  closeOpenMenusForBack,
  registerMenuCloser
} from './menu-coordinator.js';

const MAX_NAV_HISTORY = 40;
const tabsMap = new Map(); // id -> TabEntry
const navHistory = [];     // pilha de IDs visitados (último = atual)
const listeners = new Set();

let initialized = false;
let activeTabId = '';
let tabsBtnEl = null;
let tabsCountEl = null;
let overviewEl = null;
let backListenerHandle = null;
let onFallbackExit = null;
// Interceptadores do Voltar Android (ex.: sair do Street View para o mapa
// sem fechar a tela): consultados antes da navegação entre abas; devolver
// true consome o toque. Registrar devolve a função de remover.
const androidBackInterceptors = [];

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function notifyListeners() {
  const snap = {
    activeTabId,
    tabs: getOpenTabs()
  };
  for (const fn of listeners) {
    try { fn(snap); } catch (err) { /* noop */ }
  }
}

export function subscribeAppTabs(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  try { fn({ activeTabId, tabs: getOpenTabs() }); } catch (err) { /* noop */ }
  return () => listeners.delete(fn);
}

export function ensureAppTabsStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('app-tabs-manager-styles')) return;

  const st = document.createElement('style');
  st.id = 'app-tabs-manager-styles';
  st.textContent = `
    #topbar {
      gap: 4px !important;
    }
    #topbar .topbar-center,
    #topbar #strip-bible,
    #topbar #strip-commentary,
    #topbar #strip-dict,
    #topbar #strip-workspace {
      flex: 1 1 auto !important;
      min-width: 0 !important;
      overflow: hidden;
    }
    #topbar #strip-bible > button,
    #topbar #strip-commentary > button,
    #topbar #strip-dict > button,
    #topbar #strip-workspace > button {
      min-width: 0 !important;
      max-width: 100%;
    }
    #topbar .ms-pill-label,
    #topbar #btn-ws-top-primary span,
    #topbar #btn-ws-top-secondary span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .app-tabs-btn {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 36px;
      height: 36px;
      min-width: 36px;
      padding: 0;
      margin: 0 2px;
      border: 0;
      border-radius: 10px;
      background: transparent;
      color: var(--text-main);
      cursor: pointer;
      flex-shrink: 0;
      -webkit-tap-highlight-color: transparent;
      transition: background 0.14s ease, color 0.14s ease;
    }
    .app-tabs-btn:active,
    .app-tabs-btn.is-open {
      background: var(--accent-soft);
      color: var(--accent);
    }
    .app-tabs-icon-box {
      position: relative;
      width: 20px;
      height: 20px;
      border: 1.8px solid currentColor;
      border-radius: 5px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-family: var(--font-ui, system-ui, sans-serif);
      font-size: 11px;
      font-weight: 700;
      line-height: 1;
      box-sizing: border-box;
    }
    .app-tabs-icon-box::after {
      content: '';
      position: absolute;
      top: -4px;
      right: -4px;
      width: 16px;
      height: 16px;
      border-top: 1.5px solid currentColor;
      border-right: 1.5px solid currentColor;
      border-top-right-radius: 5px;
      opacity: 0.45;
      pointer-events: none;
    }
    .app-tabs-count.is-hidden {
      display: none;
    }

    .app-tabs-overlay {
      position: fixed;
      inset: 0;
      z-index: 1640;
      background: rgba(12, 15, 22, 0.62);
      backdrop-filter: blur(5px);
      -webkit-backdrop-filter: blur(5px);
      display: flex;
      flex-direction: column;
      padding: env(safe-area-inset-top, 10px) 12px env(safe-area-inset-bottom, 14px);
      box-sizing: border-box;
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .app-tabs-sheet {
      margin: 44px auto 0;
      width: min(860px, 100%);
      max-height: calc(100dvh - 64px);
      display: flex;
      flex-direction: column;
      border-radius: 16px;
      border: 1px solid var(--border);
      background: var(--bg-app, var(--bg-surface));
      color: var(--text-main);
      box-shadow: 0 22px 48px rgba(0, 0, 0, 0.34);
      overflow: hidden;
    }
    .app-tabs-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 14px;
      border-bottom: 1px solid var(--border);
      background: var(--bg-surface);
      flex-shrink: 0;
    }
    .app-tabs-head-title {
      margin: 0;
      font-size: 15px;
      font-weight: 700;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .app-tabs-head-actions {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .app-tabs-head-btn {
      min-height: 32px;
      padding: 0 10px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .app-tabs-grid {
      padding: 14px;
      overflow-y: auto;
      overscroll-behavior: contain;
      -webkit-overflow-scrolling: touch;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(175px, 1fr));
      gap: 12px;
    }
    .app-tab-card {
      position: relative;
      display: flex;
      flex-direction: column;
      border-radius: 12px;
      border: 1.5px solid var(--border);
      background: var(--bg-surface);
      overflow: hidden;
      cursor: pointer;
      transition: transform 0.12s ease, border-color 0.14s ease, box-shadow 0.14s ease;
    }
    .app-tab-card:active {
      transform: scale(0.985);
    }
    .app-tab-card.is-active {
      border-color: var(--accent);
      box-shadow: 0 0 0 2px var(--accent-soft);
    }
    .app-tab-card.is-pinned {
      border-color: rgba(217, 119, 6, 0.55);
    }
    @keyframes appTabPinPulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.45; transform: scale(0.8); }
    }
    .app-tab-pin-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 6px;
      border-radius: 999px;
      background: rgba(217, 119, 6, 0.14);
      color: #b45309;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.01em;
      flex-shrink: 0;
      white-space: nowrap;
    }
    .app-tab-pin-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #d97706;
      animation: appTabPinPulse 1.3s ease-in-out infinite;
    }
    .app-tab-card-head {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 7px 8px;
      border-bottom: 1px solid var(--border);
      background: var(--bg-elevated, var(--bg-surface));
      min-height: 34px;
      box-sizing: border-box;
    }
    .app-tab-card-ic {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--accent);
      flex-shrink: 0;
    }
    .app-tab-card-title {
      flex: 1 1 auto;
      min-width: 0;
      font-size: 12.6px;
      font-weight: 700;
      color: var(--text-main);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .app-tab-card-close {
      width: 24px;
      height: 24px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--text-muted);
      font-size: 16px;
      line-height: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
    }
    .app-tab-card-close:active {
      background: var(--accent-soft);
      color: var(--accent);
    }
    .app-tab-thumb-stage {
      position: relative;
      height: 158px;
      overflow: hidden;
      background: var(--bg-app);
      pointer-events: none;
      user-select: none;
    }
    .app-tab-thumb-scale {
      position: absolute;
      top: 0;
      left: 0;
      width: 400%;
      height: 400%;
      transform: scale(0.25);
      transform-origin: top left;
      overflow: hidden;
      padding: 16px;
      box-sizing: border-box;
      background: var(--bg-app);
      color: var(--text-main);
      pointer-events: none;
    }
    .app-tab-thumb-fallback {
      height: 100%;
      padding: 12px 10px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 6px;
      box-sizing: border-box;
    }
    .app-tab-thumb-kind {
      display: inline-block;
      align-self: flex-start;
      padding: 2px 7px;
      border-radius: 6px;
      background: var(--accent-soft);
      color: var(--accent);
      font-size: 10.5px;
      font-weight: 700;
    }
    .app-tab-thumb-fallback-main {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      text-align: center;
    }
    .app-tab-thumb-fallback-ic {
      color: var(--accent);
      display: inline-flex;
    }
    .app-tab-thumb-fallback-title {
      font-size: 15px;
      font-weight: 700;
      color: var(--text-main);
    }
    .app-tab-thumb-sub {
      font-size: 12px;
      line-height: 1.38;
      color: var(--text-muted);
      display: -webkit-box;
      -webkit-line-clamp: 5;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
  `;
  document.head.appendChild(st);
}

/**
 * Clona o elemento para miniatura limitando nós na árvore DOM (sem cortar tags HTML pela metade).
 */
function captureElementPreviewHtml(el) {
  if (!el || typeof el.cloneNode !== 'function') return '';
  try {
    const clone = el.cloneNode(true);
    clone.querySelectorAll('script, style, canvas, iframe, video, audio, svg').forEach((n) => n.remove());
    clone.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));

    // Limita listas muito longas (ex.: capítulos extensos) mantendo HTML 100% balanceado
    const verseList = clone.querySelector('.verse-list');
    if (verseList && verseList.children.length > 18) {
      while (verseList.children.length > 18) {
        verseList.lastElementChild.remove();
      }
    }
    while (clone.children.length > 24) {
      clone.lastElementChild.remove();
    }
    // Elementos escondidos (menus fechados, gavetas) não ocupam a
    // miniatura nem fingem conteúdo.
    clone.querySelectorAll('[hidden], .hidden').forEach((n) => n.remove());
    clone.querySelectorAll('[style]').forEach((n) => {
      if (/display\s*:\s*none/i.test(n.getAttribute('style') || '')) n.remove();
    });

    // Sem texto nem imagem não há miniatura: devolve vazio para o
    // cartão de reserva (ícone + nome) aparecer, nunca branco vazio
    // (relato de Fabio, 19/12/2026 21:19).
    const text = (clone.textContent || '').replace(/\s+/g, ' ').trim();
    if (text.length < 8 && !clone.querySelector('img')) return '';
    // Envolve com as classes da área e altura cheia: sem isso,
    // telas montadas em flex (Estudo) colapsam na miniatura e
    // aparecem em branco mesmo com texto capturado.
    const wrapClass = String(el.className || '').replace(/[^a-zA-Z0-9 _-]/g, ' ').trim();
    return `<div class="${wrapClass}" style="position:relative;inset:auto;width:100%;height:100%;display:flex;flex-direction:column;overflow:hidden;">${clone.innerHTML}</div>`;
  } catch (err) {
    return '';
  }
}

export function captureActiveTabSnapshot() {
  captureCurrentActiveTabSnapshot();
}

function captureCurrentActiveTabSnapshot() {
  if (!activeTabId) return;
  const cur = tabsMap.get(activeTabId);
  if (!cur) return;
  try {
    const el = typeof cur.getPreviewEl === 'function' ? cur.getPreviewEl() : null;
    if (el && el.isConnected && !el.classList.contains('hidden')) {
      const snapHtml = captureElementPreviewHtml(el);
      if (snapHtml) cur.cachedPreviewHtml = snapHtml;
    }
    if (typeof cur.getSubtitle === 'function') {
      const sub = String(cur.getSubtitle() || '').trim();
      if (sub) cur.subtitle = sub;
    }
  } catch (err) {
    // ignora falha de snapshot
  }
}

function updateTopbarBadge() {
  if (!tabsBtnEl || !tabsCountEl) return;
  const count = tabsMap.size;
  if (count >= 2) {
    tabsCountEl.textContent = count > 99 ? '99' : String(count);
    tabsCountEl.classList.remove('is-hidden');
  } else {
    tabsCountEl.textContent = '';
    tabsCountEl.classList.add('is-hidden');
  }
  tabsBtnEl.title = count >= 2 ? `Abas abertas (${count})` : 'Abas';
  tabsBtnEl.setAttribute('aria-label', count >= 2 ? `Abas abertas: ${count}` : 'Abas');
}

function mountTopbarTabsButton() {
  if (typeof document === 'undefined') return;
  if (tabsBtnEl && tabsBtnEl.isConnected) return;

  const existing = document.getElementById('btn-app-tabs');
  if (existing) {
    tabsBtnEl = existing;
    tabsCountEl = existing.querySelector('#app-tabs-count');
    updateTopbarBadge();
    return;
  }

  const aiBtn = document.getElementById('btn-ai-quick-top');
  const topbar = document.getElementById('topbar');
  if (!aiBtn && !topbar) return;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'btn-app-tabs';
  btn.className = 'app-tabs-btn';
  btn.setAttribute('aria-label', 'Abas');
  btn.setAttribute('title', 'Abas');
  btn.setAttribute('data-bref-skip', '1');
  btn.setAttribute('data-ai-no-translate', '1');
  btn.innerHTML = `
    <span class="app-tabs-icon-box" aria-hidden="true">
      <span id="app-tabs-count" class="app-tabs-count is-hidden"></span>
    </span>
  `;

  btn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (overviewEl) closeTabsOverview();
    else openTabsOverview();
  });

  if (aiBtn && aiBtn.parentNode) {
    aiBtn.parentNode.insertBefore(btn, aiBtn);
  } else if (topbar) {
    topbar.appendChild(btn);
  }

  tabsBtnEl = btn;
  tabsCountEl = btn.querySelector('#app-tabs-count');
  updateTopbarBadge();
}

function pushNavHistoryId(id) {
  if (!id) return;
  const last = navHistory[navHistory.length - 1];
  if (last === id) return;
  navHistory.push(id);
  while (navHistory.length > MAX_NAV_HISTORY) {
    navHistory.shift();
  }
}

function removeFromNavHistory(id) {
  for (let i = navHistory.length - 1; i >= 0; i--) {
    if (navHistory[i] === id) {
      navHistory.splice(i, 1);
    }
  }
  for (let i = navHistory.length - 1; i > 0; i--) {
    if (navHistory[i] === navHistory[i - 1]) {
      navHistory.splice(i, 1);
    }
  }
}

export function getOpenTabs() {
  return Array.from(tabsMap.values()).map((t) => ({
    id: t.id,
    kind: t.kind,
    title: t.title,
    subtitle: t.subtitle,
    icon: t.icon,
    closable: t.closable !== false && !t.pinned,
    pinned: Boolean(t.pinned),
    pinnedLabel: t.pinnedLabel || '2º plano',
    isActive: t.id === activeTabId,
    updatedAt: t.updatedAt
  }));
}

export function getActiveTabId() {
  return activeTabId;
}

// Abertura limpa (Fabio, 18/12/2026: o aplicativo abria com 13 abas).
// Causa provada: as abas vivem só em memória (tabsMap, sem persistência)
// e cada área visitada registra a sua em markActiveWorkspace ->
// syncWorkspaceTab. O pré-voo de abertura navega de verdade por 13 áreas
// (Bíblia, Comentários, Dicionário, Biblioteca, Exegese, Estúdio Visual,
// Mapas, Fotos, Linha do Tempo, Personagens, IA, Ferramentas e Pesquisa)
// atrás da imagem de abertura, e a restauração só reabria a área inicial
// sem desfazer as abas criadas no caminho — sobravam as 13. A correção é
// fotografar as abas antes do pré-voo e podar, ao fim dele, as que ele
// criou: a aba atual (área restaurada) e abas fixas de tarefa em segundo
// plano ficam; nenhuma tela é fechada aqui (invokeOnClose desligado),
// porque quem fecha/restaura as telas é o próprio pré-voo.
export function snapshotOpenTabIds() {
  return Array.from(tabsMap.keys());
}

export function pruneTabsToSnapshot(keepIds = []) {
  const keep = new Set((Array.isArray(keepIds) ? keepIds : []).map((id) => String(id || '')));
  let removed = 0;
  for (const [id, tab] of Array.from(tabsMap.entries())) {
    if (keep.has(id) || id === activeTabId || tab.pinned) continue;
    if (removeTab(id, { invokeOnClose: false, activatePrevious: false })) removed += 1;
  }
  if (removed > 0) {
    updateTopbarBadge();
    notifyListeners();
    if (overviewEl) renderTabsOverviewContent();
  }
  return removed;
}

export function registerOrActivateTab({
  id,
  kind = 'workspace',
  title = '',
  subtitle = '',
  icon = 'bible',
  closable = true,
  pinned = undefined,
  pinnedLabel = undefined,
  activate = true,
  onActivate = null,
  onClose = null,
  getPreviewEl = null,
  getSubtitle = null
} = {}) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return null;

  if (activate && activeTabId && activeTabId !== cleanId) {
    captureCurrentActiveTabSnapshot();
  }

  const existing = tabsMap.get(cleanId);
  if (existing) {
    if (title) existing.title = String(title);
    if (subtitle !== undefined && subtitle !== '') existing.subtitle = String(subtitle);
    if (icon) existing.icon = icon;
    if (typeof onActivate === 'function') existing.onActivate = onActivate;
    if (typeof onClose === 'function') existing.onClose = onClose;
    if (typeof getPreviewEl === 'function') existing.getPreviewEl = getPreviewEl;
    if (typeof getSubtitle === 'function') existing.getSubtitle = getSubtitle;
    existing.closable = closable !== false;
    if (typeof pinned === 'boolean') existing.pinned = pinned;
    if (typeof pinnedLabel === 'string') existing.pinnedLabel = pinnedLabel;
    existing.updatedAt = Date.now();
  } else {
    tabsMap.set(cleanId, {
      id: cleanId,
      kind,
      title: String(title || cleanId),
      subtitle: String(subtitle || ''),
      icon: icon || 'bible',
      closable: closable !== false,
      pinned: Boolean(pinned),
      pinnedLabel: typeof pinnedLabel === 'string' && pinnedLabel ? pinnedLabel : '2º plano',
      onActivate: typeof onActivate === 'function' ? onActivate : () => {},
      onClose: typeof onClose === 'function' ? onClose : null,
      getPreviewEl: typeof getPreviewEl === 'function' ? getPreviewEl : null,
      getSubtitle: typeof getSubtitle === 'function' ? getSubtitle : null,
      cachedPreviewHtml: '',
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
  }

  if (activate) {
    activeTabId = cleanId;
    pushNavHistoryId(cleanId);
  }

  mountTopbarTabsButton();
  updateTopbarBadge();
  notifyListeners();
  return tabsMap.get(cleanId);
}

export function updateTabMeta(id, patch = {}) {
  const entry = tabsMap.get(String(id || '').trim());
  if (!entry || !patch || typeof patch !== 'object') return;
  if (typeof patch.title === 'string' && patch.title) entry.title = patch.title;
  if (typeof patch.subtitle === 'string') entry.subtitle = patch.subtitle;
  if (typeof patch.icon === 'string' && patch.icon) entry.icon = patch.icon;
  if (typeof patch.cachedPreviewHtml === 'string') entry.cachedPreviewHtml = patch.cachedPreviewHtml;
  if (typeof patch.pinned === 'boolean') entry.pinned = patch.pinned;
  if (typeof patch.pinnedLabel === 'string') entry.pinnedLabel = patch.pinnedLabel || '2º plano';
  entry.updatedAt = Date.now();
  notifyListeners();
  if (overviewEl) renderTabsOverviewContent();
}

export function activateTabById(id) {
  const cleanId = String(id || '').trim();
  const target = tabsMap.get(cleanId);
  if (!target) return false;

  if (activeTabId && activeTabId !== cleanId) {
    captureCurrentActiveTabSnapshot();
    const prevTab = tabsMap.get(activeTabId);
    if (prevTab && (prevTab.kind === 'popup' || prevTab.kind === 'panel') && typeof prevTab.onClose === 'function') {
      try { prevTab.onClose({ keepTab: true }); } catch (err) { /* noop */ }
    }
  }

  activeTabId = cleanId;
  target.updatedAt = Date.now();
  pushNavHistoryId(cleanId);
  closeTabsOverview();

  try {
    if (typeof target.onActivate === 'function') {
      target.onActivate();
    }
  } catch (err) {
    // ignora erro ao reativar aba
  }

  updateTopbarBadge();
  notifyListeners();
  return true;
}

export function removeTab(id, { invokeOnClose = false, activatePrevious = true, force = false } = {}) {
  const cleanId = String(id || '').trim();
  const target = tabsMap.get(cleanId);
  if (!target) return false;

  // Tarefas em segundo plano ficam fixas na aba até serem pausadas/paradas
  if (target.pinned && !force) {
    if (invokeOnClose && typeof target.onClose === 'function') {
      try { target.onClose({ keepTab: true }); } catch (err) { /* noop */ }
    }
    return false;
  }

  const wasActive = activeTabId === cleanId;
  tabsMap.delete(cleanId);
  removeFromNavHistory(cleanId);

  if (invokeOnClose && typeof target.onClose === 'function') {
    try { target.onClose(); } catch (err) { /* noop */ }
  }

  if (wasActive) {
    activeTabId = '';
    if (activatePrevious && tabsMap.size > 0) {
      let nextId = '';
      for (let i = navHistory.length - 1; i >= 0; i--) {
        if (tabsMap.has(navHistory[i])) {
          nextId = navHistory[i];
          break;
        }
      }
      if (!nextId) {
        const remaining = Array.from(tabsMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);
        nextId = remaining[0] ? remaining[0].id : '';
      }
      if (nextId) {
        activateTabById(nextId);
        return true;
      }
    }
  }

  updateTopbarBadge();
  notifyListeners();
  if (overviewEl) renderTabsOverviewContent();
  return true;
}

export function closeTabsOverview() {
  if (overviewEl) {
    overviewEl.remove();
    overviewEl = null;
  }
  tabsBtnEl?.classList.remove('is-open');
}

registerMenuCloser('app-tabs', closeTabsOverview, () => overviewEl);

function getKindBadgeLabel(kind) {
  if (kind === 'popup') return 'Janela Popup';
  if (kind === 'panel') return 'Painel / Config.';
  if (kind === 'tool') return 'Ferramenta';
  return 'Aplicação';
}

function renderTabsOverviewContent() {
  if (!overviewEl) return;
  captureCurrentActiveTabSnapshot();

  const list = Array.from(tabsMap.values()).sort((a, b) => {
    if (a.id === activeTabId) return -1;
    if (b.id === activeTabId) return 1;
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });

  const hasClosableOthers = list.some((t) => t.id !== activeTabId && !t.pinned && t.closable);

  overviewEl.innerHTML = `
    <div class="app-tabs-sheet" role="dialog" aria-modal="true" aria-label="Abas abertas">
      <div class="app-tabs-head">
        <h3 class="app-tabs-head-title">
          <span>Abas abertas (${list.length})</span>
        </h3>
        <div class="app-tabs-head-actions">
          <button type="button" class="app-tabs-head-btn" id="app-tabs-desks">Mesas</button>
          ${hasClosableOthers ? '<button type="button" class="app-tabs-head-btn" id="app-tabs-close-others">Fechar outras</button>' : ''}
          <button type="button" class="app-tabs-head-btn" id="app-tabs-dismiss">Fechar</button>
        </div>
      </div>

      <div class="app-tabs-grid" id="app-tabs-grid"></div>
    </div>
  `;

  const gridEl = overviewEl.querySelector('#app-tabs-grid');
  if (gridEl) {
    const frag = document.createDocumentFragment();

    for (const tab of list) {
      const isAct = tab.id === activeTabId;
      const isPinned = Boolean(tab.pinned);
      const liveEl = typeof tab.getPreviewEl === 'function' ? tab.getPreviewEl() : null;
      const liveHtml = (isAct && liveEl && liveEl.isConnected && !liveEl.classList.contains('hidden'))
        ? captureElementPreviewHtml(liveEl)
        : '';
      const previewHtml = liveHtml || tab.cachedPreviewHtml || '';
      const subText = (typeof tab.getSubtitle === 'function' ? tab.getSubtitle() : tab.subtitle) || '';

      const card = document.createElement('div');
      card.className = `app-tab-card${isAct ? ' is-active' : ''}${isPinned ? ' is-pinned' : ''}`;
      card.setAttribute('data-open-tab-id', tab.id);

      const head = document.createElement('div');
      head.className = 'app-tab-card-head';
      head.innerHTML = `
        <span class="app-tab-card-ic">${renderUiIcon(tab.icon || 'bible', { size: 14 })}</span>
        <span class="app-tab-card-title">${escapeHtml(tab.title)}</span>
        ${isPinned ? `
          <span class="app-tab-pin-badge" title="Tarefa ativa em segundo plano — pause para liberar esta aba">
            <span class="app-tab-pin-dot" aria-hidden="true"></span>
            <span>${escapeHtml(tab.pinnedLabel || '2º plano')}</span>
          </span>
        ` : ((tab.closable && list.length > 1) ? `
          <button type="button" class="app-tab-card-close" data-close-tab-id="${escapeHtml(tab.id)}" aria-label="Fechar ${escapeHtml(tab.title)}" title="Fechar aba">&times;</button>
        ` : '')}
      `;

      const stage = document.createElement('div');
      stage.className = 'app-tab-thumb-stage';

      // Injeção isolada por cartão: nunca corrompe os cartões irmãos
      if (previewHtml) {
        const scaleBox = document.createElement('div');
        scaleBox.className = 'app-tab-thumb-scale';
        scaleBox.innerHTML = previewHtml;
        stage.appendChild(scaleBox);
      } else {
        stage.innerHTML = `
          <div class="app-tab-thumb-fallback">
            <span class="app-tab-thumb-kind">${escapeHtml(getKindBadgeLabel(tab.kind))}</span>
            <div class="app-tab-thumb-fallback-main">
              <span class="app-tab-thumb-fallback-ic">${renderUiIcon(tab.icon || 'bible', { size: 34 })}</span>
              <div class="app-tab-thumb-fallback-title">${escapeHtml(tab.title)}</div>
              <div class="app-tab-thumb-sub">${escapeHtml(subText || '')}</div>
            </div>
          </div>
        `;
      }

      card.appendChild(head);
      card.appendChild(stage);
      frag.appendChild(card);
    }

    gridEl.appendChild(frag);
  }

  overviewEl.querySelector('#app-tabs-dismiss')?.addEventListener('click', closeTabsOverview);

  overviewEl.querySelector('#app-tabs-desks')?.addEventListener('click', async () => {
    closeTabsOverview();
    const { openStudyDesksPanel } = await import('./study-desks-panel.js');
    openStudyDesksPanel({
      onToast: (message) => window.dispatchEvent(
        new CustomEvent('app:toast', { detail: { message } }))
    });
  });

  overviewEl.querySelector('#app-tabs-close-others')?.addEventListener('click', () => {
    const idsToClose = Array.from(tabsMap.entries())
      .filter(([id, tab]) => id !== activeTabId && !tab.pinned && tab.closable)
      .map(([id]) => id);
    for (const id of idsToClose) {
      removeTab(id, { invokeOnClose: true, activatePrevious: false });
    }
    if (tabsMap.size <= 1) closeTabsOverview();
    else renderTabsOverviewContent();
  });

  gridEl?.addEventListener('click', (ev) => {
    const closeBtn = ev.target.closest('[data-close-tab-id]');
    if (closeBtn) {
      ev.stopPropagation();
      const targetId = closeBtn.getAttribute('data-close-tab-id') || '';
      removeTab(targetId, { invokeOnClose: true, activatePrevious: true });
      if (tabsMap.size <= 0) closeTabsOverview();
      else if (overviewEl) renderTabsOverviewContent();
      return;
    }

    const card = ev.target.closest('[data-open-tab-id]');
    if (card) {
      const targetId = card.getAttribute('data-open-tab-id') || '';
      activateTabById(targetId);
    }
  });
}

export function openTabsOverview() {
  ensureAppTabsStyles();
  closeTabsOverview();
  claimMenu('app-tabs');
  if (!tabsMap.size) return;

  overviewEl = document.createElement('div');
  overviewEl.className = 'app-tabs-overlay';
  overviewEl.setAttribute('data-bref-skip', '1');
  overviewEl.setAttribute('data-ai-no-translate', '1');
  overviewEl.addEventListener('click', (ev) => {
    if (ev.target === overviewEl) closeTabsOverview();
  });

  document.body.appendChild(overviewEl);
  tabsBtnEl?.classList.add('is-open');
  renderTabsOverviewContent();
}

export function registerAndroidBackInterceptor(fn) {
  if (typeof fn !== 'function') return () => {};
  androidBackInterceptors.push(fn);
  return () => {
    const idx = androidBackInterceptors.indexOf(fn);
    if (idx >= 0) androidBackInterceptors.splice(idx, 1);
  };
}

export function handleAndroidBackNavigation() {
  // Voltar em camadas (Fabio, 20/12/2026): primeiro o que estiver
  // aberto por cima (interceptador da tela, menu/painel/folha),
  // depois volta de tela/aba; só sem nada aberto e sem aba anterior
  // é que sai (minimizeApp, no ouvinte do plugin App).
  for (let i = androidBackInterceptors.length - 1; i >= 0; i -= 1) {
    try {
      if (androidBackInterceptors[i]()) return true;
    } catch (err) { /* interceptador quebrado não trava o Voltar */ }
  }

  try {
    if (closeOpenMenusForBack()) return true;
  } catch (err) { /* coordenador quebrado não trava o Voltar */ }

  if (overviewEl) {
    closeTabsOverview();
    return true;
  }

  while (navHistory.length > 0 && navHistory[navHistory.length - 1] === activeTabId) {
    navHistory.pop();
  }

  let prevId = '';
  while (navHistory.length > 0) {
    const cand = navHistory.pop();
    if (cand && cand !== activeTabId && tabsMap.has(cand)) {
      prevId = cand;
      break;
    }
  }

  const currentTab = tabsMap.get(activeTabId);

  if (prevId) {
    if (currentTab && (currentTab.kind === 'popup' || currentTab.kind === 'panel')) {
      captureCurrentActiveTabSnapshot();
      if (typeof currentTab.onClose === 'function') {
        try { currentTab.onClose({ keepTab: true }); } catch (err) { /* noop */ }
      }
    }
    activeTabId = prevId;
    const prevTab = tabsMap.get(prevId);
    if (prevTab) {
      prevTab.updatedAt = Date.now();
      try {
        if (typeof prevTab.onActivate === 'function') prevTab.onActivate();
      } catch (err) { /* noop */ }
    }
    updateTopbarBadge();
    notifyListeners();
    return true;
  }

  if (typeof onFallbackExit === 'function') {
    onFallbackExit();
  }
  return false;
}

export function initAppTabsManager({ onExitApp = null } = {}) {
  ensureAppTabsStyles();
  mountTopbarTabsButton();
  onFallbackExit = typeof onExitApp === 'function' ? onExitApp : null;

  if (initialized) return;
  initialized = true;

  try {
    const capApp = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
    if (capApp && typeof capApp.addListener === 'function') {
      // addListener retorna Promise<PluginListenerHandle> (Capacitor v6).
      const listenerPromise = capApp.addListener('backButton', () => {
        const handled = handleAndroidBackNavigation();
        if (!handled && typeof capApp.minimizeApp === 'function') {
          capApp.minimizeApp();
        }
      });
      if (listenerPromise && typeof listenerPromise.then === 'function') {
        listenerPromise.then((handle) => { backListenerHandle = handle; }).catch(() => {});
      } else {
        backListenerHandle = listenerPromise;
      }
    }
  } catch (err) {
    // Fallback web
  }

  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && overviewEl) {
      ev.stopPropagation();
      closeTabsOverview();
    }
  });
}

// FIM app-tabs-manager.js

import { formatReference } from '../core/canon.js';
import { appLogger } from '../core/logger.js';
import {
  getWorkspaceState,
  patchWorkspaceState
} from '../core/workspace-state.js';
import {
  setWorkspaceTopbarConfig,
  clearWorkspaceTopbarOwner,
  getWorkspaceTopbarAnchorTop
} from '../core/workspace-topbar-bridge.js';
import {
  ensureTheographicEventsLoaded,
  getAllBiblicalEras,
  listEvents,
  getEventDetailContext,
  isEventsDatasetLoaded
} from '../formats/events-service.js';
import {
  renderEventDetailBarsHtml,
  renderTimelineEventsBarsHtml
} from './events-timeline-chart.js';
import {
  openFeatureHelpPopup,
  closeFeatureHelpPopup
} from './feature-help-popover.js';

const MACRO_START = -4004;
const MACRO_END = 100;
const MACRO_SPAN = MACRO_END - MACRO_START;

const MACRO_TICKS = [
  { year: -2348, label: 'Dilúvio' },
  { year: -1490, label: 'Êxodo' },
  { year: -1050, label: 'Reino' },
  { year: -586, label: 'Exílio' }
];

const ERA_YEAR_BOUNDS = {
  creation_patriarchs: [-4004, -1800],
  exodus_wilderness: [-1800, -1407],
  conquest_judges: [-1406, -1051],
  united_kingdom: [-1050, -931],
  divided_kingdom: [-930, -587],
  exile_return: [-586, -5],
  life_of_jesus: [-5, 30],
  early_church: [30, 100]
};

let activeOverlay = null;
let activeCleanup = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function yearToMacroPct(year) {
  const n = Number(year);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, ((n - MACRO_START) / MACRO_SPAN) * 100));
}

function centerElementInContainer(container, targetEl) {
  if (!container || !targetEl) return;
  const cRect = container.getBoundingClientRect();
  const tRect = targetEl.getBoundingClientRect();
  const delta = (tRect.top - cRect.top) - (cRect.height / 2) + (tRect.height / 2);
  container.scrollTop = Math.max(0, container.scrollTop + delta);
}

function buildMacroStripHtml({
  highlightYear = null,
  highlightEra = 'all',
  customWindowBounds = null
} = {}) {
  let windowHtml = '';
  let markerHtml = '';

  if (
    customWindowBounds &&
    Number.isFinite(customWindowBounds.leftPct) &&
    Number.isFinite(customWindowBounds.widthPct)
  ) {
    const left = Math.max(0, Math.min(100, customWindowBounds.leftPct));
    const width = Math.max(2.4, Math.min(100 - left, customWindowBounds.widthPct));
    windowHtml = `<span class="ev-macro-window" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%;"></span>`;
  } else if (highlightEra && highlightEra !== 'all' && ERA_YEAR_BOUNDS[highlightEra]) {
    const [startY, endY] = ERA_YEAR_BOUNDS[highlightEra];
    const left = yearToMacroPct(startY);
    const right = yearToMacroPct(endY);
    const width = Math.max(2.4, right - left);
    windowHtml = `<span class="ev-macro-window" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%;"></span>`;
  }

  if (highlightYear !== null && highlightYear !== undefined && Number.isFinite(Number(highlightYear))) {
    const pct = yearToMacroPct(highlightYear);
    markerHtml = `<span class="ev-macro-marker" style="left:${pct.toFixed(2)}%;"></span>`;
  }

  const ticksHtml = MACRO_TICKS.map((tk) => {
    const pct = yearToMacroPct(tk.year);
    return (
      `<span class="ev-macro-tick" style="left:${pct.toFixed(2)}%;">` +
        '<span class="ev-macro-tick-line"></span>' +
        `<span class="ev-macro-tick-lbl">${escapeHtml(tk.label)}</span>` +
      '</span>'
    );
  }).join('');

  return `
    <div class="ev-macro-wrap" aria-hidden="true">
      <div class="ev-macro-bar">
        ${windowHtml}
        ${ticksHtml}
        ${markerHtml}
      </div>
      <div class="ev-macro-ends">
        <span>4004 a.C.</span>
        <span>100 d.C.</span>
      </div>
    </div>
  `;
}

function ensureEventsTopbarMenuStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('ev-topbar-menu-styles')) return;

  const st = document.createElement('style');
  st.id = 'ev-topbar-menu-styles';
  st.textContent = `
    .ev-header.hidden,
    .ev-era-strip.hidden,
    .ev-search-row.hidden {
      display: none !important;
    }
    .ev-period-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 6px 10px;
      margin-bottom: 6px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      font-size: 12.2px;
      line-height: 1.35;
    }
    .ev-period-banner-left {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
      flex-wrap: wrap;
    }
    .ev-period-banner-range {
      color: var(--text-muted, #5a616a);
      font-weight: 600;
    }
    .ev-period-banner-pos {
      font-size: 11.5px;
      font-weight: 700;
      color: var(--accent, #274c77);
      white-space: nowrap;
    }
    .ev-menu-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1535;
      background: rgba(12, 16, 22, 0.34);
    }
    .ev-menu-panel {
      position: fixed;
      top: 60px;
      z-index: 1540;
      width: min(326px, calc(100vw - 20px));
      max-height: min(82vh, 580px);
      overflow-y: auto;
      border-radius: var(--v3-radius-card, 10px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.34);
      padding: 6px 0;
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .ev-menu-sec {
      padding: 8px 14px 4px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted, #5a616a);
    }
    .ev-menu-sep {
      height: 1px;
      background: var(--border, rgba(31, 35, 40, 0.12));
      margin: 5px 0;
    }
    .ev-menu-search-box {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 12px 8px;
    }
    .ev-menu-search-box .ev-search-input {
      min-height: 34px;
      font-size: 13.5px;
    }
    .ev-menu-item {
      width: 100%;
      min-height: 41px;
      padding: 8px 14px;
      border: 0;
      background: transparent;
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13.6px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .ev-menu-item:hover:not(:disabled) {
      background: var(--bg-app, #f5f1e8);
    }
    .ev-menu-item:disabled {
      opacity: 0.45;
      cursor: default;
    }
    .ev-menu-item.is-active {
      color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }
    .ev-menu-item-left {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .ev-menu-item-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ev-menu-badge {
      font-size: 11.8px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
      max-width: 128px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .ev-menu-item.is-active .ev-menu-badge {
      color: var(--accent, #274c77);
    }
    .ev-menu-period-list {
      max-height: 210px;
      overflow-y: auto;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.08));
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.08));
      margin: 4px 0;
    }
  `;
  document.head.appendChild(st);
}

export function ensureEventsStyles() {
  if (typeof document === 'undefined') return;
  if (!document.getElementById('events-timeline-stylesheet')) {
    const link = document.createElement('link');
    link.id = 'events-timeline-stylesheet';
    link.rel = 'stylesheet';
    link.href = 'css/events-timeline.css';
    document.head.appendChild(link);
  }
  ensureEventsTopbarMenuStyles();
}

export function closeEventsTimelineModal() {
  closeFeatureHelpPopup();
  if (typeof activeCleanup === 'function') {
    try {
      activeCleanup();
    } catch (err) {
      // Ignora erro na limpeza
    }
    activeCleanup = null;
  }
  if (activeOverlay) {
    activeOverlay.remove();
    activeOverlay = null;
  }
}

export async function openEventsTimelineModal({
  book = 0,
  chapter = 0,
  verse = 0,
  eventsList = [],
  initialEventId = 0,
  initialMode = '',
  docked = false,
  restoreMemory = false,
  onNavigateBible = () => {},
  onOpenPerson = () => {},
  onOpenPlace = () => {}
} = {}) {
  ensureEventsStyles();
  closeEventsTimelineModal();

  const verseEvents = Array.isArray(eventsList) ? eventsList.slice() : [];
  const verseRefLabel = book > 0 && chapter > 0
    ? formatReference(book, chapter, verse > 0 ? verse : 0)
    : '';

  const hasExplicitTarget = Boolean(
    Number(initialEventId) > 0 ||
    verseEvents.length > 0
  );
  const savedMem = (restoreMemory && !hasExplicitTarget) ? getWorkspaceState('timeline') : null;

  const startEventId = hasExplicitTarget
    ? (Number(initialEventId) || (verseEvents[0] ? Number(verseEvents[0].id) : 0))
    : (savedMem ? Number(savedMem.eventId) || 0 : 0);

  let resolvedMode = 'timeline';
  if (savedMem && (savedMem.mode === 'detail' || savedMem.mode === 'timeline')) {
    resolvedMode = savedMem.mode === 'detail' && startEventId <= 0 ? 'timeline' : savedMem.mode;
  } else if (initialMode === 'timeline' || initialMode === 'detail') {
    resolvedMode = initialMode === 'detail' && startEventId <= 0 ? 'timeline' : initialMode;
  } else {
    resolvedMode = startEventId > 0 ? 'detail' : 'timeline';
  }

  let pendingRestoreScroll = savedMem ? (Number(savedMem.scrollTop) || 0) : 0;

  const state = {
    viewMode: resolvedMode,
    activeEventId: startEventId,
    detailContext: null,
    history: [],
    selectedEra: savedMem && typeof savedMem.era === 'string' ? savedMem.era : 'all',
    searchQuery: savedMem && typeof savedMem.query === 'string' ? savedMem.query : '',
    timelineItems: [],
    timelineMacroWindow: null,
    showAllRanges: false,
    loadSeq: 0,
    timelineBuilt: false,
    activeTopMenu: '' // '' | 'mode' | 'secondary'
  };

  function persistTimelineState(extra = {}) {
    patchWorkspaceState('timeline', {
      mode: state.viewMode,
      eventId: state.activeEventId,
      era: state.selectedEra,
      query: state.searchQuery,
      ...extra
    });
  }

  const overlay = document.createElement('div');
  overlay.className = docked ? 'ev-overlay ws-docked-overlay' : 'ev-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', docked ? 'false' : 'true');
  overlay.setAttribute('data-bref-skip', '1');

  overlay.innerHTML = `
    <div class="ev-modal">
      <header class="ev-header${docked ? ' hidden' : ''}">
        <button type="button" class="ev-icon-btn" id="ev-btn-close" aria-label="Fechar" title="Fechar">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
          </svg>
        </button>
        <div class="ev-title-wrap">
          <span class="ev-title" id="ev-header-title">Linha do Tempo Bíblica</span>
          <span class="ev-subtitle" id="ev-header-sub">${escapeHtml(verseRefLabel || 'Eventos cronológicos')}</span>
        </div>
        <div class="ev-mode-switch" role="tablist" aria-label="Modo de exibição">
          <button type="button" class="ev-mode-btn${state.viewMode === 'timeline' ? ' is-active' : ''}" data-ev-mode="timeline" title="Toque novamente quando ativo para ver a explicação">Linha do Tempo</button>
          <button type="button" class="ev-mode-btn${state.viewMode === 'detail' ? ' is-active' : ''}" data-ev-mode="detail" title="Toque novamente quando ativo para ver a explicação">Detalhes</button>
        </div>
      </header>

      <div class="ev-verse-bar${verseEvents.length ? '' : ' hidden'}" id="ev-verse-bar"></div>
      <div class="ev-body" id="ev-body">
        <div class="ev-empty-card"><p>Carregando eventos bíblicos...</p></div>
      </div>

      <button type="button" class="ev-back-fab" id="ev-back-fab" title="Voltar" aria-label="Voltar">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/>
        </svg>
      </button>
    </div>
    <div id="ev-menu-host" data-bref-skip="1" data-ai-no-translate="1"></div>
  `;

  document.body.appendChild(overlay);
  activeOverlay = overlay;

  const titleEl = overlay.querySelector('#ev-header-title');
  const subEl = overlay.querySelector('#ev-header-sub');
  const verseBarEl = overlay.querySelector('#ev-verse-bar');
  const bodyEl = overlay.querySelector('#ev-body');
  const backFabEl = overlay.querySelector('#ev-back-fab');
  const menuHostEl = overlay.querySelector('#ev-menu-host');

  let searchDebounce = null;

  function getSelectedEraMeta() {
    if (!state.selectedEra || state.selectedEra === 'all') return null;
    return getAllBiblicalEras().find((e) => e.id === state.selectedEra) || null;
  }

  function getScopedNavigation(ctx) {
    const eraMeta = getSelectedEraMeta();
    const hasFilter = Boolean(eraMeta || state.searchQuery.trim());
    const ev = ctx && ctx.event;
    if (hasFilter && Array.isArray(state.timelineItems) && state.timelineItems.length && ev) {
      const idx = state.timelineItems.findIndex((it) => Number(it.id) === Number(ev.id));
      if (idx >= 0) {
        return {
          scoped: true,
          eraMeta,
          list: state.timelineItems,
          index: idx,
          total: state.timelineItems.length,
          prev: idx > 0 ? state.timelineItems[idx - 1] : null,
          next: idx < state.timelineItems.length - 1 ? state.timelineItems[idx + 1] : null
        };
      }
    }
    return {
      scoped: false,
      eraMeta,
      list: state.timelineItems,
      index: ev ? ev.index : -1,
      total: ctx ? ctx.totalEvents : 0,
      prev: ctx ? ctx.prevInTimeline : null,
      next: ctx ? ctx.nextInTimeline : null
    };
  }

  function closeTopMenus() {
    state.activeTopMenu = '';
    if (menuHostEl) menuHostEl.innerHTML = '';
    syncUnifiedTopbar();
  }

  function getBox1PositionStyle() {
    const topPx = getWorkspaceTopbarAnchorTop();
    const rect = document.getElementById('ws-top-box1')?.getBoundingClientRect();
    const leftPx = rect
      ? Math.max(8, Math.min(window.innerWidth - 280, Math.round(rect.left)))
      : 10;
    return `top:${topPx}px;left:${leftPx}px;`;
  }

  function getBox2PositionStyle() {
    const topPx = getWorkspaceTopbarAnchorTop();
    const rect = document.getElementById('btn-ws-top-secondary')?.getBoundingClientRect();
    if (rect && window.innerWidth > 540) {
      const leftPx = Math.max(8, Math.min(window.innerWidth - 336, Math.round(rect.left)));
      return `top:${topPx}px;left:${leftPx}px;`;
    }
    return `top:${topPx}px;right:10px;`;
  }

  function getActiveEraLabel() {
    const eras = getAllBiblicalEras();
    if (state.selectedEra === 'all') {
      const totalAll = eras.reduce((acc, e) => acc + (e.count || 0), 0);
      return totalAll > 0 ? `Todas (${totalAll})` : 'Todas as eras';
    }
    const found = eras.find((e) => e.id === state.selectedEra);
    return found ? `${found.shortLabel} (${found.count})` : 'Todas';
  }

  function getSecondaryBoxLabel() {
    if (state.viewMode === 'timeline') {
      const q = state.searchQuery.trim();
      if (q) return `Busca: "${q}"`;
      return getActiveEraLabel();
    }
    const ev = state.detailContext && state.detailContext.event;
    const eraMeta = getSelectedEraMeta();
    if (ev) {
      if (eraMeta) return `${eraMeta.shortLabel} • ${ev.title}`;
      return ev.yearLabel ? `${ev.yearLabel} • ${ev.title}` : ev.title;
    }
    return eraMeta ? `${eraMeta.shortLabel} • Detalhes` : 'Opções do Evento';
  }

  async function ensureTimelineItemsLoadedForCurrentPeriod() {
    state.timelineItems = await listEvents({
      era: state.selectedEra,
      query: state.searchQuery,
      limit: 1000
    });
    return state.timelineItems;
  }

  async function switchViewMode(nextMode) {
    const valid = nextMode === 'detail' ? 'detail' : 'timeline';
    closeTopMenus();
    if (state.viewMode === valid) return;

    state.viewMode = valid;
    persistTimelineState({ scrollTop: 0 });
    syncModeButtons();

    if (valid === 'detail') {
      await ensureTimelineItemsLoadedForCurrentPeriod();
      if (activeOverlay !== overlay) return;

      const items = state.timelineItems || [];
      const eraActive = state.selectedEra !== 'all' || Boolean(state.searchQuery.trim());
      const activeMatchesPeriod = items.some((it) => Number(it.id) === Number(state.activeEventId));

      if (items.length > 0 && (state.activeEventId <= 0 || (eraActive && !activeMatchesPeriod))) {
        await selectEvent(items[0].id, { pushHistory: false, switchToDetail: true });
        return;
      }

      if (state.activeEventId > 0 && (!state.detailContext || Number(state.detailContext.event?.id) !== Number(state.activeEventId))) {
        await selectEvent(state.activeEventId, { pushHistory: false, switchToDetail: true });
        return;
      }

      updateHeader();
      renderCurrentView({ scrollToActive: false });
      return;
    }

    updateHeader();
    renderCurrentView({ scrollToActive: true });
  }

  function applyEraFilter(nextEra) {
    const targetEra = nextEra || 'all';
    state.selectedEra = targetEra;
    persistTimelineState({ scrollTop: 0 });
    bodyEl?.querySelectorAll('[data-ev-era]').forEach((c) => {
      c.classList.toggle('is-active', c.getAttribute('data-ev-era') === targetEra);
    });
    syncUnifiedTopbar();
    if (state.viewMode === 'timeline') {
      refreshTimelineData({ scrollToTop: true });
    }
  }

  function jumpToActiveEventInTimeline() {
    const keepEra = state.selectedEra;
    const ev = state.detailContext && state.detailContext.event;
    if (ev && keepEra !== 'all' && ev.era !== keepEra) {
      state.selectedEra = 'all';
    }
    state.searchQuery = '';
    const inlineInput = bodyEl && bodyEl.querySelector('#ev-search-input');
    if (inlineInput) inlineInput.value = '';
    persistTimelineState({ scrollTop: 0 });
    bodyEl?.querySelectorAll('[data-ev-era]').forEach((c) => {
      c.classList.toggle('is-active', c.getAttribute('data-ev-era') === state.selectedEra);
    });
    if (state.viewMode !== 'timeline') {
      state.viewMode = 'timeline';
      syncModeButtons();
      updateHeader();
      renderCurrentView({ scrollToActive: true });
    } else {
      syncUnifiedTopbar();
      refreshTimelineData({ scrollToActive: true, scrollToTop: false });
    }
  }

  function scrollToDetailSection(sectionId) {
    const sec = bodyEl && bodyEl.querySelector(`[data-ev-sec="${sectionId}"]`);
    if (sec) {
      sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  // Dropdown da Caixa 1: Linha do Tempo (1º) e Detalhes (2º)
  function openModeDropdown() {
    if (!menuHostEl) return;
    state.activeTopMenu = 'mode';
    syncUnifiedTopbar();

    const eraMeta = getSelectedEraMeta();
    const curEv = state.detailContext && state.detailContext.event;
    const detailHint = eraMeta
      ? `${eraMeta.shortLabel} (${eraMeta.count})`
      : (curEv ? (curEv.yearLabel || curEv.title) : 'Selecione um evento');
    const tlCount = state.timelineItems.length;

    menuHostEl.innerHTML = `
      <div class="ev-menu-backdrop" id="ev-menu-bg"></div>
      <div class="ev-menu-panel" style="${getBox1PositionStyle()}">
        <div class="ev-menu-sec">Visualização</div>
        <button type="button" class="ev-menu-item${state.viewMode === 'timeline' ? ' is-active' : ''}" data-ev-pick-mode="timeline">
          <span>Linha do Tempo</span>
          <span class="ev-menu-badge">${tlCount > 0 ? `${tlCount.toLocaleString('pt-BR')} ev.` : 'Cronologia'}</span>
        </button>
        <button type="button" class="ev-menu-item${state.viewMode === 'detail' ? ' is-active' : ''}" data-ev-pick-mode="detail">
          <span>Detalhes</span>
          <span class="ev-menu-badge">${escapeHtml(detailHint)}</span>
        </button>
      </div>
    `;

    menuHostEl.querySelector('#ev-menu-bg')?.addEventListener('click', closeTopMenus);
    menuHostEl.querySelectorAll('[data-ev-pick-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchViewMode(btn.getAttribute('data-ev-pick-mode') || 'timeline');
      });
    });
  }

  function toggleModeDropdown() {
    if (state.activeTopMenu === 'mode') closeTopMenus();
    else openModeDropdown();
  }

  // Dropdown da Caixa 2: Eras + Busca (em Linha do Tempo) OU Navegação/Período/Seções (em Detalhes)
  function openSecondaryDropdown() {
    if (!menuHostEl) return;
    state.activeTopMenu = 'secondary';
    syncUnifiedTopbar();

    if (state.viewMode === 'timeline') {
      const eras = getAllBiblicalEras();
      const totalAll = eras.reduce((acc, e) => acc + (e.count || 0), 0);

      menuHostEl.innerHTML = `
        <div class="ev-menu-backdrop" id="ev-menu-bg"></div>
        <div class="ev-menu-panel" style="${getBox2PositionStyle()}">
          <div class="ev-menu-sec">Buscar na Linha do Tempo</div>
          <div class="ev-menu-search-box">
            <input
              type="search"
              class="ev-search-input"
              id="ev-menu-search-inp"
              value="${escapeHtml(state.searchQuery)}"
              placeholder="Evento, pessoa, lugar ou passagem..."
              autocomplete="off"
            />
            ${state.searchQuery.trim() ? '<button type="button" class="ev-mini-btn" id="ev-menu-search-clear">&times;</button>' : ''}
          </div>

          <div class="ev-menu-sep"></div>
          <div class="ev-menu-sec">Período / Era Bíblica</div>
          <button type="button" class="ev-menu-item${state.selectedEra === 'all' ? ' is-active' : ''}" data-ev-menu-era="all">
            <span class="ev-menu-item-left"><span class="ev-menu-item-text">Todas</span></span>
            <span class="ev-menu-badge">${totalAll.toLocaleString('pt-BR')}</span>
          </button>
          ${eras.map((e) => `
            <button type="button" class="ev-menu-item${state.selectedEra === e.id ? ' is-active' : ''}" data-ev-menu-era="${escapeHtml(e.id)}">
              <span class="ev-menu-item-left">
                <span class="ev-era-dot" style="background:${escapeHtml(e.color)};"></span>
                <span class="ev-menu-item-text">${escapeHtml(e.shortLabel)}</span>
              </span>
              <span class="ev-menu-badge">${(Number(e.count) || 0).toLocaleString('pt-BR')}</span>
            </button>
          `).join('')}

          <div class="ev-menu-sep"></div>
          <div class="ev-menu-sec">Ações</div>
          ${state.activeEventId > 0 ? `
            <button type="button" class="ev-menu-item" id="ev-menu-jump-active">
              <span>Ir ao evento atual</span>
              <span class="ev-menu-badge">&#8627;</span>
            </button>
          ` : ''}
          <button type="button" class="ev-menu-item" id="ev-menu-help-tl">
            <span>Ajuda da Linha do Tempo</span>
            <span class="ev-menu-badge">?</span>
          </button>
        </div>
      `;

      menuHostEl.querySelector('#ev-menu-bg')?.addEventListener('click', closeTopMenus);

      const mSearch = menuHostEl.querySelector('#ev-menu-search-inp');
      mSearch?.addEventListener('input', () => {
        state.searchQuery = mSearch.value || '';
        const inlineInput = bodyEl && bodyEl.querySelector('#ev-search-input');
        if (inlineInput) inlineInput.value = state.searchQuery;
        persistTimelineState({ scrollTop: 0 });
        syncUnifiedTopbar();
        if (searchDebounce) window.clearTimeout(searchDebounce);
        searchDebounce = window.setTimeout(() => {
          refreshTimelineData({ scrollToTop: true });
        }, 160);
      });
      mSearch?.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          closeTopMenus();
          refreshTimelineData({ scrollToTop: true });
        }
      });

      menuHostEl.querySelector('#ev-menu-search-clear')?.addEventListener('click', () => {
        state.searchQuery = '';
        const inlineInput = bodyEl && bodyEl.querySelector('#ev-search-input');
        if (inlineInput) inlineInput.value = '';
        persistTimelineState({ scrollTop: 0 });
        openSecondaryDropdown();
        refreshTimelineData({ scrollToTop: true });
      });

      menuHostEl.querySelectorAll('[data-ev-menu-era]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextEra = btn.getAttribute('data-ev-menu-era') || 'all';
          closeTopMenus();
          applyEraFilter(nextEra);
        });
      });

      menuHostEl.querySelector('#ev-menu-jump-active')?.addEventListener('click', () => {
        closeTopMenus();
        jumpToActiveEventInTimeline();
      });

      menuHostEl.querySelector('#ev-menu-help-tl')?.addEventListener('click', () => {
        closeTopMenus();
        openFeatureHelpPopup('timeline_view');
      });
      return;
    }

    // Escopo: Detalhes do Evento (e período selecionado)
    const ctx = state.detailContext;
    const ev = ctx && ctx.event;
    if (!ev) {
      menuHostEl.innerHTML = `
        <div class="ev-menu-backdrop" id="ev-menu-bg"></div>
        <div class="ev-menu-panel" style="${getBox2PositionStyle()}">
          <div class="ev-menu-sec">Detalhes do Evento</div>
          <button type="button" class="ev-menu-item is-active" id="ev-det-go-tl">
            <span>Escolher evento na Linha do Tempo</span>
            <span class="ev-menu-badge">&rsaquo;</span>
          </button>
          <div class="ev-menu-sep"></div>
          <button type="button" class="ev-menu-item" id="ev-menu-help-det">
            <span>Ajuda dos Detalhes</span>
            <span class="ev-menu-badge">?</span>
          </button>
        </div>
      `;
      menuHostEl.querySelector('#ev-menu-bg')?.addEventListener('click', closeTopMenus);
      menuHostEl.querySelector('#ev-det-go-tl')?.addEventListener('click', () => switchViewMode('timeline'));
      menuHostEl.querySelector('#ev-menu-help-det')?.addEventListener('click', () => {
        closeTopMenus();
        openFeatureHelpPopup('timeline_detail');
      });
      return;
    }

    const nav = getScopedNavigation(ctx);
    const prevEv = nav.prev;
    const nextEv = nav.next;
    const scopeTitle = nav.scoped && nav.eraMeta
      ? `Navegação (${nav.eraMeta.shortLabel})`
      : 'Navegação do Evento';
    const posBadge = nav.scoped
      ? `#${nav.index + 1}/${nav.total}`
      : `#${ev.index + 1}/${ctx.totalEvents}`;

    const periodEventsHtml = (nav.scoped && Array.isArray(nav.list) && nav.list.length > 1)
      ? `
        <div class="ev-menu-sep"></div>
        <div class="ev-menu-sec">Eventos em ${escapeHtml(nav.eraMeta ? nav.eraMeta.shortLabel : 'Filtro')} (${nav.list.length})</div>
        <div class="ev-menu-period-list" id="ev-menu-period-list">
          ${nav.list.slice(0, 60).map((item) => {
            const isAct = Number(item.id) === Number(ev.id);
            return `
              <button type="button" class="ev-menu-item${isAct ? ' is-active' : ''}" data-ev-det-pick="${item.id}" style="min-height:36px;padding:6px 14px;font-size:12.8px;">
                <span class="ev-menu-item-text">${escapeHtml(item.title)}</span>
                <span class="ev-menu-badge">${escapeHtml(item.yearLabel || '—')}</span>
              </button>
            `;
          }).join('')}
        </div>
      `
      : '';

    const sections = [];
    if (ev.ranges && ev.ranges.length) sections.push({ id: 'ranges', label: 'Passagens Bíblicas', count: `${ev.verseCount} vers.` });
    if (ev.participants && ev.participants.length) sections.push({ id: 'participants', label: 'Pessoas Envolvidas', count: String(ev.participants.length) });
    if (ev.locations && ev.locations.length) sections.push({ id: 'locations', label: 'Locais do Evento', count: String(ev.locations.length) });
    if (ctx.predecessors && ctx.predecessors.length) sections.push({ id: 'predecessors', label: 'Antes deste evento', count: String(ctx.predecessors.length) });
    if (ctx.successors && ctx.successors.length) sections.push({ id: 'successors', label: 'Depois deste evento', count: String(ctx.successors.length) });
    if (ctx.contemporaries && ctx.contemporaries.length) sections.push({ id: 'contemporaries', label: 'Na mesma época', count: String(ctx.contemporaries.length) });

    menuHostEl.innerHTML = `
      <div class="ev-menu-backdrop" id="ev-menu-bg"></div>
      <div class="ev-menu-panel" style="${getBox2PositionStyle()}">
        <div class="ev-menu-sec">${escapeHtml(scopeTitle)}</div>
        <button type="button" class="ev-menu-item" id="ev-det-prev" ${prevEv ? '' : 'disabled'}>
          <span class="ev-menu-item-text">&larr; Anterior</span>
          <span class="ev-menu-badge">${escapeHtml(prevEv ? (prevEv.yearLabel || prevEv.title) : 'Início')}</span>
        </button>
        <button type="button" class="ev-menu-item" id="ev-det-next" ${nextEv ? '' : 'disabled'}>
          <span class="ev-menu-item-text">Próximo &rarr;</span>
          <span class="ev-menu-badge">${escapeHtml(nextEv ? (nextEv.yearLabel || nextEv.title) : 'Fim')}</span>
        </button>
        <button type="button" class="ev-menu-item" id="ev-det-locate">
          <span>Ver na Linha do Tempo</span>
          <span class="ev-menu-badge">${escapeHtml(posBadge)}</span>
        </button>
        ${state.history.length > 0 ? `
          <button type="button" class="ev-menu-item" id="ev-det-back-hist">
            <span>Voltar ao evento anterior visto</span>
            <span class="ev-menu-badge">${state.history.length}</span>
          </button>
        ` : ''}

        ${periodEventsHtml}

        ${sections.length ? `
          <div class="ev-menu-sep"></div>
          <div class="ev-menu-sec">Ir para Seção</div>
          ${sections.map((s) => `
            <button type="button" class="ev-menu-item" data-ev-scroll-sec="${s.id}">
              <span>${escapeHtml(s.label)}</span>
              <span class="ev-menu-badge">${escapeHtml(s.count)}</span>
            </button>
          `).join('')}
        ` : ''}

        <div class="ev-menu-sep"></div>
        <div class="ev-menu-sec">Informações</div>
        <button type="button" class="ev-menu-item" id="ev-menu-help-det">
          <span>Ajuda dos Detalhes</span>
          <span class="ev-menu-badge">?</span>
        </button>
      </div>
    `;

    menuHostEl.querySelector('#ev-menu-bg')?.addEventListener('click', closeTopMenus);
    menuHostEl.querySelector('#ev-det-prev')?.addEventListener('click', () => {
      closeTopMenus();
      if (prevEv) selectEvent(prevEv.id, { pushHistory: true, switchToDetail: true });
    });
    menuHostEl.querySelector('#ev-det-next')?.addEventListener('click', () => {
      closeTopMenus();
      if (nextEv) selectEvent(nextEv.id, { pushHistory: true, switchToDetail: true });
    });
    menuHostEl.querySelector('#ev-det-locate')?.addEventListener('click', () => {
      closeTopMenus();
      jumpToActiveEventInTimeline();
    });
    menuHostEl.querySelector('#ev-det-back-hist')?.addEventListener('click', () => {
      closeTopMenus();
      if (state.history.length > 0) {
        const prevId = state.history.pop();
        selectEvent(prevId, { pushHistory: false, switchToDetail: true });
      }
    });
    menuHostEl.querySelectorAll('[data-ev-det-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const eid = Number(btn.getAttribute('data-ev-det-pick'));
        closeTopMenus();
        if (eid > 0) selectEvent(eid, { pushHistory: true, switchToDetail: true });
      });
    });
    menuHostEl.querySelectorAll('[data-ev-scroll-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const secId = btn.getAttribute('data-ev-scroll-sec') || '';
        closeTopMenus();
        scrollToDetailSection(secId);
      });
    });
    menuHostEl.querySelector('#ev-menu-help-det')?.addEventListener('click', () => {
      closeTopMenus();
      openFeatureHelpPopup('timeline_detail');
    });

    window.requestAnimationFrame(() => {
      const actPick = menuHostEl.querySelector('#ev-menu-period-list .ev-menu-item.is-active');
      if (actPick && typeof actPick.scrollIntoView === 'function') {
        actPick.scrollIntoView({ behavior: 'auto', block: 'nearest' });
      }
    });
  }

  function toggleSecondaryDropdown() {
    if (state.activeTopMenu === 'secondary') closeTopMenus();
    else openSecondaryDropdown();
  }

  function syncUnifiedTopbar() {
    if (!docked || activeOverlay !== overlay) return;
    const isTimeline = state.viewMode === 'timeline';
    setWorkspaceTopbarConfig('timeline', {
      primaryLabel: isTimeline ? 'Linha do Tempo' : 'Detalhes',
      primaryTitle: 'Alternar entre Linha do Tempo e Detalhes',
      primaryHasCaret: true,
      primaryActive: state.activeTopMenu === 'mode',
      onPrimaryClick: toggleModeDropdown,
      showPrevNext: false,
      secondaryLabel: getSecondaryBoxLabel(),
      secondaryTitle: isTimeline
        ? 'Filtrar por era bíblica ou buscar evento'
        : 'Opções, período selecionado e navegação dos Detalhes',
      secondaryActive: state.activeTopMenu === 'secondary',
      secondaryHasDot: isTimeline
        ? (state.selectedEra !== 'all' || Boolean(state.searchQuery.trim()))
        : Boolean(state.selectedEra !== 'all' || (state.detailContext && state.detailContext.event)),
      onSecondaryClick: toggleSecondaryDropdown,
      extraButtons: []
    });
  }

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      if (state.activeTopMenu) {
        closeTopMenus();
        return;
      }
      if (docked) {
        if (state.history.length > 0) {
          const prevId = state.history.pop();
          selectEvent(prevId, { pushHistory: false, switchToDetail: true });
        }
        return;
      }
      closeEventsTimelineModal();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  activeCleanup = () => {
    const activeScroll = bodyEl && (bodyEl.querySelector('#ev-timeline-scroll') || bodyEl.querySelector('.ev-detail-scroll'));
    persistTimelineState({
      scrollTop: activeScroll ? Math.round(activeScroll.scrollTop) : 0
    });
    if (docked) clearWorkspaceTopbarOwner('timeline');
    window.removeEventListener('keydown', onKeyDown);
    if (searchDebounce) {
      window.clearTimeout(searchDebounce);
      searchDebounce = null;
    }
  };

  overlay.querySelector('#ev-btn-close')?.addEventListener('click', () => {
    closeEventsTimelineModal();
  });

  backFabEl?.addEventListener('click', () => {
    if (state.history.length > 0) {
      const prevId = state.history.pop();
      selectEvent(prevId, { pushHistory: false, switchToDetail: true });
    } else if (state.viewMode === 'timeline' && state.activeEventId > 0) {
      switchViewMode('detail');
    } else if (!docked) {
      closeEventsTimelineModal();
    }
  });

  overlay.querySelectorAll('[data-ev-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.getAttribute('data-ev-mode') === 'timeline' ? 'timeline' : 'detail';
      if (state.viewMode === nextMode) {
        openFeatureHelpPopup(nextMode === 'timeline' ? 'timeline_view' : 'timeline_detail');
        return;
      }
      switchViewMode(nextMode);
    });
  });

  function syncModeButtons() {
    overlay.querySelectorAll('[data-ev-mode]').forEach((btn) => {
      const mode = btn.getAttribute('data-ev-mode');
      btn.classList.toggle('is-active', mode === state.viewMode);
      if (mode === 'detail' && !state.activeEventId && state.selectedEra === 'all') {
        btn.style.opacity = '0.55';
      } else {
        btn.style.opacity = '';
      }
    });
    if (backFabEl) {
      const showBack = !docked || state.history.length > 0;
      backFabEl.classList.toggle('hidden', !showBack);
      backFabEl.title = state.history.length > 0 ? 'Evento anterior' : 'Fechar';
    }
    syncUnifiedTopbar();
  }

  function renderVerseBar() {
    if (!verseBarEl) return;
    if (!verseEvents.length) {
      verseBarEl.classList.add('hidden');
      verseBarEl.innerHTML = '';
      return;
    }

    verseBarEl.classList.remove('hidden');
    verseBarEl.innerHTML = verseEvents.map((ev) => {
      const isAct = Number(ev.id) === Number(state.activeEventId);
      return (
        `<button type="button" class="ev-verse-pill${isAct ? ' is-active' : ''}" data-ev-verse-id="${ev.id}">` +
          `<span class="ev-era-dot" style="background:${escapeHtml(ev.eraColor || '#b86a27')};"></span>` +
          `<span>${escapeHtml(ev.title)}</span>` +
          (ev.yearLabel ? `<span style="opacity:0.7;font-size:11px;">(${escapeHtml(ev.yearLabel)})</span>` : '') +
        '</button>'
      );
    }).join('');
  }

  verseBarEl?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-ev-verse-id]');
    if (!btn) return;
    const eid = Number(btn.getAttribute('data-ev-verse-id'));
    if (eid > 0) {
      selectEvent(eid, { pushHistory: true, switchToDetail: true });
    }
  });

  function updateHeader() {
    const ev = state.detailContext && state.detailContext.event;
    if (state.viewMode === 'detail' && ev) {
      if (titleEl) titleEl.textContent = ev.title;
      if (subEl) {
        const bits = [];
        if (verseRefLabel) bits.push(verseRefLabel);
        if (ev.yearLabel) bits.push(ev.yearLabel);
        if (ev.eraLabel) bits.push(ev.eraLabel);
        subEl.textContent = bits.join(' • ') || 'Evento bíblico';
      }
    } else {
      if (titleEl) titleEl.textContent = 'Linha do Tempo Bíblica';
      if (subEl) {
        const total = state.timelineItems.length;
        const bits = [];
        if (verseRefLabel) bits.push(verseRefLabel);
        bits.push(total > 0 ? `${total} evento${total === 1 ? '' : 's'} exibido${total === 1 ? '' : 's'}` : 'Cronologia tradicional');
        subEl.textContent = bits.join(' • ');
      }
    }
    syncUnifiedTopbar();
  }

  function buildRelatedEventsHtml(title, list, secId) {
    if (!Array.isArray(list) || !list.length) return '';
    return `
      <section class="ev-section-card" data-ev-sec="${escapeHtml(secId)}">
        <div class="ev-section-head">
          <span class="ev-section-label">${escapeHtml(title)} (${list.length})</span>
        </div>
        <div class="ev-rel-list">
          ${list.map((item) => `
            <button type="button" class="ev-rel-row" data-ev-jump-id="${item.id}">
              <span class="ev-era-dot" style="background:${escapeHtml(item.eraColor || '#b86a27')};"></span>
              <span class="ev-rel-year">${escapeHtml(item.yearLabel || '—')}</span>
              <span class="ev-rel-title">${escapeHtml(item.title)}</span>
              <span class="ev-rel-arrow">&rsaquo;</span>
            </button>
          `).join('')}
        </div>
      </section>
    `;
  }

  function renderDetailView() {
    if (!bodyEl) return;
    state.timelineBuilt = false;

    const ctx = state.detailContext;
    const eraMeta = getSelectedEraMeta();

    if (!ctx || !ctx.event) {
      bodyEl.innerHTML = `
        <div class="ev-empty-card">
          <h3>${eraMeta ? `Período: ${escapeHtml(eraMeta.label)}` : 'Selecione um evento na Linha do Tempo'}</h3>
          <p>${eraMeta
            ? 'Nenhum evento encontrado neste período com o filtro atual.'
            : 'Explore os eventos bíblicos em ordem cronológica ou pesquise por personagem, lugar ou passagem.'}</p>
          <div style="margin-top:12px;">
            <button type="button" class="primary-btn" id="ev-go-timeline">Abrir Linha do Tempo</button>
          </div>
        </div>
      `;
      bodyEl.querySelector('#ev-go-timeline')?.addEventListener('click', () => {
        switchViewMode('timeline');
      });
      syncUnifiedTopbar();
      return;
    }

    const ev = ctx.event;
    const nav = getScopedNavigation(ctx);
    const maxRanges = state.showAllRanges ? ev.ranges.length : 18;
    const shownRanges = ev.ranges.slice(0, maxRanges);
    const remainingRanges = Math.max(0, ev.ranges.length - shownRanges.length);

    const periodBannerHtml = eraMeta
      ? `
        <div class="ev-period-banner">
          <div class="ev-period-banner-left">
            <span class="ev-era-dot" style="background:${escapeHtml(eraMeta.color || ev.eraColor || '#b86a27')};"></span>
            <strong>Período: ${escapeHtml(eraMeta.label)}</strong>
            ${eraMeta.rangeLabel ? `<span class="ev-period-banner-range">(${escapeHtml(eraMeta.rangeLabel)})</span>` : ''}
          </div>
          <span class="ev-period-banner-pos">${nav.scoped ? `Evento ${nav.index + 1} de ${nav.total} no período` : `${eraMeta.count} eventos no período`}</span>
        </div>
      `
      : '';

    const rangesHtml = shownRanges.length
      ? `
        <section class="ev-section-card" data-ev-sec="ranges">
          <div class="ev-section-head">
            <span class="ev-section-label">Passagens Bíblicas (${ev.verseCount} vers.)</span>
          </div>
          <div class="ev-chips-wrap">
            ${shownRanges.map((r) => `
              <button
                type="button"
                class="ev-chip ev-chip--ref"
                data-ev-nav-book="${r.book}"
                data-ev-nav-chap="${r.startChapter}"
                data-ev-nav-verse="${r.startVerse}"
              >${escapeHtml(r.label)}</button>
            `).join('')}
            ${remainingRanges > 0 ? `<button type="button" class="ev-mini-btn" id="ev-more-ranges">Mostrar todas (+${remainingRanges})</button>` : ''}
          </div>
        </section>
      `
      : '';

    const participantsHtml = ev.participants.length
      ? `
        <section class="ev-section-card" data-ev-sec="participants">
          <div class="ev-section-head">
            <span class="ev-section-label">Pessoas Envolvidas (${ev.participants.length})</span>
          </div>
          <div class="ev-chips-wrap">
            ${ev.participants.map((p) => `
              <button
                type="button"
                class="ev-chip ev-chip--person"
                data-ev-person-name="${escapeHtml(p.name)}"
                data-ev-person-orig="${escapeHtml(p.originalName)}"
                title="Abrir ${escapeHtml(p.name)} na genealogia ou dicionário"
              >${escapeHtml(p.name)}</button>
            `).join('')}
          </div>
        </section>
      `
      : '';

    const locationsHtml = ev.locations.length
      ? `
        <section class="ev-section-card" data-ev-sec="locations">
          <div class="ev-section-head">
            <span class="ev-section-label">Locais do Evento (${ev.locations.length})</span>
          </div>
          <div class="ev-chips-wrap">
            ${ev.locations.map((l) => `
              <button
                type="button"
                class="ev-chip ev-chip--place"
                data-ev-place-name="${escapeHtml(l.name)}"
                data-ev-place-orig="${escapeHtml(l.originalName)}"
                title="Ver ${escapeHtml(l.name)} no mapa"
              >${escapeHtml(l.name)}</button>
            `).join('')}
          </div>
        </section>
      `
      : '';

    const prevEv = nav.prev;
    const nextEv = nav.next;
    const detailBarsResult = renderEventDetailBarsHtml(ctx);
    const detailBarsHtml = (detailBarsResult && detailBarsResult.html) || '';
    const detailWindow = (detailBarsResult && detailBarsResult.windowBounds) || null;

    const macroStripHtml = buildMacroStripHtml({
      highlightYear: ev.startYear,
      highlightEra: state.selectedEra !== 'all' ? state.selectedEra : ev.era,
      customWindowBounds: detailWindow
    });

    const inlineStepNavHtml = !docked
      ? `
        <section class="ev-hero-card" style="--ev-era-color:${escapeHtml(ev.eraColor || '#b86a27')};">
          <div class="ev-step-nav">
            <button type="button" class="ev-step-btn" id="ev-btn-prev-tl" ${prevEv ? `data-ev-jump-id="${prevEv.id}"` : 'disabled'}>
              <span class="ev-step-dir">&larr; Anterior</span>
              <span class="ev-step-name">${escapeHtml(prevEv ? `${prevEv.yearLabel ? `${prevEv.yearLabel} • ` : ''}${prevEv.title}` : 'Início')}</span>
            </button>
            <button type="button" class="ev-step-btn ev-step-btn--next" id="ev-btn-next-tl" ${nextEv ? `data-ev-jump-id="${nextEv.id}"` : 'disabled'}>
              <span class="ev-step-dir">Próximo &rarr;</span>
              <span class="ev-step-name">${escapeHtml(nextEv ? `${nextEv.yearLabel ? `${nextEv.yearLabel} • ` : ''}${nextEv.title}` : 'Fim')}</span>
            </button>
          </div>
          <div style="display:flex;justify-content:flex-end;">
            <button type="button" class="ev-mini-btn" id="ev-locate-on-timeline">Ver na Linha do Tempo (#${ev.index + 1}/${ctx.totalEvents})</button>
          </div>
        </section>
      `
      : '';

    bodyEl.innerHTML = `
      <div class="ev-detail-layout">
        <div class="ev-detail-locked-top">
          <div class="ev-detail-locked-inner">
            ${periodBannerHtml}
            <div class="ev-hero-badges">
              <span class="ev-badge">
                <span class="ev-era-dot" style="background:${escapeHtml(ev.eraColor || '#b86a27')};"></span>
                ${escapeHtml(ev.eraLabel)}
              </span>
              ${ev.yearLabel ? `<span class="ev-badge ev-badge--year">${escapeHtml(ev.yearLabel)}</span>` : ''}
              ${ev.duration ? `<span class="ev-badge">Duração: ${escapeHtml(ev.duration)}</span>` : ''}
              ${ev.verseCount > 0 ? `<span class="ev-badge">${ev.verseCount} vers.</span>` : ''}
            </div>

            <div class="ev-hero-title-row">
              <h2 class="ev-hero-title">${escapeHtml(ev.title)}</h2>
              ${ev.originalTitle && ev.originalTitle.toLowerCase() !== ev.title.toLowerCase()
                ? `<span class="ev-hero-orig">${escapeHtml(ev.originalTitle)}</span>`
                : ''}
            </div>

            ${macroStripHtml}
            ${detailBarsHtml}
          </div>
        </div>

        <div class="ev-detail-scroll">
          <div class="ev-detail-inner">
            ${inlineStepNavHtml}
            ${(rangesHtml || participantsHtml || locationsHtml) ? `
              <div class="ev-detail-meta-grid">
                ${rangesHtml}
                ${participantsHtml}
                ${locationsHtml}
              </div>
            ` : ''}
            ${buildRelatedEventsHtml('Antes deste evento', ctx.predecessors, 'predecessors')}
            ${buildRelatedEventsHtml('Depois deste evento', ctx.successors, 'successors')}
            ${buildRelatedEventsHtml('Na mesma época', ctx.contemporaries, 'contemporaries')}

            <div class="ev-source-foot">
              Fonte: ${escapeHtml(ctx.sourceAttribution || 'Theographic Bible Metadata (CC BY-SA 4.0)')} • Cronologia tradicional
            </div>
          </div>
        </div>
      </div>
    `;

    const detScroll = bodyEl.querySelector('.ev-detail-scroll');
    if (detScroll) {
      if (pendingRestoreScroll > 0) {
        const y = pendingRestoreScroll;
        pendingRestoreScroll = 0;
        window.requestAnimationFrame(() => { detScroll.scrollTop = y; });
      }
      detScroll.addEventListener('scroll', () => {
        persistTimelineState({ scrollTop: Math.round(detScroll.scrollTop) });
      }, { passive: true });
    }

    bodyEl.querySelector('#ev-locate-on-timeline')?.addEventListener('click', () => {
      jumpToActiveEventInTimeline();
    });

    bodyEl.querySelector('#ev-more-ranges')?.addEventListener('click', () => {
      state.showAllRanges = true;
      renderDetailView();
    });

    bodyEl.querySelectorAll('[data-ev-jump-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const eid = Number(btn.getAttribute('data-ev-jump-id'));
        if (eid > 0) {
          selectEvent(eid, { pushHistory: true, switchToDetail: true });
        }
      });
    });

    bodyEl.querySelectorAll('[data-ev-nav-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const b = Number(btn.getAttribute('data-ev-nav-book')) || 0;
        const c = Number(btn.getAttribute('data-ev-nav-chap')) || 1;
        const v = Number(btn.getAttribute('data-ev-nav-verse')) || 1;
        if (b > 0) {
          onNavigateBible({ book: b, chapter: c, verse: v });
        }
      });
    });

    bodyEl.querySelectorAll('[data-ev-person-name]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const name = btn.getAttribute('data-ev-person-name') || '';
        const originalName = btn.getAttribute('data-ev-person-orig') || '';
        if (name || originalName) {
          closeEventsTimelineModal();
          onOpenPerson({ name, originalName, originVerse: Number(verse) || 0 });
        }
      });
    });

    bodyEl.querySelectorAll('[data-ev-place-name]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const name = btn.getAttribute('data-ev-place-name') || '';
        const originalName = btn.getAttribute('data-ev-place-orig') || '';
        if (name || originalName) {
          closeEventsTimelineModal();
          onOpenPlace({ name, originalName });
        }
      });
    });

    syncUnifiedTopbar();
  }

  function updateTimelineMacroHost() {
    const host = bodyEl && bodyEl.querySelector('#ev-timeline-macro-host');
    if (!host) return;
    const activeYear = state.detailContext && state.detailContext.event
      ? state.detailContext.event.startYear
      : null;
    host.innerHTML = buildMacroStripHtml({
      highlightYear: activeYear,
      highlightEra: state.selectedEra,
      customWindowBounds: state.timelineMacroWindow
    });
  }

  function renderTimelineListItems({ scrollToActive = false, scrollToTop = false } = {}) {
    const barsHost = bodyEl && bodyEl.querySelector('#ev-timeline-bars-host');
    const listBox = bodyEl && bodyEl.querySelector('#ev-timeline-scroll');
    if (!listBox) return;

    const items = state.timelineItems;
    if (!items.length) {
      if (barsHost) barsHost.innerHTML = '';
      state.timelineMacroWindow = null;
      updateTimelineMacroHost();
      listBox.innerHTML = state.searchQuery.trim()
        ? `<div class="ev-empty-card"><p>Nenhum evento encontrado para "<strong>${escapeHtml(state.searchQuery.trim())}</strong>".</p></div>`
        : '<div class="ev-empty-card"><p>Nenhum evento disponível para este filtro.</p></div>';
      return;
    }

    const barsResult = renderTimelineEventsBarsHtml(items, {
      activeEventId: state.activeEventId
    });
    const barsHtml = (barsResult && barsResult.html) || '';
    state.timelineMacroWindow = (barsResult && barsResult.windowBounds) || null;
    updateTimelineMacroHost();

    if (barsHost) {
      barsHost.innerHTML = barsHtml;
      const barsScroll = barsHost.querySelector('#ev-timeline-bars-scroll');
      if (barsScroll) {
        const activeBar = barsScroll.querySelector('[data-ev-bar-active="1"]');
        if (activeBar && (scrollToActive || !scrollToTop)) {
          window.requestAnimationFrame(() => {
            centerElementInContainer(barsScroll, activeBar);
          });
        } else {
          barsScroll.scrollTop = 0;
        }
      }
    }

    const erasById = new Map(getAllBiblicalEras().map((e) => [e.id, e]));
    const htmlParts = [];
    let lastEra = '';

    for (const item of items) {
      if (item.era !== lastEra) {
        lastEra = item.era;
        const eraMeta = erasById.get(item.era);
        htmlParts.push(`
          <div class="ev-era-divider" style="--ev-era-color:${escapeHtml(item.eraColor || '#b86a27')};">
            <span>${escapeHtml(item.eraLabel)}</span>
            <span class="ev-era-divider-range">${escapeHtml(eraMeta ? eraMeta.rangeLabel : '')}</span>
          </div>
        `);
      }

      const isAct = Number(item.id) === Number(state.activeEventId);
      const metaBits = [];
      if (item.firstRangeLabel) metaBits.push(item.firstRangeLabel);
      if (item.duration) metaBits.push(item.duration);
      if (item.verseCount > 0) metaBits.push(`${item.verseCount} vers.`);

      htmlParts.push(`
        <button
          type="button"
          class="ev-rail-item${isAct ? ' is-active' : ''}"
          style="--ev-era-color:${escapeHtml(item.eraColor || '#b86a27')};"
          data-ev-open-id="${item.id}"
        >
          <div class="ev-rail-main">
            <div class="ev-rail-top">
              <span class="ev-rail-title">${escapeHtml(item.title)}</span>
              <span class="ev-rail-year">${escapeHtml(item.yearLabel || '—')}</span>
            </div>
            ${metaBits.length ? `<div class="ev-rail-meta">${metaBits.map((m) => `<span>${escapeHtml(m)}</span>`).join('<span>•</span>')}</div>` : ''}
          </div>
        </button>
      `);
    }

    htmlParts.push(
      '<div class="ev-source-foot">Fonte: Theographic Bible Metadata (CC BY-SA 4.0) • Cronologia tradicional</div>'
    );

    listBox.innerHTML = htmlParts.join('');

    if (pendingRestoreScroll > 0) {
      const y = pendingRestoreScroll;
      pendingRestoreScroll = 0;
      window.requestAnimationFrame(() => {
        listBox.scrollTop = y;
      });
    } else if (scrollToActive && state.activeEventId > 0) {
      const actEl = listBox.querySelector(`.ev-rail-item[data-ev-open-id="${state.activeEventId}"]`);
      if (actEl) {
        window.requestAnimationFrame(() => {
          centerElementInContainer(listBox, actEl);
        });
      } else if (scrollToTop) {
        listBox.scrollTop = 0;
      }
    } else if (scrollToTop) {
      listBox.scrollTop = 0;
    }
  }

  async function refreshTimelineData({ scrollToActive = false, scrollToTop = false } = {}) {
    await ensureTimelineItemsLoadedForCurrentPeriod();
    if (activeOverlay !== overlay || state.viewMode !== 'timeline') return;
    updateHeader();
    renderTimelineListItems({ scrollToActive, scrollToTop });
  }

  function renderTimelineView({ scrollToActive = false, scrollToTop = false } = {}) {
    if (!bodyEl) return;

    const eras = getAllBiblicalEras();
    const totalAll = eras.reduce((acc, e) => acc + (e.count || 0), 0);

    if (!state.timelineBuilt) {
      bodyEl.innerHTML = `
        <div class="ev-timeline-wrap">
          <div class="ev-timeline-controls">
            <div id="ev-timeline-macro-host"></div>
            <div class="ev-search-row${docked ? ' hidden' : ''}">
              <input
                type="search"
                class="ev-search-input"
                id="ev-search-input"
                placeholder="Pesquisar evento, pessoa, lugar ou passagem..."
                value="${escapeHtml(state.searchQuery)}"
                autocomplete="off"
              />
              ${state.activeEventId > 0 ? '<button type="button" class="ev-mini-btn" id="ev-btn-jump-active">Ir ao atual</button>' : ''}
            </div>
            <div class="ev-era-strip${docked ? ' hidden' : ''}" id="ev-era-strip">
              <button type="button" class="ev-era-chip${state.selectedEra === 'all' ? ' is-active' : ''}" data-ev-era="all">
                Todas (${totalAll})
              </button>
              ${eras.map((e) => `
                <button type="button" class="ev-era-chip${state.selectedEra === e.id ? ' is-active' : ''}" data-ev-era="${escapeHtml(e.id)}">
                  <span class="ev-era-dot" style="background:${escapeHtml(e.color)};"></span>
                  <span>${escapeHtml(e.shortLabel)} (${e.count})</span>
                </button>
              `).join('')}
            </div>
          </div>
          <div class="ev-timeline-bars-host" id="ev-timeline-bars-host"></div>
          <div class="ev-timeline-scroll" id="ev-timeline-scroll">
            <div class="ev-empty-card"><p>Carregando linha do tempo...</p></div>
          </div>
        </div>
      `;

      state.timelineBuilt = true;

      const searchInput = bodyEl.querySelector('#ev-search-input');
      searchInput?.addEventListener('input', () => {
        state.searchQuery = searchInput.value || '';
        persistTimelineState({ scrollTop: 0 });
        syncUnifiedTopbar();
        if (searchDebounce) window.clearTimeout(searchDebounce);
        searchDebounce = window.setTimeout(() => {
          refreshTimelineData({ scrollToTop: true });
        }, 160);
      });

      bodyEl.querySelector('#ev-btn-jump-active')?.addEventListener('click', () => {
        jumpToActiveEventInTimeline();
      });

      bodyEl.querySelector('#ev-era-strip')?.addEventListener('click', (ev) => {
        const chip = ev.target.closest('[data-ev-era]');
        if (!chip) return;
        const nextEra = chip.getAttribute('data-ev-era') || 'all';
        if (state.selectedEra === nextEra) return;
        applyEraFilter(nextEra);
      });

      bodyEl.querySelector('#ev-timeline-bars-host')?.addEventListener('click', (ev) => {
        const barBtn = ev.target.closest('[data-ev-jump-id]');
        if (!barBtn) return;
        const eid = Number(barBtn.getAttribute('data-ev-jump-id'));
        if (eid > 0) {
          selectEvent(eid, { pushHistory: true, switchToDetail: true });
        }
      });

      const scrollEl = bodyEl.querySelector('#ev-timeline-scroll');
      scrollEl?.addEventListener('scroll', () => {
        persistTimelineState({ scrollTop: Math.round(scrollEl.scrollTop) });
      }, { passive: true });

      scrollEl?.addEventListener('click', (ev) => {
        const row = ev.target.closest('[data-ev-open-id]');
        if (!row) return;
        const eid = Number(row.getAttribute('data-ev-open-id'));
        if (eid > 0) {
          selectEvent(eid, { pushHistory: true, switchToDetail: true });
        }
      });
    }

    refreshTimelineData({ scrollToActive, scrollToTop });
  }

  function renderCurrentView({ scrollToActive = false, scrollToTop = false } = {}) {
    if (!isEventsDatasetLoaded()) {
      bodyEl.innerHTML = `
        <div class="ev-empty-card">
          <h3>Base de eventos bíblicos ainda não gerada</h3>
          <p>Compile o APK pelo GitHub Actions após adicionar o script <strong>build-theographic-events.mjs</strong> para embutir os ~500 eventos offline.</p>
        </div>
      `;
      syncUnifiedTopbar();
      return;
    }

    if (state.viewMode === 'timeline') {
      renderTimelineView({ scrollToActive, scrollToTop });
    } else {
      renderDetailView();
    }
  }

  async function selectEvent(eventId, { pushHistory = false, switchToDetail = true } = {}) {
    const eid = Number(eventId) || 0;
    if (eid <= 0) {
      state.viewMode = 'timeline';
      persistTimelineState();
      syncModeButtons();
      updateHeader();
      renderCurrentView({ scrollToTop: true });
      return;
    }

    if (pushHistory && state.activeEventId > 0 && state.activeEventId !== eid) {
      state.history.push(state.activeEventId);
      if (state.history.length > 30) state.history.shift();
    }

    const seq = ++state.loadSeq;
    try {
      const ctx = await getEventDetailContext(eid);
      if (seq !== state.loadSeq || activeOverlay !== overlay) return;

      state.activeEventId = eid;
      state.detailContext = ctx;
      state.showAllRanges = false;
      if (switchToDetail) {
        state.viewMode = 'detail';
      }

      persistTimelineState();
      syncModeButtons();
      renderVerseBar();
      updateHeader();
      renderCurrentView({ scrollToActive: state.viewMode === 'timeline' });
    } catch (err) {
      appLogger.error('EVENTS_MODAL', `Erro ao abrir evento #${eid}`, err);
    }
  }

  renderVerseBar();
  syncModeButtons();

  await ensureTheographicEventsLoaded();
  if (activeOverlay !== overlay) return;

  if (!isEventsDatasetLoaded()) {
    updateHeader();
    renderCurrentView();
    return;
  }

  if (state.selectedEra !== 'all' || state.searchQuery.trim()) {
    await ensureTimelineItemsLoadedForCurrentPeriod();
    if (activeOverlay !== overlay) return;
  }

  if (state.activeEventId > 0) {
    await selectEvent(state.activeEventId, {
      pushHistory: false,
      switchToDetail: state.viewMode === 'detail'
    });
  } else {
    state.viewMode = 'timeline';
    persistTimelineState();
    syncModeButtons();
    renderCurrentView({ scrollToTop: !pendingRestoreScroll });
  }
}

// FIM events-timeline-modal.js

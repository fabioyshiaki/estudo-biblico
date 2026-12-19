import { formatReference } from '../core/canon.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel, createSentinelTracker } from '../core/auto-load-more.js';
import { appLogger } from '../core/logger.js';
import { registerMenuCloser } from './menu-coordinator.js';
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

function centerChartHorizontal(rootEl, guidePct) {
  if (!rootEl || !Number.isFinite(Number(guidePct))) return;
  const xScroll = rootEl.querySelector('[data-ev-bars-xscroll="1"]');
  if (!xScroll) return;
  window.requestAnimationFrame(() => {
    const maxScroll = Math.max(0, xScroll.scrollWidth - xScroll.clientWidth);
    if (maxScroll <= 0) return;
    const targetX = (xScroll.scrollWidth * (Number(guidePct) / 100)) - (xScroll.clientWidth * 0.38);
    xScroll.scrollLeft = Math.max(0, Math.min(maxScroll, Math.round(targetX)));
  });
}

function buildMacroStripHtml({
  highlightYear = null,
  highlightEra = 'all',
  customWindowBounds = null,
  showEraButtons = false,
  activeEraFilter = 'all'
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

  let eraStripHtml = '';
  if (showEraButtons) {
    const eras = getAllBiblicalEras();
    if (eras.length) {
      eraStripHtml = `
        <div class="ev-macro-era-strip" role="tablist" aria-label="Filtrar por era bíblica">
          <button type="button" class="ev-macro-era-btn${activeEraFilter === 'all' ? ' is-active' : ''}" data-ev-macro-era="all" style="--ev-era-color:var(--accent);">Todas</button>
          ${eras.map((e) => `
            <button type="button" class="ev-macro-era-btn${activeEraFilter === e.id ? ' is-active' : ''}" data-ev-macro-era="${escapeHtml(e.id)}" style="--ev-era-color:${escapeHtml(e.color || '#b86a27')};">${escapeHtml(e.shortLabel)}</button>
          `).join('')}
        </div>
      `;
    }
  }

  return `
    <div class="ev-macro-wrap">
      <div class="ev-macro-bar" aria-hidden="true">
        ${windowHtml}
        ${ticksHtml}
        ${markerHtml}
      </div>
      <div class="ev-macro-ends" aria-hidden="true">
        <span>4004 a.C.</span>
        <span>100 d.C.</span>
      </div>
      ${eraStripHtml}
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
    quickFilter: (savedMem && typeof savedMem.quickFilter === 'string') ? savedMem.quickFilter : 'all',
    sortOrder: (savedMem && savedMem.sortOrder === 'desc') ? 'desc' : 'asc',
    chartZoom: 1,
    chartCollapsed: savedMem && typeof savedMem.chartCollapsedV2 === 'boolean' ? savedMem.chartCollapsedV2 : true, // rodada 3/6: lista primeiro
    timelineItems: [],
    timelineVisible: 80, // lote A13b: paginação da lista (rolagem infinita)
    timelineMacroWindow: null,
    rangesLimit: 18,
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
      quickFilter: state.quickFilter,
      sortOrder: state.sortOrder,
      chartCollapsed: state.chartCollapsed,
      chartCollapsedV2: state.chartCollapsed,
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
  let destroyed = false; // lote A13b: callbacks tardios não tocam tela fechada
  let timelineReqSeq = 0; // lote A13b: só o pedido mais recente vale
  const sentinelTracker = createSentinelTracker();

  function getSelectedEraMeta() {
    if (!state.selectedEra || state.selectedEra === 'all') return null;
    return getAllBiblicalEras().find((e) => e.id === state.selectedEra) || null;
  }

  function hasAnyTimelineFilter() {
    return Boolean(
      state.selectedEra !== 'all' ||
      state.searchQuery.trim() ||
      state.quickFilter !== 'all' ||
      state.sortOrder === 'desc'
    );
  }

  function getQuickFilterLabel(key) {
    if (key === 'long') return 'Longa duração';
    if (key === 'places') return 'Com locais';
    if (key === 'rich') return '10+ vers.';
    return '';
  }

  function getScopedNavigation(ctx) {
    const eraMeta = getSelectedEraMeta();
    const hasFilter = hasAnyTimelineFilter();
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

  registerMenuCloser('timeline', closeTopMenus, () => menuHostEl, { pruneWhenDisconnected: true });

  function getBox1PositionStyle() {
    const topPx = getWorkspaceTopbarAnchorTop();
    const rect = document.getElementById('ws-top-box1')?.getBoundingClientRect();
    const leftPx = rect
      ? Math.max(8, Math.min(window.innerWidth - 280, Math.round(rect.left)))
      : 10;
    return `top:${topPx}px;left:${leftPx}px;`;
  }

  function getBox2PositionStyle(isWide = false) {
    const topPx = getWorkspaceTopbarAnchorTop();
    const rect = document.getElementById('btn-ws-top-secondary')?.getBoundingClientRect();
    const panelW = isWide ? 432 : 336;
    if (rect && window.innerWidth > 540) {
      const leftPx = Math.max(8, Math.min(window.innerWidth - panelW, Math.round(rect.left)));
      return `top:${topPx}px;left:${leftPx}px;`;
    }
    return `top:${topPx}px;right:8px;`;
  }

  function getActiveEraLabel() {
    const eras = getAllBiblicalEras();
    if (state.selectedEra === 'all') {
      const totalAll = eras.reduce((acc, e) => acc + (e.count || 0), 0);
      return totalAll > 0 ? `Todas (${totalAll.toLocaleString('pt-BR')})` : 'Todas as eras';
    }
    const found = eras.find((e) => e.id === state.selectedEra);
    return found ? `${found.shortLabel} (${(Number(found.count) || 0).toLocaleString('pt-BR')})` : 'Todas';
  }

  function getSecondaryBoxLabel() {
    if (state.viewMode === 'timeline') {
      const q = state.searchQuery.trim();
      const qfLabel = getQuickFilterLabel(state.quickFilter);
      const bits = [];
      if (q) {
        bits.push(`Busca: "${q}"`);
      } else {
        bits.push(getActiveEraLabel());
      }
      if (qfLabel) bits.push(qfLabel);
      if (state.sortOrder === 'desc') bits.push('d.C. → a.C.');
      return bits.join(' • ');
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
    // Lote A13b: troca rápida de era/busca não deixa a resposta
    // antiga sobrescrever a lista do filtro novo.
    const seq = ++timelineReqSeq;
    const eraAtStart = state.selectedEra;
    const queryAtStart = state.searchQuery;
    let items = await listEvents({
      era: eraAtStart,
      query: queryAtStart,
      limit: 1000
    });
    if (destroyed || seq !== timelineReqSeq) return state.timelineItems;
    if (state.quickFilter === 'long') {
      items = items.filter((it) => (
        Number(it.durationYears) >= 2 ||
        (it.startYear !== null && it.endYear !== null && Number(it.endYear) > Number(it.startYear))
      ));
    } else if (state.quickFilter === 'places') {
      items = items.filter((it) => Number(it.locationCount) > 0);
    } else if (state.quickFilter === 'rich') {
      items = items.filter((it) => Number(it.verseCount) >= 10);
    }
    if (state.sortOrder === 'desc') {
      items = items.slice().reverse();
    }
    state.timelineItems = items;
    state.timelineVisible = 80;
    return state.timelineItems;
  }

  function clearAllTimelineFilters() {
    state.selectedEra = 'all';
    state.searchQuery = '';
    state.quickFilter = 'all';
    state.sortOrder = 'asc';
    const inlineInput = bodyEl && bodyEl.querySelector('#ev-search-input');
    if (inlineInput) inlineInput.value = '';
    persistTimelineState({ scrollTop: 0 });
    bodyEl?.querySelectorAll('[data-ev-era]').forEach((c) => {
      c.classList.toggle('is-active', c.getAttribute('data-ev-era') === 'all');
    });
    syncUnifiedTopbar();
    if (state.viewMode === 'timeline') {
      refreshTimelineData({ scrollToTop: true });
    }
  }

  function handleChartAction(act) {
    if (act === 'zoom-in') {
      state.chartZoom = Math.min(3, +(state.chartZoom + 0.4).toFixed(2));
    } else if (act === 'zoom-out') {
      state.chartZoom = Math.max(0.75, +(state.chartZoom - 0.4).toFixed(2));
    } else if (act === 'zoom-reset') {
      state.chartZoom = 1;
    } else if (act === 'toggle-collapse') {
      state.chartCollapsed = !state.chartCollapsed;
      persistTimelineState();
    } else {
      return;
    }

    if (state.viewMode === 'timeline') {
      const listBox = bodyEl && bodyEl.querySelector('#ev-timeline-scroll');
      const prevTop = listBox ? listBox.scrollTop : 0;
      renderTimelineListItems({ scrollToActive: false, scrollToTop: false });
      if (listBox && prevTop > 0) {
        listBox.scrollTop = prevTop;
      }
    } else if (state.viewMode === 'detail') {
      const detScroll = bodyEl && bodyEl.querySelector('.ev-detail-scroll');
      const prevTop = detScroll ? detScroll.scrollTop : 0;
      renderDetailView();
      const newDetScroll = bodyEl && bodyEl.querySelector('.ev-detail-scroll');
      if (newDetScroll && prevTop > 0) {
        newDetScroll.scrollTop = prevTop;
      }
    }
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
      const eraActive = hasAnyTimelineFilter();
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
    state.quickFilter = 'all';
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

  // Dropdown da Caixa 2: Eras + Busca + Filtros/Ordem (Linha do Tempo) OU Navegação/Período/Seções (Detalhes)
  function openSecondaryDropdown() {
    if (!menuHostEl) return;
    state.activeTopMenu = 'secondary';
    syncUnifiedTopbar();

    if (state.viewMode === 'timeline') {
      const eras = getAllBiblicalEras();
      const totalAll = eras.reduce((acc, e) => acc + (e.count || 0), 0);
      const anyFilter = hasAnyTimelineFilter();

      const quickFilters = [
        { id: 'all', label: 'Todos' },
        { id: 'long', label: 'Longa duração' },
        { id: 'places', label: 'Com locais' },
        { id: 'rich', label: '10+ vers.' }
      ];

      menuHostEl.innerHTML = `
        <div class="ev-menu-backdrop" id="ev-menu-bg"></div>
        <div class="ev-menu-panel ev-menu-panel--wide" style="${getBox2PositionStyle(true)}">
          <div class="ev-menu-body-stack">
            <div class="ds-surface-group">
              <div class="ds-surface-title">Buscar na Linha do Tempo</div>
              <div class="ev-menu-search-row">
                <input
                  type="search"
                  class="ev-search-input"
                  id="ev-menu-search-inp"
                  value="${escapeHtml(state.searchQuery)}"
                  placeholder="Evento, pessoa, lugar ou passagem..."
                  autocomplete="off"
                />
                ${state.searchQuery.trim() ? '<button type="button" class="ev-mini-btn" id="ev-menu-search-clear" title="Limpar busca">&times;</button>' : ''}
              </div>
            </div>

            <div class="ds-surface-group">
              <div class="ds-surface-title">Período / Era Bíblica</div>
              <div class="ds-sort-grid">
                <button type="button" class="ds-sort-btn ev-menu-era-btn${state.selectedEra === 'all' ? ' is-active' : ''}" data-ev-menu-era="all" style="--ev-era-color:var(--accent);">
                  <span class="ev-menu-item-text">Todas</span>
                  <span class="ds-count-pill">${totalAll.toLocaleString('pt-BR')}</span>
                </button>
                ${eras.map((e) => `
                  <button type="button" class="ds-sort-btn ev-menu-era-btn${state.selectedEra === e.id ? ' is-active' : ''}" data-ev-menu-era="${escapeHtml(e.id)}" style="--ev-era-color:${escapeHtml(e.color || '#b86a27')};">
                    <span class="ev-menu-item-text">${escapeHtml(e.shortLabel)}</span>
                    <span class="ds-count-pill">${(Number(e.count) || 0).toLocaleString('pt-BR')}</span>
                  </button>
                `).join('')}
              </div>
            </div>

            <div class="ds-grid-2 ds-grid-2--stack-xs">
              <div class="ds-surface-group">
                <div class="ds-surface-title">Filtrar eventos</div>
                <div class="ev-menu-chip-row">
                  ${quickFilters.map((qf) => `
                    <button type="button" class="ev-menu-chip${state.quickFilter === qf.id ? ' is-active' : ''}" data-ev-menu-qf="${qf.id}">${escapeHtml(qf.label)}</button>
                  `).join('')}
                </div>
              </div>
              <div class="ds-surface-group">
                <div class="ds-surface-title">Ordenação</div>
                <div class="ev-menu-chip-row">
                  <button type="button" class="ev-menu-chip${state.sortOrder === 'asc' ? ' is-active' : ''}" data-ev-menu-sort="asc">a.C. &rarr; d.C.</button>
                  <button type="button" class="ev-menu-chip${state.sortOrder === 'desc' ? ' is-active' : ''}" data-ev-menu-sort="desc">d.C. &rarr; a.C.</button>
                </div>
              </div>
            </div>

            <div class="ds-surface-group">
              <div class="ds-surface-title">Ações</div>
              <div class="ev-menu-action-row">
                ${state.activeEventId > 0 ? `
                  <button type="button" class="ev-menu-item" id="ev-menu-jump-active">
                    <span>Ir ao evento atual</span>
                    <span class="ev-menu-badge">&#8627;</span>
                  </button>
                ` : ''}
                ${anyFilter ? `
                  <button type="button" class="ev-menu-item" id="ev-menu-clear-all">
                    <span>Limpar filtros e ordem</span>
                    <span class="ev-menu-badge">&times;</span>
                  </button>
                ` : ''}
                <button type="button" class="ev-menu-item" id="ev-menu-help-tl">
                  <span>Ajuda da Linha do Tempo</span>
                  <span class="ev-menu-badge">?</span>
                </button>
              </div>
            </div>
          </div>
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
          if (!destroyed) refreshTimelineData({ scrollToTop: true });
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

      menuHostEl.querySelectorAll('[data-ev-menu-qf]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextQf = btn.getAttribute('data-ev-menu-qf') || 'all';
          state.quickFilter = nextQf;
          persistTimelineState({ scrollTop: 0 });
          closeTopMenus();
          refreshTimelineData({ scrollToTop: true });
        });
      });

      menuHostEl.querySelectorAll('[data-ev-menu-sort]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextSort = btn.getAttribute('data-ev-menu-sort') === 'desc' ? 'desc' : 'asc';
          state.sortOrder = nextSort;
          persistTimelineState({ scrollTop: 0 });
          closeTopMenus();
          refreshTimelineData({ scrollToTop: true });
        });
      });

      menuHostEl.querySelector('#ev-menu-jump-active')?.addEventListener('click', () => {
        closeTopMenus();
        jumpToActiveEventInTimeline();
      });

      menuHostEl.querySelector('#ev-menu-clear-all')?.addEventListener('click', () => {
        closeTopMenus();
        clearAllTimelineFilters();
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
        <div class="ev-menu-panel ev-menu-panel--wide" style="${getBox2PositionStyle(true)}">
          <div class="ev-menu-body-stack">
            <div class="ds-surface-group">
              <div class="ds-surface-title">Detalhes do Evento</div>
              <div class="ev-menu-action-row">
                <button type="button" class="ev-menu-item is-active" id="ev-det-go-tl">
                  <span>Escolher evento na Linha do Tempo</span>
                  <span class="ev-menu-badge">&rsaquo;</span>
                </button>
                <button type="button" class="ev-menu-item" id="ev-menu-help-det">
                  <span>Ajuda dos Detalhes</span>
                  <span class="ev-menu-badge">?</span>
                </button>
              </div>
            </div>
          </div>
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
      ? `#${(nav.index + 1).toLocaleString('pt-BR')}/${nav.total.toLocaleString('pt-BR')}`
      : `#${(ev.index + 1).toLocaleString('pt-BR')}/${(Number(ctx.totalEvents) || 0).toLocaleString('pt-BR')}`;

    const periodEventsHtml = (nav.scoped && Array.isArray(nav.list) && nav.list.length > 1)
      ? `
        <div class="ds-surface-group">
          <div class="ds-surface-title">Eventos em ${escapeHtml(nav.eraMeta ? nav.eraMeta.shortLabel : 'Filtro')} (${nav.list.length.toLocaleString('pt-BR')})</div>
          <div class="ev-menu-period-list" id="ev-menu-period-list">
            ${nav.list.slice(0, 60).map((item) => {
              const isAct = Number(item.id) === Number(ev.id);
              return `
                <button type="button" class="ev-menu-item${isAct ? ' is-active' : ''}" data-ev-det-pick="${item.id}" style="min-height:36px;padding:6px 12px;font-size:12.8px;">
                  <span class="ev-menu-item-text">${escapeHtml(item.title)}</span>
                  <span class="ev-menu-badge">${escapeHtml(item.yearLabel || '—')}</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>
      `
      : '';

    const sections = [];
    if (ev.ranges && ev.ranges.length) sections.push({ id: 'ranges', label: 'Passagens Bíblicas', count: `${(Number(ev.verseCount) || 0).toLocaleString('pt-BR')} vers.` });
    if (ev.participants && ev.participants.length) sections.push({ id: 'participants', label: 'Pessoas Envolvidas', count: ev.participants.length.toLocaleString('pt-BR') });
    if (ev.locations && ev.locations.length) sections.push({ id: 'locations', label: 'Locais do Evento', count: ev.locations.length.toLocaleString('pt-BR') });
    if (ctx.predecessors && ctx.predecessors.length) sections.push({ id: 'predecessors', label: 'Antes deste evento', count: ctx.predecessors.length.toLocaleString('pt-BR') });
    if (ctx.successors && ctx.successors.length) sections.push({ id: 'successors', label: 'Depois deste evento', count: ctx.successors.length.toLocaleString('pt-BR') });
    if (ctx.contemporaries && ctx.contemporaries.length) sections.push({ id: 'contemporaries', label: 'Na mesma época', count: ctx.contemporaries.length.toLocaleString('pt-BR') });

    menuHostEl.innerHTML = `
      <div class="ev-menu-backdrop" id="ev-menu-bg"></div>
      <div class="ev-menu-panel ev-menu-panel--wide" style="${getBox2PositionStyle(true)}">
        <div class="ev-menu-body-stack">
          <div class="ds-surface-group">
            <div class="ds-surface-title">${escapeHtml(scopeTitle)}</div>
            <div class="ds-grid-2">
              <button type="button" class="ev-menu-nav-btn" id="ev-det-prev" ${prevEv ? '' : 'disabled'}>
                <span class="ev-menu-nav-dir">&larr; Anterior</span>
                <span class="ev-menu-nav-sub">${escapeHtml(prevEv ? (prevEv.yearLabel || prevEv.title) : 'Início')}</span>
              </button>
              <button type="button" class="ev-menu-nav-btn ev-menu-nav-btn--next" id="ev-det-next" ${nextEv ? '' : 'disabled'}>
                <span class="ev-menu-nav-dir">Próximo &rarr;</span>
                <span class="ev-menu-nav-sub">${escapeHtml(nextEv ? (nextEv.yearLabel || nextEv.title) : 'Fim')}</span>
              </button>
            </div>
            <div class="ev-menu-action-row">
              <button type="button" class="ev-menu-item" id="ev-det-locate">
                <span>Ver na Linha do Tempo</span>
                <span class="ev-menu-badge">${escapeHtml(posBadge)}</span>
              </button>
              ${state.history.length > 0 ? `
                <button type="button" class="ev-menu-item" id="ev-det-back-hist">
                  <span>Voltar ao evento anterior visto</span>
                  <span class="ev-menu-badge">${state.history.length.toLocaleString('pt-BR')}</span>
                </button>
              ` : ''}
            </div>
          </div>

          ${sections.length ? `
            <div class="ds-surface-group">
              <div class="ds-surface-title">Ir para Seção</div>
              <div class="ds-sort-grid">
                ${sections.map((s) => `
                  <button type="button" class="ds-sort-btn" data-ev-scroll-sec="${s.id}">
                    <span class="ev-menu-item-text">${escapeHtml(s.label)}</span>
                    <span class="ds-count-pill">${escapeHtml(s.count)}</span>
                  </button>
                `).join('')}
              </div>
            </div>
          ` : ''}

          ${periodEventsHtml}

          <div class="ds-surface-group">
            <div class="ds-surface-title">Informações</div>
            <div class="ev-menu-action-row">
              <button type="button" class="ev-menu-item" id="ev-menu-help-det">
                <span>Ajuda dos Detalhes</span>
                <span class="ev-menu-badge">?</span>
              </button>
            </div>
          </div>
        </div>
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
      if (destroyed) return;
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
        ? 'Filtrar por era bíblica, buscar ou ordenar eventos'
        : 'Opções, período selecionado e navegação dos Detalhes',
      secondaryActive: state.activeTopMenu === 'secondary',
      secondaryHasDot: isTimeline
        ? hasAnyTimelineFilter()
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
    destroyed = true;
    timelineReqSeq += 1;
    sentinelTracker.clearAll();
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
          <span class="ev-section-label">${escapeHtml(title)} (${list.length.toLocaleString('pt-BR')})</span>
        </div>
        <div class="ev-rel-list">
          ${list.map((item) => `
            <button type="button" class="ev-rel-row" data-ev-jump-id="${item.id}" style="--ev-era-color:${escapeHtml(item.eraColor || '#b86a27')};">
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
    const maxRanges = state.rangesLimit;
    const shownRanges = ev.ranges.slice(0, maxRanges);
    const remainingRanges = Math.max(0, ev.ranges.length - shownRanges.length);
    const firstRange = ev.ranges && ev.ranges.length ? ev.ranges[0] : null;

    const periodBannerHtml = eraMeta
      ? `
        <div class="ev-period-banner">
          <div class="ev-period-banner-left">
            <strong>Período: ${escapeHtml(eraMeta.label)}</strong>
            ${eraMeta.rangeLabel ? `<span class="ev-period-banner-range">(${escapeHtml(eraMeta.rangeLabel)})</span>` : ''}
          </div>
          <span class="ev-period-banner-pos">${nav.scoped ? `Evento ${(nav.index + 1).toLocaleString('pt-BR')} de ${nav.total.toLocaleString('pt-BR')} no período` : `${(Number(eraMeta.count) || 0).toLocaleString('pt-BR')} eventos no período`}</span>
        </div>
      `
      : '';

    const rangesHtml = shownRanges.length
      ? `
        <section class="ev-section-card" data-ev-sec="ranges">
          <div class="ev-section-head">
            <span class="ev-section-label">Passagens Bíblicas (${(Number(ev.verseCount) || 0).toLocaleString('pt-BR')} vers.)</span>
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
            ${remainingRanges > 0 ? buildAutoLoadSentinelHtml({ id: 'ev-more-ranges', text: `Carregando mais passagens (${remainingRanges.toLocaleString('pt-BR')} restantes)…` }) : ''}
          </div>
        </section>
      `
      : '';

    const participantsHtml = ev.participants.length
      ? `
        <section class="ev-section-card" data-ev-sec="participants">
          <div class="ev-section-head">
            <span class="ev-section-label">Pessoas Envolvidas (${ev.participants.length.toLocaleString('pt-BR')})</span>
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
            <span class="ev-section-label">Locais do Evento (${ev.locations.length.toLocaleString('pt-BR')})</span>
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
    const detailBarsResult = renderEventDetailBarsHtml(ctx, {
      zoom: state.chartZoom,
      collapsed: state.chartCollapsed
    });
    const detailBarsHtml = (detailBarsResult && detailBarsResult.html) || '';
    const detailWindow = (detailBarsResult && detailBarsResult.windowBounds) || null;

    const macroStripHtml = buildMacroStripHtml({
      highlightYear: ev.startYear,
      highlightEra: state.selectedEra !== 'all' ? state.selectedEra : ev.era,
      customWindowBounds: detailWindow
    });

    const quickBarHtml = `
      <div class="ev-detail-quick-bar">
        <div class="ev-detail-quick-group">
          <button type="button" class="ev-detail-quick-btn" ${prevEv ? `data-ev-jump-id="${prevEv.id}" title="${escapeHtml(prevEv.title)}"` : 'disabled'}>&larr; Anterior</button>
          <button type="button" class="ev-detail-quick-btn" ${nextEv ? `data-ev-jump-id="${nextEv.id}" title="${escapeHtml(nextEv.title)}"` : 'disabled'}>Próximo &rarr;</button>
          <button type="button" class="ev-detail-quick-btn" id="ev-det-quick-locate">Linha do Tempo</button>
        </div>
        ${firstRange ? `
          <div class="ev-detail-quick-group">
            <button
              type="button"
              class="ev-detail-quick-btn ev-detail-quick-btn--primary"
              data-ev-nav-book="${firstRange.book}"
              data-ev-nav-chap="${firstRange.startChapter}"
              data-ev-nav-verse="${firstRange.startVerse}"
            >Abrir ${escapeHtml(firstRange.label)}</button>
          </div>
        ` : ''}
      </div>
    `;

    bodyEl.innerHTML = `
      <div class="ev-detail-layout">
        <div class="ev-detail-locked-top">
          <div class="ev-detail-locked-inner">
            ${periodBannerHtml}
            <div class="ev-hero-badges">
              <span class="ev-badge" style="border-left:3px solid ${escapeHtml(ev.eraColor || '#b86a27')};">
                ${escapeHtml(ev.eraLabel)}
              </span>
              ${ev.yearLabel ? `<span class="ev-badge ev-badge--year">${escapeHtml(ev.yearLabel)}</span>` : ''}
              ${ev.duration ? `<span class="ev-badge">Duração: ${escapeHtml(ev.duration)}</span>` : ''}
              ${ev.verseCount > 0 ? `<span class="ev-badge">${ev.verseCount.toLocaleString('pt-BR')} vers.</span>` : ''}
            </div>

            <div class="ev-hero-title-row">
              <h2 class="ev-hero-title">${escapeHtml(ev.title)}</h2>
            </div>

            ${quickBarHtml}
            ${macroStripHtml}
            ${detailBarsHtml}
          </div>
        </div>

        <div class="ev-detail-scroll">
          <div class="ev-detail-inner">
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

    if (!state.chartCollapsed && detailBarsResult && Number.isFinite(detailBarsResult.guidePct)) {
      centerChartHorizontal(bodyEl.querySelector('.ev-detail-locked-top'), detailBarsResult.guidePct);
    }

    const detScroll = bodyEl.querySelector('.ev-detail-scroll');
    if (detScroll) {
      if (pendingRestoreScroll > 0) {
        const y = pendingRestoreScroll;
        pendingRestoreScroll = 0;
        window.requestAnimationFrame(() => { if (!destroyed) detScroll.scrollTop = y; });
      }
      detScroll.addEventListener('scroll', () => {
        persistTimelineState({ scrollTop: Math.round(detScroll.scrollTop) });
      }, { passive: true });
    }

    bodyEl.querySelector('#ev-det-quick-locate')?.addEventListener('click', () => {
      jumpToActiveEventInTimeline();
    });

    bodyEl.querySelectorAll('[data-ev-chart-act]').forEach((btn) => {
      btn.addEventListener('click', (clickEv) => {
        clickEv.stopPropagation();
        handleChartAction(btn.getAttribute('data-ev-chart-act') || '');
      });
    });

    bindAutoLoadSentinel(bodyEl, '#ev-more-ranges', () => {
      const detScrollEl = bodyEl.querySelector('.ev-detail-scroll');
      if (detScrollEl) pendingRestoreScroll = Math.round(detScrollEl.scrollTop);
      state.rangesLimit += 60;
      renderDetailView();
    }, { root: detScroll || undefined });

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
      customWindowBounds: state.timelineMacroWindow,
      showEraButtons: true,
      activeEraFilter: state.selectedEra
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
      const clearBtnHtml = hasAnyTimelineFilter()
        ? '<div style="margin-top:10px;"><button type="button" class="ev-mini-btn" id="ev-empty-clear-filters">Limpar filtros</button></div>'
        : '';
      listBox.innerHTML = state.searchQuery.trim()
        ? `<div class="ev-empty-card"><p>Nenhum evento encontrado para "<strong>${escapeHtml(state.searchQuery.trim())}</strong>".</p>${clearBtnHtml}</div>`
        : `<div class="ev-empty-card"><p>Nenhum evento disponível para este filtro.</p>${clearBtnHtml}</div>`;
      return;
    }

    const barsResult = renderTimelineEventsBarsHtml(items, {
      activeEventId: state.activeEventId,
      zoom: state.chartZoom,
      collapsed: state.chartCollapsed
    });
    const barsHtml = (barsResult && barsResult.html) || '';
    state.timelineMacroWindow = (barsResult && barsResult.windowBounds) || null;
    updateTimelineMacroHost();

    if (barsHost) {
      barsHost.innerHTML = barsHtml;
      if (!state.chartCollapsed && barsResult && Number.isFinite(barsResult.guidePct)) {
        centerChartHorizontal(barsHost, barsResult.guidePct);
      }
      const barsScroll = barsHost.querySelector('#ev-timeline-bars-scroll');
      if (barsScroll && !state.chartCollapsed) {
        const activeBar = barsScroll.querySelector('[data-ev-bar-active="1"]');
        if (activeBar && (scrollToActive || !scrollToTop)) {
          window.requestAnimationFrame(() => {
            if (!destroyed) centerElementInContainer(barsScroll, activeBar);
          });
        } else {
          barsScroll.scrollTop = 0;
        }
      }
    }

    // Lote A13b: lista paginada com rolagem infinita — montar até
    // 1.000 botões de uma vez travava a abertura; o restante entra
    // conforme rola (sentinela), sem botão "Mostrar mais". Se o
    // evento ativo está além da página, a página cresce até ele.
    if (scrollToActive && state.activeEventId > 0) {
      const activeIdx = items.findIndex(
        (it) => Number(it.id) === Number(state.activeEventId));
      if (activeIdx >= state.timelineVisible) {
        state.timelineVisible = activeIdx + 40;
      }
    }
    const visibleItems = items.slice(0, state.timelineVisible);
    const remainingItems = items.length - visibleItems.length;

    const erasById = new Map(getAllBiblicalEras().map((e) => [e.id, e]));
    const htmlParts = [];
    let lastEra = '';

    for (const item of visibleItems) {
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
      if (item.verseCount > 0) metaBits.push(`${item.verseCount.toLocaleString('pt-BR')} vers.`);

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

    if (remainingItems > 0) {
      htmlParts.push(buildAutoLoadSentinelHtml({
        id: 'ev-more-events',
        text: `Carregando mais eventos (${remainingItems.toLocaleString('pt-BR')} restantes)…`
      }));
    } else {
      htmlParts.push(
        '<div class="ev-source-foot">Fonte: Theographic Bible Metadata (CC BY-SA 4.0) • Cronologia tradicional</div>'
      );
    }

    const prevListScroll = listBox.scrollTop;
    listBox.innerHTML = htmlParts.join('');
    if (remainingItems > 0) {
      sentinelTracker.track(bindAutoLoadSentinel(listBox, '#ev-more-events', () => {
        if (destroyed) return;
        state.timelineVisible += 80;
        renderTimelineListItems({ scrollToActive: false, scrollToTop: false });
      }));
    }

    if (pendingRestoreScroll > 0) {
      const y = pendingRestoreScroll;
      pendingRestoreScroll = 0;
      window.requestAnimationFrame(() => {
        if (!destroyed) listBox.scrollTop = y;
      });
    } else if (scrollToActive && state.activeEventId > 0) {
      const actEl = listBox.querySelector(`.ev-rail-item[data-ev-open-id="${state.activeEventId}"]`);
      if (actEl) {
        window.requestAnimationFrame(() => {
          if (!destroyed) centerElementInContainer(listBox, actEl);
        });
      } else if (scrollToTop) {
        listBox.scrollTop = 0;
      }
    } else if (scrollToTop) {
      listBox.scrollTop = 0;
    } else if (prevListScroll > 0) {
      // Paginação/redesenho sem salto: preserva onde o Fabio estava.
      listBox.scrollTop = prevListScroll;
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
                Todas (${totalAll.toLocaleString('pt-BR')})
              </button>
              ${eras.map((e) => `
                <button type="button" class="ev-era-chip${state.selectedEra === e.id ? ' is-active' : ''}" data-ev-era="${escapeHtml(e.id)}">
                  <span>${escapeHtml(e.shortLabel)} (${(Number(e.count) || 0).toLocaleString('pt-BR')})</span>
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

      bodyEl.querySelector('#ev-timeline-macro-host')?.addEventListener('click', (ev) => {
        const eraBtn = ev.target.closest('[data-ev-macro-era]');
        if (!eraBtn) return;
        const nextEra = eraBtn.getAttribute('data-ev-macro-era') || 'all';
        if (state.selectedEra === nextEra) return;
        applyEraFilter(nextEra);
      });

      const searchInput = bodyEl.querySelector('#ev-search-input');
      searchInput?.addEventListener('input', () => {
        state.searchQuery = searchInput.value || '';
        persistTimelineState({ scrollTop: 0 });
        syncUnifiedTopbar();
        if (searchDebounce) window.clearTimeout(searchDebounce);
        searchDebounce = window.setTimeout(() => {
          if (!destroyed) refreshTimelineData({ scrollToTop: true });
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
        const chartBtn = ev.target.closest('[data-ev-chart-act]');
        if (chartBtn) {
          ev.stopPropagation();
          handleChartAction(chartBtn.getAttribute('data-ev-chart-act') || '');
          return;
        }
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
        if (ev.target.closest('#ev-empty-clear-filters')) {
          clearAllTimelineFilters();
          return;
        }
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
          <h3>Módulo de Eventos não instalado</h3>
          <p>Falta o módulo de Eventos no tablet. Baixe o arquivo EventosTheographic.ebapp na conversa, mova o arquivo para EstudoBiblico/Download e abra o aplicativo: ele procura só nessa pasta, organiza para EstudoBiblico/Modulos/Aplicacoes/ e registra sozinho. Depois volte a esta tela.</p>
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
      state.rangesLimit = 18;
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

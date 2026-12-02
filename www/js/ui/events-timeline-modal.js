import { formatReference } from '../core/canon.js';
import { appLogger } from '../core/logger.js';
import {
  getWorkspaceState,
  patchWorkspaceState
} from '../core/workspace-state.js';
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

export function ensureEventsStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('events-timeline-stylesheet')) return;
  const link = document.createElement('link');
  link.id = 'events-timeline-stylesheet';
  link.rel = 'stylesheet';
  link.href = 'css/events-timeline.css';
  document.head.appendChild(link);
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
    timelineBuilt: false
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
      <header class="ev-header">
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
          <button type="button" class="ev-mode-btn${state.viewMode === 'detail' ? ' is-active' : ''}" data-ev-mode="detail" title="Toque novamente quando ativo para ver a explicação">Detalhes</button>
          <button type="button" class="ev-mode-btn${state.viewMode === 'timeline' ? ' is-active' : ''}" data-ev-mode="timeline" title="Toque novamente quando ativo para ver a explicação">Linha do Tempo</button>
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
  `;

  document.body.appendChild(overlay);
  activeOverlay = overlay;

  const titleEl = overlay.querySelector('#ev-header-title');
  const subEl = overlay.querySelector('#ev-header-sub');
  const verseBarEl = overlay.querySelector('#ev-verse-bar');
  const bodyEl = overlay.querySelector('#ev-body');
  const backFabEl = overlay.querySelector('#ev-back-fab');

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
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

  let searchDebounce = null;

  activeCleanup = () => {
    const activeScroll = bodyEl && (bodyEl.querySelector('#ev-timeline-scroll') || bodyEl.querySelector('.ev-detail-scroll'));
    persistTimelineState({
      scrollTop: activeScroll ? Math.round(activeScroll.scrollTop) : 0
    });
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
      state.viewMode = 'detail';
      persistTimelineState();
      syncModeButtons();
      updateHeader();
      renderCurrentView();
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
      state.viewMode = nextMode;
      persistTimelineState({ scrollTop: 0 });
      syncModeButtons();
      updateHeader();
      renderCurrentView({ scrollToActive: nextMode === 'timeline' });
    });
  });

  function syncModeButtons() {
    overlay.querySelectorAll('[data-ev-mode]').forEach((btn) => {
      const mode = btn.getAttribute('data-ev-mode');
      btn.classList.toggle('is-active', mode === state.viewMode);
      if (mode === 'detail' && !state.activeEventId) {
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
  }

  function buildRelatedEventsHtml(title, list) {
    if (!Array.isArray(list) || !list.length) return '';
    return `
      <section class="ev-section-card">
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
    if (!ctx || !ctx.event) {
      bodyEl.innerHTML = `
        <div class="ev-empty-card">
          <h3>Selecione um evento na Linha do Tempo</h3>
          <p>Explore os eventos bíblicos em ordem cronológica ou pesquise por personagem, lugar ou passagem.</p>
          <div style="margin-top:12px;">
            <button type="button" class="primary-btn" id="ev-go-timeline">Abrir Linha do Tempo</button>
          </div>
        </div>
      `;
      bodyEl.querySelector('#ev-go-timeline')?.addEventListener('click', () => {
        state.viewMode = 'timeline';
        persistTimelineState();
        syncModeButtons();
        updateHeader();
        renderCurrentView({ scrollToActive: true });
      });
      return;
    }

    const ev = ctx.event;
    const maxRanges = state.showAllRanges ? ev.ranges.length : 18;
    const shownRanges = ev.ranges.slice(0, maxRanges);
    const remainingRanges = Math.max(0, ev.ranges.length - shownRanges.length);

    const rangesHtml = shownRanges.length
      ? `
        <section class="ev-section-card">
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
        <section class="ev-section-card">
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
        <section class="ev-section-card">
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

    const prevEv = ctx.prevInTimeline;
    const nextEv = ctx.nextInTimeline;
    const detailBarsResult = renderEventDetailBarsHtml(ctx);
    const detailBarsHtml = (detailBarsResult && detailBarsResult.html) || '';
    const detailWindow = (detailBarsResult && detailBarsResult.windowBounds) || null;

    const macroStripHtml = buildMacroStripHtml({
      highlightYear: ev.startYear,
      highlightEra: ev.era,
      customWindowBounds: detailWindow
    });

    bodyEl.innerHTML = `
      <div class="ev-detail-layout">
        <div class="ev-detail-locked-top">
          <div class="ev-detail-locked-inner">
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
            <section class="ev-hero-card" style="--ev-era-color:${escapeHtml(ev.eraColor || '#b86a27')};">
              <div class="ev-step-nav">
                <button type="button" class="ev-step-btn" id="ev-btn-prev-tl" ${prevEv ? `data-ev-jump-id="${prevEv.id}"` : 'disabled'}>
                  <span class="ev-step-dir">&larr; Anterior</span>
                  <span class="ev-step-name">${escapeHtml(prevEv ? `${prevEv.yearLabel ? `${prevEv.yearLabel} • ` : ''}${prevEv.title}` : 'Início da linha do tempo')}</span>
                </button>
                <button type="button" class="ev-step-btn ev-step-btn--next" id="ev-btn-next-tl" ${nextEv ? `data-ev-jump-id="${nextEv.id}"` : 'disabled'}>
                  <span class="ev-step-dir">Próximo &rarr;</span>
                  <span class="ev-step-name">${escapeHtml(nextEv ? `${nextEv.yearLabel ? `${nextEv.yearLabel} • ` : ''}${nextEv.title}` : 'Fim da linha do tempo')}</span>
                </button>
              </div>
              <div style="display:flex;justify-content:flex-end;">
                <button type="button" class="ev-mini-btn" id="ev-locate-on-timeline">Ver na Linha do Tempo (#${ev.index + 1}/${ctx.totalEvents})</button>
              </div>
            </section>

            ${rangesHtml}
            ${participantsHtml}
            ${locationsHtml}
            ${buildRelatedEventsHtml('Antes deste evento', ctx.predecessors)}
            ${buildRelatedEventsHtml('Depois deste evento', ctx.successors)}
            ${buildRelatedEventsHtml('Na mesma época', ctx.contemporaries)}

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
      state.selectedEra = 'all';
      state.searchQuery = '';
      state.viewMode = 'timeline';
      persistTimelineState({ scrollTop: 0 });
      syncModeButtons();
      updateHeader();
      renderCurrentView({ scrollToActive: true });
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
          closeEventsTimelineModal();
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
    state.timelineItems = await listEvents({
      era: state.selectedEra,
      query: state.searchQuery,
      limit: 1000
    });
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
            <div class="ev-search-row">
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
            <div class="ev-era-strip" id="ev-era-strip">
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
        if (searchDebounce) window.clearTimeout(searchDebounce);
        searchDebounce = window.setTimeout(() => {
          refreshTimelineData({ scrollToTop: true });
        }, 160);
      });

      bodyEl.querySelector('#ev-btn-jump-active')?.addEventListener('click', () => {
        state.selectedEra = 'all';
        state.searchQuery = '';
        if (searchInput) searchInput.value = '';
        persistTimelineState({ scrollTop: 0 });
        bodyEl.querySelectorAll('[data-ev-era]').forEach((c) => {
          c.classList.toggle('is-active', c.getAttribute('data-ev-era') === 'all');
        });
        refreshTimelineData({ scrollToActive: true, scrollToTop: false });
      });

      bodyEl.querySelector('#ev-era-strip')?.addEventListener('click', (ev) => {
        const chip = ev.target.closest('[data-ev-era]');
        if (!chip) return;
        const nextEra = chip.getAttribute('data-ev-era') || 'all';
        if (state.selectedEra === nextEra) return;
        state.selectedEra = nextEra;
        persistTimelineState({ scrollTop: 0 });
        bodyEl.querySelectorAll('[data-ev-era]').forEach((c) => {
          c.classList.toggle('is-active', c.getAttribute('data-ev-era') === nextEra);
        });
        refreshTimelineData({ scrollToTop: true });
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

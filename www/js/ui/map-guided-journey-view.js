/**
 * Viagens e Rotas Guiadas — seletor das 42 viagens por época com
 * busca sem acento e cartão passo a passo da etapa (Fase 3,
 * F3-11/F3-12, 19/12/2026). Abre na gaveta dos Mapas (folha inferior
 * no retrato, painel lateral na paisagem — CSS em maps.css), desenha
 * a rota pela camada Leaflet, Anterior/Próxima, Ver toda a rota,
 * Abrir na Bíblia sem popup (regra do painel) e atalho de relevo em
 * Viagem e Alcance para o par da etapa. Selos honestos: Fato/
 * Inferência da viagem, Modelo nas distâncias e dias.
 */
import { JOURNEY_ERAS, guidedJourneyEra } from '../domain/biblical-journeys-catalog.js';
import {
  formatJourneyDays,
  formatJourneyKm,
  guidedJourneySummaries,
  linkedExistingJourney,
  loadGuidedJourney
} from '../formats/guided-journeys-service.js';
import { ensureEvidenceUiStyles } from './evidence-ui.js';
import { createGuidedJourneyLayer } from './map-guided-journey-layer.js';
import { attachGripDrag } from './sheet-grip-drag.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const KIND_LABEL = { terrestre: 'Terrestre', maritima: 'Marítima', mista: 'Terrestre e marítima' };

export function renderGuidedJourneysView(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const state = {
    eraId: 'todas',
    query: '',
    journey: null,
    stopIndex: 0,
    placesReady: false,
    placesError: '',
    loading: false,
    collapsed: false
  };
  let destroyed = false;

  const layer = createGuidedJourneyLayer({
    getLeafletMap: () => opts.host?.leafletMap || null,
    getGoogleEngine: () => opts.host?.googleEngine || null,
    isGoogleActive: () => Boolean(opts.host?.googleActive),
    onStopClick: (index) => goToStop(index, { focus: false })
  });

  function toast(message) {
    if (typeof opts.onToast === 'function') opts.onToast(message);
  }

  function selectorHtml() {
    const summaries = guidedJourneySummaries({ eraId: state.eraId, query: state.query });
    const eraChips = [
      `<button type="button" class="gj-chip${state.eraId === 'todas' ? ' is-active' : ''}" data-gj-era="todas">Todas (42)</button>`,
      ...JOURNEY_ERAS.map((era) => {
        const count = guidedJourneySummaries({ eraId: era.id }).length;
        return `<button type="button" class="gj-chip${state.eraId === era.id ? ' is-active' : ''}" data-gj-era="${era.id}">${escapeHtml(era.label)} (${count})</button>`;
      })
    ].join('');
    const cards = summaries.map((item) => `
      <article class="gj-card" style="--gj-color:${escapeHtml(item.color)};">
        <div class="gj-card-head">
          <strong>${escapeHtml(item.title)}</strong>
          
        </div>
        <p class="gj-card-summary">${escapeHtml(item.summary)}</p>
        <p class="gj-card-meta">${escapeHtml(guidedJourneyEra(item.eraId)?.label || '')} · ${escapeHtml(item.refs)} · ${escapeHtml(item.people)}</p>
        <p class="gj-card-meta">${item.stopCount} paradas · ${escapeHtml(item.firstStop)} → ${escapeHtml(item.lastStop)} · ${formatJourneyKm(item.totalKm)} · ${formatJourneyDays(item.totalDays)} <span class="gj-model">(estimativa)</span></p>
        <button type="button" class="gj-start" data-gj-start="${escapeHtml(item.id)}">Iniciar passo a passo</button>
      </article>`).join('');
    return `
      <div class="gj-head">
        <div>
          <strong>Viagens Guiadas</strong>
          <span class="gj-sub">42 viagens e rotas em 8 épocas, parada a parada no mapa.</span>
        </div>
      </div>
      <input type="search" class="gj-search" data-gj-search placeholder="Buscar viagem, pessoa ou lugar (sem acento)" value="${escapeHtml(state.query)}" autocomplete="off">
      <div class="gj-chips">${eraChips}</div>
      <div class="gj-list">
        ${cards || '<p class="gj-empty">Nenhuma viagem encontrada para essa busca.</p>'}
        <p class="gj-end">Fim da lista · ${summaries.length} ${summaries.length === 1 ? 'viagem' : 'viagens'}</p>
      </div>`;
  }

  function stepHtml() {
    const journey = state.journey;
    const stop = journey.stops[state.stopIndex];
    const prev = state.stopIndex > 0 ? journey.stops[state.stopIndex - 1] : null;
    const linked = linkedExistingJourney(journey.id);
    const googleNote = opts.host?.googleActive
      ? '<p class="gj-note">Motor Google ativo: a câmera centraliza na etapa, mas o desenho da rota histórica fica na camada Leaflet. Troque a camada base para OpenStreetMap/Esri para ver a linha e os pinos numerados.</p>'
      : '';
    const placesNote = state.placesReady
      ? ''
      : `<p class="gj-note">Base de lugares (GeografiaBiblica.ebapp) não instalada: coordenadas aproximadas de atlas. ${escapeHtml(state.placesError || '')}</p>`;
    return `
      <div class="gj-head">
        <button type="button" class="gj-back" data-gj-back>‹ Viagens</button>
        <div class="gj-head-title">
          <strong>${escapeHtml(journey.title)}</strong>
          <span class="gj-sub">${escapeHtml(guidedJourneyEra(journey.eraId)?.label || '')} · ${escapeHtml(journey.refs)} · ${KIND_LABEL[journey.kind] || ''}</span>
        </div>
        
      </div>
      ${googleNote}${placesNote}
      <div class="gj-progress" aria-hidden="true"><span style="width:${Math.round(((state.stopIndex + 1) / journey.stops.length) * 100)}%;background:${escapeHtml(journey.color)};"></span></div>
      <article class="gj-step">
        <p class="gj-step-count">Etapa ${state.stopIndex + 1} de ${journey.stops.length}</p>
        <h3>${stop.index + 1}. ${escapeHtml(stop.name)}${stop.debated ? ' <span class="gj-debated">sítio debatido</span>' : ''}</h3>
        <p class="gj-event">${escapeHtml(stop.event)}</p>
        <dl class="gj-facts">
          <div><dt>Referência</dt><dd><button type="button" class="gj-ref" data-gj-ref>${escapeHtml(stop.refLabel)}</button></dd></div>
          <div><dt>Via de chegada</dt><dd>${stop.mode === 'maritima' ? 'Marítima' : 'Terrestre'}</dd></div>
          ${prev ? `<div><dt>Distância da etapa anterior</dt><dd>${formatJourneyKm(stop.legKm)} · ${formatJourneyDays(stop.legDays)} (estimativa)</dd></div>` : ''}
          <div><dt>Acumulado</dt><dd>${formatJourneyKm(stop.accumulatedKm)} de ${formatJourneyKm(journey.totalKm)} · ${formatJourneyDays(stop.accumulatedDays)} de ${formatJourneyDays(journey.totalDays)} (estimativa)</dd></div>
          <div><dt>Coordenada</dt><dd>${stop.lat.toFixed(4)}, ${stop.lng.toFixed(4)} (${stop.coordSource === 'base' ? 'base de lugares instalada' : 'aproximação de atlas'})</dd></div>
        </dl>
        <div class="gj-actions">
          <button type="button" data-gj-prev ${state.stopIndex === 0 ? 'disabled' : ''}>‹ Anterior</button>
          <button type="button" data-gj-next ${state.stopIndex >= journey.stops.length - 1 ? 'disabled' : ''}>Próxima ›</button>
          <button type="button" data-gj-fit>Ver toda a rota</button>
          <button type="button" data-gj-bible>Abrir na Bíblia</button>
          ${prev ? '<button type="button" data-gj-relief>Ver relevo em Viagem e Alcance</button>' : ''}
          ${linked ? `<span class="gj-linked">Rota correspondente na aba Rotas: ${escapeHtml(linked.name)}</span>` : ''}
        </div>
        <ol class="gj-stops">
          ${journey.stops.map((item) => `
            <li>
              <button type="button" class="gj-stop${item.index === state.stopIndex ? ' is-active' : ''}${item.index < state.stopIndex ? ' is-done' : ''}" data-gj-stop="${item.index}">
                <span class="gj-stop-num">${item.index + 1}</span>
                <span class="gj-stop-name">${escapeHtml(item.name)}</span>
                <span class="gj-stop-ref">${escapeHtml(item.refLabel)}</span>
              </button>
            </li>`).join('')}
        </ol>
        <p class="gj-end">Fim da lista · ${journey.stops.length} paradas</p>
      </article>`;
  }

  function render() {
    if (destroyed) return;
    container.innerHTML = `
      <div class="gj-root${state.collapsed ? ' is-collapsed' : ''}">
        <button type="button" class="gj-handle" data-gj-handle aria-label="${state.collapsed ? 'Expandir Viagens Guiadas' : 'Recolher Viagens Guiadas'}"><span></span></button>
        <div class="gj-body">
          ${state.loading
            ? '<p class="gj-empty">Carregando a viagem e a base de lugares…</p>'
            : (state.journey ? stepHtml() : selectorHtml())}
        </div>
      </div>`;
    bind();
  }

  function drawAndFocus(focus = true) {
    if (!state.journey) return;
    layer.draw(state.journey, state.stopIndex);
    if (focus) layer.focusStop(state.journey, state.stopIndex);
  }

  function goToStop(index, { focus = true } = {}) {
    if (!state.journey) return;
    state.stopIndex = Math.max(0, Math.min(index, state.journey.stops.length - 1));
    render();
    drawAndFocus(focus);
  }

  async function startJourney(journeyId) {
    state.loading = true;
    render();
    try {
      const loaded = await loadGuidedJourney(journeyId);
      if (destroyed) return;
      if (!loaded?.journey) {
        toast('Viagem não encontrada no catálogo.');
        state.loading = false;
        render();
        return;
      }
      state.journey = loaded.journey;
      state.placesReady = loaded.placesReady;
      state.placesError = loaded.placesError;
      state.stopIndex = 0;
      state.loading = false;
      render();
      layer.draw(state.journey, 0);
      layer.fitJourney(state.journey);
    } catch (err) {
      state.loading = false;
      if (!destroyed) {
        toast('Não foi possível abrir a viagem agora.');
        render();
      }
    }
  }

  function openBible() {
    const stop = state.journey?.stops?.[state.stopIndex];
    if (!stop) return;
    if (typeof opts.onNavigateVerse === 'function') {
      opts.onNavigateVerse({ book: stop.book, chapter: stop.chapter, verse: stop.verse });
    }
  }

  function bind() {
    const handleEl = container.querySelector('[data-gj-handle]');
    const rootEl = container.querySelector('.gj-root');
    const setCollapsed = (collapsed) => {
      if (state.collapsed === collapsed) return;
      state.collapsed = collapsed;
      render();
      if (typeof opts.onResize === 'function') opts.onResize();
    };
    // Mesma alça da folha dos três pontos: segurar e puxar para baixo
    // recolhe; puxar para cima expande. Toque simples continua
    // alternando pelo clique abaixo.
    attachGripDrag({
      gripEl: handleEl,
      moveEl: rootEl,
      onDragDown: () => setCollapsed(true),
      onDragUp: () => setCollapsed(false)
    });
    handleEl?.addEventListener('click', () => setCollapsed(!state.collapsed));
    const search = container.querySelector('[data-gj-search]');
    search?.addEventListener('input', () => {
      state.query = search.value;
      const pos = search.selectionStart;
      render();
      const next = container.querySelector('[data-gj-search]');
      if (next) {
        next.focus();
        try { next.setSelectionRange(pos, pos); } catch (err) { /* noop */ }
      }
    });
    container.querySelectorAll('[data-gj-era]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.eraId = btn.getAttribute('data-gj-era') || 'todas';
        render();
      });
    });
    container.querySelectorAll('[data-gj-start]').forEach((btn) => {
      btn.addEventListener('click', () => startJourney(btn.getAttribute('data-gj-start')));
    });
    container.querySelector('[data-gj-back]')?.addEventListener('click', () => {
      state.journey = null;
      layer.clear();
      render();
    });
    container.querySelector('[data-gj-prev]')?.addEventListener('click', () => goToStop(state.stopIndex - 1));
    container.querySelector('[data-gj-next]')?.addEventListener('click', () => goToStop(state.stopIndex + 1));
    container.querySelector('[data-gj-fit]')?.addEventListener('click', () => {
      if (state.journey) layer.fitJourney(state.journey);
    });
    container.querySelector('[data-gj-bible]')?.addEventListener('click', openBible);
    container.querySelector('[data-gj-ref]')?.addEventListener('click', openBible);
    container.querySelector('[data-gj-relief]')?.addEventListener('click', () => {
      const prev = state.journey?.stops?.[state.stopIndex - 1];
      const stop = state.journey?.stops?.[state.stopIndex];
      if (!prev || !stop) return;
      if (typeof opts.onOpenTravelReach === 'function') {
        opts.onOpenTravelReach({ from: prev.name, to: stop.name });
      }
    });
    container.querySelectorAll('[data-gj-stop]').forEach((btn) => {
      btn.addEventListener('click', () => goToStop(Number(btn.getAttribute('data-gj-stop'))));
    });
  }

  render();

  return function cleanupGuidedJourneys() {
    destroyed = true;
    layer.clear();
    container.innerHTML = '';
  };
}

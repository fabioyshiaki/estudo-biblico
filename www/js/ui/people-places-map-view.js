/**
 * Pessoas e Lugares (N24 do Lote 13, Fase 2, 19/12/2026) — onde
 * cada pessoa passou ↔ quem passou por cada lugar.
 *
 * Três caminhos de abertura, mesma tela:
 *  1. Mapas e Atlas → ferramenta "Pessoas e Lugares" (gaveta);
 *  2. Pessoas e Genealogia → "Lugares onde passou" na ficha;
 *  3. Estúdio Visual → aba "Pessoas e Lugares".
 *
 * Mini-mapa: o motor de Mapas (Leaflet/Google) vive dentro do
 * visualizador de Mapas e não é um componente embutível sem duplicar
 * esse monolito; por isso esta tela usa o padrão de mini-mapa SVG já
 * usado pelas outras ferramentas de Mapas (Viagem e Alcance), com
 * pinos numerados, nome permanente em cada pino e linha tracejada na
 * ordem das paradas — sem carregar Leaflet/tiles de CDN novo. O botão
 * "Abrir no Mapa Principal" leva o lugar ao Mapas e Atlas em tela
 * cheia, onde o motor completo (camadas, rota, Street View) atua.
 *
 * Sem popup das quatro áreas: referência abre pela regra do painel
 * (onNavigateVerse); companheiro clicável pula para a jornada dele
 * nesta mesma tela. Versão do texto = escolhida no seletor de
 * comparação (escopo próprio), nunca uma versão fixa.
 */
import {
  buildAutoLoadSentinelHtml, bindAutoLoadSentinel, createSentinelTracker
} from '../core/auto-load-more.js';
import {
  ensurePeoplePlacesLoaded, resolveNotablePeople,
  searchJourneyPeople, searchJourneyPlaces,
  getJourneyForPerson, getPeopleTimelineForPlace,
  getSharedPlacesBetweenPeople
} from '../formats/people-places-service.js';
import { renderUiIcon } from './ui-icons.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  createVerseTextLoader
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';
import { BASE_MAP_LAYERS, getSavedMapUiPrefs } from '../formats/map-service.js';

const PAGE_SIZE = 12;
const CMP_SCOPE = 'pessoas-lugares';
const STYLE_ID = 'pp-people-places-styles';

const ROLE_LABEL = {
  nascimento: 'Nascimento',
  morte: 'Morte',
  evento: 'Evento',
  mencao_versiculo: 'Mencionado no mesmo versículo'
};

function ensureStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = `
    .pp-wrap { overflow-y:auto; max-height:100%; padding:2px; box-sizing:border-box; }
    .pp-map { width:100%; height:auto; display:block; border:1px solid var(--border);
      border-radius:12px; background:var(--bg-surface); }
    .pp-pin { cursor:pointer; }
    .pp-pin text { paint-order:stroke; stroke:var(--bg-app); stroke-width:3px;
      stroke-linejoin:round; fill:var(--text-main); font-weight:700; }
    .pp-stop-card.is-selected { outline:2px solid var(--accent); outline-offset:1px; }
    .pp-results { display:flex; flex-wrap:wrap; gap:6px; }
    .pp-search-row { display:flex; gap:8px; flex-wrap:wrap; align-items:end; }
    .pp-search-row .ev-field { flex:1 1 220px; }
  `;
  document.head.appendChild(st);
}

export function renderPeoplePlacesView(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  ensureStyles();

  const state = {
    mode: opts.initialMode === 'lugar' ? 'lugar' : 'pessoa',
    loading: true,
    error: '',
    status: null,
    notables: [],
    person: {
      id: Number(opts.initialPersonId) || 0,
      query: '',
      results: null,
      journey: null,
      selected: 0,
      visible: PAGE_SIZE,
      onlyFact: false,
      mapFocus: 'rota',
      refsVisible: new Map()
    },
    place: {
      name: String(opts.initialPlaceName || ''),
      query: '',
      results: null,
      timeline: null,
      visible: PAGE_SIZE,
      visibleCo: PAGE_SIZE,
      refsVisible: new Map()
    },
    cross: {
      id: 0, name: '', query: '', results: null,
      shared: null, loading: false
    },
    verseTexts: new Map(),
    comparisonPath: getSelectedComparisonBiblePath(CMP_SCOPE)
  };
  // EE-7b: modo/pessoa/lugar/buscas preservados ao sair e voltar.
  // Abertura direta (initialPersonId/initialPlaceName, vindos de
  // Personagens ou Mapas) SEMPRE tem prioridade sobre o preservado:
  // só restaura se o alvo explícito for o mesmo já preservado.
  const preserved = preservedViewState('vs-pessoas-lugares');
  const explicitPersonId = Number(opts.initialPersonId) || 0;
  const explicitPlaceName = String(opts.initialPlaceName || '');
  const hasExplicitTarget = explicitPersonId > 0 || explicitPlaceName !== '';
  const snap = preserved.snapshot || null;
  const explicitMatchesSnapshot = Boolean(snap) && (
    (explicitPersonId > 0 && snap.person && snap.person.id === explicitPersonId)
    || (explicitPlaceName !== '' && snap.place
      && String(snap.place.name || '').toLowerCase() === explicitPlaceName.toLowerCase())
  );
  const canRestore = Boolean(snap) && (!hasExplicitTarget || explicitMatchesSnapshot);
  if (canRestore) {
    state.mode = snap.mode;
    state.status = snap.status;
    state.notables = snap.notables || [];
    state.person = snap.person;
    state.place = snap.place;
    state.cross = snap.cross;
    state.loading = !(snap.person && snap.person.journey)
      && !(snap.place && snap.place.timeline);
    state.error = '';
  }
  state.comparisonPath = getSelectedComparisonBiblePath(CMP_SCOPE);
  const restoredContent = canRestore && !state.loading;
  function savePreserved() {
    preserved.snapshot = {
      mode: state.mode, status: state.status, notables: state.notables,
      person: state.person, place: state.place, cross: state.cross
    };
  }
  let destroyed = false;
  const sentinels = createSentinelTracker();
  const searchTimers = new Set();
  let searchSeq = 0;

  const navigateVerse = (ref) => {
    if (typeof opts.onNavigateVerse === 'function') {
      opts.onNavigateVerse(ref);
    } else {
      window.dispatchEvent(new CustomEvent('app:open-bible', { detail: ref }));
    }
  };

  const openMainMap = (place) => {
    if (!place) return;
    if (typeof opts.onOpenMainMap === 'function') {
      opts.onOpenMainMap(place);
      return;
    }
    window.dispatchEvent(new CustomEvent('app:open-maps', {
      detail: {
        initialPlace: {
          name: place.placeName || place.name || '',
          originalName: place.originalName || '',
          nameEn: place.originalName || '',
          lat: place.lat, lng: place.lng, lon: place.lng,
          datasetIndex: place.datasetIndex
        }
      }
    }));
  };

  // -------------------------------------------------------------------
  // Carregamento
  // -------------------------------------------------------------------

  async function loadPerson(personId) {
    state.loading = true;
    state.error = '';
    render();
    try {
      const journey = await getJourneyForPerson(personId);
      if (destroyed) return;
      state.person.journey = journey;
      state.person.id = journey.person ? journey.person.id : personId;
      state.person.selected = 0;
      state.person.visible = PAGE_SIZE;
      state.person.mapFocus = 'rota';
      state.status = journey.status;
      if (state.cross.id && state.cross.id !== state.person.id) {
        loadCross(state.cross.id, state.cross.name);
      }
    } catch (err) {
      state.error = err && err.message ? err.message : String(err);
    }
    state.loading = false;
    if (!destroyed) render();
  }

  async function loadPlace(placeOrName) {
    state.loading = true;
    state.error = '';
    render();
    try {
      const timeline = await getPeopleTimelineForPlace(placeOrName);
      if (destroyed) return;
      state.place.timeline = timeline;
      state.place.name = timeline.place ? timeline.place.name : '';
      state.place.visible = PAGE_SIZE;
      state.place.visibleCo = PAGE_SIZE;
      state.status = timeline.status;
    } catch (err) {
      state.error = err && err.message ? err.message : String(err);
    }
    state.loading = false;
    if (!destroyed) render();
  }

  async function loadCross(personId, name) {
    state.cross.id = personId;
    state.cross.name = name || '';
    state.cross.results = null;
    state.cross.query = '';
    if (!personId || !state.person.id) {
      state.cross.shared = null;
      render();
      return;
    }
    state.cross.loading = true;
    render();
    try {
      state.cross.shared = await getSharedPlacesBetweenPeople(
        state.person.id, personId
      );
    } catch (err) {
      state.cross.shared = null;
      state.error = err && err.message ? err.message : String(err);
    }
    state.cross.loading = false;
    if (!destroyed) render();
  }

  async function init() {
    try {
      state.status = await ensurePeoplePlacesLoaded();
      state.notables = await resolveNotablePeople().catch(() => []);
      if (destroyed) return;
      if (state.mode === 'lugar' && state.place.name) {
        await loadPlace(state.place.name);
        return;
      }
      if (state.person.id) {
        await loadPerson(state.person.id);
        return;
      }
      const abraao = state.notables.find((n) => n.label === 'Abraão')
        || state.notables[0];
      if (abraao) {
        await loadPerson(abraao.id);
        return;
      }
      state.loading = false;
      render();
    } catch (err) {
      state.loading = false;
      state.error = err && err.message ? err.message : String(err);
      if (!destroyed) render();
    }
  }

  // -------------------------------------------------------------------
  // Texto do versículo na versão escolhida
  // -------------------------------------------------------------------

  // UX-5: pedidos de texto coalescidos — 1 redesenho por lote.
  const verseLoader = createVerseTextLoader({
    getPath: () => state.comparisonPath,
    onBatchReady: () => { if (!destroyed) render({ preserveScroll: true }); }
  });

  function verseTextFor(ref) {
    if (!ref) return null;
    return verseLoader.textFor(ref.book, ref.chapter, ref.verse);
  }

  function refsHtml(refs, visibleMap, keyPrefix) {
    if (!refs || !refs.length) return '';
    const visible = visibleMap.get(keyPrefix) || 10;
    const shown = refs.slice(0, visible);
    const first = refs[0];
    const text = verseTextFor(first);
    const versionLabel = getComparisonBibleLabel(CMP_SCOPE);
    return `
      <div class="ev-verse">${renderPassagePill(first.book, first.chapter, first.verse)}
        ${text === null
    ? '<span class="ev-muted">carregando o texto…</span>'
    : text
      ? `${esc(text)} <span class="ev-muted">(${esc(versionLabel)})</span>`
      : '<span class="ev-muted">(sem texto nesta versão)</span>'}
      </div>
      <div class="pp-results">
        ${shown.map((r) => renderPassagePill(r.book, r.chapter, r.verse)).join('')}
      </div>
      ${refs.length > visible
    ? buildAutoLoadSentinelHtml({
      attrs: `data-pp-refs-sentinel="${esc(keyPrefix)}"`,
      text: `Carregando mais referências (${visible} de ${refs.length})…`
    })
    : refs.length > 10 ? renderEndOfList(`Fim da lista — ${refs.length} ${refs.length === 1 ? 'referência' : 'referências'}.`) : ''}
    `;
  }

  // -------------------------------------------------------------------
  // Mini-mapa SVG (padrão das ferramentas de Mapas)
  // -------------------------------------------------------------------

  function mapSvgHtml(points, { selectedIdx = -1, focus = 'rota' } = {}) {
    const withCoords = points.filter(
      (p) => p.lat !== null && p.lng !== null
        && Number.isFinite(p.lat) && Number.isFinite(p.lng)
    );
    if (!withCoords.length) {
      return renderStatusBox({
        kind: 'empty', title: 'Mini-mapa indisponível',
        message: 'Nenhuma parada desta lista tem coordenada na base de '
          + 'Geografia. Os cartões abaixo continuam valendo; instale o '
          + 'GeografiaBiblica.ebapp em EstudoBiblico/Download para ver o mapa.'
      });
    }
    // Projeção Web Mercator (a mesma dos tiles): mapa de fundo de
    // verdade atrás da rota, enquadrando a rota inteira (ou a parada
    // selecionada no foco "parada"), sem parada fora da área visível.
    const W = 800;
    const H = withCoords.length === 1 ? 320 : 500;
    const mercX = (lng) => (lng + 180) / 360;
    const mercY = (lat) => {
      const rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
      return 0.5 - Math.log(Math.tan(Math.PI / 4 + rad / 2)) / (2 * Math.PI);
    };
    const projected = withCoords.map((pt) => ({
      ...pt, mx: mercX(pt.lng), my: mercY(pt.lat)
    }));
    let minMx = Math.min(...projected.map((pt) => pt.mx));
    let maxMx = Math.max(...projected.map((pt) => pt.mx));
    let minMy = Math.min(...projected.map((pt) => pt.my));
    let maxMy = Math.max(...projected.map((pt) => pt.my));
    if (focus === 'parada' && selectedIdx >= 0) {
      const sel = projected.find((pt) => pt.idx === selectedIdx) || projected[0];
      const spanX = Math.max(0.004, (maxMx - minMx) / 3);
      const spanY = Math.max(0.003, (maxMy - minMy) / 3);
      minMx = sel.mx - spanX / 2; maxMx = sel.mx + spanX / 2;
      minMy = sel.my - spanY / 2; maxMy = sel.my + spanY / 2;
    }
    // Respiro para pinos e nomes não encostarem na borda.
    const padMx = Math.max(0.0015, (maxMx - minMx) * 0.16);
    const padMy = Math.max(0.0012, (maxMy - minMy) * 0.16);
    minMx -= padMx; maxMx += padMx; minMy -= padMy; maxMy += padMy;
    const scale = Math.min(W / (maxMx - minMx), H / (maxMy - minMy));
    const offX = (W - (maxMx - minMx) * scale) / 2;
    const offY = (H - (maxMy - minMy) * scale) / 2;
    const sx = (mx) => offX + (mx - minMx) * scale;
    const sy = (my) => offY + (my - minMy) * scale;
    // Tiles do mapa base escolhido nos Mapas; Google não tem tile
    // direto (proibido fora da API), então cai para o OpenStreetMap;
    // "Sem mapa base (Offline)" é respeitado e fica só o fundo.
    const savedBase = BASE_MAP_LAYERS.find(
      (l) => l.id === getSavedMapUiPrefs().baseLayerId
    );
    const baseLayer = savedBase && savedBase.url
      ? savedBase
      : (savedBase && savedBase.id === 'offline'
        ? null
        : BASE_MAP_LAYERS.find((l) => l.id === 'osm'));
    let tilesHtml = '';
    let baseLabel = 'sem mapa base (escolha Offline nos Mapas)';
    if (baseLayer) {
      baseLabel = baseLayer.name;
      const maxNative = baseLayer.maxNativeZoom || 18;
      const zoom = Math.max(3, Math.min(maxNative, 12,
        Math.floor(Math.log2(scale / 256))));
      const worldPx = 256 * (2 ** zoom);
      const tileSize = (256 / worldPx) * scale;
      const leftMx = minMx - offX / scale;
      const topMy = minMy - offY / scale;
      const tx0 = Math.floor(leftMx * (2 ** zoom));
      const ty0 = Math.floor(topMy * (2 ** zoom));
      const tx1 = Math.floor((leftMx + W / scale) * (2 ** zoom));
      const ty1 = Math.floor((topMy + H / scale) * (2 ** zoom));
      const tileUrl = (tpl, x, y) => tpl
        .replace('{z}', String(zoom)).replace('{x}', String(x))
        .replace('{y}', String(y));
      const imgs = [];
      for (let ty = ty0; ty <= ty1; ty += 1) {
        for (let tx = tx0; tx <= tx1; tx += 1) {
          const px = sx(tx / (2 ** zoom));
          const py = sy(ty / (2 ** zoom));
          imgs.push(`<image href="${esc(tileUrl(baseLayer.url, tx, ty))}"
            x="${px.toFixed(1)}" y="${py.toFixed(1)}"
            width="${(tileSize + 1).toFixed(1)}" height="${(tileSize + 1).toFixed(1)}"
            preserveAspectRatio="none"></image>`);
          if (baseLayer.overlayUrl) {
            imgs.push(`<image href="${esc(tileUrl(baseLayer.overlayUrl, tx, ty))}"
              x="${px.toFixed(1)}" y="${py.toFixed(1)}"
              width="${(tileSize + 1).toFixed(1)}" height="${(tileSize + 1).toFixed(1)}"
              preserveAspectRatio="none"></image>`);
          }
        }
      }
      tilesHtml = imgs.join('');
    }
    const dense = projected.length > 28;
    const fontSize = dense ? 13 : 16;
    const line = projected.length > 1
      ? `<polyline points="${projected.map(
        (p) => `${sx(p.mx).toFixed(1)},${sy(p.my).toFixed(1)}`
      ).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2.4"
        stroke-dasharray="7 6" stroke-linejoin="round" opacity="0.85"></polyline>`
      : '';
    // Rótulos permanentes sem sobreposição: cada nome tenta posições
    // ao redor do pino e fica na primeira que não colide com os já
    // colocados (aglomerado de Canaã na rota de Abraão).
    const placedLabels = [];
    const labelPos = (cx, cy, r, name, i) => {
      const text = `${name}`;
      const w = Math.min(220, text.length * fontSize * 0.58 + 8);
      const h = fontSize + 4;
      const anchorEnd = cx + r + 4 + w > W - 6;
      const baseX = Math.max(2, Math.min(W - w - 2,
        anchorEnd ? cx - r - 4 - w : cx + r + 4));
      const labelX = anchorEnd ? baseX + w : baseX;
      const offsets = [0, -20, 20, -40, 40, -60, 60, -84, 84, -110, 110];
      const startAbove = i % 2 === 0;
      for (const off of offsets) {
        const y = cy + (startAbove ? -r - 6 : r + fontSize + 3) + off;
        const box = { x: baseX, y: y - h + 4, w, h };
        if (box.y < 2 || box.y + h > H - 2) continue;
        const collides = placedLabels.some((other) => box.x < other.x + other.w
          && box.x + box.w > other.x
          && box.y < other.y + other.h
          && box.y + box.h > other.y);
        if (!collides) {
          placedLabels.push(box);
          return { anchorEnd, labelY: y, labelX };
        }
      }
      const y = Math.max(fontSize + 2, Math.min(H - 4,
        cy + (startAbove ? -r - 6 : r + fontSize + 3)));
      placedLabels.push({ x: baseX, y: y - h + 4, w, h });
      return { anchorEnd, labelY: y, labelX };
    };
    const orderedPins = projected.slice().sort(
      (a, b) => Number(a.idx === selectedIdx) - Number(b.idx === selectedIdx)
    );
    const pins = orderedPins.map((p) => {
      const i = p.idx;
      const cx = sx(p.mx);
      const cy = sy(p.my);
      const selected = p.idx === selectedIdx;
      const r = selected ? 15 : 12;
      const { anchorEnd, labelY, labelX } = labelPos(
        cx, cy, r, `${p.name}${p.uncertain ? ' (incerto)' : ''}`, i
      );
      return `<g class="pp-pin" data-pp-pin="${p.idx}" role="button"
          aria-label="Parada ${p.order}: ${esc(p.name)}">
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}"
          fill="${selected ? 'var(--accent)' : 'var(--bg-app)'}"
          stroke="var(--accent)" stroke-width="2.2"
          ${p.uncertain ? 'stroke-dasharray="4 3"' : ''}></circle>
        <text x="${cx.toFixed(1)}" y="${(cy + 4.5).toFixed(1)}"
          font-size="13" text-anchor="middle"
          fill="${selected ? 'var(--accent-text, #fff)' : 'var(--text-main)'}"
          style="stroke:none;">${p.order}</text>
        <text x="${labelX.toFixed(1)}"
          y="${labelY.toFixed(1)}" font-size="${fontSize}"
          ${anchorEnd ? 'text-anchor="end"' : ''}>${esc(p.name)}${p.uncertain ? ' (incerto)' : ''}</text>
      </g>`;
    }).join('');
    return `<svg class="pp-map" viewBox="0 0 ${W} ${H}" role="img"
      aria-label="Mapa com pinos numerados, nomes permanentes e linha da rota">
      <rect x="0" y="0" width="${W}" height="${H}" fill="#e8e2d0"></rect>
      ${tilesHtml}
      ${line}${pins}
      <text x="${W - 8}" y="${H - 8}" font-size="12" text-anchor="end"
        fill="var(--text-muted)">${esc(baseLabel)}</text>
      <text x="${W - 34}" y="24" font-size="15" fill="var(--text-muted)"
        font-weight="700">N ↑</text>
    </svg>
    <p class="ev-muted" style="margin:6px 0 0;">O fundo é o mapa base escolhido
      nos Mapas; sem rede, ele pode não carregar e os pinos continuam.
      Pinos numerados na ordem das paradas, nome
      permanente em cada pino e linha tracejada ligando a sequência.
      Pino tracejado = sítio de identificação incerta. Para camadas,
      rota e Street View, use “Abrir no Mapa Principal”.</p>`;
  }

  // -------------------------------------------------------------------
  // Modo Por Pessoa
  // -------------------------------------------------------------------

  function filteredStops() {
    const journey = state.person.journey;
    if (!journey) return [];
    return state.person.onlyFact
      ? journey.stops.filter((s) => s.selo === 'Fato')
      : journey.stops;
  }

  function stopCardHtml(stop, idx) {
    const roleLabels = stop.roles.map((r) => ROLE_LABEL[r] || r).join(' · ');
    const companions = stop.coTravelers.slice(0, 16);
    return `<article class="ev-card pp-stop-card${idx === state.person.selected ? ' is-selected' : ''}"
        data-pp-stop-card="${idx}">
      <div class="ev-card-head">
        <span class="ev-title">${stop.order}. ${esc(stop.placeName)}</span>
        <span></span>
      </div>
      <div class="ev-cat">${esc(roleLabels)}${stop.featureTypeLabel ? ` · ${esc(stop.featureTypeLabel)}` : ''}</div>
      ${stop.eventTitles.length
    ? `<div class="ev-verse">${stop.eventTitles.map(esc).join(' · ')}</div>` : ''}
      ${stop.yearLabel
    ? `<div class="ev-kv"><span>Época (base de Eventos/ficha)</span><span>${esc(stop.yearLabel)}</span></div>` : ''}
      ${stop.distanceLabel
    ? `<div class="ev-kv"><span>Distância da parada anterior</span><span>${esc(stop.distanceLabel)}</span></div>` : ''}
      ${stop.confidenceLabel
    ? `<div class="ev-kv"><span>Identificação do sítio</span><span>${esc(stop.confidenceLabel)}${stop.confidencePercent !== null ? ` (${stop.confidencePercent}%)` : ''}${stop.uncertainSite ? ' — incerta' : ''}</span></div>` : ''}
      ${stop.modernName
    ? `<div class="ev-kv"><span>Nome moderno/candidato</span><span>${esc(stop.modernName)}</span></div>` : ''}
      ${stop.lat === null
    ? '<p class="ev-muted" style="margin:0;">Sem coordenada na base — fora do mini-mapa.</p>' : ''}
      ${stop.notes.map((n) => `<p class="ev-note" style="margin:0;">${esc(n)}</p>`).join('')}
      ${companions.length ? `
        <div>
          <div class="ev-cat">Quem estava junto</div>
          <div class="pp-results" style="margin-top:5px;">
            ${companions.map((c) => (c.id
    ? `<button type="button" class="ev-chip" data-pp-person="${c.id}"
        title="Ver onde ${esc(c.name)} passou">${esc(c.name)}</button>`
    : `<span class="ev-chip" aria-disabled="true">${esc(c.name)}</span>`)).join('')}
            ${stop.coTravelers.length > companions.length
    ? `<span class="ev-muted">+${stop.coTravelers.length - companions.length} ${stop.coTravelers.length - companions.length === 1 ? 'pessoa' : 'pessoas'} nos mesmos eventos/versículos</span>` : ''}
          </div>
        </div>` : ''}
      ${refsHtml(stop.refs, state.person.refsVisible, `stop:${stop.order}`)}
      <div class="ev-row">
        <button type="button" class="ev-btn ghost small" data-pp-select-stop="${idx}">
          ${renderUiIcon('maps', { size: 14 })} Ver no mini-mapa</button>
        <button type="button" class="ev-btn ghost small" data-pp-place="${esc(stop.placeName)}">
          Quem passou aqui</button>
        <button type="button" class="ev-btn ghost small" data-pp-main-map="${idx}">
          Abrir no Mapa Principal</button>
      </div>
    </article>`;
  }

  function crossHtml() {
    const cross = state.cross;
    let body = '';
    if (cross.loading) {
      body = renderStatusBox({
        kind: 'loading', title: 'Cruzando as duas jornadas…', message: ''
      });
    } else if (cross.shared) {
      const shared = cross.shared.shared || [];
      body = shared.length
        ? `<div class="ev-grid">${shared.map((item) => `
          <article class="ev-card">
            <div class="ev-card-head">
              <span class="ev-title">${esc(item.placeName)}</span>
              <span></span>
            </div>
            <div class="ev-cat">${item.together
    ? 'Juntos (mesmo evento/versículo)'
    : 'Mesmo lugar, épocas diferentes'}</div>
            ${item.confidenceLabel
    ? `<div class="ev-kv"><span>Identificação do sítio</span><span>${esc(item.confidenceLabel)}${item.uncertainSite ? ' — incerta' : ''}</span></div>` : ''}
            <div class="ev-row">
              <button type="button" class="ev-btn ghost small"
                data-pp-place="${esc(item.placeName)}">Quem passou aqui</button>
            </div>
          </article>`).join('')}</div>
          ${renderEndOfList(`Fim da lista — ${shared.length} ${shared.length === 1 ? 'lugar' : 'lugares'} em comum.`)}`
        : renderStatusBox({
          kind: 'empty', title: 'Nenhum lugar em comum na base',
          message: 'As jornadas registradas das duas pessoas não se '
            + 'cruzam nos módulos instalados. Isso é o que a base mostra, '
            + 'não uma afirmação de que nunca estiveram no mesmo lugar.'
        });
    }
    return renderCollapsibleGroup({
      id: 'pp-cross-group',
      title: 'Cruzar com 2.ª pessoa',
      summary: cross.name
        ? `× ${cross.name}` : 'lugares em comum, juntos ou em épocas diferentes',
      open: Boolean(cross.id),
      bodyHtml: `
        <div class="pp-search-row">
          <label class="ev-field"><span>Segunda pessoa</span>
            <input class="ev-input" type="search" data-pp-cross-query
              value="${esc(cross.query)}" placeholder="Ex.: Barnabé, Silas, Timóteo"
              autocomplete="off">
          </label>
          ${cross.id ? `<button type="button" class="ev-btn ghost small"
            data-pp-cross-clear="1">Limpar cruzamento</button>` : ''}
        </div>
        ${cross.results ? `<div class="pp-results">${cross.results.length
    ? cross.results.map((p) => `<button type="button" class="ev-chip"
        data-pp-cross-person="${p.id}" data-pp-cross-name="${esc(p.name)}">${esc(p.name)}${p.disambiguation ? ` · ${esc(p.disambiguation)}` : ''}</button>`).join('')
    : '<span class="ev-muted">Nenhuma pessoa com esse nome na base.</span>'}</div>` : ''}
        ${body}`
    });
  }

  function personModeHtml() {
    const journey = state.person.journey;
    const parts = [];
    parts.push(`
      <div class="pp-results" role="group" aria-label="Pessoas notáveis">
        ${state.notables.map((n) => `<button type="button"
          class="ev-chip${journey && journey.person && journey.person.id === n.id ? ' is-active' : ''}"
          data-pp-person="${n.id}">${esc(n.label)}</button>`).join('')}
      </div>
      <div class="pp-search-row">
        <label class="ev-field"><span>Buscar pessoa</span>
          <input class="ev-input" type="search" data-pp-person-query
            value="${esc(state.person.query)}"
            placeholder="Qualquer pessoa da base (ex.: Rute, Neemias, Lídia)"
            autocomplete="off">
        </label>
      </div>
      ${state.person.results ? `<div class="pp-results">${state.person.results.length
    ? state.person.results.map((p) => `<button type="button" class="ev-chip"
        data-pp-person="${p.id}">${esc(p.name)}${p.disambiguation ? ` · ${esc(p.disambiguation)}` : ''}${p.lifespanLabel ? ` · ${esc(p.lifespanLabel)}` : ''}</button>`).join('')
    : '<span class="ev-muted">Nenhuma pessoa com esse nome na base de Pessoas.</span>'}${state.person.results && state.person.results.length >= 30 ? '<span class="ev-muted">Mostrando os 30 primeiros — refine a busca.</span>' : ''}</div>` : ''}
    `);

    if (!journey || !journey.person) {
      parts.push(renderStatusBox({
        kind: 'empty', title: 'Escolha uma pessoa',
        message: 'Toque num atalho acima ou busque qualquer pessoa da '
          + 'base para ver onde ela passou, parada por parada.'
      }));
      return parts.join('');
    }

    const stops = filteredStops();
    const factCount = journey.stops.filter((s) => s.selo === 'Fato').length;
    parts.push(`
      <section class="ev-card">
        <div class="ev-card-head">
          <span class="ev-title">${esc(journey.person.name)}${journey.person.disambiguation ? ` · ${esc(journey.person.disambiguation)}` : ''}</span>
          <span></span>
        </div>
        <div class="ev-kv"><span>Paradas registradas</span>
          <span>${stops.length} de ${journey.stops.length} ${journey.stops.length === 1 ? 'lugar' : 'lugares'} (${factCount} ${factCount === 1 ? 'parada registrada' : 'paradas registradas'})</span></div>
        ${journey.person.lifespanLabel
    ? `<div class="ev-kv"><span>Vida registrada</span><span>${esc(journey.person.lifespanLabel)}</span></div>` : ''}
        <div class="ev-kv"><span>Eventos ligados</span><span>${journey.eventsUsed || 0}</span></div>
        <div class="ev-row" role="group" aria-label="Filtro das paradas">
          <button type="button" class="ev-chip${!state.person.onlyFact ? ' is-active' : ''}"
            data-pp-only-fact="0">Todas as paradas</button>
          <button type="button" class="ev-chip${state.person.onlyFact ? ' is-active' : ''}"
            data-pp-only-fact="1">Só paradas registradas</button>
        </div>
        <p class="ev-muted" style="margin:0;">Cada lugar aparece uma vez, na
          primeira passagem registrada; voltas ao mesmo lugar ficam nas
          referências e eventos da parada. Parada só por menção no mesmo
          versículo é só menção: mencionar não prova presença.</p>
      </section>
    `);

    if (!stops.length) {
      parts.push(renderStatusBox({
        kind: 'empty',
        title: state.person.onlyFact
          ? 'Nenhuma parada registrada' : 'Sem lugares registrados',
        message: state.person.onlyFact
          ? 'Nesta jornada só há menções no mesmo versículo, sem parada registrada. '
            + 'Volte para “Todas as paradas” para vê-las.'
          : 'A base não liga esta pessoa a nenhum lugar (sem evento, '
            + 'nascimento/morte ou menção com lugar). Vazio aqui é o que '
            + 'a base mostra — não é erro de carregamento.'
      }));
    } else {
      const selected = Math.min(state.person.selected, stops.length - 1);
      parts.push(`
        <section class="ev-card">
          <div class="ev-card-head">
            <span class="ev-title">Rota de ${esc(journey.person.name)}</span>
            <span class="ev-muted">Parada ${selected + 1} de ${stops.length}: ${esc(stops[selected].placeName)}</span>
          </div>
          ${mapSvgHtml(stops.map((s, idx) => ({
    idx, order: s.order, name: s.placeName, lat: s.lat, lng: s.lng,
    uncertain: s.uncertainSite
  })), { selectedIdx: selected, focus: state.person.mapFocus })}
          <div class="ev-row">
            <button type="button" class="ev-btn ghost small" data-pp-prev-stop="1"
              ${selected <= 0 ? 'disabled' : ''}>Parada anterior</button>
            <button type="button" class="ev-btn ghost small" data-pp-next-stop="1"
              ${selected >= stops.length - 1 ? 'disabled' : ''}>Próxima parada</button>
            <button type="button" class="ev-btn ghost small" data-pp-route-all="1">
              Ver rota inteira</button>
            <button type="button" class="ev-btn small" data-pp-main-map="${selected}">
              Abrir no Mapa Principal</button>
          </div>
        </section>
      `);
      const shown = stops.slice(0, state.person.visible);
      parts.push(shown.map((stop, idx) => stopCardHtml(stop, idx)).join(''));
      parts.push(stops.length > state.person.visible
        ? buildAutoLoadSentinelHtml({
          attrs: 'data-pp-stops-sentinel="1"',
          text: `Carregando mais paradas (${shown.length} de ${stops.length})…`
        })
        : renderEndOfList(`Fim da lista — ${stops.length} ${stops.length === 1 ? 'parada' : 'paradas'}.`));
    }

    parts.push(crossHtml());
    parts.push(renderCollapsibleGroup({
      id: 'pp-method-group',
      title: 'Como esta jornada foi montada',
      summary: 'fontes e lacunas declaradas',
      bodyHtml: `
        <p class="ev-muted" style="margin:0;">Parada registrada vem de
          nascimento/morte da ficha e de eventos com a pessoa como
          participante. Lugar que só aparece no mesmo versículo da
          pessoa é só menção, sem prova de presença. A ordem é a da primeira passagem
          registrada (ano do evento quando a base traz; senão, a posição
          da primeira referência dentro da vida registrada) — a linha
          tracejada liga as paradas nessa ordem, sem afirmar o caminho
          percorrido entre elas.</p>
        ${(journey.gaps || []).map(
    (g) => `<p class="ev-note" style="margin:0;">${esc(g)}</p>`
  ).join('')}
      `
    }));
    return parts.join('');
  }

  // -------------------------------------------------------------------
  // Modo Por Lugar
  // -------------------------------------------------------------------

  function timelineEntryHtml(entry, kind) {
    const roleLabels = entry.roles.map((r) => ROLE_LABEL[r] || r).join(' · ');
    return `<article class="ev-card">
      <div class="ev-card-head">
        <span class="ev-title">${entry.order}. ${esc(entry.name)}</span>
        <span></span>
      </div>
      <div class="ev-cat">${esc(roleLabels)}</div>
      ${entry.eventTitles.length
    ? `<div class="ev-verse">${entry.eventTitles.map(esc).join(' · ')}</div>` : ''}
      ${entry.yearLabel
    ? `<div class="ev-kv"><span>Época</span><span>${esc(entry.yearLabel)}</span></div>` : ''}
      ${refsHtml(entry.refs, state.place.refsVisible,
    `${kind}:${entry.id || entry.name}`)}
      ${entry.id ? `<div class="ev-row">
        <button type="button" class="ev-btn ghost small" data-pp-person="${entry.id}">
          Ver onde ${esc(entry.name)} passou</button>
      </div>` : ''}
    </article>`;
  }

  function placeModeHtml() {
    const timeline = state.place.timeline;
    const parts = [];
    parts.push(`
      <div class="pp-results" role="group" aria-label="Lugares de exemplo">
        ${['Jerusalém', 'Cafarnaum', 'Betel', 'Hebrom', 'Antioquia', 'Éfeso'].map(
    (name) => `<button type="button"
          class="ev-chip${timeline && timeline.place && timeline.place.name === name ? ' is-active' : ''}"
          data-pp-place="${esc(name)}">${esc(name)}</button>`
  ).join('')}
      </div>
      <div class="pp-search-row">
        <label class="ev-field"><span>Buscar lugar</span>
          <input class="ev-input" type="search" data-pp-place-query
            value="${esc(state.place.query)}"
            placeholder="Qualquer lugar da base (ex.: Siquém, Berseba, Corinto)"
            autocomplete="off">
        </label>
      </div>
      ${state.place.results ? `<div class="pp-results">${state.place.results.length
    ? state.place.results.map((p) => `<button type="button" class="ev-chip"
        data-pp-place="${esc(p.name)}">${esc(p.name)}${p.featureTypeLabel ? ` · ${esc(p.featureTypeLabel)}` : ''}</button>`).join('')
    : '<span class="ev-muted">Nenhum lugar com esse nome na base de Geografia.</span>'}${state.place.results && state.place.results.length >= 30 ? '<span class="ev-muted">Mostrando os 30 primeiros — refine a busca.</span>' : ''}</div>` : ''}
    `);

    if (!timeline || !timeline.place) {
      parts.push(renderStatusBox({
        kind: 'empty', title: 'Escolha um lugar',
        message: 'Toque num exemplo acima ou busque qualquer lugar da '
          + 'base para ver, em ordem, quem passou por ali.'
      }));
      return parts.join('');
    }

    const place = timeline.place;
    parts.push(`
      <section class="ev-card">
        <div class="ev-card-head">
          <span class="ev-title">${esc(place.name)}</span>
          <span></span>
        </div>
        ${place.featureTypeLabel
    ? `<div class="ev-cat">${esc(place.featureTypeLabel)}</div>` : ''}
        <div class="ev-kv"><span>Pessoas com parada registrada aqui</span>
          <span>${timeline.entries.length}</span></div>
        <div class="ev-kv"><span>Por menção no mesmo versículo</span>
          <span>${timeline.coOccurrence.length}</span></div>
        ${place.confidenceLabel
    ? `<div class="ev-kv"><span>Identificação do sítio</span><span>${esc(place.confidenceLabel)}${place.confidencePercent !== null ? ` (${place.confidencePercent}%)` : ''}${place.uncertainSite ? ' — incerta' : ''}</span></div>` : ''}
        ${place.modernName
    ? `<div class="ev-kv"><span>Nome moderno/candidato</span><span>${esc(place.modernName)}</span></div>` : ''}
        ${mapSvgHtml([{
    idx: 0, order: 1, name: place.name, lat: place.lat, lng: place.lng,
    uncertain: place.uncertainSite
  }], { selectedIdx: 0 })}
        <div class="ev-row">
          <button type="button" class="ev-btn small" data-pp-main-map-place="1">
            Abrir no Mapa Principal</button>
        </div>
        ${(timeline.gaps || []).map(
    (g) => `<p class="ev-note" style="margin:0;">${esc(g)}</p>`
  ).join('')}
      </section>
    `);

    if (!timeline.entries.length) {
      parts.push(renderStatusBox({
        kind: 'empty', title: 'Ninguém com parada registrada aqui',
        message: 'Nenhum evento, nascimento ou morte liga uma pessoa a '
          + 'este lugar na base. Veja abaixo quem aparece nos mesmos '
          + 'versículos do lugar.'
      }));
    } else {
      const shown = timeline.entries.slice(0, state.place.visible);
      parts.push(shown.map((e) => timelineEntryHtml(e, 'entry')).join(''));
      parts.push(timeline.entries.length > state.place.visible
        ? buildAutoLoadSentinelHtml({
          attrs: 'data-pp-entries-sentinel="1"',
          text: `Carregando mais pessoas (${shown.length} de ${timeline.entries.length})…`
        })
        : renderEndOfList(
          `Fim da lista — ${timeline.entries.length} ${timeline.entries.length === 1 ? 'pessoa' : 'pessoas'} com parada registrada.`
        ));
    }

    if (timeline.coOccurrence.length) {
      const shownCo = timeline.coOccurrence.slice(0, state.place.visibleCo);
      parts.push(renderCollapsibleGroup({
        id: 'pp-co-group',
        title: 'Nos mesmos versículos do lugar',
        summary: `${timeline.coOccurrence.length} ${timeline.coOccurrence.length === 1 ? 'pessoa' : 'pessoas'}`,
        bodyHtml: `
          <p class="ev-muted" style="margin:0;">Estas pessoas aparecem nos
            mesmos versículos em que o lugar é mencionado. Isso sugere
            ligação com o lugar, mas não prova presença nele.</p>
          ${shownCo.map((e) => timelineEntryHtml(e, 'co')).join('')}
          ${timeline.coOccurrence.length > state.place.visibleCo
    ? buildAutoLoadSentinelHtml({
      attrs: 'data-pp-co-sentinel="1"',
      text: `Carregando mais pessoas (${shownCo.length} de ${timeline.coOccurrence.length})…`
    })
    : renderEndOfList(
      `Fim da lista — ${timeline.coOccurrence.length} ${timeline.coOccurrence.length === 1 ? 'pessoa' : 'pessoas'} por menção.`
    )}
        `
      }));
    }
    return parts.join('');
  }

  // -------------------------------------------------------------------
  // Controles (2.ª caixa quando acoplado; cartão quando não)
  // -------------------------------------------------------------------

  function controlsHtml() {
    return `
      <div class="ev-row" role="group" aria-label="Modo de Pessoas e Lugares">
        <button type="button" class="ev-chip${state.mode === 'pessoa' ? ' is-active' : ''}"
          data-pp-mode="pessoa" aria-pressed="${state.mode === 'pessoa'}">
          ${renderUiIcon('people', { size: 14 })} Por Pessoa</button>
        <button type="button" class="ev-chip${state.mode === 'lugar' ? ' is-active' : ''}"
          data-pp-mode="lugar" aria-pressed="${state.mode === 'lugar'}">
          ${renderUiIcon('maps', { size: 14 })} Por Lugar</button>
      </div>
      <label class="ev-field"><span>Versão do texto dos versículos</span>
        ${renderComparisonBibleSelectHtml(CMP_SCOPE)}
      </label>
      <p class="ev-muted" style="margin:0;">A versão é a que você escolher
        aqui — nenhuma versão é fixa nesta tela. Tocar numa referência abre
        a Bíblia pela regra do painel, sem popup.</p>
    `;
  }

  function statusBoxesHtml() {
    if (!state.status || !state.status.missing.length) return '';
    return state.status.missing.map((m) => renderStatusBox({
      kind: 'error',
      title: `Módulo ausente: ${m.file}`,
      message: `${m.message} Só a parte que depende dele fica degradada; `
        + 'o resto da tela continua funcionando.',
      copyableDetail: `Pessoas e Lugares (N24)\nMódulo ausente: ${m.file}\n${m.message}`
    })).join('');
  }

  function render({ preserveScroll = false } = {}) {
    sentinels.clearAll();
    if (destroyed) return;
    const scrollTop = preserveScroll ? captureEvScroll(container) : 0;
    let body = '';
    if (state.loading) {
      body = renderStatusBox({
        kind: 'loading', title: 'Carregando Pessoas e Lugares…',
        message: 'Cruzando Pessoas, Eventos e Geografia dos módulos '
          + 'instalados neste aparelho.'
      });
    } else if (state.error) {
      body = renderStatusBox({
        kind: 'error', title: 'Não foi possível montar esta tela',
        message: 'Algo falhou ao montar esta tela. Feche e reabra; se '
          + 'continuar, copie o detalhe abaixo.',
        copyableDetail: `Pessoas e Lugares (N24)\n${state.error}`
      });
    } else {
      body = state.mode === 'pessoa' ? personModeHtml() : placeModeHtml();
    }
    container.innerHTML = `
      <div class="ev-wrap pp-wrap" data-accordion-group="pessoas-lugares">
        ${opts.docked ? '' : `<section class="ev-card">${controlsHtml()}</section>`}
        ${statusBoxesHtml()}
        ${body}
        ${renderSourceLicenseFooter([
    { label: 'Pessoas e Eventos: Theographic Bible Metadata', license: 'CC BY-SA 4.0' },
    { label: 'Lugares e coordenadas: OpenBible.info e Theographic', license: 'CC BY' }
  ])}
      </div>
    `;
    bind(container);
    if (preserveScroll) restoreEvScroll(container, scrollTop);
    if (typeof opts.syncTopControls === 'function') {
      opts.syncTopControls(); // caixa acompanha o clique; foco preservado pelo mecanismo
    }
  }

  // -------------------------------------------------------------------
  // Ligações
  // -------------------------------------------------------------------

  function selectStop(idx, { scrollToCard = false } = {}) {
    const stops = filteredStops();
    if (!stops.length) return;
    state.person.selected = Math.max(0, Math.min(idx, stops.length - 1));
    state.person.mapFocus = 'parada';
    if (state.person.visible <= state.person.selected) {
      state.person.visible = state.person.selected + PAGE_SIZE;
    }
    render({ preserveScroll: true });
    if (scrollToCard) {
      const card = container.querySelector(
        `[data-pp-stop-card="${state.person.selected}"]`
      );
      if (card && typeof card.scrollIntoView === 'function') {
        card.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
  }

  function bindSearch(input, onQuery) {
    if (!input) return;
    let timer = null;
    input.addEventListener('input', () => {
      const value = input.value;
      if (timer) { window.clearTimeout(timer); searchTimers.delete(timer); }
      timer = window.setTimeout(() => {
        searchTimers.delete(timer);
        if (!destroyed) onQuery(value);
      }, 220);
      searchTimers.add(timer);
    });
  }

  function bind(root) {
    bindPassagePills(root, navigateVerse);
    bindComparisonBibleSelect(root, CMP_SCOPE, () => {
      state.comparisonPath = getSelectedComparisonBiblePath(CMP_SCOPE);
      verseLoader.clear();
      render({ preserveScroll: true });
    });

    root.querySelectorAll('[data-pp-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-pp-mode');
        if (!next || next === state.mode) return;
        state.mode = next;
        if (typeof opts.closeTopControls === 'function') {
          opts.closeTopControls();
        }
        // Estado dos dois modos é preservado ao trocar de pílula;
        // só carrega o que ainda não foi carregado.
        if (next === 'lugar' && !state.place.timeline) {
          loadPlace(state.place.name || 'Jerusalém');
        } else if (next === 'pessoa' && !state.person.journey
          && state.person.id) {
          loadPerson(state.person.id);
        } else {
          render();
        }
      });
    });

    root.querySelectorAll('[data-pp-person]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-pp-person')) || 0;
        if (!id) return;
        state.mode = 'pessoa';
        state.person.results = null;
        state.person.query = '';
        loadPerson(id);
      });
    });

    root.querySelectorAll('[data-pp-place]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const name = btn.getAttribute('data-pp-place') || '';
        if (!name) return;
        state.mode = 'lugar';
        state.place.results = null;
        state.place.query = '';
        loadPlace(name);
      });
    });

    bindSearch(root.querySelector('[data-pp-person-query]'), async (value) => {
      state.person.query = value;
      const seq = ++searchSeq;
      const query = value.trim();
      state.person.results = query.length >= 2
        ? await searchJourneyPeople(query, 30).catch(() => [])
        : null;
      if (destroyed || seq !== searchSeq) return;
      render({ preserveScroll: true });
      const input = container.querySelector('[data-pp-person-query]');
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    });

    bindSearch(root.querySelector('[data-pp-place-query]'), async (value) => {
      state.place.query = value;
      const seq = ++searchSeq;
      const query = value.trim();
      state.place.results = query.length >= 2
        ? await searchJourneyPlaces(query, 30).catch(() => [])
        : null;
      if (destroyed || seq !== searchSeq) return;
      render({ preserveScroll: true });
      const input = container.querySelector('[data-pp-place-query]');
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    });

    bindSearch(root.querySelector('[data-pp-cross-query]'), async (value) => {
      state.cross.query = value;
      const seq = ++searchSeq;
      const query = value.trim();
      state.cross.results = query.length >= 2
        ? await searchJourneyPeople(query, 30).catch(() => [])
        : null;
      if (destroyed || seq !== searchSeq) return;
      render({ preserveScroll: true });
      const input = container.querySelector('[data-pp-cross-query]');
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    });

    root.querySelectorAll('[data-pp-cross-person]').forEach((btn) => {
      btn.addEventListener('click', () => {
        loadCross(
          Number(btn.getAttribute('data-pp-cross-person')) || 0,
          btn.getAttribute('data-pp-cross-name') || ''
        );
      });
    });
    root.querySelector('[data-pp-cross-clear]')?.addEventListener(
      'click', () => loadCross(0, '')
    );

    root.querySelectorAll('[data-pp-only-fact]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.person.onlyFact = btn.getAttribute('data-pp-only-fact') === '1';
        state.person.selected = 0;
        state.person.visible = PAGE_SIZE;
        state.person.mapFocus = 'rota';
        render({ preserveScroll: true });
      });
    });

    root.querySelectorAll('[data-pp-pin]').forEach((pin) => {
      pin.addEventListener('click', () => {
        selectStop(Number(pin.getAttribute('data-pp-pin')) || 0,
          { scrollToCard: true });
      });
    });
    root.querySelectorAll('[data-pp-select-stop]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectStop(Number(btn.getAttribute('data-pp-select-stop')) || 0);
      });
    });
    root.querySelector('[data-pp-prev-stop]')?.addEventListener(
      'click', () => selectStop(state.person.selected - 1)
    );
    root.querySelector('[data-pp-next-stop]')?.addEventListener(
      'click', () => selectStop(state.person.selected + 1)
    );
    root.querySelector('[data-pp-route-all]')?.addEventListener(
      'click', () => {
        state.person.mapFocus = 'rota';
        render({ preserveScroll: true });
      }
    );

    root.querySelectorAll('[data-pp-main-map]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const stops = filteredStops();
        const stop = stops[Number(btn.getAttribute('data-pp-main-map')) || 0];
        if (stop) openMainMap(stop);
      });
    });
    root.querySelector('[data-pp-main-map-place]')?.addEventListener(
      'click', () => {
        if (state.place.timeline && state.place.timeline.place) {
          openMainMap(state.place.timeline.place);
        }
      }
    );

    sentinels.track(bindAutoLoadSentinel(root, '[data-pp-stops-sentinel]', () => {
      state.person.visible += PAGE_SIZE;
      render({ preserveScroll: true });
    }, { root: container.querySelector('.pp-wrap') || container }));
    sentinels.track(bindAutoLoadSentinel(root, '[data-pp-entries-sentinel]', () => {
      state.place.visible += PAGE_SIZE;
      render({ preserveScroll: true });
    }, { root: container.querySelector('.pp-wrap') || container }));
    sentinels.track(bindAutoLoadSentinel(root, '[data-pp-co-sentinel]', () => {
      state.place.visibleCo += PAGE_SIZE;
      render({ preserveScroll: true });
    }, { root: container.querySelector('.pp-wrap') || container }));
    root.querySelectorAll('[data-pp-refs-sentinel]').forEach((sentinel) => {
      const key = sentinel.getAttribute('data-pp-refs-sentinel');
      sentinels.track(bindAutoLoadSentinel(root, `[data-pp-refs-sentinel="${key}"]`, () => {
        const map = key.startsWith('stop:')
          ? state.person.refsVisible : state.place.refsVisible;
        map.set(key, (map.get(key) || 10) + 30);
        render({ preserveScroll: true });
      }, { root: container.querySelector('.pp-wrap') || container }));
    });
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => (state.mode === 'pessoa'
        ? 'Por Pessoa' : 'Por Lugar'),
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bind(slot),
      onRefresh: () => {
        state.status = null;
        if (state.mode === 'lugar' && state.place.name) {
          loadPlace(state.place.name);
        } else if (state.person.id) {
          loadPerson(state.person.id);
        } else {
          init();
        }
      }
    });
  }

  render();
  if (!restoredContent) init();
  return () => { savePreserved(); destroyed = true; verseLoader.dispose(); sentinels.clearAll(); searchTimers.forEach((t) => window.clearTimeout(t)); searchTimers.clear(); };
}

/** Aba do Estúdio Visual (mesma tela dos outros dois caminhos). */
export function renderPeoplePlacesTab(container, opts = {}) {
  return renderPeoplePlacesView(container, opts);
}

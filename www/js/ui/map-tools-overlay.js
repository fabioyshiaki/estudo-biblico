import { eventBus, EVENTS } from '../core/events.js';
import {
  getConfidenceMeta,
  getModifierLabel
} from '../formats/map-gazetteer.js';
import {
  WATER_CATEGORIES,
  ensureWaterBodiesLoaded,
  getSavedGeoLayersPrefs,
  saveGeoLayersPrefs,
  getWaterBodiesFeatureCollection,
  getWaterBodiesCountsByCategory,
  computeDistanceKm,
  formatBiblicalDistanceInfo
} from '../formats/geo-layers-service.js';
import { estradasNaCaixa } from '../formats/fontes-novas-service.js';

const ALL_WATER_CATEGORIES_ON = {
  rivers: true,
  lakes: true,
  seas: true,
  oceans: true,
  other: true
};

const ALL_WATER_CATEGORIES_OFF = {
  rivers: false,
  lakes: false,
  seas: false,
  oceans: false,
  other: false
};

const WATER_CATEGORY_BY_ID = new Map(WATER_CATEGORIES.map((c) => [c.id, c]));

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatRadiusLabel(meters) {
  const m = Number(meters) || 0;
  if (m <= 0) return '';
  if (m >= 1000) {
    const km = m / 1000;
    return km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(1).replace('.', ',')} km`;
  }
  return `${Math.round(m)} m`;
}

function getPlaceIdentityKey(place) {
  if (!place) return '';
  return `${String(place.name || '').toLowerCase()}|${Number(place.lat || 0).toFixed(3)}|${Number(place.lng || 0).toFixed(3)}`;
}

function getWaterCategoryStyle(catId, geomType) {
  const isLine = geomType === 'LineString' || geomType === 'MultiLineString';

  if (catId === 'rivers') {
    return {
      color: '#0284c7',
      weight: 3.6,
      opacity: 0.92,
      fillOpacity: 0,
      lineCap: 'round',
      lineJoin: 'round'
    };
  }
  if (catId === 'lakes') {
    return {
      color: '#0369a1',
      weight: 2.0,
      opacity: 0.92,
      fillColor: '#38bdf8',
      fillOpacity: 0.4
    };
  }
  if (catId === 'seas') {
    return {
      color: '#1d4ed8',
      weight: 1.8,
      opacity: 0.82,
      fillColor: '#3b82f6',
      fillOpacity: 0.24
    };
  }
  if (catId === 'oceans') {
    return {
      color: '#1e3a8a',
      weight: 1.8,
      opacity: 0.78,
      dashArray: '5, 5',
      fillColor: '#1d4ed8',
      fillOpacity: 0.18
    };
  }
  return {
    color: '#0891b2',
    weight: isLine ? 2.8 : 1.8,
    opacity: 0.88,
    dashArray: isLine ? '6, 4' : null,
    fillColor: '#22d3ee',
    fillOpacity: isLine ? 0 : 0.28,
    lineCap: 'round',
    lineJoin: 'round'
  };
}

function getWaterKindLabel(catId, geomType) {
  if (catId === 'rivers') return 'Rio bíblico';
  if (catId === 'lakes') return 'Lago bíblico';
  if (catId === 'seas') return 'Mar bíblico';
  if (catId === 'oceans') return 'Oceano';
  if (geomType === 'Point') return 'Fonte / Tanque / Poço bíblico';
  return 'Ribeiro / Wadi bíblico';
}

export function ensureMapToolsStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('map-tools-overlay-styles')) return;

  const style = document.createElement('style');
  style.id = 'map-tools-overlay-styles';
  style.textContent = `
    .mto-water-point {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      border: 2px solid #ffffff;
      background: #0891b2;
      color: #ffffff;
      font-size: 11px;
      line-height: 1;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
    }
    .mto-cand-marker {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 26px;
      height: 22px;
      padding: 0 5px;
      border-radius: 999px;
      border: 2px solid #ffffff;
      background: #d97706;
      color: #ffffff;
      font-size: 10.5px;
      font-weight: 700;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
      white-space: nowrap;
      line-height: 1;
    }
    .mto-ruler-dot {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      border: 2px solid #ffffff;
      background: #0f766e;
      color: #ffffff;
      font-size: 10.5px;
      font-weight: 700;
      box-shadow: 0 2px 5px rgba(0, 0, 0, 0.35);
    }
    .mto-ruler-hud {
      position: absolute;
      left: 10px;
      right: 10px;
      top: 10px;
      z-index: 640;
      max-width: 460px;
      margin: 0 auto;
      padding: 9px 11px;
      border-radius: 12px;
      border: 1px solid rgba(15, 118, 110, 0.38);
      background: var(--bg-main, rgba(255, 255, 255, 0.96));
      color: var(--text-main, #1f242b);
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 12px;
      pointer-events: auto;
    }
    [data-theme="dark"] .mto-ruler-hud {
      border-color: rgba(94, 234, 212, 0.38);
      background: rgba(24, 29, 36, 0.95);
      color: #eef2f6;
    }
    .mto-ruler-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .mto-ruler-title {
      font-size: 12.5px;
      font-weight: 700;
      color: #0f766e;
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    [data-theme="dark"] .mto-ruler-title {
      color: #5eead4;
    }
    .mto-ruler-actions {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
    }
    .mto-btn {
      padding: 3px 8px;
      border-radius: 7px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.16));
      background: var(--bg-surface, #f7f6f2);
      color: var(--text-main, #1f242b);
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }
    [data-theme="dark"] .mto-btn {
      background: rgba(255, 255, 255, 0.08);
      color: #eef2f6;
      border-color: rgba(255, 255, 255, 0.18);
    }
    .mto-btn.is-active {
      border-color: #0f766e;
      background: #0f766e;
      color: #ffffff;
    }
    .mto-ruler-metrics {
      display: flex;
      flex-wrap: wrap;
      gap: 5px 10px;
      line-height: 1.35;
    }
    .mto-metric-strong {
      font-weight: 700;
    }
    .mto-ruler-sub {
      font-size: 11.2px;
      color: var(--map-muted, #5f6a76);
      line-height: 1.35;
    }
    [data-theme="dark"] .mto-ruler-sub {
      color: #a9b5c2;
    }
    .mto-candidates-banner {
      position: absolute;
      left: 10px;
      right: 10px;
      top: 10px;
      z-index: 630;
      max-width: 440px;
      margin: 0 auto;
      padding: 7px 10px;
      border-radius: 10px;
      border: 1px solid rgba(217, 119, 6, 0.42);
      background: var(--bg-main, rgba(255, 255, 255, 0.95));
      color: var(--text-main, #1f242b);
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.16);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
    }
    [data-theme="dark"] .mto-candidates-banner {
      background: rgba(24, 29, 36, 0.95);
      color: #eef2f6;
      border-color: rgba(251, 191, 36, 0.42);
    }
  `;
  document.head.appendChild(style);
}

export function createMapToolsController({
  getLeafletMap = () => null,
  getMainAreaEl = () => null,
  isGoogleActive = () => false,
  onStateChanged = () => {},
  onRoadsStateChanged = null
} = {}) {
  ensureMapToolsStyles();

  const savedPrefs = getSavedGeoLayersPrefs();

  let waterLayer = null;
  let roadsLayer = null;
  let roadsRenderer = null;
  let roadsBoundMap = null;
  let roadsReloadTimer = null;
  let roadsSeq = 0;
  let roadsBoundsKey = '';
  let roadsStatus = { loading: false, count: 0, truncated: false, error: '' };
  let radiusLayer = null;
  let candidatesLayer = null;
  let rulerLayer = null;

  let rulerActive = false;
  let rulerMode = 'land'; // 'land' | 'sea'
  let rulerPoints = []; // [{ lat, lng }]

  let currentRadiusPlace = null;
  let candidatesPlace = null;
  let candidatesKey = '';
  let waterVisible = Boolean(savedPrefs.showWaterBodies);
  let waterCategories = {
    ...ALL_WATER_CATEGORIES_ON,
    ...(savedPrefs.waterCategories || {})
  };
  let roadsVisible = Boolean(savedPrefs.showRomanRoads);
  let destroyed = false;

  function hasAnyWaterCategoryEnabled() {
    return Object.values(waterCategories).some(Boolean);
  }

  function clearLayerGroup(ref) {
    const map = getLeafletMap();
    if (!ref) return null;
    try {
      if (map && map.hasLayer(ref)) {
        map.removeLayer(ref);
      }
      if (typeof ref.clearLayers === 'function') {
        ref.clearLayers();
      }
    } catch (err) {
      // Ignora erro na remoção
    }
    return null;
  }

  function removeFloatingElement(id) {
    const host = getMainAreaEl();
    if (!host) return;
    const el = host.querySelector(`#${id}`);
    if (el) el.remove();
  }

  // ==========================================================================
  // 1. CORPOS D'ÁGUA BÍBLICOS (RIOS, LAGOS, MARES, OCEANOS E OUTROS)
  // ==========================================================================

  function renderWaterBodiesOnMap() {
    const map = getLeafletMap();
    waterLayer = clearLayerGroup(waterLayer);
    if (!map || !window.L || !waterVisible || !hasAnyWaterCategoryEnabled()) return;

    const fc = getWaterBodiesFeatureCollection({ categories: waterCategories });
    if (!fc || !Array.isArray(fc.features) || !fc.features.length) return;

    waterLayer = window.L.geoJSON(fc, {
      pointToLayer: (feature, latlng) => window.L.marker(latlng, {
        zIndexOffset: 620,
        icon: window.L.divIcon({
          className: '',
          html: '<div class="mto-water-point">•</div>',
          iconSize: [22, 22],
          iconAnchor: [11, 11]
        })
      }),
      style: (feature) => {
        const props = (feature && feature.properties) || {};
        const catId = props.waterCategory || 'other';
        const gType = feature && feature.geometry ? feature.geometry.type : '';
        return getWaterCategoryStyle(catId, gType);
      },
      onEachFeature: (feature, layer) => {
        const props = (feature && feature.properties) || {};
        const catId = props.waterCategory || 'other';
        const gType = feature && feature.geometry ? feature.geometry.type : '';
        const catMeta = WATER_CATEGORY_BY_ID.get(catId) || { icon: '', color: '#0891b2' };
        const title = String(props.title || props.nameEn || 'Corpo d\'água bíblico').trim();
        const note = String(props.note || '').trim();
        const kindLabel = getWaterKindLabel(catId, gType);

        layer.bindTooltip(`${escapeHtml(catMeta.icon)} ${escapeHtml(title)}`, { sticky: gType !== 'Point', direction: 'top' });
        layer.bindPopup(
          `<div style="font-size:12.5px;max-width:245px;">` +
            `<div style="font-weight:700;color:${escapeHtml(catMeta.color)};">${escapeHtml(catMeta.icon)} ${escapeHtml(kindLabel)}</div>` +
            `<div style="font-weight:700;font-size:13.5px;margin:2px 0;">${escapeHtml(title)}</div>` +
            (note ? `<div style="line-height:1.38;margin-top:3px;">${escapeHtml(note)}</div>` : '') +
            (props.geometrySource
              ? `<div style="line-height:1.38;margin-top:3px;opacity:0.75;">Traçado detalhado: ${escapeHtml(props.geometrySource)}</div>`
              : '') +
          '</div>'
        );

        layer.on('click', (ev) => {
          if (rulerActive && ev && ev.latlng) {
            if (typeof layer.closePopup === 'function') layer.closePopup();
            handleMapClick(ev.latlng);
          }
        });
      }
    }).addTo(map);
  }

  async function toggleWaterBodies() {
    const next = !waterVisible;
    waterVisible = next;
    if (next && !hasAnyWaterCategoryEnabled()) {
      waterCategories = { ...ALL_WATER_CATEGORIES_ON };
    }
    saveGeoLayersPrefs({
      showWaterBodies: waterVisible,
      waterCategories
    });

    if (waterVisible) {
      await ensureWaterBodiesLoaded();
      if (destroyed) return;
      renderWaterBodiesOnMap();
      const fc = getWaterBodiesFeatureCollection({ categories: waterCategories });
      const count = fc && Array.isArray(fc.features) ? fc.features.length : 0;
      if (count > 0) {
        eventBus.emit(EVENTS.TOAST, `Camada de água ativada (${count} itens selecionados).`);
      }
    } else {
      renderWaterBodiesOnMap();
    }
    onStateChanged();
  }

  async function toggleWaterCategory(catId) {
    const cleanId = String(catId || '').trim();
    if (!WATER_CATEGORY_BY_ID.has(cleanId)) return;

    if (!waterVisible) {
      // Se a água estava desligada, tocar numa categoria ativa apenas ela
      waterVisible = true;
      waterCategories = {
        ...ALL_WATER_CATEGORIES_OFF,
        [cleanId]: true
      };
    } else {
      waterCategories = {
        ...waterCategories,
        [cleanId]: !waterCategories[cleanId]
      };
      if (!hasAnyWaterCategoryEnabled()) {
        waterVisible = false;
      }
    }

    saveGeoLayersPrefs({
      showWaterBodies: waterVisible,
      waterCategories
    });

    if (waterVisible) {
      await ensureWaterBodiesLoaded();
      if (destroyed) return;
    }
    renderWaterBodiesOnMap();
    onStateChanged();
  }

  async function setAllWaterCategories(enabled) {
    const on = Boolean(enabled);
    waterVisible = on;
    if (on) {
      waterCategories = { ...ALL_WATER_CATEGORIES_ON };
    }
    saveGeoLayersPrefs({
      showWaterBodies: waterVisible,
      waterCategories
    });

    if (waterVisible) {
      await ensureWaterBodiesLoaded();
      if (destroyed) return;
    }
    renderWaterBodiesOnMap();
    onStateChanged();
  }

  function isWaterBodiesVisible() {
    return waterVisible && hasAnyWaterCategoryEnabled();
  }

  function getWaterCategories() {
    return { ...waterCategories };
  }

  function getWaterCategoriesMeta() {
    const counts = getWaterBodiesCountsByCategory();
    return WATER_CATEGORIES.map((cat) => ({
      ...cat,
      count: counts[cat.id] || 0,
      enabled: Boolean(waterVisible && waterCategories[cat.id])
    }));
  }

  // ==========================================================================
  // 1b. ESTRADAS ROMANAS (Itiner-e, CC BY 4.0) — só motor Leaflet, como as
  // outras camadas históricas. Desenha os segmentos da caixa visível do
  // módulo externo e recarrega (com espera curta) ao mover/ampliar o mapa.
  // Limites honestos: no máximo ROMAN_ROADS_LIMIT segmentos e
  // ROMAN_ROADS_MAX_POINTS pontos por desenho; atingido o limite, a legenda
  // no menu de camadas declara o corte (aproxime o mapa para ver o resto).
  // A consulta do módulo não ordena: num corte, o subconjunto é o que a
  // consulta devolve, sem prioridade por certeza.
  // ==========================================================================

  const ROMAN_ROADS_LIMIT = 800;
  const ROMAN_ROADS_MAX_POINTS = 60000;

  function romanRoadStyle(certezaPt, tipoPt) {
    const principal = /principal/i.test(String(tipoPt || ''));
    if (certezaPt === 'certa') {
      return { color: '#92400e', weight: principal ? 3.2 : 2.2, opacity: 0.95, lineCap: 'round', lineJoin: 'round' };
    }
    if (certezaPt === 'hipotética') {
      return { color: '#6b7280', weight: principal ? 2.2 : 1.6, opacity: 0.8, dashArray: '2, 6', lineCap: 'round', lineJoin: 'round' };
    }
    // conjecturada (a maioria dos segmentos da fonte)
    return { color: '#d97706', weight: principal ? 2.6 : 1.9, opacity: 0.82, dashArray: '7, 5', lineCap: 'round', lineJoin: 'round' };
  }

  function countGeometryPoints(coords) {
    if (!Array.isArray(coords) || !coords.length) return 0;
    if (typeof coords[0] === 'number') return 1;
    let total = 0;
    for (const part of coords) total += countGeometryPoints(part);
    return total;
  }

  async function renderRomanRoadsOnMap({ force = false } = {}) {
    const map = getLeafletMap();
    if (!roadsVisible) {
      roadsLayer = clearLayerGroup(roadsLayer);
      roadsBoundsKey = '';
      roadsStatus = { loading: false, count: 0, truncated: false, error: '' };
      return;
    }
    if (!map || !window.L || typeof map.getBounds !== 'function') return;
    const bounds = map.getBounds();
    const minLon = bounds.getWest();
    const maxLon = bounds.getEast();
    const minLat = bounds.getSouth();
    const maxLat = bounds.getNorth();
    const key = [minLon, minLat, maxLon, maxLat].map((n) => Number(n).toFixed(3)).join('|');
    if (!force && key === roadsBoundsKey && roadsLayer) return;
    roadsBoundsKey = key;
    const seq = ++roadsSeq;
    roadsStatus = { ...roadsStatus, loading: true, error: '' };
    (onRoadsStateChanged || onStateChanged)();
    let rows;
    try {
      rows = await estradasNaCaixa(minLon, minLat, maxLon, maxLat, ROMAN_ROADS_LIMIT);
    } catch (err) {
      if (destroyed || seq !== roadsSeq) return;
      const detalhe = err && err.message ? err.message : '';
      roadsStatus = {
        loading: false,
        count: 0,
        truncated: false,
        error: /falta o módulo|EstradasELugaresAntigos\.ebapp/i.test(detalhe)
          ? 'Falta o módulo EstradasELugaresAntigos.ebapp no tablet.'
          : 'Não foi possível consultar as estradas romanas agora.'
      };
      roadsLayer = clearLayerGroup(roadsLayer);
      roadsBoundsKey = '';
      eventBus.emit(EVENTS.TOAST, roadsStatus.error);
      (onRoadsStateChanged || onStateChanged)();
      return;
    }
    if (destroyed || seq !== roadsSeq || !roadsVisible) return;
    const features = [];
    let points = 0;
    let truncated = Array.isArray(rows) && rows.length >= ROMAN_ROADS_LIMIT;
    for (const row of (Array.isArray(rows) ? rows : [])) {
      let geometry = null;
      try { geometry = JSON.parse(row.geometriaJson || ''); } catch (err) { geometry = null; }
      if (!geometry || (geometry.type !== 'LineString' && geometry.type !== 'MultiLineString')) continue;
      const rowPoints = countGeometryPoints(geometry.coordinates);
      if (points + rowPoints > ROMAN_ROADS_MAX_POINTS) { truncated = true; break; }
      points += rowPoints;
      features.push({
        type: 'Feature',
        geometry,
        properties: {
          nome: row.nome || 'Estrada romana',
          tipoPt: row.tipoPt || '',
          certezaPt: row.certezaPt || 'conjecturada',
          comprimentoKm: Number(row.comprimentoKm) || 0
        }
      });
    }
    roadsLayer = clearLayerGroup(roadsLayer);
    if (features.length) {
      if (!roadsRenderer && window.L.canvas) roadsRenderer = window.L.canvas({ padding: 0.5 });
      roadsLayer = window.L.geoJSON(
        { type: 'FeatureCollection', features },
        {
          ...(roadsRenderer ? { renderer: roadsRenderer } : {}),
          style: (feature) => romanRoadStyle(
            feature && feature.properties ? feature.properties.certezaPt : '',
            feature && feature.properties ? feature.properties.tipoPt : ''
          ),
          onEachFeature: (feature, layer) => {
            const props = (feature && feature.properties) || {};
            const km = props.comprimentoKm > 0
              ? ` · ${props.comprimentoKm.toFixed(1).replace('.', ',')} km no segmento`
              : '';
            // Só dica ao passar/tocar: nenhum popup novo nesta camada.
            layer.bindTooltip(
              `${escapeHtml(props.nome)} — ${escapeHtml(props.tipoPt || 'estrada romana')}, ` +
              `traçado ${escapeHtml(props.certezaPt)}${escapeHtml(km)} (Itiner-e, CC BY 4.0)`,
              { sticky: true, direction: 'top' }
            );
            layer.on('click', (ev) => {
              if (rulerActive && ev && ev.latlng) handleMapClick(ev.latlng);
            });
          }
        }
      ).addTo(map);
    }
    roadsStatus = { loading: false, count: features.length, truncated, error: '' };
    (onRoadsStateChanged || onStateChanged)();
  }

  function scheduleRomanRoadsReload() {
    if (!roadsVisible || destroyed) return;
    if (roadsReloadTimer !== null) window.clearTimeout(roadsReloadTimer);
    roadsReloadTimer = window.setTimeout(() => {
      roadsReloadTimer = null;
      renderRomanRoadsOnMap();
    }, 350);
  }

  function ensureRomanRoadsMoveBinding() {
    const map = getLeafletMap();
    if (!map || typeof map.on !== 'function' || roadsBoundMap === map) return;
    if (roadsBoundMap && typeof roadsBoundMap.off === 'function') {
      roadsBoundMap.off('moveend zoomend', scheduleRomanRoadsReload);
    }
    roadsBoundMap = map;
    map.on('moveend zoomend', scheduleRomanRoadsReload);
  }

  async function toggleRomanRoads() {
    roadsVisible = !roadsVisible;
    saveGeoLayersPrefs({ showRomanRoads: roadsVisible });
    if (roadsVisible && isGoogleActive()) {
      eventBus.emit(EVENTS.TOAST,
        'Estradas romanas funcionam nas camadas OpenStreetMap/Esri/DARE (Leaflet); ' +
        'a camada fica ligada e aparece ao voltar a uma delas.');
    }
    ensureRomanRoadsMoveBinding();
    await renderRomanRoadsOnMap({ force: true });
    if (roadsVisible && !isGoogleActive() && !roadsStatus.error) {
      eventBus.emit(EVENTS.TOAST,
        `Camada de estradas romanas ativada (${roadsStatus.count} ${Number(roadsStatus.count)===1?'segmento':'segmentos'} na área visível).`);
    }
    (onRoadsStateChanged || onStateChanged)();
  }

  function isRomanRoadsVisible() {
    return roadsVisible;
  }

  function getRomanRoadsStatus() {
    return { ...roadsStatus, limit: ROMAN_ROADS_LIMIT };
  }

  // ==========================================================================
  // 2. CÍRCULO DE RAIO DE INCERTEZA (geometry_radius_meters)
  // ==========================================================================

  function renderRadiusOnMap() {
    const map = getLeafletMap();
    radiusLayer = clearLayerGroup(radiusLayer);
    if (!map || !window.L || !currentRadiusPlace) return;

    const r = Number(currentRadiusPlace.radiusMeters) || 0;
    const lat = Number(currentRadiusPlace.lat);
    const lng = Number(currentRadiusPlace.lng);
    if (r <= 0 || !Number.isFinite(lat) || !Number.isFinite(lng)) return;

    radiusLayer = window.L.layerGroup().addTo(map);
    const circle = window.L.circle([lat, lng], {
      radius: Math.min(r, 250000),
      color: '#2561a0',
      weight: 1.5,
      dashArray: '5, 5',
      opacity: 0.72,
      fillColor: '#3b82f6',
      fillOpacity: 0.09,
      interactive: true
    });
    circle.bindTooltip(
      `${escapeHtml(currentRadiusPlace.name)} • Raio aproximado: ~${escapeHtml(formatRadiusLabel(r))}`,
      { sticky: true }
    );
    circle.addTo(radiusLayer);
  }

  function showRadiusForPlace(place) {
    currentRadiusPlace = (place && Number(place.radiusMeters) > 0) ? place : null;
    renderRadiusOnMap();
  }

  function clearRadius() {
    currentRadiusPlace = null;
    radiusLayer = clearLayerGroup(radiusLayer);
  }

  // ==========================================================================
  // 3. MÚLTIPLAS IDENTIFICAÇÕES CANDIDATAS (OpenBible.info)
  // ==========================================================================

  function renderCandidatesBanner() {
    removeFloatingElement('map-candidates-banner');
    if (!candidatesPlace || rulerActive) return;

    const host = getMainAreaEl();
    if (!host) return;

    const count = Array.isArray(candidatesPlace.candidates) ? candidatesPlace.candidates.length : 0;
    if (!count) return;

    const el = document.createElement('div');
    el.id = 'map-candidates-banner';
    el.className = 'mto-candidates-banner';
    el.innerHTML = `
      <span>
        <strong>Hipóteses para ${escapeHtml(candidatesPlace.name)}:</strong>
        1 principal + ${count} ${count === 1 ? 'alternativa' : 'alternativas'}
      </span>
      <button type="button" class="mto-btn" id="mto-close-candidates">Ocultar</button>
    `;

    el.querySelector('#mto-close-candidates')?.addEventListener('click', () => {
      clearCandidates();
      onStateChanged();
    });

    host.appendChild(el);
  }

  function renderCandidatesOnMap() {
    const map = getLeafletMap();
    candidatesLayer = clearLayerGroup(candidatesLayer);
    renderCandidatesBanner();

    if (!map || !window.L || !candidatesPlace) return;
    const cands = Array.isArray(candidatesPlace.candidates) ? candidatesPlace.candidates : [];
    const pLat = Number(candidatesPlace.lat);
    const pLng = Number(candidatesPlace.lng);
    if (!cands.length || !Number.isFinite(pLat) || !Number.isFinite(pLng)) return;

    candidatesLayer = window.L.layerGroup().addTo(map);

    cands.forEach((cand, idx) => {
      const cLat = Number(cand.lat);
      const cLng = Number(cand.lng);
      if (!Number.isFinite(cLat) || !Number.isFinite(cLng)) return;

      const confMeta = getConfidenceMeta(cand.confidence);
      const pctText = confMeta && confMeta.percent > 0 ? `${confMeta.percent}%` : `#${idx + 2}`;
      const modText = getModifierLabel(cand.modifier, cand.name);
      const distKm = computeDistanceKm(pLat, pLng, cLat, cLng);
      const distLabel = distKm >= 1
        ? `${distKm.toFixed(1).replace('.', ',')} km do local principal`
        : `${Math.round(distKm * 1000)} m do local principal`;

      const line = window.L.polyline([[pLat, pLng], [cLat, cLng]], {
        color: '#d97706',
        weight: 2,
        opacity: 0.78,
        dashArray: '6, 6',
        interactive: false
      });
      line.addTo(candidatesLayer);

      if (Number(cand.radiusMeters) > 0) {
        window.L.circle([cLat, cLng], {
          radius: Math.min(Number(cand.radiusMeters), 200000),
          color: '#d97706',
          weight: 1.2,
          dashArray: '4, 4',
          opacity: 0.55,
          fillColor: '#f59e0b',
          fillOpacity: 0.08,
          interactive: false
        }).addTo(candidatesLayer);
      }

      const marker = window.L.marker([cLat, cLng], {
        zIndexOffset: 760,
        icon: window.L.divIcon({
          className: '',
          html: `<div class="mto-cand-marker">? ${escapeHtml(pctText)}</div>`,
          iconSize: [44, 22],
          iconAnchor: [22, 11]
        })
      });

      const popupHtml = `
        <div style="font-size:12.5px;max-width:230px;">
          <div style="font-weight:700;color:#b45309;">Hipótese alternativa #${idx + 2}</div>
          <div style="font-weight:700;font-size:13px;margin:2px 0;">${escapeHtml(modText || cand.name)}</div>
          ${confMeta ? `<div style="font-size:11.5px;">Confiança OpenBible: <strong>${confMeta.percent}%</strong> (${escapeHtml(confMeta.label)})</div>` : ''}
          <div style="font-size:11px;opacity:0.78;margin-top:3px;">${escapeHtml(distLabel)}</div>
        </div>
      `;

      marker.bindTooltip(
        `Hipótese #${idx + 2}: ${escapeHtml(cand.name)} (${escapeHtml(pctText)})`,
        { direction: 'top', offset: [0, -10] }
      );
      marker.bindPopup(popupHtml);
      marker.addTo(candidatesLayer);
    });
  }

  function showCandidatesForPlace(place, { fitBounds = true } = {}) {
    if (!place || !Array.isArray(place.candidates) || !place.candidates.length) {
      clearCandidates();
      return false;
    }

    candidatesPlace = place;
    candidatesKey = getPlaceIdentityKey(place);
    renderCandidatesOnMap();

    const map = getLeafletMap();
    if (fitBounds && map && window.L) {
      const pts = [[Number(place.lat), Number(place.lng)]];
      for (const c of place.candidates) {
        if (Number.isFinite(Number(c.lat)) && Number.isFinite(Number(c.lng))) {
          pts.push([Number(c.lat), Number(c.lng)]);
        }
      }
      if (pts.length > 1) {
        map.fitBounds(pts, { padding: [54, 54], maxZoom: 11 });
      }
    }
    onStateChanged();
    return true;
  }

  function clearCandidates() {
    candidatesPlace = null;
    candidatesKey = '';
    candidatesLayer = clearLayerGroup(candidatesLayer);
    removeFloatingElement('map-candidates-banner');
  }

  function isShowingCandidatesFor(place) {
    if (!place || !candidatesKey) return false;
    return getPlaceIdentityKey(place) === candidatesKey;
  }

  function toggleCandidatesForPlace(place) {
    if (isShowingCandidatesFor(place)) {
      clearCandidates();
      onStateChanged();
      return false;
    }
    return showCandidatesForPlace(place, { fitBounds: true });
  }

  // ==========================================================================
  // 4. RÉGUA DE DISTÂNCIA E TEMPO DE VIAGEM BÍBLICO
  // ==========================================================================

  function computeTotalRulerKm() {
    if (rulerPoints.length < 2) return 0;
    let total = 0;
    for (let i = 1; i < rulerPoints.length; i++) {
      const prev = rulerPoints[i - 1];
      const cur = rulerPoints[i];
      total += computeDistanceKm(prev.lat, prev.lng, cur.lat, cur.lng);
    }
    return total;
  }

  function renderRulerHud() {
    removeFloatingElement('map-ruler-hud');
    if (!rulerActive) {
      renderCandidatesBanner();
      return;
    }

    removeFloatingElement('map-candidates-banner');

    const host = getMainAreaEl();
    if (!host) return;

    const totalStraightKm = computeTotalRulerKm();
    const stats = rulerPoints.length >= 2
      ? formatBiblicalDistanceInfo(totalStraightKm, { mode: rulerMode })
      : null;

    let contentHtml = '';
    if (rulerPoints.length === 0) {
      contentHtml = '<div class="mto-ruler-sub">Toque em 2 ou mais pontos no mapa para medir a distância e o tempo estimado de viagem bíblica.</div>';
    } else if (rulerPoints.length === 1) {
      contentHtml = '<div class="mto-ruler-sub">Ponto 1 marcado. Toque no segundo ponto (ou em vários pontos seguindo o caminho) para calcular.</div>';
    } else if (stats) {
      const modePrimary = rulerMode === 'sea'
        ? `<span>Navio: <strong class="mto-metric-strong">${escapeHtml(stats.shipLabel)}</strong></span>`
        : `<span>A pé: <strong class="mto-metric-strong">${escapeHtml(stats.footLabel)}</strong></span>` +
          `<span>Caravana: <strong class="mto-metric-strong">${escapeHtml(stats.caravanLabel)}</strong></span>`;

      contentHtml = `
        <div class="mto-ruler-metrics">
          <span>Linha reta: <strong class="mto-metric-strong">${escapeHtml(stats.kmLabel)}</strong></span>
          <span>Rota est.: <strong class="mto-metric-strong">${escapeHtml(stats.routeKmLabel)}</strong></span>
          ${modePrimary}
        </div>
        <div class="mto-ruler-sub">
          Medidas antigas: ~${stats.stadia.toLocaleString('pt-BR')} estádios •
          ~${String(stats.romanMiles).replace('.', ',')} milhas romanas •
          ~${String(stats.sabbathJourneys).replace('.', ',')} jornadas de sábado
          (${rulerPoints.length} pontos)
        </div>
      `;
    }

    const el = document.createElement('div');
    el.id = 'map-ruler-hud';
    el.className = 'mto-ruler-hud';
    el.innerHTML = `
      <div class="mto-ruler-head">
        <span class="mto-ruler-title">Régua Bíblica</span>
        <div class="mto-ruler-actions">
          <button type="button" class="mto-btn${rulerMode === 'land' ? ' is-active' : ''}" data-mto-rmode="land">Terra</button>
          <button type="button" class="mto-btn${rulerMode === 'sea' ? ' is-active' : ''}" data-mto-rmode="sea">Mar</button>
          ${rulerPoints.length > 0 ? '<button type="button" class="mto-btn" id="mto-ruler-undo">Desfazer</button>' : ''}
          ${rulerPoints.length > 0 ? '<button type="button" class="mto-btn" id="mto-ruler-clear">Limpar</button>' : ''}
          <button type="button" class="mto-btn" id="mto-ruler-close">&times;</button>
        </div>
      </div>
      ${contentHtml}
    `;

    el.querySelectorAll('[data-mto-rmode]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        rulerMode = btn.getAttribute('data-mto-rmode') === 'sea' ? 'sea' : 'land';
        renderRulerOnMap();
        renderRulerHud();
      });
    });

    el.querySelector('#mto-ruler-undo')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      rulerPoints.pop();
      renderRulerOnMap();
      renderRulerHud();
    });

    el.querySelector('#mto-ruler-clear')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      rulerPoints = [];
      renderRulerOnMap();
      renderRulerHud();
    });

    el.querySelector('#mto-ruler-close')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      setRulerActive(false);
    });

    host.appendChild(el);
  }

  function renderRulerOnMap() {
    const map = getLeafletMap();
    rulerLayer = clearLayerGroup(rulerLayer);
    if (!map || !window.L || !rulerActive || !rulerPoints.length) return;

    rulerLayer = window.L.layerGroup().addTo(map);

    if (rulerPoints.length >= 2) {
      const coords = rulerPoints.map((p) => [p.lat, p.lng]);
      window.L.polyline(coords, {
        color: '#0f766e',
        weight: 3.4,
        opacity: 0.92,
        dashArray: rulerMode === 'sea' ? '8, 6' : null,
        interactive: false
      }).addTo(rulerLayer);
    }

    rulerPoints.forEach((pt, idx) => {
      const marker = window.L.marker([pt.lat, pt.lng], {
        zIndexOffset: 950,
        icon: window.L.divIcon({
          className: '',
          html: `<div class="mto-ruler-dot">${idx + 1}</div>`,
          iconSize: [20, 20],
          iconAnchor: [10, 10]
        })
      });
      if (idx > 0) {
        const prev = rulerPoints[idx - 1];
        const segKm = computeDistanceKm(prev.lat, prev.lng, pt.lat, pt.lng);
        const segInfo = formatBiblicalDistanceInfo(segKm, { mode: rulerMode });
        marker.bindTooltip(`Trecho ${idx}: ${segInfo.kmLabel} (${segInfo.primaryTimeLabel})`, {
          direction: 'top',
          offset: [0, -10]
        });
      } else {
        marker.bindTooltip('Ponto inicial (1)', { direction: 'top', offset: [0, -10] });
      }
      marker.addTo(rulerLayer);
    });
  }

  function setRulerActive(active) {
    const next = Boolean(active);
    rulerActive = next;
    if (!next) {
      rulerPoints = [];
      rulerLayer = clearLayerGroup(rulerLayer);
    } else {
      renderRulerOnMap();
    }
    renderRulerHud();
    onStateChanged();
  }

  function toggleRuler() {
    setRulerActive(!rulerActive);
  }

  function isRulerActive() {
    return rulerActive;
  }

  function clearRuler() {
    rulerPoints = [];
    renderRulerOnMap();
    renderRulerHud();
  }

  function handleMapClick(latlng) {
    if (!rulerActive || !latlng) return false;
    const lat = Number(latlng.lat);
    const lng = Number(latlng.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;

    rulerPoints.push({ lat, lng });
    renderRulerOnMap();
    renderRulerHud();
    return true;
  }

  function syncAllLayers() {
    ensureRomanRoadsMoveBinding();
    renderRomanRoadsOnMap();
    renderWaterBodiesOnMap();
    renderRadiusOnMap();
    renderCandidatesOnMap();
    renderRulerOnMap();
    renderRulerHud();
  }

  async function init() {
    if (waterVisible) {
      await ensureWaterBodiesLoaded();
    }
    if (destroyed) return;
    syncAllLayers();
  }

  function destroy() {
    destroyed = true;
    roadsSeq += 1;
    if (roadsReloadTimer !== null) window.clearTimeout(roadsReloadTimer);
    roadsReloadTimer = null;
    if (roadsBoundMap && typeof roadsBoundMap.off === 'function') {
      roadsBoundMap.off('moveend zoomend', scheduleRomanRoadsReload);
    }
    roadsBoundMap = null;
    roadsLayer = clearLayerGroup(roadsLayer);
    waterLayer = clearLayerGroup(waterLayer);
    radiusLayer = clearLayerGroup(radiusLayer);
    candidatesLayer = clearLayerGroup(candidatesLayer);
    rulerLayer = clearLayerGroup(rulerLayer);
    removeFloatingElement('map-ruler-hud');
    removeFloatingElement('map-candidates-banner');
    rulerPoints = [];
    rulerActive = false;
    currentRadiusPlace = null;
    candidatesPlace = null;
    candidatesKey = '';
  }

  return {
    init,
    syncAllLayers,
    isRulerActive,
    toggleRuler,
    setRulerActive,
    clearRuler,
    handleMapClick,
    showRadiusForPlace,
    clearRadius,
    showCandidatesForPlace,
    clearCandidates,
    isShowingCandidatesFor,
    toggleCandidatesForPlace,
    isWaterBodiesVisible,
    toggleWaterBodies,
    toggleWaterCategory,
    setAllWaterCategories,
    getWaterCategories,
    getWaterCategoriesMeta,
    isRomanRoadsVisible,
    toggleRomanRoads,
    getRomanRoadsStatus,
    destroy
  };
}

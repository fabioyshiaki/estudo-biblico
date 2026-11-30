import { eventBus, EVENTS } from '../core/events.js';
import { searchPeople } from '../formats/people-service.js';
import { formatBytes } from '../formats/offline-cache.js';
import {
  ensureAllGeoLayersLoaded,
  getSavedGeoLayersPrefs,
  saveGeoLayersPrefs,
  getPaulJourneys,
  getPaulJourneyById,
  getRomanProvinces,
  getRomanRoads,
  getLinkedAreasFeatureCollection,
  getOfflinePackagesStatus,
  downloadGeoPackage,
  removeGeoPackage,
  importCustomGeoJsonUrl,
  getCustomGeoJsonData,
  removeCustomGeoJsonLayer,
  clearAllOfflineGeoData,
  findJourneysForChapter
} from '../formats/geo-layers-service.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function formatSavedDate(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return '';
  try {
    return new Date(n).toLocaleDateString('pt-BR');
  } catch (err) {
    return '';
  }
}

export function ensureMapRoutesStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('map-routes-panel-styles')) return;

  const style = document.createElement('style');
  style.id = 'map-routes-panel-styles';
  style.textContent = `
    .mrp-tabs {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
      margin-bottom: 8px;
    }
    .mrp-tab-btn {
      flex: 1;
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.14));
      background: var(--bg-main, #ffffff);
      color: var(--text-main, #1f242b);
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
    }
    .mrp-tab-btn.is-active {
      border-color: #2561a0;
      background: #2561a0;
      color: #ffffff;
    }
    [data-theme="dark"] .mrp-tab-btn.is-active {
      border-color: #6ea8e8;
      background: #2d6cb0;
      color: #ffffff;
    }
    .mrp-scroll {
      display: flex;
      flex-direction: column;
      gap: 10px;
      overflow-y: auto;
      min-height: 0;
      max-height: min(46vh, 390px);
      padding-right: 2px;
      -webkit-overflow-scrolling: touch;
    }
    .mrp-layer-toggles {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
    .mrp-toggle-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 5px 10px;
      border-radius: 999px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.16));
      background: var(--bg-main, #ffffff);
      color: var(--text-main, #1f242b);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .mrp-toggle-chip.is-active {
      border-color: #1f7a5a;
      background: rgba(31, 122, 90, 0.13);
      color: #186349;
    }
    [data-theme="dark"] .mrp-toggle-chip.is-active {
      border-color: rgba(123, 216, 180, 0.45);
      background: rgba(123, 216, 180, 0.16);
      color: #7bd8b4;
    }
    .mrp-suggest-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 7px 10px;
      border-radius: 9px;
      border: 1px solid rgba(37, 97, 160, 0.3);
      background: rgba(37, 97, 160, 0.08);
      font-size: 12px;
    }
    .mrp-journey-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 7px;
    }
    @media (max-width: 560px) {
      .mrp-journey-grid {
        grid-template-columns: 1fr;
      }
    }
    .mrp-journey-card {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 8px 10px;
      border-radius: 10px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.12));
      border-left: 4px solid var(--mrp-color, #2561a0);
      background: var(--bg-main, #ffffff);
      color: var(--text-main, #1f242b);
      text-align: left;
      cursor: pointer;
    }
    .mrp-journey-card.is-active {
      background: rgba(37, 97, 160, 0.08);
      border-color: var(--mrp-color, #2561a0);
    }
    .mrp-journey-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .mrp-journey-name {
      font-size: 13px;
      font-weight: 700;
      line-height: 1.25;
    }
    .mrp-journey-badge {
      font-size: 10.5px;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 999px;
      background: rgba(0, 0, 0, 0.06);
      color: var(--map-muted, #5f6975);
      white-space: nowrap;
    }
    .mrp-journey-card.is-active .mrp-journey-badge {
      background: var(--mrp-color, #2561a0);
      color: #ffffff;
    }
    .mrp-journey-sub {
      font-size: 11.5px;
      color: var(--map-muted, #626d7a);
    }
    .mrp-tour-box {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.12));
      background: var(--bg-main, #ffffff);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .mrp-tour-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .mrp-tour-nav {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .mrp-btn-sm {
      padding: 4px 9px;
      border-radius: 7px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.16));
      background: var(--bg-surface, #f7f6f2);
      color: var(--text-main, #1f242b);
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .mrp-btn-sm:disabled {
      opacity: 0.45;
      cursor: default;
    }
    .mrp-btn-primary-sm {
      padding: 5px 10px;
      border-radius: 7px;
      border: 1px solid #2561a0;
      background: #2561a0;
      color: #ffffff;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .mrp-btn-danger-sm {
      padding: 4px 9px;
      border-radius: 7px;
      border: 1px solid rgba(185, 45, 38, 0.35);
      background: rgba(185, 45, 38, 0.08);
      color: #a12922;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    [data-theme="dark"] .mrp-btn-danger-sm {
      color: #ff9b93;
      border-color: rgba(255, 155, 147, 0.36);
    }
    .mrp-stop-detail {
      padding: 8px 10px;
      border-radius: 8px;
      background: var(--bg-subtle, rgba(0, 0, 0, 0.04));
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .mrp-stop-title {
      font-size: 13.5px;
      font-weight: 700;
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .mrp-stop-note {
      font-size: 12.5px;
      line-height: 1.42;
      color: var(--text-main, #252c35);
    }
    .mrp-chips-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 5px;
    }
    .mrp-sec-lbl {
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--map-muted, #66707d);
    }
    .mrp-ref-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 8px;
      border-radius: 7px;
      border: 1px solid rgba(37, 97, 160, 0.32);
      background: rgba(37, 97, 160, 0.09);
      color: #2561a0;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    [data-theme="dark"] .mrp-ref-chip {
      color: #8cc2ff;
      border-color: rgba(140, 194, 255, 0.36);
      background: rgba(140, 194, 255, 0.14);
    }
    .mrp-letter-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 8px;
      border-radius: 7px;
      border: 1px solid rgba(142, 68, 173, 0.32);
      background: rgba(142, 68, 173, 0.09);
      color: #6c3483;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    [data-theme="dark"] .mrp-letter-chip {
      color: #d6a4f0;
      border-color: rgba(214, 164, 240, 0.36);
      background: rgba(214, 164, 240, 0.14);
    }
    .mrp-person-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 8px;
      border-radius: 999px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.15));
      background: var(--bg-main, #ffffff);
      color: var(--text-main, #1f242b);
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .mrp-stops-strip {
      display: flex;
      align-items: center;
      gap: 5px;
      overflow-x: auto;
      padding: 2px 0;
      -webkit-overflow-scrolling: touch;
    }
    .mrp-stop-pill {
      display: inline-flex;
      align-items: center;
      flex-shrink: 0;
      gap: 4px;
      padding: 4px 8px;
      border-radius: 999px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.14));
      background: var(--bg-surface, #f8f7f4);
      color: var(--text-main, #1f242b);
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }
    .mrp-stop-pill.is-active {
      border-color: var(--mrp-color, #2561a0);
      background: var(--mrp-color, #2561a0);
      color: #ffffff;
    }
    .mrp-legend-row {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
      font-size: 11px;
      color: var(--map-muted, #66707d);
    }
    .mrp-legend-line {
      display: inline-block;
      width: 22px;
      height: 0;
      border-top: 2.5px solid #2561a0;
      vertical-align: middle;
      margin-right: 4px;
    }
    .mrp-legend-line--sea {
      border-top-style: dashed;
    }
    .mrp-legend-line--road {
      border-top-color: #9b5926;
    }

    /* Marcadores Leaflet das paradas de Paulo e rótulos das províncias */
    .mrp-stop-marker {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      border: 2px solid #ffffff;
      color: #ffffff;
      font-size: 11px;
      font-weight: 700;
      box-shadow: 0 2px 5px rgba(0, 0, 0, 0.35);
      line-height: 1;
    }
    .mrp-stop-marker.is-focused {
      width: 28px;
      height: 28px;
      font-size: 12.5px;
      border-width: 3px;
      box-shadow: 0 0 0 4px rgba(37, 97, 160, 0.28), 0 3px 8px rgba(0, 0, 0, 0.4);
    }
    .mrp-prov-label {
      background: rgba(255, 255, 255, 0.78);
      border: 1px solid rgba(0, 0, 0, 0.14);
      border-radius: 5px;
      padding: 1px 5px;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      color: #2c3e50;
      white-space: nowrap;
      pointer-events: none;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
    }

    /* Sub-aba Offline / Downloads */
    .mrp-pkg-card {
      padding: 9px 11px;
      border-radius: 10px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.12));
      background: var(--bg-main, #ffffff);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .mrp-pkg-top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
    }
    .mrp-pkg-title {
      font-size: 13px;
      font-weight: 700;
      line-height: 1.25;
    }
    .mrp-pkg-sub {
      font-size: 11.5px;
      line-height: 1.38;
      color: var(--map-muted, #626d7a);
    }
    .mrp-pkg-status {
      font-size: 11px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 999px;
      white-space: nowrap;
      background: rgba(0, 0, 0, 0.06);
      color: var(--map-muted, #5f6975);
    }
    .mrp-pkg-status.is-saved {
      background: rgba(31, 122, 90, 0.14);
      color: #186349;
    }
    [data-theme="dark"] .mrp-pkg-status.is-saved {
      background: rgba(123, 216, 180, 0.16);
      color: #7bd8b4;
    }
    .mrp-progress-bar {
      width: 100%;
      height: 6px;
      border-radius: 999px;
      background: rgba(0, 0, 0, 0.08);
      overflow: hidden;
    }
    .mrp-progress-fill {
      height: 100%;
      background: #2561a0;
      transition: width 0.15s ease;
    }
    .mrp-storage-summary {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 8px 10px;
      border-radius: 9px;
      background: var(--bg-subtle, rgba(0, 0, 0, 0.04));
      font-size: 12px;
    }
    .mrp-custom-form {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 9px 11px;
      border-radius: 10px;
      border: 1px dashed var(--border-color, rgba(0, 0, 0, 0.2));
      background: var(--bg-main, #ffffff);
    }
  `;
  document.head.appendChild(style);
}

export function createMapRoutesController({
  getLeafletMap = () => null,
  getMarkerInfo = () => null,
  onOpenBibleRef = null,
  onOpenPerson = null,
  onJumpToPlace = null,
  onStateChanged = () => {},
  onCloseDrawer = () => {}
} = {}) {
  ensureMapRoutesStyles();

  let geoPrefs = getSavedGeoLayersPrefs();
  let drawerTab = 'journeys'; // 'journeys' | 'offline'
  let inspectedJourneyId = geoPrefs.activeJourneyIds[0] || '';
  let inspectedStopIndex = 0;

  let activeCustomKeys = new Set();
  let downloadingIds = new Map(); // id -> { percent, receivedBytes }
  let offlineStatus = null;
  let lastDrawerEl = null;

  // Grupos de camadas Leaflet
  let provincesLayer = null;
  let roadsLayer = null;
  let linkedAreasLayer = null;
  let customGeoLayer = null;
  let routesLayer = null;
  let destroyed = false;

  async function init() {
    await ensureAllGeoLayersLoaded();
    if (destroyed) return;
    offlineStatus = await getOfflinePackagesStatus().catch(() => null);
    if (destroyed) return;
    syncAllLeafletLayers();
    onStateChanged();
  }

  function getPrefs() {
    return { ...geoPrefs };
  }

  function getActiveSummary() {
    return {
      activeJourneyCount: geoPrefs.activeJourneyIds.length,
      showProvinces: geoPrefs.showProvinces,
      showRoads: geoPrefs.showRoads,
      showLinkedAreas: geoPrefs.showLinkedAreas,
      customCount: activeCustomKeys.size
    };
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

  function renderProvincesOnMap() {
    const map = getLeafletMap();
    provincesLayer = clearLayerGroup(provincesLayer);
    if (!map || !window.L || !geoPrefs.showProvinces) return;

    const provinces = getRomanProvinces();
    if (!provinces.length) return;

    provincesLayer = window.L.layerGroup().addTo(map);
    for (const prov of provinces) {
      if (!Array.isArray(prov.polygon) || prov.polygon.length < 3) continue;
      const poly = window.L.polygon(prov.polygon, {
        color: prov.color || '#7f8c8d',
        weight: 1.5,
        opacity: 0.72,
        fillColor: prov.color || '#7f8c8d',
        fillOpacity: 0.14
      });
      poly.bindTooltip(
        `<strong>Província: ${escapeHtml(prov.name)}</strong>` +
        (prov.capital ? `<br>Capital: ${escapeHtml(prov.capital)}` : ''),
        { sticky: true }
      );
      poly.addTo(provincesLayer);

      if (Array.isArray(prov.labelAt) && prov.labelAt.length === 2) {
        const lbl = window.L.marker(prov.labelAt, {
          interactive: false,
          icon: window.L.divIcon({
            className: '',
            html: `<div class="mrp-prov-label">${escapeHtml(prov.name)}</div>`,
            iconSize: null
          })
        });
        lbl.addTo(provincesLayer);
      }
    }
  }

  function renderRoadsOnMap() {
    const map = getLeafletMap();
    roadsLayer = clearLayerGroup(roadsLayer);
    if (!map || !window.L || !geoPrefs.showRoads) return;

    const roads = getRomanRoads();
    if (!roads.length) return;

    roadsLayer = window.L.layerGroup().addTo(map);
    for (const road of roads) {
      if (!Array.isArray(road.coords) || road.coords.length < 2) continue;
      const line = window.L.polyline(road.coords, {
        color: '#9b5926',
        weight: 2.8,
        opacity: 0.82,
        dashArray: '4, 4'
      });
      line.bindTooltip(
        `<strong>${escapeHtml(road.name)}</strong>` +
        (road.note ? `<br><span style="font-size:11px;">${escapeHtml(road.note)}</span>` : ''),
        { sticky: true }
      );
      line.addTo(roadsLayer);
    }
  }

  function renderLinkedAreasOnMap() {
    const map = getLeafletMap();
    linkedAreasLayer = clearLayerGroup(linkedAreasLayer);
    if (!map || !window.L || !geoPrefs.showLinkedAreas) return;

    const fc = getLinkedAreasFeatureCollection();
    if (!fc || !Array.isArray(fc.features) || !fc.features.length) return;

    linkedAreasLayer = window.L.geoJSON(fc, {
      style: (feature) => {
        const ft = normalizeAscii(feature && feature.properties && (feature.properties.featureType || feature.properties.title || ''));
        const isWater = /river|sea|lake|water|brook|stream|mar|rio/.test(ft);
        return {
          color: isWater ? '#1f78b4' : '#2d7a5f',
          weight: isWater ? 2.5 : 1.5,
          opacity: 0.78,
          fillColor: isWater ? '#38a3dc' : '#45a884',
          fillOpacity: isWater ? 0.22 : 0.12
        };
      },
      onEachFeature: (feature, layer) => {
        const title = feature && feature.properties && (feature.properties.title || feature.properties.name);
        if (title) {
          layer.bindTooltip(escapeHtml(title), { sticky: true });
        }
      }
    }).addTo(map);
  }

  async function renderCustomGeoLayersOnMap() {
    const map = getLeafletMap();
    customGeoLayer = clearLayerGroup(customGeoLayer);
    if (!map || !window.L || !activeCustomKeys.size) return;

    const group = window.L.layerGroup().addTo(map);
    customGeoLayer = group;

    for (const key of activeCustomKeys) {
      const data = await getCustomGeoJsonData(key).catch(() => null);
      if (destroyed || !data || customGeoLayer !== group) continue;
      try {
        window.L.geoJSON(data, {
          style: {
            color: '#d97706',
            weight: 2.2,
            opacity: 0.85,
            fillColor: '#f59e0b',
            fillOpacity: 0.16
          },
          onEachFeature: (feature, layer) => {
            const p = (feature && feature.properties) || {};
            const label = p.title || p.name || p.label || '';
            if (label) layer.bindTooltip(escapeHtml(label), { sticky: true });
          }
        }).addTo(group);
      } catch (err) {
        // Ignora GeoJSON malformado
      }
    }
  }

  function renderJourneysOnMap() {
    const map = getLeafletMap();
    routesLayer = clearLayerGroup(routesLayer);
    if (!map || !window.L || !geoPrefs.activeJourneyIds.length) return;

    routesLayer = window.L.layerGroup().addTo(map);

    for (const jId of geoPrefs.activeJourneyIds) {
      const journey = getPaulJourneyById(jId);
      if (!journey || !Array.isArray(journey.stops) || !journey.stops.length) continue;

      const color = journey.color || '#2561a0';
      const stops = journey.stops;

      // Desenha cada segmento diferenciando terra (sólido) e mar (tracejado)
      for (let i = 1; i < stops.length; i++) {
        const prev = stops[i - 1];
        const cur = stops[i];
        if (!Number.isFinite(prev.lat) || !Number.isFinite(cur.lat)) continue;

        const isSea = cur.mode === 'sea';
        const seg = window.L.polyline([[prev.lat, prev.lng], [cur.lat, cur.lng]], {
          color,
          weight: isSea ? 3.0 : 3.8,
          opacity: 0.88,
          dashArray: isSea ? '8, 7' : null
        });
        seg.bindTooltip(
          `${escapeHtml(journey.shortName)} • ${isSea ? '⚓ Mar' : '🥾 Terra'}: ${escapeHtml(prev.name)} &rarr; ${escapeHtml(cur.name)}`,
          { sticky: true }
        );
        seg.addTo(routesLayer);
      }

      // Desenha marcadores numerados para todas as paradas
      stops.forEach((stop, idx) => {
        if (!Number.isFinite(stop.lat) || !Number.isFinite(stop.lng)) return;
        const isFocused = journey.id === inspectedJourneyId && idx === inspectedStopIndex;
        const size = isFocused ? 28 : 22;

        const marker = window.L.marker([stop.lat, stop.lng], {
          zIndexOffset: isFocused ? 900 : 700,
          icon: window.L.divIcon({
            className: '',
            html: `<div class="mrp-stop-marker${isFocused ? ' is-focused' : ''}" style="background:${escapeHtml(color)};">${stop.seq}</div>`,
            iconSize: [size, size],
            iconAnchor: [size / 2, size / 2]
          })
        });

        const actsTxt = Array.isArray(stop.acts) && stop.acts.length
          ? stop.acts.map((a) => a.label).join(', ')
          : '';
        marker.bindTooltip(
          `<strong>${stop.seq}. ${escapeHtml(stop.name)}</strong>` +
          (actsTxt ? ` (${escapeHtml(actsTxt)})` : ''),
          { direction: 'top', offset: [0, -10] }
        );

        marker.on('click', () => {
          inspectedJourneyId = journey.id;
          inspectedStopIndex = idx;
          renderJourneysOnMap();
          if (lastDrawerEl && !lastDrawerEl.classList.contains('hidden')) {
            renderRoutesDrawer(lastDrawerEl);
          } else {
            const firstAct = Array.isArray(stop.acts) && stop.acts[0] ? stop.acts[0] : null;
            const popupHtml = `
              <div style="font-size:12.5px;max-width:240px;">
                <div style="font-weight:700;color:${escapeHtml(color)};">${escapeHtml(journey.shortName)} • #${stop.seq}</div>
                <div style="font-weight:700;font-size:13.5px;margin:2px 0;">${escapeHtml(stop.name)}</div>
                <div style="font-size:11.5px;opacity:0.75;">Província: ${escapeHtml(stop.province || '—')}${actsTxt ? ` • ${escapeHtml(actsTxt)}` : ''}</div>
                <div style="margin-top:4px;line-height:1.38;">${escapeHtml(stop.note || '')}</div>
                ${firstAct && typeof onOpenBibleRef === 'function'
                  ? `<button type="button" class="mrp-ref-chip" data-popup-act="1" style="margin-top:6px;">Abrir ${escapeHtml(firstAct.label)}</button>`
                  : ''}
              </div>
            `;
            marker.bindPopup(popupHtml).openPopup();
            marker.once('popupopen', (e) => {
              const btn = e.popup && e.popup.getElement && e.popup.getElement().querySelector('[data-popup-act]');
              if (btn && firstAct) {
                btn.addEventListener('click', () => {
                  onOpenBibleRef(firstAct);
                });
              }
            });
          }
        });

        marker.addTo(routesLayer);
      });
    }
  }

  function syncAllLeafletLayers() {
    renderProvincesOnMap();
    renderRoadsOnMap();
    renderLinkedAreasOnMap();
    renderCustomGeoLayersOnMap();
    renderJourneysOnMap();
  }

  function fitMapToJourney(journey) {
    const map = getLeafletMap();
    if (!map || !window.L || !journey || !Array.isArray(journey.stops) || !journey.stops.length) return;
    const coords = journey.stops
      .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng))
      .map((s) => [s.lat, s.lng]);
    if (coords.length > 1) {
      map.fitBounds(coords, { padding: [36, 36], maxZoom: 7 });
    } else if (coords.length === 1) {
      map.setView(coords[0], 6, { animate: true });
    }
  }

  function toggleProvinces() {
    geoPrefs = saveGeoLayersPrefs({ showProvinces: !geoPrefs.showProvinces });
    renderProvincesOnMap();
    onStateChanged();
  }

  function toggleRoads() {
    geoPrefs = saveGeoLayersPrefs({ showRoads: !geoPrefs.showRoads });
    renderRoadsOnMap();
    onStateChanged();
  }

  function toggleLinkedAreas() {
    geoPrefs = saveGeoLayersPrefs({ showLinkedAreas: !geoPrefs.showLinkedAreas });
    renderLinkedAreasOnMap();
    const fc = getLinkedAreasFeatureCollection();
    if (geoPrefs.showLinkedAreas && (!fc.features || !fc.features.length)) {
      eventBus.emit(
        EVENTS.TOAST,
        'Baixe "Contornos reais de rios, mares e regiões" em Rotas → Offline para exibir polígonos detalhados.'
      );
    }
    onStateChanged();
  }

  function toggleJourney(journeyId, { fitBounds = true } = {}) {
    const journey = getPaulJourneyById(journeyId);
    if (!journey) return;

    const current = geoPrefs.activeJourneyIds.slice();
    const idx = current.indexOf(journeyId);
    if (idx >= 0) {
      current.splice(idx, 1);
      if (inspectedJourneyId === journeyId) {
        inspectedJourneyId = current[0] || '';
        inspectedStopIndex = 0;
      }
    } else {
      current.push(journeyId);
      inspectedJourneyId = journeyId;
      inspectedStopIndex = 0;
    }

    geoPrefs = saveGeoLayersPrefs({ activeJourneyIds: current });
    renderJourneysOnMap();
    if (idx < 0 && fitBounds) {
      fitMapToJourney(journey);
    }
    onStateChanged();
  }

  function activateJourneyStop(journeyId, stopIndex = 0, { fitStop = true } = {}) {
    const journey = getPaulJourneyById(journeyId);
    if (!journey || !Array.isArray(journey.stops) || !journey.stops.length) return;

    if (!geoPrefs.activeJourneyIds.includes(journeyId)) {
      geoPrefs = saveGeoLayersPrefs({
        activeJourneyIds: [...geoPrefs.activeJourneyIds, journeyId]
      });
    }

    const safeIdx = Math.max(0, Math.min(Number(stopIndex) || 0, journey.stops.length - 1));
    inspectedJourneyId = journeyId;
    inspectedStopIndex = safeIdx;
    drawerTab = 'journeys';

    renderJourneysOnMap();
    const stop = journey.stops[safeIdx];
    const map = getLeafletMap();
    if (fitStop && map && stop && Number.isFinite(stop.lat) && Number.isFinite(stop.lng)) {
      map.setView([stop.lat, stop.lng], Math.max(map.getZoom(), 6), { animate: true });
    }
    onStateChanged();
  }

  async function openCompanionPerson(companion) {
    if (!companion || typeof onOpenPerson !== 'function') return;
    const orig = String(companion.originalName || companion.name || '').trim();
    const pt = String(companion.name || '').trim();
    try {
      let hits = await searchPeople(orig, 12);
      if ((!hits || !hits.length) && pt && pt !== orig) {
        hits = await searchPeople(pt, 12);
      }
      if (Array.isArray(hits) && hits.length) {
        const best =
          hits.find((p) => normalizeAscii(p.originalName) === normalizeAscii(orig)) ||
          hits.find((p) => normalizeAscii(p.name) === normalizeAscii(pt)) ||
          hits[0];
        if (best && best.id > 0) {
          onOpenPerson({ personId: best.id });
          return;
        }
      }
    } catch (err) {
      // Segue para aviso
    }
    eventBus.emit(EVENTS.TOAST, `Personagem "${pt || orig}" não localizado na árvore genealógica.`);
  }

  async function refreshOfflineStatusAndRedraw() {
    offlineStatus = await getOfflinePackagesStatus().catch(() => null);
    if (!destroyed && lastDrawerEl && !lastDrawerEl.classList.contains('hidden')) {
      renderRoutesDrawer(lastDrawerEl);
    }
  }

  function renderJourneysTabHtml() {
    const journeys = getPaulJourneys();
    const markerInfo = getMarkerInfo();
    const suggested = markerInfo && markerInfo.book
      ? findJourneysForChapter(markerInfo.book, markerInfo.chapter)
      : [];
    const inactiveSuggested = suggested.filter((j) => !geoPrefs.activeJourneyIds.includes(j.id));

    const suggestHtml = inactiveSuggested.length
      ? `
        <div class="mrp-suggest-banner">
          <span><strong>Viagem ligada a este capítulo:</strong> ${escapeHtml(inactiveSuggested.map((j) => j.shortName).join(', '))}</span>
          <button type="button" class="mrp-btn-primary-sm" data-mrp-activate-suggested="1">Ativar no mapa</button>
        </div>
      `
      : '';

    const layersBarHtml = `
      <div class="mrp-layer-toggles">
        <button type="button" class="mrp-toggle-chip${geoPrefs.showProvinces ? ' is-active' : ''}" data-mrp-toggle="provinces">
          <span>${geoPrefs.showProvinces ? '&#9745;' : '&#9744;'}</span>
          <span>Províncias Romanas</span>
        </button>
        <button type="button" class="mrp-toggle-chip${geoPrefs.showRoads ? ' is-active' : ''}" data-mrp-toggle="roads">
          <span>${geoPrefs.showRoads ? '&#9745;' : '&#9744;'}</span>
          <span>Estradas Antigas</span>
        </button>
        <button type="button" class="mrp-toggle-chip${geoPrefs.showLinkedAreas ? ' is-active' : ''}" data-mrp-toggle="linkedAreas">
          <span>${geoPrefs.showLinkedAreas ? '&#9745;' : '&#9744;'}</span>
          <span>Áreas Linked Places</span>
        </button>
      </div>
    `;

    const journeyCardsHtml = `
      <div class="mrp-journey-grid">
        ${journeys.map((j) => {
          const isAct = geoPrefs.activeJourneyIds.includes(j.id);
          return `
            <button type="button" class="mrp-journey-card${isAct ? ' is-active' : ''}" style="--mrp-color:${escapeHtml(j.color)};" data-mrp-journey="${escapeHtml(j.id)}">
              <div class="mrp-journey-head">
                <span class="mrp-journey-name">${escapeHtml(j.name)}</span>
                <span class="mrp-journey-badge">${isAct ? 'ON' : `${j.stops.length} par.`}</span>
              </div>
              <div class="mrp-journey-sub">${escapeHtml(j.period)} • ${escapeHtml(j.actsRange)}</div>
            </button>
          `;
        }).join('')}
      </div>
    `;

    const legendHtml = `
      <div class="mrp-legend-row">
        <span><span class="mrp-legend-line"></span>Trecho terrestre</span>
        <span><span class="mrp-legend-line mrp-legend-line--sea"></span>Travessia marítima</span>
        <span><span class="mrp-legend-line mrp-legend-line--road mrp-legend-line--sea"></span>Estrada romana</span>
      </div>
    `;

    const activeJourney = inspectedJourneyId ? getPaulJourneyById(inspectedJourneyId) : null;
    let tourHtml = '';

    if (activeJourney && Array.isArray(activeJourney.stops) && activeJourney.stops.length) {
      const stopIdx = Math.max(0, Math.min(inspectedStopIndex, activeJourney.stops.length - 1));
      const stop = activeJourney.stops[stopIdx];
      const modeLabel = stop.mode === 'sea'
        ? '⚓ Chegada por mar'
        : (stop.mode === 'land' ? '🥾 Chegada por terra' : '🚩 Ponto de partida');

      const actsChips = (stop.acts || []).map((ref) => (
        `<button type="button" class="mrp-ref-chip" data-mrp-ref="${ref.book}:${ref.chapter}:${ref.verse}">&#128214; ${escapeHtml(ref.label)}</button>`
      )).join('');

      const writtenHereChips = (stop.lettersWrittenHere || []).map((ref) => (
        `<button type="button" class="mrp-letter-chip" data-mrp-ref="${ref.book}:${ref.chapter}:${ref.verse}">&#9993; Escrita aqui: ${escapeHtml(ref.label)}</button>`
      )).join('');

      const addressedChips = (stop.lettersAddressed || []).map((ref) => (
        `<button type="button" class="mrp-letter-chip" data-mrp-ref="${ref.book}:${ref.chapter}:${ref.verse}">&#128220; Carta à igreja: ${escapeHtml(ref.label)}</button>`
      )).join('');

      const companionsChips = (activeJourney.companions || []).map((c, idx) => (
        `<button type="button" class="mrp-person-chip" data-mrp-companion-idx="${idx}" title="${escapeHtml(c.note || '')}">&#128100; ${escapeHtml(c.name)}</button>`
      )).join('');

      const journeyLettersChips = (activeJourney.lettersWritten || []).map((ref) => (
        `<button type="button" class="mrp-letter-chip" data-mrp-ref="${ref.book}:${ref.chapter}:${ref.verse}">&#9993; ${escapeHtml(ref.label)}</button>`
      )).join('');

      const stopsStrip = activeJourney.stops.map((st, idx) => (
        `<button type="button" class="mrp-stop-pill${idx === stopIdx ? ' is-active' : ''}" style="--mrp-color:${escapeHtml(activeJourney.color)};" data-mrp-stop-idx="${idx}">` +
          `${st.seq}. ${escapeHtml(st.name)}` +
        '</button>'
      )).join('');

      tourHtml = `
        <div class="mrp-tour-box" style="border-top:3px solid ${escapeHtml(activeJourney.color)};">
          <div class="mrp-tour-head">
            <div>
              <strong style="font-size:13.5px;">${escapeHtml(activeJourney.name)}</strong>
              <span style="font-size:11.5px;color:var(--map-muted);margin-left:6px;">${escapeHtml(activeJourney.period)}</span>
            </div>
            <div class="mrp-tour-nav">
              <button type="button" class="mrp-btn-sm" id="mrp-prev-stop"${stopIdx <= 0 ? ' disabled' : ''}>&lsaquo; Ant.</button>
              <span style="font-size:11.5px;font-weight:700;">${stopIdx + 1}/${activeJourney.stops.length}</span>
              <button type="button" class="mrp-btn-sm" id="mrp-next-stop"${stopIdx >= activeJourney.stops.length - 1 ? ' disabled' : ''}>Próx. &rsaquo;</button>
              <button type="button" class="mrp-btn-sm" id="mrp-fit-journey">Ver rota</button>
            </div>
          </div>

          <div class="mrp-stops-strip" id="mrp-stops-strip">${stopsStrip}</div>

          <div class="mrp-stop-detail">
            <div class="mrp-stop-title">
              <span>${stop.seq}. ${escapeHtml(stop.name)}</span>
              <span class="mrp-journey-badge">${escapeHtml(stop.province || 'Império Romano')}</span>
              <span class="mrp-journey-badge">${escapeHtml(modeLabel)}</span>
            </div>
            <div class="mrp-stop-note">${escapeHtml(stop.note || '')}</div>
            ${(actsChips || writtenHereChips || addressedChips)
              ? `<div class="mrp-chips-row">${actsChips}${writtenHereChips}${addressedChips}</div>`
              : ''}
            <div class="mrp-chips-row">
              <button type="button" class="mrp-btn-sm" id="mrp-focus-stop-place">&#128205; Ficha e mapa desta cidade</button>
            </div>
          </div>

          ${companionsChips ? `
            <div>
              <div class="mrp-sec-lbl" style="margin-bottom:4px;">Companheiros desta viagem</div>
              <div class="mrp-chips-row">${companionsChips}</div>
            </div>
          ` : ''}

          ${journeyLettersChips ? `
            <div>
              <div class="mrp-sec-lbl" style="margin-bottom:4px;">Cartas ligadas a esta viagem</div>
              <div class="mrp-chips-row">${journeyLettersChips}</div>
            </div>
          ` : ''}
        </div>
      `;
    }

    return `
      ${suggestHtml}
      ${layersBarHtml}
      ${journeyCardsHtml}
      ${legendHtml}
      ${tourHtml}
    `;
  }

  function renderOfflineTabHtml() {
    if (!offlineStatus) {
      return '<div style="padding:10px;font-size:13px;color:var(--map-muted);">Verificando armazenamento offline do dispositivo...</div>';
    }

    if (!offlineStatus.supported) {
      return '<div style="padding:10px;font-size:13px;color:var(--map-muted);">Armazenamento IndexedDB indisponível neste ambiente.</div>';
    }

    const storageSummaryHtml = `
      <div class="mrp-storage-summary">
        <div>
          <strong>Armazenamento local salvo:</strong> ${escapeHtml(offlineStatus.formattedTotal)}
          ${offlineStatus.cachedMediaCount > 0 ? ` • ${offlineStatus.cachedMediaCount} imagem(ns) (${escapeHtml(offlineStatus.cachedMediaFormatted)})` : ''}
        </div>
        ${offlineStatus.totalBytes > 0
          ? '<button type="button" class="mrp-btn-danger-sm" id="mrp-clear-all-offline">Limpar tudo</button>'
          : ''}
      </div>
    `;

    const packagesHtml = offlineStatus.packages.map((pkg) => {
      const dl = downloadingIds.get(pkg.id);
      const statusText = dl
        ? (dl.percent !== null ? `Baixando ${dl.percent}%` : `Baixando ${formatBytes(dl.receivedBytes)}...`)
        : (pkg.downloaded ? `Salvo • ${pkg.sizeLabel}` : `Online • ${pkg.approxSize}`);
      const savedDate = pkg.savedAt ? `Salvo em ${formatSavedDate(pkg.savedAt)}` : '';

      return `
        <div class="mrp-pkg-card">
          <div class="mrp-pkg-top">
            <div>
              <div class="mrp-pkg-title">${escapeHtml(pkg.title)}</div>
              <div class="mrp-pkg-sub">${escapeHtml(pkg.subtitle)}${savedDate ? ` (${escapeHtml(savedDate)})` : ''}</div>
            </div>
            <span class="mrp-pkg-status${pkg.downloaded && !dl ? ' is-saved' : ''}">${escapeHtml(statusText)}</span>
          </div>
          ${dl ? `
            <div class="mrp-progress-bar">
              <div class="mrp-progress-fill" style="width:${dl.percent !== null ? dl.percent : 65}%;"></div>
            </div>
          ` : ''}
          <div class="mrp-chips-row">
            <button type="button" class="mrp-btn-primary-sm" data-mrp-dl-pkg="${escapeHtml(pkg.id)}"${dl ? ' disabled' : ''}>
              ${pkg.downloaded ? 'Atualizar' : 'Baixar e salvar offline'}
            </button>
            ${pkg.downloaded && !dl
              ? `<button type="button" class="mrp-btn-danger-sm" data-mrp-rm-pkg="${escapeHtml(pkg.id)}">Remover</button>`
              : ''}
          </div>
        </div>
      `;
    }).join('');

    const customListHtml = offlineStatus.customGeoLayers.length
      ? `
        <div class="mrp-pkg-card">
          <div class="mrp-sec-lbl">Camadas GeoJSON importadas (${offlineStatus.customGeoLayers.length})</div>
          ${offlineStatus.customGeoLayers.map((rec) => {
            const isOn = activeCustomKeys.has(rec.key);
            return `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 0;border-top:1px solid var(--border-color, rgba(0,0,0,0.08));">
                <button type="button" class="mrp-toggle-chip${isOn ? ' is-active' : ''}" data-mrp-custom-toggle="${escapeHtml(rec.key)}">
                  <span>${isOn ? '&#9745;' : '&#9744;'}</span>
                  <span>${escapeHtml(rec.title)} (${escapeHtml(formatBytes(rec.sizeBytes))})</span>
                </button>
                <button type="button" class="mrp-btn-danger-sm" data-mrp-custom-rm="${escapeHtml(rec.key)}">Remover</button>
              </div>
            `;
          }).join('')}
        </div>
      `
      : '';

    const customFormHtml = `
      <form class="mrp-custom-form" id="mrp-custom-geojson-form">
        <div class="mrp-sec-lbl">Baixar e salvar outra camada GeoJSON por URL</div>
        <input type="text" class="map-text-input" id="mrp-custom-title" placeholder="Nome da camada (ex.: Império Romano 117 d.C.)" autocomplete="off" />
        <div class="map-drawer-row">
          <input type="url" class="map-text-input" id="mrp-custom-url" placeholder="https://.../camada.geojson" autocomplete="off" spellcheck="false" />
          <button type="submit" class="mrp-btn-primary-sm" id="mrp-custom-submit">Baixar</button>
        </div>
      </form>
    `;

    return `
      ${storageSummaryHtml}
      ${packagesHtml}
      ${customListHtml}
      ${customFormHtml}
    `;
  }

  function renderRoutesDrawer(drawerEl) {
    if (!drawerEl) return;
    lastDrawerEl = drawerEl;

    const savedCount = offlineStatus
      ? offlineStatus.packages.filter((p) => p.downloaded).length + offlineStatus.customGeoLayers.length
      : 0;

    drawerEl.innerHTML = `
      <div class="mrp-tabs">
        <button type="button" class="mrp-tab-btn${drawerTab === 'journeys' ? ' is-active' : ''}" data-mrp-tab="journeys">
          &#128506; Viagens de Paulo (${geoPrefs.activeJourneyIds.length}/4)
        </button>
        <button type="button" class="mrp-tab-btn${drawerTab === 'offline' ? ' is-active' : ''}" data-mrp-tab="offline">
          &#11015; Dados Offline${savedCount > 0 ? ` (${savedCount})` : ''}
        </button>
      </div>
      <div class="mrp-scroll" id="mrp-scroll-body">
        ${drawerTab === 'offline' ? renderOfflineTabHtml() : renderJourneysTabHtml()}
      </div>
    `;

    drawerEl.querySelectorAll('[data-mrp-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        drawerTab = btn.getAttribute('data-mrp-tab') || 'journeys';
        if (drawerTab === 'offline') {
          refreshOfflineStatusAndRedraw();
        }
        renderRoutesDrawer(drawerEl);
      });
    });

    if (drawerTab === 'journeys') {
      drawerEl.querySelector('[data-mrp-activate-suggested]')?.addEventListener('click', () => {
        const markerInfo = getMarkerInfo();
        const suggested = markerInfo && markerInfo.book
          ? findJourneysForChapter(markerInfo.book, markerInfo.chapter)
          : [];
        if (suggested.length) {
          activateJourneyStop(suggested[0].id, 0, { fitStop: false });
          fitMapToJourney(suggested[0]);
          renderRoutesDrawer(drawerEl);
        }
      });

      drawerEl.querySelectorAll('[data-mrp-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const kind = btn.getAttribute('data-mrp-toggle');
          if (kind === 'provinces') toggleProvinces();
          else if (kind === 'roads') toggleRoads();
          else if (kind === 'linkedAreas') toggleLinkedAreas();
          renderRoutesDrawer(drawerEl);
        });
      });

      drawerEl.querySelectorAll('[data-mrp-journey]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const jId = btn.getAttribute('data-mrp-journey');
          if (!jId) return;
          toggleJourney(jId, { fitBounds: true });
          renderRoutesDrawer(drawerEl);
        });
      });

      const activeJourney = inspectedJourneyId ? getPaulJourneyById(inspectedJourneyId) : null;
      if (activeJourney) {
        drawerEl.querySelector('#mrp-prev-stop')?.addEventListener('click', () => {
          activateJourneyStop(activeJourney.id, Math.max(0, inspectedStopIndex - 1), { fitStop: true });
          renderRoutesDrawer(drawerEl);
        });
        drawerEl.querySelector('#mrp-next-stop')?.addEventListener('click', () => {
          activateJourneyStop(activeJourney.id, Math.min(activeJourney.stops.length - 1, inspectedStopIndex + 1), { fitStop: true });
          renderRoutesDrawer(drawerEl);
        });
        drawerEl.querySelector('#mrp-fit-journey')?.addEventListener('click', () => {
          fitMapToJourney(activeJourney);
          onCloseDrawer();
        });
        drawerEl.querySelectorAll('[data-mrp-stop-idx]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = Number(btn.getAttribute('data-mrp-stop-idx'));
            activateJourneyStop(activeJourney.id, idx, { fitStop: true });
            renderRoutesDrawer(drawerEl);
          });
        });
        drawerEl.querySelector('#mrp-focus-stop-place')?.addEventListener('click', () => {
          const stop = activeJourney.stops[inspectedStopIndex];
          if (!stop || typeof onJumpToPlace !== 'function') return;
          onCloseDrawer();
          onJumpToPlace({
            name: stop.name.replace(/\s*\(Retorno\)\s*$/i, '').trim(),
            nameEn: stop.nameEn || stop.name,
            lat: stop.lat,
            lng: stop.lng,
            info: stop.note || ''
          });
        });
        drawerEl.querySelectorAll('[data-mrp-companion-idx]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = Number(btn.getAttribute('data-mrp-companion-idx'));
            const comp = activeJourney.companions && activeJourney.companions[idx];
            if (comp) openCompanionPerson(comp);
          });
        });
        drawerEl.querySelectorAll('[data-mrp-ref]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const raw = btn.getAttribute('data-mrp-ref') || '';
            const [b, c, v] = raw.split(':').map(Number);
            if (b > 0 && c > 0 && typeof onOpenBibleRef === 'function') {
              onOpenBibleRef({ book: b, chapter: c, verse: v || 1 });
            }
          });
        });
      }
      return;
    }

    // Eventos da sub-aba Offline / Downloads
    if (!offlineStatus) {
      refreshOfflineStatusAndRedraw();
      return;
    }

    drawerEl.querySelector('#mrp-clear-all-offline')?.addEventListener('click', async () => {
      await clearAllOfflineGeoData();
      activeCustomKeys.clear();
      renderLinkedAreasOnMap();
      renderCustomGeoLayersOnMap();
      eventBus.emit(EVENTS.TOAST, 'Cache offline limpo com sucesso.');
      await refreshOfflineStatusAndRedraw();
    });

    drawerEl.querySelectorAll('[data-mrp-dl-pkg]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pkgId = btn.getAttribute('data-mrp-dl-pkg');
        if (!pkgId || downloadingIds.has(pkgId)) return;

        downloadingIds.set(pkgId, { percent: 0, receivedBytes: 0 });
        renderRoutesDrawer(drawerEl);

        try {
          let lastUiPaint = 0;
          const res = await downloadGeoPackage(pkgId, {
            onProgress: (prog) => {
              downloadingIds.set(pkgId, prog);
              const now = Date.now();
              if (now - lastUiPaint > 220) {
                lastUiPaint = now;
                if (!destroyed && lastDrawerEl && drawerTab === 'offline') {
                  renderRoutesDrawer(lastDrawerEl);
                }
              }
            }
          });
          downloadingIds.delete(pkgId);
          eventBus.emit(EVENTS.TOAST, `Pacote salvo offline (${formatBytes(res.sizeBytes)}).`);
          if (pkgId === 'openbible_geom' || pkgId === 'lpf_full') {
            if (!geoPrefs.showLinkedAreas) {
              geoPrefs = saveGeoLayersPrefs({ showLinkedAreas: true });
            }
            renderLinkedAreasOnMap();
          }
          onStateChanged();
          await refreshOfflineStatusAndRedraw();
        } catch (err) {
          downloadingIds.delete(pkgId);
          eventBus.emit(EVENTS.TOAST, err && err.message ? err.message : 'Falha no download.');
          if (!destroyed && lastDrawerEl) renderRoutesDrawer(lastDrawerEl);
        }
      });
    });

    drawerEl.querySelectorAll('[data-mrp-rm-pkg]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pkgId = btn.getAttribute('data-mrp-rm-pkg');
        if (!pkgId) return;
        await removeGeoPackage(pkgId);
        renderLinkedAreasOnMap();
        eventBus.emit(EVENTS.TOAST, 'Pacote removido do armazenamento local.');
        onStateChanged();
        await refreshOfflineStatusAndRedraw();
      });
    });

    drawerEl.querySelectorAll('[data-mrp-custom-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-mrp-custom-toggle');
        if (!key) return;
        if (activeCustomKeys.has(key)) activeCustomKeys.delete(key);
        else activeCustomKeys.add(key);
        renderCustomGeoLayersOnMap();
        onStateChanged();
        renderRoutesDrawer(drawerEl);
      });
    });

    drawerEl.querySelectorAll('[data-mrp-custom-rm]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.getAttribute('data-mrp-custom-rm');
        if (!key) return;
        activeCustomKeys.delete(key);
        await removeCustomGeoJsonLayer(key);
        renderCustomGeoLayersOnMap();
        eventBus.emit(EVENTS.TOAST, 'Camada GeoJSON removida.');
        onStateChanged();
        await refreshOfflineStatusAndRedraw();
      });
    });

    drawerEl.querySelector('#mrp-custom-geojson-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const titleInp = drawerEl.querySelector('#mrp-custom-title');
      const urlInp = drawerEl.querySelector('#mrp-custom-url');
      const submitBtn = drawerEl.querySelector('#mrp-custom-submit');
      const url = urlInp ? urlInp.value.trim() : '';
      const title = titleInp ? titleInp.value.trim() : '';
      if (!url) return;

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Baixando...';
      }
      try {
        const res = await importCustomGeoJsonUrl(url, title);
        activeCustomKeys.add(res.key);
        await renderCustomGeoLayersOnMap();
        eventBus.emit(EVENTS.TOAST, `Camada salva offline (${formatBytes(res.sizeBytes)}).`);
        onStateChanged();
        await refreshOfflineStatusAndRedraw();
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, err && err.message ? err.message : 'Erro ao importar GeoJSON.');
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Baixar';
        }
      }
    });
  }

  function renderLayersMenuExtras(containerEl) {
    if (!containerEl) return;
    const section = document.createElement('div');
    section.innerHTML = `
      <div class="map-layers-heading" style="margin-top:6px;">Império Romano e GeoJSON</div>
      <button type="button" class="map-layer-opt${geoPrefs.showProvinces ? ' is-active' : ''}" data-mrp-pop-toggle="provinces">
        <span>${geoPrefs.showProvinces ? '&#9745;' : '&#9744;'}</span>
        <span>Províncias Romanas (séc. I)</span>
      </button>
      <button type="button" class="map-layer-opt${geoPrefs.showRoads ? ' is-active' : ''}" data-mrp-pop-toggle="roads">
        <span>${geoPrefs.showRoads ? '&#9745;' : '&#9744;'}</span>
        <span>Estradas Romanas antigas</span>
      </button>
      <button type="button" class="map-layer-opt${geoPrefs.showLinkedAreas ? ' is-active' : ''}" data-mrp-pop-toggle="linkedAreas">
        <span>${geoPrefs.showLinkedAreas ? '&#9745;' : '&#9744;'}</span>
        <span>Áreas Linked Places / OpenBible</span>
      </button>
    `;

    section.querySelectorAll('[data-mrp-pop-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.getAttribute('data-mrp-pop-toggle');
        if (kind === 'provinces') toggleProvinces();
        else if (kind === 'roads') toggleRoads();
        else if (kind === 'linkedAreas') toggleLinkedAreas();
      });
    });

    containerEl.appendChild(section);
  }

  function destroy() {
    destroyed = true;
    provincesLayer = clearLayerGroup(provincesLayer);
    roadsLayer = clearLayerGroup(roadsLayer);
    linkedAreasLayer = clearLayerGroup(linkedAreasLayer);
    customGeoLayer = clearLayerGroup(customGeoLayer);
    routesLayer = clearLayerGroup(routesLayer);
    lastDrawerEl = null;
  }

  return {
    init,
    getPrefs,
    getActiveSummary,
    toggleProvinces,
    toggleRoads,
    toggleLinkedAreas,
    toggleJourney,
    activateJourneyStop,
    syncAllLeafletLayers,
    renderRoutesDrawer,
    renderLayersMenuExtras,
    destroy
  };
}

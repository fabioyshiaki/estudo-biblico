import { eventBus, EVENTS } from '../core/events.js';
import { searchPeople } from '../formats/people-service.js';
import { formatBytes } from '../formats/offline-cache.js';
import {
  ensureAllGeoLayersLoaded,
  getSavedGeoLayersPrefs,
  saveGeoLayersPrefs,
  getRouteEras,
  getAllJourneys,
  getPaulJourneyById,
  getPoliticalEpochs,
  getPoliticalEpochById,
  getRefugeCities,
  getAncientRoads,
  getOfflinePackagesStatus,
  downloadGeoPackage,
  removeGeoPackage,
  importCustomGeoJsonUrl,
  getCustomGeoJsonData,
  removeCustomGeoJsonLayer,
  clearAllOfflineGeoData,
  findJourneysForChapter,
  computeJourneySegmentStats,
  computeJourneyTotalStats
} from '../formats/geo-layers-service.js';
import { fetchGoogleMapsElevationProfile } from '../ai/google-cloud-services.js';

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
      padding: 7px 8px;
      border-radius: 8px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.14));
      background: var(--bg-main, #ffffff);
      color: var(--text-main, #1f242b);
      font-size: 12px;
      font-weight: 700;
      white-space: nowrap;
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
      max-height: min(48vh, 410px);
      padding-right: 2px;
      -webkit-overflow-scrolling: touch;
    }
    .mrp-era-bar {
      display: flex;
      align-items: center;
      flex-wrap: nowrap;
      flex-shrink: 0;
      gap: 6px;
      min-height: 36px;
      overflow-x: auto;
      overflow-y: hidden;
      padding: 2px 0 4px;
      -webkit-overflow-scrolling: touch;
      scrollbar-width: none;
    }
    .mrp-era-bar::-webkit-scrollbar {
      display: none;
    }
    .mrp-era-chip {
      display: inline-flex;
      align-items: center;
      flex-shrink: 0;
      gap: 4px;
      min-height: 28px;
      padding: 4px 10px;
      border-radius: 999px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.16));
      background: var(--bg-main, #ffffff);
      color: var(--text-main, #1f242b);
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
      cursor: pointer;
    }
    .mrp-era-chip.is-active {
      border-color: #2561a0;
      background: #2561a0;
      color: #ffffff;
    }
    [data-theme="dark"] .mrp-era-chip.is-active {
      border-color: #6ea8e8;
      background: #2d6cb0;
      color: #ffffff;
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
      font-size: 12.8px;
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
      font-size: 11.2px;
      color: var(--map-muted, #626d7a);
      line-height: 1.3;
    }
    .mrp-trad-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 7px;
      border-radius: 6px;
      border: 1px solid rgba(217, 119, 6, 0.36);
      background: rgba(217, 119, 6, 0.1);
      color: #9a4a06;
      font-size: 11px;
      font-weight: 600;
    }
    [data-theme="dark"] .mrp-trad-badge {
      border-color: rgba(251, 191, 36, 0.4);
      background: rgba(251, 191, 36, 0.14);
      color: #fcd34d;
    }
    .mrp-dist-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 7px;
      border-radius: 6px;
      border: 1px solid rgba(15, 118, 110, 0.3);
      background: rgba(15, 118, 110, 0.08);
      color: #0f766e;
      font-size: 11px;
      font-weight: 600;
    }
    [data-theme="dark"] .mrp-dist-pill {
      border-color: rgba(94, 234, 212, 0.36);
      background: rgba(94, 234, 212, 0.12);
      color: #5eead4;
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
      gap: 10px;
      flex-wrap: wrap;
      font-size: 11px;
      color: var(--map-muted, #66707d);
    }
    .mrp-legend-line {
      display: inline-block;
      width: 20px;
      height: 0;
      border-top: 2.5px solid #2561a0;
      vertical-align: middle;
      margin-right: 4px;
    }
    .mrp-legend-line--sea {
      border-top-style: dashed;
    }
    .mrp-legend-line--trad {
      border-top-style: dotted;
      border-top-color: #dc2626;
    }
    .mrp-legend-line--road {
      border-top-color: #9b5926;
    }
    .mrp-epoch-card {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 9px 11px;
      border-radius: 10px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.12));
      background: var(--bg-main, #ffffff);
      color: var(--text-main, #1f242b);
      text-align: left;
      cursor: pointer;
    }
    .mrp-epoch-card.is-active {
      border-color: #1f7a5a;
      background: rgba(31, 122, 90, 0.09);
    }
    [data-theme="dark"] .mrp-epoch-card.is-active {
      border-color: rgba(123, 216, 180, 0.5);
      background: rgba(123, 216, 180, 0.12);
    }

    /* Marcadores Leaflet das paradas, Cidades de Refúgio e rótulos de territórios */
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
    .mrp-refuge-marker {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 24px;
      border-radius: 6px;
      border: 2px solid #ffffff;
      background: #0f766e;
      color: #ffffff;
      font-size: 12px;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
    }
    .mrp-prov-label {
      background: rgba(255, 255, 255, 0.8);
      border: 1px solid rgba(0, 0, 0, 0.15);
      border-radius: 5px;
      padding: 1px 5px;
      font-size: 10px;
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
  let drawerTab = 'journeys'; // 'journeys' | 'epochs' | 'offline'
  let selectedEra = 'all';
  let eraBarScrollLeft = 0;
  let inspectedJourneyId = geoPrefs.activeJourneyIds[0] || '';
  let inspectedStopIndex = 0;

  let activeCustomKeys = new Set();
  let downloadingIds = new Map();
  let offlineStatus = null;
  let lastDrawerEl = null;

  // Grupos de camadas Leaflet
  let epochLayer = null;
  let refugeLayer = null;
  let roadsLayer = null;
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
    const hasEpoch = Boolean(geoPrefs.activeEpochId);
    return {
      activeJourneyCount: geoPrefs.activeJourneyIds.length,
      activeEpochId: geoPrefs.activeEpochId || '',
      showProvinces: hasEpoch,
      showRefugeCities: Boolean(geoPrefs.showRefugeCities),
      showRoads: Boolean(geoPrefs.showRoads),
      roadsEra: geoPrefs.roadsEra || 'all',
      showLinkedAreas: false,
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

  // ==========================================================================
  // RENDERIZAÇÃO DAS CAMADAS NO LEAFLET
  // ==========================================================================

  function renderPoliticalEpochOnMap() {
    const map = getLeafletMap();
    epochLayer = clearLayerGroup(epochLayer);
    if (!map || !window.L || !geoPrefs.activeEpochId) return;

    const epoch = getPoliticalEpochById(geoPrefs.activeEpochId);
    const territories = epoch && Array.isArray(epoch.territories) ? epoch.territories : [];
    if (!territories.length) return;

    epochLayer = window.L.layerGroup().addTo(map);
    for (const terr of territories) {
      if (!Array.isArray(terr.polygon) || terr.polygon.length < 3) continue;
      const poly = window.L.polygon(terr.polygon, {
        color: terr.color || '#64748b',
        weight: 1.6,
        opacity: 0.78,
        fillColor: terr.color || '#64748b',
        fillOpacity: 0.16
      });
      const tipBits = [`<strong>${escapeHtml(terr.name)}</strong>`];
      if (terr.capital) tipBits.push(`Sede/Ref.: ${escapeHtml(terr.capital)}`);
      if (terr.note) tipBits.push(`<span style="font-size:11px;">${escapeHtml(terr.note)}</span>`);
      poly.bindTooltip(tipBits.join('<br>'), { sticky: true });
      poly.addTo(epochLayer);

      if (Array.isArray(terr.labelAt) && terr.labelAt.length === 2) {
        const lbl = window.L.marker(terr.labelAt, {
          interactive: false,
          icon: window.L.divIcon({
            className: '',
            html: `<div class="mrp-prov-label">${escapeHtml(terr.name)}</div>`,
            iconSize: null
          })
        });
        lbl.addTo(epochLayer);
      }
    }
  }

  function renderRefugeCitiesOnMap() {
    const map = getLeafletMap();
    refugeLayer = clearLayerGroup(refugeLayer);
    if (!map || !window.L || !geoPrefs.showRefugeCities) return;

    const cities = getRefugeCities();
    if (!cities.length) return;

    refugeLayer = window.L.layerGroup().addTo(map);
    for (const city of cities) {
      if (!Number.isFinite(city.lat) || !Number.isFinite(city.lng)) continue;
      const marker = window.L.marker([city.lat, city.lng], {
        zIndexOffset: 740,
        icon: window.L.divIcon({
          className: '',
          html: '<div class="mrp-refuge-marker">R</div>',
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        })
      });
      marker.bindTooltip(
        `<strong>Cidade de Refúgio: ${escapeHtml(city.name)}</strong><br>${escapeHtml(city.tribe)} • ${escapeHtml(city.side)}`,
        { direction: 'top', offset: [0, -10] }
      );

      const popupHtml = `
        <div style="font-size:12.5px;max-width:230px;">
          <div style="font-weight:700;color:#0f766e;">Cidade de Refúgio (Js 20)</div>
          <div style="font-weight:700;font-size:13.5px;margin:2px 0;">${escapeHtml(city.name)}</div>
          <div style="font-size:11.5px;opacity:0.78;">Tribo: ${escapeHtml(city.tribe)} • ${escapeHtml(city.side)}</div>
          <div style="margin-top:4px;line-height:1.38;">${escapeHtml(city.note || '')}</div>
          ${city.ref && typeof onOpenBibleRef === 'function'
            ? `<button type="button" class="mrp-ref-chip" data-refuge-ref="1" style="margin-top:6px;">Abrir ${escapeHtml(city.ref.label)}</button>`
            : ''}
        </div>
      `;
      marker.bindPopup(popupHtml);
      marker.on('popupopen', (e) => {
        const btn = e.popup && e.popup.getElement && e.popup.getElement().querySelector('[data-refuge-ref]');
        if (btn && city.ref && typeof onOpenBibleRef === 'function') {
          btn.addEventListener('click', () => onOpenBibleRef(city.ref));
        }
      });
      marker.addTo(refugeLayer);
    }
  }

  function renderRoadsOnMap() {
    const map = getLeafletMap();
    roadsLayer = clearLayerGroup(roadsLayer);
    if (!map || !window.L || !geoPrefs.showRoads) return;

    const roads = getAncientRoads({ era: geoPrefs.roadsEra || 'all' });
    if (!roads.length) return;

    roadsLayer = window.L.layerGroup().addTo(map);
    for (const road of roads) {
      if (!Array.isArray(road.coords) || road.coords.length < 2) continue;
      const isOt = road.era === 'ot';
      const line = window.L.polyline(road.coords, {
        color: isOt ? '#854d0e' : '#9b5926',
        weight: isOt ? 3.0 : 2.6,
        opacity: 0.84,
        dashArray: isOt ? '6, 5' : '3, 5'
      });
      line.bindTooltip(
        `<strong>${escapeHtml(road.name)}</strong>` +
        `<br><span style="font-size:10.5px;opacity:0.8;">${isOt ? 'Rota do Antigo Testamento' : 'Estrada Romana (NT)'}</span>` +
        (road.note ? `<br><span style="font-size:11px;">${escapeHtml(road.note)}</span>` : ''),
        { sticky: true }
      );
      line.addTo(roadsLayer);
    }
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
      const isTraditional = Boolean(journey.isTraditional);

      for (let i = 1; i < stops.length; i++) {
        const prev = stops[i - 1];
        const cur = stops[i];
        if (!Number.isFinite(prev.lat) || !Number.isFinite(cur.lat)) continue;

        const isSea = cur.mode === 'sea';
        const segStats = computeJourneySegmentStats(prev, cur);
        const dashArray = isSea ? '8, 7' : (isTraditional ? '3, 7' : null);

        const seg = window.L.polyline([[prev.lat, prev.lng], [cur.lat, cur.lng]], {
          color,
          weight: isSea ? 3.0 : (isTraditional ? 3.2 : 3.8),
          opacity: isTraditional ? 0.78 : 0.88,
          dashArray
        });

        const distTag = segStats ? ` • ${segStats.routeKmLabel} (${segStats.primaryTimeLabel})` : '';
        seg.bindTooltip(
          `${escapeHtml(journey.shortName)} • ${isSea ? 'Mar' : 'Terra'}: ${escapeHtml(prev.name)} &rarr; ${escapeHtml(cur.name)}${escapeHtml(distTag)}`,
          { sticky: true }
        );
        seg.addTo(routesLayer);
      }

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

        const refsTxt = Array.isArray(stop.acts) && stop.acts.length
          ? stop.acts.map((a) => a.label).join(', ')
          : '';
        marker.bindTooltip(
          `<strong>${stop.seq}. ${escapeHtml(stop.name)}</strong>` +
          (refsTxt ? ` (${escapeHtml(refsTxt)})` : ''),
          { direction: 'top', offset: [0, -10] }
        );

        marker.on('click', () => {
          inspectedJourneyId = journey.id;
          inspectedStopIndex = idx;
          renderJourneysOnMap();
          if (lastDrawerEl && !lastDrawerEl.classList.contains('hidden')) {
            renderRoutesDrawer(lastDrawerEl);
          } else {
            const firstRef = Array.isArray(stop.acts) && stop.acts[0] ? stop.acts[0] : null;
            const prevStop = idx > 0 ? stops[idx - 1] : null;
            const segStats = prevStop ? computeJourneySegmentStats(prevStop, stop) : null;
            const popupHtml = `
              <div style="font-size:12.5px;max-width:250px;">
                <div style="font-weight:700;color:${escapeHtml(color)};">${escapeHtml(journey.shortName)} • #${stop.seq}</div>
                <div style="font-weight:700;font-size:13.5px;margin:2px 0;">${escapeHtml(stop.name)}</div>
                <div style="font-size:11.5px;opacity:0.78;">${escapeHtml(stop.province || 'Região bíblica')}${refsTxt ? ` • ${escapeHtml(refsTxt)}` : ''}</div>
                ${segStats ? `<div style="font-size:11px;color:#0f766e;margin-top:3px;">Trecho anterior: ${escapeHtml(segStats.routeKmLabel)} (${escapeHtml(segStats.primaryTimeLabel)})</div>` : ''}
                <div style="margin-top:4px;line-height:1.38;">${escapeHtml(stop.note || '')}</div>
                ${firstRef && typeof onOpenBibleRef === 'function'
                  ? `<button type="button" class="mrp-ref-chip" data-popup-act="1" style="margin-top:6px;">Abrir ${escapeHtml(firstRef.label)}</button>`
                  : ''}
              </div>
            `;
            marker.bindPopup(popupHtml).openPopup();
            marker.once('popupopen', (e) => {
              const btn = e.popup && e.popup.getElement && e.popup.getElement().querySelector('[data-popup-act]');
              if (btn && firstRef) {
                btn.addEventListener('click', () => {
                  onOpenBibleRef(firstRef);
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
    renderPoliticalEpochOnMap();
    renderRefugeCitiesOnMap();
    renderRoadsOnMap();
    renderCustomGeoLayersOnMap();
    renderJourneysOnMap();
  }

  // ==========================================================================
  // AÇÕES E CONTROLES DE ESTADO
  // ==========================================================================

  function fitMapToJourney(journey) {
    const map = getLeafletMap();
    if (!map || !window.L || !journey || !Array.isArray(journey.stops) || !journey.stops.length) return;
    const coords = journey.stops
      .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng))
      .map((s) => [s.lat, s.lng]);
    if (coords.length > 1) {
      map.fitBounds(coords, { padding: [36, 36], maxZoom: 8 });
    } else if (coords.length === 1) {
      map.setView(coords[0], 6, { animate: true });
    }
  }

  function fitMapToEpoch(epoch) {
    const map = getLeafletMap();
    if (!map || !window.L || !epoch || !Array.isArray(epoch.territories)) return;
    const pts = [];
    for (const t of epoch.territories) {
      for (const pair of t.polygon || []) {
        if (Array.isArray(pair) && pair.length >= 2 && Number.isFinite(pair[0]) && Number.isFinite(pair[1])) {
          pts.push([pair[0], pair[1]]);
        }
      }
    }
    if (pts.length > 2) {
      map.fitBounds(pts, { padding: [26, 26], maxZoom: 8 });
    }
  }

  function setActiveEpoch(epochId, { fitBounds = true } = {}) {
    const clean = String(epochId || '').trim();
    const nextEpoch = geoPrefs.activeEpochId === clean ? '' : clean;
    geoPrefs = saveGeoLayersPrefs({ activeEpochId: nextEpoch });
    renderPoliticalEpochOnMap();
    if (nextEpoch && fitBounds) {
      const ep = getPoliticalEpochById(nextEpoch);
      if (ep) fitMapToEpoch(ep);
    }
    onStateChanged();
  }

  function toggleProvinces() {
    setActiveEpoch(geoPrefs.activeEpochId ? '' : 'roman_empire', { fitBounds: true });
  }

  function toggleRefugeCities() {
    const next = !geoPrefs.showRefugeCities;
    geoPrefs = saveGeoLayersPrefs({ showRefugeCities: next });
    renderRefugeCitiesOnMap();
    if (next) {
      const map = getLeafletMap();
      const cities = getRefugeCities();
      if (map && window.L && cities.length > 1) {
        map.fitBounds(cities.map((c) => [c.lat, c.lng]), { padding: [40, 40], maxZoom: 8 });
      }
    }
    onStateChanged();
  }

  function toggleRoads() {
    geoPrefs = saveGeoLayersPrefs({ showRoads: !geoPrefs.showRoads });
    renderRoadsOnMap();
    onStateChanged();
  }

  function setRoadsEra(era) {
    const valid = era === 'ot' || era === 'nt' ? era : 'all';
    geoPrefs = saveGeoLayersPrefs({ roadsEra: valid, showRoads: true });
    renderRoadsOnMap();
    onStateChanged();
  }

  function toggleLinkedAreas() {
    // Camada desativada — mantido apenas para retrocompatibilidade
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

  function clearAllJourneys() {
    geoPrefs = saveGeoLayersPrefs({ activeJourneyIds: [] });
    inspectedJourneyId = '';
    inspectedStopIndex = 0;
    renderJourneysOnMap();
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
    if (selectedEra !== 'all' && journey.era && selectedEra !== journey.era) {
      selectedEra = journey.era;
    }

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

  // ==========================================================================
  // RENDERIZAÇÃO DAS 3 SUB-ABAS DA GAVETA
  // ==========================================================================

  function renderJourneysTabHtml() {
    const allList = getAllJourneys({ era: 'all' });
    const eras = getRouteEras();
    const visibleJourneys = getAllJourneys({ era: selectedEra });

    const markerInfo = getMarkerInfo();
    const suggested = markerInfo && markerInfo.book
      ? findJourneysForChapter(markerInfo.book, markerInfo.chapter)
      : [];
    const inactiveSuggested = suggested.filter((j) => !geoPrefs.activeJourneyIds.includes(j.id));

    const suggestHtml = inactiveSuggested.length
      ? `
        <div class="mrp-suggest-banner">
          <span><strong>Rota ligada a este capítulo:</strong> ${escapeHtml(inactiveSuggested.slice(0, 2).map((j) => j.shortName).join(', '))}</span>
          <button type="button" class="mrp-btn-primary-sm" data-mrp-activate-suggested="1">Ativar no mapa</button>
        </div>
      `
      : '';

    const eraChipsHtml = eras.length
      ? `
        <div class="mrp-era-bar" id="mrp-era-bar">
          <button type="button" class="mrp-era-chip${selectedEra === 'all' ? ' is-active' : ''}" data-mrp-era="all">Todas (${allList.length})</button>
          ${eras.map((er) => {
            const cnt = allList.filter((j) => j.era === er.id).length;
            if (!cnt) return '';
            return (
              `<button type="button" class="mrp-era-chip${selectedEra === er.id ? ' is-active' : ''}" data-mrp-era="${escapeHtml(er.id)}">` +
                `<span>${escapeHtml(er.icon || '')}</span>` +
                `<span>${escapeHtml(er.shortLabel || er.label)} (${cnt})</span>` +
              '</button>'
            );
          }).join('')}
        </div>
      `
      : '';

    const activeBarHtml = geoPrefs.activeJourneyIds.length > 0
      ? `
        <div class="mrp-layer-toggles" style="justify-content:space-between;">
          <span class="mrp-sec-lbl">${geoPrefs.activeJourneyIds.length} ${geoPrefs.activeJourneyIds.length === 1 ? 'rota ativa' : 'rotas ativas'} no mapa</span>
          <button type="button" class="mrp-btn-danger-sm" id="mrp-clear-journeys">Limpar rotas</button>
        </div>
      `
      : '';

    const journeyCardsHtml = `
      <div class="mrp-journey-grid">
        ${visibleJourneys.map((j) => {
          const isAct = geoPrefs.activeJourneyIds.includes(j.id);
          const tot = computeJourneyTotalStats(j);
          const rangeTxt = j.scriptureRange || j.actsRange || '';
          return `
            <button type="button" class="mrp-journey-card${isAct ? ' is-active' : ''}" style="--mrp-color:${escapeHtml(j.color)};" data-mrp-journey="${escapeHtml(j.id)}">
              <div class="mrp-journey-head">
                <span class="mrp-journey-name">${escapeHtml(j.name)}</span>
                <span class="mrp-journey-badge">${isAct ? 'ON' : `${j.stops.length} par.`}</span>
              </div>
              <div class="mrp-journey-sub">
                ${escapeHtml(j.period)}${rangeTxt ? ` • ${escapeHtml(rangeTxt)}` : ''}${tot && tot.label ? ` • ${escapeHtml(tot.label)}` : ''}
              </div>
            </button>
          `;
        }).join('')}
      </div>
    `;

    const legendHtml = `
      <div class="mrp-legend-row">
        <span><span class="mrp-legend-line"></span>Terra</span>
        <span><span class="mrp-legend-line mrp-legend-line--sea"></span>Mar</span>
        <span><span class="mrp-legend-line mrp-legend-line--trad"></span>Rota tradicional (debatida)</span>
        <span><span class="mrp-legend-line mrp-legend-line--road mrp-legend-line--sea"></span>Estrada antiga</span>
      </div>
    `;

    const activeJourney = inspectedJourneyId ? getPaulJourneyById(inspectedJourneyId) : null;
    let tourHtml = '';

    if (activeJourney && Array.isArray(activeJourney.stops) && activeJourney.stops.length) {
      const stopIdx = Math.max(0, Math.min(inspectedStopIndex, activeJourney.stops.length - 1));
      const stop = activeJourney.stops[stopIdx];
      const prevStop = stopIdx > 0 ? activeJourney.stops[stopIdx - 1] : null;
      const segStats = prevStop ? computeJourneySegmentStats(prevStop, stop) : null;
      const totStats = computeJourneyTotalStats(activeJourney);

      const modeLabel = stop.mode === 'sea'
        ? 'Chegada por mar'
        : (stop.mode === 'land' ? 'Chegada por terra' : 'Ponto de partida');

      const refsChips = (stop.acts || []).map((ref) => (
        `<button type="button" class="mrp-ref-chip" data-mrp-ref="${ref.book}:${ref.chapter}:${ref.verse}">${escapeHtml(ref.label)}</button>`
      )).join('');

      const writtenHereChips = (stop.lettersWrittenHere || []).map((ref) => (
        `<button type="button" class="mrp-letter-chip" data-mrp-ref="${ref.book}:${ref.chapter}:${ref.verse}">Escrito aqui: ${escapeHtml(ref.label)}</button>`
      )).join('');

      const addressedChips = (stop.lettersAddressed || []).map((ref) => (
        `<button type="button" class="mrp-letter-chip" data-mrp-ref="${ref.book}:${ref.chapter}:${ref.verse}">Carta à igreja: ${escapeHtml(ref.label)}</button>`
      )).join('');

      const companionsChips = (activeJourney.companions || []).map((c, idx) => (
        `<button type="button" class="mrp-person-chip" data-mrp-companion-idx="${idx}" title="${escapeHtml(c.note || '')}">${escapeHtml(c.name)}</button>`
      )).join('');

      const keyPassagesChips = (activeJourney.lettersWritten || []).map((ref) => (
        `<button type="button" class="mrp-letter-chip" data-mrp-ref="${ref.book}:${ref.chapter}:${ref.verse}">${escapeHtml(ref.label)}</button>`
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
              <span style="font-size:11.5px;color:var(--map-muted);margin-left:6px;">
                ${escapeHtml(activeJourney.period)}${totStats && totStats.label ? ` • ${escapeHtml(totStats.label)}` : ''}
              </span>
            </div>
            <div class="mrp-tour-nav">
              <button type="button" class="mrp-btn-sm" id="mrp-prev-stop"${stopIdx <= 0 ? ' disabled' : ''}>&lsaquo; Ant.</button>
              <span style="font-size:11.5px;font-weight:700;">${stopIdx + 1}/${activeJourney.stops.length}</span>
              <button type="button" class="mrp-btn-sm" id="mrp-next-stop"${stopIdx >= activeJourney.stops.length - 1 ? ' disabled' : ''}>Próx. &rsaquo;</button>
              <button type="button" class="mrp-btn-sm" id="mrp-fit-journey">Ver rota</button>
              <button type="button" class="mrp-btn-sm" id="mrp-elevation-btn" title="Ver perfil de altitude real via Google Maps Elevation API">Relevo Real</button>
            </div>
          </div>

          <div id="mrp-elevation-box" style="display:none;margin:6px 0;padding:8px 10px;border-radius:8px;border:1px solid var(--border-color, rgba(0,0,0,0.14));background:var(--bg-main, #ffffff);font-size:12px;"></div>

          ${activeJourney.isTraditional
            ? '<div><span class="mrp-trad-badge">Rota tradicional — vários acampamentos possuem hipóteses alternativas debatidas</span></div>'
            : ''}

          <div class="mrp-stops-strip" id="mrp-stops-strip">${stopsStrip}</div>

          <div class="mrp-stop-detail">
            <div class="mrp-stop-title">
              <span>${stop.seq}. ${escapeHtml(stop.name)}</span>
              <span class="mrp-journey-badge">${escapeHtml(stop.province || 'Região bíblica')}</span>
              <span class="mrp-journey-badge">${escapeHtml(modeLabel)}</span>
            </div>
            ${segStats ? `
              <div>
                <span class="mrp-dist-pill">
                  De ${escapeHtml(prevStop.name)}: ~${escapeHtml(segStats.routeKmLabel)} • ${escapeHtml(segStats.primaryTimeLabel)} (~${segStats.stadia.toLocaleString('pt-BR')} estádios)
                </span>
              </div>
            ` : ''}
            <div class="mrp-stop-note">${escapeHtml(stop.note || '')}</div>
            ${(refsChips || writtenHereChips || addressedChips)
              ? `<div class="mrp-chips-row">${refsChips}${writtenHereChips}${addressedChips}</div>`
              : ''}
            <div class="mrp-chips-row">
              <button type="button" class="mrp-btn-sm" id="mrp-focus-stop-place">Ficha e mapa desta localidade</button>
            </div>
          </div>

          ${companionsChips ? `
            <div>
              <div class="mrp-sec-lbl" style="margin-bottom:4px;">Personagens desta rota</div>
              <div class="mrp-chips-row">${companionsChips}</div>
            </div>
          ` : ''}

          ${keyPassagesChips ? `
            <div>
              <div class="mrp-sec-lbl" style="margin-bottom:4px;">Passagens e escritos ligados</div>
              <div class="mrp-chips-row">${keyPassagesChips}</div>
            </div>
          ` : ''}
        </div>
      `;
    }

    return `
      ${suggestHtml}
      <div class="mrp-layer-toggles" style="justify-content:space-between;">
        <span class="mrp-sec-lbl">Passo a passo com etapa, distância e referência</span>
        <button type="button" class="mrp-btn-primary-sm" data-mrp-guided="1">Abrir no modo guiado (42 viagens)</button>
      </div>
      ${eraChipsHtml}
      ${activeBarHtml}
      ${journeyCardsHtml}
      ${legendHtml}
      ${tourHtml}
    `;
  }

  function renderEpochsTabHtml() {
    const epochs = getPoliticalEpochs();
    const refugeCount = getRefugeCities().length;

    const epochsCardsHtml = epochs.map((ep) => {
      const isAct = geoPrefs.activeEpochId === ep.id;
      const count = Array.isArray(ep.territories) ? ep.territories.length : 0;
      return `
        <button type="button" class="mrp-epoch-card${isAct ? ' is-active' : ''}" data-mrp-epoch="${escapeHtml(ep.id)}">
          <div class="mrp-journey-head">
            <span class="mrp-journey-name">${escapeHtml(ep.name)}</span>
            <span class="mrp-journey-badge">${isAct ? 'ATIVA' : `${count} áreas`}</span>
          </div>
          <div class="mrp-journey-sub">${escapeHtml(ep.period || '')}${ep.scripture ? ` • ${escapeHtml(ep.scripture)}` : ''}</div>
          ${ep.summary ? `<div class="mrp-journey-sub">${escapeHtml(ep.summary)}</div>` : ''}
        </button>
      `;
    }).join('');

    const roadsControlsHtml = `
      <div class="mrp-pkg-card">
        <div class="mrp-sec-lbl">Estradas Comerciais e Imperiais (AT e NT)</div>
        <div class="mrp-layer-toggles">
          <button type="button" class="mrp-toggle-chip${geoPrefs.showRoads ? ' is-active' : ''}" data-mrp-toggle="roads">
            <span>${geoPrefs.showRoads ? '&#9745;' : '&#9744;'}</span>
            <span>Mostrar Estradas Antigas</span>
          </button>
          <button type="button" class="mrp-btn-sm${geoPrefs.showRoads && geoPrefs.roadsEra === 'all' ? ' mrp-btn-primary-sm' : ''}" data-mrp-road-era="all">Todas (AT+NT)</button>
          <button type="button" class="mrp-btn-sm${geoPrefs.showRoads && geoPrefs.roadsEra === 'ot' ? ' mrp-btn-primary-sm' : ''}" data-mrp-road-era="ot">Só AT (Patriarcas/Reis)</button>
          <button type="button" class="mrp-btn-sm${geoPrefs.showRoads && geoPrefs.roadsEra === 'nt' ? ' mrp-btn-primary-sm' : ''}" data-mrp-road-era="nt">Só NT (Romanas)</button>
        </div>
      </div>
    `;

    const extraLayersHtml = `
      <div class="mrp-pkg-card">
        <div class="mrp-sec-lbl">Camadas Especiais</div>
        <div class="mrp-layer-toggles">
          <button type="button" class="mrp-toggle-chip${geoPrefs.showRefugeCities ? ' is-active' : ''}" data-mrp-toggle="refuge">
            <span>${geoPrefs.showRefugeCities ? '&#9745;' : '&#9744;'}</span>
            <span>6 Cidades de Refúgio (${refugeCount || 6}, Js 20)</span>
          </button>
        </div>
      </div>
    `;

    return `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <span class="mrp-sec-lbl">Mapa Político por Época (selecione 1 por vez)</span>
        ${geoPrefs.activeEpochId ? '<button type="button" class="mrp-btn-danger-sm" id="mrp-clear-epoch">Ocultar época</button>' : ''}
      </div>
      ${epochsCardsHtml}
      ${roadsControlsHtml}
      ${extraLayersHtml}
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
          ${offlineStatus.cachedMediaCount > 0 ? ` • ${offlineStatus.cachedMediaCount} ${Number(offlineStatus.cachedMediaCount)===1?'foto':'fotos'} (${escapeHtml(offlineStatus.cachedMediaFormatted)})` : ''}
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

    const totalRoutes = getAllJourneys({ era: 'all' }).length;
    const savedCount = offlineStatus
      ? offlineStatus.packages.filter((p) => p.downloaded).length + offlineStatus.customGeoLayers.length
      : 0;
    const epochActiveObj = geoPrefs.activeEpochId ? getPoliticalEpochById(geoPrefs.activeEpochId) : null;

    drawerEl.innerHTML = `
      <div class="mrp-tabs">
        <button type="button" class="mrp-tab-btn${drawerTab === 'journeys' ? ' is-active' : ''}" data-mrp-tab="journeys">
          Rotas (${geoPrefs.activeJourneyIds.length}/${totalRoutes || 18})
        </button>
        <button type="button" class="mrp-tab-btn${drawerTab === 'epochs' ? ' is-active' : ''}" data-mrp-tab="epochs">
          Épocas${epochActiveObj ? ` (${escapeHtml(epochActiveObj.shortName)})` : ''}
        </button>
        <button type="button" class="mrp-tab-btn${drawerTab === 'offline' ? ' is-active' : ''}" data-mrp-tab="offline">
          &#11015; Offline${savedCount > 0 ? ` (${savedCount})` : ''}
        </button>
      </div>
      <div class="mrp-scroll" id="mrp-scroll-body">
        ${drawerTab === 'offline'
          ? renderOfflineTabHtml()
          : (drawerTab === 'epochs' ? renderEpochsTabHtml() : renderJourneysTabHtml())}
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
      const eraBar = drawerEl.querySelector('#mrp-era-bar');
      if (eraBar) {
        if (eraBarScrollLeft > 0) eraBar.scrollLeft = eraBarScrollLeft;
        eraBar.addEventListener('scroll', () => {
          eraBarScrollLeft = eraBar.scrollLeft;
        }, { passive: true });
        eraBar.addEventListener('click', (ev) => {
          const chip = ev.target.closest('[data-mrp-era]');
          if (!chip) return;
          eraBarScrollLeft = eraBar.scrollLeft;
          selectedEra = chip.getAttribute('data-mrp-era') || 'all';
          renderRoutesDrawer(drawerEl);
        });
      }

      drawerEl.querySelector('[data-mrp-guided]')?.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('app:open-guided-journeys'));
      });

      drawerEl.querySelector('#mrp-clear-journeys')?.addEventListener('click', () => {
        clearAllJourneys();
        renderRoutesDrawer(drawerEl);
      });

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
        drawerEl.querySelector('#mrp-elevation-btn')?.addEventListener('click', async (ev) => {
          const box = drawerEl.querySelector('#mrp-elevation-box');
          if (!box) return;
          const btn = ev.currentTarget;
          if (box.style.display === 'block' && box.getAttribute('data-loaded') === activeJourney.id) {
            box.style.display = 'none';
            return;
          }
          box.style.display = 'block';
          box.innerHTML = 'Consultando altitude real via Google Maps Elevation API...';
          btn.disabled = true;
          try {
            const pts = activeJourney.stops
              .map((st) => [Number(st.lat), Number(st.lng)])
              .filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
            const res = await fetchGoogleMapsElevationProfile(pts, { samples: 28 });
            if (!res.ok) {
              box.innerHTML = `<span style="color:#b45309;">${escapeHtml(res.reason || 'Indisponível.')}</span>`;
              return;
            }
            const span = Math.max(1, res.maxM - res.minM);
            const w = 280;
            const h = 68;
            const coords = res.points.map((p, idx) => {
              const x = res.points.length > 1 ? (idx / (res.points.length - 1)) * w : 0;
              const y = h - 6 - ((p.elevationM - res.minM) / span) * (h - 14);
              return `${x.toFixed(1)},${y.toFixed(1)}`;
            });
            const areaPath = `M0,${h} L${coords.join(' L')} L${w},${h} Z`;
            const linePath = `M${coords.join(' L')}`;
            box.setAttribute('data-loaded', activeJourney.id);
            box.innerHTML = `
              <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;margin-bottom:5px;font-weight:600;">
                <span>Perfil de Relevo Real (Google Maps)</span>
                <span style="font-variant-numeric:tabular-nums;">Mín: ${res.minM}m • Máx: ${res.maxM}m • Subida: +${res.climbM}m</span>
              </div>
              <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:72px;display:block;border-radius:6px;background:rgba(37,97,160,0.06);">
                <path d="${areaPath}" fill="rgba(37,97,160,0.22)" />
                <path d="${linePath}" fill="none" stroke="${escapeHtml(activeJourney.color || '#2561a0')}" stroke-width="2" />
              </svg>
            `;
          } finally {
            btn.disabled = false;
          }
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
            name: stop.name.replace(/\s*\([^)]*\)\s*$/i, '').trim(),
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

    if (drawerTab === 'epochs') {
      drawerEl.querySelector('#mrp-clear-epoch')?.addEventListener('click', () => {
        setActiveEpoch('', { fitBounds: false });
        renderRoutesDrawer(drawerEl);
      });

      drawerEl.querySelectorAll('[data-mrp-epoch]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const epId = btn.getAttribute('data-mrp-epoch') || '';
          setActiveEpoch(epId, { fitBounds: true });
          renderRoutesDrawer(drawerEl);
        });
      });

      drawerEl.querySelectorAll('[data-mrp-road-era]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const rEra = btn.getAttribute('data-mrp-road-era') || 'all';
          setRoadsEra(rEra);
          renderRoutesDrawer(drawerEl);
        });
      });

      drawerEl.querySelectorAll('[data-mrp-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const kind = btn.getAttribute('data-mrp-toggle');
          if (kind === 'roads') toggleRoads();
          else if (kind === 'refuge') toggleRefugeCities();
          renderRoutesDrawer(drawerEl);
        });
      });
      return;
    }

    // Sub-aba Offline / Downloads
    if (!offlineStatus) {
      refreshOfflineStatusAndRedraw();
      return;
    }

    drawerEl.querySelector('#mrp-clear-all-offline')?.addEventListener('click', async () => {
      await clearAllOfflineGeoData();
      activeCustomKeys.clear();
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
    const epochs = getPoliticalEpochs();
    const section = document.createElement('div');
    section.innerHTML = `
      <div class="map-layers-heading" style="margin-top:6px;">Época Política</div>
      ${epochs.map((ep) => {
        const isAct = geoPrefs.activeEpochId === ep.id;
        return (
          `<button type="button" class="map-layer-opt${isAct ? ' is-active' : ''}" data-mrp-pop-epoch="${escapeHtml(ep.id)}">` +
            `<span>${isAct ? '&#9679;' : '&#9675;'}</span>` +
            `<span>${escapeHtml(ep.shortName)}</span>` +
          '</button>'
        );
      }).join('')}
      <div class="map-layers-heading" style="margin-top:6px;">Camadas Históricas</div>
      <button type="button" class="map-layer-opt${geoPrefs.showRefugeCities ? ' is-active' : ''}" data-mrp-pop-toggle="refuge">
        <span>${geoPrefs.showRefugeCities ? '&#9745;' : '&#9744;'}</span>
        <span>6 Cidades de Refúgio (Js 20)</span>
      </button>
      <button type="button" class="map-layer-opt${geoPrefs.showRoads ? ' is-active' : ''}" data-mrp-pop-toggle="roads">
        <span>${geoPrefs.showRoads ? '&#9745;' : '&#9744;'}</span>
        <span>Estradas Antigas (AT/NT)</span>
      </button>
    `;

    section.querySelectorAll('[data-mrp-pop-epoch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const epId = btn.getAttribute('data-mrp-pop-epoch') || '';
        setActiveEpoch(epId, { fitBounds: true });
      });
    });

    section.querySelectorAll('[data-mrp-pop-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.getAttribute('data-mrp-pop-toggle');
        if (kind === 'refuge') toggleRefugeCities();
        else if (kind === 'roads') toggleRoads();
      });
    });

    containerEl.appendChild(section);
  }

  function destroy() {
    destroyed = true;
    epochLayer = clearLayerGroup(epochLayer);
    refugeLayer = clearLayerGroup(refugeLayer);
    roadsLayer = clearLayerGroup(roadsLayer);
    customGeoLayer = clearLayerGroup(customGeoLayer);
    routesLayer = clearLayerGroup(routesLayer);
    lastDrawerEl = null;
  }

  return {
    init,
    getPrefs,
    getActiveSummary,
    setActiveEpoch,
    toggleProvinces,
    toggleRefugeCities,
    toggleRoads,
    setRoadsEra,
    toggleLinkedAreas,
    toggleJourney,
    clearAllJourneys,
    activateJourneyStop,
    syncAllLeafletLayers,
    renderRoutesDrawer,
    renderLayersMenuExtras,
    destroy
  };
}

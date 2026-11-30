import { closeModal } from './nav-modal.js';
import { openPhotoViewerModal } from './photo-viewer-modal.js';
import { createMapRoutesController } from './map-routes-panel.js';
import { eventBus, EVENTS } from '../core/events.js';
import { formatReference } from '../core/canon.js';
import { appLogger } from '../core/logger.js';
import {
  ensureBiblePlacesLoaded,
  getAllKnownPlaces,
  getPlaceFeatureTypes,
  getFeatureTypeMeta,
  getPrecisionLabel,
  getPlaceExternalLinks,
  getPlaceHierarchy,
  resolveEnrichedPlace,
  searchKnownPlaces
} from '../formats/map-gazetteer.js';
import {
  getHistoricalNameVariants,
  getPlaceExtendedMetadata,
  findJourneysForPlace
} from '../formats/geo-layers-service.js';
import { getPeopleForPlace } from '../formats/people-service.js';
import { getEventsForPlace } from '../formats/events-service.js';
import {
  BASE_MAP_LAYERS,
  isMapReaderAvailable,
  getMapDirectory,
  pickMapDirectory,
  setMapDirectory,
  listMapModules,
  listPhotoModules,
  getMapModuleIndex,
  getMapEntry,
  searchMaps,
  resolveMapsForMarker,
  resolveOverlaysForPlace,
  resolvePhotosForPlace,
  isTocTitle,
  isValidGeoBounds,
  isPointInBounds,
  getSavedActiveMapModulePath,
  setSavedActiveMapModulePath,
  getSavedMapUiPrefs,
  saveMapUiPrefs
} from '../formats/map-service.js';

const LEAFLET_FALLBACK_CSS = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css';
const LEAFLET_FALLBACK_JS = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';
const MAP_LIST_PAGE_SIZE = 120;
const INITIAL_EVENTS_PREVIEW = 6;
const INITIAL_PEOPLE_PREVIEW = 10;

let leafletLoadPromise = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stripHtmlToPlainText(raw) {
  const input = String(raw || '').trim();
  if (!input) return '';
  if (typeof document !== 'undefined') {
    const tmp = document.createElement('div');
    tmp.innerHTML = input;
    return (tmp.textContent || tmp.innerText || '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return input
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatCleanOverlayAttribution(raw) {
  const plain = stripHtmlToPlainText(raw);
  if (!plain) return '';
  return plain
    .replace(/^(?:map\s+)?overlay\s+from\s*:?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function getModuleDisplayName(mod) {
  if (!mod) return 'Atlas';
  return stripHtmlToPlainText(mod.title || mod.name || mod.abbreviation || mod.fileName || 'Atlas') || 'Atlas';
}

function formatCoord(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return '';
  const ns = la >= 0 ? 'N' : 'S';
  const ew = ln >= 0 ? 'E' : 'O';
  return `${Math.abs(la).toFixed(4)}°${ns}, ${Math.abs(ln).toFixed(4)}°${ew}`;
}

function formatDecimalCoord(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return '';
  return `${la.toFixed(4)}, ${ln.toFixed(4)}`;
}

function formatHistoricSpan(startYear, endYear) {
  const fmt = (y) => {
    if (y === null || y === undefined || y === '') return '';
    const n = Math.trunc(Number(y));
    if (!Number.isFinite(n) || n === 0) return '';
    return n < 0 ? `${Math.abs(n)} a.C.` : `${n} d.C.`;
  };
  const s = fmt(startYear);
  const e = fmt(endYear);
  if (s && e && s !== e) return `${s} – ${e}`;
  return s || e || '';
}

async function copyTextToClipboard(text) {
  const val = String(text || '').trim();
  if (!val) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(val);
      return true;
    }
  } catch (err) {
    // Segue para fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = val;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch (err) {
    return false;
  }
}

function ensureRichMapPlaceStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('map-rich-place-styles')) return;

  const style = document.createElement('style');
  style.id = 'map-rich-place-styles';
  style.textContent = `
    .map-info-card {
      max-height: min(62vh, 480px);
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
    }
    .map-drawer .map-drawer-row {
      flex-shrink: 0;
    }
    .map-drawer .map-index-list {
      min-height: 0;
    }
    .map-type-filter-bar {
      display: flex;
      align-items: center;
      flex-wrap: nowrap;
      flex-shrink: 0;
      gap: 6px;
      min-height: 42px;
      overflow-x: auto;
      overflow-y: hidden;
      padding: 4px 2px 6px;
      box-sizing: border-box;
      -webkit-overflow-scrolling: touch;
      scrollbar-width: none;
    }
    .map-type-filter-bar::-webkit-scrollbar {
      display: none;
    }
    .map-type-chip {
      display: inline-flex;
      align-items: center;
      flex-shrink: 0;
      gap: 4px;
      min-height: 30px;
      padding: 5px 11px;
      border-radius: 999px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.16));
      background: var(--bg-main, #ffffff);
      color: var(--text-main, #1f242b);
      font-size: 12.5px;
      font-weight: 600;
      line-height: 1.2;
      box-sizing: border-box;
      white-space: nowrap;
      cursor: pointer;
    }
    .map-type-chip.is-active {
      border-color: #2561a0;
      background: #2561a0;
      color: #ffffff;
    }
    [data-theme="dark"] .map-type-chip.is-active {
      border-color: #6ea8e8;
      background: #2d6cb0;
      color: #ffffff;
    }
    .map-place-title-row {
      display: flex;
      align-items: baseline;
      gap: 6px;
      flex-wrap: wrap;
      min-width: 0;
    }
    .map-place-en {
      font-size: 12px;
      font-weight: 500;
      color: var(--map-muted, #64707d);
    }
    .map-place-badges {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 5px;
      margin: 6px 0;
    }
    .map-ft-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 600;
      border: 1px solid rgba(37, 97, 160, 0.32);
      background: rgba(37, 97, 160, 0.09);
      color: #2561a0;
    }
    [data-theme="dark"] .map-ft-badge {
      border-color: rgba(140, 194, 255, 0.36);
      background: rgba(140, 194, 255, 0.14);
      color: #8cc2ff;
    }
    .map-prec-badge {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      border: 1px solid rgba(31, 122, 90, 0.32);
      background: rgba(31, 122, 90, 0.09);
      color: #1f7a5a;
    }
    [data-theme="dark"] .map-prec-badge {
      border-color: rgba(123, 216, 180, 0.36);
      background: rgba(123, 216, 180, 0.13);
      color: #7bd8b4;
    }
    .map-coord-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      margin-top: 6px;
      padding: 6px 8px;
      border-radius: 8px;
      background: var(--bg-subtle, rgba(0, 0, 0, 0.04));
      font-size: 12px;
      color: var(--map-muted, #5f6a76);
    }
    .map-mini-action {
      padding: 3px 8px;
      border-radius: 6px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.16));
      background: var(--bg-main, #ffffff);
      color: var(--text-main, #1f242b);
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .map-mini-action:active {
      opacity: 0.78;
    }
    .map-place-section {
      margin-top: 10px;
      padding-top: 8px;
      border-top: 1px solid var(--border-color, rgba(0, 0, 0, 0.09));
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .map-place-sec-label {
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--map-muted, #66707d);
    }
    .map-aliases-text {
      font-size: 12px;
      line-height: 1.4;
      color: var(--text-main, #252c35);
    }
    .map-variant-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 7px;
      border-radius: 6px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.12));
      background: var(--bg-subtle, rgba(0, 0, 0, 0.03));
      font-size: 11.5px;
      color: var(--text-main, #252c35);
    }
    .map-variant-meta {
      font-size: 10px;
      color: var(--map-muted, #6a7480);
    }
    .map-journey-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 9px;
      border-radius: 8px;
      border: 1px solid var(--mj-color, #2561a0);
      background: var(--bg-main, #ffffff);
      color: var(--mj-color, #2561a0);
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .map-journey-chip:active {
      opacity: 0.8;
    }
    .map-hier-trail {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px;
      font-size: 12px;
    }
    .map-hier-sep {
      color: var(--map-muted, #76808c);
      font-weight: 700;
    }
    .map-hier-current {
      font-weight: 700;
      color: var(--text-main, #1f242b);
    }
    .map-chips-wrap {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
    .map-place-rel-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 8px;
      border-radius: 7px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.14));
      background: var(--bg-main, #ffffff);
      color: #2561a0;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    [data-theme="dark"] .map-place-rel-chip {
      color: #8cc2ff;
    }
    .map-place-rel-chip:active {
      transform: scale(0.97);
    }
    .map-ext-link {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 9px;
      border-radius: 7px;
      border: 1px solid rgba(37, 97, 160, 0.3);
      background: rgba(37, 97, 160, 0.07);
      color: #2561a0;
      font-size: 11.5px;
      font-weight: 600;
      text-decoration: none;
    }
    [data-theme="dark"] .map-ext-link {
      border-color: rgba(140, 194, 255, 0.34);
      background: rgba(140, 194, 255, 0.12);
      color: #8cc2ff;
    }
    .map-linked-list {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .map-linked-event {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      padding: 6px 8px;
      border-radius: 8px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.12));
      background: var(--bg-main, #ffffff);
      color: var(--text-main, #1f242b);
      text-align: left;
      cursor: pointer;
    }
    .map-linked-event:active {
      opacity: 0.8;
    }
    .map-linked-ev-left {
      display: flex;
      align-items: flex-start;
      gap: 7px;
      min-width: 0;
      flex: 1;
    }
    .map-linked-ev-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      margin-top: 5px;
      flex-shrink: 0;
    }
    .map-linked-ev-text {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
    }
    .map-linked-ev-title {
      font-size: 12.5px;
      font-weight: 600;
      line-height: 1.3;
    }
    .map-linked-ev-meta {
      font-size: 11px;
      color: var(--map-muted, #66707d);
    }
    .map-person-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 8px;
      border-radius: 999px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.14));
      background: var(--bg-main, #ffffff);
      color: var(--text-main, #1f242b);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .map-person-chip--born {
      border-color: rgba(31, 122, 90, 0.34);
      background: rgba(31, 122, 90, 0.08);
    }
    .map-person-chip--died {
      border-color: rgba(161, 41, 34, 0.32);
      background: rgba(161, 41, 34, 0.07);
    }
    .map-person-chip-sub {
      font-size: 10.5px;
      font-weight: 400;
      color: var(--map-muted, #66707d);
    }
    .map-place-loading {
      font-size: 12px;
      color: var(--map-muted, #66707d);
    }
  `;
  document.head.appendChild(style);
}

function formatDisplayAliases(place) {
  if (!place || !Array.isArray(place.aliases)) return [];
  const mainNorm = normalizeAscii(place.name);
  const enNorm = normalizeAscii(place.nameEn || '');
  const out = [];
  const seen = new Set([mainNorm, enNorm].filter(Boolean));
  for (const al of place.aliases) {
    const clean = String(al || '').trim();
    const norm = normalizeAscii(clean);
    if (!clean || !norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(clean);
  }
  return out.slice(0, 10);
}

function ensureLeafletLoaded(timeoutMs = 4500) {
  if (typeof window !== 'undefined' && window.L) {
    return Promise.resolve(window.L);
  }
  if (leafletLoadPromise) {
    return leafletLoadPromise;
  }

  leafletLoadPromise = new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const timer = window.setTimeout(() => {
      finish(window.L || null);
    }, timeoutMs);

    let polls = 0;
    const pollId = window.setInterval(() => {
      polls += 1;
      if (window.L) {
        window.clearInterval(pollId);
        window.clearTimeout(timer);
        finish(window.L);
        return;
      }
      if (polls === 6) {
        if (!document.querySelector('link[data-leaflet-fallback]')) {
          const link = document.createElement('link');
          link.rel = 'stylesheet';
          link.href = LEAFLET_FALLBACK_CSS;
          link.setAttribute('data-leaflet-fallback', '1');
          document.head.appendChild(link);
        }
        if (!document.querySelector('script[data-leaflet-fallback]')) {
          const script = document.createElement('script');
          script.src = LEAFLET_FALLBACK_JS;
          script.async = true;
          script.setAttribute('data-leaflet-fallback', '1');
          script.onload = () => {
            window.clearInterval(pollId);
            window.clearTimeout(timer);
            finish(window.L || null);
          };
          script.onerror = () => {
            window.clearInterval(pollId);
            window.clearTimeout(timer);
            finish(window.L || null);
          };
          document.head.appendChild(script);
        }
      }
      if (polls > 40) {
        window.clearInterval(pollId);
        window.clearTimeout(timer);
        finish(window.L || null);
      }
    }, 100);
  });

  return leafletLoadPromise.then((L) => {
    if (!L) leafletLoadPromise = null;
    return L;
  });
}

export function openMapViewerModal({
  markerInfo = null,
  initialPlace = null,
  initialModulePath = '',
  initialDrawer = '',
  onMapsDirectoryChanged = null,
  onOpenPerson = null,
  onOpenEvent = null,
  onNavigateBible = null
} = {}) {
  closeModal();
  ensureRichMapPlaceStyles();

  const root = document.getElementById('modal-root');
  if (!root) return;

  const savedPrefs = getSavedMapUiPrefs();
  let allPlaces = getAllKnownPlaces();
  const defaultJerusalem = resolveEnrichedPlace('Jerusalém') || allPlaces.find((p) => p.name === 'Jerusalém') || {
    name: 'Jerusalém',
    lat: 31.7781,
    lng: 35.2353,
    info: 'Cidade de Davi e sede do Templo (Judeia)',
    featureType: 'city'
  };

  let uiPrefs = { ...savedPrefs };
  let dirPath = '';
  let modules = [];
  let photoModules = [];
  let focusedPlacePhotoCount = 0;
  let activeModulePath = initialModulePath || getSavedActiveMapModulePath();
  let activeIndex = [];
  let currentOverlayEntry = null;
  let recommendedMaps = [];

  const enrichedInitial = initialPlace ? (resolveEnrichedPlace(initialPlace) || initialPlace) : null;
  let activePins = (markerInfo && Array.isArray(markerInfo.locations) && markerInfo.locations.length)
    ? markerInfo.locations.map((loc) => resolveEnrichedPlace(loc) || loc)
    : (enrichedInitial ? [enrichedInitial] : [defaultJerusalem]);
  let focusedPin = enrichedInitial || activePins[0] || defaultJerusalem;
  if (enrichedInitial && !activePins.some((p) => normalizeAscii(p.name) === normalizeAscii(enrichedInitial.name))) {
    activePins.unshift(enrichedInitial);
  }

  let openDrawer = initialDrawer || ''; // '' | 'routes' | 'places' | 'maps' | 'folder'
  let showLayersPopover = false;
  let infoCardMode = enrichedInitial ? 'location' : ''; // '' | 'map' | 'location'
  let viewMode = 'geo'; // 'geo' | 'image'
  let placeFilterText = '';
  let placeTypeFilter = 'all';
  let placeTypeBarScrollLeft = 0;
  let mapFilterText = '';
  let visibleMapListLimit = MAP_LIST_PAGE_SIZE;
  let globalSearchResults = null;

  let focusedRelations = {
    key: '',
    loading: false,
    events: [],
    totalEvents: 0,
    born: [],
    totalBorn: 0,
    died: [],
    totalDied: 0
  };
  let showAllPlaceEvents = false;
  let showAllPlacePeople = false;
  let placeRelationsSeq = 0;

  let leafletMap = null;
  let baseTileLayer = null;
  let imageOverlayLayer = null;
  let activePinsLayer = null;
  let allPinsLayer = null;
  let leafletUnavailable = false;

  let rawZoom = 1;
  let rawPanX = 0;
  let rawPanY = 0;

  let isClosed = false;
  let keyHandler = null;

  const routesCtrl = createMapRoutesController({
    getLeafletMap: () => leafletMap,
    getMarkerInfo: () => markerInfo,
    onOpenBibleRef: (ref) => {
      if (typeof onNavigateBible === 'function') {
        cleanupAndClose();
        onNavigateBible(ref);
      }
    },
    onOpenPerson: (payload) => {
      if (typeof onOpenPerson === 'function') {
        cleanupAndClose();
        onOpenPerson(payload);
      }
    },
    onJumpToPlace: (place) => {
      focusPlaceOnMap(place, {
        openCard: true,
        resolveOverlays: true,
        zoom: 6,
        replacePinsIfMissing: true
      });
    },
    onStateChanged: () => {
      if (isClosed) return;
      updateHeader();
      if (showLayersPopover) renderLayersPopover();
      if (infoCardMode === 'location') renderInfoCard();
    },
    onCloseDrawer: () => {
      if (openDrawer) {
        openDrawer = '';
        renderDrawersAndResize();
      }
    }
  });

  function destroyMapInstance() {
    isClosed = true;
    routesCtrl.destroy();
    if (keyHandler) {
      window.removeEventListener('keydown', keyHandler);
      keyHandler = null;
    }
    if (leafletMap) {
      try {
        leafletMap.remove();
      } catch (err) {
        // Ignora erro na desmontagem
      }
      leafletMap = null;
    }
  }

  function cleanupAndClose() {
    destroyMapInstance();
    closeModal();
  }

  function openPhotosForFocusedPin() {
    const placeToOpen = focusedPin;
    const savedMarker = markerInfo;
    const savedModule = activeModulePath;
    destroyMapInstance();
    openPhotoViewerModal({
      markerInfo: savedMarker,
      initialPlace: placeToOpen,
      onDirectoryChanged: onMapsDirectoryChanged,
      onBackToMap: () => {
        openMapViewerModal({
          markerInfo: savedMarker,
          initialPlace: placeToOpen,
          initialModulePath: savedModule,
          onMapsDirectoryChanged,
          onOpenPerson,
          onOpenEvent,
          onNavigateBible
        });
      }
    });
  }

  function getPlaceRelationKey(place) {
    if (!place) return '';
    return `${normalizeAscii(place.name)}|${Number(place.lat || 0).toFixed(2)}|${Number(place.lng || 0).toFixed(2)}`;
  }

  async function loadFocusedPinRelations(force = false) {
    if (!focusedPin) return;
    const key = getPlaceRelationKey(focusedPin);
    if (!force && focusedRelations.key === key && !focusedRelations.loading) {
      return;
    }

    const seq = ++placeRelationsSeq;
    showAllPlaceEvents = false;
    showAllPlacePeople = false;
    focusedRelations = {
      key,
      loading: true,
      events: [],
      totalEvents: 0,
      born: [],
      totalBorn: 0,
      died: [],
      totalDied: 0
    };
    if (infoCardMode === 'location') renderInfoCard();

    try {
      const [evRes, pplRes] = await Promise.all([
        getEventsForPlace(focusedPin, { limit: 60 }).catch(() => ({ events: [], total: 0 })),
        getPeopleForPlace(focusedPin, { limit: 60 }).catch(() => ({ born: [], died: [], totalBorn: 0, totalDied: 0 }))
      ]);
      if (isClosed || seq !== placeRelationsSeq) return;

      focusedRelations = {
        key,
        loading: false,
        events: Array.isArray(evRes && evRes.events) ? evRes.events : [],
        totalEvents: Number(evRes && evRes.total) || 0,
        born: Array.isArray(pplRes && pplRes.born) ? pplRes.born : [],
        totalBorn: Number(pplRes && pplRes.totalBorn) || 0,
        died: Array.isArray(pplRes && pplRes.died) ? pplRes.died : [],
        totalDied: Number(pplRes && pplRes.totalDied) || 0
      };
      if (infoCardMode === 'location') renderInfoCard();
    } catch (err) {
      if (isClosed || seq !== placeRelationsSeq) return;
      focusedRelations = {
        key,
        loading: false,
        events: [],
        totalEvents: 0,
        born: [],
        totalBorn: 0,
        died: [],
        totalDied: 0
      };
      if (infoCardMode === 'location') renderInfoCard();
    }
  }

  async function focusPlaceOnMap(
    rawPlace,
    { openCard = true, resolveOverlays = false, zoom = 6, replacePinsIfMissing = true } = {}
  ) {
    const place = resolveEnrichedPlace(rawPlace) || rawPlace;
    if (!place || !place.name) return;

    focusedPin = place;
    const alreadyInPins = activePins.some(
      (p) => normalizeAscii(p.name) === normalizeAscii(place.name)
    );
    if (!alreadyInPins && replacePinsIfMissing) {
      activePins = [place];
    }

    if (openCard) {
      infoCardMode = 'location';
    }

    updateHeader();
    renderVerseStrip();
    updateAttributionBar();
    renderActivePinsOnLeaflet();
    refreshFocusedPinPhotoCount();

    if (leafletMap && viewMode === 'geo' && Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lng))) {
      const targetZoom = place.featureType === 'region'
        ? Math.min(Math.max(leafletMap.getZoom(), 5), 6)
        : Math.max(leafletMap.getZoom(), zoom);
      leafletMap.setView([place.lat, place.lng], targetZoom, { animate: true });
    }

    if (infoCardMode === 'location') {
      loadFocusedPinRelations(false);
      renderInfoCard();
    }

    if (resolveOverlays) {
      const recs = await resolveOverlaysForPlace(place);
      if (isClosed) return;
      recommendedMaps = recs;
      renderVerseStrip();
      if (recs.length) {
        const best = recs[0];
        await loadOverlayEntry({
          modulePath: best.modulePath,
          id: best.id,
          rowid: best.rowid,
          title: best.title
        });
      }
    }
  }

  keyHandler = (ev) => {
    if (ev.key === 'Escape') {
      if (infoCardMode) {
        infoCardMode = '';
        renderInfoCard();
      } else if (showLayersPopover) {
        showLayersPopover = false;
        renderLayersPopover();
      } else if (openDrawer) {
        openDrawer = '';
        renderDrawersAndResize();
      } else {
        cleanupAndClose();
      }
    }
  };
  window.addEventListener('keydown', keyHandler);

  function getActiveBaseLayerConfig() {
    return BASE_MAP_LAYERS.find((l) => l.id === uiPrefs.baseLayerId) || BASE_MAP_LAYERS[0];
  }

  function renderShell() {
    root.innerHTML = `
      <div class="map-viewer-backdrop" id="map-viewer-backdrop" role="dialog" aria-modal="true" aria-label="Aplicativo de Mapas Bíblicos" data-bref-skip="1">
        <header class="map-viewer-header">
          <button type="button" class="map-hdr-btn" id="map-btn-close" aria-label="Voltar para a Bíblia" title="Voltar">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="15 18 9 12 15 6"></polyline>
            </svg>
          </button>

          <div class="map-hdr-titles">
            <h1 class="map-hdr-title" id="map-hdr-title">Mapas Bíblicos</h1>
            <span class="map-hdr-sub" id="map-hdr-sub">Carregando mapa interativo...</span>
          </div>

          <button type="button" class="map-hdr-btn hidden" id="map-btn-photos" title="Ver fotos e ilustrações deste local">
            &#128247; Fotos
          </button>

          <button type="button" class="map-hdr-btn" id="map-btn-routes" title="Viagens de Paulo, Império Romano e dados offline">
            &#128506; Rotas
          </button>

          <button type="button" class="map-hdr-btn" id="map-btn-places" title="Buscar localizações bíblicas">
            &#128205; Locais
          </button>

          <button type="button" class="map-hdr-btn" id="map-btn-index" title="Escolher mapa histórico para sobrepor">
            &#9776; Mapas
          </button>

          <button type="button" class="map-hdr-btn" id="map-btn-folder" title="Escolher pasta dos módulos de mapa">
            &#128193; Pasta
          </button>
        </header>

        <section class="map-verse-strip hidden" id="map-verse-strip"></section>
        <section class="map-drawer hidden" id="map-drawer"></section>

        <main class="map-main-area" id="map-main-area">
          <div class="map-leaflet-host" id="map-leaflet-host"></div>

          <div class="map-raw-stage hidden" id="map-raw-stage"></div>

          <div class="map-float-left" id="map-float-left">
            <div class="map-float-stack">
              <button type="button" class="map-float-btn" id="map-zoom-in" aria-label="Aumentar zoom" title="Aumentar zoom">+</button>
              <button type="button" class="map-float-btn" id="map-zoom-out" aria-label="Diminuir zoom" title="Diminuir zoom">&minus;</button>
            </div>
            <button type="button" class="map-float-single" id="map-focus-pin" aria-label="Centralizar no pino" title="Centralizar no local marcado">
              <svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true">
                <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/>
              </svg>
            </button>
          </div>

          <div class="map-float-right" id="map-float-right">
            <button type="button" class="map-float-single" id="map-layers-btn" aria-label="Camadas do mapa" title="Camadas e pinos">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
                <polyline points="2 17 12 22 22 17"></polyline>
                <polyline points="2 12 12 17 22 12"></polyline>
              </svg>
            </button>
          </div>

          <div class="map-layers-popover hidden" id="map-layers-popover"></div>

          <div class="map-opacity-bar hidden" id="map-opacity-bar">
            <button type="button" class="map-opacity-toggle" id="map-overlay-toggle" title="Mostrar ou ocultar sobreposição do mapa">Mapa ON</button>
            <input
              type="range"
              class="map-opacity-slider"
              id="map-opacity-slider"
              min="0"
              max="100"
              step="1"
              value="${Math.round(uiPrefs.overlayOpacity * 100)}"
              aria-label="Transparência da sobreposição do mapa"
            />
            <span class="map-opacity-val" id="map-opacity-val">${Math.round(uiPrefs.overlayOpacity * 100)}%</span>
          </div>

          <div class="map-info-card hidden" id="map-info-card"></div>
        </main>

        <footer class="map-bottom-bar" id="map-bottom-bar">
          <button type="button" class="map-bottom-back" id="map-bottom-back" aria-label="Voltar" title="Voltar">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
          </button>

          <div class="map-attrib-text" id="map-attrib-text">OpenStreetMap</div>

          <button type="button" class="map-ctrl-btn hidden" id="map-mode-toggle" title="Alternar entre Mapa Interativo e Imagem Pura">Imagem</button>
        </footer>
      </div>
    `;

    root.classList.add('is-open');
    root.setAttribute('aria-hidden', 'false');

    document.getElementById('map-btn-close')?.addEventListener('click', cleanupAndClose);
    document.getElementById('map-bottom-back')?.addEventListener('click', cleanupAndClose);
    document.getElementById('map-btn-photos')?.addEventListener('click', openPhotosForFocusedPin);

    document.getElementById('map-btn-routes')?.addEventListener('click', () => {
      showLayersPopover = false;
      openDrawer = openDrawer === 'routes' ? '' : 'routes';
      renderDrawersAndResize();
    });

    document.getElementById('map-btn-places')?.addEventListener('click', () => {
      showLayersPopover = false;
      openDrawer = openDrawer === 'places' ? '' : 'places';
      renderDrawersAndResize();
    });

    document.getElementById('map-btn-index')?.addEventListener('click', () => {
      showLayersPopover = false;
      openDrawer = openDrawer === 'maps' ? '' : 'maps';
      renderDrawersAndResize();
    });

    document.getElementById('map-btn-folder')?.addEventListener('click', () => {
      showLayersPopover = false;
      openDrawer = openDrawer === 'folder' ? '' : 'folder';
      renderDrawersAndResize();
    });

    document.getElementById('map-layers-btn')?.addEventListener('click', () => {
      showLayersPopover = !showLayersPopover;
      renderLayersPopover();
    });

    document.getElementById('map-zoom-in')?.addEventListener('click', () => {
      if (viewMode === 'image') {
        setRawZoom(rawZoom + 0.5);
      } else if (leafletMap) {
        leafletMap.zoomIn();
      }
    });

    document.getElementById('map-zoom-out')?.addEventListener('click', () => {
      if (viewMode === 'image') {
        setRawZoom(rawZoom - 0.5);
      } else if (leafletMap) {
        leafletMap.zoomOut();
      }
    });

    document.getElementById('map-focus-pin')?.addEventListener('click', () => {
      if (viewMode === 'image') {
        resetRawTransform();
      } else {
        focusMapOnPinsAndOverlay({ preferPin: true });
      }
    });

    document.getElementById('map-overlay-toggle')?.addEventListener('click', () => {
      uiPrefs = saveMapUiPrefs({ overlayVisible: !uiPrefs.overlayVisible });
      applyOverlayToLeaflet();
      syncOpacityBar();
    });

    document.getElementById('map-opacity-slider')?.addEventListener('input', (ev) => {
      const pct = Number(ev.target.value);
      const nextOp = Math.max(0, Math.min(1, pct / 100));
      uiPrefs = saveMapUiPrefs({
        overlayOpacity: nextOp,
        overlayVisible: nextOp > 0
      });
      if (imageOverlayLayer && typeof imageOverlayLayer.setOpacity === 'function') {
        imageOverlayLayer.setOpacity(uiPrefs.overlayVisible ? uiPrefs.overlayOpacity : 0);
      }
      syncOpacityBar();
    });

    document.getElementById('map-mode-toggle')?.addEventListener('click', () => {
      if (leafletUnavailable) {
        eventBus.emit(EVENTS.TOAST, 'Mapa base indisponível offline; exibindo imagem do módulo.');
        return;
      }
      viewMode = viewMode === 'geo' ? 'image' : 'geo';
      syncViewMode();
    });
  }

  async function refreshFocusedPinPhotoCount() {
    if (!photoModules.length || !focusedPin) {
      focusedPlacePhotoCount = 0;
      updateHeader();
      return;
    }
    try {
      const hits = await resolvePhotosForPlace(focusedPin, { limit: 25 });
      if (isClosed) return;
      focusedPlacePhotoCount = hits.length;
      updateHeader();
      if (infoCardMode === 'location') renderInfoCard();
    } catch (err) {
      focusedPlacePhotoCount = 0;
    }
  }

  function updateHeader() {
    const titleEl = document.getElementById('map-hdr-title');
    const subEl = document.getElementById('map-hdr-sub');
    const photosBtn = document.getElementById('map-btn-photos');
    const routesBtn = document.getElementById('map-btn-routes');
    const placesBtn = document.getElementById('map-btn-places');
    const idxBtn = document.getElementById('map-btn-index');
    const dirBtn = document.getElementById('map-btn-folder');
    const cleanOverlayTitle = currentOverlayEntry ? stripHtmlToPlainText(currentOverlayEntry.title) : '';
    const rSum = routesCtrl.getActiveSummary();

    if (titleEl) {
      if (focusedPin && focusedPin.name) {
        titleEl.textContent = focusedPin.name;
      } else if (cleanOverlayTitle) {
        titleEl.textContent = cleanOverlayTitle;
      } else {
        titleEl.textContent = 'Mapas Bíblicos';
      }
    }

    if (subEl) {
      const parts = [];
      if (markerInfo && markerInfo.book) {
        parts.push(formatReference(markerInfo.book, markerInfo.chapter, markerInfo.verse));
      }
      if (focusedPin && focusedPin.featureType) {
        const ft = getFeatureTypeMeta(focusedPin.featureType);
        if (ft && ft.label) parts.push(ft.label);
      }
      if (rSum.activeJourneyCount > 0) {
        parts.push(`${rSum.activeJourneyCount} ${rSum.activeJourneyCount === 1 ? 'viagem de Paulo' : 'viagens de Paulo'}`);
      }
      if (cleanOverlayTitle) {
        parts.push(cleanOverlayTitle);
      } else if (modules.length) {
        parts.push(`${modules.length} atlas disponíveis`);
      } else if (!parts.length) {
        parts.push('Mapa base OpenStreetMap');
      }
      subEl.textContent = parts.join(' • ');
    }

    if (photosBtn) {
      photosBtn.classList.toggle('hidden', photoModules.length === 0);
      photosBtn.innerHTML = focusedPlacePhotoCount > 0
        ? `&#128247; Fotos (${focusedPlacePhotoCount})`
        : '&#128247; Fotos';
    }
    if (routesBtn) {
      const activeBadgeCount = rSum.activeJourneyCount +
        (rSum.showProvinces ? 1 : 0) +
        (rSum.showRoads ? 1 : 0) +
        (rSum.showLinkedAreas ? 1 : 0) +
        rSum.customCount;
      routesBtn.innerHTML = activeBadgeCount > 0
        ? `&#128506; Rotas (${activeBadgeCount})`
        : '&#128506; Rotas';
      routesBtn.classList.toggle('is-active', openDrawer === 'routes');
    }
    if (placesBtn) placesBtn.classList.toggle('is-active', openDrawer === 'places');
    if (idxBtn) idxBtn.classList.toggle('is-active', openDrawer === 'maps');
    if (dirBtn) dirBtn.classList.toggle('is-active', openDrawer === 'folder');
  }

  function renderVerseStrip() {
    const strip = document.getElementById('map-verse-strip');
    if (!strip) return;

    const showPinsRow = activePins.length > 0 && Boolean(markerInfo || activePins.length > 1 || focusedPin);
    const showRecsRow = recommendedMaps.length > 0;

    if (!showPinsRow && !showRecsRow) {
      strip.classList.add('hidden');
      strip.innerHTML = '';
      return;
    }

    strip.classList.remove('hidden');
    const refTxt = (markerInfo && markerInfo.book)
      ? formatReference(markerInfo.book, markerInfo.chapter, markerInfo.verse)
      : 'Local';

    const pinsHtml = showPinsRow
      ? (
        '<div class="map-verse-row">' +
          `<span class="map-verse-tag">${escapeHtml(refTxt)}:</span>` +
          activePins.map((loc, idx) => {
            const isCur = focusedPin && normalizeAscii(focusedPin.name) === normalizeAscii(loc.name);
            const ftIcon = (loc.featureIcon || getFeatureTypeMeta(loc.featureType).icon || '📍');
            return (
              `<button type="button" class="map-loc-pill${isCur ? ' is-active' : ''}" data-pin-idx="${idx}">` +
                `${escapeHtml(ftIcon)} ${escapeHtml(loc.name)}` +
              '</button>'
            );
          }).join('') +
        '</div>'
      )
      : '';

    const recsHtml = showRecsRow
      ? (
        '<div class="map-verse-row">' +
          '<span class="map-verse-tag">Sobreposição:</span>' +
          `<button type="button" class="map-rec-chip${!currentOverlayEntry ? ' is-active' : ''}" data-map-rec-clear="1">Nenhuma</button>` +
          recommendedMaps.map((m, idx) => {
            const isCur = Boolean(
              currentOverlayEntry &&
              currentOverlayEntry.modulePath === m.modulePath &&
              (
                (Number(m.rowid) > 0 && Number(currentOverlayEntry.rowid) === Number(m.rowid)) ||
                (m.title && currentOverlayEntry.title && m.title.toLowerCase() === currentOverlayEntry.title.toLowerCase())
              )
            );
            const cleanTitle = stripHtmlToPlainText(m.title);
            const cleanModTitle = stripHtmlToPlainText(m.moduleTitle);
            const titleTooltip = cleanModTitle ? `${cleanTitle} (${cleanModTitle})` : cleanTitle;
            return (
              `<button type="button" class="map-rec-chip${isCur ? ' is-active' : ''}" data-map-rec-idx="${idx}" title="${escapeHtml(titleTooltip)}">` +
                escapeHtml(cleanTitle) +
              '</button>'
            );
          }).join('') +
        '</div>'
      )
      : '';

    strip.innerHTML = `${pinsHtml}${recsHtml}`;

    strip.querySelectorAll('[data-pin-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-pin-idx'));
        const loc = activePins[idx];
        if (!loc) return;
        focusPlaceOnMap(loc, {
          openCard: infoCardMode === 'location',
          resolveOverlays: false,
          replacePinsIfMissing: false
        });
      });
    });

    strip.querySelector('[data-map-rec-clear]')?.addEventListener('click', () => {
      clearOverlay();
    });

    strip.querySelectorAll('[data-map-rec-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-map-rec-idx'));
        const item = recommendedMaps[idx];
        if (!item) return;
        loadOverlayEntry({
          modulePath: item.modulePath,
          id: item.id,
          rowid: item.rowid,
          title: item.title
        });
      });
    });
  }

  function renderDrawer() {
    const drawer = document.getElementById('map-drawer');
    if (!drawer) return;

    if (!openDrawer) {
      drawer.classList.add('hidden');
      drawer.innerHTML = '';
      return;
    }

    drawer.classList.remove('hidden');

    if (openDrawer === 'routes') {
      routesCtrl.renderRoutesDrawer(drawer);
      return;
    }

    if (openDrawer === 'folder') {
      drawer.innerHTML = `
        <div class="map-verse-tag">Pasta dos módulos visuais (mapas e fotos são separados automaticamente):</div>
        <div class="map-path-box">${escapeHtml(dirPath || 'Nenhuma pasta configurada')}</div>
        <div class="map-drawer-row">
          <button type="button" class="primary-btn" id="map-pick-dir-btn">Escolher pasta (Android)</button>
          <button type="button" class="secondary-btn" id="map-refresh-dir-btn">Reverificar (${modules.length} atlas • ${photoModules.length} fotos)</button>
        </div>
        <form class="map-drawer-row" id="map-manual-dir-form">
          <input
            type="text"
            class="map-text-input"
            id="map-manual-dir-input"
            value="${escapeHtml(dirPath)}"
            placeholder="/storage/emulated/0/mysword/books"
            autocomplete="off"
            spellcheck="false"
          />
          <button type="submit" class="secondary-btn">Salvar caminho</button>
        </form>
      `;

      drawer.querySelector('#map-pick-dir-btn')?.addEventListener('click', async () => {
        try {
          const res = await pickMapDirectory();
          if (res && res.path) {
            dirPath = res.path;
            eventBus.emit(EVENTS.TOAST, `Pasta de mapas definida: ${dirPath}`);
            await reloadModules({ notifyParent: true });
          }
        } catch (err) {
          eventBus.emit(EVENTS.TOAST, err && err.message ? err.message : 'Seleção de pasta cancelada.');
        }
      });

      drawer.querySelector('#map-refresh-dir-btn')?.addEventListener('click', async () => {
        await reloadModules({ notifyParent: true });
        eventBus.emit(EVENTS.TOAST, `${modules.length} atlas e ${photoModules.length} coleção(ões) de fotos.`);
      });

      drawer.querySelector('#map-manual-dir-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const inp = drawer.querySelector('#map-manual-dir-input');
        const nextPath = inp ? inp.value.trim() : '';
        if (!nextPath) return;
        try {
          const res = await setMapDirectory(nextPath);
          dirPath = (res && res.path) || nextPath;
          eventBus.emit(EVENTS.TOAST, 'Pasta atualizada.');
          await reloadModules({ notifyParent: true });
        } catch (err) {
          eventBus.emit(EVENTS.TOAST, err && err.message ? err.message : 'Caminho inválido.');
        }
      });
      return;
    }

    if (openDrawer === 'places') {
      const featureTypes = getPlaceFeatureTypes();
      let currentFilteredPlaces = searchKnownPlaces(placeFilterText, {
        featureType: placeTypeFilter,
        limit: 80
      });

      const buildPlacesItemsHtml = (list) => (
        list.length
          ? list.map((p, idx) => {
              const isCur = focusedPin && normalizeAscii(focusedPin.name) === normalizeAscii(p.name);
              const ftMeta = getFeatureTypeMeta(p.featureType);
              const subText = `${ftMeta.shortLabel} • ${formatCoord(p.lat, p.lng)}`;
              return (
                `<button type="button" class="map-index-item${isCur ? ' is-active' : ''}" data-place-pos="${idx}">` +
                  `<span>${escapeHtml(ftMeta.icon)} ${escapeHtml(p.name)}</span>` +
                  `<span class="map-index-sub">${escapeHtml(subText)}</span>` +
                '</button>'
              );
            }).join('')
          : '<div style="font-size:14.5px;color:var(--map-muted);padding:8px;">Nenhum local encontrado para este filtro.</div>'
      );

      const typeChipsHtml = [
        `<button type="button" class="map-type-chip${placeTypeFilter === 'all' ? ' is-active' : ''}" data-place-ftype="all">Todos (${allPlaces.length})</button>`,
        ...featureTypes.map((ft) => (
          `<button type="button" class="map-type-chip${placeTypeFilter === ft.code ? ' is-active' : ''}" data-place-ftype="${escapeHtml(ft.code)}">` +
            `<span>${escapeHtml(ft.icon)}</span>` +
            `<span>${escapeHtml(ft.shortLabel)} (${ft.count})</span>` +
          '</button>'
        ))
      ].join('');

      drawer.innerHTML = `
        <div class="map-drawer-row">
          <input
            type="search"
            class="map-text-input"
            id="map-place-search-input"
            value="${escapeHtml(placeFilterText)}"
            placeholder="Buscar cidade, monte, rio, alias ou região bíblica..."
            autocomplete="off"
          />
        </div>
        <div class="map-type-filter-bar" id="map-type-filter-bar">
          ${typeChipsHtml}
        </div>
        <div class="map-index-list" id="map-places-list">
          ${buildPlacesItemsHtml(currentFilteredPlaces)}
        </div>
      `;

      const placeInput = drawer.querySelector('#map-place-search-input');
      const placesListEl = drawer.querySelector('#map-places-list');
      const typeBar = drawer.querySelector('#map-type-filter-bar');

      placeInput?.addEventListener('input', () => {
        placeFilterText = placeInput.value || '';
        currentFilteredPlaces = searchKnownPlaces(placeFilterText, {
          featureType: placeTypeFilter,
          limit: 80
        });
        if (placesListEl) {
          placesListEl.innerHTML = buildPlacesItemsHtml(currentFilteredPlaces);
          placesListEl.scrollTop = 0;
        }
      });

      if (typeBar) {
        if (placeTypeBarScrollLeft > 0) {
          typeBar.scrollLeft = placeTypeBarScrollLeft;
        }
        typeBar.addEventListener('scroll', () => {
          placeTypeBarScrollLeft = typeBar.scrollLeft;
        }, { passive: true });
        typeBar.addEventListener('click', (ev) => {
          const chip = ev.target.closest('[data-place-ftype]');
          if (!chip) return;
          placeTypeBarScrollLeft = typeBar.scrollLeft;
          placeTypeFilter = chip.getAttribute('data-place-ftype') || 'all';
          renderDrawer();
        });
      }

      placesListEl?.addEventListener('click', async (ev) => {
        const btn = ev.target.closest('[data-place-pos]');
        if (!btn) return;
        const pos = Number(btn.getAttribute('data-place-pos'));
        const place = currentFilteredPlaces[pos];
        if (!place) return;

        openDrawer = '';
        renderDrawersAndResize();
        await focusPlaceOnMap(place, {
          openCard: true,
          resolveOverlays: true,
          zoom: 6,
          replacePinsIfMissing: true
        });
      });
      return;
    }

    // Gaveta de Mapas Históricos (apenas cartografia real; fotos ficam em "📷 Fotos")
    if (!modules.length) {
      drawer.innerHTML = `
        <div class="map-verse-tag">Nenhum atlas cartográfico encontrado na pasta atual.</div>
        <div class="map-drawer-row">
          <button type="button" class="primary-btn" id="map-no-mod-folder">Escolher pasta de mapas</button>
          ${photoModules.length ? '<button type="button" class="secondary-btn" id="map-go-photos-btn">Abrir Fotos e Ilustrações</button>' : ''}
        </div>
      `;
      drawer.querySelector('#map-no-mod-folder')?.addEventListener('click', () => {
        openDrawer = 'folder';
        renderDrawersAndResize();
      });
      drawer.querySelector('#map-go-photos-btn')?.addEventListener('click', openPhotosForFocusedPin);
      return;
    }

    const atlasOptionsHtml = modules.map((m) => {
      const geoTag = m.hasGeoBounds ? ' • Geo' : '';
      const label = `${getModuleDisplayName(m)} (${m.mapCount || 0}${geoTag})`;
      return `<option value="${escapeHtml(m.path)}"${m.path === activeModulePath ? ' selected' : ''}>${escapeHtml(label)}</option>`;
    }).join('');

    const cleanQ = normalizeAscii(mapFilterText).trim();
    const allFiltered = Array.isArray(globalSearchResults)
      ? globalSearchResults
      : activeIndex
          .filter((it) => it.hasImage !== false && !isTocTitle(it.title))
          .filter((it) => !cleanQ || normalizeAscii(`${it.title} ${it.tags || ''}`).includes(cleanQ))
          .map((it) => ({
            ...it,
            modulePath: activeModulePath,
            moduleTitle: ''
          }));

    const listItems = allFiltered.slice(0, visibleMapListLimit);
    const remainingCount = Math.max(0, allFiltered.length - listItems.length);

    const itemsHtml = listItems.length
      ? listItems.map((it, idx) => {
          const isCur = Boolean(
            currentOverlayEntry &&
            currentOverlayEntry.modulePath === it.modulePath &&
            Number(currentOverlayEntry.rowid) === Number(it.rowid)
          );
          const subTag = stripHtmlToPlainText(it.moduleTitle) || (isValidGeoBounds(it.bounds) ? 'Georreferenciado' : 'Atlas');
          const cleanLabel = stripHtmlToPlainText(it.title || it.id || `Mapa ${it.rowid}`);
          return (
            `<button type="button" class="map-index-item${isCur ? ' is-active' : ''}" data-map-idx-pos="${idx}">` +
              `<span>${escapeHtml(cleanLabel)}</span>` +
              `<span class="map-index-sub">${escapeHtml(subTag)}</span>` +
            '</button>'
          );
        }).join('')
      : '<div style="font-size:14.5px;color:var(--map-muted);padding:10px 4px;">Nenhum mapa de imagem encontrado para este filtro.</div>';

    drawer.innerHTML = `
      <select class="map-select" id="map-atlas-select" aria-label="Escolher módulo de atlas">
        ${atlasOptionsHtml}
      </select>
      <form class="map-drawer-row" id="map-idx-search-form">
        <input
          type="search"
          class="map-text-input"
          id="map-idx-search-input"
          value="${escapeHtml(mapFilterText)}"
          placeholder="Filtrar mapas ou buscar em todos os atlas..."
          autocomplete="off"
        />
        <button type="submit" class="secondary-btn">Todos</button>
        ${currentOverlayEntry ? '<button type="button" class="secondary-btn" id="map-clear-overlay-btn">Remover</button>' : ''}
      </form>
      <div class="map-index-list" id="map-index-list">${itemsHtml}</div>
      ${remainingCount > 0 ? `<button type="button" class="secondary-btn" id="map-load-more-btn">Carregar mais (${remainingCount} restantes)</button>` : ''}
    `;

    drawer.querySelector('#map-atlas-select')?.addEventListener('change', async (ev) => {
      const nextPath = ev.target.value;
      if (!nextPath || nextPath === activeModulePath) return;
      activeModulePath = nextPath;
      setSavedActiveMapModulePath(nextPath);
      globalSearchResults = null;
      visibleMapListLimit = MAP_LIST_PAGE_SIZE;
      activeIndex = await getMapModuleIndex(nextPath);
      if (!isClosed) renderDrawer();
    });

    const searchInput = drawer.querySelector('#map-idx-search-input');
    searchInput?.addEventListener('input', () => {
      mapFilterText = searchInput.value || '';
      globalSearchResults = null;
      visibleMapListLimit = MAP_LIST_PAGE_SIZE;
      renderDrawer();
    });

    drawer.querySelector('#map-idx-search-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const q = searchInput ? searchInput.value.trim() : '';
      mapFilterText = q;
      visibleMapListLimit = MAP_LIST_PAGE_SIZE;
      if (!q) {
        globalSearchResults = null;
        renderDrawer();
        return;
      }
      globalSearchResults = await searchMaps(q, { limit: 35, kind: 'map' });
      if (!isClosed) renderDrawer();
    });

    drawer.querySelector('#map-clear-overlay-btn')?.addEventListener('click', () => {
      openDrawer = '';
      clearOverlay();
      renderDrawersAndResize();
    });

    drawer.querySelector('#map-load-more-btn')?.addEventListener('click', () => {
      visibleMapListLimit += MAP_LIST_PAGE_SIZE;
      renderDrawer();
    });

    drawer.querySelector('#map-index-list')?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-map-idx-pos]');
      if (!btn) return;
      const pos = Number(btn.getAttribute('data-map-idx-pos'));
      const chosen = listItems[pos];
      if (!chosen) return;
      openDrawer = '';
      renderDrawersAndResize();
      loadOverlayEntry({
        modulePath: chosen.modulePath || activeModulePath,
        id: chosen.id,
        rowid: chosen.rowid,
        title: chosen.title
      });
    });
  }

  function renderDrawersAndResize() {
    updateHeader();
    renderVerseStrip();
    renderDrawer();
    renderLayersPopover();
    window.requestAnimationFrame(() => {
      if (leafletMap) leafletMap.invalidateSize();
    });
  }

  function renderLayersPopover() {
    const pop = document.getElementById('map-layers-popover');
    const btn = document.getElementById('map-layers-btn');
    if (btn) btn.classList.toggle('is-active', showLayersPopover);
    if (!pop) return;

    if (!showLayersPopover) {
      pop.classList.add('hidden');
      pop.innerHTML = '';
      return;
    }

    pop.classList.remove('hidden');
    const baseBtns = BASE_MAP_LAYERS.map((layer) => (
      `<button type="button" class="map-layer-opt${layer.id === uiPrefs.baseLayerId ? ' is-active' : ''}" data-base-layer="${layer.id}">` +
        `<span>${layer.id === uiPrefs.baseLayerId ? '&#9679;' : '&#9675;'}</span>` +
        `<span>${escapeHtml(layer.name)}</span>` +
      '</button>'
    )).join('');

    pop.innerHTML = `
      <div class="map-layers-heading">Mapa Base</div>
      ${baseBtns}
      <div class="map-layers-heading" style="margin-top:6px;">Marcadores</div>
      <button type="button" class="map-layer-opt${uiPrefs.showAllPins ? ' is-active' : ''}" id="map-toggle-all-pins">
        <span>${uiPrefs.showAllPins ? '&#9745;' : '&#9744;'}</span>
        <span>Mostrar todos os locais (${allPlaces.length})</span>
      </button>
    `;

    pop.querySelectorAll('[data-base-layer]').forEach((optBtn) => {
      optBtn.addEventListener('click', () => {
        const nextId = optBtn.getAttribute('data-base-layer');
        uiPrefs = saveMapUiPrefs({ baseLayerId: nextId });
        applyBaseLayerToLeaflet();
        updateAttributionBar();
        renderLayersPopover();
      });
    });

    pop.querySelector('#map-toggle-all-pins')?.addEventListener('click', () => {
      uiPrefs = saveMapUiPrefs({ showAllPins: !uiPrefs.showAllPins });
      renderAllPlacesLayer();
      renderLayersPopover();
    });

    routesCtrl.renderLayersMenuExtras(pop);
  }

  function syncOpacityBar() {
    const bar = document.getElementById('map-opacity-bar');
    const toggleBtn = document.getElementById('map-overlay-toggle');
    const slider = document.getElementById('map-opacity-slider');
    const valEl = document.getElementById('map-opacity-val');

    const hasImg = Boolean(
      currentOverlayEntry &&
      Array.isArray(currentOverlayEntry.images) &&
      currentOverlayEntry.images.length > 0
    );

    if (!bar) return;
    bar.classList.toggle('hidden', !hasImg || viewMode !== 'geo');

    const pct = Math.round(uiPrefs.overlayOpacity * 100);
    if (toggleBtn) {
      toggleBtn.textContent = uiPrefs.overlayVisible ? 'Mapa ON' : 'Mapa OFF';
      toggleBtn.classList.toggle('is-active', uiPrefs.overlayVisible);
    }
    if (slider) {
      slider.value = String(pct);
    }
    if (valEl) {
      valEl.textContent = `${pct}%`;
    }
  }

  function updateAttributionBar() {
    const attribEl = document.getElementById('map-attrib-text');
    const modeBtn = document.getElementById('map-mode-toggle');
    const hasImg = Boolean(
      currentOverlayEntry &&
      Array.isArray(currentOverlayEntry.images) &&
      currentOverlayEntry.images.length > 0
    );

    if (modeBtn) {
      modeBtn.classList.toggle('hidden', !hasImg);
      modeBtn.textContent = viewMode === 'geo' ? 'Imagem' : 'Mapa';
      modeBtn.classList.toggle('is-active', viewMode === 'image');
    }

    if (!attribEl) return;

    const baseCfg = getActiveBaseLayerConfig();
    const parts = [];
    if (currentOverlayEntry) {
      const cleanAttrib = formatCleanOverlayAttribution(currentOverlayEntry.attribution);
      const cleanTitle = stripHtmlToPlainText(currentOverlayEntry.title);
      const srcLabel = cleanAttrib || cleanTitle || 'Sobreposição';
      parts.push(`Sobreposição: ${escapeHtml(srcLabel)}`);
      parts.push('<button type="button" class="map-attrib-link" data-info-open="map">(Mapa Info)</button>');
    }
    if (focusedPin) {
      parts.push('<button type="button" class="map-attrib-link" data-info-open="location">(Ficha do local)</button>');
    }
    if (!leafletUnavailable && viewMode === 'geo' && baseCfg && baseCfg.attribution) {
      parts.push(baseCfg.attribution);
    }

    attribEl.innerHTML = parts.join(' &bull; ');
    attribEl.querySelectorAll('[data-info-open]').forEach((b) => {
      b.addEventListener('click', () => {
        const nextMode = b.getAttribute('data-info-open');
        infoCardMode = infoCardMode === nextMode ? '' : nextMode;
        if (infoCardMode === 'location') {
          loadFocusedPinRelations(false);
        }
        renderInfoCard();
      });
    });
  }

  function renderInfoCard() {
    const card = document.getElementById('map-info-card');
    if (!card) return;

    if (!infoCardMode) {
      card.classList.add('hidden');
      card.innerHTML = '';
      return;
    }

    let headingHtml = '';
    let bodyHtml = '';
    const placeJumpTargets = [];
    const registerPlaceJump = (p) => {
      const idx = placeJumpTargets.length;
      placeJumpTargets.push(p);
      return idx;
    };
    const journeyStopTargets = [];

    if (infoCardMode === 'location' && focusedPin) {
      const place = resolveEnrichedPlace(focusedPin) || focusedPin;
      const ftMeta = getFeatureTypeMeta(place.featureType);
      const precLabel = getPrecisionLabel(place.precision);
      const aliases = formatDisplayAliases(place);
      const hierarchy = getPlaceHierarchy(place);
      const extLinks = getPlaceExternalLinks(place);
      const historicalVariants = getHistoricalNameVariants(place);
      const extMeta = getPlaceExtendedMetadata(place);
      const paulHits = findJourneysForPlace(place);
      const coordDms = formatCoord(place.lat, place.lng);
      const coordDec = formatDecimalCoord(place.lat, place.lng);

      const showEnName = Boolean(
        place.nameEn && normalizeAscii(place.nameEn) !== normalizeAscii(place.name)
      );

      headingHtml = `
        <div class="map-place-title-row">
          <strong>${escapeHtml(place.name)}</strong>
          ${showEnName ? `<span class="map-place-en">(${escapeHtml(place.nameEn)})</span>` : ''}
        </div>
      `;

      const histSpan = extMeta ? formatHistoricSpan(extMeta.startYear, extMeta.endYear) : '';
      const badgesHtml = `
        <div class="map-place-badges">
          <span class="map-ft-badge">${escapeHtml(ftMeta.icon)} ${escapeHtml(ftMeta.label)}</span>
          ${precLabel ? `<span class="map-prec-badge">${escapeHtml(precLabel)}</span>` : ''}
          ${histSpan ? `<span class="map-prec-badge">${escapeHtml(histSpan)}</span>` : ''}
        </div>
      `;

      const coordRowHtml = coordDms
        ? `
          <div class="map-coord-row">
            <span><strong>Coordenadas:</strong> ${escapeHtml(coordDms)} (${escapeHtml(coordDec)})</span>
            <button type="button" class="map-mini-action" id="map-copy-coords" data-copy-coord="${escapeHtml(coordDec)}">Copiar</button>
          </div>
        `
        : '';

      const extNoteHtml = extMeta && extMeta.comment
        ? `
          <div class="map-place-section">
            <span class="map-place-sec-label">Nota histórica (Theographic offline)</span>
            <div class="map-aliases-text">${escapeHtml(extMeta.comment)}</div>
          </div>
        `
        : '';

      const aliasesHtml = aliases.length
        ? `
          <div class="map-place-section">
            <span class="map-place-sec-label">Também conhecido como</span>
            <div class="map-aliases-text">${escapeHtml(aliases.join(', '))}</div>
          </div>
        `
        : '';

      const filteredVariants = historicalVariants.filter((v) => {
        const norm = normalizeAscii(v && v.name);
        if (!norm || norm === normalizeAscii(place.name) || norm === normalizeAscii(place.nameEn || '')) {
          return false;
        }
        return true;
      });
      const variantsHtml = filteredVariants.length
        ? `
          <div class="map-place-section">
            <span class="map-place-sec-label">Variantes históricas (Linked Places)</span>
            <div class="map-chips-wrap">
              ${filteredVariants.slice(0, 8).map((v) => {
                const meta = [v.lang, v.source].filter(Boolean).join(' • ');
                return `
                  <span class="map-variant-chip">
                    <span>${escapeHtml(v.name)}</span>
                    ${meta ? `<span class="map-variant-meta">${escapeHtml(meta)}</span>` : ''}
                  </span>
                `;
              }).join('')}
            </div>
          </div>
        `
        : '';

      const paulJourneysHtml = paulHits.length
        ? `
          <div class="map-place-section">
            <span class="map-place-sec-label">Viagens Missionárias de Paulo neste local</span>
            <div class="map-chips-wrap">
              ${paulHits.map((hit) => {
                const firstStop = hit.stops[0];
                const stopIndex = (hit.journey.stops || []).indexOf(firstStop);
                const tIdx = journeyStopTargets.length;
                journeyStopTargets.push({
                  journeyId: hit.journey.id,
                  stopIndex: stopIndex >= 0 ? stopIndex : 0
                });
                const actsHint = firstStop && Array.isArray(firstStop.acts) && firstStop.acts[0]
                  ? ` (${firstStop.acts[0].label})`
                  : '';
                return `
                  <button
                    type="button"
                    class="map-journey-chip"
                    style="--mj-color:${escapeHtml(hit.journey.color || '#2561a0')};"
                    data-map-open-journey="${tIdx}"
                  >&#128506; ${escapeHtml(hit.journey.shortName)}${escapeHtml(actsHint)}</button>
                `;
              }).join('')}
            </div>
          </div>
        `
        : '';

      const hierarchyBlocks = [];
      if (hierarchy.ancestors.length) {
        const trailItems = [
          `<span class="map-hier-current">${escapeHtml(place.name)}</span>`,
          ...hierarchy.ancestors.map((anc) => {
            const jIdx = registerPlaceJump(anc);
            return `<button type="button" class="map-place-rel-chip" data-map-jump-place="${jIdx}">${escapeHtml(anc.name)}</button>`;
          })
        ];
        hierarchyBlocks.push(`
          <div class="map-place-section">
            <span class="map-place-sec-label">Localização hierárquica (parte de)</span>
            <div class="map-hier-trail">${trailItems.join('<span class="map-hier-sep">&rarr;</span>')}</div>
          </div>
        `);
      }

      if (hierarchy.children.length) {
        const shownChildren = hierarchy.children.slice(0, 12);
        hierarchyBlocks.push(`
          <div class="map-place-section">
            <span class="map-place-sec-label">Locais contidos aqui (${hierarchy.children.length})</span>
            <div class="map-chips-wrap">
              ${shownChildren.map((ch) => {
                const jIdx = registerPlaceJump(ch);
                const cIcon = getFeatureTypeMeta(ch.featureType).icon;
                return `<button type="button" class="map-place-rel-chip" data-map-jump-place="${jIdx}">${escapeHtml(cIcon)} ${escapeHtml(ch.name)}</button>`;
              }).join('')}
            </div>
          </div>
        `);
      }

      if (hierarchy.nearby.length) {
        hierarchyBlocks.push(`
          <div class="map-place-section">
            <span class="map-place-sec-label">Locais próximos (${hierarchy.nearby.length})</span>
            <div class="map-chips-wrap">
              ${hierarchy.nearby.slice(0, 8).map((np) => {
                const jIdx = registerPlaceJump(np);
                const nIcon = getFeatureTypeMeta(np.featureType).icon;
                return `<button type="button" class="map-place-rel-chip" data-map-jump-place="${jIdx}">${escapeHtml(nIcon)} ${escapeHtml(np.name)}</button>`;
              }).join('')}
            </div>
          </div>
        `);
      }

      const relKey = getPlaceRelationKey(place);
      const relReady = focusedRelations.key === relKey && !focusedRelations.loading;
      const relLoading = focusedRelations.key === relKey && focusedRelations.loading;

      let eventsSectionHtml = '';
      let peopleSectionHtml = '';

      if (relLoading) {
        eventsSectionHtml = `
          <div class="map-place-section">
            <span class="map-place-sec-label">Eventos e pessoas neste local</span>
            <div class="map-place-loading">Carregando vínculos históricos...</div>
          </div>
        `;
      } else if (relReady) {
        if (focusedRelations.events.length) {
          const shownEvs = showAllPlaceEvents
            ? focusedRelations.events
            : focusedRelations.events.slice(0, INITIAL_EVENTS_PREVIEW);
          const extraEvs = Math.max(0, focusedRelations.events.length - shownEvs.length);

          eventsSectionHtml = `
            <div class="map-place-section">
              <span class="map-place-sec-label">Eventos ocorridos aqui (${focusedRelations.totalEvents})</span>
              <div class="map-linked-list">
                ${shownEvs.map((ev) => {
                  const metaBits = [ev.yearLabel, ev.firstRangeLabel].filter(Boolean).join(' • ');
                  return `
                    <button type="button" class="map-linked-event" data-map-open-event="${ev.id}">
                      <span class="map-linked-ev-left">
                        <span class="map-linked-ev-dot" style="background:${escapeHtml(ev.eraColor || '#2561a0')};"></span>
                        <span class="map-linked-ev-text">
                          <span class="map-linked-ev-title">${escapeHtml(ev.title)}</span>
                          ${metaBits ? `<span class="map-linked-ev-meta">${escapeHtml(metaBits)}</span>` : ''}
                        </span>
                      </span>
                      <span style="color:var(--map-muted);">&rsaquo;</span>
                    </button>
                  `;
                }).join('')}
                ${extraEvs > 0
                  ? `<button type="button" class="map-mini-action" id="map-more-events">Mostrar mais eventos (+${extraEvs})</button>`
                  : ''}
              </div>
            </div>
          `;
        }

        const hasBorn = focusedRelations.born.length > 0;
        const hasDied = focusedRelations.died.length > 0;
        if (hasBorn || hasDied) {
          const peopleBlocks = [];
          if (hasBorn) {
            const shownBorn = showAllPlacePeople
              ? focusedRelations.born
              : focusedRelations.born.slice(0, INITIAL_PEOPLE_PREVIEW);
            const extraBorn = Math.max(0, focusedRelations.born.length - shownBorn.length);
            peopleBlocks.push(`
              <div class="map-place-section">
                <span class="map-place-sec-label">Nascidos aqui (${focusedRelations.totalBorn})</span>
                <div class="map-chips-wrap">
                  ${shownBorn.map((p) => `
                    <button type="button" class="map-person-chip map-person-chip--born" data-map-open-person="${p.id}">
                      <span>${escapeHtml(p.name)}</span>
                      ${p.lifespanLabel ? `<span class="map-person-chip-sub">• ${escapeHtml(p.lifespanLabel)}</span>` : ''}
                    </button>
                  `).join('')}
                  ${extraBorn > 0
                    ? `<button type="button" class="map-mini-action" data-map-more-people="1">+${extraBorn}</button>`
                    : ''}
                </div>
              </div>
            `);
          }
          if (hasDied) {
            const shownDied = showAllPlacePeople
              ? focusedRelations.died
              : focusedRelations.died.slice(0, INITIAL_PEOPLE_PREVIEW);
            const extraDied = Math.max(0, focusedRelations.died.length - shownDied.length);
            peopleBlocks.push(`
              <div class="map-place-section">
                <span class="map-place-sec-label">Falecidos aqui (${focusedRelations.totalDied})</span>
                <div class="map-chips-wrap">
                  ${shownDied.map((p) => `
                    <button type="button" class="map-person-chip map-person-chip--died" data-map-open-person="${p.id}">
                      <span>${escapeHtml(p.name)}</span>
                      ${p.lifespanLabel ? `<span class="map-person-chip-sub">• ${escapeHtml(p.lifespanLabel)}</span>` : ''}
                    </button>
                  `).join('')}
                  ${extraDied > 0
                    ? `<button type="button" class="map-mini-action" data-map-more-people="1">+${extraDied}</button>`
                    : ''}
                </div>
              </div>
            `);
          }
          peopleSectionHtml = peopleBlocks.join('');
        }
      }

      const extLinksHtml = extLinks.length
        ? `
          <div class="map-place-section">
            <span class="map-place-sec-label">Gazetteers externos (online)</span>
            <div class="map-chips-wrap">
              ${extLinks.map((lnk) => (
                `<a class="map-ext-link" href="${escapeHtml(lnk.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(lnk.label)} &#8599;</a>`
              )).join('')}
            </div>
          </div>
        `
        : '';

      const photoActionHtml = photoModules.length
        ? `<div class="map-place-section"><button type="button" class="primary-btn" id="map-info-open-photos">&#128247; Ver fotos${focusedPlacePhotoCount > 0 ? ` (${focusedPlacePhotoCount})` : ''}</button></div>`
        : '';

      bodyHtml = `
        ${badgesHtml}
        <div style="font-size:13px;line-height:1.45;">${escapeHtml(place.info || 'Localização bíblica cadastrada no atlas.')}</div>
        ${coordRowHtml}
        ${extNoteHtml}
        ${paulJourneysHtml}
        ${aliasesHtml}
        ${variantsHtml}
        ${hierarchyBlocks.join('')}
        ${eventsSectionHtml}
        ${peopleSectionHtml}
        ${extLinksHtml}
        ${photoActionHtml}
      `;
    } else if (infoCardMode === 'map' && currentOverlayEntry) {
      const b = currentOverlayEntry.resolvedBounds;
      const geoStatus = b && b.exact
        ? 'Coordenadas geográficas exatas (tabela map do módulo)'
        : 'Enquadramento estimado automaticamente pelo título do mapa';
      const cleanAttrib = formatCleanOverlayAttribution(currentOverlayEntry.attribution);
      headingHtml = `<strong>${escapeHtml(stripHtmlToPlainText(currentOverlayEntry.title) || 'Informações do Mapa')}</strong>`;
      bodyHtml = `
        ${cleanAttrib ? `<div style="margin-bottom:4px;">${escapeHtml(cleanAttrib)}</div>` : ''}
        <div style="font-size:13px;color:var(--map-muted);">${escapeHtml(geoStatus)}</div>
        ${b ? `<div style="margin-top:4px;font-size:12.5px;color:var(--map-muted);">Limites: S ${b.south.toFixed(2)}° • O ${b.west.toFixed(2)}° • N ${b.north.toFixed(2)}° • L ${b.east.toFixed(2)}°</div>` : ''}
      `;
    } else {
      card.classList.add('hidden');
      return;
    }

    card.classList.remove('hidden');
    card.innerHTML = `
      <div class="map-info-card-head">
        ${headingHtml}
        <button type="button" class="map-ctrl-btn" id="map-info-close">&times;</button>
      </div>
      ${bodyHtml}
    `;

    card.querySelector('#map-info-close')?.addEventListener('click', () => {
      infoCardMode = '';
      renderInfoCard();
    });

    card.querySelector('#map-copy-coords')?.addEventListener('click', async (ev) => {
      const val = ev.currentTarget.getAttribute('data-copy-coord') || '';
      const ok = await copyTextToClipboard(val);
      eventBus.emit(EVENTS.TOAST, ok ? `Coordenadas copiadas: ${val}` : val);
    });

    card.querySelectorAll('[data-map-open-journey]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-map-open-journey'));
        const target = journeyStopTargets[idx];
        if (!target) return;
        infoCardMode = '';
        renderInfoCard();
        routesCtrl.activateJourneyStop(target.journeyId, target.stopIndex, { fitStop: true });
        openDrawer = 'routes';
        renderDrawersAndResize();
      });
    });

    card.querySelectorAll('[data-map-jump-place]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-map-jump-place'));
        const target = placeJumpTargets[idx];
        if (!target) return;
        focusPlaceOnMap(target, {
          openCard: true,
          resolveOverlays: true,
          zoom: 6,
          replacePinsIfMissing: true
        });
      });
    });

    card.querySelectorAll('[data-map-open-event]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const eventId = Number(btn.getAttribute('data-map-open-event')) || 0;
        if (!eventId) return;
        if (typeof onOpenEvent === 'function') {
          cleanupAndClose();
          onOpenEvent({ eventId });
        }
      });
    });

    card.querySelectorAll('[data-map-open-person]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const personId = Number(btn.getAttribute('data-map-open-person')) || 0;
        if (!personId) return;
        if (typeof onOpenPerson === 'function') {
          cleanupAndClose();
          onOpenPerson({ personId });
        }
      });
    });

    card.querySelector('#map-more-events')?.addEventListener('click', () => {
      showAllPlaceEvents = true;
      renderInfoCard();
    });

    card.querySelectorAll('[data-map-more-people]').forEach((btn) => {
      btn.addEventListener('click', () => {
        showAllPlacePeople = true;
        renderInfoCard();
      });
    });

    card.querySelector('#map-info-open-photos')?.addEventListener('click', openPhotosForFocusedPin);
  }

  function applyBaseLayerToLeaflet() {
    if (!leafletMap || !window.L) return;
    if (baseTileLayer) {
      try {
        leafletMap.removeLayer(baseTileLayer);
      } catch (err) {
        // Ignora
      }
      baseTileLayer = null;
    }

    const cfg = getActiveBaseLayerConfig();
    if (!cfg || !cfg.url) return;

    const opts = {
      maxZoom: cfg.maxZoom || 18,
      attribution: cfg.attribution || ''
    };
    if (cfg.subdomains) {
      opts.subdomains = cfg.subdomains;
    }
    baseTileLayer = window.L.tileLayer(cfg.url, opts).addTo(leafletMap);
  }

  function createPinIcon(isSecondary = false) {
    if (!window.L) return null;
    return window.L.divIcon({
      className: 'map-bible-pin',
      html: `<div class="map-bible-pin-dot${isSecondary ? ' map-bible-pin-dot--secondary' : ''}"></div>`,
      iconSize: isSecondary ? [11, 11] : [15, 15],
      iconAnchor: isSecondary ? [5.5, 5.5] : [7.5, 7.5]
    });
  }

  function renderActivePinsOnLeaflet() {
    if (!leafletMap || !window.L) return;
    if (activePinsLayer) {
      activePinsLayer.clearLayers();
    } else {
      activePinsLayer = window.L.layerGroup().addTo(leafletMap);
    }

    for (const loc of activePins) {
      if (!Number.isFinite(Number(loc.lat)) || !Number.isFinite(Number(loc.lng))) continue;
      const marker = window.L.marker([loc.lat, loc.lng], {
        icon: createPinIcon(false),
        zIndexOffset: 500
      });
      marker.bindTooltip(escapeHtml(loc.name), {
        permanent: true,
        direction: 'bottom',
        offset: [0, 8],
        className: 'map-pin-tooltip'
      });
      marker.on('click', () => {
        focusPlaceOnMap(loc, {
          openCard: true,
          resolveOverlays: false,
          replacePinsIfMissing: false
        });
      });
      marker.addTo(activePinsLayer);
    }
  }

  function renderAllPlacesLayer() {
    if (!leafletMap || !window.L) return;
    if (allPinsLayer) {
      allPinsLayer.clearLayers();
    } else {
      allPinsLayer = window.L.layerGroup().addTo(leafletMap);
    }

    if (!uiPrefs.showAllPins) return;

    const activeNames = new Set(activePins.map((p) => normalizeAscii(p.name)));
    for (const place of allPlaces) {
      if (activeNames.has(normalizeAscii(place.name))) continue;
      const m = window.L.marker([place.lat, place.lng], {
        icon: createPinIcon(true),
        zIndexOffset: 100
      });
      m.bindTooltip(escapeHtml(place.name), {
        direction: 'top',
        offset: [0, -6],
        className: 'map-pin-tooltip'
      });
      m.on('click', () => {
        focusPlaceOnMap(place, {
          openCard: true,
          resolveOverlays: false,
          replacePinsIfMissing: false
        });
      });
      m.addTo(allPinsLayer);
    }
  }

  function applyOverlayToLeaflet() {
    if (!leafletMap || !window.L) return;
    if (imageOverlayLayer) {
      try {
        leafletMap.removeLayer(imageOverlayLayer);
      } catch (err) {
        // Ignora
      }
      imageOverlayLayer = null;
    }

    if (!currentOverlayEntry || !Array.isArray(currentOverlayEntry.images) || !currentOverlayEntry.images.length) {
      return;
    }

    const img = currentOverlayEntry.images[0];
    const b = currentOverlayEntry.resolvedBounds;
    if (!img || !img.url || !isValidGeoBounds(b)) return;

    const bounds = [[b.south, b.west], [b.north, b.east]];
    imageOverlayLayer = window.L.imageOverlay(img.url, bounds, {
      opacity: uiPrefs.overlayVisible ? uiPrefs.overlayOpacity : 0,
      interactive: false
    }).addTo(leafletMap);
  }

  function focusMapOnPinsAndOverlay({ preferPin = false } = {}) {
    if (!leafletMap || !window.L) return;

    if (preferPin && focusedPin && Number.isFinite(Number(focusedPin.lat))) {
      leafletMap.setView([focusedPin.lat, focusedPin.lng], 6, { animate: true });
      return;
    }

    const b = currentOverlayEntry && currentOverlayEntry.resolvedBounds;
    if (b && isValidGeoBounds(b)) {
      if (focusedPin && isPointInBounds(focusedPin.lat, focusedPin.lng, b)) {
        const spanLat = b.north - b.south;
        const spanLng = b.east - b.west;
        if (spanLat > 16 || spanLng > 22) {
          leafletMap.setView([focusedPin.lat, focusedPin.lng], 5, { animate: false });
        } else {
          leafletMap.fitBounds([[b.south, b.west], [b.north, b.east]], { padding: [18, 18], maxZoom: 9 });
        }
        return;
      }
      if (!markerInfo) {
        leafletMap.fitBounds([[b.south, b.west], [b.north, b.east]], { padding: [18, 18], maxZoom: 9 });
        return;
      }
    }

    if (activePins.length > 1) {
      const latLngs = activePins
        .filter((p) => Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)))
        .map((p) => [p.lat, p.lng]);
      if (latLngs.length > 1) {
        leafletMap.fitBounds(latLngs, { padding: [46, 46], maxZoom: 8 });
        return;
      }
    }

    if (focusedPin && Number.isFinite(Number(focusedPin.lat))) {
      leafletMap.setView([focusedPin.lat, focusedPin.lng], 6, { animate: false });
    }
  }

  function clearOverlay() {
    currentOverlayEntry = null;
    applyOverlayToLeaflet();
    if (viewMode === 'image' && !leafletUnavailable) {
      viewMode = 'geo';
    }
    syncViewMode();
    updateHeader();
    renderVerseStrip();
    syncOpacityBar();
    updateAttributionBar();
    if (infoCardMode === 'map') {
      infoCardMode = '';
      renderInfoCard();
    }
  }

  function applyRawTransform() {
    const imgEl = document.getElementById('map-raw-img');
    const stageEl = document.getElementById('map-raw-stage');
    if (!imgEl || !stageEl) return;
    if (rawZoom <= 1.02) {
      rawZoom = 1;
      rawPanX = 0;
      rawPanY = 0;
    } else {
      const maxX = Math.max(0, (stageEl.clientWidth * (rawZoom - 1)) / 2 + 120);
      const maxY = Math.max(0, (stageEl.clientHeight * (rawZoom - 1)) / 2 + 120);
      rawPanX = Math.max(-maxX, Math.min(maxX, rawPanX));
      rawPanY = Math.max(-maxY, Math.min(maxY, rawPanY));
    }
    imgEl.style.transform = `translate3d(${rawPanX.toFixed(1)}px, ${rawPanY.toFixed(1)}px, 0) scale(${rawZoom.toFixed(3)})`;
  }

  function setRawZoom(next) {
    rawZoom = Math.max(1, Math.min(6, Number(next) || 1));
    applyRawTransform();
  }

  function resetRawTransform() {
    rawZoom = 1;
    rawPanX = 0;
    rawPanY = 0;
    applyRawTransform();
  }

  function renderRawImageStage() {
    const rawStage = document.getElementById('map-raw-stage');
    if (!rawStage) return;
    const img = currentOverlayEntry && currentOverlayEntry.images && currentOverlayEntry.images[0];
    if (!img || !img.url) {
      rawStage.innerHTML = '<div style="padding:20px;text-align:center;font-size:15px;color:var(--map-muted);">Selecione um mapa no botão <strong>&#9776; Mapas</strong>.</div>';
      return;
    }
    const cleanTitle = stripHtmlToPlainText(currentOverlayEntry.title) || 'Mapa';
    rawStage.innerHTML = `<img id="map-raw-img" class="map-stage-img" src="${escapeHtml(img.url)}" alt="${escapeHtml(cleanTitle)}" draggable="false" />`;
    resetRawTransform();

    let dragging = false;
    let pinching = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let startPanX = 0;
    let startPanY = 0;
    let pinchDist = 0;
    let pinchScale = 1;
    let lastTap = 0;

    rawStage.ontouchstart = (ev) => {
      if (ev.touches.length === 2) {
        ev.preventDefault();
        dragging = false;
        pinching = true;
        pinchDist = Math.hypot(
          ev.touches[1].clientX - ev.touches[0].clientX,
          ev.touches[1].clientY - ev.touches[0].clientY
        );
        pinchScale = rawZoom;
      } else if (ev.touches.length === 1) {
        const now = Date.now();
        if (now - lastTap < 280) {
          ev.preventDefault();
          lastTap = 0;
          setRawZoom(rawZoom > 1.2 ? 1 : 2.5);
          return;
        }
        lastTap = now;
        pinching = false;
        dragging = true;
        dragStartX = ev.touches[0].clientX;
        dragStartY = ev.touches[0].clientY;
        startPanX = rawPanX;
        startPanY = rawPanY;
      }
    };

    rawStage.ontouchmove = (ev) => {
      if (pinching && ev.touches.length === 2) {
        ev.preventDefault();
        const dist = Math.hypot(
          ev.touches[1].clientX - ev.touches[0].clientX,
          ev.touches[1].clientY - ev.touches[0].clientY
        );
        if (pinchDist > 0) setRawZoom(pinchScale * (dist / pinchDist));
      } else if (dragging && ev.touches.length === 1 && rawZoom > 1.02) {
        ev.preventDefault();
        rawPanX = startPanX + (ev.touches[0].clientX - dragStartX);
        rawPanY = startPanY + (ev.touches[0].clientY - dragStartY);
        applyRawTransform();
      }
    };

    rawStage.ontouchend = () => {
      dragging = false;
      pinching = false;
    };
  }

  function syncViewMode() {
    const host = document.getElementById('map-leaflet-host');
    const rawStage = document.getElementById('map-raw-stage');
    const rightCtrl = document.getElementById('map-float-right');

    const isImg = viewMode === 'image';
    if (host) host.classList.toggle('hidden', isImg);
    if (rawStage) rawStage.classList.toggle('hidden', !isImg);
    if (rightCtrl) rightCtrl.classList.toggle('hidden', isImg);

    if (isImg) {
      showLayersPopover = false;
      renderLayersPopover();
      renderRawImageStage();
    } else if (leafletMap) {
      window.requestAnimationFrame(() => leafletMap.invalidateSize());
    }

    syncOpacityBar();
    updateAttributionBar();
  }

  async function loadOverlayEntry({ modulePath, id = '', rowid = -1, title = '' }) {
    if (!modulePath) return;
    try {
      if (modulePath !== activeModulePath) {
        activeModulePath = modulePath;
        setSavedActiveMapModulePath(modulePath);
        activeIndex = await getMapModuleIndex(modulePath);
      } else if (!activeIndex.length) {
        activeIndex = await getMapModuleIndex(modulePath);
      }

      const entry = await getMapEntry({ modulePath, id, rowid, title });
      if (isClosed) return;

      if (!entry || !Array.isArray(entry.images) || !entry.images.length) {
        eventBus.emit(EVENTS.TOAST, 'Esta entrada não contém imagem de mapa para sobrepor.');
        return;
      }

      currentOverlayEntry = entry;
      if (!uiPrefs.overlayVisible) {
        uiPrefs = saveMapUiPrefs({ overlayVisible: true });
      }

      applyOverlayToLeaflet();
      if (viewMode === 'image') {
        renderRawImageStage();
      } else {
        focusMapOnPinsAndOverlay({ preferPin: false });
      }

      updateHeader();
      renderVerseStrip();
      syncOpacityBar();
      updateAttributionBar();
      if (infoCardMode === 'map') renderInfoCard();
    } catch (err) {
      if (isClosed) return;
      appLogger.error('MAP_OVERLAY', 'Falha ao carregar imagem de sobreposição', err);
      eventBus.emit(EVENTS.TOAST, err && err.message ? err.message : 'Erro ao abrir mapa.');
    }
  }

  async function initLeafletEngine() {
    const L = await ensureLeafletLoaded();
    if (isClosed) return;

    const host = document.getElementById('map-leaflet-host');
    if (!L || !host) {
      leafletUnavailable = true;
      viewMode = 'image';
      syncViewMode();
      return;
    }

    leafletMap = L.map(host, {
      center: [focusedPin.lat, focusedPin.lng],
      zoom: 6,
      minZoom: 2,
      maxZoom: 18,
      zoomControl: false,
      attributionControl: false
    });

    leafletMap.on('click', () => {
      if (showLayersPopover) {
        showLayersPopover = false;
        renderLayersPopover();
      }
      if (infoCardMode) {
        infoCardMode = '';
        renderInfoCard();
      }
    });

    applyBaseLayerToLeaflet();
    renderActivePinsOnLeaflet();
    renderAllPlacesLayer();
    applyOverlayToLeaflet();
    routesCtrl.syncAllLeafletLayers();
    focusMapOnPinsAndOverlay({ preferPin: false });
    updateAttributionBar();
  }

  async function hydratePlacesMetadata() {
    await ensureBiblePlacesLoaded().catch(() => false);
    if (isClosed) return;

    allPlaces = getAllKnownPlaces();
    activePins = activePins.map((loc) => resolveEnrichedPlace(loc) || loc);
    focusedPin = resolveEnrichedPlace(focusedPin) || focusedPin;

    updateHeader();
    renderVerseStrip();
    if (openDrawer === 'places') renderDrawer();
    if (leafletMap) {
      renderActivePinsOnLeaflet();
      if (uiPrefs.showAllPins) renderAllPlacesLayer();
    }
    if (infoCardMode === 'location') {
      await loadFocusedPinRelations(true);
      renderInfoCard();
    }
  }

  async function reloadModules({ notifyParent = false } = {}) {
    if (!isMapReaderAvailable()) {
      modules = [];
      photoModules = [];
      updateHeader();
      renderVerseStrip();
      updateAttributionBar();
      return;
    }

    const dirInfo = await getMapDirectory();
    dirPath = dirInfo.path || '';
    const [listedMaps, listedPhotos] = await Promise.all([
      listMapModules({ forceRefresh: true }),
      listPhotoModules({ forceRefresh: false })
    ]);
    if (isClosed) return;

    dirPath = listedMaps.dirPath || dirPath;
    modules = listedMaps.modules || [];
    photoModules = listedPhotos.modules || [];

    if (notifyParent && typeof onMapsDirectoryChanged === 'function') {
      onMapsDirectoryChanged({ dirPath, modules, photoModules });
    }

    refreshFocusedPinPhotoCount();

    if (!modules.length) {
      activeIndex = [];
      recommendedMaps = [];
      clearOverlay();
      if (openDrawer === 'folder' || openDrawer === 'maps') renderDrawer();
      return;
    }

    if (!modules.some((m) => m.path === activeModulePath)) {
      activeModulePath = modules[0].path;
      setSavedActiveMapModulePath(activeModulePath);
    }

    activeIndex = await getMapModuleIndex(activeModulePath);
    if (isClosed) return;

    const targetMarker = markerInfo || {
      book: 0,
      chapter: 0,
      verse: 0,
      nativeMaps: [],
      locations: activePins
    };
    recommendedMaps = await resolveMapsForMarker(targetMarker);
    if (isClosed) return;

    updateHeader();
    renderVerseStrip();
    if (openDrawer === 'folder' || openDrawer === 'maps') renderDrawer();

    if (recommendedMaps.length) {
      const best = recommendedMaps[0];
      await loadOverlayEntry({
        modulePath: best.modulePath,
        id: best.id,
        rowid: best.rowid,
        title: best.title
      });
    } else if (activeIndex.length) {
      const firstImgMap = activeIndex.find((it) => it.hasImage !== false && !isTocTitle(it.title));
      if (firstImgMap) {
        await loadOverlayEntry({
          modulePath: activeModulePath,
          id: firstImgMap.id,
          rowid: firstImgMap.rowid,
          title: firstImgMap.title
        });
      }
    }
  }

  renderShell();
  updateHeader();
  renderVerseStrip();
  if (openDrawer) renderDrawer();
  syncOpacityBar();
  updateAttributionBar();
  if (infoCardMode === 'location') {
    loadFocusedPinRelations(false);
    renderInfoCard();
  }

  Promise.all([
    routesCtrl.init(),
    hydratePlacesMetadata(),
    initLeafletEngine(),
    reloadModules({ notifyParent: false })
  ]).catch((err) => {
    appLogger.error('MAP_INIT', 'Erro ao inicializar aplicativo de mapas', err);
    eventBus.emit(EVENTS.TOAST, err && err.message ? err.message : 'Erro ao inicializar mapas.');
  });
}

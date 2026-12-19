import { closeModal } from './nav-modal.js';
import { openPhotoViewerModal } from './photo-viewer-modal.js';
import { createMapRoutesController } from './map-routes-panel.js';
import { createMapToolsController } from './map-tools-overlay.js';
import { renderTravelReachView } from './map-travel-reach-view.js';
import { renderWaterSurvivalView } from './map-water-survival-view.js';
import { renderViewshedView } from './map-viewshed-view.js';
import { renderPeoplePlacesView } from './people-places-map-view.js';
import { renderLocationInfoCard } from './map-place-card.js';
import { createGoogleMapsEngine, isGoogleMapsAvailable } from './google-maps-engine.js';
import { registerAndroidBackInterceptor } from './app-tabs-manager.js';
import { renderUiIcon } from './ui-icons.js';
import { claimMenu, registerMenuCloser } from './menu-coordinator.js';
import {
  ensureRichMapPlaceStyles,
  closeMapPhotosDropdown,
  openMapPhotosAreaDropdown
} from './map-photos-topbar.js';
import {
  openCompactMapsBoxDropdown,
  updateCompactMapsBoxList,
  renderMapsOverflowSection
} from './map-photos-overflow.js';
import {
  registerOverflowAreaProvider,
  unregisterOverflowAreaProvider
} from './shell-menus.js';
import {
  setWorkspaceTopbarConfig,
  clearWorkspaceTopbarOwner
} from '../core/workspace-topbar-bridge.js';
import { eventBus, EVENTS } from '../core/events.js';
import {
  buildAutoLoadSentinelHtml,
  bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import { formatReference, getBookMeta, getBookName } from '../core/canon.js';
import { appLogger } from '../core/logger.js';
import { userErrorMessage } from '../core/user-facing-error.js';
import {
  getWorkspaceState,
  patchWorkspaceState
} from '../core/workspace-state.js';
import {
  ensureBiblePlacesLoaded,
  getAllKnownPlaces,
  getPlaceFeatureTypes,
  getPlaceInitialLetters,
  getFeatureTypeMeta,
  resolveEnrichedPlace,
  searchKnownPlaces,
  getDatasetLocationsForChapterUnique,
  getDatasetLocationsForBook,
  getBooksWithPlaceCounts
} from '../formats/map-gazetteer.js';
import {
  ensureAerialPhotosLoaded,
  getAerialPlatesForPlace
} from '../formats/aerial-photos-service.js';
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
// "Todas as possibilidades" (Camadas): teto de pinos alternativos desenhados
// de uma vez, nos dois motores. O pior escopo real hoje (capítulo de Josué 15,
// ~165 candidatas; livro limitado a 160 pinos) fica abaixo do teto; se o
// conjunto passar dele, a coleta é truncada e o usuário é avisado.
const ALT_PIN_LIMIT = 300;
// Preferência própria: saveMapUiPrefs (map-service) descarta chaves que não
// conhece ao reler, então esta alternância não pode morar lá sem tocar
// naquele arquivo.
const ALT_PREF_KEY = 'estudo_biblico_map_show_all_possibilities_v1';

let leafletLoadPromise = null;
let activeMapViewerClose = null;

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

function shortFolderHint(path) {
  const clean = String(path || '').trim().replace(/[\\/]+$/, '');
  if (!clean) return '';
  const parts = clean.split(/[\\/]/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : clean;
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

export function closeMapViewerModal() {
  if (typeof activeMapViewerClose === 'function') {
    const fn = activeMapViewerClose;
    activeMapViewerClose = null;
    fn();
  }
}

export function openMapViewerModal({
  markerInfo = null,
  initialPlace = null,
  initialModulePath = '',
  initialDrawer = '',
  initialRouteId = '',
  docked = false,
  restoreMemory = false,
  onMapsDirectoryChanged = null,
  onOpenPhotos = null,
  onOpenPerson = null,
  onOpenEvent = null,
  onOpenPlaceEvents = null,
  onNavigateBible = null
} = {}) {
  closeMapViewerModal();
  closeModal();
  ensureRichMapPlaceStyles();

  const root = document.getElementById('modal-root');
  if (!root) return;

  const hasExplicitTarget = Boolean(
    initialPlace ||
    markerInfo ||
    initialRouteId ||
    initialDrawer
  );
  const savedMem = (restoreMemory && !hasExplicitTarget) ? getWorkspaceState('maps') : null;

  const savedLat = savedMem && savedMem.lat !== null && Number.isFinite(Number(savedMem.lat)) ? Number(savedMem.lat) : null;
  const savedLng = savedMem && savedMem.lng !== null && Number.isFinite(Number(savedMem.lng)) ? Number(savedMem.lng) : null;
  const savedZoom = savedMem && savedMem.zoom !== null && Number.isFinite(Number(savedMem.zoom)) ? Number(savedMem.zoom) : null;
  const hasSavedCamera = savedLat !== null && savedLng !== null && savedZoom !== null;

  const savedOverlayTarget = (savedMem && savedMem.modulePath && Number(savedMem.overlayRowid) > 0)
    ? {
        modulePath: savedMem.modulePath,
        id: savedMem.overlayId || '',
        rowid: Number(savedMem.overlayRowid),
        title: savedMem.overlayTitle || ''
      }
    : null;
  const savedOverlayCleared = Boolean(savedMem && savedMem.overlayCleared);
  const restoredPlaceName = (savedMem && typeof savedMem.placeName === 'string') ? savedMem.placeName.trim() : '';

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
  let focusedPlaceAerialCount = 0;
  let activeModulePath = initialModulePath || (savedMem && savedMem.modulePath) || getSavedActiveMapModulePath();
  let activeIndex = [];
  let currentOverlayEntry = null;
  let overlaySeq = 0; // lote A13b: só o pedido mais recente vale
  let overlayExplicitlyCleared = savedOverlayCleared;
  let recommendedMaps = [];

  const restoredPlaceObj = restoredPlaceName ? (resolveEnrichedPlace(restoredPlaceName) || null) : null;
  const enrichedInitial = initialPlace
    ? (resolveEnrichedPlace(initialPlace) || initialPlace)
    : restoredPlaceObj;

  let verseBasePins = (markerInfo && Array.isArray(markerInfo.locations) && markerInfo.locations.length)
    ? markerInfo.locations.map((loc) => resolveEnrichedPlace(loc) || loc)
    : (enrichedInitial ? [enrichedInitial] : [defaultJerusalem]);
  if (enrichedInitial && !verseBasePins.some((p) => normalizeAscii(p.name) === normalizeAscii(enrichedInitial.name))) {
    verseBasePins.unshift(enrichedInitial);
  }

  let activePins = verseBasePins.slice();
  let focusedPin = enrichedInitial || activePins[0] || defaultJerusalem;

  let pinScopeMode = (savedMem && ['verse', 'chapter', 'book'].includes(savedMem.pinScopeMode))
    ? savedMem.pinScopeMode
    : 'verse';
  let scopeBook = (markerInfo && Number(markerInfo.book)) || (savedMem && Number(savedMem.scopeBook)) || 1;
  let scopeChapter = (markerInfo && Number(markerInfo.chapter)) || (savedMem && Number(savedMem.scopeChapter)) || 1;

  let openDrawer = initialDrawer || ''; // '' | 'routes' | 'places' | 'maps' | 'folder'
  let activeTopMenu = ''; // '' | 'area' | 'secondary'
  let showLayersPopover = false;
  let infoCardMode = initialPlace && !initialRouteId ? 'location' : ''; // '' | 'map' | 'location'
  let viewMode = (savedMem && savedMem.viewMode === 'image') ? 'image' : 'geo'; // 'geo' | 'image'
  let placeFilterText = '';
  // Gaveta de lugares: 'search' (busca/filtros existentes) | 'atlas'
  // (lista alfabética de todos os lugares, com filtro por livro).
  let placesDrawerMode = 'search';
  let atlasBookFilter = 0; // 0 = todos os livros
  let atlasBaseCache = { source: null, book: -1, entries: [] };
  // "Todas as possibilidades": além do pino mais provável de cada lugar do
  // escopo atual, desenha as identificações alternativas (candidatas).
  let showAllPossibilities = (() => {
    try { return window.localStorage.getItem(ALT_PREF_KEY) === '1'; } catch (err) { return false; }
  })();
  let altTruncationNoticeKey = '';
  let placeTypeFilter = 'all';
  let placeLetterFilter = '';
  let placeTypeBarScrollLeft = 0;
  let placeLetterBarScrollLeft = 0;
  const RECOMMENDED_ATLAS_VALUE = '__recommended__';
  let mapFilterText = '';
  let visibleMapListLimit = MAP_LIST_PAGE_SIZE;
  let visiblePlacesLimit = 100;
  let globalSearchResults = null;
  let selectedAtlasFilter = '';
  let atlasLoadSeq = 0;
  let atlasLoading = false;
  let autoSwitchedToImage = false;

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
  let baseOverlayTileLayer = null;
  let imageOverlayLayer = null;
  let activePinsLayer = null;
  let altPinsLayer = null;
  let allPinsLayer = null;
  // Nomes permanentes de todos os pinos Leaflet (não só o selecionado):
  // registro {marker, name, lat, lng, priority} das três camadas para o
  // declutter por colisão (refreshPinLabels) esconder só o nome que se
  // sobreporia a outro de maior prioridade no zoom atual.
  let pinLabelEntries = [];
  let leafletUnavailable = false;
  let restoredCameraLock = hasSavedCamera;
  // Motor Google Maps (camadas provider:'google'); Leaflet continua sendo o
  // motor offline/rotas/ferramentas e o reserva sem chave/internet/franquia.
  let googleEngine = null;
  let googleActive = false;
  let googleActivating = false;
  // Street View ativo: controles do mapa/atlas somem e só fica o botão
  // "Voltar ao mapa" (a seta nativa do Google ficava atrás dos +/-).
  let streetViewActive = false;
  let streetViewReturnState = null; // { camera, pinName, baseLayerId }
  // Rota atual do Google desenhada no mapa: distância/duração ficam num
  // cartão persistente enquanto a linha existir (toast some rápido demais).
  let googleRouteCard = null; // { origem, destino, aPe, deCarro, erroAPe, erroDeCarro, recolhido }
  let unregisterBackInterceptor = null;

  let rawZoom = 1;
  let rawPanX = 0;
  let rawPanY = 0;

  let isClosed = false;
  let keyHandler = null;

  function getTopMenuHost() {
    return document.getElementById('map-top-menu-host');
  }

  function closeTopDropdowns() {
    activeTopMenu = '';
    closeMapPhotosDropdown(getTopMenuHost());
    syncUnifiedTopbar();
  }

  registerMenuCloser('maps', () => {
    if (showLayersPopover) {
      showLayersPopover = false;
      renderLayersPopover();
    }
    if (activeTopMenu) closeTopDropdowns();
  }, () => {
    const host = getTopMenuHost();
    if (host && host.querySelector('[class*="-menu-panel"]')) return host;
    return document.getElementById('map-layers-popover');
  }, { pruneWhenDisconnected: true });

  function persistMapState(extra = {}) {
    let lat = savedLat;
    let lng = savedLng;
    let zoom = savedZoom;
    if (googleActive && googleEngine) {
      const cam = googleEngine.getCamera();
      if (cam && Number.isFinite(cam.lat) && Number.isFinite(cam.lng)) {
        lat = Number(cam.lat.toFixed(5));
        lng = Number(cam.lng.toFixed(5));
        if (Number.isFinite(cam.zoom)) zoom = cam.zoom;
      }
    } else if (leafletMap) {
      try {
        const c = leafletMap.getCenter();
        if (c && Number.isFinite(c.lat) && Number.isFinite(c.lng)) {
          lat = Number(c.lat.toFixed(5));
          lng = Number(c.lng.toFixed(5));
        }
        const z = leafletMap.getZoom();
        if (Number.isFinite(z)) zoom = z;
      } catch (err) { /* noop */ }
    }

    patchWorkspaceState('maps', {
      lat,
      lng,
      zoom,
      placeName: focusedPin && focusedPin.name ? focusedPin.name : '',
      pinScopeMode,
      scopeBook,
      scopeChapter,
      viewMode,
      modulePath: activeModulePath || '',
      overlayCleared: overlayExplicitlyCleared,
      overlayRowid: currentOverlayEntry ? (Number(currentOverlayEntry.rowid) || 0) : 0,
      overlayId: currentOverlayEntry ? (currentOverlayEntry.id || '') : '',
      overlayTitle: currentOverlayEntry ? (currentOverlayEntry.title || '') : '',
      ...extra
    });
  }

  const toolsCtrl = createMapToolsController({
    getLeafletMap: () => leafletMap,
    isGoogleActive: () => googleActive,
    // Estradas recarregam ao mover o mapa: só o menu de camadas (legenda/
    // contagem) precisa redesenhar, nunca a ficha do lugar aberta.
    onRoadsStateChanged: () => {
      if (isClosed) return;
      if (showLayersPopover) renderLayersPopover();
    },
    getMainAreaEl: () => document.getElementById('map-main-area'),
    onStateChanged: () => {
      if (isClosed) return;
      syncRulerButtonState();
      if (showLayersPopover) renderLayersPopover();
      if (infoCardMode === 'location') renderInfoCard();
    }
  });

  const routesCtrl = createMapRoutesController({
    getLeafletMap: () => leafletMap,
    getMarkerInfo: () => markerInfo,
    onOpenBibleRef: (ref) => {
      if (typeof onNavigateBible === 'function') {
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

  function getActiveRoutesBadgeCount() {
    const rSum = routesCtrl.getActiveSummary();
    return rSum.activeJourneyCount +
      (rSum.activeEpochId ? 1 : 0) +
      (rSum.showRefugeCities ? 1 : 0) +
      (rSum.showRoads ? 1 : 0) +
      rSum.customCount;
  }

  // 2ª caixa exibe exclusivamente Mapas (ou o nome do mapa sobreposto ativo)
  function getSecondaryBoxLabel() {
    const cleanOverlay = currentOverlayEntry ? stripHtmlToPlainText(currentOverlayEntry.title) : '';
    if (cleanOverlay) return cleanOverlay;
    return modules.length ? `Mapas (${modules.length})` : 'Mapas';
  }

  function toggleAreaDropdown() {
    if (activeTopMenu === 'area') {
      closeTopDropdowns();
      return;
    }
    closeTopDropdowns();
    activeTopMenu = 'area';
    syncUnifiedTopbar();

    const totalPhotosHere = focusedPlacePhotoCount + focusedPlaceAerialCount;
    openMapPhotosAreaDropdown({
      hostEl: getTopMenuHost(),
      activeArea: 'maps',
      mapHint: (focusedPin && focusedPin.name) ? focusedPin.name : 'Atlas',
      photoHint: totalPhotosHere > 0 ? `${totalPhotosHere} foto(s)` : 'Fotos e Aéreas',
      onSelectArea: (nextArea) => {
        if (nextArea === 'photos') {
          openPhotosForFocusedPin();
        }
      },
      onClose: () => {
        activeTopMenu = '';
        syncUnifiedTopbar();
      }
    });
  }

  // 2ª caixa: abre exclusivamente os mapas do atlas escolhido no select
  function openCompactMapsDropdown() {
    activeTopMenu = 'secondary';
    syncUnifiedTopbar();

    const currentOverlayKey = currentOverlayEntry
      ? `${currentOverlayEntry.modulePath}::${currentOverlayEntry.rowid}`
      : '';

    const effectiveSelectValue = (selectedAtlasFilter === RECOMMENDED_ATLAS_VALUE && recommendedMaps.length)
      ? RECOMMENDED_ATLAS_VALUE
      : activeModulePath;

    let currentDisplayedItems = [];

    const buildCompactListPayload = () => {
      const cleanQ = normalizeAscii(mapFilterText).trim();
      const isGlobal = Array.isArray(globalSearchResults);
      const isRecSelected = !isGlobal && selectedAtlasFilter === RECOMMENDED_ATLAS_VALUE && recommendedMaps.length > 0;

      let allFiltered = [];
      if (isGlobal) {
        allFiltered = globalSearchResults;
      } else if (isRecSelected) {
        allFiltered = recommendedMaps
          .filter((m) => !cleanQ || normalizeAscii(`${m.title} ${m.moduleTitle || ''}`).includes(cleanQ))
          .map((m) => ({
            ...m,
            modulePath: m.modulePath,
            moduleTitle: m.moduleTitle || ''
          }));
      } else {
        allFiltered = activeIndex
          .filter((it) => it.hasImage !== false && !isTocTitle(it.title))
          .filter((it) => !cleanQ || normalizeAscii(`${it.title} ${it.tags || ''}`).includes(cleanQ))
          .map((it) => ({
            ...it,
            modulePath: activeModulePath,
            moduleTitle: ''
          }));
      }

      const sliced = allFiltered.slice(0, visibleMapListLimit).map((it) => {
        const cleanTitle = stripHtmlToPlainText(it.title || it.id || `Mapa ${it.rowid}`);
        const cleanModTitle = stripHtmlToPlainText(it.moduleTitle || '');
        const isCur = Boolean(
          currentOverlayEntry &&
          currentOverlayEntry.modulePath === (it.modulePath || activeModulePath) &&
          (
            (Number(it.rowid) > 0 && Number(currentOverlayEntry.rowid) === Number(it.rowid)) ||
            (it.title && currentOverlayEntry.title && it.title.toLowerCase() === currentOverlayEntry.title.toLowerCase())
          )
        );
        return {
          ...it,
          cleanTitle,
          tooltip: cleanModTitle ? `${cleanTitle} (${cleanModTitle})` : cleanTitle,
          subTag: cleanModTitle || (isValidGeoBounds(it.bounds) ? 'Geo' : ''),
          isActive: isCur
        };
      });

      currentDisplayedItems = sliced;
      const remainingCount = Math.max(0, allFiltered.length - sliced.length);

      let sectionTitle = '';
      if (isGlobal) {
        sectionTitle = `Busca em todos os atlas (${allFiltered.length})`;
      } else if (isRecSelected) {
        sectionTitle = `Recomendados aqui (${allFiltered.length})`;
      } else {
        const activeMod = modules.find((m) => m.path === activeModulePath);
        const modName = activeMod ? getModuleDisplayName(activeMod) : 'Atlas';
        sectionTitle = `${modName} (${allFiltered.length})`;
      }

      return {
        activeModulePath,
        sectionTitle,
        items: sliced,
        remainingCount,
        isLoading: atlasLoading && !isGlobal && !isRecSelected,
        isGlobalSearch: isGlobal,
        currentOverlayKey
      };
    };

    const modOpts = [
      ...(recommendedMaps.length
        ? [{ path: RECOMMENDED_ATLAS_VALUE, label: `★ Recomendados aqui (${recommendedMaps.length})` }]
        : []),
      ...modules.map((m) => {
        const geoTag = m.hasGeoBounds ? ' • Geo' : '';
        return {
          path: m.path,
          label: `${getModuleDisplayName(m)} (${m.mapCount || 0}${geoTag})`
        };
      })
    ];

    const refreshCompactListOnly = ({ preserveScroll = false } = {}) => {
      if (isClosed || activeTopMenu !== 'secondary') return;
      const payload = buildCompactListPayload();
      updateCompactMapsBoxList(getTopMenuHost(), {
        ...payload,
        preserveScroll,
        onLoadMore: handleCompactLoadMore,
        onClearGlobalSearch: handleClearGlobalSearch
      });
    };

    const handleCompactLoadMore = () => {
      visibleMapListLimit += MAP_LIST_PAGE_SIZE;
      refreshCompactListOnly({ preserveScroll: true });
    };

    const handleClearGlobalSearch = () => {
      globalSearchResults = null;
      visibleMapListLimit = MAP_LIST_PAGE_SIZE;
      refreshCompactListOnly({ preserveScroll: false });
    };

    const initialPayload = buildCompactListPayload();

    openCompactMapsBoxDropdown({
      hostEl: getTopMenuHost(),
      modules: modOpts,
      activeModulePath: effectiveSelectValue,
      filterText: mapFilterText,
      ...initialPayload,
      hasActiveOverlay: Boolean(currentOverlayEntry),
      onChangeAtlas: async (nextPath) => {
        if (!nextPath) return;
        globalSearchResults = null;
        visibleMapListLimit = MAP_LIST_PAGE_SIZE;

        if (nextPath === RECOMMENDED_ATLAS_VALUE) {
          selectedAtlasFilter = RECOMMENDED_ATLAS_VALUE;
          atlasLoading = false;
          refreshCompactListOnly({ preserveScroll: false });
          return;
        }

        selectedAtlasFilter = '';
        if (nextPath === activeModulePath && activeIndex.length) {
          atlasLoading = false;
          refreshCompactListOnly({ preserveScroll: false });
          return;
        }

        const reqSeq = ++atlasLoadSeq;
        activeModulePath = nextPath;
        setSavedActiveMapModulePath(nextPath);
        atlasLoading = true;
        refreshCompactListOnly({ preserveScroll: false });

        try {
          const loadedIdx = await getMapModuleIndex(nextPath);
          if (isClosed || reqSeq !== atlasLoadSeq) return;
          activeIndex = Array.isArray(loadedIdx) ? loadedIdx : [];
        } finally {
          if (!isClosed && reqSeq === atlasLoadSeq) {
            atlasLoading = false;
            persistMapState();
            refreshCompactListOnly({ preserveScroll: false });
          }
        }
      },
      onInputFilter: (nextVal) => {
        mapFilterText = nextVal || '';
        globalSearchResults = null;
        visibleMapListLimit = MAP_LIST_PAGE_SIZE;
        refreshCompactListOnly({ preserveScroll: false });
      },
      onSearchAllAtlases: async (q) => {
        mapFilterText = q || '';
        visibleMapListLimit = MAP_LIST_PAGE_SIZE;
        if (!mapFilterText) {
          globalSearchResults = null;
          refreshCompactListOnly({ preserveScroll: false });
          return;
        }
        const reqSeq = ++atlasLoadSeq;
        globalSearchResults = await searchMaps(mapFilterText, { limit: 60, kind: 'map' });
        if (!isClosed && reqSeq === atlasLoadSeq) {
          refreshCompactListOnly({ preserveScroll: false });
        }
      },
      onClearGlobalSearch: handleClearGlobalSearch,
      onSelectMapItem: (idx) => {
        const chosen = currentDisplayedItems[idx];
        if (!chosen) return;
        loadOverlayEntry({
          modulePath: chosen.modulePath || activeModulePath,
          id: chosen.id,
          rowid: chosen.rowid,
          title: chosen.title,
          userSelected: true
        });
      },
      onClearOverlay: () => clearOverlay(),
      onLoadMore: handleCompactLoadMore,
      onOpenFolderConfig: () => {
        openDrawer = 'folder';
        renderDrawersAndResize();
      },
      onClose: () => {
        activeTopMenu = '';
        syncUnifiedTopbar();
      }
    });
  }

  function toggleSecondaryDropdown() {
    if (activeTopMenu === 'secondary') {
      closeTopDropdowns();
      return;
    }
    closeTopDropdowns();
    openCompactMapsDropdown();
  }

  // Menu dos três pontos: recebe todas as opções que antes estavam na 2ª caixa
  const mapsOverflowProvider = (hostEl, helpers) => {
    const badgeCount = getActiveRoutesBadgeCount();
    const cleanOverlay = currentOverlayEntry ? stripHtmlToPlainText(currentOverlayEntry.title) : '';
    const hasMarkerBook = Boolean(markerInfo && markerInfo.book);
    const verseScopeLabel = hasMarkerBook
      ? formatReference(markerInfo.book, markerInfo.chapter, markerInfo.verse)
      : 'Local';

    const bookOptions = pinScopeMode === 'book'
      ? getBooksWithPlaceCounts().map((bItem) => {
          const bName = getBookName(bItem.book) || `Livro ${bItem.book}`;
          const countTxt = bItem.count > 0 ? ` (${bItem.count})` : ' (sem locais)';
          return { book: bItem.book, label: `${bName}${countTxt}` };
        })
      : [];

    const shownPins = activePins.slice(0, 18);
    const extraPinsCount = Math.max(0, activePins.length - shownPins.length);
    const pinsSectionLabel = pinScopeMode === 'book'
      ? `Locais — ${getBookName(scopeBook)}`
      : (pinScopeMode === 'chapter' ? `Locais — Cap. ${scopeChapter}` : 'Locais');

    const pinsList = shownPins.map((loc, idx) => ({
      index: idx,
      name: loc.name,
      isActive: Boolean(focusedPin && normalizeAscii(focusedPin.name) === normalizeAscii(loc.name))
    }));

    renderMapsOverflowSection(hostEl, {
      openDrawer,
      routesBadge: badgeCount > 0 ? `${badgeCount} ativa(s)` : 'Rotas e Épocas',
      placesCount: allPlaces.length,
      folderHint: shortFolderHint(dirPath),
      layersOpen: showLayersPopover,
      pinScopeMode,
      verseScopeLabel,
      hasChapterScope: hasMarkerBook,
      chapterNumber: hasMarkerBook ? markerInfo.chapter : scopeChapter,
      scopeBook,
      bookOptions,
      pinsSectionLabel,
      pinsList,
      extraPinsCount,
      hasActiveOverlay: Boolean(currentOverlayEntry),
      overlayTitle: cleanOverlay,
      onToggleDrawer: (target) => {
        showLayersPopover = false;
        openDrawer = openDrawer === target ? '' : target;
        renderDrawersAndResize();
      },
      onToggleLayers: () => {
        openDrawer = '';
        showLayersPopover = !showLayersPopover;
        renderDrawersAndResize();
      },
      onSelectScopeMode: (nextScope) => {
        applyPinScope(nextScope, { book: scopeBook, chapter: scopeChapter, fitBounds: true });
      },
      onSelectScopeBook: (bNum) => {
        applyPinScope('book', { book: bNum, chapter: 1, fitBounds: true });
      },
      onSelectPin: (idx) => {
        const loc = shownPins[idx];
        if (!loc) return;
        focusPlaceOnMap(loc, {
          openCard: true,
          resolveOverlays: false,
          replacePinsIfMissing: false
        });
      },
      onClearOverlay: () => clearOverlay()
    }, helpers);
  };

  registerOverflowAreaProvider('maps', mapsOverflowProvider);

  function syncUnifiedTopbar() {
    if (!docked || isClosed) return;
    setWorkspaceTopbarConfig('maps', {
      primaryLabel: 'Mapas',
      primaryTitle: 'Alternar entre Mapas e Fotos',
      primaryHasCaret: true,
      primaryActive: activeTopMenu === 'area',
      onPrimaryClick: toggleAreaDropdown,
      showPrevNext: false,
      secondaryLabel: getSecondaryBoxLabel(),
      secondaryTitle: 'Escolher mapa para sobrepor',
      secondaryActive: activeTopMenu === 'secondary',
      secondaryHasDot: Boolean(currentOverlayEntry),
      onSecondaryClick: toggleSecondaryDropdown,
      extraButtons: []
    });
  }

  function syncRulerButtonState() {
    const rulerBtn = document.getElementById('map-ruler-btn');
    if (rulerBtn) {
      rulerBtn.classList.toggle('is-active', toolsCtrl.isRulerActive());
    }
  }

  function destroyMapInstance() {
    if (isClosed) return;
    persistMapState();
    isClosed = true;
    unregisterOverflowAreaProvider('maps', mapsOverflowProvider);
    closeMapPhotosDropdown(getTopMenuHost());
    if (docked) clearWorkspaceTopbarOwner('maps');
    routesCtrl.destroy();
    toolsCtrl.destroy();
    if (keyHandler) {
      window.removeEventListener('keydown', keyHandler);
      keyHandler = null;
    }
    if (unregisterBackInterceptor) {
      unregisterBackInterceptor();
      unregisterBackInterceptor = null;
    }
    streetViewActive = false;
    streetViewReturnState = null;
    googleRouteCard = null;
    baseTileLayer = null;
    baseOverlayTileLayer = null;
    if (googleEngine) {
      try { googleEngine.destroy(); } catch (err) { /* noop */ }
      googleEngine = null;
      googleActive = false;
    }
    if (leafletMap) {
      try { leafletMap.remove(); } catch (err) { /* noop */ }
      leafletMap = null;
    }
    root.classList.remove('is-ws-docked');
    if (activeMapViewerClose === cleanupAndClose) {
      activeMapViewerClose = null;
    }
  }

  function cleanupAndClose() {
    destroyMapInstance();
    closeModal();
  }

  activeMapViewerClose = cleanupAndClose;

  function openPhotosFromMap({ tab = '', plateId = '', place = null } = {}) {
    const placeToOpen = place || focusedPin;
    const savedMarker = markerInfo;
    const savedModule = activeModulePath;
    const targetTab = tab || (plateId ? 'aerial' : (photoModules.length === 0 ? 'aerial' : ''));

    if (typeof onOpenPhotos === 'function') {
      destroyMapInstance();
      onOpenPhotos({
        markerInfo: savedMarker,
        initialPlace: placeToOpen,
        initialTab: targetTab,
        initialPlateId: plateId || ''
      });
      return;
    }

    destroyMapInstance();
    openPhotoViewerModal({
      markerInfo: savedMarker,
      initialPlace: placeToOpen,
      initialTab: targetTab,
      initialPlateId: plateId || '',
      docked,
      onDirectoryChanged: onMapsDirectoryChanged,
      onBackToMap: () => {
        openMapViewerModal({
          markerInfo: savedMarker,
          initialPlace: placeToOpen,
          initialModulePath: savedModule,
          docked,
          onMapsDirectoryChanged,
          onOpenPhotos,
          onOpenPerson,
          onOpenEvent,
          onOpenPlaceEvents,
          onNavigateBible
        });
      },
      onOpenMapPlace: (targetPlace) => {
        openMapViewerModal({
          markerInfo: savedMarker,
          initialPlace: targetPlace,
          initialModulePath: savedModule,
          docked,
          onMapsDirectoryChanged,
          onOpenPhotos,
          onOpenPerson,
          onOpenEvent,
          onOpenPlaceEvents,
          onNavigateBible
        });
      },
      onOpenMapRoute: (routeId) => {
        openMapViewerModal({
          markerInfo: savedMarker,
          initialPlace: placeToOpen,
          initialModulePath: savedModule,
          initialDrawer: 'routes',
          initialRouteId: routeId,
          docked,
          onMapsDirectoryChanged,
          onOpenPhotos,
          onOpenPerson,
          onOpenEvent,
          onOpenPlaceEvents,
          onNavigateBible
        });
      },
      onOpenBibleRef: (ref) => {
        if (typeof onNavigateBible === 'function') onNavigateBible(ref);
      },
      onOpenEvents: (payload) => {
        if (typeof onOpenPlaceEvents === 'function') onOpenPlaceEvents(payload);
      }
    });
  }

  function openPhotosForFocusedPin() {
    const preferAerial = photoModules.length === 0 || (focusedPlacePhotoCount === 0 && focusedPlaceAerialCount > 0);
    openPhotosFromMap({
      tab: preferAerial ? 'aerial' : 'local',
      place: focusedPin
    });
  }

  function getPlaceRelationKey(place) {
    if (!place) return '';
    return `${normalizeAscii(place.name)}|${Number(place.lat || 0).toFixed(2)}|${Number(place.lng || 0).toFixed(2)}`;
  }

  async function loadFocusedPinRelations(force = false) {
    if (!focusedPin) return;
    const key = getPlaceRelationKey(focusedPin);
    if (!force && focusedRelations.key === key && !focusedRelations.loading) return;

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

  function applyPinScope(nextMode, { book = scopeBook, chapter = scopeChapter, fitBounds = true } = {}) {
    restoredCameraLock = false;
    pinScopeMode = nextMode || 'verse';
    scopeBook = Number(book) || scopeBook || 1;
    scopeChapter = Number(chapter) || scopeChapter || 1;

    if (pinScopeMode === 'chapter') {
      const chapList = getDatasetLocationsForChapterUnique(scopeBook, scopeChapter);
      if (chapList.length) {
        activePins = chapList;
        if (!activePins.some((p) => focusedPin && normalizeAscii(p.name) === normalizeAscii(focusedPin.name))) {
          focusedPin = activePins[0];
        }
      } else {
        eventBus.emit(EVENTS.TOAST, `Nenhuma localidade registrada em ${formatReference(scopeBook, scopeChapter)}.`);
        pinScopeMode = 'verse';
        activePins = verseBasePins.slice();
      }
    } else if (pinScopeMode === 'book') {
      const bookList = getDatasetLocationsForBook(scopeBook, { limit: 160 });
      if (bookList.length) {
        activePins = bookList;
        if (!activePins.some((p) => focusedPin && normalizeAscii(p.name) === normalizeAscii(focusedPin.name))) {
          focusedPin = activePins[0];
        }
      } else {
        eventBus.emit(EVENTS.TOAST, `${getBookName(scopeBook)} não possui localidades geográficas identificadas.`);
        activePins = [];
      }
    } else {
      activePins = verseBasePins.slice();
      if (activePins.length && !activePins.some((p) => focusedPin && normalizeAscii(p.name) === normalizeAscii(focusedPin.name))) {
        focusedPin = activePins[0];
      }
    }

    toolsCtrl.clearCandidates();
    toolsCtrl.showRadiusForPlace(focusedPin);
    refreshFocusedPinPhotoCount();
    updateHeader();
    renderVerseStrip();
    renderActivePinsOnLeaflet();
    if (uiPrefs.showAllPins) renderAllPlacesLayer();
    persistMapState();

    if (fitBounds && viewMode === 'geo' && activePins.length) {
      const pts = activePins.filter((p) => Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)));
      if (googleActive && googleEngine && pts.length > 1) {
        googleEngine.fitBounds({
          south: Math.min(...pts.map((p) => Number(p.lat))),
          north: Math.max(...pts.map((p) => Number(p.lat))),
          west: Math.min(...pts.map((p) => Number(p.lng))),
          east: Math.max(...pts.map((p) => Number(p.lng)))
        }, 42);
      } else if (googleActive && googleEngine && pts.length === 1) {
        googleEngine.setView(pts[0].lat, pts[0].lng, 6);
      } else if (leafletMap && pts.length > 1) {
        leafletMap.fitBounds(pts.map((p) => [p.lat, p.lng]), { padding: [42, 42], maxZoom: 8 });
      } else if (leafletMap && pts.length === 1) {
        leafletMap.setView([pts[0].lat, pts[0].lng], 6, { animate: true });
      }
    }
  }

  async function focusPlaceOnMap(
    rawPlace,
    { openCard = true, resolveOverlays = false, zoom = 6, replacePinsIfMissing = true } = {}
  ) {
    const place = resolveEnrichedPlace(rawPlace) || rawPlace;
    if (!place || !place.name) return;

    restoredCameraLock = false;
    focusedPin = place;
    const alreadyInPins = activePins.some(
      (p) => normalizeAscii(p.name) === normalizeAscii(place.name)
    );
    if (!alreadyInPins && replacePinsIfMissing) {
      pinScopeMode = 'verse';
      verseBasePins = [place];
      activePins = [place];
    }

    if (openCard) infoCardMode = 'location';
    if (!toolsCtrl.isShowingCandidatesFor(place)) toolsCtrl.clearCandidates();
    toolsCtrl.showRadiusForPlace(place);

    updateHeader();
    renderVerseStrip();
    updateAttributionBar();
    renderActivePinsOnLeaflet();
    refreshFocusedPinPhotoCount();
    persistMapState();

    if (viewMode === 'geo' && Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lng))) {
      const curZoom = currentCamera().zoom || zoom;
      const targetZoom = place.featureType === 'region'
        ? Math.min(Math.max(curZoom, 5), 6)
        : Math.max(curZoom, zoom);
      if (googleActive && googleEngine) {
        googleEngine.setView(place.lat, place.lng, targetZoom);
        googleEngine.setFocusedPin(place.name);
      } else if (leafletMap) {
        leafletMap.setView([place.lat, place.lng], targetZoom, { animate: true });
      }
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

  // -- Rota atual do Google: cartão persistente ------------------------------
  // A linha vermelha é a rota atual (Google Maps); rotas bíblicas históricas
  // são camadas Leaflet (OSM/Esri/DARE) e não coexistem neste motor — o
  // cartão nomeia a origem para não confundir as duas.

  function renderGoogleRouteCard() {
    const card = document.getElementById('map-google-route-card');
    if (!card) return;
    if (!googleRouteCard || !googleActive || viewMode !== 'geo') {
      card.classList.add('hidden');
      card.innerHTML = '';
      return;
    }
    const r = googleRouteCard;
    const linhaModo = (rotulo, dados, erro) => {
      if (dados) {
        return `<div class="map-route-card-mode"><span>${rotulo}</span>`
          + `<strong>${escapeHtml(dados.distanciaTexto || '')}</strong>`
          + `<span>${escapeHtml(dados.duracaoTexto || '')}</span></div>`;
      }
      return erro
        ? `<div class="map-route-card-mode is-error"><span>${rotulo}</span><span>${escapeHtml(erro)}</span></div>`
        : '';
    };
    const resumoRecolhido = r.aPe
      ? `a pé ${r.aPe.distanciaTexto}`
      : (r.deCarro ? `de carro ${r.deCarro.distanciaTexto}` : '');
    card.classList.remove('hidden');
    card.classList.toggle('is-collapsed', Boolean(r.recolhido));
    card.innerHTML = `
      <div class="map-route-card-head">
        <span class="map-route-card-swatch" aria-hidden="true"></span>
        <strong>Rota atual (Google Maps)</strong>
        <button type="button" class="map-route-card-btn" id="map-route-card-toggle"
          aria-expanded="${r.recolhido ? 'false' : 'true'}"
          aria-label="${r.recolhido ? 'Expandir detalhes da rota' : 'Recolher detalhes da rota'}"
          title="${r.recolhido ? 'Expandir' : 'Recolher'}">${r.recolhido ? 'Expandir' : 'Recolher'}</button>
        <button type="button" class="map-route-card-btn is-clear" id="map-route-card-clear"
          aria-label="Limpar rota atual do mapa" title="Remover a linha e este cartão">Limpar rota</button>
      </div>
      <div class="map-route-card-path">${escapeHtml(r.origem)} &rarr; ${escapeHtml(r.destino)}${r.recolhido && resumoRecolhido ? ` <span class="map-route-card-summary">(${escapeHtml(resumoRecolhido)})</span>` : ''}</div>
      ${r.recolhido ? '' : `<div class="map-route-card-modes">${linhaModo('A pé', r.aPe, r.erroAPe)}${linhaModo('De carro', r.deCarro, r.erroDeCarro)}</div>`}
    `;
    card.querySelector('#map-route-card-toggle')?.addEventListener('click', () => {
      if (!googleRouteCard) return;
      googleRouteCard.recolhido = !googleRouteCard.recolhido;
      renderGoogleRouteCard();
    });
    card.querySelector('#map-route-card-clear')?.addEventListener('click', () => {
      clearGoogleRoute();
    });
  }

  // Remove linha + cartão juntos; idempotente. Usado pelo botão Limpar rota,
  // pela troca para motor Leaflet, pelo fallback e pelo fechamento.
  function clearGoogleRoute() {
    const had = Boolean(googleRouteCard);
    googleRouteCard = null;
    if (googleEngine) {
      try { googleEngine.clearDirections(); } catch (err) { /* noop */ }
    }
    renderGoogleRouteCard();
    return had;
  }

  // -- Street View: entrar/sair sem perder o mapa ---------------------------

  function captureStreetViewReturnState() {
    streetViewReturnState = {
      camera: currentCamera(),
      pinName: focusedPin ? focusedPin.name : '',
      baseLayerId: uiPrefs.baseLayerId
    };
  }

  function syncStreetViewUi() {
    const mainArea = document.getElementById('map-main-area');
    if (mainArea) mainArea.classList.toggle('is-streetview', streetViewActive);
    const backBtn = document.getElementById('map-streetview-back');
    if (backBtn) backBtn.classList.toggle('hidden', !streetViewActive);
    syncOpacityBar();
  }

  function restoreAfterStreetView() {
    const saved = streetViewReturnState;
    streetViewReturnState = null;
    if (googleEngine) {
      if (saved && saved.camera) {
        googleEngine.setView(saved.camera.lat, saved.camera.lng, saved.camera.zoom || 6);
      }
      googleEngine.setFocusedPin(saved && saved.pinName ? saved.pinName : (focusedPin ? focusedPin.name : ''));
      googleEngine.resize();
    }
    syncOpacityBar();
    if (infoCardMode) renderInfoCard();
    persistMapState();
  }

  function enterStreetView() {
    if (!googleEngine || !focusedPin || streetViewActive) return;
    captureStreetViewReturnState();
    closeTopDropdowns();
    showLayersPopover = false;
    renderLayersPopover();
    openDrawer = '';
    renderDrawer();
    const res = googleEngine.openStreetView(focusedPin.lat, focusedPin.lng);
    if (res && res.ok === false) {
      streetViewActive = false;
      streetViewReturnState = null;
      syncStreetViewUi();
      eventBus.emit(EVENTS.TOAST, res.reason || 'Street View indisponível aqui.');
      return;
    }
    streetViewActive = true;
    syncStreetViewUi();
  }

  // Sai do panorama para o mapa (botão, Escape ou Voltar do Android),
  // restaurando câmera/pino/camada de antes de entrar. Idempotente.
  function exitStreetView() {
    if (!streetViewActive && !(googleEngine && googleEngine.isStreetViewOpen())) return false;
    streetViewActive = false;
    if (googleEngine) googleEngine.closeStreetView();
    syncStreetViewUi();
    restoreAfterStreetView();
    return true;
  }

  // Entrada pelo pegman ou saída pela seta nativa do Google também passam
  // por aqui (ouvinte visible_changed do motor), com a mesma restauração.
  function handleStreetViewChanged(visible) {
    if (isClosed) return;
    if (visible) {
      if (streetViewActive) return;
      captureStreetViewReturnState();
      closeTopDropdowns();
      showLayersPopover = false;
      renderLayersPopover();
      openDrawer = '';
      renderDrawer();
      streetViewActive = true;
      syncStreetViewUi();
      return;
    }
    if (!streetViewActive) return;
    streetViewActive = false;
    syncStreetViewUi();
    restoreAfterStreetView();
  }

  // Voltar do Android dentro do Street View só sai do panorama.
  unregisterBackInterceptor = registerAndroidBackInterceptor(() => {
    if (!streetViewActive) return false;
    return exitStreetView();
  });

  keyHandler = (ev) => {
    if (ev.key === 'Escape') {
      if (streetViewActive) {
        ev.preventDefault();
        ev.stopPropagation();
        exitStreetView();
      } else if (activeTopMenu) {
        closeTopDropdowns();
      } else if (toolsCtrl.isRulerActive()) {
        toolsCtrl.setRulerActive(false);
      } else if (infoCardMode) {
        infoCardMode = '';
        renderInfoCard();
      } else if (showLayersPopover) {
        showLayersPopover = false;
        renderLayersPopover();
      } else if (openDrawer) {
        openDrawer = '';
        renderDrawersAndResize();
      } else if (!docked) {
        cleanupAndClose();
      }
    }
  };
  window.addEventListener('keydown', keyHandler);

  function getActiveBaseLayerConfig() {
    return BASE_MAP_LAYERS.find((l) => l.id === uiPrefs.baseLayerId) || BASE_MAP_LAYERS[0];
  }

// === FIM DA PARTE 1 DE 2 — COLE A PARTE 2 DE 2 IMEDIATAMENTE ABAIXO ===
function renderShell() {
    root.innerHTML = `
      <div class="map-viewer-backdrop" id="map-viewer-backdrop" role="dialog" aria-modal="${docked ? 'false' : 'true'}" aria-label="Mapas e Fotos" data-bref-skip="1">
        <header class="map-viewer-header${docked ? ' hidden' : ''}">
          <button type="button" class="map-hdr-btn" id="map-btn-close" aria-label="Voltar para a Bíblia" title="Voltar">
            ${renderUiIcon('chevronLeft', { size: 20 })}
          </button>

          <div class="map-hdr-titles">
            <h1 class="map-hdr-title" id="map-hdr-title">Mapas Bíblicos</h1>
            <span class="map-hdr-sub" id="map-hdr-sub">Carregando mapa interativo...</span>
          </div>

          <button type="button" class="map-hdr-btn map-hdr-ic" id="map-btn-photos" title="Ver fotos locais e aéreas históricas (1917–1925) deste local">
            ${renderUiIcon('photos', { size: 15 })}
            <span>Fotos</span>
          </button>

          <button type="button" class="map-hdr-btn map-hdr-ic" id="map-btn-routes" title="Rotas bíblicas, épocas políticas e dados offline">
            ${renderUiIcon('maps', { size: 15 })}
            <span>Rotas</span>
          </button>

          <button type="button" class="map-hdr-btn map-hdr-ic" id="map-btn-places" title="Buscar localizações bíblicas">
            ${renderUiIcon('search', { size: 15 })}
            <span>Locais</span>
          </button>

          <button type="button" class="map-hdr-btn map-hdr-ic" id="map-btn-index" title="Escolher mapa histórico para sobrepor">
            ${renderUiIcon('menu', { size: 15 })}
            <span>Mapas</span>
          </button>

          <button type="button" class="map-hdr-btn map-hdr-ic" id="map-btn-folder" title="Escolher pasta dos módulos de mapa">
            ${renderUiIcon('folder', { size: 15 })}
            <span>Pasta</span>
          </button>
        </header>

        <section class="map-verse-strip hidden" id="map-verse-strip"></section>
        <section class="map-drawer hidden" id="map-drawer"></section>

        <main class="map-main-area" id="map-main-area">
          <div class="map-leaflet-host" id="map-leaflet-host"></div>
          <div class="map-leaflet-host map-google-host hidden" id="map-google-host"></div>

          <div class="map-raw-stage hidden" id="map-raw-stage"></div>

          <button type="button" class="map-streetview-back hidden" id="map-streetview-back" aria-label="Voltar ao mapa" title="Voltar ao mapa">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
            <span>Voltar ao mapa</span>
          </button>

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
              <span>Camadas</span>
            </button>
            <button type="button" class="map-float-single" id="map-ruler-btn" aria-label="Régua de distância bíblica" title="Medir distância e tempo de viagem bíblico">
              <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21.3 8.7L8.7 21.3c-.8.8-2 .8-2.8 0l-3.2-3.2c-.8-.8-.8-2 0-2.8L15.3 2.7c.8-.8 2-.8 2.8 0l3.2 3.2c.8.8.8 2 0 2.8z"></path>
                <line x1="12" y1="6" x2="14" y2="8"></line>
                <line x1="9" y1="9" x2="11" y2="11"></line>
                <line x1="6" y1="12" x2="8" y2="14"></line>
              </svg>
              <span>Régua</span>
            </button>
          </div>

          <div class="map-layers-popover hidden" id="map-layers-popover"></div>

          <div class="map-route-card hidden" id="map-google-route-card" role="status" aria-label="Detalhes da rota atual"></div>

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
          ${!docked ? `
            <button type="button" class="map-bottom-back" id="map-bottom-back" aria-label="Voltar" title="Voltar">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="19" y1="12" x2="5" y2="12"></line>
                <polyline points="12 19 5 12 12 5"></polyline>
              </svg>
            </button>
          ` : ''}

          <div class="map-context-strip" id="map-context-strip">Carregando mapa… Sem rede, o desenho pode não carregar; pinos e fichas continuam.</div>
          <div class="map-attrib-text" id="map-attrib-text">OpenStreetMap</div>

          <button type="button" class="map-ctrl-btn hidden" id="map-mode-toggle" title="Alternar entre Mapa Interativo e Imagem Pura">Imagem</button>
        </footer>
        <div id="map-top-menu-host" data-bref-skip="1" data-ai-no-translate="1"></div>
      </div>
    `;

    root.classList.add('is-open');
    root.classList.toggle('is-ws-docked', Boolean(docked));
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

    document.getElementById('map-streetview-back')?.addEventListener('click', () => {
      exitStreetView();
    });

    document.getElementById('map-layers-btn')?.addEventListener('click', () => {
      closeTopDropdowns();
      showLayersPopover = !showLayersPopover;
      if (showLayersPopover) claimMenu('maps');
      renderLayersPopover();
    });

    document.getElementById('map-ruler-btn')?.addEventListener('click', () => {
      if (googleActive) {
        eventBus.emit(EVENTS.TOAST, 'A Régua Bíblica funciona nas camadas OpenStreetMap/Esri/DARE; no Google use Rota e distância entre pinos (Camadas).');
        return;
      }
      if (viewMode !== 'geo') {
        eventBus.emit(EVENTS.TOAST, 'Volte para o modo Mapa para usar a Régua Bíblica.');
        return;
      }
      closeTopDropdowns();
      showLayersPopover = false;
      renderLayersPopover();
      if (!toolsCtrl.isRulerActive() && infoCardMode) {
        infoCardMode = '';
        renderInfoCard();
      }
      toolsCtrl.toggleRuler();
    });

    document.getElementById('map-zoom-in')?.addEventListener('click', () => {
      if (viewMode === 'image') {
        setRawZoom(rawZoom + 0.5);
      } else if (googleActive && googleEngine) {
        const cam = googleEngine.getCamera();
        if (cam) googleEngine.setView(cam.lat, cam.lng, Math.min(18, (cam.zoom || 6) + 1));
      } else if (leafletMap) {
        leafletMap.zoomIn();
      }
    });

    document.getElementById('map-zoom-out')?.addEventListener('click', () => {
      if (viewMode === 'image') {
        setRawZoom(rawZoom - 0.5);
      } else if (googleActive && googleEngine) {
        const cam = googleEngine.getCamera();
        if (cam) googleEngine.setView(cam.lat, cam.lng, Math.max(2, (cam.zoom || 6) - 1));
      } else if (leafletMap) {
        leafletMap.zoomOut();
      }
    });

    document.getElementById('map-focus-pin')?.addEventListener('click', () => {
      if (viewMode === 'image') {
        resetRawTransform();
      } else {
        restoredCameraLock = false;
        focusMapOnPinsAndOverlay({ preferPin: true });
      }
    });

    document.getElementById('map-overlay-toggle')?.addEventListener('click', () => {
      uiPrefs = saveMapUiPrefs({ overlayVisible: !uiPrefs.overlayVisible });
      applyOverlayToLeaflet();
      syncGoogleOverlay();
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
      if (googleEngine) {
        googleEngine.setOverlayOpacity(uiPrefs.overlayVisible ? uiPrefs.overlayOpacity : 0);
        googleEngine.setOverlayVisible(uiPrefs.overlayVisible);
      }
      syncOpacityBar();
    });

    document.getElementById('map-mode-toggle')?.addEventListener('click', () => {
      if (leafletUnavailable) {
        eventBus.emit(EVENTS.TOAST, 'Mapa base indisponível offline; exibindo imagem do módulo.');
        return;
      }
      viewMode = viewMode === 'geo' ? 'image' : 'geo';
      persistMapState();
      syncViewMode();
    });
  }

  async function refreshFocusedPinPhotoCount() {
    focusedPlaceAerialCount = focusedPin
      ? getAerialPlatesForPlace(focusedPin, { limit: 25 }).length
      : 0;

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
      updateHeader();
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
    const activeBadgeCount = getActiveRoutesBadgeCount();

    if (titleEl) {
      if (pinScopeMode === 'book') {
        titleEl.textContent = `${getBookName(scopeBook)} (${activePins.length} locais)`;
      } else if (pinScopeMode === 'chapter') {
        titleEl.textContent = `${formatReference(scopeBook, scopeChapter)} (${activePins.length} locais)`;
      } else if (focusedPin && focusedPin.name) {
        titleEl.textContent = focusedPin.name;
      } else if (cleanOverlayTitle) {
        titleEl.textContent = cleanOverlayTitle;
      } else {
        titleEl.textContent = 'Mapas Bíblicos';
      }
    }

    const stripEl = document.getElementById('map-context-strip');
    if (stripEl) {
      const place = focusedPin && focusedPin.name ? focusedPin.name : (titleEl ? titleEl.textContent : 'Mapas');
      const ref = markerInfo && markerInfo.book ? formatReference(markerInfo.book, markerInfo.chapter || 1, markerInfo.verse || 1) : '';
      stripEl.textContent = `${place}${ref ? ` · ${ref}` : ''} · ${activePins.length} ${activePins.length === 1 ? 'local' : 'locais'} no mapa. Sem rede, o desenho pode não carregar; pinos e fichas continuam.`;
    }
    if (subEl) {
      const parts = [];
      if (markerInfo && markerInfo.book && pinScopeMode === 'verse') {
        parts.push(formatReference(markerInfo.book, markerInfo.chapter, markerInfo.verse));
      }
      if (focusedPin && focusedPin.featureType) {
        const ft = getFeatureTypeMeta(focusedPin.featureType);
        if (ft && ft.label) parts.push(ft.label);
      }
      if (rSum.activeJourneyCount > 0) {
        parts.push(`${rSum.activeJourneyCount} ${rSum.activeJourneyCount === 1 ? 'rota bíblica' : 'rotas bíblicas'}`);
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
      const totalPhotosHere = focusedPlacePhotoCount + focusedPlaceAerialCount;
      photosBtn.classList.remove('hidden');
      photosBtn.innerHTML = `${renderUiIcon('photos', { size: 15 })}<span>${totalPhotosHere > 0 ? `Fotos (${totalPhotosHere})` : 'Fotos'}</span>`;
    }
    if (routesBtn) {
      routesBtn.innerHTML = `${renderUiIcon('maps', { size: 15 })}<span>${activeBadgeCount > 0 ? `Rotas (${activeBadgeCount})` : 'Rotas'}</span>`;
      routesBtn.classList.toggle('is-active', openDrawer === 'routes');
    }
    if (placesBtn) placesBtn.classList.toggle('is-active', openDrawer === 'places');
    if (idxBtn) idxBtn.classList.toggle('is-active', openDrawer === 'maps');
    if (dirBtn) dirBtn.classList.toggle('is-active', openDrawer === 'folder');
    syncRulerButtonState();
    syncUnifiedTopbar();
  }

  function renderVerseStrip() {
    const strip = document.getElementById('map-verse-strip');
    if (!strip) return;

    // No modo encaixado, Camada / Locais ficam nos três pontos e Mapas na 2ª caixa (sem poluir o mapa)
    if (docked) {
      strip.classList.add('hidden');
      strip.innerHTML = '';
      syncUnifiedTopbar();
      return;
    }

    const hasMarkerBook = Boolean(markerInfo && markerInfo.book);
    const booksStats = getBooksWithPlaceCounts();
    const bookOptionsHtml = booksStats.map((bItem) => {
      const bName = getBookName(bItem.book) || `Livro ${bItem.book}`;
      const countTxt = bItem.count > 0 ? ` (${bItem.count})` : ' (sem locais)';
      return `<option value="${bItem.book}"${bItem.book === scopeBook ? ' selected' : ''}>${escapeHtml(bName)}${escapeHtml(countTxt)}</option>`;
    }).join('');

    const scopeRowHtml = `
      <div class="map-verse-row">
        <span class="map-verse-tag">Camada:</span>
        <button type="button" class="map-rec-chip${pinScopeMode === 'verse' ? ' is-active' : ''}" data-scope-mode="verse">
          ${hasMarkerBook ? escapeHtml(formatReference(markerInfo.book, markerInfo.chapter, markerInfo.verse)) : 'Local'}
        </button>
        ${hasMarkerBook ? `
          <button type="button" class="map-rec-chip${pinScopeMode === 'chapter' ? ' is-active' : ''}" data-scope-mode="chapter">
            Capítulo ${markerInfo.chapter}
          </button>
        ` : ''}
        <button type="button" class="map-rec-chip${pinScopeMode === 'book' ? ' is-active' : ''}" data-scope-mode="book">
          Por Livro
        </button>
        ${pinScopeMode === 'book' ? `
          <select class="map-scope-select" id="map-scope-book-select" aria-label="Escolher livro bíblico">
            ${bookOptionsHtml}
          </select>
        ` : ''}
      </div>
    `;

    const shownPins = activePins.slice(0, 18);
    const extraPinsCount = Math.max(0, activePins.length - shownPins.length);
    const pinsHtml = shownPins.length
      ? (
        '<div class="map-verse-row">' +
          `<span class="map-verse-tag">${pinScopeMode === 'book' ? escapeHtml(getBookName(scopeBook)) : (pinScopeMode === 'chapter' ? `Cap. ${scopeChapter}` : 'Locais')}:</span>` +
          shownPins.map((loc, idx) => {
            const isCur = focusedPin && normalizeAscii(focusedPin.name) === normalizeAscii(loc.name);
            return (
              `<button type="button" class="map-loc-pill${isCur ? ' is-active' : ''}" data-pin-idx="${idx}">` +
                escapeHtml(loc.name) +
              '</button>'
            );
          }).join('') +
          (extraPinsCount > 0 ? `<span class="map-verse-tag">+${extraPinsCount} no mapa</span>` : '') +
        '</div>'
      )
      : '';

    const recsHtml = recommendedMaps.length > 0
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

    strip.classList.remove('hidden');
    strip.innerHTML = `${scopeRowHtml}${pinsHtml}${recsHtml}`;

    strip.querySelectorAll('[data-scope-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextScope = btn.getAttribute('data-scope-mode') || 'verse';
        applyPinScope(nextScope, { book: scopeBook, chapter: scopeChapter, fitBounds: true });
      });
    });

    strip.querySelector('#map-scope-book-select')?.addEventListener('change', (ev) => {
      const bNum = Number(ev.target.value) || 1;
      applyPinScope('book', { book: bNum, chapter: 1, fitBounds: true });
    });

    strip.querySelectorAll('[data-pin-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-pin-idx'));
        const loc = shownPins[idx];
        if (!loc) return;
        focusPlaceOnMap(loc, {
          openCard: true,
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
    // Pessoas e Lugares carrega de forma assíncrona: ao trocar de
    // gaveta, encerra a tela para ela não redesenhar por cima da outra.
    if (openDrawer !== 'pessoas-lugares'
      && typeof drawer.__peoplePlacesCleanup === 'function') {
      drawer.__peoplePlacesCleanup();
      drawer.__peoplePlacesCleanup = null;
    }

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

    if (openDrawer === 'viagem-alcance') {
      if (typeof drawer.__travelCleanup === 'function') drawer.__travelCleanup();
      drawer.__travelCleanup = renderTravelReachView(drawer, {
        onNavigateVerse: (ref) => {
          window.dispatchEvent(new CustomEvent('app:open-bible', { detail: ref }));
        }
      });
      return;
    }

    if (openDrawer === 'agua-sobrevivencia') {
      if (typeof drawer.__waterCleanup === 'function') drawer.__waterCleanup();
      drawer.__waterCleanup = renderWaterSurvivalView(drawer, {
        onNavigateVerse: (ref) => {
          window.dispatchEvent(new CustomEvent('app:open-bible', { detail: ref }));
        }
      });
      return;
    }

    if (openDrawer === 'campo-visao') {
      if (typeof drawer.__viewshedCleanup === 'function') drawer.__viewshedCleanup();
      drawer.__viewshedCleanup = renderViewshedView(drawer, {
        onNavigateVerse: (ref) => {
          window.dispatchEvent(new CustomEvent('app:open-bible', { detail: ref }));
        }
      });
      return;
    }

    if (openDrawer === 'pessoas-lugares') {
      if (typeof drawer.__peoplePlacesCleanup === 'function') drawer.__peoplePlacesCleanup();
      drawer.__peoplePlacesCleanup = renderPeoplePlacesView(drawer, {
        onNavigateVerse: (ref) => {
          window.dispatchEvent(new CustomEvent('app:open-bible', { detail: ref }));
        },
        onOpenMainMap: (place) => {
          openDrawer = '';
          renderDrawersAndResize();
          focusPlaceOnMap({
            name: place.placeName || place.name || '',
            originalName: place.originalName || '',
            nameEn: place.originalName || '',
            lat: place.lat,
            lng: place.lng,
            lon: place.lng,
            datasetIndex: place.datasetIndex
          }, { openCard: true, resolveOverlays: false });
        }
      });
      return;
    }

    if (openDrawer === 'folder') {
      drawer.innerHTML = `
        <div class="map-verse-tag">Configurações de Mapas — Pasta dos módulos visuais (mapas e fotos são separados automaticamente):</div>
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
          eventBus.emit(EVENTS.TOAST, userErrorMessage(err, 'Não foi possível selecionar a pasta de mapas.'));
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
          eventBus.emit(EVENTS.TOAST, userErrorMessage(err, 'Caminho de pasta inválido. Confira e tente de novo.'));
        }
      });
      return;
    }

    if (openDrawer === 'places') {
      const isAtlas = placesDrawerMode === 'atlas';
      const featureTypes = getPlaceFeatureTypes();
      const lettersList = getPlaceInitialLetters({ featureType: placeTypeFilter });
      let currentFilteredPlaces = [];

      // Busca existente (relevância/filtros) ou atlas (alfabético, todos os
      // lugares, busca pt/en + filtro por livro). Nos dois modos a lista
      // desenha só o lote visível e carrega mais ao rolar.
      const queryPlacesSlice = () => {
        if (isAtlas) {
          const all = atlasFilteredPlaces();
          return {
            items: all.slice(0, visiblePlacesLimit),
            hasMore: all.length > visiblePlacesLimit,
            total: all.length
          };
        }
        const raw = searchKnownPlaces(placeFilterText, {
          featureType: placeTypeFilter,
          letter: placeLetterFilter,
          limit: visiblePlacesLimit + 1
        });
        const hasMore = raw.length > visiblePlacesLimit;
        return {
          items: hasMore ? raw.slice(0, visiblePlacesLimit) : raw,
          hasMore,
          total: null
        };
      };

      const buildPlacesItemsHtml = (list, hasMore, total = null) => (
        list.length
          ? list.map((p, idx) => {
              const isCur = focusedPin && normalizeAscii(focusedPin.name) === normalizeAscii(p.name);
              const ftMeta = getFeatureTypeMeta(p.featureType);
              const modernBit = (p.modernName && normalizeAscii(p.modernName) !== normalizeAscii(p.name))
                ? `${p.modernName} • `
                : '';
              const confBit = (p.confidence !== null && p.confidence !== undefined)
                ? `${Math.round(p.confidence / 10)}% • `
                : '';
              const enBit = (isAtlas && p.nameEn && normalizeAscii(p.nameEn) !== normalizeAscii(p.name))
                ? `${p.nameEn} • `
                : '';
              const chaptersBit = (isAtlas && Array.isArray(p.atlasChapters) && p.atlasChapters.length)
                ? `cap. ${p.atlasChapters.slice(0, 6).join(', ')}${p.atlasChapters.length > 6 ? '…' : ''} • `
                : '';
              const subText = `${enBit}${ftMeta.shortLabel} • ${chaptersBit}${modernBit}${confBit}${formatCoord(p.lat, p.lng)}`;
              return (
                `<button type="button" class="map-index-item${isCur ? ' is-active' : ''}" data-place-pos="${idx}">` +
                  `<span>${escapeHtml(p.name)}</span>` +
                  `<span class="map-index-sub">${escapeHtml(subText)}</span>` +
                '</button>'
              );
            }).join('') + (hasMore ? buildAutoLoadSentinelHtml({
              id: 'map-places-more',
              text: total !== null
                ? `Carregando mais lugares (${total - list.length} restantes)...`
                : 'Carregando mais locais...'
            }) : '')
          : '<div style="font-size:14.5px;color:var(--text-muted);padding:8px;">Nenhum local encontrado para este filtro.</div>'
      );

      const typeChipsHtml = [
        `<button type="button" class="map-type-chip${placeTypeFilter === 'all' ? ' is-active' : ''}" data-place-ftype="all">Todos (${allPlaces.length})</button>`,
        ...featureTypes.map((ft) => (
          `<button type="button" class="map-type-chip${placeTypeFilter === ft.code ? ' is-active' : ''}" data-place-ftype="${escapeHtml(ft.code)}">` +
            `<span>${escapeHtml(ft.shortLabel)} (${ft.count})</span>` +
          '</button>'
        ))
      ].join('');

      const alphaChipsHtml = [
        `<button type="button" class="map-alpha-chip${!placeLetterFilter ? ' is-active' : ''}" data-place-letter="">A–Z</button>`,
        ...lettersList.map((item) => (
          `<button type="button" class="map-alpha-chip${placeLetterFilter === item.letter ? ' is-active' : ''}" data-place-letter="${item.letter}" title="${item.count} locais com ${item.letter}">${item.letter}</button>`
        ))
      ].join('');

      const bookCounts = isAtlas ? getBooksWithPlaceCounts() : [];
      const atlasBookOptionsHtml = isAtlas ? [
        `<option value="0"${atlasBookFilter === 0 ? ' selected' : ''}>Todos os livros (${allPlaces.length} lugares)</option>`,
        ...bookCounts.map((item) => (
          `<option value="${item.book}"${atlasBookFilter === item.book ? ' selected' : ''}>`
          + `${escapeHtml(getBookName(item.book) || `Livro ${item.book}`)} (${item.count})</option>`
        ))
      ].join('') : '';

      drawer.innerHTML = `
        <div class="map-places-mode-bar" role="group" aria-label="Modo da lista de lugares">
          <button type="button" class="map-places-mode-btn${!isAtlas ? ' is-active' : ''}" data-places-mode="search" aria-pressed="${!isAtlas}">Buscar locais</button>
          <button type="button" class="map-places-mode-btn${isAtlas ? ' is-active' : ''}" data-places-mode="atlas" aria-pressed="${isAtlas}">Atlas de lugares</button>
        </div>
        <div class="map-drawer-row">
          <input
            type="search"
            class="map-text-input"
            id="map-place-search-input"
            value="${escapeHtml(placeFilterText)}"
            placeholder="${isAtlas
              ? 'Buscar por nome em português ou inglês...'
              : 'Buscar cidade, monte, rio, sítio arqueológico ou alias...'}"
            autocomplete="off"
          />
        </div>
        ${isAtlas ? `
        <select class="map-select" id="map-atlas-book-select" aria-label="Filtrar lugares por livro">
          ${atlasBookOptionsHtml}
        </select>
        <div class="map-atlas-count" id="map-atlas-count" aria-live="polite"></div>
        ` : `
        <div class="map-type-filter-bar" id="map-type-filter-bar">
          ${typeChipsHtml}
        </div>
        <div class="map-alpha-bar" id="map-alpha-bar">
          ${alphaChipsHtml}
        </div>
        `}
        <div class="map-index-list" id="map-places-list"></div>
      `;

      const placeInput = drawer.querySelector('#map-place-search-input');
      const placesListEl = drawer.querySelector('#map-places-list');
      const typeBar = drawer.querySelector('#map-type-filter-bar');
      const alphaBar = drawer.querySelector('#map-alpha-bar');
      const atlasCountEl = drawer.querySelector('#map-atlas-count');

      const paintPlacesList = ({ preserveScroll = false } = {}) => {
        if (!placesListEl) return;
        const prevScroll = preserveScroll ? placesListEl.scrollTop : 0;
        const { items, hasMore, total } = queryPlacesSlice();
        currentFilteredPlaces = items;
        placesListEl.innerHTML = buildPlacesItemsHtml(currentFilteredPlaces, hasMore, total);
        placesListEl.scrollTop = preserveScroll ? prevScroll : 0;
        if (isAtlas) {
          if (!preserveScroll) drawer.scrollTop = 0;
          if (atlasCountEl && total !== null) {
            const scopeBit = atlasBookFilter
              ? ` em ${getBookName(atlasBookFilter) || ''}`
              : '';
            atlasCountEl.textContent = total
              ? `${total} lugar(es)${scopeBit}, em ordem alfabética — mostrando ${currentFilteredPlaces.length}. Toque num lugar para abrir a ficha e centrar no mapa.`
              : `Nenhum lugar${scopeBit} para esta busca.`;
          }
        }
        if (hasMore) {
          bindAutoLoadSentinel(placesListEl, '#map-places-more', () => {
            visiblePlacesLimit += 100;
            paintPlacesList({ preserveScroll: true });
          }, { root: isAtlas ? drawer : placesListEl });
        }
      };

      paintPlacesList({ preserveScroll: false });

      drawer.querySelectorAll('[data-places-mode]').forEach((modeBtn) => {
        modeBtn.addEventListener('click', () => {
          const nextMode = modeBtn.getAttribute('data-places-mode') === 'atlas' ? 'atlas' : 'search';
          if (nextMode === placesDrawerMode) return;
          placesDrawerMode = nextMode;
          visiblePlacesLimit = 100;
          renderDrawer();
        });
      });

      drawer.querySelector('#map-atlas-book-select')?.addEventListener('change', (ev) => {
        atlasBookFilter = Number(ev.target.value) || 0;
        visiblePlacesLimit = 100;
        paintPlacesList({ preserveScroll: false });
      });

      placeInput?.addEventListener('input', () => {
        placeFilterText = placeInput.value || '';
        visiblePlacesLimit = 100;
        paintPlacesList({ preserveScroll: false });
      });

      if (typeBar) {
        if (placeTypeBarScrollLeft > 0) typeBar.scrollLeft = placeTypeBarScrollLeft;
        typeBar.addEventListener('scroll', () => {
          placeTypeBarScrollLeft = typeBar.scrollLeft;
        }, { passive: true });
        typeBar.addEventListener('click', (ev) => {
          const chip = ev.target.closest('[data-place-ftype]');
          if (!chip) return;
          placeTypeBarScrollLeft = typeBar.scrollLeft;
          placeTypeFilter = chip.getAttribute('data-place-ftype') || 'all';
          visiblePlacesLimit = 100;
          renderDrawer();
        });
      }

      if (alphaBar) {
        if (placeLetterBarScrollLeft > 0) alphaBar.scrollLeft = placeLetterBarScrollLeft;
        alphaBar.addEventListener('scroll', () => {
          placeLetterBarScrollLeft = alphaBar.scrollLeft;
        }, { passive: true });
        alphaBar.addEventListener('click', (ev) => {
          const chip = ev.target.closest('[data-place-letter]');
          if (!chip) return;
          placeLetterBarScrollLeft = alphaBar.scrollLeft;
          const nextLtr = chip.getAttribute('data-place-letter') || '';
          placeLetterFilter = placeLetterFilter === nextLtr ? '' : nextLtr;
          visiblePlacesLimit = 100;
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

    // Drawer de mapas (usado apenas no modo não-encaixado)
    if (!modules.length) {
      drawer.innerHTML = `
        <div class="map-verse-tag">Nenhum atlas cartográfico próprio encontrado. O mapa continua funcionando; para usar um atlas seu, escolha a pasta dele.</div>
        <div class="map-drawer-row">
          <button type="button" class="primary-btn" id="map-no-mod-folder">Escolher pasta de mapas</button>
          <button type="button" class="secondary-btn" id="map-go-photos-btn">Abrir Fotos e Aéreas 1917–1925</button>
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
      : '<div style="font-size:14.5px;color:var(--text-muted);padding:10px 4px;">Nenhum mapa de imagem encontrado para este filtro.</div>';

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
      <div class="map-index-list" id="map-index-list">${itemsHtml}${remainingCount > 0 ? buildAutoLoadSentinelHtml({ id: 'map-load-more-btn', text: `Carregando mais mapas (${remainingCount} restantes)...` }) : ''}</div>
    `;

    drawer.querySelector('#map-atlas-select')?.addEventListener('change', async (ev) => {
      const nextPath = ev.target.value;
      if (!nextPath || nextPath === activeModulePath) return;
      activeModulePath = nextPath;
      setSavedActiveMapModulePath(nextPath);
      globalSearchResults = null;
      visibleMapListLimit = MAP_LIST_PAGE_SIZE;
      activeIndex = await getMapModuleIndex(nextPath);
      if (!isClosed) {
        persistMapState();
        renderDrawer();
      }
    });

    const mapIndexListEl = drawer.querySelector('#map-index-list');
    let drawerVisibleItems = listItems;

    const repaintDrawerMapList = ({ preserveScroll = false } = {}) => {
      if (!mapIndexListEl) return;
      const prevScroll = preserveScroll ? mapIndexListEl.scrollTop : 0;
      const nextCleanQ = normalizeAscii(mapFilterText).trim();
      const nextFiltered = Array.isArray(globalSearchResults)
        ? globalSearchResults
        : activeIndex
            .filter((it) => it.hasImage !== false && !isTocTitle(it.title))
            .filter((it) => !nextCleanQ || normalizeAscii(`${it.title} ${it.tags || ''}`).includes(nextCleanQ))
            .map((it) => ({
              ...it,
              modulePath: activeModulePath,
              moduleTitle: ''
            }));
      drawerVisibleItems = nextFiltered.slice(0, visibleMapListLimit);
      const nextRem = Math.max(0, nextFiltered.length - drawerVisibleItems.length);
      const nextHtml = drawerVisibleItems.length
        ? drawerVisibleItems.map((it, idx) => {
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
        : '<div style="font-size:14.5px;color:var(--text-muted);padding:10px 4px;">Nenhum mapa de imagem encontrado para este filtro.</div>';
      mapIndexListEl.innerHTML = `${nextHtml}${nextRem > 0 ? buildAutoLoadSentinelHtml({ id: 'map-load-more-btn', text: `Carregando mais mapas (${nextRem} restantes)...` }) : ''}`;
      mapIndexListEl.scrollTop = preserveScroll ? prevScroll : 0;
      if (nextRem > 0) {
        bindAutoLoadSentinel(mapIndexListEl, '#map-load-more-btn', () => {
          visibleMapListLimit += MAP_LIST_PAGE_SIZE;
          repaintDrawerMapList({ preserveScroll: true });
        }, { root: mapIndexListEl });
      }
    };

    const searchInput = drawer.querySelector('#map-idx-search-input');
    searchInput?.addEventListener('input', () => {
      mapFilterText = searchInput.value || '';
      globalSearchResults = null;
      visibleMapListLimit = MAP_LIST_PAGE_SIZE;
      repaintDrawerMapList({ preserveScroll: false });
    });

    drawer.querySelector('#map-idx-search-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const q = searchInput ? searchInput.value.trim() : '';
      mapFilterText = q;
      visibleMapListLimit = MAP_LIST_PAGE_SIZE;
      if (!q) {
        globalSearchResults = null;
        repaintDrawerMapList({ preserveScroll: false });
        return;
      }
      globalSearchResults = await searchMaps(q, { limit: 60, kind: 'map' });
      if (!isClosed) repaintDrawerMapList({ preserveScroll: false });
    });

    drawer.querySelector('#map-clear-overlay-btn')?.addEventListener('click', () => {
      openDrawer = '';
      clearOverlay();
      renderDrawersAndResize();
    });

    if (remainingCount > 0 && mapIndexListEl) {
      bindAutoLoadSentinel(mapIndexListEl, '#map-load-more-btn', () => {
        visibleMapListLimit += MAP_LIST_PAGE_SIZE;
        repaintDrawerMapList({ preserveScroll: true });
      }, { root: mapIndexListEl });
    }

    mapIndexListEl?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-map-idx-pos]');
      if (!btn) return;
      const pos = Number(btn.getAttribute('data-map-idx-pos'));
      const chosen = drawerVisibleItems[pos];
      if (!chosen) return;
      openDrawer = '';
      renderDrawersAndResize();
      loadOverlayEntry({
        modulePath: chosen.modulePath || activeModulePath,
        id: chosen.id,
        rowid: chosen.rowid,
        title: chosen.title,
        userSelected: true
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
    syncUnifiedTopbar();
    if (!pop) return;

    if (!showLayersPopover) {
      pop.classList.add('hidden');
      pop.innerHTML = '';
      return;
    }

    pop.classList.remove('hidden');
    const baseBtns = BASE_MAP_LAYERS.map((layer) => (
      `<button type="button" class="map-layer-opt${layer.id === uiPrefs.baseLayerId ? ' is-active' : ''}" data-base-layer="${layer.id}">` +
        `<span>${escapeHtml(layer.name)}</span>` +
      '</button>'
    )).join('');

    const waterOn = toolsCtrl.isWaterBodiesVisible();
    const waterCats = toolsCtrl.getWaterCategoriesMeta();
    const activeCatsCount = waterCats.filter((c) => c.enabled).length;

    const waterSubBtns = waterCats.map((cat) => {
      const lbl = cat.id === 'other' ? 'Outros (Ribeiros/Fontes)' : cat.shortLabel;
      return (
        `<button type="button" class="map-layer-opt map-layer-subopt${cat.enabled ? ' is-active' : ''}" data-water-cat="${escapeHtml(cat.id)}" title="${escapeHtml(cat.label)}">` +
          `<span>${cat.enabled ? '&#9745;' : '&#9744;'}</span>` +
          `<span class="map-water-dot" style="background:${escapeHtml(cat.color)};"></span>` +
          `<span>${escapeHtml(lbl)} (${cat.count})</span>` +
        '</button>'
      );
    }).join('');

    const roadsOn = toolsCtrl.isRomanRoadsVisible();
    const roadsStatus = toolsCtrl.getRomanRoadsStatus();
    const roadsNoteHtml = roadsOn ? `
      <div class="map-layer-note">
        <div><span style="display:inline-block;width:22px;border-top:3px solid #92400e;vertical-align:middle;"></span>
          Traçado certo</div>
        <div><span style="display:inline-block;width:22px;border-top:3px dashed #d97706;vertical-align:middle;"></span>
          Traçado conjecturado (a maioria dos segmentos da fonte)</div>
        <div><span style="display:inline-block;width:22px;border-top:3px dotted #6b7280;vertical-align:middle;"></span>
          Traçado hipotético</div>
        <div>Estradas romanas: Itiner-e (CC BY 4.0), só nas camadas OpenStreetMap/Esri/DARE (Leaflet).
        ${googleActive ? '<strong>No Google a camada fica ligada, mas só aparece ao voltar a uma camada Leaflet.</strong>' : ''}
        ${roadsStatus.loading ? 'Carregando segmentos da área visível…'
          : roadsStatus.error ? `<strong>${escapeHtml(roadsStatus.error)}</strong>`
          : `${roadsStatus.count} segmento(s) desenhado(s) na área visível${roadsStatus.truncated
              ? ` — <strong>limite de ${roadsStatus.limit} segmentos atingido: aproxime o mapa para ver o restante da área</strong>`
              : ''}. Ao mover ou ampliar o mapa, a camada recarrega a nova área.`}
        </div>
      </div>
    ` : '';

    const googleExtrasHtml = googleActive ? `
      <div class="map-layers-heading" style="margin-top:6px;">Google Maps</div>
      <button type="button" class="map-layer-opt" id="map-google-streetview"><span>Street View no local focado</span></button>
      <button type="button" class="map-layer-opt" id="map-google-route"><span>Rota e distância entre pinos</span></button>
      <button type="button" class="map-layer-opt" id="map-google-nearby"><span>Lugares atuais próximos</span></button>
      <button type="button" class="map-layer-opt" id="map-google-address"><span>Endereço moderno do local</span></button>
    ` : '';

    const altResult = showAllPossibilities ? collectAlternativePins() : null;
    const possibilitiesNoteHtml = showAllPossibilities ? `
      <div class="map-layer-note">
        Pinos menores e translúcidos são identificações alternativas dos lugares do escopo atual
        (versículo, capítulo ou livro). Toque num deles para ver a confiança e abrir a ficha do lugar.
        ${altResult && altResult.truncated
          ? `<strong>Mostrando ${altResult.entries.length} de ${altResult.total} pinos alternativos (limite de ${ALT_PIN_LIMIT}).</strong>`
          : `${altResult ? altResult.total : 0} pino(s) alternativo(s) neste escopo.`}
      </div>
    ` : '';

    pop.innerHTML = `
      <div class="map-layers-heading">Mapa Base</div>
      ${baseBtns}
      ${googleExtrasHtml}
      <div class="map-layers-heading" style="margin-top:6px;">Identificações dos Lugares</div>
      <button type="button" class="map-layer-opt${!showAllPossibilities ? ' is-active' : ''}" id="map-possibilities-most-likely" aria-pressed="${!showAllPossibilities}">
        <span>${!showAllPossibilities ? '&#9679;' : '&#9675;'}</span>
        <span>Localização mais provável</span>
      </button>
      <button type="button" class="map-layer-opt${showAllPossibilities ? ' is-active' : ''}" id="map-possibilities-all" aria-pressed="${showAllPossibilities}">
        <span>${showAllPossibilities ? '&#9679;' : '&#9675;'}</span>
        <span>Todas as possibilidades</span>
      </button>
      ${possibilitiesNoteHtml}
      <div class="map-layers-heading" style="margin-top:6px;">Marcadores e Água</div>
      <button type="button" class="map-layer-opt${uiPrefs.showAllPins ? ' is-active' : ''}" id="map-toggle-all-pins">
        <span>${uiPrefs.showAllPins ? '&#9745;' : '&#9744;'}</span>
        <span>Mostrar todos os locais (${allPlaces.length})</span>
      </button>
      <button type="button" class="map-layer-opt${waterOn ? ' is-active' : ''}" id="map-toggle-water-bodies">
        <span>${waterOn ? '&#9745;' : '&#9744;'}</span>
        <span>Corpos d'Água bíblicos${waterOn ? ` (${activeCatsCount}/${waterCats.length})` : ''}</span>
      </button>
      <div class="map-water-sublist" id="map-water-sublist">
        ${waterSubBtns}
      </div>
      <button type="button" class="map-layer-opt${roadsOn ? ' is-active' : ''}" id="map-toggle-roman-roads">
        <span>${roadsOn ? '&#9745;' : '&#9744;'}</span>
        <span>Estradas romanas (Itiner-e)</span>
      </button>
      ${roadsNoteHtml}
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

    pop.querySelector('#map-google-streetview')?.addEventListener('click', () => {
      enterStreetView();
    });

    pop.querySelector('#map-google-route')?.addEventListener('click', async () => {
      if (!googleEngine) return;
      const pts = activePins.filter((pl) => Number.isFinite(Number(pl.lat)) && Number.isFinite(Number(pl.lng)));
      const dest = focusedPin && Number.isFinite(Number(focusedPin.lat)) ? focusedPin : pts[pts.length - 1];
      const orig = pts.find((pl) => dest && normalizeAscii(pl.name) !== normalizeAscii(dest.name));
      if (!orig || !dest) {
        eventBus.emit(EVENTS.TOAST, 'Mostre pelo menos dois pinos (capítulo/livro) para traçar a rota.');
        return;
      }
      showLayersPopover = false;
      renderLayersPopover();
      eventBus.emit(EVENTS.TOAST, `Traçando rota de ${orig.name} até ${dest.name}...`);
      const res = await googleEngine.directionsBetween(
        { lat: Number(orig.lat), lng: Number(orig.lng) },
        { lat: Number(dest.lat), lng: Number(dest.lng) },
        { incluirCarro: true }
      );
      if (isClosed) return;
      if (!res || !res.ok) {
        eventBus.emit(EVENTS.TOAST, (res && res.reason) || 'Rota indisponível entre estes locais.');
        return;
      }
      googleRouteCard = {
        origem: orig.name,
        destino: dest.name,
        aPe: res.aPe || null,
        deCarro: res.deCarro || null,
        erroAPe: res.erroAPe || '',
        erroDeCarro: res.erroDeCarro || '',
        recolhido: false
      };
      renderGoogleRouteCard();
    });

    pop.querySelector('#map-google-nearby')?.addEventListener('click', async () => {
      if (!googleEngine || !focusedPin) return;
      showLayersPopover = false;
      renderLayersPopover();
      const res = await googleEngine.searchNearbyPlaces(focusedPin.lat, focusedPin.lng, 2000);
      if (isClosed) return;
      if (!res || !res.ok) {
        eventBus.emit(EVENTS.TOAST, (res && res.reason) || 'Busca de lugares indisponível.');
        return;
      }
      const names = (res.lugares || []).slice(0, 5).map((l) => l.nome).filter(Boolean);
      eventBus.emit(EVENTS.TOAST, names.length
        ? `Perto de ${focusedPin.name}: ${names.join(', ')}`
        : `Nenhum lugar atual encontrado perto de ${focusedPin.name}.`);
    });

    pop.querySelector('#map-google-address')?.addEventListener('click', async () => {
      if (!googleEngine || !focusedPin) return;
      showLayersPopover = false;
      renderLayersPopover();
      const res = await googleEngine.reverseGeocode(focusedPin.lat, focusedPin.lng);
      if (isClosed) return;
      eventBus.emit(EVENTS.TOAST, res && res.ok
        ? `${focusedPin.name} hoje: ${res.enderecoFormatado}`
        : ((res && res.reason) || 'Endereço moderno indisponível.'));
    });

    pop.querySelector('#map-possibilities-most-likely')?.addEventListener('click', () => {
      setShowAllPossibilities(false);
    });

    pop.querySelector('#map-possibilities-all')?.addEventListener('click', () => {
      setShowAllPossibilities(true);
    });

    pop.querySelector('#map-toggle-all-pins')?.addEventListener('click', () => {
      uiPrefs = saveMapUiPrefs({ showAllPins: !uiPrefs.showAllPins });
      renderAllPlacesLayer();
      renderLayersPopover();
    });

    pop.querySelector('#map-toggle-water-bodies')?.addEventListener('click', () => {
      toolsCtrl.toggleWaterBodies();
    });

    pop.querySelector('#map-toggle-roman-roads')?.addEventListener('click', () => {
      toolsCtrl.toggleRomanRoads();
    });

    pop.querySelectorAll('[data-water-cat]').forEach((catBtn) => {
      catBtn.addEventListener('click', () => {
        const catId = catBtn.getAttribute('data-water-cat') || '';
        if (catId) toolsCtrl.toggleWaterCategory(catId);
      });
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
    bar.classList.toggle('hidden', !hasImg || viewMode !== 'geo' || streetViewActive);

    const pct = Math.round(uiPrefs.overlayOpacity * 100);
    if (toggleBtn) {
      toggleBtn.textContent = uiPrefs.overlayVisible ? 'Mapa ON' : 'Mapa OFF';
      toggleBtn.classList.toggle('is-active', uiPrefs.overlayVisible);
    }
    if (slider) slider.value = String(pct);
    if (valEl) valEl.textContent = `${pct}%`;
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

    if (infoCardMode === 'location' && focusedPin) {
      const relKey = getPlaceRelationKey(focusedPin);
      const activeRel = focusedRelations.key === relKey ? focusedRelations : null;

      renderLocationInfoCard(card, {
        place: focusedPin,
        relations: activeRel,
        showAllEvents: showAllPlaceEvents,
        showAllPeople: showAllPlacePeople,
        photoModulesCount: photoModules.length,
        localPhotoCount: focusedPlacePhotoCount,
        isShowingCandidates: toolsCtrl.isShowingCandidatesFor(focusedPin),
        onClose: () => {
          infoCardMode = '';
          renderInfoCard();
        },
        onToggleCandidates: (place) => {
          toolsCtrl.toggleCandidatesForPlace(place);
          renderInfoCard();
        },
        onPanToCoords: (lat, lng, zoom) => {
          if (leafletMap && viewMode === 'geo' && Number.isFinite(lat) && Number.isFinite(lng)) {
            leafletMap.setView([lat, lng], Math.max(leafletMap.getZoom(), zoom || 10), { animate: true });
          }
        },
        onOpenJourneyStop: (journeyId, stopIndex) => {
          infoCardMode = '';
          renderInfoCard();
          routesCtrl.activateJourneyStop(journeyId, stopIndex, { fitStop: true });
          openDrawer = 'routes';
          renderDrawersAndResize();
        },
        onJumpPlace: (target) => {
          focusPlaceOnMap(target, {
            openCard: true,
            resolveOverlays: true,
            zoom: 6,
            replacePinsIfMissing: true
          });
        },
        onOpenEvent: (eventId) => {
          if (typeof onOpenEvent === 'function') {
            cleanupAndClose();
            onOpenEvent({ eventId });
          }
        },
        onOpenPerson: (personId) => {
          if (typeof onOpenPerson === 'function') {
            cleanupAndClose();
            onOpenPerson({ personId });
          }
        },
        onShowMoreEvents: () => {
          showAllPlaceEvents = true;
          renderInfoCard();
        },
        onShowMorePeople: () => {
          showAllPlacePeople = true;
          renderInfoCard();
        },
        onOpenLocalPhotos: () => openPhotosFromMap({ tab: 'local', place: focusedPin }),
        onOpenAerialPlate: (plateId, placeObj) => openPhotosFromMap({
          tab: 'aerial',
          plateId,
          place: placeObj || focusedPin
        })
      });
      return;
    }

    if (infoCardMode === 'map' && currentOverlayEntry) {
      const b = currentOverlayEntry.resolvedBounds;
      const geoStatus = b && b.exact
        ? 'Coordenadas geográficas exatas (tabela map do módulo)'
        : 'Enquadramento estimado automaticamente pelo título do mapa';
      const cleanAttrib = formatCleanOverlayAttribution(currentOverlayEntry.attribution);

      card.classList.remove('hidden');
      card.innerHTML = `
        <div class="map-info-card-head">
          <strong>${escapeHtml(stripHtmlToPlainText(currentOverlayEntry.title) || 'Informações do Mapa')}</strong>
          <button type="button" class="map-ctrl-btn" id="map-info-close">&times;</button>
        </div>
        ${cleanAttrib ? `<div style="margin-bottom:4px;">${escapeHtml(cleanAttrib)}</div>` : ''}
        <div style="font-size:13px;color:var(--text-muted);">${escapeHtml(geoStatus)}</div>
        ${b ? `<div style="margin-top:4px;font-size:12.5px;color:var(--text-muted);">Limites: S ${b.south.toFixed(2)}° • O ${b.west.toFixed(2)}° • N ${b.north.toFixed(2)}° • L ${b.east.toFixed(2)}°</div>` : ''}
      `;
      card.querySelector('#map-info-close')?.addEventListener('click', () => {
        infoCardMode = '';
        renderInfoCard();
      });
      return;
    }

    card.classList.add('hidden');
  }


  function isGoogleBaseLayer(cfg) {
    return Boolean(cfg && cfg.provider === 'google');
  }

  function currentCamera() {
    if (googleActive && googleEngine) {
      const cam = googleEngine.getCamera();
      if (cam) return cam;
    }
    if (leafletMap) {
      try {
        const c = leafletMap.getCenter();
        return { lat: c.lat, lng: c.lng, zoom: leafletMap.getZoom() };
      } catch (err) { /* noop */ }
    }
    return {
      lat: focusedPin && Number.isFinite(Number(focusedPin.lat)) ? Number(focusedPin.lat) : savedLat,
      lng: focusedPin && Number.isFinite(Number(focusedPin.lng)) ? Number(focusedPin.lng) : savedLng,
      zoom: savedZoom || 6
    };
  }

  // -- Todas as possibilidades: pinos das identificações alternativas -------
  // Escopo = lugares visíveis agora (activePins: versículo/capítulo/livro).
  // Candidatas coladas no pino principal (< ~110 m) ficam de fora do desenho
  // — ficariam escondidas sob ele; continuam listadas na ficha do lugar.
  function alternativeCandidatesOf(place) {
    const cands = place && Array.isArray(place.candidates) ? place.candidates : [];
    const pLat = Number(place && place.lat);
    const pLng = Number(place && place.lng);
    const seen = new Set();
    return cands
      .filter((c) => c && Number.isFinite(Number(c.lat)) && Number.isFinite(Number(c.lng)))
      .filter((c) => {
        if (Number.isFinite(pLat) && Number.isFinite(pLng)
          && Math.hypot(Number(c.lat) - pLat, Number(c.lng) - pLng) < 0.001) return false;
        const sig = `${Number(c.lat).toFixed(4)}|${Number(c.lng).toFixed(4)}`;
        if (seen.has(sig)) return false;
        seen.add(sig);
        return true;
      })
      .slice()
      .sort((a, b) => (Number(b.confidence) || 0) - (Number(a.confidence) || 0));
  }

  // Coleta com teto: rodízio entre os lugares (1ª candidata de cada um,
  // depois a 2ª...) para o corte não apagar todas as alternativas de um
  // lugar só. Dentro de cada lugar, maior confiança primeiro.
  function collectAlternativePins() {
    if (!showAllPossibilities) return { entries: [], total: 0, truncated: false };
    const groups = [];
    const seenPlaces = new Set();
    for (const place of activePins) {
      if (!place || !place.name) continue;
      const sig = `${normalizeAscii(place.name)}|${Number(place.lat).toFixed(2)}|${Number(place.lng).toFixed(2)}`;
      if (seenPlaces.has(sig)) continue;
      seenPlaces.add(sig);
      const cands = alternativeCandidatesOf(place);
      if (cands.length) groups.push({ place, cands });
    }
    const total = groups.reduce((sum, g) => sum + g.cands.length, 0);
    const entries = [];
    const maxRank = groups.reduce((max, g) => Math.max(max, g.cands.length), 0);
    for (let rank = 0; rank < maxRank && entries.length < ALT_PIN_LIMIT; rank++) {
      for (const g of groups) {
        if (entries.length >= ALT_PIN_LIMIT) break;
        if (g.cands[rank]) entries.push({ place: g.place, candidate: g.cands[rank] });
      }
    }
    return { entries, total, truncated: total > entries.length };
  }

  function alternativePinTitle(entry) {
    const candName = String((entry.candidate && entry.candidate.name) || '').trim();
    const conf = Math.round((Number(entry.candidate && entry.candidate.confidence) || 0) / 10);
    const altBit = candName && normalizeAscii(candName) !== normalizeAscii(entry.place.name)
      ? `alternativa: ${candName}`
      : 'identificação alternativa';
    return `${entry.place.name} — ${altBit} • confiança ${conf}%`;
  }

  function maybeWarnAlternativeTruncation(result) {
    if (!result || !result.truncated) {
      altTruncationNoticeKey = '';
      return;
    }
    const key = `${pinScopeMode}:${scopeBook}:${scopeChapter}:${activePins.length}:${result.total}`;
    if (key === altTruncationNoticeKey) return;
    altTruncationNoticeKey = key;
    eventBus.emit(EVENTS.TOAST,
      `Todas as possibilidades: mostrando ${result.entries.length} de ${result.total} pinos alternativos `
      + `(limite de ${ALT_PIN_LIMIT} para não travar o mapa). Reduza o escopo para ver todos.`);
  }

  // Toque num pino alternativo: abre a ficha do lugar (com as candidatas e
  // a confiança) sem tirar o ponto tocado da tela.
  async function openAlternativePlace(entry) {
    if (!entry || !entry.place || !entry.candidate) return;
    const zoomBefore = currentCamera().zoom;
    await focusPlaceOnMap(entry.place, {
      openCard: true,
      resolveOverlays: false,
      replacePinsIfMissing: false
    });
    if (isClosed) return;
    const lat = Number(entry.candidate.lat);
    const lng = Number(entry.candidate.lng);
    if (viewMode === 'geo' && Number.isFinite(lat) && Number.isFinite(lng)) {
      const zoom = Number.isFinite(Number(zoomBefore)) ? Number(zoomBefore) : 6;
      if (googleActive && googleEngine) googleEngine.setView(lat, lng, zoom);
      else if (leafletMap) leafletMap.setView([lat, lng], zoom, { animate: true });
    }
    eventBus.emit(EVENTS.TOAST, alternativePinTitle(entry));
  }

  function setShowAllPossibilities(next) {
    const value = Boolean(next);
    if (value === showAllPossibilities) return;
    showAllPossibilities = value;
    altTruncationNoticeKey = '';
    try { window.localStorage.setItem(ALT_PREF_KEY, value ? '1' : '0'); } catch (err) { /* sem persistência */ }
    const result = collectAlternativePins();
    renderActivePinsOnLeaflet(result);
    renderLayersPopover();
    if (value && !result.truncated) {
      eventBus.emit(EVENTS.TOAST, result.total
        ? `Todas as possibilidades: ${result.total} pino(s) alternativo(s) dos lugares do escopo atual.`
        : 'Todas as possibilidades: nenhuma identificação alternativa nos lugares do escopo atual.');
    }
  }

  // -- Atlas de lugares: todos os lugares em ordem alfabética ---------------
  // Base em cache (ordenada + texto de busca pronto): a lista só desenha um
  // lote por vez (rolagem incremental), nunca os ~1.500 itens de uma vez.
  // Filtro por livro = união dos capítulos do livro, porque
  // getDatasetLocationsForBook corta em 400 e Josué tem 431 lugares.
  function atlasBaseEntries() {
    if (atlasBaseCache.source === allPlaces && atlasBaseCache.book === atlasBookFilter) {
      return atlasBaseCache.entries;
    }
    let places;
    if (atlasBookFilter >= 1 && atlasBookFilter <= 66) {
      const meta = getBookMeta(atlasBookFilter);
      const chapterCount = meta && Number(meta.chapters) > 0 ? Number(meta.chapters) : 0;
      const bySig = new Map();
      for (let chapter = 1; chapter <= chapterCount; chapter++) {
        for (const rec of getDatasetLocationsForChapterUnique(atlasBookFilter, chapter)) {
          const sig = `${normalizeAscii(rec.name)}|${Number(rec.lat).toFixed(2)}|${Number(rec.lng).toFixed(2)}`;
          let item = bySig.get(sig);
          if (!item) {
            item = { place: { ...rec, atlasChapters: [] }, chapters: new Set() };
            bySig.set(sig, item);
          }
          item.chapters.add(chapter);
        }
      }
      places = Array.from(bySig.values()).map((item) => {
        item.place.atlasChapters = Array.from(item.chapters).sort((a, b) => a - b);
        return item.place;
      });
    } else {
      places = allPlaces.slice();
    }
    const entries = places
      .filter((p) => p && p.name && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)))
      .map((place) => ({
        place,
        hay: normalizeAscii([
          place.name,
          place.nameEn || '',
          place.modernName || '',
          ...(Array.isArray(place.aliases) ? place.aliases : [])
        ].join(' '))
      }))
      .sort((a, b) => a.place.name.localeCompare(b.place.name, 'pt')
        || String(a.place.nameEn || '').localeCompare(String(b.place.nameEn || ''), 'en'));
    atlasBaseCache = { source: allPlaces, book: atlasBookFilter, entries };
    return entries;
  }

  function atlasFilteredPlaces() {
    const query = normalizeAscii(placeFilterText).trim();
    const tokens = query.split(/\s+/).filter(Boolean);
    const entries = atlasBaseEntries();
    if (!tokens.length) return entries.map((entry) => entry.place);
    // Com busca, nome exato/prefixo (pt ou en) vem primeiro — senão
    // "jerusalem" enterraria Jerusalém entre dezenas de aliases — e o
    // restante continua em ordem alfabética.
    const rankOf = (place) => {
      const names = [normalizeAscii(place.name), normalizeAscii(place.nameEn || '')];
      if (names.some((name) => name === query)) return 0;
      if (names.some((name) => name.startsWith(query))) return 1;
      return 2;
    };
    return entries
      .filter((entry) => tokens.every((token) => entry.hay.includes(token)))
      .map((entry) => entry.place)
      .sort((a, b) => (rankOf(a) - rankOf(b)) || a.name.localeCompare(b.name, 'pt'));
  }

  function syncGooglePins(altResult) {
    if (!googleEngine) return;
    // labelPriority alimenta o declutter de nomes do motor Google:
    // escopo 2 > todos os lugares 1 > candidato alternativo 0
    // (o focado sempre vence dentro do motor).
    const pins = activePins.map((pin) => ({ ...pin, labelPriority: 2 }));
    if (uiPrefs.showAllPins) {
      for (const pl of allPlaces) {
        if (!activePins.some((a) => normalizeAscii(a.name) === normalizeAscii(pl.name))) {
          pins.push({ ...pl, labelPriority: 1 });
        }
      }
    }
    const result = altResult || collectAlternativePins();
    for (const entry of result.entries) {
      pins.push({
        name: entry.place.name,
        lat: Number(entry.candidate.lat),
        lng: Number(entry.candidate.lng),
        labelPriority: 0,
        isAlternativeCandidate: true,
        alternativeTitle: alternativePinTitle(entry),
        alternativePlace: entry.place,
        alternativeCandidate: entry.candidate
      });
    }
    googleEngine.setPins(pins, focusedPin ? focusedPin.name : '');
  }

  function syncGoogleOverlay() {
    if (!googleEngine) return;
    const entry = currentOverlayEntry;
    const img = entry && Array.isArray(entry.images) ? entry.images[0] : null;
    const b = entry && entry.resolvedBounds;
    if (!img || !img.url || !isValidGeoBounds(b)) {
      googleEngine.setOverlay(null);
      return;
    }
    googleEngine.setOverlay({
      url: img.url,
      bounds: b,
      opacity: uiPrefs.overlayVisible ? uiPrefs.overlayOpacity : 0,
      visible: uiPrefs.overlayVisible
    });
  }

  function showGoogleHost(show) {
    const gHost = document.getElementById('map-google-host');
    const lHost = document.getElementById('map-leaflet-host');
    if (gHost) gHost.classList.toggle('hidden', !show || viewMode === 'image');
    if (lHost) lHost.classList.toggle('hidden', show || viewMode === 'image');
    if (!show && leafletMap && viewMode === 'geo') {
      const mapAtSchedule = leafletMap;
      window.requestAnimationFrame(() => {
        // Fechar/trocar de área zera leafletMap antes do frame
        // (pré-voo navegando rápido): sem guarda, o callback tardio
        // lançava TypeError em invalidateSize de null.
        if (!isClosed && leafletMap === mapAtSchedule) mapAtSchedule.invalidateSize();
      });
    }
    if (show && googleEngine) {
      const engineAtSchedule = googleEngine;
      window.requestAnimationFrame(() => {
        // Idem para o motor Google: destroyMapInstance zera
        // googleEngine; o rAF pendente lia resize de null
        // (relatório de logs v1.0.1668, 19/12/2026).
        if (!isClosed && googleEngine === engineAtSchedule) engineAtSchedule.resize();
      });
    }
  }

  async function activateGoogleEngine(cfg) {
    if (googleActivating || isClosed) return;
    const avail = isGoogleMapsAvailable();
    if (!avail.ok) {
      fallbackFromGoogle(avail.reason);
      return;
    }
    googleActivating = true;
    try {
      if (!googleEngine) {
        googleEngine = createGoogleMapsEngine({
          host: document.getElementById('map-google-host'),
          onPinClick: (pin) => {
            if (pin && pin.isAlternativeCandidate && pin.alternativePlace) {
              openAlternativePlace({ place: pin.alternativePlace, candidate: pin.alternativeCandidate });
              return;
            }
            focusPlaceOnMap(pin, { openCard: true, resolveOverlays: false, replacePinsIfMissing: false });
          },
          onMapClick: () => {
            if (activeTopMenu) { closeTopDropdowns(); return; }
            if (showLayersPopover) { showLayersPopover = false; renderLayersPopover(); }
            if (infoCardMode) { infoCardMode = ''; renderInfoCard(); }
          },
          onCameraChanged: () => { if (!isClosed && googleActive) persistMapState(); },
          onStreetViewChanged: (visible) => handleStreetViewChanged(visible),
          onError: (err) => {
            if (!isClosed && googleActive) fallbackFromGoogle(err && err.reason);
          }
        });
      }
      const cam = currentCamera();
      showGoogleHost(true);
      const res = await googleEngine.init({ center: { lat: cam.lat, lng: cam.lng }, zoom: cam.zoom || 6, mapType: cfg.mapType || 'hybrid' });
      if (isClosed) return;
      if (!res || !res.ok) {
        fallbackFromGoogle(res && res.reason);
        return;
      }
      googleActive = true;
      googleEngine.setMapType(cfg.mapType || 'hybrid');
      googleEngine.setView(cam.lat, cam.lng, cam.zoom || 6);
      syncGooglePins();
      syncGoogleOverlay();
      showGoogleHost(true);
      updateAttributionBar();
    } catch (err) {
      fallbackFromGoogle('Não foi possível abrir o Google Maps; voltando ao mapa reserva.');
    } finally {
      googleActivating = false;
    }
  }

  function fallbackFromGoogle(reason) {
    clearGoogleRoute();
    googleActive = false;
    streetViewActive = false;
    streetViewReturnState = null;
    syncStreetViewUi();
    showGoogleHost(false);
    if (isGoogleBaseLayer(getActiveBaseLayerConfig())) {
      uiPrefs = saveMapUiPrefs({ baseLayerId: 'osm' });
    }
    applyBaseLayerToLeaflet();
    updateAttributionBar();
    if (showLayersPopover) renderLayersPopover();
    eventBus.emit(EVENTS.TOAST, reason || 'Google Maps indisponível; usando OpenStreetMap.');
  }

  function deactivateGoogleEngine() {
    if (!googleActive) { showGoogleHost(false); return; }
    const cam = currentCamera();
    clearGoogleRoute();
    googleActive = false;
    streetViewActive = false;
    streetViewReturnState = null;
    if (googleEngine) googleEngine.closeStreetView();
    syncStreetViewUi();
    showGoogleHost(false);
    if (leafletMap && cam) {
      leafletMap.setView([cam.lat, cam.lng], cam.zoom || 6, { animate: false });
    }
  }

  function applyBaseLayerToLeaflet() {
    const activeCfg = getActiveBaseLayerConfig();
    if (isGoogleBaseLayer(activeCfg)) {
      if (googleActive && googleEngine) {
        googleEngine.setMapType(activeCfg.mapType || 'hybrid');
        showGoogleHost(true);
      } else {
        activateGoogleEngine(activeCfg);
      }
      return;
    }
    deactivateGoogleEngine();
    if (!leafletMap || !window.L) return;
    if (baseTileLayer) {
      try { leafletMap.removeLayer(baseTileLayer); } catch (err) { /* noop */ }
      baseTileLayer = null;
    }
    if (baseOverlayTileLayer) {
      try { leafletMap.removeLayer(baseOverlayTileLayer); } catch (err) { /* noop */ }
      baseOverlayTileLayer = null;
    }

    const cfg = getActiveBaseLayerConfig();
    if (!cfg || !cfg.url) return;

    const opts = {
      maxZoom: cfg.maxZoom || 18,
      attribution: cfg.attribution || ''
    };
    if (Number.isFinite(cfg.maxNativeZoom)) opts.maxNativeZoom = cfg.maxNativeZoom;
    if (Number.isFinite(cfg.minNativeZoom)) opts.minNativeZoom = cfg.minNativeZoom;
    if (cfg.subdomains) opts.subdomains = cfg.subdomains;
    baseTileLayer = window.L.tileLayer(cfg.url, opts).addTo(leafletMap);

    if (cfg.overlayUrl) {
      const overlayOpts = {
        maxZoom: cfg.maxZoom || 18,
        zIndex: 210,
        opacity: 0.92
      };
      if (Number.isFinite(cfg.maxNativeZoom)) overlayOpts.maxNativeZoom = cfg.maxNativeZoom;
      if (cfg.subdomains) overlayOpts.subdomains = cfg.subdomains;
      baseOverlayTileLayer = window.L.tileLayer(cfg.overlayUrl, overlayOpts).addTo(leafletMap);
    }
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

  // Pino alternativo: menor, translúcido e vazado, para não competir com o
  // pino da localização mais provável.
  function createAlternativePinIcon() {
    if (!window.L) return null;
    return window.L.divIcon({
      className: 'map-bible-pin',
      html: '<div class="map-bible-pin-dot map-bible-pin-dot--alternative"></div>',
      iconSize: [10, 10],
      iconAnchor: [5, 5]
    });
  }

  // Liga o nome permanente ao pino e registra para o declutter.
  // priority: focado 100 (quem chama), escopo 2, todos os lugares 1,
  // candidato alternativo 0.
  function bindPinNameLabel(marker, name, lat, lng, priority, extraClass = '') {
    const label = String(name || '').trim();
    if (!label) return;
    marker.bindTooltip(escapeHtml(label), {
      permanent: true,
      direction: 'bottom',
      offset: [0, 8],
      className: `map-pin-tooltip${extraClass ? ` ${extraClass}` : ''}`
    });
    pinLabelEntries.push({ marker, name: label, lat: Number(lat), lng: Number(lng), priority });
  }

  function dropPinNameLabels(predicate) {
    pinLabelEntries = pinLabelEntries.filter((entry) => !predicate(entry));
  }

  /**
   * Declutter dos nomes permanentes: greedy por prioridade sobre a
   * caixa estimada do rótulo em pixels do contêiner (grade espacial,
   * "todos os lugares" pode passar de mil pinos). Nome escondido volta
   * ao aproximar o zoom; o pino e o clique nunca somem.
   */
  function refreshPinLabels() {
    if (!leafletMap || !pinLabelEntries.length) return;
    const ranked = pinLabelEntries
      .map((entry, index) => ({ entry, index }))
      .sort((a, b) => (b.entry.priority - a.entry.priority) || (a.index - b.index));
    const cell = 96;
    const grid = new Map();
    for (const { entry } of ranked) {
      const tooltip = typeof entry.marker.getTooltip === 'function'
        ? entry.marker.getTooltip()
        : null;
      const el = tooltip && typeof tooltip.getElement === 'function'
        ? tooltip.getElement()
        : null;
      if (!el) continue;
      let point = null;
      try {
        point = leafletMap.latLngToContainerPoint([entry.lat, entry.lng]);
      } catch (err) { point = null; }
      if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
        el.style.display = '';
        continue;
      }
      const width = Math.min(200, entry.name.length * 7 + 14);
      const box = {
        left: point.x - width / 2,
        right: point.x + width / 2,
        top: point.y + 9,
        bottom: point.y + 9 + 20
      };
      const cellX = Math.floor(point.x / cell);
      const cellY = Math.floor(point.y / cell);
      let collides = false;
      for (let dx = -2; dx <= 2 && !collides; dx += 1) {
        for (let dy = -2; dy <= 2 && !collides; dy += 1) {
          const placed = grid.get(`${cellX + dx}:${cellY + dy}`) || [];
          for (const other of placed) {
            if (box.left < other.right + 2 && box.right > other.left - 2
              && box.top < other.bottom + 2 && box.bottom > other.top - 2) {
              collides = true;
              break;
            }
          }
        }
      }
      el.style.display = collides ? 'none' : '';
      if (collides) continue;
      const key = `${cellX}:${cellY}`;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(box);
    }
  }

  function renderAlternativePinsOnLeaflet(result) {
    if (!leafletMap || !window.L) return;
    if (altPinsLayer) {
      altPinsLayer.clearLayers();
    } else {
      altPinsLayer = window.L.layerGroup().addTo(leafletMap);
    }
    dropPinNameLabels((entry) => entry.priority === 0);
    if (!showAllPossibilities || !result) {
      refreshPinLabels();
      return;
    }
    for (const entry of result.entries) {
      const lat = Number(entry.candidate.lat);
      const lng = Number(entry.candidate.lng);
      const marker = window.L.marker([lat, lng], {
        icon: createAlternativePinIcon(),
        zIndexOffset: 320,
        opacity: 0.85,
        title: alternativePinTitle(entry)
      });
      // Nome permanente também no candidato (menor/âmbar, menor
      // prioridade no declutter); a confiança segue no título/toque.
      bindPinNameLabel(marker, entry.place && entry.place.name, lat, lng, 0,
        'map-pin-tooltip--alternative');
      marker.on('click', () => {
        if (toolsCtrl.isRulerActive()) {
          toolsCtrl.handleMapClick({ lat, lng });
          return;
        }
        openAlternativePlace(entry);
      });
      marker.addTo(altPinsLayer);
    }
    refreshPinLabels();
  }

  function renderActivePinsOnLeaflet(altResult) {
    const result = altResult || collectAlternativePins();
    maybeWarnAlternativeTruncation(result);
    if (!leafletMap || !window.L) {
      syncGooglePins(result);
      return;
    }
    if (activePinsLayer) {
      activePinsLayer.clearLayers();
    } else {
      activePinsLayer = window.L.layerGroup().addTo(leafletMap);
    }

    const denseMode = activePins.length > 12;
    dropPinNameLabels((entry) => entry.priority >= 2);

    for (const loc of activePins) {
      if (!Number.isFinite(Number(loc.lat)) || !Number.isFinite(Number(loc.lng))) continue;
      const isFocused = Boolean(focusedPin && normalizeAscii(focusedPin.name) === normalizeAscii(loc.name));
      const marker = window.L.marker([loc.lat, loc.lng], {
        icon: createPinIcon(denseMode && !isFocused),
        zIndexOffset: isFocused ? 560 : 500
      });
      // Nome permanente em todos (não só no focado nem só até 12 pinos);
      // quem colidir com nome de maior prioridade some até aproximar.
      bindPinNameLabel(marker, loc.name, loc.lat, loc.lng, isFocused ? 100 : 2,
        isFocused ? 'map-pin-tooltip--focused' : '');
      marker.on('click', () => {
        if (toolsCtrl.isRulerActive()) {
          toolsCtrl.handleMapClick({ lat: loc.lat, lng: loc.lng });
          return;
        }
        focusPlaceOnMap(loc, {
          openCard: true,
          resolveOverlays: false,
          replacePinsIfMissing: false
        });
      });
      marker.addTo(activePinsLayer);
    }
    renderAlternativePinsOnLeaflet(result);
    syncGooglePins(result);
  }

  function renderAllPlacesLayer() {
    if (!leafletMap || !window.L) {
      syncGooglePins();
      return;
    }
    if (allPinsLayer) {
      allPinsLayer.clearLayers();
    } else {
      allPinsLayer = window.L.layerGroup().addTo(leafletMap);
    }

    dropPinNameLabels((entry) => entry.priority === 1);
    if (!uiPrefs.showAllPins) {
      refreshPinLabels();
      return;
    }

    const activeNames = new Set(activePins.map((p) => normalizeAscii(p.name)));
    for (const place of allPlaces) {
      if (activeNames.has(normalizeAscii(place.name))) continue;
      const m = window.L.marker([place.lat, place.lng], {
        icon: createPinIcon(true),
        zIndexOffset: 100
      });
      // Nome permanente também em "todos os lugares" (prioridade abaixo
      // do escopo; o declutter mantém só os que cabem no zoom atual).
      bindPinNameLabel(m, place.name, place.lat, place.lng, 1);
      m.on('click', () => {
        if (toolsCtrl.isRulerActive()) {
          toolsCtrl.handleMapClick({ lat: place.lat, lng: place.lng });
          return;
        }
        focusPlaceOnMap(place, {
          openCard: true,
          resolveOverlays: false,
          replacePinsIfMissing: false
        });
      });
      m.addTo(allPinsLayer);
    }
    refreshPinLabels();
    syncGooglePins();
  }

  function applyOverlayToLeaflet() {
    if (!leafletMap || !window.L) return;
    if (imageOverlayLayer) {
      try { leafletMap.removeLayer(imageOverlayLayer); } catch (err) { /* noop */ }
      imageOverlayLayer = null;
    }

    if (!currentOverlayEntry || !Array.isArray(currentOverlayEntry.images) || !currentOverlayEntry.images.length) {
      syncGoogleOverlay();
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
    syncGoogleOverlay();
  }

  function focusMapOnPinsAndOverlay({ preferPin = false } = {}) {
    if (!leafletMap || !window.L) return;

    if (preferPin && focusedPin && Number.isFinite(Number(focusedPin.lat))) {
      if (googleActive && googleEngine) googleEngine.setView(focusedPin.lat, focusedPin.lng, Math.max(currentCamera().zoom || 6, 6));
      else if (leafletMap) leafletMap.setView([focusedPin.lat, focusedPin.lng], 6, { animate: true });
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
    overlayExplicitlyCleared = true;
    applyOverlayToLeaflet();
    if (viewMode === 'image' && !leafletUnavailable) {
      viewMode = 'geo';
    }
    persistMapState();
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
      rawStage.innerHTML = '<div style="padding:20px;text-align:center;font-size:15px;color:var(--text-muted);">Selecione um mapa na segunda caixa da barra superior (<strong>Mapas</strong>).</div>';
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
    if (host) host.classList.toggle('hidden', isImg || googleActive);
    const gHost = document.getElementById('map-google-host');
    if (gHost) gHost.classList.toggle('hidden', isImg || !googleActive);
    if (!isImg && googleActive && googleEngine) {
      const engineAtSchedule = googleEngine;
      window.requestAnimationFrame(() => {
        if (!isClosed && googleEngine === engineAtSchedule) engineAtSchedule.resize();
      });
    }
    if (rawStage) rawStage.classList.toggle('hidden', !isImg);
    if (rightCtrl) rightCtrl.classList.toggle('hidden', isImg);

    if (isImg) {
      if (toolsCtrl.isRulerActive()) toolsCtrl.setRulerActive(false);
      showLayersPopover = false;
      renderLayersPopover();
      renderRawImageStage();
    } else if (leafletMap) {
      const mapAtSchedule = leafletMap;
      window.requestAnimationFrame(() => {
        if (!isClosed && leafletMap === mapAtSchedule) mapAtSchedule.invalidateSize();
      });
    }

    syncOpacityBar();
    renderGoogleRouteCard();
    updateAttributionBar();
  }

  async function loadOverlayEntry({ modulePath, id = '', rowid = -1, title = '', skipFocus = false, userSelected = false }) {
    if (!modulePath) return;
    // Lote A13b: sequência do pedido — mapa lento pedido antes não
    // sobrescreve o mapa novo que o Fabio escolheu depois.
    const seq = ++overlaySeq;
    const stale = () => isClosed || seq !== overlaySeq;
    try {
      if (modulePath !== activeModulePath) {
        activeModulePath = modulePath;
        setSavedActiveMapModulePath(modulePath);
        const index = await getMapModuleIndex(modulePath);
        if (stale()) return;
        activeIndex = index;
      } else if (!activeIndex.length) {
        const index = await getMapModuleIndex(modulePath);
        if (stale()) return;
        activeIndex = index;
      }

      const entry = await getMapEntry({ modulePath, id, rowid, title });
      if (stale()) return;

      if (!entry || !Array.isArray(entry.images) || !entry.images.length) {
        eventBus.emit(EVENTS.TOAST, 'Esta entrada não contém imagem de mapa para sobrepor.');
        return;
      }

      currentOverlayEntry = entry;
      overlayExplicitlyCleared = false;
      if (!uiPrefs.overlayVisible) {
        uiPrefs = saveMapUiPrefs({ overlayVisible: true });
      }

      const hasGeoBounds = isValidGeoBounds(entry.resolvedBounds);
      let switchedMode = false;
      if (!hasGeoBounds && viewMode !== 'image') {
        viewMode = 'image';
        autoSwitchedToImage = true;
        switchedMode = true;
      } else if (hasGeoBounds && autoSwitchedToImage && !leafletUnavailable && viewMode === 'image') {
        viewMode = 'geo';
        autoSwitchedToImage = false;
        switchedMode = true;
      }

      applyOverlayToLeaflet();
      if (switchedMode) {
        syncViewMode();
      } else if (viewMode === 'image') {
        renderRawImageStage();
      }

      if (viewMode !== 'image') {
        if (userSelected) {
          restoredCameraLock = false;
          if (hasGeoBounds && leafletMap) {
            const b = entry.resolvedBounds;
            leafletMap.fitBounds([[b.south, b.west], [b.north, b.east]], { padding: [20, 20], maxZoom: 10 });
          } else {
            focusMapOnPinsAndOverlay({ preferPin: false });
          }
        } else if (!skipFocus && !restoredCameraLock) {
          focusMapOnPinsAndOverlay({ preferPin: false });
        }
      }

      persistMapState();
      updateHeader();
      renderVerseStrip();
      syncOpacityBar();
      updateAttributionBar();
      if (infoCardMode === 'map') renderInfoCard();
    } catch (err) {
      if (stale()) return;
      appLogger.error('MAP_OVERLAY', 'Falha ao carregar imagem de sobreposição', err);
      eventBus.emit(EVENTS.TOAST, userErrorMessage(err, 'Não foi possível abrir este mapa agora. Tente de novo.'));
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

    const startCenter = hasSavedCamera
      ? [savedLat, savedLng]
      : [focusedPin.lat, focusedPin.lng];
    const startZoom = hasSavedCamera ? savedZoom : 6;

    leafletMap = L.map(host, {
      center: startCenter,
      zoom: startZoom,
      minZoom: 2,
      maxZoom: 18,
      zoomControl: false,
      attributionControl: false
    });

    leafletMap.on('moveend zoomend', () => {
      if (!isClosed) {
        restoredCameraLock = false;
        persistMapState();
        // Zoom mudou o espaço em pixels: nomes escondidos por colisão
        // voltam (ou somem) conforme cabem agora.
        refreshPinLabels();
      }
    });

    leafletMap.on('click', (ev) => {
      if (activeTopMenu) {
        closeTopDropdowns();
        return;
      }
      if (toolsCtrl.handleMapClick(ev && ev.latlng)) {
        return;
      }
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
    toolsCtrl.showRadiusForPlace(focusedPin);
    toolsCtrl.syncAllLayers();

    if (!hasSavedCamera) {
      focusMapOnPinsAndOverlay({ preferPin: false });
    }
    if (viewMode === 'image') {
      syncViewMode();
    }
    updateAttributionBar();
  }

  async function hydratePlacesMetadata() {
    await ensureBiblePlacesLoaded().catch(() => false);
    if (isClosed) return;

    allPlaces = getAllKnownPlaces();
    verseBasePins = verseBasePins.map((loc) => resolveEnrichedPlace(loc) || loc);
    if (pinScopeMode === 'verse') {
      activePins = verseBasePins.slice();
    } else if (pinScopeMode === 'chapter') {
      const chapList = getDatasetLocationsForChapterUnique(scopeBook, scopeChapter);
      if (chapList.length) activePins = chapList;
    } else if (pinScopeMode === 'book') {
      const bookList = getDatasetLocationsForBook(scopeBook, { limit: 160 });
      if (bookList.length) activePins = bookList;
    }

    if (restoredPlaceName && !initialPlace && !markerInfo) {
      const hydratedSaved = resolveEnrichedPlace(restoredPlaceName);
      if (hydratedSaved) {
        focusedPin = hydratedSaved;
        if (pinScopeMode === 'verse') {
          verseBasePins = [hydratedSaved];
          activePins = [hydratedSaved];
        }
      }
    } else {
      focusedPin = resolveEnrichedPlace(focusedPin) || focusedPin;
    }

    toolsCtrl.showRadiusForPlace(focusedPin);
    refreshFocusedPinPhotoCount();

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
      refreshFocusedPinPhotoCount();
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

    if (savedOverlayCleared) {
      return;
    }

    if (savedOverlayTarget && modules.some((m) => m.path === savedOverlayTarget.modulePath)) {
      await loadOverlayEntry({ ...savedOverlayTarget, skipFocus: hasSavedCamera });
      return;
    }

    if (recommendedMaps.length) {
      const best = recommendedMaps[0];
      await loadOverlayEntry({
        modulePath: best.modulePath,
        id: best.id,
        rowid: best.rowid,
        title: best.title,
        skipFocus: hasSavedCamera
      });
    } else if (activeIndex.length) {
      const firstImgMap = activeIndex.find((it) => it.hasImage !== false && !isTocTitle(it.title));
      if (firstImgMap) {
        await loadOverlayEntry({
          modulePath: activeModulePath,
          id: firstImgMap.id,
          rowid: firstImgMap.rowid,
          title: firstImgMap.title,
          skipFocus: hasSavedCamera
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
    toolsCtrl.init(),
    hydratePlacesMetadata(),
    ensureAerialPhotosLoaded().then(() => {
      if (isClosed) return;
      refreshFocusedPinPhotoCount();
      if (infoCardMode === 'location') renderInfoCard();
    }).catch(() => false),
    initLeafletEngine(),
    reloadModules({ notifyParent: false })
  ]).then(() => {
    if (isClosed) return;
    if (initialRouteId) {
      routesCtrl.activateJourneyStop(initialRouteId, 0, { fitStop: true });
      if (openDrawer === 'routes') {
        renderDrawer();
      }
      updateHeader();
    }
  }).catch((err) => {
    appLogger.error('MAP_INIT', 'Erro ao inicializar aplicativo de mapas', err);
    eventBus.emit(EVENTS.TOAST, userErrorMessage(err, 'Não foi possível inicializar os mapas agora. Tente de novo.'));
  });
}

// FIM map-viewer-modal.js

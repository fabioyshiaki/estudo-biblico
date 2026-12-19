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
import { LEAFLET_FALLBACK_CSS, LEAFLET_FALLBACK_JS, escapeHtml, stripHtmlToPlainText, formatCleanOverlayAttribution, normalizeAscii, getModuleDisplayName, formatCoord, shortFolderHint, ensureLeafletLoaded } from './map-engine-controller.js';
import { createMapPinsLayer } from './map-pins-layer.js';
import { createMapStreetViewController } from './map-streetview-controller.js';
import { createMapDrawersView } from './map-drawers-view.js';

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

let activeMapViewerClose = null;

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

  // Host das camadas extraídas dos Mapas (lote A25c): getters/setters
  // sobre as mesmas variáveis e ajudantes por referência; pinos, Street
  // View e gavetas vivem em módulos próprios, comportamento intacto.
  const mapHost = {
    get allPlaces() { return allPlaces; }, set allPlaces(v) { allPlaces = v; },
    get uiPrefs() { return uiPrefs; }, set uiPrefs(v) { uiPrefs = v; },
    get dirPath() { return dirPath; }, set dirPath(v) { dirPath = v; },
    get modules() { return modules; }, set modules(v) { modules = v; },
    get photoModules() { return photoModules; }, set photoModules(v) { photoModules = v; },
    get focusedPlacePhotoCount() { return focusedPlacePhotoCount; }, set focusedPlacePhotoCount(v) { focusedPlacePhotoCount = v; },
    get focusedPlaceAerialCount() { return focusedPlaceAerialCount; }, set focusedPlaceAerialCount(v) { focusedPlaceAerialCount = v; },
    get activeModulePath() { return activeModulePath; }, set activeModulePath(v) { activeModulePath = v; },
    get activeIndex() { return activeIndex; }, set activeIndex(v) { activeIndex = v; },
    get currentOverlayEntry() { return currentOverlayEntry; }, set currentOverlayEntry(v) { currentOverlayEntry = v; },
    get overlaySeq() { return overlaySeq; }, set overlaySeq(v) { overlaySeq = v; },
    get overlayExplicitlyCleared() { return overlayExplicitlyCleared; }, set overlayExplicitlyCleared(v) { overlayExplicitlyCleared = v; },
    get recommendedMaps() { return recommendedMaps; }, set recommendedMaps(v) { recommendedMaps = v; },
    get verseBasePins() { return verseBasePins; }, set verseBasePins(v) { verseBasePins = v; },
    get activePins() { return activePins; }, set activePins(v) { activePins = v; },
    get focusedPin() { return focusedPin; }, set focusedPin(v) { focusedPin = v; },
    get pinScopeMode() { return pinScopeMode; }, set pinScopeMode(v) { pinScopeMode = v; },
    get scopeBook() { return scopeBook; }, set scopeBook(v) { scopeBook = v; },
    get scopeChapter() { return scopeChapter; }, set scopeChapter(v) { scopeChapter = v; },
    get openDrawer() { return openDrawer; }, set openDrawer(v) { openDrawer = v; },
    get activeTopMenu() { return activeTopMenu; }, set activeTopMenu(v) { activeTopMenu = v; },
    get showLayersPopover() { return showLayersPopover; }, set showLayersPopover(v) { showLayersPopover = v; },
    get infoCardMode() { return infoCardMode; }, set infoCardMode(v) { infoCardMode = v; },
    get viewMode() { return viewMode; }, set viewMode(v) { viewMode = v; },
    get placeFilterText() { return placeFilterText; }, set placeFilterText(v) { placeFilterText = v; },
    get placesDrawerMode() { return placesDrawerMode; }, set placesDrawerMode(v) { placesDrawerMode = v; },
    get atlasBookFilter() { return atlasBookFilter; }, set atlasBookFilter(v) { atlasBookFilter = v; },
    get atlasBaseCache() { return atlasBaseCache; }, set atlasBaseCache(v) { atlasBaseCache = v; },
    get showAllPossibilities() { return showAllPossibilities; }, set showAllPossibilities(v) { showAllPossibilities = v; },
    get altTruncationNoticeKey() { return altTruncationNoticeKey; }, set altTruncationNoticeKey(v) { altTruncationNoticeKey = v; },
    get placeTypeFilter() { return placeTypeFilter; }, set placeTypeFilter(v) { placeTypeFilter = v; },
    get placeLetterFilter() { return placeLetterFilter; }, set placeLetterFilter(v) { placeLetterFilter = v; },
    get placeTypeBarScrollLeft() { return placeTypeBarScrollLeft; }, set placeTypeBarScrollLeft(v) { placeTypeBarScrollLeft = v; },
    get placeLetterBarScrollLeft() { return placeLetterBarScrollLeft; }, set placeLetterBarScrollLeft(v) { placeLetterBarScrollLeft = v; },
    get mapFilterText() { return mapFilterText; }, set mapFilterText(v) { mapFilterText = v; },
    get visibleMapListLimit() { return visibleMapListLimit; }, set visibleMapListLimit(v) { visibleMapListLimit = v; },
    get visiblePlacesLimit() { return visiblePlacesLimit; }, set visiblePlacesLimit(v) { visiblePlacesLimit = v; },
    get globalSearchResults() { return globalSearchResults; }, set globalSearchResults(v) { globalSearchResults = v; },
    get selectedAtlasFilter() { return selectedAtlasFilter; }, set selectedAtlasFilter(v) { selectedAtlasFilter = v; },
    get atlasLoadSeq() { return atlasLoadSeq; }, set atlasLoadSeq(v) { atlasLoadSeq = v; },
    get atlasLoading() { return atlasLoading; }, set atlasLoading(v) { atlasLoading = v; },
    get autoSwitchedToImage() { return autoSwitchedToImage; }, set autoSwitchedToImage(v) { autoSwitchedToImage = v; },
    get focusedRelations() { return focusedRelations; }, set focusedRelations(v) { focusedRelations = v; },
    get showAllPlaceEvents() { return showAllPlaceEvents; }, set showAllPlaceEvents(v) { showAllPlaceEvents = v; },
    get showAllPlacePeople() { return showAllPlacePeople; }, set showAllPlacePeople(v) { showAllPlacePeople = v; },
    get placeRelationsSeq() { return placeRelationsSeq; }, set placeRelationsSeq(v) { placeRelationsSeq = v; },
    get leafletMap() { return leafletMap; }, set leafletMap(v) { leafletMap = v; },
    get baseTileLayer() { return baseTileLayer; }, set baseTileLayer(v) { baseTileLayer = v; },
    get baseOverlayTileLayer() { return baseOverlayTileLayer; }, set baseOverlayTileLayer(v) { baseOverlayTileLayer = v; },
    get imageOverlayLayer() { return imageOverlayLayer; }, set imageOverlayLayer(v) { imageOverlayLayer = v; },
    get activePinsLayer() { return activePinsLayer; }, set activePinsLayer(v) { activePinsLayer = v; },
    get altPinsLayer() { return altPinsLayer; }, set altPinsLayer(v) { altPinsLayer = v; },
    get allPinsLayer() { return allPinsLayer; }, set allPinsLayer(v) { allPinsLayer = v; },
    get pinLabelEntries() { return pinLabelEntries; }, set pinLabelEntries(v) { pinLabelEntries = v; },
    get leafletUnavailable() { return leafletUnavailable; }, set leafletUnavailable(v) { leafletUnavailable = v; },
    get restoredCameraLock() { return restoredCameraLock; }, set restoredCameraLock(v) { restoredCameraLock = v; },
    get googleEngine() { return googleEngine; }, set googleEngine(v) { googleEngine = v; },
    get googleActive() { return googleActive; }, set googleActive(v) { googleActive = v; },
    get googleActivating() { return googleActivating; }, set googleActivating(v) { googleActivating = v; },
    get streetViewActive() { return streetViewActive; }, set streetViewActive(v) { streetViewActive = v; },
    get streetViewReturnState() { return streetViewReturnState; }, set streetViewReturnState(v) { streetViewReturnState = v; },
    get googleRouteCard() { return googleRouteCard; }, set googleRouteCard(v) { googleRouteCard = v; },
    get unregisterBackInterceptor() { return unregisterBackInterceptor; }, set unregisterBackInterceptor(v) { unregisterBackInterceptor = v; },
    get rawZoom() { return rawZoom; }, set rawZoom(v) { rawZoom = v; },
    get rawPanX() { return rawPanX; }, set rawPanX(v) { rawPanX = v; },
    get rawPanY() { return rawPanY; }, set rawPanY(v) { rawPanY = v; },
    get isClosed() { return isClosed; }, set isClosed(v) { isClosed = v; },
    get keyHandler() { return keyHandler; }, set keyHandler(v) { keyHandler = v; },
    get root() { return root; },
    get hasExplicitTarget() { return hasExplicitTarget; },
    get savedMem() { return savedMem; },
    get savedLat() { return savedLat; },
    get savedLng() { return savedLng; },
    get savedZoom() { return savedZoom; },
    get hasSavedCamera() { return hasSavedCamera; },
    get savedOverlayTarget() { return savedOverlayTarget; },
    get savedOverlayCleared() { return savedOverlayCleared; },
    get restoredPlaceName() { return restoredPlaceName; },
    get savedPrefs() { return savedPrefs; },
    get defaultJerusalem() { return defaultJerusalem; },
    get restoredPlaceObj() { return restoredPlaceObj; },
    get enrichedInitial() { return enrichedInitial; },
    get RECOMMENDED_ATLAS_VALUE() { return RECOMMENDED_ATLAS_VALUE; },
    get toolsCtrl() { return toolsCtrl; },
    get routesCtrl() { return routesCtrl; },
    get mapsOverflowProvider() { return mapsOverflowProvider; },
    get markerInfo() { return markerInfo; },
    get initialPlace() { return initialPlace; },
    get initialModulePath() { return initialModulePath; },
    get initialDrawer() { return initialDrawer; },
    get initialRouteId() { return initialRouteId; },
    get docked() { return docked; },
    get restoreMemory() { return restoreMemory; },
    get onMapsDirectoryChanged() { return onMapsDirectoryChanged; },
    get onOpenPhotos() { return onOpenPhotos; },
    get onOpenPerson() { return onOpenPerson; },
    get onOpenEvent() { return onOpenEvent; },
    get onOpenPlaceEvents() { return onOpenPlaceEvents; },
    get onNavigateBible() { return onNavigateBible; },
    getTopMenuHost,
    closeTopDropdowns,
    persistMapState,
    getActiveRoutesBadgeCount,
    getSecondaryBoxLabel,
    toggleAreaDropdown,
    openCompactMapsDropdown,
    toggleSecondaryDropdown,
    syncUnifiedTopbar,
    syncRulerButtonState,
    destroyMapInstance,
    cleanupAndClose,
    openPhotosFromMap,
    openPhotosForFocusedPin,
    getPlaceRelationKey,
    loadFocusedPinRelations,
    applyPinScope,
    focusPlaceOnMap,
    getActiveBaseLayerConfig,
    refreshFocusedPinPhotoCount,
    isGoogleBaseLayer,
    currentCamera,
    atlasBaseEntries,
    atlasFilteredPlaces,
    syncGoogleOverlay,
    showGoogleHost,
    activateGoogleEngine,
    fallbackFromGoogle,
    deactivateGoogleEngine,
    applyBaseLayerToLeaflet,
    applyOverlayToLeaflet,
    focusMapOnPinsAndOverlay,
    clearOverlay,
    applyRawTransform,
    setRawZoom,
    resetRawTransform,
    renderRawImageStage,
    syncViewMode,
    loadOverlayEntry,
    initLeafletEngine,
    hydratePlacesMetadata,
    reloadModules,
    get MAP_LIST_PAGE_SIZE() { return MAP_LIST_PAGE_SIZE; },
    get ALT_PIN_LIMIT() { return ALT_PIN_LIMIT; },
    get ALT_PREF_KEY() { return ALT_PREF_KEY; },
    get activeMapViewerClose() { return activeMapViewerClose; }, set activeMapViewerClose(v) { activeMapViewerClose = v; },
    get closeMapViewerModal() { return closeMapViewerModal; },
    get openMapViewerModal() { return openMapViewerModal; },
    get renderShell() { return renderShell; },
    alternativeCandidatesOf: (...args) => alternativeCandidatesOf(...args),
    collectAlternativePins: (...args) => collectAlternativePins(...args),
    alternativePinTitle: (...args) => alternativePinTitle(...args),
    maybeWarnAlternativeTruncation: (...args) => maybeWarnAlternativeTruncation(...args),
    openAlternativePlace: (...args) => openAlternativePlace(...args),
    setShowAllPossibilities: (...args) => setShowAllPossibilities(...args),
    syncGooglePins: (...args) => syncGooglePins(...args),
    createPinIcon: (...args) => createPinIcon(...args),
    createAlternativePinIcon: (...args) => createAlternativePinIcon(...args),
    bindPinNameLabel: (...args) => bindPinNameLabel(...args),
    dropPinNameLabels: (...args) => dropPinNameLabels(...args),
    refreshPinLabels: (...args) => refreshPinLabels(...args),
    renderAlternativePinsOnLeaflet: (...args) => renderAlternativePinsOnLeaflet(...args),
    renderActivePinsOnLeaflet: (...args) => renderActivePinsOnLeaflet(...args),
    renderAllPlacesLayer: (...args) => renderAllPlacesLayer(...args),
    renderGoogleRouteCard: (...args) => renderGoogleRouteCard(...args),
    clearGoogleRoute: (...args) => clearGoogleRoute(...args),
    captureStreetViewReturnState: (...args) => captureStreetViewReturnState(...args),
    syncStreetViewUi: (...args) => syncStreetViewUi(...args),
    restoreAfterStreetView: (...args) => restoreAfterStreetView(...args),
    enterStreetView: (...args) => enterStreetView(...args),
    exitStreetView: (...args) => exitStreetView(...args),
    handleStreetViewChanged: (...args) => handleStreetViewChanged(...args),
    updateHeader: (...args) => updateHeader(...args),
    renderVerseStrip: (...args) => renderVerseStrip(...args),
    renderDrawer: (...args) => renderDrawer(...args),
    renderDrawersAndResize: (...args) => renderDrawersAndResize(...args),
    renderLayersPopover: (...args) => renderLayersPopover(...args),
    syncOpacityBar: (...args) => syncOpacityBar(...args),
    updateAttributionBar: (...args) => updateAttributionBar(...args),
    renderInfoCard: (...args) => renderInfoCard(...args),
  };
  const mapPinsLayer = createMapPinsLayer(mapHost);
  const { alternativeCandidatesOf, collectAlternativePins, alternativePinTitle, maybeWarnAlternativeTruncation, openAlternativePlace, setShowAllPossibilities, syncGooglePins, createPinIcon, createAlternativePinIcon, bindPinNameLabel, dropPinNameLabels, refreshPinLabels, renderAlternativePinsOnLeaflet, renderActivePinsOnLeaflet, renderAllPlacesLayer } = mapPinsLayer;
  const mapStreetViewController = createMapStreetViewController(mapHost);
  const { renderGoogleRouteCard, clearGoogleRoute, captureStreetViewReturnState, syncStreetViewUi, restoreAfterStreetView, enterStreetView, exitStreetView, handleStreetViewChanged } = mapStreetViewController;
  const mapDrawersView = createMapDrawersView(mapHost);
  const { updateHeader, renderVerseStrip, renderDrawer, renderDrawersAndResize, renderLayersPopover, syncOpacityBar, updateAttributionBar, renderInfoCard } = mapDrawersView;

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

  // Remove linha + cartão juntos; idempotente. Usado pelo botão Limpar rota,
  // pela troca para motor Leaflet, pelo fallback e pelo fechamento.
  // -- Street View: entrar/sair sem perder o mapa ---------------------------

  // Sai do panorama para o mapa (botão, Escape ou Voltar do Android),
  // restaurando câmera/pino/camada de antes de entrar. Idempotente.
  // Entrada pelo pegman ou saída pela seta nativa do Google também passam
  // por aqui (ouvinte visible_changed do motor), com a mesma restauração.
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
  // Coleta com teto: rodízio entre os lugares (1ª candidata de cada um,
  // depois a 2ª...) para o corte não apagar todas as alternativas de um
  // lugar só. Dentro de cada lugar, maior confiança primeiro.
  // Toque num pino alternativo: abre a ficha do lugar (com as candidatas e
  // a confiança) sem tirar o ponto tocado da tela.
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

  // Pino alternativo: menor, translúcido e vazado, para não competir com o
  // pino da localização mais provável.
  // Liga o nome permanente ao pino e registra para o declutter.
  // priority: focado 100 (quem chama), escopo 2, todos os lugares 1,
  // candidato alternativo 0.
  /**
   * Declutter dos nomes permanentes: greedy por prioridade sobre a
   * caixa estimada do rótulo em pixels do contêiner (grade espacial,
   * "todos os lugares" pode passar de mil pinos). Nome escondido volta
   * ao aproximar o zoom; o pino e o clique nunca somem.
   */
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

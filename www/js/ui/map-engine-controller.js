/**
 * Núcleo do motor de Mapas (lote A25c): carga do Leaflet (com reserva
 * local) e formatações do visualizador, extraídos de
 * map-viewer-modal.js com corpos idênticos. O controlador do motor
 * (camadas, Google, sobreposições) entra neste mesmo módulo no
 * sublote seguinte, pelo objeto host do modal.
 * Entrada: —. Saída: promessa do Leaflet pronto. Erro: rejeita com
 * mensagem em pt-BR tratada pelo modal, como antes.
 */

export const LEAFLET_FALLBACK_CSS = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css';

export const LEAFLET_FALLBACK_JS = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function stripHtmlToPlainText(raw) {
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

export function formatCleanOverlayAttribution(raw) {
  const plain = stripHtmlToPlainText(raw);
  if (!plain) return '';
  return plain
    .replace(/^(?:map\s+)?overlay\s+from\s*:?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function getModuleDisplayName(mod) {
  if (!mod) return 'Atlas';
  return stripHtmlToPlainText(mod.title || mod.name || mod.abbreviation || mod.fileName || 'Atlas') || 'Atlas';
}

export function formatCoord(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return '';
  const ns = la >= 0 ? 'N' : 'S';
  const ew = ln >= 0 ? 'E' : 'O';
  return `${Math.abs(la).toFixed(4)}°${ns}, ${Math.abs(ln).toFixed(4)}°${ew}`;
}

export function shortFolderHint(path) {
  const clean = String(path || '').trim().replace(/[\\/]+$/, '');
  if (!clean) return '';
  const parts = clean.split(/[\\/]/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : clean;
}

export function ensureLeafletLoaded(timeoutMs = 4500) {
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

/**
 * Controlador do motor de Mapas (lote A25c): camadas base, motor
 * Google com reserva Leaflet/OpenStreetMap, sobreposições e imagem
 * crua, extraídos de map-viewer-modal.js com corpos idênticos. O
 * estado compartilhado entra pelo objeto `host` do modal.
 * Entrada: host do modal. Saída: funções do motor. Erro: reserva
 * automática e avisos em pt-BR, como antes.
 */

import { getBookMeta } from '../core/canon.js';
import { EVENTS, eventBus } from '../core/events.js';
import { appLogger } from '../core/logger.js';
import { userErrorMessage } from '../core/user-facing-error.js';
import { clearWorkspaceTopbarOwner } from '../core/workspace-topbar-bridge.js';
import { getAerialPlatesForPlace } from '../formats/aerial-photos-service.js';
import { getDatasetLocationsForChapterUnique } from '../formats/map-gazetteer.js';
import { BASE_MAP_LAYERS, getMapEntry, getMapModuleIndex, isPointInBounds, isValidGeoBounds, resolvePhotosForPlace, saveMapUiPrefs, setSavedActiveMapModulePath } from '../formats/map-service.js';
import { createGoogleMapsEngine, isGoogleMapsAvailable } from './google-maps-engine.js';
import { closeMapPhotosDropdown } from './map-photos-topbar.js';
import { unregisterOverflowAreaProvider } from './shell-menus.js';

export function createMapEngineController(host) {
  function destroyMapInstance() {
    if (host.isClosed) return;
    host.persistMapState();
    host.isClosed = true;
    unregisterOverflowAreaProvider('maps', host.mapsOverflowProvider);
    closeMapPhotosDropdown(host.getTopMenuHost());
    if (host.docked) clearWorkspaceTopbarOwner('maps');
    host.routesCtrl.destroy();
    host.toolsCtrl.destroy();
    if (host.keyHandler) {
      window.removeEventListener('keydown', host.keyHandler);
      host.keyHandler = null;
    }
    if (host.unregisterBackInterceptor) {
      host.unregisterBackInterceptor();
      host.unregisterBackInterceptor = null;
    }
    host.streetViewActive = false;
    host.streetViewReturnState = null;
    host.googleRouteCard = null;
    host.baseTileLayer = null;
    host.baseOverlayTileLayer = null;
    if (host.googleEngine) {
      try { host.googleEngine.destroy(); } catch (err) { /* noop */ }
      host.googleEngine = null;
      host.googleActive = false;
    }
    if (host.leafletMap) {
      try { host.leafletMap.remove(); } catch (err) { /* noop */ }
      host.leafletMap = null;
    }
    host.root.classList.remove('is-ws-docked');
    if (host.activeMapViewerClose === host.cleanupAndClose) {
      host.activeMapViewerClose = null;
    }
  }

  function getActiveBaseLayerConfig() {
    return BASE_MAP_LAYERS.find((l) => l.id === host.uiPrefs.baseLayerId) || BASE_MAP_LAYERS[0];
  }

  async function refreshFocusedPinPhotoCount() {
    host.focusedPlaceAerialCount = host.focusedPin
      ? getAerialPlatesForPlace(host.focusedPin, { limit: 25 }).length
      : 0;

    if (!host.photoModules.length || !host.focusedPin) {
      host.focusedPlacePhotoCount = 0;
      host.updateHeader();
      return;
    }
    try {
      const hits = await resolvePhotosForPlace(host.focusedPin, { limit: 25 });
      if (host.isClosed) return;
      host.focusedPlacePhotoCount = hits.length;
      host.updateHeader();
      if (host.infoCardMode === 'location') host.renderInfoCard();
    } catch (err) {
      host.focusedPlacePhotoCount = 0;
      host.updateHeader();
    }
  }

  function isGoogleBaseLayer(cfg) {
    return Boolean(cfg && cfg.provider === 'google');
  }

  function currentCamera() {
    if (host.googleActive && host.googleEngine) {
      const cam = host.googleEngine.getCamera();
      if (cam) return cam;
    }
    if (host.leafletMap) {
      try {
        const c = host.leafletMap.getCenter();
        return { lat: c.lat, lng: c.lng, zoom: host.leafletMap.getZoom() };
      } catch (err) { /* noop */ }
    }
    return {
      lat: host.focusedPin && Number.isFinite(Number(host.focusedPin.lat)) ? Number(host.focusedPin.lat) : host.savedLat,
      lng: host.focusedPin && Number.isFinite(Number(host.focusedPin.lng)) ? Number(host.focusedPin.lng) : host.savedLng,
      zoom: host.savedZoom || 6
    };
  }

  function atlasBaseEntries() {
    if (host.atlasBaseCache.source === host.allPlaces && host.atlasBaseCache.book === host.atlasBookFilter) {
      return host.atlasBaseCache.entries;
    }
    let places;
    if (host.atlasBookFilter >= 1 && host.atlasBookFilter <= 66) {
      const meta = getBookMeta(host.atlasBookFilter);
      const chapterCount = meta && Number(meta.chapters) > 0 ? Number(meta.chapters) : 0;
      const bySig = new Map();
      for (let chapter = 1; chapter <= chapterCount; chapter++) {
        for (const rec of getDatasetLocationsForChapterUnique(host.atlasBookFilter, chapter)) {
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
      places = host.allPlaces.slice();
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
    host.atlasBaseCache = { source: host.allPlaces, book: host.atlasBookFilter, entries };
    return entries;
  }

  function atlasFilteredPlaces() {
    const query = normalizeAscii(host.placeFilterText).trim();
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
    if (!host.googleEngine) return;
    const entry = host.currentOverlayEntry;
    const img = entry && Array.isArray(entry.images) ? entry.images[0] : null;
    const b = entry && entry.resolvedBounds;
    if (!img || !img.url || !isValidGeoBounds(b)) {
      host.googleEngine.setOverlay(null);
      return;
    }
    host.googleEngine.setOverlay({
      url: img.url,
      bounds: b,
      opacity: host.uiPrefs.overlayVisible ? host.uiPrefs.overlayOpacity : 0,
      visible: host.uiPrefs.overlayVisible
    });
  }

  function showGoogleHost(show) {
    const gHost = document.getElementById('map-google-host');
    const lHost = document.getElementById('map-leaflet-host');
    if (gHost) gHost.classList.toggle('hidden', !show || host.viewMode === 'image');
    if (lHost) lHost.classList.toggle('hidden', show || host.viewMode === 'image');
    if (!show && host.leafletMap && host.viewMode === 'geo') {
      const mapAtSchedule = host.leafletMap;
      window.requestAnimationFrame(() => {
        // Fechar/trocar de área zera leafletMap antes do frame
        // (pré-voo navegando rápido): sem guarda, o callback tardio
        // lançava TypeError em invalidateSize de null.
        if (!host.isClosed && host.leafletMap === mapAtSchedule) mapAtSchedule.invalidateSize();
      });
    }
    if (show && host.googleEngine) {
      const engineAtSchedule = host.googleEngine;
      window.requestAnimationFrame(() => {
        // Idem para o motor Google: destroyMapInstance zera
        // googleEngine; o rAF pendente lia resize de null
        // (relatório de logs v1.0.1668, 19/12/2026).
        if (!host.isClosed && host.googleEngine === engineAtSchedule) engineAtSchedule.resize();
      });
    }
  }

  async function activateGoogleEngine(cfg) {
    if (host.googleActivating || host.isClosed) return;
    const avail = isGoogleMapsAvailable();
    if (!avail.ok) {
      fallbackFromGoogle(avail.reason);
      return;
    }
    host.googleActivating = true;
    try {
      if (!host.googleEngine) {
        host.googleEngine = createGoogleMapsEngine({
          host: document.getElementById('map-google-host'),
          onPinClick: (pin) => {
            if (pin && pin.isAlternativeCandidate && pin.alternativePlace) {
              host.openAlternativePlace({ place: pin.alternativePlace, candidate: pin.alternativeCandidate });
              return;
            }
            host.focusPlaceOnMap(pin, { openCard: true, resolveOverlays: false, replacePinsIfMissing: false });
          },
          onMapClick: () => {
            if (host.activeTopMenu) { host.closeTopDropdowns(); return; }
            if (host.showLayersPopover) { host.showLayersPopover = false; host.renderLayersPopover(); }
            if (host.infoCardMode) { host.infoCardMode = ''; host.renderInfoCard(); }
          },
          onCameraChanged: () => { if (!host.isClosed && host.googleActive) host.persistMapState(); },
          onStreetViewChanged: (visible) => host.handleStreetViewChanged(visible),
          onError: (err) => {
            if (!host.isClosed && host.googleActive) fallbackFromGoogle(err && err.reason);
          }
        });
      }
      const cam = currentCamera();
      showGoogleHost(true);
      const res = await host.googleEngine.init({ center: { lat: cam.lat, lng: cam.lng }, zoom: cam.zoom || 6, mapType: cfg.mapType || 'hybrid' });
      if (host.isClosed) return;
      if (!res || !res.ok) {
        fallbackFromGoogle(res && res.reason);
        return;
      }
      host.googleActive = true;
      host.googleEngine.setMapType(cfg.mapType || 'hybrid');
      host.googleEngine.setView(cam.lat, cam.lng, cam.zoom || 6);
      host.syncGooglePins();
      syncGoogleOverlay();
      showGoogleHost(true);
      host.updateAttributionBar();
    } catch (err) {
      fallbackFromGoogle('Não foi possível abrir o Google Maps; voltando ao mapa reserva.');
    } finally {
      host.googleActivating = false;
    }
  }

  function fallbackFromGoogle(reason) {
    host.clearGoogleRoute();
    host.googleActive = false;
    host.streetViewActive = false;
    host.streetViewReturnState = null;
    host.syncStreetViewUi();
    showGoogleHost(false);
    if (isGoogleBaseLayer(getActiveBaseLayerConfig())) {
      host.uiPrefs = saveMapUiPrefs({ baseLayerId: 'osm' });
    }
    applyBaseLayerToLeaflet();
    host.updateAttributionBar();
    if (host.showLayersPopover) host.renderLayersPopover();
    eventBus.emit(EVENTS.TOAST, reason || 'Google Maps indisponível; usando OpenStreetMap.');
  }

  function deactivateGoogleEngine() {
    if (!host.googleActive) { showGoogleHost(false); return; }
    const cam = currentCamera();
    host.clearGoogleRoute();
    host.googleActive = false;
    host.streetViewActive = false;
    host.streetViewReturnState = null;
    if (host.googleEngine) host.googleEngine.closeStreetView();
    host.syncStreetViewUi();
    showGoogleHost(false);
    if (host.leafletMap && cam) {
      host.leafletMap.setView([cam.lat, cam.lng], cam.zoom || 6, { animate: false });
    }
  }

  function applyBaseLayerToLeaflet() {
    const activeCfg = getActiveBaseLayerConfig();
    if (isGoogleBaseLayer(activeCfg)) {
      if (host.googleActive && host.googleEngine) {
        host.googleEngine.setMapType(activeCfg.mapType || 'hybrid');
        showGoogleHost(true);
      } else {
        activateGoogleEngine(activeCfg);
      }
      return;
    }
    deactivateGoogleEngine();
    if (!host.leafletMap || !window.L) return;
    if (host.baseTileLayer) {
      try { host.leafletMap.removeLayer(host.baseTileLayer); } catch (err) { /* noop */ }
      host.baseTileLayer = null;
    }
    if (host.baseOverlayTileLayer) {
      try { host.leafletMap.removeLayer(host.baseOverlayTileLayer); } catch (err) { /* noop */ }
      host.baseOverlayTileLayer = null;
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
    host.baseTileLayer = window.L.tileLayer(cfg.url, opts).addTo(host.leafletMap);

    if (cfg.overlayUrl) {
      const overlayOpts = {
        maxZoom: cfg.maxZoom || 18,
        zIndex: 210,
        opacity: 0.92,
        attribution: cfg.overlayAttribution || cfg.attribution || ''
      };
      if (Number.isFinite(cfg.maxNativeZoom)) overlayOpts.maxNativeZoom = cfg.maxNativeZoom;
      if (cfg.subdomains) overlayOpts.subdomains = cfg.subdomains;
      host.baseOverlayTileLayer = window.L.tileLayer(cfg.overlayUrl, overlayOpts).addTo(host.leafletMap);
    }
  }

  function applyOverlayToLeaflet() {
    if (!host.leafletMap || !window.L) return;
    if (host.imageOverlayLayer) {
      try { host.leafletMap.removeLayer(host.imageOverlayLayer); } catch (err) { /* noop */ }
      host.imageOverlayLayer = null;
    }

    if (!host.currentOverlayEntry || !Array.isArray(host.currentOverlayEntry.images) || !host.currentOverlayEntry.images.length) {
      syncGoogleOverlay();
      return;
    }

    const img = host.currentOverlayEntry.images[0];
    const b = host.currentOverlayEntry.resolvedBounds;
    if (!img || !img.url || !isValidGeoBounds(b)) return;

    const bounds = [[b.south, b.west], [b.north, b.east]];
    host.imageOverlayLayer = window.L.imageOverlay(img.url, bounds, {
      opacity: host.uiPrefs.overlayVisible ? host.uiPrefs.overlayOpacity : 0,
      interactive: false
    }).addTo(host.leafletMap);
    syncGoogleOverlay();
  }

  function focusMapOnPinsAndOverlay({ preferPin = false } = {}) {
    if (!host.leafletMap || !window.L) return;

    if (preferPin && host.focusedPin && Number.isFinite(Number(host.focusedPin.lat))) {
      if (host.googleActive && host.googleEngine) host.googleEngine.setView(host.focusedPin.lat, host.focusedPin.lng, Math.max(currentCamera().zoom || 6, 6));
      else if (host.leafletMap) host.leafletMap.setView([host.focusedPin.lat, host.focusedPin.lng], 6, { animate: true });
      return;
    }

    const b = host.currentOverlayEntry && host.currentOverlayEntry.resolvedBounds;
    if (b && isValidGeoBounds(b)) {
      if (host.focusedPin && isPointInBounds(host.focusedPin.lat, host.focusedPin.lng, b)) {
        const spanLat = b.north - b.south;
        const spanLng = b.east - b.west;
        if (spanLat > 16 || spanLng > 22) {
          host.leafletMap.setView([host.focusedPin.lat, host.focusedPin.lng], 5, { animate: false });
        } else {
          host.leafletMap.fitBounds([[b.south, b.west], [b.north, b.east]], { padding: [18, 18], maxZoom: 9 });
        }
        return;
      }
      if (!host.markerInfo) {
        host.leafletMap.fitBounds([[b.south, b.west], [b.north, b.east]], { padding: [18, 18], maxZoom: 9 });
        return;
      }
    }

    if (host.activePins.length > 1) {
      const latLngs = host.activePins
        .filter((p) => Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)))
        .map((p) => [p.lat, p.lng]);
      if (latLngs.length > 1) {
        host.leafletMap.fitBounds(latLngs, { padding: [46, 46], maxZoom: 8 });
        return;
      }
    }

    if (host.focusedPin && Number.isFinite(Number(host.focusedPin.lat))) {
      host.leafletMap.setView([host.focusedPin.lat, host.focusedPin.lng], 6, { animate: false });
    }
  }

  function clearOverlay() {
    host.currentOverlayEntry = null;
    host.overlayExplicitlyCleared = true;
    applyOverlayToLeaflet();
    if (host.viewMode === 'image' && !host.leafletUnavailable) {
      host.viewMode = 'geo';
    }
    host.persistMapState();
    syncViewMode();
    host.updateHeader();
    host.renderVerseStrip();
    host.syncOpacityBar();
    host.updateAttributionBar();
    if (host.infoCardMode === 'map') {
      host.infoCardMode = '';
      host.renderInfoCard();
    }
  }

  function applyRawTransform() {
    const imgEl = document.getElementById('map-raw-img');
    const stageEl = document.getElementById('map-raw-stage');
    if (!imgEl || !stageEl) return;
    if (host.rawZoom <= 1.02) {
      host.rawZoom = 1;
      host.rawPanX = 0;
      host.rawPanY = 0;
    } else {
      const maxX = Math.max(0, (stageEl.clientWidth * (host.rawZoom - 1)) / 2 + 120);
      const maxY = Math.max(0, (stageEl.clientHeight * (host.rawZoom - 1)) / 2 + 120);
      host.rawPanX = Math.max(-maxX, Math.min(maxX, host.rawPanX));
      host.rawPanY = Math.max(-maxY, Math.min(maxY, host.rawPanY));
    }
    imgEl.style.transform = `translate3d(${host.rawPanX.toFixed(1)}px, ${host.rawPanY.toFixed(1)}px, 0) scale(${host.rawZoom.toFixed(3)})`;
  }

  function setRawZoom(next) {
    host.rawZoom = Math.max(1, Math.min(6, Number(next) || 1));
    applyRawTransform();
  }

  function resetRawTransform() {
    host.rawZoom = 1;
    host.rawPanX = 0;
    host.rawPanY = 0;
    applyRawTransform();
  }

  function renderRawImageStage() {
    const rawStage = document.getElementById('map-raw-stage');
    if (!rawStage) return;
    const img = host.currentOverlayEntry && host.currentOverlayEntry.images && host.currentOverlayEntry.images[0];
    if (!img || !img.url) {
      rawStage.innerHTML = '<div style="padding:20px;text-align:center;font-size:15px;color:var(--text-muted);">Selecione um mapa na segunda caixa da barra superior (<strong>Mapas</strong>).</div>';
      return;
    }
    const cleanTitle = stripHtmlToPlainText(host.currentOverlayEntry.title) || 'Mapa';
    rawStage.innerHTML = `<img id="map-raw-img" class="map-stage-img" decoding="async" src="${escapeHtml(img.url)}" alt="${escapeHtml(cleanTitle)}" draggable="false" />`;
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
        pinchScale = host.rawZoom;
      } else if (ev.touches.length === 1) {
        const now = Date.now();
        if (now - lastTap < 280) {
          ev.preventDefault();
          lastTap = 0;
          setRawZoom(host.rawZoom > 1.2 ? 1 : 2.5);
          return;
        }
        lastTap = now;
        pinching = false;
        dragging = true;
        dragStartX = ev.touches[0].clientX;
        dragStartY = ev.touches[0].clientY;
        startPanX = host.rawPanX;
        startPanY = host.rawPanY;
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
      } else if (dragging && ev.touches.length === 1 && host.rawZoom > 1.02) {
        ev.preventDefault();
        host.rawPanX = startPanX + (ev.touches[0].clientX - dragStartX);
        host.rawPanY = startPanY + (ev.touches[0].clientY - dragStartY);
        applyRawTransform();
      }
    };

    rawStage.ontouchend = () => {
      dragging = false;
      pinching = false;
    };
  }

  function syncViewMode() {
    const hostEl = document.getElementById('map-leaflet-host');
    const rawStage = document.getElementById('map-raw-stage');
    const rightCtrl = document.getElementById('map-float-right');

    const isImg = host.viewMode === 'image';
    if (hostEl) hostEl.classList.toggle('hidden', isImg || host.googleActive);
    const gHost = document.getElementById('map-google-host');
    if (gHost) gHost.classList.toggle('hidden', isImg || !host.googleActive);
    if (!isImg && host.googleActive && host.googleEngine) {
      const engineAtSchedule = host.googleEngine;
      window.requestAnimationFrame(() => {
        if (!host.isClosed && host.googleEngine === engineAtSchedule) engineAtSchedule.resize();
      });
    }
    if (rawStage) rawStage.classList.toggle('hidden', !isImg);
    if (rightCtrl) rightCtrl.classList.toggle('hidden', isImg);

    if (isImg) {
      if (host.toolsCtrl.isRulerActive()) host.toolsCtrl.setRulerActive(false);
      host.showLayersPopover = false;
      host.renderLayersPopover();
      renderRawImageStage();
    } else if (host.leafletMap) {
      const mapAtSchedule = host.leafletMap;
      window.requestAnimationFrame(() => {
        if (!host.isClosed && host.leafletMap === mapAtSchedule) mapAtSchedule.invalidateSize();
      });
    }

    host.syncOpacityBar();
    host.renderGoogleRouteCard();
    host.updateAttributionBar();
  }

  async function loadOverlayEntry({ modulePath, id = '', rowid = -1, title = '', skipFocus = false, userSelected = false }) {
    if (!modulePath) return;
    // Lote A13b: sequência do pedido — mapa lento pedido antes não
    // sobrescreve o mapa novo que o Fabio escolheu depois.
    const seq = ++host.overlaySeq;
    const stale = () => host.isClosed || seq !== host.overlaySeq;
    try {
      if (modulePath !== host.activeModulePath) {
        host.activeModulePath = modulePath;
        setSavedActiveMapModulePath(modulePath);
        const index = await getMapModuleIndex(modulePath);
        if (stale()) return;
        host.activeIndex = index;
      } else if (!host.activeIndex.length) {
        const index = await getMapModuleIndex(modulePath);
        if (stale()) return;
        host.activeIndex = index;
      }

      const entry = await getMapEntry({ modulePath, id, rowid, title });
      if (stale()) return;

      if (!entry || !Array.isArray(entry.images) || !entry.images.length) {
        eventBus.emit(EVENTS.TOAST, 'Esta entrada não contém imagem de mapa para sobrepor.');
        return;
      }

      host.currentOverlayEntry = entry;
      host.overlayExplicitlyCleared = false;
      if (!host.uiPrefs.overlayVisible) {
        host.uiPrefs = saveMapUiPrefs({ overlayVisible: true });
      }

      const hasGeoBounds = isValidGeoBounds(entry.resolvedBounds);
      let switchedMode = false;
      if (!hasGeoBounds && host.viewMode !== 'image') {
        host.viewMode = 'image';
        host.autoSwitchedToImage = true;
        switchedMode = true;
      } else if (hasGeoBounds && host.autoSwitchedToImage && !host.leafletUnavailable && host.viewMode === 'image') {
        host.viewMode = 'geo';
        host.autoSwitchedToImage = false;
        switchedMode = true;
      }

      applyOverlayToLeaflet();
      if (switchedMode) {
        syncViewMode();
      } else if (host.viewMode === 'image') {
        renderRawImageStage();
      }

      if (host.viewMode !== 'image') {
        if (userSelected) {
          host.restoredCameraLock = false;
          if (hasGeoBounds && host.leafletMap) {
            const b = entry.resolvedBounds;
            host.leafletMap.fitBounds([[b.south, b.west], [b.north, b.east]], { padding: [20, 20], maxZoom: 10 });
          } else {
            focusMapOnPinsAndOverlay({ preferPin: false });
          }
        } else if (!skipFocus && !host.restoredCameraLock) {
          focusMapOnPinsAndOverlay({ preferPin: false });
        }
      }

      host.persistMapState();
      host.updateHeader();
      host.renderVerseStrip();
      host.syncOpacityBar();
      host.updateAttributionBar();
      if (host.infoCardMode === 'map') host.renderInfoCard();
    } catch (err) {
      if (stale()) return;
      appLogger.error('MAP_OVERLAY', 'Falha ao carregar imagem de sobreposição', err);
      eventBus.emit(EVENTS.TOAST, userErrorMessage(err, 'Não foi possível abrir este mapa agora. Tente de novo.'));
    }
  }

  async function initLeafletEngine() {
    const L = await ensureLeafletLoaded();
    if (host.isClosed) return;

    const hostEl = document.getElementById('map-leaflet-host');
    if (!L || !hostEl) {
      host.leafletUnavailable = true;
      host.viewMode = 'image';
      syncViewMode();
      return;
    }

    const startCenter = host.hasSavedCamera
      ? [host.savedLat, host.savedLng]
      : [host.focusedPin.lat, host.focusedPin.lng];
    const startZoom = host.hasSavedCamera ? host.savedZoom : 6;

    host.leafletMap = L.map(hostEl, {
      center: startCenter,
      zoom: startZoom,
      minZoom: 2,
      maxZoom: 18,
      zoomControl: false,
      attributionControl: false
    });

    host.leafletMap.on('moveend zoomend', () => {
      if (!host.isClosed) {
        host.restoredCameraLock = false;
        host.persistMapState();
        // Zoom mudou o espaço em pixels: nomes escondidos por colisão
        // voltam (ou somem) conforme cabem agora.
        host.refreshPinLabels();
      }
    });

    host.leafletMap.on('click', (ev) => {
      if (host.activeTopMenu) {
        host.closeTopDropdowns();
        return;
      }
      if (host.toolsCtrl.handleMapClick(ev && ev.latlng)) {
        return;
      }
      if (host.showLayersPopover) {
        host.showLayersPopover = false;
        host.renderLayersPopover();
      }
      if (host.infoCardMode) {
        host.infoCardMode = '';
        host.renderInfoCard();
      }
    });

    applyBaseLayerToLeaflet();
    host.renderActivePinsOnLeaflet();
    host.renderAllPlacesLayer();
    applyOverlayToLeaflet();
    host.routesCtrl.syncAllLeafletLayers();
    host.toolsCtrl.showRadiusForPlace(host.focusedPin);
    host.toolsCtrl.syncAllLayers();

    if (!host.hasSavedCamera) {
      focusMapOnPinsAndOverlay({ preferPin: false });
    }
    if (host.viewMode === 'image') {
      syncViewMode();
    }
    host.updateAttributionBar();
  }

  return { destroyMapInstance, getActiveBaseLayerConfig, refreshFocusedPinPhotoCount, isGoogleBaseLayer, currentCamera, atlasBaseEntries, atlasFilteredPlaces, syncGoogleOverlay, showGoogleHost, activateGoogleEngine, fallbackFromGoogle, deactivateGoogleEngine, applyBaseLayerToLeaflet, applyOverlayToLeaflet, focusMapOnPinsAndOverlay, clearOverlay, applyRawTransform, setRawZoom, resetRawTransform, renderRawImageStage, syncViewMode, loadOverlayEntry, initLeafletEngine };
}

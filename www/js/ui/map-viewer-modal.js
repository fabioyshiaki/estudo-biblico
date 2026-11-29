import { closeModal } from './nav-modal.js';
import { openPhotoViewerModal } from './photo-viewer-modal.js';
import { eventBus, EVENTS } from '../core/events.js';
import { formatReference } from '../core/canon.js';
import { appLogger } from '../core/logger.js';
import { getAllKnownPlaces } from '../formats/map-gazetteer.js';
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

function cleanOverlayAttribution(raw, fallback = '') {
  const plain = stripHtmlToPlainText(raw)
    .replace(/^map\s+overlay\s+from\s+/i, '')
    .replace(/^overlay\s+from\s+/i, '')
    .trim();
  return plain || stripHtmlToPlainText(fallback);
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function getModuleDisplayName(mod) {
  if (!mod) return 'Atlas';
  return stripHtmlToPlainText(mod.title || mod.name || mod.abbreviation || mod.fileName) || 'Atlas';
}

function formatCoord(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return '';
  const ns = la >= 0 ? 'N' : 'S';
  const ew = ln >= 0 ? 'E' : 'O';
  return `${Math.abs(la).toFixed(4)}°${ns}, ${Math.abs(ln).toFixed(4)}°${ew}`;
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
  onMapsDirectoryChanged = null
} = {}) {
  closeModal();

  const root = document.getElementById('modal-root');
  if (!root) return;

  const savedPrefs = getSavedMapUiPrefs();
  const allPlaces = getAllKnownPlaces();
  const defaultJerusalem = allPlaces.find((p) => p.name === 'Jerusalém') || {
    name: 'Jerusalém',
    lat: 31.7781,
    lng: 35.2353,
    info: 'Cidade de Davi e sede do Templo (Judeia)'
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

  let activePins = (markerInfo && Array.isArray(markerInfo.locations) && markerInfo.locations.length)
    ? markerInfo.locations.slice()
    : (initialPlace ? [initialPlace] : [defaultJerusalem]);
  let focusedPin = initialPlace || activePins[0] || defaultJerusalem;
  if (initialPlace && !activePins.some((p) => p.name === initialPlace.name)) {
    activePins.unshift(initialPlace);
  }

  let openDrawer = ''; // '' | 'places' | 'maps' | 'folder'
  let showLayersPopover = false;
  let infoCardMode = ''; // '' | 'map' | 'location'
  let viewMode = 'geo'; // 'geo' | 'image'
  let placeFilterText = '';
  let mapFilterText = '';
  let visibleMapListLimit = MAP_LIST_PAGE_SIZE;
  let globalSearchResults = null;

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

  function destroyMapInstance() {
    isClosed = true;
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
          onMapsDirectoryChanged
        });
      }
    });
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
    const placesBtn = document.getElementById('map-btn-places');
    const idxBtn = document.getElementById('map-btn-index');
    const dirBtn = document.getElementById('map-btn-folder');

    if (titleEl) {
      if (focusedPin && focusedPin.name) {
        titleEl.textContent = focusedPin.name;
      } else if (currentOverlayEntry && currentOverlayEntry.title) {
        titleEl.textContent = stripHtmlToPlainText(currentOverlayEntry.title);
      } else {
        titleEl.textContent = 'Mapas Bíblicos';
      }
    }

    if (subEl) {
      const parts = [];
      if (markerInfo && markerInfo.book) {
        parts.push(formatReference(markerInfo.book, markerInfo.chapter, markerInfo.verse));
      }
      if (currentOverlayEntry && currentOverlayEntry.title) {
        parts.push(stripHtmlToPlainText(currentOverlayEntry.title));
      } else if (modules.length) {
        parts.push(`${modules.length} atlas disponíveis`);
      } else {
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
            const isCur = focusedPin && focusedPin.name === loc.name;
            return (
              `<button type="button" class="map-loc-pill${isCur ? ' is-active' : ''}" data-pin-idx="${idx}">` + `&#128205; ${escapeHtml(loc.name)}` +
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
        focusedPin = loc;
        renderVerseStrip();
        updateHeader();
        renderActivePinsOnLeaflet();
        refreshFocusedPinPhotoCount();
        if (leafletMap && viewMode === 'geo') {
          leafletMap.setView([loc.lat, loc.lng], Math.max(leafletMap.getZoom(), 6), { animate: true });
        }
        if (infoCardMode === 'location') renderInfoCard();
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
        eventBus.emit(EVENTS.TOAST, `${modules.length} atlas e${photoModules.length} coleção(ões) de fotos.`);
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
      const q = normalizeAscii(placeFilterText).trim();
      const filteredPlaces = allPlaces.filter((p) => {
        if (!q) return true;
        return normalizeAscii(`${p.name} ${p.info \vert{}\vert{} ''}${(p.aliases || []).join(' ')}`).includes(q);
      });

      const itemsHtml = filteredPlaces.slice(0, 60).map((p, idx) => {
        const isCur = focusedPin && focusedPin.name === p.name;
        return (
          `<button type="button" class="map-index-item${isCur ? ' is-active' : ''}" data-place-pos="${idx}">` + `<span>&#128205; ${escapeHtml(p.name)}</span>` +
            `<span class="map-index-sub">${escapeHtml(formatCoord(p.lat, p.lng))}</span>` +
          '</button>'
        );
      }).join('');

      drawer.innerHTML = `
        <div class="map-drawer-row">
          <input
            type="search"
            class="map-text-input"
            id="map-place-search-input"
            value="${escapeHtml(placeFilterText)}"
            placeholder="Buscar cidade, monte, rio ou região bíblica..."

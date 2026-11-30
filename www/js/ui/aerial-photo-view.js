import { eventBus, EVENTS } from '../core/events.js';
import { formatReference } from '../core/canon.js';
import { formatBytes } from '../formats/offline-cache.js';
import {
  ensurePaulJourneysLoaded,
  getPaulJourneyById
} from '../formats/geo-layers-service.js';
import {
  ensureAerialPhotosLoaded,
  getAerialRegions,
  getAerialRegionLabel,
  getAerialPlateById,
  getAllAerialPlates,
  getAerialPlatesForPlace,
  getAerialPlatesForMarker,
  normalizePlateRegions,
  getAerialVariantRemoteUrl,
  hasDistinctOriginalVariant,
  isAerialPlateCached,
  getAerialImageSrc,
  saveAerialPlateOffline,
  removeAerialPlateOffline,
  downloadAerialRegionBatch,
  getAerialOfflineStatus,
  clearAerialOfflineCache
} from '../formats/aerial-photos-service.js';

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

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function ensureAerialPhotoStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('aerial-photo-view-styles')) return;

  const style = document.createElement('style');
  style.id = 'aerial-photo-view-styles';
  style.textContent = `
    .apv-toolbar {
      display: flex;
      align-items: center;
      flex-wrap: nowrap;
      flex-shrink: 0;
      gap: 6px;
      padding: 6px 10px;
      border-bottom: 1px solid var(--border-color, rgba(0, 0, 0, 0.1));
      background: var(--bg-surface, #f7f6f2);
      overflow-x: auto;
      overflow-y: hidden;
      -webkit-overflow-scrolling: touch;
      scrollbar-width: none;
    }
    .apv-toolbar::-webkit-scrollbar {
      display: none;
    }
    .apv-tool-btn {
      display: inline-flex;
      align-items: center;
      flex-shrink: 0;
      gap: 4px;
      min-height: 30px;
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
    .apv-tool-btn.is-active {
      border-color: #2561a0;
      background: #2561a0;
      color: #ffffff;
    }
    .apv-tool-btn.is-saved {
      border-color: rgba(31, 122, 90, 0.45);
      background: rgba(31, 122, 90, 0.12);
      color: #186349;
    }
    [data-theme="dark"] .apv-tool-btn.is-saved {
      border-color: rgba(123, 216, 180, 0.45);
      background: rgba(123, 216, 180, 0.16);
      color: #7bd8b4;
    }
    .apv-tool-btn:disabled {
      opacity: 0.55;
      cursor: default;
    }
    .apv-stage-wrap {
      position: relative;
      flex: 1;
      min-height: 180px;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      background: #101419;
      touch-action: none;
      user-select: none;
    }
    .apv-media-box {
      position: relative;
      display: inline-block;
      line-height: 0;
      max-width: 100%;
      max-height: 100%;
      transform-origin: center center;
      will-change: transform;
    }
    .apv-stage-img {
      display: block;
      width: 100%;
      height: 100%;
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
      pointer-events: none;
    }
    .apv-regions-svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      z-index: 4;
      pointer-events: auto;
    }
    .apv-region-shape {
      fill: rgba(251, 191, 36, 0.14);
      stroke: rgba(251, 191, 36, 0.85);
      stroke-width: 1.6;
      vector-effect: non-scaling-stroke;
      cursor: pointer;
      transition: fill 0.15s ease, stroke 0.15s ease, opacity 0.15s ease;
    }
    .apv-region-shape.is-dimmed {
      opacity: 0.22;
    }
    .apv-region-shape.is-selected {
      fill: rgba(56, 189, 248, 0.28);
      stroke: #38bdf8;
      stroke-width: 2.8;
      opacity: 1;
    }
    .apv-region-pill {
      position: absolute;
      left: 10px;
      right: 10px;
      top: 10px;
      z-index: 12;
      max-width: 440px;
      margin: 0 auto;
      padding: 6px 10px;
      border-radius: 10px;
      background: rgba(16, 22, 30, 0.9);
      color: #f4f7fa;
      border: 1px solid rgba(56, 189, 248, 0.55);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
    }
    .apv-stage-msg {
      padding: 20px;
      max-width: 380px;
      text-align: center;
      color: #d6dde6;
      font-size: 13.5px;
      line-height: 1.48;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
    }
    .apv-caption-panel {
      flex-shrink: 0;
      max-height: min(36vh, 270px);
      overflow-y: auto;
      padding: 10px 12px 12px;
      border-top: 1px solid var(--border-color, rgba(0, 0, 0, 0.12));
      background: var(--bg-main, #ffffff);
      color: var(--text-main, #1f242b);
      display: flex;
      flex-direction: column;
      gap: 8px;
      -webkit-overflow-scrolling: touch;
    }
    .apv-meta-line {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      font-size: 11.5px;
      color: var(--map-muted, #626d7a);
    }
    .apv-meta-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 7px;
      border-radius: 6px;
      background: var(--bg-subtle, rgba(0, 0, 0, 0.05));
      font-size: 11px;
      font-weight: 600;
      color: var(--text-main, #252c35);
    }
    .apv-links-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 5px;
    }
    .apv-link-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 8px;
      border-radius: 7px;
      border: 1px solid rgba(37, 97, 160, 0.32);
      background: rgba(37, 97, 160, 0.08);
      color: #2561a0;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .apv-link-chip--route {
      border-color: rgba(15, 118, 110, 0.34);
      background: rgba(15, 118, 110, 0.08);
      color: #0f766e;
    }
    .apv-link-chip--ref {
      border-color: rgba(142, 68, 173, 0.32);
      background: rgba(142, 68, 173, 0.08);
      color: #6c3483;
    }
    [data-theme="dark"] .apv-link-chip {
      color: #8cc2ff;
      border-color: rgba(140, 194, 255, 0.36);
      background: rgba(140, 194, 255, 0.14);
    }
    [data-theme="dark"] .apv-link-chip--route {
      color: #5eead4;
      border-color: rgba(94, 234, 212, 0.36);
      background: rgba(94, 234, 212, 0.14);
    }
    [data-theme="dark"] .apv-link-chip--ref {
      color: #d6a4f0;
      border-color: rgba(214, 164, 240, 0.36);
      background: rgba(214, 164, 240, 0.14);
    }
    .apv-desc-box {
      font-size: 12.8px;
      line-height: 1.5;
      color: var(--text-main, #252c35);
      white-space: pre-line;
    }
    .apv-grid-btn {
      display: inline-flex;
      align-items: center;
      padding: 1px 5px;
      margin: 0 1px;
      border-radius: 5px;
      border: 1px solid rgba(217, 119, 6, 0.42);
      background: rgba(217, 119, 6, 0.12);
      color: #9a4a06;
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
    }
    .apv-grid-btn.is-selected {
      border-color: #0284c7;
      background: #0284c7;
      color: #ffffff;
    }
    [data-theme="dark"] .apv-grid-btn {
      border-color: rgba(251, 191, 36, 0.45);
      background: rgba(251, 191, 36, 0.16);
      color: #fcd34d;
    }
    [data-theme="dark"] .apv-grid-btn.is-selected {
      background: #0284c7;
      color: #ffffff;
    }

    /* Gaveta de Galeria e Downloads Offline */
    .apv-drawer-tabs {
      display: flex;
      gap: 6px;
      flex-shrink: 0;
      margin-bottom: 6px;
    }
    .apv-drawer-tab {
      flex: 1;
      padding: 6px 10px;
      border-radius: 8px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.14));
      background: var(--bg-main, #ffffff);
      color: var(--text-main, #1f242b);
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .apv-drawer-tab.is-active {
      border-color: #2561a0;
      background: #2561a0;
      color: #ffffff;
    }
    .apv-region-bar {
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
    .apv-region-bar::-webkit-scrollbar {
      display: none;
    }
    .apv-region-chip {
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
    .apv-region-chip.is-active {
      border-color: #2561a0;
      background: #2561a0;
      color: #ffffff;
    }
    .apv-offline-scroll {
      display: flex;
      flex-direction: column;
      gap: 8px;
      overflow-y: auto;
      min-height: 0;
      max-height: min(44vh, 360px);
      padding-right: 2px;
    }
    .apv-offline-card {
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.12));
      background: var(--bg-main, #ffffff);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .apv-offline-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 12.5px;
    }
    .apv-progress-bar {
      width: 100%;
      height: 6px;
      border-radius: 999px;
      background: rgba(0, 0, 0, 0.08);
      overflow: hidden;
    }
    .apv-progress-fill {
      height: 100%;
      background: #2561a0;
      transition: width 0.15s ease;
    }
  `;
  document.head.appendChild(style);
}

function buildDescriptionWithGridButtons(plate, activeRegionKey) {
  const rawDesc = String((plate && plate.description) || '').trim();
  if (!rawDesc) return '';

  const gridKeys = new Set();
  const normRegs = normalizePlateRegions(plate);
  for (const r of normRegs.regions) {
    if (r.gridRef) gridKeys.add(r.gridRef);
  }
  for (const gl of Array.isArray(plate.gridLinks) ? plate.gridLinks : []) {
    if (gl && gl.text) gridKeys.add(gl.text);
    if (gl && gl.key) gridKeys.add(gl.key);
  }

  let safeHtml = escapeHtml(rawDesc);

  // Destaca referências de grade no formato típico de Dalman (ex.: 13–15c, 4-6a, 12b)
  const genericGridRe = /\b(\d{1,2}(?:\s*[–-]\s*\d{1,2})?[a-h](?:\s*[–-]\s*[a-h])?)\b/g;
  safeHtml = safeHtml.replace(genericGridRe, (match) => {
    const cleanRef = match.replace(/\s+/g, '');
    const isSel = activeRegionKey && normalizeAscii(activeRegionKey) === normalizeAscii(cleanRef);
    return `<button type="button" class="apv-grid-btn${isSel ? ' is-selected' : ''}" data-apv-grid-ref="${escapeHtml(cleanRef)}" title="Destacar área ${escapeHtml(cleanRef)} na foto">${escapeHtml(match)}</button>`;
  });

  // Se houver chaves explícitas que não casaram com o regex numérico, garante botões rápidos abaixo
  if (gridKeys.size > 0 && !safeHtml.includes('data-apv-grid-ref')) {
    const sorted = Array.from(gridKeys).sort((a, b) => b.length - a.length);
    for (const k of sorted.slice(0, 20)) {
      if (k.length < 2) continue;
      const re = new RegExp(`(?<![\\w>])${escapeRegExp(escapeHtml(k))}(?![\\w<])`, 'g');
      const isSel = activeRegionKey && normalizeAscii(activeRegionKey) === normalizeAscii(k);
      safeHtml = safeHtml.replace(
        re,
        `<button type="button" class="apv-grid-btn${isSel ? ' is-selected' : ''}" data-apv-grid-ref="${escapeHtml(k)}">${escapeHtml(k)}</button>`
      );
    }
  }

  return safeHtml;
}

export function createAerialPhotoController({
  markerInfo = null,
  initialPlace = null,
  initialPlateId = '',
  initialQuery = '',
  onOpenMapPlace = null,
  onOpenMapRoute = null,
  onOpenBibleRef = null,
  onOpenEvents = null,
  onStateChange = () => {},
  onCloseDrawer = () => {}
} = {}) {
  ensureAerialPhotoStyles();

  let loaded = false;
  let recommendedPlates = [];
  let currentPlate = null;
  let activeVariant = 'restored'; // 'restored' | 'original'
  let showRegions = false;
  let activeRegionKey = '';
  let showCaption = true;

  let drawerSubTab = 'plates'; // 'plates' | 'offline'
  let selectedRegion = 'all';
  let regionBarScrollLeft = 0;
  let filterText = initialQuery || '';

  let currentImgState = {
    loading: false,
    src: '',
    isOffline: false,
    error: false,
    saving: false
  };

  let offlineStatus = null;
  let cachedSet = new Set(); // plateId salvos offline
  let batchState = null; // { regionId, current, total, cancelToken }

  let zoomScale = 1;
  let panX = 0;
  let panY = 0;

  let loadImgSeq = 0;
  let resizeObs = null;
  let resizeHandler = null;
  let lastMainEl = null;
  let lastDrawerEl = null;
  let destroyed = false;

  async function refreshOfflineCacheIndex() {
    offlineStatus = await getAerialOfflineStatus().catch(() => null);
    const nextSet = new Set();
    if (loaded) {
      const plates = getAllAerialPlates({ region: 'all' });
      const checks = await Promise.all(
        plates.map(async (p) => {
          const ok = await isAerialPlateCached(p, 'restored').catch(() => false);
          return ok ? p.id : '';
        })
      );
      for (const pid of checks) {
        if (pid) nextSet.add(pid);
      }
    }
    cachedSet = nextSet;
  }

  function getNavigablePlates() {
    if (recommendedPlates.length && currentPlate) {
      if (recommendedPlates.some((p) => p.id === currentPlate.id)) {
        return recommendedPlates;
      }
    }
    return getAllAerialPlates({ region: selectedRegion, query: filterText });
  }

  async function resolveAndLoadCurrentImage() {
    if (!currentPlate) return;
    const seq = ++loadImgSeq;
    currentImgState = {
      loading: true,
      src: '',
      isOffline: false,
      error: false,
      saving: false
    };
    if (lastMainEl) renderMainArea(lastMainEl);

    try {
      const resolved = await getAerialImageSrc(currentPlate, activeVariant);
      if (destroyed || seq !== loadImgSeq) return;
      currentImgState = {
        loading: false,
        src: resolved.src || '',
        isOffline: Boolean(resolved.isOffline),
        error: !resolved.src,
        saving: false
      };
    } catch (err) {
      if (destroyed || seq !== loadImgSeq) return;
      currentImgState = {
        loading: false,
        src: '',
        isOffline: false,
        error: true,
        saving: false
      };
    }

    if (!destroyed && lastMainEl) {
      renderMainArea(lastMainEl);
    }
    onStateChange();
  }

  async function selectPlate(plateOrId, { resetView = true } = {}) {
    const target = getAerialPlateById(plateOrId) || (typeof plateOrId === 'object' ? plateOrId : null);
    if (!target) return;
    currentPlate = target;
    activeRegionKey = '';
    if (!hasDistinctOriginalVariant(target)) {
      activeVariant = 'restored';
    }
    if (resetView) {
      zoomScale = 1;
      panX = 0;
      panY = 0;
    }
    onStateChange();
    await resolveAndLoadCurrentImage();
  }

  async function init() {
    await Promise.all([
      ensureAerialPhotosLoaded(),
      ensurePaulJourneysLoaded().catch(() => false)
    ]);
    if (destroyed) return;
    loaded = true;

    if (initialPlace) {
      recommendedPlates = getAerialPlatesForPlace(initialPlace, { limit: 24 });
    } else if (markerInfo) {
      recommendedPlates = getAerialPlatesForMarker(markerInfo, { limit: 24 });
    } else if (initialQuery) {
      recommendedPlates = getAllAerialPlates({ region: 'all', query: initialQuery }).slice(0, 24);
    } else {
      recommendedPlates = [];
    }

    let startPlate = null;
    if (initialPlateId) {
      startPlate = getAerialPlateById(initialPlateId);
    }
    if (!startPlate && recommendedPlates.length) {
      startPlate = recommendedPlates[0];
    }
    if (!startPlate) {
      const all = getAllAerialPlates({ region: 'all' });
      startPlate = all[0] || null;
    }

    await refreshOfflineCacheIndex();
    if (destroyed) return;

    if (startPlate) {
      await selectPlate(startPlate, { resetView: true });
    } else {
      onStateChange();
    }
  }

  function getHeaderInfo() {
    if (!currentPlate) {
      return {
        title: 'Fotos Aéreas (1917–1925)',
        subtitle: loaded ? '101 pranchas de Gustaf Dalman' : 'Carregando catálogo aéreo...'
      };
    }
    const regLbl = getAerialRegionLabel(currentPlate.region);
    const bits = [`Prancha ${currentPlate.plate}`];
    if (regLbl) bits.push(regLbl);
    if (currentImgState.isOffline) bits.push('Salva offline');
    return {
      title: currentPlate.titlePt || `Prancha ${currentPlate.plate}`,
      subtitle: bits.join(' • ')
    };
  }

  function getNavInfo() {
    const list = getNavigablePlates();
    const index = currentPlate && list.length
      ? list.findIndex((p) => p.id === currentPlate.id)
      : -1;
    return {
      index,
      total: list.length,
      hasPrev: index > 0,
      hasNext: index >= 0 && index < list.length - 1,
      hasImage: Boolean(currentImgState.src && !currentImgState.error),
      hasCaption: Boolean(currentPlate),
      showCaption,
      zoomScale
    };
  }

  async function step(delta) {
    const list = getNavigablePlates();
    if (!list.length || !currentPlate) return;
    const curIdx = list.findIndex((p) => p.id === currentPlate.id);
    if (curIdx < 0) return;
    const nextIdx = curIdx + Number(delta || 0);
    if (nextIdx < 0 || nextIdx >= list.length) return;
    await selectPlate(list[nextIdx], { resetView: true });
  }

  function applyStageTransform() {
    const boxEl = lastMainEl && lastMainEl.querySelector('#apv-media-box');
    const stageEl = lastMainEl && lastMainEl.querySelector('#apv-stage-wrap');
    const badgeEl = lastMainEl && lastMainEl.querySelector('#apv-zoom-badge');
    const resetBtn = document.getElementById('photo-btn-zoom-reset');

    if (zoomScale <= 1.02) {
      zoomScale = 1;
      panX = 0;
      panY = 0;
    } else if (stageEl) {
      const maxX = Math.max(0, (stageEl.clientWidth * (zoomScale - 1)) / 2 + 150);
      const maxY = Math.max(0, (stageEl.clientHeight * (zoomScale - 1)) / 2 + 150);
      panX = Math.max(-maxX, Math.min(maxX, panX));
      panY = Math.max(-maxY, Math.min(maxY, panY));
    }

    if (boxEl) {
      boxEl.style.transform = `translate3d(${panX.toFixed(1)}px, ${panY.toFixed(1)}px, 0) scale(${zoomScale.toFixed(3)})`;
    }
    const pct = `${Math.round(zoomScale * 100)}%`;
    if (badgeEl) {
      badgeEl.textContent = pct;
      badgeEl.style.opacity = zoomScale > 1.02 ? '1' : '0.68';
    }
    if (resetBtn) resetBtn.textContent = pct;
  }

  function setZoom(nextScale) {
    zoomScale = Math.max(1, Math.min(6, Number(nextScale) || 1));
    applyStageTransform();
  }

  function resetTransform() {
    zoomScale = 1;
    panX = 0;
    panY = 0;
    applyStageTransform();
  }

  function toggleCaption() {
    showCaption = !showCaption;
    if (lastMainEl) renderMainArea(lastMainEl);
    onStateChange();
  }

  function fitMediaBoxToStage(stageEl, boxEl, imgEl) {
    if (!stageEl || !boxEl || !imgEl) return;
    const natW = imgEl.naturalWidth || 0;
    const natH = imgEl.naturalHeight || 0;
    const stW = stageEl.clientWidth || 0;
    const stH = stageEl.clientHeight || 0;
    if (natW <= 0 || natH <= 0 || stW <= 0 || stH <= 0) return;

    const scale = Math.min(stW / natW, stH / natH);
    const fitW = Math.max(1, Math.floor(natW * scale));
    const fitH = Math.max(1, Math.floor(natH * scale));
    boxEl.style.width = `${fitW}px`;
    boxEl.style.height = `${fitH}px`;
  }

  function detachResizeWatchers() {
    if (resizeObs) {
      try {
        resizeObs.disconnect();
      } catch (err) {
        // Ignora
      }
      resizeObs = null;
    }
    if (resizeHandler) {
      window.removeEventListener('resize', resizeHandler);
      resizeHandler = null;
    }
  }

  function bindStageGestures(stageEl) {
    if (!stageEl) return;
    let dragging = false;
    let pinching = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let startPanX = 0;
    let startPanY = 0;
    let pinchDist = 0;
    let pinchScale = 1;
    let lastTapTs = 0;

    const getDist = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

    stageEl.addEventListener('touchstart', (ev) => {
      if (ev.target && ev.target.closest && ev.target.closest('.apv-region-pill')) return;
      if (ev.touches.length === 2) {
        ev.preventDefault();
        dragging = false;
        pinching = true;
        pinchDist = getDist(ev.touches[0], ev.touches[1]);
        pinchScale = zoomScale;
      } else if (ev.touches.length === 1) {
        const now = Date.now();
        if (now - lastTapTs < 280) {
          ev.preventDefault();
          lastTapTs = 0;
          if (zoomScale > 1.2) resetTransform();
          else setZoom(2.5);
          return;
        }
        lastTapTs = now;
        pinching = false;
        dragging = true;
        dragStartX = ev.touches[0].clientX;
        dragStartY = ev.touches[0].clientY;
        startPanX = panX;
        startPanY = panY;
      }
    }, { passive: false });

    stageEl.addEventListener('touchmove', (ev) => {
      if (pinching && ev.touches.length === 2) {
        ev.preventDefault();
        const dist = getDist(ev.touches[0], ev.touches[1]);
        if (pinchDist > 0) setZoom(pinchScale * (dist / pinchDist));
      } else if (dragging && ev.touches.length === 1 && zoomScale > 1.02) {
        ev.preventDefault();
        panX = startPanX + (ev.touches[0].clientX - dragStartX);
        panY = startPanY + (ev.touches[0].clientY - dragStartY);
        applyStageTransform();
      }
    }, { passive: false });

    stageEl.addEventListener('touchend', (ev) => {
      if (ev.touches.length === 1) {
        pinching = false;
        dragging = true;
        dragStartX = ev.touches[0].clientX;
        dragStartY = ev.touches[0].clientY;
        startPanX = panX;
        startPanY = panY;
      } else if (ev.touches.length === 0) {
        pinching = false;
        dragging = false;
      }
    });

    stageEl.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      setZoom(zoomScale + (ev.deltaY < 0 ? 0.35 : -0.35));
    }, { passive: false });
  }

  function renderContextStrip(stripEl) {
    if (!stripEl) return;
    if (!recommendedPlates.length) {
      stripEl.classList.add('hidden');
      stripEl.innerHTML = '';
      return;
    }

    stripEl.classList.remove('hidden');
    const tagLabel = (initialPlace && initialPlace.name)
      ? `Aéreas de ${initialPlace.name}:`
      : (markerInfo && markerInfo.book)
        ? `Aéreas (${formatReference(markerInfo.book, markerInfo.chapter, markerInfo.verse)}):`
        : 'Aéreas relacionadas:';

    stripEl.innerHTML = `
      <div class="map-verse-row">
        <span class="map-verse-tag">${escapeHtml(tagLabel)}</span>
        ${recommendedPlates.map((pl, idx) => {
          const isCur = Boolean(currentPlate && currentPlate.id === pl.id);
          return (
            `<button type="button" class="map-rec-chip${isCur ? ' is-active' : ''}" data-apv-rec-idx="${idx}" title="${escapeHtml(pl.titlePt)}">` +
              `Pr. ${escapeHtml(pl.plate)} • ${escapeHtml(pl.titlePt.slice(0, 28))}${pl.titlePt.length > 28 ? '…' : ''}` +
            '</button>'
          );
        }).join('')}
      </div>
    `;

    stripEl.querySelectorAll('[data-apv-rec-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-apv-rec-idx'));
        const pl = recommendedPlates[idx];
        if (!pl) return;
        onCloseDrawer();
        selectPlate(pl, { resetView: true });
      });
    });
  }

  function buildSvgOverlayHtml(normData) {
    if (!showRegions || !normData || !normData.regions.length || !normData.viewBox) return '';
    const vb = normData.viewBox;
    const hasActive = Boolean(activeRegionKey);
    const activeNorm = normalizeAscii(activeRegionKey);

    const shapesHtml = normData.regions.map((r) => {
      const isSel = hasActive && (
        normalizeAscii(r.id) === activeNorm ||
        normalizeAscii(r.gridRef) === activeNorm ||
        normalizeAscii(r.label) === activeNorm
      );
      const cls = `apv-region-shape${isSel ? ' is-selected' : (hasActive ? ' is-dimmed' : '')}`;
      const common = `class="${cls}" data-apv-region-id="${escapeHtml(r.id)}" data-apv-grid-ref="${escapeHtml(r.gridRef || r.id)}" data-apv-label="${escapeHtml(r.label || r.gridRef || r.id)}"`;

      if (r.shape === 'polygon') {
        return `<polygon ${common} points="${escapeHtml(r.points)}" />`;
      }
      if (r.shape === 'path') {
        return `<path ${common} d="${escapeHtml(r.d)}" />`;
      }
      if (r.shape === 'ellipse') {
        return `<ellipse ${common} cx="${r.cx}" cy="${r.cy}" rx="${r.rx}" ry="${r.ry}" />`;
      }
      if (r.shape === 'rect') {
        return `<rect ${common} x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="1.5" />`;
      }
      return '';
    }).join('');

    return `
      <svg
        class="apv-regions-svg"
        id="apv-regions-svg"
        viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}"
        preserveAspectRatio="none"
        aria-label="Marcações de regiões sobre a fotografia aérea"
      >${shapesHtml}</svg>
    `;
  }

  function renderMainArea(mainEl) {
    if (!mainEl) return;
    lastMainEl = mainEl;
    detachResizeWatchers();

    if (!loaded) {
      mainEl.innerHTML = '<div class="photo-empty-box"><p>Carregando catálogo de fotos aéreas históricas (1917–1925)...</p></div>';
      return;
    }

    if (!currentPlate) {
      mainEl.innerHTML = `
        <div class="photo-empty-box">
          <h2>Fotos Aéreas da Palestina (1917–1925)</h2>
          <p>Toque em <strong>&#9776; Galeria</strong> no topo para escolher uma das 101 pranchas de Gustaf Dalman.</p>
        </div>
      `;
      return;
    }

    const normRegs = normalizePlateRegions(currentPlate);
    const hasRegions = normRegs.regions.length > 0;
    const hasOrig = hasDistinctOriginalVariant(currentPlate);
    const isCached = currentImgState.isOffline || cachedSet.has(currentPlate.id);
    const remoteUrl = getAerialVariantRemoteUrl(currentPlate, activeVariant);

    const activeRegionObj = activeRegionKey
      ? normRegs.regions.find((r) => (
          normalizeAscii(r.id) === normalizeAscii(activeRegionKey) ||
          normalizeAscii(r.gridRef) === normalizeAscii(activeRegionKey)
        ))
      : null;

    const toolbarHtml = `
      <div class="apv-toolbar">
        ${hasOrig ? `
          <button type="button" class="apv-tool-btn${activeVariant === 'original' ? ' is-active' : ''}" id="apv-btn-variant">
            ${activeVariant === 'original' ? '&#128247; Original 1925' : '&#10024; Restaurada (ver 1925)'}
          </button>
        ` : ''}
        ${hasRegions ? `
          <button type="button" class="apv-tool-btn${showRegions ? ' is-active' : ''}" id="apv-btn-regions">
            &#127919; Marcações (${normRegs.regions.length})
          </button>
        ` : ''}
        <button type="button" class="apv-tool-btn${isCached ? ' is-saved' : ''}" id="apv-btn-save-offline"${currentImgState.saving || !remoteUrl ? ' disabled' : ''}>
          ${currentImgState.saving ? 'Baixando...' : (isCached ? '&#10003; Salva offline' : '&#11015; Salvar offline')}
        </button>
        ${isCached ? '<button type="button" class="apv-tool-btn" id="apv-btn-rm-offline" title="Remover esta prancha do armazenamento offline">&#128465; Remover</button>' : ''}
        <button type="button" class="apv-tool-btn" id="apv-btn-open-map">&#128506; Ver no Mapa</button>
      </div>
    `;

    let stageInnerHtml = '';
    if (currentImgState.loading) {
      stageInnerHtml = '<div class="apv-stage-msg"><p>Carregando fotografia aérea...</p></div>';
    } else if (!currentImgState.src || currentImgState.error) {
      stageInnerHtml = `
        <div class="apv-stage-msg">
          <strong style="font-size:15px;">Prancha ${escapeHtml(currentPlate.plate)} — ${escapeHtml(currentPlate.titlePt)}</strong>
          <div>
            ${remoteUrl
              ? 'Imagem indisponível offline no momento. Conecte-se à internet para visualizar ou clique em <strong>Salvar offline</strong>.'
              : 'URL da imagem ainda não indexada neste build. Você pode abrir a prancha original no site da OpenBible.info.'}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;">
            ${remoteUrl ? '<button type="button" class="primary-btn" id="apv-btn-retry">Tentar novamente</button>' : ''}
            <a class="secondary-btn" href="${escapeHtml(currentPlate.pageUrl || 'https://www.openbible.info/labs/ai-aerial-photos/')}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">Abrir na OpenBible &#8599;</a>
          </div>
        </div>
      `;
    } else {
      const pillHtml = (showRegions && activeRegionKey)
        ? `
          <div class="apv-region-pill">
            <span>
              <strong>Área ${escapeHtml(activeRegionObj ? (activeRegionObj.gridRef || activeRegionObj.id) : activeRegionKey)}</strong>
              ${activeRegionObj && activeRegionObj.label && activeRegionObj.label !== activeRegionObj.gridRef
                ? ` — ${escapeHtml(activeRegionObj.label)}`
                : ''}
            </span>
            <button type="button" class="apv-tool-btn" id="apv-clear-region" style="min-height:24px;padding:2px 8px;">Todas</button>
          </div>
        `
        : '';

      stageInnerHtml = `
        ${pillHtml}
        <div class="apv-media-box" id="apv-media-box">
          <img
            class="apv-stage-img"
            id="apv-stage-img"
            src="${escapeHtml(currentImgState.src)}"
            alt="Prancha ${escapeHtml(currentPlate.plate)} — ${escapeHtml(currentPlate.titlePt)}"
            draggable="false"
          />
          ${buildSvgOverlayHtml(normRegs)}
        </div>
        <div class="photo-zoom-badge" id="apv-zoom-badge">${Math.round(zoomScale * 100)}%</div>
      `;
    }

    // Metadados de voo + vínculos cruzados (Locais, Rotas, Bíblia, Eventos) + Texto de Dalman
    const fm = currentPlate.flightMeta || {};
    const metaBadges = [
      `<span class="apv-meta-badge">Prancha ${escapeHtml(currentPlate.plate)}</span>`,
      fm.date ? `<span class="apv-meta-badge">&#128197; ${escapeHtml(fm.date)}</span>` : '',
      fm.altitudeM ? `<span class="apv-meta-badge">&#9992; ${fm.altitudeM} m</span>` : '',
      fm.fn ? `<span class="apv-meta-badge">Arquivo Baviera Nº ${escapeHtml(fm.fn)}</span>` : '',
      fm.direction ? `<span class="apv-meta-badge">&#129517; ${escapeHtml(fm.direction)}</span>` : ''
    ].filter(Boolean).join('');

    const placeChips = (Array.isArray(currentPlate.places) ? currentPlate.places : []).map((plName) => (
      `<button type="button" class="apv-link-chip" data-apv-place="${escapeHtml(plName)}">&#128205; ${escapeHtml(plName)}</button>`
    )).join('');

    const routeChips = (Array.isArray(currentPlate.routes) ? currentPlate.routes : []).map((rId) => {
      const journey = getPaulJourneyById(rId);
      const label = journey ? journey.shortName : rId;
      return `<button type="button" class="apv-link-chip apv-link-chip--route" data-apv-route="${escapeHtml(rId)}">&#128506; ${escapeHtml(label)}</button>`;
    }).join('');

    const refChips = (Array.isArray(currentPlate.refs) ? currentPlate.refs : []).map((ref) => (
      `<button type="button" class="apv-link-chip apv-link-chip--ref" data-apv-ref="${ref.book}:${ref.chapter}:${ref.verse}">&#128214; ${escapeHtml(ref.label)}</button>`
    )).join('');

    const eventChip = (typeof onOpenEvents === 'function' && currentPlate.places && currentPlate.places.length)
      ? `<button type="button" class="apv-link-chip" id="apv-btn-events">&#9203; Eventos (${escapeHtml(currentPlate.places[0])})</button>`
      : '';

    const descHtml = buildDescriptionWithGridButtons(currentPlate, activeRegionKey);
    const fallbackNote = !descHtml
      ? `Fotografia aérea histórica da Palestina (Gustaf Dalman, 1925 · Esquadrão Aéreo Bávaro 304, 1917–1918). ${escapeHtml(currentPlate.titleEn || '')}`
      : '';

    const captionHtml = `
      <div class="apv-caption-panel${showCaption ? '' : ' hidden'}" id="apv-caption-panel">
        <div class="apv-meta-line">
          ${metaBadges}
          <a href="${escapeHtml(currentPlate.pageUrl || 'https://www.openbible.info/labs/ai-aerial-photos/')}" target="_blank" rel="noopener noreferrer" style="color:var(--accent, #2561a0);font-weight:600;text-decoration:none;margin-left:auto;">OpenBible.info &#8599;</a>
        </div>
        ${(placeChips || routeChips || refChips || eventChip) ? `
          <div class="apv-links-row">
            ${placeChips}
            ${routeChips}
            ${refChips}
            ${eventChip}
          </div>
        ` : ''}
        <div class="apv-desc-box" id="apv-desc-box">${descHtml || fallbackNote}</div>
      </div>
    `;

    mainEl.innerHTML = `
      ${toolbarHtml}
      <div class="apv-stage-wrap" id="apv-stage-wrap">
        ${stageInnerHtml}
      </div>
      ${captionHtml}
    `;

    // Bindings da barra de ferramentas
    mainEl.querySelector('#apv-btn-variant')?.addEventListener('click', () => {
      activeVariant = activeVariant === 'original' ? 'restored' : 'original';
      resolveAndLoadCurrentImage();
    });

    mainEl.querySelector('#apv-btn-regions')?.addEventListener('click', () => {
      showRegions = !showRegions;
      if (!showRegions) activeRegionKey = '';
      renderMainArea(mainEl);
    });

    mainEl.querySelector('#apv-clear-region')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      activeRegionKey = '';
      renderMainArea(mainEl);
    });

    mainEl.querySelector('#apv-btn-save-offline')?.addEventListener('click', async () => {
      if (currentImgState.saving || !currentPlate) return;
      currentImgState.saving = true;
      renderMainArea(mainEl);
      try {
        const res = await saveAerialPlateOffline(currentPlate, {
          variant: activeVariant,
          includeOriginal: hasDistinctOriginalVariant(currentPlate)
        });
        if (destroyed) return;
        cachedSet.add(currentPlate.id);
        currentImgState = {
          loading: false,
          src: res.localUrl || currentImgState.src,
          isOffline: true,
          error: false,
          saving: false
        };
        offlineStatus = await getAerialOfflineStatus().catch(() => offlineStatus);
        eventBus.emit(
          EVENTS.TOAST,
          `Prancha ${currentPlate.plate} salva offline (${formatBytes(res.sizeBytes)}).`
        );
        renderMainArea(mainEl);
        if (lastDrawerEl && !lastDrawerEl.classList.contains('hidden')) {
          renderGalleryDrawer(lastDrawerEl);
        }
        onStateChange();
      } catch (err) {
        if (destroyed) return;
        currentImgState.saving = false;
        eventBus.emit(EVENTS.TOAST, err && err.message ? err.message : 'Falha ao salvar foto aérea offline.');
        renderMainArea(mainEl);
      }
    });

    mainEl.querySelector('#apv-btn-rm-offline')?.addEventListener('click', async () => {
      if (!currentPlate) return;
      await removeAerialPlateOffline(currentPlate);
      if (destroyed) return;
      cachedSet.delete(currentPlate.id);
      offlineStatus = await getAerialOfflineStatus().catch(() => offlineStatus);
      eventBus.emit(EVENTS.TOAST, `Prancha ${currentPlate.plate} removida do armazenamento offline.`);
      await resolveAndLoadCurrentImage();
      if (lastDrawerEl && !lastDrawerEl.classList.contains('hidden')) {
        renderGalleryDrawer(lastDrawerEl);
      }
    });

    mainEl.querySelector('#apv-btn-open-map')?.addEventListener('click', () => {
      if (!currentPlate || typeof onOpenMapPlace !== 'function') return;
      onOpenMapPlace({
        name: (currentPlate.places && currentPlate.places[0]) || currentPlate.titlePt,
        lat: currentPlate.lat,
        lng: currentPlate.lng
      });
    });

    mainEl.querySelector('#apv-btn-retry')?.addEventListener('click', () => {
      resolveAndLoadCurrentImage();
    });

    // Bindings dos vínculos cruzados (Locais, Rotas, Bíblia, Eventos)
    mainEl.querySelectorAll('[data-apv-place]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const plName = btn.getAttribute('data-apv-place') || '';
        if (plName && typeof onOpenMapPlace === 'function') {
          onOpenMapPlace({ name: plName, lat: currentPlate.lat, lng: currentPlate.lng });
        }
      });
    });

    mainEl.querySelectorAll('[data-apv-route]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rId = btn.getAttribute('data-apv-route') || '';
        if (rId && typeof onOpenMapRoute === 'function') {
          onOpenMapRoute(rId);
        }
      });
    });

    mainEl.querySelectorAll('[data-apv-ref]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.getAttribute('data-apv-ref') || '';
        const [b, c, v] = raw.split(':').map(Number);
        if (b > 0 && c > 0 && typeof onOpenBibleRef === 'function') {
          onOpenBibleRef({ book: b, chapter: c, verse: v || 1 });
        }
      });
    });

    mainEl.querySelector('#apv-btn-events')?.addEventListener('click', () => {
      if (typeof onOpenEvents === 'function' && currentPlate) {
        onOpenEvents({
          placeName: (currentPlate.places && currentPlate.places[0]) || '',
          lat: currentPlate.lat,
          lng: currentPlate.lng
        });
      }
    });

    // Cliques nas referências de grade dentro do texto de Dalman (ex.: 13–15c)
    mainEl.querySelector('#apv-desc-box')?.addEventListener('click', (ev) => {
      const gBtn = ev.target.closest('[data-apv-grid-ref]');
      if (!gBtn) return;
      const refKey = gBtn.getAttribute('data-apv-grid-ref') || '';
      if (!refKey) return;
      if (!hasRegions) {
        eventBus.emit(EVENTS.TOAST, `Grade ${refKey}: esta prancha não possui contornos vetoriais marcados.`);
        return;
      }
      showRegions = true;
      activeRegionKey = normalizeAscii(activeRegionKey) === normalizeAscii(refKey) ? '' : refKey;
      renderMainArea(mainEl);
    });

    // Cliques diretos nos polígonos/regiões do SVG sobreposto à foto
    mainEl.querySelector('#apv-regions-svg')?.addEventListener('click', (ev) => {
      const shape = ev.target.closest('[data-apv-region-id]');
      if (!shape) return;
      ev.stopPropagation();
      const gRef = shape.getAttribute('data-apv-grid-ref') || shape.getAttribute('data-apv-region-id') || '';
      activeRegionKey = normalizeAscii(activeRegionKey) === normalizeAscii(gRef) ? '' : gRef;
      renderMainArea(mainEl);
    });

    // Ajuste preciso do box imagem+SVG + gestos de zoom/pinça/arraste
    const stageEl = mainEl.querySelector('#apv-stage-wrap');
    const boxEl = mainEl.querySelector('#apv-media-box');
    const imgEl = mainEl.querySelector('#apv-stage-img');

    if (stageEl && boxEl && imgEl) {
      const doFit = () => fitMediaBoxToStage(stageEl, boxEl, imgEl);
      if (imgEl.complete && imgEl.naturalWidth > 0) {
        doFit();
      } else {
        imgEl.addEventListener('load', doFit, { once: true });
      }
      imgEl.addEventListener('error', () => {
        if (destroyed) return;
        currentImgState.error = true;
        renderMainArea(mainEl);
      }, { once: true });

      if (typeof ResizeObserver !== 'undefined') {
        resizeObs = new ResizeObserver(doFit);
        resizeObs.observe(stageEl);
      } else {
        resizeHandler = doFit;
        window.addEventListener('resize', resizeHandler);
      }

      bindStageGestures(stageEl);
      applyStageTransform();
    }
  }

  function renderGalleryDrawer(drawerEl) {
    if (!drawerEl) return;
    lastDrawerEl = drawerEl;

    const allList = getAllAerialPlates({ region: 'all' });
    const regions = getAerialRegions();
    const cachedCount = cachedSet.size;

    const tabsHtml = `
      <div class="apv-drawer-tabs">
        <button type="button" class="apv-drawer-tab${drawerSubTab === 'plates' ? ' is-active' : ''}" data-apv-dtab="plates">
          &#128247; Pranchas (${allList.length})
        </button>
        <button type="button" class="apv-drawer-tab${drawerSubTab === 'offline' ? ' is-active' : ''}" data-apv-dtab="offline">
          &#11015; Baixar Offline${cachedCount > 0 ? ` (${cachedCount})` : ''}
        </button>
      </div>
    `;

    if (drawerSubTab === 'offline') {
      const totalSavedBytes = (offlineStatus && offlineStatus.formattedTotal) || '0 B';
      const byReg = (offlineStatus && offlineStatus.cachedByRegion) || {};

      const cardsHtml = regions.map((reg) => {
        const regInfo = byReg[reg.id] || { platesCount: 0, formattedBytes: '' };
        const isBatch = batchState && batchState.regionId === reg.id;
        const pct = isBatch && batchState.total > 0
          ? Math.round((batchState.current / batchState.total) * 100)
          : 0;

        return `
          <div class="apv-offline-card">
            <div class="apv-offline-head">
              <strong>${escapeHtml(reg.icon || '')} ${escapeHtml(reg.label)}</strong>
              <span style="font-size:11.5px;color:var(--map-muted);">
                ${regInfo.platesCount}/${reg.count} salvas${regInfo.formattedBytes ? ` • ${escapeHtml(regInfo.formattedBytes)}` : ''}
              </span>
            </div>
            ${isBatch ? `
              <div style="font-size:11.5px;color:#2561a0;">Baixando ${batchState.current}/${batchState.total} (Prancha ${escapeHtml(batchState.plate || '')})...</div>
              <div class="apv-progress-bar"><div class="apv-progress-fill" style="width:${pct}%;"></div></div>
            ` : ''}
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${isBatch
                ? '<button type="button" class="secondary-btn" id="apv-batch-cancel" style="padding:4px 10px;font-size:12px;">Cancelar</button>'
                : `<button type="button" class="primary-btn" data-apv-batch-dl="${escapeHtml(reg.id)}"${batchState ? ' disabled' : ''} style="padding:4px 10px;font-size:12px;">Baixar região (${reg.count})</button>`}
              ${regInfo.platesCount > 0 && !isBatch
                ? `<button type="button" class="secondary-btn" data-apv-batch-rm="${escapeHtml(reg.id)}" style="padding:4px 10px;font-size:12px;">Limpar região</button>`
                : ''}
            </div>
          </div>
        `;
      }).join('');

      drawerEl.innerHTML = `
        ${tabsHtml}
        <div class="apv-offline-scroll">
          <div class="apv-offline-card" style="background:var(--bg-subtle, rgba(0,0,0,0.04));">
            <div class="apv-offline-head">
              <span><strong>Fotos aéreas salvas no tablet:</strong> ${cachedCount}/${allList.length} (${escapeHtml(totalSavedBytes)})</span>
              ${cachedCount > 0 && !batchState
                ? '<button type="button" class="secondary-btn" id="apv-clear-all-aerial" style="padding:4px 9px;font-size:11.5px;">Limpar tudo</button>'
                : ''}
            </div>
            <div style="font-size:11.5px;color:var(--map-muted);">
              As imagens ficam guardadas no IndexedDB interno sem aumentar o tamanho do APK. Baixe apenas as regiões que você estuda com mais frequência.
            </div>
          </div>
          ${cardsHtml}
        </div>
      `;

      drawerEl.querySelectorAll('[data-apv-dtab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          drawerSubTab = btn.getAttribute('data-apv-dtab') || 'plates';
          renderGalleryDrawer(drawerEl);
        });
      });

      drawerEl.querySelector('#apv-batch-cancel')?.addEventListener('click', () => {
        if (batchState && batchState.cancelToken) {
          batchState.cancelToken.cancelled = true;
        }
      });

      drawerEl.querySelectorAll('[data-apv-batch-dl]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const rId = btn.getAttribute('data-apv-batch-dl') || '';
          if (!rId || batchState) return;
          const cancelToken = { cancelled: false };
          batchState = { regionId: rId, current: 0, total: 1, plate: '', cancelToken };
          renderGalleryDrawer(drawerEl);

          const res = await downloadAerialRegionBatch(rId, {
            variant: 'restored',
            cancelToken,
            onProgress: (prog) => {
              if (!batchState || destroyed) return;
              batchState.current = prog.current;
              batchState.total = prog.total;
              batchState.plate = prog.plate ? prog.plate.plate : '';
              if (lastDrawerEl && drawerSubTab === 'offline') {
                renderGalleryDrawer(lastDrawerEl);
              }
            }
          });

          batchState = null;
          if (destroyed) return;
          await refreshOfflineCacheIndex();
          eventBus.emit(
            EVENTS.TOAST,
            res.cancelled
              ? `Download interrompido (${res.saved} salvas).`
              : `Região concluída: ${res.saved} nova(s), ${res.skipped} já salva(s)${res.failed ? `, ${res.failed} falha(s)` : ''}.`
          );
          if (lastDrawerEl) renderGalleryDrawer(lastDrawerEl);
          if (currentPlate) await resolveAndLoadCurrentImage();
        });
      });

      drawerEl.querySelectorAll('[data-apv-batch-rm]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const rId = btn.getAttribute('data-apv-batch-rm') || '';
          if (!rId) return;
          await clearAerialOfflineCache(rId);
          await refreshOfflineCacheIndex();
          eventBus.emit(EVENTS.TOAST, 'Fotos offline da região removidas.');
          if (!destroyed && lastDrawerEl) renderGalleryDrawer(lastDrawerEl);
          if (!destroyed && currentPlate) await resolveAndLoadCurrentImage();
        });
      });

      drawerEl.querySelector('#apv-clear-all-aerial')?.addEventListener('click', async () => {
        await clearAerialOfflineCache('all');
        await refreshOfflineCacheIndex();
        eventBus.emit(EVENTS.TOAST, 'Todas as fotos aéreas offline foram removidas.');
        if (!destroyed && lastDrawerEl) renderGalleryDrawer(lastDrawerEl);
        if (!destroyed && currentPlate) await resolveAndLoadCurrentImage();
      });
      return;
    }

    // Sub-aba Pranchas (pesquisa + filtro horizontal por região + lista)
    let filteredPlates = getAllAerialPlates({ region: selectedRegion, query: filterText });

    const buildPlatesListHtml = (list) => (
      list.length
        ? list.map((pl, idx) => {
            const isCur = Boolean(currentPlate && currentPlate.id === pl.id);
            const isSaved = cachedSet.has(pl.id);
            const regCount = Array.isArray(pl.regions) ? pl.regions.length : 0;
            const subBits = [];
            if (isSaved) subBits.push('Offline ✓');
            if (regCount > 0) subBits.push(`${regCount} marc.`);
            if (pl.places && pl.places.length) subBits.push(pl.places.slice(0, 2).join(', '));
            return (
              `<button type="button" class="map-index-item${isCur ? ' is-active' : ''}" data-apv-plate-pos="${idx}">` +
                `<span><strong>Pr. ${escapeHtml(pl.plate)}</strong> — ${escapeHtml(pl.titlePt)}</span>` +
                `<span class="map-index-sub">${escapeHtml(subBits.join(' • ') || '1917–1925')}</span>` +
              '</button>'
            );
          }).join('')
        : '<div style="font-size:14px;color:var(--map-muted);padding:10px 4px;">Nenhuma prancha aérea encontrada para este filtro.</div>'
    );

    const regionChipsHtml = [
      `<button type="button" class="apv-region-chip${selectedRegion === 'all' ? ' is-active' : ''}" data-apv-reg="all">Todas (${allList.length})</button>`,
      ...regions.map((r) => (
        `<button type="button" class="apv-region-chip${selectedRegion === r.id ? ' is-active' : ''}" data-apv-reg="${escapeHtml(r.id)}">` +
          `<span>${escapeHtml(r.icon || '')}</span>` +
          `<span>${escapeHtml(r.label)} (${r.count})</span>` +
        '</button>'
      ))
    ].join('');

    drawerEl.innerHTML = `
      ${tabsHtml}
      <div class="map-drawer-row">
        <input
          type="search"
          class="map-text-input"
          id="apv-search-input"
          value="${escapeHtml(filterText)}"
          placeholder="Buscar prancha, cidade, monte, rio ou passagem (ex.: Jerusalém, 50, Emaús)..."
          autocomplete="off"
        />
      </div>
      <div class="apv-region-bar" id="apv-region-bar">
        ${regionChipsHtml}
      </div>
      <div class="map-index-list" id="apv-plates-list">
        ${buildPlatesListHtml(filteredPlates)}
      </div>
    `;

    drawerEl.querySelectorAll('[data-apv-dtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        drawerSubTab = btn.getAttribute('data-apv-dtab') || 'plates';
        if (drawerSubTab === 'offline') {
          refreshOfflineCacheIndex().then(() => {
            if (!destroyed && lastDrawerEl && drawerSubTab === 'offline') {
              renderGalleryDrawer(lastDrawerEl);
            }
          });
        }
        renderGalleryDrawer(drawerEl);
      });
    });

    const searchInp = drawerEl.querySelector('#apv-search-input');
    const listEl = drawerEl.querySelector('#apv-plates-list');
    const regBar = drawerEl.querySelector('#apv-region-bar');

    searchInp?.addEventListener('input', () => {
      filterText = searchInp.value || '';
      filteredPlates = getAllAerialPlates({ region: selectedRegion, query: filterText });
      if (listEl) {
        listEl.innerHTML = buildPlatesListHtml(filteredPlates);
        listEl.scrollTop = 0;
      }
    });

    if (regBar) {
      if (regionBarScrollLeft > 0) regBar.scrollLeft = regionBarScrollLeft;
      regBar.addEventListener('scroll', () => {
        regionBarScrollLeft = regBar.scrollLeft;
      }, { passive: true });
      regBar.addEventListener('click', (ev) => {
        const chip = ev.target.closest('[data-apv-reg]');
        if (!chip) return;
        regionBarScrollLeft = regBar.scrollLeft;
        selectedRegion = chip.getAttribute('data-apv-reg') || 'all';
        renderGalleryDrawer(drawerEl);
      });
    }

    listEl?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-apv-plate-pos]');
      if (!btn) return;
      const pos = Number(btn.getAttribute('data-apv-plate-pos'));
      const chosen = filteredPlates[pos];
      if (!chosen) return;
      onCloseDrawer();
      selectPlate(chosen, { resetView: true });
    });
  }

  function destroy() {
    destroyed = true;
    if (batchState && batchState.cancelToken) {
      batchState.cancelToken.cancelled = true;
    }
    detachResizeWatchers();
    lastMainEl = null;
    lastDrawerEl = null;
  }

  return {
    init,
    getHeaderInfo,
    getNavInfo,
    getCurrentPlate: () => currentPlate,
    selectPlate,
    step,
    setZoom,
    resetTransform,
    toggleCaption,
    renderContextStrip,
    renderGalleryDrawer,
    renderMainArea,
    destroy
  };
}

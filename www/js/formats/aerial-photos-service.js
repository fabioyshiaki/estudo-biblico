import { appLogger } from '../core/logger.js';
import {
  isOfflineCacheSupported,
  hasCacheRecord,
  listCacheRecords,
  deleteCacheRecord,
  clearOfflineCache,
  downloadAndCacheBlob,
  getCachedBlobUrl,
  formatBytes
} from './offline-cache.js';

const AERIAL_DATASET_URL = 'data/aerial-photos-1925.json';
const AERIAL_CACHE_CATEGORY = 'aerial_media';

let loadPromise = null;
let loaded = false;
let datasetMeta = {
  source: 'Gustaf Dalman (1925) — OpenBible.info Labs',
  sourceUrl: 'https://www.openbible.info/labs/ai-aerial-photos/',
  totalPlates: 0,
  withRestored: 0,
  withOriginal: 0,
  withRegions: 0,
  totalRegions: 0
};
let regionsMeta = [];
let allPlates = [];
let platesById = new Map();
let platesByNumber = new Map();

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function stripPlaceQualifier(str) {
  return String(str || '')
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .replace(/\s+\d+$/g, '')
    .trim();
}

function normalizePlateKey(raw) {
  const m = /([0-9]{1,3}[a-z]?)/i.exec(String(raw || ''));
  if (!m) return '';
  return m[1].replace(/^0+(?=\d)/, '').toLowerCase();
}

export function buildAerialCacheKey(plateOrId, variant = 'restored') {
  const rawId = typeof plateOrId === 'string'
    ? plateOrId
    : (plateOrId && (plateOrId.id || plateOrId.plate)) || '';
  const cleanId = normalizeAscii(rawId).replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  if (!cleanId) return '';
  const cleanVar = variant === 'original' ? 'original' : 'restored';
  return `aerial_${cleanId}_${cleanVar}`;
}

function hydrateDataset(payload) {
  if (!payload || !Array.isArray(payload.plates)) return;

  regionsMeta = Array.isArray(payload.regionsMeta) ? payload.regionsMeta.slice() : [];
  allPlates = payload.plates.filter((p) => p && typeof p === 'object');
  platesById = new Map();
  platesByNumber = new Map();

  for (const plate of allPlates) {
    if (plate.id) platesById.set(String(plate.id).toLowerCase(), plate);
    const numKey = normalizePlateKey(plate.plate);
    if (numKey) platesByNumber.set(numKey, plate);
  }

  datasetMeta = {
    source: String(payload.source || datasetMeta.source),
    sourceUrl: String(payload.sourceUrl || datasetMeta.sourceUrl),
    totalPlates: allPlates.length,
    withRestored: Number(payload.withRestored) || allPlates.filter((p) => Boolean(p.restoredUrl)).length,
    withOriginal: Number(payload.withOriginal) || allPlates.filter((p) => Boolean(p.originalUrl)).length,
    withRegions: Number(payload.withRegions) || allPlates.filter((p) => Array.isArray(p.regions) && p.regions.length > 0).length,
    totalRegions: Number(payload.totalRegions) || allPlates.reduce((acc, p) => acc + (Array.isArray(p.regions) ? p.regions.length : 0), 0)
  };
  loaded = true;
}

export function ensureAerialPhotosLoaded() {
  if (loaded) return Promise.resolve(true);
  if (loadPromise) return loadPromise;
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return Promise.resolve(false);
  }

  loadPromise = window.fetch(AERIAL_DATASET_URL)
    .then((resp) => (resp && resp.ok ? resp.json() : null))
    .then((payload) => {
      if (payload) {
        hydrateDataset(payload);
      }
      return loaded;
    })
    .catch((err) => {
      appLogger.warn('AERIAL_PHOTOS', 'Falha ao carregar data/aerial-photos-1925.json', err);
      return false;
    });

  return loadPromise;
}

export function isAerialPhotosLoaded() {
  return loaded;
}

export function getAerialPhotosStats() {
  return {
    loaded,
    ...datasetMeta,
    regionCount: regionsMeta.length
  };
}

export function getAerialRegions() {
  const counts = new Map();
  for (const p of allPlates) {
    const r = p.region || 'other';
    counts.set(r, (counts.get(r) || 0) + 1);
  }
  return regionsMeta.map((reg) => ({
    ...reg,
    count: counts.get(reg.id) || 0
  }));
}

export function getAerialRegionLabel(regionId) {
  const clean = String(regionId || '').trim();
  const found = regionsMeta.find((r) => r.id === clean);
  return found ? found.label : '';
}

export function getAerialPlateById(plateOrId) {
  if (!plateOrId) return null;
  if (typeof plateOrId === 'object' && plateOrId.id) {
    return platesById.get(String(plateOrId.id).toLowerCase()) || plateOrId;
  }
  const raw = String(plateOrId).trim().toLowerCase();
  if (platesById.has(raw)) return platesById.get(raw);
  const numKey = normalizePlateKey(raw);
  if (numKey && platesByNumber.has(numKey)) return platesByNumber.get(numKey);
  return null;
}

export function getAllAerialPlates({ region = 'all', query = '' } = {}) {
  const cleanRegion = String(region || 'all').trim();
  const normQ = normalizeAscii(query);
  const tokens = normQ ? normQ.split(/\s+/).filter(Boolean) : [];

  return allPlates.filter((p) => {
    if (cleanRegion && cleanRegion !== 'all' && p.region !== cleanRegion) {
      return false;
    }
    if (!tokens.length) return true;

    const hay = normalizeAscii([
      `prancha ${p.plate}`,
      `plate ${p.plate}`,
      p.titlePt,
      p.titleEn,
      ...(Array.isArray(p.places) ? p.places : []),
      ...(Array.isArray(p.refs) ? p.refs.map((r) => r.label || '') : []),
      p.description || '',
      (p.flightMeta && p.flightMeta.date) || ''
    ].join(' '));

    return tokens.every((t) => hay.includes(t));
  });
}

/**
 * Localiza pranchas aéreas de 1917–1925 relacionadas a um local bíblico
 * (priorizando correspondência exata por nome/alias e complementando por proximidade <= ~5 km).
 */
export function getAerialPlatesForPlace(placeOrName, { limit = 12 } = {}) {
  if (!allPlates.length || !placeOrName) return [];

  const targetNames = new Set();
  const addName = (val) => {
    const norm = normalizeAscii(stripPlaceQualifier(val));
    if (norm && norm.length >= 2) targetNames.add(norm);
  };

  let pLat = NaN;
  let pLng = NaN;

  if (typeof placeOrName === 'string') {
    addName(placeOrName);
  } else if (typeof placeOrName === 'object') {
    addName(placeOrName.name);
    addName(placeOrName.nameEn);
    addName(placeOrName.originalName);
    addName(placeOrName.modernName);
    if (Array.isArray(placeOrName.aliases)) {
      for (const al of placeOrName.aliases) addName(al);
    }
    pLat = Number(placeOrName.lat);
    pLng = Number(placeOrName.lng ?? placeOrName.lon);
  }

  const hasCoords = Number.isFinite(pLat) && Number.isFinite(pLng);
  const scored = [];

  for (const plate of allPlates) {
    let score = 0;
    const platePlaces = Array.isArray(plate.places) ? plate.places : [];
    const titleHay = normalizeAscii(`${plate.titlePt} ${plate.titleEn}`);

    for (let i = 0; i < platePlaces.length; i++) {
      const ppNorm = normalizeAscii(stripPlaceQualifier(platePlaces[i]));
      if (ppNorm && targetNames.has(ppNorm)) {
        score = Math.max(score, i === 0 ? 120 : 95);
      }
    }

    if (score === 0) {
      for (const tn of targetNames) {
        if (tn.length >= 4 && titleHay.includes(tn)) {
          score = Math.max(score, 70);
        }
      }
    }

    if (hasCoords && Number.isFinite(Number(plate.lat)) && Number.isFinite(Number(plate.lng))) {
      const distDeg = Math.hypot(Number(plate.lat) - pLat, Number(plate.lng) - pLng);
      if (distDeg <= 0.045) {
        score = Math.max(score, Math.round(58 - distDeg * 500));
      }
    }

    if (score > 0) {
      scored.push({ plate, score });
    }
  }

  scored.sort((a, b) => (b.score - a.score) || (a.plate.idx - b.plate.idx));
  return scored.slice(0, Math.max(1, limit)).map((x) => x.plate);
}

/**
 * Localiza pranchas aéreas associadas a um livro/capítulo bíblico.
 */
export function getAerialPlatesForChapter(book, chapter = 0, { limit = 12 } = {}) {
  const b = Number(book) || 0;
  const c = Number(chapter) || 0;
  if (!allPlates.length || !b) return [];

  const scored = [];
  for (const plate of allPlates) {
    const refs = Array.isArray(plate.refs) ? plate.refs : [];
    let score = 0;
    for (const r of refs) {
      if (Number(r.book) === b) {
        if (c > 0 && Number(r.chapter) === c) {
          score = Math.max(score, 100);
        } else {
          score = Math.max(score, 40);
        }
      }
    }
    if (score > 0) {
      scored.push({ plate, score });
    }
  }

  scored.sort((a, bItem) => (bItem.score - a.score) || (a.plate.idx - bItem.plate.idx));
  return scored.slice(0, Math.max(1, limit)).map((x) => x.plate);
}

/**
 * Combina locais do versículo/marcador + capítulo atual para sugerir pranchas aéreas.
 */
export function getAerialPlatesForMarker(markerInfo, { limit = 16 } = {}) {
  if (!allPlates.length || !markerInfo) return [];
  const merged = [];
  const seen = new Set();

  const pushUnique = (plate) => {
    if (!plate || seen.has(plate.id)) return;
    seen.add(plate.id);
    merged.push(plate);
  };

  for (const loc of Array.isArray(markerInfo.locations) ? markerInfo.locations : []) {
    for (const hit of getAerialPlatesForPlace(loc, { limit: 8 })) {
      pushUnique(hit);
    }
  }

  if (markerInfo.book) {
    for (const hit of getAerialPlatesForChapter(markerInfo.book, markerInfo.chapter, { limit: 8 })) {
      pushUnique(hit);
    }
  }

  return merged.slice(0, Math.max(1, limit));
}

export function getAerialPlatesForRoute(routeId) {
  const id = String(routeId || '').trim();
  if (!id || !allPlates.length) return [];
  return allPlates.filter((p) => Array.isArray(p.routes) && p.routes.includes(id));
}

// ============================================================================
// NORMALIZAÇÃO DE MARCAÇÕES / REGIÕES SOBREPOSTAS NA FOTO (SVG / JSON)
// ============================================================================

function toFiniteNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Converte as marcações da prancha (provenientes de SVG ou JSON) em um formato único
 * pronto para renderização vetorial sobreposta à imagem.
 */
export function normalizePlateRegions(plate) {
  const rawRegions = Array.isArray(plate && plate.regions) ? plate.regions : [];
  if (!rawRegions.length) {
    return { viewBox: null, regions: [] };
  }

  let vb = plate && plate.viewBox && Number(plate.viewBox.w) > 0 && Number(plate.viewBox.h) > 0
    ? {
        x: toFiniteNum(plate.viewBox.x, 0),
        y: toFiniteNum(plate.viewBox.y, 0),
        w: toFiniteNum(plate.viewBox.w, 100),
        h: toFiniteNum(plate.viewBox.h, 100)
      }
    : null;

  const normalized = [];
  let maxX = 0;
  let maxY = 0;

  rawRegions.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const id = String(raw.id || raw.gridRef || raw.ref || `reg_${idx + 1}`).trim();
    const gridRef = String(raw.gridRef || raw.grid || raw.ref || id).trim();
    const label = String(raw.label || raw.title || raw.name || gridRef).trim();

    if (raw.tag === 'polygon' && typeof raw.points === 'string' && raw.points.trim()) {
      normalized.push({ id, gridRef, label, shape: 'polygon', points: raw.points.trim() });
      return;
    }
    if (raw.tag === 'path' && typeof raw.d === 'string' && raw.d.trim()) {
      normalized.push({ id, gridRef, label, shape: 'path', d: raw.d.trim() });
      return;
    }
    if (raw.tag === 'ellipse' && Number.isFinite(Number(raw.cx))) {
      const cx = toFiniteNum(raw.cx);
      const cy = toFiniteNum(raw.cy);
      const rx = Math.max(1, toFiniteNum(raw.rx, 4));
      const ry = Math.max(1, toFiniteNum(raw.ry, 4));
      maxX = Math.max(maxX, cx + rx);
      maxY = Math.max(maxY, cy + ry);
      normalized.push({ id, gridRef, label, shape: 'ellipse', cx, cy, rx, ry });
      return;
    }
    if (raw.tag === 'circle' && Number.isFinite(Number(raw.cx))) {
      const cx = toFiniteNum(raw.cx);
      const cy = toFiniteNum(raw.cy);
      const r = Math.max(1, toFiniteNum(raw.r, 4));
      maxX = Math.max(maxX, cx + r);
      maxY = Math.max(maxY, cy + r);
      normalized.push({ id, gridRef, label, shape: 'ellipse', cx, cy, rx: r, ry: r });
      return;
    }
    if (raw.tag === 'rect' || (raw.x !== undefined && (raw.w !== undefined || raw.width !== undefined))) {
      const x = toFiniteNum(raw.x);
      const y = toFiniteNum(raw.y);
      const w = Math.max(0.5, toFiniteNum(raw.w ?? raw.width, 6));
      const h = Math.max(0.5, toFiniteNum(raw.h ?? raw.height, 6));
      maxX = Math.max(maxX, x + w);
      maxY = Math.max(maxY, y + h);
      normalized.push({ id, gridRef, label, shape: 'rect', x, y, w, h });
      return;
    }
    if (Array.isArray(raw.bbox) && raw.bbox.length >= 4) {
      const x = toFiniteNum(raw.bbox[0]);
      const y = toFiniteNum(raw.bbox[1]);
      const w = Math.max(0.5, toFiniteNum(raw.bbox[2]));
      const h = Math.max(0.5, toFiniteNum(raw.bbox[3]));
      maxX = Math.max(maxX, x + w);
      maxY = Math.max(maxY, y + h);
      normalized.push({ id, gridRef, label, shape: 'rect', x, y, w, h });
      return;
    }

    const polyCoords = Array.isArray(raw.polygon)
      ? raw.polygon
      : (Array.isArray(raw.points) ? raw.points : (Array.isArray(raw.coords) ? raw.coords : null));
    if (polyCoords && polyCoords.length >= 3) {
      const pts = [];
      for (const pt of polyCoords) {
        if (Array.isArray(pt) && pt.length >= 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))) {
          const px = Number(pt[0]);
          const py = Number(pt[1]);
          maxX = Math.max(maxX, px);
          maxY = Math.max(maxY, py);
          pts.push(`${px},${py}`);
        }
      }
      if (pts.length >= 3) {
        normalized.push({ id, gridRef, label, shape: 'polygon', points: pts.join(' ') });
      }
    }
  });

  if (!vb && normalized.length) {
    if (maxX > 0 && maxX <= 1.05 && maxY > 0 && maxY <= 1.05) {
      vb = { x: 0, y: 0, w: 1, h: 1 };
    } else if (maxX > 0 && maxX <= 100.5 && maxY > 0 && maxY <= 100.5) {
      vb = { x: 0, y: 0, w: 100, h: 100 };
    } else if (maxX > 100 || maxY > 100) {
      vb = { x: 0, y: 0, w: Math.ceil(maxX), h: Math.ceil(maxY) };
    } else {
      vb = { x: 0, y: 0, w: 100, h: 100 };
    }
  }

  return { viewBox: vb, regions: normalized };
}

// ============================================================================
// GERENCIAMENTO OFFLINE NO INDEXEDDB (SOB DEMANDA E EM LOTE POR REGIÃO)
// ============================================================================

export function getAerialVariantRemoteUrl(plate, variant = 'restored') {
  if (!plate || typeof plate !== 'object') return '';
  if (variant === 'original') {
    return String(plate.originalUrl || plate.restoredUrl || '').trim();
  }
  return String(plate.restoredUrl || plate.originalUrl || '').trim();
}

export function hasDistinctOriginalVariant(plate) {
  if (!plate || typeof plate !== 'object') return false;
  return Boolean(
    plate.restoredUrl &&
    plate.originalUrl &&
    String(plate.restoredUrl).trim() !== String(plate.originalUrl).trim()
  );
}

export async function isAerialPlateCached(plate, variant = 'restored') {
  const key = buildAerialCacheKey(plate, variant);
  if (!key) return false;
  return hasCacheRecord(key);
}

export async function getAerialImageSrc(plate, variant = 'restored') {
  const cleanVar = variant === 'original' ? 'original' : 'restored';
  const remoteUrl = getAerialVariantRemoteUrl(plate, cleanVar);
  const key = buildAerialCacheKey(plate, cleanVar);

  if (key) {
    const localUrl = await getCachedBlobUrl(key).catch(() => '');
    if (localUrl) {
      return {
        src: localUrl,
        isOffline: true,
        remoteUrl,
        cacheKey: key
      };
    }
  }

  return {
    src: remoteUrl,
    isOffline: false,
    remoteUrl,
    cacheKey: key
  };
}

export async function saveAerialPlateOffline(
  plate,
  { variant = 'restored', includeOriginal = false, onProgress = null } = {}
) {
  if (!isOfflineCacheSupported()) {
    throw new Error('Armazenamento offline (IndexedDB) indisponível neste dispositivo.');
  }
  const target = getAerialPlateById(plate) || plate;
  if (!target) throw new Error('Prancha aérea não encontrada.');

  const variantsToSave = [variant === 'original' ? 'original' : 'restored'];
  if (includeOriginal && hasDistinctOriginalVariant(target) && !variantsToSave.includes('original')) {
    variantsToSave.push('original');
  }

  let totalBytes = 0;
  let primaryLocalUrl = '';

  for (const v of variantsToSave) {
    const url = getAerialVariantRemoteUrl(target, v);
    if (!url) continue;
    const key = buildAerialCacheKey(target, v);
    const existing = await getCachedBlobUrl(key).catch(() => '');

    if (existing) {
      if (!primaryLocalUrl) primaryLocalUrl = existing;
      continue;
    }

    const res = await downloadAndCacheBlob({
      key,
      category: AERIAL_CACHE_CATEGORY,
      title: `Prancha ${target.plate} (${v === 'original' ? 'Original 1925' : 'Restaurada'}) — ${target.titlePt}`,
      url,
      timeoutMs: 45000,
      onProgress,
      meta: {
        plateId: target.id,
        plate: target.plate,
        region: target.region || '',
        variant: v
      }
    });

    totalBytes += Number(res && res.sizeBytes) || 0;
    const blobUrl = await getCachedBlobUrl(key).catch(() => '');
    if (!primaryLocalUrl && blobUrl) primaryLocalUrl = blobUrl;
  }

  if (!primaryLocalUrl) {
    throw new Error('URL da foto aérea indisponível para download (verifique o log do build 2.6.8).');
  }

  return {
    localUrl: primaryLocalUrl,
    sizeBytes: totalBytes
  };
}

export async function removeAerialPlateOffline(plate) {
  const target = getAerialPlateById(plate) || plate;
  if (!target) return false;
  const kRest = buildAerialCacheKey(target, 'restored');
  const kOrig = buildAerialCacheKey(target, 'original');
  const [r1, r2] = await Promise.all([
    kRest ? deleteCacheRecord(kRest) : Promise.resolve(false),
    kOrig ? deleteCacheRecord(kOrig) : Promise.resolve(false)
  ]);
  return Boolean(r1 || r2);
}

/**
 * Baixa em lote todas as fotos aéreas de uma região (ou 'all') para uso 100% offline.
 */
export async function downloadAerialRegionBatch(
  regionId = 'jerusalem',
  { variant = 'restored', onProgress = null, cancelToken = null } = {}
) {
  await ensureAerialPhotosLoaded();
  const candidates = getAllAerialPlates({ region: regionId })
    .filter((p) => Boolean(getAerialVariantRemoteUrl(p, variant)));

  const total = candidates.length;
  let saved = 0;
  let skipped = 0;
  let failed = 0;
  let downloadedBytes = 0;

  for (let i = 0; i < total; i++) {
    if (cancelToken && cancelToken.cancelled) break;
    const plate = candidates[i];

    if (typeof onProgress === 'function') {
      onProgress({
        current: i + 1,
        total,
        saved,
        skipped,
        failed,
        plate
      });
    }

    try {
      const already = await isAerialPlateCached(plate, variant);
      if (already) {
        skipped++;
        continue;
      }
      const res = await saveAerialPlateOffline(plate, { variant, includeOriginal: false });
      saved++;
      downloadedBytes += Number(res && res.sizeBytes) || 0;
    } catch (err) {
      failed++;
    }
  }

  return {
    total,
    saved,
    skipped,
    failed,
    downloadedBytes,
    formattedBytes: formatBytes(downloadedBytes),
    cancelled: Boolean(cancelToken && cancelToken.cancelled)
  };
}

export async function getAerialOfflineStatus() {
  const records = await listCacheRecords(AERIAL_CACHE_CATEGORY).catch(() => []);
  let totalBytes = 0;
  const cachedPlateIds = new Set();
  const cachedByRegion = {};

  for (const rec of records) {
    totalBytes += Number(rec.sizeBytes) || 0;
    const pid = rec.meta && rec.meta.plateId ? String(rec.meta.plateId) : '';
    const reg = rec.meta && rec.meta.region ? String(rec.meta.region) : '';
    if (pid) cachedPlateIds.add(pid);
    if (reg) {
      if (!cachedByRegion[reg]) cachedByRegion[reg] = { files: 0, plates: new Set(), bytes: 0 };
      cachedByRegion[reg].files += 1;
      cachedByRegion[reg].bytes += Number(rec.sizeBytes) || 0;
      if (pid) cachedByRegion[reg].plates.add(pid);
    }
  }

  const regionsSummary = {};
  for (const [regId, info] of Object.entries(cachedByRegion)) {
    regionsSummary[regId] = {
      files: info.files,
      platesCount: info.plates.size,
      bytes: info.bytes,
      formattedBytes: formatBytes(info.bytes)
    };
  }

  return {
    supported: isOfflineCacheSupported(),
    fileCount: records.length,
    cachedPlatesCount: cachedPlateIds.size,
    totalBytes,
    formattedTotal: formatBytes(totalBytes),
    cachedByRegion: regionsSummary
  };
}

export async function clearAerialOfflineCache(regionId = '') {
  const cleanReg = String(regionId || '').trim();
  if (!cleanReg || cleanReg === 'all') {
    return clearOfflineCache(AERIAL_CACHE_CATEGORY);
  }
  const records = await listCacheRecords(AERIAL_CACHE_CATEGORY).catch(() => []);
  for (const rec of records) {
    if (rec.meta && rec.meta.region === cleanReg) {
      await deleteCacheRecord(rec.key);
    }
  }
  return true;
}

if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
  ensureAerialPhotosLoaded().catch(() => {});
}

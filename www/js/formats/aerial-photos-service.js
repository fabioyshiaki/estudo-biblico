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

export function normalizeGridKey(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^(?:region|reg|grid|ref|area)[-_:\s]*/i, '')
    .replace(/[–—−]/g, '-')
    .replace(/\s+/g, '')
    .trim();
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

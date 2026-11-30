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

// ============================================================================
// NORMALIZAÇÃO PRECISA DE MARCAÇÕES / REGIÕES SOBREPOSTAS NA FOTO (SVG / JSON)
// ============================================================================

function toFiniteNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function computePolygonBbox(pointsStr) {
  const nums = String(pointsStr || '').match(/-?\d+(?:\.\d+)?/g);
  if (!nums || nums.length < 4) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = Number(nums[i]);
    const y = Number(nums[i + 1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
  return { x: minX, y: minY, w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) };
}

function computePathBbox(dStr) {
  const tokens = String(dStr || '').match(/[a-zA-Z]|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi);
  if (!tokens || tokens.length < 3) return null;

  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const track = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  let cmd = '';
  let i = 0;
  const nextNum = () => Number(tokens[i++]);

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
      if (cmd === 'Z' || cmd === 'z') {
        cx = startX;
        cy = startY;
      }
      continue;
    }

    if (cmd === 'M' || cmd === 'L' || cmd === 'T') {
      const x = nextNum();
      const y = nextNum();
      cx = x;
      cy = y;
      if (cmd === 'M') {
        startX = x;
        startY = y;
        cmd = 'L';
      }
      track(cx, cy);
    } else if (cmd === 'm' || cmd === 'l' || cmd === 't') {
      const dx = nextNum();
      const dy = nextNum();
      cx += dx;
      cy += dy;
      if (cmd === 'm') {
        startX = cx;
        startY = cy;
        cmd = 'l';
      }
      track(cx, cy);
    } else if (cmd === 'H') {
      cx = nextNum();
      track(cx, cy);
    } else if (cmd === 'h') {
      cx += nextNum();
      track(cx, cy);
    } else if (cmd === 'V') {
      cy = nextNum();
      track(cx, cy);
    } else if (cmd === 'v') {
      cy += nextNum();
      track(cx, cy);
    } else if (cmd === 'C') {
      const x1 = nextNum();
      const y1 = nextNum();
      const x2 = nextNum();
      const y2 = nextNum();
      const x = nextNum();
      const y = nextNum();
      track(x1, y1);
      track(x2, y2);
      cx = x;
      cy = y;
      track(cx, cy);
    } else if (cmd === 'c') {
      const dx1 = nextNum();
      const dy1 = nextNum();
      const dx2 = nextNum();
      const dy2 = nextNum();
      const dx = nextNum();
      const dy = nextNum();
      track(cx + dx1, cy + dy1);
      track(cx + dx2, cy + dy2);
      cx += dx;
      cy += dy;
      track(cx, cy);
    } else if (cmd === 'S' || cmd === 'Q') {
      const x1 = nextNum();
      const y1 = nextNum();
      const x = nextNum();
      const y = nextNum();
      track(x1, y1);
      cx = x;
      cy = y;
      track(cx, cy);
    } else if (cmd === 's' || cmd === 'q') {
      const dx1 = nextNum();
      const dy1 = nextNum();
      const dx = nextNum();
      const dy = nextNum();
      track(cx + dx1, cy + dy1);
      cx += dx;
      cy += dy;
      track(cx, cy);
    } else if (cmd === 'A' || cmd === 'a') {
      i += 5;
      const x = nextNum();
      const y = nextNum();
      cx = cmd === 'A' ? x : cx + x;
      cy = cmd === 'A' ? y : cy + y;
      track(cx, cy);
    } else {
      i++;
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
  return { x: minX, y: minY, w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) };
}

function extractLabelsFromDescriptionRuntime(description) {
  const map = new Map();
  const plain = String(description || '');
  if (!plain) return map;

  const parenRe = /([^.?!;:\n]{4,75}?)\s*\(\s*(?:as far as\s+)?(\d{1,2}(?:\s*[,–-]\s*\d{1,2})*\s*[a-p]{1,2}(?:\s*[–-]\s*\d{0,2}\s*[a-p]{1,2})?)\s*\)/gi;
  let m;
  while ((m = parenRe.exec(plain)) !== null) {
    const rawBefore = String(m[1] || '').trim();
    const rawGrid = String(m[2] || '').trim();
    const key = normalizeGridKey(rawGrid);
    if (!key || map.has(key)) continue;

    const cleaned = rawBefore
      .replace(/^.*?(?:,\s*|\bof\s+|\bthe\s+|\bto\s+|\bnear\s+|\bat\s+|\bin\s+|\bon\s+|\bby\s+|\band\s+|\bis\s+|\bare\s+)/i, '')
      .replace(/^[\s,;:"'–-]+|[\s,;:"'–-]+$/g, '')
      .trim();

    const finalLbl = (cleaned.length >= 3 && cleaned.length <= 46)
      ? cleaned
      : rawBefore.slice(-42).replace(/^[^A-Za-z0-9]+/, '').trim();

    if (finalLbl.length >= 3) {
      map.set(key, finalLbl);
    }
  }
  return map;
}

function getGridSortRank(gridRef, fallbackIdx) {
  const m = /(\d{1,2})/.exec(String(gridRef || ''));
  if (!m) return 10000 + fallbackIdx;
  const num = Number(m[1]);
  const letterM = /[a-p]/i.exec(String(gridRef || ''));
  const lCode = letterM ? letterM[0].toLowerCase().charCodeAt(0) - 96 : 0;
  return num * 100 + lCode;
}

/**
 * Converte as marcações da prancha (SVG ou JSON) em geometrias padronizadas,
 * calcula o viewBox real (incluindo polygon/path), remove formas de fundo que
 * cobrem a tela toda e adiciona rótulos legíveis extraídos do texto de Dalman.
 */
export function normalizePlateRegions(plate, { imageWidth = 0, imageHeight = 0 } = {}) {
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

  const ctxLabels = extractLabelsFromDescriptionRuntime(plate && plate.description);
  const gridLinkTextByKey = new Map();
  for (const gl of Array.isArray(plate && plate.gridLinks) ? plate.gridLinks : []) {
    if (!gl || !gl.key) continue;
    const nk = normalizeGridKey(gl.key);
    if (nk && gl.text && !gridLinkTextByKey.has(nk)) {
      gridLinkTextByKey.set(nk, String(gl.text).trim());
    }
  }

  const parsed = [];
  let maxX = 0;
  let maxY = 0;

  rawRegions.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const id = String(raw.id || raw.gridRef || raw.ref || `r${idx + 1}`).trim();
    const rawGrid = String(raw.gridRef || raw.grid || raw.ref || '').trim();
    const normGrid = normalizeGridKey(rawGrid || id);
    const displayGrid = rawGrid || gridLinkTextByKey.get(normGrid) || (/^r\d+$/i.test(id) ? '' : id);

    let label = String(raw.label || raw.title || raw.name || '').trim();
    if (!label || normalizeGridKey(label) === normGrid) {
      if (normGrid && ctxLabels.has(normGrid)) {
        label = ctxLabels.get(normGrid);
      }
    }

    let shapeObj = null;
    let bbox = null;

    if (raw.tag === 'polygon' && typeof raw.points === 'string' && raw.points.trim()) {
      const pts = raw.points.trim();
      bbox = computePolygonBbox(pts);
      shapeObj = { shape: 'polygon', points: pts };
    } else if (raw.tag === 'path' && typeof raw.d === 'string' && raw.d.trim()) {
      const dStr = raw.d.trim();
      bbox = computePathBbox(dStr);
      shapeObj = { shape: 'path', d: dStr };
    } else if (raw.tag === 'ellipse' && Number.isFinite(Number(raw.cx))) {
      const cx = toFiniteNum(raw.cx);
      const cy = toFiniteNum(raw.cy);
      const rx = Math.max(0.5, toFiniteNum(raw.rx, 4));
      const ry = Math.max(0.5, toFiniteNum(raw.ry, 4));
      bbox = { x: cx - rx, y: cy - ry, w: rx * 2, h: ry * 2 };
      shapeObj = { shape: 'ellipse', cx, cy, rx, ry };
    } else if (raw.tag === 'circle' && Number.isFinite(Number(raw.cx))) {
      const cx = toFiniteNum(raw.cx);
      const cy = toFiniteNum(raw.cy);
      const r = Math.max(0.5, toFiniteNum(raw.r, 4));
      bbox = { x: cx - r, y: cy - r, w: r * 2, h: r * 2 };
      shapeObj = { shape: 'ellipse', cx, cy, rx: r, ry: r };
    } else if (raw.tag === 'rect' || (raw.x !== undefined && (raw.w !== undefined || raw.width !== undefined))) {
      const x = toFiniteNum(raw.x);
      const y = toFiniteNum(raw.y);
      const w = Math.max(0.5, toFiniteNum(raw.w ?? raw.width, 6));
      const h = Math.max(0.5, toFiniteNum(raw.h ?? raw.height, 6));
      bbox = { x, y, w, h };
      shapeObj = { shape: 'rect', x, y, w, h };
    } else if (Array.isArray(raw.bbox) && raw.bbox.length >= 4) {
      const x = toFiniteNum(raw.bbox[0]);
      const y = toFiniteNum(raw.bbox[1]);
      const w = Math.max(0.5, toFiniteNum(raw.bbox[2]));
      const h = Math.max(0.5, toFiniteNum(raw.bbox[3]));
      bbox = { x, y, w, h };
      shapeObj = { shape: 'rect', x, y, w, h };
    } else {
      const polyCoords = Array.isArray(raw.polygon)
        ? raw.polygon
        : (Array.isArray(raw.points) ? raw.points : (Array.isArray(raw.coords) ? raw.coords : null));
      if (polyCoords && polyCoords.length >= 3) {
        const pts = [];
        for (const pt of polyCoords) {
          if (Array.isArray(pt) && pt.length >= 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))) {
            pts.push(`${Number(pt[0])},${Number(pt[1])}`);
          }
        }
        if (pts.length >= 3) {
          const ptsStr = pts.join(' ');
          bbox = computePolygonBbox(ptsStr);
          shapeObj = { shape: 'polygon', points: ptsStr };
        }
      }
    }

    if (!shapeObj || !bbox || bbox.w <= 0 || bbox.h <= 0) return;

    maxX = Math.max(maxX, bbox.x + bbox.w);
    maxY = Math.max(maxY, bbox.y + bbox.h);

    const normKeys = Array.from(new Set([
      normalizeGridKey(id),
      normalizeGridKey(displayGrid),
      normalizeGridKey(rawGrid)
    ].filter(Boolean)));

    parsed.push({
      id,
      gridRef: displayGrid,
      label: label || displayGrid || `Área ${idx + 1}`,
      normKeys,
      bbox,
      cx: bbox.x + bbox.w / 2,
      cy: bbox.y + bbox.h / 2,
      area: bbox.w * bbox.h,
      rawIdx: idx,
      ...shapeObj
    });
  });

  if (!parsed.length) {
    return { viewBox: vb, regions: [] };
  }

  // Corrige ou infere o viewBox real se ele estiver ausente ou incompatível com as coordenadas
  const vbTooSmall = Boolean(vb && (maxX > vb.x + vb.w * 1.12 || maxY > vb.y + vb.h * 1.12));
  if (!vb || vbTooSmall) {
    if (maxX > 0 && maxX <= 1.05 && maxY > 0 && maxY <= 1.05) {
      vb = { x: 0, y: 0, w: 1, h: 1 };
    } else if (maxX > 0 && maxX <= 100.5 && maxY > 0 && maxY <= 100.5) {
      vb = { x: 0, y: 0, w: 100, h: 100 };
    } else if (
      Number(imageWidth) > 100 &&
      Number(imageHeight) > 100 &&
      maxX <= Number(imageWidth) * 1.08 &&
      maxY <= Number(imageHeight) * 1.08
    ) {
      vb = { x: 0, y: 0, w: Number(imageWidth), h: Number(imageHeight) };
    } else {
      vb = {
        x: 0,
        y: 0,
        w: Math.max(100, Math.ceil(maxX * 1.03)),
        h: Math.max(100, Math.ceil(maxY * 1.03))
      };
    }
  }

  const vbArea = Math.max(1, vb.w * vb.h);

  // Remove formas gigantes (máscaras/fundos que cobriam toda a fotografia de amarelo) e duplicatas
  const seenSig = new Set();
  const cleanRegions = [];

  for (const r of parsed) {
    const areaRatio = r.area / vbArea;
    const coversWholeFrame = (r.bbox.w >= vb.w * 0.92 && r.bbox.h >= vb.h * 0.92);
    if (areaRatio >= 0.72 || coversWholeFrame) {
      continue;
    }

    const sig = `${r.normKeys[0] || r.id}|${Math.round(r.cx)}|${Math.round(r.cy)}|${Math.round(r.bbox.w)}|${Math.round(r.bbox.h)}`;
    if (seenSig.has(sig)) continue;
    seenSig.add(sig);

    cleanRegions.push(r);
  }

  // Ordena por referência de grade (ou da esquerda para a direita) e atribui índices 1..N
  cleanRegions.sort((a, b) => {
    const ra = getGridSortRank(a.gridRef, a.rawIdx);
    const rb = getGridSortRank(b.gridRef, b.rawIdx);
    if (ra !== rb) return ra - rb;
    return (a.cx - b.cx) || (a.cy - b.cy);
  });

  const finalized = cleanRegions.map((r, i) => ({
    ...r,
    seq: i + 1,
    shortTag: r.gridRef || `#${i + 1}`
  }));

  return { viewBox: vb, regions: finalized };
}

export function findMatchingPlateRegion(regions, targetKey) {
  if (!Array.isArray(regions) || !regions.length || !targetKey) return null;
  const nk = normalizeGridKey(targetKey);
  if (!nk) return null;

  // 1. Correspondência exata em normKeys / id / gridRef
  const exact = regions.find((r) => (
    (Array.isArray(r.normKeys) && r.normKeys.includes(nk)) ||
    normalizeGridKey(r.id) === nk ||
    normalizeGridKey(r.gridRef) === nk
  ));
  if (exact) return exact;

  // 2. Correspondência por rótulo ou parcial (ex.: "4,5ab" contendo "5a")
  return regions.find((r) => (
    normalizeAscii(r.label) === normalizeAscii(targetKey) ||
    (Array.isArray(r.normKeys) && r.normKeys.some((k) => k.includes(nk) || nk.includes(k)))
  )) || null;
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

  const primaryVariant = variant === 'original' ? 'original' : 'restored';
  const primaryUrl = getAerialVariantRemoteUrl(target, primaryVariant);
  if (!primaryUrl) {
    throw new Error('URL da foto aérea indisponível para download.');
  }

  let totalBytes = 0;
  let primaryLocalUrl = '';

  const saveOneVariant = async (v, url) => {
    const key = buildAerialCacheKey(target, v);
    const existing = await getCachedBlobUrl(key).catch(() => '');
    if (existing) {
      return { localUrl: existing, sizeBytes: 0 };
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
    const blobUrl = await getCachedBlobUrl(key).catch(() => '');
    return {
      localUrl: blobUrl,
      sizeBytes: Number(res && res.sizeBytes) || 0
    };
  };

  // Salva a versão principal (falha aqui propaga erro com motivo claro)
  const primaryRes = await saveOneVariant(primaryVariant, primaryUrl);
  primaryLocalUrl = primaryRes.localUrl;
  totalBytes += primaryRes.sizeBytes;

  // Se solicitado, tenta salvar a cópia original de 1925 como complemento sem invalidar a principal
  if (includeOriginal && primaryVariant !== 'original' && hasDistinctOriginalVariant(target)) {
    const origUrl = getAerialVariantRemoteUrl(target, 'original');
    if (origUrl) {
      try {
        const origRes = await saveOneVariant('original', origUrl);
        totalBytes += origRes.sizeBytes;
      } catch (origErr) {
        appLogger.warn('AERIAL_OFFLINE', `Prancha ${target.plate}: falha ao baixar original 1925`, origErr);
      }
    }
  }

  if (!primaryLocalUrl) {
    throw new Error('A imagem foi baixada, mas não pôde ser aberta a partir do cache local.');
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
  let lastError = '';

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
      lastError = (err && err.message) ? String(err.message) : 'Erro de rede';
      appLogger.warn('AERIAL_BATCH', `Falha ao baixar Prancha ${plate.plate}`, err);
    }
  }

  return {
    total,
    saved,
    skipped,
    failed,
    lastError,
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

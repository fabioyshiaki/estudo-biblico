/**
 * Cliente do banco do Texto Original (lote A25b): status, metadados,
 * caches LRU e consultas somente leitura via ponte nativa, extraídos
 * de macula-service.js com corpos idênticos. Read-only absoluto:
 * nenhuma escrita no banco original.
 * Entrada: SQL e parâmetros. Saída: linhas/status. Erro: status
 * indisponível em pt-BR nas camadas acima, como antes.
 */

import { nativeBridge } from '../bridge/native-bridge.js';

export const MAX_VERSE_CACHE = 160;

export const MAX_CHAPTER_CACHE = 40;

export const STATUS_CACHE_TTL_MS = 15000;

export const RE_MACULA_REF_ID = /^[onON]?(\d{2})(\d{3})(\d{3})(\d{3})(\d?)$/;

export const RE_ZERO_SENTINEL_ID = /^[onON]?0{6,}$/;

export let cachedStatus = null;

export let cachedStatusAt = 0;

export let cachedMeta = null;

export const verseCache = new Map();

export const chapterCache = new Map();

export function lruSet(map, key, value, maxSize) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

export function safeJsonParse(raw, fallback = null) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch (err) {
    return fallback;
  }
}

export function sanitizeBook(book) {
  const b = Number(book) || 0;
  return b >= 1 && b <= 66 ? b : 0;
}

export function sanitizePosInt(val, fallback = 1) {
  const n = Number(val) || 0;
  return n >= 1 ? Math.floor(n) : fallback;
}

export function resolveDefaultEdition(book, requestedEdition = '') {
  const req = String(requestedEdition || '').trim().toUpperCase();
  if (book <= 39) return 'WLC';
  if (req === 'N1904' || req === 'NESTLE1904') return 'N1904';
  return 'SBLGNT';
}

export function isUnspecifiedSentinelRef(rawId) {
  const clean = String(rawId || '').trim();
  if (!clean) return false;
  return RE_ZERO_SENTINEL_ID.test(clean);
}

export function canonicalRefKey(rawId) {
  const clean = String(rawId || '').trim();
  if (!clean) return '';
  if (isUnspecifiedSentinelRef(clean)) return '';
  if (RE_MACULA_REF_ID.test(clean)) {
    return clean.replace(/^[onON]/, '');
  }
  return clean;
}

export function parseMaculaIdCoords(rawId) {
  const clean = String(rawId || '').trim();
  if (isUnspecifiedSentinelRef(clean)) return null;
  const m = RE_MACULA_REF_ID.exec(clean);
  if (!m) return null;
  const book = Number(m[1]);
  const chapter = Number(m[2]);
  const verse = Number(m[3]);
  const wordPos = Number(m[4]);
  if (book < 1 || book > 66 || chapter < 1 || verse < 1) return null;
  return { book, chapter, verse, wordPos };
}

export function expandIdLookupCandidates(rawId) {
  const clean = String(rawId || '').trim();
  if (!clean || isUnspecifiedSentinelRef(clean)) return [];
  const out = new Set([clean]);
  const digits = canonicalRefKey(clean);
  if (digits && digits !== clean) out.add(digits);

  if (RE_MACULA_REF_ID.test(clean)) {
    const coords = parseMaculaIdCoords(clean);
    if (!coords) return [];
    const pref = coords.book <= 39 ? 'o' : 'n';
    out.add(`${pref}${digits}`);
    if (pref === 'o' && digits.length === 11) {
      out.add(`o${digits}1`);
      out.add(`o${digits}2`);
      out.add(`${digits}1`);
    } else if (pref === 'o' && digits.length === 12) {
      out.add(`o${digits.slice(0, 11)}`);
      out.add(digits.slice(0, 11));
    }
  }
  return Array.from(out);
}

export function clearMaculaCache() {
  cachedStatus = null;
  cachedStatusAt = 0;
  cachedMeta = null;
  verseCache.clear();
  chapterCache.clear();
}

export async function getMaculaStatus({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedStatus && (now - cachedStatusAt) < STATUS_CACHE_TTL_MS) {
    return cachedStatus;
  }

  if (typeof nativeBridge.getMaculaDb !== 'function') {
    cachedStatus = {
      supported: false,
      available: false,
      valid: false,
      exists: false,
      path: '',
      expectedPath: '/storage/emulated/0/EstudoBiblico/Bancos/MACULA/macula_bible.db',
      tokensCount: 0,
      conditionalsCount: 0,
      speakersCount: 0,
      treesCount: 0
    };
    cachedStatusAt = now;
    return cachedStatus;
  }

  try {
    const res = await nativeBridge.getMaculaDb();
    const valid = Boolean(res && res.valid && res.path);
    cachedStatus = {
      supported: nativeBridge.isMaculaDbSupported(),
      available: valid,
      valid,
      exists: Boolean(res && res.exists),
      path: valid ? String(res.path) : '',
      savedPath: String((res && res.savedPath) || ''),
      expectedPath: String((res && res.expectedPath) || ''),
      sizeBytes: Number((res && res.sizeBytes) || 0),
      tokensCount: Number((res && res.tokensCount) || 0),
      conditionalsCount: Number((res && res.conditionalsCount) || 0),
      speakersCount: Number((res && res.speakersCount) || 0),
      treesCount: Number((res && res.treesCount) || 0)
    };
    cachedStatusAt = now;
    return cachedStatus;
  } catch (err) {
    cachedStatus = {
      supported: nativeBridge.isMaculaDbSupported(),
      available: false,
      valid: false,
      exists: false,
      path: '',
      error: err && err.message ? err.message : String(err),
      tokensCount: 0,
      conditionalsCount: 0,
      speakersCount: 0,
      treesCount: 0
    };
    cachedStatusAt = now;
    return cachedStatus;
  }
}

export async function isMaculaReady() {
  const st = await getMaculaStatus();
  return Boolean(st && st.available);
}

export async function runQuery(sql, params = []) {
  const st = await getMaculaStatus();
  if (!st || !st.available || !st.path) {
    return [];
  }
  const res = await nativeBridge.queryMaculaDb(st.path, sql, params);
  return Array.isArray(res && res.rows) ? res.rows : [];
}

export async function getMaculaMetadata({ forceRefresh = false } = {}) {
  if (!forceRefresh && cachedMeta) return cachedMeta;
  const rows = await runQuery('SELECT key, value FROM macula_meta', []);
  const map = {};
  for (const r of rows) {
    if (r && r.key) map[String(r.key)] = String(r.value ?? '');
  }
  cachedMeta = map;
  return map;
}

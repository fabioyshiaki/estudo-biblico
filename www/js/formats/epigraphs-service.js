/**
 * Serviço de Epígrafes (Títulos de Perícopes / Seções Bíblicas) — v1.1.
 * - Gerencia múltiplos bancos de dados de epígrafes em português ou traduzidas (`data/epigraphs-pt.json`).
 * - Evita varreduras SQLite lentas em todos os módulos instalados durante a abertura da Bíblia;
 *   o modo automático usa diretamente os bancos leves embutidos em português.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { loadEbAppJson } from './ebapp.js';
import { store } from '../core/store.js';
import {
  CANON_BOOKS,
  getBookName,
  formatReference,
  sortBooksCanonicalOrder
} from '../core/canon.js';
import { openModalShell, closeModal } from '../ui/nav-modal.js';

const NAMED_ENTITIES = {
  nbsp: ' ', middot: '·', mdash: '—', ndash: '–', hellip: '…',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', laquo: '«', raquo: '»',
  aacute: 'á', agrave: 'à', acirc: 'â', atilde: 'ã', auml: 'ä',
  Aacute: 'Á', Agrave: 'À', Acirc: 'Â', Atilde: 'Ã', Auml: 'Ä',
  eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë',
  Eacute: 'É', Egrave: 'È', Ecirc: 'Ê', Euml: 'Ë',
  iacute: 'í', igrave: 'ì', icirc: 'î', iuml: 'ï',
  Iacute: 'Í', Igrave: 'Ì', Icirc: 'Î', Iuml: 'Ï',
  oacute: 'ó', ograve: 'ò', ocirc: 'ô', otilde: 'õ', ouml: 'ö',
  Oacute: 'Ó', Ograve: 'Ò', Ocirc: 'Ô', Otilde: 'Õ', Ouml: 'Ö',
  uacute: 'ú', ugrave: 'ù', ucirc: 'û', uuml: 'ü',
  Uacute: 'Ú', Ugrave: 'Ù', Ucirc: 'Û', Uuml: 'Ü',
  ccedil: 'ç', Ccedil: 'Ç', ntilde: 'ñ', Ntilde: 'Ñ'
};

let builtinCache = null;
let builtinLoadPromise = null;
let installedScanCache = null;
let installedScanPromise = null;
const moduleChapterCache = new Map();
const moduleBookListCache = new Map();

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeSearch(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function decodeEntities(str) {
  return String(str || '')
    .replace(/&#(\d+);/g, (m, dec) => {
      const code = Number(dec);
      if (!Number.isFinite(code) || code < 32 || code > 0x10FFFF) return m;
      try { return String.fromCodePoint(code); } catch (err) { return m; }
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (m, hex) => {
      const code = parseInt(hex, 16);
      if (!Number.isFinite(code) || code < 32 || code > 0x10FFFF) return m;
      try { return String.fromCodePoint(code); } catch (err) { return m; }
    })
    .replace(/&(?:amp;)?([a-zA-Z]+);/g, (m, name) => {
      if (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, name)) {
        return NAMED_ENTITIES[name];
      }
      const low = name.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, low)) {
        return NAMED_ENTITIES[low];
      }
      return m;
    });
}

function getRowField(row, targetLower) {
  if (!row || typeof row !== 'object') return undefined;
  for (const key of Object.keys(row)) {
    if (key.toLowerCase() === targetLower) return row[key];
  }
  return undefined;
}

function extractTsHeadingsFromRaw(rawScripture) {
  const src = String(rawScripture || '');
  if (!/<TS\d?>/i.test(src)) return [];

  const withoutNotes = src.replace(/<RF(?:\s+[^>]*)?>[\s\S]*?<\/?Rf>/gi, '');
  const headings = [];
  const re = /<TS\d?>([\s\S]*?)<\/?Ts\d?>/gi;
  let m;

  while ((m = re.exec(withoutNotes)) !== null) {
    const clean = decodeEntities(
      String(m[1] || '')
        .replace(/<[^>]*>/g, ' ')
    )
      .replace(/^(?:\|\||[|•·\-–—])+\s*/, '')
      .replace(/\s*(?:\|\||[|•·\-–—])+$/, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (clean && /[\p{L}\p{N}]/u.test(clean)) {
      headings.push(clean);
    }
  }

  return headings;
}

function scoreInstalledEpigraphBible(mod) {
  const hay = `${mod.abbr || ''} ${mod.title || ''} ${mod.fileName || ''} ${mod.language || ''}`.toLowerCase();
  let score = 10;
  if (/^pt|portugu|brasil|\bbr\b/.test(hay)) score += 60;
  if (/jerusal[eé]m|\bbj\b/.test(hay)) score += 35;
  if (/nvi|naa|ara|ntlh|cnbb|ave\s*maria|pastoral|nvt/.test(hay)) score += 30;
  if (mod.isFavorite) score += 20;
  if (/interlinear|strong|hebr|greek|grego|lxx|bhs/.test(hay)) score -= 45;
  return score;
}

function normalizeHeadingArray(val) {
  if (Array.isArray(val)) {
    return val.map((x) => String(x || '').trim()).filter(Boolean);
  }
  if (typeof val === 'string' && val.trim()) {
    return [val.trim()];
  }
  return [];
}

function ensureEpigraphsModalStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('epigraphs-browser-styles')) return;

  const st = document.createElement('style');
  st.id = 'epigraphs-browser-styles';
  st.textContent = `
    .epg-stack {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .epg-controls {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    @media (max-width: 480px) {
      .epg-controls {
        grid-template-columns: 1fr;
      }
    }
    .epg-select,
    .epg-input {
      width: 100%;
      min-height: 38px;
      padding: 6px 10px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background-color: var(--bg-surface);
      color: var(--text-main);
      font-family: var(--font-ui);
      font-size: 13.5px;
      font-weight: 500;
      box-sizing: border-box;
    }
    .epg-select option {
      background-color: var(--bg-surface);
      color: var(--text-main);
    }
    .epg-meta-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 12px;
      color: var(--text-muted);
    }
    .epg-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: min(56dvh, 460px);
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
    }
    .epg-row {
      width: 100%;
      padding: 9px 12px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-main);
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-family: var(--font-ui);
    }
    .epg-row:active {
      background: var(--accent-soft);
      border-color: var(--accent);
    }
    .epg-row-main {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .epg-row-title {
      font-size: 14px;
      font-weight: 600;
      color: var(--text-main);
      line-height: 1.35;
    }
    .epg-row-ref {
      font-size: 12px;
      font-weight: 600;
      color: var(--accent);
    }
    .epg-row-arrow {
      font-size: 18px;
      color: var(--text-muted);
      flex-shrink: 0;
    }
    .epg-badge {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--accent-soft);
      color: var(--accent);
      font-size: 11px;
      font-weight: 600;
    }
  `;
  document.head.appendChild(st);
}

export function clearEpigraphsCache() {
  installedScanCache = null;
  installedScanPromise = null;
  moduleChapterCache.clear();
  moduleBookListCache.clear();
}

export async function ensureBuiltinEpigraphsLoaded() {
  if (builtinCache !== null) return builtinCache;
  if (builtinLoadPromise) return builtinLoadPromise;

  builtinLoadPromise = (async () => {
    try {
      const json = await loadEbAppJson('epigrafes', 'dados');
      const sources = Array.isArray(json && json.sources)
        ? json.sources.filter((s) => s && s.id && s.entries && typeof s.entries === 'object')
        : [];
      // Banco de períopes traduzidas (PericopesPT.ebapp): entra como fonte
      // de títulos de seção do leitor, sem duplicar as Clássicas PT.
      try {
        const peri = await loadEbAppJson('pericopes-pt', 'dados');
        const entries = {};
        Object.entries((peri && peri.livros) || {}).forEach(([bookId, fontes]) => {
          ((fontes && fontes.bsb) || []).forEach((row) => {
            entries[bookId] = entries[bookId] || {};
            entries[bookId][row[0]] = entries[bookId][row[0]] || {};
            entries[bookId][row[0]][row[1]] = [row[4]];
          });
        });
        if (Object.keys(entries).length) {
          sources.push({
            id: 'pericopes_bsb_pt',
            label: 'Perícopes BSB traduzidas (PT-BR • 66 livros)',
            shortLabel: 'Perícopes BSB PT',
            translated: true,
            count: 3086,
            entries
          });
        }
      } catch (err) { /* sem o módulo, segue só com as epígrafes */ }
      builtinCache = {
        version: Number(json && json.version) || 1,
        generatedAt: (json && json.generatedAt) || '',
        sources
      };
      return builtinCache;
    } catch (err) {
      builtinCache = { sources: [] };
      return builtinCache;
    } finally {
      builtinLoadPromise = null;
    }
  })();

  return builtinLoadPromise;
}

const EPIGRAPH_SCAN_CACHE_KEY = 'estudo_biblico_epigraph_bibles_cache_v1';

function buildInstalledBiblesSignature(bibles) {
  return `${bibles.length}|${bibles.map((b) => String(b.path || '')).sort().join('\n')}`;
}

function readPersistedEpigraphScan(bibles) {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(EPIGRAPH_SCAN_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.hits)) return null;
    if (parsed.sig !== buildInstalledBiblesSignature(bibles)) return null;
    return parsed.hits;
  } catch (err) {
    return null;
  }
}

function writePersistedEpigraphScan(bibles, hits) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(EPIGRAPH_SCAN_CACHE_KEY, JSON.stringify({
      sig: buildInstalledBiblesSignature(bibles),
      savedAt: Date.now(),
      hits
    }));
  } catch (err) {
    // Ignora limite de quota
  }
}

function formatEpigraphModuleLabel(mod) {
  const abbr = String((mod && mod.abbr) || '').trim();
  const rawTitle = String((mod && mod.title) || '').replace(/\s+/g, ' ').trim();
  const base = abbr || rawTitle || 'Bíblia';
  if (!rawTitle || rawTitle.toLowerCase() === base.toLowerCase()) {
    return `Bíblia: ${base.length > 56 ? `${base.slice(0, 53)}…` : base}`;
  }
  const shortTitle = rawTitle.length > 44 ? `${rawTitle.slice(0, 41)}…` : rawTitle;
  return `Bíblia: ${base} — ${shortTitle}`;
}

export async function scanInstalledEpigraphBibles({ forceRefresh = false } = {}) {
  const bibles = store.getBibles().filter((m) => m && m.formatId === 'mysword_bbl' && m.path);
  if (!forceRefresh && installedScanCache) return installedScanCache;

  if (!forceRefresh) {
    const persisted = readPersistedEpigraphScan(bibles);
    if (persisted) {
      installedScanCache = persisted;
      return persisted;
    }
  }

  if (installedScanPromise) return installedScanPromise;

  installedScanPromise = (async () => {
    const hits = [];
    const concurrency = 6;
    let cursor = 0;

    async function worker() {
      while (cursor < bibles.length) {
        const mod = bibles[cursor++];
        try {
          const res = await nativeBridge.queryModule(
            mod.path,
            "SELECT 1 AS hasTs FROM Bible WHERE Scripture LIKE '%<TS%' OR Scripture LIKE '%<ts%' LIMIT 1"
          );
          const rows = Array.isArray(res && res.rows) ? res.rows : [];
          if (rows.length > 0) {
            hits.push({
              path: mod.path,
              abbr: mod.abbr || mod.title || mod.fileName || 'Bíblia',
              title: mod.title || mod.abbr || mod.fileName || 'Bíblia',
              language: mod.language || '',
              score: scoreInstalledEpigraphBible(mod)
            });
          }
        } catch (err) {
          // Ignora módulos inacessíveis
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, bibles.length) }, () => worker()));
    hits.sort((a, b) => b.score - a.score);
    installedScanCache = hits;
    writePersistedEpigraphScan(bibles, hits);
    installedScanPromise = null;
    return hits;
  })();

  return installedScanPromise;
}

function buildEpigraphOptionsPayload(builtin, installed = []) {
  const builtinSources = Array.isArray(builtin && builtin.sources) ? builtin.sources : [];
  const defaultHint = builtinSources[0]
    ? builtinSources[0].shortLabel || builtinSources[0].label
    : (installed[0] ? installed[0].abbr : 'Padrão');

  const options = [
    {
      id: 'auto',
      kind: 'auto',
      label: `Automático (${defaultHint})`,
      shortLabel: defaultHint,
      translated: false
    }
  ];

  for (const src of builtinSources) {
    const tag = src.translated ? 'Traduzida PT-BR' : 'PT-BR';
    options.push({
      id: `builtin:${src.id}`,
      kind: 'builtin',
      rawId: src.id,
      label: `${src.label || src.id}${src.count ? ` (${src.count})` : ''}`,
      shortLabel: src.shortLabel || src.label || src.id,
      translated: Boolean(src.translated),
      tag
    });
  }

  for (const mod of installed) {
    options.push({
      id: `module:${mod.path}`,
      kind: 'module',
      path: mod.path,
      label: formatEpigraphModuleLabel(mod),
      shortLabel: mod.abbr,
      translated: false,
      tag: 'Módulo instalado'
    });
  }

  return {
    options,
    builtinSources,
    installed
  };
}

export async function getEpigraphSourceOptions({ fast = false } = {}) {
  const builtin = await ensureBuiltinEpigraphsLoaded().catch(() => ({ sources: [] }));

  if (fast) {
    const bibles = store.getBibles().filter((m) => m && m.formatId === 'mysword_bbl' && m.path);
    const cachedInstalled = installedScanCache || readPersistedEpigraphScan(bibles) || [];
    if (cachedInstalled.length && !installedScanCache) {
      installedScanCache = cachedInstalled;
    }
    return buildEpigraphOptionsPayload(builtin, cachedInstalled);
  }

  const installed = await scanInstalledEpigraphBibles().catch(() => []);
  return buildEpigraphOptionsPayload(builtin, installed);
}

function getBuiltinChapterMap(sourceObj, bookId, chapter) {
  const map = new Map();
  if (!sourceObj || !sourceObj.entries) return map;
  const bObj = sourceObj.entries[String(bookId)];
  const cObj = bObj && bObj[String(chapter)];
  if (!cObj || typeof cObj !== 'object') return map;

  for (const [vKey, rawVal] of Object.entries(cObj)) {
    const vNum = Number(vKey);
    if (!Number.isFinite(vNum) || vNum <= 0) continue;
    const arr = normalizeHeadingArray(rawVal);
    if (arr.length) map.set(vNum, arr);
  }
  return map;
}

async function getModuleChapterMap(modulePath, bookId, chapter) {
  const cacheKey = `${modulePath}::${bookId}::${chapter}`;
  if (moduleChapterCache.has(cacheKey)) {
    return moduleChapterCache.get(cacheKey);
  }

  const map = new Map();
  try {
    const res = await nativeBridge.queryModule(
      modulePath,
      "SELECT Verse, Scripture FROM Bible WHERE Book = ? AND Chapter = ? AND (Scripture LIKE '%<TS%' OR Scripture LIKE '%<ts%') ORDER BY Verse ASC",
      [Number(bookId), Number(chapter)]
    );
    const rows = Array.isArray(res && res.rows) ? res.rows : [];
    for (const r of rows) {
      const vNum = Number(getRowField(r, 'verse')) || 0;
      if (vNum <= 0) continue;
      const hs = extractTsHeadingsFromRaw(getRowField(r, 'scripture'));
      if (hs.length) map.set(vNum, hs);
    }
  } catch (err) {
    // Retorna mapa vazio
  }

  if (moduleChapterCache.size > 240) {
    moduleChapterCache.clear();
  }
  moduleChapterCache.set(cacheKey, map);
  return map;
}

async function resolveEpigraphMapForChapter(bookId, chapter, { sourceId = '' } = {}) {
  const prefs = store.getPrefs();
  const chosenId = String(sourceId || prefs.epigraphSource || 'auto').trim();

  // Fonte específica de uma Bíblia instalada (somente quando escolhida explicitamente)
  if (chosenId.startsWith('module:')) {
    const modPath = chosenId.slice('module:'.length);
    if (modPath) {
      const map = await getModuleChapterMap(modPath, bookId, chapter);
      if (map.size > 0) {
        const modMeta = store.getBibles().find((m) => m.path === modPath);
        return { map, sourceLabel: (modMeta && (modMeta.abbr || modMeta.title)) || 'Epígrafes' };
      }
    }
    return { map: new Map(), sourceLabel: '' };
  }

  const builtin = await ensureBuiltinEpigraphsLoaded().catch(() => ({ sources: [] }));
  const builtinSources = Array.isArray(builtin && builtin.sources) ? builtin.sources : [];

  if (chosenId.startsWith('builtin:')) {
    const rawId = chosenId.slice('builtin:'.length);
    const src = builtinSources.find((s) => s.id === rawId);
    if (src) {
      const map = getBuiltinChapterMap(src, bookId, chapter);
      if (map.size > 0) {
        return { map, sourceLabel: src.shortLabel || src.label || rawId };
      }
    }
  }

  // Modo automático: usa apenas os bancos embutidos em memória (sem varrer todas as Bíblias SQLite)
  for (const src of builtinSources) {
    const map = getBuiltinChapterMap(src, bookId, chapter);
    if (map.size > 0) {
      return { map, sourceLabel: src.shortLabel || src.label || src.id };
    }
  }

  return { map: new Map(), sourceLabel: '' };
}

export async function enrichChapterWithEpigraphs(activeBible, bookId, chapter, verses) {
  const list = Array.isArray(verses) ? verses : [];
  if (!list.length) return list;

  const prefs = store.getPrefs();
  if (prefs.fillMissingEpigraphs === false) return list;

  const alreadyHasHeadings = list.some((v) => Array.isArray(v && v.headings) && v.headings.length > 0);
  if (alreadyHasHeadings) return list;

  const { map, sourceLabel } = await resolveEpigraphMapForChapter(bookId, chapter, {
    activeBiblePath: activeBible ? activeBible.path : ''
  });

  if (!map || map.size === 0) return list;

  for (const v of list) {
    const extra = map.get(Number(v.verse));
    if (extra && extra.length) {
      v.headings = extra.slice();
      v.isSupplementalEpigraph = true;
      v.epigraphSourceLabel = sourceLabel;
    }
  }

  return list;
}

function listBuiltinEpigraphEntries(sourceObj, { bookFilter = 0, query = '', limit = 300 } = {}) {
  const out = [];
  if (!sourceObj || !sourceObj.entries) return out;
  const qNorm = normalizeSearch(query);
  const terms = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];

  const rawBookIds = Object.keys(sourceObj.entries)
    .map((k) => Number(k))
    .filter((n) => Number.isFinite(n) && n > 0);
  const orderedBooks = sortBooksCanonicalOrder(rawBookIds, { integrateDeuterocanon: true });

  for (const bId of orderedBooks) {
    if (bookFilter > 0 && bId !== bookFilter) continue;
    const bName = getBookName(bId);
    const bObj = sourceObj.entries[String(bId)];
    if (!bObj || typeof bObj !== 'object') continue;

    const chNums = Object.keys(bObj)
      .map((k) => Number(k))
      .filter((n) => Number.isFinite(n) && n > 0)
      .sort((a, b) => a - b);

    for (const ch of chNums) {
      const cObj = bObj[String(ch)];
      if (!cObj || typeof cObj !== 'object') continue;

      const vNums = Object.keys(cObj)
        .map((k) => Number(k))
        .filter((n) => Number.isFinite(n) && n > 0)
        .sort((a, b) => a - b);

      for (const v of vNums) {
        const arr = normalizeHeadingArray(cObj[String(v)]);
        for (const title of arr) {
          if (terms.length) {
            const hay = normalizeSearch(`${title} ${bName} ${ch}:${v}`);
            if (!terms.every((t) => hay.includes(t))) continue;
          }
          out.push({
            book: bId,
            chapter: ch,
            verse: v,
            title,
            refLabel: formatReference(bId, ch, v)
          });
          if (out.length >= limit) return out;
        }
      }
    }
  }

  return out;
}

async function listModuleEpigraphEntries(modulePath, { bookFilter = 0, query = '', limit = 300 } = {}) {
  if (!modulePath) return [];
  const qNorm = normalizeSearch(query);
  const terms = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];

  const cacheKey = `${modulePath}::book=${bookFilter}`;
  let baseRows = moduleBookListCache.get(cacheKey) || null;

  if (!baseRows) {
    try {
      const sql = bookFilter > 0
        ? "SELECT Book, Chapter, Verse, Scripture FROM Bible WHERE Book = ? AND (Scripture LIKE '%<TS%' OR Scripture LIKE '%<ts%') ORDER BY Chapter ASC, Verse ASC"
        : "SELECT Book, Chapter, Verse, Scripture FROM Bible WHERE (Scripture LIKE '%<TS%' OR Scripture LIKE '%<ts%') ORDER BY Book ASC, Chapter ASC, Verse ASC LIMIT 2500";
      const params = bookFilter > 0 ? [Number(bookFilter)] : [];
      const res = await nativeBridge.queryModule(modulePath, sql, params);
      const rows = Array.isArray(res && res.rows) ? res.rows : [];
      const extracted = [];

      for (const r of rows) {
        const bId = Number(getRowField(r, 'book')) || 0;
        const ch = Number(getRowField(r, 'chapter')) || 0;
        const v = Number(getRowField(r, 'verse')) || 0;
        if (bId <= 0 || ch <= 0 || v <= 0) continue;
        const hs = extractTsHeadingsFromRaw(getRowField(r, 'scripture'));
        for (const title of hs) {
          extracted.push({
            book: bId,
            chapter: ch,
            verse: v,
            title,
            refLabel: formatReference(bId, ch, v)
          });
        }
      }

      if (moduleBookListCache.size > 40) moduleBookListCache.clear();
      moduleBookListCache.set(cacheKey, extracted);
      baseRows = extracted;
    } catch (err) {
      baseRows = [];
    }
  }

  if (!terms.length) return baseRows.slice(0, limit);

  const filtered = [];
  for (const item of baseRows) {
    const hay = normalizeSearch(`${item.title} ${item.refLabel}`);
    if (terms.every((t) => hay.includes(t))) {
      filtered.push(item);
      if (filtered.length >= limit) break;
    }
  }
  return filtered;
}

export async function openEpigraphsBrowserModal({
  book = 0,
  onNavigate = null
} = {}) {
  ensureEpigraphsModalStyles();

  const modal = openModalShell({ title: 'Lista de Epígrafes' });
  if (!modal || !modal.body) return;

  modal.body.innerHTML = '<div class="picker-empty">Carregando bancos de epígrafes...</div>';

  // Abertura instantânea: carrega primeiro o banco integrado + cache de Bíblias sem travar a tela
  let info = await getEpigraphSourceOptions({ fast: true }).catch(() => ({
    options: [],
    builtinSources: [],
    installed: []
  }));
  if (!modal.body.isConnected) return;

  const prefs = store.getPrefs();
  const st = store.getState();
  const initialBook = Number(book) || Number(st.book) || 0;

  let concreteOptions = info.options.filter((o) => o.id !== 'auto');
  // Se o usuário já tinha uma Bíblia específica salva como fonte e ela ainda não está no cache rápido, inclui imediatamente
  if (prefs.epigraphSource && prefs.epigraphSource.startsWith('module:') && !concreteOptions.some((o) => o.id === prefs.epigraphSource)) {
    const savedPath = prefs.epigraphSource.slice('module:'.length);
    const savedMod = store.getBibles().find((m) => m && m.path === savedPath);
    if (savedMod) {
      concreteOptions.push({
        id: prefs.epigraphSource,
        kind: 'module',
        path: savedMod.path,
        label: formatEpigraphModuleLabel(savedMod),
        shortLabel: savedMod.abbr || savedMod.title || 'Bíblia',
        translated: false,
        tag: 'Módulo instalado'
      });
    }
  }

  if (!concreteOptions.length) {
    info = await getEpigraphSourceOptions({ fast: false }).catch(() => info);
    if (!modal.body.isConnected) return;
    concreteOptions = info.options.filter((o) => o.id !== 'auto');
  }

  if (!concreteOptions.length) {
    modal.body.innerHTML = `
      <div class="empty-state">
        <h2>Nenhum banco de epígrafes disponível</h2>
        <p>Adicione uma Bíblia com títulos de seção (&lt;TS&gt;) ou compile o APK com o banco integrado de epígrafes em português.</p>
      </div>
    `;
    return;
  }

  let selectedSourceId =
    concreteOptions.some((o) => o.id === prefs.epigraphSource)
      ? prefs.epigraphSource
      : concreteOptions[0].id;
  let bookFilter = initialBook;
  let searchQuery = '';
  let renderSeq = 0;

  const orderedCanonBooks = sortBooksCanonicalOrder(
    CANON_BOOKS.filter((b) => b.id <= 73).map((b) => b.id),
    { integrateDeuterocanon: true }
  );

  modal.body.innerHTML = `
    <div class="epg-stack">
      <div class="epg-controls">
        <select id="epg-src-sel" class="epg-select" aria-label="Fonte de epígrafes">
          ${concreteOptions.map((o) => `
            <option value="${escapeHtml(o.id)}" ${o.id === selectedSourceId ? 'selected' : ''}>
              ${escapeHtml(o.label)}
            </option>
          `).join('')}
        </select>

        <select id="epg-book-sel" class="epg-select" aria-label="Filtrar por livro">
          <option value="0" ${bookFilter === 0 ? 'selected' : ''}>Todos os livros</option>
          ${orderedCanonBooks.map((id) => `
            <option value="${id}" ${bookFilter === id ? 'selected' : ''}>
              ${escapeHtml(getBookName(id))}
            </option>
          `).join('')}
        </select>
      </div>

      <input
        type="search"
        id="epg-search-inp"
        class="epg-input"
        placeholder="Buscar epígrafe (ex.: Criação, Parábola, Sermão, Salmo)..."
        autocomplete="off"
      />

      <div class="epg-meta-bar">
        <span id="epg-meta-txt">Carregando...</span>
        <button type="button" class="secondary-btn" id="epg-set-default" style="min-height:30px;padding:0 10px;font-size:12px;">
          Usar como padrão
        </button>
      </div>

      <div class="epg-list" id="epg-list"></div>
    </div>
  `;

  const srcSel = modal.body.querySelector('#epg-src-sel');
  const bookSel = modal.body.querySelector('#epg-book-sel');
  const searchInp = modal.body.querySelector('#epg-search-inp');
  const metaTxt = modal.body.querySelector('#epg-meta-txt');
  const setDefBtn = modal.body.querySelector('#epg-set-default');
  const listEl = modal.body.querySelector('#epg-list');

  // Hidrata em segundo plano as Bíblias instaladas com epígrafes (se ainda não estavam no cache)
  if (!info.installed || !info.installed.length) {
    getEpigraphSourceOptions({ fast: false })
      .then((fullInfo) => {
        if (!modal.body.isConnected || !srcSel) return;
        const fullConcrete = (fullInfo && Array.isArray(fullInfo.options))
          ? fullInfo.options.filter((o) => o.id !== 'auto')
          : [];
        if (fullConcrete.length <= concreteOptions.length) return;
        info = fullInfo;
        concreteOptions = fullConcrete;
        srcSel.innerHTML = concreteOptions.map((o) => `
          <option value="${escapeHtml(o.id)}" ${o.id === selectedSourceId ? 'selected' : ''}>
            ${escapeHtml(o.label)}
          </option>
        `).join('');
        srcSel.value = selectedSourceId;
      })
      .catch(() => {});
  }

  function syncDefaultBtn() {
    if (!setDefBtn) return;
    const isCurDefault = store.getPrefs().epigraphSource === selectedSourceId;
    setDefBtn.textContent = isCurDefault ? 'Fonte padrão ativa ✓' : 'Usar como padrão';
    setDefBtn.disabled = isCurDefault;
  }

  async function renderList() {
    const seq = ++renderSeq;
    syncDefaultBtn();
    if (listEl) listEl.innerHTML = '<div class="picker-empty">Carregando epígrafes...</div>';

    const opt = concreteOptions.find((o) => o.id === selectedSourceId) || concreteOptions[0];
    let entries = [];

    if (opt.kind === 'builtin') {
      const srcObj = info.builtinSources.find((s) => s.id === opt.rawId);
      entries = listBuiltinEpigraphEntries(srcObj, {
        bookFilter,
        query: searchQuery,
        limit: 350
      });
    } else if (opt.kind === 'module') {
      entries = await listModuleEpigraphEntries(opt.path, {
        bookFilter,
        query: searchQuery,
        limit: 350
      });
    }

    if (seq !== renderSeq || !modal.body.isConnected) return;

    if (metaTxt) {
      const scopeLabel = bookFilter > 0 ? getBookName(bookFilter) : 'toda a Bíblia';
      metaTxt.textContent = `${entries.length} ${Number(entries.length)===1?'epígrafe':'epígrafes'} em ${scopeLabel}${opt.tag ? ` • ${opt.tag}` : ''}`;
    }

    if (!listEl) return;
    if (!entries.length) {
      listEl.innerHTML = '<div class="picker-empty">Nenhuma epígrafe encontrada para este filtro.</div>';
      return;
    }

    listEl.innerHTML = entries.map((item, idx) => `
      <button type="button" class="epg-row" data-epg-idx="${idx}">
        <span class="epg-row-main">
          <span class="epg-row-title">${escapeHtml(item.title)}</span>
          <span class="epg-row-ref">${escapeHtml(item.refLabel)}</span>
        </span>
        <span class="epg-row-arrow">&rsaquo;</span>
      </button>
    `).join('');

    listEl.onclick = (ev) => {
      const row = ev.target.closest('[data-epg-idx]');
      if (!row) return;
      const chosen = entries[Number(row.getAttribute('data-epg-idx'))];
      if (!chosen) return;
      closeModal();
      if (typeof onNavigate === 'function') {
        onNavigate({ book: chosen.book, chapter: chosen.chapter, verse: chosen.verse });
      } else {
        store.setLocation(chosen.book, chosen.chapter, chosen.verse);
      }
    };
  }

  srcSel?.addEventListener('change', () => {
    selectedSourceId = srcSel.value || concreteOptions[0].id;
    renderList();
  });

  bookSel?.addEventListener('change', () => {
    bookFilter = Number(bookSel.value) || 0;
    renderList();
  });

  searchInp?.addEventListener('input', () => {
    searchQuery = searchInp.value || '';
    renderList();
  });

  setDefBtn?.addEventListener('click', () => {
    store.updatePrefs({
      fillMissingEpigraphs: true,
      epigraphSource: selectedSourceId
    });
    syncDefaultBtn();
  });

  renderList();
}

// FIM epigraphs-service.js

import { getBookName, formatReference } from '../core/canon.js';
import { getBookGroupById, getBookShortAbbr } from './analytics-service.js';

const MAX_RESULT_CACHE = 16;
const resultCache = new Map();
const rawBookCache = new Map();

export function clearXrefAnalyticsCache() {
  resultCache.clear();
}

async function loadRawXrefBook(bookId) {
  const b = Number(bookId) || 0;
  if (b < 1 || b > 66) return null;
  if (rawBookCache.has(b)) return rawBookCache.get(b);

  const urls = [`./data/xrefs/${b}.json`, `data/xrefs/${b}.json`];
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const json = await res.json();
      rawBookCache.set(b, json);
      return json;
    } catch (err) {
      // tenta próximo caminho
    }
  }
  rawBookCache.set(b, null);
  return null;
}

function normalizeTargetEntry(entry) {
  if (!entry) return null;
  if (Array.isArray(entry)) {
    const tb = Number(entry[0]) || 0;
    const tc = Number(entry[1]) || 0;
    const tv = Number(entry[2]) || 1;
    const w = Number(entry[3]) || 1;
    return tb >= 1 && tb <= 66 && tc >= 1 ? { book: tb, chapter: tc, verse: tv, weight: w } : null;
  }
  if (typeof entry === 'object') {
    const tb = Number(entry.book ?? entry.b ?? entry.toBook) || 0;
    const tc = Number(entry.chapter ?? entry.c ?? entry.toChapter) || 0;
    const tv = Number(entry.verse ?? entry.v ?? entry.toVerse) || 1;
    const w = Number(entry.votes ?? entry.weight ?? entry.w ?? entry.score) || 1;
    return tb >= 1 && tb <= 66 && tc >= 1 ? { book: tb, chapter: tc, verse: tv, weight: w } : null;
  }
  return null;
}

function iterateBookXrefs(bookId, rawJson, callback) {
  if (!rawJson || typeof rawJson !== 'object') return;

  // Formato 1: { "1:1": [ [43,1,1,50], ... ] } ou { "1:1": [ {b,c,v,w}, ... ] }
  // Formato 2: { "1": { "1": [ ... ] } }
  for (const [k1, val1] of Object.entries(rawJson)) {
    if (k1.includes(':')) {
      const [cStr, vStr] = k1.split(':');
      const ch = Number(cStr) || 0;
      const v = Number(vStr) || 0;
      if (ch < 1 || v < 1 || !Array.isArray(val1)) continue;
      for (const item of val1) {
        const t = normalizeTargetEntry(item);
        if (t) callback(bookId, ch, v, t.book, t.chapter, t.verse, t.weight);
      }
    } else if (val1 && typeof val1 === 'object' && !Array.isArray(val1)) {
      const ch = Number(k1) || 0;
      if (ch < 1) continue;
      for (const [vKey, list] of Object.entries(val1)) {
        const v = Number(vKey) || 0;
        if (v < 1 || !Array.isArray(list)) continue;
        for (const item of list) {
          const t = normalizeTargetEntry(item);
          if (t) callback(bookId, ch, v, t.book, t.chapter, t.verse, t.weight);
        }
      }
    }
  }
}

function resolveScopeSpec(scope, fallbackLabel = 'Toda a Bíblia (66 livros)') {
  const s = scope && typeof scope === 'object' ? scope : { type: 'all' };
  const type = s.type || 'all';

  if (type === 'verse') {
    const b = Math.max(1, Math.min(66, Number(s.book) || 1));
    const c = Math.max(1, Number(s.chapter) || 1);
    const v = Math.max(1, Number(s.verse) || 1);
    return {
      type: 'verse',
      books: [b],
      bookSet: new Set([b]),
      chapter: c,
      verse: v,
      label: formatReference(b, c, v),
      sig: `v:${b}:${c}:${v}`
    };
  }
  if (type === 'chapter') {
    const b = Math.max(1, Math.min(66, Number(s.book) || 1));
    const c = Math.max(1, Number(s.chapter) || 1);
    return {
      type: 'chapter',
      books: [b],
      bookSet: new Set([b]),
      chapter: c,
      verse: 0,
      label: `${getBookName(b)} ${c}`,
      sig: `c:${b}:${c}`
    };
  }
  if (type === 'book') {
    const b = Math.max(1, Math.min(66, Number(s.book) || 1));
    return {
      type: 'book',
      books: [b],
      bookSet: new Set([b]),
      chapter: 0,
      verse: 0,
      label: getBookName(b),
      sig: `b:${b}`
    };
  }
  if (type === 'group') {
    const grp = getBookGroupById(s.groupId || 'gospels');
    return {
      type: 'group',
      books: grp.books.slice(),
      bookSet: new Set(grp.books),
      chapter: 0,
      verse: 0,
      label: grp.label,
      sig: `g:${grp.id}`
    };
  }

  const allBooks = Array.from({ length: 66 }, (_, i) => i + 1);
  return {
    type: 'all',
    books: allBooks,
    bookSet: new Set(allBooks),
    chapter: 0,
    verse: 0,
    label: fallbackLabel,
    sig: 'all'
  };
}

function matchesTargetSpec(spec, toBook, toChapter) {
  if (!spec.bookSet.has(toBook)) return false;
  if (spec.chapter > 0 && toChapter !== spec.chapter) return false;
  return true;
}

/**
 * Constrói dados de referências cruzadas com suporte a escopo bilateral (Origem × Destino)
 * e compatibilidade retroativa com focusBook / focusChapter / filterMode.
 */
export async function buildCrossRefArcsData({
  sourceScope = null,
  targetScope = null,
  focusBook = 0,
  focusChapter = 0,
  filterMode = 'all',
  maxArcs = 300,
  topListLimit = 45,
  onProgress = null,
  signal = null
} = {}) {
  // Resolve escopo de Origem (compatível com chamadas antigas)
  let resolvedSource;
  if (sourceScope) {
    resolvedSource = resolveScopeSpec(sourceScope);
  } else if (focusBook > 0 && focusChapter > 0) {
    resolvedSource = resolveScopeSpec({ type: 'chapter', book: focusBook, chapter: focusChapter });
  } else if (focusBook > 0) {
    resolvedSource = resolveScopeSpec({ type: 'book', book: focusBook });
  } else {
    resolvedSource = resolveScopeSpec({ type: 'all' });
  }

  // Resolve escopo de Destino
  const resolvedTarget = targetScope
    ? resolveScopeSpec(targetScope)
    : resolveScopeSpec({ type: 'all' });

  const safeMaxArcs = Math.max(50, Math.min(800, Number(maxArcs) || 300));
  const cacheKey = `${resolvedSource.sig}|${resolvedTarget.sig}|${filterMode}|${safeMaxArcs}`;

  if (resultCache.has(cacheKey)) {
    const hit = resultCache.get(cacheKey);
    resultCache.delete(cacheKey);
    resultCache.set(cacheKey, hit);
    return hit;
  }

  const booksToLoad = resolvedSource.books;
  const totalToLoad = booksToLoad.length;

  let totalLinks = 0;
  let crossTestamentLinks = 0;
  let otLinks = 0;
  let ntLinks = 0;

  const connectedBooks = new Set();
  const bookPairMap = new Map();
  const topCandidates = [];
  const seenPairs = new Set();

  const BATCH = 6;
  for (let i = 0; i < totalToLoad; i += BATCH) {
    if (signal && signal.aborted) throw new Error('Análise cancelada.');

    const batch = booksToLoad.slice(i, i + BATCH);
    const loaded = await Promise.all(
      batch.map((b) => loadRawXrefBook(b).then((json) => ({ book: b, json })))
    );

    if (signal && signal.aborted) throw new Error('Análise cancelada.');

    for (const { book, json } of loaded) {
      if (!json) continue;

      iterateBookXrefs(book, json, (fb, fc, fv, tb, tc, tv, weight) => {
        // Filtro fino de Origem (capítulo / versículo)
        if (resolvedSource.chapter > 0 && fc !== resolvedSource.chapter) return;
        if (resolvedSource.verse > 0 && fv !== resolvedSource.verse) return;

        // Filtro de Destino
        if (!matchesTargetSpec(resolvedTarget, tb, tc)) return;

        const fromIsOT = fb <= 39;
        const toIsOT = tb <= 39;
        const isCross = fromIsOT !== toIsOT;

        if (filterMode === 'cross' && !isCross) return;
        if (filterMode === 'ot' && (!fromIsOT || !toIsOT)) return;
        if (filterMode === 'nt' && (fromIsOT || toIsOT)) return;

        // Evita duplicar A->B e B->A quando Origem e Destino são ambos "Toda a Bíblia"
        if (resolvedSource.type === 'all' && resolvedTarget.type === 'all') {
          const k1 = `${fb}:${fc}:${fv}`;
          const k2 = `${tb}:${tc}:${tv}`;
          const canonKey = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
          if (seenPairs.has(canonKey)) return;
          seenPairs.add(canonKey);
        }

        totalLinks++;
        if (isCross) crossTestamentLinks++;
        else if (fromIsOT) otLinks++;
        else ntLinks++;

        connectedBooks.add(fb);
        connectedBooks.add(tb);

        const pairKey = `${fb}->${tb}`;
        let pairRec = bookPairMap.get(pairKey);
        if (!pairRec) {
          pairRec = { fromBook: fb, toBook: tb, count: 0, maxWeight: 0 };
          bookPairMap.set(pairKey, pairRec);
        }
        pairRec.count += 1;
        if (weight > pairRec.maxWeight) pairRec.maxWeight = weight;

        // Mantém pool enxuto de candidatos para ordenar sem explodir memória
        if (topCandidates.length < safeMaxArcs * 4) {
          topCandidates.push({
            fromBook: fb,
            fromChapter: fc,
            fromVerse: fv,
            toBook: tb,
            toChapter: tc,
            toVerse: tv,
            weight,
            isCrossTestament: isCross
          });
        } else if (weight > topCandidates[topCandidates.length - 1].weight) {
          topCandidates[topCandidates.length - 1] = {
            fromBook: fb,
            fromChapter: fc,
            fromVerse: fv,
            toBook: tb,
            toChapter: tc,
            toVerse: tv,
            weight,
            isCrossTestament: isCross
          };
        }
      });
    }

    const done = Math.min(totalToLoad, i + batch.length);
    if (typeof onProgress === 'function') {
      onProgress({
        done,
        total: totalToLoad,
        percent: Math.round((done / Math.max(1, totalToLoad)) * 100)
      });
    }
  }

  topCandidates.sort((a, b) => b.weight - a.weight);
  const arcs = topCandidates.slice(0, safeMaxArcs);

  const topConnections = arcs.slice(0, topListLimit).map((a) => ({
    ...a,
    fromRef: formatReference(a.fromBook, a.fromChapter, a.fromVerse),
    toRef: formatReference(a.toBook, a.toChapter, a.toVerse),
    fromShort: `${getBookShortAbbr(a.fromBook)} ${a.fromChapter}:${a.fromVerse}`,
    toShort: `${getBookShortAbbr(a.toBook)} ${a.toChapter}:${a.toVerse}`
  }));

  const bookPairs = Array.from(bookPairMap.values())
    .sort((a, b) => (b.count - a.count) || (b.maxWeight - a.maxWeight));

  const result = {
    sourceScope: resolvedSource,
    targetScope: resolvedTarget,
    sourceLabel: resolvedSource.label,
    targetLabel: resolvedTarget.label,
    filterMode,
    totalLinks,
    crossTestamentLinks,
    otLinks,
    ntLinks,
    uniqueBooksConnected: connectedBooks.size,
    arcs,
    bookPairs,
    topConnections
  };

  resultCache.set(cacheKey, result);
  if (resultCache.size > MAX_RESULT_CACHE) {
    const oldest = resultCache.keys().next().value;
    if (oldest !== undefined) resultCache.delete(oldest);
  }

  return result;
}

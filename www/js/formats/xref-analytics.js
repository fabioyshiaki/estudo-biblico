import { ensureXrefManifestLoaded } from './xref-service.js';

const XREF_BASE_URL = 'data/xrefs';
const CANON_CHAPTER_COUNTS = [
  0,
  50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10, 42, 150, 31,
  12, 8, 66, 52, 5, 48, 12, 14, 3, 9, 1, 4, 7, 3, 3, 3, 2, 14, 4,
  28, 16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4, 5, 3, 6, 4, 3, 1, 13, 5, 5, 3, 5, 1, 1, 1, 22
];

const BOOK_CHAPTER_OFFSETS = (() => {
  const offsets = [0];
  let acc = 0;
  for (let b = 1; b <= 66; b++) {
    offsets[b] = acc;
    acc += CANON_CHAPTER_COUNTS[b];
  }
  return offsets;
})();

// Cache compacto por livro (lista de ligações agregadas capítulo -> capítulo)
const bookSummaryCache = new Map();
const arcsResultCache = new Map();
const MAX_ARCS_CACHE = 16;

function toInt(val, fallback = 0) {
  const n = Math.trunc(Number(val));
  return Number.isFinite(n) ? n : fallback;
}

function getCanonChapterIndex(book, chapter = 1) {
  const b = Math.max(1, Math.min(66, toInt(book, 1)));
  const maxCh = CANON_CHAPTER_COUNTS[b] || 1;
  const c = Math.max(1, Math.min(maxCh, toInt(chapter, 1)));
  return BOOK_CHAPTER_OFFSETS[b] + (c - 1);
}

export function clearXrefAnalyticsCache() {
  bookSummaryCache.clear();
  arcsResultCache.clear();
}

/**
 * Lê data/xrefs/{book}.json e resume em ligações capítulo -> capítulo
 * sem interferir no cache LRU de leitura de xref-service.js.
 */
async function loadBookChapterLinks(book, signal = null) {
  const b = toInt(book, 0);
  if (b < 1 || b > 66) return [];

  if (bookSummaryCache.has(b)) {
    return bookSummaryCache.get(b);
  }

  let payload = null;
  try {
    const resp = await window.fetch(`${XREF_BASE_URL}/${b}.json`, { signal });
    if (resp && resp.ok) {
      payload = await resp.json();
    }
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    return [];
  }

  if (!payload || !payload.c || typeof payload.c !== 'object') {
    bookSummaryCache.set(b, []);
    return [];
  }

  const pairMap = new Map();

  for (const [chKey, versesObj] of Object.entries(payload.c)) {
    const fromChapter = toInt(chKey, 0);
    if (fromChapter <= 0 || !versesObj || typeof versesObj !== 'object') continue;

    for (const [vKey, rawList] of Object.entries(versesObj)) {
      const fromVerse = toInt(vKey, 1);
      if (!Array.isArray(rawList) || !rawList.length) continue;

      for (const tuple of rawList) {
        if (!Array.isArray(tuple) || tuple.length < 4) continue;
        const toBook = toInt(tuple[0], 0);
        const toChapter = toInt(tuple[1], 0);
        const toVerse = toInt(tuple[2], 1);
        const votes = Math.max(1, toInt(tuple.length >= 6 ? tuple[5] : tuple[3], 1));

        if (toBook < 1 || toBook > 66 || toChapter <= 0) continue;
        if (toBook === b && toChapter === fromChapter) continue;

        const key = `${fromChapter}>${toBook}:${toChapter}`;
        let rec = pairMap.get(key);
        if (!rec) {
          rec = {
            fromBook: b,
            fromChapter,
            toBook,
            toChapter,
            count: 0,
            weight: 0,
            bestVotes: -1,
            sampleFromVerse: fromVerse,
            sampleToVerse: toVerse
          };
          pairMap.set(key, rec);
        }

        rec.count += 1;
        rec.weight += votes;
        if (votes > rec.bestVotes) {
          rec.bestVotes = votes;
          rec.sampleFromVerse = fromVerse;
          rec.sampleToVerse = toVerse;
        }
      }
    }
  }

  const summary = Array.from(pairMap.values());
  bookSummaryCache.set(b, summary);
  return summary;
}

/**
 * Monta os dados agregados para o Diagrama de Arcos e Ranking de Conexões.
 * - focusBook: 0 (toda a Bíblia) ou 1..66
 * - focusChapter: 0 (livro inteiro) ou número do capítulo
 * - filterMode: 'all' | 'cross' (AT <-> NT) | 'ot' | 'nt'
 */
export async function buildCrossRefArcsData({
  focusBook = 0,
  focusChapter = 0,
  filterMode = 'all',
  maxArcs = 300,
  topListLimit = 45,
  onProgress = null,
  signal = null
} = {}) {
  const ready = await ensureXrefManifestLoaded();
  if (!ready) {
    throw new Error('A base offline de referências cruzadas não está disponível neste APK.');
  }

  const safeBook = toInt(focusBook, 0);
  const safeChapter = safeBook > 0 ? toInt(focusChapter, 0) : 0;
  const safeFilter = ['all', 'cross', 'ot', 'nt'].includes(filterMode) ? filterMode : 'all';
  const safeMaxArcs = Math.max(40, Math.min(800, toInt(maxArcs, 300)));

  const cacheKey = `${safeBook}|${safeChapter}|${safeFilter}|${safeMaxArcs}`;
  if (arcsResultCache.has(cacheKey)) {
    const hit = arcsResultCache.get(cacheKey);
    arcsResultCache.delete(cacheKey);
    arcsResultCache.set(cacheKey, hit);
    return hit;
  }

  const targetBooks = [];
  if (safeBook >= 1 && safeBook <= 66) {
    targetBooks.push(safeBook);
  } else if (safeFilter === 'ot') {
    for (let b = 1; b <= 39; b++) targetBooks.push(b);
  } else if (safeFilter === 'nt') {
    for (let b = 40; b <= 66; b++) targetBooks.push(b);
  } else {
    for (let b = 1; b <= 66; b++) targetBooks.push(b);
  }

  const totalBooksToRead = targetBooks.length;
  const mergedPairs = new Map();
  let booksDone = 0;

  const BATCH_SIZE = 6;
  for (let i = 0; i < totalBooksToRead; i += BATCH_SIZE) {
    if (signal && signal.aborted) {
      throw new Error('Análise cancelada.');
    }

    const batch = targetBooks.slice(i, i + BATCH_SIZE);
    const batchLists = await Promise.all(
      batch.map((b) => loadBookChapterLinks(b, signal))
    );

    if (signal && signal.aborted) {
      throw new Error('Análise cancelada.');
    }

    for (const links of batchLists) {
      for (const link of links) {
        if (safeChapter > 0 && link.fromChapter !== safeChapter) continue;

        const fromOT = link.fromBook <= 39;
        const toOT = link.toBook <= 39;
        const isCross = fromOT !== toOT;

        if (safeFilter === 'cross' && !isCross) continue;
        if (safeFilter === 'ot' && (!fromOT || !toOT)) continue;
        if (safeFilter === 'nt' && (fromOT || toOT)) continue;

        const idxA = getCanonChapterIndex(link.fromBook, link.fromChapter);
        const idxB = getCanonChapterIndex(link.toBook, link.toChapter);
        const ordered = idxA <= idxB;
        const pairKey = ordered ? `${idxA}-${idxB}` : `${idxB}-${idxA}`;

        let agg = mergedPairs.get(pairKey);
        if (!agg) {
          agg = {
            fromBook: ordered ? link.fromBook : link.toBook,
            fromChapter: ordered ? link.fromChapter : link.toChapter,
            toBook: ordered ? link.toBook : link.fromBook,
            toChapter: ordered ? link.toChapter : link.fromChapter,
            fromIdx: ordered ? idxA : idxB,
            toIdx: ordered ? idxB : idxA,
            count: 0,
            weight: 0,
            bestVotes: -1,
            sampleFromVerse: ordered ? link.sampleFromVerse : link.sampleToVerse,
            sampleToVerse: ordered ? link.sampleToVerse : link.sampleFromVerse
          };
          mergedPairs.set(pairKey, agg);
        }

        agg.count += link.count;
        agg.weight += link.weight;
        if (link.bestVotes > agg.bestVotes) {
          agg.bestVotes = link.bestVotes;
          agg.sampleFromVerse = ordered ? link.sampleFromVerse : link.sampleToVerse;
          agg.sampleToVerse = ordered ? link.sampleToVerse : link.sampleFromVerse;
        }
      }
    }

    booksDone = Math.min(totalBooksToRead, i + batch.length);
    if (typeof onProgress === 'function') {
      onProgress({
        done: booksDone,
        total: totalBooksToRead,
        percent: Math.round((booksDone / totalBooksToRead) * 100)
      });
    }
  }

  const allSorted = Array.from(mergedPairs.values()).sort(
    (a, b) => (b.weight - a.weight) || (b.count - a.count)
  );

  let totalMatchedLinks = 0;
  let crossTestamentCount = 0;
  const bookDegree = new Map();

  for (const item of allSorted) {
    totalMatchedLinks += item.count;
    if ((item.fromBook <= 39) !== (item.toBook <= 39)) {
      crossTestamentCount += item.count;
    }

    // Se estamos focados num livro, contabiliza qual OUTRO livro mais se conecta a ele
    if (safeBook > 0) {
      const otherBook = item.fromBook === safeBook ? item.toBook : item.fromBook;
      if (otherBook !== safeBook) {
        bookDegree.set(otherBook, (bookDegree.get(otherBook) || 0) + item.count);
      }
    } else {
      bookDegree.set(item.fromBook, (bookDegree.get(item.fromBook) || 0) + item.count);
      bookDegree.set(item.toBook, (bookDegree.get(item.toBook) || 0) + item.count);
    }
  }

  let topBookId = 0;
  let topBookCount = 0;
  for (const [bId, cnt] of bookDegree.entries()) {
    if (cnt > topBookCount) {
      topBookCount = cnt;
      topBookId = bId;
    }
  }

  const arcs = allSorted.slice(0, safeMaxArcs);
  const maxArcWeight = arcs.length ? arcs[0].weight : 1;
  const crossTestamentPct = totalMatchedLinks > 0
    ? Number(((crossTestamentCount / totalMatchedLinks) * 100).toFixed(1))
    : 0;

  const result = {
    focusBook: safeBook,
    focusChapter: safeChapter,
    filterMode: safeFilter,
    totalUniquePairs: allSorted.length,
    totalMatchedLinks,
    crossTestamentCount,
    crossTestamentPct,
    topBookId,
    topBookCount,
    maxArcWeight,
    arcs,
    topConnections: allSorted.slice(0, Math.max(15, toInt(topListLimit, 45)))
  };

  arcsResultCache.set(cacheKey, result);
  if (arcsResultCache.size > MAX_ARCS_CACHE) {
    const oldestKey = arcsResultCache.keys().next().value;
    if (oldestKey !== undefined) arcsResultCache.delete(oldestKey);
  }

  return result;
}

import { store } from '../core/store.js';
import { getBookName } from '../core/canon.js';
import { appLogger } from '../core/logger.js';
import { getAdapterForModule } from './format-registry.js';

const XREF_BASE_URL = 'data/xrefs';
const XREF_MANIFEST_URL = `${XREF_BASE_URL}/manifest.json`;
const MAX_CACHED_BOOKS = 12;
const MAX_CACHED_CHAPTER_TEXTS = 48;

const SHORT_BOOK_ABBR = [
  '',
  'Gn', 'Êx', 'Lv', 'Nm', 'Dt', 'Js', 'Jz', 'Rt', '1Sm', '2Sm',
  '1Rs', '2Rs', '1Cr', '2Cr', 'Ed', 'Ne', 'Et', 'Jó', 'Sl', 'Pv',
  'Ec', 'Ct', 'Is', 'Jr', 'Lm', 'Ez', 'Dn', 'Os', 'Jl', 'Am',
  'Ob', 'Jn', 'Mq', 'Na', 'Hc', 'Sf', 'Ag', 'Zc', 'Ml',
  'Mt', 'Mc', 'Lc', 'Jo', 'At', 'Rm', '1Co', '2Co', 'Gl', 'Ef',
  'Fp', 'Cl', '1Ts', '2Ts', '1Tm', '2Tm', 'Tt', 'Fm', 'Hb', 'Tg',
  '1Pe', '2Pe', '1Jo', '2Jo', '3Jo', 'Jd', 'Ap'
];

let manifestState = 'idle'; // 'idle' | 'loading' | 'loaded' | 'unavailable'
let manifestPromise = null;
let manifestInfo = {
  v: 1,
  source: 'OpenBible.info Cross References (CC BY 4.0)',
  totalBooks: 0,
  totalVerses: 0,
  totalLinks: 0,
  maxRefsPerVerse: 35
};

const bookDataCache = new Map(); // bookNum -> { b, c } | null
const bookLoadPromises = new Map(); // bookNum -> Promise
const chapterTextCache = new Map(); // `${biblePath}::${book}:${chapter}` -> Map<verseNum, string>

function toInt(val, fallback = 0) {
  const n = Math.trunc(Number(val));
  return Number.isFinite(n) ? n : fallback;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getPreferredBibleLabel(bible) {
  if (!bible) return '';
  const sortBy = store.getPrefs && store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
  return sortBy === 'title'
    ? (bible.title || bible.abbr || bible.fileName || '')
    : (bible.abbr || bible.title || bible.fileName || '');
}

function extractCleanVerseText(verseObj) {
  if (!verseObj) return '';
  const rawHtml = String(verseObj.html || '').trim();
  const rawText = String(verseObj.text || '').trim();

  let source = rawHtml || rawText;
  if (!source) return '';

  // Remove botões de notas de rodapé, tags sobrescritas e marcações Strong/Morfologia
  source = source
    .replace(/<button\b[^>]*class="[^"]*v-fn-btn[^"]*"[^>]*>[\s\S]*?<\/button>/gi, ' ')
    .replace(/<span\b[^>]*class="[^"]*(?:v-strong|v-morph|v-ln|v-bdb|v-twot|v-gk|il-tag)[^"]*"[^>]*>[\s\S]*?<\/span>/gi, ' ')
    .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(?:p|div|li|span)>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  return source;
}

export function formatXrefRangeLabel(ref, { fullBookName = false } = {}) {
  if (!ref) return '';
  const book = toInt(ref.book, 0);
  const startChapter = toInt(ref.startChapter, 0);
  const startVerse = toInt(ref.startVerse, 0);
  const endChapter = toInt(ref.endChapter, startChapter);
  const endVerse = toInt(ref.endVerse, startVerse);
  if (book <= 0 || startChapter <= 0 || startVerse <= 0) return '';

  const prefix = fullBookName
    ? (getBookName(book) || SHORT_BOOK_ABBR[book] || String(book))
    : (SHORT_BOOK_ABBR[book] || getBookName(book) || String(book));

  if (startChapter === endChapter) {
    if (startVerse === endVerse) {
      return `${prefix} ${startChapter}:${startVerse}`;
    }
    return `${prefix} ${startChapter}:${startVerse}–${endVerse}`;
  }
  return `${prefix} ${startChapter}:${startVerse}–${endChapter}:${endVerse}`;
}

function hydrateXrefTuple(tuple) {
  if (!Array.isArray(tuple) || tuple.length < 4) return null;

  const book = toInt(tuple[0], 0);
  const startChapter = toInt(tuple[1], 0);
  const startVerse = toInt(tuple[2], 0);
  let endChapter = startChapter;
  let endVerse = startVerse;
  let votes = 0;

  if (tuple.length >= 6) {
    endChapter = toInt(tuple[3], startChapter);
    endVerse = toInt(tuple[4], startVerse);
    votes = toInt(tuple[5], 0);
  } else {
    votes = toInt(tuple[3], 0);
  }

  if (book <= 0 || book > 66 || startChapter <= 0 || startVerse <= 0) {
    return null;
  }

  const bookName = getBookName(book) || SHORT_BOOK_ABBR[book] || String(book);
  const bookAbbr = SHORT_BOOK_ABBR[book] || bookName.slice(0, 4);
  const isRange = endChapter !== startChapter || endVerse !== startVerse;

  const base = {
    book,
    bookName,
    bookAbbr,
    startChapter,
    startVerse,
    endChapter,
    endVerse,
    votes,
    isRange,
    testament: book <= 39 ? 'AT' : 'NT'
  };

  return {
    ...base,
    label: formatXrefRangeLabel(base, { fullBookName: false }),
    fullLabel: formatXrefRangeLabel(base, { fullBookName: true }),
    key: `${book}:${startChapter}:${startVerse}-${endChapter}:${endVerse}`
  };
}

/**
 * Carrega o manifesto da base de referências cruzadas uma única vez.
 */
export function ensureXrefManifestLoaded() {
  if (manifestState === 'loaded') return Promise.resolve(true);
  if (manifestState === 'unavailable') return Promise.resolve(false);
  if (manifestPromise) return manifestPromise;
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') {
    manifestState = 'unavailable';
    return Promise.resolve(false);
  }

  manifestState = 'loading';
  manifestPromise = window.fetch(XREF_MANIFEST_URL)
    .then((resp) => {
      if (!resp || !resp.ok) return null;
      return resp.json();
    })
    .then((payload) => {
      if (payload && toInt(payload.totalLinks, 0) > 0) {
        manifestInfo = {
          v: toInt(payload.v, 1),
          source: String(payload.source || 'OpenBible.info Cross References (CC BY 4.0)').trim(),
          totalBooks: toInt(payload.totalBooks, 0),
          totalVerses: toInt(payload.totalVerses, 0),
          totalLinks: toInt(payload.totalLinks, 0),
          maxRefsPerVerse: toInt(payload.maxRefsPerVerse, 35)
        };
        manifestState = 'loaded';
        return true;
      }
      manifestState = 'unavailable';
      return false;
    })
    .catch((err) => {
      manifestState = 'unavailable';
      appLogger.warn('XREF_DB', 'Base de referências cruzadas indisponível no APK atual', err);
      return false;
    });

  return manifestPromise;
}

export function hasXrefDataset() {
  return manifestState === 'loaded' || manifestState === 'loading' || manifestState === 'idle';
}

export function isXrefDatasetLoaded() {
  return manifestState === 'loaded' && manifestInfo.totalLinks > 0;
}

export function getXrefDatasetInfo() {
  return {
    loaded: isXrefDatasetLoaded(),
    totalBooks: manifestInfo.totalBooks,
    totalVerses: manifestInfo.totalVerses,
    totalLinks: manifestInfo.totalLinks,
    attribution: manifestInfo.source
  };
}

export function clearXrefCache() {
  chapterTextCache.clear();
}

/**
 * Carrega sob demanda o arquivo JSON compacto do livro solicitado (data/xrefs/{book}.json).
 */
export async function loadXrefBook(book) {
  const b = toInt(book, 0);
  if (b < 1 || b > 66) return null;

  const ready = await ensureXrefManifestLoaded();
  if (!ready) return null;

  if (bookDataCache.has(b)) {
    // Atualiza ordem LRU
    const hit = bookDataCache.get(b);
    bookDataCache.delete(b);
    bookDataCache.set(b, hit);
    return hit;
  }

  if (bookLoadPromises.has(b)) {
    return bookLoadPromises.get(b);
  }

  const promise = window.fetch(`${XREF_BASE_URL}/${b}.json`)
    .then((resp) => {
      if (!resp || !resp.ok) return null;
      return resp.json();
    })
    .then((payload) => {
      const normalized = (payload && typeof payload === 'object' && payload.c && typeof payload.c === 'object')
        ? payload
        : null;
      if (bookDataCache.size >= MAX_CACHED_BOOKS) {
        const oldestKey = bookDataCache.keys().next().value;
        if (oldestKey !== undefined) bookDataCache.delete(oldestKey);
      }
      bookDataCache.set(b, normalized);
      return normalized;
    })
    .catch((err) => {
      appLogger.warn('XREF_DB', `Falha ao carregar referências cruzadas do livro #${b}`, err);
      return null;
    })
    .finally(() => {
      bookLoadPromises.delete(b);
    });

  bookLoadPromises.set(b, promise);
  return promise;
}

/**
 * Retorna Map<verseNum, XrefItem[]> para todos os versículos de um capítulo.
 */
export async function getChapterXrefsMap(book, chapter) {
  const b = toInt(book, 0);
  const c = toInt(chapter, 0);
  const byVerse = new Map();
  if (b < 1 || b > 66 || c <= 0) return byVerse;

  const bookData = await loadXrefBook(b);
  if (!bookData || !bookData.c) return byVerse;

  const chapObj = bookData.c[String(c)];
  if (!chapObj || typeof chapObj !== 'object') return byVerse;

  for (const [vKey, rawList] of Object.entries(chapObj)) {
    const vNum = toInt(vKey, 0);
    if (vNum <= 0 || !Array.isArray(rawList) || !rawList.length) continue;

    const hydrated = [];
    for (const tuple of rawList) {
      const item = hydrateXrefTuple(tuple);
      if (item) hydrated.push(item);
    }

    if (hydrated.length) {
      byVerse.set(vNum, hydrated);
    }
  }

  return byVerse;
}

export async function getXrefsForVerse(book, chapter, verse) {
  const v = toInt(verse, 0);
  if (v <= 0) return [];
  const map = await getChapterXrefsMap(book, chapter);
  return map.get(v) || [];
}

/**
 * Agrupa as referências cruzadas de um versículo por testamento (AT/NT) e por livro,
 * para exibição de filtros rápidos no modal.
 */
export function getXrefDistribution(xrefList) {
  const list = Array.isArray(xrefList) ? xrefList : [];
  let otCount = 0;
  let ntCount = 0;
  const byBook = new Map();

  for (const item of list) {
    if (!item) continue;
    if (item.testament === 'AT') otCount++;
    else ntCount++;

    let grp = byBook.get(item.book);
    if (!grp) {
      grp = {
        book: item.book,
        abbr: item.bookAbbr,
        name: item.bookName,
        testament: item.testament,
        count: 0
      };
      byBook.set(item.book, grp);
    }
    grp.count++;
  }

  const books = Array.from(byBook.values()).sort((a, b) => a.book - b.book);

  return {
    total: list.length,
    otCount,
    ntCount,
    books
  };
}

/**
 * Monta o HTML do botão discreto de referências cruzadas exibido ao final do versículo.
 */
export function buildVerseXrefBtnHtml(verseNum, xrefsList) {
  if (!Array.isArray(xrefsList) || !xrefsList.length) return '';

  const previewRefs = xrefsList.slice(0, 4).map((x) => x.label).filter(Boolean);
  const extraCount = Math.max(0, xrefsList.length - previewRefs.length);
  const tooltip = previewRefs.length
    ? `Referências cruzadas (${xrefsList.length}): ${previewRefs.join(', ')}${extraCount > 0 ? ` (+${extraCount})` : ''}`
    : `Referências cruzadas (${xrefsList.length})`;

  const safeTitle = escapeHtml(tooltip);

  return (
    `<button type="button" class="verse-xref-btn" data-xref-verse="${Number(verseNum)}" title="${safeTitle}" aria-label="${safeTitle}">` +
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z"/>' +
      '</svg>' +
      '<span>Referências</span>' +
      `<span>${xrefsList.length}</span>` +
    '</button>'
  );
}

async function getBooksForModuleCached(bible) {
  if (!bible || !bible.path) return [];
  const cached = store.getCachedBooks ? store.getCachedBooks(bible.path) : null;
  if (Array.isArray(cached) && cached.length) return cached;

  const adapter = getAdapterForModule(bible);
  if (!adapter || typeof adapter.getAvailableBooks !== 'function') return [];

  try {
    const books = await adapter.getAvailableBooks(bible.path);
    if (Array.isArray(books) && typeof store.setCachedBooks === 'function') {
      store.setCachedBooks(bible.path, books);
    }
    return Array.isArray(books) ? books : [];
  } catch (err) {
    return [];
  }
}

async function findBibleContainingBook(bookId, preferredBiblePath = '') {
  const bibles = typeof store.getBibles === 'function' ? store.getBibles() : [];
  if (!bibles.length) return null;

  const active = typeof store.getActiveBible === 'function' ? store.getActiveBible() : null;

  if (preferredBiblePath) {
    const pref = bibles.find((m) => m && m.path === preferredBiblePath);
    if (pref) {
      const books = await getBooksForModuleCached(pref);
      if (books.includes(bookId)) {
        return { bible: pref, switched: !active || active.path !== pref.path };
      }
    }
  }

  if (active) {
    const activeBooks = await getBooksForModuleCached(active);
    if (activeBooks.includes(bookId)) {
      return { bible: active, switched: false };
    }
  }

  const isOT = bookId <= 39;
  const others = bibles
    .filter((m) => m && (!active || m.path !== active.path))
    .slice()
    .sort((a, b) => {
      const aSkip = isOT ? /^nt\b/i.test(a.abbr || '') : /^at\b/i.test(a.abbr || '');
      const bSkip = isOT ? /^nt\b/i.test(b.abbr || '') : /^at\b/i.test(b.abbr || '');
      return Number(aSkip) - Number(bSkip);
    });

  const maxChecks = Math.min(others.length, 20);
  for (let i = 0; i < maxChecks; i++) {
    const mod = others[i];
    const books = await getBooksForModuleCached(mod);
    if (books.includes(bookId)) {
      return { bible: mod, switched: true };
    }
  }

  return null;
}

async function loadCleanChapterVersesMap(bible, bookId, chapter) {
  if (!bible || !bible.path) return new Map();
  const key = `${bible.path}::${bookId}:${chapter}`;

  if (chapterTextCache.has(key)) {
    const hit = chapterTextCache.get(key);
    chapterTextCache.delete(key);
    chapterTextCache.set(key, hit);
    return hit;
  }

  const adapter = getAdapterForModule(bible);
  if (!adapter || typeof adapter.getChapterVerses !== 'function') {
    return new Map();
  }

  try {
    const verses = await adapter.getChapterVerses(bible.path, bookId, chapter, {
      showStrongs: false,
      showMorph: false
    });
    const map = new Map();
    for (const v of Array.isArray(verses) ? verses : []) {
      const vNum = toInt(v && v.verse, 0);
      if (vNum <= 0) continue;
      const clean = extractCleanVerseText(v);
      if (clean) map.set(vNum, clean);
    }

    if (chapterTextCache.size >= MAX_CACHED_CHAPTER_TEXTS) {
      const oldestKey = chapterTextCache.keys().next().value;
      if (oldestKey !== undefined) chapterTextCache.delete(oldestKey);
    }
    chapterTextCache.set(key, map);
    return map;
  } catch (err) {
    appLogger.warn('XREF_TEXT', `Erro ao carregar texto de ${bookId}:${chapter}`, err);
    return new Map();
  }
}

/**
 * Busca o texto real de uma referência cruzada (versículo único ou intervalo)
 * diretamente na Bíblia ativa (ou em outra Bíblia instalada que contenha o livro).
 */
export async function resolveXrefPassageText(
  xrefItem,
  { preferredBiblePath = '', maxVerses = 6 } = {}
) {
  if (!xrefItem || !xrefItem.book) {
    return { verses: [], bibleLabel: '', biblePath: '', switched: false, truncatedCount: 0 };
  }

  const match = await findBibleContainingBook(xrefItem.book, preferredBiblePath);
  if (!match || !match.bible) {
    return { verses: [], bibleLabel: '', biblePath: '', switched: false, truncatedCount: 0 };
  }

  const bible = match.bible;
  const startChap = toInt(xrefItem.startChapter, 1);
  const endChap = Math.max(startChap, toInt(xrefItem.endChapter, startChap));
  const startVerse = toInt(xrefItem.startVerse, 1);
  const endVerse = toInt(xrefItem.endVerse, startVerse);
  const limit = Math.max(1, Math.min(toInt(maxVerses, 6), 20));

  const collected = [];
  let truncatedCount = 0;

  // Limita leitura a no máximo 2 capítulos consecutivos por prévia para manter resposta instantânea
  const safeEndChap = Math.min(endChap, startChap + 1);

  for (let c = startChap; c <= safeEndChap; c++) {
    const chapMap = await loadCleanChapterVersesMap(bible, xrefItem.book, c);
    if (!chapMap.size) continue;

    const verseNums = Array.from(chapMap.keys()).sort((a, b) => a - b);
    const minV = c === startChap ? startVerse : 1;
    const maxV = c === endChap ? endVerse : (verseNums[verseNums.length - 1] || 200);

    for (const vNum of verseNums) {
      if (vNum < minV || vNum > maxV) continue;
      if (collected.length < limit) {
        collected.push({
          chapter: c,
          verse: vNum,
          text: chapMap.get(vNum) || ''
        });
      } else {
        truncatedCount++;
      }
    }
  }

  if (endChap > safeEndChap) {
    truncatedCount += (endChap - safeEndChap) * 10;
  }

  return {
    verses: collected,
    bibleLabel: getPreferredBibleLabel(bible),
    biblePath: bible.path,
    switched: Boolean(match.switched),
    truncatedCount
  };
}

/**
 * Resolve em lote o texto de várias referências cruzadas de uma vez,
 * reaproveitando o cache de capítulos para evitar consultas repetidas ao SQLite.
 */
export async function resolveXrefBatchTexts(
  xrefList,
  { preferredBiblePath = '', maxVerses = 5 } = {}
) {
  const results = new Map();
  const list = Array.isArray(xrefList) ? xrefList : [];
  if (!list.length) return results;

  for (const item of list) {
    if (!item || !item.key || results.has(item.key)) continue;
    const resolved = await resolveXrefPassageText(item, { preferredBiblePath, maxVerses });
    results.set(item.key, resolved);
  }

  return results;
}

// Pré-carrega apenas o manifesto leve (~150 bytes) na inicialização do app
if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
  ensureXrefManifestLoaded().catch(() => {});
}

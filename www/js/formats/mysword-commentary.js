import { nativeBridge } from '../bridge/native-bridge.js';
import { formatMySwordDictionaryData } from './mysword-dictionary.js';
import { getBookName, formatReference } from '../core/canon.js';
import { appLogger } from '../core/logger.js';

const schemaCache = new Map();
const schemaInFlight = new Map();
const unindexedMapCache = new Map();
const unindexedMapInFlight = new Map();
const bookIntroCache = new Map();
const chapterSectionsCache = new Map();
const availableBooksCache = new Map();
const bookChaptersCache = new Map();
const entriesCache = new Map();
const passagePresenceCache = new Map();

const PRESENCE_CACHE_LIMIT = 40;
const SCHEMA_CACHE_LIMIT = 260;
const AVAILABLE_BOOKS_CACHE_LIMIT = 260;
const BOOK_CHAPTERS_CACHE_LIMIT = 400;
const UNINDEXED_MAP_LIMIT = 4;
const BOOK_INTRO_CACHE_LIMIT = 240;
const CHAPTER_SECTIONS_CACHE_LIMIT = 120;
const ENTRIES_CACHE_LIMIT = 36;

function setLruCache(map, key, value, limit) {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= limit) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, value);
}

function getLruCache(map, key) {
  if (!map.has(key)) return undefined;
  const val = map.get(key);
  map.delete(key);
  map.set(key, val);
  return val;
}

function deleteByModulePrefix(map, modulePath) {
  const prefix = `${modulePath}|`;
  for (const key of Array.from(map.keys())) {
    if (key === modulePath || key.startsWith(prefix)) {
      map.delete(key);
    }
  }
}

function quoteIdent(name) {
  return `"${String(name || '').replace(/"/g, '""')}"`;
}

function getRowField(row, targetLower) {
  if (!row || typeof row !== 'object') return undefined;
  for (const key of Object.keys(row)) {
    if (key.toLowerCase() === targetLower) return row[key];
  }
  return undefined;
}

function toInt(val, fallback = 0) {
  const n = Math.trunc(Number(val));
  return Number.isFinite(n) ? n : fallback;
}

function normalizePassage(book, chapter, verse = 1) {
  return {
    book: Math.max(1, toInt(book, 1)),
    chapter: Math.max(0, toInt(chapter, 1)),
    verse: Math.max(1, toInt(verse, 1))
  };
}

function classifyEntry(book, chapter, chapterEnd, fromVerse, toVerse) {
  const b = toInt(book, 1);
  const c = toInt(chapter, 0);
  const cEnd = toInt(chapterEnd, 0) > c ? toInt(chapterEnd, 0) : c;
  const fv = Math.max(0, toInt(fromVerse, 0));
  const rawTv = Math.max(0, toInt(toVerse, 0));
  const tv = fv > 0 ? (rawTv >= fv ? rawTv : fv) : 0;
  const bookName = getBookName(b);

  if (c <= 0) {
    return {
      book: b,
      chapter: 0,
      chapterEnd: 0,
      fromVerse: 0,
      toVerse: 0,
      scopeKind: 'bookIntro',
      badge: 'Introdução do Livro',
      label: `Introdução — ${bookName}`,
      shortLabel: 'Introdução',
      spanSize: 100000
    };
  }

  if (cEnd > c) {
    const startPart = fv > 0 ? `${c}:${fv}` : `${c}`;
    const endPart = rawTv > 0 ? `${cEnd}:${rawTv}` : `${cEnd}`;
    return {
      book: b,
      chapter: c,
      chapterEnd: cEnd,
      fromVerse: fv,
      toVerse: rawTv,
      scopeKind: 'multiChapter',
      badge: 'Capítulos',
      label: `${bookName} ${startPart}–${endPart}`,
      shortLabel: `${startPart}–${endPart}`,
      spanSize: (cEnd - c + 1) * 1000
    };
  }

  if (fv <= 0) {
    return {
      book: b,
      chapter: c,
      chapterEnd: c,
      fromVerse: 0,
      toVerse: 0,
      scopeKind: 'chapter',
      badge: 'Capítulo',
      label: `${bookName} ${c} (Capítulo)`,
      shortLabel: `Cap. ${c}`,
      spanSize: 999
    };
  }

  if (tv > fv) {
    return {
      book: b,
      chapter: c,
      chapterEnd: c,
      fromVerse: fv,
      toVerse: tv,
      scopeKind: 'range',
      badge: 'Porção',
      label: `${formatReference(b, c, fv)}–${tv}`,
      shortLabel: `${fv}–${tv}`,
      spanSize: tv - fv + 1
    };
  }

  return {
    book: b,
    chapter: c,
    chapterEnd: c,
    fromVerse: fv,
    toVerse: fv,
    scopeKind: 'verse',
    badge: 'Versículo',
    label: formatReference(b, c, fv),
    shortLabel: `v. ${fv}`,
    spanSize: 1
  };
}

function entryCoversPassage(meta, book, chapter, verse) {
  if (!meta || meta.book !== book) return false;
  if (meta.chapter <= 0) return false;

  if (meta.chapterEnd > meta.chapter) {
    if (chapter < meta.chapter || chapter > meta.chapterEnd) return false;
    if (chapter > meta.chapter && chapter < meta.chapterEnd) return true;
    if (chapter === meta.chapter) return meta.fromVerse <= 0 || verse >= meta.fromVerse;
    if (chapter === meta.chapterEnd) return meta.toVerse <= 0 || verse <= meta.toVerse;
    return false;
  }

  if (meta.chapter !== chapter) return false;
  if (meta.fromVerse <= 0) return true;
  return meta.fromVerse <= verse && meta.toVerse >= verse;
}

function buildSectionKey(meta) {
  return `${meta.book}:${meta.chapter}:${meta.chapterEnd}:${meta.fromVerse}:${meta.toVerse}`;
}

function sortMatchedEntries(entries) {
  const kindOrder = {
    chapter: 0,
    multiChapter: 1,
    range: 2,
    verse: 3,
    bookIntro: 4
  };
  return entries.slice().sort((a, b) => {
    const ka = kindOrder[a.scopeKind] ?? 9;
    const kb = kindOrder[b.scopeKind] ?? 9;
    if (ka !== kb) return ka - kb;
    if (a.fromVerse !== b.fromVerse) return a.fromVerse - b.fromVerse;
    if (b.spanSize !== a.spanSize) return b.spanSize - a.spanSize;
    return a.toVerse - b.toVerse;
  });
}

function formatCommentaryRow(row) {
  const meta = classifyEntry(
    getRowField(row, 'book'),
    getRowField(row, 'chapter'),
    getRowField(row, 'chapterend'),
    getRowField(row, 'fromverse'),
    getRowField(row, 'toverse')
  );
  const raw = String(getRowField(row, 'data') || '');
  const parsed = formatMySwordDictionaryData(raw);

  return {
    ...meta,
    raw,
    html: parsed.html,
    footnotes: parsed.footnotes,
    hasImages: parsed.hasImages,
    isRtl: parsed.isRtl
  };
}

function rowToMeta(row) {
  return classifyEntry(
    getRowField(row, 'book'),
    getRowField(row, 'chapter'),
    getRowField(row, 'chapterend'),
    getRowField(row, 'fromverse'),
    getRowField(row, 'toverse')
  );
}

function isDeclaredTextType(colType) {
  const up = String(colType || '').toUpperCase();
  return /CHAR|CLOB|TEXT/.test(up);
}

function isDeclaredNumericType(colType) {
  const up = String(colType || '').toUpperCase();
  return /INT|NUM|DEC|REAL|FLOA|DOUB/.test(up);
}

function extractFirstIndexedColumnFromSql(sqlStr) {
  const m = /\(\s*(?:"([^"]+)"|`([^`]+)`|\[([^\]]+)\]|([A-Za-z_][A-Za-z0-9_]*))/.exec(String(sqlStr || ''));
  if (!m) return '';
  return String(m[1] || m[2] || m[3] || m[4] || '').trim().toLowerCase();
}

function detectBookIndexFromMaster(masterRows, tableName, bookCol, pkCols) {
  const targetTable = String(tableName || '').toLowerCase();
  const targetBook = String(bookCol || '').toLowerCase();

  if (Array.isArray(pkCols) && pkCols.length > 0 && pkCols[0].toLowerCase() === targetBook) {
    return true;
  }

  for (const row of masterRows) {
    const type = String(getRowField(row, 'type') || '').toLowerCase();
    if (type !== 'index') continue;
    const tbl = String(getRowField(row, 'tbl_name') || '').toLowerCase();
    if (tbl !== targetTable) continue;
    const sql = String(getRowField(row, 'sql') || '');
    if (!sql) continue;
    const firstCol = extractFirstIndexedColumnFromSql(sql);
    if (firstCol === targetBook) {
      return true;
    }
  }

  return false;
}

async function resolveCommentarySchema(modulePath) {
  const cachedSchema = getLruCache(schemaCache, modulePath);
  if (cachedSchema !== undefined) {
    return cachedSchema;
  }
  if (schemaInFlight.has(modulePath)) {
    return schemaInFlight.get(modulePath);
  }

  const task = (async () => {
    const masterRes = await nativeBridge.queryModule(
      modulePath,
      "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type IN ('table', 'index')"
    );
    const masterRows = Array.isArray(masterRes && masterRes.rows) ? masterRes.rows : [];
    const tableNames = masterRows
      .filter((r) => String(getRowField(r, 'type') || '').toLowerCase() === 'table')
      .map((r) => String(getRowField(r, 'name') || ''))
      .filter(Boolean);

    const preferredTables = ['commentary', 'commentaries', 'comments', 'notes', 'biblecommentary'];
    let tableName = '';
    for (const pref of preferredTables) {
      const hit = tableNames.find((t) => t.toLowerCase() === pref);
      if (hit) {
        tableName = hit;
        break;
      }
    }
    if (!tableName) {
      tableName = tableNames.find((t) => !/^(?:details|info|sqlite_|android_metadata|books)/i.test(t)) || '';
    }
    if (!tableName) {
      throw new Error('Tabela de comentários não encontrada no módulo.');
    }

    const infoRes = await nativeBridge.queryModule(
      modulePath,
      `PRAGMA table_info(${quoteIdent(tableName)})`
    );
    const colInfos = (Array.isArray(infoRes && infoRes.rows) ? infoRes.rows : [])
      .map((r) => ({
        name: String(getRowField(r, 'name') || ''),
        type: String(getRowField(r, 'type') || ''),
        notnull: toInt(getRowField(r, 'notnull'), 0) > 0,
        pk: toInt(getRowField(r, 'pk'), 0)
      }))
      .filter((c) => Boolean(c.name));

    const pickColInfo = (candidates) => {
      for (const c of candidates) {
        const hit = colInfos.find((col) => col.name.toLowerCase() === c);
        if (hit) return hit;
      }
      return null;
    };

    const bookInfo = pickColInfo(['book', 'book_number', 'bookid', 'b']);
    const chapterInfo = pickColInfo(['chapter', 'chapterbegin', 'fromchapter', 'from_chapter', 'c']);
    const chapterEndInfo = pickColInfo(['chapterend', 'tochapter', 'to_chapter', 'endchapter']);
    const fromVerseInfo = pickColInfo(['fromverse', 'from_verse', 'verse', 'beginverse', 'startverse', 'v']);
    const toVerseInfo = pickColInfo(['toverse', 'to_verse', 'endverse', 'verseend']);
    const dataInfo = pickColInfo(['data', 'comments', 'comment', 'text', 'content', 'body', 'note']);

    if (!bookInfo || !chapterInfo || !fromVerseInfo || !dataInfo) {
      throw new Error(`Colunas de comentário não identificadas na tabela ${tableName}.`);
    }

    const pkCols = colInfos
      .filter((c) => c.pk > 0)
      .sort((a, b) => a.pk - b.pk)
      .map((c) => c.name);

    const hasBookIndex = detectBookIndexFromMaster(masterRows, tableName, bookInfo.name, pkCols);

    const keyCols = [bookInfo, chapterInfo, fromVerseInfo, toVerseInfo, chapterEndInfo].filter(Boolean);
    const anyDeclaredText = keyCols.some((c) => isDeclaredTextType(c.type));
    const allDeclaredNumeric = keyCols.every((c) => isDeclaredNumericType(c.type));

    let numericKeys = allDeclaredNumeric && !anyDeclaredText;
    if (!numericKeys && !anyDeclaredText) {
      try {
        const sampleRes = await nativeBridge.queryModule(
          modulePath,
          `SELECT typeof(${quoteIdent(bookInfo.name)}) AS bt, typeof(${quoteIdent(chapterInfo.name)}) AS ct FROM ${quoteIdent(tableName)} LIMIT 1`
        );
        const sRow = sampleRes && Array.isArray(sampleRes.rows) ? sampleRes.rows[0] : null;
        const bt = String(getRowField(sRow, 'bt') || '').toLowerCase();
        const ct = String(getRowField(sRow, 'ct') || '').toLowerCase();
        if (bt === 'integer' && (ct === 'integer' || ct === 'null')) {
          numericKeys = true;
        }
      } catch (_) {
        numericKeys = false;
      }
    }

    const schema = {
      tableName,
      qTable: quoteIdent(tableName),
      qBook: quoteIdent(bookInfo.name),
      qChapter: quoteIdent(chapterInfo.name),
      qChapterEnd: chapterEndInfo ? quoteIdent(chapterEndInfo.name) : '',
      qFromVerse: quoteIdent(fromVerseInfo.name),
      qToVerse: toVerseInfo ? quoteIdent(toVerseInfo.name) : '',
      qData: quoteIdent(dataInfo.name),
      chapterNotNull: chapterInfo.notnull,
      numericKeys,
      hasBookIndex
    };
    setLruCache(schemaCache, modulePath, schema, SCHEMA_CACHE_LIMIT);
    return schema;
  })();

  schemaInFlight.set(modulePath, task);
  try {
    return await task;
  } finally {
    schemaInFlight.delete(modulePath);
  }
}

function buildSelectCols(s, includeData = true) {
  const cols = s.numericKeys
    ? [
        `${s.qBook} AS book`,
        `${s.qChapter} AS chapter`,
        s.qChapterEnd ? `${s.qChapterEnd} AS chapterEnd` : '0 AS chapterEnd',
        `COALESCE(${s.qFromVerse}, 0) AS fromVerse`,
        s.qToVerse ? `COALESCE(${s.qToVerse}, 0) AS toVerse` : '0 AS toVerse'
      ]
    : [
        `CAST(${s.qBook} AS INTEGER) AS book`,
        `CAST(${s.qChapter} AS INTEGER) AS chapter`,
        s.qChapterEnd ? `CAST(${s.qChapterEnd} AS INTEGER) AS chapterEnd` : '0 AS chapterEnd',
        `CAST(COALESCE(${s.qFromVerse}, 0) AS INTEGER) AS fromVerse`,
        s.qToVerse ? `CAST(COALESCE(${s.qToVerse}, 0) AS INTEGER) AS toVerse` : '0 AS toVerse'
      ];
  if (includeData) {
    cols.push(`${s.qData} AS data`);
  }
  return cols.join(', ');
}

function buildPassageWhereSql(s, book, chapter, verse) {
  const b = book;
  const c = chapter;
  const v = verse;

  if (s.numericKeys) {
    if (s.qChapterEnd) {
      return (
        `${s.qBook} = ${b} ` +
        `AND ${s.qChapter} > 0 ` +
        `AND ${s.qChapter} <= ${c} ` +
        `AND (${s.qChapter} = ${c} OR ${s.qChapterEnd} >= ${c})`
      );
    }

    if (s.qToVerse) {
      return (
        `${s.qBook} = ${b} ` +
        `AND ${s.qChapter} = ${c} ` +
        `AND (${s.qFromVerse} IS NULL OR ${s.qFromVerse} <= 0 OR ${s.qFromVerse} = ${v} OR (${s.qFromVerse} < ${v} AND ${s.qToVerse} >= ${v}))`
      );
    }

    return (
      `${s.qBook} = ${b} ` +
      `AND ${s.qChapter} = ${c} ` +
      `AND (${s.qFromVerse} IS NULL OR ${s.qFromVerse} <= 0 OR ${s.qFromVerse} = ${v})`
    );
  }

  const fvExpr = `CAST(COALESCE(${s.qFromVerse}, 0) AS INTEGER)`;

  if (s.qChapterEnd) {
    const cStartExpr = `CAST(COALESCE(${s.qChapter}, 0) AS INTEGER)`;
    const cEndExpr = `CASE WHEN ${s.qChapterEnd} IS NULL OR CAST(${s.qChapterEnd} AS INTEGER) <= 0 OR CAST(${s.qChapterEnd} AS INTEGER) < ${cStartExpr} THEN ${cStartExpr} ELSE CAST(${s.qChapterEnd} AS INTEGER) END`;
    return (
      `CAST(${s.qBook} AS INTEGER) = ${b} ` +
      `AND ${cStartExpr} > 0 ` +
      `AND ${cStartExpr} <= ${c} ` +
      `AND ${cEndExpr} >= ${c}`
    );
  }

  if (s.qToVerse) {
    const tvExpr = `CASE WHEN ${s.qToVerse} IS NULL OR CAST(${s.qToVerse} AS INTEGER) <= 0 OR CAST(${s.qToVerse} AS INTEGER) < ${fvExpr} THEN ${fvExpr} ELSE CAST(${s.qToVerse} AS INTEGER) END`;
    return (
      `CAST(${s.qBook} AS INTEGER) = ${b} ` +
      `AND CAST(${s.qChapter} AS INTEGER) = ${c} ` +
      `AND (${fvExpr} <= 0 OR (${fvExpr} <= ${v} AND ${tvExpr} >= ${v}))`
    );
  }

  return (
    `CAST(${s.qBook} AS INTEGER) = ${b} ` +
    `AND CAST(${s.qChapter} AS INTEGER) = ${c} ` +
    `AND (${fvExpr} <= 0 OR ${fvExpr} = ${v})`
  );
}

function deduplicateOrderedMetas(list) {
  const seen = new Set();
  const out = [];
  for (const m of list) {
    const k = buildSectionKey(m);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(m);
  }
  return out;
}

/**
 * Para módulos .cmt.mybible criados sem índice em Book/Chapter:
 * lê apenas (rowid, Book, Chapter, [ChapterEnd], FromVerse, [ToVerse]) uma única vez
 * e responde a todas as navegações usando rowid IN (...) (busca B-Tree primária O(log N)).
 */
async function ensureUnindexedModuleMap(modulePath, s) {
  if (!s || s.hasBookIndex) return null;

  const cached = getLruCache(unindexedMapCache, modulePath);
  if (cached !== undefined) return cached;

  if (unindexedMapInFlight.has(modulePath)) {
    return unindexedMapInFlight.get(modulePath);
  }

  const task = (async () => {
    try {
      const res = await nativeBridge.queryModule(
        modulePath,
        `SELECT rowid AS _rid, ${buildSelectCols(s, false)} FROM ${s.qTable}`
      );
      const rows = Array.isArray(res && res.rows) ? res.rows : [];
      const byBook = new Map();
      const allOrdered = [];

      for (const row of rows) {
        const rid = toInt(getRowField(row, '_rid'), 0);
        if (rid <= 0) continue;
        const meta = rowToMeta(row);
        if (meta.book <= 0) continue;

        let bookBucket = byBook.get(meta.book);
        if (!bookBucket) {
          bookBucket = {
            introRowIds: [],
            chapters: new Map(),
            multiChapter: []
          };
          byBook.set(meta.book, bookBucket);
        }

        const item = { ...meta, _rid: rid };
        if (meta.chapter <= 0) {
          bookBucket.introRowIds.push(rid);
        } else {
          allOrdered.push(item);
          if (meta.chapterEnd > meta.chapter) {
            bookBucket.multiChapter.push(item);
          } else {
            let chapList = bookBucket.chapters.get(meta.chapter);
            if (!chapList) {
              chapList = [];
              bookBucket.chapters.set(meta.chapter, chapList);
            }
            chapList.push(item);
          }
        }
      }

      allOrdered.sort((a, b) => {
        if (a.book !== b.book) return a.book - b.book;
        if (a.chapter !== b.chapter) return a.chapter - b.chapter;
        if (a.fromVerse !== b.fromVerse) return a.fromVerse - b.fromVerse;
        return a.toVerse - b.toVerse;
      });

      const availableBooks = Array.from(byBook.keys()).sort((a, b) => a - b);
      const indexObj = { byBook, allOrdered, availableBooks };
      setLruCache(unindexedMapCache, modulePath, indexObj, UNINDEXED_MAP_LIMIT);
      return indexObj;
    } catch (_) {
      // Tabela WITHOUT ROWID ou erro inesperado: cai no caminho SQL padrão
      setLruCache(unindexedMapCache, modulePath, null, UNINDEXED_MAP_LIMIT);
      return null;
    }
  })();

  unindexedMapInFlight.set(modulePath, task);
  try {
    return await task;
  } finally {
    unindexedMapInFlight.delete(modulePath);
  }
}

async function fetchFormattedRowsByIds(modulePath, s, rowIds) {
  const uniqueIds = Array.from(new Set(rowIds.filter((id) => Number.isFinite(id) && id > 0))).slice(0, 40);
  if (!uniqueIds.length) return [];

  const res = await nativeBridge.queryModule(
    modulePath,
    `SELECT ${buildSelectCols(s, true)} FROM ${s.qTable} WHERE rowid IN (${uniqueIds.join(',')})`
  );
  const rows = Array.isArray(res && res.rows) ? res.rows : [];
  return rows.map(formatCommentaryRow).filter((it) => Boolean(it.html || it.raw.trim()));
}

function getUnindexedChapterItems(idx, book, chapter) {
  const bucket = idx && idx.byBook ? idx.byBook.get(book) : null;
  if (!bucket) return [];
  const direct = bucket.chapters.get(chapter) || [];
  const multi = bucket.multiChapter.filter((it) => it.chapter <= chapter && it.chapterEnd >= chapter);
  return multi.length ? [...direct, ...multi] : direct;
}

function findClosestSectionIndex(items, book, chapter, verse) {
  if (!Array.isArray(items) || !items.length) return -1;

  // 1. Prioriza comentário que cobre diretamente a passagem (versículo > porção > capítulo)
  let bestCoveringIdx = -1;
  let bestSpan = Infinity;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (entryCoversPassage(it, book, chapter, verse)) {
      if (it.spanSize < bestSpan) {
        bestSpan = it.spanSize;
        bestCoveringIdx = i;
      }
    }
  }
  if (bestCoveringIdx >= 0) return bestCoveringIdx;

  // 2. Caso contrário, escolhe o comentário mais próximo em distância canônica
  const targetScore = (book * 1_000_000) + (chapter * 1_000) + verse;
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const itScore = (it.book * 1_000_000) + (it.chapter * 1_000) + it.fromVerse;
    const dist = Math.abs(itScore - targetScore);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export const myswordCommentaryAdapter = {
  formatId: 'mysword_cmt',
  resourceKind: 'commentary',
  label: 'Comentário Bíblico MySword (.cmt.mybible)',
  extensions: ['.cmt.mybible'],

  clearCache(modulePath) {
    if (modulePath) {
      schemaCache.delete(modulePath);
      schemaInFlight.delete(modulePath);
      unindexedMapCache.delete(modulePath);
      unindexedMapInFlight.delete(modulePath);
      availableBooksCache.delete(modulePath);
      deleteByModulePrefix(bookIntroCache, modulePath);
      deleteByModulePrefix(chapterSectionsCache, modulePath);
      deleteByModulePrefix(bookChaptersCache, modulePath);
      deleteByModulePrefix(entriesCache, modulePath);
    } else {
      schemaCache.clear();
      schemaInFlight.clear();
      unindexedMapCache.clear();
      unindexedMapInFlight.clear();
      availableBooksCache.clear();
      bookIntroCache.clear();
      chapterSectionsCache.clear();
      bookChaptersCache.clear();
      entriesCache.clear();
    }
  },

  peekCachedEntriesForPassage(modulePath, book, chapter, verse = 1) {
    const p = normalizePassage(book, chapter, verse);
    const key = `${modulePath}|p|${p.book}:${p.chapter}:${p.verse}`;
    return getLruCache(entriesCache, key) || null;
  },

  async getAvailableBooks(modulePath) {
    const cachedBooks = getLruCache(availableBooksCache, modulePath);
    if (cachedBooks !== undefined) {
      return cachedBooks;
    }
    const s = await resolveCommentarySchema(modulePath);
    const unindexed = await ensureUnindexedModuleMap(modulePath, s);
    if (unindexed) {
      setLruCache(availableBooksCache, modulePath, unindexed.availableBooks, AVAILABLE_BOOKS_CACHE_LIMIT);
      return unindexed.availableBooks;
    }

    const sql = s.numericKeys
      ? `SELECT DISTINCT ${s.qBook} AS book FROM ${s.qTable} WHERE ${s.qBook} > 0 ORDER BY ${s.qBook} ASC`
      : `SELECT DISTINCT CAST(${s.qBook} AS INTEGER) AS book FROM ${s.qTable} WHERE CAST(${s.qBook} AS INTEGER) > 0 ORDER BY book ASC`;
    const res = await nativeBridge.queryModule(modulePath, sql);
    const books = (Array.isArray(res && res.rows) ? res.rows : [])
      .map((r) => toInt(getRowField(r, 'book'), 0))
      .filter((b) => b > 0);
    setLruCache(availableBooksCache, modulePath, books, AVAILABLE_BOOKS_CACHE_LIMIT);
    return books;
  },

  async getChaptersForBook(modulePath, book) {
    const b = Math.max(1, toInt(book, 1));
    const cacheKey = `${modulePath}|${b}`;
    const cachedChaps = getLruCache(bookChaptersCache, cacheKey);
    if (cachedChaps !== undefined) {
      return cachedChaps;
    }
    const s = await resolveCommentarySchema(modulePath);
    const unindexed = await ensureUnindexedModuleMap(modulePath, s);
    if (unindexed) {
      const bucket = unindexed.byBook.get(b);
      const chSet = new Set();
      if (bucket) {
        for (const ch of bucket.chapters.keys()) chSet.add(ch);
        for (const mc of bucket.multiChapter) {
          if (mc.chapter > 0) chSet.add(mc.chapter);
        }
      }
      const chaps = Array.from(chSet).sort((x, y) => x - y);
      setLruCache(bookChaptersCache, cacheKey, chaps, BOOK_CHAPTERS_CACHE_LIMIT);
      return chaps;
    }

    const sql = s.numericKeys
      ? `SELECT DISTINCT ${s.qChapter} AS chapter FROM ${s.qTable} WHERE ${s.qBook} = ${b} AND ${s.qChapter} > 0 ORDER BY ${s.qChapter} ASC`
      : `SELECT DISTINCT CAST(${s.qChapter} AS INTEGER) AS chapter FROM ${s.qTable} WHERE CAST(${s.qBook} AS INTEGER) = ${b} AND CAST(${s.qChapter} AS INTEGER) > 0 ORDER BY chapter ASC`;
    const res = await nativeBridge.queryModule(modulePath, sql);
    const chaps = (Array.isArray(res && res.rows) ? res.rows : [])
      .map((r) => toInt(getRowField(r, 'chapter'), 0))
      .filter((c) => c > 0);
    setLruCache(bookChaptersCache, cacheKey, chaps, BOOK_CHAPTERS_CACHE_LIMIT);
    return chaps;
  },

  // Retorna todos os comentários que cobrem a passagem ativa (capítulo, porção de versículos e versículo exato)
  async getEntriesForPassage(modulePath, book, chapter, verse = 1) {
    const p = normalizePassage(book, chapter, verse);
    if (p.chapter <= 0) {
      const intro = await this.getBookIntro(modulePath, p.book);
      return intro ? [intro] : [];
    }

    const cacheKey = `${modulePath}|p|${p.book}:${p.chapter}:${p.verse}`;
    const cached = getLruCache(entriesCache, cacheKey);
    if (cached !== undefined) {
      return cached;
    }

    const s = await resolveCommentarySchema(modulePath);
    const unindexed = await ensureUnindexedModuleMap(modulePath, s);
    if (unindexed) {
      const candidates = getUnindexedChapterItems(unindexed, p.book, p.chapter)
        .filter((meta) => entryCoversPassage(meta, p.book, p.chapter, p.verse));
      const rowIds = candidates.map((it) => it._rid);
      const formatted = await fetchFormattedRowsByIds(modulePath, s, rowIds);
      const sorted = sortMatchedEntries(
        formatted.filter((it) => entryCoversPassage(it, p.book, p.chapter, p.verse))
      );
      setLruCache(entriesCache, cacheKey, sorted, ENTRIES_CACHE_LIMIT);
      return sorted;
    }

    const whereSql = buildPassageWhereSql(s, p.book, p.chapter, p.verse);
    const orderSql = s.numericKeys
      ? `${s.qTable}.${s.qFromVerse} ASC`
      : `CAST(COALESCE(${s.qFromVerse}, 0) AS INTEGER) ASC`;

    const res = await nativeBridge.queryModule(
      modulePath,
      `SELECT ${buildSelectCols(s, true)} FROM ${s.qTable} ` +
        `WHERE ${whereSql} ` +
        `ORDER BY ${orderSql} LIMIT 40`
    );

    const rows = Array.isArray(res && res.rows) ? res.rows : [];
    const matched = [];

    for (const row of rows) {
      const formatted = formatCommentaryRow(row);
      if (!entryCoversPassage(formatted, p.book, p.chapter, p.verse)) continue;
      if (!formatted.html && !formatted.raw.trim()) continue;
      matched.push(formatted);
    }

    const sorted = sortMatchedEntries(matched);
    setLruCache(entriesCache, cacheKey, sorted, ENTRIES_CACHE_LIMIT);
    return sorted;
  },

  async getBookIntro(modulePath, book) {
    const b = Math.max(1, toInt(book, 1));
    const cacheKey = `${modulePath}|intro|${b}`;
    const cached = getLruCache(entriesCache, cacheKey);
    if (cached !== undefined) {
      return cached;
    }

    const s = await resolveCommentarySchema(modulePath);
    const unindexed = await ensureUnindexedModuleMap(modulePath, s);
    if (unindexed) {
      const bucket = unindexed.byBook.get(b);
      const rid = bucket && bucket.introRowIds.length ? bucket.introRowIds[0] : 0;
      if (!rid) {
        setLruCache(entriesCache, cacheKey, null, ENTRIES_CACHE_LIMIT);
        return null;
      }
      const list = await fetchFormattedRowsByIds(modulePath, s, [rid]);
      const intro = list[0] || null;
      setLruCache(entriesCache, cacheKey, intro, ENTRIES_CACHE_LIMIT);
      return intro;
    }

    let sql;
    if (s.numericKeys) {
      sql = s.chapterNotNull
        ? `SELECT ${buildSelectCols(s, true)} FROM ${s.qTable} WHERE ${s.qBook} = ${b} AND ${s.qChapter} = 0 LIMIT 1`
        : `SELECT ${buildSelectCols(s, true)} FROM ${s.qTable} WHERE ${s.qBook} = ${b} AND ${s.qChapter} = 0 ` +
          `UNION ALL ` +
          `SELECT ${buildSelectCols(s, true)} FROM ${s.qTable} WHERE ${s.qBook} = ${b} AND ${s.qChapter} IS NULL ` +
          `LIMIT 1`;
    } else {
      sql = `SELECT ${buildSelectCols(s, true)} FROM ${s.qTable} ` +
        `WHERE CAST(${s.qBook} AS INTEGER) = ${b} AND CAST(COALESCE(${s.qChapter}, 0) AS INTEGER) = 0 ` +
        `LIMIT 1`;
    }

    const res = await nativeBridge.queryModule(modulePath, sql);
    const row = res && Array.isArray(res.rows) ? res.rows[0] : null;
    if (!row) {
      setLruCache(entriesCache, cacheKey, null, ENTRIES_CACHE_LIMIT);
      return null;
    }
    const formatted = formatCommentaryRow(row);
    const result = formatted.html || formatted.raw.trim() ? formatted : null;
    setLruCache(entriesCache, cacheKey, result, ENTRIES_CACHE_LIMIT);
    return result;
  },

  async hasBookIntro(modulePath, book) {
    const b = Math.max(1, toInt(book, 1));
    const cacheKey = `${modulePath}|${b}`;
    const cached = getLruCache(bookIntroCache, cacheKey);
    if (cached !== undefined) {
      return cached;
    }

    const s = await resolveCommentarySchema(modulePath);
    const unindexed = await ensureUnindexedModuleMap(modulePath, s);
    if (unindexed) {
      const bucket = unindexed.byBook.get(b);
      const has = Boolean(bucket && bucket.introRowIds.length > 0);
      setLruCache(bookIntroCache, cacheKey, has, BOOK_INTRO_CACHE_LIMIT);
      return has;
    }

    let sql;
    if (s.numericKeys) {
      sql = s.chapterNotNull
        ? `SELECT 1 AS ok FROM ${s.qTable} WHERE ${s.qBook} = ${b} AND ${s.qChapter} = 0 LIMIT 1`
        : `SELECT 1 AS ok FROM ${s.qTable} WHERE ${s.qBook} = ${b} AND ${s.qChapter} = 0 ` +
          `UNION ALL ` +
          `SELECT 1 AS ok FROM ${s.qTable} WHERE ${s.qBook} = ${b} AND ${s.qChapter} IS NULL ` +
          `LIMIT 1`;
    } else {
      sql = `SELECT 1 AS ok FROM ${s.qTable} ` +
        `WHERE CAST(${s.qBook} AS INTEGER) = ${b} AND CAST(COALESCE(${s.qChapter}, 0) AS INTEGER) = 0 ` +
        `LIMIT 1`;
    }

    const res = await nativeBridge.queryModule(modulePath, sql);
    const has = Boolean(res && Array.isArray(res.rows) && res.rows.length > 0);
    setLruCache(bookIntroCache, cacheKey, has, BOOK_INTRO_CACHE_LIMIT);
    return has;
  },

  // Lista leve (sem ler Data) de todas as seções/versículos comentados no capítulo ativo
  async getChapterSections(modulePath, book, chapter) {
    const p = normalizePassage(book, chapter, 1);
    if (p.chapter <= 0) return [];

    const cacheKey = `${modulePath}|${p.book}:${p.chapter}`;
    const cached = getLruCache(chapterSectionsCache, cacheKey);
    if (cached !== undefined) {
      return cached;
    }

    const s = await resolveCommentarySchema(modulePath);
    const unindexed = await ensureUnindexedModuleMap(modulePath, s);
    if (unindexed) {
      const rawItems = getUnindexedChapterItems(unindexed, p.book, p.chapter);
      const list = deduplicateOrderedMetas(rawItems).sort((a, b) => {
        if (a.fromVerse !== b.fromVerse) return a.fromVerse - b.fromVerse;
        return b.toVerse - a.toVerse;
      });
      setLruCache(chapterSectionsCache, cacheKey, list, CHAPTER_SECTIONS_CACHE_LIMIT);
      return list;
    }

    let sql;
    if (s.numericKeys) {
      const whereClause = s.qChapterEnd
        ? `${s.qBook} = ${p.book} AND ${s.qChapter} > 0 AND ${s.qChapter} <= ${p.chapter} AND (${s.qChapter} = ${p.chapter} OR ${s.qChapterEnd} >= ${p.chapter})`
        : `${s.qBook} = ${p.book} AND ${s.qChapter} = ${p.chapter}`;
      sql = `SELECT ${buildSelectCols(s, false)} FROM ${s.qTable} WHERE ${whereClause} ORDER BY ${s.qTable}.${s.qFromVerse} ASC LIMIT 300`;
    } else {
      const chapterFilter = s.qChapterEnd
        ? `CAST(${s.qChapter} AS INTEGER) <= ${p.chapter} AND CASE WHEN ${s.qChapterEnd} IS NULL OR CAST(${s.qChapterEnd} AS INTEGER) <= 0 THEN CAST(${s.qChapter} AS INTEGER) ELSE CAST(${s.qChapterEnd} AS INTEGER) END >= ${p.chapter}`
        : `CAST(${s.qChapter} AS INTEGER) = ${p.chapter}`;
      sql = `SELECT ${buildSelectCols(s, false)} FROM ${s.qTable} ` +
        `WHERE CAST(${s.qBook} AS INTEGER) = ${p.book} AND CAST(${s.qChapter} AS INTEGER) > 0 AND (${chapterFilter}) ` +
        `ORDER BY CAST(COALESCE(${s.qFromVerse}, 0) AS INTEGER) ASC LIMIT 300`;
    }

    const res = await nativeBridge.queryModule(modulePath, sql);
    const rows = Array.isArray(res && res.rows) ? res.rows : [];
    const list = deduplicateOrderedMetas(rows.map(rowToMeta)).sort((a, b) => {
      if (a.fromVerse !== b.fromVerse) return a.fromVerse - b.fromVerse;
      return b.toVerse - a.toVerse;
    });

    setLruCache(chapterSectionsCache, cacheKey, list, CHAPTER_SECTIONS_CACHE_LIMIT);
    return list;
  },

  /**
   * Lista ordenada de comentários ao redor da passagem atual (para a aba "Comentários" na 1ª caixa),
   * já indicando o índice do item mais próximo e se há mais itens acima ou abaixo.
   */
  async getSectionsWindowAround(modulePath, book, chapter, verse = 1, { before = 55, after = 75 } = {}) {
    const s = await resolveCommentarySchema(modulePath);
    const p = normalizePassage(book, chapter, verse);
    const safeBefore = Math.max(10, Math.min(200, toInt(before, 55)));
    const safeAfter = Math.max(10, Math.min(200, toInt(after, 75)));

    const unindexed = await ensureUnindexedModuleMap(modulePath, s);
    if (unindexed) {
      const all = deduplicateOrderedMetas(unindexed.allOrdered);
      const anchorAll = findClosestSectionIndex(all, p.book, p.chapter, p.verse);
      const pivot = anchorAll >= 0 ? anchorAll : 0;
      const start = Math.max(0, pivot - safeBefore);
      const end = Math.min(all.length, pivot + safeAfter);
      const items = all.slice(start, end);
      return {
        items,
        anchorIndex: findClosestSectionIndex(items, p.book, p.chapter, p.verse),
        hasMoreBefore: start > 0,
        hasMoreAfter: end < all.length
      };
    }

    const bExpr = s.numericKeys ? s.qBook : `CAST(${s.qBook} AS INTEGER)`;
    const cExpr = s.numericKeys ? s.qChapter : `CAST(COALESCE(${s.qChapter}, 0) AS INTEGER)`;
    const fvExpr = s.numericKeys ? s.qFromVerse : `CAST(COALESCE(${s.qFromVerse}, 0) AS INTEGER)`;
    const tvExpr = s.qToVerse
      ? (s.numericKeys ? s.qToVerse : `CAST(COALESCE(${s.qToVerse}, 0) AS INTEGER)`)
      : '';

    const orderDesc = tvExpr
      ? `${bExpr} DESC, ${cExpr} DESC, ${fvExpr} DESC, ${tvExpr} DESC`
      : `${bExpr} DESC, ${cExpr} DESC, ${fvExpr} DESC`;
    const orderAsc = tvExpr
      ? `${bExpr} ASC, ${cExpr} ASC, ${fvExpr} ASC, ${tvExpr} ASC`
      : `${bExpr} ASC, ${cExpr} ASC, ${fvExpr} ASC`;

    const fvBefore = s.numericKeys ? `(${fvExpr} IS NULL OR ${fvExpr} < ${p.verse})` : `${fvExpr} < ${p.verse}`;
    const fvAfter = s.numericKeys
      ? (p.verse <= 0 ? `(${fvExpr} IS NULL OR ${fvExpr} >= 0)` : `${fvExpr} >= ${p.verse}`)
      : `${fvExpr} >= ${p.verse}`;

    const beforeWhere =
      `${bExpr} > 0 AND (` +
        `${bExpr} < ${p.book} OR ` +
        `(${bExpr} = ${p.book} AND (${cExpr} < ${p.chapter} OR (${cExpr} = ${p.chapter} AND ${fvBefore})))` +
      ')';

    const afterWhere =
      `${bExpr} > 0 AND (` +
        `${bExpr} > ${p.book} OR ` +
        `(${bExpr} = ${p.book} AND (${cExpr} > ${p.chapter} OR (${cExpr} = ${p.chapter} AND ${fvAfter})))` +
      ')';

    const [beforeRes, afterRes] = await Promise.all([
      nativeBridge.queryModule(
        modulePath,
        `SELECT ${buildSelectCols(s, false)} FROM ${s.qTable} WHERE ${beforeWhere} ORDER BY ${orderDesc} LIMIT ${safeBefore}`
      ),
      nativeBridge.queryModule(
        modulePath,
        `SELECT ${buildSelectCols(s, false)} FROM ${s.qTable} WHERE ${afterWhere} ORDER BY ${orderAsc} LIMIT ${safeAfter}`
      )
    ]);

    const beforeRaw = Array.isArray(beforeRes && beforeRes.rows) ? beforeRes.rows : [];
    const afterRaw = Array.isArray(afterRes && afterRes.rows) ? afterRes.rows : [];

    const beforeMetas = beforeRaw.map(rowToMeta).reverse();
    const afterMetas = afterRaw.map(rowToMeta);
    const items = deduplicateOrderedMetas([...beforeMetas, ...afterMetas]);
    const anchorIndex = findClosestSectionIndex(items, p.book, p.chapter, p.verse);

    return {
      items,
      anchorIndex,
      hasMoreBefore: beforeRaw.length >= safeBefore,
      hasMoreAfter: afterRaw.length >= safeAfter
    };
  },

  /**
   * Carrega mais itens ordenados acima ('before') ou abaixo ('after') de um item-cursor
   * para rolagem infinita bidirecional na lista de comentários.
   */
  async getSectionsBeyond(modulePath, cursorItem, direction = 'after', { limit = 65 } = {}) {
    if (!cursorItem) return { items: [], hasMore: false };
    const s = await resolveCommentarySchema(modulePath);
    const safeLimit = Math.max(15, Math.min(200, toInt(limit, 65)));
    const isAfter = direction !== 'before';

    const b = Math.max(1, toInt(cursorItem.book, 1));
    const c = Math.max(0, toInt(cursorItem.chapter, 0));
    const fv = Math.max(0, toInt(cursorItem.fromVerse, 0));
    const tv = Math.max(0, toInt(cursorItem.toVerse, 0));

    const unindexed = await ensureUnindexedModuleMap(modulePath, s);
    if (unindexed) {
      const all = deduplicateOrderedMetas(unindexed.allOrdered);
      const cmp = (it) => {
        if (it.book !== b) return it.book - b;
        if (it.chapter !== c) return it.chapter - c;
        if (it.fromVerse !== fv) return it.fromVerse - fv;
        return it.toVerse - tv;
      };
      if (isAfter) {
        const filtered = all.filter((it) => cmp(it) > 0);
        return {
          items: filtered.slice(0, safeLimit),
          hasMore: filtered.length > safeLimit
        };
      }
      const filtered = all.filter((it) => cmp(it) < 0);
      const sliceStart = Math.max(0, filtered.length - safeLimit);
      return {
        items: filtered.slice(sliceStart),
        hasMore: sliceStart > 0
      };
    }

    const bExpr = s.numericKeys ? s.qBook : `CAST(${s.qBook} AS INTEGER)`;
    const cExpr = s.numericKeys ? s.qChapter : `CAST(COALESCE(${s.qChapter}, 0) AS INTEGER)`;
    const fvExpr = s.numericKeys ? s.qFromVerse : `CAST(COALESCE(${s.qFromVerse}, 0) AS INTEGER)`;
    const tvExpr = s.qToVerse
      ? (s.numericKeys ? s.qToVerse : `CAST(COALESCE(${s.qToVerse}, 0) AS INTEGER)`)
      : '';
    const op = isAfter ? '>' : '<';
    const dirSql = isAfter ? 'ASC' : 'DESC';

    const leafCmp = tvExpr
      ? `(${fvExpr} ${op} ${fv} OR (${fvExpr} = ${fv} AND ${tvExpr} ${op} ${tv}))`
      : `${fvExpr} ${op} ${fv}`;

    const whereSql =
      `${bExpr} > 0 AND (` +
        `${bExpr} ${op} ${b} OR ` +
        `(${bExpr} = ${b} AND (${cExpr} ${op} ${c} OR (${cExpr} = ${c} AND ${leafCmp})))` +
      ')';

    const orderSql = tvExpr
      ? `${bExpr} ${dirSql}, ${cExpr} ${dirSql}, ${fvExpr} ${dirSql}, ${tvExpr} ${dirSql}`
      : `${bExpr} ${dirSql}, ${cExpr} ${dirSql}, ${fvExpr} ${dirSql}`;

    const res = await nativeBridge.queryModule(
      modulePath,
      `SELECT ${buildSelectCols(s, false)} FROM ${s.qTable} WHERE ${whereSql} ORDER BY ${orderSql} LIMIT ${safeLimit}`
    );

    const rows = Array.isArray(res && res.rows) ? res.rows : [];
    const metas = rows.map(rowToMeta);
    const ordered = isAfter ? metas : metas.reverse();
    return {
      items: deduplicateOrderedMetas(ordered),
      hasMore: rows.length >= safeLimit
    };
  },

  // Abre uma seção específica escolhida na barra de seções ou na lista de comentários
  async getSectionByRange(modulePath, book, chapter, fromVerse = 0, toVerse = 0) {
    const b = Math.max(1, toInt(book, 1));
    const c = Math.max(0, toInt(chapter, 1));
    const fv = Math.max(0, toInt(fromVerse, 0));
    const tv = Math.max(0, toInt(toVerse, 0));

    const cacheKey = `${modulePath}|r|${b}:${c}:${fv}-${tv}`;
    const cached = getLruCache(entriesCache, cacheKey);
    if (cached !== undefined) {
      return cached;
    }

    const s = await resolveCommentarySchema(modulePath);
    const unindexed = await ensureUnindexedModuleMap(modulePath, s);
    if (unindexed) {
      const candidates = getUnindexedChapterItems(unindexed, b, c).filter((it) => {
        if (it.book !== b || it.chapter !== c || it.fromVerse !== fv) return false;
        if (tv > 0 && it.toVerse > 0 && it.toVerse !== tv) return false;
        return true;
      });
      const result = await fetchFormattedRowsByIds(
        modulePath,
        s,
        candidates.slice(0, 5).map((it) => it._rid)
      );
      setLruCache(entriesCache, cacheKey, result, ENTRIES_CACHE_LIMIT);
      return result;
    }

    let sql;
    if (s.numericKeys) {
      const cClause = c === 0
        ? `(${s.qChapter} = 0 OR ${s.qChapter} IS NULL)`
        : `${s.qChapter} = ${c}`;
      const fvClause = fv === 0
        ? `(${s.qFromVerse} = 0 OR ${s.qFromVerse} IS NULL)`
        : `${s.qFromVerse} = ${fv}`;
      const tvClause = s.qToVerse && tv > 0
        ? ` AND (${s.qToVerse} = ${tv} OR ${s.qToVerse} = 0 OR ${s.qToVerse} IS NULL)`
        : '';
      sql = `SELECT ${buildSelectCols(s, true)} FROM ${s.qTable} ` +
        `WHERE ${s.qBook} = ${b} AND ${cClause} AND ${fvClause}${tvClause} LIMIT 5`;
    } else {
      const tvClause = s.qToVerse && tv > 0
        ? ` AND (CAST(COALESCE(${s.qToVerse}, 0) AS INTEGER) = ${tv} OR CAST(COALESCE(${s.qToVerse}, 0) AS INTEGER) = 0)`
        : '';
      sql = `SELECT ${buildSelectCols(s, true)} FROM ${s.qTable} ` +
        `WHERE CAST(${s.qBook} AS INTEGER) = ${b} ` +
        `AND CAST(COALESCE(${s.qChapter}, 0) AS INTEGER) = ${c} ` +
        `AND CAST(COALESCE(${s.qFromVerse}, 0) AS INTEGER) = ${fv}${tvClause} ` +
        `LIMIT 5`;
    }

    const res = await nativeBridge.queryModule(modulePath, sql);
    const rows = Array.isArray(res && res.rows) ? res.rows : [];
    const result = rows.map(formatCommentaryRow).filter((it) => Boolean(it.html || it.raw.trim()));
    setLruCache(entriesCache, cacheKey, result, ENTRIES_CACHE_LIMIT);
    return result;
  },

  // Verifica rapidamente (LIMIT 1 sem ler Data) se este comentário cobre a passagem ativa
  async hasEntryForPassage(modulePath, book, chapter, verse = 1) {
    const s = await resolveCommentarySchema(modulePath);
    const p = normalizePassage(book, chapter, verse);
    if (p.chapter <= 0) return null;

    const unindexed = await ensureUnindexedModuleMap(modulePath, s);
    if (unindexed) {
      const items = getUnindexedChapterItems(unindexed, p.book, p.chapter)
        .filter((meta) => entryCoversPassage(meta, p.book, p.chapter, p.verse));
      if (!items.length) return null;
      items.sort((a, b) => b.fromVerse - a.fromVerse);
      return items[0];
    }

    const whereSql = buildPassageWhereSql(s, p.book, p.chapter, p.verse);
    const orderSql = s.numericKeys
      ? `${s.qTable}.${s.qFromVerse} DESC`
      : `CAST(COALESCE(${s.qFromVerse}, 0) AS INTEGER) DESC`;

    const res = await nativeBridge.queryModule(
      modulePath,
      `SELECT ${buildSelectCols(s, false)} FROM ${s.qTable} ` +
        `WHERE ${whereSql} ` +
        `ORDER BY ${orderSql} LIMIT 6`
    );

    const rows = Array.isArray(res && res.rows) ? res.rows : [];
    for (const row of rows) {
      const meta = rowToMeta(row);
      if (entryCoversPassage(meta, p.book, p.chapter, p.verse)) {
        return meta;
      }
    }
    return null;
  },

  // Navega para a seção anterior ou seguinte dentro do comentário (pulando versículos vazios)
  async getAdjacentSection(modulePath, book, chapter, fromVerse = 0, direction = 1) {
    const b = Math.max(1, toInt(book, 1));
    const c = Math.max(0, toInt(chapter, 1));
    const fv = Math.max(0, toInt(fromVerse, 0));
    const isNext = Number(direction) >= 0;

    // 1. Caminho instantâneo: tenta primeiro nas seções do capítulo já em cache
    if (c > 0) {
      const cachedChap = getLruCache(chapterSectionsCache, `${modulePath}|${b}:${c}`);
      if (Array.isArray(cachedChap) && cachedChap.length) {
        if (isNext) {
          const hit = cachedChap.find((sec) => sec.book === b && sec.chapter === c && sec.fromVerse > fv);
          if (hit) return hit;
        } else {
          for (let i = cachedChap.length - 1; i >= 0; i--) {
            const sec = cachedChap[i];
            if (sec.book === b && sec.chapter === c && sec.fromVerse < fv) {
              return sec;
            }
          }
        }
      }
    }

    const s = await resolveCommentarySchema(modulePath);
    const unindexed = await ensureUnindexedModuleMap(modulePath, s);
    if (unindexed) {
      const all = unindexed.allOrdered;
      if (isNext) {
        for (let i = 0; i < all.length; i++) {
          const it = all[i];
          if (it.book > b || (it.book === b && (it.chapter > c || (it.chapter === c && it.fromVerse > fv)))) {
            return it;
          }
        }
        return null;
      }
      for (let i = all.length - 1; i >= 0; i--) {
        const it = all[i];
        if (it.book < b || (it.book === b && (it.chapter < c || (it.chapter === c && it.fromVerse < fv)))) {
          return it;
        }
      }
      return null;
    }

    const orderDir = isNext ? 'ASC' : 'DESC';

    if (s.numericKeys) {
      // Primeiro tenta dentro do mesmo capítulo (index seek exato)
      if (c > 0) {
        const fvOp = isNext ? `${s.qFromVerse} > ${fv}` : `(${s.qFromVerse} < ${fv} OR (${fv} > 0 AND ${s.qFromVerse} IS NULL))`;
        const sameChapRes = await nativeBridge.queryModule(
          modulePath,
          `SELECT ${buildSelectCols(s, false)} FROM ${s.qTable} ` +
            `WHERE ${s.qBook} = ${b} AND ${s.qChapter} = ${c} AND ${fvOp} ` +
            `ORDER BY ${s.qTable}.${s.qFromVerse} ${orderDir} LIMIT 1`
        );
        const sameChapRow = sameChapRes && Array.isArray(sameChapRes.rows) ? sameChapRes.rows[0] : null;
        if (sameChapRow) return rowToMeta(sameChapRow);
      }

      // Depois busca o capítulo seguinte/anterior no mesmo livro ou em outro livro (sem CAST)
      const op = isNext ? '>' : '<';
      const sql =
        `SELECT ${buildSelectCols(s, false)} FROM ${s.qTable} ` +
        `WHERE ${s.qBook} > 0 AND ${s.qChapter} > 0 AND (` +
          `${s.qBook} ${op} ${b} OR (${s.qBook} = ${b} AND ${s.qChapter} ${op} ${c})` +
        `) ` +
        `ORDER BY ${s.qBook} ${orderDir}, ${s.qChapter} ${orderDir}, ${s.qFromVerse} ${orderDir} LIMIT 1`;
      const res = await nativeBridge.queryModule(modulePath, sql);
      const row = res && Array.isArray(res.rows) ? res.rows[0] : null;
      return row ? rowToMeta(row) : null;
    }

    const bExpr = `CAST(${s.qBook} AS INTEGER)`;
    const cExpr = `CAST(COALESCE(${s.qChapter}, 0) AS INTEGER)`;
    const fvExpr = `CAST(COALESCE(${s.qFromVerse}, 0) AS INTEGER)`;

    const cmpSql = isNext
      ? `(${bExpr} > ${b} OR (${bExpr} = ${b} AND (${cExpr} > ${c} OR (${cExpr} = ${c} AND ${fvExpr} > ${fv}))))`
      : `(${bExpr} < ${b} OR (${bExpr} = ${b} AND (${cExpr} < ${c} OR (${cExpr} = ${c} AND ${fvExpr} < ${fv}))))`;

    const res = await nativeBridge.queryModule(
      modulePath,
      `SELECT ${buildSelectCols(s, false)} FROM ${s.qTable} ` +
        `WHERE ${bExpr} > 0 AND ${cExpr} > 0 AND ${cmpSql} ` +
        `ORDER BY ${bExpr} ${orderDir}, ${cExpr} ${orderDir}, ${fvExpr} ${orderDir} LIMIT 1`
    );

    const row = res && Array.isArray(res.rows) ? res.rows[0] : null;
    if (!row) return null;

    return rowToMeta(row);
  }
};

export function clearCommentaryLookupCache() {
  passagePresenceCache.clear();
}

function buildPresenceCacheKey(commentaries, book, chapter, verse) {
  const sig = (Array.isArray(commentaries) ? commentaries : [])
    .map((m) => m.path)
    .sort()
    .join('|');
  return `${book}:${chapter}:${verse}::${sig}`;
}

function sortPresenceMatches(list, origOrderMap) {
  const kindPri = { verse: 0, range: 1, chapter: 2, multiChapter: 3, bookIntro: 4 };
  return list.slice().sort((a, b) => {
    const favDiff = Number(Boolean(b.module && b.module.isFavorite)) - Number(Boolean(a.module && a.module.isFavorite));
    if (favDiff !== 0) return favDiff;

    const pa = kindPri[a.scopeKind] ?? 9;
    const pb = kindPri[b.scopeKind] ?? 9;
    if (pa !== pb) return pa - pb;

    return (origOrderMap.get(a.module.path) ?? 999999) - (origOrderMap.get(b.module.path) ?? 999999);
  });
}

function storePresenceCache(commentaries, book, chapter, verse, finalSorted) {
  const key = buildPresenceCacheKey(commentaries, book, chapter, verse);
  setLruCache(
    passagePresenceCache,
    key,
    finalSorted.map((it) => ({
      path: it.module.path,
      scopeKind: it.scopeKind,
      badge: it.badge,
      shortLabel: it.shortLabel,
      label: it.label
    })),
    PRESENCE_CACHE_LIMIT
  );
}

function hydrateNativeCoverageMatches(commentaries, rawMatches) {
  const list = Array.isArray(commentaries) ? commentaries : [];
  const rows = Array.isArray(rawMatches) ? rawMatches : [];
  if (!list.length || !rows.length) return [];

  const byPath = new Map(list.map((m) => [m.path, m]));
  // Cópia escondida de módulo repetido (duplicatePaths) aponta para
  // o módulo mostrado: o índice nativo conhece os dois arquivos,
  // mas a lista mostra um só.
  for (const mod of list) {
    for (const dupPath of mod.duplicatePaths || []) {
      if (!byPath.has(dupPath)) byPath.set(dupPath, mod);
    }
  }
  const origOrder = new Map(list.map((m, idx) => [m.path, idx]));
  const hydrated = [];
  const seenPaths = new Set();

  for (const item of rows) {
    const mod = byPath.get(item && item.path);
    if (!mod || seenPaths.has(mod.path)) continue;
    seenPaths.add(mod.path);
    const meta = classifyEntry(
      item.book,
      item.chapter,
      item.chapterEnd,
      item.fromVerse,
      item.toVerse
    );
    hydrated.push({
      module: mod,
      scopeKind: meta.scopeKind,
      badge: meta.badge,
      shortLabel: meta.shortLabel,
      label: meta.label
    });
  }

  return sortPresenceMatches(hydrated, origOrder);
}

function sleepAbortable(ms, signal) {
  return new Promise((resolve) => {
    if (signal && signal.aborted) {
      resolve();
      return;
    }
    const timer = window.setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      resolve();
    };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

export function getCachedCommentariesForPassage(commentaries, book, chapter, verse = 1) {
  const list = Array.isArray(commentaries) ? commentaries : [];
  if (!list.length) return [];
  const p = normalizePassage(book, chapter, verse);
  const key = buildPresenceCacheKey(list, p.book, p.chapter, p.verse);
  const cached = getLruCache(passagePresenceCache, key);
  if (cached === undefined) return null;
  const byPath = new Map(list.map((m) => [m.path, m]));
  const origOrder = new Map(list.map((m, idx) => [m.path, idx]));

  const hydrated = cached
    .map((item) => {
      const fresh = byPath.get(item.path);
      if (!fresh) return null;
      return {
        module: fresh,
        scopeKind: item.scopeKind,
        badge: item.badge,
        shortLabel: item.shortLabel,
        label: item.label
      };
    })
    .filter(Boolean);

  return sortPresenceMatches(hydrated, origOrder);
}

export async function queryNativeCommentariesForPassage(commentaries, book, chapter, verse = 1) {
  const list = Array.isArray(commentaries) ? commentaries : [];
  if (!list.length) {
    return { supported: true, ready: true, indexing: false, indexedCount: 0, totalCount: 0, matches: [] };
  }
  if (!nativeBridge.isNative() || typeof nativeBridge.queryCommentaryCoverage !== 'function') {
    return { supported: false, ready: false, indexing: false, indexedCount: 0, totalCount: list.length, matches: [] };
  }

  const p = normalizePassage(book, chapter, verse);
  if (p.chapter <= 0) {
    return { supported: true, ready: true, indexing: false, indexedCount: list.length, totalCount: list.length, matches: [] };
  }

  try {
    const res = await nativeBridge.queryCommentaryCoverage(p.book, p.chapter, p.verse);
    if (!res || !Array.isArray(res.matches)) {
      return { supported: false, ready: false, indexing: false, indexedCount: 0, totalCount: list.length, matches: [] };
    }

    const hydrated = hydrateNativeCoverageMatches(list, res.matches);
    const totalCount = Math.min(Number(res.totalCount) || list.length, list.length);
    const indexedCount = res.ready ? totalCount : Math.min(totalCount, Number(res.indexedCount) || 0);

    if (res.ready) {
      storePresenceCache(list, p.book, p.chapter, p.verse, hydrated);
    }

    return {
      supported: true,
      ready: Boolean(res.ready),
      indexing: Boolean(res.indexing),
      indexedCount,
      totalCount,
      matches: hydrated
    };
  } catch (err) {
    appLogger.warn('CMT_INDEX', 'Índice nativo indisponível; usando varredura de contingência', err);
    return { supported: false, ready: false, indexing: false, indexedCount: 0, totalCount: list.length, matches: [] };
  }
}

async function runWithConcurrency(items, concurrency, workerFn, signal) {
  const limit = Math.max(1, Math.min(Number(concurrency) || 4, items.length || 1));
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      if (signal && signal.aborted) return;
      const idx = cursor++;
      await workerFn(items[idx], idx);
    }
  }

  const workers = [];
  for (let i = 0; i < limit; i++) {
    workers.push(next());
  }
  await Promise.all(workers);
}

export async function findCommentariesForPassage(commentaries, book, chapter, verse = 1, options = {}) {
  const list = Array.isArray(commentaries) ? commentaries : [];
  if (!list.length) return [];

  const p = normalizePassage(book, chapter, verse);
  const signal = options.signal || null;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;

  const cached = getCachedCommentariesForPassage(list, p.book, p.chapter, p.verse);
  if (cached) {
    if (onProgress && (!signal || !signal.aborted)) {
      onProgress(list.length, list.length, cached);
    }
    return cached;
  }

  const nativeFirst = await queryNativeCommentariesForPassage(list, p.book, p.chapter, p.verse);
  if (signal && signal.aborted) return [];

  if (nativeFirst.supported) {
    if (nativeFirst.ready) {
      if (onProgress) {
        onProgress(nativeFirst.totalCount, nativeFirst.totalCount, nativeFirst.matches);
      }
      return nativeFirst.matches;
    }

    if (onProgress) {
      onProgress(nativeFirst.indexedCount, nativeFirst.totalCount, nativeFirst.matches);
    }

    if (!nativeFirst.indexing && typeof nativeBridge.syncCommentaryIndex === 'function') {
      nativeBridge.syncCommentaryIndex().catch(() => {});
    }

    let latest = nativeFirst;
    for (let attempt = 0; attempt < 260; attempt++) {
      await sleepAbortable(220, signal);
      if (signal && signal.aborted) return [];

      const poll = await queryNativeCommentariesForPassage(list, p.book, p.chapter, p.verse);
      if (signal && signal.aborted) return [];
      if (!poll.supported) break;

      latest = poll;
      if (onProgress) {
        onProgress(poll.indexedCount, poll.totalCount, poll.matches);
      }
      if (poll.ready) {
        return poll.matches;
      }
      if (!poll.indexing && attempt >= 4) {
        break;
      }
    }

    if (latest.ready) {
      return latest.matches;
    }
  }

  const origOrder = new Map(list.map((m, idx) => [m.path, idx]));
  const prioritized = list.slice().sort((a, b) => {
    const aAct = a.path === options.activePath ? 1 : 0;
    const bAct = b.path === options.activePath ? 1 : 0;
    if (bAct !== aAct) return bAct - aAct;
    return Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite));
  });

  const concurrency = Math.max(1, Math.min(Number(options.concurrency) || 4, 4));
  const matches = [];
  let scanned = 0;
  let errorCount = 0;
  let firstError = null;

  await runWithConcurrency(
    prioritized,
    concurrency,
    async (mod) => {
      if (signal && signal.aborted) return;
      let added = false;
      try {
        const hit = await myswordCommentaryAdapter.hasEntryForPassage(mod.path, p.book, p.chapter, p.verse);
        if (hit && (!signal || !signal.aborted)) {
          matches.push({
            module: mod,
            scopeKind: hit.scopeKind,
            badge: hit.badge,
            shortLabel: hit.shortLabel,
            label: hit.label
          });
          added = true;
        }
      } catch (err) {
        errorCount++;
        if (!firstError) {
          firstError = {
            module: mod.fileName || mod.abbr || mod.path,
            message: err && err.message ? err.message : String(err)
          };
        }
      } finally {
        scanned++;
        if (onProgress && (!signal || !signal.aborted)) {
          if (added || scanned === prioritized.length || scanned % 6 === 0) {
            onProgress(scanned, prioritized.length, sortPresenceMatches(matches, origOrder));
          }
        }
      }
    },
    signal
  );

  if (signal && signal.aborted) return [];

  if (errorCount > 0) {
    appLogger.warn(
      'CMT_FILTER',
      `${errorCount} de ${prioritized.length} ${Number(prioritized.length)===1?'comentário':'comentários'} falharam ao verificar ${formatReference(p.book, p.chapter, p.verse)}`,
      { firstError }
    );
  }

  const finalSorted = sortPresenceMatches(matches, origOrder);

  if (errorCount < prioritized.length) {
    storePresenceCache(list, p.book, p.chapter, p.verse, finalSorted);
  }

  return finalSorted;
}

// FIM mysword-commentary.js

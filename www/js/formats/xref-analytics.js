import { getBookName, formatReference } from '../core/canon.js';
import { getBookGroupById, getBookShortAbbr } from './analytics-service.js';

const MAX_RESULT_CACHE = 16;
const resultCache = new Map();
const rawBookCache = new Map();
let xrefServiceModPromise = null;

// Mapa de abreviações OSIS / inglês / português para número canônico (1..66)
const BOOK_CODE_TO_ID = {
  gen: 1, gn: 1, genesis: 1, exod: 2, ex: 2, exo: 2, exodus: 2, lev: 3, lv: 3, leviticus: 3,
  num: 4, nm: 4, numbers: 4, deut: 5, dt: 5, deu: 5, deuteronomy: 5, josh: 6, js: 6, jos: 6, joshua: 6,
  judg: 7, jz: 7, jdg: 7, judges: 7, ruth: 8, rt: 8, rut: 8, '1sam': 9, '1sm': 9, '1sa': 9,
  '2sam': 10, '2sm': 10, '2sa': 10, '1kgs': 11, '1rs': 11, '1ki': 11, '1kings': 11,
  '2kgs': 12, '2rs': 12, '2ki': 12, '2kings': 12, '1chr': 13, '1cr': 13, '1ch': 13,
  '2chr': 14, '2cr': 14, '2ch': 14, ezra: 15, ed: 15, ezr: 15, neh: 16, ne: 16, nehemiah: 16,
  esth: 17, et: 17, est: 17, esther: 17, job: 18, jo18: 18, ps: 19, sl: 19, psa: 19, psalm: 19, psalms: 19,
  prov: 20, pv: 20, pro: 20, proverbs: 20, eccl: 21, ec: 21, ecc: 21, ecclesiastes: 21,
  song: 22, ct: 22, sng: 22, sos: 22, isa: 23, is: 23, isaiah: 23, jer: 24, jr: 24, jeremiah: 24,
  lam: 25, lm: 25, lamentations: 25, ezek: 26, ez: 26, ezk: 26, eze: 26, ezekiel: 26,
  dan: 27, dn: 27, daniel: 27, hos: 28, os: 28, hosea: 28, joel: 29, jl: 29, jol: 29,
  amos: 30, am: 30, amo: 30, obad: 31, ob: 31, oba: 31, obadiah: 31, jonah: 32, jn: 32, jon: 32,
  mic: 33, mq: 33, micah: 33, nah: 34, na: 34, nam: 34, nahum: 34, hab: 35, hc: 35, habakkuk: 35,
  zeph: 36, sf: 36, zep: 36, zephaniah: 36, hag: 37, ag: 37, haggai: 37, zech: 38, zc: 38, zec: 38, zechariah: 38,
  mal: 39, ml: 39, malachi: 39, matt: 40, mt: 40, mat: 40, matthew: 40, mark: 41, mc: 41, mrk: 41, mk: 41,
  luke: 42, lc: 42, luk: 42, lk: 42, john: 43, jo: 43, jhn: 43, jn43: 43, acts: 44, at: 44, act: 44,
  rom: 45, rm: 45, romans: 45, '1cor': 46, '1co': 46, '2cor': 47, '2co': 47, gal: 48, gl: 48, galatians: 48,
  eph: 49, ef: 49, ephesians: 49, phil: 50, fp: 50, php: 50, philippians: 50, col: 51, cl: 51, colossians: 51,
  '1thess': 52, '1ts': 52, '1th': 52, '2thess': 53, '2ts': 53, '2th': 53,
  '1tim': 54, '1tm': 54, '1ti': 54, '2tim': 55, '2tm': 55, '2ti': 55, titus: 56, tt: 56, tit: 56,
  phlm: 57, fm: 57, phm: 57, philemon: 57, heb: 58, hb: 58, hebrews: 58, jas: 59, tg: 59, jam: 59, james: 59,
  '1pet': 60, '1pe': 60, '1pt': 60, '2pet': 61, '2pe': 61, '2pt': 61,
  '1john': 62, '1jo': 62, '1jn': 62, '2john': 63, '2jo': 63, '2jn': 63, '3john': 64, '3jo': 64, '3jn': 64,
  jude: 65, jd: 65, jud: 65, rev: 66, ap: 66, revelation: 66
};

export function clearXrefAnalyticsCache() {
  resultCache.clear();
}

async function getXrefServiceModule() {
  if (!xrefServiceModPromise) {
    xrefServiceModPromise = import('./xref-service.js').catch(() => null);
  }
  return xrefServiceModPromise;
}

function parseBookIdToken(token) {
  if (typeof token === 'number') return token >= 1 && token <= 66 ? token : 0;
  const s = String(token || '').trim();
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return n >= 1 && n <= 66 ? n : 0;
  }
  const clean = s.toLowerCase().replace(/[^a-z0-9]/g, '');
  return BOOK_CODE_TO_ID[clean] || 0;
}

function parseTargetString(str, defaultWeight = 1) {
  const s = String(str || '').trim();
  if (!s) return null;

  // Ex.: "43:1:1", "43:1:1-3", "43.1.1", "43:1:1:120"
  const numMatch = s.match(/^(\d{1,2})[:.\-_](\d{1,3})[:.\-_](\d{1,3})(?:-\d+)?(?:[:|,;](\d+))?$/);
  if (numMatch) {
    const b = Number(numMatch[1]);
    const c = Number(numMatch[2]);
    const v = Number(numMatch[3]);
    const w = numMatch[4] ? Number(numMatch[4]) : defaultWeight;
    return b >= 1 && b <= 66 && c >= 1 ? { book: b, chapter: c, verse: Math.max(1, v), weight: Math.max(1, w || 1) } : null;
  }

  // Ex.: "John.1.1", "Gen 1:1", "1Cor 13:4-7"
  const namedMatch = s.match(/^([1-3]?\s*[A-Za-z]+)[\s.:]+(\d{1,3})[:.](\d{1,3})/);
  if (namedMatch) {
    const b = parseBookIdToken(namedMatch[1]);
    const c = Number(namedMatch[2]);
    const v = Number(namedMatch[3]);
    return b >= 1 && b <= 66 && c >= 1 ? { book: b, chapter: c, verse: Math.max(1, v), weight: defaultWeight } : null;
  }

  return null;
}

function normalizeTargetEntry(entry) {
  if (!entry) return null;
  if (typeof entry === 'string') return parseTargetString(entry, 1);

  if (Array.isArray(entry)) {
    // [toBook, toChapter, toVerse, weight?] ou ["43:1:1", weight]
    if (typeof entry[0] === 'string') {
      return parseTargetString(entry[0], Number(entry[1]) || 1);
    }
    const tb = parseBookIdToken(entry[0]);
    const tc = Number(entry[1]) || 0;
    const tv = Number(entry[2]) || 1;
    const w = Number(entry[3]) || 1;
    return tb >= 1 && tb <= 66 && tc >= 1 ? { book: tb, chapter: tc, verse: Math.max(1, tv), weight: Math.max(1, w) } : null;
  }

  if (typeof entry === 'object') {
    const w = Number(entry.votes ?? entry.weight ?? entry.w ?? entry.score ?? entry.rank) || 1;
    if (typeof entry.ref === 'string') return parseTargetString(entry.ref, w);
    if (typeof entry.to === 'string') return parseTargetString(entry.to, w);
    if (typeof entry.target === 'string') return parseTargetString(entry.target, w);
    if (Array.isArray(entry.target)) return normalizeTargetEntry(entry.target);

    const tb = parseBookIdToken(entry.book ?? entry.b ?? entry.toBook ?? entry.tb);
    const tc = Number(entry.chapter ?? entry.ch ?? entry.c ?? entry.toChapter ?? entry.tc) || 0;
    const tv = Number(entry.verse ?? entry.v ?? entry.toVerse ?? entry.tv) || 1;
    return tb >= 1 && tb <= 66 && tc >= 1 ? { book: tb, chapter: tc, verse: Math.max(1, tv), weight: Math.max(1, w) } : null;
  }
  return null;
}

async function loadRawXrefBook(bookId) {
  const b = Number(bookId) || 0;
  if (b < 1 || b > 66) return null;
  if (rawBookCache.has(b)) return rawBookCache.get(b);

  // 1. Tenta primeiro pelo xref-service.js oficial do projeto (se exportar função de livro)
  const svc = await getXrefServiceModule();
  if (svc) {
    const fnNames = [
      'loadBookCrossRefs', 'getBookCrossRefs', 'loadXrefsForBook',
      'getXrefsForBook', 'getBookXrefs', 'loadCrossRefsBook', 'getCrossRefsByBook'
    ];
    for (const fnName of fnNames) {
      if (typeof svc[fnName] === 'function') {
        try {
          const data = await svc[fnName](b);
          if (data && (typeof data === 'object' || Array.isArray(data))) {
            rawBookCache.set(b, data);
            return data;
          }
        } catch (err) { /* tenta próximo */ }
      }
    }
  }

  // 2. Fallback: tenta caminhos padrão no app Capacitor/WebView
  const pad2 = String(b).padStart(2, '0');
  const urls = [
    `./data/xrefs/${b}.json`,
    `data/xrefs/${b}.json`,
    `./data/xrefs/${pad2}.json`,
    `./data/xrefs/book-${b}.json`,
    `./data/xrefs/book_${b}.json`,
    `./assets/data/xrefs/${b}.json`
  ];

  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const json = await res.json();
      if (json) {
        rawBookCache.set(b, json);
        return json;
      }
    } catch (err) { /* tenta próximo */ }
  }

  rawBookCache.set(b, null);
  return null;
}

function unwrapBookContainer(rawJson) {
  if (!rawJson || typeof rawJson !== 'object') return rawJson;
  if (Array.isArray(rawJson)) return rawJson;
  for (const wrapperKey of ['verses', 'chapters', 'refs', 'xrefs', 'data', 'entries']) {
    if (rawJson[wrapperKey] && typeof rawJson[wrapperKey] === 'object') {
      return rawJson[wrapperKey];
    }
  }
  return rawJson;
}

function iterateBookXrefs(bookId, rawJson, callback) {
  const container = unwrapBookContainer(rawJson);
  if (!container) return;

  // Caso Array plano: [ { fromChapter, fromVerse, toBook, toChapter, toVerse, votes }, ... ] ou [ [fc, fv, tb, tc, tv, w] ]
  if (Array.isArray(container)) {
    for (const row of container) {
      if (!row) continue;
      if (Array.isArray(row) && row.length >= 5) {
        const fc = Number(row[0]) || 0;
        const fv = Number(row[1]) || 0;
        const tb = parseBookIdToken(row[2]);
        const tc = Number(row[3]) || 0;
        const tv = Number(row[4]) || 1;
        const w = Number(row[5]) || 1;
        if (fc >= 1 && fv >= 1 && tb >= 1 && tc >= 1) callback(bookId, fc, fv, tb, tc, tv, w);
      } else if (typeof row === 'object') {
        const fc = Number(row.fromChapter ?? row.chapter ?? row.c ?? row.ch) || 0;
        const fv = Number(row.fromVerse ?? row.verse ?? row.v) || 0;
        const t = normalizeTargetEntry(row.to ? row : { book: row.toBook ?? row.tb, chapter: row.toChapter ?? row.tc, verse: row.toVerse ?? row.tv, votes: row.votes ?? row.weight });
        if (fc >= 1 && fv >= 1 && t) callback(bookId, fc, fv, t.book, t.chapter, t.verse, t.weight);
      }
    }
    return;
  }

  if (typeof container !== 'object') return;

  for (const [k1, val1] of Object.entries(container)) {
    if (!val1) continue;

    // Formato chave composta: "1:1", "1.1", "1_1" -> lista de destinos
    const pairMatch = k1.match(/^(\d{1,3})[:._\-](\d{1,3})$/);
    if (pairMatch) {
      const ch = Number(pairMatch[1]);
      const v = Number(pairMatch[2]);
      const list = Array.isArray(val1) ? val1 : (Array.isArray(val1.refs) ? val1.refs : []);
      for (const item of list) {
        const t = normalizeTargetEntry(item);
        if (t) callback(bookId, ch, v, t.book, t.chapter, t.verse, t.weight);
      }
      continue;
    }

    // Formato chave completa com livro: "1:1:1" ou "01001001"
    const tripleMatch = k1.match(/^(\d{1,2})[:._\-](\d{1,3})[:._\-](\d{1,3})$/);
    if (tripleMatch) {
      const ch = Number(tripleMatch[2]);
      const v = Number(tripleMatch[3]);
      const list = Array.isArray(val1) ? val1 : [];
      for (const item of list) {
        const t = normalizeTargetEntry(item);
        if (t) callback(bookId, ch, v, t.book, t.chapter, t.verse, t.weight);
      }
      continue;
    }

    // Formato aninhado por capítulo: { "1": { "1": [...] } }
    if (/^\d{1,3}$/.test(k1) && typeof val1 === 'object' && !Array.isArray(val1)) {
      const ch = Number(k1);
      for (const [vKey, listVal] of Object.entries(val1)) {
        const v = Number(vKey) || 0;
        if (v < 1) continue;
        const list = Array.isArray(listVal) ? listVal : [];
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

  const resolvedTarget = targetScope
    ? resolveScopeSpec(targetScope)
    : resolveScopeSpec({ type: 'all' });

  const safeMaxArcs = Math.max(50, Math.min(800, Number(maxArcs) || 300));
  const cacheKey = `v2|${resolvedSource.sig}|${resolvedTarget.sig}|${filterMode}|${safeMaxArcs}`;

  if (resultCache.has(cacheKey)) {
    const hit = resultCache.get(cacheKey);
    resultCache.delete(cacheKey);
    resultCache.set(cacheKey, hit);
    return hit;
  }

  const booksToLoad = resolvedSource.books;
  const totalToLoad = booksToLoad.length;

  let loadedFilesCount = 0;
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
      loadedFilesCount++;

      iterateBookXrefs(book, json, (fb, fc, fv, tb, tc, tv, weight) => {
        if (resolvedSource.chapter > 0 && fc !== resolvedSource.chapter) return;
        if (resolvedSource.verse > 0 && fv !== resolvedSource.verse) return;
        if (!matchesTargetSpec(resolvedTarget, tb, tc)) return;

        const fromIsOT = fb <= 39;
        const toIsOT = tb <= 39;
        const isCross = fromIsOT !== toIsOT;

        if (filterMode === 'cross' && !isCross) return;
        if (filterMode === 'ot' && (!fromIsOT || !toIsOT)) return;
        if (filterMode === 'nt' && (fromIsOT || toIsOT)) return;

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
    loadedFilesCount,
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

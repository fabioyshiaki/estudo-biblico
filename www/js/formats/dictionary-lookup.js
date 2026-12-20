import { nativeBridge } from '../bridge/native-bridge.js';
import {
  myswordDictionaryAdapter,
  normalizeLookupTerm,
  buildLookupCandidates,
  normalizeDictSearchOptions
} from './mysword-dictionary.js';
import {
  isAnyMorphCode,
  isUgntMorphCode,
  expandMorphologyLookupCandidates
} from './morph-mapper.js';
import { isWikipediaModule } from './wikipedia-service.js';
import { appLogger } from '../core/logger.js';

const TERM_PRESENCE_CACHE_LIMIT = 40;
const termPresenceCache = new Map();

const BOOK_ALIAS_MAP = {
  gn: 1, gen: 1, genesis: 1,
  ex: 2, exo: 2, exod: 2, exodo: 2,
  lv: 3, lev: 3, levitico: 3,
  nm: 4, num: 4, numeros: 4,
  dt: 5, deu: 5, deut: 5, deuteronomio: 5,
  js: 6, jos: 6, josh: 6, josue: 6,
  jz: 7, jdg: 7, judg: 7, juizes: 7,
  rt: 8, rth: 8, rut: 8, ruth: 8, rute: 8,
  '1sm': 9, '1sa': 9, '1sam': 9, '1samuel': 9,
  '2sm': 10, '2sa': 10, '2sam': 10, '2samuel': 10,
  '1rs': 11, '1ki': 11, '1kgs': 11, '1reis': 11,
  '2rs': 12, '2ki': 12, '2kgs': 12, '2reis': 12,
  '1cr': 13, '1ch': 13, '1chr': 13, '1cronicas': 13,
  '2cr': 14, '2ch': 14, '2chr': 14, '2cronicas': 14,
  ed: 15, ezr: 15, ezra: 15, esdras: 15,
  ne: 16, neh: 16, neemias: 16,
  et: 17, est: 17, esth: 17, ester: 17,
  jo_at: 18, job: 18,
  sl: 19, ps: 19, psa: 19, sal: 19, salmo: 19, salmos: 19,
  pv: 20, pr: 20, pro: 20, prov: 20, proverbios: 20,
  ec: 21, ecc: 21, eccl: 21, eclesiastes: 21,
  ct: 22, sng: 22, son: 22, cant: 22, cantares: 22, canticos: 22,
  is: 23, isa: 23, isaias: 23,
  jr: 24, jer: 24, jeremias: 24,
  lm: 25, lam: 25, lamentacoes: 25,
  ez: 26, eze: 26, ezek: 26, ezequiel: 26,
  dn: 27, dan: 27, daniel: 27,
  os: 28, hos: 28, oseias: 28,
  jl: 29, joe: 29, joel: 29,
  am: 30, amo: 30, amos: 30,
  ob: 31, oba: 31, obad: 31, obadias: 31, ab: 31, abdias: 31,
  jn: 32, jon: 32, jonas: 32, jonah: 32,
  mq: 33, mic: 33, miqueias: 33,
  na: 34, nah: 34, naum: 34,
  hc: 35, hab: 35, habacuque: 35,
  sf: 36, zep: 36, zeph: 36, sofonias: 36,
  ag: 37, hag: 37, ageu: 37,
  zc: 38, zec: 38, zech: 38, zacarias: 38,
  ml: 39, mal: 39, malaquias: 39,
  mt: 40, mat: 40, matt: 40, mateus: 40,
  mc: 41, mr: 41, mar: 41, mrk: 41, mark: 41, marcos: 41,
  lc: 42, lu: 42, luk: 42, luke: 42, lucas: 42,
  jo: 43, joh: 43, jhn: 43, john: 43, joao: 43,
  at: 44, act: 44, acts: 44, atos: 44,
  rm: 45, ro: 45, rom: 45, romanos: 45,
  '1co': 46, '1cor': 46, '1corintios': 46,
  '2co': 47, '2cor': 47, '2corintios': 47,
  gl: 48, ga: 48, gal: 48, galatas: 48,
  ef: 49, eph: 49, efesios: 49,
  fp: 50, php: 50, phil: 50, filipenses: 50,
  cl: 51, col: 51, colossenses: 51,
  '1ts': 52, '1th': 52, '1thess': 52, '1tessalonicenses': 52,
  '2ts': 53, '2th': 53, '2thess': 53, '2tessalonicenses': 53,
  '1tm': 54, '1ti': 54, '1tim': 54, '1timoteo': 54,
  '2tm': 55, '2ti': 55, '2tim': 55, '2timoteo': 55,
  tt: 56, tit: 56, titus: 56, tito: 56,
  fm: 57, phm: 57, phlm: 57, flm: 57, filemom: 57, filemon: 57,
  hb: 58, heb: 58, hebreus: 58,
  tg: 59, jas: 59, jam: 59, tiago: 59,
  '1pe': 60, '1pt': 60, '1pet': 60, '1pedro': 60,
  '2pe': 61, '2pt': 61, '2pet': 61, '2pedro': 61,
  '1jo': 62, '1jn': 62, '1joh': 62, '1joao': 62,
  '2jo': 63, '2jn': 63, '2joh': 63, '2joao': 63,
  '3jo': 64, '3jn': 64, '3joh': 64, '3joao': 64,
  jd: 65, jud: 65, jude: 65, judas: 65,
  ap: 66, rev: 66, apoc: 66, apocalipse: 66,
  tb: 67, tob: 67, tobias: 67,
  jt: 68, jdt: 68, judite: 68,
  sb: 69, sab: 69, sabedoria: 69,
  eclo: 70, sir: 70, eclesiastico: 70, siracida: 70,
  br: 71, bar: 71, baruc: 71, baruque: 71,
  '1mc': 72, '1mac': 72, '1macabeus': 72,
  '2mc': 73, '2mac': 73, '2macabeus': 73
};

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function isLocalSqliteDictionary(mod) {
  return Boolean(mod && mod.path && !isWikipediaModule(mod) && !mod.isVirtualDictionary);
}

function preserveOrNormalizeTerm(rawTerm) {
  const raw = String(rawTerm || '').trim();
  if (!raw) return '';
  if (isUgntMorphCode(raw)) return raw.replace(/·/g, '.').toUpperCase();
  return normalizeLookupTerm(raw);
}

function getModuleMetaHay(mod) {
  return normalizeAscii(
    `${(mod && mod.abbr) || ''} ${(mod && mod.title) || ''} ${(mod && mod.fileName) || ''} ${(mod && mod.description) || ''}`
  );
}

function isStrongDictionaryModule(mod) {
  if (!mod) return false;
  if (mod.hasStrongs) return true;
  const hay = getModuleMetaHay(mod);
  return /\bstrongs?\b|\bsec\b/.test(hay);
}

function isNonStrongNumericDictionary(mod) {
  if (!mod || isStrongDictionaryModule(mod)) return false;
  const hay = getModuleMetaHay(mod);
  return /\btwot\b|theological wordbook|\bgk\b|goodrick|kohlenberger|\bgesenius\b|louw.?nida|\btdnt\b/.test(hay);
}

export function clearDictionaryLookupCache() {
  termPresenceCache.clear();
}

function selectTargetDictionaries(dictionaries, opts) {
  const list = (Array.isArray(dictionaries) ? dictionaries : []).filter(isLocalSqliteDictionary);
  if (!opts.favoritesOnly) return list;
  return list.filter((m) => Boolean(m && m.isFavorite));
}

function buildOptionsSignature(opts) {
  return [
    opts.matchMode,
    opts.accentSensitive ? '1' : '0',
    opts.caseSensitive ? '1' : '0',
    opts.searchBody ? '1' : '0',
    opts.searchAltWords ? '1' : '0',
    opts.exactPhrase ? '1' : '0',
    opts.favoritesOnly ? '1' : '0'
  ].join('');
}

function buildPresenceCacheKey(targetDicts, cleanTerm, opts) {
  const termKey = opts.caseSensitive ? cleanTerm : cleanTerm.toLowerCase();
  const sig = targetDicts
    .map((m) => m.path)
    .sort()
    .join('|');
  return `${termKey}::${buildOptionsSignature(opts)}::${sig}`;
}

function sortPresenceMatches(list, origOrderMap) {
  const matchPriority = { exact: 0, prefix: 1, title: 2, body: 3 };
  return list.slice().sort((a, b) => {
    const favDiff = Number(Boolean(b.module && b.module.isFavorite)) - Number(Boolean(a.module && a.module.isFavorite));
    if (favDiff !== 0) return favDiff;

    const pa = matchPriority[a.matchType] ?? 9;
    const pb = matchPriority[b.matchType] ?? 9;
    if (pa !== pb) return pa - pb;

    const ia = origOrderMap.has(a.module.path) ? origOrderMap.get(a.module.path) : 999999;
    const ib = origOrderMap.has(b.module.path) ? origOrderMap.get(b.module.path) : 999999;
    return ia - ib;
  });
}

function storePresenceCache(targets, cleanTerm, opts, finalSorted) {
  const cacheKey = buildPresenceCacheKey(targets, cleanTerm, opts);
  if (termPresenceCache.size >= TERM_PRESENCE_CACHE_LIMIT) {
    const oldestKey = termPresenceCache.keys().next().value;
    if (oldestKey !== undefined) termPresenceCache.delete(oldestKey);
  }
  termPresenceCache.set(
    cacheKey,
    finalSorted.map((item) => ({
      path: item.module.path,
      word: item.word,
      matchType: item.matchType
    }))
  );
}

function buildNativeQueryCandidates(cleanTerm) {
  const out = [];
  const seen = new Set();
  const push = (val) => {
    const s = String(val || '').trim();
    if (!s) return;
    const k = s.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    out.push(s);
  };

  push(cleanTerm);
  if (isAnyMorphCode(cleanTerm)) {
    for (const m of expandMorphologyLookupCandidates(cleanTerm).slice(0, 12)) {
      push(m);
    }
  } else {
    for (const c of buildLookupCandidates(cleanTerm, { accentSensitive: false }).slice(0, 12)) {
      push(c);
    }
  }
  return out.slice(0, 16);
}

function hydrateNativeTermMatches(targets, rawMatches) {
  const list = Array.isArray(targets) ? targets : [];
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
    hydrated.push({
      module: mod,
      word: String(item.word || '').trim(),
      matchType: item.matchType === 'exact' ? 'exact' : 'title'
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

export function getCachedDictionariesWithTerm(dictionaries, rawTerm, options = {}) {
  const clean = preserveOrNormalizeTerm(rawTerm);
  if (!clean) return null;

  const opts = normalizeDictSearchOptions(options);
  const targets = selectTargetDictionaries(dictionaries, opts);
  if (!targets.length) return [];

  const key = buildPresenceCacheKey(targets, clean, opts);
  if (!termPresenceCache.has(key)) return null;

  const cached = termPresenceCache.get(key);
  const byPath = new Map(targets.map((m) => [m.path, m]));
  const origOrder = new Map(targets.map((m, idx) => [m.path, idx]));

  const hydrated = cached
    .map((item) => {
      const freshMod = byPath.get(item.path);
      if (!freshMod) return null;
      return {
        module: freshMod,
        word: item.word,
        matchType: item.matchType
      };
    })
    .filter(Boolean);

  return sortPresenceMatches(hydrated, origOrder);
}

/**
 * Consulta instantânea (~1–5 ms) no índice global SQLite nativo (DictionaryIndexDb).
 * Se o índice já estiver pronto, grava no cache em memória e devolve a lista completa.
 */
export async function queryNativeDictionariesWithTerm(dictionaries, rawTerm, options = {}) {
  const clean = preserveOrNormalizeTerm(rawTerm);
  const opts = normalizeDictSearchOptions(options);
  const targets = selectTargetDictionaries(dictionaries, opts);

  if (!clean || !targets.length) {
    return { supported: true, ready: true, indexing: false, indexedCount: 0, totalCount: 0, matches: [] };
  }
  if (!nativeBridge.isNative() || typeof nativeBridge.queryDictionaryTerm !== 'function') {
    return { supported: false, ready: false, indexing: false, indexedCount: 0, totalCount: targets.length, matches: [] };
  }

  try {
    const candidates = buildNativeQueryCandidates(clean);
    const res = await nativeBridge.queryDictionaryTerm(clean, candidates);
    if (!res || !Array.isArray(res.matches)) {
      return { supported: false, ready: false, indexing: false, indexedCount: 0, totalCount: targets.length, matches: [] };
    }

    const hydrated = hydrateNativeTermMatches(targets, res.matches);
    const totalCount = Math.min(Number(res.totalCount) || targets.length, targets.length);
    const indexedCount = res.ready ? totalCount : Math.min(totalCount, Number(res.indexedCount) || 0);

    if (res.ready) {
      storePresenceCache(targets, clean, opts, hydrated);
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
    appLogger.warn('DICT_INDEX', 'Índice nativo de dicionários indisponível; usando varredura de contingência', err);
    return { supported: false, ready: false, indexing: false, indexedCount: 0, totalCount: targets.length, matches: [] };
  }
}

export function detectLookupKind(rawTerm) {
  const raw = String(rawTerm || '').trim();
  if (!raw) return 'term';
  if (isAnyMorphCode(raw)) return 'morph';

  const clean = normalizeLookupTerm(raw);
  if (!clean) return 'term';
  if (/^[GH]\s*0*\d+[a-z]?$/i.test(clean)) return 'strong';
  if (isAnyMorphCode(clean)) return 'morph';
  if (/^\d{1,2}\.\d{1,3}$/.test(clean)) return 'louwnida';
  return 'term';
}

export function scoreDictionaryForQuery(mod, rawTerm, options = {}) {
  const hay = getModuleMetaHay(mod);
  const clean = preserveOrNormalizeTerm(rawTerm);
  const kind = detectLookupKind(clean);
  const hint = normalizeAscii(options.moduleHint || '').trim();
  const strongMod = isStrongDictionaryModule(mod);
  const nonStrongNumeric = isNonStrongNumericDictionary(mod);

  let score = 0;

  if (hint) {
    if (hint === 'morph') {
      if (/morph|morf|robinson|rmac|pars|gram/.test(hay)) {
        score += 140;
      }
    } else if (hint === 'strong') {
      if (strongMod) {
        score += 140;
      }
    } else if (hay.includes(hint)) {
      score += 120;
    }
  }

  if (options.activePath && mod.path === options.activePath) {
    // Em buscas Strong, só prioriza o dicionário ativo se ele realmente for um dicionário Strong
    if (kind !== 'strong' || strongMod) {
      score += 25;
    }
  }

  if (mod.isFavorite) {
    score += 12;
  }

  if (kind === 'strong') {
    const isHebrew = /^H/i.test(clean);
    const isGreek = /^G/i.test(clean);

    if (strongMod) {
      score += 100;
      if (isHebrew && /hebr|bdb|\bat\b|antigo/.test(hay)) score += 30;
      if (isGreek && /greg|greek|thayer|mounce|bdag|\bnt\b|novo/.test(hay)) score += 30;
    } else if (nonStrongNumeric) {
      // Impede que TWOT, GK, Gesenius ou Louw-Nida capturem códigos Strong por número puro
      score -= 220;
    } else {
      score -= 80;
    }
  } else if (kind === 'morph') {
    if (/morph|morf|robinson|rmac|pars|gram/.test(hay)) score += 120;
    if (/dicionario de morfologia/.test(hay)) score += 40;
  } else if (kind === 'louwnida') {
    if (/louw|nida|domain|dominio/.test(hay)) score += 85;
  } else {
    if (/morph|morf|robinson|rmac/.test(hay)) score -= 25;
    if (/port|pt|br|biblic|enciclop|teolog|champlin|vine|wycliffe|dicion/.test(hay)) score += 18;
  }

  return score;
}

export function rankDictionariesForQuery(dictionaries, rawTerm, options = {}) {
  const list = Array.isArray(dictionaries) ? dictionaries.slice() : [];
  return list
    .map((mod) => ({
      mod,
      score: scoreDictionaryForQuery(mod, rawTerm, options)
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return String(a.mod.abbr || a.mod.title || '').localeCompare(
        String(b.mod.abbr || b.mod.title || ''),
        'pt-BR'
      );
    })
    .map((item) => item.mod);
}

export function parseBibleReference(rawRef) {
  const txt = String(rawRef || '').trim().replace(/^b\s*/i, '');
  if (!txt) return null;

  const numMatch = /^(\d{1,2})\s*[.:]\s*(\d{1,3})(?:\s*[.:]\s*(\d{1,3}))?/.exec(txt);
  if (numMatch) {
    const book = Number(numMatch[1]);
    const chapter = Number(numMatch[2]);
    const verse = Number(numMatch[3]) || 1;
    if (book >= 1 && book <= 73 && chapter >= 1) {
      return { book, chapter, verse };
    }
  }

  const textMatch = /^([123]?\s*[A-Za-zÀ-ÿ]{2,20})\.?\s+(\d{1,3})(?:\s*[:.]\s*(\d{1,3}))?/.exec(txt);
  if (!textMatch) return null;

  const rawBook = textMatch[1].trim();
  const chapter = Number(textMatch[2]);
  const verse = Number(textMatch[3]) || 1;
  if (!Number.isFinite(chapter) || chapter < 1) return null;

  if (/^J[óÓ]$/.test(rawBook)) {
    return { book: 18, chapter, verse };
  }

  const key = normalizeAscii(rawBook).replace(/\s+/g, '');
  const book = BOOK_ALIAS_MAP[key];
  if (!book) return null;

  return { book, chapter, verse };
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

export async function findDictionariesWithTerm(dictionaries, rawTerm, options = {}) {
  const clean = preserveOrNormalizeTerm(rawTerm);
  const opts = normalizeDictSearchOptions(options);
  const targets = selectTargetDictionaries(dictionaries, opts);
  if (!clean || !targets.length) return [];

  const signal = options.signal || null;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;

  const cached = getCachedDictionariesWithTerm(dictionaries, clean, opts);
  if (cached) {
    if (onProgress && (!signal || !signal.aborted)) {
      onProgress(targets.length, targets.length, cached);
    }
    return cached;
  }

  // 1. Caminho principal: índice SQLite nativo único (instantâneo quando pronto; acompanha a 1ª indexação)
  const nativeFirst = await queryNativeDictionariesWithTerm(dictionaries, clean, opts);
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

    if (!nativeFirst.indexing && typeof nativeBridge.syncDictionaryIndex === 'function') {
      nativeBridge.syncDictionaryIndex().catch(() => {});
    }

    let latest = nativeFirst;
    for (let attempt = 0; attempt < 300; attempt++) {
      await sleepAbortable(220, signal);
      if (signal && signal.aborted) return [];

      const poll = await queryNativeDictionariesWithTerm(dictionaries, clean, opts);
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

  // 2. Fallback para navegador Web ou builds sem o índice nativo compilado
  const origOrder = new Map(targets.map((m, idx) => [m.path, idx]));
  const ranked = rankDictionariesForQuery(targets, clean, {
    activePath: options.activePath || '',
    moduleHint: options.moduleHint || ''
  });

  const morphTerms = isAnyMorphCode(clean)
    ? expandMorphologyLookupCandidates(clean).slice(0, 6)
    : [clean];

  const concurrency = Math.max(1, Math.min(Number(options.concurrency) || 4, 6));
  const matches = [];
  let scanned = 0;
  let errorCount = 0;
  let firstError = null;

  await runWithConcurrency(
    ranked,
    concurrency,
    async (mod) => {
      if (signal && signal.aborted) return;
      let added = false;

      try {
        let hit = null;
        for (const candidateTerm of morphTerms) {
          if (signal && signal.aborted) return;
          hit = await myswordDictionaryAdapter.findQuickMatch(mod.path, candidateTerm, opts);
          if (hit) break;
        }
        if (hit && (!signal || !signal.aborted)) {
          matches.push({
            module: mod,
            word: hit.word,
            matchType: hit.matchType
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
          if (added || scanned === ranked.length || scanned % 6 === 0) {
            onProgress(scanned, ranked.length, sortPresenceMatches(matches, origOrder));
          }
        }
      }
    },
    signal
  );

  if (signal && signal.aborted) return [];

  if (errorCount > 0) {
    appLogger.warn(
      'DICT_FILTER',
      `${errorCount} de ${ranked.length} ${Number(ranked.length)===1?'dicionário':'dicionários'} falharam ao verificar "${clean}"`,
      { firstError, options: opts }
    );
  }

  const finalSorted = sortPresenceMatches(matches, origOrder);

  if (errorCount < ranked.length) {
    storePresenceCache(targets, clean, opts, finalSorted);
  }

  return finalSorted;
}

export async function lookupExactAcrossDictionaries(dictionaries, rawTerm, options = {}) {
  const opts = normalizeDictSearchOptions(options);
  const rawClean = String(rawTerm || '').trim();
  const kind = detectLookupKind(rawClean);
  const isStrongQuery = kind === 'strong' || normalizeAscii(options.moduleHint || '') === 'strong';
  const isMorph = isAnyMorphCode(rawClean) || normalizeAscii(options.moduleHint || '') === 'morph';
  const morphTerms = isMorph ? expandMorphologyLookupCandidates(rawClean) : [];

  if (!morphTerms.length) {
    const candidates = buildLookupCandidates(rawTerm, { accentSensitive: opts.accentSensitive });
    if (!candidates.length) return null;
  }

  const localAll = (Array.isArray(dictionaries) ? dictionaries : []).filter(isLocalSqliteDictionary);
  const targets = selectTargetDictionaries(localAll, opts);
  const pool = targets.length ? targets : localAll;
  if (!pool.length) return null;

  const ranked = rankDictionariesForQuery(pool, rawClean, options);
  const signal = options.signal || null;
  const termsToTry = morphTerms.length ? morphTerms : [rawTerm];

  let errorCount = 0;
  let firstError = null;

  // Lote A13a: com 158 dicionários, consultar um a um em série é
  // lento e consultar todos de uma vez inunda a ponte nativa.
  // Lotes com concorrência limitada (padrão 6) e curto-circuito:
  // achou verbete num lote, os lotes seguintes nem são consultados.
  // A prioridade continua a do ranking: dentro do lote vence o
  // dicionário mais bem colocado, não o que respondeu primeiro.
  // O signal é conferido antes de cada lote e de cada consulta;
  // consulta já em voo na ponte termina sozinha e é descartada.
  const concurrency = Math.max(1, Math.min(Number(options.concurrency) || 6, 8));
  const eligible = ranked.filter(
    (mod) => !(isStrongQuery && isNonStrongNumericDictionary(mod)));

  async function lookupInModule(mod) {
    const strongMod = isStrongDictionaryModule(mod);
    for (const candidateTerm of termsToTry) {
      if (signal && signal.aborted) return null;
      try {
        const entry = await myswordDictionaryAdapter.getEntry(mod.path, candidateTerm, opts);
        if (entry) {
          // Bloqueia falso positivo de número puro (ex.: H430 -> 430) em dicionários que não são Strong
          const wordStr = String(entry.word || '').trim();
          if (isStrongQuery && !strongMod && /^\d+[a-z]?$/i.test(wordStr)) {
            continue;
          }
          return {
            module: mod,
            entry,
            matchedCode: candidateTerm,
            originalCode: rawClean
          };
        }
      } catch (err) {
        errorCount++;
        if (!firstError) {
          firstError = {
            module: mod.fileName || mod.abbr || mod.path,
            message: err && err.message ? err.message : String(err)
          };
        }
        break;
      }
    }
    return null;
  }

  for (let start = 0; start < eligible.length; start += concurrency) {
    if (signal && signal.aborted) return null;
    const batch = eligible.slice(start, start + concurrency);
    const results = await Promise.all(batch.map(lookupInModule));
    if (signal && signal.aborted) return null;
    const hit = results.find((r) => r);
    if (hit) return hit;
  }

  if (errorCount > 0) {
    appLogger.warn(
      'DICT_LOOKUP',
      `Falha em ${errorCount} ${Number(errorCount)===1?'dicionário':'dicionários'} ao buscar verbete exato "${rawTerm}"`,
      { firstError, options: opts }
    );
  }
  return null;
}

export async function searchAcrossDictionaries(dictionaries, rawQuery, options = {}) {
  const clean = preserveOrNormalizeTerm(rawQuery);
  if (!clean) return [];

  const opts = normalizeDictSearchOptions(options);
  const targets = selectTargetDictionaries(dictionaries, opts);
  if (!targets.length) return [];

  const ranked = rankDictionariesForQuery(targets, clean, options);
  const morphTerms = isAnyMorphCode(clean)
    ? expandMorphologyLookupCandidates(clean).slice(0, 4)
    : [clean];

  const perDictLimit = Math.max(1, Math.min(Number(options.perDictLimit) || 3, 12));
  const maxTotal = Math.max(10, Math.min(Number(options.maxTotal) || 60, 150));
  const concurrency = Math.max(1, Math.min(Number(options.concurrency) || 4, 6));
  const signal = options.signal || null;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;

  const collected = [];
  let scanned = 0;
  let errorCount = 0;
  let firstError = null;

  await runWithConcurrency(
    ranked,
    concurrency,
    async (mod, rankIdx) => {
      if (signal && signal.aborted) return;
      if (collected.length >= maxTotal && !options.scanAllEvenFull) return;

      try {
        let hits = [];
        for (const qTerm of morphTerms) {
          if (signal && signal.aborted) return;
          hits = await myswordDictionaryAdapter.searchEntries(mod.path, qTerm, {
            ...opts,
            limit: perDictLimit
          });
          if (hits.length) break;
        }
        for (const hit of hits) {
          collected.push({
            module: mod,
            rankIdx,
            word: hit.word,
            matchType: hit.matchType,
            snippet: hit.snippet,
            snippetHtml: hit.snippetHtml || ''
          });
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
          onProgress(scanned, ranked.length, collected.length);
        }
      }
    },
    signal
  );

  if (signal && signal.aborted) return [];

  if (errorCount > 0) {
    appLogger.warn(
      'DICT_SEARCH_ALL',
      `${errorCount} de ${ranked.length} ${Number(ranked.length)===1?'dicionário':'dicionários'} falharam ao buscar "${clean}"`,
      { firstError, options: opts }
    );
  }

  const matchPriority = { exact: 0, prefix: 1, title: 2, body: 3 };
  collected.sort((a, b) => {
    const pa = matchPriority[a.matchType] ?? 9;
    const pb = matchPriority[b.matchType] ?? 9;
    if (pa !== pb) return pa - pb;
    if (a.rankIdx !== b.rankIdx) return a.rankIdx - b.rankIdx;
    return a.word.localeCompare(b.word, 'pt-BR');
  });

  return collected.slice(0, maxTotal);
}

// FIM dictionary-lookup.js

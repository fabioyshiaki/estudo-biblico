import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import { getAdapterForModule } from './format-registry.js';
import {
  formatSacredDisplayWord,
  getBookGroupById,
  getBookShortAbbr,
  normalizeWordKey
} from './analytics-service.js';

const MAX_CACHE = 14;
const coocCache = new Map();
export function clearCooccurrenceCache() { coocCache.clear(); strongCache.clear(); }
const strongCache = new Map();

const BASE_STOPWORDS = new Set([
  'a', 'ao', 'aos', 'as', 'ate', 'com', 'como', 'contra', 'da', 'das', 'de', 'dela',
  'delas', 'dele', 'deles', 'desde', 'do', 'dos', 'e', 'ela', 'elas', 'ele', 'eles',
  'em', 'entre', 'era', 'eram', 'essa', 'essas', 'esse', 'esses', 'esta', 'estao',
  'estas', 'este', 'estes', 'eu', 'foi', 'for', 'foram', 'fosse', 'ha', 'havia',
  'isso', 'isto', 'ja', 'la', 'lhe', 'lhes', 'lo', 'mais', 'mas', 'me', 'mesmo',
  'meu', 'meus', 'minha', 'minhas', 'muito', 'muitos', 'na', 'nao', 'nas', 'nem',
  'no', 'nos', 'nossa', 'nossas', 'nosso', 'nossos', 'num', 'numa', 'o', 'os', 'ou',
  'para', 'pela', 'pelas', 'pelo', 'pelos', 'perante', 'pois', 'por', 'porque',
  'qual', 'quais', 'quando', 'quanto', 'que', 'quem', 'se', 'seja', 'sejam', 'sem',
  'sendo', 'ser', 'sera', 'serao', 'seu', 'seus', 'so', 'sobre', 'somos', 'sou',
  'sua', 'suas', 'tambem', 'tao', 'te', 'tem', 'tendo', 'ter', 'tera', 'teu', 'teus',
  'teve', 'tinha', 'toda', 'todas', 'todo', 'todos', 'tu', 'tua', 'tuas', 'tudo',
  'um', 'uma', 'umas', 'uns', 'vai', 'vao', 'vos', 'vossa', 'vossas', 'vosso', 'vossos'
]);

const THEMATIC_STOPWORDS = new Set([
  'agora', 'ainda', 'ali', 'antes', 'aqui', 'assim', 'bem', 'cada', 'coisa', 'coisas',
  'dali', 'depois', 'dia', 'dias', 'digo', 'disse', 'disseram', 'diz', 'dizendo',
  'dizer', 'entao', 'estava', 'estavam', 'fala', 'falando', 'falar', 'falou', 'faz',
  'fazendo', 'fazer', 'fez', 'ficou', 'fizeram', 'fui', 'grande', 'grandes', 'haver',
  'hoje', 'homem', 'homens', 'ir', 'isto', 'logo', 'lugar', 'maneira', 'meio', 'modo',
  'ninguem', 'outro', 'outros', 'outra', 'outras', 'parte', 'pode', 'podem', 'poder',
  'porquanto', 'portanto', 'possa', 'povo', 'primeiro', 'proprio', 'quase', 'respondeu',
  'sabe', 'saber', 'saiu', 'segundo', 'sempre', 'senao', 'sido', 'tempo', 'ter', 'terra',
  'tivesse', 'toda', 'tomou', 'tornou', 'trouxe', 'veio', 'vendo', 'ver', 'vez', 'vezes',
  'vieram', 'vim', 'vir', 'viu', 'vos'
]);

function isStopwordKey(key, { thematicFocus = true } = {}) {
  if (!key) return true;
  if (BASE_STOPWORDS.has(key)) return true;
  if (thematicFocus && THEMATIC_STOPWORDS.has(key)) return true;
  return false;
}

export const COOCCURRENCE_PRESETS = [
  'graça, fé, amor',
  'lei, pecado, justiça',
  'pastor, ovelha, rebanho',
  'aliança, promessa',
  'fé + obras',
  'luz, trevas',
  'espírito, vida'
];

export const STRONG_PRESETS = [
  { code: 'G5485', label: 'G5485 (Charis / Graça)' },
  { code: 'G26', label: 'G26 (Agape / Amor)' },
  { code: 'G4102', label: 'G4102 (Pistis / Fé)' },
  { code: 'H7307', label: 'H7307 (Ruach / Espírito)' },
  { code: 'H2617', label: 'H2617 (Chesed / Misericórdia)' },
  { code: 'H7965', label: 'H7965 (Shalom / Paz)' }
];

function decodeEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function extractPlainVerse(verseObj) {
  if (!verseObj) return '';
  const rawHtml = String(verseObj.html || verseObj.text || '').trim();
  if (!rawHtml) return '';

  const withoutLex = rawHtml
    .replace(/<(?:span|a|button)\b[^>]*\bdata-(?:strong|morph|ln|bdb|twot|gk|hgk)\b[^>]*>[\s\S]*?<\/(?:span|a|button)>/gi, '')
    .replace(/<button\b[^>]*class="[^"]*v-fn-btn[^"]*"[^>]*>[\s\S]*?<\/button>/gi, '')
    .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '');

  return decodeEntities(
    withoutLex
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/?(?:p|div|li|h[1-6]|tr|td|th)\b[^>]*>/gi, ' ')
      .replace(/<[^>]*>/g, '')
  )
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseQueryTerms(rawTerm) {
  const clean = String(rawTerm || '').trim();
  if (!clean) return { mode: 'OR', rawTerms: [], keyList: [], keySet: new Set() };

  const isAnd = clean.includes('+');
  const rawParts = clean
    .split(isAnd ? /\+/ : /[,;|]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const keyList = [];
  const rawTerms = [];
  const keySet = new Set();

  for (const part of rawParts) {
    const k = normalizeWordKey(part);
    if (!k || keySet.has(k)) continue;
    keySet.add(k);
    keyList.push(k);
    rawTerms.push(part);
  }

  return {
    mode: isAnd && keyList.length > 1 ? 'AND' : 'OR',
    rawTerms,
    keyList,
    keySet
  };
}

async function getBooksCached(bible, adapter) {
  const cached = store.getCachedBooks(bible.path);
  if (Array.isArray(cached) && cached.length) return cached;
  const books = await adapter.getAvailableBooks(bible.path);
  if (Array.isArray(books) && books.length) store.setCachedBooks(bible.path, books);
  return Array.isArray(books) ? books : [];
}

async function getChaptersCached(bible, adapter, bookId) {
  const cached = store.getCachedChapters(bible.path, bookId);
  if (Array.isArray(cached) && cached.length) return cached;
  const chapters = await adapter.getChaptersForBook(bible.path, bookId);
  if (Array.isArray(chapters) && chapters.length) store.setCachedChapters(bible.path, bookId, chapters);
  return Array.isArray(chapters) ? chapters : [];
}

async function resolveScopeTasks(bible, adapter, scope) {
  const availableBooks = await getBooksCached(bible, adapter);
  const availSet = new Set(availableBooks.map(Number));
  const type = scope && scope.type ? scope.type : 'group';

  let bookList = [];
  let label = '';

  if (type === 'book') {
    const b = Number(scope.book) || availableBooks[0] || 1;
    bookList = availSet.has(b) ? [b] : [];
    label = getBookName(b);
  } else {
    const grp = getBookGroupById((scope && scope.groupId) || 'nt');
    bookList = grp.books.filter((b) => availSet.has(b));
    label = grp.label;
  }

  const tasks = [];
  for (const b of bookList) {
    const chapters = await getChaptersCached(bible, adapter, b);
    for (const ch of chapters) {
      tasks.push({ book: b, chapter: Number(ch) });
    }
  }

  return { label, tasks };
}

/**
 * Rede de Coocorrência Semântica (suporta 1 palavra ou grupo de palavras nos modos OU e E)
 */
export async function analyzeWordCooccurrence({
  bible = null,
  term = 'graça',
  scope = { type: 'group', groupId: 'nt' },
  windowRadius = 2,
  filterStopwords = true,
  thematicFocus = true,
  maxNeighbors = 24,
  onProgress = null,
  signal = null
} = {}) {
  const activeBible = bible || store.getActiveBible();
  if (!activeBible) throw new Error('Nenhuma Bíblia ativa para analisar.');

  const adapter = getAdapterForModule(activeBible);
  if (!adapter) throw new Error('Adaptador da Bíblia ativa indisponível.');

  const parsed = parseQueryTerms(term);
  if (!parsed.keyList.length) {
    throw new Error('Digite pelo menos uma palavra ou grupo (ex.: graça, fé, paz).');
  }

  const radius = Math.max(0, Math.min(8, Number(windowRadius) || 0));
  const scopeSig = scope.type === 'book' ? `bk:${scope.book}` : `gr:${scope.groupId || 'nt'}`;
  const cacheKey = `grp2|${activeBible.path}|${scopeSig}|${parsed.mode}|${parsed.keyList.join(',')}|r${radius}`;

  if (coocCache.has(cacheKey)) {
    const hit = coocCache.get(cacheKey);
    coocCache.delete(cacheKey);
    coocCache.set(cacheKey, hit);
    return hit;
  }

  const resolved = await resolveScopeTasks(activeBible, adapter, scope);
  const totalChapters = resolved.tasks.length;
  if (!totalChapters) throw new Error('Nenhum capítulo disponível neste escopo.');

  const neighborMap = new Map();
  let anchorVerseCount = 0;
  let totalVerses = 0;

  const BATCH = 6;
  for (let i = 0; i < totalChapters; i += BATCH) {
    if (signal && signal.aborted) throw new Error('Análise cancelada.');

    const batch = resolved.tasks.slice(i, i + BATCH);
    const batchRes = await Promise.all(
      batch.map((t) =>
        adapter
          .getChapterVerses(activeBible.path, t.book, t.chapter, { showStrongs: false, showMorph: false })
          .then((verses) => ({ book: t.book, chapter: t.chapter, verses: Array.isArray(verses) ? verses : [] }))
          .catch(() => ({ book: t.book, chapter: t.chapter, verses: [] }))
      )
    );

    if (signal && signal.aborted) throw new Error('Análise cancelada.');

    for (const chObj of batchRes) {
      const { book, chapter, verses } = chObj;
      const tokenizedVerses = [];

      for (const v of verses) {
        const vNum = Number(v && v.verse) || 0;
        if (!vNum) continue;
        totalVerses++;

        const plain = extractPlainVerse(v);
        const rawTokens = plain ? (plain.match(/[\p{L}]+(?:-[\p{L}]+)*/gu) || []) : [];
        const tokenKeys = new Set();
        const displayMap = new Map();

        for (const tok of rawTokens) {
          if (tok.length < 2) continue;
          const k = normalizeWordKey(tok);
          if (!k) continue;
          tokenKeys.add(k);
          let counts = displayMap.get(k);
          if (!counts) {
            counts = new Map();
            displayMap.set(k, counts);
          }
          counts.set(tok, (counts.get(tok) || 0) + 1);
        }

        tokenizedVerses.push({ verse: vNum, plain, tokenKeys, displayMap });
      }

      for (let idx = 0; idx < tokenizedVerses.length; idx++) {
        const cur = tokenizedVerses[idx];
        const startIdx = Math.max(0, idx - radius);
        const endIdx = Math.min(tokenizedVerses.length - 1, idx + radius);

        let isAnchor = false;
        if (parsed.mode === 'OR') {
          for (const qk of parsed.keyList) {
            if (cur.tokenKeys.has(qk)) {
              isAnchor = true;
              break;
            }
          }
        } else {
          if (cur.tokenKeys.has(parsed.keyList[0])) {
            const winKeys = new Set();
            for (let w = startIdx; w <= endIdx; w++) {
              for (const tk of tokenizedVerses[w].tokenKeys) winKeys.add(tk);
            }
            isAnchor = parsed.keyList.every((qk) => winKeys.has(qk));
          }
        }

        if (!isAnchor) continue;
        anchorVerseCount++;

        const seenInWindow = new Set();
        for (let w = startIdx; w <= endIdx; w++) {
          const vItem = tokenizedVerses[w];
          for (const tk of vItem.tokenKeys) {
            if (parsed.keySet.has(tk)) continue;
            if (seenInWindow.has(tk)) continue;
            if (filterStopwords && isStopwordKey(tk, { thematicFocus })) continue;
            if (tk.length < 3) continue;

            seenInWindow.add(tk);
            let rec = neighborMap.get(tk);
            if (!rec) {
              rec = {
                key: tk,
                displayCounts: new Map(),
                count: 0,
                samples: []
              };
              neighborMap.set(tk, rec);
            }
            rec.count += 1;
            const vCounts = vItem.displayMap.get(tk);
            if (vCounts) {
              for (const [form, cnt] of vCounts.entries()) {
                rec.displayCounts.set(form, (rec.displayCounts.get(form) || 0) + cnt);
              }
            }

            if (rec.samples.length < 25) {
              const snippet = cur.plain.length > 155 ? `${cur.plain.slice(0, 153).trim()}…` : cur.plain;
              rec.samples.push({
                book,
                chapter,
                verse: cur.verse,
                ref: formatReference(book, chapter, cur.verse),
                shortRef: `${getBookShortAbbr(book)} ${chapter}:${cur.verse}`,
                snippet
              });
            }
          }
        }
      }
    }

    const done = Math.min(totalChapters, i + batch.length);
    if (typeof onProgress === 'function') {
      onProgress({
        done,
        total: totalChapters,
        percent: Math.round((done / totalChapters) * 100),
        scopeLabel: resolved.label
      });
    }
  }

  const denom = Math.max(1, anchorVerseCount);
  const neighbors = Array.from(neighborMap.values())
    .map((n) => ({
      ...n,
      label: formatSacredDisplayWord(n.key, n.displayCounts)
    }))
    .sort((a, b) => (b.count - a.count) || a.label.localeCompare(b.label, 'pt-BR'))
    .slice(0, Math.max(10, Number(maxNeighbors) || 24))
    .map((n) => ({
      key: n.key,
      label: n.label,
      count: n.count,
      affinityPct: Number(((n.count / denom) * 100).toFixed(1)),
      samples: n.samples
    }));

  const displayCenter = parsed.rawTerms
    .map((t) => formatSacredDisplayWord(t))
    .join(parsed.mode === 'AND' ? ' + ' : ', ');

  const result = {
    bibleLabel: activeBible.abbr || activeBible.title || activeBible.fileName || 'Bíblia',
    scopeLabel: resolved.label,
    centerTerm: displayCenter,
    queryMode: parsed.mode,
    queryCount: parsed.keyList.length,
    windowRadius: radius,
    totalChapters,
    totalVerses,
    anchorVerseCount,
    neighbors
  };

  coocCache.set(cacheKey, result);
  if (coocCache.size > MAX_CACHE) {
    const oldest = coocCache.keys().next().value;
    if (oldest !== undefined) coocCache.delete(oldest);
  }

  return result;
}

/**
 * Mapeamento de Traduções de um Código Strong
 */
export async function analyzeStrongTranslations({
  bible = null,
  strongCode = 'G5485',
  scope = { type: 'group', groupId: 'all' },
  onProgress = null,
  signal = null
} = {}) {
  const activeBible = bible || store.getActiveBible();
  if (!activeBible) throw new Error('Nenhuma Bíblia ativa para analisar.');

  const adapter = getAdapterForModule(activeBible);
  if (!adapter) throw new Error('Adaptador da Bíblia ativa indisponível.');

  const normCode = String(strongCode || '').trim().toUpperCase().replace(/^([HG])0+(\d+)$/, '$1$2');
  if (!/^[HG]\d+$/.test(normCode)) {
    throw new Error('Informe um código Strong válido (ex.: H7307, G26, G5485).');
  }

  const scopeSig = scope.type === 'book' ? `bk:${scope.book}` : `gr:${scope.groupId || 'all'}`;
  const cacheKey = `${activeBible.path}|${scopeSig}|${normCode}`;

  if (strongCache.has(cacheKey)) {
    const hit = strongCache.get(cacheKey);
    strongCache.delete(cacheKey);
    strongCache.set(cacheKey, hit);
    return hit;
  }

  const resolved = await resolveScopeTasks(activeBible, adapter, scope);
  const totalChapters = resolved.tasks.length;
  if (!totalChapters) throw new Error('Nenhum capítulo disponível neste escopo.');

  const transMap = new Map();
  let totalHits = 0;
  let verseHits = 0;

  const strongTagRegex = /([\p{L}][\p{L}\-']*)?\s*<(?:span|a|button)\b[^>]*\bdata-strong="([^"]+)"[^>]*>[\s\S]*?<\/(?:span|a|button)>/giu;

  const BATCH = 6;
  for (let i = 0; i < totalChapters; i += BATCH) {
    if (signal && signal.aborted) throw new Error('Análise cancelada.');

    const batch = resolved.tasks.slice(i, i + BATCH);
    const batchRes = await Promise.all(
      batch.map((t) =>
        adapter
          .getChapterVerses(activeBible.path, t.book, t.chapter, { showStrongs: true, showMorph: false })
          .then((verses) => ({ book: t.book, chapter: t.chapter, verses: Array.isArray(verses) ? verses : [] }))
          .catch(() => ({ book: t.book, chapter: t.chapter, verses: [] }))
      )
    );

    if (signal && signal.aborted) throw new Error('Análise cancelada.');

    for (const chObj of batchRes) {
      const { book, chapter, verses } = chObj;
      for (const v of verses) {
        const vNum = Number(v && v.verse) || 0;
        if (!vNum) continue;
        const rawHtml = String((v && (v.html || v.text)) || '');
        if (!rawHtml || !rawHtml.includes('data-strong')) continue;

        let matchedInVerse = false;
        let plainCache = null;

        strongTagRegex.lastIndex = 0;
        let m;
        while ((m = strongTagRegex.exec(rawHtml)) !== null) {
          const codes = String(m[2] || '').toUpperCase().split(/[\s,;]+/).map((c) => c.replace(/^([HG])0+(\d+)$/, '$1$2'));
          if (!codes.includes(normCode)) continue;

          matchedInVerse = true;
          totalHits++;

          const wordRaw = (m[1] || '').trim() || '(sem palavra associada)';
          const wordKey = normalizeWordKey(wordRaw) || '_empty_';
          let rec = transMap.get(wordKey);
          if (!rec) {
            rec = { key: wordKey, displayCounts: new Map(), count: 0, samples: [] };
            transMap.set(wordKey, rec);
          }
          rec.count += 1;
          rec.displayCounts.set(wordRaw, (rec.displayCounts.get(wordRaw) || 0) + 1);

          if (rec.samples.length < 25) {
            if (plainCache === null) plainCache = extractPlainVerse(v);
            const snippet = plainCache.length > 155 ? `${plainCache.slice(0, 153).trim()}…` : plainCache;
            rec.samples.push({
              book,
              chapter,
              verse: vNum,
              ref: formatReference(book, chapter, vNum),
              snippet
            });
          }
        }

        if (matchedInVerse) verseHits++;
      }
    }

    const done = Math.min(totalChapters, i + batch.length);
    if (typeof onProgress === 'function') {
      onProgress({
        done,
        total: totalChapters,
        percent: Math.round((done / totalChapters) * 100),
        scopeLabel: resolved.label
      });
    }
  }

  const translations = Array.from(transMap.values())
    .map((t) => ({
      ...t,
      label: formatSacredDisplayWord(t.key, t.displayCounts)
    }))
    .sort((a, b) => (b.count - a.count) || a.label.localeCompare(b.label, 'pt-BR'))
    .map((t) => ({
      key: t.key,
      label: t.label,
      count: t.count,
      samples: t.samples,
      sharePct: totalHits > 0 ? Number(((t.count / totalHits) * 100).toFixed(1)) : 0
    }));

  const result = {
    bibleLabel: activeBible.abbr || activeBible.title || activeBible.fileName || 'Bíblia',
    scopeLabel: resolved.label,
    strongCode: normCode,
    totalChapters,
    totalHits,
    verseHits,
    uniqueTranslations: translations.length,
    translations
  };

  strongCache.set(cacheKey, result);
  if (strongCache.size > MAX_CACHE) {
    const oldest = strongCache.keys().next().value;
    if (oldest !== undefined) strongCache.delete(oldest);
  }

  return result;
}

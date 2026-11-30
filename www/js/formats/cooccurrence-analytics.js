import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import { getAdapterForModule } from './format-registry.js';
import {
  getBookGroupById,
  getBookShortAbbr,
  normalizeWordKey
} from './analytics-service.js';

const MAX_CACHE = 16;
const coocCache = new Map();
const strongCache = new Map();

export const COOCCURRENCE_PRESETS = [
  'graça', 'fé', 'amor', 'aliança', 'espírito', 'reino', 'justiça', 'sangue'
];

export const STRONG_PRESETS = [
  { code: 'H7307', label: 'H7307 (ruach)' },
  { code: 'H2617', label: 'H2617 (chesed)' },
  { code: 'G26', label: 'G26 (agape)' },
  { code: 'G4102', label: 'G4102 (pistis)' },
  { code: 'G5485', label: 'G5485 (charis)' },
  { code: 'G4151', label: 'G4151 (pneuma)' }
];

const STOPWORDS_BASE = new Set([
  'a', 'ao', 'aos', 'as', 'ate', 'com', 'como', 'contra', 'da', 'das', 'de', 'dela', 'delas',
  'dele', 'deles', 'desde', 'dessa', 'dessas', 'desse', 'desses', 'desta', 'destas', 'deste',
  'destes', 'disso', 'disto', 'do', 'dos', 'e', 'ela', 'elas', 'ele', 'eles', 'em', 'entre',
  'essa', 'essas', 'esse', 'esses', 'esta', 'estas', 'este', 'estes', 'eu', 'isso', 'isto',
  'la', 'lhe', 'lhes', 'lo', 'los', 'mas', 'me', 'meu', 'meus', 'mim', 'minha', 'minhas',
  'na', 'nao', 'nas', 'nem', 'nessa', 'nessas', 'nesse', 'nesses', 'nesta', 'nestas', 'neste',
  'nestes', 'no', 'nos', 'nossa', 'nossas', 'nosso', 'nossos', 'num', 'numa', 'nuns', 'numas',
  'o', 'os', 'ou', 'para', 'pela', 'pelas', 'pelo', 'pelos', 'per', 'perante', 'pois', 'por',
  'porque', 'pra', 'pro', 'qual', 'quais', 'que', 'quem', 'se', 'sem', 'seu', 'seus', 'sob',
  'sobre', 'sua', 'suas', 'te', 'teu', 'teus', 'ti', 'tu', 'tua', 'tuas', 'um', 'uma', 'umas',
  'uns', 'voce', 'voces', 'vos', 'vossa', 'vossas', 'vosso', 'vossos', 'aquela', 'aquelas',
  'aquele', 'aqueles', 'aquilo', 'onde', 'porem', 'todavia', 'contudo', 'portanto', 'logo',
  'the', 'and', 'of', 'to', 'in', 'that', 'is', 'was', 'for', 'it', 'with', 'as', 'his', 'on',
  'be', 'at', 'by', 'i', 'this', 'had', 'not', 'are', 'but', 'from', 'or', 'have', 'an',
  'they', 'which', 'one', 'you', 'were', 'her', 'all', 'she', 'there', 'their', 'we', 'him'
]);

const FILLER_WORDS = new Set([
  'agora', 'ainda', 'ali', 'antes', 'apenas', 'apos', 'aqui', 'assim', 'bem', 'cada', 'coisa',
  'coisas', 'dar', 'depois', 'deu', 'disse', 'disseram', 'diz', 'dizem', 'dizendo', 'dizer',
  'dizia', 'eis', 'entao', 'era', 'eram', 'estao', 'estar', 'estava', 'estavam', 'esteve',
  'estou', 'faca', 'fala', 'falando', 'falar', 'falou', 'faz', 'fazem', 'fazendo', 'fazer',
  'fez', 'ficou', 'fizeram', 'foi', 'for', 'fora', 'foram', 'fosse', 'fui', 'ha', 'havia',
  'houve', 'ir', 'ja', 'mais', 'menos', 'mesma', 'mesmo', 'muito', 'muitos', 'nada', 'nenhum',
  'nunca', 'ora', 'outra', 'outro', 'outros', 'passou', 'pode', 'podem', 'poder', 'quando',
  'quanto', 'quer', 'respondeu', 'sabe', 'sabem', 'saber', 'saiu', 'sao', 'seja', 'sempre',
  'sendo', 'ser', 'sera', 'serao', 'sido', 'sim', 'so', 'somente', 'sou', 'tal', 'tambem',
  'tanto', 'tem', 'tenha', 'tenho', 'ter', 'teve', 'tinha', 'toda', 'todas', 'todo', 'todos',
  'tornou', 'tudo', 'vai', 'vao', 'veio', 'vem', 'ver', 'vez', 'vezes', 'vieram', 'vir', 'viu'
]);

export function clearCooccurrenceCache() {
  coocCache.clear();
  strongCache.clear();
}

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

  const withoutLex = rawHtml.replace(
    /<(?:span|a|button)\b[^>]*\bdata-(?:strong|morph|ln|bdb|twot|gk|hgk)\b[^>]*>[\s\S]*?<\/(?:span|a|button)>/gi,
    ' '
  );

  return decodeEntities(
    withoutLex
      .replace(/<button\b[^>]*class="[^"]*v-fn-btn[^"]*"[^>]*>[\s\S]*?<\/button>/gi, ' ')
      .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/(?:p|div|li|span)>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
  )
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(plainText) {
  if (!plainText) return [];
  return plainText.match(/[\p{L}]+(?:[-'][\p{L}]+)*/gu) || [];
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

  return { label, booksIncluded: bookList, tasks };
}

function pickBestForm(displayMap, fallbackKey) {
  let bestForm = fallbackKey;
  let bestCount = -1;
  let lowerForm = '';
  let lowerCount = 0;

  for (const [form, cnt] of displayMap.entries()) {
    if (cnt > bestCount) {
      bestCount = cnt;
      bestForm = form;
    }
    if (form === form.toLowerCase() && cnt > lowerCount) {
      lowerCount = cnt;
      lowerForm = form;
    }
  }
  return lowerForm && lowerCount >= bestCount * 0.25 ? lowerForm : bestForm;
}

/**
 * 2.6 — Rede de Coocorrência Semântica (Collocations)
 * Encontra as palavras que mais frequentemente aparecem junto ao termo-alvo
 * dentro de um raio de ±N versículos no mesmo capítulo.
 */
export async function analyzeWordCooccurrence({
  bible = null,
  term = '',
  scope = { type: 'group', groupId: 'nt' },
  windowRadius = 2, // 0 (mesmo versículo) até 5
  filterStopwords = true,
  thematicFocus = true,
  maxNeighbors = 18,
  onProgress = null,
  signal = null
} = {}) {
  const activeBible = bible || store.getActiveBible();
  if (!activeBible) throw new Error('Nenhuma Bíblia ativa para analisar.');

  const adapter = getAdapterForModule(activeBible);
  if (!adapter) throw new Error('Adaptador da Bíblia ativa indisponível.');

  const targetKey = normalizeWordKey(term);
  if (!targetKey || targetKey.length < 2) {
    throw new Error('Digite uma palavra com pelo menos 2 letras para mapear a rede.');
  }

  const radius = Math.max(0, Math.min(5, Math.trunc(Number(windowRadius) || 0)));
  const scopeSig = scope.type === 'book' ? `bk:${scope.book}` : `gr:${scope.groupId || 'nt'}`;
  const cacheKey = `${activeBible.path}|${targetKey}|${scopeSig}|r:${radius}|${filterStopwords ? 1 : 0}|${thematicFocus ? 1 : 0}`;

  if (coocCache.has(cacheKey)) {
    const hit = coocCache.get(cacheKey);
    coocCache.delete(cacheKey);
    coocCache.set(cacheKey, hit);
    return hit;
  }

  const resolved = await resolveScopeTasks(activeBible, adapter, scope);
  const totalChapters = resolved.tasks.length;
  if (!totalChapters) {
    throw new Error('Nenhum capítulo disponível neste escopo.');
  }

  const neighborStats = new Map();
  const targetDisplayForms = new Map();
  let targetVerseHits = 0;
  let targetTotalOccurrences = 0;
  let totalVersesScanned = 0;

  const BATCH_SIZE = 6;
  for (let i = 0; i < totalChapters; i += BATCH_SIZE) {
    if (signal && signal.aborted) throw new Error('Análise cancelada.');

    const batch = resolved.tasks.slice(i, i + BATCH_SIZE);
    const batchChapters = await Promise.all(
      batch.map((t) =>
        adapter
          .getChapterVerses(activeBible.path, t.book, t.chapter, { showStrongs: false, showMorph: false })
          .then((verses) => ({ book: t.book, chapter: t.chapter, verses: Array.isArray(verses) ? verses : [] }))
          .catch(() => ({ book: t.book, chapter: t.chapter, verses: [] }))
      )
    );

    if (signal && signal.aborted) throw new Error('Análise cancelada.');

    for (const chObj of batchChapters) {
      const { book, chapter, verses } = chObj;
      if (!verses.length) continue;

      // Pré-tokeniza os versículos do capítulo
      const parsed = [];
      const hitIndices = [];

      for (let idx = 0; idx < verses.length; idx++) {
        const v = verses[idx];
        const vNum = Number(v && v.verse) || 0;
        if (!vNum) continue;
        totalVersesScanned++;

        const plain = extractPlainVerse(v);
        const rawTokens = tokenize(plain);
        const keys = [];
        let targetCountInVerse = 0;

        for (const rawWord of rawTokens) {
          if (rawWord.length < 2) continue;
          const k = normalizeWordKey(rawWord);
          if (!k) continue;
          if (k === targetKey) {
            targetCountInVerse++;
            targetDisplayForms.set(rawWord, (targetDisplayForms.get(rawWord) || 0) + 1);
            continue;
          }
          if (filterStopwords && STOPWORDS_BASE.has(k)) continue;
          if (filterStopwords && thematicFocus && FILLER_WORDS.has(k)) continue;
          keys.push({ k, raw: rawWord });
        }

        const entryIdx = parsed.length;
        parsed.push({ vNum, plain, keys });
        if (targetCountInVerse > 0) {
          targetVerseHits++;
          targetTotalOccurrences += targetCountInVerse;
          hitIndices.push(entryIdx);
        }
      }

      if (!hitIndices.length) continue;

      // Para cada versículo onde o termo-alvo aparece, coleta vizinhos no raio ±radius
      for (const hitIdx of hitIndices) {
        const centerV = parsed[hitIdx];
        const startIdx = Math.max(0, hitIdx - radius);
        const endIdx = Math.min(parsed.length - 1, hitIdx + radius);
        const seenInWindow = new Set();

        for (let j = startIdx; j <= endIdx; j++) {
          const dist = Math.abs(j - hitIdx);
          // Peso maior quando aparece no mesmo versículo (1.0) e decresce suavemente com a distância
          const distWeight = dist === 0 ? 1.0 : (1 / (1 + dist * 0.45));
          const vObj = parsed[j];

          for (const tok of vObj.keys) {
            let rec = neighborStats.get(tok.k);
            if (!rec) {
              rec = {
                key: tok.k,
                displayForms: new Map(),
                coocWindows: 0,
                sameVerseCount: 0,
                weightedScore: 0,
                samples: []
              };
              neighborStats.set(tok.k, rec);
            }

            rec.displayForms.set(tok.raw, (rec.displayForms.get(tok.raw) || 0) + 1);

            if (!seenInWindow.has(tok.k)) {
              seenInWindow.add(tok.k);
              rec.coocWindows += 1;
              if (dist === 0) rec.sameVerseCount += 1;
              rec.weightedScore += distWeight;

              if (rec.samples.length < 12) {
                const snippet = centerV.plain.length > 145
                  ? `${centerV.plain.slice(0, 143).trim()}…`
                  : centerV.plain;
                rec.samples.push({
                  book,
                  chapter,
                  verse: centerV.vNum,
                  ref: formatReference(book, chapter, centerV.vNum),
                  shortRef: `${getBookShortAbbr(book)} ${chapter}:${centerV.vNum}`,
                  snippet
                });
              }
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

  const sortedNeighbors = Array.from(neighborStats.values())
    .sort((a, b) => (b.weightedScore - a.weightedScore) || (b.coocWindows - a.coocWindows))
    .slice(0, Math.max(8, Number(maxNeighbors) || 18));

  const maxScore = sortedNeighbors.length ? sortedNeighbors[0].weightedScore : 1;

  const neighbors = sortedNeighbors.map((rec, idx) => ({
    rank: idx + 1,
    key: rec.key,
    label: pickBestForm(rec.displayForms, rec.key),
    coocCount: rec.coocWindows,
    sameVerseCount: rec.sameVerseCount,
    affinityPct: targetVerseHits > 0 ? Math.min(100, Math.round((rec.coocWindows / targetVerseHits) * 100)) : 0,
    weightNorm: Number((rec.weightedScore / Math.max(0.01, maxScore)).toFixed(3)),
    samples: rec.samples
  }));

  const result = {
    bibleLabel: activeBible.abbr || activeBible.title || activeBible.fileName || 'Bíblia',
    scopeLabel: resolved.label,
    targetKey,
    targetLabel: targetDisplayForms.size ? pickBestForm(targetDisplayForms, term.trim()) : term.trim(),
    windowRadius: radius,
    totalVersesScanned,
    targetVerseHits,
    targetTotalOccurrences,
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
 * 2.9 — Comparador de Tradução da Mesma Palavra Original (Strong)
 * Mostra como um código Strong (ex.: H7307, G26) foi traduzido em português
 * ao longo do escopo escolhido.
 */
export async function analyzeStrongTranslations({
  bible = null,
  strongCode = '',
  scope = { type: 'group', groupId: 'all' },
  onProgress = null,
  signal = null
} = {}) {
  const activeBible = bible || store.getActiveBible();
  if (!activeBible) throw new Error('Nenhuma Bíblia ativa para analisar.');

  const adapter = getAdapterForModule(activeBible);
  if (!adapter) throw new Error('Adaptador da Bíblia ativa indisponível.');

  const cleanCode = String(strongCode || '').trim().toUpperCase().replace(/^([HG])0+(\d+)/, '$1$2');
  if (!/^[HG]\d{1,5}[A-Z]?$/.test(cleanCode)) {
    throw new Error('Informe um código Strong válido (ex.: H7307, G26, G4102).');
  }

  // Otimização: H... só existe no AT, G... só existe no NT (exceto se o usuário escolheu um livro específico)
  const effectiveScope = (scope && scope.type === 'group' && scope.groupId === 'all')
    ? { type: 'group', groupId: cleanCode.startsWith('H') ? 'ot' : 'nt' }
    : scope;

  const scopeSig = effectiveScope.type === 'book'
    ? `bk:${effectiveScope.book}`
    : `gr:${effectiveScope.groupId || 'nt'}`;
  const cacheKey = `${activeBible.path}|${cleanCode}|${scopeSig}`;

  if (strongCache.has(cacheKey)) {
    const hit = strongCache.get(cacheKey);
    strongCache.delete(cacheKey);
    strongCache.set(cacheKey, hit);
    return hit;
  }

  const resolved = await resolveScopeTasks(activeBible, adapter, effectiveScope);
  const totalChapters = resolved.tasks.length;
  if (!totalChapters) {
    throw new Error('Nenhum capítulo disponível neste escopo.');
  }

  const glossStats = new Map();
  let totalHits = 0;
  let verseHits = 0;
  let chaptersWithStrongTags = 0;

  // Captura a palavra imediatamente anterior à tag Strong (padrão MySword)
  const strongRe = /([^\s<>.,;:!?()"'«»]{2,30})?\s*<(?:span|a|button)\b[^>]*\bdata-strong="([HG]0*\d{1,5}[a-z]?)"[^>]*>[\s\S]*?<\/(?:span|a|button)>/gi;

  const BATCH_SIZE = 6;
  for (let i = 0; i < totalChapters; i += BATCH_SIZE) {
    if (signal && signal.aborted) throw new Error('Análise cancelada.');

    const batch = resolved.tasks.slice(i, i + BATCH_SIZE);
    const batchChapters = await Promise.all(
      batch.map((t) =>
        adapter
          .getChapterVerses(activeBible.path, t.book, t.chapter, { showStrongs: true, showMorph: false })
          .then((verses) => ({ book: t.book, chapter: t.chapter, verses: Array.isArray(verses) ? verses : [] }))
          .catch(() => ({ book: t.book, chapter: t.chapter, verses: [] }))
      )
    );

    if (signal && signal.aborted) throw new Error('Análise cancelada.');

    for (const chObj of batchChapters) {
      const { book, chapter, verses } = chObj;
      let chapterHasAnyStrong = false;

      for (const v of verses) {
        const html = String((v && v.html) || '');
        if (!html.includes('data-strong')) continue;
        chapterHasAnyStrong = true;

        const vNum = Number(v && v.verse) || 0;
        let matchedInVerse = false;
        let plainSnippet = '';

        strongRe.lastIndex = 0;
        let m;
        while ((m = strongRe.exec(html)) !== null) {
          const foundCode = String(m[2] || '').toUpperCase().replace(/^([HG])0+(\d+)/, '$1$2');
          if (foundCode !== cleanCode) continue;

          totalHits++;
          matchedInVerse = true;

          const rawWord = m[1]
            ? decodeEntities(m[1]).replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').trim()
            : '';
          const normKey = rawWord ? normalizeWordKey(rawWord) : '(sem termo direto)';

          let rec = glossStats.get(normKey);
          if (!rec) {
            rec = {
              key: normKey,
              displayForms: new Map(),
              count: 0,
              samples: []
            };
            glossStats.set(normKey, rec);
          }

          rec.count++;
          if (rawWord) {
            rec.displayForms.set(rawWord, (rec.displayForms.get(rawWord) || 0) + 1);
          }

          if (rec.samples.length < 10 && vNum > 0) {
            if (!plainSnippet) {
              const p = extractPlainVerse(v);
              plainSnippet = p.length > 145 ? `${p.slice(0, 143).trim()}…` : p;
            }
            const refKey = `${book}:${chapter}:${vNum}`;
            if (!rec.samples.some((s) => s.refKey === refKey)) {
              rec.samples.push({
                refKey,
                book,
                chapter,
                verse: vNum,
                ref: formatReference(book, chapter, vNum),
                shortRef: `${getBookShortAbbr(book)} ${chapter}:${vNum}`,
                snippet: plainSnippet
              });
            }
          }
        }

        if (matchedInVerse) verseHits++;
      }

      if (chapterHasAnyStrong) chaptersWithStrongTags++;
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

  const translations = Array.from(glossStats.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 35)
    .map((rec, idx) => ({
      rank: idx + 1,
      key: rec.key,
      label: rec.displayForms.size ? pickBestForm(rec.displayForms, rec.key) : rec.key,
      count: rec.count,
      sharePct: totalHits > 0 ? Number(((rec.count / totalHits) * 100).toFixed(1)) : 0,
      samples: rec.samples
    }));

  const result = {
    bibleLabel: activeBible.abbr || activeBible.title || activeBible.fileName || 'Bíblia',
    scopeLabel: resolved.label,
    strongCode: cleanCode,
    hasStrongData: chaptersWithStrongTags > 0,
    totalHits,
    verseHits,
    uniqueTranslations: glossStats.size,
    translations
  };

  strongCache.set(cacheKey, result);
  if (strongCache.size > MAX_CACHE) {
    const oldest = strongCache.keys().next().value;
    if (oldest !== undefined) strongCache.delete(oldest);
  }

  return result;
}

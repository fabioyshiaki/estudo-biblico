import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import { getAdapterForModule } from './format-registry.js';
import {
  getBookGroupById,
  getBookShortAbbr
} from './analytics-service.js';

const MAX_CACHE = 14;
const numbersCache = new Map();
const questionsCache = new Map();

export const BIBLICAL_NUMBER_DEFS = [
  {
    id: '3',
    value: 3,
    label: '3 (Três)',
    meaning: 'Plenitude divina, testemunho confirmado e ressurreição',
    color: '#2563eb',
    regex: /(?<![\p{L}\p{N}])(?:3|tr[eê]s|terceir[oa]s?|tr[íi]plice|three|third|tres|tercer[oa]?)(?![\p{L}\p{N}])/giu
  },
  {
    id: '7',
    value: 7,
    label: '7 (Sete)',
    meaning: 'Completude, criação, aliança, descanso sabático e juízo pleno',
    color: '#0d9488',
    regex: /(?<![\p{L}\p{N}])(?:7|sete|s[eé]tim[oa]s?|seven|seventh|siete|s[eé]ptim[oa]?)(?![\p{L}\p{N}])/giu
  },
  {
    id: '10',
    value: 10,
    label: '10 (Dez)',
    meaning: 'Ordem completa, lei (Decálogo), dízimo e responsabilidade',
    color: '#7c3aed',
    regex: /(?<![\p{L}\p{N}])(?:10|dez|d[eé]cim[oa]s?|ten|tenth|diez)(?![\p{L}\p{N}])/giu
  },
  {
    id: '12',
    value: 12,
    label: '12 (Doze)',
    meaning: 'Governo perfeito, tribos de Israel, apóstolos e Nova Jerusalém',
    color: '#d97706',
    regex: /(?<![\p{L}\p{N}])(?:12|doze|duod[eé]cim[oa]s?|twelve|twelfth|doce)(?![\p{L}\p{N}])/giu
  },
  {
    id: '40',
    value: 40,
    label: '40 (Quarenta)',
    meaning: 'Provação, preparação, transição e geração (dilúvio, deserto, jejum)',
    color: '#e11d48',
    regex: /(?<![\p{L}\p{N}])(?:40|quarenta|quadrag[eé]sim[oa]s?|forty|fortieth|cuarenta)(?![\p{L}\p{N}])/giu
  },
  {
    id: '70',
    value: 70,
    label: '70 (Setenta)',
    meaning: 'Universalidade das nações, anciãos de Israel e exílio babilônico',
    color: '#059669',
    regex: /(?<![\p{L}\p{N}])(?:70|setenta|septuag[eé]sim[oa]s?|seventy|seventieth)(?![\p{L}\p{N}])/giu
  },
  {
    id: '144',
    value: 144,
    label: '144 / 144 mil',
    meaning: 'Plenitude do povo redimido (12 × 12) na literatura apocalíptica',
    color: '#4f46e5',
    regex: /(?<![\p{L}\p{N}])(?:144(?:\.000|,000)?|cento\s+e\s+quarenta\s+e\s+quatro)(?![\p{L}\p{N}])/giu
  },
  {
    id: '1000',
    value: 1000,
    label: '1.000 (Mil)',
    meaning: 'Grande multidão, abundância imensurável e reino milenar',
    color: '#b45309',
    regex: /(?<![\p{L}\p{N}])(?:1\.000|1,000|1000|mil|milhar(?:es)?|thousand(?:s)?)(?![\p{L}\p{N}])/giu
  }
];

export const QUESTION_CATEGORIES = [
  { id: 'who', label: 'Quem', color: '#2563eb', test: /\b(?:quem|who|quien|qui[eé]n)\b/i },
  { id: 'why', label: 'Por que / Para que', color: '#e11d48', test: /\b(?:por\s*que|porqu[eê]|para\s*que|why|por\s*qu[eé])\b/i },
  { id: 'what', label: 'O que / Que', color: '#0d9488', test: /\b(?:o\s+que|que\s+|what|qu[eé]\s+)\b/i },
  { id: 'how', label: 'Como', color: '#7c3aed', test: /\b(?:como|how|c[oó]mo)\b/i },
  { id: 'where', label: 'Onde / Donde', color: '#d97706', test: /\b(?:onde|aonde|donde|where|d[oó]nde)\b/i },
  { id: 'when', label: 'Quando', color: '#059669', test: /\b(?:quando|when|cu[aá]ndo)\b/i },
  { id: 'which', label: 'Qual / Quais', color: '#4f46e5', test: /\b(?:qual|quais|which|cu[aá]l)\b/i },
  { id: 'howmany', label: 'Quanto / Quantos', color: '#b45309', test: /\b(?:quant[oa]s?|how\s+(?:many|much)|cu[aá]nt[oa]s?)\b/i },
  { id: 'other', label: 'Diretas / Retóricas', color: '#64748b', test: null }
];

export function clearNumbersQuestionsCache() {
  numbersCache.clear();
  questionsCache.clear();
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
    const grp = getBookGroupById((scope && scope.groupId) || 'gospels');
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

  return {
    label,
    unitMode: bookList.length === 1 ? 'chapter' : 'book',
    booksIncluded: bookList,
    tasks
  };
}

/**
 * 2.11 — Dashboard de Números Bíblicos
 * Varre o escopo uma única vez e contabiliza todos os números simbólicos definidos,
 * sua distribuição por livro/capítulo e amostras de versículos clicáveis.
 */
export async function analyzeBiblicalNumbers({
  bible = null,
  scope = { type: 'group', groupId: 'gospels' },
  onProgress = null,
  signal = null
} = {}) {
  const activeBible = bible || store.getActiveBible();
  if (!activeBible) throw new Error('Nenhuma Bíblia ativa para analisar.');

  const adapter = getAdapterForModule(activeBible);
  if (!adapter) throw new Error('Adaptador da Bíblia ativa indisponível.');

  const scopeSig = scope.type === 'book' ? `bk:${scope.book}` : `gr:${scope.groupId || 'gospels'}`;
  const cacheKey = `${activeBible.path}|${scopeSig}`;

  if (numbersCache.has(cacheKey)) {
    const hit = numbersCache.get(cacheKey);
    numbersCache.delete(cacheKey);
    numbersCache.set(cacheKey, hit);
    return hit;
  }

  const resolved = await resolveScopeTasks(activeBible, adapter, scope);
  const totalChapters = resolved.tasks.length;
  if (!totalChapters) {
    throw new Error('Nenhum capítulo disponível neste escopo.');
  }

  const statsById = new Map();
  for (const def of BIBLICAL_NUMBER_DEFS) {
    statsById.set(def.id, {
      id: def.id,
      value: def.value,
      label: def.label,
      meaning: def.meaning,
      color: def.color,
      count: 0,
      verseCount: 0,
      otCount: 0,
      ntCount: 0,
      byUnit: new Map(),
      samples: []
    });
  }

  const unitOrder = [];
  const unitLabels = new Map();
  let totalVerses = 0;

  const ensureUnit = (uKey, uLabel) => {
    if (!unitLabels.has(uKey)) {
      unitLabels.set(uKey, uLabel);
      unitOrder.push(uKey);
    }
  };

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
      const uKey = resolved.unitMode === 'book' ? `b:${book}` : `c:${book}:${chapter}`;
      const uLabel = resolved.unitMode === 'book' ? getBookShortAbbr(book) : `Cap. ${chapter}`;
      ensureUnit(uKey, uLabel);

      const isOT = book <= 39;

      for (const v of verses) {
        const vNum = Number(v && v.verse) || 0;
        if (!vNum) continue;
        totalVerses++;

        const plain = extractPlainVerse(v);
        if (!plain) continue;

        for (const def of BIBLICAL_NUMBER_DEFS) {
          def.regex.lastIndex = 0;
          const matches = plain.match(def.regex);
          if (!matches || !matches.length) continue;

          const rec = statsById.get(def.id);
          rec.count += matches.length;
          rec.verseCount += 1;
          if (isOT) rec.otCount += matches.length;
          else rec.ntCount += matches.length;
          rec.byUnit.set(uKey, (rec.byUnit.get(uKey) || 0) + matches.length);

          if (rec.samples.length < 40) {
            const snippet = plain.length > 155 ? `${plain.slice(0, 153).trim()}…` : plain;
            rec.samples.push({
              book,
              chapter,
              verse: vNum,
              ref: formatReference(book, chapter, vNum),
              shortRef: `${getBookShortAbbr(book)} ${chapter}:${vNum}`,
              matchedTerm: matches[0],
              snippet
            });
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

  let totalNumberHits = 0;
  const numbers = BIBLICAL_NUMBER_DEFS.map((def) => {
    const rec = statsById.get(def.id);
    totalNumberHits += rec.count;
    const distribution = unitOrder.map((uKey) => ({
      unitKey: uKey,
      label: unitLabels.get(uKey) || uKey,
      count: rec.byUnit.get(uKey) || 0
    }));
    return {
      id: rec.id,
      value: rec.value,
      label: rec.label,
      meaning: rec.meaning,
      color: rec.color,
      count: rec.count,
      verseCount: rec.verseCount,
      otCount: rec.otCount,
      ntCount: rec.ntCount,
      distribution,
      samples: rec.samples
    };
  });

  const ranked = numbers.slice().sort((a, b) => b.count - a.count);
  const topNumber = ranked[0] && ranked[0].count > 0 ? ranked[0] : null;

  const result = {
    bibleLabel: activeBible.abbr || activeBible.title || activeBible.fileName || 'Bíblia',
    scopeLabel: resolved.label,
    unitMode: resolved.unitMode,
    totalChapters,
    totalVerses,
    totalNumberHits,
    topNumberId: topNumber ? topNumber.id : '7',
    numbers
  };

  numbersCache.set(cacheKey, result);
  if (numbersCache.size > MAX_CACHE) {
    const oldest = numbersCache.keys().next().value;
    if (oldest !== undefined) numbersCache.delete(oldest);
  }

  return result;
}

function classifyQuestionText(qText) {
  const clean = String(qText || '').trim();
  for (const cat of QUESTION_CATEGORIES) {
    if (cat.test && cat.test.test(clean)) {
      return cat;
    }
  }
  return QUESTION_CATEGORIES[QUESTION_CATEGORIES.length - 1];
}

function extractQuestionsFromVerseText(plain) {
  if (!plain || !plain.includes('?')) return [];
  const parts = plain.split('?');
  const out = [];
  // O último elemento após o último '?' não é pergunta
  for (let i = 0; i < parts.length - 1; i++) {
    let seg = parts[i].trim();
    if (!seg) continue;
    // Se houver frases declarativas antes da pergunta, pega a partir da última pontuação forte
    const cutIdx = Math.max(seg.lastIndexOf('.'), seg.lastIndexOf('!'), seg.lastIndexOf(':'));
    if (cutIdx >= 0 && seg.length - cutIdx > 4) {
      seg = seg.slice(cutIdx + 1).trim();
    }
    seg = seg.replace(/^[«"'—–\-\s]+/, '').trim();
    if (seg.length >= 3) {
      out.push(`${seg}?`);
    }
  }
  return out;
}

/**
 * 3.3 — Radar de Perguntas Retóricas e Pedagógicas
 * Isola e classifica todas as perguntas em um livro ou conjunto de livros.
 */
export async function analyzeRhetoricalQuestions({
  bible = null,
  scope = { type: 'book', book: 40 },
  onProgress = null,
  signal = null
} = {}) {
  const activeBible = bible || store.getActiveBible();
  if (!activeBible) throw new Error('Nenhuma Bíblia ativa para analisar.');

  const adapter = getAdapterForModule(activeBible);
  if (!adapter) throw new Error('Adaptador da Bíblia ativa indisponível.');

  const scopeSig = scope.type === 'book' ? `bk:${scope.book}` : `gr:${scope.groupId || 'gospels'}`;
  const cacheKey = `${activeBible.path}|${scopeSig}`;

  if (questionsCache.has(cacheKey)) {
    const hit = questionsCache.get(cacheKey);
    questionsCache.delete(cacheKey);
    questionsCache.set(cacheKey, hit);
    return hit;
  }

  const resolved = await resolveScopeTasks(activeBible, adapter, scope);
  const totalChapters = resolved.tasks.length;
  if (!totalChapters) {
    throw new Error('Nenhum capítulo disponível neste escopo.');
  }

  const catCounts = new Map(QUESTION_CATEGORIES.map((c) => [c.id, 0]));
  const unitCounts = new Map();
  const unitLabels = new Map();
  const unitOrder = [];
  const questions = [];

  let totalVerses = 0;
  let versesWithQuestions = 0;
  let totalQuestions = 0;

  const ensureUnit = (uKey, uLabel) => {
    if (!unitLabels.has(uKey)) {
      unitLabels.set(uKey, uLabel);
      unitCounts.set(uKey, 0);
      unitOrder.push(uKey);
    }
  };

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
      const uKey = resolved.unitMode === 'book' ? `b:${book}` : `c:${book}:${chapter}`;
      const uLabel = resolved.unitMode === 'book' ? getBookShortAbbr(book) : `Cap. ${chapter}`;
      ensureUnit(uKey, uLabel);

      for (const v of verses) {
        const vNum = Number(v && v.verse) || 0;
        if (!vNum) continue;
        totalVerses++;

        const plain = extractPlainVerse(v);
        if (!plain || !plain.includes('?')) continue;

        const qList = extractQuestionsFromVerseText(plain);
        if (!qList.length) continue;

        versesWithQuestions++;
        for (const qText of qList) {
          totalQuestions++;
          const cat = classifyQuestionText(qText);
          catCounts.set(cat.id, (catCounts.get(cat.id) || 0) + 1);
          unitCounts.set(uKey, (unitCounts.get(uKey) || 0) + 1);

          if (questions.length < 180) {
            questions.push({
              book,
              chapter,
              verse: vNum,
              ref: formatReference(book, chapter, vNum),
              shortRef: `${getBookShortAbbr(book)} ${chapter}:${vNum}`,
              categoryId: cat.id,
              categoryLabel: cat.label,
              categoryColor: cat.color,
              text: qText.length > 180 ? `${qText.slice(0, 178).trim()}…` : qText
            });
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

  const categories = QUESTION_CATEGORIES.map((c) => {
    const cnt = catCounts.get(c.id) || 0;
    return {
      id: c.id,
      label: c.label,
      color: c.color,
      count: cnt,
      sharePct: totalQuestions > 0 ? Number(((cnt / totalQuestions) * 100).toFixed(1)) : 0
    };
  }).filter((c) => c.count > 0).sort((a, b) => b.count - a.count);

  const distribution = unitOrder.map((uKey) => ({
    unitKey: uKey,
    label: unitLabels.get(uKey) || uKey,
    count: unitCounts.get(uKey) || 0
  }));

  const peakUnit = distribution.reduce(
    (best, cur) => (cur.count > best.count ? cur : best),
    { label: '—', count: 0 }
  );

  const result = {
    bibleLabel: activeBible.abbr || activeBible.title || activeBible.fileName || 'Bíblia',
    scopeLabel: resolved.label,
    unitMode: resolved.unitMode,
    totalChapters,
    totalVerses,
    versesWithQuestions,
    totalQuestions,
    questionsPerChapter: totalChapters > 0 ? Number((totalQuestions / totalChapters).toFixed(1)) : 0,
    peakUnit,
    categories,
    distribution,
    questions
  };

  questionsCache.set(cacheKey, result);
  if (questionsCache.size > MAX_CACHE) {
    const oldest = questionsCache.keys().next().value;
    if (oldest !== undefined) questionsCache.delete(oldest);
  }

  return result;
}

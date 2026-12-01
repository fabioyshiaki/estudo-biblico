import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import { getAdapterForModule } from './format-registry.js';
import {
  getBookGroupById,
  getBookShortAbbr,
  normalizeWordKey
} from './analytics-service.js';

const MAX_CACHE = 14;
const numbersCache = new Map();
const questionsCache = new Map();

const NUMBER_PALETTE = [
  '#2563eb', '#0d9488', '#7c3aed', '#d97706',
  '#e11d48', '#059669', '#4f46e5', '#b45309',
  '#0284c7', '#9333ea', '#0f766e', '#c2410c'
];

export const SYMBOLIC_MEANINGS = {
  1: 'Unidade absoluta de Deus (Dt 6:4), primazia e singularidade.',
  2: 'Testemunho confirmado (Dt 19:15), comunhão e envio em pares.',
  3: 'Plenitude divina, testemunho tríplice e ressurreição ao terceiro dia.',
  4: 'Universalidade da criação (quatro cantos da terra, quatro ventos, quatro Evangelhos).',
  5: 'Estrutura do Pentateuco e das ofertas principais de Levítico.',
  6: 'Número do ser humano (criado no 6º dia) e da incompletude diante do 7.',
  7: 'Completude, perfeição, criação, aliança, descanso sabático e juízo pleno.',
  8: 'Novo começo, circuncisão no 8º dia e ressurreição no primeiro dia da semana.',
  10: 'Ordem completa, lei (Decálogo), dízimo e responsabilidade moral.',
  12: 'Governo perfeito, 12 tribos de Israel, 12 apóstolos e Nova Jerusalém.',
  24: 'Plenitude do povo de Deus reunido (12 tribos + 12 apóstolos; 24 anciãos em Ap 4).',
  30: 'Maturidade para o serviço sacerdotal (Nm 4:3) e início do ministério de Jesus (Lc 3:23).',
  40: 'Provação, preparação, transição e geração (dilúvio, deserto, jejum de Moisés, Elias e Jesus).',
  50: 'Jubileu (Lv 25), libertação e Pentecostes (50 dias após as Primícias).',
  70: 'Universalidade das nações (Gn 10), anciãos de Israel e anos do exílio babilônico.',
  120: 'Limite simbólico de era/preparação (Gn 6:3; idade de Moisés; discípulos no Cenáculo em At 1:15).',
  144: 'Plenitude multiplicada do povo de Deus (12 × 12) na literatura apocalíptica.',
  153: 'Grande pesca em Jo 21:11, tradicionalmente associada à plenitude da missão universal.',
  666: 'Imperfeição tríplice humana/imperial (Ap 13:18) em contraste com a perfeição divina.',
  1000: 'Grande multidão, abundância imensurável e reinado milenar (Ap 20).',
  12000: 'Plenitude de cada tribo ou dimensão simbólica da Nova Jerusalém (Ap 7; 21).',
  144000: 'Totalidade simbólica dos selados e redimidos (12 × 12 × 1.000 em Ap 7 e 14).'
};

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

const CARDINAL_VALUES = {
  zero: 0,
  um: 1, uma: 1,
  dois: 2, duas: 2,
  tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
  onze: 11, doze: 12, treze: 13, catorze: 14, quatorze: 14, quinze: 15,
  dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19,
  vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50,
  sessenta: 60, setenta: 70, oitenta: 80, noventa: 90,
  cem: 100, cento: 100,
  duzentos: 200, duzentas: 200, trezentos: 300, trezentas: 300,
  quatrocentos: 400, quatrocentas: 400, quinhentos: 500, quinhentas: 500,
  seiscentos: 600, seiscentas: 600, setecentos: 700, setecentas: 700,
  oitocentos: 800, oitocentas: 800, novecentos: 900, novecentas: 900
};

const ORDINAL_VALUES = {
  primeiro: 1, primeira: 1, primeiros: 1, primeiras: 1,
  segundo: 2, segunda: 2, segundos: 2, segundas: 2,
  terceiro: 3, terceira: 3, terceiros: 3, terceiras: 3,
  quarto: 4, quarta: 4,
  quinto: 5, quinta: 5,
  sexto: 6, sexta: 6,
  setimo: 7, setima: 7,
  oitavo: 8, oitava: 8,
  nono: 9, nona: 9,
  decimo: 10, decima: 10,
  undecimo: 11, undecima: 11,
  duodecimo: 12, duodecima: 12,
  vigesimo: 20, vigesima: 20,
  trigesimo: 30, trigesima: 30,
  quadragesimo: 40, quadragesima: 40,
  quinquagesimo: 50, quinquagesima: 50,
  centesimo: 100, centesima: 100
};

const MULT_VALUES = {
  mil: 1000,
  milhar: 1000,
  milhares: 1000,
  miriade: 10000,
  miriades: 10000,
  milhao: 1000000,
  milhoes: 1000000
};

// Palavras que costumam vir imediatamente após "segundo" quando ele é preposição ("segundo a lei", "segundo o que")
const SEGUNDO_PREP_NEXT = new Set([
  'a', 'o', 'as', 'os', 'ao', 'aos', 'seu', 'sua', 'seus', 'suas',
  'meu', 'minha', 'teu', 'tua', 'nosso', 'nossa', 'vosso', 'vossa',
  'este', 'esta', 'estes', 'estas', 'aquele', 'aquela', 'isto', 'isso',
  'tudo', 'todas', 'todos', 'cada', 'quem', 'deus', 'cristo', 'moises'
]);

const FRACTION_MULT_DEFS = [
  { id: 'frac:1/2', value: 0.5, kind: 'fraction', label: '1/2 (Metade / Meio)', regex: /\b(?:metades?|meio|meia)\b/gi, meaning: 'Divisão ao meio em alianças (Gn 15), ofertas, tribos (meia tribo de Manassés) e restituição (Lc 19:8).' },
  { id: 'frac:1/3', value: 0.333, kind: 'fraction', label: '1/3 (Terça parte)', regex: /\b(?:ter[çc]a\s+parte|um\s+ter[çc]o|ter[çc]os?)\b/gi, meaning: 'Proporção de juízo parcial e advertência recorrente em Ezequiel 5, Zacarias 13:8 e nas trombetas de Apocalipse 8.' },
  { id: 'frac:1/4', value: 0.25, kind: 'fraction', label: '1/4 (Quarta parte)', regex: /\b(?:quarta\s+parte|um\s+quarto)\b/gi, meaning: 'Porção simbólica usada em medidas de oferendas e no quarto selo de Apocalipse 6:8.' },
  { id: 'frac:1/5', value: 0.2, kind: 'fraction', label: '1/5 (Quinta parte)', regex: /\b(?:quinta\s+parte|um\s+quinto)\b/gi, meaning: 'Acréscimo legal de 20% exigido nas ofertas de restituição e resgate (Lv 5:16; 27:13) e tributo no Egito (Gn 47:24).' },
  { id: 'frac:1/10', value: 0.1, kind: 'fraction', label: '1/10 (Dízimo / Décima)', regex: /\b(?:d[íi]zimos?|d[ée]cima\s+parte)\b/gi, meaning: 'Consagração da décima parte como reconhecimento de que tudo pertence a Deus (Gn 14:20; Lv 27:30; Ml 3:10).' },
  { id: 'mult:2', value: 2.001, kind: 'multiple', label: '2× (Dobro / Duplo)', regex: /\b(?:dobro|dobrad[oa]s?|dupl[oa]s?|duplicad[oa]s?|por[çc][ãa]o\s+dobrada)\b/gi, meaning: 'Porção dobrada do primogênito (Dt 21:17), pedido de Eliseu (2Rs 2:9), restauração de Jó (Jó 42:10) e dupla honra (1Tm 5:17).' },
  { id: 'mult:3', value: 3.001, kind: 'multiple', label: '3× (Triplo / Tríplice)', regex: /\b(?:tripl[oa]s?|tr[íi]plice)\b/gi, meaning: 'Força multiplicada e confirmação plena (ex.: cordão de três dobras em Ec 4:12).' },
  { id: 'mult:4', value: 4.001, kind: 'multiple', label: '4× (Quádruplo)', regex: /\b(?:qu[áa]drupl[oa]s?|quatro\s+vezes\s+mais)\b/gi, meaning: 'Restituição legal por roubo de ovelha (Êx 22:1; 2Sm 12:6) e compromisso de Zaqueu (Lc 19:8).' },
  { id: 'mult:7', value: 7.001, kind: 'multiple', label: '7× (Sétuplo)', regex: /\b(?:s[ée]tupl[oa]s?|sete\s+vezes\s+(?:mais|tanto))\b/gi, meaning: 'Intensidade plena de proteção, disciplina ou purificação (Gn 4:15; Lv 26:18; Sl 12:6; Pv 6:31).' },
  { id: 'mult:100', value: 100.001, kind: 'multiple', label: '100× (Cêntuplo)', regex: /\b(?:c[êe]ntupl[oa]s?|cem\s+vezes\s+(?:mais|tanto))\b/gi, meaning: 'Colheita extraordinária de Isaque (Gn 26:12) e recompensa prometida aos discípulos do Reino (Mt 19:29; Mc 10:30).' }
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

function extractNumbersFromPlainText(plain, { includeOrdinals = true, includeFractions = true } = {}) {
  if (!plain) return [];
  const results = [];

  // 1. Algarismos cardinais (ex: 7, 40, 1.000, 144.000)
  const digitMatches = plain.match(/(?<![\p{L}\p{N}])\d{1,3}(?:\.\d{3})*(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])\d+(?![\p{L}\p{N}])/gu) || [];
  for (const raw of digitMatches) {
    const val = Number(raw.replace(/\./g, ''));
    if (Number.isFinite(val) && val > 0 && val <= 999999999) {
      results.push({ id: String(val), value: val, label: val.toLocaleString('pt-BR'), kind: 'cardinal', matched: raw });
    }
  }

  // 2. Cardinais e Ordinais por extenso
  const tokens = plain.match(/[\p{L}]+/gu) || [];
  const normTokens = tokens.map((t) => normalizeWordKey(t));

  let i = 0;
  while (i < normTokens.length) {
    const w = normTokens[i];
    const isCard = Object.prototype.hasOwnProperty.call(CARDINAL_VALUES, w);
    const isOrd = includeOrdinals && Object.prototype.hasOwnProperty.call(ORDINAL_VALUES, w);
    const isMult = Object.prototype.hasOwnProperty.call(MULT_VALUES, w);

    if (!isCard && !isOrd && !isMult) {
      i++;
      continue;
    }

    // Evita confundir "segundo" preposição ("segundo a lei", "segundo o seu") com numeral ordinal
    if (w === 'segundo' && isOrd) {
      const prev = i > 0 ? normTokens[i - 1] : '';
      const next = i + 1 < normTokens.length ? normTokens[i + 1] : '';
      const hasOrdinalPrev = ['o', 'no', 'do', 'ao', 'pelo', 'meu', 'seu', 'este'].includes(prev);
      if (!hasOrdinalPrev && SEGUNDO_PREP_NEXT.has(next)) {
        i++;
        continue;
      }
    }

    // Evita contar "terça parte", "quarta parte", "quinta parte", "décima parte" aqui quando frações estão separadas
    if (isOrd && (w === 'terca' || w === 'quarta' || w === 'quinta' || w === 'decima') && normTokens[i + 1] === 'parte') {
      i++;
      continue;
    }

    const seqWords = [w];
    const rawSeq = [tokens[i]];
    let hasOrdinalInSeq = isOrd;
    let j = i + 1;

    while (j < normTokens.length) {
      const nxt = normTokens[j];
      const nxtCard = Object.prototype.hasOwnProperty.call(CARDINAL_VALUES, nxt);
      const nxtOrd = includeOrdinals && Object.prototype.hasOwnProperty.call(ORDINAL_VALUES, nxt);
      const nxtMult = Object.prototype.hasOwnProperty.call(MULT_VALUES, nxt);
      if (nxtCard || nxtOrd || nxtMult) {
        if (nxtOrd) hasOrdinalInSeq = true;
        seqWords.push(nxt);
        rawSeq.push(tokens[j]);
        j++;
      } else if (nxt === 'e' && j + 1 < normTokens.length) {
        const after = normTokens[j + 1];
        if (
          Object.prototype.hasOwnProperty.call(CARDINAL_VALUES, after) ||
          (includeOrdinals && Object.prototype.hasOwnProperty.call(ORDINAL_VALUES, after)) ||
          Object.prototype.hasOwnProperty.call(MULT_VALUES, after)
        ) {
          rawSeq.push(tokens[j]);
          j++;
        } else {
          break;
        }
      } else {
        break;
      }
    }

    i = j;

    if (seqWords.length === 1 && (seqWords[0] === 'um' || seqWords[0] === 'uma')) {
      continue;
    }

    let total = 0;
    let current = 0;
    for (const sw of seqWords) {
      if (Object.prototype.hasOwnProperty.call(MULT_VALUES, sw)) {
        const mult = MULT_VALUES[sw];
        current = current === 0 ? mult : current * mult;
        total += current;
        current = 0;
      } else if (Object.prototype.hasOwnProperty.call(CARDINAL_VALUES, sw)) {
        current += CARDINAL_VALUES[sw];
      } else if (Object.prototype.hasOwnProperty.call(ORDINAL_VALUES, sw)) {
        current += ORDINAL_VALUES[sw];
      }
    }
    total += current;

    if (total > 0 && total <= 999999999) {
      results.push({
        id: hasOrdinalInSeq ? `ord:${total}` : String(total),
        value: total,
        label: hasOrdinalInSeq ? `${total.toLocaleString('pt-BR')}º (Ordinal)` : total.toLocaleString('pt-BR'),
        kind: hasOrdinalInSeq ? 'ordinal' : 'cardinal',
        matched: rawSeq.join(' ')
      });
    }
  }

  // 3. Frações e Multiplicativos (dobro, metade, terça parte, dízimo, quádruplo, sétuplo, cêntuplo...)
  if (includeFractions) {
    for (const def of FRACTION_MULT_DEFS) {
      def.regex.lastIndex = 0;
      let m;
      while ((m = def.regex.exec(plain)) !== null) {
        results.push({
          id: def.id,
          value: def.value,
          label: def.label,
          kind: def.kind,
          meaningOverride: def.meaning,
          matched: m[0]
        });
      }
    }
  }

  return results;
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

export async function analyzeBiblicalNumbers({
  bible = null,
  scope = { type: 'group', groupId: 'gospels' },
  includeOrdinals = true,
  includeFractions = true,
  onProgress = null,
  signal = null
} = {}) {
  const activeBible = bible || store.getActiveBible();
  if (!activeBible) throw new Error('Nenhuma Bíblia ativa para analisar.');

  const adapter = getAdapterForModule(activeBible);
  if (!adapter) throw new Error('Adaptador da Bíblia ativa indisponível.');

  const scopeSig = scope.type === 'book' ? `bk:${scope.book}` : `gr:${scope.groupId || 'gospels'}`;
  const cacheKey = `dyn3|${activeBible.path}|${scopeSig}|o${includeOrdinals ? 1 : 0}|f${includeFractions ? 1 : 0}`;

  if (numbersCache.has(cacheKey)) {
    const hit = numbersCache.get(cacheKey);
    numbersCache.delete(cacheKey);
    numbersCache.set(cacheKey, hit);
    return hit;
  }

  const resolved = await resolveScopeTasks(activeBible, adapter, scope);
  const totalChapters = resolved.tasks.length;
  if (!totalChapters) throw new Error('Nenhum capítulo disponível neste escopo.');

  const statsById = new Map();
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

        const hits = extractNumbersFromPlainText(plain, { includeOrdinals, includeFractions });
        if (!hits.length) continue;

        const seenInVerse = new Set();

        for (const h of hits) {
          let rec = statsById.get(h.id);
          if (!rec) {
            rec = {
              id: h.id,
              value: h.value,
              label: h.label,
              kind: h.kind || 'cardinal',
              meaning: h.meaningOverride || SYMBOLIC_MEANINGS[h.value] || '',
              count: 0,
              verseCount: 0,
              otCount: 0,
              ntCount: 0,
              byUnit: new Map(),
              samples: []
            };
            statsById.set(h.id, rec);
          }

          rec.count += 1;
          if (isOT) rec.otCount += 1;
          else rec.ntCount += 1;
          rec.byUnit.set(uKey, (rec.byUnit.get(uKey) || 0) + 1);

          if (!seenInVerse.has(h.id)) {
            seenInVerse.add(h.id);
            rec.verseCount += 1;
            if (rec.samples.length < 40) {
              const snippet = plain.length > 155 ? `${plain.slice(0, 153).trim()}…` : plain;
              rec.samples.push({
                book,
                chapter,
                verse: vNum,
                ref: formatReference(book, chapter, vNum),
                shortRef: `${getBookShortAbbr(book)} ${chapter}:${vNum}`,
                matchedTerm: h.matched,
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

  let totalNumberHits = 0;
  const numbers = Array.from(statsById.values())
    .sort((a, b) => (b.count - a.count) || (a.value - b.value))
    .map((rec, idx) => {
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
        kind: rec.kind,
        meaning: rec.meaning,
        color: NUMBER_PALETTE[idx % NUMBER_PALETTE.length],
        count: rec.count,
        verseCount: rec.verseCount,
        otCount: rec.otCount,
        ntCount: rec.ntCount,
        distribution,
        samples: rec.samples
      };
    });

  const topNumber = numbers[0] || null;

  const result = {
    bibleLabel: activeBible.abbr || activeBible.title || activeBible.fileName || 'Bíblia',
    scopeLabel: resolved.label,
    unitMode: resolved.unitMode,
    includeOrdinals,
    includeFractions,
    totalChapters,
    totalVerses,
    totalNumberHits,
    uniqueNumbersCount: numbers.length,
    topNumberId: topNumber ? topNumber.id : '',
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
    if (cat.test && cat.test.test(clean)) return cat;
  }
  return QUESTION_CATEGORIES[QUESTION_CATEGORIES.length - 1];
}

function extractQuestionsFromVerseText(plain) {
  if (!plain || !plain.includes('?')) return [];
  const parts = plain.split('?');
  const out = [];
  for (let i = 0; i < parts.length - 1; i++) {
    let seg = parts[i].trim();
    if (!seg) continue;
    const cutIdx = Math.max(seg.lastIndexOf('.'), seg.lastIndexOf('!'), seg.lastIndexOf(':'));
    if (cutIdx >= 0 && seg.length - cutIdx > 4) {
      seg = seg.slice(cutIdx + 1).trim();
    }
    seg = seg.replace(/^[«"'—–\-\s]+/, '').trim();
    if (seg.length >= 3) out.push(`${seg}?`);
  }
  return out;
}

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
  if (!totalChapters) throw new Error('Nenhum capítulo disponível neste escopo.');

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

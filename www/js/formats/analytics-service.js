import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import { getAdapterForModule } from './format-registry.js';

const MAX_CACHE_ENTRIES = 10;
const analysisCache = new Map();

// Formas canônicas de nomes sagrados e próprios bíblicos quando normalizados em minúsculas.
// Para "Deus", respeita o contexto quando há contagem real do texto (mantém "deus" se o escopo tratar só de deuses pagãos).
const SACRED_PROPER_DISPLAY_MAP = Object.freeze({
  jesus: 'Jesus',
  cristo: 'Cristo',
  messias: 'Messias',
  jave: 'Javé',
  jeova: 'Jeová',
  yhwh: 'YHWH',
  yahweh: 'Yahweh',
  emanuel: 'Emanuel',
  'todo-poderoso': 'Todo-Poderoso',
  altissimo: 'Altíssimo',
  onipotente: 'Onipotente',
  israel: 'Israel',
  jerusalem: 'Jerusalém',
  juda: 'Judá',
  galileia: 'Galileia',
  samaria: 'Samaria',
  judeia: 'Judeia',
  egito: 'Egito',
  babilonia: 'Babilônia',
  assiria: 'Assíria',
  roma: 'Roma',
  adao: 'Adão',
  eva: 'Eva',
  noe: 'Noé',
  abraao: 'Abraão',
  isaque: 'Isaque',
  jaco: 'Jacó',
  jose: 'José',
  moises: 'Moisés',
  arao: 'Arão',
  josue: 'Josué',
  samuel: 'Samuel',
  davi: 'Davi',
  salomao: 'Salomão',
  elias: 'Elias',
  eliseu: 'Eliseu',
  isaias: 'Isaías',
  jeremias: 'Jeremias',
  ezequiel: 'Ezequiel',
  daniel: 'Daniel',
  maria: 'Maria',
  joao: 'João',
  pedro: 'Pedro',
  paulo: 'Paulo',
  saulo: 'Saulo',
  tiago: 'Tiago',
  lucas: 'Lucas',
  mateus: 'Mateus',
  marcos: 'Marcos',
  estevao: 'Estêvão',
  barnabe: 'Barnabé',
  timoteo: 'Timóteo',
  tito: 'Tito',
  satanas: 'Satanás'
});

function normalizeSimpleAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Formata uma palavra ou lista curta de termos bíblicos preservando "Deus" (D maiúsculo)
 * e nomes próprios/sagrados, exceto quando `displayCounts` mostra que no texto analisado
 * a forma minúscula (ex.: "deus deste século", "deus estranho") é predominante (>= 85%).
 */
export function formatSacredDisplayWord(rawWord, displayCounts = null) {
  const clean = String(rawWord || '').trim();
  if (!clean) return '';

  // Se for uma expressão com vírgulas ou '+', formata cada termo
  if (/[,+]/.test(clean)) {
    return clean
      .split(/([,+])/)
      .map((part) => {
        if (part === ',' || part === '+') return part === '+' ? ' + ' : ', ';
        const trimmed = part.trim();
        return trimmed ? formatSacredDisplayWord(trimmed, null) : '';
      })
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const ascii = normalizeSimpleAscii(clean);

  // Tratamento cuidadoso para "Deus" vs "deus" (falsos deuses)
  if (ascii === 'deus') {
    if (displayCounts instanceof Map && displayCounts.size > 0) {
      let upperCount = 0;
      let lowerCount = 0;
      for (const [form, cnt] of displayCounts.entries()) {
        if (form === 'Deus' || form === 'DEUS') upperCount += cnt;
        else if (form === 'deus') lowerCount += cnt;
      }
      if (lowerCount > 0 && upperCount === 0) return 'deus';
      if (lowerCount > 0 && lowerCount >= (upperCount + lowerCount) * 0.85) return 'deus';
    }
    return 'Deus';
  }

  // Nunca força maiúscula em "deuses", "deusa", "deusas"
  if (ascii === 'deuses' || ascii === 'deusa' || ascii === 'deusas') {
    return clean.toLowerCase();
  }

  if (SACRED_PROPER_DISPLAY_MAP[ascii]) {
    return SACRED_PROPER_DISPLAY_MAP[ascii];
  }

  if (displayCounts instanceof Map && displayCounts.size > 0) {
    let bestForm = clean;
    let bestCount = -1;
    let lowerVariant = '';
    let lowerCount = 0;

    for (const [form, cnt] of displayCounts.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        bestForm = form;
      }
      if (form === form.toLowerCase() && cnt > lowerCount) {
        lowerCount = cnt;
        lowerVariant = form;
      }
    }
    if (lowerVariant && lowerCount >= bestCount * 0.35) {
      return lowerVariant;
    }
    return bestForm;
  }

  return clean;
}

// 19 conjuntos canônicos com relação literária, histórica ou teológica
export const CANON_BOOK_GROUPS = [
  { id: 'all', label: 'Toda a Bíblia (66 livros)', shortLabel: 'Bíblia inteira', category: 'Cânon', books: rangeBooks(1, 66) },
  { id: 'ot', label: 'Antigo Testamento (39 livros)', shortLabel: 'Antigo Testamento', category: 'Cânon', books: rangeBooks(1, 39) },
  { id: 'nt', label: 'Novo Testamento (27 livros)', shortLabel: 'Novo Testamento', category: 'Cânon', books: rangeBooks(40, 66) },

  { id: 'pentateuch', label: 'Pentateuco / Lei (Gn–Dt)', shortLabel: 'Pentateuco', category: 'Antigo Testamento', books: rangeBooks(1, 5) },
  { id: 'historical', label: 'Livros Históricos (Js–Et)', shortLabel: 'Históricos', category: 'Antigo Testamento', books: rangeBooks(6, 17) },
  { id: 'poetic', label: 'Poéticos e Sapienciais (Jó–Ct)', shortLabel: 'Poéticos', category: 'Antigo Testamento', books: rangeBooks(18, 22) },
  { id: 'major_prophets', label: 'Profetas Maiores (Is–Dn)', shortLabel: 'Profetas Maiores', category: 'Antigo Testamento', books: rangeBooks(23, 27) },
  { id: 'minor_prophets', label: 'Profetas Menores (Os–Ml)', shortLabel: 'Profetas Menores', category: 'Antigo Testamento', books: rangeBooks(28, 39) },
  { id: 'post_exilic', label: 'Escritos Pós-Exílicos (Ed, Ne, Et, Ag, Zc, Ml)', shortLabel: 'Pós-Exílicos', category: 'Antigo Testamento', books: [15, 16, 17, 37, 38, 39] },

  { id: 'gospels', label: 'Todos os Evangelhos (Mt–Jo)', shortLabel: 'Evangelhos', category: 'Novo Testamento', books: [40, 41, 42, 43] },
  { id: 'synoptics', label: 'Evangelhos Sinóticos (Mt, Mc, Lc)', shortLabel: 'Sinóticos', category: 'Novo Testamento', books: [40, 41, 42] },
  { id: 'lukan', label: 'Obra de Lucas (Lucas e Atos)', shortLabel: 'Lucas + Atos', category: 'Novo Testamento', books: [42, 44] },
  { id: 'johannine', label: 'Escritos Joaninos (Jo, 1–3Jo, Ap)', shortLabel: 'Joaninos', category: 'Novo Testamento', books: [43, 62, 63, 64, 66] },
  { id: 'pauline', label: 'Todas as Cartas Paulinas (Rm–Fm)', shortLabel: 'Cartas Paulinas', category: 'Novo Testamento', books: rangeBooks(45, 57) },
  { id: 'paul_major', label: 'Grandes Epístolas de Paulo (Rm, 1–2Co, Gl)', shortLabel: 'Grandes de Paulo', category: 'Novo Testamento', books: [45, 46, 47, 48] },
  { id: 'paul_prison', label: 'Cartas da Prisão (Ef, Fp, Cl, Fm)', shortLabel: 'Cartas da Prisão', category: 'Novo Testamento', books: [49, 50, 51, 57] },
  { id: 'paul_pastoral', label: 'Cartas Pastorais (1–2Tm, Tt)', shortLabel: 'Pastorais', category: 'Novo Testamento', books: [54, 55, 56] },
  { id: 'general_epistles', label: 'Cartas Gerais (Hb–Jd)', shortLabel: 'Cartas Gerais', category: 'Novo Testamento', books: rangeBooks(58, 65) },
  { id: 'apocalyptic', label: 'Literatura Apocalíptica (Dn e Ap)', shortLabel: 'Apocalípticos', category: 'Temáticos', books: [27, 66] }
];

// Palavras estritamente gramaticais (artigos, preposições, pronomes, conjunções) — PT, EN e ES
const GRAMMATICAL_STOPWORDS = new Set([
  // Português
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
  'aquele', 'aqueles', 'aquilo', 'comigo', 'contigo', 'consigo', 'conosco', 'convosco',
  'cuja', 'cujas', 'cujo', 'cujos', 'onde', 'aonde', 'donde', 'porem', 'todavia', 'contudo',
  'entretanto', 'portanto', 'logo', 'senao', 'embora', 'enquanto', 'conforme', 'segundo',
  // Inglês (para Bíblias em inglês)
  'the', 'and', 'of', 'to', 'in', 'that', 'is', 'was', 'for', 'it', 'with', 'as', 'his', 'on',
  'be', 'at', 'by', 'i', 'this', 'had', 'not', 'are', 'but', 'from', 'or', 'have', 'an',
  'they', 'which', 'one', 'you', 'were', 'her', 'all', 'she', 'there', 'would', 'their',
  'we', 'him', 'been', 'has', 'when', 'who', 'will', 'more', 'no', 'if', 'out', 'so', 'up',
  'into', 'than', 'its', 'them', 'can', 'only', 'other', 'some', 'could', 'these', 'may',
  'then', 'do', 'my', 'your', 'our', 'thy', 'thee', 'thou', 'ye', 'unto', 'shall', 'shalt',
  'hath', 'hast', 'doth', 'dost', 'upon', 'also', 'did', 'said', 'were', 'what', 'where',
  // Espanhol (para Bíblias em espanhol)
  'el', 'los', 'las', 'un', 'una', 'unos', 'unas', 'y', 'o', 'u', 'en', 'del', 'al', 'con',
  'sin', 'por', 'para', 'sobre', 'entre', 'hasta', 'desde', 'hacia', 'pero', 'mas', 'sino',
  'porque', 'pues', 'que', 'quien', 'quienes', 'cual', 'cuales', 'cuyo', 'cuya', 'yo', 'tu',
  'el', 'ella', 'nosotros', 'vosotros', 'ellos', 'ellas', 'me', 'te', 'le', 'les', 'nos',
  'mi', 'mis', 'su', 'sus', 'nuestro', 'nuestra', 'vuestro', 'vuestra', 'este', 'esta', 'ese',
  'esa', 'aquel', 'aquella', 'esto', 'eso', 'aquello', 'no', 'ni', 'si', 'ya', 'muy'
]);

// Conectivos narrativos e verbos auxiliares removidos no modo "Foco Temático"
const NARRATIVE_FILLER_STOPWORDS = new Set([
  'agora', 'ai', 'ainda', 'algum', 'alguma', 'alguns', 'algumas', 'ali', 'antes', 'apenas',
  'apos', 'aqui', 'assim', 'bem', 'cada', 'cerca', 'coisa', 'coisas', 'daquele', 'daquela',
  'daqueles', 'daquelas', 'daquilo', 'dar', 'dava', 'deixou', 'depois', 'deram', 'deu', 'deve',
  'devem', 'disse', 'disseram', 'diz', 'dizem', 'dizendo', 'dizer', 'dizia', 'diziam', 'e',
  'eis', 'entao', 'entrou', 'era', 'eram', 'estao', 'estar', 'estava', 'estavam', 'esteja',
  'esteve', 'estiver', 'estiveram', 'estou', 'faca', 'facam', 'fala', 'falando', 'falar',
  'falaram', 'falou', 'faz', 'fazem', 'fazendo', 'fazer', 'fazia', 'fez', 'ficou', 'fizeram',
  'foi', 'for', 'fora', 'foram', 'fosse', 'fossem', 'fui', 'ha', 'havia', 'haviam', 'houve',
  'ia', 'iam', 'indo', 'ir', 'ja', 'mais', 'meio', 'menos', 'mesma', 'mesmo', 'mesmos',
  'modo', 'muita', 'muitas', 'muito', 'muitos', 'nada', 'nenhum', 'nenhuma', 'ninguem',
  'novo', 'nunca', 'ora', 'outra', 'outras', 'outro', 'outros', 'parece', 'passou', 'pode',
  'podem', 'poder', 'podia', 'pois', 'porquanto', 'pouco', 'propria', 'proprio', 'quando',
  'quanto', 'quase', 'quer', 'queria', 'quis', 'respondeu', 'responderam', 'sabe', 'sabem',
  'sabendo', 'saber', 'sabia', 'saiu', 'sao', 'seja', 'sejam', 'sempre', 'sendo', 'ser',
  'sera', 'serao', 'seria', 'sido', 'sim', 'so', 'somente', 'sou', 'tal', 'tais', 'tambem',
  'tanto', 'tem', 'tendo', 'tenha', 'tenham', 'tenho', 'ter', 'tera', 'terao', 'teve', 'tinha',
  'tinham', 'tiver', 'tiveram', 'toda', 'todas', 'todo', 'todos', 'tornou', 'tudo', 'vai',
  'vamos', 'vao', 'veio', 'vem', 'vendo', 'ver', 'vez', 'vezes', 'vieram', 'vindo', 'vir',
  'viram', 'viu', 'voltou', 'dijo', 'dijeron', 'hablo', 'entonces', 'tambien', 'todo', 'todos',
  'said', 'saying', 'came', 'went', 'made', 'done', 'there', 'therefore', 'behold', 'now'
]);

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

function rangeBooks(start, end) {
  const arr = [];
  for (let i = start; i <= end; i++) arr.push(i);
  return arr;
}

export function normalizeWordKey(word) {
  return String(word || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function getBookShortAbbr(bookId) {
  const b = Number(bookId) || 1;
  return SHORT_BOOK_ABBR[b] || getBookName(b).slice(0, 4);
}

export function getBookGroupById(groupId) {
  return CANON_BOOK_GROUPS.find((g) => g.id === groupId) || CANON_BOOK_GROUPS[0];
}

export function clearAnalyticsCache() {
  analysisCache.clear();
}

function decodeBasicEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;|&ndash;/gi, ' ');
}

function extractCleanVersePlainText(verseObj) {
  if (!verseObj) return '';
  const rawHtml = String(verseObj.html || verseObj.text || '').trim();
  if (!rawHtml) return '';

  const stripHtml = (s) => decodeBasicEntities(
    s
      .replace(/<button\b[^>]*class="[^"]*v-fn-btn[^"]*"[^>]*>[\s\S]*?<\/button>/gi, ' ')
      .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/(?:p|div|li|span)>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
  )
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  // Remove tags léxicas (Strong, morfologia, LN, BDB, TWOT, GK) para não poluir a contagem de palavras
  const withoutLexBadges = rawHtml.replace(
    /<(?:span|a|button)\b[^>]*\bdata-(?:strong|morph|ln|bdb|twot|gk|hgk)\b[^>]*>[\s\S]*?<\/(?:span|a|button)>/gi,
    ' '
  );

  // Para Bíblias interlineares, tenta priorizar a linha traduzida/glossário quando existir
  if (rawHtml.includes('il-block')) {
    const glossParts = [];
    const glossRe = /<span\b[^>]*class="[^"]*(?:il-gloss|shb-gloss|il-tr)[^"]*"[^>]*>([\s\S]*?)<\/span>/gi;
    let gm;
    while ((gm = glossRe.exec(rawHtml)) !== null) {
      const txt = stripHtml(gm[1]);
      if (txt && txt !== '—' && txt !== '-') glossParts.push(txt);
    }
    if (glossParts.length >= 2) {
      return glossParts.join(' ');
    }
  }

  const clean = stripHtml(withoutLexBadges);
  return clean.length >= 2 ? clean : stripHtml(rawHtml);
}

function extractStrongTokensFromVerseHtml(rawHtml) {
  const html = String(rawHtml || '');
  if (!html || !html.includes('data-strong')) return [];

  const tokens = [];
  // Captura código Strong e eventual palavra imediatamente anterior para legenda amigável
  const re = /([^\s<>.,;:!?()"'«»]{2,28})?\s*<(?:span|a|button)\b[^>]*\bdata-strong="([HG]\d{1,5}[a-z]?)"[^>]*>[\s\S]*?<\/(?:span|a|button)>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const code = String(m[2] || '').toUpperCase().trim();
    if (!code) continue;
    const rawGloss = m[1] ? decodeBasicEntities(m[1]).replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '') : '';
    tokens.push({ code, gloss: rawGloss });
  }
  return tokens;
}

function tokenizeWords(plainText) {
  if (!plainText) return [];
  // Mantém palavras Unicode (incluindo acentos, hebraico, grego e hífens internos como "guarda-costas")
  const matches = plainText.match(/[\p{L}]+(?:[-'][\p{L}]+)*/gu);
  return matches || [];
}

async function getBooksCached(bible, adapter) {
  const cached = store.getCachedBooks(bible.path);
  if (Array.isArray(cached) && cached.length) return cached;
  const books = await adapter.getAvailableBooks(bible.path);
  if (Array.isArray(books) && books.length) {
    store.setCachedBooks(bible.path, books);
  }
  return Array.isArray(books) ? books : [];
}

async function getChaptersCached(bible, adapter, bookId) {
  const cached = store.getCachedChapters(bible.path, bookId);
  if (Array.isArray(cached) && cached.length) return cached;
  const chapters = await adapter.getChaptersForBook(bible.path, bookId);
  if (Array.isArray(chapters) && chapters.length) {
    store.setCachedChapters(bible.path, bookId, chapters);
  }
  return Array.isArray(chapters) ? chapters : [];
}

/**
 * Monta a lista exata de unidades (livro + capítulo) a analisar para o escopo pedido.
 * scopeType: 'chapter' | 'book' | 'group' | 'custom'
 */
async function resolveTargetUnits(bible, adapter, scope) {
  const availableBooks = await getBooksCached(bible, adapter);
  const availSet = new Set(availableBooks.map(Number));

  const scopeType = scope && scope.type ? scope.type : 'book';

  if (scopeType === 'chapter') {
    const book = Number(scope.book) || availableBooks[0] || 1;
    const chapter = Number(scope.chapter) || 1;
    return {
      label: formatReference(book, chapter),
      unitMode: 'verse',
      booksIncluded: [book],
      chapterTasks: [{ book, chapter }]
    };
  }

  if (scopeType === 'book') {
    const book = Number(scope.book) || availableBooks[0] || 1;
    const chapters = await getChaptersCached(bible, adapter, book);
    return {
      label: getBookName(book),
      unitMode: 'chapter',
      booksIncluded: [book],
      chapterTasks: chapters.map((ch) => ({ book, chapter: Number(ch) }))
    };
  }

  let bookList = [];
  let label = '';

  if (scopeType === 'custom' && Array.isArray(scope.books) && scope.books.length) {
    bookList = Array.from(new Set(scope.books.map(Number))).filter((b) => availSet.has(b)).sort((a, b) => a - b);
    label = bookList.length <= 3
      ? bookList.map((b) => getBookShortAbbr(b)).join(', ')
      : `Seleção personalizada (${bookList.length} livros)`;
  } else {
    const group = getBookGroupById(scope && scope.groupId ? scope.groupId : 'gospels');
    bookList = group.books.filter((b) => availSet.has(b));
    label = group.label;
  }

  const chapterTasks = [];
  for (const book of bookList) {
    const chapters = await getChaptersCached(bible, adapter, book);
    for (const ch of chapters) {
      chapterTasks.push({ book, chapter: Number(ch) });
    }
  }

  return {
    label,
    unitMode: bookList.length === 1 ? 'chapter' : 'book',
    booksIncluded: bookList,
    chapterTasks
  };
}

/**
 * Executa a análise de frequência de palavras (ou códigos Strong) sobre a Bíblia ativa
 * no escopo escolhido (capítulo, livro, conjunto canônico ou seleção personalizada).
 */
export async function analyzeBibleTextScope({
  bible = null,
  scope = { type: 'book', book: 1, chapter: 1, groupId: 'gospels', books: [] },
  mode = 'words', // 'words' | 'strong'
  filterStopwords = true,
  thematicFocus = true,
  minLength = 2,
  maxWords = 120,
  customExcluded = [],
  onProgress = null,
  signal = null
} = {}) {
  const activeBible = bible || store.getActiveBible();
  if (!activeBible) {
    throw new Error('Nenhuma Bíblia ativa para analisar.');
  }

  const adapter = getAdapterForModule(activeBible);
  if (!adapter) {
    throw new Error('Adaptador da Bíblia ativa indisponível.');
  }

  const normalizedExcluded = Array.from(
    new Set((Array.isArray(customExcluded) ? customExcluded : []).map(normalizeWordKey).filter(Boolean))
  ).sort();

  const scopeSig = scope.type === 'chapter'
    ? `ch:${scope.book}:${scope.chapter}`
    : (scope.type === 'book'
      ? `bk:${scope.book}`
      : (scope.type === 'custom'
        ? `cu:${(scope.books || []).slice().sort((a, b) => a - b).join(',')}`
        : `gr:${scope.groupId || 'gospels'}`));

  const cacheKey = [
    activeBible.path,
    scopeSig,
    mode,
    filterStopwords ? '1' : '0',
    thematicFocus ? '1' : '0',
    Number(minLength) || 2,
    normalizedExcluded.join(',')
  ].join('|');

  if (analysisCache.has(cacheKey)) {
    const cached = analysisCache.get(cacheKey);
    // Atualiza ordem LRU
    analysisCache.delete(cacheKey);
    analysisCache.set(cacheKey, cached);
    return cached;
  }

  const resolved = await resolveTargetUnits(activeBible, adapter, scope);
  if (signal && signal.aborted) {
    throw new Error('Análise cancelada.');
  }

  const tasks = resolved.chapterTasks;
  const totalChapters = tasks.length;
  if (!totalChapters) {
    throw new Error('Nenhum capítulo disponível neste módulo para o conjunto escolhido.');
  }

  const excludedSet = new Set(normalizedExcluded);
  const useStrongMode = mode === 'strong';

  const termStats = new Map();
  // Distribuição de tamanho (palavras totais por unidade — capítulo ou livro)
  const unitWordTotals = new Map();
  const unitLabels = new Map();
  const unitOrder = [];

  let totalVerses = 0;
  let totalRawWords = 0;
  let totalCountedTokens = 0;
  let chaptersDone = 0;

  const ensureUnit = (unitKey, unitLabel) => {
    if (!unitWordTotals.has(unitKey)) {
      unitWordTotals.set(unitKey, 0);
      unitLabels.set(unitKey, unitLabel);
      unitOrder.push(unitKey);
    }
  };

  // Processa em pequenos lotes paralelos para manter a interface fluida no Android
  const BATCH_SIZE = 6;
  for (let i = 0; i < totalChapters; i += BATCH_SIZE) {
    if (signal && signal.aborted) {
      throw new Error('Análise cancelada.');
    }

    const batch = tasks.slice(i, i + BATCH_SIZE);
    const batchResults = await Promise.all(
      batch.map((t) =>
        adapter
          .getChapterVerses(activeBible.path, t.book, t.chapter, {
            showStrongs: useStrongMode,
            showMorph: false
          })
          .then((verses) => ({ book: t.book, chapter: t.chapter, verses: Array.isArray(verses) ? verses : [] }))
          .catch(() => ({ book: t.book, chapter: t.chapter, verses: [] }))
      )
    );

    if (signal && signal.aborted) {
      throw new Error('Análise cancelada.');
    }

    for (const item of batchResults) {
      const { book, chapter, verses } = item;
      const unitKey = resolved.unitMode === 'book'
        ? `b:${book}`
        : (resolved.unitMode === 'chapter' ? `c:${book}:${chapter}` : `c:${book}:${chapter}`);
      const unitLabel = resolved.unitMode === 'book'
        ? getBookShortAbbr(book)
        : `Cap. ${chapter}`;

      if (resolved.unitMode !== 'verse') {
        ensureUnit(unitKey, unitLabel);
      }

      for (const v of verses) {
        const vNum = Number(v && v.verse) || 0;
        if (!vNum) continue;
        totalVerses++;

        const plain = extractCleanVersePlainText(v);
        const rawTokens = tokenizeWords(plain);
        totalRawWords += rawTokens.length;

        const effUnitKey = resolved.unitMode === 'verse' ? `v:${vNum}` : unitKey;
        const effUnitLabel = resolved.unitMode === 'verse' ? `v.${vNum}` : unitLabel;
        ensureUnit(effUnitKey, effUnitLabel);
        unitWordTotals.set(effUnitKey, (unitWordTotals.get(effUnitKey) || 0) + rawTokens.length);

        const snippet = plain.length > 150 ? `${plain.slice(0, 148).trim()}…` : plain;

        if (useStrongMode) {
          const strongs = extractStrongTokensFromVerseHtml(v.html || '');
          const seenInVerse = new Set();

          for (const st of strongs) {
            const key = st.code;
            if (excludedSet.has(key.toLowerCase())) continue;
            totalCountedTokens++;

            let rec = termStats.get(key);
            if (!rec) {
              rec = {
                key,
                displayCounts: new Map(),
                glossCounts: new Map(),
                count: 0,
                verseCount: 0,
                byUnit: new Map(),
                occurrences: []
              };
              termStats.set(key, rec);
            }

            rec.count++;
            rec.byUnit.set(effUnitKey, (rec.byUnit.get(effUnitKey) || 0) + 1);
            if (st.gloss && st.gloss.length >= 2) {
              const gLow = st.gloss.toLowerCase();
              rec.glossCounts.set(gLow, (rec.glossCounts.get(gLow) || 0) + 1);
            }

            if (!seenInVerse.has(key)) {
              seenInVerse.add(key);
              rec.verseCount++;
              if (rec.occurrences.length < 60) {
                rec.occurrences.push({
                  book,
                  chapter,
                  verse: vNum,
                  ref: formatReference(book, chapter, vNum),
                  shortRef: `${getBookShortAbbr(book)} ${chapter}:${vNum}`,
                  snippet
                });
              }
            }
          }
        } else {
          const seenInVerse = new Set();

          for (const rawWord of rawTokens) {
            if (rawWord.length < minLength) continue;
            const key = normalizeWordKey(rawWord);
            if (!key || key.length < minLength) continue;
            if (excludedSet.has(key)) continue;
            if (filterStopwords && GRAMMATICAL_STOPWORDS.has(key)) continue;
            if (filterStopwords && thematicFocus && NARRATIVE_FILLER_STOPWORDS.has(key)) continue;

            totalCountedTokens++;

            let rec = termStats.get(key);
            if (!rec) {
              rec = {
                key,
                displayCounts: new Map(),
                count: 0,
                verseCount: 0,
                byUnit: new Map(),
                occurrences: []
              };
              termStats.set(key, rec);
            }

            rec.count++;
            rec.byUnit.set(effUnitKey, (rec.byUnit.get(effUnitKey) || 0) + 1);

            // Guarda forma gráfica original (preserva acentuação e maiúscula de nomes próprios)
            rec.displayCounts.set(rawWord, (rec.displayCounts.get(rawWord) || 0) + 1);

            if (!seenInVerse.has(key)) {
              seenInVerse.add(key);
              rec.verseCount++;
              if (rec.occurrences.length < 60) {
                rec.occurrences.push({
                  book,
                  chapter,
                  verse: vNum,
                  ref: formatReference(book, chapter, vNum),
                  shortRef: `${getBookShortAbbr(book)} ${chapter}:${vNum}`,
                  snippet
                });
              }
            }
          }
        }
      }
    }

    chaptersDone = Math.min(totalChapters, i + batch.length);
    if (typeof onProgress === 'function') {
      onProgress({
        done: chaptersDone,
        total: totalChapters,
        percent: Math.round((chaptersDone / totalChapters) * 100),
        scopeLabel: resolved.label
      });
    }
  }

  // Escolhe a melhor grafia de exibição para cada termo (prioriza minúscula quando aparece frequentemente, ou Maiúscula em nomes próprios)
  function pickBestDisplayLabel(rec) {
    if (useStrongMode) {
      let topGloss = '';
      let topGlossCount = 0;
      for (const [g, c] of rec.glossCounts.entries()) {
        if (c > topGlossCount) {
          topGlossCount = c;
          topGloss = g;
        }
      }
      return topGloss ? `${rec.key} · ${topGloss}` : rec.key;
    }

    return formatSacredDisplayWord(rec.key, rec.displayCounts);
  }

  const allSorted = Array.from(termStats.values()).sort(
    (a, b) => (b.count - a.count) || (b.verseCount - a.verseCount) || a.key.localeCompare(b.key, 'pt')
  );

  const uniqueCount = allSorted.length;
  const topSlice = allSorted.slice(0, Math.max(20, Number(maxWords) || 120));
  const maxFreq = topSlice.length ? topSlice[0].count : 1;
  const minFreq = topSlice.length ? topSlice[topSlice.length - 1].count : 1;

  // Escala suavizada (raiz quadrada) para nuvem legível com clara diferenciação visual
  const sqrtMax = Math.sqrt(maxFreq);
  const sqrtMin = Math.sqrt(minFreq);
  const sqrtSpan = Math.max(0.001, sqrtMax - sqrtMin);

  const words = topSlice.map((rec, rankIdx) => {
    const normWeight = maxFreq === minFreq
      ? 1
      : (Math.sqrt(rec.count) - sqrtMin) / sqrtSpan;

    const distribution = unitOrder.map((uKey) => ({
      unitKey: uKey,
      label: unitLabels.get(uKey) || uKey,
      count: rec.byUnit.get(uKey) || 0,
      unitTotalWords: unitWordTotals.get(uKey) || 0
    }));

    return {
      rank: rankIdx + 1,
      key: rec.key,
      label: pickBestDisplayLabel(rec),
      isStrong: useStrongMode,
      count: rec.count,
      verseCount: rec.verseCount,
      perThousand: totalRawWords > 0 ? Number(((rec.count / totalRawWords) * 1000).toFixed(2)) : 0,
      sharePct: totalCountedTokens > 0 ? Number(((rec.count / totalCountedTokens) * 100).toFixed(2)) : 0,
      weight: Number(normWeight.toFixed(4)),
      distribution,
      occurrences: rec.occurrences
    };
  });

  const vocabDensityPct = totalRawWords > 0
    ? Number(((uniqueCount / totalRawWords) * 100).toFixed(1))
    : 0;

  const result = {
    biblePath: activeBible.path,
    bibleLabel: activeBible.abbr || activeBible.title || activeBible.fileName || 'Bíblia',
    scopeType: scope.type,
    scopeLabel: resolved.label,
    unitMode: resolved.unitMode,
    booksIncluded: resolved.booksIncluded,
    totalBooks: resolved.booksIncluded.length,
    totalChapters,
    totalVerses,
    totalRawWords,
    totalCountedTokens,
    uniqueCount,
    vocabDensityPct,
    mode: useStrongMode ? 'strong' : 'words',
    filterStopwords: Boolean(filterStopwords),
    thematicFocus: Boolean(thematicFocus),
    customExcluded: normalizedExcluded,
    maxFreq,
    minFreq,
    units: unitOrder.map((uKey) => ({
      unitKey: uKey,
      label: unitLabels.get(uKey) || uKey,
      totalWords: unitWordTotals.get(uKey) || 0
    })),
    words
  };

  analysisCache.set(cacheKey, result);
  if (analysisCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = analysisCache.keys().next().value;
    if (oldestKey !== undefined) analysisCache.delete(oldestKey);
  }

  return result;
}

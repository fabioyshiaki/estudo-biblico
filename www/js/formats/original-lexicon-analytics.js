/**
 * Motor lexical do Texto Original (Lote 10 da Fase 2, 19/12/2026):
 * N2 Hapax e Vocabulário Exclusivo, N3 Raízes e Jogos de Palavras e
 * base compartilhada do N6 Ecos Lexicais.
 *
 * Consulta somente leitura o banco do Texto Original
 * (`macula_bible.db`, via nativeBridge, mesmo padrão de
 * syntax-pattern-service.js). Frequência global por lema/Strong é
 * agregada uma vez por edição e fica em cache de sessão.
 *
 * Selos: contagem de ocorrências e formas no texto = Fato;
 * atribuição de autoria e efeito retórico intencional = Inferência;
 * agrupamento por radical/semelhança sonora e escore = Modelo.
 * Sem o banco no aparelho, devolve available:false para a tela
 * degradar em pt-BR — nunca inventa ocorrência.
 */
import { nativeBridge } from '../bridge/native-bridge.js';
import { formatReference, getBookName } from '../core/canon.js';
import { getMaculaStatus } from './macula-service.js';
import { initMaculaPtCache } from './macula-pt-cache.js';
import {
  formatGlossByDisplayMode, formatTokenMorphPt, translatePosPt
} from './macula-pt-labels.js';
import { clearEbAppCache, loadEbAppJson } from './ebapp.js';
import { lxxSlugDoLivro } from './fontes-novas-service.js';

const TOKEN_COLUMNS = `id, testament, edition, book, chapter, verse, pos_idx,
  surface, normalized, lemma, translit, strong, pos, morph, stem_or_tense,
  voice, mood, gram_case, person, number, gender, gloss_en, sense_id,
  sense_num, ln_code, domain_code, core_domain, contextual_domain,
  semantic_frame, subj_ref, participant_ref`;

/** Conjuntos de autoria usados no filtro "só neste autor" (N2). */
export const LEXICON_AUTHORS = Object.freeze([
  {
    id: 'paulo', label: 'Paulo (Romanos–Filemom)',
    books: [45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57],
    note: 'inclui as pastorais e Filemom; Hebreus fica fora'
  },
  {
    id: 'lucas', label: 'Lucas (Lucas e Atos)', books: [42, 44],
    note: 'Evangelho de Lucas e Atos dos Apóstolos'
  },
  {
    id: 'joao', label: 'João (Evangelho, cartas e Apocalipse)',
    books: [43, 62, 63, 64, 66],
    note: 'agrupamento tradicional; autoria do Apocalipse é debatida'
  },
  {
    id: 'pedro', label: 'Pedro (1 e 2 Pedro)', books: [60, 61],
    note: 'as duas cartas atribuídas a Pedro'
  },
  {
    id: 'moises', label: 'Moisés (Pentateuco)', books: [1, 2, 3, 4, 5],
    note: 'Gênesis a Deuteronômio, atribuição tradicional'
  }
]);

export function authorForBook(book) {
  const b = Number(book) || 0;
  return LEXICON_AUTHORS.find((a) => a.books.includes(b)) || null;
}

export function editionForBook(book) {
  return Number(book) >= 40 ? 'SBLGNT' : 'WLC';
}

async function runQuery(sql, params = []) {
  const st = await getMaculaStatus();
  if (!st || !st.available || !st.path) return null;
  const res = await nativeBridge.queryMaculaDb(st.path, sql, params);
  return Array.isArray(res && res.rows) ? res.rows : [];
}

export async function getLexiconDbStatus() {
  const st = await getMaculaStatus().catch(() => null);
  return {
    available: Boolean(st && st.available),
    expectedPath: String((st && st.expectedPath)
      || 'EstudoBiblico/Bancos/MACULA/macula_bible.db')
  };
}


/** Cache pt-BR sem travar a tela: se o IndexedDB demorar, segue sem ele. */
export async function initPtCacheSafe(timeoutMs = 3000) {
  try {
    await Promise.race([
      initMaculaPtCache(),
      new Promise((resolve) => { setTimeout(resolve, timeoutMs); })
    ]);
  } catch (err) { /* glosa cai no original, tela não trava */ }
}

function glossDisplay(glossEn) {
  const info = formatGlossByDisplayMode(glossEn);
  return info.combined || info.display || String(glossEn || '');
}

export function posKindOf(row) {
  const raw = String((row && row.pos) || '').toLowerCase();
  if (raw === 'verb' || raw === 'v') return 'verb';
  if (raw === 'prep' || raw === 'preposition') return 'prep';
  if (raw === 'conj' || raw === 'conjunction') return 'conj';
  if (raw === 'noun' || raw === 'n' || raw === 'subs') return 'noun';
  if (raw === 'pron' || raw === 'pronoun') return 'pronoun';
  if (raw === 'adj' || raw === 'adjective') return 'adjective';
  if (raw === 'det' || raw === 'art' || raw === 'article') return 'article';
  if (raw === 'adv' || raw === 'adverb') return 'adverb';
  if (raw === 'ptcl' || raw === 'particle' || raw === 'prt') return 'particle';
  return raw || 'other';
}

const FUNCTION_POS = new Set(['article', 'prep', 'conj', 'pronoun', 'particle']);
export function isContentToken(row) {
  return Boolean(row && String(row.lemma || '').trim())
    && !FUNCTION_POS.has(posKindOf(row));
}

export function tokenSummary(row) {
  if (!row) return null;
  return {
    id: String(row.id || ''),
    book: Number(row.book) || 0,
    chapter: Number(row.chapter) || 0,
    verse: Number(row.verse) || 0,
    posIdx: Number(row.pos_idx) || 0,
    refPt: formatReference(row.book, row.chapter, row.verse),
    surface: String(row.surface || '').trim() || `(${row.lemma || '—'})`,
    normalized: String(row.normalized || ''),
    lemma: String(row.lemma || ''),
    translit: String(row.translit || ''),
    strong: String(row.strong || ''),
    pos: String(row.pos || ''),
    posKind: posKindOf(row),
    posPt: translatePosPt(row.pos),
    morph: String(row.morph || ''),
    morphPt: formatTokenMorphPt(row),
    stemOrTense: String(row.stem_or_tense || ''),
    voice: String(row.voice || ''),
    mood: String(row.mood || ''),
    gramCase: String(row.gram_case || ''),
    gloss: glossDisplay(row.gloss_en),
    isRtl: Number(row.book) <= 39
  };
}

function lemmaKey(lemma, strong) {
  return `${String(lemma || '').trim()}|${String(strong || '').trim().toUpperCase()}`;
}

/* ------------------------------------------------------------------ */
/* Índice de frequência global por edição (cache de sessão)           */
/* ------------------------------------------------------------------ */

const lemmaIndexCache = new Map(); // edition -> Promise<Map>
export function clearOriginalLexiconAnalyticsCache() { lemmaIndexCache.clear(); totalVersesCache.clear(); lxxLemmaCache.clear(); }
const totalVersesCache = new Map(); // edition -> Promise<number>

export function getLemmaIndex(edition) {
  const ed = String(edition || 'SBLGNT');
  if (!lemmaIndexCache.has(ed)) {
    const promise = (async () => {
      const rows = await runQuery(
        `SELECT lemma, strong, book, COUNT(*) AS cnt,
                COUNT(DISTINCT chapter || ':' || verse) AS verses
         FROM tokens WHERE edition = ? AND lemma <> ''
         GROUP BY lemma, strong, book`,
        [ed]
      );
      const index = new Map();
      for (const row of rows || []) {
        const key = lemmaKey(row.lemma, row.strong);
        let entry = index.get(key);
        if (!entry) {
          entry = {
            lemma: String(row.lemma || ''),
            strong: String(row.strong || ''),
            total: 0, verseTotal: 0, books: new Set(), bookCounts: new Map()
          };
          index.set(key, entry);
        }
        const book = Number(row.book) || 0;
        const cnt = Number(row.cnt) || 0;
        entry.total += cnt;
        entry.verseTotal += Number(row.verses) || 0;
        if (book) {
          entry.books.add(book);
          entry.bookCounts.set(book, (entry.bookCounts.get(book) || 0) + cnt);
        }
      }
      return index;
    })();
    promise.catch(() => lemmaIndexCache.delete(ed));
    lemmaIndexCache.set(ed, promise);
  }
  return lemmaIndexCache.get(ed);
}

export function getTotalVerses(edition) {
  const ed = String(edition || 'SBLGNT');
  if (!totalVersesCache.has(ed)) {
    const promise = (async () => {
      const rows = await runQuery(
        `SELECT COUNT(DISTINCT book || ':' || chapter || ':' || verse) AS total
         FROM tokens WHERE edition = ?`,
        [ed]
      );
      return Number(rows && rows[0] && rows[0].total) || 0;
    })();
    promise.catch(() => totalVersesCache.delete(ed));
    totalVersesCache.set(ed, promise);
  }
  return totalVersesCache.get(ed);
}

/** Tokens de um capítulo (resumos), na ordem do texto. */
export async function getChapterTokens(book, chapter) {
  const b = Number(book) || 0;
  const c = Number(chapter) || 0;
  if (!b || !c) return [];
  await initPtCacheSafe();
  const rows = await runQuery(
    `SELECT ${TOKEN_COLUMNS} FROM tokens
     WHERE edition = ? AND book = ? AND chapter = ?
     ORDER BY verse ASC, pos_idx ASC`,
    [editionForBook(b), b, c]
  );
  return (rows || []).map(tokenSummary);
}

/** Tokens de um versículo (resumos), na ordem do texto. */
export async function getVerseTokens(book, chapter, verse) {
  const b = Number(book) || 0;
  const c = Number(chapter) || 0;
  const v = Number(verse) || 0;
  if (!b || !c || !v) return [];
  await initPtCacheSafe();
  const rows = await runQuery(
    `SELECT ${TOKEN_COLUMNS} FROM tokens
     WHERE edition = ? AND book = ? AND chapter = ? AND verse = ?
     ORDER BY pos_idx ASC`,
    [editionForBook(b), b, c, v]
  );
  return (rows || []).map(tokenSummary);
}

/* ------------------------------------------------------------------ */
/* N2 — Hapax e vocabulário exclusivo                                 */
/* ------------------------------------------------------------------ */

async function scopeRepresentatives({ book, chapter, scope, author }) {
  const edition = editionForBook(book);
  if (scope === 'chapter') {
    const rows = await runQuery(
      `SELECT ${TOKEN_COLUMNS} FROM tokens
       WHERE edition = ? AND book = ? AND chapter = ? AND lemma <> ''
       ORDER BY verse ASC, pos_idx ASC`,
      [edition, book, chapter]
    );
    const byKey = new Map();
    for (const row of rows || []) {
      const key = lemmaKey(row.lemma, row.strong);
      const prev = byKey.get(key);
      if (prev) prev.scopeCount += 1;
      else byKey.set(key, { row, scopeCount: 1 });
    }
    return byKey;
  }
  const books = scope === 'author' && author ? author.books : [book];
  const placeholders = books.map(() => '?').join(',');
  // Colunas "soltas" com um único MIN(): o SQLite devolve a linha do
  // mínimo, ou seja, a primeira ocorrência de cada lema no escopo.
  const rows = await runQuery(
    `SELECT ${TOKEN_COLUMNS}, COUNT(*) AS scope_cnt,
            MIN(book * 1000000 + chapter * 1000 + verse) AS first_ref
     FROM tokens
     WHERE edition = ? AND book IN (${placeholders}) AND lemma <> ''
     GROUP BY lemma, strong`,
    [edition, ...books]
  );
  const byKey = new Map();
  for (const row of rows || []) {
    byKey.set(lemmaKey(row.lemma, row.strong), {
      row, scopeCount: Number(row.scope_cnt) || 0
    });
  }
  return byKey;
}

/**
 * Hapax e exclusivos do escopo.
 * scope: 'chapter' | 'book' | 'author'
 * filter: 'hapax' | 'book' | 'author'
 */
export async function analyzeHapax({
  book = 45, chapter = 1, scope = 'chapter', filter = 'hapax', authorId = ''
} = {}) {
  await initPtCacheSafe();
  const status = await getLexiconDbStatus();
  const b = Number(book) || 45;
  const c = Number(chapter) || 1;
  const author = LEXICON_AUTHORS.find((a) => a.id === authorId)
    || authorForBook(b)
    || LEXICON_AUTHORS[0];
  const base = {
    available: status.available,
    expectedPath: status.expectedPath,
    book: b, chapter: c, scope, filter,
    author: { id: author.id, label: author.label, books: author.books, note: author.note },
    edition: editionForBook(b),
    testamentLabel: b >= 40 ? 'Novo Testamento' : 'Antigo Testamento',
    scopeLemmas: 0,
    counts: { hapax: 0, book: 0, author: 0 },
    items: []
  };
  if (!status.available) return base;

  const [index, representatives] = await Promise.all([
    getLemmaIndex(base.edition),
    scopeRepresentatives({ book: b, chapter: c, scope, author })
  ]);
  base.scopeLemmas = representatives.size;

  const authorBooks = new Set(author.books);
  const all = [];
  for (const [key, rep] of representatives.entries()) {
    const stats = index.get(key);
    if (!stats) continue;
    const books = [...stats.books].sort((x, y) => x - y);
    const isHapax = stats.total === 1;
    const isBookExclusive = books.length === 1 && books[0] === b;
    const isAuthorExclusive = books.length > 0
      && books.every((bk) => authorBooks.has(bk));
    if (isHapax) base.counts.hapax += 1;
    if (isBookExclusive) base.counts.book += 1;
    if (isAuthorExclusive) base.counts.author += 1;
    const keep = filter === 'hapax' ? isHapax
      : filter === 'book' ? isBookExclusive
        : isAuthorExclusive;
    if (!keep) continue;
    const summary = tokenSummary(rep.row);
    all.push({
      ...summary,
      key,
      scopeCount: rep.scopeCount,
      total: stats.total,
      verseTotal: stats.verseTotal,
      bookCount: books.length,
      books,
      bookNames: books.map((bk) => getBookName(bk)),
      isHapax, isBookExclusive, isAuthorExclusive,
      kindLabel: isHapax
        ? `hapax — 1 vez em todo o ${base.testamentLabel}`
        : isBookExclusive
          ? `só em ${getBookName(b)} (${stats.total} vez(es))`
          : `só no conjunto de ${author.label} (${stats.total} vez(es))`
    });
  }
  all.sort((x, y) => x.book - y.book || x.chapter - y.chapter
    || x.verse - y.verse || x.posIdx - y.posIdx
    || x.lemma.localeCompare(y.lemma, 'pt-BR'));
  base.items = all;
  return base;
}

/**
 * Ocorrência do lema grego na Septuaginta (módulo LXXMorfologia).
 * Palavra do AT: busca no mesmo livro. Palavra do NT: varre os livros
 * da LXX sob demanda (só ao tocar) e libera o cache do módulo depois,
 * para não segurar dezenas de livros na memória.
 */
const lxxLemmaCache = new Map();
export async function lookupLxxLemma({ lemma = '', book = 0 } = {}) {
  const clean = String(lemma || '').trim();
  if (!clean) return { searched: false, total: 0, refs: [], scopeLabel: '' };
  const target = normalizeGreekLemma(clean);
  const cacheKey = `${Number(book) <= 39 ? Number(book) : 'nt'}|${target}`;
  if (lxxLemmaCache.has(cacheKey)) return lxxLemmaCache.get(cacheKey);

  const scanBook = async (bookId) => {
    const slug = lxxSlugDoLivro(bookId);
    if (!slug) return { total: 0, refs: [] };
    const dados = await loadEbAppJson('lxx-morfologia', `livro:${slug}`);
    let total = 0;
    const refs = [];
    for (const item of dados.versiculos || []) {
      for (const tok of item.tokens || []) {
        if (normalizeGreekLemma(tok[1] || '') === target) {
          total += 1;
          if (refs.length < 12) {
            const [ch, vs] = String(item.ref || '').split(':').map(Number);
            refs.push({
              book: bookId, chapter: ch || 0, verse: vs || 0,
              label: `${getBookName(bookId)} ${item.ref} (LXX)`
            });
          }
        }
      }
    }
    return { total, refs };
  };

  let result;
  if (Number(book) >= 1 && Number(book) <= 39) {
    const found = await scanBook(Number(book));
    result = {
      searched: true, total: found.total, refs: found.refs,
      scopeLabel: `busca na Septuaginta só em ${getBookName(book)} (mesmo livro)`
    };
  } else {
    let total = 0;
    const refs = [];
    for (let bk = 1; bk <= 39; bk += 1) {
      const found = await scanBook(bk);
      total += found.total;
      for (const ref of found.refs) {
        if (refs.length < 12) refs.push(ref);
      }
    }
    clearEbAppCache('lxx-morfologia');
    result = {
      searched: true, total, refs,
      scopeLabel: 'busca em toda a Septuaginta do módulo (39 livros)'
    };
  }
  lxxLemmaCache.set(cacheKey, result);
  return result;
}

/* ------------------------------------------------------------------ */
/* Normalização e semelhança (N3)                                     */
/* ------------------------------------------------------------------ */

export function normalizeGreekLemma(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ς/g, 'σ')
    .replace(/[^α-ω]/g, '');
}

const HEBREW_FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
export function hebrewConsonants(text) {
  return String(text || '')
    .replace(/[\u0591-\u05BD\u05BF-\u05C7]/g, '')
    .split('')
    .map((ch) => HEBREW_FINALS[ch] || ch)
    .join('')
    .replace(/[^\u05D0-\u05EA]/g, '');
}

/** Raiz consonantal aproximada: tira prefixos comuns e fica com 3. */
export function hebrewRootKey(text) {
  let cons = hebrewConsonants(text);
  let guard = 0;
  while (cons.length > 3 && guard < 2 && 'והבכלמש'.includes(cons[0])) {
    cons = cons.slice(1);
    guard += 1;
  }
  // Mater lectionis interna (ו/י) fora: צדיק e צדקה caem na raiz צדק.
  if (cons.length > 3) {
    cons = cons[0] + cons.slice(1).replace(/[וי]/g, '');
  }
  return cons.length >= 3 ? cons.slice(0, 3) : cons;
}

const GREEK_PREFIXES = [
  'κατα', 'παρα', 'περι', 'απο', 'επι', 'συν', 'συμ', 'προ', 'υπο',
  'υπερ', 'αντι', 'δια', 'ανα', 'μετα', 'ευ', 'εκ', 'εξ', 'εν', 'εισ'
];
/** Radical grego aproximado: tira prefixo comum e fica com 4 letras. */
export function greekStemKey(lemma) {
  let word = normalizeGreekLemma(lemma);
  for (const prefix of GREEK_PREFIXES) {
    if (word.startsWith(prefix) && word.length - prefix.length >= 4) {
      word = word.slice(prefix.length);
      break;
    }
  }
  if (word.startsWith('α') && word.length >= 5) word = word.slice(1);
  return word.length >= 4 ? word.slice(0, 4) : word;
}

export function rootKeyOf(token) {
  if (!token) return '';
  if (Number(token.book) <= 39) {
    return hebrewRootKey(token.normalized || token.lemma);
  }
  return greekStemKey(token.lemma);
}

export function levenshtein(a, b) {
  const s = String(a || '');
  const t = String(b || '');
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  let prev = Array.from({ length: t.length + 1 }, (_, i) => i);
  for (let i = 1; i <= s.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= t.length; j += 1) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1)
      );
    }
    prev = cur;
  }
  return prev[t.length];
}

export function similarity(a, b) {
  const s = String(a || '');
  const t = String(b || '');
  const max = Math.max(s.length, t.length);
  if (!max) return 0;
  return 1 - levenshtein(s, t) / max;
}

/** Transliteração simplificada para comparar som. */
export function phoneticKey(translit) {
  return String(translit || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/š/g, 'sh').replace(/ṣ/g, 'ts').replace(/ṭ/g, 't')
    .replace(/ḥ/g, 'h').replace(/ḇ/g, 'v').replace(/ḵ/g, 'kh')
    .replace(/ph/g, 'f').replace(/ch/g, 'kh').replace(/y/g, 'i')
    .replace(/[^a-z]/g, '');
}

function commonAffix(a, b) {
  let prefix = 0;
  while (prefix < Math.min(a.length, b.length) && a[prefix] === b[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (suffix < Math.min(a.length, b.length) - prefix
    && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) {
    suffix += 1;
  }
  return { prefix, suffix };
}

/**
 * Escore de eco sonoro entre duas palavras de lemas diferentes.
 * Combina transliteração, forma normalizada e prefixo/sufixo comum.
 */
export function echoScore(a, b) {
  const phonA = phoneticKey(a.translit);
  const phonB = phoneticKey(b.translit);
  const origA = Number(a.book) <= 39
    ? hebrewConsonants(a.normalized || a.surface)
    : normalizeGreekLemma(a.surface);
  const origB = Number(b.book) <= 39
    ? hebrewConsonants(b.normalized || b.surface)
    : normalizeGreekLemma(b.surface);
  const scores = [];
  if (phonA.length >= 4 && phonB.length >= 4) scores.push(similarity(phonA, phonB));
  if (origA.length >= 3 && origB.length >= 3) scores.push(similarity(origA, origB));
  const affixPhon = commonAffix(phonA, phonB);
  const affixOrig = commonAffix(origA, origB);
  const affixBest = Math.max(
    Math.max(affixPhon.prefix, affixPhon.suffix) / Math.max(phonA.length, phonB.length, 1),
    Math.max(affixOrig.prefix, affixOrig.suffix) / Math.max(origA.length, origB.length, 1)
  );
  if (Math.max(affixPhon.prefix, affixPhon.suffix) >= 3
    || Math.max(affixOrig.prefix, affixOrig.suffix) >= 3) {
    scores.push(Math.min(0.92, affixBest + 0.18));
  }
  return scores.length ? Math.max(...scores) : 0;
}

/* ------------------------------------------------------------------ */
/* N3 — Raízes e jogos de palavras                                    */
/* ------------------------------------------------------------------ */

export async function analyzeChapterWordplay(book, chapter) {
  await initPtCacheSafe();
  const status = await getLexiconDbStatus();
  const b = Number(book) || 1;
  const c = Number(chapter) || 1;
  const base = {
    available: status.available,
    expectedPath: status.expectedPath,
    book: b, chapter: c,
    isRtl: b <= 39,
    totalTokens: 0,
    families: [],
    echoes: []
  };
  if (!status.available) return base;

  const rows = await runQuery(
    `SELECT ${TOKEN_COLUMNS} FROM tokens
     WHERE edition = ? AND book = ? AND chapter = ? AND lemma <> ''
     ORDER BY verse ASC, pos_idx ASC`,
    [editionForBook(b), b, c]
  );
  const tokens = (rows || []).map(tokenSummary);
  base.totalTokens = tokens.length;
  const content = tokens.filter((t) => isContentToken(t));

  // Camada 1a — mesmo lema repetido no capítulo.
  const byLemma = new Map();
  for (const tok of content) {
    const key = lemmaKey(tok.lemma, tok.strong);
    if (!byLemma.has(key)) byLemma.set(key, []);
    byLemma.get(key).push(tok);
  }
  const families = [];
  for (const [key, occ] of byLemma.entries()) {
    if (occ.length < 2) continue;
    families.push({
      id: `lema:${key}`,
      kind: 'lema',
      title: occ[0].lemma,
      subtitle: `mesmo lema, ${occ.length} vez(es) no capítulo`,
      count: occ.length,
      lemmas: [occ[0].lemma],
      occurrences: occ
    });
  }

  // Camada 1b — mesma raiz/radical, lemas diferentes.
  const byRoot = new Map();
  for (const tok of content) {
    const root = rootKeyOf(tok);
    if (!root || root.length < 3) continue;
    if (!byRoot.has(root)) byRoot.set(root, []);
    byRoot.get(root).push(tok);
  }
  for (const [root, occ] of byRoot.entries()) {
    const lemmas = [...new Set(occ.map((t) => t.lemma))];
    if (lemmas.length < 2 || occ.length < 2) continue;
    families.push({
      id: `raiz:${root}`,
      kind: 'raiz',
      title: lemmas.join(' · '),
      subtitle: b <= 39
        ? `mesma raiz consonantal (${root}), ${occ.length} ${Number(occ.length)===1?'ocorrência':'ocorrências'}`
        : `mesmo radical (${root}…), ${occ.length} ${Number(occ.length)===1?'ocorrência':'ocorrências'}`,
      count: occ.length,
      lemmas,
      occurrences: occ
    });
  }
  families.sort((x, y) => y.count - x.count
    || (x.kind === y.kind ? x.title.localeCompare(y.title, 'pt-BR') : x.kind === 'raiz' ? -1 : 1));
  base.families = families;

  // Camada 2 — eco sonoro entre lemas diferentes, versículos vizinhos.
  const pairMap = new Map();
  for (let i = 0; i < content.length; i += 1) {
    for (let j = i + 1; j < content.length; j += 1) {
      const a = content[i];
      const bTok = content[j];
      if (Math.abs(a.verse - bTok.verse) > 1) {
        if (bTok.verse - a.verse > 1) break;
        continue;
      }
      if (lemmaKey(a.lemma, a.strong) === lemmaKey(bTok.lemma, bTok.strong)) continue;
      if (rootKeyOf(a) && rootKeyOf(a) === rootKeyOf(bTok)) continue;
      const score = echoScore(a, bTok);
      if (score < 0.6) continue;
      const pairKey = [lemmaKey(a.lemma, a.strong), lemmaKey(bTok.lemma, bTok.strong)]
        .sort().join(' <> ');
      const prev = pairMap.get(pairKey);
      if (!prev || score > prev.score) {
        pairMap.set(pairKey, {
          id: `eco:${pairKey}`,
          score,
          a, b: bTok,
          count: prev ? prev.count + 1 : 1
        });
      } else {
        prev.count += 1;
      }
    }
  }
  base.echoes = [...pairMap.values()]
    .sort((x, y) => y.score - x.score || x.a.verse - y.a.verse)
    .slice(0, 80);
  return base;
}

/* ------------------------------------------------------------------ */
/* Base do N6 — candidatos por lemas raros compartilhados             */
/* ------------------------------------------------------------------ */

/**
 * Versículos (mesmo testamento) que contêm pelo menos 2 dos lemas
 * dados. Devolve linhas-resumo agrupadas por versículo com os lemas
 * compartilhados. Lemas raros têm poucas ocorrências, então a
 * agregação em memória é leve.
 */
export async function findVersesSharingLemmas({ edition, lemmas = [] } = {}) {
  const clean = [...new Set((lemmas || []).map((l) => String(l || '').trim()).filter(Boolean))];
  if (clean.length < 2) return [];
  const placeholders = clean.map(() => '?').join(',');
  const rows = await runQuery(
    `SELECT ${TOKEN_COLUMNS} FROM tokens
     WHERE edition = ? AND lemma IN (${placeholders})
     ORDER BY book ASC, chapter ASC, verse ASC, pos_idx ASC`,
    [String(edition || 'SBLGNT'), ...clean]
  );
  const byVerse = new Map();
  for (const row of rows || []) {
    const key = `${row.book}:${row.chapter}:${row.verse}`;
    if (!byVerse.has(key)) {
      byVerse.set(key, {
        book: Number(row.book) || 0,
        chapter: Number(row.chapter) || 0,
        verse: Number(row.verse) || 0,
        shared: new Map()
      });
    }
    const entry = byVerse.get(key);
    const lemma = String(row.lemma || '');
    if (!entry.shared.has(lemma)) entry.shared.set(lemma, tokenSummary(row));
  }
  return [...byVerse.values()].filter((v) => v.shared.size >= 2);
}

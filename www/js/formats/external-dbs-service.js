/**
 * Serviço Modular de Bancos Linguísticos e Temáticos Externos Independentes por Autor (Grupos A, B, C e D).
 *
 * Princípios de arquitetura:
 * - Cada projeto de autor diferente vive em seu próprio banco SQLite dentro de
 *   `EstudoBiblico/Bancos/<Autor>/`, com autoria e licença preservadas em `source_meta`.
 * - NUNCA mistura tabelas nem resultados entre autores diferentes.
 * - Descobre dinamicamente os bancos instalados via `nativeBridge.listExternalLinguisticDbs()`
 *   e executa consultas somente leitura via `nativeBridge.queryExternalLinguisticDb()`.
 * - Reaproveita os modos independentes de idioma (`PT-BR | Ambos | Original`) para glosas
 *   já configurados em `macula-pt-cache.js` e a tradução morfológica de `macula-pt-labels.js`.
 *
 * Adaptadores de consulta implementados neste estágio:
 * - `centerblc_lxx` (CenterBLC — Septuaginta Rahlfs 1935, AT em Grego + recensões paralelas
 *   + resumo leve por capítulo `getCenterBlcLxxChapterSummary` para etiqueta unificada).
 * - `stepbible_data` acoplado em `stepbible-service.js`.
 * - Os demais projetos dos Grupos A, B, C e D (incluindo `biblical_sacrifices`) estão
 *   acoplados em seus respectivos serviços dedicados.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { getBookName, formatReference } from '../core/canon.js';
import {
  initMaculaPtCache,
  getAllMaculaPtDisplayModes
} from './macula-pt-cache.js';
import {
  formatTokenMorphPt,
  formatGlossByDisplayMode,
  translatePosPt,
  translateTensePt,
  translateVoicePt,
  translateMoodPt,
  translateCaseOrStatePt
} from './macula-pt-labels.js';

const DISCOVERY_TTL_MS = 15000;
const MAX_LXX_VERSE_CACHE = 160;
const MAX_LXX_CHAPTER_CACHE = 40;

/**
 * Catálogo oficial dos 11 projetos independentes (Grupos A, B, C e D), em ordem de prioridade.
 * Cada entrada identifica unicamente um banco isolado por `project_id`.
 */
export const EXTERNAL_DB_CATALOG = Object.freeze([
  {
    projectId: 'centerblc_lxx',
    group: 'A',
    shortLabel: 'Septuaginta (LXX)',
    authorShort: 'CenterBLC',
    authorFull: 'CenterBLC (Center for Biblical Linguistics and Translation)',
    expectedFolder: 'EstudoBiblico/Bancos/CenterBLC',
    expectedFile: 'centerblc_lxx.db',
    testaments: ['OT'],
    language: 'grc',
    isRtl: false,
    accentColor: '#0284c7',
    descriptionPt: 'Septuaginta de Rahlfs 1935 (AT em Grego, lemas, morfologia e recensões paralelas).'
  },
  {
    projectId: 'stepbible_data',
    group: 'A',
    shortLabel: 'STEPBible (Tyndale)',
    authorShort: 'Tyndale House',
    authorFull: 'Tyndale House, Cambridge (STEPBible-Data)',
    expectedFolder: 'EstudoBiblico/Bancos/STEPBible',
    expectedFile: 'stepbible_data.db',
    testaments: ['OT', 'NT'],
    language: 'mixed',
    isRtl: false,
    accentColor: '#059669',
    descriptionPt: 'Strong estendido (TBESH/TBESG), crítica textual multi-tradição (TAGNT), TAHOT e homônimos (TIPNR).'
  },
  {
    projectId: 'etcbc_peshitta',
    group: 'A',
    shortLabel: 'Peshitta (Siríaco)',
    authorShort: 'ETCBC',
    authorFull: 'ETCBC (Vrije Universiteit Amsterdam)',
    expectedFolder: 'EstudoBiblico/Bancos/ETCBC',
    expectedFile: 'etcbc_peshitta.db',
    testaments: ['OT'],
    language: 'syr',
    isRtl: true,
    accentColor: '#9333ea',
    descriptionPt: 'Antigo Testamento em Siríaco (Peshitta) anotado com raízes semíticas e morfologia.'
  },
  {
    projectId: 'bibcrit',
    group: 'A',
    shortLabel: 'BibCrit (Crítica)',
    authorShort: 'Jossifresben',
    authorFull: 'Jossifresben (BibCrit)',
    expectedFolder: 'EstudoBiblico/Bancos/BibCrit',
    expectedFile: 'bibcrit.db',
    testaments: ['OT', 'NT'],
    language: 'mixed',
    isRtl: false,
    accentColor: '#c2410c',
    descriptionPt: 'Colação crítica comparada entre múltiplas tradições textuais antigas.'
  },
  {
    projectId: 'etcbc_bhsa',
    group: 'B',
    shortLabel: 'BHSA (Discurso AT)',
    authorShort: 'ETCBC',
    authorFull: 'ETCBC (Vrije Universiteit Amsterdam)',
    expectedFolder: 'EstudoBiblico/Bancos/ETCBC',
    expectedFile: 'etcbc_bhsa.db',
    testaments: ['OT'],
    language: 'hbo',
    isRtl: true,
    accentColor: '#b45309',
    descriptionPt: 'Sintaxe discursiva do AT: hierarquia de orações, domínios (N/D/Q) e funções de sintagmas.'
  },
  {
    projectId: 'opentext_nt',
    group: 'B',
    shortLabel: 'OpenText (SFL NT)',
    authorShort: 'OpenText.org',
    authorFull: 'OpenText.org (McMaster Divinity College)',
    expectedFolder: 'EstudoBiblico/Bancos/OpenText',
    expectedFile: 'opentext_nt.db',
    testaments: ['NT'],
    language: 'grc',
    isRtl: false,
    accentColor: '#0d9488',
    descriptionPt: 'Análise Sistêmico-Funcional do NT em 3 níveis (Grupo, Oração e Discurso).'
  },
  {
    projectId: 'openscriptures_hebrew_lexicon',
    group: 'B',
    shortLabel: 'BDB Raízes (AT)',
    authorShort: 'Open Scriptures',
    authorFull: 'Open Scriptures (HebrewLexicon / BDB)',
    expectedFolder: 'EstudoBiblico/Bancos/OpenScriptures',
    expectedFile: 'hebrew_lexicon.db',
    testaments: ['OT'],
    language: 'hbo',
    isRtl: true,
    accentColor: '#7c3aed',
    descriptionPt: 'Léxico BDB estruturado com árvore de raízes hebraicas/aramaicas e derivados.'
  },
  {
    projectId: 'chjensen_semantic_roles',
    group: 'B',
    shortLabel: 'Papéis Cognitivos (AT)',
    authorShort: 'C. H. Jensen',
    authorFull: 'Christian Højgaard Jensen',
    expectedFolder: 'EstudoBiblico/Bancos/CHJensen',
    expectedFile: 'semantic_roles_bh.db',
    testaments: ['OT'],
    language: 'hbo',
    isRtl: true,
    accentColor: '#db2777',
    descriptionPt: 'Papéis semânticos no Hebraico Bíblico (agentividade, afetação e transitividade).'
  },
  {
    projectId: 'centerblc_n1904',
    group: 'B',
    shortLabel: 'Nestle 1904 (TF)',
    authorShort: 'CenterBLC',
    authorFull: 'CenterBLC (N1904-TF)',
    expectedFolder: 'EstudoBiblico/Bancos/CenterBLC',
    expectedFile: 'centerblc_n1904.db',
    testaments: ['NT'],
    language: 'grc',
    isRtl: false,
    accentColor: '#2563eb',
    descriptionPt: 'NT Grego Nestle 1904 em Text-Fabric com perícopes e funções gramaticais estendidas.'
  },
  {
    projectId: 'nuberea_unified_grammar',
    group: 'C',
    shortLabel: 'Gramática Unificada',
    authorShort: 'NuBerea',
    authorFull: 'NuBerea (Hugging Face)',
    expectedFolder: 'EstudoBiblico/Bancos/NuBerea',
    expectedFile: 'nuberea_unified_grammar.db',
    testaments: ['OT', 'NT'],
    language: 'mixed',
    isRtl: false,
    accentColor: '#64748b',
    descriptionPt: 'Gramática distribucional comparada (Grego, Latim e Hebraico).'
  },
  {
    projectId: 'biblical_sacrifices',
    group: 'D',
    shortLabel: 'Sacrifícios (AT/NT)',
    authorShort: 'Atlas Sacrificial',
    authorFull: 'Curadoria Bíblica + BibleData (CC BY) + OpenBible + Sefaria (CC0/DP) + Zooarqueologia',
    expectedFolder: 'EstudoBiblico/Bancos/Sacrificios',
    expectedFile: 'biblical_sacrifices.db',
    testaments: ['OT', 'NT'],
    language: 'mixed',
    isRtl: false,
    accentColor: '#b91c1c',
    descriptionPt: 'Sistema Sacrificial Bíblico: taxonomia, consultor cruzado, calculadora prescritiva, 5 períodos, Mishná aberta e zooarqueologia.'
  }
]);

const CATALOG_BY_ID = new Map(EXTERNAL_DB_CATALOG.map((item, idx) => [item.projectId, { ...item, order: idx }]));

const LXX_DEGREE_PT = Object.freeze({
  pos: 'Positivo',
  positive: 'Positivo',
  comp: 'Comparativo',
  comparative: 'Comparativo',
  sup: 'Superlativo',
  superlative: 'Superlativo'
});

const LXX_EXTRA_POS_NORM = Object.freeze({
  subs: 'noun',
  subst: 'noun',
  substantive: 'noun',
  prn: 'pron',
  prp: 'prep',
  cnj: 'conj',
  prt: 'ptcl',
  int: 'intj',
  numr: 'num'
});

const LXX_EXTRA_TENSE_NORM = Object.freeze({
  aor1: 'aorist',
  aor2: 'aorist',
  fut2: 'future',
  perf2: 'perfect',
  plup2: 'pluperfect',
  imp: 'imperfect',
  prs: 'present',
  prf: 'perfect',
  plq: 'pluperfect'
});

const LXX_EXTRA_VOICE_NORM = Object.freeze({
  med: 'middle',
  pas: 'passive',
  mp: 'middlepassive',
  dep: 'deponent',
  md: 'middledeponent',
  pd: 'passivedeponent'
});

const LXX_EXTRA_MOOD_NORM = Object.freeze({
  indic: 'indicative',
  imper: 'imperative',
  subjn: 'subjunctive',
  optat: 'optative',
  infin: 'infinitive',
  partic: 'participle',
  ptc: 'participle'
});

let cachedInstalledList = null;
let cachedInstalledAt = 0;

const lxxVerseCache = new Map();
const lxxChapterCache = new Map();

function lruSet(map, key, value, maxSize) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function normalizeLxxTag(raw, map) {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  const low = clean.toLowerCase().replace(/[\s_-]+/g, '');
  return map[low] || clean;
}

function translateLxxDegreePt(rawDegree) {
  const clean = String(rawDegree || '').trim();
  if (!clean) return '';
  const low = clean.toLowerCase().replace(/[\s_-]+/g, '');
  if (low === 'pos' || low === 'positive' || low === 'none' || low === 'na') return '';
  return LXX_DEGREE_PT[low] || clean;
}

/**
 * Limpa os caches em memória dos bancos externos (chamar após organizar Download ou mudar idioma).
 */
export function clearExternalDbsCache() {
  cachedInstalledList = null;
  cachedInstalledAt = 0;
  lxxVerseCache.clear();
  lxxChapterCache.clear();
}

/**
 * Lista todos os bancos linguísticos e temáticos independentes instalados em `EstudoBiblico/Bancos/`.
 */
export async function listInstalledExternalDbs({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedInstalledList && (now - cachedInstalledAt) < DISCOVERY_TTL_MS) {
    return cachedInstalledList;
  }

  if (typeof nativeBridge.listExternalLinguisticDbs !== 'function') {
    cachedInstalledList = [];
    cachedInstalledAt = now;
    return cachedInstalledList;
  }

  try {
    const res = await nativeBridge.listExternalLinguisticDbs();
    const rawList = Array.isArray(res && res.databases) ? res.databases : [];

    const enriched = rawList
      .filter((d) => d && d.projectId && d.path)
      .map((d) => {
        const pid = String(d.projectId).trim();
        const cat = CATALOG_BY_ID.get(pid) || null;
        const rawTestament = String(d.testament || '').trim().toUpperCase();
        const testaments = cat
          ? cat.testaments
          : (rawTestament === 'OT' ? ['OT'] : (rawTestament === 'NT' ? ['NT'] : ['OT', 'NT']));

        return {
          projectId: pid,
          group: cat ? cat.group : 'X',
          order: cat ? cat.order : 999,
          shortLabel: cat ? cat.shortLabel : (String(d.displayName || pid).trim()),
          displayName: String(d.displayName || (cat ? cat.shortLabel : pid)).trim(),
          authorShort: cat ? cat.authorShort : String(d.folderName || d.author || 'Externo').trim(),
          author: String(d.author || (cat ? cat.authorFull : '')).trim(),
          license: String(d.license || '').trim(),
          repoUrl: String(d.repoUrl || '').trim(),
          edition: String(d.edition || '').trim(),
          language: String(d.language || (cat ? cat.language : '')).trim(),
          testaments,
          isRtl: cat ? Boolean(cat.isRtl) : ['hbo', 'he', 'syr', 'arc'].includes(String(d.language || '').toLowerCase()),
          accentColor: cat ? cat.accentColor : '#274c77',
          descriptionPt: cat ? cat.descriptionPt : '',
          booksCount: Number(d.booksCount) || 0,
          versesCount: Number(d.versesCount) || 0,
          tokensCount: Number(d.tokensCount) || 0,
          path: String(d.path),
          fileName: String(d.fileName || ''),
          folderName: String(d.folderName || ''),
          sizeBytes: Number(d.sizeBytes) || 0,
          lastModified: Number(d.lastModified) || 0,
          builtAt: String(d.builtAt || ''),
          meta: (d.meta && typeof d.meta === 'object') ? d.meta : {}
        };
      })
      .sort((a, b) => (a.order - b.order) || a.displayName.localeCompare(b.displayName, 'pt'));

    cachedInstalledList = enriched;
    cachedInstalledAt = now;
    return enriched;
  } catch (err) {
    cachedInstalledList = [];
    cachedInstalledAt = now;
    return [];
  }
}

export async function getInstalledExternalDb(projectId, { forceRefresh = false } = {}) {
  const pid = String(projectId || '').trim();
  if (!pid) return null;
  const list = await listInstalledExternalDbs({ forceRefresh });
  return list.find((d) => d.projectId === pid) || null;
}

/**
 * Retorna os bancos externos instalados que possuem dados para o testamento do livro informado.
 */
export async function getExternalDbsForBook(book, { forceRefresh = false } = {}) {
  const b = Number(book) || 0;
  if (b < 1) return [];
  const targetTestament = b <= 39 || b >= 100 ? 'OT' : 'NT';
  const list = await listInstalledExternalDbs({ forceRefresh });
  return list.filter((d) => Array.isArray(d.testaments) && d.testaments.includes(targetTestament));
}

export async function queryExternalDbByPath(dbPath, sql, params = []) {
  if (!dbPath) return [];
  const res = await nativeBridge.queryExternalLinguisticDb(dbPath, sql, params);
  return Array.isArray(res && res.rows) ? res.rows : [];
}

// =============================================================================
// ADAPTADOR DEDICADO 1 — CenterBLC/LXX (Septuaginta Rahlfs 1935)
// =============================================================================

function enrichLxxToken(row) {
  const normPos = normalizeLxxTag(row.pos, LXX_EXTRA_POS_NORM);
  const normTense = normalizeLxxTag(row.tense, LXX_EXTRA_TENSE_NORM);
  const normVoice = normalizeLxxTag(row.voice, LXX_EXTRA_VOICE_NORM);
  const normMood = normalizeLxxTag(row.mood, LXX_EXTRA_MOOD_NORM);
  const degreePt = translateLxxDegreePt(row.degree);

  const baseMorphPt = formatTokenMorphPt({
    testament: 'NT',
    pos: normPos,
    stem_or_tense: normTense,
    voice: normVoice,
    mood: normMood,
    gram_case: row.gram_case,
    person: row.person,
    number: row.number,
    gender: row.gender,
    morph: row.morph
  });
  const morphPt = degreePt && baseMorphPt && !baseMorphPt.includes(degreePt)
    ? `${baseMorphPt} • ${degreePt}`
    : (baseMorphPt || degreePt);

  const glossInfo = formatGlossByDisplayMode(row.gloss_en);
  const surface = String(row.surface || '').trim() || '—';

  return {
    id: Number(row.id) || 0,
    book: Number(row.book) || 0,
    recension: String(row.recension || ''),
    chapter: Number(row.chapter) || 0,
    verse: Number(row.verse) || 0,
    posIdx: Number(row.pos_idx) || 0,
    bookCode: String(row.book_code || ''),
    surface,
    wordPlain: String(row.word_plain || '').trim(),
    lemma: String(row.lemma || '').trim(),
    translit: String(row.translit || '').trim(),
    pos: String(row.pos || '').trim(),
    posPt: translatePosPt(normPos),
    morph: String(row.morph || '').trim(),
    morphPt,
    gramCase: String(row.gram_case || '').trim(),
    gramCasePt: translateCaseOrStatePt(row.gram_case),
    gender: String(row.gender || '').trim(),
    number: String(row.number || '').trim(),
    tense: String(row.tense || '').trim(),
    tensePt: translateTensePt(normTense),
    voice: String(row.voice || '').trim(),
    voicePt: translateVoicePt(normVoice),
    mood: String(row.mood || '').trim(),
    moodPt: translateMoodPt(normMood),
    person: String(row.person || '').trim(),
    degree: String(row.degree || '').trim(),
    degreePt,
    glossEn: glossInfo.orig,
    glossPt: glossInfo.pt,
    glossDisplay: glossInfo.display,
    glossSecondary: glossInfo.secondary,
    glossCombined: glossInfo.combined,
    glossDisplayMode: glossInfo.mode,
    strong: String(row.strong || '').trim(),
    freqLex: Number(row.freq_lex) || 0
  };
}

/**
 * Resumo leve por capítulo da Septuaginta (`centerblc_lxx.db`) para a etiqueta unificada
 * `Septuaginta` no Leitor Bíblico e na Mesa Exegética (2 consultas rápidas por capítulo).
 */
export async function getCenterBlcLxxChapterSummary(book, chapter) {
  const b = Number(book) || 0;
  const c = Math.max(1, Number(chapter) || 1);
  if (b < 1 || (b > 39 && b < 100)) {
    return { available: false, byVerse: {} };
  }

  const dbInfo = await getInstalledExternalDb('centerblc_lxx');
  if (!dbInfo || !dbInfo.path) {
    return { available: false, byVerse: {} };
  }

  const cacheKey = `${dbInfo.lastModified}:${b}:${c}`;
  if (lxxChapterCache.has(cacheKey)) {
    return lxxChapterCache.get(cacheKey);
  }

  const [bookRows, verseRows] = await Promise.all([
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT recension, code, name_pt
       FROM lxx_books
       WHERE book_num = ?
       ORDER BY recension ASC`,
      [b]
    ),
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT verse, recension, token_count
       FROM lxx_verses
       WHERE book = ? AND chapter = ?
       ORDER BY verse ASC, recension ASC`,
      [b, c]
    )
  ]);

  if (!bookRows.length || !verseRows.length) {
    const empty = {
      available: true,
      projectId: 'centerblc_lxx',
      book: b,
      chapter: c,
      byVerse: {}
    };
    lruSet(lxxChapterCache, cacheKey, empty, MAX_LXX_CHAPTER_CACHE);
    return empty;
  }

  const recLabelMap = new Map();
  for (const br of bookRows) {
    const rec = String(br.recension || '');
    const lbl = String(br.name_pt || '').trim() || (rec ? `Recensão ${rec}` : getBookName(b));
    recLabelMap.set(rec, lbl);
  }

  const byVerse = {};
  for (const vr of verseRows) {
    const vn = Number(vr.verse) || 0;
    const tokCnt = Number(vr.token_count) || 0;
    if (!vn || tokCnt <= 0) continue;
    const rec = String(vr.recension || '');
    if (!byVerse[vn]) {
      byVerse[vn] = { recensions: [] };
    }
    byVerse[vn].recensions.push({
      recension: rec,
      label: recLabelMap.get(rec) || (rec ? `Recensão ${rec}` : ''),
      tokenCount: tokCnt
    });
  }

  const summary = {
    available: true,
    projectId: 'centerblc_lxx',
    book: b,
    chapter: c,
    byVerse
  };

  lruSet(lxxChapterCache, cacheKey, summary, MAX_LXX_CHAPTER_CACHE);
  return summary;
}

/**
 * Carrega o versículo completo da Septuaginta (`centerblc_lxx.db` — CenterBLC) com suporte a
 * recensões paralelas de Rahlfs (ex.: Juízes A/B, Josué A/B, Daniel OG/Th).
 */
export async function getCenterBlcLxxVerseBundle(book, chapter, verse, { recension = '' } = {}) {
  const b = Number(book) || 0;
  const c = Math.max(1, Number(chapter) || 1);
  const v = Math.max(1, Number(verse) || 1);

  await initMaculaPtCache();
  const displayModes = getAllMaculaPtDisplayModes();
  const dbInfo = await getInstalledExternalDb('centerblc_lxx');

  if (!dbInfo || !dbInfo.path) {
    return {
      available: false,
      projectId: 'centerblc_lxx',
      book: b,
      chapter: c,
      verse: v,
      refPt: formatReference(b, c, v),
      tokens: [],
      availableRecensions: []
    };
  }

  const reqRec = String(recension || '').trim();
  const cacheKey = `${displayModes.gloss}:${dbInfo.lastModified}:${b}:${reqRec}:${c}:${v}`;
  if (lxxVerseCache.has(cacheKey)) {
    return lxxVerseCache.get(cacheKey);
  }

  const bookRows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT book_num, recension, code, name_orig, name_pt, is_canonical,
            chapters_count, verses_count, tokens_count
     FROM lxx_books
     WHERE book_num = ?
     ORDER BY recension ASC`,
    [b]
  );

  if (!bookRows.length) {
    const notCovered = {
      available: true,
      hasVerse: false,
      bookCovered: false,
      projectId: 'centerblc_lxx',
      displayName: dbInfo.displayName,
      author: dbInfo.author,
      license: dbInfo.license,
      edition: dbInfo.edition,
      book: b,
      bookName: getBookName(b),
      chapter: c,
      verse: v,
      refPt: formatReference(b, c, v),
      recension: '',
      availableRecensions: [],
      textGreek: '',
      tokens: [],
      nearbyVerses: []
    };
    lruSet(lxxVerseCache, cacheKey, notCovered, MAX_LXX_VERSE_CACHE);
    return notCovered;
  }

  const availableRecensions = bookRows.map((r) => ({
    recension: String(r.recension || ''),
    code: String(r.code || ''),
    namePt: String(r.name_pt || getBookName(b)),
    chaptersCount: Number(r.chapters_count) || 0,
    versesCount: Number(r.verses_count) || 0
  }));

  const chosenBook = availableRecensions.find((r) => r.recension === reqRec) || availableRecensions[0];
  const activeRec = chosenBook.recension;

  const [verseRows, tokenRows] = await Promise.all([
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT book, recension, chapter, verse, book_code, text_greek, token_count
       FROM lxx_verses
       WHERE book = ? AND recension = ? AND chapter = ? AND verse = ?
       LIMIT 1`,
      [b, activeRec, c, v]
    ),
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT *
       FROM lxx_tokens
       WHERE book = ? AND recension = ? AND chapter = ? AND verse = ?
       ORDER BY pos_idx ASC`,
      [b, activeRec, c, v]
    )
  ]);

  const tokens = tokenRows.map(enrichLxxToken);
  const verseRow = verseRows[0] || null;
  const textGreek = verseRow
    ? String(verseRow.text_greek || '').trim()
    : tokens.map((t) => t.surface).join(' ');

  let nearbyVerses = [];
  if (!tokens.length) {
    const chVerses = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT verse FROM lxx_verses
       WHERE book = ? AND recension = ? AND chapter = ?
       ORDER BY verse ASC
       LIMIT 180`,
      [b, activeRec, c]
    );
    nearbyVerses = chVerses.map((r) => Number(r.verse) || 0).filter(Boolean);
  }

  const bundle = {
    available: true,
    hasVerse: tokens.length > 0,
    bookCovered: true,
    projectId: 'centerblc_lxx',
    displayName: dbInfo.displayName,
    author: dbInfo.author,
    license: dbInfo.license,
    repoUrl: dbInfo.repoUrl,
    edition: dbInfo.edition || 'Rahlfs Septuagint 1935',
    book: b,
    bookName: getBookName(b),
    bookCode: chosenBook.code,
    bookNamePt: chosenBook.namePt,
    chapter: c,
    verse: v,
    refPt: formatReference(b, c, v),
    recension: activeRec,
    availableRecensions,
    isRtl: false,
    textGreek,
    tokens,
    nearbyVerses
  };

  lruSet(lxxVerseCache, cacheKey, bundle, MAX_LXX_VERSE_CACHE);
  return bundle;
}

/**
 * Busca ocorrências de um lema grego ou código Strong na Septuaginta (`centerblc_lxx.db`).
 */
export async function searchCenterBlcLxxOccurrences({
  lemma = '',
  strong = '',
  book = 0,
  limit = 100
} = {}) {
  await initMaculaPtCache();
  const dbInfo = await getInstalledExternalDb('centerblc_lxx');
  if (!dbInfo || !dbInfo.path) return [];

  const clauses = [];
  const params = [];

  if (lemma) {
    clauses.push('lemma = ?');
    params.push(String(lemma).trim());
  }
  if (strong) {
    const cleanStrong = String(strong).trim().toUpperCase();
    clauses.push('strong = ?');
    params.push(cleanStrong);
  }
  if (Number(book) > 0) {
    clauses.push('book = ?');
    params.push(Number(book));
  }

  if (!clauses.length) return [];

  const safeLimit = Math.max(1, Math.min(400, Number(limit) || 100));
  const rows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT *
     FROM lxx_tokens
     WHERE ${clauses.join(' AND ')}
     ORDER BY book ASC, recension ASC, chapter ASC, verse ASC, pos_idx ASC
     LIMIT ?`,
    [...params, safeLimit]
  );

  return rows.map((r) => {
    const tok = enrichLxxToken(r);
    const refBase = tok.book >= 1 && tok.book <= 66
      ? formatReference(tok.book, tok.chapter, tok.verse)
      : `${tok.bookCode} ${tok.chapter}:${tok.verse}`;
    const refPt = tok.recension ? `${refBase} (${tok.recension})` : refBase;
    return { ...tok, refPt };
  });
}

/**
 * Monta bloco estruturado de *grounding* da Septuaginta (CenterBLC/LXX) para enviar à IA Gemini,
 * identificando claramente a autoria e a edição sem misturar com o texto hebraico da Clear-Bible.
 */
export async function buildCenterBlcLxxAiGroundingText(
  book,
  chapter,
  verse,
  { recension = '', maxTokens = 45 } = {}
) {
  const bundle = await getCenterBlcLxxVerseBundle(book, chapter, verse, { recension });
  if (!bundle || !bundle.available || !bundle.tokens.length) {
    return '';
  }

  const recTag = bundle.recension ? ` • Recensão ${bundle.recension}` : '';
  const lines = [
    `[DADOS ACADÊMICOS VERIFICADOS — SEPTUAGINTA / LXX (${bundle.edition}${recTag}) | ${bundle.refPt}]`,
    `Fonte / Autoria: ${bundle.author}${bundle.license ? ` (${bundle.license})` : ''}`,
    `Texto grego (LXX): ${bundle.textGreek}`,
    'Análise morfológica palavra por palavra (LXX):'
  ];

  const sliced = bundle.tokens.slice(0, Math.max(10, Number(maxTokens) || 45));
  for (const t of sliced) {
    const parts = [];
    if (t.lemma) parts.push(`lema:${t.lemma}`);
    if (t.strong) parts.push(t.strong);
    if (t.morphPt) parts.push(t.morphPt);
    const gOut = t.glossCombined || t.glossDisplay;
    if (gOut) parts.push(`glosa:"${gOut}"`);
    lines.push(`- ${t.surface} (${parts.join(' | ')})`);
  }

  if (bundle.tokens.length > sliced.length) {
    lines.push(`(... +${bundle.tokens.length - sliced.length} ${Number(bundle.tokens.length - sliced.length)===1?'palavra':'palavras'} omitida(s) por limite de contexto)`);
  }

  return lines.join('\n');
}

// FIM external-dbs-service.js

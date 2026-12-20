/**
 * Serviço SQLite off-line exclusivo para a base `centerblc_n1904.db`
 * Fonte única: CenterBLC (Andrews University) & ETCBC — Nestle 1904 GNT Text-Fabric 1.0.0 + BOLcomplement (MIT).
 *
 * Isolamento por autor:
 * - Consulta exclusivamente `EstudoBiblico/Bancos/CenterBLC/centerblc_n1904.db` via
 *   `queryExternalDbByPath`, sem misturar dados com Clear-Bible, CenterBLC/LXX, STEPBible,
 *   ETCBC (Peshitta/BHSA), BibCrit, OpenText, Open Scriptures ou C. H. Jensen.
 * - Aproveita as glosas nativas em português (`bol_gloss_PT.tf`) já presentes no banco e respeita
 *   os modos de exibição (`PT-BR | Ambos | Original`) de `macula-pt-cache.js`.
 * - Registra-se automaticamente no motor unificado de etiquetas (`original-sources-badges.js`).
 */

import { translateAlandTitlePt, ensureFontesOriginaisPtLoaded } from './fontes-originais-pt-service.js';
import { getBookName, formatReference } from '../core/canon.js';
import {
  initMaculaPtCache,
  getAllMaculaPtDisplayModes
} from './macula-pt-cache.js';
import { formatGlossByDisplayMode } from './macula-pt-labels.js';
import {
  getInstalledExternalDb,
  queryExternalDbByPath
} from './external-dbs-service.js';
import { registerExternalSourceSummaryProvider } from './original-sources-badges.js';

const MAX_N1904_VERSE_CACHE = 140;
const MAX_N1904_CHAPTER_CACHE = 40;

const n1904VerseCache = new Map();
const n1904ChapterCache = new Map();

const SP_PT = Object.freeze({
  subs: 'Substantivo',
  noun: 'Substantivo',
  verb: 'Verbo',
  adjv: 'Adjetivo',
  adj: 'Adjetivo',
  art: 'Artigo',
  det: 'Artigo / Determinante',
  pron: 'Pronome',
  prep: 'Preposição',
  conj: 'Conjunção',
  advb: 'Advérbio',
  adv: 'Advérbio',
  ptcl: 'Partícula',
  intj: 'Interjeição',
  num: 'Numeral'
});

const CASE_PT = Object.freeze({
  nominative: 'Nominativo',
  genitive: 'Genitivo',
  dative: 'Dativo',
  accusative: 'Acusativo',
  vocative: 'Vocativo'
});

const NUMBER_PT = Object.freeze({
  singular: 'Singular',
  plural: 'Plural',
  dual: 'Dual'
});

const GENDER_PT = Object.freeze({
  masculine: 'Masculino',
  feminine: 'Feminino',
  neuter: 'Neutro'
});

const PERSON_PT = Object.freeze({
  p1: '1ª pessoa',
  p2: '2ª pessoa',
  p3: '3ª pessoa',
  first: '1ª pessoa',
  second: '2ª pessoa',
  third: '3ª pessoa'
});

const TENSE_PT = Object.freeze({
  present: 'Presente',
  imperfect: 'Imperfeito',
  aorist: 'Aoristo',
  future: 'Futuro',
  perfect: 'Perfeito',
  pluperfect: 'Mais-que-perfeito',
  secondaorist: '2º Aoristo',
  secondfuture: '2º Futuro',
  secondperfect: '2º Perfeito'
});

const VOICE_PT = Object.freeze({
  active: 'Voz Ativa',
  middle: 'Voz Média',
  passive: 'Voz Passiva',
  middlepassive: 'Média/Passiva',
  deponent: 'Deponente'
});

const MOOD_PT = Object.freeze({
  indicative: 'Indicativo',
  subjunctive: 'Subjuntivo',
  optative: 'Optativo',
  imperative: 'Imperativo',
  infinitive: 'Infinitivo',
  participle: 'Particípio'
});

const DEGREE_PT = Object.freeze({
  comparative: 'Comparativo',
  superlative: 'Superlativo'
});

const FUNC_INFO_PT = Object.freeze({
  subj: { label: 'Sujeito', color: '#2563eb' },
  pred: { label: 'Predicado', color: '#dc2626' },
  prec: { label: 'Complemento Predicativo', color: '#ea580c' },
  objc: { label: 'Objeto Direto', color: '#059669' },
  obj: { label: 'Objeto', color: '#059669' },
  cmpl: { label: 'Complemento', color: '#0284c7' },
  adju: { label: 'Adjunto', color: '#7c3aed' },
  conj: { label: 'Conjunção', color: '#64748b' },
  voca: { label: 'Vocativo', color: '#db2777' },
  mod: { label: 'Modificador', color: '#0d9488' },
  frnt: { label: 'Fronteamento', color: '#b45309' },
  intj: { label: 'Interjeição', color: '#d97706' }
});

const ROLE_PT = Object.freeze({
  s: 'Sujeito (S)',
  v: 'Verbo (V)',
  vc: 'Verbo de Ligação (VC)',
  o: 'Objeto Direto (O)',
  o2: 'Objeto Indireto / 2º Obj. (O2)',
  io: 'Objeto Indireto (IO)',
  p: 'Predicativo (P)',
  adv: 'Advérbio / Adjunto (ADV)',
  c: 'Complemento (C)',
  aux: 'Auxiliar'
});

const CLTYPE_PT = Object.freeze({
  verbless: 'Oração Nominal (sem verbo)',
  verbelided: 'Verbo Elíptico',
  minor: 'Oração Menor / Fragmento',
  nominalized: 'Oração Nominalizada',
  verbal: 'Oração Verbal'
});

const JUNCTION_PT = Object.freeze({
  coordinate: 'Coordenada',
  subordinate: 'Subordinada',
  appositive: 'Apositiva'
});

const PHRASE_TYP_PT = Object.freeze({
  np: 'Sintagma Nominal (NP)',
  pp: 'Sintagma Preposicional (PP)',
  vp: 'Sintagma Verbal (VP)',
  adjp: 'Sintagma Adjetival (AdjP)',
  advp: 'Sintagma Adverbial (AdvP)',
  voct: 'Vocativo',
  conj: 'Conjunção'
});

function lruSet(map, key, value, maxSize) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

export function clearCenterBlcN1904Cache() {
  n1904VerseCache.clear();
  n1904ChapterCache.clear();
}

function mapDict(dict, raw) {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  return dict[clean.toLowerCase()] || clean;
}

function getFuncInfo(rawFn, rawRole) {
  const fnClean = String(rawFn || '').trim();
  if (fnClean) {
    const hit = FUNC_INFO_PT[fnClean.toLowerCase()];
    if (hit) return { label: hit.label, color: hit.color };
  }
  const roleClean = String(rawRole || '').trim();
  if (roleClean) {
    const rPt = ROLE_PT[roleClean.toLowerCase()] || roleClean;
    return { label: rPt, color: '#2563eb' };
  }
  return { label: fnClean || 'Sintagma', color: '#475569' };
}

function resolveNativePtGloss(glossPtRaw, glossEnRaw, transEnRaw, glossMode) {
  const nativePt = String(glossPtRaw || '').trim();
  const enBase = String(glossEnRaw || '').trim();
  const transEn = String(transEnRaw || '').trim();
  const orig = enBase || transEn;

  // Se o banco já tem glosa nativa PT do BOLcomplement, respeita diretamente o modo PT-BR | Ambos | Original
  if (nativePt) {
    const shortPt = nativePt.split(',')[0].trim() || nativePt;
    if (glossMode === 'orig') {
      return {
        ptFull: nativePt,
        ptShort: shortPt,
        en: orig,
        transEn,
        display: orig || shortPt,
        secondary: '',
        combined: orig || nativePt,
        mode: 'orig'
      };
    }
    if (glossMode === 'both') {
      return {
        ptFull: nativePt,
        ptShort: shortPt,
        en: orig,
        transEn,
        display: shortPt,
        secondary: orig && orig.toLowerCase() !== shortPt.toLowerCase() ? orig : '',
        combined: orig && orig.toLowerCase() !== nativePt.toLowerCase() ? `${nativePt} / ${orig}` : nativePt,
        mode: 'both'
      };
    }
    return {
      ptFull: nativePt,
      ptShort: shortPt,
      en: orig,
      transEn,
      display: shortPt,
      secondary: '',
      combined: nativePt,
      mode: 'pt'
    };
  }

  // Fallback para o cache compartilhado se alguma palavra vier sem bol_gloss_PT
  const fb = formatGlossByDisplayMode(orig);
  return {
    ptFull: fb.pt || '',
    ptShort: fb.pt || '',
    en: orig,
    transEn,
    display: fb.display || orig,
    secondary: fb.secondary || '',
    combined: fb.combined || orig,
    mode: fb.mode || glossMode
  };
}

function buildMorphSummaryPt(row) {
  const parts = [];
  const spPt = mapDict(SP_PT, row.sp || row.cls);
  if (spPt) parts.push(spPt);

  const tensePt = mapDict(TENSE_PT, row.tense_val);
  const voicePt = mapDict(VOICE_PT, row.voice_val);
  const moodPt = mapDict(MOOD_PT, row.mood_val);
  const personPt = mapDict(PERSON_PT, row.person_val);
  const casePt = mapDict(CASE_PT, row.case_val);
  const numPt = mapDict(NUMBER_PT, row.number_val);
  const genPt = mapDict(GENDER_PT, row.gender_val);
  const degPt = mapDict(DEGREE_PT, row.degree_val);

  if (tensePt) parts.push(tensePt);
  if (voicePt) parts.push(voicePt);
  if (moodPt) parts.push(moodPt);
  if (personPt) parts.push(personPt);
  if (casePt) parts.push(casePt);
  if (numPt) parts.push(numPt);
  if (genPt) parts.push(genPt);
  if (degPt) parts.push(degPt);

  return parts.join(' • ') || String(row.morph || '').trim() || '—';
}

function enrichTokenRow(row, glossMode) {
  const gInfo = resolveNativePtGloss(row.gloss_pt, row.gloss_en, row.trans_en, glossMode);
  const fnInfo = getFuncInfo(row.func, row.role);
  const rolePt = mapDict(ROLE_PT, row.role);
  const funcPt = row.func ? fnInfo.label : '';
  const lnClean = String(row.ln || '').trim();
  const firstLn = lnClean ? lnClean.split(/[\s,;|]+/)[0] : '';

  return {
    node: Number(row.node) || 0,
    book: Number(row.book) || 40,
    chapter: Number(row.chapter) || 1,
    verse: Number(row.verse) || 1,
    wordPos: Number(row.word_pos) || 1,
    surface: String(row.surface || '').trim() || '—',
    beforeTxt: String(row.before_txt || ''),
    afterTxt: String(row.after_txt || ' '),
    unaccent: String(row.unaccent || '').trim(),
    lemma: String(row.lemma || '').trim(),
    lemmaDict: String(row.lemma_dict || '').trim(),
    translit: String(row.translit || '').trim(),
    strong: String(row.strong || '').trim(),
    ln: lnClean,
    firstLn,
    domain: String(row.domain || '').trim(),
    sp: String(row.sp || '').trim(),
    spPt: mapDict(SP_PT, row.sp || row.cls),
    cls: String(row.cls || '').trim(),
    morph: String(row.morph || '').trim(),
    morphPt: buildMorphSummaryPt(row),
    role: String(row.role || '').trim(),
    rolePt,
    func: String(row.func || '').trim(),
    funcPt,
    funcColor: fnInfo.color,
    glossPtFull: gInfo.ptFull,
    glossPtShort: gInfo.ptShort,
    glossEn: gInfo.en,
    transEn: gInfo.transEn,
    glossDisplay: gInfo.display,
    glossSecondary: gInfo.secondary,
    glossCombined: gInfo.combined,
    glossDisplayMode: gInfo.mode,
    criticalSign: String(row.critical_sign || '').trim(),
    variantFlag: String(row.variant_flag || '').trim(),
    discontinuous: Number(row.discontinuous) === 1,
    freqRank: Number(row.freq_rank) || 0,
    lemmaOcc: Number(row.lemma_occ) || 0,
    declension: String(row.declension || '').trim(),
    verbType: String(row.verb_type || '').trim(),
    referentStr: String(row.referent_str || '').trim(),
    subjrefStr: String(row.subjref_str || '').trim(),
    frameStr: String(row.frame_str || '').trim()
  };
}

function safeParsePhrases(rawJson) {
  if (!rawJson) return [];
  try {
    const arr = JSON.parse(String(rawJson));
    if (!Array.isArray(arr)) return [];
    return arr.map((p) => {
      const fnInfo = getFuncInfo(p.fn, p.role);
      const typRaw = String(p.typ || '').trim();
      return {
        fn: String(p.fn || '').trim(),
        fnPt: fnInfo.label,
        color: fnInfo.color,
        role: String(p.role || '').trim(),
        rolePt: mapDict(ROLE_PT, p.role),
        typ: typRaw,
        typPt: typRaw ? (PHRASE_TYP_PT[typRaw.toLowerCase()] || typRaw) : '',
        rule: String(p.rule || '').trim(),
        articular: Number(p.art) === 1,
        text: String(p.txt || '').trim()
      };
    });
  } catch (err) {
    return [];
  }
}

function enrichClauseRow(row) {
  const clTypeRaw = String(row.cltype || row.clause_type || '').trim();
  const juncRaw = String(row.junction || '').trim();
  return {
    clauseNode: Number(row.clause_node) || 0,
    clauseIdx: Number(row.clause_idx) || 1,
    clauseType: String(row.clause_type || '').trim(),
    cltype: String(row.cltype || '').trim(),
    cltypePt: clTypeRaw ? (CLTYPE_PT[clTypeRaw.toLowerCase()] || clTypeRaw) : '',
    crule: String(row.crule || '').trim(),
    rule: String(row.rule || '').trim(),
    typ: String(row.typ || '').trim(),
    junction: juncRaw,
    junctionPt: juncRaw ? (JUNCTION_PT[juncRaw.toLowerCase()] || juncRaw) : '',
    articular: Number(row.articular) === 1,
    textGreek: String(row.text_greek || '').trim(),
    phrases: safeParsePhrases(row.phrases_json)
  };
}

function safeParsePassages(rawJson) {
  if (!rawJson) return [];
  try {
    const arr = JSON.parse(String(rawJson));
    if (!Array.isArray(arr)) return [];
    return arr.map((p) => ({
      book: Number(p.book) || 40,
      chapter: Number(p.chapter) || 1,
      verse: Number(p.verse) || 1,
      endChapter: Number(p.endChapter) || Number(p.chapter) || 1,
      endVerse: Number(p.endVerse) || Number(p.verse) || 1,
      label: String(p.label || '').trim() || formatReference(p.book, p.chapter, p.verse)
    }));
  } catch (err) {
    return [];
  }
}

function enrichSynopRow(row) {
  if (!row) return null;
  return {
    synopNo: String(row.synop_no || '').trim(),
    sectionNo: String(row.synop_section_no || '').trim(),
    chapterNr: String(row.synop_chapter_nr || '').trim(),
    chapterTitle: translateAlandTitlePt(String(row.synop_chapter || '').trim()),
    eventNr: String(row.synop_event_nr || '').trim(),
    eventTitle: translateAlandTitlePt(String(row.synop_event || '').trim()),
    passages: safeParsePassages(row.passages_json)
  };
}

/**
 * Resumo leve por capítulo do `centerblc_n1904.db` para a etiqueta unificada `Nestle 1904 (TF)`.
 */
export async function getCenterBlcN1904ChapterSummary(book, chapter) {
  const b = Number(book) || 0;
  const c = Math.max(1, Number(chapter) || 1);
  if (b < 40 || b > 66) return { available: false, byVerse: {} };

  const dbInfo = await getInstalledExternalDb('centerblc_n1904');
  if (!dbInfo || !dbInfo.path) return { available: false, byVerse: {} };

  const cacheKey = `${dbInfo.lastModified}:${b}:${c}`;
  if (n1904ChapterCache.has(cacheKey)) {
    return n1904ChapterCache.get(cacheKey);
  }

  const rows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT verse, words_count, clauses_count, phrases_count,
            synop_no, synop_event, has_critical_sign, has_variant
     FROM n1904_verses
     WHERE book = ? AND chapter = ?
     ORDER BY verse ASC`,
    [b, c]
  );

  const byVerse = {};
  for (const r of rows) {
    const vn = Number(r.verse) || 0;
    const wc = Number(r.words_count) || 0;
    if (vn > 0 && wc > 0) {
      byVerse[vn] = {
        wordsCount: wc,
        clausesCount: Number(r.clauses_count) || 0,
        phrasesCount: Number(r.phrases_count) || 0,
        synopNo: String(r.synop_no || '').trim(),
        synopEvent: translateAlandTitlePt(String(r.synop_event || '').trim()),
        hasCriticalSign: Number(r.has_critical_sign) === 1,
        hasVariant: Number(r.has_variant) === 1
      };
    }
  }

  const summary = {
    available: true,
    projectId: 'centerblc_n1904',
    book: b,
    chapter: c,
    byVerse,
    getResourcesForVerse(verseNum) {
      const slot = byVerse[Number(verseNum) || 0];
      if (!slot) return [];
      const res = [
        {
          id: 'n1904_interlinear',
          label: `Interlinear PT & Morfologia (${slot.wordsCount})`,
          sub: 'Glosas nativas PT-BR (BOL), Strong, Louw-Nida, frequência e referentes',
          accentColor: '#2563eb',
          sourceId: 'centerblc_n1904',
          tab: 'interlinear',
          subTab: 'interlinear',
          focusSection: ''
        }
      ];
      if (slot.clausesCount > 0) {
        res.push({
          id: 'n1904_syntax',
          label: `Orações & Sintagmas (${slot.clausesCount})`,
          sub: `${slot.phrasesCount} ${Number(slot.phrasesCount)===1?'sintagma':'sintagmas'} com funções gramaticais e regras sintáticas`,
          accentColor: '#7c3aed',
          sourceId: 'centerblc_n1904',
          tab: 'interlinear',
          subTab: 'syntax',
          focusSection: ''
        });
      }
      if (slot.synopNo) {
        res.push({
          id: 'n1904_synopsis',
          label: `Sinopse Aland #${slot.synopNo}`,
          sub: slot.synopEvent || 'Perícope e paralelos nos Evangelhos (Kurt Aland)',
          accentColor: '#059669',
          sourceId: 'centerblc_n1904',
          tab: 'interlinear',
          subTab: 'synopsis',
          focusSection: ''
        });
      }
      if (slot.hasCriticalSign || slot.hasVariant) {
        res.push({
          id: 'n1904_critical',
          label: 'Sinal Crítico / Variante N1904',
          sub: 'Marcação crítica textual ou variante registrada no Nestle 1904 TF',
          accentColor: '#c2410c',
          sourceId: 'centerblc_n1904',
          tab: 'interlinear',
          subTab: 'interlinear',
          focusSection: ''
        });
      }
      return res;
    }
  };

  lruSet(n1904ChapterCache, cacheKey, summary, MAX_N1904_CHAPTER_CACHE);
  return summary;
}

// Auto-registro no motor unificado de etiquetas do Leitor e da Mesa Exegética
registerExternalSourceSummaryProvider('centerblc_n1904', (book, chapter) =>
  getCenterBlcN1904ChapterSummary(book, chapter)
);

/**
 * Carrega o pacote completo do versículo no `centerblc_n1904.db`.
 */
export async function getCenterBlcN1904VerseBundle(book, chapter, verse) {
  const b = Number(book) || 40;
  const c = Math.max(1, Number(chapter) || 1);
  const v = Math.max(1, Number(verse) || 1);

  await initMaculaPtCache();
  await ensureFontesOriginaisPtLoaded();
  const modes = getAllMaculaPtDisplayModes();
  const dbInfo = await getInstalledExternalDb('centerblc_n1904');

  if (!dbInfo || !dbInfo.path) {
    return {
      available: false,
      hasVerse: false,
      bookCovered: b >= 40 && b <= 66,
      projectId: 'centerblc_n1904',
      book: b,
      chapter: c,
      verse: v,
      refPt: formatReference(b, c, v),
      tokens: [],
      clauses: [],
      synopEvent: null
    };
  }

  const cacheKey = `${modes.gloss}:${dbInfo.lastModified}:${b}:${c}:${v}`;
  if (n1904VerseCache.has(cacheKey)) {
    return n1904VerseCache.get(cacheKey);
  }

  if (b < 40 || b > 66) {
    return {
      available: true,
      hasVerse: false,
      bookCovered: false,
      projectId: 'centerblc_n1904',
      displayName: dbInfo.displayName || 'Nestle 1904 (TF)',
      author: dbInfo.author || 'CenterBLC (Andrews University) & ETCBC',
      license: dbInfo.license || 'MIT',
      book: b,
      chapter: c,
      verse: v,
      refPt: formatReference(b, c, v),
      tokens: [],
      clauses: [],
      synopEvent: null
    };
  }

  const [verseRows, tokRows, clRows] = await Promise.all([
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT * FROM n1904_verses
       WHERE book = ? AND chapter = ? AND verse = ?
       LIMIT 1`,
      [b, c, v]
    ),
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT * FROM n1904_tokens
       WHERE book = ? AND chapter = ? AND verse = ?
       ORDER BY word_pos ASC`,
      [b, c, v]
    ),
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT * FROM n1904_clauses
       WHERE book = ? AND chapter = ? AND verse = ?
       ORDER BY clause_idx ASC`,
      [b, c, v]
    )
  ]);

  const vRow = verseRows[0] || null;
  const synNo = vRow ? String(vRow.synop_no || '').trim() : '';
  let synopEvent = null;
  if (synNo) {
    const synRows = await queryExternalDbByPath(
      dbInfo.path,
      'SELECT * FROM n1904_synop_events WHERE synop_no = ? LIMIT 1',
      [synNo]
    );
    if (synRows[0]) synopEvent = enrichSynopRow(synRows[0]);
  }

  const tokens = tokRows.map((r) => enrichTokenRow(r, modes.gloss));
  const clauses = clRows.map(enrichClauseRow);

  const bundle = {
    available: true,
    hasVerse: Boolean(vRow && tokens.length > 0),
    bookCovered: true,
    projectId: 'centerblc_n1904',
    displayName: dbInfo.displayName || 'Nestle 1904 (TF)',
    author: dbInfo.author || 'CenterBLC (Andrews University) & ETCBC',
    license: dbInfo.license || 'MIT',
    repoUrl: dbInfo.repoUrl || 'https://github.com/CenterBLC/N1904',
    edition: dbInfo.edition || 'Nestle 1904 GNT Text-Fabric 1.0.0 + BOLcomplement',
    book: b,
    bookNamePt: getBookName(b),
    chapter: c,
    verse: v,
    refPt: formatReference(b, c, v),
    textGreek: vRow ? String(vRow.text_greek || '').trim() : '',
    hasCriticalSign: Boolean(vRow && Number(vRow.has_critical_sign) === 1),
    hasVariant: Boolean(vRow && Number(vRow.has_variant) === 1),
    synopNo: synNo,
    synopChapter: vRow ? translateAlandTitlePt(String(vRow.synop_chapter || '').trim()) : '',
    synopEventTitle: vRow ? translateAlandTitlePt(String(vRow.synop_event || '').trim()) : '',
    synopEvent,
    tokens,
    clauses
  };

  lruSet(n1904VerseCache, cacheKey, bundle, MAX_N1904_VERSE_CACHE);
  return bundle;
}

/**
 * Busca ocorrências no Nestle 1904 TF por lema, Strong ou domínio Louw-Nida.
 */
export async function searchCenterBlcN1904Occurrences({
  lemma = '',
  strong = '',
  ln = '',
  limit = 90
} = {}) {
  await initMaculaPtCache();
  const modes = getAllMaculaPtDisplayModes();
  const dbInfo = await getInstalledExternalDb('centerblc_n1904');
  if (!dbInfo || !dbInfo.path) return [];

  const conds = [];
  const params = [];
  if (lemma) {
    conds.push('lemma = ?');
    params.push(String(lemma).trim());
  }
  if (strong) {
    conds.push('strong = ?');
    params.push(String(strong).trim().toUpperCase());
  }
  if (ln) {
    conds.push('(ln = ? OR ln LIKE ?)');
    const cleanLn = String(ln).trim();
    params.push(cleanLn, `%${cleanLn}%`);
  }
  if (!conds.length) return [];

  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 90));
  const rows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT book, chapter, verse, surface, morph, gloss_pt, gloss_en, trans_en, sp, cls,
            case_val, number_val, gender_val, person_val, tense_val, voice_val, mood_val, degree_val
     FROM n1904_tokens
     WHERE ${conds.join(' AND ')}
     ORDER BY book ASC, chapter ASC, verse ASC, word_pos ASC
     LIMIT ?`,
    [...params, safeLimit]
  );

  return rows.map((r) => {
    const gInfo = resolveNativePtGloss(r.gloss_pt, r.gloss_en, r.trans_en, modes.gloss);
    return {
      book: Number(r.book) || 40,
      chapter: Number(r.chapter) || 1,
      verse: Number(r.verse) || 1,
      refPt: formatReference(r.book, r.chapter, r.verse),
      surface: String(r.surface || '').trim(),
      gloss: gInfo.display || gInfo.en,
      morphPt: buildMorphSummaryPt(r)
    };
  });
}

/**
 * Pesquisa nas 358 perícopes da Sinopse dos Evangelhos de Kurt Aland.
 */
export async function searchCenterBlcN1904SynopEvents({ query = '', limit = 60 } = {}) {
  const dbInfo = await getInstalledExternalDb('centerblc_n1904');
  if (!dbInfo || !dbInfo.path) return [];

  const cleanQ = String(query || '').trim();
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 60));

  const rows = cleanQ
    ? await queryExternalDbByPath(
        dbInfo.path,
        `SELECT * FROM n1904_synop_events
         WHERE synop_event LIKE ? OR synop_chapter LIKE ? OR synop_no LIKE ? OR passages_json LIKE ?
         ORDER BY CAST(synop_chapter_nr AS INTEGER) ASC, CAST(synop_event_nr AS INTEGER) ASC
         LIMIT ?`,
        [`%${cleanQ}%`, `%${cleanQ}%`, `%${cleanQ}%`, `%${cleanQ}%`, safeLimit]
      )
    : await queryExternalDbByPath(
        dbInfo.path,
        `SELECT * FROM n1904_synop_events
         ORDER BY CAST(synop_chapter_nr AS INTEGER) ASC, CAST(synop_event_nr AS INTEGER) ASC
         LIMIT ?`,
        [safeLimit]
      );

  return rows.map(enrichSynopRow).filter(Boolean);
}

/**
 * Monta bloco estruturado de *grounding* exclusivo do `centerblc_n1904.db` para a IA Gemini.
 */
export async function buildCenterBlcN1904AiGroundingText(book, chapter, verse) {
  const bnd = await getCenterBlcN1904VerseBundle(book, chapter, verse);
  if (!bnd || !bnd.available || !bnd.hasVerse) return '';

  const lines = [
    `[DADOS ACADÊMICOS VERIFICADOS — NESTLE 1904 TEXT-FABRIC (CenterBLC + BOL) | ${bnd.refPt}]`,
    `Fonte / Autoria: ${bnd.author} (${bnd.license})`,
    `Texto grego (Nestle 1904): ${bnd.textGreek}`
  ];

  if (bnd.synopEvent) {
    const parStr = bnd.synopEvent.passages.map((p) => p.label).join(' | ');
    lines.push(
      `Sinopse de Kurt Aland (#${bnd.synopEvent.synopNo}): ${bnd.synopEvent.eventTitle} ` +
      `[${bnd.synopEvent.chapterTitle}] — Paralelos: ${parStr}`
    );
  }

  lines.push('Palavras (morfologia, glosa PT-BR nativa BOL, Strong, Louw-Nida, frequência e função):');
  for (const t of bnd.tokens) {
    const extras = [
      t.strong,
      t.ln ? `LN ${t.ln}` : '',
      t.morphPt,
      t.funcPt ? `Função: ${t.funcPt}` : '',
      t.lemmaOcc ? `${t.lemmaOcc}× no NT` : '',
      t.criticalSign ? `Sinal crítico: ${t.criticalSign}` : '',
      t.variantFlag ? `Variante: ${t.variantFlag}` : '',
      t.referentStr ? `Ref.: ${t.referentStr}` : '',
      t.frameStr ? `Frame: ${t.frameStr}` : ''
    ].filter(Boolean).join(' | ');
    lines.push(
      `${t.wordPos}. ${t.surface} [lema: ${t.lemma}${t.glossCombined ? ` — "${t.glossCombined}"` : ''}]: ${extras}`
    );
  }

  if (bnd.clauses.length) {
    lines.push('Estrutura de Orações e Sintagmas (Nestle 1904 TF):');
    for (const cl of bnd.clauses) {
      const meta = [cl.cltypePt, cl.rule, cl.junctionPt, cl.articular ? 'Articular' : ''].filter(Boolean).join(' • ');
      lines.push(`- Oração #${cl.clauseIdx}${meta ? ` [${meta}]` : ''}: ${cl.textGreek}`);
      if (cl.phrases.length) {
        const phStr = cl.phrases.map((p) => `[${p.fnPt}: ${p.text}]`).join(' ');
        lines.push(`  Sintagmas: ${phStr}`);
      }
    }
  }

  return lines.join('\n');
}

// FIM centerblc-n1904-service.js

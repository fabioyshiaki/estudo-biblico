/**
 * Serviço SQLite off-line exclusivo para a base `semantic_roles_bh.db`
 * Fonte única: Christian Højgaard Jensen (Vrije Universiteit Amsterdam — CC BY-NC 4.0).
 *
 * Isolamento por autor:
 * - Consulta exclusivamente `EstudoBiblico/Bancos/CHJensen/semantic_roles_bh.db` via
 *   `queryExternalDbByPath`, sem misturar dados com Clear-Bible, CenterBLC, STEPBible,
 *   ETCBC (Peshitta/BHSA), BibCrit, OpenText ou Open Scriptures.
 * - Registra-se automaticamente no motor unificado de etiquetas (`original-sources-badges.js`)
 *   para exibir a etiqueta `Papéis Cognitivos` nos 12.348 versículos anotados do Antigo Testamento.
 * - Reaproveita o modo de exibição (`PT-BR | Ambos | Original`) de `macula-pt-cache.js` para glosas.
 */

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

const MAX_CHJ_VERSE_CACHE = 140;
const MAX_CHJ_CHAPTER_CACHE = 40;

const chjVerseCache = new Map();
const chjChapterCache = new Map();

const ROLE_INFO_PT = Object.freeze({
  agent: { label: 'Agente', desc: 'Ator volicional que instiga a ação sem ser afetado', color: '#dc2626' },
  force: { label: 'Força', desc: 'Entidade não-volicional que instiga ou causa o evento', color: '#ea580c' },
  'affected agent': { label: 'Agente Afetado', desc: 'Ator volicional e instigador que também sofre mudança', color: '#d97706' },
  instrument: { label: 'Instrumento', desc: 'Meio ou recurso não-volicional empregado na ação', color: '#b45309' },
  frustrative: { label: 'Frustrativo', desc: 'Participante em evento negado ou não concretizado', color: '#9333ea' },
  neutral: { label: 'Neutro', desc: 'Participante sem volição, instigação nem afetação marcadas', color: '#64748b' },
  'volitional undergoer': { label: 'Paciente Volicional', desc: 'Alvo ou destinatário com participação volicional/consciente', color: '#0284c7' },
  patient: { label: 'Paciente', desc: 'Alvo diretamente afetado pela ação sem instigá-la', color: '#2563eb' }
});

const MACRO_SLOT_PT = Object.freeze({
  actor: 'Ator',
  'undergoer 1': 'Paciente / Alvo 1',
  'undergoer 2': 'Paciente / Alvo 2'
});

const STEM_PT = Object.freeze({
  qal: 'Qal',
  nif: 'Niphal',
  piel: 'Piel',
  pual: 'Pual',
  hif: 'Hiphil',
  hof: 'Hophal',
  hit: 'Hithpael',
  pasq: 'Qal Passivo',
  hsht: 'Hishtaphal',
  hotp: 'Hothpaal',
  nit: 'Nithpael',
  poel: 'Poel',
  poal: 'Poal',
  peal: 'Peal',
  pael: 'Pael',
  haf: 'Haphel',
  afel: 'Aphel',
  etpe: 'Ethpeel',
  etpa: 'Ethpaal'
});

const TENSE_PT = Object.freeze({
  perf: 'Perfeito (Qatal)',
  impf: 'Imperfeito (Yiqtol)',
  wayq: 'Wayyiqtol',
  impv: 'Imperativo',
  infa: 'Infinitivo Absoluto',
  infc: 'Infinitivo Construto',
  ptca: 'Particípio Ativo',
  ptcp: 'Particípio Passivo'
});

const PHRASE_FUNC_PT = Object.freeze({
  subj: 'Sujeito',
  objc: 'Objeto Direto',
  cmpl: 'Complemento',
  prec: 'Complemento Predicativo',
  preo: 'Predicado + Objeto',
  pred: 'Predicado',
  loca: 'Locativo',
  time: 'Temporal',
  adju: 'Adjunto',
  modl: 'Modificador',
  frnt: 'Fronteamento',
  voca: 'Vocativo'
});

const PDP_PT = Object.freeze({
  verb: 'Verbal',
  subs: 'Substantivado',
  adjv: 'Adjetival'
});

const WORD_ORDER_PT = Object.freeze({
  V: 'V (Verbo isolado)',
  SV: 'SV (Sujeito → Verbo)',
  VS: 'VS (Verbo → Sujeito)',
  S: 'S (Sujeito nominal)',
  VV: 'VV (Duplo verbal)',
  SVV: 'SVV (Sujeito → Duplo verbal)'
});

const CMPL_TYPE_PT = Object.freeze({
  '>L': 'אֶל (para / em direção a)',
  B: 'בְּ (em / dentro de)',
  L: 'לְ (para / a)',
  '<L': 'עַל (sobre / acima de)',
  MN: 'מִן (de / desde)',
  final_h: '־ָה (He direcional)'
});

const CMPL_FUNC_INFO_PT = Object.freeze({
  DIR: { label: 'Direcional', color: '#0284c7' },
  LOC: { label: 'Locativo', color: '#059669' },
  '-': { label: 'Não-espacial / Abstrato', color: '#64748b' },
  '?': { label: 'Ambíguo / Incerto', color: '#d97706' }
});

const SEMANTIC_CLASS_PT = Object.freeze({
  MOTION: 'Movimento',
  TRANSFER: 'Transferência',
  CULTIC: 'Culto / Ritual',
  COMMUNICATION: 'Comunicação',
  PSYCHOLOGICAL: 'Psicológico',
  EXISTENTIAL: 'Existencial',
  LOCATION: 'Localização',
  EXTINCTION: 'Extinção',
  'PHYSICAL CONDITION': 'Condição Física',
  'SOCIAL INTERACTION': 'Interação Social',
  EMOTIONAL: 'Emocional',
  COGNITIVE: 'Cognitivo',
  COERCION: 'Coerção',
  APPEARENCE: 'Aparência',
  APPEARANCE: 'Aparência',
  PERCEPTION: 'Percepção',
  CREATION: 'Criação / Produção',
  POSSESSION: 'Posse',
  CHANGE: 'Mudança de Estado'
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

export function clearChJensenCache() {
  chjVerseCache.clear();
  chjChapterCache.clear();
}

function translateRoleInfo(rawRole) {
  const clean = String(rawRole || '').trim();
  if (!clean) return { label: '—', desc: '', color: '#64748b' };
  const low = clean.toLowerCase();
  return ROLE_INFO_PT[low] || { label: clean, desc: '', color: '#db2777' };
}

function translateFlagPt(raw) {
  const low = String(raw || '').trim().toLowerCase();
  if (low === 'y' || low === 'yes') return 'Sim';
  if (low === 'n' || low === 'no') return 'Não';
  if (low === '?') return 'Incerto';
  if (low === 'neg') return 'Negado';
  return low ? String(raw).trim() : '—';
}

function translateStemPt(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  return STEM_PT[clean.toLowerCase()] || clean;
}

function translateTensePt(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  return TENSE_PT[clean.toLowerCase()] || clean;
}

function translatePhraseFuncPt(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  return PHRASE_FUNC_PT[clean.toLowerCase()] || clean;
}

function translateSemanticClassPt(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  return SEMANTIC_CLASS_PT[clean.toUpperCase()] || clean;
}

function translateCmplFuncInfo(raw) {
  const clean = String(raw || '').trim();
  return CMPL_FUNC_INFO_PT[clean] || { label: clean || '—', color: '#64748b' };
}

function safeParseClauseRoles(rawJson) {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(String(rawJson));
    if (!Array.isArray(parsed)) return [];
    return parsed.map((r) => {
      const rInfo = translateRoleInfo(r.role);
      const rOrigInfo = translateRoleInfo(r.roleOrig);
      const glossInfo = formatGlossByDisplayMode(r.gloss);
      const slotRaw = String(r.slot || '').trim();
      return {
        phraseNode: Number(r.phr) || 0,
        macroSlot: slotRaw,
        macroSlotPt: MACRO_SLOT_PT[slotRaw.toLowerCase()] || slotRaw,
        surfaceHeb: String(r.heb || '').trim() || '—',
        glossEn: glossInfo.orig,
        glossPt: glossInfo.pt,
        glossDisplay: glossInfo.display,
        glossSecondary: glossInfo.secondary,
        glossCombined: glossInfo.combined,
        phraseFunc: String(r.fn || '').trim(),
        phraseFuncPt: translatePhraseFuncPt(r.fn),
        roleFinal: String(r.role || '').trim(),
        roleFinalPt: rInfo.label,
        roleDescPt: rInfo.desc,
        roleColor: rInfo.color,
        roleOrig: String(r.roleOrig || '').trim(),
        roleOrigPt: rOrigInfo.label,
        rank: Number(r.rank) || 0,
        volition: String(r.vol || '').trim(),
        volitionPt: translateFlagPt(r.vol),
        instigation: String(r.inst || '').trim(),
        instigationPt: translateFlagPt(r.inst),
        affectedness: String(r.aff || '').trim(),
        affectednessPt: translateFlagPt(r.aff),
        negation: String(r.neg || '').trim(),
        isNegated: String(r.neg || '').trim().toLowerCase() === 'neg'
      };
    });
  } catch (err) {
    return [];
  }
}

function enrichClauseRow(row) {
  const predGlossInfo = formatGlossByDisplayMode(row.predicate_gloss);
  return {
    id: Number(row.id) || 0,
    clauseIdx: Number(row.clause_idx) || 1,
    clauseNode: Number(row.clause_node) || 0,
    predicateHeb: String(row.predicate_heb || '').trim(),
    predicateLex: String(row.predicate_lex || '').trim(),
    predicateGlossEn: predGlossInfo.orig,
    predicateGlossDisplay: predGlossInfo.display,
    predicateGlossCombined: predGlossInfo.combined,
    verbStem: String(row.verb_stem || '').trim(),
    verbStemPt: translateStemPt(row.verb_stem),
    clauseText: String(row.clause_text || '').trim(),
    comment: String(row.comment || '').trim(),
    roles: safeParseClauseRoles(row.roles_json)
  };
}

function enrichRoleRow(row) {
  const rInfo = translateRoleInfo(row.role_final);
  const rOrigInfo = translateRoleInfo(row.role_orig);
  const glossInfo = formatGlossByDisplayMode(row.gloss_en);
  const slotRaw = String(row.macro_slot || '').trim();
  return {
    id: Number(row.id) || 0,
    book: Number(row.book) || 0,
    chapter: Number(row.chapter) || 0,
    verse: Number(row.verse) || 0,
    clauseNode: Number(row.clause_node) || 0,
    phraseNode: Number(row.phrase_node) || 0,
    macroSlot: slotRaw,
    macroSlotPt: MACRO_SLOT_PT[slotRaw.toLowerCase()] || slotRaw,
    surfaceHeb: String(row.surface_heb || '').trim() || '—',
    lexEtcbc: String(row.lex_etcbc || '').trim(),
    glossEn: glossInfo.orig,
    glossDisplay: glossInfo.display,
    glossCombined: glossInfo.combined,
    phraseFunc: String(row.phrase_func || '').trim(),
    phraseFuncPt: translatePhraseFuncPt(row.phrase_func),
    volition: String(row.volition || '').trim(),
    volitionPt: translateFlagPt(row.volition),
    instigation: String(row.instigation || '').trim(),
    instigationPt: translateFlagPt(row.instigation),
    affectedness: String(row.affectedness || '').trim(),
    affectednessPt: translateFlagPt(row.affectedness),
    negation: String(row.negation || '').trim(),
    isNegated: String(row.negation || '').trim().toLowerCase() === 'neg',
    roleOrig: String(row.role_orig || '').trim(),
    roleOrigPt: rOrigInfo.label,
    roleFinal: String(row.role_final || '').trim(),
    roleFinalPt: rInfo.label,
    roleDescPt: rInfo.desc,
    roleColor: rInfo.color,
    rankOrig: Number(row.rank_orig) || 0,
    rankFinal: Number(row.rank_final) || 0,
    predicateLex: String(row.predicate_lex || '').trim(),
    comment: String(row.comment || '').trim()
  };
}

function enrichAktionsartRow(row) {
  const glossInfo = formatGlossByDisplayMode(row.gloss_en);
  const dynaRaw = String(row.dyna || '').trim().toLowerCase();
  const causRaw = String(row.caus || '').trim().toLowerCase();
  return {
    id: Number(row.id) || 0,
    book: Number(row.book) || 0,
    chapter: Number(row.chapter) || 0,
    verse: Number(row.verse) || 0,
    wordNode: Number(row.word_node) || 0,
    surfaceHeb: String(row.surface_heb || '').trim() || '—',
    lexEtcbc: String(row.lex_etcbc || '').trim(),
    lemmaHeb: String(row.lemma_heb || '').trim(),
    glossEn: glossInfo.orig,
    glossDisplay: glossInfo.display,
    glossSecondary: glossInfo.secondary,
    glossCombined: glossInfo.combined,
    verbStem: String(row.verb_stem || '').trim(),
    verbStemPt: translateStemPt(row.verb_stem),
    verbTense: String(row.verb_tense || '').trim(),
    verbTensePt: translateTensePt(row.verb_tense),
    dyna: dynaRaw,
    dynaPt: dynaRaw === 'act' ? 'Ativo (Dinâmico)' : (dynaRaw === 'sta' ? 'Estativo' : (dynaRaw || '—')),
    dynaColor: dynaRaw === 'act' ? '#059669' : (dynaRaw === 'sta' ? '#2563eb' : '#64748b'),
    caus: causRaw,
    isCausative: causRaw === 'caus',
    causPt: causRaw === 'caus' ? 'Causativo' : '',
    semanticClass: String(row.semantic_class || '').trim(),
    semanticClassPt: translateSemanticClassPt(row.semantic_class),
    comment: String(row.comment || '').trim()
  };
}

function enrichLocDirRow(row) {
  const verbGlossInfo = formatGlossByDisplayMode(row.verb_gloss);
  const phrGlossInfo = formatGlossByDisplayMode(row.phrase_gloss);
  const fnInfo = translateCmplFuncInfo(row.cmpl_func);
  const cType = String(row.cmpl_type || '').trim();
  return {
    id: Number(row.id) || 0,
    book: Number(row.book) || 0,
    chapter: Number(row.chapter) || 0,
    verse: Number(row.verse) || 0,
    clauseNode: Number(row.clause_node) || 0,
    phraseNode: Number(row.phrase_node) || 0,
    verbLex: String(row.verb_lex || '').trim(),
    verbGlossDisplay: verbGlossInfo.display,
    verbGlossCombined: verbGlossInfo.combined,
    phraseHeb: String(row.phrase_heb || '').trim() || '—',
    phraseGlossDisplay: phrGlossInfo.display,
    phraseGlossCombined: phrGlossInfo.combined,
    clauseText: String(row.clause_text || '').trim(),
    cmplType: cType,
    cmplTypePt: CMPL_TYPE_PT[cType] || cType || '—',
    cmplFunc: String(row.cmpl_func || '').trim(),
    cmplFuncPt: fnInfo.label,
    cmplFuncColor: fnInfo.color,
    nhead: String(row.nhead || '').trim(),
    label: String(row.label || '').trim()
  };
}

function enrichParticipleRow(row) {
  const glossInfo = formatGlossByDisplayMode(row.gloss_en);
  const pdpRaw = String(row.pdp || '').trim().toLowerCase();
  const woRaw = String(row.word_order || '').trim();
  return {
    id: Number(row.id) || 0,
    book: Number(row.book) || 0,
    chapter: Number(row.chapter) || 0,
    verse: Number(row.verse) || 0,
    wordNode: Number(row.word_node) || 0,
    lang: String(row.lang || 'Hebrew').trim(),
    surfaceHeb: String(row.surface_heb || '').trim() || '—',
    lexEtcbc: String(row.lex_etcbc || '').trim(),
    lemmaHeb: String(row.lemma_heb || '').trim(),
    glossEn: glossInfo.orig,
    glossDisplay: glossInfo.display,
    glossCombined: glossInfo.combined,
    stem: String(row.stem || '').trim(),
    stemPt: translateStemPt(row.stem),
    tense: String(row.tense || '').trim(),
    tensePt: translateTensePt(row.tense),
    func: String(row.func || '').trim(),
    funcPt: translatePhraseFuncPt(row.func),
    pdp: pdpRaw,
    pdpPt: PDP_PT[pdpRaw] || pdpRaw || '—',
    wordOrder: woRaw,
    wordOrderPt: WORD_ORDER_PT[woRaw] || woRaw || '—',
    pred: String(row.pred || '').trim()
  };
}

/**
 * Resumo leve por capítulo do `semantic_roles_bh.db` para a etiqueta unificada `Papéis Cognitivos`.
 */
export async function getChJensenChapterSummary(book, chapter) {
  const b = Number(book) || 0;
  const c = Math.max(1, Number(chapter) || 1);
  if (b < 1 || b > 39) return { available: false, byVerse: {} };

  const dbInfo = await getInstalledExternalDb('chjensen_semantic_roles');
  if (!dbInfo || !dbInfo.path) return { available: false, byVerse: {} };

  const cacheKey = `${dbInfo.lastModified}:${b}:${c}`;
  if (chjChapterCache.has(cacheKey)) {
    return chjChapterCache.get(cacheKey);
  }

  const rows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT verse, clauses_count, roles_count, aktionsart_count, loc_dir_count, participles_count
     FROM sr_verses
     WHERE book = ? AND chapter = ?
     ORDER BY verse ASC`,
    [b, c]
  );

  const byVerse = {};
  for (const r of rows) {
    const vn = Number(r.verse) || 0;
    const cl = Number(r.clauses_count) || 0;
    const rl = Number(r.roles_count) || 0;
    const ak = Number(r.aktionsart_count) || 0;
    const ld = Number(r.loc_dir_count) || 0;
    const pt = Number(r.participles_count) || 0;
    if (vn > 0 && (cl > 0 || rl > 0 || ak > 0 || ld > 0 || pt > 0)) {
      byVerse[vn] = {
        clausesCount: cl,
        rolesCount: rl,
        aktionsartCount: ak,
        locDirCount: ld,
        participlesCount: pt
      };
    }
  }

  const summary = {
    available: true,
    projectId: 'chjensen_semantic_roles',
    book: b,
    chapter: c,
    byVerse,
    getResourcesForVerse(verseNum) {
      const slot = byVerse[Number(verseNum) || 0];
      if (!slot) return [];
      const res = [];
      if (slot.rolesCount > 0 || slot.clausesCount > 0) {
        res.push({
          id: 'chj_roles',
          label: `Papéis Cognitivos (${slot.rolesCount})`,
          sub: 'Hierarquia de papéis (Agente → Paciente), Volição, Instigação e Afetação',
          accentColor: '#db2777',
          sourceId: 'chjensen_semantic_roles',
          tab: 'interlinear',
          subTab: 'roles',
          focusSection: ''
        });
      }
      if (slot.aktionsartCount > 0) {
        res.push({
          id: 'chj_aktionsart',
          label: `Aktionsart Verbal (${slot.aktionsartCount})`,
          sub: 'Dinamicidade (Ativo / Estativo), Causação e classe semântica do verbo',
          accentColor: '#059669',
          sourceId: 'chjensen_semantic_roles',
          tab: 'interlinear',
          subTab: 'aktionsart',
          focusSection: ''
        });
      }
      if (slot.locDirCount > 0) {
        res.push({
          id: 'chj_locdir',
          label: `Complementos Locativos / Direcionais (${slot.locDirCount})`,
          sub: 'Classificação espacial de preposições (אֶל / בְּ / עַל / ־ָה)',
          accentColor: '#0284c7',
          sourceId: 'chjensen_semantic_roles',
          tab: 'interlinear',
          subTab: 'locdir',
          focusSection: ''
        });
      }
      if (slot.participlesCount > 0) {
        res.push({
          id: 'chj_participles',
          label: `Particípios & Ordem Verbal (${slot.participlesCount})`,
          sub: 'Categoria sintática (verbal/nominal), função e ordem SV/VS',
          accentColor: '#7c3aed',
          sourceId: 'chjensen_semantic_roles',
          tab: 'interlinear',
          subTab: 'participles',
          focusSection: ''
        });
      }
      return res;
    }
  };

  lruSet(chjChapterCache, cacheKey, summary, MAX_CHJ_CHAPTER_CACHE);
  return summary;
}

// Registra automaticamente o provedor de resumo na barra unificada de etiquetas por fonte
registerExternalSourceSummaryProvider('chjensen_semantic_roles', (book, chapter) =>
  getChJensenChapterSummary(book, chapter)
);

/**
 * Carrega todas as anotações de C. H. Jensen para o versículo informado no AT.
 */
export async function getChJensenVerseBundle(book, chapter, verse) {
  const b = Number(book) || 1;
  const c = Math.max(1, Number(chapter) || 1);
  const v = Math.max(1, Number(verse) || 1);

  await initMaculaPtCache();
  const modes = getAllMaculaPtDisplayModes();
  const dbInfo = await getInstalledExternalDb('chjensen_semantic_roles');

  if (!dbInfo || !dbInfo.path) {
    return {
      available: false,
      hasVerse: false,
      projectId: 'chjensen_semantic_roles',
      book: b,
      chapter: c,
      verse: v,
      refPt: formatReference(b, c, v),
      clauses: [],
      roles: [],
      aktionsart: [],
      locDir: [],
      participles: []
    };
  }

  const cacheKey = `${modes.gloss}:${dbInfo.lastModified}:${b}:${c}:${v}`;
  if (chjVerseCache.has(cacheKey)) {
    return chjVerseCache.get(cacheKey);
  }

  const [clauseRows, roleRows, akRows, locRows, ptcRows] = b >= 1 && b <= 39
    ? await Promise.all([
        queryExternalDbByPath(
          dbInfo.path,
          `SELECT * FROM sr_clauses
           WHERE book = ? AND chapter = ? AND verse = ?
           ORDER BY clause_idx ASC`,
          [b, c, v]
        ),
        queryExternalDbByPath(
          dbInfo.path,
          `SELECT * FROM sr_roles
           WHERE book = ? AND chapter = ? AND verse = ?
           ORDER BY rank_final DESC, phrase_node ASC`,
          [b, c, v]
        ),
        queryExternalDbByPath(
          dbInfo.path,
          `SELECT * FROM sr_aktionsart
           WHERE book = ? AND chapter = ? AND verse = ?
           ORDER BY word_node ASC`,
          [b, c, v]
        ),
        queryExternalDbByPath(
          dbInfo.path,
          `SELECT * FROM sr_loc_dir
           WHERE book = ? AND chapter = ? AND verse = ?
           ORDER BY phrase_node ASC`,
          [b, c, v]
        ),
        queryExternalDbByPath(
          dbInfo.path,
          `SELECT * FROM sr_participles
           WHERE book = ? AND chapter = ? AND verse = ?
           ORDER BY word_node ASC`,
          [b, c, v]
        )
      ])
    : [[], [], [], [], []];

  const clauses = clauseRows.map(enrichClauseRow);
  const roles = roleRows.map(enrichRoleRow);
  const aktionsart = akRows.map(enrichAktionsartRow);
  const locDir = locRows.map(enrichLocDirRow);
  const participles = ptcRows.map(enrichParticipleRow);

  const hasVerse = Boolean(
    clauses.length || roles.length || aktionsart.length || locDir.length || participles.length
  );

  const bundle = {
    available: true,
    hasVerse,
    bookCovered: b >= 1 && b <= 39,
    projectId: 'chjensen_semantic_roles',
    displayName: dbInfo.displayName || 'Papéis Cognitivos (AT)',
    author: dbInfo.author || 'Christian Højgaard Jensen (Vrije Universiteit Amsterdam)',
    license: dbInfo.license || 'CC BY-NC 4.0',
    repoUrl: dbInfo.repoUrl || 'https://github.com/ch-jensen/semantic-roles',
    edition: dbInfo.edition || 'Semantic Roles in Biblical Hebrew (C. H. Jensen)',
    book: b,
    bookNamePt: b >= 1 && b <= 39 ? getBookName(b) : `Livro ${b}`,
    chapter: c,
    verse: v,
    refPt: formatReference(b, c, v),
    isRtl: true,
    clauses,
    roles,
    aktionsart,
    locDir,
    participles
  };

  lruSet(chjVerseCache, cacheKey, bundle, MAX_CHJ_VERSE_CACHE);
  return bundle;
}

/**
 * Consulta a tabela estatística `sr_collostructions` (verbos × preposições espaciais).
 */
export async function getChJensenCollostructions({
  patternCode = '',
  query = '',
  limit = 80
} = {}) {
  await initMaculaPtCache();
  const dbInfo = await getInstalledExternalDb('chjensen_semantic_roles');
  if (!dbInfo || !dbInfo.path) return [];

  const clauses = [];
  const params = [];
  if (patternCode) {
    clauses.push('pattern_code = ?');
    params.push(String(patternCode).trim());
  }
  const cleanQ = String(query || '').trim();
  if (cleanQ) {
    const like = `%${cleanQ}%`;
    clauses.push('(verb_heb LIKE ? OR verb_gloss LIKE ?)');
    params.push(like, like);
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 80));

  const rows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT * FROM sr_collostructions
     ${whereSql}
     ORDER BY freq_pattern DESC, reliance DESC, attraction DESC
     LIMIT ?`,
    [...params, safeLimit]
  );

  return rows.map((r) => {
    const gInfo = formatGlossByDisplayMode(r.verb_gloss);
    const odds = Number(r.odds_ratio) || 0;
    return {
      id: Number(r.id) || 0,
      patternCode: String(r.pattern_code || '').trim(),
      patternHeb: String(r.pattern_heb || '').trim(),
      patternLabel: String(r.pattern_label || '').trim(),
      verbHeb: String(r.verb_heb || '').trim(),
      verbGlossEn: gInfo.orig,
      verbGlossDisplay: gInfo.display,
      verbGlossCombined: gInfo.combined,
      freqPattern: Number(r.freq_pattern) || 0,
      freqCorpus: Number(r.freq_corpus) || 0,
      pValue: String(r.p_value || '').trim(),
      attraction: Number(r.attraction) || 0,
      reliance: Number(r.reliance) || 0,
      dpAttraction: Number(r.dp_attraction) || 0,
      dpReliance: Number(r.dp_reliance) || 0,
      oddsRatio: odds,
      oddsRatioLabel: odds >= 999990 ? '∞' : (odds > 0 ? odds.toFixed(2).replace('.', ',') : '0')
    };
  });
}

/**
 * Busca ocorrências no corpus de C. H. Jensen (por papel cognitivo, lema verbal em Aktionsart,
 * função Loc/Dir ou particípio).
 */
export async function searchChJensenOccurrences({
  kind = 'aktionsart',
  roleFinal = '',
  lexEtcbc = '',
  cmplFunc = '',
  limit = 90
} = {}) {
  await initMaculaPtCache();
  const dbInfo = await getInstalledExternalDb('chjensen_semantic_roles');
  if (!dbInfo || !dbInfo.path) return [];

  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 90));

  if (kind === 'role' && roleFinal) {
    const rows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT book, chapter, verse, surface_heb, gloss_en, role_final, rank_final, predicate_lex
       FROM sr_roles
       WHERE role_final = ?
       ORDER BY book ASC, chapter ASC, verse ASC
       LIMIT ?`,
      [String(roleFinal).trim(), safeLimit]
    );
    return rows.map((r) => {
      const rInfo = translateRoleInfo(r.role_final);
      const gInfo = formatGlossByDisplayMode(r.gloss_en);
      return {
        book: Number(r.book) || 1,
        chapter: Number(r.chapter) || 1,
        verse: Number(r.verse) || 1,
        refPt: formatReference(r.book, r.chapter, r.verse),
        textHeb: String(r.surface_heb || '').trim(),
        gloss: gInfo.combined || gInfo.display,
        tagPt: `${rInfo.label} (${Number(r.rank_final) || 0})`
      };
    });
  }

  if (kind === 'locdir' && (lexEtcbc || cmplFunc)) {
    const conds = [];
    const params = [];
    if (lexEtcbc) {
      conds.push('verb_lex = ?');
      params.push(String(lexEtcbc).trim());
    }
    if (cmplFunc) {
      conds.push('cmpl_func = ?');
      params.push(String(cmplFunc).trim());
    }
    const rows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT book, chapter, verse, phrase_heb, phrase_gloss, cmpl_type, cmpl_func
       FROM sr_loc_dir
       WHERE ${conds.join(' AND ')}
       ORDER BY book ASC, chapter ASC, verse ASC
       LIMIT ?`,
      [...params, safeLimit]
    );
    return rows.map((r) => {
      const fnInfo = translateCmplFuncInfo(r.cmpl_func);
      const gInfo = formatGlossByDisplayMode(r.phrase_gloss);
      return {
        book: Number(r.book) || 1,
        chapter: Number(r.chapter) || 1,
        verse: Number(r.verse) || 1,
        refPt: formatReference(r.book, r.chapter, r.verse),
        textHeb: String(r.phrase_heb || '').trim(),
        gloss: gInfo.combined || gInfo.display,
        tagPt: `${fnInfo.label} • ${CMPL_TYPE_PT[r.cmpl_type] || r.cmpl_type}`
      };
    });
  }

  if (kind === 'participle' && lexEtcbc) {
    const rows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT book, chapter, verse, surface_heb, gloss_en, stem, func, pdp, word_order
       FROM sr_participles
       WHERE lex_etcbc = ?
       ORDER BY book ASC, chapter ASC, verse ASC
       LIMIT ?`,
      [String(lexEtcbc).trim(), safeLimit]
    );
    return rows.map((r) => {
      const gInfo = formatGlossByDisplayMode(r.gloss_en);
      return {
        book: Number(r.book) || 1,
        chapter: Number(r.chapter) || 1,
        verse: Number(r.verse) || 1,
        refPt: formatReference(r.book, r.chapter, r.verse),
        textHeb: String(r.surface_heb || '').trim(),
        gloss: gInfo.combined || gInfo.display,
        tagPt: `${translateStemPt(r.stem)} • ${translatePhraseFuncPt(r.func)} (${PDP_PT[String(r.pdp || '').toLowerCase()] || r.pdp})`
      };
    });
  }

  if (lexEtcbc) {
    const rows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT book, chapter, verse, surface_heb, gloss_en, verb_stem, dyna, caus
       FROM sr_aktionsart
       WHERE lex_etcbc = ?
       ORDER BY book ASC, chapter ASC, verse ASC
       LIMIT ?`,
      [String(lexEtcbc).trim(), safeLimit]
    );
    return rows.map((r) => {
      const gInfo = formatGlossByDisplayMode(r.gloss_en);
      const dynaPt = r.dyna === 'act' ? 'Ativo' : (r.dyna === 'sta' ? 'Estativo' : r.dyna);
      const causTag = r.caus === 'caus' ? ' + Causativo' : '';
      return {
        book: Number(r.book) || 1,
        chapter: Number(r.chapter) || 1,
        verse: Number(r.verse) || 1,
        refPt: formatReference(r.book, r.chapter, r.verse),
        textHeb: String(r.surface_heb || '').trim(),
        gloss: gInfo.combined || gInfo.display,
        tagPt: `${translateStemPt(r.verb_stem)} • ${dynaPt}${causTag}`
      };
    });
  }

  return [];
}

/**
 * Monta bloco estruturado de *grounding* exclusivo de C. H. Jensen (`semantic_roles_bh.db`)
 * para envio à IA Gemini sem misturar com outras bases.
 */
export async function buildChJensenAiGroundingText(book, chapter, verse) {
  const bundle = await getChJensenVerseBundle(book, chapter, verse);
  if (!bundle || !bundle.available || !bundle.hasVerse) return '';

  const lines = [
    `[DADOS ACADÊMICOS VERIFICADOS — PAPÉIS COGNITIVOS & AKTIONSART AT (C. H. JENSEN) | ${bundle.refPt}]`,
    `Fonte / Autoria: ${bundle.author} (${bundle.license})`
  ];

  if (bundle.clauses.length) {
    lines.push('Hierarquia de Papéis Cognitivos, Volição, Instigação e Afetação (Lev 17–26):');
    for (const cl of bundle.clauses) {
      const predPart = cl.predicateHeb
        ? `${cl.predicateHeb} [${cl.predicateLex}${cl.verbStemPt ? ` • ${cl.verbStemPt}` : ''}${cl.predicateGlossCombined ? ` — "${cl.predicateGlossCombined}"` : ''}]`
        : cl.predicateLex;
      lines.push(`- Oração #${cl.clauseIdx} (Predicado: ${predPart || '—'}): ${cl.clauseText}`);
      for (const rl of cl.roles) {
        lines.push(
          `  • ${rl.roleFinalPt} [rank ${rl.rank}${rl.isNegated ? ' • NEGADO' : ''}] (${rl.macroSlotPt || rl.phraseFuncPt}): ` +
          `${rl.surfaceHeb}${rl.glossCombined ? ` ("${rl.glossCombined}")` : ''} | ` +
          `Volição=${rl.volitionPt}, Instigação=${rl.instigationPt}, Afetação=${rl.affectednessPt}`
        );
      }
      if (cl.comment) lines.push(`  Nota do autor: ${cl.comment}`);
    }
  }

  if (bundle.aktionsart.length) {
    lines.push('Aktionsart Verbal (Dinamicidade e Causação):');
    for (const ak of bundle.aktionsart) {
      const extra = [
        ak.verbStemPt,
        ak.verbTensePt,
        ak.dynaPt,
        ak.causPt,
        ak.semanticClassPt ? `Classe: ${ak.semanticClassPt}` : ''
      ].filter(Boolean).join(' | ');
      lines.push(`- ${ak.surfaceHeb} (${ak.lexEtcbc}${ak.glossCombined ? ` "${ak.glossCombined}"` : ''}): ${extra}`);
    }
  }

  if (bundle.locDir.length) {
    lines.push('Complementos Espaciais (Locativo vs. Direcional):');
    for (const ld of bundle.locDir) {
      lines.push(
        `- Verbo ${ld.verbLex}${ld.verbGlossCombined ? ` ("${ld.verbGlossCombined}")` : ''} + ` +
        `${ld.cmplTypePt} -> ${ld.cmplFuncPt}: ${ld.phraseHeb}${ld.phraseGlossCombined ? ` ("${ld.phraseGlossCombined}")` : ''}`
      );
    }
  }

  if (bundle.participles.length) {
    lines.push('Particípios Hebraicos e Ordem de Palavras:');
    for (const pt of bundle.participles) {
      lines.push(
        `- ${pt.surfaceHeb} (${pt.lexEtcbc}${pt.glossCombined ? ` "${pt.glossCombined}"` : ''}): ` +
        `${pt.stemPt} • ${pt.tensePt} • Função: ${pt.funcPt} • Categoria: ${pt.pdpPt} • Ordem: ${pt.wordOrderPt}${pt.pred ? ` • Auxiliar: ${pt.pred}` : ''}`
      );
    }
  }

  return lines.join('\n');
}

// FIM chjensen-service.js

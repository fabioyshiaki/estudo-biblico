/**
 * Serviço SQLite off-line exclusivo para a base `opentext_nt.db` (v2 — tradução completa + etiquetas expandidas)
 * Fonte única: OpenText.org (McMaster Divinity College — CC BY-SA 4.0).
 *
 * Isolamento por autor:
 * - Consulta exclusivamente `EstudoBiblico/Bancos/OpenText/opentext_nt.db` via
 *   `queryExternalDbByPath`, sem misturar dados com Clear-Bible, CenterBLC,
 *   STEPBible, ETCBC (Peshitta/BHSA) ou BibCrit.
 * - Registra-se automaticamente no motor unificado de etiquetas (`original-sources-badges.js`)
 *   para exibir a etiqueta `OpenText` nos versículos do Novo Testamento.
 * - Traduz integralmente funções sistêmico-funcionais (SFL: Oração, Grupo e Palavra),
 *   morfologia grega por extenso (incluindo `finite` -> `Verbo Finito`) e domínios/subdomínios Louw-Nida.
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

const MAX_OPENTEXT_VERSE_CACHE = 160;
const MAX_OPENTEXT_CHAPTER_CACHE = 40;

const opentextVerseCache = new Map();
const opentextChapterCache = new Map();

const SFL_CLAUSE_TYPE_PT = Object.freeze({
  primary: 'Oração Principal',
  secondary: 'Oração Secundária',
  embedded: 'Oração Encaixada',
  projected: 'Oração Projetada',
  cl: 'Oração',
  clause: 'Oração'
});

const SFL_FUNC_INFO_PT = Object.freeze({
  subject: { label: 'Sujeito', short: 'Sujeito', color: '#2563eb' },
  s: { label: 'Sujeito', short: 'Sujeito', color: '#2563eb' },
  predicator: { label: 'Predicador (Verbo)', short: 'Predicador', color: '#dc2626' },
  p: { label: 'Predicador (Verbo)', short: 'Predicador', color: '#dc2626' },
  complement: { label: 'Complemento', short: 'Complemento', color: '#059669' },
  c: { label: 'Complemento', short: 'Complemento', color: '#059669' },
  adjunct: { label: 'Adjunto', short: 'Adjunto', color: '#d97706' },
  a: { label: 'Adjunto', short: 'Adjunto', color: '#d97706' },
  conjunction: { label: 'Conjunção', short: 'Conjunção', color: '#475569' },
  cj: { label: 'Conjunção', short: 'Conjunção', color: '#475569' },
  addressee: { label: 'Destinatário', short: 'Destinatário', color: '#9333ea' },
  add: { label: 'Destinatário', short: 'Destinatário', color: '#9333ea' },
  embedded_cl: { label: 'Oração Encaixada', short: 'Oração Encaixada', color: '#0d9488' },
  head: { label: 'Núcleo', short: 'Núcleo', color: '#0f766e' },
  qualifier: { label: 'Qualificador', short: 'Qualificador', color: '#0284c7' },
  definer: { label: 'Definidor', short: 'Definidor', color: '#7c3aed' },
  specifier: { label: 'Especificador', short: 'Especificador', color: '#4f46e5' },
  relator: { label: 'Relator', short: 'Relator', color: '#b45309' },
  wg: { label: 'Grupo de Palavras', short: 'Grupo', color: '#0d9488' },
  word: { label: 'Palavra', short: 'Palavra', color: '#64748b' }
});

const MORPH_ATOM_PT = Object.freeze({
  // Classes gramaticais (incluindo tags específicas do OpenText.org XML)
  finite: 'Verbo Finito',
  nonfinite: 'Verbo Não Finito',
  verb: 'Verbo',
  noun: 'Substantivo',
  proper: 'Nome Próprio',
  adjective: 'Adjetivo',
  adj: 'Adjetivo',
  pronoun: 'Pronome',
  pron: 'Pronome',
  personal: 'Pronome Pessoal',
  demonstrative: 'Pronome Demonstrativo',
  relative: 'Pronome Relativo',
  reflexive: 'Pronome Reflexivo',
  reciprocal: 'Pronome Recíproco',
  interrogative: 'Pronome Interrogativo',
  indefinite: 'Pronome Indefinido',
  possessive: 'Pronome Possessivo',
  correlative: 'Pronome Correlativo',
  article: 'Artigo',
  art: 'Artigo',
  det: 'Artigo / Determinante',
  determiner: 'Artigo / Determinante',
  preposition: 'Preposição',
  prep: 'Preposição',
  conjunction: 'Conjunção',
  conj: 'Conjunção',
  coordinating: 'Conjunção Coordenativa',
  subordinating: 'Conjunção Subordinativa',
  adverb: 'Advérbio',
  adv: 'Advérbio',
  particle: 'Partícula',
  ptcl: 'Partícula',
  negative: 'Negação',
  neg: 'Negação',
  interjection: 'Interjeição',
  intj: 'Interjeição',
  numeral: 'Numeral',
  num: 'Numeral',
  cardinal: 'Numeral Cardinal',
  ordinal: 'Numeral Ordinal',
  indeclinable: 'Indeclinável',
  // Tempos verbais
  present: 'Presente',
  imperfect: 'Imperfeito',
  aorist: 'Aoristo',
  future: 'Futuro',
  perfect: 'Perfeito',
  pluperfect: 'Mais-que-perfeito',
  // Vozes
  active: 'Ativa',
  middle: 'Média',
  passive: 'Passiva',
  middlepassive: 'Médio-passiva',
  'middle/passive': 'Médio-passiva',
  'middle-passive': 'Médio-passiva',
  deponent: 'Depoente',
  // Modos / Formas Nominais
  indicative: 'Indicativo',
  subjunctive: 'Subjuntivo',
  optative: 'Optativo',
  imperative: 'Imperativo',
  infinitive: 'Infinitivo',
  participle: 'Particípio',
  // Casos
  nominative: 'Nominativo',
  genitive: 'Genitivo',
  dative: 'Dativo',
  accusative: 'Acusativo',
  vocative: 'Vocativo',
  // Pessoas (por extenso)
  '1st': '1ª pessoa',
  '2nd': '2ª pessoa',
  '3rd': '3ª pessoa',
  first: '1ª pessoa',
  second: '2ª pessoa',
  third: '3ª pessoa',
  '1': '1ª pessoa',
  '2': '2ª pessoa',
  '3': '3ª pessoa',
  // Número e Gênero (por extenso)
  singular: 'Singular',
  plural: 'Plural',
  masculine: 'Masculino',
  feminine: 'Feminino',
  neuter: 'Neutro',
  // Grau
  positive: 'Positivo',
  comparative: 'Comparativo',
  superlative: 'Superlativo'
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

export function clearOpenTextCache() {
  opentextVerseCache.clear();
  opentextChapterCache.clear();
}

function translateSflFuncInfo(rawFn) {
  const clean = String(rawFn || '').trim();
  if (!clean) return { label: '—', short: '', color: '#64748b' };
  const low = clean.toLowerCase();
  if (SFL_FUNC_INFO_PT[low]) return SFL_FUNC_INFO_PT[low];
  return { label: clean, short: clean, color: '#0d9488' };
}

function translateClauseTypePt(rawType, levelNum) {
  const clean = String(rawType || '').trim();
  const low = clean.toLowerCase();
  if (SFL_CLAUSE_TYPE_PT[low]) return SFL_CLAUSE_TYPE_PT[low];
  if (SFL_FUNC_INFO_PT[low]) return `Oração (${SFL_FUNC_INFO_PT[low].label})`;
  if (clean) return clean;
  return levelNum > 1 ? 'Oração Encaixada' : 'Oração Principal';
}

function formatOpenTextMorphPt(rawMorph, rawPos) {
  const src = String(rawMorph || '').trim();
  if (!src) {
    const pLow = String(rawPos || '').trim().toLowerCase();
    return MORPH_ATOM_PT[pLow] || String(rawPos || '').trim();
  }
  const parts = src
    .split(/\s*\|\s*|\s*,\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  const translated = [];
  for (const p of parts) {
    const low = p.toLowerCase();
    const pt = MORPH_ATOM_PT[low] || p;
    if (!translated.includes(pt)) translated.push(pt);
  }
  return translated.join(' • ');
}

function splitSpaceCodes(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return [];
  return clean.split(/[\s,;|]+/).map((s) => s.trim()).filter(Boolean);
}

function safeParseComponents(rawJson) {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(String(rawJson));
    if (!Array.isArray(parsed)) return [];
    return parsed.map((comp) => {
      const fnRaw = String(comp.fn || '').trim();
      const fnInfo = translateSflFuncInfo(fnRaw);
      const typRaw = String(comp.typ || '').trim();
      return {
        fn: fnRaw,
        fnLabelPt: fnInfo.label,
        fnShortPt: fnInfo.short,
        fnColor: fnInfo.color,
        typ: typRaw,
        text: String(comp.txt || '').trim()
      };
    });
  } catch (err) {
    return [];
  }
}

function enrichOpenTextClause(row) {
  const levelNum = Math.max(1, Number(row.level) || 1);
  const clauseType = String(row.clause_type || '').trim();
  return {
    id: Number(row.id) || 0,
    clauseIdx: Number(row.clause_idx) || 1,
    clauseId: String(row.clause_id || '').trim(),
    clauseType,
    clauseTypePt: translateClauseTypePt(clauseType, levelNum),
    level: levelNum,
    textGreek: String(row.text_greek || '').trim(),
    components: safeParseComponents(row.components_json)
  };
}

function enrichOpenTextToken(row) {
  const glossInfo = formatGlossByDisplayMode(row.gloss_en);
  const clFnInfo = translateSflFuncInfo(row.clause_func);
  const grpFnInfo = translateSflFuncInfo(row.group_func);
  const wordFnInfo = translateSflFuncInfo(row.word_func);
  const posRaw = String(row.pos || '').trim();
  const posPt = MORPH_ATOM_PT[posRaw.toLowerCase()] || posRaw;
  const domainList = splitSpaceCodes(row.domains);
  const subdomainList = splitSpaceCodes(row.subdomains);

  return {
    id: Number(row.id) || 0,
    book: Number(row.book) || 0,
    chapter: Number(row.chapter) || 0,
    verse: Number(row.verse) || 0,
    posIdx: Number(row.pos_idx) || 0,
    clauseId: String(row.clause_id || '').trim(),
    clauseFunc: String(row.clause_func || '').trim(),
    clauseFuncPt: clFnInfo.label,
    clauseFuncShortPt: clFnInfo.short,
    clauseFuncColor: clFnInfo.color,
    groupFunc: String(row.group_func || '').trim(),
    groupFuncPt: grpFnInfo.label,
    wordFunc: String(row.word_func || '').trim(),
    wordFuncPt: wordFnInfo.label,
    surface: String(row.surface || '').trim() || '—',
    lemma: String(row.lemma || '').trim(),
    pos: posRaw,
    posPt,
    morph: String(row.morph || '').trim(),
    morphPt: formatOpenTextMorphPt(row.morph, posRaw),
    domains: String(row.domains || '').trim(),
    domainList,
    subdomains: String(row.subdomains || '').trim(),
    subdomainList,
    firstSubdomain: subdomainList[0] || '',
    glossEn: glossInfo.orig,
    glossPt: glossInfo.pt,
    glossDisplay: glossInfo.display,
    glossSecondary: glossInfo.secondary,
    glossCombined: glossInfo.combined,
    glossDisplayMode: glossInfo.mode
  };
}

/**
 * Resumo leve por capítulo do `opentext_nt.db` para a etiqueta unificada `OpenText`.
 */
export async function getOpenTextChapterSummary(book, chapter) {
  const b = Number(book) || 0;
  const c = Math.max(1, Number(chapter) || 1);
  if (b < 40 || b > 66) return { available: false, byVerse: {} };

  const dbInfo = await getInstalledExternalDb('opentext_nt');
  if (!dbInfo || !dbInfo.path) return { available: false, byVerse: {} };

  const cacheKey = `${dbInfo.lastModified}:${b}:${c}`;
  if (opentextChapterCache.has(cacheKey)) {
    return opentextChapterCache.get(cacheKey);
  }

  const rows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT verse, clauses_count, token_count
     FROM opentext_verses
     WHERE book = ? AND chapter = ?
     ORDER BY verse ASC`,
    [b, c]
  );

  const byVerse = {};
  for (const r of rows) {
    const vn = Number(r.verse) || 0;
    const clCnt = Number(r.clauses_count) || 0;
    const tokCnt = Number(r.token_count) || 0;
    if (vn > 0 && (clCnt > 0 || tokCnt > 0)) {
      byVerse[vn] = { clausesCount: clCnt, tokenCount: tokCnt };
    }
  }

  const summary = {
    available: true,
    projectId: 'opentext_nt',
    book: b,
    chapter: c,
    byVerse,
    getResourcesForVerse(verseNum) {
      const slot = byVerse[Number(verseNum) || 0];
      if (!slot) return [];
      return [
        {
          id: 'opentext_discourse',
          label: `Orações SFL (${slot.clausesCount})`,
          sub: 'Análise Sistêmico-Funcional: Sujeito, Predicador, Complemento e Adjunto',
          accentColor: '#0d9488',
          sourceId: 'opentext_nt',
          tab: 'interlinear',
          subTab: 'discourse',
          focusSection: ''
        },
        {
          id: 'opentext_groups',
          label: `Grupos & Louw-Nida (${slot.tokenCount})`,
          sub: 'Funções de grupo (Núcleo/Qualificador), morfologia e domínios semânticos',
          accentColor: '#0d9488',
          sourceId: 'opentext_nt',
          tab: 'interlinear',
          subTab: 'interlinear',
          focusSection: ''
        }
      ];
    }
  };

  lruSet(opentextChapterCache, cacheKey, summary, MAX_OPENTEXT_CHAPTER_CACHE);
  return summary;
}

// Registra automaticamente o provedor de resumo na barra unificada de etiquetas por fonte
registerExternalSourceSummaryProvider('opentext_nt', (book, chapter) =>
  getOpenTextChapterSummary(book, chapter)
);

/**
 * Carrega o versículo completo do `opentext_nt.db` (orações SFL + tokens com morfologia e Louw-Nida).
 */
export async function getOpenTextVerseBundle(book, chapter, verse) {
  const b = Number(book) || 40;
  const c = Math.max(1, Number(chapter) || 1);
  const v = Math.max(1, Number(verse) || 1);

  await initMaculaPtCache();
  const displayModes = getAllMaculaPtDisplayModes();
  const dbInfo = await getInstalledExternalDb('opentext_nt');

  if (!dbInfo || !dbInfo.path) {
    return {
      available: false,
      hasVerse: false,
      projectId: 'opentext_nt',
      book: b,
      chapter: c,
      verse: v,
      refPt: formatReference(b, c, v),
      clauses: [],
      tokens: []
    };
  }

  const cacheKey = `${displayModes.gloss}:${dbInfo.lastModified}:${b}:${c}:${v}`;
  if (opentextVerseCache.has(cacheKey)) {
    return opentextVerseCache.get(cacheKey);
  }

  const [verseRows, clauseRows, tokenRows] = await Promise.all([
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT text_greek, clauses_count, token_count
       FROM opentext_verses
       WHERE book = ? AND chapter = ? AND verse = ?
       LIMIT 1`,
      [b, c, v]
    ),
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT id, clause_idx, clause_id, clause_type, level, text_greek, components_json
       FROM opentext_clauses
       WHERE book = ? AND chapter = ? AND verse = ?
       ORDER BY clause_idx ASC`,
      [b, c, v]
    ),
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT *
       FROM opentext_tokens
       WHERE book = ? AND chapter = ? AND verse = ?
       ORDER BY pos_idx ASC`,
      [b, c, v]
    )
  ]);

  const clauses = clauseRows.map(enrichOpenTextClause);
  const tokens = tokenRows.map(enrichOpenTextToken);
  const vRow = verseRows[0] || null;
  const textGreek = vRow
    ? String(vRow.text_greek || '').trim()
    : tokens.map((t) => t.surface).join(' ');

  const bundle = {
    available: true,
    hasVerse: tokens.length > 0 || clauses.length > 0,
    bookCovered: b >= 40 && b <= 66,
    projectId: 'opentext_nt',
    displayName: dbInfo.displayName || 'OpenText (SFL NT)',
    author: dbInfo.author || 'OpenText.org (McMaster Divinity College)',
    license: dbInfo.license || 'CC BY-SA 4.0 / OpenText.org',
    repoUrl: dbInfo.repoUrl || 'https://github.com/OpenText-org/GNT_annotation_v1.0',
    edition: dbInfo.edition || 'OpenText.org GNT Annotation v1.0',
    book: b,
    bookNamePt: b >= 40 && b <= 66 ? getBookName(b) : `Livro ${b}`,
    chapter: c,
    verse: v,
    refPt: formatReference(b, c, v),
    isRtl: false,
    textGreek,
    clauses,
    tokens
  };

  lruSet(opentextVerseCache, cacheKey, bundle, MAX_OPENTEXT_VERSE_CACHE);
  return bundle;
}

/**
 * Busca ocorrências de um lema grego ou subdomínio Louw-Nida em `opentext_nt.db`.
 */
export async function searchOpenTextOccurrences({ lemma = '', subdomain = '', limit = 100 } = {}) {
  await initMaculaPtCache();
  const dbInfo = await getInstalledExternalDb('opentext_nt');
  if (!dbInfo || !dbInfo.path) return [];

  const clauses = [];
  const params = [];

  if (lemma) {
    clauses.push('lemma = ?');
    params.push(String(lemma).trim());
  } else if (subdomain) {
    const cleanSub = String(subdomain).trim();
    clauses.push("(subdomains = ? OR subdomains LIKE ? OR subdomains LIKE ? OR subdomains LIKE ?)");
    params.push(cleanSub, `${cleanSub} %`, `% ${cleanSub}`, `% ${cleanSub} %`);
  }

  if (!clauses.length) return [];

  const safeLimit = Math.max(1, Math.min(300, Number(limit) || 100));
  const rows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT *
     FROM opentext_tokens
     WHERE ${clauses.join(' AND ')}
     ORDER BY book ASC, chapter ASC, verse ASC, pos_idx ASC
     LIMIT ?`,
    [...params, safeLimit]
  );

  return rows.map((r) => {
    const tok = enrichOpenTextToken(r);
    return {
      ...tok,
      refPt: tok.book >= 40 && tok.book <= 66
        ? formatReference(tok.book, tok.chapter, tok.verse)
        : `Livro ${tok.book} ${tok.chapter}:${tok.verse}`
    };
  });
}

/**
 * Monta bloco estruturado de *grounding* exclusivo do OpenText.org (SFL NT) para a IA Gemini.
 */
export async function buildOpenTextAiGroundingText(book, chapter, verse, { maxTokens = 45 } = {}) {
  const bundle = await getOpenTextVerseBundle(book, chapter, verse);
  if (!bundle || !bundle.available || !bundle.hasVerse) return '';

  const lines = [
    `[DADOS ACADÊMICOS VERIFICADOS — OPENTEXT.ORG SFL NT (${bundle.edition}) | ${bundle.refPt}]`,
    `Fonte / Autoria: ${bundle.author} (${bundle.license})`,
    `Sequência de lemas gregos (OpenText v1.0): ${bundle.textGreek}`,
    'Estrutura Sistêmico-Funcional de Orações (Sujeito, Predicador/Verbo, Complemento, Adjunto):'
  ];

  for (const cl of bundle.clauses) {
    const compStr = cl.components
      .map((cp) => `${cp.fnLabelPt}("${cp.text}")`)
      .join(' + ');
    lines.push(
      `- Oração #${cl.clauseIdx} [Nível ${cl.level} • ${cl.clauseTypePt}${cl.clauseId ? ` • ${cl.clauseId}` : ''}]: ${compStr || cl.textGreek}`
    );
  }

  lines.push('Análise de Grupos, Morfologia e Domínios Louw-Nida (OpenText):');
  const sliced = bundle.tokens.slice(0, Math.max(10, Number(maxTokens) || 45));
  for (const t of sliced) {
    const parts = [];
    if (t.morphPt) parts.push(t.morphPt);
    if (t.clauseFunc) parts.push(`oração:${t.clauseFuncPt}`);
    if (t.groupFunc) parts.push(`grupo:${t.groupFuncPt}`);
    if (t.wordFunc) parts.push(`palavra:${t.wordFuncPt}`);
    if (t.subdomains) parts.push(`LN:${t.subdomains}`);
    lines.push(`- ${t.lemma || t.surface} (${parts.join(' | ')})`);
  }

  if (bundle.tokens.length > sliced.length) {
    lines.push(`(... +${bundle.tokens.length - sliced.length} ${Number(bundle.tokens.length - sliced.length)===1?'token':'tokens'} omitido(s) por limite de contexto)`);
  }

  return lines.join('\n');
}

// FIM opentext-service.js

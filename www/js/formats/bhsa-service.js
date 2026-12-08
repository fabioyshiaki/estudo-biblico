/**
 * Serviço SQLite off-line exclusivo para a base `etcbc_bhsa.db`
 * Fonte única: ETCBC/bhsa (Vrije Universiteit Amsterdam — CC BY-NC 4.0).
 *
 * Isolamento por autor:
 * - Consulta exclusivamente `EstudoBiblico/Bancos/ETCBC/etcbc_bhsa.db` via
 *   `queryExternalDbByPath`, sem misturar dados com Clear-Bible, CenterBLC,
 *   STEPBible, ETCBC Peshitta ou BibCrit.
 * - Registra-se automaticamente no motor unificado de etiquetas (`original-sources-badges.js`)
 *   para exibir a etiqueta `BHSA` nos versículos do Antigo Testamento.
 * - Reaproveita os modos de idioma (`PT-BR | Ambos | Original`) de `macula-pt-cache.js`
 *   para as glosas de palavras do BHSA.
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

const MAX_BHSA_VERSE_CACHE = 160;
const MAX_BHSA_CHAPTER_CACHE = 40;

const bhsaVerseCache = new Map();
const bhsaChapterCache = new Map();

const DOMAIN_LABELS_PT = Object.freeze({
  N: { label: 'Narrativa (N)', color: '#2563eb' },
  D: { label: 'Discurso Direto (D)', color: '#059669' },
  Q: { label: 'Citação (Q)', color: '#7c3aed' },
  '?': { label: 'Domínio Indeterminado', color: '#64748b' }
});

const CLAUSE_KIND_PT = Object.freeze({
  VC: 'Oração Verbal',
  NC: 'Oração Nominal',
  WP: 'Sem Predicado'
});

const CLAUSE_TYP_PT = Object.freeze({
  WayX: 'Wayyiqtol + Sujeito explícito',
  Way0: 'Wayyiqtol (sujeito implícito)',
  WQtX: 'Weqatal + Sujeito explícito',
  WQt0: 'Weqatal (sujeito implícito)',
  WYqX: 'Weyiqtol + Sujeito explícito',
  WYq0: 'Weyiqtol (sujeito implícito)',
  xQtX: 'Elemento + Qatal + Sujeito',
  xQt0: 'Elemento + Qatal',
  xYqX: 'Elemento + Yiqtol + Sujeito',
  xYq0: 'Elemento + Yiqtol',
  ZQtX: 'Qatal inicial + Sujeito',
  ZQt0: 'Qatal inicial',
  ZYqX: 'Yiqtol inicial + Sujeito',
  ZYq0: 'Yiqtol inicial',
  NmCl: 'Oração Nominal',
  Ptcp: 'Oração Participial',
  InfC: 'Infinitivo Construto',
  InfA: 'Infinitivo Absoluto',
  AjCl: 'Oração Adjetival',
  Ellp: 'Elipse',
  Voct: 'Vocativo',
  CPen: 'Casus Pendens (Tópico deslocado)',
  MSyn: 'Macrosintaxe',
  Defc: 'Oração Defectiva',
  WIm0: 'Waw + Imperativo',
  ZIm0: 'Imperativo inicial',
  xIm0: 'Elemento + Imperativo'
});

const PHRASE_FUNC_PT = Object.freeze({
  Subj: { label: 'Sujeito', color: '#2563eb' },
  Pred: { label: 'Predicado', color: '#dc2626' },
  PreC: { label: 'Compl. Predicativo', color: '#b91c1c' },
  PreO: { label: 'Predicado + Objeto', color: '#e11d48' },
  PreS: { label: 'Predicado + Sujeito', color: '#be123c' },
  PtcO: { label: 'Particípio + Objeto', color: '#c026d3' },
  Objc: { label: 'Objeto Direto', color: '#059669' },
  Cmpl: { label: 'Complemento', color: '#0d9488' },
  Time: { label: 'Tempo', color: '#d97706' },
  Loca: { label: 'Lugar', color: '#b45309' },
  Adju: { label: 'Adjunto', color: '#7c3aed' },
  Modi: { label: 'Modificador', color: '#6366f1' },
  Conj: { label: 'Conjunção', color: '#475569' },
  Nega: { label: 'Negação', color: '#991b1b' },
  Ques: { label: 'Interrogativo', color: '#0284c7' },
  Intj: { label: 'Interjeição', color: '#ea580c' },
  Voct: { label: 'Vocativo', color: '#9333ea' },
  Frnt: { label: 'Ênfase / Fronteamento', color: '#c2410c' },
  Rela: { label: 'Relativo', color: '#4f46e5' },
  Exst: { label: 'Existencial', color: '#0369a1' },
  NCop: { label: 'Cópula Negativa', color: '#991b1b' },
  IntS: { label: 'Interjeição + Sujeito', color: '#ea580c' },
  ModS: { label: 'Modificador + Sujeito', color: '#6366f1' },
  Supp: { label: 'Suplemento', color: '#64748b' }
});

const SP_LABELS_PT = Object.freeze({
  subs: 'Substantivo',
  verb: 'Verbo',
  prep: 'Preposição',
  conj: 'Conjunção',
  art: 'Artigo',
  nmpr: 'Nome Próprio',
  adjv: 'Adjetivo',
  advb: 'Advérbio',
  prps: 'Pronome Pessoal',
  prde: 'Pronome Demonstrativo',
  prin: 'Pronome Interrogativo',
  nega: 'Negação',
  inrg: 'Partícula Interrogativa',
  intj: 'Interjeição'
});

const VS_LABELS_PT = Object.freeze({
  qal: 'Qal',
  nif: 'Nifal',
  piel: 'Piel',
  pual: 'Pual',
  hif: 'Hifil',
  hof: 'Hofal',
  hit: 'Hitpael',
  hsht: 'Hishtafal',
  hotp: 'Hotpaal',
  nit: 'Nitpael',
  peal: 'Peal (Aram.)',
  pael: 'Pael (Aram.)',
  haf: 'Hafel (Aram.)',
  afel: 'Afel (Aram.)',
  etpe: 'Etpeel (Aram.)',
  etpa: 'Etpaal (Aram.)',
  shaf: 'Shafel (Aram.)'
});

const VT_LABELS_PT = Object.freeze({
  perf: 'Perfeito (Qatal)',
  impf: 'Imperfeito (Yiqtol)',
  wayq: 'Wayyiqtol',
  impv: 'Imperativo',
  infc: 'Infinitivo Construto',
  infa: 'Infinitivo Absoluto',
  ptca: 'Particípio Ativo',
  ptcp: 'Particípio Passivo'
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

export function clearBhsaCache() {
  bhsaVerseCache.clear();
  bhsaChapterCache.clear();
}

function translateDomainInfo(rawDomain) {
  const clean = String(rawDomain || '').trim();
  if (DOMAIN_LABELS_PT[clean]) return DOMAIN_LABELS_PT[clean];
  return { label: clean || 'Geral', color: '#b45309' };
}

function translatePhraseFuncInfo(rawFn) {
  const clean = String(rawFn || '').trim();
  if (PHRASE_FUNC_PT[clean]) return PHRASE_FUNC_PT[clean];
  return { label: clean || 'Sintagma', color: '#64748b' };
}

function formatBhsaMorphPt(row) {
  const parts = [];
  const sp = String(row.sp || '').trim();
  if (sp && sp !== 'NA') parts.push(SP_LABELS_PT[sp] || sp);

  const vs = String(row.vs || '').trim();
  if (vs && vs !== 'NA') parts.push(VS_LABELS_PT[vs] || vs);

  const vt = String(row.vt || '').trim();
  if (vt && vt !== 'NA') parts.push(VT_LABELS_PT[vt] || vt);

  const ps = String(row.ps || '').trim();
  if (ps && ps !== 'NA' && ps !== 'unknown') {
    const psMap = { p1: '1ª pess.', p2: '2ª pess.', p3: '3ª pess.' };
    parts.push(psMap[ps] || ps);
  }

  const gn = String(row.gn || '').trim();
  if (gn && gn !== 'NA' && gn !== 'unknown') {
    const gnMap = { m: 'Masc.', f: 'Fem.' };
    parts.push(gnMap[gn] || gn);
  }

  const nu = String(row.nu || '').trim();
  if (nu && nu !== 'NA' && nu !== 'unknown') {
    const nuMap = { sg: 'Sing.', pl: 'Plur.', du: 'Dual' };
    parts.push(nuMap[nu] || nu);
  }

  return parts.join(' • ');
}

function safeParsePhrases(rawJson) {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(String(rawJson));
    if (!Array.isArray(parsed)) return [];
    return parsed.map((p) => {
      const fnCode = String(p.fn || '').trim();
      const fnInfo = translatePhraseFuncInfo(fnCode);
      return {
        fn: fnCode,
        fnLabelPt: fnInfo.label,
        fnColor: fnInfo.color,
        typ: String(p.typ || '').trim(),
        text: String(p.txt || '').trim()
      };
    });
  } catch (err) {
    return [];
  }
}

function enrichBhsaClause(row) {
  const typ = String(row.typ || '').trim();
  const kind = String(row.kind || '').trim();
  const domain = String(row.domain || '').trim();
  const domInfo = translateDomainInfo(domain);
  const txt = String(row.txt || '').trim();
  const rela = String(row.rela || '').trim();

  return {
    id: Number(row.id) || 0,
    clauseIdx: Number(row.clause_idx) || 1,
    typ,
    typPt: CLAUSE_TYP_PT[typ] || typ || 'Oração',
    kind,
    kindPt: CLAUSE_KIND_PT[kind] || kind || '',
    domain,
    domainPt: domInfo.label,
    domainColor: domInfo.color,
    txt,
    rela: rela && rela !== 'NA' ? rela : '',
    textHebrew: String(row.text_hebrew || '').trim(),
    phrases: safeParsePhrases(row.phrases_json)
  };
}

function enrichBhsaToken(row) {
  const glossInfo = formatGlossByDisplayMode(row.gloss_en);
  const fnCode = String(row.phrase_func || '').trim();
  const fnInfo = translatePhraseFuncInfo(fnCode);

  return {
    id: Number(row.id) || 0,
    book: Number(row.book) || 0,
    chapter: Number(row.chapter) || 0,
    verse: Number(row.verse) || 0,
    posIdx: Number(row.pos_idx) || 0,
    clauseId: Number(row.clause_id) || 0,
    phraseFunc: fnCode,
    phraseFuncPt: fnInfo.label,
    phraseFuncColor: fnInfo.color,
    phraseTyp: String(row.phrase_typ || '').trim(),
    surface: String(row.surface_heb || '').trim() || '—',
    trailer: String(row.trailer || ''),
    lemma: String(row.lemma_heb || '').trim(),
    lexEtcbc: String(row.lex_etcbc || '').trim(),
    sp: String(row.sp || '').trim(),
    spPt: SP_LABELS_PT[String(row.sp || '').trim()] || String(row.sp || '').trim(),
    vs: String(row.vs || '').trim(),
    vt: String(row.vt || '').trim(),
    morphPt: formatBhsaMorphPt(row),
    glossEn: glossInfo.orig,
    glossPt: glossInfo.pt,
    glossDisplay: glossInfo.display,
    glossSecondary: glossInfo.secondary,
    glossCombined: glossInfo.combined,
    glossDisplayMode: glossInfo.mode
  };
}

/**
 * Resumo leve por capítulo do `etcbc_bhsa.db` para a etiqueta unificada `BHSA`.
 */
export async function getBhsaChapterSummary(book, chapter) {
  const b = Number(book) || 0;
  const c = Math.max(1, Number(chapter) || 1);
  if (b < 1 || b > 39) return { available: false, byVerse: {} };

  const dbInfo = await getInstalledExternalDb('etcbc_bhsa');
  if (!dbInfo || !dbInfo.path) return { available: false, byVerse: {} };

  const cacheKey = `${dbInfo.lastModified}:${b}:${c}`;
  if (bhsaChapterCache.has(cacheKey)) {
    return bhsaChapterCache.get(cacheKey);
  }

  const rows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT verse, clauses_count, token_count
     FROM bhsa_verses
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
    projectId: 'etcbc_bhsa',
    book: b,
    chapter: c,
    byVerse,
    getResourcesForVerse(verseNum) {
      const slot = byVerse[Number(verseNum) || 0];
      if (!slot) return [];
      return [
        {
          id: 'bhsa_discourse',
          label: `Discurso & Orações (${slot.clausesCount})`,
          sub: 'Hierarquia de orações, domínios (N/D/Q) e funções de sintagmas (ETCBC)',
          accentColor: '#b45309',
          sourceId: 'etcbc_bhsa',
          tab: 'interlinear',
          subTab: 'discourse',
          focusSection: ''
        },
        {
          id: 'bhsa_interlinear',
          label: `Interlinear BHSA (${slot.tokenCount})`,
          sub: 'Morfologia hebraica/aramaica e lexemas ETCBC',
          accentColor: '#b45309',
          sourceId: 'etcbc_bhsa',
          tab: 'interlinear',
          subTab: 'interlinear',
          focusSection: ''
        }
      ];
    }
  };

  lruSet(bhsaChapterCache, cacheKey, summary, MAX_BHSA_CHAPTER_CACHE);
  return summary;
}

// Registra automaticamente o provedor de resumo na barra unificada de etiquetas por fonte
registerExternalSourceSummaryProvider('etcbc_bhsa', (book, chapter) =>
  getBhsaChapterSummary(book, chapter)
);

/**
 * Carrega o versículo completo do `etcbc_bhsa.db` (orações discursivas + tokens).
 */
export async function getBhsaVerseBundle(book, chapter, verse) {
  const b = Number(book) || 1;
  const c = Math.max(1, Number(chapter) || 1);
  const v = Math.max(1, Number(verse) || 1);

  await initMaculaPtCache();
  const displayModes = getAllMaculaPtDisplayModes();
  const dbInfo = await getInstalledExternalDb('etcbc_bhsa');

  if (!dbInfo || !dbInfo.path) {
    return {
      available: false,
      hasVerse: false,
      projectId: 'etcbc_bhsa',
      book: b,
      chapter: c,
      verse: v,
      refPt: formatReference(b, c, v),
      clauses: [],
      tokens: []
    };
  }

  const cacheKey = `${displayModes.gloss}:${dbInfo.lastModified}:${b}:${c}:${v}`;
  if (bhsaVerseCache.has(cacheKey)) {
    return bhsaVerseCache.get(cacheKey);
  }

  const [verseRows, clauseRows, tokenRows] = await Promise.all([
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT text_hebrew, clauses_count, token_count
       FROM bhsa_verses
       WHERE book = ? AND chapter = ? AND verse = ?
       LIMIT 1`,
      [b, c, v]
    ),
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT id, clause_idx, typ, kind, domain, txt, rela, text_hebrew, phrases_json
       FROM bhsa_clauses
       WHERE book = ? AND chapter = ? AND verse = ?
       ORDER BY clause_idx ASC`,
      [b, c, v]
    ),
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT *
       FROM bhsa_tokens
       WHERE book = ? AND chapter = ? AND verse = ?
       ORDER BY pos_idx ASC`,
      [b, c, v]
    )
  ]);

  const clauses = clauseRows.map(enrichBhsaClause);
  const tokens = tokenRows.map(enrichBhsaToken);
  const vRow = verseRows[0] || null;
  const textHebrew = vRow
    ? String(vRow.text_hebrew || '').trim()
    : tokens.map((t) => t.surface).join(' ');

  const bundle = {
    available: true,
    hasVerse: tokens.length > 0 || clauses.length > 0,
    bookCovered: b >= 1 && b <= 39,
    projectId: 'etcbc_bhsa',
    displayName: dbInfo.displayName || 'BHSA (Discurso AT — ETCBC)',
    author: dbInfo.author || 'ETCBC (Vrije Universiteit Amsterdam — BHSA)',
    license: dbInfo.license || 'CC BY-NC 4.0 / ETCBC Open Data',
    repoUrl: dbInfo.repoUrl || 'https://github.com/ETCBC/bhsa',
    edition: dbInfo.edition || 'BHSA',
    book: b,
    bookNamePt: b >= 1 && b <= 39 ? getBookName(b) : `Livro ${b}`,
    chapter: c,
    verse: v,
    refPt: formatReference(b, c, v),
    isRtl: true,
    textHebrew,
    clauses,
    tokens
  };

  lruSet(bhsaVerseCache, cacheKey, bundle, MAX_BHSA_VERSE_CACHE);
  return bundle;
}

/**
 * Busca ocorrências de um lexema ETCBC (`lex_etcbc`) ou lema hebraico (`lemma_heb`) no BHSA.
 */
export async function searchBhsaOccurrences({ lexEtcbc = '', lemma = '', limit = 100 } = {}) {
  await initMaculaPtCache();
  const dbInfo = await getInstalledExternalDb('etcbc_bhsa');
  if (!dbInfo || !dbInfo.path) return [];

  const clauses = [];
  const params = [];
  if (lexEtcbc) {
    clauses.push('lex_etcbc = ?');
    params.push(String(lexEtcbc).trim());
  } else if (lemma) {
    clauses.push('lemma_heb = ?');
    params.push(String(lemma).trim());
  }
  if (!clauses.length) return [];

  const safeLimit = Math.max(1, Math.min(300, Number(limit) || 100));
  const rows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT *
     FROM bhsa_tokens
     WHERE ${clauses.join(' AND ')}
     ORDER BY book ASC, chapter ASC, verse ASC, pos_idx ASC
     LIMIT ?`,
    [...params, safeLimit]
  );

  return rows.map((r) => {
    const tok = enrichBhsaToken(r);
    return {
      ...tok,
      refPt: tok.book >= 1 && tok.book <= 39
        ? formatReference(tok.book, tok.chapter, tok.verse)
        : `Livro ${tok.book} ${tok.chapter}:${tok.verse}`
    };
  });
}

/**
 * Monta bloco estruturado de *grounding* exclusivo do ETCBC BHSA para a IA Gemini.
 */
export async function buildBhsaAiGroundingText(book, chapter, verse, { maxTokens = 45 } = {}) {
  const bundle = await getBhsaVerseBundle(book, chapter, verse);
  if (!bundle || !bundle.available || !bundle.hasVerse) return '';

  const lines = [
    `[DADOS ACADÊMICOS VERIFICADOS — ETCBC BHSA (${bundle.edition}) | ${bundle.refPt}]`,
    `Fonte / Autoria: ${bundle.author} (${bundle.license})`,
    `Texto hebraico (BHSA): ${bundle.textHebrew}`,
    'Estrutura de orações e discurso (ETCBC):'
  ];

  for (const cl of bundle.clauses) {
    const phStr = cl.phrases.map((p) => `${p.fnLabelPt}("${p.text}")`).join(' + ');
    lines.push(
      `- Oração #${cl.clauseIdx} [${cl.domainPt} | ${cl.typPt}${cl.kindPt ? ` • ${cl.kindPt}` : ''}${cl.rela ? ` • rel:${cl.rela}` : ''}]: ${phStr || cl.textHebrew}`
    );
  }

  lines.push('Análise morfológica palavra por palavra (BHSA):');
  const sliced = bundle.tokens.slice(0, Math.max(10, Number(maxTokens) || 45));
  for (const t of sliced) {
    const parts = [];
    if (t.lemma) parts.push(`lema:${t.lemma}`);
    if (t.lexEtcbc) parts.push(`lex:${t.lexEtcbc}`);
    if (t.morphPt) parts.push(t.morphPt);
    if (t.phraseFuncPt) parts.push(`função:${t.phraseFuncPt}`);
    const gOut = t.glossCombined || t.glossDisplay;
    if (gOut) parts.push(`glosa:"${gOut}"`);
    lines.push(`- ${t.surface} (${parts.join(' | ')})`);
  }

  return lines.join('\n');
}

// FIM bhsa-service.js

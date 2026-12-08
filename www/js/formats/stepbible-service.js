/**
 * Serviço SQLite off-line exclusivo para a base `stepbible_data.db`
 * Fonte única: STEPBible/STEPBible-Data (Tyndale House, Cambridge — CC BY 4.0).
 *
 * Isolamento por autor:
 * - Consulta exclusivamente `EstudoBiblico/Bancos/STEPBible/stepbible_data.db` via
 *   `queryExternalDbByPath`, sem nunca misturar dados com Clear-Bible ou CenterBLC.
 * - Entrega 4 camadas estruturadas por versículo (AT + NT — 66 livros):
 *   1. Tokens morfológicos independentes (`TAHOT` no AT / `TAGNT` no NT) com Strong's Estendido.
 *   2. Crítica Textual Multi-Tradição no NT (`NA28`, `NA27`, `Tyn`, `SBL`, `WH`, `Treg`, `TR`, `Byz`)
 *      e variantes massoréticas (`Ketiv`/`Qere`) no AT, decodificando `edition_tag` com precisão.
 *   3. Léxico desambiguado de Strong's Estendido (`TBESH`/`TBESG`) agrupando todos os homónimos
 *      do mesmo Strong base (ex.: `H0430G`, `H0430H`, `H0430I`).
 *   4. Nomes Próprios Individualizados (`TIPNR`: pessoas, lugares e grupos) ligados ao versículo.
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

const MAX_STEP_VERSE_CACHE = 160;
const MAX_STEP_LEX_CACHE = 240;

const stepVerseCache = new Map();
const stepLexiconCache = new Map();

const KNOWN_EDITION_TOKENS = Object.freeze([
  'NA28', 'NA27', 'THGNT', 'TYN', 'SBLGNT', 'SBL', 'WH', 'TREG', 'TR', 'BYZ', 'KJV', 'UBS5', 'UBS4'
]);

const EDITION_DISPLAY_LABELS = Object.freeze({
  NA28: 'NA28',
  NA27: 'NA27',
  THGNT: 'THGNT',
  TYN: 'Tyndale',
  SBLGNT: 'SBLGNT',
  SBL: 'SBLGNT',
  WH: 'WH',
  TREG: 'Tregelles',
  TR: 'TR',
  BYZ: 'Bizantino',
  KJV: 'KJV',
  UBS5: 'UBS5',
  UBS4: 'UBS4'
});

const TIPNR_KIND_PT = Object.freeze({
  person: { id: 'person', label: 'Pessoa', color: '#2563eb' },
  place: { id: 'place', label: 'Lugar', color: '#059669' },
  group: { id: 'group', label: 'Grupo / Povo', color: '#d97706' },
  other: { id: 'other', label: 'Outro', color: '#64748b' }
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

export function clearStepBibleCache() {
  stepVerseCache.clear();
  stepLexiconCache.clear();
}

function stripHtmlTags(rawHtml) {
  return String(rawHtml || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeBaseStrongCode(raw) {
  const m = /^([HG])0*(\d{1,5})[A-Z]?$/i.exec(String(raw || '').trim());
  if (!m) return '';
  const num = Number(m[2]);
  return num > 0 ? `${m[1].toUpperCase()}${num}` : '';
}

function normalizeExtendedStrongCode(raw) {
  const m = /^([HG])0*(\d{1,5})([A-Z]?)$/i.exec(String(raw || '').trim());
  if (!m) return String(raw || '').trim().toUpperCase();
  const num = Number(m[2]);
  if (num <= 0) return '';
  return `${m[1].toUpperCase()}${String(num).padStart(4, '0')}${(m[3] || '').toUpperCase()}`;
}

function extractEditionSigils(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return [];
  const up = text.toUpperCase();
  const found = [];
  for (const tok of KNOWN_EDITION_TOKENS) {
    const re = new RegExp(`(?:^|[^A-Z0-9])${tok}(?:[^A-Z0-9]|$)`);
    if (re.test(up)) {
      const label = EDITION_DISPLAY_LABELS[tok] || tok;
      if (!found.includes(label)) found.push(label);
    }
  }
  return found;
}

/**
 * Decodifica o marcador de crítica textual do STEPBible (`edition_tag` + colunas auxiliares),
 * distinguindo consenso textual de variantes reais mesmo nos ficheiros `Older Formats/TAGNT`.
 */
function analyzeStepTextualStatus(row) {
  const testament = String(row.testament || 'NT').toUpperCase();
  const tag = String(row.edition_tag || '').trim();
  const tagUp = tag.toUpperCase();

  // Procura siglas de edições críticas nas colunas disponíveis (editions, expanded_info, etc.)
  const edCandidates = [row.editions, row.expanded_info, row.meaning_variants, row.spelling_variants];
  let editionsList = [];
  let editionsRaw = '';
  for (const cand of edCandidates) {
    const parsed = extractEditionSigils(cand);
    if (parsed.length > editionsList.length) {
      editionsList = parsed;
      editionsRaw = String(cand || '').trim();
    }
  }

  const meaningNote = String(row.meaning_variants || '').trim();
  const spellingNote = String(row.spelling_variants || '').trim();

  if (testament === 'OT') {
    const isStandardL = !tagUp || tagUp === 'L' || tagUp === 'WLC';
    const isKetiv = /K/i.test(tag) && !/WLC/i.test(tagUp);
    const isQere = /Q/i.test(tag);
    let summaryPt = 'Texto Massorético padrão (Códice de Leningrado / WLC)';
    let badgePt = '';

    if (isKetiv && isQere) {
      summaryPt = `Variante Massorética Ketiv/Qere (${tag})`;
      badgePt = 'Ketiv/Qere';
    } else if (isKetiv) {
      summaryPt = `Leitura Ketiv — forma escrita nos manuscritos (${tag})`;
      badgePt = 'Ketiv';
    } else if (isQere) {
      summaryPt = `Leitura Qere — forma lida na margem massorética (${tag})`;
      badgePt = 'Qere';
    } else if (!isStandardL) {
      summaryPt = `Marcador textual do AT (${tag})`;
      badgePt = tag;
    }

    const isVariant = !isStandardL || Boolean(meaningNote || spellingNote);
    return {
      isVariant,
      editionTag: tag,
      editionsList: editionsList.length ? editionsList : ['WLC (Leningrado)'],
      editionsRaw: editionsRaw || 'WLC (Leningrado)',
      summaryPt,
      badgePt,
      meaningVariants: meaningNote,
      spellingVariants: spellingNote
    };
  }

  // Novo Testamento (`TAGNT`): `N` = NA28/UBS, `K` = KJV/TR/Bizantino, `O` = Outras (SBL/WH/Treg)
  // Exemplos reais: `NKO` (consenso), `N(K)O` (grafia/menor no TR), `NO` (ausente no TR/Byz), `K` (só TR/Byz)
  const isConsensusTag = tagUp === 'NKO' || tagUp === 'NKOT' || tagUp === '';
  const hasN = /N/.test(tagUp);
  const hasK = /K/.test(tagUp);
  const hasO = /O/.test(tagUp);
  const hasMinorN = /\(N\)|\[N\]/.test(tagUp);
  const hasMinorK = /\(K\)|\[K\]/.test(tagUp);
  const hasMinorO = /\(O\)|\[O\]/.test(tagUp);
  const hasMinorAny = hasMinorN || hasMinorK || hasMinorO;

  const isVariant = !isConsensusTag;

  let summaryPt = 'Consenso entre tradições (NA28, TR/Bizantino e SBLGNT/WH)';
  let badgePt = '';

  if (isVariant) {
    const present = [];
    const minor = [];
    const absent = [];

    if (hasN) (hasMinorN ? minor : present).push('NA28/UBS');
    else absent.push('NA28/UBS');

    if (hasK) (hasMinorK ? minor : present).push('TR/Bizantino');
    else absent.push('TR/Bizantino');

    if (hasO) (hasMinorO ? minor : present).push('SBL/WH/Treg');
    else absent.push('SBL/WH/Treg');

    const parts = [];
    if (present.length) parts.push(`Presente em: ${present.join(', ')}`);
    if (minor.length) parts.push(`Diferença menor/grafia em: ${minor.join(', ')}`);
    if (absent.length) parts.push(`Ausente em: ${absent.join(', ')}`);
    summaryPt = parts.join(' • ') || `Variante textual (${tag})`;

    if (!hasK && (hasN || hasO)) badgePt = 'Só texto crítico';
    else if (hasK && !hasN && !hasO) badgePt = 'Só TR/Byz';
    else if (hasMinorAny) badgePt = `Grafia (${tag})`;
    else badgePt = `Var. (${tag})`;
  }

  return {
    isVariant,
    editionTag: tag,
    editionsList,
    editionsRaw,
    summaryPt,
    badgePt,
    meaningVariants: meaningNote,
    spellingVariants: spellingNote
  };
}

function enrichStepToken(row) {
  const testament = String(row.testament || 'OT').toUpperCase();
  const surface = String(row.surface || '').trim() || '—';
  const rawGloss = String(row.gloss_en || '').replace(/\s+/g, ' ').trim();
  const glossInfo = formatGlossByDisplayMode(rawGloss);
  const crit = analyzeStepTextualStatus(row);

  return {
    id: Number(row.id) || 0,
    testament,
    sourceFile: String(row.source_file || (testament === 'OT' ? 'TAHOT' : 'TAGNT')),
    book: Number(row.book) || 0,
    chapter: Number(row.chapter) || 0,
    verse: Number(row.verse) || 0,
    posIdx: Number(row.pos_idx) || 0,
    refCode: String(row.ref_code || ''),
    surface,
    translit: String(row.translit || '').trim(),
    lemma: String(row.lemma || '').trim(),
    dstrong: String(row.dstrong || '').trim().toUpperCase(),
    rawDstrong: String(row.raw_dstrong || '').trim(),
    baseStrong: String(row.base_strong || '').trim().toUpperCase() || normalizeBaseStrongCode(row.dstrong),
    grammar: String(row.grammar || '').trim(),
    glossEn: glossInfo.orig,
    glossPt: glossInfo.pt,
    glossDisplay: glossInfo.display,
    glossSecondary: glossInfo.secondary,
    glossCombined: glossInfo.combined,
    glossDisplayMode: glossInfo.mode,
    editionTag: crit.editionTag,
    editionsList: crit.editionsList,
    editionsRaw: crit.editionsRaw,
    isRealVariant: crit.isVariant,
    variantBadgePt: crit.badgePt,
    variantSummaryPt: crit.summaryPt,
    meaningVariants: crit.meaningVariants,
    spellingVariants: crit.spellingVariants,
    expandedInfo: String(row.expanded_info || '').trim()
  };
}

function enrichLexiconRow(row) {
  const dstrong = String(row.dstrong || row.estrong || '').trim().toUpperCase();
  const estrong = String(row.estrong || dstrong).trim().toUpperCase();
  const baseStrong = String(row.base_strong || '').trim().toUpperCase() || normalizeBaseStrongCode(dstrong);
  const glossInfo = formatGlossByDisplayMode(row.gloss_en);
  const meaningPlain = stripHtmlTags(row.meaning_html);

  return {
    id: Number(row.id) || 0,
    estrong,
    dstrong,
    ustrong: String(row.ustrong || '').trim().toUpperCase(),
    baseStrong,
    lang: String(row.lang || '').trim(),
    lemma: String(row.lemma || '').trim(),
    translit: String(row.translit || '').trim(),
    morph: String(row.morph || '').trim(),
    glossEn: glossInfo.orig,
    glossPt: glossInfo.pt,
    glossDisplay: glossInfo.display,
    glossSecondary: glossInfo.secondary,
    glossCombined: glossInfo.combined,
    meaningHtml: String(row.meaning_html || '').trim(),
    meaningPlain
  };
}

function enrichProperNameRow(row) {
  const kindKey = String(row.entity_kind || 'person').trim().toLowerCase();
  const kindMeta = TIPNR_KIND_PT[kindKey] || TIPNR_KIND_PT.other;
  const strongExt = String(row.strong || '').trim().toUpperCase();
  return {
    id: Number(row.id) || 0,
    uniqueName: String(row.unique_name || '').trim(),
    displayName: String(row.display_name || '').trim(),
    entityKind: kindMeta.id,
    entityKindLabelPt: kindMeta.label,
    entityColor: kindMeta.color,
    strong: strongExt,
    baseStrong: normalizeBaseStrongCode(strongExt),
    briefDesc: String(row.brief_desc || '').trim(),
    fullDesc: String(row.full_desc || '').trim(),
    firstRef: String(row.first_ref || '').trim(),
    refsCount: Number(row.refs_count) || 0
  };
}

/**
 * Consulta o verbete exato de Strong's Estendido (`dstrong`) e todos os homónimos
 * irmãos que partilham o mesmo `base_strong` em `TBESH`/`TBESG`.
 */
export async function getStepExtendedStrongGroup({ dstrong = '', baseStrong = '' } = {}) {
  await initMaculaPtCache();
  const dbInfo = await getInstalledExternalDb('stepbible_data');
  if (!dbInfo || !dbInfo.path) {
    return { available: false, primary: null, homonyms: [] };
  }

  const normExt = normalizeExtendedStrongCode(dstrong);
  const normBase = normalizeBaseStrongCode(baseStrong || normExt);
  if (!normExt && !normBase) {
    return { available: true, primary: null, homonyms: [] };
  }

  const displayModes = getAllMaculaPtDisplayModes();
  const cacheKey = `${displayModes.gloss}:${dbInfo.lastModified}:${normExt}:${normBase}`;
  if (stepLexiconCache.has(cacheKey)) {
    return stepLexiconCache.get(cacheKey);
  }

  let rows = [];
  if (normBase) {
    rows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT id, estrong, dstrong, ustrong, base_strong, lang, lemma, translit, morph, gloss_en, meaning_html
       FROM step_lexicon
       WHERE base_strong = ? OR dstrong = ? OR estrong = ?
       ORDER BY dstrong ASC, id ASC
       LIMIT 40`,
      [normBase, normExt || normBase, normExt || normBase]
    );
  } else {
    rows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT id, estrong, dstrong, ustrong, base_strong, lang, lemma, translit, morph, gloss_en, meaning_html
       FROM step_lexicon
       WHERE dstrong = ? OR estrong = ?
       ORDER BY dstrong ASC, id ASC
       LIMIT 20`,
      [normExt, normExt]
    );
  }

  const homonyms = rows.map(enrichLexiconRow);
  const primary = homonyms.find((h) => h.dstrong === normExt)
    || homonyms.find((h) => h.estrong === normExt)
    || homonyms[0]
    || null;

  const result = {
    available: true,
    requestedDstrong: normExt,
    baseStrong: normBase,
    primary,
    homonyms
  };

  lruSet(stepLexiconCache, cacheKey, result, MAX_STEP_LEX_CACHE);
  return result;
}

/**
 * Carrega o pacote completo do STEPBible (Tyndale House) para um versículo dos 66 livros:
 * tokens (`TAHOT`/`TAGNT`), resumo de crítica textual e homónimos de nomes próprios (`TIPNR`).
 */
export async function getStepBibleVerseBundle(book, chapter, verse) {
  const b = Number(book) || 0;
  const c = Math.max(1, Number(chapter) || 1);
  const v = Math.max(1, Number(verse) || 1);

  await initMaculaPtCache();
  const displayModes = getAllMaculaPtDisplayModes();
  const dbInfo = await getInstalledExternalDb('stepbible_data');

  if (!dbInfo || !dbInfo.path || b < 1 || b > 66) {
    return {
      available: false,
      projectId: 'stepbible_data',
      book: b,
      chapter: c,
      verse: v,
      refPt: formatReference(b, c, v),
      tokens: [],
      variants: [],
      properNames: []
    };
  }

  const cacheKey = `${displayModes.gloss}:${dbInfo.lastModified}:${b}:${c}:${v}`;
  if (stepVerseCache.has(cacheKey)) {
    return stepVerseCache.get(cacheKey);
  }

  const [tokenRows, pnRows] = await Promise.all([
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT *
       FROM step_tokens
       WHERE book = ? AND chapter = ? AND verse = ?
       ORDER BY pos_idx ASC, id ASC`,
      [b, c, v]
    ),
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT p.id, p.unique_name, p.display_name, p.entity_kind, p.strong,
              p.brief_desc, p.full_desc, p.first_ref, p.refs_count
       FROM step_proper_name_refs r
       JOIN step_proper_names p ON p.id = r.entity_id
       WHERE r.book = ? AND r.chapter = ? AND r.verse = ?
       ORDER BY p.entity_kind ASC, p.display_name ASC`,
      [b, c, v]
    )
  ]);

  const tokens = tokenRows.map(enrichStepToken);
  const properNames = pnRows.map(enrichProperNameRow);
  const variants = tokens.filter((t) => t.isRealVariant);
  const isOT = b <= 39;

  // Pré-carrega o mapa rápido de dStrong presentes neste versículo (sem sobrecarregar)
  const uniqueDstrongs = Array.from(new Set(tokens.map((t) => t.dstrong).filter(Boolean))).slice(0, 40);
  const lexPreviewByDstrong = {};
  if (uniqueDstrongs.length) {
    const ph = uniqueDstrongs.map(() => '?').join(',');
    const lexRows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT id, estrong, dstrong, ustrong, base_strong, lang, lemma, translit, morph, gloss_en, meaning_html
       FROM step_lexicon
       WHERE dstrong IN (${ph}) OR estrong IN (${ph})`,
      [...uniqueDstrongs, ...uniqueDstrongs]
    );
    for (const lr of lexRows) {
      const enr = enrichLexiconRow(lr);
      if (enr.dstrong && !lexPreviewByDstrong[enr.dstrong]) {
        lexPreviewByDstrong[enr.dstrong] = enr;
      }
      if (enr.estrong && !lexPreviewByDstrong[enr.estrong]) {
        lexPreviewByDstrong[enr.estrong] = enr;
      }
    }
  }

  // Conta quantos homónimos existem por base_strong no versículo para destacar palavras desambiguadas
  const uniqueBases = Array.from(new Set(tokens.map((t) => t.baseStrong).filter(Boolean))).slice(0, 40);
  const homonymCountByBase = {};
  if (uniqueBases.length) {
    const ph = uniqueBases.map(() => '?').join(',');
    const cntRows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT base_strong, COUNT(*) AS cnt
       FROM step_lexicon
       WHERE base_strong IN (${ph})
       GROUP BY base_strong`,
      uniqueBases
    );
    for (const cr of cntRows) {
      const bs = String(cr.base_strong || '').trim().toUpperCase();
      if (bs) homonymCountByBase[bs] = Number(cr.cnt) || 0;
    }
  }

  for (const tok of tokens) {
    const lex = lexPreviewByDstrong[tok.dstrong] || null;
    tok.lexiconEntry = lex;
    tok.homonymCount = homonymCountByBase[tok.baseStrong] || 0;
    if (!tok.lemma && lex && lex.lemma) {
      tok.lemma = lex.lemma;
    }
  }

  const bundle = {
    available: true,
    hasVerse: tokens.length > 0,
    projectId: 'stepbible_data',
    displayName: dbInfo.displayName || 'STEPBible (Tyndale House)',
    author: dbInfo.author || 'Tyndale House, Cambridge (STEPBible-Data)',
    license: dbInfo.license || 'CC BY 4.0',
    repoUrl: dbInfo.repoUrl || 'https://github.com/STEPBible/STEPBible-Data',
    edition: isOT ? 'TAHOT + TBESH + TIPNR' : 'TAGNT + TBESG + TIPNR',
    testament: isOT ? 'OT' : 'NT',
    isRtl: isOT,
    book: b,
    bookName: getBookName(b),
    chapter: c,
    verse: v,
    refPt: formatReference(b, c, v),
    originalText: tokens.map((t) => t.surface).join(' '),
    tokens,
    variants,
    properNames
  };

  lruSet(stepVerseCache, cacheKey, bundle, MAX_STEP_VERSE_CACHE);
  return bundle;
}

/**
 * Pesquisa ocorrências exatas de um Strong Estendido (`dstrong`, ex.: `H0430G`)
 * ou Strong Base (`baseStrong`, ex.: `H430`) em `stepbible_data.db`.
 */
export async function searchStepBibleOccurrences({
  dstrong = '',
  baseStrong = '',
  book = 0,
  limit = 100
} = {}) {
  await initMaculaPtCache();
  const dbInfo = await getInstalledExternalDb('stepbible_data');
  if (!dbInfo || !dbInfo.path) return [];

  const clauses = [];
  const params = [];

  if (dstrong) {
    clauses.push('dstrong = ?');
    params.push(normalizeExtendedStrongCode(dstrong));
  } else if (baseStrong) {
    clauses.push('base_strong = ?');
    params.push(normalizeBaseStrongCode(baseStrong));
  } else {
    return [];
  }

  if (Number(book) > 0) {
    clauses.push('book = ?');
    params.push(Number(book));
  }

  const safeLimit = Math.max(1, Math.min(400, Number(limit) || 100));
  const rows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT *
     FROM step_tokens
     WHERE ${clauses.join(' AND ')}
     ORDER BY book ASC, chapter ASC, verse ASC, pos_idx ASC
     LIMIT ?`,
    [...params, safeLimit]
  );

  return rows.map((r) => {
    const tok = enrichStepToken(r);
    return {
      ...tok,
      refPt: formatReference(tok.book, tok.chapter, tok.verse)
    };
  });
}

/**
 * Pesquisa todas as referências bíblicas onde ocorre uma entidade individualizada do `TIPNR`
 * (por exemplo, um Tiago, Maria ou Simão específico, sem misturar homónimos).
 */
export async function getStepProperNameOccurrences(entityId, { limit = 120 } = {}) {
  const eid = Number(entityId) || 0;
  if (!eid) return [];
  const dbInfo = await getInstalledExternalDb('stepbible_data');
  if (!dbInfo || !dbInfo.path) return [];

  const safeLimit = Math.max(1, Math.min(400, Number(limit) || 120));
  const rows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT book, chapter, verse
     FROM step_proper_name_refs
     WHERE entity_id = ?
     ORDER BY book ASC, chapter ASC, verse ASC
     LIMIT ?`,
    [eid, safeLimit]
  );

  return rows.map((r) => {
    const book = Number(r.book) || 0;
    const chapter = Number(r.chapter) || 1;
    const verse = Number(r.verse) || 1;
    return {
      book,
      chapter,
      verse,
      refPt: formatReference(book, chapter, verse)
    };
  });
}

/**
 * Monta bloco estruturado de *grounding* exclusivo da Tyndale House (STEPBible-Data)
 * para envio à IA Gemini, preservando separação rigorosa de autoria.
 */
export async function buildStepBibleAiGroundingText(book, chapter, verse, { maxTokens = 45 } = {}) {
  const bundle = await getStepBibleVerseBundle(book, chapter, verse);
  if (!bundle || !bundle.available || !bundle.tokens.length) return '';

  const lines = [
    `[DADOS ACADÉMICOS VERIFICADOS — STEPBIBLE / TYNDALE HOUSE (${bundle.edition}) | ${bundle.refPt}]`,
    `Fonte / Autoria: ${bundle.author} (${bundle.license})`,
    `Texto original: ${bundle.originalText}`
  ];

  if (bundle.variants.length) {
    lines.push(`Variantes textuais sinalizadas neste versículo (${bundle.variants.length}):`);
    for (const vr of bundle.variants.slice(0, 12)) {
      const edStr = vr.editionsList.length ? ` [${vr.editionsList.join('+')}]` : '';
      lines.push(`- ${vr.surface} (${vr.editionTag || vr.variantBadgePt}): ${vr.variantSummaryPt}${edStr}`);
    }
  } else {
    lines.push('Crítica textual: consenso entre as principais tradições catalogadas neste versículo.');
  }

  if (bundle.properNames.length) {
    lines.push('Nomes próprios individualizados (TIPNR — sem ambiguidade de homónimos):');
    for (const pn of bundle.properNames.slice(0, 12)) {
      lines.push(
        `- ${pn.displayName} (${pn.uniqueName} • ${pn.entityKindLabelPt}${pn.strong ? ` • ${pn.strong}` : ''})` +
        (pn.briefDesc ? `: ${pn.briefDesc}` : '')
      );
    }
  }

  lines.push('Análise palavra por palavra com Strong Estendido (TBESH/TBESG):');
  const sliced = bundle.tokens.slice(0, Math.max(10, Number(maxTokens) || 45));
  for (const t of sliced) {
    const parts = [];
    if (t.translit) parts.push(`translit:${t.translit}`);
    if (t.dstrong) parts.push(`dStrong:${t.dstrong}`);
    if (t.grammar) parts.push(`gram:${t.grammar}`);
    const gOut = t.glossCombined || t.glossDisplay;
    if (gOut) parts.push(`glosa:"${gOut}"`);
    if (t.homonymCount > 1) parts.push(`${t.homonymCount} homónimos em ${t.baseStrong}`);
    if (t.isRealVariant) parts.push(`variante:${t.variantBadgePt}`);
    lines.push(`- ${t.surface} (${parts.join(' | ')})`);
  }

  if (bundle.tokens.length > sliced.length) {
    lines.push(`(... +${bundle.tokens.length - sliced.length} palavra(s) omitida(s) por limite de contexto)`);
  }

  return lines.join('\n');
}

// FIM stepbible-service.js

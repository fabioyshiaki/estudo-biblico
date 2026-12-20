/**
 * Serviço SQLite off-line exclusivo para a base `etcbc_peshitta.db`
 * Fonte única: ETCBC/peshitta (Vrije Universiteit Amsterdam — Peshitta OT Text-Fabric).
 *
 * Isolamento por autor:
 * - Consulta exclusivamente `EstudoBiblico/Bancos/ETCBC/etcbc_peshitta.db` via
 *   `queryExternalDbByPath`, sem nunca misturar dados com Clear-Bible, CenterBLC ou STEPBible.
 * - Regista-se automaticamente no motor unificado de etiquetas (`original-sources-badges.js`)
 *   para exibir a etiqueta `Peshitta` nos versículos do AT (e navegar em livros deuterocanónicos).
 * - Integra cache permanente PT-BR (`longtext` em `macula-pt-cache.js`) para tradução sob demanda
 *   do texto siríaco e glossário palavra por palavra, respeitando `PT-BR | Ambos | Original`.
 */

import { getBookName, formatReference } from '../core/canon.js';
import {
  initMaculaPtCache,
  getAllMaculaPtDisplayModes,
  getCachedMaculaPt,
  getMaculaPtDisplayMode
} from './macula-pt-cache.js';
import { formatGlossByDisplayMode } from './macula-pt-labels.js';
import {
  getInstalledExternalDb,
  queryExternalDbByPath
} from './external-dbs-service.js';
import { registerExternalSourceSummaryProvider } from './original-sources-badges.js';

const MAX_PESH_VERSE_CACHE = 160;
const MAX_PESH_CHAPTER_CACHE = 40;

const peshVerseCache = new Map();
const peshChapterCache = new Map();

// Mapa de conversão da transcrição consonantal ETCBC/Wit siríaca para transliteração académica legível
const ETCBC_SYRIAC_TRANSLIT_MAP = Object.freeze({
  '>': 'ʾ',
  '<': 'ʿ',
  'B': 'b',
  'G': 'g',
  'D': 'd',
  'H': 'h',
  'W': 'w',
  'Z': 'z',
  'X': 'ḥ',
  'V': 'ṭ',
  'J': 'y',
  'K': 'k',
  'L': 'l',
  'M': 'm',
  'N': 'n',
  'S': 's',
  'P': 'p',
  'Y': 'ṣ',
  'Q': 'q',
  'R': 'r',
  'C': 'š',
  'T': 't'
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

export function clearPeshittaCache() {
  peshVerseCache.clear();
  peshChapterCache.clear();
}

export function buildPeshittaVerseCacheKey(book, chapter, verse) {
  const b = Number(book) || 0;
  const c = Math.max(1, Number(chapter) || 1);
  const v = Math.max(1, Number(verse) || 1);
  return b > 0 ? `pesh_verse::${b}:${c}:${v}` : '';
}

/**
 * Converte a transcrição consonantal ETCBC (`BR>CJT`, `NR<JNJ`) numa transliteração legível (`brʾšyt`, `nrʿyny`).
 */
export function formatEtcbcSyriacTranslit(rawEtcbc) {
  const clean = String(rawEtcbc || '').trim();
  if (!clean) return '';
  let out = '';
  for (const ch of clean) {
    const up = ch.toUpperCase();
    out += ETCBC_SYRIAC_TRANSLIT_MAP[up] || ch;
  }
  return out;
}

function safeParseExtra(rawJson) {
  if (!rawJson) return {};
  try {
    const parsed = JSON.parse(String(rawJson));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    return {};
  }
}

function enrichPeshittaToken(row) {
  const surfaceSyr = String(row.surface_syr || '').trim() || '—';
  const surfaceEtcbc = String(row.surface_etcbc || '').trim();
  const translit = formatEtcbcSyriacTranslit(surfaceEtcbc);
  const extra = safeParseExtra(row.extra_json);
  const witness = String(extra.witness || '').trim();
  const glossInfo = formatGlossByDisplayMode(row.gloss_en);

  return {
    id: Number(row.id) || 0,
    book: Number(row.book) || 0,
    chapter: Number(row.chapter) || 0,
    verse: Number(row.verse) || 0,
    posIdx: Number(row.pos_idx) || 0,
    surfaceSyr,
    surfaceEtcbc,
    translit,
    trailer: String(row.trailer || ''),
    lemma: String(row.lemma || '').trim(),
    root: String(row.root || '').trim(),
    pos: String(row.pos || '').trim(),
    morph: String(row.morph || '').trim(),
    witness,
    extra,
    glossEn: glossInfo.orig,
    glossPt: glossInfo.pt,
    glossDisplay: glossInfo.display,
    glossSecondary: glossInfo.secondary,
    glossCombined: glossInfo.combined,
    glossDisplayMode: glossInfo.mode
  };
}

/**
 * Resumo leve por capítulo do `etcbc_peshitta.db` para a etiqueta unificada `Peshitta`
 * no Leitor Bíblico e na Mesa Exegética (1 consulta rápida por capítulo).
 */
export async function getEtcbcPeshittaChapterSummary(book, chapter) {
  const b = Number(book) || 0;
  const c = Math.max(1, Number(chapter) || 1);
  if (b < 1 || (b > 39 && b < 100)) {
    return { available: false, byVerse: {} };
  }

  const dbInfo = await getInstalledExternalDb('etcbc_peshitta');
  if (!dbInfo || !dbInfo.path) {
    return { available: false, byVerse: {} };
  }

  const cacheKey = `${dbInfo.lastModified}:${b}:${c}`;
  if (peshChapterCache.has(cacheKey)) {
    return peshChapterCache.get(cacheKey);
  }

  const verseRows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT verse, token_count
     FROM peshitta_verses
     WHERE book = ? AND chapter = ?
     ORDER BY verse ASC`,
    [b, c]
  );

  const byVerse = {};
  for (const vr of verseRows) {
    const vn = Number(vr.verse) || 0;
    const tokCnt = Number(vr.token_count) || 0;
    if (vn > 0 && tokCnt > 0) {
      byVerse[vn] = { tokenCount: tokCnt };
    }
  }

  const summary = {
    available: true,
    projectId: 'etcbc_peshitta',
    book: b,
    chapter: c,
    byVerse,
    getResourcesForVerse(verseNum) {
      const slot = byVerse[Number(verseNum) || 0];
      if (!slot || !slot.tokenCount) return [];
      return [{
        id: 'peshitta_syriac',
        label: 'Peshitta Siríaca (ETCBC)',
        sub: `${slot.tokenCount} ${Number(slot.tokenCount)===1?'palavra':'palavras'} em siríaco + transcrição consonantal`,
        accentColor: '#9333ea',
        sourceId: 'etcbc_peshitta',
        tab: 'interlinear',
        subTab: '',
        focusSection: ''
      }];
    }
  };

  lruSet(peshChapterCache, cacheKey, summary, MAX_PESH_CHAPTER_CACHE);
  return summary;
}

// Regista automaticamente o provedor de resumo na barra unificada de etiquetas por fonte
registerExternalSourceSummaryProvider('etcbc_peshitta', (book, chapter) =>
  getEtcbcPeshittaChapterSummary(book, chapter)
);

/**
 * Carrega o versículo completo da Peshitta Siríaca (`etcbc_peshitta.db`).
 */
export async function getEtcbcPeshittaVerseBundle(book, chapter, verse) {
  const b = Number(book) || 0;
  const c = Math.max(1, Number(chapter) || 1);
  const v = Math.max(1, Number(verse) || 1);

  await initMaculaPtCache();
  const displayModes = getAllMaculaPtDisplayModes();
  const dbInfo = await getInstalledExternalDb('etcbc_peshitta');

  if (!dbInfo || !dbInfo.path) {
    return {
      available: false,
      projectId: 'etcbc_peshitta',
      book: b,
      chapter: c,
      verse: v,
      refPt: b >= 1 && b <= 66 ? formatReference(b, c, v) : `Livro ${b} ${c}:${v}`,
      tokens: []
    };
  }

  const cacheKey = `${displayModes.gloss}:${displayModes.longtext}:${dbInfo.lastModified}:${b}:${c}:${v}`;
  if (peshVerseCache.has(cacheKey)) {
    return peshVerseCache.get(cacheKey);
  }

  const bookRows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT book_num, code, name_orig, name_pt, is_canonical,
            chapters_count, verses_count, tokens_count
     FROM peshitta_books
     WHERE book_num = ?
     LIMIT 1`,
    [b]
  );

  if (!bookRows.length) {
    const notCovered = {
      available: true,
      hasVerse: false,
      bookCovered: false,
      projectId: 'etcbc_peshitta',
      displayName: dbInfo.displayName || 'Peshitta (Siríaco — ETCBC)',
      author: dbInfo.author || 'ETCBC (Vrije Universiteit Amsterdam)',
      license: dbInfo.license || 'CC BY-NC 4.0',
      edition: dbInfo.edition || 'Peshitta OT',
      book: b,
      bookNamePt: b >= 1 && b <= 66 ? getBookName(b) : `Livro ${b}`,
      chapter: c,
      verse: v,
      refPt: b >= 1 && b <= 66 ? formatReference(b, c, v) : `Livro ${b} ${c}:${v}`,
      isRtl: true,
      textSyriac: '',
      textEtcbc: '',
      textTranslit: '',
      witness: '',
      tokens: [],
      nearbyVerses: []
    };
    lruSet(peshVerseCache, cacheKey, notCovered, MAX_PESH_VERSE_CACHE);
    return notCovered;
  }

  const bookRow = bookRows[0];
  const bookNamePt = String(bookRow.name_pt || (b >= 1 && b <= 66 ? getBookName(b) : bookRow.name_orig));
  const refPt = b >= 1 && b <= 66
    ? formatReference(b, c, v)
    : `${bookNamePt} ${c}:${v}`;

  const [verseRows, tokenRows] = await Promise.all([
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT book, chapter, verse, text_syriac, text_etcbc, token_count
       FROM peshitta_verses
       WHERE book = ? AND chapter = ? AND verse = ?
       LIMIT 1`,
      [b, c, v]
    ),
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT *
       FROM peshitta_tokens
       WHERE book = ? AND chapter = ? AND verse = ?
       ORDER BY pos_idx ASC, id ASC`,
      [b, c, v]
    )
  ]);

  const tokens = tokenRows.map(enrichPeshittaToken);
  const vRow = verseRows[0] || null;
  const textSyriac = vRow
    ? String(vRow.text_syriac || '').trim()
    : tokens.map((t) => t.surfaceSyr).join(' ');
  const textEtcbc = vRow
    ? String(vRow.text_etcbc || '').trim()
    : tokens.map((t) => t.surfaceEtcbc).filter(Boolean).join(' ');
  const textTranslit = formatEtcbcSyriacTranslit(textEtcbc);
  const witness = (tokens.find((t) => t.witness) || {}).witness || '';

  let nearbyVerses = [];
  if (!tokens.length) {
    const chVerses = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT verse FROM peshitta_verses
       WHERE book = ? AND chapter = ?
       ORDER BY verse ASC
       LIMIT 180`,
      [b, c]
    );
    nearbyVerses = chVerses.map((r) => Number(r.verse) || 0).filter(Boolean);
  }

  // Lê tradução PT-BR sob demanda salva no bucket permanente `longtext`
  const verseCacheKey = buildPeshittaVerseCacheKey(b, c, v);
  const cachedTranslationPt = verseCacheKey ? getCachedMaculaPt('longtext', verseCacheKey) : '';
  const longMode = getMaculaPtDisplayMode('longtext');

  const bundle = {
    available: true,
    hasVerse: tokens.length > 0,
    bookCovered: true,
    projectId: 'etcbc_peshitta',
    displayName: dbInfo.displayName || 'Peshitta (Siríaco — ETCBC)',
    author: dbInfo.author || 'ETCBC (Vrije Universiteit Amsterdam)',
    license: dbInfo.license || 'CC BY-NC 4.0',
    repoUrl: dbInfo.repoUrl || 'https://github.com/ETCBC/peshitta',
    edition: dbInfo.edition || 'Peshitta OT',
    book: b,
    bookNamePt,
    chapter: c,
    verse: v,
    refPt,
    isRtl: true,
    textSyriac,
    textEtcbc,
    textTranslit,
    witness,
    tokens,
    nearbyVerses,
    verseCacheKey,
    translationPt: cachedTranslationPt,
    translationDisplayMode: longMode,
    isTranslatedPt: Boolean(cachedTranslationPt)
  };

  lruSet(peshVerseCache, cacheKey, bundle, MAX_PESH_VERSE_CACHE);
  return bundle;
}

/**
 * Pesquisa ocorrências de uma forma siríaca (`surfaceSyr`) ou transcrição ETCBC (`surfaceEtcbc`)
 * em todo o banco `etcbc_peshitta.db`.
 */
export async function searchEtcbcPeshittaOccurrences({
  surfaceSyr = '',
  surfaceEtcbc = '',
  lemma = '',
  book = 0,
  limit = 100
} = {}) {
  const dbInfo = await getInstalledExternalDb('etcbc_peshitta');
  if (!dbInfo || !dbInfo.path) return [];

  const clauses = [];
  const params = [];

  if (surfaceEtcbc) {
    clauses.push('surface_etcbc = ?');
    params.push(String(surfaceEtcbc).trim());
  } else if (surfaceSyr) {
    clauses.push('surface_syr = ?');
    params.push(String(surfaceSyr).trim());
  } else if (lemma) {
    clauses.push('lemma = ?');
    params.push(String(lemma).trim());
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
     FROM peshitta_tokens
     WHERE ${clauses.join(' AND ')}
     ORDER BY book ASC, chapter ASC, verse ASC, pos_idx ASC
     LIMIT ?`,
    [...params, safeLimit]
  );

  return rows.map((r) => {
    const tok = enrichPeshittaToken(r);
    const refPt = tok.book >= 1 && tok.book <= 66
      ? formatReference(tok.book, tok.chapter, tok.verse)
      : `Livro ${tok.book} ${tok.chapter}:${tok.verse}`;
    return { ...tok, refPt };
  });
}

/**
 * Monta bloco estruturado de *grounding* exclusivo da Peshitta Siríaca (ETCBC)
 * para envio à IA Gemini, preservando separação rigorosa de autoria.
 */
export async function buildEtcbcPeshittaAiGroundingText(book, chapter, verse, { maxTokens = 45 } = {}) {
  const bundle = await getEtcbcPeshittaVerseBundle(book, chapter, verse);
  if (!bundle || !bundle.available || !bundle.tokens.length) return '';

  const lines = [
    `[DADOS ACADÉMICOS VERIFICADOS — PESHITTA SIRÍACA / ETCBC (${bundle.edition}) | ${bundle.refPt}]`,
    `Fonte / Autoria: ${bundle.author} (${bundle.license})`,
    `Texto siríaco (Peshitta): ${bundle.textSyriac}`
  ];

  if (bundle.textEtcbc) {
    lines.push(`Transcrição consonantal ETCBC: ${bundle.textEtcbc}`);
  }
  if (bundle.textTranslit) {
    lines.push(`Transliteração académica: ${bundle.textTranslit}`);
  }
  if (bundle.witness) {
    lines.push(`Testemunha / Manuscrito base: ${bundle.witness}`);
  }

  lines.push('Unidades lexicais (siríaco | transcrição ETCBC | transliteração):');
  const sliced = bundle.tokens.slice(0, Math.max(10, Number(maxTokens) || 45));
  for (const t of sliced) {
    const parts = [];
    if (t.surfaceEtcbc) parts.push(`ETCBC:${t.surfaceEtcbc}`);
    if (t.translit) parts.push(`translit:${t.translit}`);
    if (t.lemma) parts.push(`lema:${t.lemma}`);
    if (t.pos) parts.push(`pos:${t.pos}`);
    if (t.glossCombined || t.glossDisplay) parts.push(`glosa:"${t.glossCombined || t.glossDisplay}"`);
    lines.push(`- ${t.surfaceSyr} (${parts.join(' | ')})`);
  }

  if (bundle.tokens.length > sliced.length) {
    lines.push(`(... +${bundle.tokens.length - sliced.length} ${Number(bundle.tokens.length - sliced.length)===1?'palavra':'palavras'} omitida(s) por limite de contexto)`);
  }

  return lines.join('\n');
}

// FIM peshitta-service.js

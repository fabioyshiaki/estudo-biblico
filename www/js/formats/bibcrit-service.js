/**
 * Serviço SQLite off-line exclusivo para a base `bibcrit.db`
 * Fonte única: Jossifresben/BibCrit (Apache 2.0).
 *
 * Isolamento por autor:
 * - Consulta exclusivamente `EstudoBiblico/Bancos/BibCrit/bibcrit.db` via
 *   `queryExternalDbByPath`, sem misturar dados com Clear-Bible, CenterBLC,
 *   STEPBible ou ETCBC Peshitta.
 * - Registra-se automaticamente no motor unificado de etiquetas (`original-sources-badges.js`)
 *   para exibir a etiqueta `BibCrit` quando há colações indexadas no versículo.
 * - Integra o cache permanente PT-BR (`longtext` em `macula-pt-cache.js`) para tradução
 *   sob demanda das análises de colação, respeitando `PT-BR | Ambos | Original`.
 */

import { getBookName, formatReference } from '../core/canon.js';
import {
  initMaculaPtCache,
  getAllMaculaPtDisplayModes,
  getCachedMaculaPt,
  getMaculaPtDisplayMode
} from './macula-pt-cache.js';
import {
  getInstalledExternalDb,
  queryExternalDbByPath
} from './external-dbs-service.js';
import { registerExternalSourceSummaryProvider } from './original-sources-badges.js';

const MAX_BIBCRIT_VERSE_CACHE = 160;
const MAX_BIBCRIT_CHAPTER_CACHE = 40;

const bibcritVerseCache = new Map();
const bibcritChapterCache = new Map();

const WITNESS_LABELS_PT = Object.freeze({
  MT: 'Texto Massorético (Hebraico)',
  MASORETIC: 'Texto Massorético (Hebraico)',
  LXX: 'Septuaginta (Grego)',
  SEPTUAGINT: 'Septuaginta (Grego)',
  DSS: 'Manuscritos do Mar Morto (Qumrã)',
  QUMRAN: 'Manuscritos do Mar Morto (Qumrã)',
  SP: 'Pentateuco Samaritano',
  SAMARITAN: 'Pentateuco Samaritano',
  PESHITTA: 'Peshitta Siríaca',
  SYRIAC: 'Peshitta Siríaca',
  TARGUM: 'Targum Aramaico',
  VULGATE: 'Vulgata Latina',
  VULGATA: 'Vulgata Latina',
  SBLGNT: 'SBL Greek New Testament',
  NA28: 'Nestle-Aland 28',
  TR: 'Textus Receptus'
});

const CATEGORY_LABELS_PT = Object.freeze({
  'mt/lxx divergence': 'Divergência MT × Septuaginta (LXX)',
  'ancient witness bridge': 'Ponte de Testemunhas Antigas',
  'nt textual tradition': 'Tradição Textual do NT',
  'scribal tendencies': 'Tendências Escribais'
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

export function clearBibCritCache() {
  bibcritVerseCache.clear();
  bibcritChapterCache.clear();
}

export function buildBibCritCollationCacheKey(collationId) {
  const id = Number(collationId) || 0;
  return id > 0 ? `bibcrit_col::${id}` : '';
}

function translateWitnessCodePt(rawCode) {
  const up = String(rawCode || '').trim().toUpperCase();
  if (!up) return 'Testemunha';
  return WITNESS_LABELS_PT[up] || up;
}

function translateCategoryPt(rawCat) {
  const clean = String(rawCat || '').trim();
  if (!clean) return 'Colação Crítica';
  return CATEGORY_LABELS_PT[clean.toLowerCase()] || clean;
}

function safeParseWitnessMap(rawJson) {
  if (!rawJson) return {};
  try {
    const parsed = JSON.parse(String(rawJson));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    return {};
  }
}

function enrichCollationRow(row) {
  const id = Number(row.id) || 0;
  const book = Number(row.book) || 0;
  const chapter = Number(row.chapter) || 1;
  const verse = Number(row.verse) || 1;
  const rawCat = String(row.category || '').trim();
  const categoryPt = translateCategoryPt(rawCat);
  const title = String(row.title || categoryPt).trim();
  const summaryOrig = String(row.summary_en || '').trim();
  const sourceFile = String(row.source_file || '').trim();
  const parsedMap = safeParseWitnessMap(row.witnesses_json);

  const cacheKey = buildBibCritCollationCacheKey(id);
  const cachedPt = cacheKey ? getCachedMaculaPt('longtext', cacheKey) : '';
  const longMode = getMaculaPtDisplayMode('longtext');

  let summaryDisplay = summaryOrig;
  let summarySecondary = '';
  if (longMode !== 'orig' && cachedPt) {
    summaryDisplay = cachedPt;
    if (longMode === 'both') summarySecondary = summaryOrig;
  }

  const witnesses = Object.entries(parsedMap)
    .filter(([, val]) => String(val || '').trim())
    .map(([code, val]) => {
      const up = String(code || '').trim().toUpperCase();
      return {
        code: up,
        labelPt: translateWitnessCodePt(up),
        readingText: String(val || '').trim()
      };
    });

  return {
    id,
    book,
    chapter,
    verse,
    refPt: book >= 1 && book <= 66 ? formatReference(book, chapter, verse) : `Livro ${book} ${chapter}:${verse}`,
    category: rawCat,
    categoryPt,
    title,
    summaryOrig,
    summaryPt: cachedPt,
    summaryDisplay,
    summarySecondary,
    summaryDisplayMode: longMode,
    isTranslatedPt: Boolean(cachedPt),
    cacheKey,
    sourceFile,
    witnesses
  };
}

/**
 * Resumo leve por capítulo do `bibcrit.db` para a etiqueta unificada `BibCrit`.
 */
export async function getBibCritChapterSummary(book, chapter) {
  const b = Number(book) || 0;
  const c = Math.max(1, Number(chapter) || 1);
  if (b < 1 || b > 66) return { available: false, byVerse: {} };

  const dbInfo = await getInstalledExternalDb('bibcrit');
  if (!dbInfo || !dbInfo.path) return { available: false, byVerse: {} };

  const cacheKey = `${dbInfo.lastModified}:${b}:${c}`;
  if (bibcritChapterCache.has(cacheKey)) {
    return bibcritChapterCache.get(cacheKey);
  }

  const rows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT verse, COUNT(*) AS cnt
     FROM bibcrit_collations
     WHERE book = ? AND chapter = ?
     GROUP BY verse
     ORDER BY verse ASC`,
    [b, c]
  );

  const byVerse = {};
  for (const r of rows) {
    const vn = Number(r.verse) || 0;
    const cnt = Number(r.cnt) || 0;
    if (vn > 0 && cnt > 0) {
      byVerse[vn] = { collationCount: cnt };
    }
  }

  const summary = {
    available: true,
    projectId: 'bibcrit',
    book: b,
    chapter: c,
    byVerse,
    getResourcesForVerse(verseNum) {
      const slot = byVerse[Number(verseNum) || 0];
      if (!slot || !slot.collationCount) return [];
      return [{
        id: 'bibcrit_collation',
        label: `Colação Crítica (${slot.collationCount})`,
        sub: 'Comparação textual entre testemunhas e análises (BibCrit)',
        accentColor: '#c2410c',
        sourceId: 'bibcrit',
        tab: 'interlinear',
        subTab: '',
        focusSection: ''
      }];
    }
  };

  lruSet(bibcritChapterCache, cacheKey, summary, MAX_BIBCRIT_CHAPTER_CACHE);
  return summary;
}

// Registra automaticamente o provedor de resumo na barra unificada de etiquetas por fonte
registerExternalSourceSummaryProvider('bibcrit', (book, chapter) =>
  getBibCritChapterSummary(book, chapter)
);

/**
 * Carrega colações e testemunhas do `bibcrit.db` para o versículo solicitado,
 * com fallback automático para o capítulo ou catálogo de referência do banco.
 */
export async function getBibCritVerseBundle(book, chapter, verse) {
  const b = Number(book) || 1;
  const c = Math.max(1, Number(chapter) || 1);
  const v = Math.max(1, Number(verse) || 1);

  await initMaculaPtCache();
  const displayModes = getAllMaculaPtDisplayModes();
  const dbInfo = await getInstalledExternalDb('bibcrit');

  if (!dbInfo || !dbInfo.path) {
    return {
      available: false,
      projectId: 'bibcrit',
      book: b,
      chapter: c,
      verse: v,
      refPt: formatReference(b, c, v),
      collations: [],
      referenceWitnesses: []
    };
  }

  const cacheKey = `${displayModes.note}:${displayModes.longtext}:${dbInfo.lastModified}:${b}:${c}:${v}`;
  if (bibcritVerseCache.has(cacheKey)) {
    return bibcritVerseCache.get(cacheKey);
  }

  let colRows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT id, book, chapter, verse, category, title, summary_en, witnesses_json, source_file
     FROM bibcrit_collations
     WHERE book = ? AND chapter = ? AND verse = ?
     ORDER BY id ASC`,
    [b, c, v]
  );

  let matchScope = 'verse';
  if (!colRows.length) {
    colRows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT id, book, chapter, verse, category, title, summary_en, witnesses_json, source_file
       FROM bibcrit_collations
       WHERE book = ? AND chapter = ?
       ORDER BY verse ASC, id ASC
       LIMIT 12`,
      [b, c]
    );
    matchScope = colRows.length ? 'chapter' : 'catalog';
  }

  if (!colRows.length) {
    colRows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT id, book, chapter, verse, category, title, summary_en, witnesses_json, source_file
       FROM bibcrit_collations
       ORDER BY id ASC
       LIMIT 10`,
      []
    );
    matchScope = 'catalog';
  }

  const collations = colRows.map(enrichCollationRow);

  if (collations.length) {
    const ids = collations.map((x) => x.id).filter(Boolean);
    if (ids.length) {
      const ph = ids.map(() => '?').join(',');
      const wRows = await queryExternalDbByPath(
        dbInfo.path,
        `SELECT collation_id, witness_code, reading_text, note_en
         FROM bibcrit_witnesses
         WHERE collation_id IN (${ph})
         ORDER BY id ASC`,
        ids
      );
      const byCol = new Map();
      for (const wr of wRows) {
        const cid = Number(wr.collation_id) || 0;
        const up = String(wr.witness_code || '').trim().toUpperCase();
        const txt = String(wr.reading_text || '').trim();
        const note = String(wr.note_en || '').trim();
        if (!cid || !up) continue;
        if (!byCol.has(cid)) byCol.set(cid, []);
        byCol.get(cid).push({
          code: up,
          labelPt: translateWitnessCodePt(up),
          readingText: txt,
          noteEn: note
        });
      }
      for (const cItem of collations) {
        if (!cItem.witnesses.length && byCol.has(cItem.id)) {
          cItem.witnesses = byCol.get(cItem.id);
        }
      }
    }
  }

  const refWitnessRows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT DISTINCT witness_code, reading_text, note_en
     FROM bibcrit_witnesses
     ORDER BY id ASC
     LIMIT 16`,
    []
  ).catch(() => []);

  const referenceWitnesses = refWitnessRows.map((wr) => {
    const up = String(wr.witness_code || '').trim().toUpperCase();
    return {
      code: up,
      labelPt: translateWitnessCodePt(up),
      readingText: String(wr.reading_text || '').trim(),
      noteEn: String(wr.note_en || '').trim()
    };
  });

  const bundle = {
    available: true,
    hasVerse: matchScope === 'verse' && collations.length > 0,
    matchScope,
    projectId: 'bibcrit',
    displayName: dbInfo.displayName || 'BibCrit (Colação Crítica)',
    author: dbInfo.author || 'Jossifresben (BibCrit)',
    license: dbInfo.license || 'Apache 2.0',
    repoUrl: dbInfo.repoUrl || 'https://github.com/Jossifresben/BibCrit',
    edition: dbInfo.edition || 'BibCrit Textual Collation',
    book: b,
    bookNamePt: b >= 1 && b <= 66 ? getBookName(b) : `Livro ${b}`,
    chapter: c,
    verse: v,
    refPt: formatReference(b, c, v),
    collations,
    referenceWitnesses
  };

  lruSet(bibcritVerseCache, cacheKey, bundle, MAX_BIBCRIT_VERSE_CACHE);
  return bundle;
}

/**
 * Monta bloco estruturado de *grounding* exclusivo do BibCrit para a IA Gemini.
 */
export async function buildBibCritAiGroundingText(book, chapter, verse) {
  const bundle = await getBibCritVerseBundle(book, chapter, verse);
  if (!bundle || !bundle.available || !bundle.collations.length) return '';

  const lines = [
    `[DADOS ACADÊMICOS VERIFICADOS — BIBCRIT (${bundle.edition}) | ${bundle.refPt}]`,
    `Fonte / Autoria: ${bundle.author} (${bundle.license})`
  ];

  for (const item of bundle.collations.slice(0, 8)) {
    const body = item.summarySecondary
      ? `${item.summaryDisplay} [Original: ${item.summarySecondary}]`
      : (item.summaryDisplay || item.summaryOrig);
    const witStr = item.witnesses.length
      ? ` | Testemunhas: ${item.witnesses.map((w) => `${w.code}="${w.readingText}"`).join('; ')}`
      : '';
    lines.push(`- [${item.categoryPt}] ${item.title} (${item.refPt}): ${body}${witStr}`);
  }

  return lines.join('\n');
}

// FIM bibcrit-service.js

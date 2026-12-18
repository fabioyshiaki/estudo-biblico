/**
 * Serviço SQLite off-line exclusivo para a base `hebrew_lexicon.db`
 * Fonte única: Open Scriptures HebrewLexicon (Brown-Driver-Briggs, Strong & LexicalIndex).
 *
 * Isolamento por autor:
 * - Consulta exclusivamente `EstudoBiblico/Bancos/OpenScriptures/hebrew_lexicon.db` via
 *   `queryExternalDbByPath`, sem misturar dados com Clear-Bible, CenterBLC, STEPBible,
 *   ETCBC (Peshitta/BHSA), BibCrit ou OpenText.
 * - Registra-se automaticamente no motor unificado de etiquetas (`original-sources-badges.js`)
 *   para exibir a etiqueta `BDB Raízes` nos versículos do Antigo Testamento citados no BDB.
 * - Reaproveita o cache permanente `longtext` e os modos (`PT-BR | Ambos | Original`)
 *   de `macula-pt-cache.js` para traduções sob demanda de verbetes BDB/Strong.
 */

import { getBookName, formatReference } from '../core/canon.js';
import {
  initMaculaPtCache,
  getAllMaculaPtDisplayModes,
  getCachedMaculaPt
} from './macula-pt-cache.js';
import { ensureFontesOriginaisPtLoaded } from './fontes-originais-pt-service.js';
import {
  getInstalledExternalDb,
  queryExternalDbByPath
} from './external-dbs-service.js';
import { registerExternalSourceSummaryProvider } from './original-sources-badges.js';

// Definição curta BDB/Strong em pt-BR pelo dicionário do módulo
// FontesOriginais_PT_ARC.ebapp (sem IA); parte sem tradução fica no original.
function translateShortDefPt(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  return text.split(';').map((part) => {
    const p = part.trim();
    return getCachedMaculaPt('gloss', p) || p;
  }).join('; ');
}

const MAX_LEX_VERSE_CACHE = 120;
const MAX_LEX_CHAPTER_CACHE = 40;
const MAX_LEX_DETAIL_CACHE = 160;

const lexVerseCache = new Map();
const lexChapterCache = new Map();
const lexDetailCache = new Map();

const RE_HEBREW_DIACRITICS = /[\u0591-\u05C7]/g;

const BDB_POS_PT = Object.freeze({
  v: 'Verbo',
  verb: 'Verbo',
  n: 'Substantivo',
  'n.m.': 'Substantivo Masculino',
  'n.f.': 'Substantivo Feminino',
  'n.pr.': 'Nome Próprio',
  'n.pr.m.': 'Nome Próprio Masculino',
  'n.pr.f.': 'Nome Próprio Feminino',
  'n.pr.loc.': 'Nome Próprio de Lugar',
  'n.pr.gent.': 'Gentílico',
  adj: 'Adjetivo',
  'adj.': 'Adjetivo',
  adv: 'Advérbio',
  'adv.': 'Advérbio',
  prep: 'Preposição',
  'prep.': 'Preposição',
  conj: 'Conjunção',
  'conj.': 'Conjunção',
  pron: 'Pronome',
  'pron.': 'Pronome',
  interj: 'Interjeição',
  'interj.': 'Interjeição',
  part: 'Partícula',
  'part.': 'Partícula'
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

export function clearHebrewLexiconCache() {
  lexVerseCache.clear();
  lexChapterCache.clear();
  lexDetailCache.clear();
}

export function stripHebrewDiacriticsJs(text) {
  return String(text || '')
    .replace(RE_HEBREW_DIACRITICS, '')
    .replace(/\u05BE/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeHebrewStrongCode(raw) {
  const m = /^[Hh]?0*(\d{1,4})[a-zA-Z]?$/.exec(String(raw || '').trim());
  if (!m) return { short: '', padded: '' };
  const num = Number(m[1]);
  if (!num || num > 9999) return { short: '', padded: '' };
  return {
    short: `H${num}`,
    padded: `H${String(num).padStart(4, '0')}`
  };
}

export function buildHebrewLexiconCacheKey(bdbId = '', strongId = '') {
  const bid = String(bdbId || '').trim().toLowerCase();
  const sid = String(strongId || '').trim().toUpperCase();
  if (bid) return `os_bdb:${bid}`;
  if (sid) return `os_strong:${sid}`;
  return '';
}

function translatePosPt(rawPos) {
  const clean = String(rawPos || '').trim();
  if (!clean) return '';
  const low = clean.toLowerCase();
  return BDB_POS_PT[low] || clean;
}

function formatLangLabelPt(rawLang) {
  const low = String(rawLang || '').trim().toLowerCase();
  if (low.includes('arc') || low.includes('aram')) return 'Aramaico';
  return 'Hebraico';
}

function splitCodes(raw) {
  return String(raw || '')
    .split(/[\s,;|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function enrichBdbRow(row) {
  if (!row) return null;
  const bdbId = String(row.bdb_id || '').trim();
  const strongList = splitCodes(row.strong_ids);
  const firstStrong = strongList[0] || '';
  return {
    bdbId,
    entryType: String(row.entry_type || '').trim(),
    isRoot: String(row.bdb_id || '').trim() === String(row.root_bdb_id || '').trim()
      || String(row.entry_type || '').trim().toLowerCase() === 'root',
    familyKey: String(row.family_key || '').trim(),
    lang: String(row.lang || 'heb').trim(),
    langPt: formatLangLabelPt(row.lang),
    lemmaHeb: String(row.lemma_heb || '').trim() || '—',
    lemmaPlain: String(row.lemma_plain || '').trim(),
    pos: String(row.pos || '').trim(),
    posPt: translatePosPt(row.pos),
    rootBdbId: String(row.root_bdb_id || '').trim(),
    rootHeb: String(row.root_heb || '').trim(),
    strongIds: strongList,
    primaryStrong: firstStrong,
    twot: String(row.twot || '').trim(),
    shortDef: translateShortDefPt(row.short_def),
    fullText: String(row.full_text || '').trim(),
    refsCount: Number(row.refs_count) || 0
  };
}

function enrichStrongRow(row) {
  if (!row) return null;
  return {
    strongId: String(row.strong_id || '').trim(),
    strongPad: String(row.strong_pad || '').trim(),
    lang: String(row.lang || 'heb').trim(),
    langPt: formatLangLabelPt(row.lang),
    lemmaHeb: String(row.lemma_heb || '').trim() || '—',
    lemmaPlain: String(row.lemma_plain || '').trim(),
    xlit: String(row.xlit || '').trim(),
    pron: String(row.pron || '').trim(),
    pos: String(row.pos || '').trim(),
    posPt: translatePosPt(row.pos),
    sourceNote: String(row.source_note || '').trim(),
    meaning: String(row.meaning || '').trim(),
    usage: String(row.usage || '').trim(),
    bdbId: String(row.bdb_id || '').trim(),
    rootStrongs: splitCodes(row.root_strongs)
  };
}

/**
 * Resumo leve por capítulo do `hebrew_lexicon.db` para a etiqueta unificada `BDB Raízes`.
 */
export async function getHebrewLexiconChapterSummary(book, chapter) {
  const b = Number(book) || 0;
  const c = Math.max(1, Number(chapter) || 1);
  if (b < 1 || b > 39) return { available: false, byVerse: {} };

  const dbInfo = await getInstalledExternalDb('openscriptures_hebrew_lexicon');
  if (!dbInfo || !dbInfo.path) return { available: false, byVerse: {} };

  const cacheKey = `${dbInfo.lastModified}:${b}:${c}`;
  if (lexChapterCache.has(cacheKey)) {
    return lexChapterCache.get(cacheKey);
  }

  const rows = await queryExternalDbByPath(
    dbInfo.path,
    `SELECT verse, entries_count
     FROM bdb_verses
     WHERE book = ? AND chapter = ?
     ORDER BY verse ASC`,
    [b, c]
  );

  const byVerse = {};
  for (const r of rows) {
    const vn = Number(r.verse) || 0;
    const cnt = Number(r.entries_count) || 0;
    if (vn > 0 && cnt > 0) {
      byVerse[vn] = { entriesCount: cnt };
    }
  }

  const summary = {
    available: true,
    projectId: 'openscriptures_hebrew_lexicon',
    book: b,
    chapter: c,
    byVerse,
    getResourcesForVerse(verseNum) {
      const slot = byVerse[Number(verseNum) || 0];
      if (!slot) return [];
      return [
        {
          id: 'bdb_verse_entries',
          label: `Verbetes BDB citados (${slot.entriesCount})`,
          sub: 'Raízes e derivados do Brown-Driver-Briggs que citam este versículo',
          accentColor: '#7c3aed',
          sourceId: 'openscriptures_hebrew_lexicon',
          tab: 'interlinear',
          subTab: 'verse',
          focusSection: ''
        },
        {
          id: 'bdb_search_lexicon',
          label: 'Pesquisar BDB, Raízes & Strong',
          sub: '11.845 verbetes BDB • 8.674 Strong • 2.599 famílias de raízes',
          accentColor: '#7c3aed',
          sourceId: 'openscriptures_hebrew_lexicon',
          tab: 'interlinear',
          subTab: 'search',
          focusSection: ''
        }
      ];
    }
  };

  lruSet(lexChapterCache, cacheKey, summary, MAX_LEX_CHAPTER_CACHE);
  return summary;
}

// Registra automaticamente o provedor de resumo na barra unificada de etiquetas por fonte
registerExternalSourceSummaryProvider('openscriptures_hebrew_lexicon', (book, chapter) =>
  getHebrewLexiconChapterSummary(book, chapter)
);

/**
 * Carrega os verbetes BDB que citam o versículo informado no Antigo Testamento.
 */
export async function getHebrewLexiconVerseBundle(book, chapter, verse) {
  const b = Number(book) || 1;
  const c = Math.max(1, Number(chapter) || 1);
  const v = Math.max(1, Number(verse) || 1);

  await initMaculaPtCache(); await ensureFontesOriginaisPtLoaded();
  const dbInfo = await getInstalledExternalDb('openscriptures_hebrew_lexicon');

  if (!dbInfo || !dbInfo.path) {
    return {
      available: false,
      projectId: 'openscriptures_hebrew_lexicon',
      book: b,
      chapter: c,
      verse: v,
      refPt: formatReference(b, c, v),
      verseEntries: []
    };
  }

  const cacheKey = `${dbInfo.lastModified}:${b}:${c}:${v}`;
  if (lexVerseCache.has(cacheKey)) {
    return lexVerseCache.get(cacheKey);
  }

  const rows = b >= 1 && b <= 39
    ? await queryExternalDbByPath(
        dbInfo.path,
        `SELECT b.*
         FROM bdb_verse_refs r
         JOIN bdb_entries b ON b.bdb_id = r.bdb_id
         WHERE r.book = ? AND r.chapter = ? AND r.verse = ?
         ORDER BY b.bdb_id ASC`,
        [b, c, v]
      )
    : [];

  const verseEntries = rows.map(enrichBdbRow).filter(Boolean);

  const bundle = {
    available: true,
    bookCovered: b >= 1 && b <= 39,
    hasVerseRefs: verseEntries.length > 0,
    projectId: 'openscriptures_hebrew_lexicon',
    displayName: dbInfo.displayName || 'BDB Raízes (AT)',
    author: dbInfo.author || 'Open Scriptures (Brown-Driver-Briggs & Strong)',
    license: dbInfo.license || 'CC BY 4.0 / Domínio Público (BDB)',
    repoUrl: dbInfo.repoUrl || 'https://github.com/openscriptures/HebrewLexicon',
    edition: dbInfo.edition || 'OpenScriptures HebrewLexicon (BDB + Strong + LexicalIndex)',
    book: b,
    bookNamePt: b >= 1 && b <= 39 ? getBookName(b) : `Livro ${b}`,
    chapter: c,
    verse: v,
    refPt: formatReference(b, c, v),
    isRtl: true,
    verseEntries
  };

  lruSet(lexVerseCache, cacheKey, bundle, MAX_LEX_VERSE_CACHE);
  return bundle;
}

/**
 * Carrega o detalhe completo de um verbete BDB e/ou Strong, incluindo:
 * - Verbete BDB completo + família inteira de raízes/derivados (`familyEntries`)
 * - Verbete Strong correspondente (`strongEntry`)
 * - Referências do AT citadas no BDB (`citedVerses`)
 * - Tradução PT-BR sob demanda em cache (`longtext`) respeitando `PT-BR | Ambos | Original`
 */
export async function getHebrewLexiconEntryDetail({ bdbId = '', strongId = '' } = {}) {
  await initMaculaPtCache(); await ensureFontesOriginaisPtLoaded();
  const modes = getAllMaculaPtDisplayModes();
  const dbInfo = await getInstalledExternalDb('openscriptures_hebrew_lexicon');
  if (!dbInfo || !dbInfo.path) return null;

  let targetBdbId = String(bdbId || '').trim();
  const normS = normalizeHebrewStrongCode(strongId);
  let targetStrongId = normS.short;

  const cacheKey = `${modes.note}:${dbInfo.lastModified}:${targetBdbId}:${targetStrongId}`;
  if (lexDetailCache.has(cacheKey)) {
    return lexDetailCache.get(cacheKey);
  }

  let strongRow = null;
  let bdbRow = null;

  if (targetStrongId) {
    const sRows = await queryExternalDbByPath(
      dbInfo.path,
      'SELECT * FROM strong_entries WHERE strong_id = ? LIMIT 1',
      [targetStrongId]
    );
    strongRow = sRows[0] || null;
    if (!targetBdbId && strongRow && strongRow.bdb_id) {
      targetBdbId = String(strongRow.bdb_id).trim();
    }
    if (!targetBdbId) {
      const idxRows = await queryExternalDbByPath(
        dbInfo.path,
        `SELECT bdb_id FROM lexical_index WHERE strong_id = ? AND bdb_id != '' LIMIT 1`,
        [targetStrongId]
      );
      if (idxRows[0] && idxRows[0].bdb_id) {
        targetBdbId = String(idxRows[0].bdb_id).trim();
      }
    }
  }

  if (targetBdbId) {
    const bRows = await queryExternalDbByPath(
      dbInfo.path,
      'SELECT * FROM bdb_entries WHERE bdb_id = ? LIMIT 1',
      [targetBdbId]
    );
    bdbRow = bRows[0] || null;
  }

  if (!strongRow && bdbRow) {
    const firstS = splitCodes(bdbRow.strong_ids)[0] || '';
    if (firstS) {
      targetStrongId = firstS;
      const sRows = await queryExternalDbByPath(
        dbInfo.path,
        'SELECT * FROM strong_entries WHERE strong_id = ? LIMIT 1',
        [firstS]
      );
      strongRow = sRows[0] || null;
    }
  }

  if (!bdbRow && !strongRow) return null;

  const bdbEntry = enrichBdbRow(bdbRow);
  const strongEntry = enrichStrongRow(strongRow);

  const [familyRows, refRows, linkedStrongsRows] = await Promise.all([
    bdbEntry && bdbEntry.familyKey
      ? queryExternalDbByPath(
          dbInfo.path,
          `SELECT bdb_id, entry_type, family_key, lang, lemma_heb, lemma_plain, pos,
                  root_bdb_id, root_heb, strong_ids, twot, short_def, refs_count
           FROM bdb_entries
           WHERE family_key = ?
           ORDER BY bdb_id ASC
           LIMIT 80`,
          [bdbEntry.familyKey]
        )
      : Promise.resolve([]),
    bdbEntry && bdbEntry.bdbId
      ? queryExternalDbByPath(
          dbInfo.path,
          `SELECT book, chapter, verse
           FROM bdb_verse_refs
           WHERE bdb_id = ?
           ORDER BY book ASC, chapter ASC, verse ASC
           LIMIT 120`,
          [bdbEntry.bdbId]
        )
      : Promise.resolve([]),
    bdbEntry && bdbEntry.strongIds.length > 1
      ? queryExternalDbByPath(
          dbInfo.path,
          `SELECT strong_id, lemma_heb, xlit, meaning
           FROM strong_entries
           WHERE strong_id IN (${bdbEntry.strongIds.slice(0, 8).map(() => '?').join(',')})`,
          bdbEntry.strongIds.slice(0, 8)
        )
      : Promise.resolve([])
  ]);

  const familyEntries = familyRows.map(enrichBdbRow).filter(Boolean);
  const citedVerses = refRows.map((r) => {
    const rb = Number(r.book) || 1;
    const rc = Number(r.chapter) || 1;
    const rv = Number(r.verse) || 1;
    return {
      book: rb,
      chapter: rc,
      verse: rv,
      refPt: formatReference(rb, rc, rv)
    };
  });

  const trCacheKey = buildHebrewLexiconCacheKey(
    bdbEntry ? bdbEntry.bdbId : '',
    strongEntry ? strongEntry.strongId : targetStrongId
  );
  const cachedPt = trCacheKey ? (getCachedMaculaPt('longtext', trCacheKey) || '') : '';

  const detail = {
    cacheKey: trCacheKey,
    bdbEntry,
    strongEntry,
    linkedStrongs: linkedStrongsRows.map((r) => ({
      strongId: String(r.strong_id || '').trim(),
      lemmaHeb: String(r.lemma_heb || '').trim(),
      xlit: String(r.xlit || '').trim(),
      meaning: String(r.meaning || '').trim()
    })),
    familyEntries,
    citedVerses,
    translatedPt: cachedPt,
    displayMode: modes.note || 'pt'
  };

  lruSet(lexDetailCache, cacheKey, detail, MAX_LEX_DETAIL_CACHE);
  return detail;
}

/**
 * Pesquisa off-line em `hebrew_lexicon.db` por:
 * - Código Strong (ex.: `H430`, `H0430`, `1254`)
 * - ID BDB (ex.: `a.dl.ad`, `b.cw`)
 * - Hebraico / Aramaico (com ou sem pontos vocálicos)
 * - Transliteração ou definição em inglês (ex.: `bara`, `elohim`, `create`, `shepherd`)
 */
export async function searchHebrewLexiconEntries(rawQuery, { limit = 50 } = {}) {
  const q = String(rawQuery || '').trim();
  if (!q) return [];

  const dbInfo = await getInstalledExternalDb('openscriptures_hebrew_lexicon');
  if (!dbInfo || !dbInfo.path) return [];

  const safeLimit = Math.max(1, Math.min(120, Number(limit) || 50));
  const results = [];
  const seenKeys = new Set();

  const pushItem = (item) => {
    const key = item.bdbId ? `b:${item.bdbId}` : `s:${item.strongId}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    results.push(item);
  };

  // 1. Busca exata por código Strong (ex.: H430, H0430 ou 430)
  const normS = normalizeHebrewStrongCode(q);
  if (normS.short) {
    const [sRows, bRows] = await Promise.all([
      queryExternalDbByPath(
        dbInfo.path,
        'SELECT * FROM strong_entries WHERE strong_id = ? LIMIT 1',
        [normS.short]
      ),
      queryExternalDbByPath(
        dbInfo.path,
        `SELECT * FROM bdb_entries
         WHERE strong_ids = ? OR strong_ids LIKE ? OR strong_ids LIKE ? OR strong_ids LIKE ?
         ORDER BY bdb_id ASC
         LIMIT 25`,
        [normS.short, `${normS.short} %`, `% ${normS.short}`, `% ${normS.short} %`]
      )
    ]);

    for (const br of bRows) {
      const b = enrichBdbRow(br);
      if (b) {
        pushItem({
          bdbId: b.bdbId,
          strongId: normS.short,
          lemmaHeb: b.lemmaHeb,
          rootHeb: b.rootHeb,
          posPt: b.posPt,
          langPt: b.langPt,
          shortDef: b.shortDef,
          isRoot: b.isRoot
        });
      }
    }
    if (sRows[0]) {
      const s = enrichStrongRow(sRows[0]);
      pushItem({
        bdbId: s.bdbId,
        strongId: s.strongId,
        lemmaHeb: s.lemmaHeb,
        rootHeb: '',
        posPt: s.posPt,
        langPt: s.langPt,
        shortDef: s.meaning || s.usage,
        isRoot: false
      });
    }
    if (results.length) return results.slice(0, safeLimit);
  }

  // 2. Busca por ID BDB (ex.: a.dl.ad ou b.cw)
  if (/^[a-z]\.[a-z]{2}(?:\.[a-z]{2})?$/i.test(q)) {
    const lowId = q.toLowerCase();
    const bRows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT * FROM bdb_entries
       WHERE bdb_id = ? OR family_key = ?
       ORDER BY bdb_id ASC
       LIMIT ?`,
      [lowId, lowId, safeLimit]
    );
    for (const br of bRows) {
      const b = enrichBdbRow(br);
      if (b) {
        pushItem({
          bdbId: b.bdbId,
          strongId: b.primaryStrong,
          lemmaHeb: b.lemmaHeb,
          rootHeb: b.rootHeb,
          posPt: b.posPt,
          langPt: b.langPt,
          shortDef: b.shortDef,
          isRoot: b.isRoot
        });
      }
    }
    if (results.length) return results.slice(0, safeLimit);
  }

  // 3. Busca por texto hebraico/aramaico (com ou sem vogais)
  const hasHebrewChars = /[\u0590-\u05FF]/.test(q);
  if (hasHebrewChars) {
    const plain = stripHebrewDiacriticsJs(q);
    const [bRows, sRows] = await Promise.all([
      queryExternalDbByPath(
        dbInfo.path,
        `SELECT * FROM bdb_entries
         WHERE lemma_plain = ? OR lemma_plain LIKE ?
         ORDER BY CASE WHEN lemma_plain = ? THEN 0 ELSE 1 END, bdb_id ASC
         LIMIT ?`,
        [plain, `%${plain}%`, plain, safeLimit]
      ),
      queryExternalDbByPath(
        dbInfo.path,
        `SELECT * FROM strong_entries
         WHERE lemma_plain = ? OR lemma_plain LIKE ?
         ORDER BY CASE WHEN lemma_plain = ? THEN 0 ELSE 1 END, strong_pad ASC
         LIMIT ?`,
        [plain, `%${plain}%`, plain, safeLimit]
      )
    ]);

    for (const br of bRows) {
      const b = enrichBdbRow(br);
      if (b) {
        pushItem({
          bdbId: b.bdbId,
          strongId: b.primaryStrong,
          lemmaHeb: b.lemmaHeb,
          rootHeb: b.rootHeb,
          posPt: b.posPt,
          langPt: b.langPt,
          shortDef: b.shortDef,
          isRoot: b.isRoot
        });
      }
    }
    for (const sr of sRows) {
      const s = enrichStrongRow(sr);
      pushItem({
        bdbId: s.bdbId,
        strongId: s.strongId,
        lemmaHeb: s.lemmaHeb,
        rootHeb: '',
        posPt: s.posPt,
        langPt: s.langPt,
        shortDef: s.meaning || s.usage,
        isRoot: false
      });
    }
    return results.slice(0, safeLimit);
  }

  // 4. Busca por transliteração ou definição em inglês (ex.: create, shepherd, elohim)
  const likePattern = `%${q}%`;
  const [bRows, sRows] = await Promise.all([
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT * FROM bdb_entries
       WHERE short_def LIKE ?
       ORDER BY CASE WHEN LOWER(short_def) LIKE LOWER(?) THEN 0 ELSE 1 END, refs_count DESC, bdb_id ASC
       LIMIT ?`,
      [likePattern, `${q}%`, Math.ceil(safeLimit * 0.7)]
    ),
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT * FROM strong_entries
       WHERE xlit LIKE ? OR meaning LIKE ? OR usage LIKE ?
       ORDER BY CASE WHEN LOWER(xlit) LIKE LOWER(?) THEN 0 ELSE 1 END, strong_pad ASC
       LIMIT ?`,
      [likePattern, likePattern, likePattern, `${q}%`, Math.ceil(safeLimit * 0.7)]
    )
  ]);

  for (const br of bRows) {
    const b = enrichBdbRow(br);
    if (b) {
      pushItem({
        bdbId: b.bdbId,
        strongId: b.primaryStrong,
        lemmaHeb: b.lemmaHeb,
        rootHeb: b.rootHeb,
        posPt: b.posPt,
        langPt: b.langPt,
        shortDef: b.shortDef,
        isRoot: b.isRoot
      });
    }
  }
  for (const sr of sRows) {
    const s = enrichStrongRow(sr);
    pushItem({
      bdbId: s.bdbId,
      strongId: s.strongId,
      lemmaHeb: s.lemmaHeb,
      rootHeb: '',
      posPt: s.posPt,
      langPt: s.langPt,
      shortDef: s.meaning || s.usage,
      isRoot: false
    });
  }

  return results.slice(0, safeLimit);
}

/**
 * Monta bloco estruturado de *grounding* exclusivo do Open Scriptures (BDB Raízes + Strong)
 * para envio à IA Gemini sem misturar com outras fontes.
 */
export async function buildHebrewLexiconAiGroundingText({
  book = 1,
  chapter = 1,
  verse = 1,
  selectedDetail = null,
  verseEntries = []
} = {}) {
  const refPt = formatReference(book, chapter, verse);
  const lines = [
    `[DADOS LEXICAIS VERIFICADOS — OPEN SCRIPTURES (BDB RAÍZES + STRONG AT) | ${refPt}]`,
    'Fonte / Autoria: Open Scriptures HebrewLexicon (Brown-Driver-Briggs & Strong — CC BY 4.0 / Domínio Público)'
  ];

  if (selectedDetail && (selectedDetail.bdbEntry || selectedDetail.strongEntry)) {
    const b = selectedDetail.bdbEntry;
    const s = selectedDetail.strongEntry;

    if (b) {
      lines.push(
        `Verbete BDB selecionado: ${b.lemmaHeb} [${b.bdbId}] (${b.langPt}${b.posPt ? ` • ${b.posPt}` : ''})`
      );
      if (b.rootHeb || b.rootBdbId) {
        lines.push(`Raiz da família BDB: ${b.rootHeb || '—'} (${b.rootBdbId || b.familyKey})`);
      }
      if (b.strongIds.length) {
        lines.push(`Códigos Strong vinculados: ${b.strongIds.join(', ')}${b.twot ? ` • TWOT ${b.twot}` : ''}`);
      }
      if (b.shortDef) {
        lines.push(`Resumo BDB: ${b.shortDef}`);
      }
      if (b.fullText) {
        lines.push(`Texto completo BDB:\n${b.fullText.slice(0, 1800)}`);
      }
    }

    if (s) {
      lines.push(
        `Verbete Strong ${s.strongId}: ${s.lemmaHeb}${s.xlit ? ` (${s.xlit})` : ''}${s.pron ? ` [${s.pron}]` : ''}`
      );
      if (s.sourceNote) lines.push(`Origem (Strong): ${s.sourceNote}`);
      if (s.meaning) lines.push(`Definição (Strong): ${s.meaning}`);
      if (s.usage) lines.push(`Uso (Strong): ${s.usage}`);
    }

    if (Array.isArray(selectedDetail.familyEntries) && selectedDetail.familyEntries.length > 1) {
      lines.push('Derivados na mesma família de raiz BDB:');
      for (const fam of selectedDetail.familyEntries.slice(0, 20)) {
        lines.push(
          `- ${fam.lemmaHeb} [${fam.bdbId}]${fam.primaryStrong ? ` (${fam.primaryStrong})` : ''}${fam.isRoot ? ' [RAIZ]' : ''}: ${fam.shortDef || '—'}`
        );
      }
    }

    return lines.join('\n');
  }

  if (Array.isArray(verseEntries) && verseEntries.length) {
    lines.push(`Verbetes BDB que citam diretamente ${refPt}:`);
    for (const ent of verseEntries.slice(0, 15)) {
      lines.push(
        `- ${ent.lemmaHeb} [${ent.bdbId}] (raiz: ${ent.rootHeb || '—'}${ent.primaryStrong ? ` • ${ent.primaryStrong}` : ''}): ${ent.shortDef || '—'}`
      );
    }
    return lines.join('\n');
  }

  return '';
}

// FIM hebrew-lexicon-service.js

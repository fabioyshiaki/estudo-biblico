import { RE_STRIP_GREEK_PUNCT, tokenizeGreekForDiff, areSameWordMultiset, isMinorSpellingVariantPair, computeGreekEditionDiffSegments } from './macula-edition-diff.js';
import { MAX_VERSE_CACHE, MAX_CHAPTER_CACHE, STATUS_CACHE_TTL_MS, RE_MACULA_REF_ID, RE_ZERO_SENTINEL_ID, cachedStatus, cachedStatusAt, cachedMeta, verseCache, chapterCache, lruSet, safeJsonParse, sanitizeBook, sanitizePosInt, resolveDefaultEdition, isUnspecifiedSentinelRef, canonicalRefKey, parseMaculaIdCoords, expandIdLookupCandidates, clearMaculaCache, getMaculaStatus, isMaculaReady, runQuery, getMaculaMetadata } from './macula-db-client.js';
import { enrichToken, enrichConditional, enrichNonConditional, resolveVerseReferencesMap, describeResolvedRef, buildColoredParticipantsAndFrames } from './macula-enrichment.js';
import { searchMaculaOccurrences, getGreekSynonymsForLemma, getSemanticDomainProfile, getGrammarProfile, getNtConditionalsInScope, getEditionDiffsInScope, groupEnrichedTokensByLemma, getSemanticDomainItemsInScope, getGrammarItemsInScope } from './macula-analytics.js';
export { searchMaculaOccurrences, getGreekSynonymsForLemma, getSemanticDomainProfile, getGrammarProfile, getNtConditionalsInScope, getEditionDiffsInScope, getSemanticDomainItemsInScope, getGrammarItemsInScope };
export { clearMaculaCache, getMaculaStatus, isMaculaReady, getMaculaMetadata };
export { computeGreekEditionDiffSegments };
/**
 * Motor de consultas SQLite off-line para o banco unificado `macula_bible.db`
 * (Base do Texto Original: WLC + SBLGNT + Nestle 1904 + Condicionais NT + Falantes/Citações).
 *
 * Responsabilidades:
 * - Gerenciar status, metadados e cache LRU de consultas somente leitura via `nativeBridge`.
 * - Integrar automaticamente o cache permanente PT-BR (`macula-pt-cache.js`) e os modos
 *   independentes de exibição (`pt` | `both` | `orig`) para Falantes, Glosas e Notas Condicionais.
 * - Calcular diff palavra por palavra (LCS) entre `SBLGNT` e `Nestle 1904` (`diffAnalysis`)
 *   para apresentação visual destacada no padrão de cartões de Crítica Textual.
 * - Fornecer mapa leve de recursos disponíveis por versículo (`getMaculaChapterMarkers`) para
 *   a etiqueta unificada `Clear-Bible` no Leitor Bíblico e na Mesa Exegética.
 * - Entregar agregações para o Estúdio Visual e bloco estruturado de *grounding* para a IA Gemini.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { getBookName, formatReference } from '../core/canon.js';
import {
  initMaculaPtCache,
  getAllMaculaPtDisplayModes
} from './macula-pt-cache.js';
import {
  formatTokenMorphPt,
  formatSenseLabelPt,
  formatGlossByDisplayMode,
  formatConditionalNoteByDisplayMode,
  getParticipantColor,
  cleanClauseJsonText,
  inferConditionalClassFromGreek,
  parseRawSpeakerPayload,
  translatePosPt,
  translateBinyanPt,
  translateTensePt,
  translateVoicePt,
  translateMoodPt,
  translateCaseOrStatePt,
  translateSyntaxRolePt,
  translateAdjunctPt,
  translateSemanticDomainPt,
  translateLouwNidaDomainPt,
  translateSdbhDomainPt,
  translateDiffKindPt,
  translateConditionalTimePt,
  translateConditionalIllocutionPt,
  parseSemanticFramePt,
  getConditionalMetaPt,
  getSpeakerKindMetaPt
} from './macula-pt-labels.js';

// =============================================================================
// 0. MOTOR DE DIFF PALAVRA POR PALAVRA (CRÍTICA TEXTUAL SBLGNT × NESTLE 1904)
// =============================================================================

/**
 * Compara `SBLGNT` e `Nestle 1904` palavra por palavra via LCS e devolve:
 * - `variants`: cartões estruturados (no mesmo padrão visual do STEPBible) com selo e resumo em PT-BR;
 * - `sblgntParts` e `n1904Parts`: segmentos prontos para destaque inline nos dois blocos de texto.
 */
/**
 * Limpa todo o cache em memória do serviço.
 */
/**
 * Retorna o status atual do banco `macula_bible.db` no dispositivo.
 */
/**
 * Lê a tabela `macula_meta` (versão do esquema, data de compilação, contagens e atribuição).
 */
// =============================================================================
// ENRIQUECIMENTO DE REGISTROS + MODOS DE EXIBIÇÃO (PT-BR | AMBOS | ORIGINAL)
// =============================================================================

function enrichSpeakerQuotation(row) {
  const clean = parseRawSpeakerPayload(
    row.speaker_label,
    row.speaker_id,
    row.delivery_type,
    row.speaker_kind
  );
  const kindMeta = getSpeakerKindMetaPt(clean.speakerKind);

  return {
    id: Number(row.id) || 0,
    testament: String(row.testament || ''),
    book: Number(row.book) || 0,
    chapterStart: Number(row.chapter_start) || 0,
    verseStart: Number(row.verse_start) || 0,
    chapterEnd: Number(row.chapter_end) || 0,
    verseEnd: Number(row.verse_end) || 0,
    startTokenId: String(row.start_token_id || ''),
    endTokenId: String(row.end_token_id || ''),
    speakerId: clean.speakerId,
    speakerLabel: clean.speakerLabel,
    speakerLabelPurePt: clean.speakerLabelPurePt,
    speakerLabelPrimary: clean.speakerLabelPrimary,
    speakerLabelSecondary: clean.speakerLabelSecondary,
    speakerLabelPt: clean.speakerLabelPt,
    speakerDisplayMode: clean.speakerDisplayMode,
    speakerKind: kindMeta.id,
    speakerKindLabelPt: kindMeta.label,
    speakerKindShortPt: kindMeta.shortLabel,
    speakerColor: kindMeta.color,
    nestingLevel: Math.max(1, Number(row.nesting_level) || 1),
    deliveryType: clean.deliveryType,
    refLabel: String(row.ref_label || '')
  };
}

function normalizeSpeakerQuotationsList(list) {
  if (!Array.isArray(list) || !list.length) return [];

  const deduped = [];
  const seen = new Set();
  for (const s of list) {
    const canonicalSpeaker = String(s.speakerLabel || s.speakerLabelPurePt || s.speakerLabelPt || '').toLowerCase();
    const key = [
      s.book, s.chapterStart, s.verseStart, s.chapterEnd, s.verseEnd,
      canonicalSpeaker, s.deliveryType.toLowerCase()
    ].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push({ ...s });
  }

  for (let i = 0; i < deduped.length; i++) {
    const cur = deduped[i];
    const curStart = cur.chapterStart * 1000 + cur.verseStart;
    const curEnd = cur.chapterEnd * 1000 + cur.verseEnd;
    let strictContainers = 0;

    for (let j = 0; j < deduped.length; j++) {
      if (i === j) continue;
      const other = deduped[j];
      const oStart = other.chapterStart * 1000 + other.verseStart;
      const oEnd = other.chapterEnd * 1000 + other.verseEnd;
      const strictlyLarger = oStart <= curStart && oEnd >= curEnd && (oStart < curStart || oEnd > curEnd);
      if (strictlyLarger) strictContainers++;
    }

    if (strictContainers === 0 && cur.nestingLevel > 1) {
      const sameSpanPeer = deduped.some((other, j) =>
        j !== i &&
        other.chapterStart === cur.chapterStart &&
        other.verseStart === cur.verseStart &&
        other.chapterEnd === cur.chapterEnd &&
        other.verseEnd === cur.verseEnd
      );
      if (sameSpanPeer) {
        cur.nestingLevel = 1;
      }
    } else if (strictContainers > 0) {
      cur.nestingLevel = Math.min(4, strictContainers + 1);
    }
  }

  return deduped.sort((a, b) => (a.nestingLevel - b.nestingLevel) || (a.id - b.id));
}

// =============================================================================
// 1. CONSULTA COMPLETA POR VERSÍCULO (EXEGESE, LEITOR E IA GEMINI)
// =============================================================================

export async function getMaculaVerseBundle(book, chapter, verse, { edition = '' } = {}) {
  const b = sanitizeBook(book);
  const c = sanitizePosInt(chapter, 1);
  const v = sanitizePosInt(verse, 1);
  if (!b) return { available: false, book: 0, chapter: 0, verse: 0, tokens: [] };

  await initMaculaPtCache();
  const displayModes = getAllMaculaPtDisplayModes();
  const st = await getMaculaStatus();
  if (!st || !st.available) {
    return {
      available: false,
      book: b,
      chapter: c,
      verse: v,
      refPt: formatReference(b, c, v),
      displayModes,
      tokens: [],
      syntaxTree: null,
      conditionals: [],
      nonConditionals: [],
      speakers: [],
      editionDiff: null,
      participants: [],
      frameRelations: []
    };
  }

  let targetEdition = resolveDefaultEdition(b, edition);
  const cacheKey = `${displayModes.speaker}:${displayModes.gloss}:${displayModes.note}:${targetEdition}:${b}:${c}:${v}`;
  if (verseCache.has(cacheKey)) {
    return verseCache.get(cacheKey);
  }

  let tokenRows = await runQuery(
    `SELECT * FROM tokens
     WHERE edition = ? AND book = ? AND chapter = ? AND verse = ?
     ORDER BY pos_idx ASC`,
    [targetEdition, b, c, v]
  );

  if (!tokenRows.length && b >= 40 && targetEdition === 'SBLGNT') {
    const altRows = await runQuery(
      `SELECT * FROM tokens
       WHERE edition = 'N1904' AND book = ? AND chapter = ? AND verse = ?
       ORDER BY pos_idx ASC`,
      [b, c, v]
    );
    if (altRows.length) {
      targetEdition = 'N1904';
      tokenRows = altRows;
    }
  }

  const isNT = b >= 40;
  const [treeRows, speakerRows, condRows, nonCondRows, diffRows] = await Promise.all([
    runQuery(
      `SELECT tree_json, clause_depth, clause_count FROM syntax_trees
       WHERE edition = ? AND book = ? AND chapter = ? AND verse = ?
       LIMIT 1`,
      [targetEdition, b, c, v]
    ),
    runQuery(
      `SELECT * FROM speaker_quotations
       WHERE book = ?
         AND (chapter_start < ? OR (chapter_start = ? AND verse_start <= ?))
         AND (chapter_end > ? OR (chapter_end = ? AND verse_end >= ?))
       ORDER BY nesting_level ASC, id ASC`,
      [b, c, c, v, c, c, v]
    ),
    isNT
      ? runQuery(
          `SELECT * FROM nt_conditionals
           WHERE book = ? AND chapter = ? AND verse_start <= ? AND verse_end >= ?
           ORDER BY verse_start ASC, id ASC`,
          [b, c, v, v]
        )
      : Promise.resolve([]),
    isNT
      ? runQuery(
          `SELECT * FROM nt_non_conditionals
           WHERE book = ? AND chapter = ? AND verse_start <= ? AND verse_end >= ?
           ORDER BY verse_start ASC, id ASC`,
          [b, c, v, v]
        )
      : Promise.resolve([]),
    isNT
      ? runQuery(
          `SELECT * FROM edition_diffs
           WHERE book = ? AND chapter = ? AND verse = ?
           LIMIT 1`,
          [b, c, v]
        )
      : Promise.resolve([])
  ]);

  const tokens = tokenRows.map(enrichToken);
  const refLookup = await resolveVerseReferencesMap(tokens, targetEdition);
  const { participants, frameRelations } = buildColoredParticipantsAndFrames(
    tokens,
    refLookup,
    { book: b, chapter: c, verse: v }
  );

  const treeRow = treeRows[0] || null;
  const syntaxTree = treeRow
    ? {
        edition: targetEdition,
        root: safeJsonParse(treeRow.tree_json, null),
        clauseDepth: Number(treeRow.clause_depth) || 1,
        clauseCount: Number(treeRow.clause_count) || 1
      }
    : null;

  const diffRow = diffRows[0] || null;
  const rawDiffKind = diffRow ? String(diffRow.diff_kind || 'wording') : '';
  const sblTxt = diffRow ? String(diffRow.sblgnt_text || '') : '';
  const n1904Txt = diffRow ? String(diffRow.n1904_text || '') : '';
  const editionDiff = diffRow
    ? {
        book: b,
        chapter: c,
        verse: v,
        sblgntText: sblTxt,
        n1904Text: n1904Txt,
        sblgntOnly: safeJsonParse(diffRow.sblgnt_only, []),
        n1904Only: safeJsonParse(diffRow.n1904_only, []),
        diffKind: rawDiffKind,
        diffKindPt: translateDiffKindPt(rawDiffKind),
        diffAnalysis: computeGreekEditionDiffSegments(sblTxt, n1904Txt)
      }
    : null;

  const speakers = normalizeSpeakerQuotationsList(speakerRows.map(enrichSpeakerQuotation));

  const bundle = {
    available: true,
    book: b,
    bookName: getBookName(b),
    chapter: c,
    verse: v,
    refPt: formatReference(b, c, v),
    testament: isNT ? 'NT' : 'OT',
    edition: targetEdition,
    isRtl: !isNT,
    displayModes,
    originalText: tokens.filter((t) => !t.isImplicit).map((t) => t.surface).join(' '),
    tokens,
    syntaxTree,
    conditionals: condRows.map(enrichConditional),
    nonConditionals: nonCondRows.map(enrichNonConditional),
    speakers,
    editionDiff,
    participants,
    frameRelations
  };

  lruSet(verseCache, cacheKey, bundle, MAX_VERSE_CACHE);
  return bundle;
}

/**
 * Tokens de um capítulo inteiro (N25 Realia do Capítulo, 19/12/2026):
 * mesma edição padrão do bundle de versículo, sem árvores/falantes.
 * Sem o banco, available=false (a tela declara a degradação).
 */
export async function getMaculaChapterTokens(book, chapter) {
  const b = sanitizeBook(book);
  const c = sanitizePosInt(chapter, 1);
  if (!b) return { available: false, book: 0, chapter: c, edition: '', tokens: [] };
  await initMaculaPtCache();
  const st = await getMaculaStatus();
  if (!st || !st.available) {
    return { available: false, book: b, chapter: c, edition: '', tokens: [] };
  }
  let edition = resolveDefaultEdition(b, '');
  let rows = await runQuery(
    `SELECT * FROM tokens
     WHERE edition = ? AND book = ? AND chapter = ?
     ORDER BY verse ASC, pos_idx ASC`,
    [edition, b, c]
  );
  if (!rows.length && b >= 40 && edition === 'SBLGNT') {
    const alt = await runQuery(
      `SELECT * FROM tokens
       WHERE edition = 'N1904' AND book = ? AND chapter = ?
       ORDER BY verse ASC, pos_idx ASC`,
      [b, c]
    );
    if (alt.length) { edition = 'N1904'; rows = alt; }
  }
  return { available: true, book: b, chapter: c, edition, tokens: rows.map(enrichToken) };
}

// =============================================================================
// 2. RESUMO POR CAPÍTULO (ETIQUETA CLEAR-BIBLE, VOZES DOS FALANTES E DISPONIBILIDADE)
// =============================================================================

const chapterInFlight = new Map();

export function getCachedMaculaChapterMarkers(book, chapter) {
  const b = sanitizeBook(book);
  const c = sanitizePosInt(chapter, 1);
  if (!b) return null;
  const displayModes = getAllMaculaPtDisplayModes();
  const cacheKey = `ch_markers_v2:${displayModes.speaker}:${displayModes.note}:${b}:${c}`;
  return chapterCache.has(cacheKey) ? chapterCache.get(cacheKey) : null;
}

export function prefetchMaculaChapterMarkers(book, chapter) {
  const b = sanitizeBook(book);
  const c = sanitizePosInt(chapter, 1);
  if (!b) return;
  if (getCachedMaculaChapterMarkers(b, c)) return;
  getMaculaChapterMarkers(b, c).catch(() => {});
}

export async function getMaculaChapterMarkers(book, chapter) {
  const b = sanitizeBook(book);
  const c = sanitizePosInt(chapter, 1);
  if (!b) return { available: false, byVerse: {} };

  await initMaculaPtCache();
  const displayModes = getAllMaculaPtDisplayModes();
  const cacheKey = `ch_markers_v2:${displayModes.speaker}:${displayModes.note}:${b}:${c}`;
  if (chapterCache.has(cacheKey)) {
    return chapterCache.get(cacheKey);
  }
  if (chapterInFlight.has(cacheKey)) {
    return chapterInFlight.get(cacheKey);
  }

  const work = (async () => {
    const st = await getMaculaStatus();
    if (!st || !st.available) return { available: false, byVerse: {} };

    const isNT = b >= 40;
    const defaultEd = isNT ? 'SBLGNT' : 'WLC';

  const [spkRows, condRows, diffRows, tokSummaryRows, treeVerseRows] = await Promise.all([
    runQuery(
      `SELECT * FROM speaker_quotations
       WHERE book = ? AND chapter_start <= ? AND chapter_end >= ?
       ORDER BY chapter_start ASC, verse_start ASC, nesting_level ASC`,
      [b, c, c]
    ),
    isNT
      ? runQuery(
          `SELECT * FROM nt_conditionals
           WHERE book = ? AND chapter = ?
           ORDER BY verse_start ASC, id ASC`,
          [b, c]
        )
      : Promise.resolve([]),
    isNT
      ? runQuery(
          `SELECT verse, diff_kind FROM edition_diffs
           WHERE book = ? AND chapter = ?
           ORDER BY verse ASC`,
          [b, c]
        )
      : Promise.resolve([]),
    runQuery(
      `SELECT verse,
              COUNT(*) AS tok_cnt,
              SUM(CASE
                WHEN (participant_ref IS NOT NULL AND participant_ref != '' AND participant_ref NOT IN ('n00000000000', 'o00000000000'))
                  OR (subj_ref IS NOT NULL AND subj_ref != '' AND subj_ref NOT IN ('n00000000000', 'o00000000000'))
                  OR (semantic_frame IS NOT NULL AND semantic_frame != '')
                THEN 1 ELSE 0
              END) AS part_cnt
       FROM tokens
       WHERE edition = ? AND book = ? AND chapter = ?
       GROUP BY verse`,
      [defaultEd, b, c]
    ),
    runQuery(
      `SELECT DISTINCT verse
       FROM syntax_trees
       WHERE edition = ? AND book = ? AND chapter = ?`,
      [defaultEd, b, c]
    )
  ]);

  const speakers = normalizeSpeakerQuotationsList(spkRows.map(enrichSpeakerQuotation));
  const conditionals = condRows.map(enrichConditional);
  const diffsByVerse = {};
  for (const d of diffRows) {
    diffsByVerse[Number(d.verse)] = translateDiffKindPt(d.diff_kind || 'wording');
  }

  const byVerse = {};
  const ensureSlot = (vNum) => {
    const vn = Number(vNum) || 0;
    if (!vn) return null;
    if (!byVerse[vn]) {
      byVerse[vn] = {
        speakers: [],
        conditionals: [],
        diffKind: '',
        tokenCount: 0,
        hasSyntaxTree: false,
        hasParticipants: false
      };
    }
    return byVerse[vn];
  };

  for (const r of tokSummaryRows) {
    const slot = ensureSlot(r.verse);
    if (!slot) continue;
    slot.tokenCount = Number(r.tok_cnt) || 0;
    slot.hasParticipants = (Number(r.part_cnt) || 0) > 0;
  }

  for (const r of treeVerseRows) {
    const slot = ensureSlot(r.verse);
    if (slot) slot.hasSyntaxTree = true;
  }

  for (const cond of conditionals) {
    for (let v = cond.verseStart; v <= Math.min(cond.verseEnd, cond.verseStart + 20); v++) {
      const slot = ensureSlot(v);
      if (slot) slot.conditionals.push(cond);
    }
  }

  for (const [vKey, kind] of Object.entries(diffsByVerse)) {
    const slot = ensureSlot(vKey);
    if (slot) slot.diffKind = kind;
  }

  const result = {
    available: true,
    book: b,
    chapter: c,
    testament: isNT ? 'NT' : 'OT',
    edition: defaultEd,
    speakers,
    conditionals,
    diffsByVerse,
    byVerse,
    getSpeakersForVerse(verseNum) {
      const vn = Number(verseNum) || 0;
      if (!vn) return [];
      const hits = speakers.filter((s) =>
        (s.chapterStart < c || (s.chapterStart === c && s.verseStart <= vn)) &&
        (s.chapterEnd > c || (s.chapterEnd === c && s.verseEnd >= vn))
      );
      return normalizeSpeakerQuotationsList(hits);
    }
  };

  lruSet(chapterCache, cacheKey, result, MAX_CHAPTER_CACHE);
  return result;
  })();

  chapterInFlight.set(cacheKey, work);
  try {
    return await work;
  } finally {
    if (chapterInFlight.get(cacheKey) === work) {
      chapterInFlight.delete(cacheKey);
    }
  }
}

export async function getChapterParticipants(book, chapter, { edition = '' } = {}) {
  const b = sanitizeBook(book);
  const c = sanitizePosInt(chapter, 1);
  if (!b) return [];
  await initMaculaPtCache();
  const ed = resolveDefaultEdition(b, edition);

  const rows = await runQuery(
    `SELECT id, verse, pos_idx, surface, gloss_en, pos, subj_ref, participant_ref
     FROM tokens
     WHERE edition = ? AND book = ? AND chapter = ?
       AND (
         (participant_ref IS NOT NULL AND participant_ref != '')
         OR (subj_ref IS NOT NULL AND subj_ref != '')
       )
     ORDER BY verse ASC, pos_idx ASC`,
    [ed, b, c]
  );

  const map = new Map();
  for (const r of rows) {
    const refs = [r.participant_ref, r.subj_ref]
      .filter(Boolean)
      .flatMap((s) => String(s).split(/[\s,;|]+/))
      .filter((s) => !isUnspecifiedSentinelRef(s))
      .map((s) => canonicalRefKey(s))
      .filter(Boolean);

    const gDisp = formatGlossByDisplayMode(r.gloss_en).combined;
    for (const refId of refs) {
      let item = map.get(refId);
      if (!item) {
        item = { refId, occurrences: 0, verses: new Set(), sampleGlosses: [] };
        map.set(refId, item);
      }
      item.occurrences++;
      item.verses.add(Number(r.verse) || 1);
      if (gDisp && item.sampleGlosses.length < 4 && !item.sampleGlosses.includes(gDisp)) {
        item.sampleGlosses.push(gDisp);
      }
    }
  }

  return Array.from(map.values())
    .map((x) => ({
      refId: x.refId,
      occurrences: x.occurrences,
      verses: Array.from(x.verses).sort((a, b2) => a - b2),
      sampleGlosses: x.sampleGlosses
    }))
    .sort((a, b2) => b2.occurrences - a.occurrences);
}

// =============================================================================
// 3. CONSULTAS ANALÍTICAS (ESTÚDIO VISUAL, EXEGESE E BUSCAS AVANÇADAS)
// =============================================================================

export async function getSpeakerStatsInScope({ books = [], limit = 40 } = {}) {
  await initMaculaPtCache();
  const validBooks = Array.isArray(books) ? books.map(sanitizeBook).filter(Boolean) : [];
  const whereSql = validBooks.length ? `WHERE book IN (${validBooks.map(() => '?').join(',')})` : '';
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 40));

  const rows = await runQuery(
    `SELECT book, speaker_id, speaker_label, speaker_kind, delivery_type, nesting_level
     FROM speaker_quotations
     ${whereSql}`,
    validBooks
  );

  const agg = new Map();
  for (const r of rows) {
    const clean = parseRawSpeakerPayload(
      r.speaker_label,
      r.speaker_id,
      r.delivery_type,
      r.speaker_kind
    );
    const key = String(clean.speakerLabelPurePt || clean.speakerLabel || clean.speakerLabelPt || '').toLowerCase();
    let entry = agg.get(key);
    if (!entry) {
      const kindMeta = getSpeakerKindMetaPt(clean.speakerKind);
      entry = {
        speakerId: clean.speakerId,
        speakerLabel: clean.speakerLabel,
        speakerLabelPurePt: clean.speakerLabelPurePt,
        speakerLabelPrimary: clean.speakerLabelPrimary,
        speakerLabelSecondary: clean.speakerLabelSecondary,
        speakerLabelPt: clean.speakerLabelPt,
        speakerKind: kindMeta.id,
        speakerKindLabelPt: kindMeta.label,
        speakerColor: kindMeta.color,
        quoteCount: 0,
        booksSet: new Set(),
        maxNesting: 1
      };
      agg.set(key, entry);
    }
    entry.quoteCount++;
    const bNum = Number(r.book) || 0;
    if (bNum > 0) entry.booksSet.add(bNum);
    const nest = Math.max(1, Number(r.nesting_level) || 1);
    if (nest > entry.maxNesting) entry.maxNesting = nest;
  }

  return Array.from(agg.values())
    .map((e) => ({
      speakerId: e.speakerId,
      speakerLabel: e.speakerLabel,
      speakerLabelPurePt: e.speakerLabelPurePt,
      speakerLabelPrimary: e.speakerLabelPrimary,
      speakerLabelSecondary: e.speakerLabelSecondary,
      speakerLabelPt: e.speakerLabelPt,
      speakerKind: e.speakerKind,
      speakerKindLabelPt: e.speakerKindLabelPt,
      speakerColor: e.speakerColor,
      quoteCount: e.quoteCount,
      booksCount: e.booksSet.size,
      maxNesting: e.maxNesting
    }))
    .sort((a, b) => b.quoteCount - a.quoteCount)
    .slice(0, safeLimit);
}

export async function getSpeakerQuotationsInScope({
  books = [],
  speakerKey = '',
  limit = 250
} = {}) {
  await initMaculaPtCache();
  const validBooks = Array.isArray(books) ? books.map(sanitizeBook).filter(Boolean) : [];
  const targetKey = String(speakerKey || '').trim().toLowerCase();
  if (!targetKey) return { totalCount: 0, quotes: [] };

  const whereSql = validBooks.length ? `WHERE book IN (${validBooks.map(() => '?').join(',')})` : '';
  const safeLimit = Math.max(20, Math.min(600, Number(limit) || 250));

  const rows = await runQuery(
    `SELECT * FROM speaker_quotations
     ${whereSql}
     ORDER BY book ASC, chapter_start ASC, verse_start ASC, nesting_level ASC`,
    validBooks
  );

  const matched = [];
  for (const r of rows) {
    const q = enrichSpeakerQuotation(r);
    const key = String(q.speakerLabelPurePt || q.speakerLabel || q.speakerLabelPt || '').toLowerCase();
    if (key !== targetKey) continue;
    const refPt = (q.chapterEnd > q.chapterStart)
      ? `${formatReference(q.book, q.chapterStart, q.verseStart)}–${q.chapterEnd}:${q.verseEnd}`
      : (q.verseEnd > q.verseStart
        ? `${formatReference(q.book, q.chapterStart, q.verseStart)}–${q.verseEnd}`
        : formatReference(q.book, q.chapterStart, q.verseStart));
    matched.push({
      ...q,
      refPt
    });
  }

  return {
    totalCount: matched.length,
    quotes: matched.slice(0, safeLimit)
  };
}

// =============================================================================
// 4. GERADOR DE GROUNDING EXEGÉTICO PARA A IA GEMINI
// =============================================================================

function flattenSyntaxTreeSummary(node, depth = 0, out = [], maxLines = 24) {
  if (!node || out.length >= maxLines) return out;
  const indent = '  '.repeat(Math.min(depth, 6));

  if (node.k === 'w') {
    const pieces = [node.s || ''];
    if (node.r) pieces.push(`[${translateSyntaxRolePt(node.r)}]`);
    if (node.g) {
      const gDisp = formatGlossByDisplayMode(node.g).combined;
      if (gDisp) pieces.push(`"${gDisp}"`);
    }
    out.push(`${indent}- ${pieces.filter(Boolean).join(' ')}`);
    return out;
  }

  const cls = node.c ? translateSyntaxRolePt(node.c) : '';
  const role = node.r ? translateSyntaxRolePt(node.r) : '';
  const header = cls && role && cls !== role ? `${cls} / ${role}` : (cls || role);
  if (header) {
    out.push(`${indent}* ${header}:`);
  }

  const children = Array.isArray(node.ch) ? node.ch : [];
  for (const ch of children) {
    if (out.length >= maxLines) break;
    flattenSyntaxTreeSummary(ch, header ? depth + 1 : depth, out, maxLines);
  }
  return out;
}

export async function buildMaculaAiGroundingText(
  book,
  chapter,
  verse,
  { edition = '', includeTree = true, maxTokens = 45 } = {}
) {
  const bundle = await getMaculaVerseBundle(book, chapter, verse, { edition });
  if (!bundle || !bundle.available || !bundle.tokens.length) {
    return '';
  }

  const lines = [];
  lines.push(
    `[DADOS ACADÊMICOS VERIFICADOS — TEXTO ORIGINAL (${bundle.edition}) | ${bundle.refPt}]`
  );
  lines.push(`Texto original: ${bundle.originalText}`);

  if (bundle.speakers.length) {
    const spkSummary = bundle.speakers
      .map((s) => `Nível ${s.nestingLevel}: ${s.speakerLabelPt} (${s.speakerKindLabelPt}${s.deliveryType ? ` • ${s.deliveryType}` : ''})`)
      .join(' → ');
    lines.push(`Falante(s) no trecho: ${spkSummary}`);
  } else {
    lines.push('Falante(s) no trecho: Narração (sem citação direta registrada)');
  }

  if (bundle.conditionals.length) {
    for (const c of bundle.conditionals) {
      const noteOut = c.notesCombined || c.notesPt;
      lines.push(
        `Oração Condicional NT: ${c.classLabelPt} (${c.translationHintPt})` +
        (c.protasisText ? ` | Prótase: ${c.protasisText}` : '') +
        (c.apodosisText ? ` | Apódose: ${c.apodosisText}` : '') +
        (noteOut ? ` | Nota: ${noteOut}` : '')
      );
    }
  }

  if (bundle.nonConditionals.length) {
    for (const nc of bundle.nonConditionals) {
      const noteOut = nc.notesCombined || nc.notesPt;
      lines.push(
        `Alerta Não-Condicional NT (${nc.categoryPt || nc.category}): ${nc.greekText || nc.refPt}` +
        (noteOut ? ` | Nota: ${noteOut}` : '')
      );
    }
  }

  if (bundle.editionDiff) {
    lines.push(
      `Variante textual SBLGNT × Nestle 1904 (${bundle.editionDiff.diffKindPt}): ` +
      `SBLGNT="${bundle.editionDiff.sblgntText}" | N1904="${bundle.editionDiff.n1904Text}"`
    );
    const diffVars = (bundle.editionDiff.diffAnalysis && bundle.editionDiff.diffAnalysis.variants) || [];
    for (const dv of diffVars.slice(0, 8)) {
      lines.push(
        `  • [${dv.badgePt}] SBLGNT="${dv.sblgntText || '(ausente)'}" vs N1904="${dv.n1904Text || '(ausente)'}"`
      );
    }
  }

  lines.push('Análise morfológica e semântica (palavra/morfema):');
  const sliced = bundle.tokens.slice(0, Math.max(10, Number(maxTokens) || 45));
  for (const t of sliced) {
    const metaParts = [];
    if (t.lemma) metaParts.push(`lema:${t.lemma}`);
    if (t.strong) metaParts.push(t.strong);
    if (t.morphPt) metaParts.push(t.morphPt);
    const gOut = t.glossCombined || t.glossDisplay;
    if (gOut) metaParts.push(`glosa:"${gOut}"`);
    if (t.domainPt) metaParts.push(`domínio:${t.domainPt}`);
    if (t.senseLabelPt) metaParts.push(`sentido:${t.senseLabelPt}`);
    if (t.adjunctPt) metaParts.push(`adjunto:${t.adjunctPt}`);
    if (t.resolvedRefs && t.resolvedRefs.length) {
      const refNames = t.resolvedRefs
        .map((r) => `${r.displayName}${r.originRefPt && !r.sameVerse ? ` (${r.originRefPt})` : ''}`)
        .join(', ');
      metaParts.push(`referente:${refNames}`);
    }
    lines.push(`- ${t.surface} (${metaParts.join(' | ')})`);
  }

  if (bundle.tokens.length > sliced.length) {
    lines.push(`(... +${bundle.tokens.length - sliced.length} ${Number(bundle.tokens.length - sliced.length)===1?'token':'tokens'} omitido(s) por limite de contexto)`);
  }

  if (bundle.frameRelations.length) {
    lines.push('Papéis semânticos (Quem faz o quê a quem):');
    for (const rel of bundle.frameRelations.slice(0, 8)) {
      const argsTxt = rel.arguments
        .map((a) => {
          const names = (a.targets || [])
            .map((tg) => `${tg.displayName}${tg.originRefPt && !tg.sameVerse ? ` (${tg.originRefPt})` : ''}`)
            .join(', ');
          return `${a.rolePt}=${names || a.targetRef || 'Implícito / Não especificado'}`;
        })
        .join('; ');
      lines.push(`- ${rel.predicateSurface} ("${rel.predicateGlossDisplay || rel.predicateGlossEn}"): ${argsTxt}`);
    }
  }

  if (includeTree && bundle.syntaxTree && bundle.syntaxTree.root) {
    const treeLines = flattenSyntaxTreeSummary(bundle.syntaxTree.root, 0, [], 22);
    if (treeLines.length) {
      lines.push(`Estrutura sintática Lowfat (profundidade ${bundle.syntaxTree.clauseDepth}, ${bundle.syntaxTree.clauseCount} oração(ões)):`);
      lines.push(...treeLines);
    }
  }

  return lines.join('\n');
}

let cachedDistinctSpeakers = null;

const GENERIC_ALIAS_STOPWORDS = new Set([
  'god', 'lord', 'son', 'lamb', 'saviour', 'savior', 'word', 'prophet', 'profet',
  'master', 'light', 'prince', 'root', 'judge', 'sun', 'king', 'queen', 'star',
  'mother', 'moter', 'father', 'brother', 'sister', 'man', 'woman', 'servant',
  'priest', 'apostle', 'disciple', 'elder', 'angel', 'spirit', 'holy', 'holi',
  'counselor', 'wonderful', 'sceptre', 'branch', 'branque',
  'deus', 'senhor', 'filho', 'cordeiro', 'salvador', 'palavra', 'profeta',
  'mestre', 'luz', 'principe', 'raiz', 'juiz', 'sol', 'rei', 'rainha', 'estrela',
  'mae', 'pai', 'irmao', 'irma', 'homem', 'mulher', 'servo', 'sacerdote',
  'apostolo', 'discipulo', 'anciao', 'anjo', 'espirito', 'santo'
]);

const QUALIFIER_STOPWORDS = new Set([
  'the', 'of', 'a', 'an', 'in', 'from', 'at', 'by', 'and', 'or',
  'o', 'a', 'os', 'as', 'de', 'da', 'do', 'das', 'dos', 'em', 'e', 'ou'
]);

function normalizeSpeakerMatchKey(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^(?:the|o|a|os|as)\s+/i, '')
    .replace(/[^a-z0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function extractHeadNameKey(rawStr) {
  const s = String(rawStr || '').trim();
  if (!s) return '';
  const beforeQual = s.split(/[([,:;/-]/)[0].trim();
  return normalizeSpeakerMatchKey(beforeQual);
}

function extractSignificantTokens(normStr) {
  return String(normStr || '')
    .split(' ')
    .filter((t) => t.length >= 2 && !QUALIFIER_STOPWORDS.has(t));
}

async function getDistinctSpeakersIndex() {
  if (Array.isArray(cachedDistinctSpeakers)) return cachedDistinctSpeakers;
  const rows = await runQuery(
    `SELECT DISTINCT speaker_label, speaker_id, speaker_kind, delivery_type
     FROM speaker_quotations`,
    []
  );
  const out = [];
  const seenLabels = new Set();
  for (const r of rows) {
    const rawLabel = String(r && r.speaker_label || '').trim();
    if (!rawLabel || seenLabels.has(rawLabel)) continue;
    seenLabels.add(rawLabel);
    const clean = parseRawSpeakerPayload(
      r.speaker_label,
      r.speaker_id,
      r.delivery_type,
      r.speaker_kind
    );
    const normClean = normalizeSpeakerMatchKey(clean.speakerLabel || '');
    const normPt = normalizeSpeakerMatchKey(clean.speakerLabelPurePt || clean.speakerLabelPt || '');
    const normId = normalizeSpeakerMatchKey(clean.speakerId || '');
    out.push({
      rawLabel,
      normRaw: normalizeSpeakerMatchKey(rawLabel),
      normClean,
      normPt,
      normPrimary: normalizeSpeakerMatchKey(clean.speakerLabelPrimary || ''),
      normId,
      headClean: extractHeadNameKey(clean.speakerLabel || ''),
      headPt: extractHeadNameKey(clean.speakerLabelPurePt || clean.speakerLabelPt || ''),
      headId: extractHeadNameKey(clean.speakerId || ''),
      tokensClean: extractSignificantTokens(normClean),
      tokensPt: extractSignificantTokens(normPt),
      tokensId: extractSignificantTokens(normId),
      isGroup: clean.speakerKind === 'group'
    });
  }
  cachedDistinctSpeakers = out;
  return out;
}

function tokensContainAll(haystackTokens, needleTokens) {
  if (!needleTokens.length || !haystackTokens.length) return false;
  const set = new Set(haystackTokens);
  return needleTokens.every((t) => set.has(t));
}

function buildCompactRefSpan(book, cs, vs, ce, ve) {
  const c1 = cs || 1;
  const v1 = vs || 1;
  const c2 = ce || c1;
  const v2 = ve || v1;
  if (c2 !== c1) {
    return `${formatReference(book, c1, v1)}–${c2}:${v2}`;
  }
  if (v2 > v1) {
    return `${formatReference(book, c1, v1)}–${v2}`;
  }
  return formatReference(book, c1, v1);
}

/**
 * Relaciona o banco de falantes (`speaker_quotations` em `macula_bible.db`) com um personagem
 * da base Theographic (`people-service.js`), desambiguando homônimos por qualificadores e versículos.
 */
export async function getSpeakerQuotationsForPerson(person, {
  homonyms = [],
  limit = 0
} = {}) {
  const empty = {
    available: false,
    totalQuotes: 0,
    booksCount: 0,
    bookCounts: [],
    speeches: [],
    primaryKindLabelPt: '',
    primaryColor: ''
  };
  if (!person || !person.name) return empty;

  try {
    const st = await getMaculaStatus();
    if (!st || !st.available) return empty;

    await initMaculaPtCache();
    const index = await getDistinctSpeakersIndex();
    if (!index.length) return { ...empty, available: true };

    const origLow = normalizeSpeakerMatchKey(person.originalName);
    const nameLow = normalizeSpeakerMatchKey(person.name);
    const isJesus = origLow === 'jesus' || origLow === 'jesus christ' || nameLow === 'jesus';
    const isGod = origLow === 'god' || origLow === 'yhwh' || origLow === 'yahweh';
    const isHolySpirit = origLow === 'holy spirit' || origLow === 'spirit';

    const specificKeys = new Set();
    const addSpecific = (v) => {
      const k = normalizeSpeakerMatchKey(v);
      if (k && extractSignificantTokens(k).length >= 2) specificKeys.add(k);
    };

    const baseKeys = new Set();
    const addBase = (v, { allowGeneric = false } = {}) => {
      const k = normalizeSpeakerMatchKey(v);
      if (!k || k.length < 2) return;
      if (!allowGeneric && GENERIC_ALIAS_STOPWORDS.has(k)) return;
      baseKeys.add(k);
    };

    if (isGod) {
      addBase('god', { allowGeneric: true });
      addBase('lord', { allowGeneric: true });
      addBase('yahweh', { allowGeneric: true });
      addBase('deus', { allowGeneric: true });
      addBase('senhor', { allowGeneric: true });
    } else if (isJesus) {
      addBase('jesus', { allowGeneric: true });
      addBase('christ', { allowGeneric: true });
      addBase('cristo', { allowGeneric: true });
      addSpecific('jesus christ');
      addSpecific('jesus cristo');
    } else if (isHolySpirit) {
      addSpecific('holy spirit');
      addSpecific('spirit of god');
      addSpecific('espirito santo');
    } else {
      addBase(person.originalName);
      addBase(person.name);

      if (person.originalDisplayTitle) addSpecific(person.originalDisplayTitle);
      if (person.originalName && person.originalSurname) {
        addSpecific(`${person.originalName} ${person.originalSurname}`);
      }
      if (person.name && person.surname) {
        addSpecific(`${person.name} ${person.surname}`);
      }
      if (person.originalName && person.disambiguation) {
        addSpecific(`${person.originalName} ${person.disambiguation}`);
      }
      if (person.name && person.disambiguation) {
        addSpecific(`${person.name} ${person.disambiguation}`);
      }

      if (Array.isArray(person.alsoCalled)) {
        for (const a of person.alsoCalled) {
          if (!a) continue;
          addBase(a.originalName);
          addBase(a.name);
        }
      }
    }

    // Coleta qualificadores exclusivos de homônimos para evitar colisões (ex.: "John the Baptist" vs "John")
    const hasHomonyms = Array.isArray(homonyms) && homonyms.length > 0;
    const homonymSpecificTokenSets = [];
    if (hasHomonyms && !person.isDivine && !isJesus) {
      for (const h of homonyms) {
        if (!h) continue;
        const hForms = [
          h.originalDisplayTitle,
          h.originalName && h.originalSurname ? `${h.originalName} ${h.originalSurname}` : '',
          h.name && h.surname ? `${h.name} ${h.surname}` : '',
          h.name && h.disambiguation ? `${h.name} ${h.disambiguation}` : ''
        ];
        for (const hf of hForms) {
          const nk = normalizeSpeakerMatchKey(hf);
          const toks = extractSignificantTokens(nk);
          if (toks.length >= 2 && !specificKeys.has(nk)) {
            homonymSpecificTokenSets.push(toks);
          }
        }
      }
    }

    const specificTokenSets = Array.from(specificKeys).map(extractSignificantTokens).filter((t) => t.length >= 2);
    const specificMatchedLabels = new Set();
    const baseMatchedLabels = new Set();

    for (const item of index) {
      const exactSpec =
        specificKeys.has(item.normClean) ||
        specificKeys.has(item.normPt) ||
        specificKeys.has(item.normPrimary) ||
        specificKeys.has(item.normId) ||
        specificKeys.has(item.normRaw);

      const tokenSpec = !exactSpec && specificTokenSets.some((req) =>
        tokensContainAll(item.tokensClean, req) ||
        tokensContainAll(item.tokensPt, req) ||
        tokensContainAll(item.tokensId, req)
      );

      if (exactSpec || tokenSpec) {
        specificMatchedLabels.add(item.rawLabel);
        continue;
      }

      // Se o label no banco tem qualificador explícito de outro homônimo, ignora
      const belongsToOtherHomonym = homonymSpecificTokenSets.some((hToks) =>
        tokensContainAll(item.tokensClean, hToks) ||
        tokensContainAll(item.tokensPt, hToks) ||
        tokensContainAll(item.tokensId, hToks)
      );
      if (belongsToOtherHomonym) continue;

      const exactBase =
        baseKeys.has(item.normClean) ||
        baseKeys.has(item.normPt) ||
        baseKeys.has(item.normPrimary) ||
        baseKeys.has(item.normId) ||
        baseKeys.has(item.normRaw);

      const headBase =
        !item.isGroup && (
          baseKeys.has(item.headClean) ||
          baseKeys.has(item.headPt) ||
          baseKeys.has(item.headId)
        );

      if (exactBase || headBase) {
        baseMatchedLabels.add(item.rawLabel);
      }
    }

    // Se encontramos labels específicos (ex.: "John the Baptist", "Mary (mother of Jesus)"),
    // incluímos também os labels base para desambiguação estrita por versículo (exceto para Jesus/Deus).
    const allMatchedLabels = Array.from(new Set([...specificMatchedLabels, ...baseMatchedLabels]));
    if (!allMatchedLabels.length) {
      return { ...empty, available: true };
    }

    const placeholders = allMatchedLabels.map(() => '?').join(',');
    const rows = await runQuery(
      `SELECT * FROM speaker_quotations
       WHERE speaker_label IN (${placeholders})
       ORDER BY book ASC, chapter_start ASC, verse_start ASC`,
      allMatchedLabels
    );

    if (!rows.length) return { ...empty, available: true };

    // Anota se cada linha veio de match específico ou genérico antes de normalizar
    const rawSpecificSet = specificMatchedLabels;
    const enrichedWithTag = rows.map((r) => {
      const q = enrichSpeakerQuotation(r);
      q._isSpecificMatch = rawSpecificSet.has(String(r && r.speaker_label || '').trim());
      return q;
    });
    let enriched = normalizeSpeakerQuotationsList(enrichedWithTag);

    // Desambiguação precisa quando existem homônimos (ex.: vários "João", "Maria", "José", "Tiago")
    if (hasHomonyms && !person.isDivine && !isJesus) {
      const personVerseSet = new Set();
      for (const ref of (person.verses || [])) {
        if (Array.isArray(ref) && ref.length >= 3) {
          personVerseSet.add(`${ref[0]}:${ref[1]}:${ref[2]}`);
        }
      }

      const homonymVerseSet = new Set();
      for (const h of homonyms) {
        for (const ref of (h && h.verses ? h.verses : [])) {
          if (Array.isArray(ref) && ref.length >= 3) {
            homonymVerseSet.add(`${ref[0]}:${ref[1]}:${ref[2]}`);
          }
        }
      }

      enriched = enriched.filter((q) => {
        // Match específico (ex.: "John the Baptist", "Mary (mother of Jesus)") entra direto
        if (q._isSpecificMatch) return true;

        const b = Number(q.book) || 0;
        const cs = Number(q.chapterStart) || 1;
        const vs = Number(q.verseStart) || 1;
        const ce = Number(q.chapterEnd) || cs;
        const ve = Number(q.verseEnd) || vs;

        let hitsSelf = false;
        let hitsHomonym = false;
        const vMin = Math.max(1, vs - 1);
        const vMax = (cs === ce) ? Math.min(ve + 1, vs + 14) : vs + 3;
        for (let v = vMin; v <= vMax; v += 1) {
          const key = `${b}:${cs}:${v}`;
          if (personVerseSet.has(key)) hitsSelf = true;
          if (homonymVerseSet.has(key)) hitsHomonym = true;
        }
        if (hitsSelf) return true;
        if (hitsHomonym) return false;
        // Sem confirmação de versículo em label genérico com homônimos: rejeita para não misturar personagens
        return false;
      });
    }

    if (!enriched.length) return { ...empty, available: true };

    const bookMap = new Map();
    for (const s of enriched) {
      const b = Number(s.book) || 0;
      if (b <= 0) continue;
      bookMap.set(b, (bookMap.get(b) || 0) + 1);
    }

    const bookCounts = Array.from(bookMap.entries())
      .map(([book, count]) => ({
        book,
        bookName: getBookName(book) || `Livro ${book}`,
        count
      }))
      .sort((a, b) => (b.count - a.count) || (a.book - b.book));

    const safeLimit = Number(limit) > 0 ? Math.max(10, Math.min(4000, Number(limit))) : 4000;
    const speeches = enriched.slice(0, safeLimit).map((s) => {
      const refText = buildCompactRefSpan(s.book, s.chapterStart, s.verseStart, s.chapterEnd, s.verseEnd);
      return {
        ...s,
        refText
      };
    });

    // Prioriza natureza individual (não "Grupo / Multidão") para a etiqueta do cartão
    const individualSample = enriched.find((s) => s.speakerKind && s.speakerKind !== 'group') || enriched[0];

    return {
      available: true,
      totalQuotes: enriched.length,
      booksCount: bookCounts.length,
      bookCounts,
      speeches,
      primaryKindLabelPt: individualSample.speakerKindLabelPt || '',
      primaryColor: individualSample.speakerColor || ''
    };
  } catch (err) {
    console.warn('[MACULA] Falha em getSpeakerQuotationsForPerson:', err);
    return empty;
  }
}

// FIM macula-service.js

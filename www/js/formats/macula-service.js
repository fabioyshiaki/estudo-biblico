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

const MAX_VERSE_CACHE = 160;
const MAX_CHAPTER_CACHE = 40;
const STATUS_CACHE_TTL_MS = 15000;

const RE_MACULA_REF_ID = /^[onON]?(\d{2})(\d{3})(\d{3})(\d{3})(\d?)$/;
const RE_ZERO_SENTINEL_ID = /^[onON]?0{6,}$/;
const RE_STRIP_GREEK_PUNCT = /^[.,;·:!?()[\]{}«»"'—–-]+|[.,;·:!?()[\]{}«»"'—–-]+$/g;

let cachedStatus = null;
let cachedStatusAt = 0;
let cachedMeta = null;

const verseCache = new Map();
const chapterCache = new Map();

function lruSet(map, key, value, maxSize) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function safeJsonParse(raw, fallback = null) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch (err) {
    return fallback;
  }
}

function sanitizeBook(book) {
  const b = Number(book) || 0;
  return b >= 1 && b <= 66 ? b : 0;
}

function sanitizePosInt(val, fallback = 1) {
  const n = Number(val) || 0;
  return n >= 1 ? Math.floor(n) : fallback;
}

function resolveDefaultEdition(book, requestedEdition = '') {
  const req = String(requestedEdition || '').trim().toUpperCase();
  if (book <= 39) return 'WLC';
  if (req === 'N1904' || req === 'NESTLE1904') return 'N1904';
  return 'SBLGNT';
}

function isUnspecifiedSentinelRef(rawId) {
  const clean = String(rawId || '').trim();
  if (!clean) return false;
  return RE_ZERO_SENTINEL_ID.test(clean);
}

function canonicalRefKey(rawId) {
  const clean = String(rawId || '').trim();
  if (!clean) return '';
  if (isUnspecifiedSentinelRef(clean)) return '';
  if (RE_MACULA_REF_ID.test(clean)) {
    return clean.replace(/^[onON]/, '');
  }
  return clean;
}

function parseMaculaIdCoords(rawId) {
  const clean = String(rawId || '').trim();
  if (isUnspecifiedSentinelRef(clean)) return null;
  const m = RE_MACULA_REF_ID.exec(clean);
  if (!m) return null;
  const book = Number(m[1]);
  const chapter = Number(m[2]);
  const verse = Number(m[3]);
  const wordPos = Number(m[4]);
  if (book < 1 || book > 66 || chapter < 1 || verse < 1) return null;
  return { book, chapter, verse, wordPos };
}

function expandIdLookupCandidates(rawId) {
  const clean = String(rawId || '').trim();
  if (!clean || isUnspecifiedSentinelRef(clean)) return [];
  const out = new Set([clean]);
  const digits = canonicalRefKey(clean);
  if (digits && digits !== clean) out.add(digits);

  if (RE_MACULA_REF_ID.test(clean)) {
    const coords = parseMaculaIdCoords(clean);
    if (!coords) return [];
    const pref = coords.book <= 39 ? 'o' : 'n';
    out.add(`${pref}${digits}`);
    if (pref === 'o' && digits.length === 11) {
      out.add(`o${digits}1`);
      out.add(`o${digits}2`);
      out.add(`${digits}1`);
    } else if (pref === 'o' && digits.length === 12) {
      out.add(`o${digits.slice(0, 11)}`);
      out.add(digits.slice(0, 11));
    }
  }
  return Array.from(out);
}

// =============================================================================
// 0. MOTOR DE DIFF PALAVRA POR PALAVRA (CRÍTICA TEXTUAL SBLGNT × NESTLE 1904)
// =============================================================================

function tokenizeGreekForDiff(rawText) {
  const clean = String(rawText || '').trim();
  if (!clean) return [];
  const parts = clean.split(/\s+/).filter(Boolean);
  return parts.map((raw, idx) => {
    const strict = raw.normalize('NFC').replace(RE_STRIP_GREEK_PUNCT, '');
    const plain = strict
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/ς/g, 'σ');
    return { idx, raw, strict, plain: plain || raw.toLowerCase() };
  });
}

function areSameWordMultiset(arrA, arrB) {
  if (arrA.length !== arrB.length || arrA.length < 2) return false;
  const counts = new Map();
  for (const t of arrA) {
    counts.set(t.plain, (counts.get(t.plain) || 0) + 1);
  }
  for (const t of arrB) {
    const cur = counts.get(t.plain) || 0;
    if (cur <= 0) return false;
    counts.set(t.plain, cur - 1);
  }
  return true;
}

function isMinorSpellingVariantPair(wordA, wordB) {
  if (!wordA || !wordB) return false;
  const a = wordA.plain;
  const b = wordB.plain;
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4) return false;
  if (Math.abs(a.length - b.length) > 1) return false;
  let diffs = 0;
  const len = Math.max(a.length, b.length);
  for (let i = 0, j = 0; i < a.length || j < b.length; ) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      diffs++;
      if (diffs > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  return len >= 4 && diffs <= 1;
}

/**
 * Compara `SBLGNT` e `Nestle 1904` palavra por palavra via LCS e devolve:
 * - `variants`: cartões estruturados (no mesmo padrão visual do STEPBible) com selo e resumo em PT-BR;
 * - `sblgntParts` e `n1904Parts`: segmentos prontos para destaque inline nos dois blocos de texto.
 */
export function computeGreekEditionDiffSegments(sblgntText, n1904Text) {
  const sToks = tokenizeGreekForDiff(sblgntText);
  const nToks = tokenizeGreekForDiff(n1904Text);
  const m = sToks.length;
  const n = nToks.length;

  // Matriz LCS sobre forma normalizada (plain) para alinhamento fiel mesmo com acentos distintos
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    const sPlain = sToks[i].plain;
    for (let j = n - 1; j >= 0; j--) {
      if (sPlain === nToks[j].plain) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const ops = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (sToks[i].plain === nToks[j].plain) {
      ops.push({ kind: 'match', s: sToks[i], n: nToks[j] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ kind: 's_only', s: sToks[i] });
      i++;
    } else {
      ops.push({ kind: 'n_only', n: nToks[j] });
      j++;
    }
  }
  while (i < m) {
    ops.push({ kind: 's_only', s: sToks[i++] });
  }
  while (j < n) {
    ops.push({ kind: 'n_only', n: nToks[j++] });
  }

  const variants = [];
  const sblgntParts = [];
  const n1904Parts = [];

  let cursor = 0;
  while (cursor < ops.length) {
    const op = ops[cursor];
    if (op.kind === 'match') {
      const sameStrict = op.s.strict === op.n.strict;
      if (sameStrict) {
        sblgntParts.push({ text: op.s.raw, status: 'same', variantIdx: -1 });
        n1904Parts.push({ text: op.n.raw, status: 'same', variantIdx: -1 });
      } else {
        const vIdx = variants.length;
        variants.push({
          index: vIdx,
          type: 'orthography',
          badgePt: 'Grafia / Acentuação',
          badgeColor: '#0284c7',
          summaryPt: 'Mesma palavra grega com diferença de acentuação, espírito ou maiúscula entre SBLGNT e Nestle 1904.',
          sblgntText: op.s.raw,
          n1904Text: op.n.raw,
          sblgntWordIdx: op.s.idx,
          n1904WordIdx: op.n.idx
        });
        sblgntParts.push({ text: op.s.raw, status: 'orthography', variantIdx: vIdx });
        n1904Parts.push({ text: op.n.raw, status: 'orthography', variantIdx: vIdx });
      }
      cursor++;
      continue;
    }

    // Agrupa sequência contígua de divergências (s_only / n_only) em um único cartão de variante
    const sGroup = [];
    const nGroup = [];
    while (cursor < ops.length && ops[cursor].kind !== 'match') {
      if (ops[cursor].kind === 's_only') sGroup.push(ops[cursor].s);
      else if (ops[cursor].kind === 'n_only') nGroup.push(ops[cursor].n);
      cursor++;
    }

    const sStr = sGroup.map((t) => t.raw).join(' ');
    const nStr = nGroup.map((t) => t.raw).join(' ');
    const vIdx = variants.length;

    let type = 'substitution';
    let badgePt = 'Substituição';
    let badgeColor = '#d97706';
    let summaryPt = 'Diferença lexical entre SBLGNT e Nestle 1904 neste ponto.';
    let sStatus = 'changed';
    let nStatus = 'changed';

    if (sGroup.length > 0 && nGroup.length === 0) {
      type = 'sblgnt_only';
      badgePt = sGroup.length >= 6 ? 'Acréscimo / Trecho só no SBLGNT' : 'Só SBLGNT';
      badgeColor = '#2563eb';
      summaryPt = `Presente no SBLGNT (${sGroup.length} palavra${sGroup.length > 1 ? 's' : ''}) • Ausente no Nestle 1904.`;
      sStatus = 'added';
    } else if (nGroup.length > 0 && sGroup.length === 0) {
      type = 'n1904_only';
      badgePt = nGroup.length >= 6 ? 'Acréscimo / Trecho só no Nestle 1904' : 'Só Nestle 1904';
      badgeColor = '#0d9488';
      summaryPt = `Presente no Nestle 1904 (${nGroup.length} palavra${nGroup.length > 1 ? 's' : ''}) • Ausente no SBLGNT.`;
      nStatus = 'added';
    } else if (areSameWordMultiset(sGroup, nGroup)) {
      type = 'order';
      badgePt = 'Ordem das palavras';
      badgeColor = '#7c3aed';
      summaryPt = 'Mesmas palavras gregas dispostas em ordem diferente entre SBLGNT e Nestle 1904.';
    } else if (sGroup.length === 1 && nGroup.length === 1 && isMinorSpellingVariantPair(sGroup[0], nGroup[0])) {
      type = 'spelling';
      badgePt = 'Ortografia / Forma';
      badgeColor = '#0284c7';
      summaryPt = 'Variação ortográfica ou morfológica menor entre SBLGNT e Nestle 1904.';
      sStatus = 'orthography';
      nStatus = 'orthography';
    }

    variants.push({
      index: vIdx,
      type,
      badgePt,
      badgeColor,
      summaryPt,
      sblgntText: sStr,
      n1904Text: nStr,
      sblgntWordIdx: sGroup.length ? sGroup[0].idx : -1,
      n1904WordIdx: nGroup.length ? nGroup[0].idx : -1
    });

    for (const t of sGroup) {
      sblgntParts.push({ text: t.raw, status: sStatus, variantIdx: vIdx });
    }
    for (const t of nGroup) {
      n1904Parts.push({ text: t.raw, status: nStatus, variantIdx: vIdx });
    }
  }

  return {
    variants,
    substantiveCount: variants.filter((v) => v.type !== 'orthography').length,
    orthographyCount: variants.filter((v) => v.type === 'orthography').length,
    sblgntParts,
    n1904Parts
  };
}

/**
 * Limpa todo o cache em memória do serviço.
 */
export function clearMaculaCache() {
  cachedStatus = null;
  cachedStatusAt = 0;
  cachedMeta = null;
  verseCache.clear();
  chapterCache.clear();
}

/**
 * Retorna o status atual do banco `macula_bible.db` no dispositivo.
 */
export async function getMaculaStatus({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedStatus && (now - cachedStatusAt) < STATUS_CACHE_TTL_MS) {
    return cachedStatus;
  }

  if (typeof nativeBridge.getMaculaDb !== 'function') {
    cachedStatus = {
      supported: false,
      available: false,
      valid: false,
      exists: false,
      path: '',
      expectedPath: '/storage/emulated/0/EstudoBiblico/Bancos/MACULA/macula_bible.db',
      tokensCount: 0,
      conditionalsCount: 0,
      speakersCount: 0,
      treesCount: 0
    };
    cachedStatusAt = now;
    return cachedStatus;
  }

  try {
    const res = await nativeBridge.getMaculaDb();
    const valid = Boolean(res && res.valid && res.path);
    cachedStatus = {
      supported: nativeBridge.isMaculaDbSupported(),
      available: valid,
      valid,
      exists: Boolean(res && res.exists),
      path: valid ? String(res.path) : '',
      savedPath: String((res && res.savedPath) || ''),
      expectedPath: String((res && res.expectedPath) || ''),
      sizeBytes: Number((res && res.sizeBytes) || 0),
      tokensCount: Number((res && res.tokensCount) || 0),
      conditionalsCount: Number((res && res.conditionalsCount) || 0),
      speakersCount: Number((res && res.speakersCount) || 0),
      treesCount: Number((res && res.treesCount) || 0)
    };
    cachedStatusAt = now;
    return cachedStatus;
  } catch (err) {
    cachedStatus = {
      supported: nativeBridge.isMaculaDbSupported(),
      available: false,
      valid: false,
      exists: false,
      path: '',
      error: err && err.message ? err.message : String(err),
      tokensCount: 0,
      conditionalsCount: 0,
      speakersCount: 0,
      treesCount: 0
    };
    cachedStatusAt = now;
    return cachedStatus;
  }
}

export async function isMaculaReady() {
  const st = await getMaculaStatus();
  return Boolean(st && st.available);
}

async function runQuery(sql, params = []) {
  const st = await getMaculaStatus();
  if (!st || !st.available || !st.path) {
    return [];
  }
  const res = await nativeBridge.queryMaculaDb(st.path, sql, params);
  return Array.isArray(res && res.rows) ? res.rows : [];
}

/**
 * Lê a tabela `macula_meta` (versão do esquema, data de compilação, contagens e atribuição).
 */
export async function getMaculaMetadata({ forceRefresh = false } = {}) {
  if (!forceRefresh && cachedMeta) return cachedMeta;
  const rows = await runQuery('SELECT key, value FROM macula_meta', []);
  const map = {};
  for (const r of rows) {
    if (r && r.key) map[String(r.key)] = String(r.value ?? '');
  }
  cachedMeta = map;
  return map;
}

// =============================================================================
// ENRIQUECIMENTO DE REGISTROS + MODOS DE EXIBIÇÃO (PT-BR | AMBOS | ORIGINAL)
// =============================================================================

function enrichToken(row) {
  const isOT = row.testament === 'OT';
  const binyanMeta = isOT ? translateBinyanPt(row.stem_or_tense) : null;
  const frameEntries = parseSemanticFramePt(row.semantic_frame);
  const domainPt = translateSemanticDomainPt(row);
  const adjunctPt = translateAdjunctPt(row.adjunct_type);
  const senseLabelPt = formatSenseLabelPt(row);

  const rawSurface = String(row.surface || '').trim();
  const lemma = String(row.lemma || '').trim();
  const normalized = String(row.normalized || '').trim();
  const isImplicit = !rawSurface || (rawSurface.startsWith('(') && rawSurface.endsWith(')'));
  const displaySurface = rawSurface
    || (lemma ? `(${lemma})` : (normalized ? `(${normalized})` : '—'));

  const glossInfo = formatGlossByDisplayMode(row.gloss_en);

  return {
    id: String(row.id || ''),
    canonicalId: canonicalRefKey(row.id),
    testament: String(row.testament || (isOT ? 'OT' : 'NT')),
    edition: String(row.edition || ''),
    book: Number(row.book) || 0,
    chapter: Number(row.chapter) || 0,
    verse: Number(row.verse) || 0,
    posIdx: Number(row.pos_idx) || 0,
    surface: displaySurface,
    rawSurface,
    isImplicit,
    normalized,
    lemma,
    translit: String(row.translit || ''),
    strong: String(row.strong || ''),
    strongExt: String(row.strong_ext || ''),
    pos: String(row.pos || ''),
    posPt: translatePosPt(row.pos),
    morph: String(row.morph || ''),
    morphPt: formatTokenMorphPt(row),
    stemOrTense: String(row.stem_or_tense || ''),
    stemOrTensePt: isOT
      ? (binyanMeta ? binyanMeta.label : '')
      : translateTensePt(row.stem_or_tense),
    binyanSummary: binyanMeta ? binyanMeta.summary : '',
    voice: String(row.voice || ''),
    voicePt: translateVoicePt(row.voice),
    mood: String(row.mood || ''),
    moodPt: translateMoodPt(row.mood),
    gramCase: String(row.gram_case || ''),
    gramCasePt: translateCaseOrStatePt(row.gram_case),
    person: String(row.person || ''),
    number: String(row.number || ''),
    gender: String(row.gender || ''),
    glossEn: glossInfo.orig,
    glossPt: glossInfo.pt,
    glossDisplay: glossInfo.display,
    glossSecondary: glossInfo.secondary,
    glossCombined: glossInfo.combined,
    glossDisplayMode: glossInfo.mode,
    senseId: String(row.sense_id || ''),
    senseNum: String(row.sense_num || ''),
    senseLabelPt,
    lnCode: String(row.ln_code || ''),
    domainCode: String(row.domain_code || ''),
    domainPt,
    coreDomain: String(row.core_domain || ''),
    contextualDomain: String(row.contextual_domain || ''),
    semanticFrame: String(row.semantic_frame || ''),
    frameEntries,
    subjRef: String(row.subj_ref || ''),
    participantRef: String(row.participant_ref || ''),
    ketivQere: String(row.ketiv_qere || ''),
    adjunctType: String(row.adjunct_type || ''),
    adjunctPt,
    synonymGroup: String(row.synonym_group || ''),
    quoteDepth: Number(row.quote_depth) || 0,
    resolvedRefs: [],
    participantKeys: [],
    participantColor: '',
    participantSoft: '',
    participantBorder: '',
    participantBadge: ''
  };
}

function enrichConditional(row) {
  const protasisText = cleanClauseJsonText(row.protasis_text);
  const apodosisText = cleanClauseJsonText(row.apodosis_text);
  const resolvedClass = inferConditionalClassFromGreek(row.cond_class, protasisText, apodosisText);
  const clsMeta = getConditionalMetaPt(resolvedClass);
  const rawTime = String(row.time_orientation || '');
  const rawForce = String(row.illocutionary_force || '');
  const noteInfo = formatConditionalNoteByDisplayMode(row.notes);

  return {
    id: Number(row.id) || 0,
    sourceId: String(row.source_id || ''),
    book: Number(row.book) || 0,
    chapter: Number(row.chapter) || 0,
    verseStart: Number(row.verse_start) || 0,
    verseEnd: Number(row.verse_end) || 0,
    refPt: row.verse_end > row.verse_start
      ? `${formatReference(row.book, row.chapter, row.verse_start)}–${row.verse_end}`
      : formatReference(row.book, row.chapter, row.verse_start),
    refLabel: String(row.ref_label || ''),
    condClass: clsMeta.id,
    classLabelPt: clsMeta.label,
    classShortPt: clsMeta.shortLabel,
    classColor: clsMeta.color,
    translationHintPt: clsMeta.translationHint,
    explanationPt: clsMeta.explanation,
    probability: String(row.probability || ''),
    timeOrientation: rawTime,
    timeOrientationPt: translateConditionalTimePt(rawTime),
    illocutionaryForce: rawForce,
    illocutionaryForcePt: translateConditionalIllocutionPt(rawForce),
    protasisTokenIds: safeJsonParse(row.protasis_token_ids, []),
    apodosisTokenIds: safeJsonParse(row.apodosis_token_ids, []),
    protasisText,
    apodosisText,
    notes: noteInfo.orig,
    notesPurePt: noteInfo.pt,
    notesPt: noteInfo.display,
    notesSecondary: noteInfo.secondary,
    notesCombined: noteInfo.combined,
    notesDisplayMode: noteInfo.mode
  };
}

function enrichNonConditional(row) {
  const catInfo = formatConditionalNoteByDisplayMode(row.category);
  const noteInfo = formatConditionalNoteByDisplayMode(row.notes);
  return {
    id: Number(row.id) || 0,
    sourceId: String(row.source_id || ''),
    book: Number(row.book) || 0,
    chapter: Number(row.chapter) || 0,
    verseStart: Number(row.verse_start) || 0,
    verseEnd: Number(row.verse_end) || 0,
    refPt: formatReference(row.book, row.chapter, row.verse_start),
    category: catInfo.orig,
    categoryPrimary: catInfo.display,
    categorySecondary: catInfo.secondary,
    categoryPt: catInfo.combined,
    tokenIds: safeJsonParse(row.token_ids, []),
    greekText: cleanClauseJsonText(row.greek_text),
    notes: noteInfo.orig,
    notesPurePt: noteInfo.pt,
    notesPt: noteInfo.display,
    notesSecondary: noteInfo.secondary,
    notesCombined: noteInfo.combined,
    notesDisplayMode: noteInfo.mode
  };
}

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

async function resolveVerseReferencesMap(tokens, edition) {
  const refLookup = new Map();

  const registerLocal = (tok) => {
    const rec = {
      id: tok.id,
      canonicalKey: canonicalRefKey(tok.id),
      book: tok.book,
      chapter: tok.chapter,
      verse: tok.verse,
      surface: tok.surface,
      lemma: tok.lemma,
      glossEn: tok.glossEn,
      glossDisplay: tok.glossCombined || tok.glossDisplay,
      refPt: formatReference(tok.book, tok.chapter, tok.verse)
    };
    refLookup.set(tok.id, rec);
    if (rec.canonicalKey) refLookup.set(rec.canonicalKey, rec);
    if (rec.canonicalKey.length === 12) {
      refLookup.set(rec.canonicalKey.slice(0, 11), rec);
    }
  };

  for (const tok of tokens) {
    registerLocal(tok);
  }

  const missingRawIds = new Set();
  for (const tok of tokens) {
    const rawList = [
      ...(tok.participantRef ? tok.participantRef.split(/[\s,;|]+/) : []),
      ...(tok.subjRef ? tok.subjRef.split(/[\s,;|]+/) : [])
    ];
    for (const fe of tok.frameEntries || []) {
      if (Array.isArray(fe.targetRefs)) {
        for (const r of fe.targetRefs) rawList.push(r);
      } else if (fe.targetRef) {
        rawList.push(fe.targetRef);
      }
    }
    for (const r of rawList) {
      const clean = String(r || '').trim();
      if (!clean || isUnspecifiedSentinelRef(clean)) continue;
      const ck = canonicalRefKey(clean);
      if (!ck) continue;
      if (!refLookup.has(clean) && !refLookup.has(ck)) {
        missingRawIds.add(clean);
      }
    }
  }

  if (missingRawIds.size > 0) {
    const candidateIds = new Set();
    for (const rawId of missingRawIds) {
      for (const cand of expandIdLookupCandidates(rawId)) {
        candidateIds.add(cand);
      }
    }

    const candArray = Array.from(candidateIds).slice(0, 240);
    if (candArray.length > 0) {
      const ph = candArray.map(() => '?').join(',');
      const rows = await runQuery(
        `SELECT id, book, chapter, verse, surface, lemma, normalized, gloss_en
         FROM tokens
         WHERE edition = ? AND id IN (${ph})`,
        [edition, ...candArray]
      );
      for (const r of rows) {
        const rawSurf = String(r.surface || '').trim();
        const lem = String(r.lemma || '').trim();
        const norm = String(r.normalized || '').trim();
        const surf = rawSurf || (lem ? `(${lem})` : (norm ? `(${norm})` : ''));
        const gInfo = formatGlossByDisplayMode(r.gloss_en);
        const rec = {
          id: String(r.id || ''),
          canonicalKey: canonicalRefKey(r.id),
          book: Number(r.book) || 0,
          chapter: Number(r.chapter) || 0,
          verse: Number(r.verse) || 0,
          surface: surf,
          lemma: lem,
          glossEn: gInfo.orig,
          glossDisplay: gInfo.combined,
          refPt: formatReference(r.book, r.chapter, r.verse)
        };
        refLookup.set(rec.id, rec);
        if (rec.canonicalKey) refLookup.set(rec.canonicalKey, rec);
        if (rec.canonicalKey.length === 12 && !refLookup.has(rec.canonicalKey.slice(0, 11))) {
          refLookup.set(rec.canonicalKey.slice(0, 11), rec);
        }
      }
    }
  }

  return refLookup;
}

function describeResolvedRef(rawId, refLookup, currentBcv) {
  const clean = String(rawId || '').trim();
  if (isUnspecifiedSentinelRef(clean)) {
    return {
      rawId: clean,
      canonicalKey: '',
      resolved: true,
      isUnspecified: true,
      surface: '',
      glossEn: '',
      glossDisplay: '',
      book: 0,
      chapter: 0,
      verse: 0,
      refPt: '',
      sameVerse: true,
      displayName: 'Implícito / Não especificado'
    };
  }

  const ck = canonicalRefKey(clean);
  const hit = refLookup.get(clean) || refLookup.get(ck) || (ck.length === 12 ? refLookup.get(ck.slice(0, 11)) : null);

  if (hit) {
    const sameVerse = hit.book === currentBcv.book && hit.chapter === currentBcv.chapter && hit.verse === currentBcv.verse;
    const wordPart = hit.surface || hit.lemma || '';
    const gDisp = hit.glossDisplay || formatGlossByDisplayMode(hit.glossEn).combined;
    const glossPart = gDisp ? `"${gDisp}"` : '';
    const displayName = [wordPart, glossPart].filter(Boolean).join(' ') || hit.refPt;
    return {
      rawId: clean,
      canonicalKey: ck || clean,
      resolved: true,
      isUnspecified: false,
      surface: wordPart,
      glossEn: hit.glossEn,
      glossDisplay: gDisp,
      book: hit.book,
      chapter: hit.chapter,
      verse: hit.verse,
      refPt: sameVerse ? `v. ${hit.verse}` : hit.refPt,
      sameVerse,
      displayName
    };
  }

  const coords = parseMaculaIdCoords(clean);
  if (coords) {
    const sameVerse = coords.book === currentBcv.book && coords.chapter === currentBcv.chapter && coords.verse === currentBcv.verse;
    const refPt = formatReference(coords.book, coords.chapter, coords.verse);
    return {
      rawId: clean,
      canonicalKey: ck || clean,
      resolved: false,
      isUnspecified: false,
      surface: '',
      glossEn: '',
      glossDisplay: '',
      book: coords.book,
      chapter: coords.chapter,
      verse: coords.verse,
      refPt: sameVerse ? `v. ${coords.verse}` : refPt,
      sameVerse,
      displayName: sameVerse ? `Palavra #${coords.wordPos} (neste versículo)` : `${refPt} (palavra #${coords.wordPos})`
    };
  }

  return {
    rawId: clean,
    canonicalKey: ck || clean,
    resolved: false,
    isUnspecified: false,
    surface: clean,
    glossEn: '',
    glossDisplay: '',
    book: 0,
    chapter: 0,
    verse: 0,
    refPt: '',
    sameVerse: true,
    displayName: clean
  };
}

function buildColoredParticipantsAndFrames(tokens, refLookup, currentBcv) {
  const participantMap = new Map();

  const ensureParticipant = (rawId) => {
    if (isUnspecifiedSentinelRef(rawId)) return null;
    const ck = canonicalRefKey(rawId);
    if (!ck) return null;
    let grp = participantMap.get(ck);
    if (!grp) {
      const info = describeResolvedRef(rawId, refLookup, currentBcv);
      if (info.isUnspecified) return null;
      grp = {
        refId: ck,
        rawId: String(rawId || '').trim(),
        badgeTag: '',
        color: '',
        softColor: '',
        borderColor: '',
        displayName: info.displayName,
        surface: info.surface,
        glossEn: info.glossEn,
        glossDisplay: info.glossDisplay,
        originRefPt: info.refPt,
        sameVerse: info.sameVerse,
        originBook: info.book,
        originChapter: info.chapter,
        originVerse: info.verse,
        tokenIds: [],
        surfaces: [],
        glosses: []
      };
      participantMap.set(ck, grp);
    }
    return grp;
  };

  for (const tok of tokens) {
    const refs = [
      ...(tok.participantRef ? tok.participantRef.split(/[\s,;|]+/) : []),
      ...(tok.subjRef ? tok.subjRef.split(/[\s,;|]+/) : [])
    ].map((s) => s.trim()).filter(Boolean);

    const tokGlossText = tok.glossCombined || tok.glossDisplay;

    for (const r of refs) {
      const grp = ensureParticipant(r);
      if (!grp) continue;
      if (!grp.tokenIds.includes(tok.id)) {
        grp.tokenIds.push(tok.id);
        if (tok.surface) grp.surfaces.push(tok.surface);
        if (tokGlossText && !grp.glosses.includes(tokGlossText)) {
          grp.glosses.push(tokGlossText);
        }
      }
      if (grp.sameVerse) {
        const originTok = tokens.find((t) => canonicalRefKey(t.id) === grp.refId);
        if (originTok && !grp.tokenIds.includes(originTok.id)) {
          grp.tokenIds.push(originTok.id);
        }
      }
    }

    for (const fe of tok.frameEntries || []) {
      const tRefs = Array.isArray(fe.targetRefs) && fe.targetRefs.length
        ? fe.targetRefs
        : (fe.targetRef ? [fe.targetRef] : []);
      for (const r of tRefs) {
        const grp = ensureParticipant(r);
        if (!grp) continue;
        if (grp.sameVerse) {
          const originTok = tokens.find((t) => canonicalRefKey(t.id) === grp.refId);
          if (originTok && !grp.tokenIds.includes(originTok.id)) {
            grp.tokenIds.push(originTok.id);
          }
        }
      }
    }
  }

  const participants = Array.from(participantMap.values())
    .sort((a, b) => b.tokenIds.length - a.tokenIds.length);

  participants.forEach((p, idx) => {
    const pal = getParticipantColor(idx);
    p.badgeTag = `P${idx + 1}`;
    p.color = pal.color;
    p.softColor = pal.soft;
    p.borderColor = pal.border;
  });

  for (const tok of tokens) {
    const rawRefs = [
      ...(tok.participantRef ? tok.participantRef.split(/[\s,;|]+/) : []),
      ...(tok.subjRef ? tok.subjRef.split(/[\s,;|]+/) : [])
    ].map((s) => s.trim()).filter(Boolean);

    const seenKeys = new Set();
    const resolvedRefs = [];

    for (const r of rawRefs) {
      if (isUnspecifiedSentinelRef(r)) {
        if (!seenKeys.has('__unspecified__')) {
          seenKeys.add('__unspecified__');
          resolvedRefs.push({
            refKey: '',
            badgeTag: '',
            isUnspecified: true,
            color: '#64748b',
            softColor: 'rgba(100, 116, 139, 0.12)',
            borderColor: 'rgba(100, 116, 139, 0.42)',
            displayName: 'Implícito / Não especificado',
            originRefPt: '',
            sameVerse: true,
            book: 0,
            chapter: 0,
            verse: 0
          });
        }
        continue;
      }

      const ck = canonicalRefKey(r);
      if (!ck || seenKeys.has(ck)) continue;
      seenKeys.add(ck);
      const grp = participantMap.get(ck);
      if (grp) {
        resolvedRefs.push({
          refKey: grp.refId,
          badgeTag: grp.badgeTag,
          isUnspecified: false,
          color: grp.color,
          softColor: grp.softColor,
          borderColor: grp.borderColor,
          displayName: grp.displayName,
          originRefPt: grp.originRefPt,
          sameVerse: grp.sameVerse,
          book: grp.originBook,
          chapter: grp.originChapter,
          verse: grp.originVerse
        });
      }
    }

    const linkedGroups = participants.filter((p) => p.tokenIds.includes(tok.id));
    tok.resolvedRefs = resolvedRefs;
    tok.participantKeys = linkedGroups.map((p) => p.refId);
    if (linkedGroups.length) {
      tok.participantColor = linkedGroups[0].color;
      tok.participantSoft = linkedGroups[0].softColor;
      tok.participantBorder = linkedGroups[0].borderColor;
      tok.participantBadge = linkedGroups[0].badgeTag;
    }
  }

  const frameRelations = [];
  for (const tok of tokens) {
    if (!tok.frameEntries || !tok.frameEntries.length) continue;
    const args = [];
    for (const fe of tok.frameEntries) {
      const tRefs = Array.isArray(fe.targetRefs) && fe.targetRefs.length
        ? fe.targetRefs
        : (fe.targetRef ? [fe.targetRef] : []);

      const targets = tRefs.map((r) => {
        if (isUnspecifiedSentinelRef(r)) {
          return {
            refKey: '',
            badgeTag: '',
            isUnspecified: true,
            color: '#64748b',
            softColor: 'rgba(100, 116, 139, 0.12)',
            borderColor: 'rgba(100, 116, 139, 0.42)',
            displayName: 'Implícito / Não especificado',
            surface: '',
            glossEn: '',
            glossDisplay: '',
            originRefPt: '',
            sameVerse: true
          };
        }

        const ck = canonicalRefKey(r);
        const grp = participantMap.get(ck);
        if (grp) {
          return {
            refKey: grp.refId,
            badgeTag: grp.badgeTag,
            isUnspecified: false,
            color: grp.color,
            softColor: grp.softColor,
            borderColor: grp.borderColor,
            displayName: grp.displayName,
            surface: grp.surface,
            glossEn: grp.glossEn,
            glossDisplay: grp.glossDisplay,
            originRefPt: grp.originRefPt,
            sameVerse: grp.sameVerse
          };
        }
        const info = describeResolvedRef(r, refLookup, currentBcv);
        return {
          refKey: info.canonicalKey,
          badgeTag: '',
          isUnspecified: Boolean(info.isUnspecified),
          color: '#64748b',
          softColor: 'rgba(100, 116, 139, 0.12)',
          borderColor: 'rgba(100, 116, 139, 0.45)',
          displayName: info.displayName,
          surface: info.surface,
          glossEn: info.glossEn,
          glossDisplay: info.glossDisplay,
          originRefPt: info.refPt,
          sameVerse: info.sameVerse
        };
      });

      const primary = targets[0] || null;
      args.push({
        roleKey: fe.roleKey,
        rolePt: fe.rolePt,
        targetRef: isUnspecifiedSentinelRef(fe.targetRef) ? '' : fe.targetRef,
        targetSurface: primary ? primary.surface : '',
        targetGlossEn: primary ? primary.glossEn : '',
        targetGlossDisplay: primary ? primary.glossDisplay : '',
        targets
      });
    }

    frameRelations.push({
      predicateTokenId: tok.id,
      predicateSurface: tok.surface,
      predicateLemma: tok.lemma,
      predicateGlossEn: tok.glossEn,
      predicateGlossDisplay: tok.glossCombined || tok.glossDisplay,
      predicateMorphPt: tok.morphPt,
      arguments: args
    });
  }

  return { participants, frameRelations };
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

export async function searchMaculaOccurrences({
  strong = '',
  lemma = '',
  senseId = '',
  lnCode = '',
  domainCode = '',
  book = 0,
  testament = '',
  edition = '',
  limit = 120
} = {}) {
  await initMaculaPtCache();
  const clauses = [];
  const params = [];

  if (edition) {
    clauses.push('edition = ?');
    params.push(String(edition).toUpperCase());
  } else if (testament === 'OT' || (book > 0 && book <= 39)) {
    clauses.push("edition = 'WLC'");
  } else if (testament === 'NT' || book >= 40) {
    clauses.push("edition = 'SBLGNT'");
  } else {
    clauses.push("edition IN ('WLC', 'SBLGNT')");
  }

  if (book >= 1 && book <= 66) {
    clauses.push('book = ?');
    params.push(Number(book));
  }
  if (strong) {
    clauses.push('strong = ?');
    params.push(String(strong).trim().toUpperCase());
  }
  if (lemma) {
    clauses.push('lemma = ?');
    params.push(String(lemma).trim());
  }
  if (senseId) {
    clauses.push('sense_id = ?');
    params.push(String(senseId).trim());
  }
  if (lnCode) {
    clauses.push('ln_code = ?');
    params.push(String(lnCode).trim());
  }
  if (domainCode) {
    clauses.push('domain_code LIKE ?');
    params.push(`${String(domainCode).trim()}%`);
  }

  if (clauses.length <= 1) return [];

  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 120));
  const rows = await runQuery(
    `SELECT id, testament, edition, book, chapter, verse, pos_idx, surface, normalized, lemma, translit,
            strong, pos, morph, stem_or_tense, voice, mood, gram_case, person, number, gender,
            gloss_en, sense_id, sense_num, ln_code, domain_code
     FROM tokens
     WHERE ${clauses.join(' AND ')}
     ORDER BY book ASC, chapter ASC, verse ASC, pos_idx ASC
     LIMIT ?`,
    [...params, safeLimit]
  );

  return rows.map((r) => ({
    ...enrichToken(r),
    refPt: formatReference(r.book, r.chapter, r.verse)
  }));
}

export async function getGreekSynonymsForLemma(lemma) {
  await initMaculaPtCache();
  const clean = String(lemma || '').trim();
  if (!clean) return { lemma: '', groups: [], members: [] };

  const groupRows = await runQuery(
    'SELECT DISTINCT group_id FROM greek_synonyms WHERE lemma = ?',
    [clean]
  );
  if (!groupRows.length) {
    return { lemma: clean, groups: [], members: [] };
  }

  const groupIds = groupRows.map((g) => String(g.group_id));
  const ph = groupIds.map(() => '?').join(',');
  const memberRows = await runQuery(
    `SELECT group_id, lemma, strong, gloss_en, notes
     FROM greek_synonyms
     WHERE group_id IN (${ph})
     ORDER BY group_id ASC, lemma ASC`,
    groupIds
  );

  const uniqueLemmas = Array.from(new Set(memberRows.map((m) => String(m.lemma)).filter(Boolean)));
  const freqByLemma = new Map();
  if (uniqueLemmas.length) {
    const lPh = uniqueLemmas.map(() => '?').join(',');
    const freqRows = await runQuery(
      `SELECT lemma, COUNT(*) AS cnt
       FROM tokens
       WHERE edition = 'SBLGNT' AND lemma IN (${lPh})
       GROUP BY lemma`,
      uniqueLemmas
    );
    for (const f of freqRows) {
      freqByLemma.set(String(f.lemma), Number(f.cnt) || 0);
    }
  }

  return {
    lemma: clean,
    groups: groupIds,
    members: memberRows.map((m) => {
      const gInfo = formatGlossByDisplayMode(m.gloss_en);
      return {
        groupId: String(m.group_id || ''),
        lemma: String(m.lemma || ''),
        strong: String(m.strong || ''),
        glossEn: gInfo.orig,
        glossDisplay: gInfo.combined,
        notes: String(m.notes || ''),
        ntCount: freqByLemma.get(String(m.lemma)) || 0
      };
    })
  };
}

export async function getSemanticDomainProfile({ books = [], limit = 25 } = {}) {
  const validBooks = Array.isArray(books) ? books.map(sanitizeBook).filter(Boolean) : [];
  if (!validBooks.length) return [];

  const ph = validBooks.map(() => '?').join(',');
  const safeLimit = Math.max(5, Math.min(93, Number(limit) || 25));
  const isOTOnly = validBooks.every((b) => b <= 39);
  const isNTOnly = validBooks.every((b) => b >= 40);

  if (isNTOnly) {
    const rows = await runQuery(
      `SELECT CAST(ln_code AS INTEGER) AS dom_num, COUNT(*) AS cnt
       FROM tokens
       WHERE edition = 'SBLGNT' AND book IN (${ph})
         AND ln_code IS NOT NULL AND ln_code != ''
       GROUP BY dom_num
       HAVING dom_num BETWEEN 1 AND 93
       ORDER BY cnt DESC
       LIMIT ?`,
      [...validBooks, safeLimit]
    );
    return rows.map((r) => {
      const code = String(r.dom_num);
      return {
        system: 'Louw-Nida',
        code,
        labelPt: translateLouwNidaDomainPt(code),
        count: Number(r.cnt) || 0
      };
    });
  }

  if (isOTOnly) {
    const rows = await runQuery(
      `SELECT SUBSTR(domain_code, 1, 6) AS dom_code, COUNT(*) AS cnt
       FROM tokens
       WHERE edition = 'WLC' AND book IN (${ph})
         AND domain_code IS NOT NULL AND domain_code != ''
       GROUP BY dom_code
       ORDER BY cnt DESC
       LIMIT ?`,
      [...validBooks, safeLimit]
    );
    return rows.map((r) => {
      const code = String(r.dom_code || '').trim();
      return {
        system: 'SDBH',
        code,
        labelPt: translateSdbhDomainPt(code) || 'Domínio SDBH',
        count: Number(r.cnt) || 0
      };
    });
  }

  const otBooks = validBooks.filter((b) => b <= 39);
  const ntBooks = validBooks.filter((b) => b >= 40);
  const [otList, ntList] = await Promise.all([
    otBooks.length ? getSemanticDomainProfile({ books: otBooks, limit: safeLimit }) : Promise.resolve([]),
    ntBooks.length ? getSemanticDomainProfile({ books: ntBooks, limit: safeLimit }) : Promise.resolve([])
  ]);
  return [...otList, ...ntList].sort((a, b) => b.count - a.count).slice(0, safeLimit);
}

export async function getGrammarProfile({ book = 45 } = {}) {
  const b = sanitizeBook(book);
  if (!b) return { book: 0, testament: 'NT', items: [], indicativeVsImperative: [] };

  if (b <= 39) {
    const rows = await runQuery(
      `SELECT stem_or_tense AS stem, COUNT(*) AS cnt
       FROM tokens
       WHERE edition = 'WLC' AND book = ? AND LOWER(pos) IN ('verb', 'v')
         AND stem_or_tense IS NOT NULL AND stem_or_tense != ''
       GROUP BY stem_or_tense
       ORDER BY cnt DESC`,
      [b]
    );
    return {
      book: b,
      bookName: getBookName(b),
      testament: 'OT',
      items: rows.map((r) => {
        const meta = translateBinyanPt(r.stem);
        return {
          key: String(r.stem || ''),
          labelPt: meta ? meta.label : String(r.stem || ''),
          summary: meta ? meta.summary : '',
          count: Number(r.cnt) || 0
        };
      }),
      indicativeVsImperative: []
    };
  }

  const [moodRows, chMoodRows, tenseRows, voiceRows] = await Promise.all([
    runQuery(
      `SELECT mood, COUNT(*) AS cnt
       FROM tokens
       WHERE edition = 'SBLGNT' AND book = ? AND mood IS NOT NULL AND mood != ''
       GROUP BY mood
       ORDER BY cnt DESC`,
      [b]
    ),
    runQuery(
      `SELECT chapter,
              SUM(CASE WHEN LOWER(mood) IN ('indicative', 'ind') THEN 1 ELSE 0 END) AS indicative_cnt,
              SUM(CASE WHEN LOWER(mood) IN ('imperative', 'impv', 'imp') THEN 1 ELSE 0 END) AS imperative_cnt
       FROM tokens
       WHERE edition = 'SBLGNT' AND book = ? AND mood IS NOT NULL AND mood != ''
       GROUP BY chapter
       ORDER BY chapter ASC`,
      [b]
    ),
    runQuery(
      `SELECT stem_or_tense AS tense, COUNT(*) AS cnt
       FROM tokens
       WHERE edition = 'SBLGNT' AND book = ? AND stem_or_tense IS NOT NULL AND stem_or_tense != ''
       GROUP BY stem_or_tense
       ORDER BY cnt DESC`,
      [b]
    ),
    runQuery(
      `SELECT voice, COUNT(*) AS cnt
       FROM tokens
       WHERE edition = 'SBLGNT' AND book = ? AND voice IS NOT NULL AND voice != ''
       GROUP BY voice
       ORDER BY cnt DESC`,
      [b]
    )
  ]);

  return {
    book: b,
    bookName: getBookName(b),
    testament: 'NT',
    items: moodRows.map((r) => ({
      key: String(r.mood || ''),
      labelPt: translateMoodPt(r.mood),
      count: Number(r.cnt) || 0
    })),
    tenses: tenseRows.map((r) => ({
      key: String(r.tense || ''),
      labelPt: translateTensePt(r.tense),
      count: Number(r.cnt) || 0
    })),
    voices: voiceRows.map((r) => ({
      key: String(r.voice || ''),
      labelPt: translateVoicePt(r.voice),
      count: Number(r.cnt) || 0
    })),
    indicativeVsImperative: chMoodRows.map((r) => ({
      chapter: Number(r.chapter) || 1,
      indicative: Number(r.indicative_cnt) || 0,
      imperative: Number(r.imperative_cnt) || 0
    }))
  };
}

export async function getNtConditionalsInScope({ books = [], condClass = 'all', limit = 200 } = {}) {
  await initMaculaPtCache();
  const clauses = [];
  const params = [];

  const validBooks = Array.isArray(books) ? books.map(sanitizeBook).filter((b) => b >= 40) : [];
  if (validBooks.length) {
    clauses.push(`book IN (${validBooks.map(() => '?').join(',')})`);
    params.push(...validBooks);
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 200));

  const fetchLimit = condClass && condClass !== 'all' ? Math.min(1200, safeLimit * 3) : safeLimit;
  const rows = await runQuery(
    `SELECT * FROM nt_conditionals
     ${whereSql}
     ORDER BY book ASC, chapter ASC, verse_start ASC
     LIMIT ?`,
    [...params, fetchLimit]
  );

  const enriched = rows.map(enrichConditional);
  if (condClass && condClass !== 'all') {
    return enriched.filter((c) => c.condClass === String(condClass)).slice(0, safeLimit);
  }
  return enriched.slice(0, safeLimit);
}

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

export async function getEditionDiffsInScope({ book = 0, chapter = 0, limit = 150 } = {}) {
  const clauses = [];
  const params = [];
  const b = sanitizeBook(book);
  if (b >= 40) {
    clauses.push('book = ?');
    params.push(b);
    if (chapter > 0) {
      clauses.push('chapter = ?');
      params.push(sanitizePosInt(chapter, 1));
    }
  }
  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 150));

  const rows = await runQuery(
    `SELECT * FROM edition_diffs
     ${whereSql}
     ORDER BY book ASC, chapter ASC, verse ASC
     LIMIT ?`,
    [...params, safeLimit]
  );

  return rows.map((d) => {
    const rawKind = String(d.diff_kind || 'wording');
    return {
      book: Number(d.book) || 0,
      chapter: Number(d.chapter) || 0,
      verse: Number(d.verse) || 0,
      refPt: formatReference(d.book, d.chapter, d.verse),
      sblgntText: String(d.sblgnt_text || ''),
      n1904Text: String(d.n1904_text || ''),
      sblgntOnly: safeJsonParse(d.sblgnt_only, []),
      n1904Only: safeJsonParse(d.n1904_only, []),
      diffKind: translateDiffKindPt(rawKind),
      diffKindRaw: rawKind
    };
  });
}

function groupEnrichedTokensByLemma(enrichedTokens) {
  const byKey = new Map();
  for (const t of enrichedTokens) {
    const baseLemma = String(t.lemma || t.normalized || t.surface || '').trim();
    const key = `${baseLemma.toLowerCase()}|${String(t.strong || '').toUpperCase()}`;
    let entry = byKey.get(key);
    if (!entry) {
      entry = {
        key,
        testament: t.testament,
        edition: t.edition,
        lemma: baseLemma || t.surface,
        surface: t.surface,
        translit: t.translit,
        strong: t.strong,
        posPt: t.posPt,
        morphPt: t.morphPt,
        stemOrTensePt: t.stemOrTensePt,
        binyanSummary: t.binyanSummary,
        voicePt: t.voicePt,
        moodPt: t.moodPt,
        glossDisplay: t.glossDisplay,
        glossSecondary: t.glossSecondary,
        glossEn: t.glossEn,
        domainPt: t.domainPt,
        lnCode: t.lnCode,
        domainCode: t.domainCode,
        senseLabelPt: t.senseLabelPt,
        count: 0,
        occurrences: []
      };
      byKey.set(key, entry);
    }
    entry.count++;
    if (!entry.translit && t.translit) entry.translit = t.translit;
    if (!entry.glossDisplay && t.glossDisplay) entry.glossDisplay = t.glossDisplay;
    if (!entry.senseLabelPt && t.senseLabelPt) entry.senseLabelPt = t.senseLabelPt;
    if (entry.occurrences.length < 120) {
      entry.occurrences.push(t);
    }
  }
  return Array.from(byKey.values()).sort((a, b) => b.count - a.count || a.lemma.localeCompare(b.lemma));
}

export async function getSemanticDomainItemsInScope({
  books = [],
  system = 'Louw-Nida',
  code = '',
  limit = 600
} = {}) {
  await initMaculaPtCache();
  const validBooks = Array.isArray(books) ? books.map(sanitizeBook).filter(Boolean) : [];
  const cleanCode = String(code || '').trim();
  if (!validBooks.length || !cleanCode) {
    return { totalCount: 0, words: [], occurrences: [] };
  }

  const safeLimit = Math.max(20, Math.min(2500, Number(limit) || 600));
  const isSdbh = String(system || '').toUpperCase() === 'SDBH';
  const filteredBooks = isSdbh
    ? validBooks.filter((b) => b <= 39)
    : validBooks.filter((b) => b >= 40);
  if (!filteredBooks.length) {
    return { totalCount: 0, words: [], occurrences: [] };
  }

  const ph = filteredBooks.map(() => '?').join(',');
  let rows = [];
  let totalCount = 0;

  if (isSdbh) {
    const likeCode = `${cleanCode}%`;
    const [cntRows, tokRows] = await Promise.all([
      runQuery(
        `SELECT COUNT(*) AS cnt
         FROM tokens
         WHERE edition = 'WLC' AND book IN (${ph})
           AND domain_code IS NOT NULL AND domain_code != ''
           AND domain_code LIKE ?`,
        [...filteredBooks, likeCode]
      ),
      runQuery(
        `SELECT id, testament, edition, book, chapter, verse, pos_idx, surface, normalized, lemma, translit,
                strong, pos, morph, stem_or_tense, voice, mood, gram_case, person, number, gender,
                gloss_en, sense_id, sense_num, ln_code, domain_code, core_domain, contextual_domain
         FROM tokens
         WHERE edition = 'WLC' AND book IN (${ph})
           AND domain_code IS NOT NULL AND domain_code != ''
           AND domain_code LIKE ?
         ORDER BY book ASC, chapter ASC, verse ASC, pos_idx ASC
         LIMIT ?`,
        [...filteredBooks, likeCode, safeLimit]
      )
    ]);
    totalCount = Number(cntRows && cntRows[0] && cntRows[0].cnt) || 0;
    rows = tokRows;
  } else {
    const domNum = Math.trunc(Number(cleanCode));
    if (!Number.isFinite(domNum) || domNum < 1 || domNum > 93) {
      return { totalCount: 0, words: [], occurrences: [] };
    }
    const [cntRows, tokRows] = await Promise.all([
      runQuery(
        `SELECT COUNT(*) AS cnt
         FROM tokens
         WHERE edition = 'SBLGNT' AND book IN (${ph})
           AND ln_code IS NOT NULL AND ln_code != ''
           AND CAST(ln_code AS INTEGER) = ?`,
        [...filteredBooks, domNum]
      ),
      runQuery(
        `SELECT id, testament, edition, book, chapter, verse, pos_idx, surface, normalized, lemma, translit,
                strong, pos, morph, stem_or_tense, voice, mood, gram_case, person, number, gender,
                gloss_en, sense_id, sense_num, ln_code, domain_code, core_domain, contextual_domain
         FROM tokens
         WHERE edition = 'SBLGNT' AND book IN (${ph})
           AND ln_code IS NOT NULL AND ln_code != ''
           AND CAST(ln_code AS INTEGER) = ?
         ORDER BY book ASC, chapter ASC, verse ASC, pos_idx ASC
         LIMIT ?`,
        [...filteredBooks, domNum, safeLimit]
      )
    ]);
    totalCount = Number(cntRows && cntRows[0] && cntRows[0].cnt) || 0;
    rows = tokRows;
  }

  const occurrences = rows.map((r) => ({
    ...enrichToken(r),
    refPt: formatReference(r.book, r.chapter, r.verse)
  }));
  const words = groupEnrichedTokensByLemma(occurrences);

  return {
    totalCount: totalCount || occurrences.length,
    words,
    occurrences
  };
}

export async function getGrammarItemsInScope({
  book = 45,
  kind = 'tense',
  value = '',
  chapter = 0,
  limit = 600
} = {}) {
  await initMaculaPtCache();
  const b = sanitizeBook(book);
  if (!b) return { totalCount: 0, words: [], occurrences: [] };

  const safeLimit = Math.max(20, Math.min(2500, Number(limit) || 600));
  const cleanVal = String(value || '').trim();
  const edition = b <= 39 ? 'WLC' : 'SBLGNT';
  let whereSql = '';
  let params = [];

  if (kind === 'binyan' && b <= 39 && cleanVal) {
    whereSql = `edition = 'WLC' AND book = ? AND LOWER(pos) IN ('verb', 'v') AND stem_or_tense = ?`;
    params = [b, cleanVal];
  } else if (kind === 'tense' && b >= 40 && cleanVal) {
    whereSql = `edition = 'SBLGNT' AND book = ? AND stem_or_tense = ?`;
    params = [b, cleanVal];
  } else if (kind === 'voice' && b >= 40 && cleanVal) {
    whereSql = `edition = 'SBLGNT' AND book = ? AND voice = ?`;
    params = [b, cleanVal];
  } else if (kind === 'chapter_mood' && b >= 40 && Number(chapter) > 0) {
    whereSql = `edition = 'SBLGNT' AND book = ? AND chapter = ? AND LOWER(mood) IN ('indicative', 'ind', 'imperative', 'impv', 'imp')`;
    params = [b, sanitizePosInt(chapter, 1)];
  } else if (kind === 'mood' && b >= 40 && cleanVal) {
    whereSql = `edition = 'SBLGNT' AND book = ? AND mood = ?`;
    params = [b, cleanVal];
  } else {
    return { totalCount: 0, words: [], occurrences: [] };
  }

  const [cntRows, tokRows] = await Promise.all([
    runQuery(`SELECT COUNT(*) AS cnt FROM tokens WHERE ${whereSql}`, params),
    runQuery(
      `SELECT id, testament, edition, book, chapter, verse, pos_idx, surface, normalized, lemma, translit,
              strong, pos, morph, stem_or_tense, voice, mood, gram_case, person, number, gender,
              gloss_en, sense_id, sense_num, ln_code, domain_code, core_domain, contextual_domain
       FROM tokens
       WHERE ${whereSql}
       ORDER BY book ASC, chapter ASC, verse ASC, pos_idx ASC
       LIMIT ?`,
      [...params, safeLimit]
    )
  ]);

  const totalCount = Number(cntRows && cntRows[0] && cntRows[0].cnt) || 0;
  const occurrences = tokRows.map((r) => ({
    ...enrichToken(r),
    refPt: formatReference(r.book, r.chapter, r.verse)
  }));
  const words = groupEnrichedTokensByLemma(occurrences);

  return {
    edition,
    totalCount: totalCount || occurrences.length,
    words,
    occurrences
  };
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
    lines.push(`(... +${bundle.tokens.length - sliced.length} token(s) omitido(s) por limite de contexto)`);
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

/**
 * Motor de Tradução em Lote (EN -> PT-BR) para:
 * - Clear-Bible (`macula_bible.db`: Falantes, Glosas AT/NT e Notas Condicionais NT)
 * - Septuaginta CenterBLC (`centerblc_lxx.db`: Glosas LXX por capítulo)
 * - STEPBible Tyndale House (`stepbible_data.db`: Glosas TAHOT/TAGNT e léxico TBESH/TBESG por capítulo)
 * - Motor genérico extensível para os demais bancos SQLite dos Grupos A, B e C (Blocos 22–30).
 *
 * Recursos garantidos (v5):
 * - Usa a chave gratuita do Gemini configurada em Configurações -> IA com cascata de fallback.
 * - Normaliza glosas (`/` e `\`) exatamente como os serviços de leitura, evitando chaves perdidas no cache.
 * - Sanitiza automaticamente saídas de glosas e respeita `CURATED_GLOSS_PT`.
 * - Suporta `forceRetranslate: true` para sobrescrever traduções antigas de um capítulo sem apagar o cache global.
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { hasGeminiApiKey, getGeminiConfig } from './gemini-config.js';
import { resolveGeminiRoute } from './gemini-router.js';
import { callGeminiGenerateContent } from './gemini-client.js';
import {
  getMaculaStatus,
  clearMaculaCache
} from '../formats/macula-service.js';
import {
  getInstalledExternalDb,
  queryExternalDbByPath,
  clearExternalDbsCache
} from '../formats/external-dbs-service.js';
import { clearStepBibleCache } from '../formats/stepbible-service.js';
import {
  parseRawSpeakerPayload,
  isSpeakerStaticallyTranslatedPt,
  isGlossCuratedPt,
  sanitizeCachedGlossPt
} from '../formats/macula-pt-labels.js';
import {
  initMaculaPtCache,
  hasCachedMaculaPt,
  saveMaculaPtEntries,
  getMaculaPtCacheStats
} from '../formats/macula-pt-cache.js';

export const MAX_SPEAKERS_PER_REQUEST = 80;
export const MAX_GLOSSES_PER_REQUEST = 80;
export const MAX_NOTES_PER_REQUEST = 25;

const INTER_BATCH_DELAY_MS = 1000;

let cachedTotalBibleGlosses = null;
let cachedTotalBibleGlossesDbPath = '';

let cachedTotalLxxGlosses = null;
let cachedTotalLxxGlossesDbPath = '';

let cachedTotalStepGlosses = null;
let cachedTotalStepGlossesDbPath = '';

const cachedTotalExternalGlossesMap = new Map();

function normalizeGlossCandidate(raw, { stripSlashes = false } = {}) {
  let s = String(raw || '');
  if (stripSlashes) {
    s = s.replace(/\s*[/\\]+\s*/g, ' ');
  }
  s = s.replace(/\s+/g, ' ').trim();
  if (!s || s === '-' || s === '—') return '';
  return s;
}

function invalidateAllGlossCaches() {
  clearMaculaCache();
  clearExternalDbsCache();
  clearStepBibleCache();
}

function sleepAbortable(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      const err = new Error('Tradução cancelada.');
      err.code = 'ABORTED';
      reject(err);
      return;
    }
    const timer = window.setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      const err = new Error('Tradução cancelada.');
      err.code = 'ABORTED';
      reject(err);
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function isRetryableQuotaOrServerError(err) {
  if (!err) return false;
  if (err.code === 'ABORTED' || err.code === 'NO_API_KEY') return false;
  return err.status === 429 || err.status === 503 || err.status === 500 || err.status === 404;
}

/**
 * Extrai o mapa `{"0": "tradução", ...}` da resposta do Gemini.
 * Mesmo se a resposta vier truncada no final, recupera todos os pares completos via regex.
 */
function extractJsonObjectFromText(rawText) {
  const clean = String(rawText || '')
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  if (!clean) return {};

  try {
    const parsed = JSON.parse(clean);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch (err) {
    // tenta extrair do primeiro '{' até o último '}'
  }

  const start = clean.indexOf('{');
  const end = clean.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const sliced = JSON.parse(clean.slice(start, end + 1));
      if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
        return sliced;
      }
    } catch (err) {
      // segue para recuperação tolerante a truncamento
    }
  }

  const recovered = {};
  const pairRegex = /"(\d+)"\s*:\s*"((?:\\.|[^"\\])*)"/g;
  let match;
  while ((match = pairRegex.exec(clean)) !== null) {
    const k = match[1];
    try {
      recovered[k] = JSON.parse(`"${match[2]}"`);
    } catch (e2) {
      recovered[k] = match[2].replace(/\\"/g, '"').replace(/\\n/g, ' ').trim();
    }
  }
  return recovered;
}

async function runMaculaQuery(sql, params = []) {
  const st = await getMaculaStatus();
  if (!st || !st.available || !st.path) return [];
  const res = await nativeBridge.queryMaculaDb(st.path, sql, params);
  return Array.isArray(res && res.rows) ? res.rows : [];
}

function buildSystemInstructionForBucket(bucket) {
  if (bucket === 'speaker') {
    return [
      'Você é um tradutor especializado em estudos bíblicos e exegese (Inglês -> Português do Brasil).',
      'Sua tarefa é traduzir em LOTE nomes e descrições de falantes bíblicos do conjunto Clear-Bible (speaker-quotations).',
      '',
      'Regras estritas:',
      '- Use a grafia bíblica consagrada em português brasileiro (ARA/ARC/NVI): ex. "someone like a son of man" -> "Alguém semelhante a um filho de homem"; "voice like a trumpet" -> "Voz como de trombeta"; "follower of Apollos" -> "Seguidor de Apolo"; "angel with the seven bowls" -> "Anjo com as sete taças"; "man born blind" -> "Homem cego de nascença".',
      '- Mantenha as traduções concisas e naturais (sem explicações extras nem comentários).',
      '- Se o item já estiver em português ou for um nome próprio que não muda, devolva-o capitalizado adequadamente.',
      '- OBRIGATÓRIO: inclua TODAS as chaves numéricas recebidas sem pular nenhuma.',
      '- Responda APENAS com um objeto JSON válido (ex.: {"0":"...","1":"..."}), sem texto antes ou depois.'
    ].join('\n');
  }

  if (bucket === 'gloss') {
    return [
      'Você é um tradutor especializado em interlineares bíblicos (Hebraico, Aramaico, Siríaco, Grego NT, Septuaginta LXX e STEPBible com glosas em inglês -> Português do Brasil).',
      'Sua tarefa é traduzir em LOTE glosas curtas para exibição em chips interlineares e árvores sintáticas.',
      '',
      'Regras estritas:',
      '- Mantenha a tradução MUITO concisa (1 a 4 palavras), fiel ao sentido interlinear bíblico.',
      '- Artigos definidos genéricos: "the" -> "o/a" e "(the)" -> "(o/a)" (NUNCA traduza "the" sozinho como "os").',
      '- Glosas compostas separadas por ponto e vírgula (comuns na Septuaginta LXX): traduza cada sentido mantendo "; " limpo, ex.: "and; even" -> "e; também"; "happen; become" -> "acontecer; tornar-se"; "talk; speak" -> "falar; dizer"; "direct; enjoin" -> "ordenar; mandar"; "lord; master" -> "Senhor; mestre"; "to; toward" -> "para; até"; "all; every" -> "todo; cada".',
      '- Glosas do STEPBible com colchetes explicativos (ex.: "[the] river of", "on [day] five", "in the fourth [month]", "[was] in among", "and it was"): traduza de forma natural mantendo os colchetes apenas quando indicarem palavra implícita, ex.: "o rio de", "no [dia] cinco", "no quarto [mês]", "[estava] no meio de", "e aconteceu".',
      '- Pontos usados em glosas hebraicas indicam palavras unidas — NUNCA mantenha ponto grudado na tradução em português: ex. "the.tent" -> "a tenda"; "of.Sinai" -> "do Sinai"; "on.[day]" -> "no [dia]" (NUNCA "no.[dia]"); "in.[the]" -> "no/na" (NUNCA "no[o]").',
      '- Use grafia bíblica brasileira rigorosa para nomes próprios (SEM erros ortográficos): "Moses" -> "Moisés"; "Yahweh" -> "YHWH"; "Israel" -> "Israel"; "Aaron" -> "Arão"; "Isaiah" -> "Isaías"; "Ezekiel" -> "Ezequiel"; "Kebar" -> "Quebar"; "Paul" -> "Paulo"; "Timothy" -> "Timóteo"; "Egypt" -> "Egito"; "Jerusalem" -> "Jerusalém".',
      '- OBRIGATÓRIO: inclua TODAS as chaves numéricas recebidas sem pular nenhuma.',
      '- Responda APENAS com um objeto JSON válido (ex.: {"0":"...","1":"..."}), sem texto antes ou depois.'
    ].join('\n');
  }

  return [
    'Você é um tradutor especializado em gramática grega, hebraica e exegese bíblica (Inglês -> Português do Brasil).',
    'Sua tarefa é traduzir em LOTE notas curtas e categorias gramaticais dos bancos acadêmicos bíblicos.',
    '',
    'Regras estritas:',
    '- Traduza termos técnicos com precisão acadêmica em português brasileiro (protasis -> prótase, apodosis -> apódose, counterfactual -> contrafactual/contrária ao fato, implied -> implícita, ellipsis -> elipse, rhetorical -> retórica, concession -> concessão, oath -> juramento).',
    '- Preserve referências bíblicas e palavras originais intactas.',
    '- Seja fiel, claro e conciso.',
    '- OBRIGATÓRIO: inclua TODAS as chaves numéricas recebidas sem pular nenhuma.',
    '- Responda APENAS com um objeto JSON válido (ex.: {"0":"...","1":"..."}), sem texto antes ou depois.'
  ].join('\n');
}

async function requestTranslationChunkFromGemini({
  bucket,
  items,
  systemInstruction,
  signal = null
}) {
  const cfg = getGeminiConfig();
  const indexedPayload = {};
  for (let i = 0; i < items.length; i++) {
    indexedPayload[String(i)] = items[i];
  }

  const userPrompt =
    `Traduza TODOS os ${items.length} itens abaixo para português do Brasil e responda somente com o objeto JSON {"0":"...", ...}:\n` +
    JSON.stringify(indexedPayload);

  const route = resolveGeminiRoute({
    userText: 'traduzir lote curto json pt-br',
    hasImages: false,
    studyMode: 'research',
    preferredSessionModel: '',
    excludedModels: []
  });

  const attemptChain = cfg.fallbackCascade
    ? [route.modelId, ...(Array.isArray(route.fallbackChain) ? route.fallbackChain : [])]
    : [route.modelId];

  let lastErr = null;
  for (const modelId of attemptChain) {
    if (signal && signal.aborted) {
      const abortErr = new Error('Tradução cancelada.');
      abortErr.code = 'ABORTED';
      throw abortErr;
    }
    try {
      const res = await callGeminiGenerateContent({
        modelId,
        systemInstruction,
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        functionDeclarations: [],
        enableGoogleSearch: false,
        thinkingLevel: 'LOW',
        maxOutputTokens: 8192,
        signal
      });
      return {
        modelId: res.modelId || modelId,
        map: extractJsonObjectFromText(res.text || '')
      };
    } catch (err) {
      lastErr = err;
      if (cfg.fallbackCascade && isRetryableQuotaOrServerError(err)) {
        continue;
      }
      throw err;
    }
  }

  throw lastErr || new Error('Todos os modelos gratuitos atingiram o limite no momento. O progresso já concluído foi salvo; tente novamente em instantes.');
}

async function runBatchedTranslation({
  bucket,
  uniqueTerms,
  batchSize,
  forceRetranslate = false,
  signal = null,
  onProgress = null
}) {
  if (!hasGeminiApiKey()) {
    throw new Error('Configure sua chave gratuita em Configurações → IA para traduzir os termos do Texto Original.');
  }

  await initMaculaPtCache();

  const pending = [];
  const seen = new Set();
  for (const raw of uniqueTerms) {
    const clean = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const low = clean.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    if (bucket === 'gloss' && isGlossCuratedPt(clean)) continue;
    if (!forceRetranslate && hasCachedMaculaPt(bucket, clean)) continue;
    pending.push(clean);
  }

  if (!pending.length) {
    return {
      bucket,
      totalPending: 0,
      translatedCount: 0,
      missingCount: 0,
      requestsUsed: 0,
      modelId: ''
    };
  }

  const systemInstruction = buildSystemInstructionForBucket(bucket);
  const totalBatches = Math.ceil(pending.length / batchSize);
  let translatedCount = 0;
  let requestsUsed = 0;
  let lastModelId = '';

  const normalizeTranslatedValue = (src, rawVal) => {
    const trimmed = String(rawVal || '').trim();
    if (!trimmed) return '';
    return bucket === 'gloss' ? sanitizeCachedGlossPt(trimmed, src) : trimmed;
  };

  for (let b = 0; b < totalBatches; b++) {
    if (signal && signal.aborted) {
      const abortErr = new Error('Tradução cancelada.');
      abortErr.code = 'ABORTED';
      throw abortErr;
    }

    const slice = pending.slice(b * batchSize, (b + 1) * batchSize);

    if (typeof onProgress === 'function') {
      onProgress({
        bucket,
        batchIndex: b + 1,
        totalBatches,
        itemsInBatch: slice.length,
        translatedSoFar: translatedCount,
        totalPending: pending.length
      });
    }

    const res = await requestTranslationChunkFromGemini({
      bucket,
      items: slice,
      systemInstruction,
      signal
    });

    requestsUsed++;
    lastModelId = res.modelId || lastModelId;

    const pairs = [];
    const missed = [];
    for (let i = 0; i < slice.length; i++) {
      const translated = normalizeTranslatedValue(slice[i], res.map[String(i)]);
      if (translated) {
        pairs.push({ src: slice[i], pt: translated });
      } else {
        missed.push(slice[i]);
      }
    }

    if (pairs.length) {
      await saveMaculaPtEntries(bucket, pairs);
      translatedCount += pairs.length;
    }

    if (missed.length > 0 && missed.length <= Math.max(10, Math.ceil(slice.length * 0.6))) {
      await sleepAbortable(INTER_BATCH_DELAY_MS, signal);
      try {
        const retryRes = await requestTranslationChunkFromGemini({
          bucket,
          items: missed,
          systemInstruction,
          signal
        });
        requestsUsed++;
        lastModelId = retryRes.modelId || lastModelId;
        const retryPairs = [];
        for (let j = 0; j < missed.length; j++) {
          const tr = normalizeTranslatedValue(missed[j], retryRes.map[String(j)]);
          if (tr) {
            retryPairs.push({ src: missed[j], pt: tr });
          }
        }
        if (retryPairs.length) {
          await saveMaculaPtEntries(bucket, retryPairs);
          translatedCount += retryPairs.length;
        }
      } catch (retryErr) {
        if (retryErr && retryErr.code === 'ABORTED') throw retryErr;
      }
    }

    if (b + 1 < totalBatches) {
      await sleepAbortable(INTER_BATCH_DELAY_MS, signal);
    }
  }

  if (translatedCount > 0) {
    if (bucket === 'gloss') {
      invalidateAllGlossCaches();
    } else {
      clearMaculaCache();
    }
  }

  return {
    bucket,
    totalPending: pending.length,
    translatedCount,
    missingCount: Math.max(0, pending.length - translatedCount),
    requestsUsed,
    modelId: lastModelId
  };
}

// =============================================================================
// ANALISADORES DE TOTAIS E PENDÊNCIAS — CLEAR-BIBLE (`macula_bible.db`)
// =============================================================================

async function analyzeSpeakersProgress() {
  await initMaculaPtCache();
  const rows = await runMaculaQuery(
    'SELECT DISTINCT speaker_label, speaker_id FROM speaker_quotations',
    []
  );

  let total = 0;
  let cachedCount = 0;
  let staticCount = 0;
  const pending = [];
  const seen = new Set();

  for (const r of rows) {
    const parsed = parseRawSpeakerPayload(r.speaker_label, r.speaker_id);
    const rawName = String(parsed.speakerLabel || '').replace(/\s+/g, ' ').trim();
    if (!rawName || rawName.startsWith('{')) continue;
    const low = rawName.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    total++;

    if (hasCachedMaculaPt('speaker', rawName)) {
      cachedCount++;
    } else if (isSpeakerStaticallyTranslatedPt(rawName)) {
      staticCount++;
    } else {
      pending.push(rawName);
    }
  }

  return {
    total,
    cachedCount,
    staticCount,
    translatedCount: cachedCount + staticCount,
    pending
  };
}

async function analyzeConditionalNotesProgress() {
  await initMaculaPtCache();
  const [condRows, nonCondRows] = await Promise.all([
    runMaculaQuery(
      "SELECT DISTINCT notes FROM nt_conditionals WHERE notes IS NOT NULL AND notes != ''",
      []
    ),
    runMaculaQuery(
      'SELECT DISTINCT notes, category FROM nt_non_conditionals',
      []
    )
  ]);

  let total = 0;
  let translatedCount = 0;
  const pending = [];
  const seen = new Set();

  const inspectItem = (raw) => {
    const clean = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!clean || clean.length < 3) return;
    const low = clean.toLowerCase();
    if (seen.has(low)) return;
    seen.add(low);
    total++;
    if (hasCachedMaculaPt('note', clean)) {
      translatedCount++;
    } else {
      pending.push(clean);
    }
  };

  for (const r of condRows) inspectItem(r.notes);
  for (const r of nonCondRows) {
    inspectItem(r.notes);
    inspectItem(r.category);
  }

  return {
    total,
    translatedCount,
    pending
  };
}

function collectGlossesFromSyntaxNode(node, outMap) {
  if (!node || typeof node !== 'object') return;
  if (node.k === 'w') {
    const g = normalizeGlossCandidate(node.g);
    if (g) {
      const low = g.toLowerCase();
      if (!outMap.has(low)) outMap.set(low, g);
    }
    return;
  }
  if (Array.isArray(node.ch)) {
    for (const ch of node.ch) collectGlossesFromSyntaxNode(ch, outMap);
  }
}

async function analyzeGlossesForScope({ book, chapter, verse = 0, edition = '' }) {
  await initMaculaPtCache();
  const b = Number(book) || 0;
  const c = Number(chapter) || 0;
  const v = Number(verse) || 0;
  if (!b || !c) {
    return { total: 0, translatedCount: 0, allTerms: [], pending: [] };
  }

  const targetEd = edition || (b <= 39 ? 'WLC' : 'SBLGNT');
  const uniqueMap = new Map();

  const tokenSql = v > 0
    ? "SELECT DISTINCT gloss_en FROM tokens WHERE edition = ? AND book = ? AND chapter = ? AND verse = ? AND gloss_en IS NOT NULL AND gloss_en != ''"
    : "SELECT DISTINCT gloss_en FROM tokens WHERE edition = ? AND book = ? AND chapter = ? AND gloss_en IS NOT NULL AND gloss_en != ''";
  const tokenParams = v > 0 ? [targetEd, b, c, v] : [targetEd, b, c];

  const treeSql = v > 0
    ? 'SELECT tree_json FROM syntax_trees WHERE edition = ? AND book = ? AND chapter = ? AND verse = ?'
    : 'SELECT tree_json FROM syntax_trees WHERE edition = ? AND book = ? AND chapter = ?';
  const treeParams = v > 0 ? [targetEd, b, c, v] : [targetEd, b, c];

  const [tokRows, treeRows] = await Promise.all([
    runMaculaQuery(tokenSql, tokenParams),
    runMaculaQuery(treeSql, treeParams)
  ]);

  for (const r of tokRows) {
    const g = normalizeGlossCandidate(r.gloss_en);
    if (g) {
      const low = g.toLowerCase();
      if (!uniqueMap.has(low)) uniqueMap.set(low, g);
    }
  }
  for (const r of treeRows) {
    if (!r || !r.tree_json) continue;
    try {
      const parsed = JSON.parse(String(r.tree_json));
      collectGlossesFromSyntaxNode(parsed, uniqueMap);
    } catch (err) {
      // ignora árvore malformada
    }
  }

  const allTerms = Array.from(uniqueMap.values());
  let translatedCount = 0;
  const pending = [];
  for (const g of allTerms) {
    if (isGlossCuratedPt(g) || hasCachedMaculaPt('gloss', g)) {
      translatedCount++;
    } else {
      pending.push(g);
    }
  }

  return {
    total: allTerms.length,
    translatedCount,
    allTerms,
    pending
  };
}

async function getTotalBibleGlossesCount() {
  const st = await getMaculaStatus();
  if (!st || !st.available || !st.path) return 0;

  if (cachedTotalBibleGlosses !== null && cachedTotalBibleGlossesDbPath === st.path) {
    return cachedTotalBibleGlosses;
  }

  try {
    const rows = await runMaculaQuery(
      `SELECT COUNT(DISTINCT LOWER(TRIM(gloss_en))) AS cnt
       FROM tokens
       WHERE edition IN ('WLC', 'SBLGNT')
         AND gloss_en IS NOT NULL
         AND TRIM(gloss_en) != ''
         AND TRIM(gloss_en) NOT IN ('-', '—')`,
      []
    );
    const cnt = rows.length && rows[0] ? (Number(rows[0].cnt) || 0) : 0;
    cachedTotalBibleGlosses = cnt;
    cachedTotalBibleGlossesDbPath = st.path;
    return cnt;
  } catch (err) {
    return 0;
  }
}

// =============================================================================
// ANALISADORES DE TOTAIS E PENDÊNCIAS — SEPTUAGINTA (`centerblc_lxx.db`)
// =============================================================================

async function analyzeLxxGlossesForScope({ book, chapter, recension = '' }) {
  await initMaculaPtCache();
  const dbInfo = await getInstalledExternalDb('centerblc_lxx');
  const b = Number(book) || 0;
  const c = Number(chapter) || 0;
  if (!dbInfo || !dbInfo.path || !b || !c) {
    return { available: Boolean(dbInfo && dbInfo.path), total: 0, translatedCount: 0, allTerms: [], pending: [] };
  }

  const rec = String(recension || '').trim();
  const sql = rec
    ? "SELECT DISTINCT gloss_en FROM lxx_tokens WHERE book = ? AND recension = ? AND chapter = ? AND gloss_en IS NOT NULL AND TRIM(gloss_en) != ''"
    : "SELECT DISTINCT gloss_en FROM lxx_tokens WHERE book = ? AND chapter = ? AND gloss_en IS NOT NULL AND TRIM(gloss_en) != ''";
  const params = rec ? [b, rec, c] : [b, c];

  const rows = await queryExternalDbByPath(dbInfo.path, sql, params);
  const uniqueMap = new Map();
  for (const r of rows) {
    const g = normalizeGlossCandidate(r.gloss_en);
    if (g) {
      const low = g.toLowerCase();
      if (!uniqueMap.has(low)) uniqueMap.set(low, g);
    }
  }

  const allTerms = Array.from(uniqueMap.values());
  let translatedCount = 0;
  const pending = [];
  for (const g of allTerms) {
    if (isGlossCuratedPt(g) || hasCachedMaculaPt('gloss', g)) {
      translatedCount++;
    } else {
      pending.push(g);
    }
  }

  return {
    available: true,
    total: allTerms.length,
    translatedCount,
    allTerms,
    pending
  };
}

async function getTotalLxxGlossesCount() {
  const dbInfo = await getInstalledExternalDb('centerblc_lxx');
  if (!dbInfo || !dbInfo.path) return 0;

  if (cachedTotalLxxGlosses !== null && cachedTotalLxxGlossesDbPath === dbInfo.path) {
    return cachedTotalLxxGlosses;
  }

  try {
    const rows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT COUNT(DISTINCT LOWER(TRIM(gloss_en))) AS cnt
       FROM lxx_tokens
       WHERE gloss_en IS NOT NULL
         AND TRIM(gloss_en) != ''
         AND TRIM(gloss_en) NOT IN ('-', '—')`,
      []
    );
    const cnt = rows.length && rows[0] ? (Number(rows[0].cnt) || 0) : 0;
    cachedTotalLxxGlosses = cnt;
    cachedTotalLxxGlossesDbPath = dbInfo.path;
    return cnt;
  } catch (err) {
    return 0;
  }
}

export async function inspectPendingLxxTranslations({ book = 0, chapter = 0, recension = '' } = {}) {
  await initMaculaPtCache();
  const dbInfo = await getInstalledExternalDb('centerblc_lxx');
  if (!dbInfo || !dbInfo.path) {
    return {
      available: false,
      totalChapterGlossesCount: 0,
      translatedChapterGlossesCount: 0,
      pendingChapterGlossesCount: 0,
      estChapterGlossRequests: 0,
      totalLxxGlossesCount: 0
    };
  }

  const [chInfo, totalLxxGlossesCount] = await Promise.all([
    book > 0 && chapter > 0
      ? analyzeLxxGlossesForScope({ book, chapter, recension })
      : Promise.resolve({ available: true, total: 0, translatedCount: 0, allTerms: [], pending: [] }),
    getTotalLxxGlossesCount()
  ]);

  return {
    available: true,
    totalChapterGlossesCount: chInfo.total,
    translatedChapterGlossesCount: chInfo.translatedCount,
    pendingChapterGlossesCount: chInfo.pending.length,
    estChapterGlossRequests: chInfo.pending.length ? Math.ceil(chInfo.pending.length / MAX_GLOSSES_PER_REQUEST) : 0,
    totalLxxGlossesCount
  };
}

// =============================================================================
// ANALISADORES DE TOTAIS E PENDÊNCIAS — STEPBIBLE (`stepbible_data.db`)
// =============================================================================

async function analyzeStepGlossesForScope({ book, chapter }) {
  await initMaculaPtCache();
  const dbInfo = await getInstalledExternalDb('stepbible_data');
  const b = Number(book) || 0;
  const c = Number(chapter) || 0;
  if (!dbInfo || !dbInfo.path || b < 1 || b > 66 || c < 1) {
    return { available: Boolean(dbInfo && dbInfo.path), total: 0, translatedCount: 0, allTerms: [], pending: [] };
  }

  // Coleta glosas de `step_tokens` do capítulo + glosas curtas de `step_lexicon` usadas no capítulo
  const [tokRows, lexRows] = await Promise.all([
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT DISTINCT gloss_en
       FROM step_tokens
       WHERE book = ? AND chapter = ?
         AND gloss_en IS NOT NULL
         AND TRIM(gloss_en) != ''`,
      [b, c]
    ),
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT DISTINCT l.gloss_en
       FROM step_lexicon l
       WHERE l.dstrong IN (
         SELECT DISTINCT dstrong FROM step_tokens
         WHERE book = ? AND chapter = ? AND dstrong != ''
       )
         AND l.gloss_en IS NOT NULL
         AND TRIM(l.gloss_en) != ''`,
      [b, c]
    ).catch(() => [])
  ]);

  const uniqueMap = new Map();
  const pushGloss = (raw, stripSlashes) => {
    const g = normalizeGlossCandidate(raw, { stripSlashes });
    if (!g) return;
    const low = g.toLowerCase();
    if (!uniqueMap.has(low)) uniqueMap.set(low, g);
  };

  for (const r of tokRows) pushGloss(r.gloss_en, true);
  for (const r of lexRows) pushGloss(r.gloss_en, false);

  const allTerms = Array.from(uniqueMap.values());
  let translatedCount = 0;
  const pending = [];
  for (const g of allTerms) {
    if (isGlossCuratedPt(g) || hasCachedMaculaPt('gloss', g)) {
      translatedCount++;
    } else {
      pending.push(g);
    }
  }

  return {
    available: true,
    total: allTerms.length,
    translatedCount,
    allTerms,
    pending
  };
}

async function getTotalStepGlossesCount() {
  const dbInfo = await getInstalledExternalDb('stepbible_data');
  if (!dbInfo || !dbInfo.path) return 0;

  if (cachedTotalStepGlosses !== null && cachedTotalStepGlossesDbPath === dbInfo.path) {
    return cachedTotalStepGlosses;
  }

  try {
    const rows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT COUNT(DISTINCT LOWER(TRIM(gloss_en))) AS cnt
       FROM step_tokens
       WHERE gloss_en IS NOT NULL
         AND TRIM(gloss_en) != ''
         AND TRIM(gloss_en) NOT IN ('-', '—')`,
      []
    );
    const cnt = rows.length && rows[0] ? (Number(rows[0].cnt) || 0) : 0;
    cachedTotalStepGlosses = cnt;
    cachedTotalStepGlossesDbPath = dbInfo.path;
    return cnt;
  } catch (err) {
    return 0;
  }
}

export async function inspectPendingStepTranslations({ book = 0, chapter = 0 } = {}) {
  await initMaculaPtCache();
  const dbInfo = await getInstalledExternalDb('stepbible_data');
  if (!dbInfo || !dbInfo.path) {
    return {
      available: false,
      totalChapterGlossesCount: 0,
      translatedChapterGlossesCount: 0,
      pendingChapterGlossesCount: 0,
      estChapterGlossRequests: 0,
      totalStepGlossesCount: 0
    };
  }

  const [chInfo, totalStepGlossesCount] = await Promise.all([
    book > 0 && chapter > 0
      ? analyzeStepGlossesForScope({ book, chapter })
      : Promise.resolve({ available: true, total: 0, translatedCount: 0, allTerms: [], pending: [] }),
    getTotalStepGlossesCount()
  ]);

  return {
    available: true,
    totalChapterGlossesCount: chInfo.total,
    translatedChapterGlossesCount: chInfo.translatedCount,
    pendingChapterGlossesCount: chInfo.pending.length,
    estChapterGlossRequests: chInfo.pending.length ? Math.ceil(chInfo.pending.length / MAX_GLOSSES_PER_REQUEST) : 0,
    totalStepGlossesCount
  };
}

// =============================================================================
// MOTOR GENÉRICO REUTILIZÁVEL PARA PRÓXIMOS BANCOS EXTERNOS (BLOCOS 22–30)
// =============================================================================

export async function inspectExternalSqlGlosses({
  projectId,
  tableName,
  glossColumn = 'gloss_en',
  book = 0,
  chapter = 0,
  stripSlashes = false
} = {}) {
  await initMaculaPtCache();
  const dbInfo = await getInstalledExternalDb(projectId);
  if (!dbInfo || !dbInfo.path || !tableName) {
    return {
      available: false,
      projectId: String(projectId || ''),
      totalChapterGlossesCount: 0,
      translatedChapterGlossesCount: 0,
      pendingChapterGlossesCount: 0,
      estChapterGlossRequests: 0,
      totalDbGlossesCount: 0,
      allTerms: [],
      pending: []
    };
  }

  const safeTable = String(tableName).replace(/[^a-zA-Z0-9_]/g, '');
  const safeCol = String(glossColumn).replace(/[^a-zA-Z0-9_]/g, '');
  const b = Number(book) || 0;
  const c = Number(chapter) || 0;

  let chRows = [];
  if (b > 0 && c > 0) {
    chRows = await queryExternalDbByPath(
      dbInfo.path,
      `SELECT DISTINCT ${safeCol} AS gval
       FROM ${safeTable}
       WHERE book = ? AND chapter = ?
         AND ${safeCol} IS NOT NULL
         AND TRIM(${safeCol}) != ''`,
      [b, c]
    ).catch(() => []);
  }

  const uniqueMap = new Map();
  for (const r of chRows) {
    const g = normalizeGlossCandidate(r.gval, { stripSlashes });
    if (g) {
      const low = g.toLowerCase();
      if (!uniqueMap.has(low)) uniqueMap.set(low, g);
    }
  }

  const allTerms = Array.from(uniqueMap.values());
  let translatedCount = 0;
  const pending = [];
  for (const g of allTerms) {
    if (isGlossCuratedPt(g) || hasCachedMaculaPt('gloss', g)) {
      translatedCount++;
    } else {
      pending.push(g);
    }
  }

  const cacheKey = `${projectId}:${dbInfo.path}:${safeTable}:${safeCol}`;
  let totalDbGlossesCount = cachedTotalExternalGlossesMap.get(cacheKey);
  if (totalDbGlossesCount === undefined) {
    try {
      const cntRows = await queryExternalDbByPath(
        dbInfo.path,
        `SELECT COUNT(DISTINCT LOWER(TRIM(${safeCol}))) AS cnt
         FROM ${safeTable}
         WHERE ${safeCol} IS NOT NULL
           AND TRIM(${safeCol}) != ''
           AND TRIM(${safeCol}) NOT IN ('-', '—')`,
        []
      );
      totalDbGlossesCount = cntRows.length && cntRows[0] ? (Number(cntRows[0].cnt) || 0) : 0;
      cachedTotalExternalGlossesMap.set(cacheKey, totalDbGlossesCount);
    } catch (err) {
      totalDbGlossesCount = 0;
    }
  }

  return {
    available: true,
    projectId: String(projectId || ''),
    totalChapterGlossesCount: allTerms.length,
    translatedChapterGlossesCount: translatedCount,
    pendingChapterGlossesCount: pending.length,
    estChapterGlossRequests: pending.length ? Math.ceil(pending.length / MAX_GLOSSES_PER_REQUEST) : 0,
    totalDbGlossesCount,
    allTerms,
    pending
  };
}

export async function translateExternalSqlChapterGlosses({
  projectId,
  tableName,
  glossColumn = 'gloss_en',
  book,
  chapter,
  stripSlashes = false,
  forceRetranslate = false,
  signal = null,
  onProgress = null
} = {}) {
  const info = await inspectExternalSqlGlosses({
    projectId,
    tableName,
    glossColumn,
    book,
    chapter,
    stripSlashes
  });
  return runBatchedTranslation({
    bucket: 'gloss',
    uniqueTerms: forceRetranslate ? info.allTerms : info.pending,
    batchSize: MAX_GLOSSES_PER_REQUEST,
    forceRetranslate,
    signal,
    onProgress
  });
}

// =============================================================================
// API PÚBLICA DO TRADUTOR EM LOTE
// =============================================================================

export async function inspectPendingMaculaTranslations({
  book = 0,
  chapter = 0,
  edition = '',
  recension = ''
} = {}) {
  await initMaculaPtCache();
  const [spkInfo, noteInfo, chGlossInfo, totalBibleGlossesCount, lxxInfo, stepInfo] = await Promise.all([
    analyzeSpeakersProgress(),
    analyzeConditionalNotesProgress(),
    book > 0 && chapter > 0
      ? analyzeGlossesForScope({ book, chapter, edition })
      : Promise.resolve({ total: 0, translatedCount: 0, allTerms: [], pending: [] }),
    getTotalBibleGlossesCount(),
    inspectPendingLxxTranslations({ book, chapter, recension }).catch(() => ({
      available: false,
      totalChapterGlossesCount: 0,
      translatedChapterGlossesCount: 0,
      pendingChapterGlossesCount: 0,
      estChapterGlossRequests: 0,
      totalLxxGlossesCount: 0
    })),
    inspectPendingStepTranslations({ book, chapter }).catch(() => ({
      available: false,
      totalChapterGlossesCount: 0,
      translatedChapterGlossesCount: 0,
      pendingChapterGlossesCount: 0,
      estChapterGlossRequests: 0,
      totalStepGlossesCount: 0
    }))
  ]);

  const stats = getMaculaPtCacheStats();
  const translatedBibleGlossesCount = totalBibleGlossesCount > 0
    ? Math.min(totalBibleGlossesCount, stats.glossCount)
    : stats.glossCount;
  const pendingBibleGlossesCount = Math.max(0, totalBibleGlossesCount - translatedBibleGlossesCount);

  return {
    cacheStats: stats,
    // Falantes (66 livros — Clear-Bible)
    totalSpeakersCount: spkInfo.total,
    translatedSpeakersCount: spkInfo.translatedCount,
    cachedSpeakersCount: spkInfo.cachedCount,
    staticSpeakersCount: spkInfo.staticCount,
    pendingSpeakersCount: spkInfo.pending.length,
    estSpeakerRequests: spkInfo.pending.length ? Math.ceil(spkInfo.pending.length / MAX_SPEAKERS_PER_REQUEST) : 0,
    // Notas Condicionais (NT — Clear-Bible)
    totalNotesCount: noteInfo.total,
    translatedNotesCount: noteInfo.translatedCount,
    pendingNotesCount: noteInfo.pending.length,
    estNoteRequests: noteInfo.pending.length ? Math.ceil(noteInfo.pending.length / MAX_NOTES_PER_REQUEST) : 0,
    // Glosas do capítulo atual (Clear-Bible)
    totalChapterGlossesCount: chGlossInfo.total,
    translatedChapterGlossesCount: chGlossInfo.translatedCount,
    pendingChapterGlossesCount: chGlossInfo.pending.length,
    estChapterGlossRequests: chGlossInfo.pending.length ? Math.ceil(chGlossInfo.pending.length / MAX_GLOSSES_PER_REQUEST) : 0,
    // Glosas da Bíblia inteira (AT + NT — Clear-Bible)
    totalBibleGlossesCount,
    translatedBibleGlossesCount,
    pendingBibleGlossesCount,
    // Septuaginta CenterBLC (LXX) — métricas isoladas
    lxx: lxxInfo,
    // STEPBible Tyndale House — métricas isoladas
    step: stepInfo
  };
}

export async function translateAllMaculaSpeakersBatch({ signal = null, onProgress = null } = {}) {
  const spkInfo = await analyzeSpeakersProgress();
  return runBatchedTranslation({
    bucket: 'speaker',
    uniqueTerms: spkInfo.pending,
    batchSize: MAX_SPEAKERS_PER_REQUEST,
    signal,
    onProgress
  });
}

export async function translateAllMaculaConditionalsNotesBatch({ signal = null, onProgress = null } = {}) {
  const noteInfo = await analyzeConditionalNotesProgress();
  return runBatchedTranslation({
    bucket: 'note',
    uniqueTerms: noteInfo.pending,
    batchSize: MAX_NOTES_PER_REQUEST,
    signal,
    onProgress
  });
}

export async function translateMaculaChapterGlosses({
  book,
  chapter,
  edition = '',
  forceRetranslate = false,
  signal = null,
  onProgress = null
} = {}) {
  const chInfo = await analyzeGlossesForScope({ book, chapter, verse: 0, edition });
  return runBatchedTranslation({
    bucket: 'gloss',
    uniqueTerms: forceRetranslate ? chInfo.allTerms : chInfo.pending,
    batchSize: MAX_GLOSSES_PER_REQUEST,
    forceRetranslate,
    signal,
    onProgress
  });
}

export async function translateLxxChapterGlosses({
  book,
  chapter,
  recension = '',
  forceRetranslate = false,
  signal = null,
  onProgress = null
} = {}) {
  const lxxChInfo = await analyzeLxxGlossesForScope({ book, chapter, recension });
  return runBatchedTranslation({
    bucket: 'gloss',
    uniqueTerms: forceRetranslate ? lxxChInfo.allTerms : lxxChInfo.pending,
    batchSize: MAX_GLOSSES_PER_REQUEST,
    forceRetranslate,
    signal,
    onProgress
  });
}

export async function translateStepChapterGlosses({
  book,
  chapter,
  forceRetranslate = false,
  signal = null,
  onProgress = null
} = {}) {
  const stepChInfo = await analyzeStepGlossesForScope({ book, chapter });
  return runBatchedTranslation({
    bucket: 'gloss',
    uniqueTerms: forceRetranslate ? stepChInfo.allTerms : stepChInfo.pending,
    batchSize: MAX_GLOSSES_PER_REQUEST,
    forceRetranslate,
    signal,
    onProgress
  });
}

export async function translateMaculaVerseGlosses({
  book,
  chapter,
  verse,
  edition = '',
  forceRetranslate = false,
  signal = null,
  onProgress = null
} = {}) {
  const vInfo = await analyzeGlossesForScope({ book, chapter, verse, edition });
  return runBatchedTranslation({
    bucket: 'gloss',
    uniqueTerms: forceRetranslate ? vInfo.allTerms : vInfo.pending,
    batchSize: MAX_GLOSSES_PER_REQUEST,
    forceRetranslate,
    signal,
    onProgress
  });
}

// FIM macula-ai-translator.js

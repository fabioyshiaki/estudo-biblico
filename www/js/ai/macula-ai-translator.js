/**
 * Motor de Tradução em Lote (EN -> PT-BR) para o banco `macula_bible.db` dentro do próprio app (v2).
 * - Usa a chave gratuita do Gemini já configurada em Configurações -> IA, com cascata automática
 *   de fallback entre os modelos gratuitos (`resolveGeminiRoute` + `callGeminiGenerateContent`).
 * - Lotes calibrados para resposta JSON 100% confiável sem truncamento:
 *   • Falantes (66 livros): até 80 nomes/descrições por requisição.
 *   • Glosas do Interlinear e Árvore Sintática: até 80 glosas por requisição.
 *   • Notas das Condicionais do NT: até 25 notas por requisição.
 * - Recuperação automática de JSON parcialmente truncado + 1 re-tentativa automática para
 *   itens eventualmente omitidos pela IA no lote.
 * - Salva no IndexedDB (`macula-pt-cache.js`) após CADA lote concluído.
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
  parseRawSpeakerPayload,
  isSpeakerStaticallyTranslatedPt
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

  // Recuperação tolerante a JSON truncado: captura todos os pares "N": "valor" completos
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
      'Você é um tradutor especializado em interlineares bíblicos (Hebraico/Grego com glosas em inglês -> Português do Brasil).',
      'Sua tarefa é traduzir em LOTE glosas curtas de palavras/morfemas para exibição em chips interlineares e árvores sintáticas.',
      '',
      'Regras estritas:',
      '- Mantenha a tradução MUITO concisa (1 a 4 palavras), fiel ao sentido interlinear bíblico.',
      '- Pontos usados em glosas hebraicas indicam palavras unidas: ex. "the.tent" -> "a tenda"; "of.Sinai" -> "do Sinai"; "the.wilderness" -> "o deserto"; "he.spoke" -> "ele falou"; "on.[day]" -> "no [dia]"; "of.meeting" -> "da congregação"; "their.going" -> "sua saída".',
      '- Preserve parênteses quando indicarem elementos implícitos ou gramaticais: ex. "(the)" -> "(o/a)"; "(cmp)" -> "(prep.)"; "to kindle anew" -> "reavivar"; "We give thanks" -> "damos graças"; "laying on" -> "imposição".',
      '- Use grafia bíblica brasileira para nomes próprios ("Yahweh" -> "YHWH", "Moses" -> "Moisés", "Isaiah" -> "Isaías", "Egypt" -> "Egito", "Jerusalem" -> "Jerusalém").',
      '- OBRIGATÓRIO: inclua TODAS as chaves numéricas recebidas sem pular nenhuma.',
      '- Responda APENAS com um objeto JSON válido (ex.: {"0":"...","1":"..."}), sem texto antes ou depois.'
    ].join('\n');
  }

  return [
    'Você é um tradutor especializado em gramática grega do Novo Testamento e exegese bíblica (Inglês -> Português do Brasil).',
    'Sua tarefa é traduzir em LOTE notas curtas e categorias gramaticais do dataset Clear-Bible (nt-conditionals).',
    '',
    'Regras estritas:',
    '- Traduza termos técnicos com precisão acadêmica em português brasileiro (protasis -> prótase, apodosis -> apódose, counterfactual -> contrafactual/contrária ao fato, implied -> implícita, ellipsis -> elipse, rhetorical -> retórica, concession -> concessão, oath -> juramento).',
    '- Preserve referências bíblicas e palavras gregas intactas.',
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
  signal = null,
  onProgress = null
}) {
  if (!hasGeminiApiKey()) {
    throw new Error('Configure sua chave gratuita em Configurações → IA para traduzir os termos do MACULA.');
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
    if (hasCachedMaculaPt(bucket, clean)) continue;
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
      const translated = res.map[String(i)];
      if (typeof translated === 'string' && translated.trim()) {
        pairs.push({ src: slice[i], pt: translated.trim() });
      } else {
        missed.push(slice[i]);
      }
    }

    if (pairs.length) {
      await saveMaculaPtEntries(bucket, pairs);
      translatedCount += pairs.length;
    }

    // Re-tentativa automática de 1 vez para itens omitidos/truncados no lote atual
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
          const tr = retryRes.map[String(j)];
          if (typeof tr === 'string' && tr.trim()) {
            retryPairs.push({ src: missed[j], pt: tr.trim() });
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
    clearMaculaCache();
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
// COLETORES DE TERMOS PENDENTES NO BANCO `macula_bible.db`
// =============================================================================

async function collectPendingSpeakers() {
  await initMaculaPtCache();
  const rows = await runMaculaQuery(
    'SELECT DISTINCT speaker_label, speaker_id FROM speaker_quotations',
    []
  );

  const pending = [];
  const seen = new Set();
  for (const r of rows) {
    const parsed = parseRawSpeakerPayload(r.speaker_label, r.speaker_id);
    const rawName = String(parsed.speakerLabel || '').replace(/\s+/g, ' ').trim();
    if (!rawName || rawName.startsWith('{')) continue;
    const low = rawName.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);

    if (hasCachedMaculaPt('speaker', rawName)) continue;
    if (isSpeakerStaticallyTranslatedPt(rawName)) continue;
    pending.push(rawName);
  }
  return pending;
}

async function collectPendingConditionalNotes() {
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

  const pending = [];
  const seen = new Set();

  const pushIfPending = (raw) => {
    const clean = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!clean || clean.length < 3) return;
    const low = clean.toLowerCase();
    if (seen.has(low)) return;
    seen.add(low);
    if (hasCachedMaculaPt('note', clean)) return;
    pending.push(clean);
  };

  for (const r of condRows) pushIfPending(r.notes);
  for (const r of nonCondRows) {
    pushIfPending(r.notes);
    pushIfPending(r.category);
  }

  return pending;
}

function collectGlossesFromSyntaxNode(node, outSet) {
  if (!node || typeof node !== 'object') return;
  if (node.k === 'w') {
    const g = String(node.g || '').replace(/\s+/g, ' ').trim();
    if (g && g !== '-' && g !== '—') outSet.add(g);
    return;
  }
  if (Array.isArray(node.ch)) {
    for (const ch of node.ch) collectGlossesFromSyntaxNode(ch, outSet);
  }
}

async function collectPendingGlossesForScope({ book, chapter, verse = 0, edition = '' }) {
  await initMaculaPtCache();
  const b = Number(book) || 0;
  const c = Number(chapter) || 0;
  const v = Number(verse) || 0;
  if (!b || !c) return [];

  const targetEd = edition || (b <= 39 ? 'WLC' : 'SBLGNT');
  const rawSet = new Set();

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
    const g = String(r.gloss_en || '').replace(/\s+/g, ' ').trim();
    if (g && g !== '-' && g !== '—') rawSet.add(g);
  }
  for (const r of treeRows) {
    if (!r || !r.tree_json) continue;
    try {
      const parsed = JSON.parse(String(r.tree_json));
      collectGlossesFromSyntaxNode(parsed, rawSet);
    } catch (err) {
      // ignora árvore malformada
    }
  }

  const pending = [];
  for (const g of rawSet) {
    if (!hasCachedMaculaPt('gloss', g)) {
      pending.push(g);
    }
  }
  return pending;
}

// =============================================================================
// API PÚBLICA DO TRADUTOR EM LOTE
// =============================================================================

export async function inspectPendingMaculaTranslations({ book = 0, chapter = 0, edition = '' } = {}) {
  await initMaculaPtCache();
  const [pendingSpeakers, pendingNotes, pendingChapterGlosses] = await Promise.all([
    collectPendingSpeakers(),
    collectPendingConditionalNotes(),
    book > 0 && chapter > 0
      ? collectPendingGlossesForScope({ book, chapter, edition })
      : Promise.resolve([])
  ]);

  const stats = getMaculaPtCacheStats();
  return {
    cacheStats: stats,
    pendingSpeakersCount: pendingSpeakers.length,
    estSpeakerRequests: pendingSpeakers.length ? Math.ceil(pendingSpeakers.length / MAX_SPEAKERS_PER_REQUEST) : 0,
    pendingNotesCount: pendingNotes.length,
    estNoteRequests: pendingNotes.length ? Math.ceil(pendingNotes.length / MAX_NOTES_PER_REQUEST) : 0,
    pendingChapterGlossesCount: pendingChapterGlosses.length,
    estChapterGlossRequests: pendingChapterGlosses.length ? Math.ceil(pendingChapterGlosses.length / MAX_GLOSSES_PER_REQUEST) : 0
  };
}

export async function translateAllMaculaSpeakersBatch({ signal = null, onProgress = null } = {}) {
  const pending = await collectPendingSpeakers();
  return runBatchedTranslation({
    bucket: 'speaker',
    uniqueTerms: pending,
    batchSize: MAX_SPEAKERS_PER_REQUEST,
    signal,
    onProgress
  });
}

export async function translateAllMaculaConditionalsNotesBatch({ signal = null, onProgress = null } = {}) {
  const pending = await collectPendingConditionalNotes();
  return runBatchedTranslation({
    bucket: 'note',
    uniqueTerms: pending,
    batchSize: MAX_NOTES_PER_REQUEST,
    signal,
    onProgress
  });
}

export async function translateMaculaChapterGlosses({
  book,
  chapter,
  edition = '',
  signal = null,
  onProgress = null
} = {}) {
  const pending = await collectPendingGlossesForScope({ book, chapter, verse: 0, edition });
  return runBatchedTranslation({
    bucket: 'gloss',
    uniqueTerms: pending,
    batchSize: MAX_GLOSSES_PER_REQUEST,
    signal,
    onProgress
  });
}

export async function translateMaculaVerseGlosses({
  book,
  chapter,
  verse,
  edition = '',
  signal = null,
  onProgress = null
} = {}) {
  const pending = await collectPendingGlossesForScope({ book, chapter, verse, edition });
  return runBatchedTranslation({
    bucket: 'gloss',
    uniqueTerms: pending,
    batchSize: MAX_GLOSSES_PER_REQUEST,
    signal,
    onProgress
  });
}

// FIM macula-ai-translator.js

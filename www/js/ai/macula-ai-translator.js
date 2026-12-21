/**
 * EXCLUSÃO PENDENTE (lote A22b, 19/12/2026): arquivo órfão confirmado —
 * 0 importadores ativos (estático, dinâmico e por string) no aplicativo.
 * A publicação por snapshot não exclui arquivo, então ele fica marcado
 * aqui e no registro do lote até haver rota de exclusão; não religar
 * nem importar sem o Fabio pedir. Tradução por IA em tempo de execução descartada em 18/12/2026 (módulo pt-BR no lugar); nenhum painel importa.
 */
/**
 * Motor de Tradução em Lote e Sob Demanda (EN/SYR -> PT-BR) — v14 (Grupo A + Grupo B + Grupo D: Sistema Sacrificial Bíblico):
 * - Clear-Bible (`macula_bible.db`: Falantes, Glosas AT/NT e Notas Condicionais NT)
 * - Septuaginta CenterBLC (`centerblc_lxx.db`: Glosas LXX por capítulo)
 * - STEPBible Tyndale House (`stepbible_data.db`):
 *   • Lote por capítulo: glosas TAHOT/TAGNT, glosas TBESH/TBESG e notas de variantes textuais.
 *   • Sob demanda (cache permanente `longtext`): verbetes extensos `TBESH`/`TBESG`
 *     (`translateStepLexiconMeaning`) e fichas biográficas `TIPNR` (`translateStepProperNamesBatch`)
 *     preservando intactas as tags `<ref=...>`, `<strong=...>` e `<br>`.
 * - Peshitta Siríaca ETCBC (`etcbc_peshitta.db`):
 *   • Sob demanda (cache permanente `longtext`): tradução do versículo siríaco e glossário
 *     palavra por palavra (`translatePeshittaVerseOnDemand`).
 * - BibCrit Colação Crítica (`bibcrit.db`):
 *   • Sob demanda (cache permanente `longtext`): tradução das análises de colação crítica
 *     (`translateBibCritCollationOnDemand`), preservando siglas de testemunhas e termos originais.
 * - ETCBC BHSA (`etcbc_bhsa.db`):
 *   • Invalidação coordenada de cache (`clearBhsaCache`) sincronizada com os modos `PT-BR | Ambos | Original`.
 * - OpenText.org SFL NT (`opentext_nt.db`):
 *   • Invalidação coordenada de cache (`clearOpenTextCache`) sincronizada com os modos `PT-BR | Ambos | Original`.
 * - Open Scriptures BDB Raízes & Strong AT (`hebrew_lexicon.db`):
 *   • Sob demanda (cache permanente `longtext`): tradução de verbetes Brown-Driver-Briggs e Strong
 *     (`translateHebrewLexiconEntryOnDemand`), preservando termos hebraicos/aramaicos, binyanim e códigos Strong/BDB.
 *   • Invalidação coordenada de cache (`clearHebrewLexiconCache`) sincronizada com os modos `PT-BR | Ambos | Original`.
 * - C. H. Jensen Papéis Cognitivos AT (`semantic_roles_bh.db`):
 *   • Invalidação coordenada de cache (`clearChJensenCache`) sincronizada com os modos `PT-BR | Ambos | Original`.
 * - CenterBLC / ETCBC Nestle 1904 TF (`centerblc_n1904.db`):
 *   • Invalidação coordenada de cache (`clearCenterBlcN1904Cache`) sincronizada com os modos `PT-BR | Ambos | Original`.
 * - Sistema Sacrificial Bíblico (`biblical_sacrifices.db`):
 *   • Invalidação coordenada de cache (`clearSacrificesCache`).
 * - Motor genérico extensível para o banco SQLite restante do Bloco 30 (`nuberea_unified_grammar`).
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
import {
  clearStepBibleCache,
  buildStepLexiconCacheKey,
  buildStepTipnrCacheKey,
  repairTruncatedTipnrTags
} from '../formats/stepbible-service.js';
import {
  clearPeshittaCache,
  buildPeshittaVerseCacheKey
} from '../formats/peshitta-service.js';
import {
  clearBibCritCache,
  buildBibCritCollationCacheKey
} from '../formats/bibcrit-service.js';
import { clearBhsaCache } from '../formats/bhsa-service.js';
import { clearOpenTextCache } from '../formats/opentext-service.js';
import {
  clearHebrewLexiconCache,
  buildHebrewLexiconCacheKey
} from '../formats/hebrew-lexicon-service.js';
import { clearChJensenCache } from '../formats/chjensen-service.js';
import { clearCenterBlcN1904Cache } from '../formats/centerblc-n1904-service.js';
import { clearSacrificesCache } from '../formats/sacrifices-service.js';
import {
  parseRawSpeakerPayload,
  isSpeakerStaticallyTranslatedPt,
  isGlossCuratedPt,
  sanitizeCachedGlossPt
} from '../formats/macula-pt-labels.js';
import {
  initMaculaPtCache,
  hasCachedMaculaPt,
  getCachedMaculaPt,
  saveMaculaPtEntries,
  getMaculaPtCacheStats
} from '../formats/macula-pt-cache.js';

export const MAX_SPEAKERS_PER_REQUEST = 80;
export const MAX_GLOSSES_PER_REQUEST = 80;
export const MAX_NOTES_PER_REQUEST = 25;
export const MAX_TIPNR_PER_REQUEST = 5;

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
  clearPeshittaCache();
  clearBibCritCache();
  clearBhsaCache();
  clearOpenTextCache();
  clearHebrewLexiconCache();
  clearChJensenCache();
  clearCenterBlcN1904Cache();
  clearSacrificesCache();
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

function stripCodeFences(rawText) {
  return String(rawText || '')
    .replace(/^```(?:json|text|markdown|html)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
}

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
      recovered[k] = match[2].replace(/\\"/g, '"').replace(/\\n/g, '\n').trim();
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
      '- Use grafia bíblica brasileira rigorosa para nomes próprios (SEM erros ortográficos): "Moses" -> "Moisés"; "Yahweh" -> "YHWH"; "Israel" -> "Israel"; "Aaron" -> "Arão"; "Isaiah" -> "Isaías"; "Ezekiel" -> "Ezequiel"; "Kebar" -> "Quebar"; "Paul" -> "Paulo"; "Timothy" -> "Timóteo"; "Judah" -> "Judá"; "Galilee" -> "Galileia"; "Egypt" -> "Egito"; "Jerusalem" -> "Jerusalém".',
      '- OBRIGATÓRIO: inclua TODAS as chaves numéricas recebidas sem pular nenhuma.',
      '- Responda APENAS com um objeto JSON válido (ex.: {"0":"...","1":"..."}), sem texto antes ou depois.'
    ].join('\n');
  }

  return [
    'Você é um tradutor especializado em gramática grega, hebraica, crítica textual e exegese bíblica (Inglês -> Português do Brasil).',
    'Sua tarefa é traduzir em LOTE notas curtas, categorias gramaticais e notas de variantes textuais dos bancos acadêmicos bíblicos.',
    '',
    'Regras estritas:',
    '- Traduza termos técnicos com precisão acadêmica em português brasileiro (protasis -> prótase, apodosis -> apódose, counterfactual -> contrafactual/contrária ao fato, implied -> implícita, ellipsis -> elipse, rhetorical -> retórica, concession -> concessão, oath -> juramento, in: -> em:).',
    '- Preserve siglas de manuscritos/edições (NA28, NA27, SBL, WH, Treg, Tyn, TR, Byz), códigos Strong (G1161, H0430) e palavras gregas/hebraicas intactas.',
    '- Seja fiel, claro e conciso.',
    '- OBRIGATÓRIO: inclua TODAS as chaves numéricas recebidas sem pular nenhuma.',
    '- Responda APENAS com um objeto JSON válido (ex.: {"0":"...","1":"..."}), sem texto antes ou depois.'
  ].join('\n');
}

async function callGeminiWithFallback({
  systemInstruction,
  userPrompt,
  routeHint = 'traduzir texto academico biblico pt-br',
  maxOutputTokens = 8192,
  signal = null
}) {
  const cfg = getGeminiConfig();
  const route = resolveGeminiRoute({
    userText: routeHint,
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
        maxOutputTokens,
        signal
      });
      return {
        modelId: res.modelId || modelId,
        text: String(res.text || '')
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

async function requestTranslationChunkFromGemini({
  items,
  systemInstruction,
  signal = null
}) {
  const indexedPayload = {};
  for (let i = 0; i < items.length; i++) {
    indexedPayload[String(i)] = items[i];
  }

  const userPrompt =
    `Traduza TODOS os ${items.length} itens abaixo para português do Brasil e responda somente com o objeto JSON {"0":"...", ...}:\n` +
    JSON.stringify(indexedPayload);

  const res = await callGeminiWithFallback({
    systemInstruction,
    userPrompt,
    routeHint: 'traduzir lote curto json pt-br',
    maxOutputTokens: 8192,
    signal
  });

  return {
    modelId: res.modelId,
    map: extractJsonObjectFromText(res.text)
  };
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
    throw new Error('Configure sua chave gratuita em Configurações → Assistente IA para traduzir os termos do Texto Original.');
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
    if (bucket === 'gloss' || bucket === 'note') {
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
// TRADUÇÃO SOB DEMANDA (CACHE PERMANENTE `longtext`): TBESH/TBESG, TIPNR, PESHITTA, BIBCRIT & BDB
// =============================================================================

/**
 * Traduz um verbete extenso do léxico STEPBible (`TBESH` / `TBESG`) para PT-BR
 * e grava permanentemente no bucket `longtext` do IndexedDB.
 */
export async function translateStepLexiconMeaning({
  dstrong = '',
  estrong = '',
  lemma = '',
  meaningPlain = '',
  forceRetranslate = false,
  signal = null
} = {}) {
  const code = String(dstrong || estrong || '').trim().toUpperCase();
  const srcText = String(meaningPlain || '').trim();
  const cacheKey = buildStepLexiconCacheKey(code);

  if (!cacheKey || !srcText) {
    return { cacheKey, translated: false, fromCache: false, textPt: srcText, modelId: '' };
  }

  await initMaculaPtCache();
  if (!forceRetranslate) {
    const existing = getCachedMaculaPt('longtext', cacheKey);
    if (existing) {
      return { cacheKey, translated: false, fromCache: true, textPt: existing, modelId: '' };
    }
  }

  if (!hasGeminiApiKey()) {
    throw new Error('Configure sua chave gratuita em Configurações → Assistente IA para traduzir verbetes do léxico.');
  }

  const systemInstruction = [
    'Você é um lexicógrafo bíblico traduzindo um verbete do léxico STEPBible (TBESH / TBESG — Tyndale House, Cambridge) do inglês para o português do Brasil.',
    'Regras estritas:',
    '- Preserve a estrutura de tópicos e subníveis (ex.: "1)", "1a)", "1a1)", "I.", "II.", "(a)", "(b)", quebras de linha).',
    '- Remova sublinhados decorativos repetidos (ex.: "__I." -> "I.", "__(a)" -> "(a)").',
    '- Preserve intactas todas as palavras em grego, hebraico, aramaico, códigos Strong e siglas bibliográficas (WM, M, Pr., Deiss., BDB, LXX).',
    '- Adapte nomes de livros bíblicos para português (Mat. -> Mt, Mrk. -> Mc, Luk. -> Lc, Jhn. -> Jo, Act. -> At, Rom. -> Rm, Heb. -> Hb, Gen. -> Gn, Exo. -> Êx, Psa. -> Sl, Isa. -> Is).',
    '- Traduza com rigor acadêmico, clareza e naturalidade em português brasileiro, sem acrescentar comentários externos.',
    '- Responda APENAS com o texto traduzido do verbete.'
  ].join('\n');

  const userPrompt =
    `Traduza o verbete léxico ${code}${lemma ? ` (${lemma})` : ''} abaixo para português do Brasil:\n\n` +
    srcText;

  const res = await callGeminiWithFallback({
    systemInstruction,
    userPrompt,
    routeHint: 'traduzir verbete lexico biblico pt-br',
    maxOutputTokens: 4096,
    signal
  });

  const cleanPt = stripCodeFences(res.text);
  if (!cleanPt) {
    throw new Error('A IA não retornou uma tradução válida para este verbete.');
  }

  await saveMaculaPtEntries('longtext', [{ src: cacheKey, pt: cleanPt }]);
  clearStepBibleCache();

  return {
    cacheKey,
    translated: true,
    fromCache: false,
    textPt: cleanPt,
    modelId: res.modelId
  };
}

/**
 * Traduz em lote as fichas biográficas/geográficas do `TIPNR` visíveis no versículo,
 * preservando intactas as tags `<ref="...">...</ref>`, `<strong="...">...</strong>` e `<br>`
 * para manter todas as referências e nomes clicáveis em português.
 */
export async function translateStepProperNamesBatch({
  entities = [],
  forceRetranslate = false,
  signal = null,
  onProgress = null
} = {}) {
  await initMaculaPtCache();
  const list = Array.isArray(entities) ? entities : [];

  const pending = [];
  const seenKeys = new Set();
  for (const ent of list) {
    if (!ent) continue;
    const uniqueName = String(ent.uniqueName || '').trim();
    const cacheKey = ent.descCacheKey || buildStepTipnrCacheKey(uniqueName);
    const rawDesc = repairTruncatedTipnrTags(ent.rawSourceDesc || ent.fullDescOrig || ent.fullDesc || '');
    if (!cacheKey || !rawDesc || seenKeys.has(cacheKey)) continue;
    seenKeys.add(cacheKey);
    if (!forceRetranslate && hasCachedMaculaPt('longtext', cacheKey)) continue;
    pending.push({
      cacheKey,
      uniqueName,
      displayName: String(ent.displayNameRaw || ent.displayName || '').trim(),
      rawDesc
    });
  }

  if (!pending.length) {
    return { totalPending: 0, translatedCount: 0, requestsUsed: 0, modelId: '' };
  }

  if (!hasGeminiApiKey()) {
    throw new Error('Configure sua chave gratuita em Configurações → Assistente IA para traduzir as fichas TIPNR.');
  }

  const systemInstruction = [
    'Você é um tradutor especializado em enciclopédia bíblica (Inglês -> Português do Brasil) traduzindo fichas do índice TIPNR (Tyndale House, Cambridge).',
    'Regras OBRIGATÓRIAS:',
    '- Traduza toda a descrição histórica/geográfica/familiar para português do Brasil claro e natural (ex.: "Man living at the time of the New Testament" -> "Homem que viveu no tempo do Novo Testamento"; "Tribe of Judah" -> "Tribo de Judá"; "first mentioned at" -> "mencionado pela primeira vez em"; "referred to as" -> "referido como"; "son of" -> "filho de"; "a brother of" -> "irmão de"; "half-brother of" -> "meio-irmão de").',
    '- PRESERVE INTACTAS todas as tags `<ref="...">...</ref>`, `<strong="...">...</strong>` e `<br>`, mantendo os atributos entre aspas 100% idênticos (ex.: `G2424G`, `Mat.1.1`, `H3063G`).',
    '- Dentro das tags `<strong="...">Nome</strong>`, traduza APENAS o nome visível para a grafia bíblica em português (ex.: `<strong="G2385I">James</strong>` -> `<strong="G2385I">Tiago</strong>`; `<strong="G3137G">Mary</strong>` -> `<strong="G3137G">Maria</strong>`; `<strong="H0836">Asher</strong>` -> `<strong="H0836">Aser</strong>`).',
    '- Preserve palavras gregas, hebraicas e aramaicas entre parênteses intactas.',
    '- Remova o símbolo "#" solto no início de frases.',
    '- OBRIGATÓRIO: devolva APENAS um objeto JSON válido com todas as chaves numéricas recebidas (ex.: {"0":"...","1":"..."}), sem texto antes ou depois.'
  ].join('\n');

  const totalBatches = Math.ceil(pending.length / MAX_TIPNR_PER_REQUEST);
  let translatedCount = 0;
  let requestsUsed = 0;
  let lastModelId = '';

  for (let b = 0; b < totalBatches; b++) {
    if (signal && signal.aborted) {
      const abortErr = new Error('Tradução cancelada.');
      abortErr.code = 'ABORTED';
      throw abortErr;
    }

    const slice = pending.slice(b * MAX_TIPNR_PER_REQUEST, (b + 1) * MAX_TIPNR_PER_REQUEST);
    if (typeof onProgress === 'function') {
      onProgress({
        batchIndex: b + 1,
        totalBatches,
        translatedSoFar: translatedCount,
        totalPending: pending.length
      });
    }

    const res = await requestTranslationChunkFromGemini({
      items: slice.map((x) => x.rawDesc),
      systemInstruction,
      signal
    });
    requestsUsed++;
    lastModelId = res.modelId || lastModelId;

    const pairs = [];
    for (let i = 0; i < slice.length; i++) {
      const tr = repairTruncatedTipnrTags(res.map[String(i)] || '');
      if (tr) {
        pairs.push({ src: slice[i].cacheKey, pt: tr });
      }
    }

    if (pairs.length) {
      await saveMaculaPtEntries('longtext', pairs);
      translatedCount += pairs.length;
    }

    if (b + 1 < totalBatches) {
      await sleepAbortable(INTER_BATCH_DELAY_MS, signal);
    }
  }

  if (translatedCount > 0) {
    clearStepBibleCache();
  }

  return {
    totalPending: pending.length,
    translatedCount,
    requestsUsed,
    modelId: lastModelId
  };
}

/**
 * Traduz sob demanda um versículo da Peshitta Siríaca (`etcbc_peshitta.db`) para PT-BR
 * com tradução fiel do texto siríaco + glossário palavra por palavra, salvando em `longtext`.
 */
export async function translatePeshittaVerseOnDemand({
  book = 0,
  chapter = 1,
  verse = 1,
  refPt = '',
  textSyriac = '',
  textEtcbc = '',
  tokens = [],
  forceRetranslate = false,
  signal = null
} = {}) {
  const cacheKey = buildPeshittaVerseCacheKey(book, chapter, verse);
  const syrClean = String(textSyriac || '').trim();
  if (!cacheKey || !syrClean) {
    return { cacheKey, translated: false, fromCache: false, textPt: '', modelId: '' };
  }

  await initMaculaPtCache();
  if (!forceRetranslate) {
    const existing = getCachedMaculaPt('longtext', cacheKey);
    if (existing) {
      return { cacheKey, translated: false, fromCache: true, textPt: existing, modelId: '' };
    }
  }

  if (!hasGeminiApiKey()) {
    throw new Error('Configure sua chave gratuita em Configurações → Assistente IA para traduzir a Peshitta Siríaca.');
  }

  const tokList = Array.isArray(tokens) ? tokens.slice(0, 45) : [];
  const wordsBlock = tokList
    .map((t, idx) => `${idx + 1}. ${t.surfaceSyr}${t.translit ? ` (${t.translit})` : ''}${t.surfaceEtcbc ? ` [${t.surfaceEtcbc}]` : ''}`)
    .join('\n');

  const systemInstruction = [
    'Você é um especialista em siríaco bíblico (Peshitta — Antigo Testamento) traduzindo diretamente do siríaco para o português do Brasil.',
    'Formato obrigatório da resposta (texto simples, sem markdown de blocos de código):',
    'Tradução literal (Peshitta): <tradução fiel e clara do versículo siríaco em português do Brasil>',
    '',
    'Glossário palavra por palavra:',
    '• <palavra siríaca> (<transliteração>) — <sentido conciso em português>',
    '',
    'Regras estritas:',
    '- Traduza diretamente o texto siríaco da Peshitta (evite copiar mecanicamente o hebraico caso a Peshitta tenha nuance própria).',
    '- Seja conciso, preciso e acadêmico. Não acrescente introduções nem conclusões fora do formato acima.'
  ].join('\n');

  const userPrompt = [
    `Passagem: ${refPt || `${book} ${chapter}:${verse}`}`,
    `Texto siríaco (Peshitta): ${syrClean}`,
    textEtcbc ? `Transcrição consonantal ETCBC: ${textEtcbc}` : '',
    wordsBlock ? `Palavras:\n${wordsBlock}` : ''
  ].filter(Boolean).join('\n');

  const res = await callGeminiWithFallback({
    systemInstruction,
    userPrompt,
    routeHint: 'traduzir versiculo siriaco peshitta pt-br',
    maxOutputTokens: 2048,
    signal
  });

  const cleanPt = stripCodeFences(res.text);
  if (!cleanPt) {
    throw new Error('A IA não retornou uma tradução válida para este versículo da Peshitta.');
  }

  await saveMaculaPtEntries('longtext', [{ src: cacheKey, pt: cleanPt }]);
  clearPeshittaCache();

  return {
    cacheKey,
    translated: true,
    fromCache: false,
    textPt: cleanPt,
    modelId: res.modelId
  };
}

/**
 * Traduz sob demanda uma análise de colação crítica do `BibCrit` (`bibcrit.db`) para PT-BR
 * e grava permanentemente no bucket `longtext` do IndexedDB.
 */
export async function translateBibCritCollationOnDemand({
  collationId = 0,
  title = '',
  summaryOrig = '',
  forceRetranslate = false,
  signal = null
} = {}) {
  const cacheKey = buildBibCritCollationCacheKey(collationId);
  const srcText = String(summaryOrig || '').trim();
  if (!cacheKey || !srcText) {
    return { cacheKey, translated: false, fromCache: false, textPt: srcText, modelId: '' };
  }

  await initMaculaPtCache();
  if (!forceRetranslate) {
    const existing = getCachedMaculaPt('longtext', cacheKey);
    if (existing) {
      return { cacheKey, translated: false, fromCache: true, textPt: existing, modelId: '' };
    }
  }

  if (!hasGeminiApiKey()) {
    throw new Error('Configure sua chave gratuita em Configurações → Assistente IA para traduzir colações críticas.');
  }

  const systemInstruction = [
    'Você é um especialista em crítica textual bíblica traduzindo uma análise do projeto BibCrit do inglês para o português do Brasil.',
    'Regras estritas:',
    '- Preserve siglas de testemunhas e edições críticas (MT, LXX, DSS, SP, Peshitta, Targum, Vulgata, SBLGNT, NA28, TR, Vorlage).',
    '- Preserve intactas todas as palavras em hebraico, aramaico, siríaco e grego.',
    '- Adapte nomes de livros bíblicos para o padrão brasileiro (Genesis -> Gênesis, Isaiah -> Isaías, 1 Samuel -> 1 Samuel, Psalms -> Salmos).',
    '- Mantenha precisão acadêmica, clareza e naturalidade em português do Brasil, sem adicionar comentários externos.',
    '- Responda APENAS com o texto traduzido.'
  ].join('\n');

  const userPrompt = [
    title ? `Título da colação: ${title}` : '',
    'Texto para traduzir para português do Brasil:',
    srcText
  ].filter(Boolean).join('\n\n');

  const res = await callGeminiWithFallback({
    systemInstruction,
    userPrompt,
    routeHint: 'traduzir colacao critica biblica pt-br',
    maxOutputTokens: 2048,
    signal
  });

  const cleanPt = stripCodeFences(res.text);
  if (!cleanPt) {
    throw new Error('A IA não retornou uma tradução válida para esta colação.');
  }

  await saveMaculaPtEntries('longtext', [{ src: cacheKey, pt: cleanPt }]);
  clearBibCritCache();

  return {
    cacheKey,
    translated: true,
    fromCache: false,
    textPt: cleanPt,
    modelId: res.modelId
  };
}

/**
 * Traduz sob demanda um verbete do Open Scriptures (`hebrew_lexicon.db` — Brown-Driver-Briggs + Strong)
 * para PT-BR e grava permanentemente no bucket `longtext` do IndexedDB.
 */
export async function translateHebrewLexiconEntryOnDemand({
  bdbId = '',
  strongId = '',
  lemmaHeb = '',
  rootHeb = '',
  bdbText = '',
  strongMeaning = '',
  strongUsage = '',
  strongSource = '',
  forceRetranslate = false,
  signal = null
} = {}) {
  const cacheKey = buildHebrewLexiconCacheKey(bdbId, strongId);
  const bdbClean = String(bdbText || '').trim();
  const sMean = String(strongMeaning || '').trim();
  const sUse = String(strongUsage || '').trim();
  const sSrc = String(strongSource || '').trim();

  if (!cacheKey || (!bdbClean && !sMean && !sUse && !sSrc)) {
    return { cacheKey, translated: false, fromCache: false, textPt: '', modelId: '' };
  }

  await initMaculaPtCache();
  if (!forceRetranslate) {
    const existing = getCachedMaculaPt('longtext', cacheKey);
    if (existing) {
      return { cacheKey, translated: false, fromCache: true, textPt: existing, modelId: '' };
    }
  }

  if (!hasGeminiApiKey()) {
    throw new Error('Configure sua chave gratuita em Configurações → Assistente IA para traduzir verbetes do BDB/Strong.');
  }

  const systemInstruction = [
    'Você é um lexicógrafo de hebraico e aramaico bíblico traduzindo um verbete do Open Scriptures HebrewLexicon (Brown-Driver-Briggs + Strong) do inglês para o português do Brasil.',
    'Regras estritas:',
    '- Preserve a estrutura numerada de sentidos, subtópicos e quebras de linha (ex.: "1.", "2.", "a.", "b.").',
    '- Preserve intactas todas as palavras em hebraico, aramaico, árabe, siríaco, grego, transliterações, códigos Strong (H430, H1254), IDs BDB e nomes dos binyanim/troncos verbais (Qal, Niphal, Piel, Pual, Hiphil, Hophal, Hithpael, Peal, Pael, Aphel).',
    '- Adapte siglas de livros bíblicos para o padrão brasileiro (Gen -> Gn, Ex -> Êx, Lev -> Lv, Num -> Nm, Deut -> Dt, Josh -> Js, Judg -> Jz, 1 Sam -> 1Sm, 1 Kgs -> 1Rs, Ps -> Sl, Prov -> Pv, Isa -> Is, Jer -> Jr, Ezek -> Ez, Dan -> Dn).',
    '- Se houver seção BDB e seção Strong, organize de forma limpa em texto simples (sem blocos de código markdown), sem inventar sentidos nem adicionar comentários externos.',
    '- Responda APENAS com o texto traduzido do verbete.'
  ].join('\n');

  const promptParts = [
    `Verbete: ${lemmaHeb || '—'}${bdbId ? ` [BDB ${bdbId}]` : ''}${strongId ? ` [Strong ${strongId}]` : ''}${rootHeb ? ` (Raiz: ${rootHeb})` : ''}`
  ];
  if (bdbClean) {
    promptParts.push(`Texto Brown-Driver-Briggs (BDB):\n${bdbClean.slice(0, 5000)}`);
  }
  if (sMean || sUse || sSrc) {
    const strongBlock = [
      sMean ? `Meaning: ${sMean}` : '',
      sUse ? `Usage: ${sUse}` : '',
      sSrc ? `Source: ${sSrc}` : ''
    ].filter(Boolean).join('\n');
    promptParts.push(`Dados Strong (${strongId || 'AT'}):\n${strongBlock}`);
  }

  const res = await callGeminiWithFallback({
    systemInstruction,
    userPrompt: promptParts.join('\n\n'),
    routeHint: 'traduzir verbete bdb strong hebraico pt-br',
    maxOutputTokens: 4096,
    signal
  });

  const cleanPt = stripCodeFences(res.text);
  if (!cleanPt) {
    throw new Error('A IA não retornou uma tradução válida para este verbete BDB/Strong.');
  }

  await saveMaculaPtEntries('longtext', [{ src: cacheKey, pt: cleanPt }]);
  clearHebrewLexiconCache();

  return {
    cacheKey,
    translated: true,
    fromCache: false,
    textPt: cleanPt,
    modelId: res.modelId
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
    return {
      available: Boolean(dbInfo && dbInfo.path),
      total: 0,
      translatedCount: 0,
      allTerms: [],
      pending: [],
      allVariantNotes: [],
      pendingVariantNotes: []
    };
  }

  const [tokRows, lexRows, varRows] = await Promise.all([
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
    ).catch(() => []),
    queryExternalDbByPath(
      dbInfo.path,
      `SELECT DISTINCT meaning_variants, spelling_variants
       FROM step_tokens
       WHERE book = ? AND chapter = ?
         AND (
           (meaning_variants IS NOT NULL AND TRIM(meaning_variants) != '')
           OR (spelling_variants IS NOT NULL AND TRIM(spelling_variants) != '')
         )`,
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

  const varNoteMap = new Map();
  const pushVarNote = (raw) => {
    const clean = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!clean || clean.length < 3) return;
    const low = clean.toLowerCase();
    if (!varNoteMap.has(low)) varNoteMap.set(low, clean);
  };
  for (const vr of varRows) {
    pushVarNote(vr.meaning_variants);
    pushVarNote(vr.spelling_variants);
  }
  const allVariantNotes = Array.from(varNoteMap.values());
  const pendingVariantNotes = allVariantNotes.filter((n) => !hasCachedMaculaPt('note', n));

  return {
    available: true,
    total: allTerms.length,
    translatedCount,
    allTerms,
    pending,
    allVariantNotes,
    pendingVariantNotes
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
      pendingVariantNotesCount: 0,
      estChapterGlossRequests: 0,
      totalStepGlossesCount: 0
    };
  }

  const [chInfo, totalStepGlossesCount] = await Promise.all([
    book > 0 && chapter > 0
      ? analyzeStepGlossesForScope({ book, chapter })
      : Promise.resolve({
          available: true,
          total: 0,
          translatedCount: 0,
          allTerms: [],
          pending: [],
          allVariantNotes: [],
          pendingVariantNotes: []
        }),
    getTotalStepGlossesCount()
  ]);

  const glossReqs = chInfo.pending.length ? Math.ceil(chInfo.pending.length / MAX_GLOSSES_PER_REQUEST) : 0;
  const noteReqs = chInfo.pendingVariantNotes.length ? Math.ceil(chInfo.pendingVariantNotes.length / MAX_NOTES_PER_REQUEST) : 0;

  return {
    available: true,
    totalChapterGlossesCount: chInfo.total,
    translatedChapterGlossesCount: chInfo.translatedCount,
    pendingChapterGlossesCount: chInfo.pending.length,
    pendingVariantNotesCount: chInfo.pendingVariantNotes.length,
    estChapterGlossRequests: glossReqs + noteReqs,
    totalStepGlossesCount
  };
}

// =============================================================================
// MOTOR GENÉRICO REUTILIZÁVEL PARA PRÓXIMOS BANCOS EXTERNOS (BLOCO 30)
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
      pendingVariantNotesCount: 0,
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
    totalSpeakersCount: spkInfo.total,
    translatedSpeakersCount: spkInfo.translatedCount,
    cachedSpeakersCount: spkInfo.cachedCount,
    staticSpeakersCount: spkInfo.staticCount,
    pendingSpeakersCount: spkInfo.pending.length,
    estSpeakerRequests: spkInfo.pending.length ? Math.ceil(spkInfo.pending.length / MAX_SPEAKERS_PER_REQUEST) : 0,
    totalNotesCount: noteInfo.total,
    translatedNotesCount: noteInfo.translatedCount,
    pendingNotesCount: noteInfo.pending.length,
    estNoteRequests: noteInfo.pending.length ? Math.ceil(noteInfo.pending.length / MAX_NOTES_PER_REQUEST) : 0,
    totalChapterGlossesCount: chGlossInfo.total,
    translatedChapterGlossesCount: chGlossInfo.translatedCount,
    pendingChapterGlossesCount: chGlossInfo.pending.length,
    estChapterGlossRequests: chGlossInfo.pending.length ? Math.ceil(chGlossInfo.pending.length / MAX_GLOSSES_PER_REQUEST) : 0,
    totalBibleGlossesCount,
    translatedBibleGlossesCount,
    pendingBibleGlossesCount,
    lxx: lxxInfo,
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
  const glossRes = await runBatchedTranslation({
    bucket: 'gloss',
    uniqueTerms: forceRetranslate ? stepChInfo.allTerms : stepChInfo.pending,
    batchSize: MAX_GLOSSES_PER_REQUEST,
    forceRetranslate,
    signal,
    onProgress
  });

  const variantTerms = forceRetranslate ? stepChInfo.allVariantNotes : stepChInfo.pendingVariantNotes;
  if (!variantTerms.length) {
    return glossRes;
  }

  const noteRes = await runBatchedTranslation({
    bucket: 'note',
    uniqueTerms: variantTerms,
    batchSize: MAX_NOTES_PER_REQUEST,
    forceRetranslate,
    signal,
    onProgress
  });

  return {
    bucket: 'gloss',
    totalPending: glossRes.totalPending + noteRes.totalPending,
    translatedCount: glossRes.translatedCount + noteRes.translatedCount,
    missingCount: glossRes.missingCount + noteRes.missingCount,
    requestsUsed: glossRes.requestsUsed + noteRes.requestsUsed,
    modelId: noteRes.modelId || glossRes.modelId
  };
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

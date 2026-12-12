/**
 * Cliente Gemini Text-to-Speech (PT-BR) via Gemini API nativa (`generativelanguage.googleapis.com`).
 *
 * - Resolve o erro 401 da API legada `texttospeech.googleapis.com` (que exigia OAuth2) usando
 *   diretamente as mesmas API keys do Google AI Studio (Instância Free e Instância Pro) já
 *   configuradas pelo usuário em Configurações → IA.
 * - Utiliza os modelos oficiais `gemini-3.8-flash-lite-tts` (rápido e econômico) e
 *   `gemini-3.8-flash-tts` (alta fidelidade) com cascata automática e failover entre instâncias.
 * - Quando roda na Instância Free Tier, o custo é US$ 0,00.
 * - Quando roda na Instância Pro, valida e debita o custo real (por tokens) no cofre mensal
 *   compartilhado (`proMonthlyBudgetUsd`), bloqueando antes da chamada ou alternando para a Free
 *   Tier / Android Local caso o teto seja atingido.
 */

import {
  estimateRequestCostUsd,
  getGeminiConfig,
  getInstanceApiKey,
  getMonthlyProUsageSnapshot,
  getPacificMonthStamp,
  isFreeAvailableNow,
  isProAvailableNow,
  markInstancePaused,
  recordDailyUsage,
  resolveExecutionInstanceOrder
} from './gemini-config.js';

const GEMINI_TTS_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const CLOUD_TTS_CFG_KEY = 'estudo_biblico_cloud_tts_cfg_v1';
const CLOUD_TTS_USAGE_KEY = 'estudo_biblico_cloud_tts_usage_v1';

const MODEL_FLASH_LITE_TTS = 'gemini-3.8-flash-lite-tts';
const MODEL_FLASH_HD_TTS = 'gemini-3.8-flash-tts';

// Referência de custo conservadora (USD por 1M tokens) na Instância Pro (Free Tier = US$ 0,00)
// Áudio é contabilizado pela Gemini API a 25 tokens/segundo (~14.5 chars/s em PT-BR).
export const CLOUD_TTS_TIERS = Object.freeze({
  flash_lite: {
    id: 'flash_lite',
    modelId: MODEL_FLASH_LITE_TTS,
    fallbackModelId: MODEL_FLASH_HD_TTS,
    label: 'Gemini 3.8 Flash-Lite',
    officialFreeBytes: 1_000_000,
    safeFreeBytes: 950_000,
    inputUsdPer1M: 1.0,
    outputAudioUsdPer1M: 12.0
  },
  flash_hd: {
    id: 'flash_hd',
    modelId: MODEL_FLASH_HD_TTS,
    fallbackModelId: MODEL_FLASH_LITE_TTS,
    label: 'Gemini 3.8 Flash HD',
    officialFreeBytes: 1_000_000,
    safeFreeBytes: 950_000,
    inputUsdPer1M: 1.0,
    outputAudioUsdPer1M: 18.0
  }
});

export const CLOUD_TTS_VOICES = Object.freeze([
  {
    name: 'gemini:Aoede',
    prebuiltVoice: 'Aoede',
    modelId: MODEL_FLASH_LITE_TTS,
    shortLabel: 'Aoede • Gemini Flash-Lite',
    label: 'Gemini TTS — Aoede (Feminina • Natural • Flash-Lite)',
    locale: 'pt-BR',
    gender: 'FEMALE',
    tier: 'flash_lite',
    badge: 'Gemini TTS',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'gemini:Kore',
    prebuiltVoice: 'Kore',
    modelId: MODEL_FLASH_LITE_TTS,
    shortLabel: 'Kore • Gemini Flash-Lite',
    label: 'Gemini TTS — Kore (Feminina • Firme e clara • Flash-Lite)',
    locale: 'pt-BR',
    gender: 'FEMALE',
    tier: 'flash_lite',
    badge: 'Gemini TTS',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'gemini:Leda',
    prebuiltVoice: 'Leda',
    modelId: MODEL_FLASH_LITE_TTS,
    shortLabel: 'Leda • Gemini Flash-Lite',
    label: 'Gemini TTS — Leda (Feminina • Suave • Flash-Lite)',
    locale: 'pt-BR',
    gender: 'FEMALE',
    tier: 'flash_lite',
    badge: 'Gemini TTS',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'gemini:Zephyr',
    prebuiltVoice: 'Zephyr',
    modelId: MODEL_FLASH_LITE_TTS,
    shortLabel: 'Zephyr • Gemini Flash-Lite',
    label: 'Gemini TTS — Zephyr (Feminina • Leve • Flash-Lite)',
    locale: 'pt-BR',
    gender: 'FEMALE',
    tier: 'flash_lite',
    badge: 'Gemini TTS',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'gemini:Charon',
    prebuiltVoice: 'Charon',
    modelId: MODEL_FLASH_LITE_TTS,
    shortLabel: 'Charon • Gemini Flash-Lite',
    label: 'Gemini TTS — Charon (Masculina • Informativa • Flash-Lite)',
    locale: 'pt-BR',
    gender: 'MALE',
    tier: 'flash_lite',
    badge: 'Gemini TTS',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'gemini:Fenrir',
    prebuiltVoice: 'Fenrir',
    modelId: MODEL_FLASH_LITE_TTS,
    shortLabel: 'Fenrir • Gemini Flash-Lite',
    label: 'Gemini TTS — Fenrir (Masculina • Grave • Flash-Lite)',
    locale: 'pt-BR',
    gender: 'MALE',
    tier: 'flash_lite',
    badge: 'Gemini TTS',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'gemini:Puck',
    prebuiltVoice: 'Puck',
    modelId: MODEL_FLASH_LITE_TTS,
    shortLabel: 'Puck • Gemini Flash-Lite',
    label: 'Gemini TTS — Puck (Masculina • Dinâmica • Flash-Lite)',
    locale: 'pt-BR',
    gender: 'MALE',
    tier: 'flash_lite',
    badge: 'Gemini TTS',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'gemini:Orus',
    prebuiltVoice: 'Orus',
    modelId: MODEL_FLASH_LITE_TTS,
    shortLabel: 'Orus • Gemini Flash-Lite',
    label: 'Gemini TTS — Orus (Masculina • Firme • Flash-Lite)',
    locale: 'pt-BR',
    gender: 'MALE',
    tier: 'flash_lite',
    badge: 'Gemini TTS',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'gemini-hd:Aoede',
    prebuiltVoice: 'Aoede',
    modelId: MODEL_FLASH_HD_TTS,
    shortLabel: 'Aoede • Gemini Flash HD',
    label: 'Gemini TTS — Aoede Estúdio (Feminina • Alta fidelidade HD)',
    locale: 'pt-BR',
    gender: 'FEMALE',
    tier: 'flash_hd',
    badge: 'Gemini HD',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'gemini-hd:Charon',
    prebuiltVoice: 'Charon',
    modelId: MODEL_FLASH_HD_TTS,
    shortLabel: 'Charon • Gemini Flash HD',
    label: 'Gemini TTS — Charon Estúdio (Masculina • Alta fidelidade HD)',
    locale: 'pt-BR',
    gender: 'MALE',
    tier: 'flash_hd',
    badge: 'Gemini HD',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'gemini-hd:Fenrir',
    prebuiltVoice: 'Fenrir',
    modelId: MODEL_FLASH_HD_TTS,
    shortLabel: 'Fenrir • Gemini Flash HD',
    label: 'Gemini TTS — Fenrir Estúdio (Masculina • Grave • Alta fidelidade HD)',
    locale: 'pt-BR',
    gender: 'MALE',
    tier: 'flash_hd',
    badge: 'Gemini HD',
    engine: 'cloud',
    offline: false
  }
]);

// Mapeamento transparente de vozes salvas na versão anterior (Cloud TTS legado -> Gemini TTS)
const LEGACY_VOICE_MAP = Object.freeze({
  'pt-BR-Neural2-A': 'gemini:Aoede',
  'pt-BR-Neural2-B': 'gemini:Charon',
  'pt-BR-Neural2-C': 'gemini:Leda',
  'pt-BR-Chirp3-HD-Aoede': 'gemini-hd:Aoede',
  'pt-BR-Chirp3-HD-Fenrir': 'gemini-hd:Fenrir',
  'pt-BR-Wavenet-A': 'gemini:Kore',
  'pt-BR-Wavenet-B': 'gemini:Orus',
  'pt-BR-Standard-A': 'gemini:Zephyr',
  'pt-BR-Standard-B': 'gemini:Puck'
});

export const DEFAULT_CLOUD_TTS_VOICE = 'gemini:Aoede';

const DEFAULT_CLOUD_TTS_CFG = Object.freeze({
  enabled: true,
  allowProCreditsAfterFreeTier: true,
  customApiKey: '',
  pausedMonth: '',
  pausedReason: ''
});

function readJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch (err) {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    // noop
  }
}

export function utf8ByteLength(text) {
  const s = String(text || '');
  if (!s) return 0;
  try {
    return new TextEncoder().encode(s).length;
  } catch (err) {
    return unescape(encodeURIComponent(s)).length;
  }
}

function normalizeVoiceId(voiceName) {
  const raw = String(voiceName || '').trim();
  if (!raw) return DEFAULT_CLOUD_TTS_VOICE;
  if (LEGACY_VOICE_MAP[raw]) return LEGACY_VOICE_MAP[raw];
  return raw;
}

export function isCloudTtsVoiceName(voiceName) {
  const raw = String(voiceName || '').trim();
  if (!raw) return false;
  if (LEGACY_VOICE_MAP[raw]) return true;
  if (CLOUD_TTS_VOICES.some((v) => v.name === raw)) return true;
  if (/^(gemini|gemini-hd):/i.test(raw)) return true;
  if (/^pt-BR-(Neural2|Chirp3-HD|Wavenet|Standard)-/i.test(raw)) return true;
  return false;
}

export function getCloudTtsVoiceMeta(voiceName) {
  const normalized = normalizeVoiceId(voiceName);
  return CLOUD_TTS_VOICES.find((v) => v.name === normalized) || CLOUD_TTS_VOICES[0];
}

export function getVoiceTierId(voiceName) {
  const meta = getCloudTtsVoiceMeta(voiceName);
  return (meta && meta.tier) || 'flash_lite';
}

export function getCloudTtsConfig() {
  const saved = readJson(CLOUD_TTS_CFG_KEY, {});
  const merged = {
    ...DEFAULT_CLOUD_TTS_CFG,
    ...saved
  };
  merged.enabled = merged.enabled !== false;
  merged.allowProCreditsAfterFreeTier = merged.allowProCreditsAfterFreeTier !== false;
  merged.customApiKey = typeof merged.customApiKey === 'string' ? merged.customApiKey.trim() : '';

  const curMonth = getPacificMonthStamp();
  if (merged.pausedMonth && merged.pausedMonth !== curMonth) {
    merged.pausedMonth = '';
    merged.pausedReason = '';
  }
  return merged;
}

export function updateCloudTtsConfig(partial = {}) {
  const cur = getCloudTtsConfig();
  const next = {
    ...cur,
    ...(partial && typeof partial === 'object' ? partial : {})
  };
  next.enabled = next.enabled !== false;
  next.allowProCreditsAfterFreeTier = next.allowProCreditsAfterFreeTier !== false;
  next.customApiKey = typeof next.customApiKey === 'string' ? next.customApiKey.trim() : '';

  if (partial && partial.customApiKey !== undefined && next.customApiKey !== cur.customApiKey) {
    next.pausedMonth = '';
    next.pausedReason = '';
  }

  writeJson(CLOUD_TTS_CFG_KEY, next);
  return getCloudTtsConfig();
}

export function resetCloudTtsMonthlyPause() {
  return updateCloudTtsConfig({ pausedMonth: '', pausedReason: '' });
}

/**
 * Resolve a ordem de instâncias (Free/Pro/Custom) para o Gemini TTS.
 * - Se `allowProCreditsAfterFreeTier` estiver desmarcado, prioriza somente a Instância Free
 *   (custo US$ 0,00) para nunca consumir os créditos Pro.
 * - Se marcado, respeita a prioridade configurada em Configurações → IA com failover automático.
 */
function resolveTtsCandidates(ttsCfgInput = null, gemCfgInput = null) {
  const ttsCfg = ttsCfgInput || getCloudTtsConfig();
  const gemCfg = gemCfgInput || getGeminiConfig();

  if (ttsCfg.customApiKey) {
    return {
      candidates: [{ instance: 'custom', apiKey: ttsCfg.customApiKey }],
      proCheck: isProAvailableNow(gemCfg),
      freeCheck: isFreeAvailableNow(gemCfg)
    };
  }

  const proCheck = isProAvailableNow(gemCfg);
  const freeCheck = isFreeAvailableNow(gemCfg);

  if (!ttsCfg.allowProCreditsAfterFreeTier) {
    const candidates = [];
    if (gemCfg.freeEnabled && gemCfg.freeApiKey && (freeCheck.ok || freeCheck.inCooldown)) {
      candidates.push({ instance: 'free', apiKey: gemCfg.freeApiKey });
    }
    return { candidates, proCheck, freeCheck };
  }

  const resolution = resolveExecutionInstanceOrder({ taskKind: 'tts' });
  const seen = new Set();
  const candidates = [];

  for (const inst of resolution.order) {
    const key = getInstanceApiKey(inst);
    if (key && !seen.has(inst)) {
      seen.add(inst);
      candidates.push({ instance: inst, apiKey: key });
    }
  }

  return { candidates, proCheck, freeCheck };
}

export function resolveCloudTtsApiKey() {
  const { candidates } = resolveTtsCandidates();
  if (candidates.length) {
    return { apiKey: candidates[0].apiKey, source: candidates[0].instance };
  }
  const ttsCfg = getCloudTtsConfig();
  if (ttsCfg.customApiKey) {
    return { apiKey: ttsCfg.customApiKey, source: 'custom' };
  }
  const gemCfg = getGeminiConfig();
  if (gemCfg.freeEnabled && gemCfg.freeApiKey) {
    return { apiKey: gemCfg.freeApiKey, source: 'free' };
  }
  if (gemCfg.proEnabled && gemCfg.proApiKey) {
    return { apiKey: gemCfg.proApiKey, source: 'pro' };
  }
  return { apiKey: '', source: '' };
}

function createEmptyMonthlyUsage(month) {
  return {
    month,
    totalBytes: 0,
    requests: 0,
    freeRequests: 0,
    proRequests: 0,
    estimatedUsd: 0,
    lastInstance: '',
    lastModelId: '',
    byTier: {
      flash_lite: 0,
      flash_hd: 0
    }
  };
}

export function getCloudTtsMonthlyUsage() {
  const curMonth = getPacificMonthStamp();
  const saved = readJson(CLOUD_TTS_USAGE_KEY, null);
  if (!saved || saved.month !== curMonth) {
    return createEmptyMonthlyUsage(curMonth);
  }
  const byTier = saved.byTier && typeof saved.byTier === 'object' ? saved.byTier : {};
  return {
    month: curMonth,
    totalBytes: Math.max(0, Number(saved.totalBytes) || 0),
    requests: Math.max(0, Number(saved.requests) || 0),
    freeRequests: Math.max(0, Number(saved.freeRequests) || 0),
    proRequests: Math.max(0, Number(saved.proRequests) || 0),
    estimatedUsd: Math.max(0, Number(saved.estimatedUsd) || 0),
    lastInstance: typeof saved.lastInstance === 'string' ? saved.lastInstance : '',
    lastModelId: typeof saved.lastModelId === 'string' ? saved.lastModelId : '',
    byTier: {
      flash_lite: Math.max(0, Number(byTier.flash_lite) || 0),
      flash_hd: Math.max(0, Number(byTier.flash_hd) || 0)
    }
  };
}

/**
 * Estima de forma conservadora o custo de um trecho na Instância Pro (na Free Tier o custo é US$ 0,00).
 * Fórmula: ~3 bytes por token de texto + ~14,5 caracteres/s de fala × 25 tokens/s de áudio.
 */
function estimateProUsdForText(tierMeta, text) {
  const chars = String(text || '').length;
  const bytes = utf8ByteLength(text);
  if (chars <= 0) return 0;
  const estPromptTokens = Math.max(8, Math.ceil(bytes / 3));
  const estAudioSeconds = Math.max(1.2, chars / 14.5);
  const estAudioTokens = Math.ceil(estAudioSeconds * 25);
  const usd =
    (estPromptTokens / 1_000_000) * (tierMeta.inputUsdPer1M || 1.0) +
    (estAudioTokens / 1_000_000) * (tierMeta.outputAudioUsdPer1M || 12.0);
  return Number(Math.max(0, usd).toFixed(6));
}

export function estimateCloudTtsRequestCost(voiceName, text) {
  const tierId = getVoiceTierId(voiceName);
  const tierMeta = CLOUD_TTS_TIERS[tierId] || CLOUD_TTS_TIERS.flash_lite;
  const bytes = utf8ByteLength(text);
  const usage = getCloudTtsMonthlyUsage();
  const usedInTier = usage.byTier[tierId] || 0;
  const { candidates } = resolveTtsCandidates();
  const primaryInst = candidates.length ? candidates[0].instance : '';
  const usesOnlyFreeTier = primaryInst === 'free';
  const proEstimatedCostUsd = estimateProUsdForText(tierMeta, text);
  const estimatedCostUsd = usesOnlyFreeTier ? 0 : proEstimatedCostUsd;

  const freeRemaining = Math.max(0, tierMeta.safeFreeBytes - usedInTier);

  return {
    tierId,
    tierMeta,
    bytes,
    usedInTier,
    freeLimitBytes: tierMeta.safeFreeBytes,
    freeRemainingBytes: freeRemaining,
    billableBytes: usesOnlyFreeTier ? 0 : bytes,
    proEstimatedCostUsd,
    estimatedCostUsd,
    usesOnlyFreeTier
  };
}

/**
 * Verifica ANTES de enviar qualquer requisição ao Gemini TTS se há chave (Free ou Pro),
 * conexão e saldo seguro dentro do teto mensal de créditos Pro.
 */
export function checkCloudTtsBudget(voiceName = DEFAULT_CLOUD_TTS_VOICE, text = '') {
  const ttsCfg = getCloudTtsConfig();
  const gemCfg = getGeminiConfig();
  const monthlyPro = getMonthlyProUsageSnapshot();
  const { candidates, proCheck, freeCheck } = resolveTtsCandidates(ttsCfg, gemCfg);
  const costInfo = estimateCloudTtsRequestCost(voiceName, text);
  const remainingProUsd = Math.max(0, Number((gemCfg.proMonthlyBudgetUsd - monthlyPro.estimatedUsd).toFixed(6)));
  const curMonth = getPacificMonthStamp();
  const hasAnyKey = Boolean(ttsCfg.customApiKey || (gemCfg.proEnabled && gemCfg.proApiKey) || (gemCfg.freeEnabled && gemCfg.freeApiKey));

  const primaryCandidate = candidates[0] || null;
  const baseInfo = {
    ...costInfo,
    keySource: primaryCandidate ? primaryCandidate.instance : '',
    proSpentUsd: monthlyPro.estimatedUsd,
    proBudgetUsd: gemCfg.proMonthlyBudgetUsd,
    remainingProUsd,
    month: curMonth
  };

  if (!ttsCfg.enabled) {
    return {
      ...baseInfo,
      allowed: false,
      fallbackToLocal: true,
      code: 'DISABLED',
      reason: 'Gemini TTS desativado nas configurações. Usando voz local do Android.'
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ...baseInfo,
      allowed: false,
      fallbackToLocal: true,
      code: 'OFFLINE',
      reason: 'Sem conexão com a internet. Usando voz local do Android.'
    };
  }

  if (!hasAnyKey) {
    return {
      ...baseInfo,
      allowed: false,
      fallbackToLocal: true,
      code: 'NO_KEY',
      reason: 'Configure ao menos uma chave (Free Tier ou Pro) em Configurações → IA para ativar o Gemini TTS. Usando voz local do Android.'
    };
  }

  if (ttsCfg.pausedMonth === curMonth) {
    return {
      ...baseInfo,
      allowed: false,
      fallbackToLocal: true,
      code: 'TTS_PAUSED_MONTH',
      reason: ttsCfg.pausedReason || 'Gemini TTS pausado neste mês para proteger seus créditos. Usando voz local do Android.'
    };
  }

  if (!candidates.length) {
    if (!ttsCfg.allowProCreditsAfterFreeTier && !(gemCfg.freeEnabled && gemCfg.freeApiKey)) {
      return {
        ...baseInfo,
        allowed: false,
        fallbackToLocal: true,
        code: 'NO_FREE_KEY',
        reason: 'Uso de créditos Pro está desmarcado para voz e a chave Free Tier não está ativa. Ative a chave Free ou permita créditos Pro.'
      };
    }
    return {
      ...baseInfo,
      allowed: false,
      fallbackToLocal: true,
      code: 'NO_AVAILABLE_INSTANCE',
      reason: proCheck.reason || freeCheck.reason || 'Nenhuma instância Gemini disponível agora. Usando voz local do Android.'
    };
  }

  // Filtra candidatos viáveis respeitando a trava rígida de USD da Instância Pro
  const viable = candidates.filter((cand) => {
    if (cand.instance !== 'pro') return true;
    if (gemCfg.proPausedMonth === curMonth) return false;
    return monthlyPro.estimatedUsd + costInfo.proEstimatedCostUsd <= gemCfg.proMonthlyBudgetUsd;
  });

  if (!viable.length) {
    markInstancePaused('pro', {
      untilMonth: true,
      reason: `Teto mensal de segurança atingido (US$ ${monthlyPro.estimatedUsd.toFixed(2)} / US$ ${gemCfg.proMonthlyBudgetUsd.toFixed(2)}). Usando voz local do Android.`
    });
    return {
      ...baseInfo,
      allowed: false,
      fallbackToLocal: true,
      code: 'PRO_BUDGET_WOULD_EXCEED',
      reason: `Limite dos créditos Pro atingido (US$ ${monthlyPro.estimatedUsd.toFixed(2)} / US$ ${gemCfg.proMonthlyBudgetUsd.toFixed(2)}). Alternando para voz local do Android.`
    };
  }

  const chosen = viable[0];
  const usesFree = chosen.instance === 'free';

  return {
    ...baseInfo,
    keySource: chosen.instance,
    usesOnlyFreeTier: usesFree,
    estimatedCostUsd: usesFree ? 0 : costInfo.proEstimatedCostUsd,
    allowed: true,
    fallbackToLocal: false,
    code: usesFree ? 'OK_FREE_TIER' : 'OK_PRO_CREDITS',
    reason: ''
  };
}

export function getCloudTtsStatusSnapshot(voiceName = DEFAULT_CLOUD_TTS_VOICE) {
  const ttsCfg = getCloudTtsConfig();
  const usage = getCloudTtsMonthlyUsage();
  const budget = checkCloudTtsBudget(voiceName, 'A');
  const tierId = getVoiceTierId(voiceName);
  const tierMeta = CLOUD_TTS_TIERS[tierId] || CLOUD_TTS_TIERS.flash_lite;
  const usedTierBytes = usage.byTier[tierId] || 0;
  const freeTierPct = tierMeta.safeFreeBytes > 0
    ? Math.min(100, Math.round((usedTierBytes / tierMeta.safeFreeBytes) * 100))
    : 100;
  const proBudgetPct = budget.proBudgetUsd > 0
    ? Math.min(100, Math.round((budget.proSpentUsd / budget.proBudgetUsd) * 100))
    : 100;

  return {
    enabled: ttsCfg.enabled,
    allowProCreditsAfterFreeTier: ttsCfg.allowProCreditsAfterFreeTier,
    hasCustomApiKey: Boolean(ttsCfg.customApiKey),
    hasEffectiveKey: Boolean(resolveCloudTtsApiKey().apiKey),
    keySource: budget.keySource,
    availableNow: budget.allowed,
    code: budget.code,
    reason: budget.reason,
    month: usage.month,
    totalBytes: usage.totalBytes,
    requests: usage.requests,
    freeRequests: usage.freeRequests,
    proRequests: usage.proRequests,
    cloudTtsUsd: usage.estimatedUsd,
    lastInstance: usage.lastInstance,
    lastModelId: usage.lastModelId,
    tierId,
    tierLabel: tierMeta.label,
    usedTierBytes,
    safeFreeTierBytes: tierMeta.safeFreeBytes,
    freeTierPct,
    proSpentUsd: budget.proSpentUsd,
    proBudgetUsd: budget.proBudgetUsd,
    remainingProUsd: budget.remainingProUsd,
    proBudgetPct,
    pausedThisMonth: Boolean(ttsCfg.pausedMonth && ttsCfg.pausedMonth === getPacificMonthStamp()),
    pausedReason: ttsCfg.pausedReason || ''
  };
}

function recordCloudTtsUsage({ voiceName, text, instance, modelId, usageMetadata, durationSec }) {
  const tierId = getVoiceTierId(voiceName);
  const bytes = utf8ByteLength(text);

  // Monta metadados conservadores caso a API omita usageMetadata
  const estPrompt = Math.max(8, Math.ceil(bytes / 3));
  const estOut = Math.max(25, Math.ceil((Number(durationSec) || Math.max(1.2, String(text || '').length / 14.5)) * 25));
  const effectiveUsage = {
    promptTokenCount: Number(usageMetadata && usageMetadata.promptTokenCount) || estPrompt,
    candidatesTokenCount: Number(usageMetadata && usageMetadata.candidatesTokenCount) || estOut,
    cachedContentTokenCount: Number(usageMetadata && usageMetadata.cachedContentTokenCount) || 0
  };

  const actualCostUsd = instance === 'free'
    ? 0
    : Number(estimateRequestCostUsd(modelId, effectiveUsage).toFixed(6));

  const usage = getCloudTtsMonthlyUsage();
  usage.totalBytes += bytes;
  usage.requests += 1;
  if (instance === 'free') usage.freeRequests += 1;
  else usage.proRequests += 1;
  usage.lastInstance = instance;
  usage.lastModelId = modelId;
  usage.byTier[tierId] = (usage.byTier[tierId] || 0) + bytes;
  usage.estimatedUsd = Number((usage.estimatedUsd + actualCostUsd).toFixed(6));
  writeJson(CLOUD_TTS_USAGE_KEY, usage);

  // Registra no controle unificado de IA (e debita automaticamente a trava Pro se instance === 'pro')
  if (instance === 'pro' || instance === 'free') {
    recordDailyUsage(modelId, effectiveUsage, instance);
  }

  return {
    usage,
    bytes,
    estimatedCostUsd: actualCostUsd,
    usesOnlyFreeTier: instance === 'free'
  };
}

// ============================================================================
// DECODIFICAÇÃO DE ÁUDIO GEMINI (WAV RIFF NATIVO + CONVERSÃO PCM L16 -> WAV)
// ============================================================================

function base64ToUint8Array(base64Str) {
  const clean = String(base64Str || '').replace(/\s+/g, '');
  const binary = window.atob(clean);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function isRiffWaveBytes(bytes) {
  return Boolean(
    bytes &&
    bytes.length >= 44 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && // RIFF
    bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45 // WAVE
  );
}

function parseMimeAudioParams(mimeType) {
  const m = String(mimeType || '');
  const rateMatch = m.match(/rate=(\d+)/i);
  const chanMatch = m.match(/channels=(\d+)/i);
  return {
    sampleRate: rateMatch ? Math.max(8000, Math.min(96000, Number(rateMatch[1]) || 24000)) : 24000,
    numChannels: chanMatch ? Math.max(1, Math.min(2, Number(chanMatch[1]) || 1)) : 1,
    bitsPerSample: 16
  };
}

function extractPcmFromWavBytes(wavBytes) {
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let offset = 12;

  while (offset + 8 <= wavBytes.length) {
    const id =
      String.fromCharCode(wavBytes[offset], wavBytes[offset + 1], wavBytes[offset + 2], wavBytes[offset + 3]);
    const chunkSize = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;

    if (id === 'fmt ' && chunkSize >= 16 && dataStart + 16 <= wavBytes.length) {
      numChannels = view.getUint16(dataStart + 2, true) || 1;
      sampleRate = view.getUint32(dataStart + 4, true) || 24000;
      bitsPerSample = view.getUint16(dataStart + 14, true) || 16;
    } else if (id === 'data') {
      const end = Math.min(wavBytes.length, dataStart + chunkSize);
      return {
        pcm: wavBytes.subarray(dataStart, end),
        sampleRate,
        numChannels,
        bitsPerSample
      };
    }

    offset = dataStart + chunkSize + (chunkSize % 2);
  }

  return {
    pcm: wavBytes.subarray(44),
    sampleRate,
    numChannels,
    bitsPerSample
  };
}

export function pcmToWavBytes(pcmBytes, sampleRate = 24000, numChannels = 1, bitsPerSample = 16) {
  const dataLen = pcmBytes.byteLength;
  const headerLen = 44;
  const out = new Uint8Array(headerLen + dataLen);
  const view = new DataView(out.buffer);
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);

  const writeAscii = (pos, str) => {
    for (let i = 0; i < str.length; i++) {
      out[pos + i] = str.charCodeAt(i);
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataLen, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM linear)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataLen, true);
  out.set(pcmBytes, headerLen);

  return out;
}

function decodeGeminiAudioPartsToBlob(parts) {
  const audioParts = [];
  for (const part of Array.isArray(parts) ? parts : []) {
    const inline = part && (part.inlineData || part.inline_data);
    if (inline && typeof inline.data === 'string' && inline.data.length > 0) {
      audioParts.push({
        data: inline.data,
        mimeType: String(inline.mimeType || inline.mime_type || 'audio/wav')
      });
    }
  }

  if (!audioParts.length) return null;

  // Caso comum: 1 parte de áudio já encapsulada (WAV/MP3/OGG)
  if (audioParts.length === 1) {
    const rawBytes = base64ToUint8Array(audioParts[0].data);
    const mime = audioParts[0].mimeType.toLowerCase();

    if (isRiffWaveBytes(rawBytes)) {
      const info = extractPcmFromWavBytes(rawBytes);
      const byteRate = info.sampleRate * info.numChannels * (info.bitsPerSample / 8);
      const durationSec = byteRate > 0 ? info.pcm.byteLength / byteRate : 0;
      return {
        blob: new Blob([rawBytes], { type: 'audio/wav' }),
        durationSec,
        mimeType: 'audio/wav'
      };
    }

    if (/audio\/(mpeg|mp3|ogg|webm|mp4|aac|flac)/i.test(mime)) {
      return {
        blob: new Blob([rawBytes], { type: audioParts[0].mimeType }),
        durationSec: 0,
        mimeType: audioParts[0].mimeType
      };
    }

    // PCM cru (audio/L16;codec=pcm;rate=24000) -> encapsula em WAV RIFF
    const params = parseMimeAudioParams(audioParts[0].mimeType);
    const wavBytes = pcmToWavBytes(rawBytes, params.sampleRate, params.numChannels, params.bitsPerSample);
    const byteRate = params.sampleRate * params.numChannels * (params.bitsPerSample / 8);
    const durationSec = byteRate > 0 ? rawBytes.byteLength / byteRate : 0;
    return {
      blob: new Blob([wavBytes], { type: 'audio/wav' }),
      durationSec,
      mimeType: 'audio/wav'
    };
  }

  // Múltiplas partes de áudio -> extrai payloads PCM, concatena e gera 1 WAV limpo
  const pcmChunks = [];
  let totalPcmLen = 0;
  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;

  for (const ap of audioParts) {
    const rawBytes = base64ToUint8Array(ap.data);
    if (isRiffWaveBytes(rawBytes)) {
      const info = extractPcmFromWavBytes(rawBytes);
      sampleRate = info.sampleRate;
      numChannels = info.numChannels;
      bitsPerSample = info.bitsPerSample;
      pcmChunks.push(info.pcm);
      totalPcmLen += info.pcm.byteLength;
    } else {
      const params = parseMimeAudioParams(ap.mimeType);
      sampleRate = params.sampleRate;
      numChannels = params.numChannels;
      bitsPerSample = params.bitsPerSample;
      pcmChunks.push(rawBytes);
      totalPcmLen += rawBytes.byteLength;
    }
  }

  const mergedPcm = new Uint8Array(totalPcmLen);
  let offset = 0;
  for (const chunk of pcmChunks) {
    mergedPcm.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const wavBytes = pcmToWavBytes(mergedPcm, sampleRate, numChannels, bitsPerSample);
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const durationSec = byteRate > 0 ? totalPcmLen / byteRate : 0;
  return {
    blob: new Blob([wavBytes], { type: 'audio/wav' }),
    durationSec,
    mimeType: 'audio/wav'
  };
}

// ============================================================================
// TRATAMENTO DE ERROS E CHAMADA HTTP GEMINI TTS
// ============================================================================

function parseRetrySeconds(errorJson) {
  const details = errorJson && errorJson.error && Array.isArray(errorJson.error.details)
    ? errorJson.error.details
    : [];
  for (const d of details) {
    if (d && typeof d.retryDelay === 'string') {
      const m = d.retryDelay.match(/([\d.]+)s/);
      if (m) return Math.ceil(Number(m[1]) || 0);
    }
  }
  return 0;
}

function isBillingOrCreditExhausted(status, apiMsg) {
  if (status === 402) return true;
  if (!apiMsg) return false;
  if (status === 429 && /check your plan and billing details|rate.?limit|quota/i.test(apiMsg)) {
    return false;
  }
  return /spend\s*cap|budget\s*exceeded|payment\s*required|insufficient\s*funds|billing\s*account\s*(?:is\s*)?(?:closed|disabled|delinquent|suspended|not\s*open|not\s*enabled)|enable\s*billing|prepay\s*(?:balance|credit)/i.test(apiMsg);
}

function buildGeminiTtsRequestBody(text, prebuiltVoice, useAltVoiceSchema = false) {
  const voiceConfig = useAltVoiceSchema
    ? { voice: prebuiltVoice }
    : { prebuiltVoiceConfig: { voiceName: prebuiltVoice } };

  return {
    contents: [
      {
        role: 'user',
        parts: [{ text }]
      }
    ],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig
      }
    }
  };
}

async function callGeminiTtsOnce({ apiKey, modelId, text, prebuiltVoice, signal, useAltVoiceSchema = false }) {
  const url = `${GEMINI_TTS_API_BASE}/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const body = buildGeminiTtsRequestBody(text, prebuiltVoice, useAltVoiceSchema);

  let resp;
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal
    });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      return { ok: false, aborted: true, status: 0, code: 'ABORTED', message: 'Cancelado.' };
    }
    return {
      ok: false,
      networkError: true,
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Sem conexão com a internet para o Gemini TTS. Usando voz local do Android.'
    };
  }

  const json = await resp.json().catch(() => null);
  if (!resp.ok) {
    const apiMsg = String((json && json.error && json.error.message) || '').trim();
    return {
      ok: false,
      status: resp.status,
      code: (json && json.error && json.error.status) || `HTTP_${resp.status}`,
      apiMsg,
      retryAfterSec: parseRetrySeconds(json),
      json
    };
  }

  const candidate = Array.isArray(json && json.candidates) ? json.candidates[0] : null;
  const parts = candidate && candidate.content && Array.isArray(candidate.content.parts)
    ? candidate.content.parts
    : [];
  const decoded = decodeGeminiAudioPartsToBlob(parts);

  if (!decoded || !decoded.blob) {
    const blockReason = (json && json.promptFeedback && json.promptFeedback.blockReason) ||
      (candidate && candidate.finishReason) || '';
    return {
      ok: false,
      status: resp.status,
      code: blockReason || 'EMPTY_AUDIO',
      apiMsg: blockReason ? `Áudio não gerado (${blockReason}).` : 'A API Gemini TTS retornou resposta sem áudio.'
    };
  }

  return {
    ok: true,
    blob: decoded.blob,
    durationSec: decoded.durationSec,
    usageMetadata: (json && json.usageMetadata) || null
  };
}

/**
 * Sintetiza um trecho de texto em áudio WAV usando a Gemini TTS API nativa.
 * Tenta automaticamente cascata de modelos (`gemini-3.8-flash-lite-tts` <-> `gemini-3.8-flash-tts`)
 * e failover entre Instância Pro e Free Tier, respeitando sempre o teto mensal configurado.
 */
export async function synthesizeCloudTts({
  text = '',
  voiceName = DEFAULT_CLOUD_TTS_VOICE,
  rate = 1.0, // velocidade é aplicada no HTMLAudioElement.playbackRate sem custo extra
  pitch = 1.0,
  signal = null
} = {}) {
  void rate;
  void pitch;
  const cleanText = String(text || '').trim();
  if (!cleanText) {
    return { ok: false, fallbackToLocal: false, code: 'EMPTY', reason: 'Texto vazio.' };
  }

  const meta = getCloudTtsVoiceMeta(voiceName);
  const budget = checkCloudTtsBudget(meta.name, cleanText);
  if (!budget.allowed) {
    return {
      ok: false,
      fallbackToLocal: true,
      code: budget.code,
      reason: budget.reason
    };
  }

  const ttsCfg = getCloudTtsConfig();
  const gemCfg = getGeminiConfig();
  const { candidates } = resolveTtsCandidates(ttsCfg, gemCfg);
  const tierMeta = CLOUD_TTS_TIERS[meta.tier] || CLOUD_TTS_TIERS.flash_lite;
  const modelCascade = [meta.modelId, tierMeta.fallbackModelId].filter((m, idx, arr) => m && arr.indexOf(m) === idx);
  const estProUsd = estimateProUsdForText(tierMeta, cleanText);

  let lastFailure = null;

  for (const cand of candidates) {
    // Revalida trava financeira antes de chamar a Instância Pro
    if (cand.instance === 'pro') {
      const monthlyPro = getMonthlyProUsageSnapshot();
      const curMonth = getPacificMonthStamp();
      if (gemCfg.proPausedMonth === curMonth || monthlyPro.estimatedUsd + estProUsd > gemCfg.proMonthlyBudgetUsd) {
        markInstancePaused('pro', {
          untilMonth: true,
          reason: `Teto mensal de segurança atingido (US$ ${monthlyPro.estimatedUsd.toFixed(2)} / US$ ${gemCfg.proMonthlyBudgetUsd.toFixed(2)}).`
        });
        lastFailure = {
          code: 'PRO_BUDGET_WOULD_EXCEED',
          reason: `Limite mensal da Instância Pro atingido (US$ ${monthlyPro.estimatedUsd.toFixed(2)} / US$ ${gemCfg.proMonthlyBudgetUsd.toFixed(2)}). Usando voz local do Android.`
        };
        continue;
      }
    }

    let rateLimitedAllModels = true;
    let maxRetrySec = 0;

    for (const modelId of modelCascade) {
      let attempt = await callGeminiTtsOnce({
        apiKey: cand.apiKey,
        modelId,
        text: cleanText,
        prebuiltVoice: meta.prebuiltVoice || 'Aoede',
        signal,
        useAltVoiceSchema: false
      });

      // Fallback defensivo se o endpoint exigir schema alternativo de voiceConfig
      if (
        !attempt.ok &&
        attempt.status === 400 &&
        /prebuiltVoiceConfig|voiceConfig|unknown name/i.test(attempt.apiMsg || '')
      ) {
        attempt = await callGeminiTtsOnce({
          apiKey: cand.apiKey,
          modelId,
          text: cleanText,
          prebuiltVoice: meta.prebuiltVoice || 'Aoede',
          signal,
          useAltVoiceSchema: true
        });
      }

      if (attempt.aborted) {
        return { ok: false, fallbackToLocal: false, aborted: true, code: 'ABORTED', reason: 'Cancelado.' };
      }

      if (attempt.networkError) {
        return {
          ok: false,
          fallbackToLocal: true,
          code: 'NETWORK_ERROR',
          reason: attempt.message
        };
      }

      if (attempt.ok && attempt.blob) {
        const rec = recordCloudTtsUsage({
          voiceName: meta.name,
          text: cleanText,
          instance: cand.instance,
          modelId,
          usageMetadata: attempt.usageMetadata,
          durationSec: attempt.durationSec
        });
        const instBadge = cand.instance === 'free'
          ? `${meta.badge} Free`
          : (cand.instance === 'pro' ? `${meta.badge} Pro` : meta.badge);

        return {
          ok: true,
          blob: attempt.blob,
          voiceName: meta.name,
          voiceLabel: meta.shortLabel,
          badge: instBadge,
          tier: meta.tier,
          instance: cand.instance,
          modelId,
          bytes: rec.bytes,
          estimatedCostUsd: rec.estimatedCostUsd,
          usesOnlyFreeTier: rec.usesOnlyFreeTier
        };
      }

      const instLabel = cand.instance === 'pro' ? 'Instância Pro' : (cand.instance === 'free' ? 'Instância Free' : 'Chave TTS');

      // Erro de billing/crédito na Pro -> estaciona Pro e tenta próxima instância (Free)
      if (cand.instance === 'pro' && isBillingOrCreditExhausted(attempt.status, attempt.apiMsg)) {
        markInstancePaused('pro', {
          untilMonth: true,
          reason: `Créditos/faturamento atingidos no Gemini TTS (HTTP ${attempt.status}).`
        });
        lastFailure = {
          code: 'BILLING_LIMIT',
          reason: `Créditos da ${instLabel} esgotados neste mês. Usando voz local do Android.`
        };
        rateLimitedAllModels = false;
        break;
      }

      // Chave inválida ou sem permissão -> tenta próxima instância
      if (
        attempt.status === 401 ||
        attempt.status === 403 ||
        (attempt.status === 400 && /API_KEY_INVALID|API key not valid/i.test(attempt.apiMsg || ''))
      ) {
        lastFailure = {
          code: `HTTP_${attempt.status}`,
          reason: attempt.apiMsg
            ? `Chave sem acesso ao Gemini TTS na ${instLabel} (${attempt.status}): ${attempt.apiMsg}. Usando voz local do Android.`
            : `Chave sem acesso ao Gemini TTS na ${instLabel} (HTTP ${attempt.status}). Usando voz local do Android.`
        };
        rateLimitedAllModels = false;
        break;
      }

      if (attempt.status === 429) {
        maxRetrySec = Math.max(maxRetrySec, attempt.retryAfterSec || 0);
        lastFailure = {
          code: 'RATE_LIMIT',
          reason: `Limite temporário de cota do Gemini TTS na ${instLabel}. Usando voz local do Android.`
        };
        continue; // tenta próximo modelo na cascata
      }

      rateLimitedAllModels = false;
      lastFailure = {
        code: attempt.code || `HTTP_${attempt.status}`,
        reason: attempt.apiMsg
          ? `Gemini TTS indisponível (${attempt.status}): ${attempt.apiMsg}. Usando voz local do Android.`
          : `Gemini TTS indisponível (HTTP ${attempt.status || '?'}). Usando voz local do Android.`
      };
      // Em 404/500/503/EMPTY_AUDIO, tenta o modelo alternativo da cascata
    }

    if (rateLimitedAllModels && (cand.instance === 'pro' || cand.instance === 'free')) {
      const cooldownMs = Math.max(15000, Math.min(90000, (maxRetrySec || 20) * 1000));
      markInstancePaused(cand.instance, { cooldownMs });
    }
  }

  return {
    ok: false,
    fallbackToLocal: true,
    code: (lastFailure && lastFailure.code) || 'TTS_UNAVAILABLE',
    reason: (lastFailure && lastFailure.reason) || 'Gemini TTS indisponível no momento. Usando voz local do Android.'
  };
}

export async function testCloudTtsConnection(voiceName = DEFAULT_CLOUD_TTS_VOICE) {
  const res = await synthesizeCloudTts({
    text: 'Teste de voz em português concluído com sucesso.',
    voiceName,
    rate: 1.0
  });
  if (!res.ok) {
    return {
      ok: false,
      message: res.reason || 'Não foi possível conectar ao Gemini TTS.'
    };
  }
  const instName = res.instance === 'free'
    ? 'Instância Free (US$ 0,00)'
    : (res.instance === 'pro' ? `Instância Pro (estimativa US$ ${res.estimatedCostUsd.toFixed(4)})` : 'Chave personalizada');
  return {
    ok: true,
    blob: res.blob,
    instance: res.instance,
    modelId: res.modelId,
    message: `Gemini TTS funcionando (${res.voiceLabel} • ${res.modelId}) via ${instName}!`
  };
}

// FIM cloud-tts-client.js

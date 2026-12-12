/**
 * Cliente Google Cloud Text-to-Speech (PT-BR) com controle rigoroso de cota e créditos Pro.
 *
 * - Usa a chave da Instância Pro (Projeto A com créditos mensais US$ 10/mês) ou chave dedicada opcional.
 * - Controla localmente os caracteres (bytes UTF-8) consumidos no mês por família de voz
 *   (Standard, WaveNet, Neural2, Chirp 3 HD) com margem de segurança de 95% na franquia grátis.
 * - Qualquer uso acima da franquia grátis é debitado no mesmo cofre mensal de USD da Instância Pro
 *   (`recordExternalProUsdSpend`), bloqueando ANTES da chamada qualquer síntese que ultrapasse
 *   `proMonthlyBudgetUsd` (ex.: US$ 9,50) — impedindo cobrança extra fora dos créditos Pro.
 * - Quando o limite é atingido, a rede cai ou a API retorna erro de cota/faturamento, sinaliza
 *   fallback automático para o motor Android TextToSpeech local.
 */

import {
  getGeminiConfig,
  getMonthlyProUsageSnapshot,
  getPacificMonthStamp,
  isProAvailableNow,
  markInstancePaused,
  recordExternalProUsdSpend
} from './gemini-config.js';

const CLOUD_TTS_ENDPOINT = 'https://texttospeech.googleapis.com/v1/text:synthesize';
const CLOUD_TTS_CFG_KEY = 'estudo_biblico_cloud_tts_cfg_v1';
const CLOUD_TTS_USAGE_KEY = 'estudo_biblico_cloud_tts_usage_v1';

// Margem conservadora de 95% sobre a franquia gratuita mensal oficial do Google Cloud TTS
// e tarifas conservadoras (USD por 1 milhão de bytes UTF-8) após a franquia gratuita.
export const CLOUD_TTS_TIERS = Object.freeze({
  standard: {
    id: 'standard',
    label: 'Standard',
    officialFreeBytes: 4_000_000,
    safeFreeBytes: 3_800_000,
    usdPer1MBytes: 4.0
  },
  wavenet: {
    id: 'wavenet',
    label: 'WaveNet',
    officialFreeBytes: 1_000_000,
    safeFreeBytes: 950_000,
    usdPer1MBytes: 16.0
  },
  neural2: {
    id: 'neural2',
    label: 'Neural2',
    officialFreeBytes: 1_000_000,
    safeFreeBytes: 950_000,
    usdPer1MBytes: 16.0
  },
  chirp3: {
    id: 'chirp3',
    label: 'Chirp 3 HD',
    officialFreeBytes: 1_000_000,
    safeFreeBytes: 950_000,
    usdPer1MBytes: 30.0
  }
});

export const CLOUD_TTS_VOICES = Object.freeze([
  {
    name: 'pt-BR-Neural2-A',
    shortLabel: 'Clara • Neural2',
    label: 'Google Cloud — Clara (Feminina • Neural2)',
    locale: 'pt-BR',
    gender: 'FEMALE',
    tier: 'neural2',
    badge: 'Cloud Neural',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'pt-BR-Neural2-B',
    shortLabel: 'Lucas • Neural2',
    label: 'Google Cloud — Lucas (Masculina • Neural2)',
    locale: 'pt-BR',
    gender: 'MALE',
    tier: 'neural2',
    badge: 'Cloud Neural',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'pt-BR-Neural2-C',
    shortLabel: 'Helena • Neural2',
    label: 'Google Cloud — Helena (Feminina • Neural2)',
    locale: 'pt-BR',
    gender: 'FEMALE',
    tier: 'neural2',
    badge: 'Cloud Neural',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'pt-BR-Chirp3-HD-Aoede',
    shortLabel: 'Aoede • Chirp 3 HD',
    label: 'Google Cloud — Aoede (Feminina • Chirp 3 HD)',
    locale: 'pt-BR',
    gender: 'FEMALE',
    tier: 'chirp3',
    badge: 'Cloud HD',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'pt-BR-Chirp3-HD-Fenrir',
    shortLabel: 'Fenrir • Chirp 3 HD',
    label: 'Google Cloud — Fenrir (Masculina • Chirp 3 HD)',
    locale: 'pt-BR',
    gender: 'MALE',
    tier: 'chirp3',
    badge: 'Cloud HD',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'pt-BR-Wavenet-A',
    shortLabel: 'Ana • WaveNet',
    label: 'Google Cloud — Ana (Feminina • WaveNet)',
    locale: 'pt-BR',
    gender: 'FEMALE',
    tier: 'wavenet',
    badge: 'Cloud WaveNet',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'pt-BR-Wavenet-B',
    shortLabel: 'Rafael • WaveNet',
    label: 'Google Cloud — Rafael (Masculina • WaveNet)',
    locale: 'pt-BR',
    gender: 'MALE',
    tier: 'wavenet',
    badge: 'Cloud WaveNet',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'pt-BR-Standard-A',
    shortLabel: 'Sofia • Standard (4M grátis)',
    label: 'Google Cloud — Sofia (Feminina • Standard • 4M grátis)',
    locale: 'pt-BR',
    gender: 'FEMALE',
    tier: 'standard',
    badge: 'Cloud Std',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'pt-BR-Standard-B',
    shortLabel: 'Marcos • Standard (4M grátis)',
    label: 'Google Cloud — Marcos (Masculina • Standard • 4M grátis)',
    locale: 'pt-BR',
    gender: 'MALE',
    tier: 'standard',
    badge: 'Cloud Std',
    engine: 'cloud',
    offline: false
  }
]);

export const DEFAULT_CLOUD_TTS_VOICE = 'pt-BR-Neural2-A';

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

export function isCloudTtsVoiceName(voiceName) {
  const name = String(voiceName || '').trim();
  return CLOUD_TTS_VOICES.some((v) => v.name === name);
}

export function getCloudTtsVoiceMeta(voiceName) {
  const name = String(voiceName || '').trim();
  return CLOUD_TTS_VOICES.find((v) => v.name === name) || CLOUD_TTS_VOICES[0];
}

export function getVoiceTierId(voiceName) {
  const meta = getCloudTtsVoiceMeta(voiceName);
  return (meta && meta.tier) || 'neural2';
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

export function resolveCloudTtsApiKey() {
  const ttsCfg = getCloudTtsConfig();
  if (ttsCfg.customApiKey) {
    return { apiKey: ttsCfg.customApiKey, source: 'custom' };
  }
  const gemCfg = getGeminiConfig();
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
    estimatedUsd: 0,
    byTier: {
      standard: 0,
      wavenet: 0,
      neural2: 0,
      chirp3: 0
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
    estimatedUsd: Math.max(0, Number(saved.estimatedUsd) || 0),
    byTier: {
      standard: Math.max(0, Number(byTier.standard) || 0),
      wavenet: Math.max(0, Number(byTier.wavenet) || 0),
      neural2: Math.max(0, Number(byTier.neural2) || 0),
      chirp3: Math.max(0, Number(byTier.chirp3) || 0)
    }
  };
}

/**
 * Calcula quantos bytes da requisição seriam cobrados além da franquia gratuita mensal
 * e o custo estimado em USD (com margem de segurança de 95% na franquia grátis).
 */
export function estimateCloudTtsRequestCost(voiceName, text) {
  const tierId = getVoiceTierId(voiceName);
  const tierMeta = CLOUD_TTS_TIERS[tierId] || CLOUD_TTS_TIERS.neural2;
  const bytes = utf8ByteLength(text);
  const usage = getCloudTtsMonthlyUsage();
  const usedInTier = usage.byTier[tierId] || 0;

  const freeRemaining = Math.max(0, tierMeta.safeFreeBytes - usedInTier);
  const billableBytes = Math.max(0, bytes - freeRemaining);
  const estimatedCostUsd = billableBytes > 0
    ? Number(((billableBytes / 1_000_000) * tierMeta.usdPer1MBytes).toFixed(6))
    : 0;

  return {
    tierId,
    tierMeta,
    bytes,
    usedInTier,
    freeLimitBytes: tierMeta.safeFreeBytes,
    freeRemainingBytes: freeRemaining,
    billableBytes,
    estimatedCostUsd,
    usesOnlyFreeTier: billableBytes === 0
  };
}

/**
 * Verifica ANTES de enviar qualquer requisição ao Google Cloud TTS se há chave,
 * conexão e saldo seguro dentro da franquia gratuita + teto mensal de créditos Pro.
 */
export function checkCloudTtsBudget(voiceName = DEFAULT_CLOUD_TTS_VOICE, text = '') {
  const ttsCfg = getCloudTtsConfig();
  const gemCfg = getGeminiConfig();
  const monthlyPro = getMonthlyProUsageSnapshot();
  const proCheck = isProAvailableNow(gemCfg);
  const keyInfo = resolveCloudTtsApiKey();
  const costInfo = estimateCloudTtsRequestCost(voiceName, text);
  const remainingProUsd = Math.max(0, Number((gemCfg.proMonthlyBudgetUsd - monthlyPro.estimatedUsd).toFixed(6)));
  const curMonth = getPacificMonthStamp();

  const baseInfo = {
    ...costInfo,
    keySource: keyInfo.source,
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
      reason: 'Google Cloud TTS desativado nas configurações. Usando voz local do Android.'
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

  if (!keyInfo.apiKey) {
    return {
      ...baseInfo,
      allowed: false,
      fallbackToLocal: true,
      code: 'NO_KEY',
      reason: 'Configure a chave Pro em Configurações → IA para ativar o Google Cloud TTS. Usando voz local do Android.'
    };
  }

  if (ttsCfg.pausedMonth === curMonth) {
    return {
      ...baseInfo,
      allowed: false,
      fallbackToLocal: true,
      code: 'TTS_PAUSED_MONTH',
      reason: ttsCfg.pausedReason || 'Cloud TTS pausado neste mês para proteger seus créditos. Usando voz local do Android.'
    };
  }

  // Se o trecho ainda cabe inteiramente na franquia gratuita do Cloud TTS, permite
  // mesmo que o Gemini Pro esteja em cooldown temporário, exceto se a Pro foi estacionada por billing.
  if (costInfo.usesOnlyFreeTier) {
    if (gemCfg.proPausedMonth === curMonth && /billing|crédito|faturamento|spend\s*cap/i.test(gemCfg.proPausedReason || '')) {
      return {
        ...baseInfo,
        allowed: false,
        fallbackToLocal: true,
        code: 'PRO_BILLING_PAUSED',
        reason: 'Conta Pro estacionada neste mês por limite de faturamento. Usando voz local do Android.'
      };
    }
    return {
      ...baseInfo,
      allowed: true,
      fallbackToLocal: false,
      code: 'OK_FREE_TIER',
      reason: ''
    };
  }

  // Excedeu a franquia gratuita mensal do Cloud TTS -> precisa usar créditos Pro com trava rígida
  if (!ttsCfg.allowProCreditsAfterFreeTier) {
    return {
      ...baseInfo,
      allowed: false,
      fallbackToLocal: true,
      code: 'FREE_TIER_REACHED',
      reason: `Franquia gratuita mensal do Cloud TTS (${costInfo.tierMeta.label}) atingida. Alternando para voz local do Android.`
    };
  }

  if (gemCfg.proPausedMonth === curMonth || (!proCheck.ok && !proCheck.inCooldown && keyInfo.source === 'pro')) {
    return {
      ...baseInfo,
      allowed: false,
      fallbackToLocal: true,
      code: 'PRO_LIMIT_REACHED',
      reason: proCheck.reason || 'Limite mensal de créditos Pro atingido. Alternando para voz local do Android.'
    };
  }

  // Trava preventiva estrita: impede que o gasto acumulado + este trecho ultrapasse o teto Pro
  if (monthlyPro.estimatedUsd + costInfo.estimatedCostUsd > gemCfg.proMonthlyBudgetUsd) {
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

  return {
    ...baseInfo,
    allowed: true,
    fallbackToLocal: false,
    code: 'OK_PRO_CREDITS',
    reason: ''
  };
}

export function getCloudTtsStatusSnapshot(voiceName = DEFAULT_CLOUD_TTS_VOICE) {
  const ttsCfg = getCloudTtsConfig();
  const usage = getCloudTtsMonthlyUsage();
  const budget = checkCloudTtsBudget(voiceName, 'A');
  const tierId = getVoiceTierId(voiceName);
  const tierMeta = CLOUD_TTS_TIERS[tierId] || CLOUD_TTS_TIERS.neural2;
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
    cloudTtsUsd: usage.estimatedUsd,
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

function recordCloudTtsUsage(voiceName, text) {
  const costInfo = estimateCloudTtsRequestCost(voiceName, text);
  const usage = getCloudTtsMonthlyUsage();
  usage.totalBytes += costInfo.bytes;
  usage.requests += 1;
  usage.byTier[costInfo.tierId] = (usage.byTier[costInfo.tierId] || 0) + costInfo.bytes;
  usage.estimatedUsd = Number((usage.estimatedUsd + costInfo.estimatedCostUsd).toFixed(6));
  writeJson(CLOUD_TTS_USAGE_KEY, usage);

  // Qualquer custo além da franquia gratuita debita diretamente do teto mensal da Instância Pro
  if (costInfo.estimatedCostUsd > 0) {
    recordExternalProUsdSpend(costInfo.estimatedCostUsd, { requests: 1 });
  }

  return { usage, costInfo };
}

function base64ToAudioBlob(base64Str, mimeType = 'audio/mpeg') {
  const binary = window.atob(base64Str);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function isBillingOrQuotaStopError(status, apiMsg) {
  if (status === 402) return true;
  return /billing|payment\s*required|spend\s*cap|budget\s*exceeded|insufficient|account.*disabled|credit/i.test(apiMsg);
}

/**
 * Sintetiza um trecho de texto em MP3 usando Google Cloud Text-to-Speech.
 * Nunca ultrapassa o teto mensal configurado: se o limite estiver esgotado, retorna
 * `{ ok: false, fallbackToLocal: true, reason }` sem fazer requisição.
 */
export async function synthesizeCloudTts({
  text = '',
  voiceName = DEFAULT_CLOUD_TTS_VOICE,
  rate = 1.0,
  pitch = 1.0,
  signal = null
} = {}) {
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

  const { apiKey } = resolveCloudTtsApiKey();
  const safeRate = Math.max(0.5, Math.min(2.0, Number(rate) || 1.0));
  const audioConfig = {
    audioEncoding: 'MP3',
    speakingRate: safeRate
  };

  // Vozes Chirp 3 HD não aceitam parâmetro pitch na API REST
  if (meta.tier !== 'chirp3') {
    const semitones = Math.max(-6, Math.min(6, (Number(pitch) - 1.0) * 12));
    if (Number.isFinite(semitones) && Math.abs(semitones) > 0.05) {
      audioConfig.pitch = Number(semitones.toFixed(2));
    }
  }

  const body = {
    input: { text: cleanText },
    voice: {
      languageCode: meta.locale || 'pt-BR',
      name: meta.name
    },
    audioConfig
  };

  const url = `${CLOUD_TTS_ENDPOINT}?key=${encodeURIComponent(apiKey)}`;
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
      return { ok: false, fallbackToLocal: false, aborted: true, code: 'ABORTED', reason: 'Cancelado.' };
    }
    return {
      ok: false,
      fallbackToLocal: true,
      code: 'NETWORK_ERROR',
      reason: 'Sem conexão com o Google Cloud TTS. Usando voz local do Android.'
    };
  }

  const json = await resp.json().catch(() => null);
  if (!resp.ok) {
    const apiMsg = String((json && json.error && json.error.message) || '').trim();
    if (isBillingOrQuotaStopError(resp.status, apiMsg)) {
      const pauseReason = `Cloud TTS pausado neste mês (HTTP ${resp.status}): ${apiMsg || 'limite de faturamento/créditos atingido'}.`;
      updateCloudTtsConfig({
        pausedMonth: getPacificMonthStamp(),
        pausedReason: pauseReason
      });
      return {
        ok: false,
        fallbackToLocal: true,
        code: 'BILLING_LIMIT',
        reason: 'Créditos do Cloud TTS esgotados neste mês. Alternando para voz local do Android.'
      };
    }

    if (resp.status === 403) {
      const hint = /has not been used|disabled|not enabled/i.test(apiMsg)
        ? 'Ative a "Cloud Text-to-Speech API" no seu projeto Google Cloud (Projeto A). Usando voz local do Android.'
        : `Acesso negado ao Cloud TTS (403). Usando voz local do Android.`;
      return {
        ok: false,
        fallbackToLocal: true,
        code: 'API_FORBIDDEN',
        reason: hint,
        rawMessage: apiMsg
      };
    }

    if (resp.status === 429) {
      return {
        ok: false,
        fallbackToLocal: true,
        code: 'RATE_LIMIT',
        reason: 'Limite temporário do Cloud TTS atingido. Usando voz local do Android.'
      };
    }

    return {
      ok: false,
      fallbackToLocal: true,
      code: `HTTP_${resp.status}`,
      reason: apiMsg
        ? `Cloud TTS indisponível (${resp.status}): ${apiMsg}. Usando voz local do Android.`
        : `Cloud TTS indisponível (HTTP ${resp.status}). Usando voz local do Android.`
    };
  }

  const audioContent = json && typeof json.audioContent === 'string' ? json.audioContent : '';
  if (!audioContent) {
    return {
      ok: false,
      fallbackToLocal: true,
      code: 'EMPTY_AUDIO',
      reason: 'Resposta sem áudio do Cloud TTS. Usando voz local do Android.'
    };
  }

  const { costInfo } = recordCloudTtsUsage(meta.name, cleanText);
  const blob = base64ToAudioBlob(audioContent, 'audio/mpeg');

  return {
    ok: true,
    blob,
    voiceName: meta.name,
    voiceLabel: meta.shortLabel,
    badge: meta.badge,
    tier: meta.tier,
    bytes: costInfo.bytes,
    estimatedCostUsd: costInfo.estimatedCostUsd,
    usesOnlyFreeTier: costInfo.usesOnlyFreeTier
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
      message: res.reason || 'Não foi possível conectar ao Google Cloud Text-to-Speech.'
    };
  }
  return {
    ok: true,
    blob: res.blob,
    message: `Cloud TTS funcionando (${res.voiceLabel})! ${res.usesOnlyFreeTier ? 'Dentro da franquia gratuita mensal.' : `Custo estimado: US$ ${res.estimatedCostUsd.toFixed(4)}.`}`
  };
}

// FIM cloud-tts-client.js

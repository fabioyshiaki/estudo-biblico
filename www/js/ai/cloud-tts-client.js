/**
 * Cliente Google Cloud Text-to-Speech (PT-BR) com autenticação OAuth 2.0 via Conta de Serviço
 * e controle rigoroso de franquia gratuita mensal (0 requisições gastas do Gemini!).
 *
 * - Franquia gratuita mensal oficial (trava local conservadora em 95%):
 *   • Standard: 4 milhões de caracteres/mês grátis (trava 3,8M)
 *   • WaveNet: 4 milhões de caracteres/mês grátis (trava 3,8M)
 *   • Neural2: 1 milhão de caracteres/mês grátis (trava 950k)
 *   • Chirp 3 HD: 1 milhão de caracteres/mês grátis (trava 950k)
 * - Autentica via `getGoogleCloudAccessToken()` (Bearer OAuth 2.0 da Conta de Serviço JSON),
 *   eliminando definitivamente o erro 401 ("API keys are not supported by this API").
 *   Exceção: se houver chave específica do recurso 'tts' cadastrada, autentica com ela
 *   (header x-goog-api-key) em vez do OAuth — só a específica; chave geral/Pro/Free não
 *   substitui o OAuth. Sem específica, OAuth atual intacto.
 * - Qualquer uso acima da franquia grátis só ocorre se permitido pelo usuário e é debitado no
 *   cofre mensal da Instância Pro (`recordExternalProUsdSpend`), com trava rígida antes da chamada.
 * - Sem internet, sem Conta de Serviço ou ao atingir o limite, alterna automaticamente para a
 *   voz local do Android.
 */

import {
  getGeminiConfig,
  getMonthlyProUsageSnapshot,
  getPacificMonthStamp,
  isProAvailableNow,
  markInstancePaused,
  recordExternalProUsdSpend
} from './gemini-config.js';
import {
  getGoogleCloudAccessToken,
  hasGoogleCloudServiceAccount,
  hasGoogleResourceApiKey,
  resolveGoogleResourceApiKey,
  clearGoogleCloudTokenCache
} from './google-cloud-auth.js';

const CLOUD_TTS_ENDPOINT = 'https://texttospeech.googleapis.com/v1/text:synthesize';
const CLOUD_TTS_CFG_KEY = 'estudo_biblico_cloud_tts_cfg_v1';
const CLOUD_TTS_USAGE_KEY = 'estudo_biblico_cloud_tts_usage_v1';

// Margem conservadora de 95% sobre a franquia gratuita mensal oficial do Google Cloud TTS (2026)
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
    officialFreeBytes: 4_000_000,
    safeFreeBytes: 3_800_000,
    usdPer1MBytes: 4.0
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
    label: 'Google Cloud — Clara (Feminina • Neural2 • 1M grátis)',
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
    label: 'Google Cloud — Lucas (Masculina • Neural2 • 1M grátis)',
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
    label: 'Google Cloud — Helena (Feminina • Neural2 • 1M grátis)',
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
    label: 'Google Cloud — Aoede (Feminina • Chirp 3 HD • 1M grátis)',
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
    label: 'Google Cloud — Fenrir (Masculina • Chirp 3 HD • 1M grátis)',
    locale: 'pt-BR',
    gender: 'MALE',
    tier: 'chirp3',
    badge: 'Cloud HD',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'pt-BR-Wavenet-A',
    shortLabel: 'Ana • WaveNet (4M grátis)',
    label: 'Google Cloud — Ana (Feminina • WaveNet • 4M grátis)',
    locale: 'pt-BR',
    gender: 'FEMALE',
    tier: 'wavenet',
    badge: 'Cloud WaveNet',
    engine: 'cloud',
    offline: false
  },
  {
    name: 'pt-BR-Wavenet-B',
    shortLabel: 'Rafael • WaveNet (4M grátis)',
    label: 'Google Cloud — Rafael (Masculina • WaveNet • 4M grátis)',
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

// Compatibilidade caso o usuário tenha salvo alguma voz gemini:* durante testes
const GEMINI_TO_CLOUD_VOICE_MAP = Object.freeze({
  'gemini:Aoede': 'pt-BR-Neural2-A',
  'gemini:Kore': 'pt-BR-Wavenet-A',
  'gemini:Leda': 'pt-BR-Neural2-C',
  'gemini:Zephyr': 'pt-BR-Standard-A',
  'gemini:Charon': 'pt-BR-Neural2-B',
  'gemini:Fenrir': 'pt-BR-Chirp3-HD-Fenrir',
  'gemini:Puck': 'pt-BR-Standard-B',
  'gemini:Orus': 'pt-BR-Wavenet-B',
  'gemini-hd:Aoede': 'pt-BR-Chirp3-HD-Aoede',
  'gemini-hd:Charon': 'pt-BR-Neural2-B',
  'gemini-hd:Fenrir': 'pt-BR-Chirp3-HD-Fenrir'
});

export const DEFAULT_CLOUD_TTS_VOICE = 'pt-BR-Neural2-A';

const DEFAULT_CLOUD_TTS_CFG = Object.freeze({
  enabled: true,
  allowProCreditsAfterFreeTier: false, // Padrão R$ 0,00: usa apenas a franquia grátis mensal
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
  if (!name) return false;
  if (GEMINI_TO_CLOUD_VOICE_MAP[name]) return true;
  if (/^(gemini|gemini-hd):/i.test(name)) return true;
  return CLOUD_TTS_VOICES.some((v) => v.name === name);
}

export function getCloudTtsVoiceMeta(voiceName) {
  const raw = String(voiceName || '').trim();
  const mapped = GEMINI_TO_CLOUD_VOICE_MAP[raw] || raw;
  return CLOUD_TTS_VOICES.find((v) => v.name === mapped) || CLOUD_TTS_VOICES[0];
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
  merged.allowProCreditsAfterFreeTier = Boolean(merged.allowProCreditsAfterFreeTier);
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
  next.allowProCreditsAfterFreeTier = Boolean(next.allowProCreditsAfterFreeTier);
  next.customApiKey = typeof next.customApiKey === 'string' ? next.customApiKey.trim() : '';

  writeJson(CLOUD_TTS_CFG_KEY, next);
  return getCloudTtsConfig();
}

export function resetCloudTtsMonthlyPause() {
  return updateCloudTtsConfig({ pausedMonth: '', pausedReason: '' });
}

// Chave específica do recurso 'tts' (se cadastrada): só ela substitui o
// OAuth; chave geral/Pro/Free não conta aqui.
function specificTtsApiKey() {
  if (!hasGoogleResourceApiKey('tts')) return '';
  return resolveGoogleResourceApiKey('tts').apiKey;
}

// Disponibilidade de autenticação do Cloud TTS. O valor real da chave nunca
// é retornado (só um marcador), para não vazar em log/tela de quem chama.
export function resolveCloudTtsApiKey() {
  if (specificTtsApiKey()) {
    return { apiKey: 'resource-key', source: 'resource_key' };
  }
  if (hasGoogleCloudServiceAccount()) {
    return { apiKey: 'oauth2-service-account', source: 'service_account' };
  }
  return { apiKey: '', source: '' };
}

// Apaga qualquer ocorrência do valor da chave de um texto do Google/exceção.
function redactTtsApiKey(text, apiKey) {
  let out = String(text || '');
  if (apiKey) {
    out = out.split(apiKey).join('•••');
    const encoded = encodeURIComponent(apiKey);
    if (encoded !== apiKey) out = out.split(encoded).join('•••');
  }
  return out;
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

export function checkCloudTtsBudget(voiceName = DEFAULT_CLOUD_TTS_VOICE, text = '', { parkPro = true } = {}) {
  const ttsCfg = getCloudTtsConfig();
  const gemCfg = getGeminiConfig();
  const monthlyPro = getMonthlyProUsageSnapshot();
  const proCheck = isProAvailableNow(gemCfg);
  const hasSa = hasGoogleCloudServiceAccount();
  const hasSpecificKey = Boolean(specificTtsApiKey());
  const hasAuth = hasSa || hasSpecificKey;
  const costInfo = estimateCloudTtsRequestCost(voiceName, text);
  const remainingProUsd = Math.max(0, Number((gemCfg.proMonthlyBudgetUsd - monthlyPro.estimatedUsd).toFixed(6)));
  const curMonth = getPacificMonthStamp();

  const baseInfo = {
    ...costInfo,
    keySource: hasSpecificKey ? 'resource_key' : (hasSa ? 'service_account' : ''),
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

  if (!hasAuth) {
    return {
      ...baseInfo,
      allowed: false,
      fallbackToLocal: true,
      code: 'NO_SERVICE_ACCOUNT',
      reason: 'Importe o JSON da Conta de Serviço ou cadastre a chave específica de Text-to-Speech (leitura em voz alta) em Configurações → IA → Google Cloud para ativar o Google Cloud TTS. Usando voz local do Android.'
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

  if (costInfo.usesOnlyFreeTier) {
    return {
      ...baseInfo,
      allowed: true,
      fallbackToLocal: false,
      code: 'OK_FREE_TIER',
      reason: ''
    };
  }

  if (!ttsCfg.allowProCreditsAfterFreeTier) {
    return {
      ...baseInfo,
      allowed: false,
      fallbackToLocal: true,
      code: 'FREE_TIER_REACHED',
      reason: `Franquia gratuita mensal do Cloud TTS (${costInfo.tierMeta.label}) atingida. Alternando para voz local do Android.`
    };
  }

  if (gemCfg.proPausedMonth === curMonth || (!proCheck.ok && !proCheck.inCooldown)) {
    return {
      ...baseInfo,
      allowed: false,
      fallbackToLocal: true,
      code: 'PRO_LIMIT_REACHED',
      reason: proCheck.reason || 'Limite mensal de créditos Pro atingido. Alternando para voz local do Android.'
    };
  }

  if (monthlyPro.estimatedUsd + costInfo.estimatedCostUsd > gemCfg.proMonthlyBudgetUsd) {
    // Lote A14b: mesma regra da Conta de Serviço — só estaciona o
    // Pro no mês com saldo restante <= 0, e nunca ao só ler status
    // (parkPro: false no snapshot).
    if (parkPro && monthlyPro.estimatedUsd >= gemCfg.proMonthlyBudgetUsd) {
      markInstancePaused('pro', {
        untilMonth: true,
        reason: `Teto mensal de segurança atingido (US$ ${monthlyPro.estimatedUsd.toFixed(2)} / US$ ${gemCfg.proMonthlyBudgetUsd.toFixed(2)}). Usando voz local do Android.`
      });
    }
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
  // Lote A14b: ler status NUNCA pausa o Pro (sem efeito colateral).
  const budget = checkCloudTtsBudget(voiceName, 'A', { parkPro: false });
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
    hasCustomApiKey: Boolean(specificTtsApiKey()),
    hasEffectiveKey: hasGoogleCloudServiceAccount() || Boolean(specificTtsApiKey()),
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

// Lote A14b: o Google recusa entrada acima de 5.000 bytes UTF-8
// por pedido. Texto maior é fatiado em pedaços de até ~4.500 bytes
// cortando em fim de frase/espaço (nunca no meio de um caractere) e
// sintetizado em sequência; os MP3 são concatenados num blob só.
const CLOUD_TTS_MAX_BYTES_PER_REQUEST = 4500;

function splitTextByUtf8Bytes(text, maxBytes = CLOUD_TTS_MAX_BYTES_PER_REQUEST) {
  const clean = String(text || '').trim();
  if (utf8ByteLength(clean) <= maxBytes) return [clean];
  const chunks = [];
  let rest = clean;
  while (utf8ByteLength(rest) > maxBytes) {
    let cut = Math.min(rest.length, maxBytes);
    while (cut > 0 && utf8ByteLength(rest.slice(0, cut)) > maxBytes) cut -= 1;
    const window = rest.slice(0, cut);
    const sentenceCut = Math.max(
      window.lastIndexOf('. '), window.lastIndexOf('! '),
      window.lastIndexOf('? '), window.lastIndexOf('; '),
      window.lastIndexOf('\n'));
    const spaceCut = window.lastIndexOf(' ');
    const at = sentenceCut > cut * 0.5 ? sentenceCut + 1
      : (spaceCut > 0 ? spaceCut : cut);
    chunks.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) chunks.push(rest);
  return chunks.filter(Boolean);
}

/**
 * Sintetiza um trecho de texto em MP3 usando Google Cloud Text-to-Speech
 * (chave específica de 'tts', se houver; senão OAuth 2.0 Bearer).
 * Não gasta nenhuma requisição da Gemini API.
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

  const textChunks = splitTextByUtf8Bytes(cleanText);
  if (textChunks.length > 1) {
    const blobs = [];
    let totalBytes = 0;
    let totalCostUsd = 0;
    let allFreeTier = true;
    let lastMeta = null;
    for (const chunk of textChunks) {
      const part = await synthesizeCloudTts({
        text: chunk, voiceName, rate, pitch, signal
      });
      if (!part.ok) return part;
      blobs.push(part.blob);
      totalBytes += part.bytes || 0;
      totalCostUsd += part.estimatedCostUsd || 0;
      allFreeTier = allFreeTier && Boolean(part.usesOnlyFreeTier);
      lastMeta = part;
    }
    return {
      ok: true,
      blob: new Blob(blobs, { type: 'audio/mpeg' }),
      voiceName: lastMeta.voiceName,
      voiceLabel: lastMeta.voiceLabel,
      badge: lastMeta.badge,
      tier: lastMeta.tier,
      bytes: totalBytes,
      estimatedCostUsd: Number(totalCostUsd.toFixed(6)),
      usesOnlyFreeTier: allFreeTier
    };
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

  // Com chave específica de 'tts', autentica com ela e nem busca token
  // OAuth; sem específica, OAuth da Conta de Serviço como antes.
  const specificKey = specificTtsApiKey();
  let tokenInfo = null;
  try {
    if (!specificKey) {
      tokenInfo = await getGoogleCloudAccessToken({ signal });
    }
  } catch (err) {
    if (err && err.name === 'AbortError') {
      return { ok: false, fallbackToLocal: false, aborted: true, code: 'ABORTED', reason: 'Cancelado.' };
    }
    return {
      ok: false,
      fallbackToLocal: true,
      code: 'AUTH_ERROR',
      reason: `${(err && err.message) || 'Erro de autenticação OAuth2.'} Usando voz local do Android.`
    };
  }

  const safeRate = Math.max(0.5, Math.min(2.0, Number(rate) || 1.0));
  const audioConfig = {
    audioEncoding: 'MP3',
    speakingRate: safeRate
  };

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

  const headers = { 'Content-Type': 'application/json' };
  if (specificKey) {
    headers['x-goog-api-key'] = specificKey;
  } else {
    headers.Authorization = `Bearer ${tokenInfo.accessToken}`;
    if (tokenInfo.projectId) {
      headers['x-goog-user-project'] = tokenInfo.projectId;
    }
  }

  let resp;
  try {
    resp = await fetch(CLOUD_TTS_ENDPOINT, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal
    });
    // Lote A14b: 401 com OAuth = token velho em cache; limpar,
    // buscar token novo e tentar 1 vez antes de cair para voz local.
    if (resp.status === 401 && !specificKey) {
      clearGoogleCloudTokenCache();
      const freshToken = await getGoogleCloudAccessToken({
        signal, forceRefresh: true
      });
      headers.Authorization = `Bearer ${freshToken.accessToken}`;
      if (freshToken.projectId) {
        headers['x-goog-user-project'] = freshToken.projectId;
      }
      resp = await fetch(CLOUD_TTS_ENDPOINT, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal
      });
    }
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
    const apiMsg = redactTtsApiKey(
      String((json && json.error && json.error.message) || '').trim(),
      specificKey
    );

    if (resp.status === 401 && !specificKey) {
      clearGoogleCloudTokenCache();
    }

    if (isBillingOrQuotaStopError(resp.status, apiMsg)) {
      const pauseReason = `Cloud TTS pausado neste mês (HTTP ${resp.status}): ${apiMsg || 'limite de faturamento/créditos atingido'}.`;
      updateCloudTtsConfig({
        pausedMonth: getPacificMonthStamp(),
        pausedReason
      });
      return {
        ok: false,
        fallbackToLocal: true,
        code: 'BILLING_LIMIT',
        reason: 'Créditos do Cloud TTS esgotados neste mês. Alternando para voz local do Android.'
      };
    }

    const isKeyRefusal = specificKey
      && (resp.status === 401 || resp.status === 403
        || /api[ _-]?key|key not valid|has not been used|disabled|not enabled|permission|denied/i.test(apiMsg));
    if (resp.status === 403 || isKeyRefusal) {
      let hint;
      if (specificKey) {
        hint = `Text-to-Speech recusou a chamada (${resp.status}): confira a chave específica de Text-to-Speech (leitura em voz alta) em Configurações → IA → Google Cloud (valor e restrições de API/aplicativo) e se a "Cloud Text-to-Speech API" está ativada no projeto dessa chave.${apiMsg ? ` Detalhe do Google: ${apiMsg}` : ''} Usando voz local do Android.`;
      } else if (/has not been used|disabled|not enabled/i.test(apiMsg)) {
        hint = 'Ative a "Cloud Text-to-Speech API" no seu projeto Google Cloud (Projeto A). Usando voz local do Android.';
      } else {
        hint = `Acesso negado ao Cloud TTS (403): ${apiMsg || 'verifique as permissões da Conta de Serviço'}. Usando voz local do Android.`;
      }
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
    text: 'Teste de voz em português no Google Cloud concluído com sucesso.',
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
    message: `Google Cloud TTS funcionando (${res.voiceLabel})! ${res.usesOnlyFreeTier ? 'Dentro da franquia gratuita mensal (0 requisições do Gemini).' : `Custo estimado: US$ ${res.estimatedCostUsd.toFixed(4)}.`}`
  };
}

// FIM cloud-tts-client.js

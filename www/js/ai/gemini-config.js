const AI_STORAGE_KEY = 'estudo_biblico_gemini_ai_v1';
const AI_QUOTA_KEY = 'estudo_biblico_gemini_quota_v1';

export const FREE_TIER_MODELS = Object.freeze([
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (Gratuito • Mais inteligente)',
    tier: 'deep',
    defaultThinking: 'MEDIUM',
    supportsThinking: true,
    freeTier: true,
    estDailyLimit: 25
  },
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash (Gratuito • Agente e ferramentas)',
    tier: 'balanced',
    defaultThinking: 'MEDIUM',
    supportsThinking: true,
    freeTier: true,
    estDailyLimit: 100
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite (Gratuito • Rápido e cota ampla)',
    tier: 'fast',
    defaultThinking: 'LOW',
    supportsThinking: true,
    freeTier: true,
    estDailyLimit: 500
  }
]);

export const DEFAULT_AI_CONFIG = Object.freeze({
  apiKey: '',
  freeTierOnly: true,
  routingMode: 'auto', // 'auto' | 'gemini-4-hydrogen' | 'gemini-3.8-flash' | 'gemini-3.5-flash-lite'
  fallbackCascade: true,
  allowOpenWebLookup: true, // Wikipedia PT/EN + Wikidata (100% gratuito, sem chave)
  allowGoogleSearchGrounding: false, // Mantido falso no Free Tier (exige faturamento em Gemini 3/4)
  maxToolStepsPerTurn: 6,
  maxToolOutputChars: 14000,
  studyMode: 'research', // 'research' | 'socratic' | 'documentary'
  autoControlUi: true,
  speakResponses: false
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
    // Ignora caso localStorage esteja indisponível
  }
}

function getPacificDateStamp() {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
  } catch (err) {
    return new Date().toISOString().slice(0, 10);
  }
}

export function getGeminiConfig() {
  const saved = readJson(AI_STORAGE_KEY, {});
  const merged = {
    ...DEFAULT_AI_CONFIG,
    ...saved
  };
  // Trava de segurança do modo gratuito: impede ativação acidental de Grounding pago
  if (merged.freeTierOnly) {
    merged.allowGoogleSearchGrounding = false;
    const validIds = new Set(['auto', ...FREE_TIER_MODELS.map((m) => m.id)]);
    if (!validIds.has(merged.routingMode)) {
      merged.routingMode = 'auto';
    }
  }
  return merged;
}

export function updateGeminiConfig(partial = {}) {
  const next = {
    ...getGeminiConfig(),
    ...(partial && typeof partial === 'object' ? partial : {})
  };
  if (typeof next.apiKey === 'string') {
    next.apiKey = next.apiKey.trim();
  }
  if (next.freeTierOnly) {
    next.allowGoogleSearchGrounding = false;
  }
  next.maxToolStepsPerTurn = Math.max(2, Math.min(10, Number(next.maxToolStepsPerTurn) || 6));
  next.maxToolOutputChars = Math.max(4000, Math.min(30000, Number(next.maxToolOutputChars) || 14000));
  writeJson(AI_STORAGE_KEY, next);
  return next;
}

export function hasGeminiApiKey() {
  return Boolean(getGeminiConfig().apiKey);
}

export function getModelMeta(modelId) {
  return FREE_TIER_MODELS.find((m) => m.id === modelId) || FREE_TIER_MODELS[1];
}

export function getDailyUsageSnapshot() {
  const today = getPacificDateStamp();
  const data = readJson(AI_QUOTA_KEY, { date: today, byModel: {}, totalTokens: 0 });
  if (data.date !== today) {
    return { date: today, byModel: {}, totalTokens: 0 };
  }
  return {
    date: today,
    byModel: data.byModel && typeof data.byModel === 'object' ? data.byModel : {},
    totalTokens: Number(data.totalTokens) || 0
  };
}

export function recordDailyUsage(modelId, usageMetadata = null) {
  const snap = getDailyUsageSnapshot();
  const prev = snap.byModel[modelId] || { requests: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
  const inTok = Number(usageMetadata && usageMetadata.promptTokenCount) || 0;
  const outTok = Number(usageMetadata && usageMetadata.candidatesTokenCount) || 0;
  const cacheTok = Number(usageMetadata && usageMetadata.cachedContentTokenCount) || 0;

  snap.byModel[modelId] = {
    requests: prev.requests + 1,
    inputTokens: prev.inputTokens + inTok,
    outputTokens: prev.outputTokens + outTok,
    cachedTokens: prev.cachedTokens + cacheTok
  };
  snap.totalTokens += inTok + outTok;
  writeJson(AI_QUOTA_KEY, snap);
  return snap;
}

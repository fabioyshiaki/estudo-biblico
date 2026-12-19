/**
 * Configuração e controle de cotas da área IA — Arquitetura Dual-Instance (Pro + Free Tier).
 * - Instância Pro (Projeto A / Tier 1): usa os US$ 10/mês de créditos da conta Google AI Pro
 *   com trava local de segurança em USD e estacionamento automático até o próximo mês.
 * - Instância Free (Projeto B / Sem billing): funciona simultaneamente como contingência
 *   automática (failover) ou instância principal para tarefas leves.
 * - Compatibilidade total mantida com `apiKey`, `getDailyUsageSnapshot` e `FREE_TIER_MODELS`.
 */

const AI_STORAGE_KEY = 'estudo_biblico_gemini_ai_v1';
const AI_QUOTA_KEY = 'estudo_biblico_gemini_quota_v1';
const AI_MONTHLY_PRO_KEY = 'estudo_biblico_gemini_pro_monthly_v1';

export const FREE_TIER_MODELS = Object.freeze([
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (Forte • Raciocínio profundo)',
    tier: 'deep',
    defaultThinking: 'MEDIUM',
    supportsThinking: true,
    freeTier: true,
    estDailyLimit: 25,
    estProDailyLimit: 500
  },
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash (Médio • Agente e ferramentas)',
    tier: 'balanced',
    defaultThinking: 'MEDIUM',
    supportsThinking: true,
    freeTier: true,
    estDailyLimit: 100,
    estProDailyLimit: 1500
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite (Simples • Rápido e econômico)',
    tier: 'fast',
    defaultThinking: 'LOW',
    supportsThinking: true,
    freeTier: true,
    estDailyLimit: 500,
    estProDailyLimit: 4000
  }
]);

// Estimativa conservadora (USD por 1 milhão de tokens) para a trava local de segurança da Instância Pro
export const MODEL_PRICING_USD = Object.freeze({
  'gemini-4-hydrogen': { inputPer1M: 1.25, cachedPer1M: 0.125, outputPer1M: 10.0 },
  'gemini-3.8-flash': { inputPer1M: 0.30, cachedPer1M: 0.03, outputPer1M: 2.50 },
  'gemini-3.5-flash-lite': { inputPer1M: 0.10, cachedPer1M: 0.01, outputPer1M: 0.40 },
  'gemini-3.8-flash-lite-tts': { inputPer1M: 1.00, cachedPer1M: 0.10, outputPer1M: 12.0 },
  'gemini-3.8-flash-tts': { inputPer1M: 1.00, cachedPer1M: 0.10, outputPer1M: 18.0 }
});

export const INSTANCE_PRIORITY_MODES = Object.freeze([
  {
    id: 'pro_first',
    label: 'Pro primeiro → Free automático',
    desc: 'Usa a Instância Pro (créditos) como principal e cai automaticamente para a Free Tier se atingir o teto ou acabar os créditos.'
  },
  {
    id: 'smart_economy',
    label: 'Economia inteligente (Free leves / Pro pesadas)',
    desc: 'Aproveita a cota diária da Free Tier para chat leve, traduções, lote e segundo plano, reservando os US$ 10 Pro para tarefas pesadas interativas, Notebook e áudio.'
  },
  {
    id: 'pro_only',
    label: 'Somente Instância Pro',
    desc: 'Usa apenas a chave Pro (para ao atingir o teto mensal configurado).'
  },
  {
    id: 'free_only',
    label: 'Somente Free Tier',
    desc: 'Usa apenas a chave gratuita (não consome os créditos Pro).'
  }
]);

export const DEFAULT_AI_CONFIG = Object.freeze({
  // Chaves separadas por Projeto Google Cloud (Pro = Tier 1 créditos; Free = sem faturamento)
  apiKey: '', // Espelho de compatibilidade com código legado
  proApiKey: '',
  freeApiKey: '',
  proEnabled: true,
  freeEnabled: true,
  instancePriority: 'pro_first', // 'pro_first' | 'smart_economy' | 'pro_only' | 'free_only'

  // Proteção financeira da Instância Pro (nunca gastar além dos US$ 10/mês)
  proMonthlyBudgetUsd: 9.5,
  proPausedMonth: '', // Ex.: '2026-12' — estaciona Pro até a virada do mês
  proPausedReason: '',
  proCooldownUntil: 0,
  freeCooldownUntil: 0,

  // Ritmo seguro para automação em segundo plano (RPM máximo)
  bgMaxRpmPro: 12,
  bgMaxRpmFree: 4,
  bgReserveFreePct: 30,

  // Configurações gerais do estúdio e ferramentas
  freeTierOnly: true,
  routingMode: 'auto', // 'auto' | 'gemini-4-hydrogen' | 'gemini-3.8-flash' | 'gemini-3.5-flash-lite'
  fallbackCascade: true,
  allowOpenWebLookup: true, // Wikipedia PT/EN + Wikidata (100% gratuito, sem chave)
  allowGoogleSearchGrounding: false, // Mantido falso por padrão para proteger créditos e Free Tier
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

export function getPacificDateStamp() {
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

export function getPacificMonthStamp() {
  return getPacificDateStamp().slice(0, 7);
}

function clampNumber(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function getGeminiConfig() {
  const saved = readJson(AI_STORAGE_KEY, {});
  const merged = {
    ...DEFAULT_AI_CONFIG,
    ...saved
  };

  // Migração transparente: chave antiga (apiKey) vai automaticamente para freeApiKey
  if (!merged.freeApiKey && !merged.proApiKey && typeof merged.apiKey === 'string' && merged.apiKey.trim()) {
    merged.freeApiKey = merged.apiKey.trim();
  }

  merged.proApiKey = typeof merged.proApiKey === 'string' ? merged.proApiKey.trim() : '';
  merged.freeApiKey = typeof merged.freeApiKey === 'string' ? merged.freeApiKey.trim() : '';

  // Limpa pausa mensal da Pro automaticamente quando virar o mês
  const curMonth = getPacificMonthStamp();
  if (merged.proPausedMonth && merged.proPausedMonth !== curMonth) {
    merged.proPausedMonth = '';
    merged.proPausedReason = '';
  }

  const validPriorities = new Set(INSTANCE_PRIORITY_MODES.map((m) => m.id));
  if (!validPriorities.has(merged.instancePriority)) {
    merged.instancePriority = 'pro_first';
  }

  merged.proMonthlyBudgetUsd = clampNumber(merged.proMonthlyBudgetUsd, 0.5, 10.0, 9.5);
  merged.bgMaxRpmPro = Math.round(clampNumber(merged.bgMaxRpmPro, 1, 60, 12));
  merged.bgMaxRpmFree = Math.round(clampNumber(merged.bgMaxRpmFree, 1, 15, 4));
  merged.bgReserveFreePct = Math.round(clampNumber(merged.bgReserveFreePct, 0, 80, 30));
  merged.proCooldownUntil = Math.max(0, Number(merged.proCooldownUntil) || 0);
  merged.freeCooldownUntil = Math.max(0, Number(merged.freeCooldownUntil) || 0);

  // Trava de segurança: mantém Grounding pago desligado e valida modelo
  merged.allowGoogleSearchGrounding = false;
  const validModelIds = new Set(['auto', ...FREE_TIER_MODELS.map((m) => m.id)]);
  if (!validModelIds.has(merged.routingMode)) {
    merged.routingMode = 'auto';
  }

  // Espelho de compatibilidade para consumidores legados de cfg.apiKey.
  // Nunca expõe a chave Pro quando ela está desligada ou o modo é
  // somente Free (código legado gastaria créditos sem o usuário ver).
  if (merged.instancePriority === 'free_only' || !merged.proEnabled) {
    merged.apiKey = merged.freeApiKey || '';
  } else if (merged.instancePriority === 'pro_only') {
    merged.apiKey = merged.proApiKey || '';
  } else {
    merged.apiKey = merged.proApiKey || merged.freeApiKey || '';
  }

  return merged;
}

export function updateGeminiConfig(partial = {}) {
  const cur = getGeminiConfig();
  const patch = partial && typeof partial === 'object' ? { ...partial } : {};

  // Compatibilidade: se tela legada chamar updateGeminiConfig({ apiKey }) sem especificar slot, atualiza freeApiKey
  if (
    Object.prototype.hasOwnProperty.call(patch, 'apiKey') &&
    !Object.prototype.hasOwnProperty.call(patch, 'freeApiKey') &&
    !Object.prototype.hasOwnProperty.call(patch, 'proApiKey')
  ) {
    patch.freeApiKey = typeof patch.apiKey === 'string' ? patch.apiKey.trim() : '';
  }

  const next = {
    ...cur,
    ...patch
  };

  if (typeof next.proApiKey === 'string') next.proApiKey = next.proApiKey.trim();
  if (typeof next.freeApiKey === 'string') next.freeApiKey = next.freeApiKey.trim();

  // Se o usuário trocou a chave Pro, limpa eventual pausa mensal antiga
  if (patch.proApiKey !== undefined && next.proApiKey !== cur.proApiKey) {
    next.proPausedMonth = '';
    next.proPausedReason = '';
    next.proCooldownUntil = 0;
  }
  if (patch.freeApiKey !== undefined && next.freeApiKey !== cur.freeApiKey) {
    next.freeCooldownUntil = 0;
  }

  next.proMonthlyBudgetUsd = clampNumber(next.proMonthlyBudgetUsd, 0.5, 10.0, 9.5);
  next.bgMaxRpmPro = Math.round(clampNumber(next.bgMaxRpmPro, 1, 60, 12));
  next.bgMaxRpmFree = Math.round(clampNumber(next.bgMaxRpmFree, 1, 15, 4));
  next.bgReserveFreePct = Math.round(clampNumber(next.bgReserveFreePct, 0, 80, 30));
  next.allowGoogleSearchGrounding = false;
  next.maxToolStepsPerTurn = Math.max(2, Math.min(10, Number(next.maxToolStepsPerTurn) || 6));
  next.maxToolOutputChars = Math.max(4000, Math.min(30000, Number(next.maxToolOutputChars) || 14000));
  next.apiKey = (next.instancePriority === 'free_only' || !next.proEnabled)
    ? (next.freeApiKey || '')
    : (next.proApiKey || next.freeApiKey || '');

  writeJson(AI_STORAGE_KEY, next);
  return getGeminiConfig();
}

export function getInstanceApiKey(instance) {
  const cfg = getGeminiConfig();
  return instance === 'pro' ? cfg.proApiKey : cfg.freeApiKey;
}

export function hasInstanceApiKey(instance) {
  return Boolean(getInstanceApiKey(instance));
}

export function hasGeminiApiKey() {
  const cfg = getGeminiConfig();
  return Boolean((cfg.proEnabled && cfg.proApiKey) || (cfg.freeEnabled && cfg.freeApiKey));
}

export function getModelMeta(modelId) {
  return FREE_TIER_MODELS.find((m) => m.id === modelId) || FREE_TIER_MODELS[1];
}

// ============================================================================
// ESTIMATIVA DE CUSTO MENSAL (PRO) E CONTROLE DE PAUSA / COOLDOWN
// ============================================================================

export function estimateRequestCostUsd(modelId, usageMetadata = null) {
  const price = MODEL_PRICING_USD[modelId] || MODEL_PRICING_USD['gemini-3.8-flash'];
  if (!usageMetadata || typeof usageMetadata !== 'object') {
    // Sem usageMetadata a requisição Pro não pode custar "zero" na
    // trava mensal: estimativa conservadora mínima (2 mil tokens de
    // entrada + 500 de saída no preço do modelo).
    return (2000 / 1_000_000) * price.inputPer1M + (500 / 1_000_000) * price.outputPer1M;
  }
  const totalPrompt = Math.max(0, Number(usageMetadata.promptTokenCount) || 0);
  const cachedTok = Math.min(totalPrompt, Math.max(0, Number(usageMetadata.cachedContentTokenCount) || 0));
  const nonCachedPrompt = Math.max(0, totalPrompt - cachedTok);
  const outTok = Math.max(0, Number(usageMetadata.candidatesTokenCount) || 0) +
    Math.max(0, Number(usageMetadata.thoughtsTokenCount) || 0);

  const usd =
    (nonCachedPrompt / 1_000_000) * price.inputPer1M +
    (cachedTok / 1_000_000) * price.cachedPer1M +
    (outTok / 1_000_000) * price.outputPer1M;

  return Number.isFinite(usd) ? Math.max(0, usd) : 0;
}

export function getMonthlyProUsageSnapshot() {
  const curMonth = getPacificMonthStamp();
  const empty = {
    month: curMonth,
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    cachedTokens: 0,
    estimatedUsd: 0
  };
  const saved = readJson(AI_MONTHLY_PRO_KEY, empty);
  if (!saved || saved.month !== curMonth) return empty;
  return {
    month: curMonth,
    requests: Math.max(0, Number(saved.requests) || 0),
    inputTokens: Math.max(0, Number(saved.inputTokens) || 0),
    outputTokens: Math.max(0, Number(saved.outputTokens) || 0),
    cachedTokens: Math.max(0, Number(saved.cachedTokens) || 0),
    estimatedUsd: Math.max(0, Number(saved.estimatedUsd) || 0)
  };
}

export function resetMonthlyProPause() {
  return updateGeminiConfig({
    proPausedMonth: '',
    proPausedReason: '',
    proCooldownUntil: 0
  });
}

export function markInstancePaused(instance, { reason = '', untilMonth = false, cooldownMs = 0 } = {}) {
  const patch = {};
  if (instance === 'pro') {
    if (untilMonth) {
      patch.proPausedMonth = getPacificMonthStamp();
      patch.proPausedReason = String(reason || 'Limite mensal de créditos Pro atingido.');
    } else if (cooldownMs > 0) {
      patch.proCooldownUntil = Date.now() + Math.max(1000, Number(cooldownMs));
    }
  } else if (instance === 'free' && cooldownMs > 0) {
    patch.freeCooldownUntil = Date.now() + Math.max(1000, Number(cooldownMs));
  }
  return Object.keys(patch).length ? updateGeminiConfig(patch) : getGeminiConfig();
}

export function isProAvailableNow(cfgInput = null) {
  const cfg = cfgInput || getGeminiConfig();
  if (!cfg.proEnabled || !cfg.proApiKey) {
    return { ok: false, reason: 'Chave Pro não configurada ou desativada.' };
  }
  const curMonth = getPacificMonthStamp();
  if (cfg.proPausedMonth === curMonth) {
    return { ok: false, reason: cfg.proPausedReason || 'Instância Pro pausada até o próximo mês.' };
  }
  const monthly = getMonthlyProUsageSnapshot();
  if (monthly.estimatedUsd >= cfg.proMonthlyBudgetUsd) {
    return {
      ok: false,
      reason: `Teto local mensal da Instância Pro atingido (US$ ${monthly.estimatedUsd.toFixed(2)} / US$ ${cfg.proMonthlyBudgetUsd.toFixed(2)}).`,
      budgetReached: true
    };
  }
  if (cfg.proCooldownUntil > Date.now()) {
    const secs = Math.ceil((cfg.proCooldownUntil - Date.now()) / 1000);
    return { ok: false, reason: `Instância Pro em espera de cota (${secs}s).`, inCooldown: true };
  }
  return { ok: true, reason: '' };
}

export function isFreeAvailableNow(cfgInput = null) {
  const cfg = cfgInput || getGeminiConfig();
  if (!cfg.freeEnabled || !cfg.freeApiKey) {
    return { ok: false, reason: 'Chave Free Tier não configurada ou desativada.' };
  }
  if (cfg.freeCooldownUntil > Date.now()) {
    const secs = Math.ceil((cfg.freeCooldownUntil - Date.now()) / 1000);
    return { ok: false, reason: `Instância Free em espera de cota (${secs}s).`, inCooldown: true };
  }
  return { ok: true, reason: '' };
}

/**
 * Resolve a ordem de tentativa entre Instância Pro e Instância Free.
 * @param {object} opts
 * @param {'interactive'|'light'|'heavy'|'background'|'batch'|'notebook_rag'|'tts'} opts.taskKind
 * @param {''|'pro'|'free'} opts.forceInstance
 * @param {boolean} opts.allowPausedDiagnostic - somente o teste de
 *   conectividade pode furar pausa/teto/cooldown da instância forçada.
 */
export function resolveExecutionInstanceOrder({ taskKind = 'interactive', forceInstance = '', allowPausedDiagnostic = false } = {}) {
  const cfg = getGeminiConfig();
  const proCheck = isProAvailableNow(cfg);
  const freeCheck = isFreeAvailableNow(cfg);

  if (forceInstance === 'pro') {
    // Forçar Pro NÃO fura teto mensal/pausa/desligada (proteção
    // financeira): só o diagnóstico explícito de conectividade pode.
    const allowed = Boolean(cfg.proApiKey && cfg.proEnabled && (proCheck.ok || allowPausedDiagnostic));
    return {
      order: allowed ? ['pro'] : [],
      proCheck,
      freeCheck,
      usedFailover: false
    };
  }
  if (forceInstance === 'free') {
    const allowed = Boolean(cfg.freeApiKey && cfg.freeEnabled && (freeCheck.ok || allowPausedDiagnostic));
    return {
      order: allowed ? ['free'] : [],
      proCheck,
      freeCheck,
      usedFailover: false
    };
  }

  let preferred = ['pro', 'free'];
  if (cfg.instancePriority === 'pro_only') {
    preferred = ['pro'];
  } else if (cfg.instancePriority === 'free_only') {
    preferred = ['free'];
  } else if (cfg.instancePriority === 'smart_economy') {
    // Economia inteligente: lote/segundo plano/leves/interativas comuns
    // na Free; pesadas interativas, Notebook e áudio na Pro.
    const isHeavy = ['heavy', 'notebook_rag', 'tts'].includes(taskKind);
    const isLightOrBatch = ['light', 'interactive', 'batch', 'background'].includes(taskKind);
    preferred = isHeavy && !isLightOrBatch ? ['pro', 'free'] : ['free', 'pro'];
  } else {
    // 'pro_first' (padrão)
    preferred = ['pro', 'free'];
  }

  const ready = [];
  const cooldownFallback = [];

  for (const inst of preferred) {
    const chk = inst === 'pro' ? proCheck : freeCheck;
    if (chk.ok) {
      ready.push(inst);
    } else if (chk.inCooldown) {
      cooldownFallback.push(inst);
    }
  }

  // Cooldown é espera de cota: não tentar a instância em cooldown
  // (antes o fallback ignorava proCooldownUntil/freeCooldownUntil e
  // batia na API mesmo assim). Sem nenhuma pronta, ordem vazia e o
  // chamador mostra o motivo/tempo de espera.
  const order = ready;
  const usedFailover = Boolean(
    preferred[0] === 'pro' &&
    order[0] === 'free' &&
    cfg.proEnabled &&
    cfg.proApiKey
  );

  return {
    order,
    preferredPrimary: preferred[0],
    proCheck,
    freeCheck,
    usedFailover,
    cooldownInstances: cooldownFallback
  };
}

export function getDualInstanceStatusSnapshot() {
  const cfg = getGeminiConfig();
  const proCheck = isProAvailableNow(cfg);
  const freeCheck = isFreeAvailableNow(cfg);
  const monthlyPro = getMonthlyProUsageSnapshot();
  const resolution = resolveExecutionInstanceOrder({ taskKind: 'interactive' });

  return {
    instancePriority: cfg.instancePriority,
    hasProKey: Boolean(cfg.proApiKey),
    hasFreeKey: Boolean(cfg.freeApiKey),
    proEnabled: Boolean(cfg.proEnabled),
    freeEnabled: Boolean(cfg.freeEnabled),
    proReady: proCheck.ok,
    proStatusReason: proCheck.reason,
    freeReady: freeCheck.ok,
    freeStatusReason: freeCheck.reason,
    activePrimary: resolution.order[0] || '',
    isUsingFailoverToFree: resolution.usedFailover,
    proBudgetUsd: cfg.proMonthlyBudgetUsd,
    proSpentUsd: monthlyPro.estimatedUsd,
    proMonthlyRequests: monthlyPro.requests,
    proMonth: monthlyPro.month,
    proPausedThisMonth: Boolean(cfg.proPausedMonth && cfg.proPausedMonth === getPacificMonthStamp()),
    proPausedReason: cfg.proPausedReason || ''
  };
}

export function getBackgroundPacingDelayMs(instance = 'free') {
  const cfg = getGeminiConfig();
  const rpm = instance === 'pro' ? cfg.bgMaxRpmPro : cfg.bgMaxRpmFree;
  return Math.max(1200, Math.ceil(60000 / Math.max(1, rpm)) + 400);
}

// ============================================================================
// CONTROLE DE USO DIÁRIO (TOTAL + SEPARADO POR INSTÂNCIA PRO E FREE)
// ============================================================================

function createEmptyDailyBucket() {
  return { byModel: {}, requests: 0, totalTokens: 0 };
}

export function getDailyUsageSnapshot() {
  const today = getPacificDateStamp();
  const empty = {
    date: today,
    byModel: {},
    totalTokens: 0,
    byInstance: {
      pro: createEmptyDailyBucket(),
      free: createEmptyDailyBucket()
    }
  };

  const data = readJson(AI_QUOTA_KEY, empty);
  if (!data || data.date !== today) return empty;

  const rawByInst = data.byInstance && typeof data.byInstance === 'object' ? data.byInstance : {};
  return {
    date: today,
    byModel: data.byModel && typeof data.byModel === 'object' ? data.byModel : {},
    totalTokens: Number(data.totalTokens) || 0,
    byInstance: {
      pro: {
        ...createEmptyDailyBucket(),
        ...(rawByInst.pro && typeof rawByInst.pro === 'object' ? rawByInst.pro : {})
      },
      free: {
        ...createEmptyDailyBucket(),
        ...(rawByInst.free && typeof rawByInst.free === 'object' ? rawByInst.free : {})
      }
    }
  };
}

export function recordDailyUsage(modelId, usageMetadata = null, instance = 'free') {
  const inst = instance === 'pro' ? 'pro' : 'free';
  const snap = getDailyUsageSnapshot();
  const inTok = Number(usageMetadata && usageMetadata.promptTokenCount) || 0;
  const outTok = Number(usageMetadata && usageMetadata.candidatesTokenCount) || 0;
  const cacheTok = Number(usageMetadata && usageMetadata.cachedContentTokenCount) || 0;

  // Agregado geral (compatibilidade com UIs existentes)
  const prev = snap.byModel[modelId] || { requests: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
  snap.byModel[modelId] = {
    requests: prev.requests + 1,
    inputTokens: prev.inputTokens + inTok,
    outputTokens: prev.outputTokens + outTok,
    cachedTokens: prev.cachedTokens + cacheTok
  };
  snap.totalTokens += inTok + outTok;

  // Separado por instância (pro vs. free)
  const bucket = snap.byInstance[inst] || createEmptyDailyBucket();
  const prevInst = bucket.byModel[modelId] || { requests: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
  bucket.byModel[modelId] = {
    requests: prevInst.requests + 1,
    inputTokens: prevInst.inputTokens + inTok,
    outputTokens: prevInst.outputTokens + outTok,
    cachedTokens: prevInst.cachedTokens + cacheTok
  };
  bucket.requests += 1;
  bucket.totalTokens += inTok + outTok;
  snap.byInstance[inst] = bucket;

  writeJson(AI_QUOTA_KEY, snap);

  // Acumulado mensal em dólares da Instância Pro + trava automática
  if (inst === 'pro') {
    const monthly = getMonthlyProUsageSnapshot();
    const costUsd = estimateRequestCostUsd(modelId, usageMetadata);
    monthly.requests += 1;
    monthly.inputTokens += inTok;
    monthly.outputTokens += outTok;
    monthly.cachedTokens += cacheTok;
    monthly.estimatedUsd = Number((monthly.estimatedUsd + costUsd).toFixed(6));
    writeJson(AI_MONTHLY_PRO_KEY, monthly);

    const cfg = getGeminiConfig();
    if (monthly.estimatedUsd >= cfg.proMonthlyBudgetUsd && cfg.proPausedMonth !== monthly.month) {
      markInstancePaused('pro', {
        untilMonth: true,
        reason: `Teto mensal de segurança atingido (US$ ${monthly.estimatedUsd.toFixed(2)} / US$ ${cfg.proMonthlyBudgetUsd.toFixed(2)}). Usando Free Tier até o próximo mês.`
      });
    }
  }

  return snap;
}

/**
 * Registra gasto estimado em USD de outros serviços do mesmo Projeto A (ex.: Google Cloud TTS)
 * no mesmo contador mensal da Instância Pro, acionando a trava automática ao atingir o teto.
 */
export function recordExternalProUsdSpend(costUsd = 0, { requests = 1 } = {}) {
  const safeCost = Math.max(0, Number(costUsd) || 0);
  const safeReq = Math.max(0, Math.round(Number(requests) || 0));
  const monthly = getMonthlyProUsageSnapshot();
  monthly.requests += safeReq;
  monthly.estimatedUsd = Number((monthly.estimatedUsd + safeCost).toFixed(6));
  writeJson(AI_MONTHLY_PRO_KEY, monthly);

  const cfg = getGeminiConfig();
  if (monthly.estimatedUsd >= cfg.proMonthlyBudgetUsd && cfg.proPausedMonth !== monthly.month) {
    markInstancePaused('pro', {
      untilMonth: true,
      reason: `Teto mensal de segurança atingido (US$ ${monthly.estimatedUsd.toFixed(2)} / US$ ${cfg.proMonthlyBudgetUsd.toFixed(2)}). Usando contingência gratuita/local até o próximo mês.`
    });
  }

  return monthly;
}

// FIM gemini-config.js

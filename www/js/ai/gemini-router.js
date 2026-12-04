import {
  getGeminiConfig,
  getModelMeta,
  resolveExecutionInstanceOrder
} from './gemini-config.js';

const DEEP_TASK_REGEX = /\b(dossi[eê]|mesa\s+redonda|tribunal|coment[áa]rios|compare\s+coment|fact[\s-]*check|verifique\s+se|etimologi|exeges|teolog|tradi[çc][õo]es|profecia|escatolog|harmonia\s+sin[óo]tica|reda[çc][ãa]o|diverg[êe]ncia|variante\s+textual|contradi[çc][ãa]o|esbo[çc]o\s+completo|audite|auditoria)\b/i;

const FAST_UI_REGEX = /^(abra|abrir|v[áa]\s+para|ir\s+para|mostre|mostrar|navegue|navegar|mude|mudar|ative|ativar|calcule|converter|converta|quanto\s+[ée]|quais\s+s[ãa]o\s+os\s+locais|mapa\s+de|foto\s+a[ée]rea)\b/i;

/**
 * Seleciona o modelo ideal, a cascata de fallback (para erro 429) e a instância
 * prioritária (Pro Créditos ou Free Tier), preservando o thinkingLevel na sessão ativa.
 */
export function resolveGeminiRoute({
  userText = '',
  hasImages = false,
  studyMode = 'research',
  forceTier = '',
  preferredSessionModel = '',
  excludedModels = [],
  taskKind = 'interactive'
} = {}) {
  const cfg = getGeminiConfig();
  const excluded = new Set(Array.isArray(excludedModels) ? excludedModels : []);
  const text = String(userText || '').trim();

  const instRes = resolveExecutionInstanceOrder({ taskKind });
  const activeInstance = instRes.order[0] || 'free';
  const instTag = activeInstance === 'pro' ? 'Pro' : 'Free';

  // 1. Escolha manual fixa nas configurações
  if (cfg.routingMode && cfg.routingMode !== 'auto') {
    const primary = cfg.routingMode;
    const candidates = cfg.fallbackCascade
      ? [primary, 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen']
      : [primary];
    return pickAvailableCandidate(
      candidates,
      excluded,
      'MEDIUM',
      `Seleção manual (${instTag})`,
      activeInstance,
      instRes.usedFailover
    );
  }

  // 2. Classificação automática entre os 3 modelos da família Gemini
  let tier = forceTier || '';
  if (!tier) {
    if (hasImages || DEEP_TASK_REGEX.test(text) || text.length > 260) {
      tier = 'deep';
    } else if (studyMode === 'documentary' || (FAST_UI_REGEX.test(text) && text.length < 110)) {
      tier = 'fast';
    } else {
      tier = 'balanced';
    }
  }

  // Para aproveitar cache implícito de contexto na mesma conversa, mantém o modelo anterior se não for tarefa rápida isolada
  if (preferredSessionModel && !excluded.has(preferredSessionModel) && tier !== 'fast') {
    const meta = getModelMeta(preferredSessionModel);
    const chain = buildCascadeForTier(tier, preferredSessionModel);
    return pickAvailableCandidate(
      chain,
      excluded,
      meta.defaultThinking,
      `Continuidade de sessão (${tier} • ${instTag})`,
      activeInstance,
      instRes.usedFailover
    );
  }

  const thinkingByTier = {
    fast: 'LOW',
    balanced: 'MEDIUM',
    deep: 'HIGH'
  };

  const chain = buildCascadeForTier(tier);
  return pickAvailableCandidate(
    chain,
    excluded,
    thinkingByTier[tier] || 'MEDIUM',
    tier === 'deep'
      ? `Raciocínio profundo (${instTag})`
      : (tier === 'fast' ? `Comando rápido (${instTag})` : `Orquestração equilibrada (${instTag})`),
    activeInstance,
    instRes.usedFailover
  );
}

function buildCascadeForTier(tier, stickyModel = '') {
  const base = tier === 'deep'
    ? ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite']
    : (tier === 'fast'
        ? ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen']
        : ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite']);

  if (!stickyModel) return base;
  return [stickyModel, ...base.filter((m) => m !== stickyModel)];
}

function pickAvailableCandidate(chain, excluded, thinkingLevel, reason, instance, usedFailover) {
  const unique = [];
  for (const id of chain) {
    if (!unique.includes(id)) unique.push(id);
  }
  const available = unique.filter((id) => !excluded.has(id));
  const chosen = available[0] || unique[0];
  const meta = getModelMeta(chosen);

  return {
    modelId: chosen,
    modelLabel: meta.label,
    instance,
    usedFailover: Boolean(usedFailover),
    thinkingLevel: chosen === 'gemini-3.5-flash-lite' && thinkingLevel === 'HIGH' ? 'MEDIUM' : thinkingLevel,
    fallbackChain: available.slice(1),
    reason
  };
}

// FIM gemini-router.js

import {
  getGeminiConfig,
  getInstanceApiKey,
  resolveExecutionInstanceOrder,
  markInstancePaused,
  recordDailyUsage
} from './gemini-config.js';
import { eventBus, EVENTS } from '../core/events.js';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export class GeminiApiError extends Error {
  constructor(message, {
    status = 0,
    code = '',
    retryAfterSec = 0,
    instance = '',
    raw = null
  } = {}) {
    super(message);
    this.name = 'GeminiApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
    this.instance = instance;
    this.raw = raw;
  }
}

function getRawApiErrorMessage(errorJson) {
  return String((errorJson && errorJson.error && errorJson.error.message) || '').trim();
}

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

function isBillingOrCreditExhausted(status, errorJson) {
  if (status === 402) return true;
  const apiMsg = getRawApiErrorMessage(errorJson);
  if (!apiMsg) return false;

  // Mensagens padrão de 429 do Google dizem "please check your plan and billing details"
  // mesmo quando o motivo é limite por minuto (RPM) ou cota de modelo — não é fim de créditos.
  if (status === 429 && /check your plan and billing details|rate.?limit|quota/i.test(apiMsg)) {
    return false;
  }

  return /spend\s*cap|budget\s*exceeded|payment\s*required|insufficient\s*funds|billing\s*account\s*(?:is\s*)?(?:closed|disabled|delinquent|suspended|not\s*open|not\s*enabled)|enable\s*billing|prepay\s*(?:balance|credit)/i.test(apiMsg);
}

function formatFriendlyApiError(status, errorJson, modelId, instance) {
  const apiMsg = getRawApiErrorMessage(errorJson);
  const instTag = instance === 'pro' ? 'Instância Pro' : 'Instância Free';
  const detailSuffix = apiMsg ? ` Detalhe Google (HTTP ${status}): ${apiMsg}` : ` (HTTP ${status}).`;

  if (status === 402 || (instance === 'pro' && isBillingOrCreditExhausted(status, errorJson))) {
    return `Créditos, faturamento ou limite de gasto (Spend Cap) atingidos na ${instTag}.${detailSuffix}`;
  }
  if (status === 400 && /API_KEY_INVALID|API key not valid/i.test(apiMsg)) {
    return `Chave de API inválida na ${instTag}. Verifique a chave em Configurações → IA.${detailSuffix}`;
  }
  if (status === 403) {
    return `Acesso bloqueado (403) para ${modelId} na ${instTag}. Verifique permissões, API ativada ou faturamento no Google Cloud/AI Studio.${detailSuffix}`;
  }
  if (status === 404) {
    return `Modelo ${modelId} indisponível neste endpoint (404).${detailSuffix}`;
  }
  if (status === 429) {
    const secs = parseRetrySeconds(errorJson);
    const base = secs > 0
      ? `Limite temporário/cota atingida em ${modelId} (${instTag}; aguarde ~${secs}s ou deixe a cascata alternar).`
      : `Limite de requisições ou cota atingida em ${modelId} (${instTag}).`;
    return `${base}${detailSuffix}`;
  }
  if (status === 503 || /high\s*demand|overloaded|unavailable/i.test(apiMsg)) {
    return `Servidor do modelo ${modelId} temporariamente sobrecarregado (${instTag}).${detailSuffix}`;
  }
  return apiMsg
    ? `Erro HTTP ${status} na ${instTag}: ${apiMsg}`
    : `Erro HTTP ${status} ao chamar a API do Gemini (${instTag}).`;
}

async function executeSingleInstanceCall({
  instance,
  apiKey,
  modelId,
  body,
  signal
}) {
  const url = `${API_BASE}/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal
    });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new GeminiApiError('Solicitação cancelada.', { status: 0, code: 'ABORTED', instance });
    }
    throw new GeminiApiError('Sem conexão com a internet para acessar a API do Gemini.', {
      status: 0,
      code: 'NETWORK_ERROR',
      instance
    });
  }

  const json = await res.json().catch(() => null);

  if (!res.ok) {
    throw new GeminiApiError(formatFriendlyApiError(res.status, json, modelId, instance), {
      status: res.status,
      code: (json && json.error && json.error.status) || `HTTP_${res.status}`,
      retryAfterSec: parseRetrySeconds(json),
      instance,
      raw: json
    });
  }

  const candidate = Array.isArray(json && json.candidates) ? json.candidates[0] : null;
  if (!candidate || !candidate.content) {
    const blockReason = json && json.promptFeedback && json.promptFeedback.blockReason;
    throw new GeminiApiError(
      blockReason
        ? `Resposta bloqueada pelo filtro de segurança (${blockReason}).`
        : 'A API do Gemini retornou uma resposta vazia.',
      { status: res.status, code: blockReason || 'EMPTY_RESPONSE', instance, raw: json }
    );
  }

  const rawContent = candidate.content;
  const parts = Array.isArray(rawContent.parts) ? rawContent.parts : [];

  const textChunks = [];
  const functionCalls = [];

  for (const part of parts) {
    if (!part || typeof part !== 'object') continue;
    if (part.thought === true) continue; // Ignora resumos internos na exibição, mas mantém em rawContent!
    if (typeof part.text === 'string' && part.text.trim()) {
      textChunks.push(part.text);
    }
    if (part.functionCall && typeof part.functionCall === 'object') {
      functionCalls.push({
        id: part.functionCall.id || '',
        name: String(part.functionCall.name || ''),
        args: part.functionCall.args && typeof part.functionCall.args === 'object'
          ? part.functionCall.args
          : {}
      });
    }
  }

  const usageMetadata = json && json.usageMetadata ? json.usageMetadata : null;
  recordDailyUsage(modelId, usageMetadata, instance);

  return {
    modelId,
    instance,
    rawContent, // DEVE ser inserido intacto no array `contents` para preservar `thoughtSignature`
    text: textChunks.join('\n').trim(),
    functionCalls,
    finishReason: candidate.finishReason || '',
    groundingMetadata: candidate.groundingMetadata || null,
    usageMetadata
  };
}

/**
 * Executa uma chamada generateContent com suporte Dual-Instance (Pro + Free Tier):
 * - Preserva todas as exigências de Gemini 3.5 / 3.8 / 4 (sem `temperature`, uso de
 *   `thinkingConfig.thinkingLevel`, `functionCallingConfig.mode = 'VALIDATED'` e `rawContent` intacto).
 * - Se a Instância Pro esgotar créditos (402 / Spend Cap / teto local) ou sofrer falha/429,
 *   desvia automaticamente para a Instância Free Tier quando configurada.
 */
export async function callGeminiGenerateContent({
  modelId = 'gemini-3.8-flash',
  systemInstruction = '',
  contents = [],
  functionDeclarations = [],
  enableGoogleSearch = false,
  thinkingLevel = 'MEDIUM',
  maxOutputTokens = 8192,
  taskKind = 'interactive',
  callerSource = '',
  forceInstance = '',
  signal = null
} = {}) {
  const cfg = getGeminiConfig();
  const resolution = resolveExecutionInstanceOrder({ taskKind, forceInstance });
  const order = resolution.order;

  if (!order.length) {
    if (resolution.proCheck && resolution.proCheck.budgetReached && !cfg.freeApiKey) {
      throw new GeminiApiError(
        `${resolution.proCheck.reason} Adicione também uma chave Free Tier em Configurações → IA para continuar gratuitamente.`,
        { status: 402, code: 'PRO_BUDGET_REACHED', instance: 'pro' }
      );
    }
    throw new GeminiApiError(
      'Nenhuma chave da API do Gemini disponível. Configure a Instância Pro e/ou Free Tier em Configurações → IA.',
      { status: 0, code: 'NO_API_KEY' }
    );
  }

  // Notifica o Piloto Automático do Organizador IA sempre que outra aplicação solicitar a IA
  if (callerSource !== 'library_organizer') {
    eventBus.emit(EVENTS.GEMINI_EXTERNAL_REQUEST, {
      instance: order[0] || '',
      instances: [...order],
      modelId,
      taskKind,
      callerSource: callerSource || taskKind || 'external',
      at: Date.now()
    });
  }

  const body = {
    contents: Array.isArray(contents) ? contents : [],
    generationConfig: {
      maxOutputTokens: Math.max(512, Math.min(32768, Number(maxOutputTokens) || 8192)),
      thinkingConfig: {
        thinkingLevel: ['MINIMAL', 'LOW', 'MEDIUM', 'HIGH'].includes(thinkingLevel)
          ? thinkingLevel
          : 'MEDIUM'
      }
    }
  };

  if (systemInstruction) {
    body.systemInstruction = {
      parts: [{ text: String(systemInstruction) }]
    };
  }

  const tools = [];
  if (Array.isArray(functionDeclarations) && functionDeclarations.length > 0) {
    tools.push({ functionDeclarations });
  }
  // Trava mantida: Grounding pago desativado por padrão para proteger créditos e Free Tier
  if (enableGoogleSearch && !cfg.freeTierOnly && cfg.allowGoogleSearchGrounding) {
    tools.push({ googleSearch: {} });
  }

  if (tools.length > 0) {
    body.tools = tools;
    if (functionDeclarations.length > 0) {
      body.toolConfig = {
        functionCallingConfig: {
          mode: 'VALIDATED'
        }
      };
    }
  }

  let lastErr = null;
  let failoverReason = resolution.usedFailover
    ? (resolution.proCheck && resolution.proCheck.reason) || 'Usando Free Tier como contingência.'
    : '';

  for (let i = 0; i < order.length; i++) {
    const inst = order[i];
    const apiKey = getInstanceApiKey(inst);
    if (!apiKey) continue;

    try {
      const result = await executeSingleInstanceCall({
        instance: inst,
        apiKey,
        modelId,
        body,
        signal
      });
      return {
        ...result,
        usedFailover: Boolean(inst === 'free' && (resolution.usedFailover || i > 0)),
        failoverReason: (inst === 'free' && (resolution.usedFailover || i > 0)) ? failoverReason : ''
      };
    } catch (err) {
      lastErr = err;
      if (err && (err.code === 'ABORTED' || err.code === 'NETWORK_ERROR')) {
        throw err;
      }

      const billingHit = err && isBillingOrCreditExhausted(err.status, err.raw);
      if (inst === 'pro' && billingHit) {
        const rawReason = getRawApiErrorMessage(err.raw);
        failoverReason = rawReason
          ? `Créditos ou faturamento da Instância Pro atingidos (${rawReason}). Alternado automaticamente para Free Tier.`
          : 'Créditos ou limite de gasto da Instância Pro atingidos. Alternado automaticamente para Free Tier.';
        markInstancePaused('pro', {
          untilMonth: true,
          reason: failoverReason
        });
      } else if (inst === 'pro' && err && err.status === 429) {
        const waitSec = Math.max(20, Math.min(60, Number(err.retryAfterSec) || 30));
        failoverReason = `Instância Pro em espera temporária (${waitSec}s). Alternado automaticamente para Free Tier.`;
        markInstancePaused('pro', { cooldownMs: waitSec * 1000 });
      }

      const hasNextInstance = i < order.length - 1;
      const canSwitchInstance = Boolean(
        hasNextInstance &&
        !forceInstance &&
        err &&
        (
          billingHit ||
          err.status === 429 ||
          err.status === 400 ||
          err.status === 403 ||
          err.status >= 500
        )
      );

      if (!canSwitchInstance) {
        throw err;
      }

      if (!failoverReason) {
        failoverReason = `Falha na Instância ${inst === 'pro' ? 'Pro' : 'Free'} (HTTP ${err.status || '?'}). Alternado automaticamente.`;
      }
    }
  }

  throw lastErr || new GeminiApiError('Não foi possível obter resposta da API do Gemini.', { status: 0, code: 'UNKNOWN_ERROR' });
}

/**
 * Testa uma instância específica ('pro' ou 'free') ou a instância ativa padrão
 * usando o modelo mais leve (gemini-3.5-flash-lite).
 * Aceita tanto `testGeminiConnection(signal)` (legado) quanto `testGeminiConnection({ instance, signal })`.
 */
export async function testGeminiConnection(arg = null) {
  let forceInstance = '';
  let signal = null;

  if (arg && typeof arg === 'object' && typeof arg.aborted === 'boolean') {
    signal = arg;
  } else if (arg && typeof arg === 'object') {
    forceInstance = arg.instance === 'pro' || arg.instance === 'free' ? arg.instance : '';
    signal = arg.signal || null;
  } else if (arg === 'pro' || arg === 'free') {
    forceInstance = arg;
  }

  const res = await callGeminiGenerateContent({
    modelId: 'gemini-3.5-flash-lite',
    contents: [{ role: 'user', parts: [{ text: 'Responda apenas: OK' }] }],
    thinkingLevel: 'MINIMAL',
    maxOutputTokens: 32,
    taskKind: 'light',
    forceInstance,
    signal
  });

  return {
    ok: true,
    instance: res.instance,
    usedFailover: Boolean(res.usedFailover),
    modelId: res.modelId,
    reply: res.text || 'OK',
    usage: res.usageMetadata
  };
}

// FIM gemini-client.js

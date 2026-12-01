import { getGeminiConfig, recordDailyUsage } from './gemini-config.js';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export class GeminiApiError extends Error {
  constructor(message, { status = 0, code = '', retryAfterSec = 0, raw = null } = {}) {
    super(message);
    this.name = 'GeminiApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
    this.raw = raw;
  }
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

function formatFriendlyApiError(status, errorJson, modelId) {
  const apiMsg = (errorJson && errorJson.error && errorJson.error.message) || '';
  if (status === 400 && /API_KEY_INVALID|API key not valid/i.test(apiMsg)) {
    return 'Chave de API do Gemini inválida. Verifique a chave em Configurações da IA.';
  }
  if (status === 403) {
    return `Acesso bloqueado (403) para ${modelId}. No Free Tier, verifique se sua conta Google concluiu a verificação de idade no Google AI Studio. Detalhe: ${apiMsg}`;
  }
  if (status === 404) {
    return `Modelo ${modelId} indisponível neste endpoint (404).`;
  }
  if (status === 429) {
    const secs = parseRetrySeconds(errorJson);
    return secs > 0
      ? `Limite gratuito atingido em ${modelId} (aguarde ~${secs}s ou deixe o fallback trocar de modelo).`
      : `Limite de requisições gratuitas atingido em ${modelId}.`;
  }
  return apiMsg || `Erro HTTP ${status} ao chamar a API do Gemini.`;
}

/**
 * Executa uma chamada generateContent preservando todas as exigências de Gemini 3.5 / 3.8 / 4:
 * - Sem `temperature` (substituído por `thinkingConfig.thinkingLevel`)
 * - `functionCallingConfig.mode = 'VALIDATED'` quando há ferramentas declaradas
 * - Retorna `rawContent` intacto (incluindo `thought` e `thoughtSignature`) para reenvio obrigatório no histórico
 */
export async function callGeminiGenerateContent({
  modelId = 'gemini-3.8-flash',
  systemInstruction = '',
  contents = [],
  functionDeclarations = [],
  enableGoogleSearch = false,
  thinkingLevel = 'MEDIUM',
  maxOutputTokens = 8192,
  signal = null
} = {}) {
  const cfg = getGeminiConfig();
  if (!cfg.apiKey) {
    throw new GeminiApiError(
      'Nenhuma chave da API do Gemini configurada. Abra as Configurações da IA e cole sua chave gratuita do Google AI Studio.',
      { status: 0, code: 'NO_API_KEY' }
    );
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
  if (enableGoogleSearch && !cfg.freeTierOnly) {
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

  const url = `${API_BASE}/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;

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
      throw new GeminiApiError('Solicitação cancelada.', { status: 0, code: 'ABORTED' });
    }
    throw new GeminiApiError('Sem conexão com a internet para acessar a API do Gemini.', {
      status: 0,
      code: 'NETWORK_ERROR'
    });
  }

  const json = await res.json().catch(() => null);

  if (!res.ok) {
    throw new GeminiApiError(formatFriendlyApiError(res.status, json, modelId), {
      status: res.status,
      code: (json && json.error && json.error.status) || `HTTP_${res.status}`,
      retryAfterSec: parseRetrySeconds(json),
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
      { status: res.status, code: blockReason || 'EMPTY_RESPONSE', raw: json }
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
  recordDailyUsage(modelId, usageMetadata);

  return {
    modelId,
    rawContent, // DEVE ser inserido intacto no array `contents` para preservar `thoughtSignature`
    text: textChunks.join('\n').trim(),
    functionCalls,
    finishReason: candidate.finishReason || '',
    groundingMetadata: candidate.groundingMetadata || null,
    usageMetadata
  };
}

/**
 * Testa a chave de API gratuitamente usando o modelo mais leve (gemini-3.5-flash-lite).
 */
export async function testGeminiConnection(signal = null) {
  const res = await callGeminiGenerateContent({
    modelId: 'gemini-3.5-flash-lite',
    contents: [{ role: 'user', parts: [{ text: 'Responda apenas: OK' }] }],
    thinkingLevel: 'MINIMAL',
    maxOutputTokens: 32,
    signal
  });
  return {
    ok: true,
    modelId: res.modelId,
    reply: res.text || 'OK',
    usage: res.usageMetadata
  };
}

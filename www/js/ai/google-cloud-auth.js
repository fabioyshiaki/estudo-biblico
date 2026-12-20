/**
 * Núcleo de Autenticação OAuth 2.0 (Conta de Serviço JSON) e Controle de Franquias
 * Gratuitas Mensais do Google Cloud.
 *
 * - Permite usar TODAS as APIs do Google Cloud que exigem OAuth 2.0 (Text-to-Speech,
 *   Speech-to-Text, Cloud Translation, Cloud Vision OCR, Natural Language) diretamente
 *   no aplicativo Android/WebView SEM servidor externo e SEM gastar requisições do Gemini.
 * - Assina JWT RS256 localmente via Web Crypto API (`crypto.subtle`) e renova o
 *   `access_token` automaticamente (~55 min em cache de memória).
 * - Gerencia a chave de API pública opcional para Google Maps, Google Books e YouTube Data API.
 * - Controla localmente as franquias mensais gratuitas (trava em 95% para custo R$ 0,00)
 *   com opção de fallback controlado para os créditos Pro (US$ 10/mês) via `proMonthlyBudgetUsd`.
 */

import {
  getGeminiConfig,
  getMonthlyProUsageSnapshot,
  getPacificMonthStamp,
  markInstancePaused,
  recordExternalProUsdSpend
} from './gemini-config.js';

const GCLOUD_CFG_KEY = 'estudo_biblico_gcloud_cfg_v1';
const GCLOUD_USAGE_KEY = 'estudo_biblico_gcloud_usage_v1';

const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token';
const CLOUD_PLATFORM_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';

// Limites oficiais mensais gratuitos do Google Cloud (com trava local em 95%)
export const GCLOUD_SERVICE_LIMITS = Object.freeze({
  stt: {
    id: 'stt',
    label: 'Voz para Texto (Speech-to-Text)',
    unit: 'min',
    officialFree: 60, // 60 minutos/mês grátis
    safeFree: 57, // 95%
    usdPerUnitAfterFree: 0.024, // US$ 0,024/min padrão
    authType: 'oauth2',
    apiId: 'speech.googleapis.com'
  },
  translation: {
    id: 'translation',
    label: 'Tradução Rápida (Cloud Translation)',
    unit: 'car.',
    officialFree: 500_000, // 500 mil caracteres/mês grátis
    safeFree: 475_000, // 95%
    usdPerUnitAfterFree: 20 / 1_000_000, // US$ 20 / 1M caracteres
    authType: 'oauth2',
    apiId: 'translate.googleapis.com'
  },
  vision: {
    id: 'vision',
    label: 'OCR de Alta Precisão (Cloud Vision)',
    unit: 'pág.',
    officialFree: 1_000, // 1.000 páginas/imagens/mês grátis
    safeFree: 950, // 95%
    usdPerUnitAfterFree: 1.5 / 1_000, // US$ 1,50 / 1.000 páginas
    authType: 'oauth2',
    apiId: 'vision.googleapis.com'
  },
  naturalLanguage: {
    id: 'naturalLanguage',
    label: 'Etiquetas e Análise (Natural Language)',
    unit: 'unid.',
    officialFree: 5_000, // 5.000 unidades/mês grátis
    safeFree: 4_750, // 95%
    usdPerUnitAfterFree: 1.0 / 1_000, // US$ 1,00 / 1.000 unidades
    authType: 'oauth2',
    apiId: 'language.googleapis.com'
  },
  maps: {
    id: 'maps',
    label: 'Mapas Bíblicos HD (Google Maps Platform)',
    unit: 'cham.',
    officialFree: 10_000, // 10.000 chamadas/mês grátis por SKU Essentials
    safeFree: 9_500, // 95%
    usdPerUnitAfterFree: 5.0 / 1_000,
    authType: 'apikey',
    apiId: 'maps-backend.googleapis.com'
  },
  books: {
    id: 'books',
    label: 'Capas e Metadados (Google Books API)',
    unit: 'cons.',
    officialFree: 30_000, // equivalente mensal de 1.000/dia grátis (100% gratuito; limite diário é do Google, sem custo)
    safeFree: 28_500,
    usdPerUnitAfterFree: 0,
    authType: 'public',
    apiId: 'books.googleapis.com'
  },
  youtube: {
    id: 'youtube',
    label: 'Vídeos e Aulas (YouTube Data API v3)',
    unit: 'cons.',
    officialFree: 3_000, // equivalente mensal: 10.000 unid./dia, busca = 100 unid. (~100 buscas/dia grátis, 100% gratuito)
    safeFree: 2_850,
    usdPerUnitAfterFree: 0,
    authType: 'apikey',
    apiId: 'youtube.googleapis.com'
  }
});

// Recursos com chave de API própria opcional (pedido do Fabio em 16/12/2026:
// uma chave restrita a uma API não serve para outra — era a causa provável da
// recusa do Maps). Campo vazio = chave geral (publicApiKey) -> Pro -> Free
// (quando permitido), comportamento anterior preservado.
export const GCLOUD_RESOURCE_API_KEYS = Object.freeze([
  { id: 'mapsJs', label: 'Maps JavaScript (mapa interativo)', apiId: 'maps-backend.googleapis.com', quotaService: 'maps' },
  { id: 'places', label: 'Places (lugares próximos)', apiId: 'places-backend.googleapis.com', quotaService: 'maps' },
  { id: 'directions', label: 'Directions (rotas e distância)', apiId: 'directions-backend.googleapis.com', quotaService: 'maps' },
  { id: 'geocoding', label: 'Geocoding (endereço moderno)', apiId: 'geocoding-backend.googleapis.com', quotaService: 'maps' },
  { id: 'mapsStatic', label: 'Maps Static (foto de satélite)', apiId: 'static-maps-backend.googleapis.com', quotaService: 'maps' },
  { id: 'streetView', label: 'Street View (foto/panorama)', apiId: 'street-view-image-backend.googleapis.com', quotaService: 'maps' },
  { id: 'elevation', label: 'Elevation (perfil de relevo)', apiId: 'elevation-backend.googleapis.com', quotaService: 'maps' },
  { id: 'vision', label: 'Cloud Vision (OCR)', apiId: 'vision.googleapis.com', quotaService: 'vision' },
  { id: 'translation', label: 'Cloud Translation (tradução)', apiId: 'translate.googleapis.com', quotaService: 'translation' },
  { id: 'naturalLanguage', label: 'Natural Language (etiquetas)', apiId: 'language.googleapis.com', quotaService: 'naturalLanguage' },
  { id: 'stt', label: 'Speech-to-Text (voz para texto)', apiId: 'speech.googleapis.com', quotaService: 'stt' },
  { id: 'tts', label: 'Text-to-Speech (leitura em voz alta)', apiId: 'texttospeech.googleapis.com', quotaService: null },
  { id: 'youtube', label: 'YouTube Data API v3 (vídeos)', apiId: 'youtube.googleapis.com', quotaService: 'youtube' },
  { id: 'books', label: 'Google Books (capas e metadados)', apiId: 'books.googleapis.com', quotaService: 'books' }
]);

export function googleResourceApiKeyMeta(resourceId) {
  return GCLOUD_RESOURCE_API_KEYS.find((r) => r.id === resourceId) || null;
}

function normalizeResourceApiKeys(saved) {
  const src = saved && typeof saved === 'object' ? saved : {};
  const out = {};
  for (const r of GCLOUD_RESOURCE_API_KEYS) {
    out[r.id] = typeof src[r.id] === 'string' ? src[r.id].trim() : '';
  }
  return out;
}

const DEFAULT_GCLOUD_CFG = Object.freeze({
  serviceAccount: null, // { client_email, private_key, project_id, token_uri }
  publicApiKey: '', // Chave geral (se vazia, usa proApiKey); específica do recurso vence
  resourceApiKeys: Object.freeze(normalizeResourceApiKeys(null)),
  allowProCreditsAfterFreeTier: false, // Padrão conservador: R$ 0,00 (somente franquia grátis)
  enabledServices: {
    stt: true,
    translation: true,
    vision: true,
    naturalLanguage: true,
    maps: true,
    books: true,
    youtube: true
  },
  pausedMonth: '',
  pausedReason: ''
});

// Troca de token em andamento (lote A14b): pedidos simultâneos
// compartilham a mesma promessa em vez de assinar/buscar N vezes.
let tokenInFlight = null;

// Cache em memória do token OAuth 2.0 (nunca persistido em disco)
let cachedToken = {
  accessToken: '',
  expiresAt: 0,
  clientEmail: '',
  projectId: ''
};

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

export function clearGoogleCloudTokenCache() {
  cachedToken = { accessToken: '', expiresAt: 0, clientEmail: '', projectId: '' };
  tokenInFlight = null;
}

/**
 * Valida e normaliza o JSON de uma Conta de Serviço baixado do Google Cloud Console.
 */
export function parseServiceAccountJson(input) {
  let obj = input;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return { ok: false, error: 'Cole ou importe o arquivo JSON da Conta de Serviço.' };
    try {
      obj = JSON.parse(trimmed);
    } catch (err) {
      return { ok: false, error: 'JSON inválido. Verifique se colou o conteúdo completo do arquivo baixado do Google Cloud.' };
    }
  }
  if (!obj || typeof obj !== 'object') {
    return { ok: false, error: 'Formato inválido de Conta de Serviço.' };
  }

  const clientEmail = String(obj.client_email || '').trim();
  const privateKey = String(obj.private_key || '').replace(/\\n/g, '\n').trim();
  const projectId = String(obj.project_id || '').trim();
  const tokenUri = String(obj.token_uri || DEFAULT_TOKEN_URI).trim() || DEFAULT_TOKEN_URI;

  if (!clientEmail || !clientEmail.includes('@')) {
    return { ok: false, error: 'Campo "client_email" ausente ou inválido no JSON.' };
  }
  if (!privateKey || !privateKey.includes('PRIVATE KEY')) {
    return { ok: false, error: 'Campo "private_key" ausente ou inválido no JSON.' };
  }

  return {
    ok: true,
    serviceAccount: {
      client_email: clientEmail,
      private_key: privateKey,
      project_id: projectId,
      token_uri: tokenUri
    }
  };
}

export function getGoogleCloudConfig() {
  const saved = readJson(GCLOUD_CFG_KEY, {});
  const mergedServices = {
    ...DEFAULT_GCLOUD_CFG.enabledServices,
    ...(saved && saved.enabledServices && typeof saved.enabledServices === 'object' ? saved.enabledServices : {})
  };
  const sa = saved && saved.serviceAccount && saved.serviceAccount.client_email && saved.serviceAccount.private_key
    ? {
      client_email: String(saved.serviceAccount.client_email).trim(),
      private_key: String(saved.serviceAccount.private_key).trim(),
      project_id: String(saved.serviceAccount.project_id || '').trim(),
      token_uri: String(saved.serviceAccount.token_uri || DEFAULT_TOKEN_URI).trim()
    }
    : null;

  const curMonth = getPacificMonthStamp();
  const pausedMonth = saved.pausedMonth === curMonth ? curMonth : '';
  const pausedReason = pausedMonth ? String(saved.pausedReason || '') : '';

  return {
    serviceAccount: sa,
    publicApiKey: typeof saved.publicApiKey === 'string' ? saved.publicApiKey.trim() : '',
    resourceApiKeys: normalizeResourceApiKeys(saved.resourceApiKeys),
    allowProCreditsAfterFreeTier: Boolean(saved.allowProCreditsAfterFreeTier),
    enabledServices: mergedServices,
    pausedMonth,
    pausedReason
  };
}

export function updateGoogleCloudConfig(partial = {}) {
  const cur = getGoogleCloudConfig();
  const patch = partial && typeof partial === 'object' ? partial : {};

  let nextSa = cur.serviceAccount;
  if (Object.prototype.hasOwnProperty.call(patch, 'serviceAccount')) {
    nextSa = patch.serviceAccount || null;
    clearGoogleCloudTokenCache();
  }

  const next = {
    serviceAccount: nextSa,
    publicApiKey: Object.prototype.hasOwnProperty.call(patch, 'publicApiKey')
      ? String(patch.publicApiKey || '').trim()
      : cur.publicApiKey,
    resourceApiKeys: normalizeResourceApiKeys({
      ...cur.resourceApiKeys,
      ...(patch.resourceApiKeys && typeof patch.resourceApiKeys === 'object' ? patch.resourceApiKeys : {})
    }),
    allowProCreditsAfterFreeTier: Object.prototype.hasOwnProperty.call(patch, 'allowProCreditsAfterFreeTier')
      ? Boolean(patch.allowProCreditsAfterFreeTier)
      : cur.allowProCreditsAfterFreeTier,
    enabledServices: {
      ...cur.enabledServices,
      ...(patch.enabledServices && typeof patch.enabledServices === 'object' ? patch.enabledServices : {})
    },
    pausedMonth: Object.prototype.hasOwnProperty.call(patch, 'pausedMonth')
      ? String(patch.pausedMonth || '')
      : cur.pausedMonth,
    pausedReason: Object.prototype.hasOwnProperty.call(patch, 'pausedReason')
      ? String(patch.pausedReason || '')
      : cur.pausedReason
  };

  writeJson(GCLOUD_CFG_KEY, next);
  return getGoogleCloudConfig();
}

export function saveGoogleCloudServiceAccount(rawJsonInput) {
  const parsed = parseServiceAccountJson(rawJsonInput);
  if (!parsed.ok) return parsed;
  updateGoogleCloudConfig({
    serviceAccount: parsed.serviceAccount,
    pausedMonth: '',
    pausedReason: ''
  });
  return { ok: true, serviceAccount: parsed.serviceAccount };
}

export function removeGoogleCloudServiceAccount() {
  updateGoogleCloudConfig({ serviceAccount: null });
}

export function hasGoogleCloudServiceAccount() {
  const cfg = getGoogleCloudConfig();
  return Boolean(cfg.serviceAccount && cfg.serviceAccount.client_email && cfg.serviceAccount.private_key);
}

/**
 * Resolve chave de API pública para serviços que aceitam API Key (Google Maps, Books, YouTube).
 * Prioridade: chave dedicada do Google Cloud -> chave Pro (Projeto A) -> chave Free.
 */
export function resolveGoogleResourceApiKey(resourceId, { allowFreeFallback = false } = {}) {
  const gcfg = getGoogleCloudConfig();
  const specific = resourceId ? String(gcfg.resourceApiKeys[resourceId] || '').trim() : '';
  if (specific) {
    return { apiKey: specific, source: 'resource_key', resourceId };
  }
  if (gcfg.publicApiKey) {
    return { apiKey: gcfg.publicApiKey, source: 'gcloud_key', resourceId: resourceId || '' };
  }
  const gemCfg = getGeminiConfig();
  if (gemCfg.proEnabled && gemCfg.proApiKey) {
    return { apiKey: gemCfg.proApiKey, source: 'pro', resourceId: resourceId || '' };
  }
  if (allowFreeFallback && gemCfg.freeEnabled && gemCfg.freeApiKey) {
    return { apiKey: gemCfg.freeApiKey, source: 'free', resourceId: resourceId || '' };
  }
  return { apiKey: '', source: '', resourceId: resourceId || '' };
}

export function hasGoogleResourceApiKey(resourceId) {
  const gcfg = getGoogleCloudConfig();
  return Boolean(resourceId && String(gcfg.resourceApiKeys[resourceId] || '').trim());
}

export function resolveGooglePublicApiKey({ allowFreeFallback = false } = {}) {
  return resolveGoogleResourceApiKey('', { allowFreeFallback });
}

// ============================================================================
// ASSINATURA JWT RS256 E OBTENÇÃO DO ACCESS TOKEN OAUTH 2.0 (WEB CRYPTO API)
// ============================================================================

function base64UrlEncodeBytes(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = (typeof window !== 'undefined' && typeof window.btoa === 'function')
    ? window.btoa(binary)
    : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlEncodeJson(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  return base64UrlEncodeBytes(bytes);
}

function pemPrivateKeyToDerBytes(pem) {
  const body = String(pem || '')
    .replace(/-----BEGIN [A-Z0-9 ]+-----/g, '')
    .replace(/-----END [A-Z0-9 ]+-----/g, '')
    .replace(/\s+/g, '');
  const binary = (typeof window !== 'undefined' && typeof window.atob === 'function')
    ? window.atob(body)
    : Buffer.from(body, 'base64').toString('binary');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function signJwtRs256(serviceAccount, scope = CLOUD_PLATFORM_SCOPE) {
  const cryptoObj = (typeof globalThis !== 'undefined' && globalThis.crypto) || null;
  if (!cryptoObj || !cryptoObj.subtle) {
    throw new Error('Web Crypto API indisponível neste dispositivo para assinar o token OAuth2.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  // token_uri vem do JSON importado: só o endpoint oficial do Google.
  const tokenUri = serviceAccount.token_uri === DEFAULT_TOKEN_URI
    ? serviceAccount.token_uri
    : DEFAULT_TOKEN_URI;

  const header = { alg: 'RS256', typ: 'JWT' };
  const payload = {
    iss: serviceAccount.client_email,
    scope,
    aud: tokenUri,
    // Lote A14b: relógio do aparelho adiantado gerava invalid_grant;
    // iat 60s no passado é a tolerância padrão a clock skew.
    iat: nowSec - 60,
    exp: nowSec - 60 + 3600
  };

  const signingInput = `${base64UrlEncodeJson(header)}.${base64UrlEncodeJson(payload)}`;
  const derBytes = pemPrivateKeyToDerBytes(serviceAccount.private_key);

  const cryptoKey = await cryptoObj.subtle.importKey(
    'pkcs8',
    derBytes.buffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const sigBuf = await cryptoObj.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );

  return `${signingInput}.${base64UrlEncodeBytes(new Uint8Array(sigBuf))}`;
}

/**
 * Obtém um `access_token` OAuth 2.0 válido da Conta de Serviço (com cache de ~55 min).
 */
export async function getGoogleCloudAccessToken({ forceRefresh = false, signal = null } = {}) {
  const cfg = getGoogleCloudConfig();
  const sa = cfg.serviceAccount;
  if (!sa || !sa.client_email || !sa.private_key) {
    throw new Error('Conta de Serviço (JSON) não configurada em Configurações → IA → Google Cloud.');
  }

  const now = Date.now();
  if (
    !forceRefresh &&
    cachedToken.accessToken &&
    cachedToken.clientEmail === sa.client_email &&
    cachedToken.expiresAt > now + 60_000
  ) {
    return {
      accessToken: cachedToken.accessToken,
      projectId: sa.project_id,
      clientEmail: sa.client_email,
      fromCache: true
    };
  }

  if (signal && signal.aborted) {
    const aborted = new Error('Cancelado.');
    aborted.name = 'AbortError';
    throw aborted;
  }
  if (!forceRefresh && tokenInFlight
    && tokenInFlight.clientEmail === sa.client_email) {
    return tokenInFlight.promise;
  }

  const promise = (async () => {
    const assertion = await signJwtRs256(sa, CLOUD_PLATFORM_SCOPE);
    const tokenUri = sa.token_uri === DEFAULT_TOKEN_URI ? sa.token_uri : DEFAULT_TOKEN_URI;

    // Lote A14b: timeout próprio (20s) — fetch de token pendurado
    // não trava toda chamada Google atrás dele.
    const timeoutCtrl = typeof AbortController !== 'undefined'
      ? new AbortController() : null;
    const timer = timeoutCtrl
      ? setTimeout(() => timeoutCtrl.abort(), 20_000) : null;
    let resp;
    try {
      resp = await fetch(tokenUri, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${encodeURIComponent(assertion)}`,
        signal: timeoutCtrl ? timeoutCtrl.signal : signal
      });
    } catch (err) {
      if (timeoutCtrl && timeoutCtrl.signal.aborted
        && !(signal && signal.aborted)) {
        throw new Error('Tempo esgotado ao autenticar a Conta de Serviço no Google Cloud. Confira a conexão e tente de novo.');
      }
      throw err;
    } finally {
      if (timer !== null) clearTimeout(timer);
    }

    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json || !json.access_token) {
      const errDesc = (json && (json.error_description || json.error)) || `HTTP ${resp.status}`;
      throw new Error(`Falha ao autenticar Conta de Serviço no Google Cloud: ${errDesc}`);
    }

    const expiresInSec = Math.max(300, Number(json.expires_in) || 3600);
    cachedToken = {
      accessToken: String(json.access_token),
      expiresAt: Date.now() + Math.max(120, expiresInSec - 180) * 1000,
      clientEmail: sa.client_email,
      projectId: sa.project_id
    };

    return {
      accessToken: cachedToken.accessToken,
      projectId: sa.project_id,
      clientEmail: sa.client_email,
      expiresIn: expiresInSec,
      fromCache: false
    };
  })();

  tokenInFlight = { clientEmail: sa.client_email, promise };
  try {
    return await promise;
  } finally {
    if (tokenInFlight && tokenInFlight.promise === promise) {
      tokenInFlight = null;
    }
  }
}

export async function testGoogleCloudServiceAccount() {
  try {
    const res = await getGoogleCloudAccessToken({ forceRefresh: true });
    return {
      ok: true,
      projectId: res.projectId,
      clientEmail: res.clientEmail,
      message: `Conta de Serviço autenticada com sucesso! Projeto: ${res.projectId || '(não informado)'} • ${res.clientEmail}`
    };
  } catch (err) {
    return {
      ok: false,
      message: (err && err.message) || 'Falha ao validar Conta de Serviço.'
    };
  }
}

// ============================================================================
// CONTROLE MENSAL DE FRANQUIAS GRATUITAS (95%) + TRAVA PRO
// ============================================================================

function createEmptyUsage(month) {
  return {
    month,
    estimatedUsd: 0,
    services: {
      stt: 0, // minutos (float)
      translation: 0, // caracteres
      vision: 0, // páginas/imagens
      naturalLanguage: 0, // unidades
      maps: 0, // chamadas
      books: 0, // consultas
      youtube: 0 // consultas
    }
  };
}

export function getGoogleCloudMonthlyUsage() {
  const curMonth = getPacificMonthStamp();
  const saved = readJson(GCLOUD_USAGE_KEY, null);
  if (!saved || saved.month !== curMonth) {
    return createEmptyUsage(curMonth);
  }
  const s = saved.services && typeof saved.services === 'object' ? saved.services : {};
  return {
    month: curMonth,
    estimatedUsd: Math.max(0, Number(saved.estimatedUsd) || 0),
    services: {
      stt: Math.max(0, Number(s.stt) || 0),
      translation: Math.max(0, Number(s.translation) || 0),
      vision: Math.max(0, Number(s.vision) || 0),
      naturalLanguage: Math.max(0, Number(s.naturalLanguage) || 0),
      maps: Math.max(0, Number(s.maps) || 0),
      books: Math.max(0, Number(s.books) || 0),
      youtube: Math.max(0, Number(s.youtube) || 0)
    }
  };
}

export function checkGoogleCloudServiceQuota(serviceId, requestedUnits = 1) {
  const meta = GCLOUD_SERVICE_LIMITS[serviceId];
  if (!meta) {
    return { allowed: false, code: 'UNKNOWN_SERVICE', reason: 'Serviço Google Cloud desconhecido.' };
  }

  const cfg = getGoogleCloudConfig();
  const usage = getGoogleCloudMonthlyUsage();
  const used = usage.services[serviceId] || 0;
  const units = Math.max(0, Number(requestedUnits) || 0);
  const freeRemaining = Math.max(0, meta.safeFree - used);
  const billableUnits = Math.max(0, units - freeRemaining);
  const estimatedCostUsd = billableUnits > 0
    ? Number((billableUnits * meta.usdPerUnitAfterFree).toFixed(6))
    : 0;

  if (cfg.enabledServices[serviceId] === false) {
    return {
      allowed: false,
      code: 'SERVICE_DISABLED',
      reason: `${meta.label} está desativado em Configurações → IA → Google Cloud.`,
      used,
      safeFree: meta.safeFree,
      estimatedCostUsd
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      allowed: false,
      code: 'OFFLINE',
      reason: 'Sem conexão com a internet.',
      used,
      safeFree: meta.safeFree,
      estimatedCostUsd
    };
  }

  if (meta.authType === 'oauth2' && !hasGoogleCloudServiceAccount() && !hasGoogleResourceApiKey(serviceId)) {
    return {
      allowed: false,
      code: 'NO_SERVICE_ACCOUNT',
      reason: `Importe a Conta de Serviço (JSON) em Configurações → IA → Google Cloud para usar ${meta.label}.`,
      used,
      safeFree: meta.safeFree,
      estimatedCostUsd
    };
  }

  const mapsResourceIds = ['mapsJs', 'places', 'directions', 'geocoding', 'mapsStatic', 'streetView', 'elevation'];
  const hasApiKey = serviceId === 'maps'
    ? mapsResourceIds.some((id) => resolveGoogleResourceApiKey(id).apiKey)
    : Boolean(resolveGoogleResourceApiKey(serviceId, { allowFreeFallback: serviceId === 'youtube' }).apiKey);
  if (meta.authType === 'apikey' && !hasApiKey) {
    return {
      allowed: false,
      code: 'NO_API_KEY',
      reason: `Configure a chave de API de ${meta.label} (ou a chave geral) em Configurações → Google Cloud para usar este recurso.`,
      used,
      safeFree: meta.safeFree,
      estimatedCostUsd
    };
  }

  if (billableUnits === 0 || meta.usdPerUnitAfterFree === 0) {
    return {
      allowed: true,
      code: 'OK_FREE_TIER',
      reason: '',
      usesOnlyFreeTier: true,
      used,
      safeFree: meta.safeFree,
      estimatedCostUsd: 0
    };
  }

  // Excedeu a franquia grátis (95%) -> só continua se o usuário permitiu créditos Pro
  if (!cfg.allowProCreditsAfterFreeTier) {
    return {
      allowed: false,
      code: 'FREE_TIER_REACHED',
      reason: `Franquia gratuita mensal de ${meta.label} atingida (${Math.round(used)} / ${meta.safeFree} ${meta.unit}). Bloqueado para manter custo R$ 0,00.`,
      used,
      safeFree: meta.safeFree,
      estimatedCostUsd
    };
  }

  const gemCfg = getGeminiConfig();
  const monthlyPro = getMonthlyProUsageSnapshot();
  if (monthlyPro.estimatedUsd + estimatedCostUsd > gemCfg.proMonthlyBudgetUsd) {
    // Lote A14b: só estaciona o Pro no mês quando o saldo restante
    // é realmente <= 0; uma estimativa isolada grande apenas recusa
    // ESTA chamada, sem pausar o mês inteiro.
    if (monthlyPro.estimatedUsd >= gemCfg.proMonthlyBudgetUsd) {
      markInstancePaused('pro', {
        untilMonth: true,
        reason: `Teto mensal de segurança atingido (US$ ${monthlyPro.estimatedUsd.toFixed(2)} / US$ ${gemCfg.proMonthlyBudgetUsd.toFixed(2)}).`
      });
    }
    return {
      allowed: false,
      code: 'PRO_BUDGET_WOULD_EXCEED',
      reason: `Teto mensal dos créditos Pro atingido (US$ ${monthlyPro.estimatedUsd.toFixed(2)} / US$ ${gemCfg.proMonthlyBudgetUsd.toFixed(2)}).`,
      used,
      safeFree: meta.safeFree,
      estimatedCostUsd
    };
  }

  return {
    allowed: true,
    code: 'OK_PRO_CREDITS',
    reason: '',
    usesOnlyFreeTier: false,
    used,
    safeFree: meta.safeFree,
    estimatedCostUsd
  };
}

export function recordGoogleCloudServiceUsage(serviceId, consumedUnits = 1) {
  const meta = GCLOUD_SERVICE_LIMITS[serviceId];
  if (!meta) return null;

  const usage = getGoogleCloudMonthlyUsage();
  const prev = usage.services[serviceId] || 0;
  const units = Math.max(0, Number(consumedUnits) || 0);
  const freeRemaining = Math.max(0, meta.safeFree - prev);
  const billableUnits = Math.max(0, units - freeRemaining);
  const costUsd = billableUnits > 0
    ? Number((billableUnits * meta.usdPerUnitAfterFree).toFixed(6))
    : 0;

  usage.services[serviceId] = Number((prev + units).toFixed(4));
  usage.estimatedUsd = Number((usage.estimatedUsd + costUsd).toFixed(6));
  writeJson(GCLOUD_USAGE_KEY, usage);

  if (costUsd > 0) {
    recordExternalProUsdSpend(costUsd, { requests: 1 });
  }

  return { usage, costUsd, usesOnlyFreeTier: costUsd === 0 };
}

export function getGoogleCloudStatusSummary() {
  const cfg = getGoogleCloudConfig();
  const usage = getGoogleCloudMonthlyUsage();
  const pubKey = resolveGooglePublicApiKey({ allowFreeFallback: false });

  const items = Object.values(GCLOUD_SERVICE_LIMITS).map((meta) => {
    const used = usage.services[meta.id] || 0;
    const pct = meta.safeFree > 0 ? Math.min(100, Math.round((used / meta.safeFree) * 100)) : 0;
    const enabled = cfg.enabledServices[meta.id] !== false;
    const ready = enabled && (
      meta.authType === 'public'
        ? true
        : (meta.authType === 'oauth2'
          ? (hasGoogleCloudServiceAccount() || hasGoogleResourceApiKey(meta.id))
          : (meta.id === 'maps'
            ? ['mapsJs', 'places', 'directions', 'geocoding', 'mapsStatic', 'streetView', 'elevation']
              .some((id) => resolveGoogleResourceApiKey(id).apiKey)
            : Boolean(resolveGoogleResourceApiKey(meta.id, { allowFreeFallback: meta.id === 'youtube' }).apiKey)))
    );
    return {
      ...meta,
      used,
      pct,
      enabled,
      ready
    };
  });

  return {
    month: usage.month,
    hasServiceAccount: hasGoogleCloudServiceAccount(),
    serviceAccountEmail: cfg.serviceAccount ? cfg.serviceAccount.client_email : '',
    serviceAccountProjectId: cfg.serviceAccount ? cfg.serviceAccount.project_id : '',
    hasPublicApiKey: Boolean(pubKey.apiKey),
    publicApiKeySource: pubKey.source,
    resourceApiKeysPresent: Object.fromEntries(
      GCLOUD_RESOURCE_API_KEYS.map((r) => [r.id, hasGoogleResourceApiKey(r.id)])
    ),
    allowProCreditsAfterFreeTier: cfg.allowProCreditsAfterFreeTier,
    estimatedUsd: usage.estimatedUsd,
    items
  };
}

// FIM google-cloud-auth.js

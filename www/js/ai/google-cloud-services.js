/**
 * Serviços Unificados do Google Cloud e APIs Gratuitas Google:
 * 1. Speech-to-Text (60 min/mês grátis + fallback SpeechRecognition Android ilimitado)
 * 2. Cloud Translation (500.000 caracteres/mês grátis — sem gastar Gemini)
 * 3. Cloud Vision OCR (1.000 páginas/imagens/mês grátis — lê PT, Grego, Hebraico, Latim e manuscrito)
 * 4. Cloud Natural Language (5.000 unidades/mês grátis — extração de entidades e etiquetas)
 * 5. Google Maps Platform (10.000 chamadas/mês grátis por SKU — Elevação, Rotas, Satélite e Street View)
 * 6. Google Books API (100% gratuita — capas HD e metadados da Biblioteca)
 * 7. YouTube Data API v3 (100% gratuita — busca de aulas e documentários bíblicos)
 *
 * Chave por recurso: cada consumo resolve a chave do seu recurso
 * (específica > geral > Pro > Free onde já permitido). Nos serviços OAuth2
 * (STT/Translation/Vision/Natural Language), só a chave específica do
 * recurso substitui o OAuth da Conta de Serviço; sem específica, OAuth
 * intacto. Franquias/travas inalteradas; valor da chave nunca em mensagem.
 */

import {
  checkGoogleCloudServiceQuota,
  clearGoogleCloudTokenCache,
  getGoogleCloudAccessToken,
  googleResourceApiKeyMeta,
  hasGoogleResourceApiKey,
  recordGoogleCloudServiceUsage,
  resolveGoogleResourceApiKey
} from './google-cloud-auth.js';
import { fetchGoogleMapsRestJson } from './google-maps-rest.js';

function arrayBufferToBase64(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x2000; // pedaço pequeno: spread grande estoura a pilha da WebView
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return (typeof window !== 'undefined' && typeof window.btoa === 'function')
    ? window.btoa(binary)
    : Buffer.from(bytes).toString('base64');
}

// Chave específica do recurso (se cadastrada): só ela troca a autenticação
// OAuth2 dos serviços abaixo; chave geral/Pro/Free NÃO substitui o OAuth.
function specificResourceApiKey(resourceId) {
  if (!resourceId || !hasGoogleResourceApiKey(resourceId)) return '';
  return resolveGoogleResourceApiKey(resourceId).apiKey;
}

// O valor da chave nunca aparece em mensagem/log: apaga qualquer ocorrência
// (inclusive codificada para URL) de um texto vindo do Google ou de exceção.
function redactApiKey(text, apiKey) {
  let out = String(text || '');
  if (apiKey) {
    out = out.split(apiKey).join('•••');
    const encoded = encodeURIComponent(apiKey);
    if (encoded !== apiKey) out = out.split(encoded).join('•••');
  }
  return out;
}

const RESOURCE_SHORT_NAMES = Object.freeze({
  stt: 'Speech-to-Text',
  translation: 'Cloud Translation',
  vision: 'Cloud Vision',
  naturalLanguage: 'Natural Language',
  elevation: 'Elevation API',
  books: 'Google Books',
  youtube: 'YouTube API'
});

const RESOURCE_API_NAMES = Object.freeze({
  stt: 'Cloud Speech-to-Text API',
  translation: 'Cloud Translation API',
  vision: 'Cloud Vision API',
  naturalLanguage: 'Cloud Natural Language API',
  elevation: 'Elevation API',
  books: 'Books API',
  youtube: 'YouTube Data API v3'
});

// Mensagem de erro nomeando o recurso. Recusa de chave/permissão orienta
// conferir a chave específica do recurso e a API ativada no projeto dela
// (authMode 'specific'/'apikey'); no OAuth, orienta API ativada/Conta de
// Serviço. Nunca inclui o valor da chave.
function resourceErrorReason(resourceId, { status = 0, apiMsg = '', authMode = 'oauth', apiKey = '' } = {}) {
  const shortName = RESOURCE_SHORT_NAMES[resourceId] || resourceId;
  const apiName = RESOURCE_API_NAMES[resourceId] || shortName;
  const detail = redactApiKey(String(apiMsg || '').trim(), apiKey);
  const isRefusal = status === 401
    || /api[ _-]?key|key not valid|not enabled|has not been used|disabled|permission|denied|not authorized|unauthorized|forbidden|accessNotConfigured|SERVICE_DISABLED/i.test(detail);
  if (isRefusal && authMode !== 'oauth') {
    const meta = googleResourceApiKeyMeta(resourceId);
    const label = (meta && meta.label) || shortName;
    return `${shortName} recusou a chamada${status ? ` (${status})` : ''}: confira a chave específica de ${label} em Configurações → IA → Google Cloud (valor e restrições de API/aplicativo) e se a "${apiName}" está ativada no projeto dessa chave.${detail ? ` Detalhe do Google: ${detail}` : ''}`;
  }
  if (/not enabled|has not been used|disabled/i.test(detail)) {
    return `Ative a "${apiName}" no seu Google Cloud Console.`;
  }
  if (isRefusal) {
    return `${shortName} recusou a chamada${status ? ` (${status})` : ''}: confira as permissões da Conta de Serviço e se a "${apiName}" está ativada no projeto dela.${detail ? ` Detalhe do Google: ${detail}` : ''}`;
  }
  return `${shortName} indisponível${status ? ` (${status})` : ''}${detail ? `: ${detail}` : ''}`;
}

// POST autenticado: com chave específica do recurso, usa a chave
// (x-goog-api-key; Translation v2 pede ?key= na URL); sem específica,
// OAuth2 da Conta de Serviço, como antes.
// Lote A14b: fetch com timeout próprio combinado ao signal de quem
// chamou — chamada Google pendurada não trava a tela para sempre.
async function fetchWithTimeout(url, options = {}, timeoutMs = 60_000) {
  const callerSignal = options.signal || null;
  if (typeof AbortController === 'undefined') return fetch(url, options);
  const ctrl = new AbortController();
  const onCallerAbort = () => ctrl.abort();
  if (callerSignal) {
    if (callerSignal.aborted) ctrl.abort();
    else callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } catch (err) {
    if (ctrl.signal.aborted && !(callerSignal && callerSignal.aborted)) {
      throw new Error('Tempo esgotado ao falar com o Google Cloud. Confira a conexão e tente de novo.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
  }
}

async function fetchGoogleCloudPost(url, payload, { signal = null, resourceId = '' } = {}) {
  const specificKey = specificResourceApiKey(resourceId);
  let requestUrl = url;
  if (specificKey && resourceId === 'translation') {
    requestUrl = `${url}?key=${encodeURIComponent(specificKey)}`;
  }

  async function attempt(forceRefreshToken) {
    const headers = { 'Content-Type': 'application/json' };
    if (specificKey) {
      if (resourceId !== 'translation') headers['x-goog-api-key'] = specificKey;
    } else {
      const tokenInfo = await getGoogleCloudAccessToken({
        signal, forceRefresh: forceRefreshToken
      });
      headers.Authorization = `Bearer ${tokenInfo.accessToken}`;
      if (tokenInfo.projectId) {
        headers['x-goog-user-project'] = tokenInfo.projectId;
      }
    }
    const resp = await fetchWithTimeout(requestUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal
    });
    const json = await resp.json().catch(() => null);
    return { resp, json };
  }

  let { resp, json } = await attempt(false);
  // Lote A14b: 401 com OAuth costuma ser token velho em cache —
  // limpar, buscar token novo e tentar 1 vez, em vez de falhar.
  if (resp.status === 401 && !specificKey) {
    clearGoogleCloudTokenCache();
    ({ resp, json } = await attempt(true));
  }
  return { resp, json, usedSpecificKey: Boolean(specificKey), specificKey };
}

// ============================================================================
// 1. GOOGLE CLOUD SPEECH-TO-TEXT (60 MIN/MÊS GRÁTIS + FALLBACK ANDROID)
// ============================================================================

function guessSttEncodingFromMime(mimeType = '') {
  const m = String(mimeType || '').toLowerCase();
  if (m.includes('ogg')) return { encoding: 'OGG_OPUS', sampleRateHertz: 48000 };
  if (m.includes('webm')) return { encoding: 'WEBM_OPUS', sampleRateHertz: 48000 };
  if (m.includes('flac')) return { encoding: 'FLAC' };
  if (m.includes('wav') || m.includes('linear16')) return { encoding: 'LINEAR16' };
  return { encoding: 'MP3' };
}

export async function transcribeAudioBlobWithCloudStt(blob, {
  languageCode = 'pt-BR',
  durationSec = 15,
  signal = null
} = {}) {
  const estMinutes = Math.max(0.25, Math.ceil((Number(durationSec) || 15) / 15) * 0.25);
  const quota = checkGoogleCloudServiceQuota('stt', estMinutes);
  if (!quota.allowed) {
    return { ok: false, code: quota.code, reason: quota.reason };
  }

  try {
    const ab = await blob.arrayBuffer();
    const audioBase64 = arrayBufferToBase64(ab);
    const enc = guessSttEncodingFromMime(blob.type || '');

    const config = {
      encoding: enc.encoding,
      languageCode,
      enableAutomaticPunctuation: true,
      model: 'latest_long'
    };
    if (enc.sampleRateHertz) config.sampleRateHertz = enc.sampleRateHertz;

    const { resp, json, usedSpecificKey, specificKey } = await fetchGoogleCloudPost(
      'https://speech.googleapis.com/v1/speech:recognize',
      {
        config,
        audio: { content: audioBase64 }
      },
      { signal, resourceId: 'stt' }
    );

    if (!resp.ok) {
      const apiMsg = (json && json.error && json.error.message) || `HTTP ${resp.status}`;
      return {
        ok: false,
        code: `HTTP_${resp.status}`,
        reason: resourceErrorReason('stt', {
          status: resp.status,
          apiMsg,
          authMode: usedSpecificKey ? 'specific' : 'oauth',
          apiKey: specificKey
        })
      };
    }

    const results = Array.isArray(json && json.results) ? json.results : [];
    const transcript = results
      .map((r) => (r && Array.isArray(r.alternatives) && r.alternatives[0] && r.alternatives[0].transcript) || '')
      .filter(Boolean)
      .join(' ')
      .trim();

    recordGoogleCloudServiceUsage('stt', estMinutes);

    if (!transcript) {
      return { ok: false, code: 'EMPTY', reason: 'Nenhuma fala reconhecida no áudio.' };
    }

    return {
      ok: true,
      text: transcript,
      minutesBilled: estMinutes,
      source: 'cloud_stt'
    };
  } catch (err) {
    return {
      ok: false,
      code: 'ERROR',
      reason: redactApiKey((err && err.message) || 'Falha ao transcrever áudio.', specificResourceApiKey('stt'))
    };
  }
}

// ============================================================================
// 2. GOOGLE CLOUD TRANSLATION (500.000 CARACTERES/MÊS GRÁTIS — SEM GEMINI)
// ============================================================================

export async function translateTextsWithCloudTranslation(texts, {
  targetLang = 'pt',
  sourceLang = '',
  signal = null
} = {}) {
  const list = Array.isArray(texts) ? texts.map((t) => String(t || '')) : [String(texts || '')];
  const totalChars = list.reduce((sum, s) => sum + s.length, 0);
  if (totalChars === 0) return { ok: true, translations: list, chars: 0 };

  const quota = checkGoogleCloudServiceQuota('translation', totalChars);
  if (!quota.allowed) {
    return { ok: false, code: quota.code, reason: quota.reason };
  }

  try {
    const body = {
      q: list,
      target: targetLang,
      format: 'text'
    };
    if (sourceLang && sourceLang !== 'auto' && sourceLang !== 'other' && sourceLang !== 'pt-old') {
      body.source = sourceLang;
    }

    const { resp, json, usedSpecificKey, specificKey } = await fetchGoogleCloudPost(
      'https://translation.googleapis.com/language/translate/v2',
      body,
      { signal, resourceId: 'translation' }
    );

    if (!resp.ok) {
      const apiMsg = (json && json.error && json.error.message) || `HTTP ${resp.status}`;
      return {
        ok: false,
        code: `HTTP_${resp.status}`,
        reason: resourceErrorReason('translation', {
          status: resp.status,
          apiMsg,
          authMode: usedSpecificKey ? 'specific' : 'oauth',
          apiKey: specificKey
        })
      };
    }

    const arr = json && json.data && Array.isArray(json.data.translations)
      ? json.data.translations
      : [];
    if (arr.length !== list.length) {
      return { ok: false, code: 'MISMATCH', reason: 'Quantidade inesperada de traduções retornadas.' };
    }

    recordGoogleCloudServiceUsage('translation', totalChars);
    return {
      ok: true,
      translations: arr.map((item) => String((item && item.translatedText) || '')),
      chars: totalChars,
      source: 'cloud_translation'
    };
  } catch (err) {
    return {
      ok: false,
      code: 'ERROR',
      reason: redactApiKey((err && err.message) || 'Falha ao chamar Cloud Translation.', specificResourceApiKey('translation'))
    };
  }
}

// ============================================================================
// 3. GOOGLE CLOUD VISION OCR (1.000 PÁGINAS/IMAGENS/MÊS GRÁTIS)
// ============================================================================

export async function ocrImageWithCloudVision(imageBase64OrDataUrl, {
  languageHints = ['pt', 'en', 'el', 'he', 'la'],
  signal = null
} = {}) {
  const quota = checkGoogleCloudServiceQuota('vision', 1);
  if (!quota.allowed) {
    return { ok: false, code: quota.code, reason: quota.reason };
  }

  const cleanBase64 = String(imageBase64OrDataUrl || '').replace(/^data:[^;]+;base64,/i, '').trim();
  if (!cleanBase64) {
    return { ok: false, code: 'EMPTY_IMAGE', reason: 'Imagem vazia para OCR.' };
  }

  try {
    const { resp, json, usedSpecificKey, specificKey } = await fetchGoogleCloudPost(
      'https://vision.googleapis.com/v1/images:annotate',
      {
        requests: [
          {
            image: { content: cleanBase64 },
            features: [{ type: 'DOCUMENT_TEXT_DETECTION' }],
            imageContext: { languageHints }
          }
        ]
      },
      { signal, resourceId: 'vision' }
    );

    if (!resp.ok) {
      const apiMsg = (json && json.error && json.error.message) || `HTTP ${resp.status}`;
      return {
        ok: false,
        code: `HTTP_${resp.status}`,
        reason: resourceErrorReason('vision', {
          status: resp.status,
          apiMsg,
          authMode: usedSpecificKey ? 'specific' : 'oauth',
          apiKey: specificKey
        })
      };
    }

    const first = json && Array.isArray(json.responses) ? json.responses[0] : null;
    if (first && first.error && first.error.message) {
      return {
        ok: false,
        code: 'VISION_ERROR',
        reason: resourceErrorReason('vision', {
          apiMsg: first.error.message,
          authMode: usedSpecificKey ? 'specific' : 'oauth',
          apiKey: specificKey
        })
      };
    }

    const text = String(
      (first && first.fullTextAnnotation && first.fullTextAnnotation.text) ||
      (first && Array.isArray(first.textAnnotations) && first.textAnnotations[0] && first.textAnnotations[0].description) ||
      ''
    ).trim();

    recordGoogleCloudServiceUsage('vision', 1);

    if (!text) {
      return { ok: false, code: 'NO_TEXT', reason: 'Nenhum texto identificado na imagem.' };
    }

    return {
      ok: true,
      text,
      source: 'cloud_vision'
    };
  } catch (err) {
    return {
      ok: false,
      code: 'ERROR',
      reason: redactApiKey((err && err.message) || 'Falha no OCR do Google Cloud Vision.', specificResourceApiKey('vision'))
    };
  }
}

// ============================================================================
// 4. GOOGLE CLOUD NATURAL LANGUAGE (5.000 UNIDADES/MÊS GRÁTIS — ETIQUETAS)
// ============================================================================

export async function analyzeEntitiesWithCloudNl(text, {
  language = 'pt',
  maxTags = 8,
  signal = null
} = {}) {
  const clean = String(text || '').trim();
  if (clean.length < 15) {
    return { ok: false, code: 'TOO_SHORT', reason: 'Escreva um pouco mais de texto para sugerir etiquetas.' };
  }

  // Lote A14b: unidades contadas sobre o texto realmente enviado
  // (antes contava o texto inteiro e enviava só 6.000 caracteres).
  const sentText = clean.slice(0, 6000);
  const units = Math.max(1, Math.ceil(sentText.length / 1000));
  const quota = checkGoogleCloudServiceQuota('naturalLanguage', units);
  if (!quota.allowed) {
    return { ok: false, code: quota.code, reason: quota.reason };
  }

  try {
    const { resp, json, usedSpecificKey, specificKey } = await fetchGoogleCloudPost(
      'https://language.googleapis.com/v1/documents:analyzeEntities',
      {
        document: {
          type: 'PLAIN_TEXT',
          language,
          content: sentText
        },
        encodingType: 'UTF8'
      },
      { signal, resourceId: 'naturalLanguage' }
    );

    if (!resp.ok) {
      const apiMsg = (json && json.error && json.error.message) || `HTTP ${resp.status}`;
      return {
        ok: false,
        code: `HTTP_${resp.status}`,
        reason: resourceErrorReason('naturalLanguage', {
          status: resp.status,
          apiMsg,
          authMode: usedSpecificKey ? 'specific' : 'oauth',
          apiKey: specificKey
        })
      };
    }

    const entities = Array.isArray(json && json.entities) ? json.entities : [];
    const seen = new Set();
    const tags = [];

    for (const ent of entities) {
      const name = String((ent && ent.name) || '').trim();
      if (!name || name.length < 2 || name.length > 36) continue;
      if (/^\d+$/.test(name)) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      tags.push({
        name,
        type: String(ent.type || 'OTHER'),
        salience: Number(ent.salience) || 0
      });
      if (tags.length >= maxTags) break;
    }

    recordGoogleCloudServiceUsage('naturalLanguage', units);

    return {
      ok: true,
      tags,
      source: 'cloud_nl'
    };
  } catch (err) {
    return {
      ok: false,
      code: 'ERROR',
      reason: redactApiKey((err && err.message) || 'Falha ao analisar texto.', specificResourceApiKey('naturalLanguage'))
    };
  }
}

// ============================================================================
// 5. GOOGLE MAPS PLATFORM (10.000 CHAMADAS/MÊS GRÁTIS POR SKU)
// ============================================================================

// Imagens da ficha do local (Static Maps / Street View) consomem a franquia
// 'maps' como qualquer outra chamada: checa ANTES de gerar a URL (trava de
// 95% da franquia grátis, custo zero com créditos Pro desligados; a checagem
// também barra serviço desativado, offline e falta de chave) e registra o
// uso ao gerar. A chave é a do recurso ('mapsStatic' / 'streetView'):
// específica > geral > Pro, sem fallback Free (como antes). Bloqueado/sem
// chave/offline retorna '' — quem chama (map-place-card.js) simplesmente não
// mostra a imagem e mantém os links externos do Google Maps, que não
// consomem franquia; recusa da imagem em si não tem canal de erro aqui (o
// <img> some), então a orientação de conferir chave/API ativada vale para
// Elevation/Books/YouTube, que retornam motivo.
function authorizeGoogleMapsImageUrl(lat, lon, resourceId) {
  const la = Number(lat);
  const lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
  const quota = checkGoogleCloudServiceQuota('maps', 1);
  if (!quota.allowed) return null;
  const { apiKey } = resolveGoogleResourceApiKey(resourceId, { allowFreeFallback: false });
  if (!apiKey) return null;
  recordGoogleCloudServiceUsage('maps', 1);
  return { la, lo, apiKey };
}

export function buildGoogleMapsStaticSatelliteUrl(lat, lon, { zoom = 14, width = 600, height = 280, maptype = 'hybrid' } = {}) {
  const auth = authorizeGoogleMapsImageUrl(lat, lon, 'mapsStatic');
  if (!auth) return '';
  const { la, lo, apiKey } = auth;
  return `https://maps.googleapis.com/maps/api/staticmap?center=${la},${lo}&zoom=${zoom}&size=${width}x${height}&scale=2&maptype=${maptype}&markers=color:red%7C${la},${lo}&key=${encodeURIComponent(apiKey)}`;
}

export function buildGoogleMapsStreetViewImageUrl(lat, lon, { width = 600, height = 280, fov = 90 } = {}) {
  const auth = authorizeGoogleMapsImageUrl(lat, lon, 'streetView');
  if (!auth) return '';
  const { la, lo, apiKey } = auth;
  return `https://maps.googleapis.com/maps/api/streetview?size=${width}x${height}&location=${la},${lo}&fov=${fov}&source=outdoor&key=${encodeURIComponent(apiKey)}`;
}

export function buildGoogleMapsExternalLinks(lat, lon, label = '') {
  const la = Number(lat);
  const lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
  const q = encodeURIComponent(label ? `${label} (${la},${lo})` : `${la},${lo}`);
  return {
    satelliteUrl: `https://www.google.com/maps/@?api=1&map_action=map&center=${la},${lo}&zoom=15&basemap=satellite`,
    streetViewUrl: `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${la},${lo}`,
    searchUrl: `https://www.google.com/maps/search/?api=1&query=${q}`
  };
}

/**
 * Busca perfil de elevação real (em metros) para uma sequência de pontos [lat, lon]
 * usando a Google Maps Elevation API (10.000 chamadas grátis/mês).
 */
export async function fetchGoogleMapsElevationProfile(points, { samples = 24, signal = null } = {}) {
  const valid = (Array.isArray(points) ? points : [])
    .filter((p) => Array.isArray(p) && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])));
  if (valid.length < 2) {
    return { ok: false, code: 'NEED_POINTS', reason: 'São necessários pelo menos 2 pontos com coordenadas.' };
  }

  const quota = checkGoogleCloudServiceQuota('maps', 1);
  if (!quota.allowed) {
    return { ok: false, code: quota.code, reason: quota.reason };
  }

  // Chave do recurso 'elevation': específica > geral > Pro, sem Free.
  const { apiKey } = resolveGoogleResourceApiKey('elevation', { allowFreeFallback: false });
  // Limita a 20 vértices na URL para manter requisição curta
  const step = Math.max(1, Math.ceil(valid.length / 20));
  const sampledVerts = valid.filter((_, idx) => idx % step === 0 || idx === valid.length - 1);
  const pathParam = sampledVerts.map((p) => `${Number(p[0]).toFixed(5)},${Number(p[1]).toFixed(5)}`).join('|');
  const url = `https://maps.googleapis.com/maps/api/elevation/json?path=${encodeURIComponent(pathParam)}&samples=${Math.max(8, Math.min(48, samples))}&key=${encodeURIComponent(apiKey)}`;

  if (!apiKey) {
    return {
      ok: false,
      code: 'NO_API_KEY',
      reason: 'Configure a chave específica de Elevation (perfil de relevo) ou a chave geral em Configurações → Google Cloud para consultar o relevo.'
    };
  }

  try {
    // Elevation REST não tem CORS para a WebView: caminho nativo sem CORS
    // (MapReader/CapacitorHttp), com a chave específica do recurso.
    const { json, httpStatus } = await fetchGoogleMapsRestJson(url, { signal });
    if (!json || json.status !== 'OK') {
      const msg = (json && (json.error_message || json.status)) || `HTTP ${httpStatus}`;
      return {
        ok: false,
        code: 'MAPS_ELEVATION_ERROR',
        reason: resourceErrorReason('elevation', {
          status: httpStatus >= 400 ? httpStatus : 0,
          apiMsg: msg,
          authMode: 'apikey',
          apiKey
        })
      };
    }

    const elevations = (json.results || []).map((r) => ({
      elevationM: Math.round(Number(r.elevation) || 0),
      lat: r.location && r.location.lat,
      lon: r.location && r.location.lng
    }));

    let minM = Infinity;
    let maxM = -Infinity;
    let climbM = 0;
    let descentM = 0;
    for (let i = 0; i < elevations.length; i++) {
      const e = elevations[i].elevationM;
      if (e < minM) minM = e;
      if (e > maxM) maxM = e;
      if (i > 0) {
        const diff = e - elevations[i - 1].elevationM;
        if (diff > 0) climbM += diff;
        else descentM += Math.abs(diff);
      }
    }

    recordGoogleCloudServiceUsage('maps', 1);

    return {
      ok: true,
      points: elevations,
      minM: Number.isFinite(minM) ? minM : 0,
      maxM: Number.isFinite(maxM) ? maxM : 0,
      climbM: Math.round(climbM),
      descentM: Math.round(descentM)
    };
  } catch (err) {
    // Transporte (rede/tempo esgotado) não é recusa de chave: a recusa volta
    // no JSON acima e é nomeada por resourceErrorReason.
    const timedOut = err && err.code === 'TIMEOUT';
    return {
      ok: false,
      code: timedOut ? 'TIMEOUT' : 'NETWORK_ERROR',
      reason: timedOut
        ? 'O Google Maps demorou demais para responder o relevo. Verifique a conexão e tente de novo — isso não é recusa da chave de Elevation.'
        : 'Falha de rede ao consultar o relevo no Google Maps. Verifique a conexão e tente de novo — isso não é recusa da chave de Elevation.'
    };
  }
}

// ============================================================================
// 6. GOOGLE BOOKS API (100% GRATUITA — CAPAS HD E METADADOS PARA BIBLIOTECA)
// ============================================================================

export async function searchGoogleBooksCatalog({ title = '', author = '', maxResults = 6, signal = null } = {}) {
  const qParts = [];
  if (String(title || '').trim()) qParts.push(`intitle:${String(title).trim()}`);
  if (String(author || '').trim()) qParts.push(`inauthor:${String(author).trim()}`);
  const query = qParts.join('+') || String(title || author || '').trim();
  if (!query) {
    return { ok: false, code: 'EMPTY_QUERY', reason: 'Informe o título ou autor do livro.' };
  }

  const quota = checkGoogleCloudServiceQuota('books', 1);
  if (!quota.allowed) {
    return { ok: false, code: quota.code, reason: quota.reason };
  }

  // Chave do recurso 'books': específica > geral > Pro > Free (como hoje);
  // sem nenhuma, chamada pública anônima.
  const { apiKey } = resolveGoogleResourceApiKey('books', { allowFreeFallback: true });
  const keyParam = apiKey ? `&key=${encodeURIComponent(apiKey)}` : '';
  const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=${Math.max(1, Math.min(12, maxResults))}&printType=books${keyParam}`;

  try {
    let resp = await fetchWithTimeout(url, { signal }, 30_000);
    let triedAnonymous = false;
    // Se a chave tiver restrição da Books API, tenta chamada pública anônima (também gratuita!)
    if ((resp.status === 400 || resp.status === 403) && keyParam) {
      triedAnonymous = true;
      resp = await fetchWithTimeout(
        `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=${Math.max(1, Math.min(12, maxResults))}&printType=books`,
        { signal }, 30_000
      );
    }

    const json = await resp.json().catch(() => null);
    if (!resp.ok) {
      const msg = (json && json.error && json.error.message) || `HTTP ${resp.status}`;
      const base = resourceErrorReason('books', {
        status: resp.status,
        apiMsg: msg,
        authMode: 'apikey',
        apiKey
      });
      return {
        ok: false,
        code: `HTTP_${resp.status}`,
        reason: triedAnonymous
          ? `${base} A tentativa pública anônima (sem chave) também não funcionou.`
          : base
      };
    }

    const items = (Array.isArray(json && json.items) ? json.items : []).map((it) => {
      const v = (it && it.volumeInfo) || {};
      const img = v.imageLinks || {};
      const rawThumb = img.extraLarge || img.large || img.medium || img.thumbnail || img.smallThumbnail || '';
      const coverUrl = String(rawThumb)
        .replace(/^http:\/\//i, 'https://')
        .replace(/&edge=curl/gi, '');
      const ids = Array.isArray(v.industryIdentifiers) ? v.industryIdentifiers : [];
      const isbnObj = ids.find((x) => x.type === 'ISBN_13') || ids.find((x) => x.type === 'ISBN_10') || null;
      return {
        id: it.id || '',
        title: String(v.title || ''),
        subtitle: String(v.subtitle || ''),
        authors: Array.isArray(v.authors) ? v.authors : [],
        publisher: String(v.publisher || ''),
        publishedDate: String(v.publishedDate || ''),
        description: String(v.description || ''),
        pageCount: Number(v.pageCount) || 0,
        language: String(v.language || ''),
        isbn: isbnObj ? String(isbnObj.identifier || '') : '',
        coverUrl
      };
    });

    recordGoogleCloudServiceUsage('books', 1);
    return { ok: true, items };
  } catch (err) {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      reason: redactApiKey((err && err.message) || 'Falha ao consultar Google Books.', apiKey)
    };
  }
}

// ============================================================================
// 7. YOUTUBE DATA API V3 (100% GRATUITA — AULAS E DOCUMENTÁRIOS BÍBLICOS)
// ============================================================================

export async function searchYouTubeBibleVideos(query, { maxResults = 6, signal = null } = {}) {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) {
    return { ok: false, code: 'EMPTY_QUERY', reason: 'Informe um tema, passagem ou local para pesquisar.' };
  }

  const quota = checkGoogleCloudServiceQuota('youtube', 1);
  if (!quota.allowed) {
    return { ok: false, code: quota.code, reason: quota.reason };
  }

  // Chave do recurso 'youtube': específica > geral > Pro > Free (como hoje).
  const { apiKey } = resolveGoogleResourceApiKey('youtube', { allowFreeFallback: true });
  const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&relevanceLanguage=pt&maxResults=${Math.max(1, Math.min(10, maxResults))}&q=${encodeURIComponent(cleanQuery)}&key=${encodeURIComponent(apiKey)}`;

  try {
    const resp = await fetchWithTimeout(url, { signal }, 30_000);
    const json = await resp.json().catch(() => null);
    if (!resp.ok) {
      const msg = (json && json.error && json.error.message) || `HTTP ${resp.status}`;
      return {
        ok: false,
        code: `HTTP_${resp.status}`,
        reason: resourceErrorReason('youtube', {
          status: resp.status,
          apiMsg: msg,
          authMode: 'apikey',
          apiKey
        })
      };
    }

    const items = (Array.isArray(json && json.items) ? json.items : []).map((it) => {
      const sn = (it && it.snippet) || {};
      const vid = (it && it.id && it.id.videoId) || '';
      const thumb = (sn.thumbnails && (sn.thumbnails.medium || sn.thumbnails.default) && (sn.thumbnails.medium || sn.thumbnails.default).url) || '';
      return {
        videoId: vid,
        url: vid ? `https://www.youtube.com/watch?v=${vid}` : '',
        title: String(sn.title || ''),
        channelTitle: String(sn.channelTitle || ''),
        description: String(sn.description || ''),
        publishedAt: String(sn.publishedAt || '').slice(0, 10),
        thumbnail: thumb
      };
    }).filter((v) => v.videoId);

    recordGoogleCloudServiceUsage('youtube', 1);
    return { ok: true, items };
  } catch (err) {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      reason: redactApiKey((err && err.message) || 'Falha ao buscar vídeos no YouTube.', apiKey)
    };
  }
}

// FIM google-cloud-services.js

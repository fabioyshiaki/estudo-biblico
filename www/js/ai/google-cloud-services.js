/**
 * Serviços Unificados do Google Cloud e APIs Gratuitas Google:
 * 1. Speech-to-Text (60 min/mês grátis + fallback SpeechRecognition Android ilimitado)
 * 2. Cloud Translation (500.000 caracteres/mês grátis — sem gastar Gemini)
 * 3. Cloud Vision OCR (1.000 páginas/imagens/mês grátis — lê PT, Grego, Hebraico, Latim e manuscrito)
 * 4. Cloud Natural Language (5.000 unidades/mês grátis — extração de entidades e etiquetas)
 * 5. Google Maps Platform (10.000 chamadas/mês grátis por SKU — Elevação, Rotas, Satélite e Street View)
 * 6. Google Books API (100% gratuita — capas HD e metadados da Biblioteca)
 * 7. YouTube Data API v3 (100% gratuita — busca de aulas e documentários bíblicos)
 */

import {
  checkGoogleCloudServiceQuota,
  clearGoogleCloudTokenCache,
  getGoogleCloudAccessToken,
  recordGoogleCloudServiceUsage,
  resolveGooglePublicApiKey
} from './google-cloud-auth.js';

function arrayBufferToBase64(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return (typeof window !== 'undefined' && typeof window.btoa === 'function')
    ? window.btoa(binary)
    : Buffer.from(bytes).toString('base64');
}

async function fetchWithOAuth2(url, payload, { signal = null } = {}) {
  const tokenInfo = await getGoogleCloudAccessToken({ signal });
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${tokenInfo.accessToken}`
  };
  if (tokenInfo.projectId) {
    headers['x-goog-user-project'] = tokenInfo.projectId;
  }

  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal
  });

  const json = await resp.json().catch(() => null);
  if (resp.status === 401) {
    clearGoogleCloudTokenCache();
  }
  return { resp, json };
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

    const { resp, json } = await fetchWithOAuth2(
      'https://speech.googleapis.com/v1/speech:recognize',
      {
        config,
        audio: { content: audioBase64 }
      },
      { signal }
    );

    if (!resp.ok) {
      const apiMsg = (json && json.error && json.error.message) || `HTTP ${resp.status}`;
      return {
        ok: false,
        code: `HTTP_${resp.status}`,
        reason: /not enabled|has not been used/i.test(apiMsg)
          ? 'Ative a "Cloud Speech-to-Text API" no seu Google Cloud Console.'
          : `Speech-to-Text indisponível (${resp.status}): ${apiMsg}`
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
      reason: (err && err.message) || 'Falha ao transcrever áudio.'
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

    const { resp, json } = await fetchWithOAuth2(
      'https://translation.googleapis.com/language/translate/v2',
      body,
      { signal }
    );

    if (!resp.ok) {
      const apiMsg = (json && json.error && json.error.message) || `HTTP ${resp.status}`;
      return {
        ok: false,
        code: `HTTP_${resp.status}`,
        reason: /not enabled|has not been used/i.test(apiMsg)
          ? 'Ative a "Cloud Translation API" no seu Google Cloud Console.'
          : `Cloud Translation indisponível (${resp.status}): ${apiMsg}`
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
      reason: (err && err.message) || 'Falha ao chamar Cloud Translation.'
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
    const { resp, json } = await fetchWithOAuth2(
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
      { signal }
    );

    if (!resp.ok) {
      const apiMsg = (json && json.error && json.error.message) || `HTTP ${resp.status}`;
      return {
        ok: false,
        code: `HTTP_${resp.status}`,
        reason: /not enabled|has not been used/i.test(apiMsg)
          ? 'Ative a "Cloud Vision API" no seu Google Cloud Console.'
          : `Cloud Vision indisponível (${resp.status}): ${apiMsg}`
      };
    }

    const first = json && Array.isArray(json.responses) ? json.responses[0] : null;
    if (first && first.error && first.error.message) {
      return { ok: false, code: 'VISION_ERROR', reason: first.error.message };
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
      reason: (err && err.message) || 'Falha no OCR do Google Cloud Vision.'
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

  const units = Math.max(1, Math.ceil(clean.length / 1000));
  const quota = checkGoogleCloudServiceQuota('naturalLanguage', units);
  if (!quota.allowed) {
    return { ok: false, code: quota.code, reason: quota.reason };
  }

  try {
    const { resp, json } = await fetchWithOAuth2(
      'https://language.googleapis.com/v1/documents:analyzeEntities',
      {
        document: {
          type: 'PLAIN_TEXT',
          language,
          content: clean.slice(0, 6000)
        },
        encodingType: 'UTF8'
      },
      { signal }
    );

    if (!resp.ok) {
      const apiMsg = (json && json.error && json.error.message) || `HTTP ${resp.status}`;
      return {
        ok: false,
        code: `HTTP_${resp.status}`,
        reason: /not enabled|has not been used/i.test(apiMsg)
          ? 'Ative a "Cloud Natural Language API" no seu Google Cloud Console.'
          : `Natural Language indisponível (${resp.status}): ${apiMsg}`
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
      reason: (err && err.message) || 'Falha ao analisar texto.'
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
// uso ao gerar. Bloqueado/sem chave/offline retorna '' — quem chama
// (map-place-card.js) simplesmente não mostra a imagem e mantém os links
// externos do Google Maps, que não consomem franquia.
function authorizeGoogleMapsImageUrl(lat, lon) {
  const la = Number(lat);
  const lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
  const quota = checkGoogleCloudServiceQuota('maps', 1);
  if (!quota.allowed) return null;
  const { apiKey } = resolveGooglePublicApiKey({ allowFreeFallback: false });
  if (!apiKey) return null;
  recordGoogleCloudServiceUsage('maps', 1);
  return { la, lo, apiKey };
}

export function buildGoogleMapsStaticSatelliteUrl(lat, lon, { zoom = 14, width = 600, height = 280, maptype = 'hybrid' } = {}) {
  const auth = authorizeGoogleMapsImageUrl(lat, lon);
  if (!auth) return '';
  const { la, lo, apiKey } = auth;
  return `https://maps.googleapis.com/maps/api/staticmap?center=${la},${lo}&zoom=${zoom}&size=${width}x${height}&scale=2&maptype=${maptype}&markers=color:red%7C${la},${lo}&key=${encodeURIComponent(apiKey)}`;
}

export function buildGoogleMapsStreetViewImageUrl(lat, lon, { width = 600, height = 280, fov = 90 } = {}) {
  const auth = authorizeGoogleMapsImageUrl(lat, lon);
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

  const { apiKey } = resolveGooglePublicApiKey({ allowFreeFallback: false });
  // Limita a 20 vértices na URL para manter requisição curta
  const step = Math.max(1, Math.ceil(valid.length / 20));
  const sampledVerts = valid.filter((_, idx) => idx % step === 0 || idx === valid.length - 1);
  const pathParam = sampledVerts.map((p) => `${Number(p[0]).toFixed(5)},${Number(p[1]).toFixed(5)}`).join('|');
  const url = `https://maps.googleapis.com/maps/api/elevation/json?path=${encodeURIComponent(pathParam)}&samples=${Math.max(8, Math.min(48, samples))}&key=${encodeURIComponent(apiKey)}`;

  try {
    const resp = await fetch(url, { signal });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json || json.status !== 'OK') {
      const msg = (json && (json.error_message || json.status)) || `HTTP ${resp.status}`;
      return {
        ok: false,
        code: 'MAPS_ELEVATION_ERROR',
        reason: /not authorized|REQUEST_DENIED/i.test(msg)
          ? 'Ative a "Elevation API" no Google Cloud Console para ver o perfil de relevo real.'
          : `Elevation API indisponível: ${msg}`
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
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      reason: (err && err.message) || 'Falha ao consultar relevo no Google Maps.'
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

  const { apiKey } = resolveGooglePublicApiKey({ allowFreeFallback: true });
  const keyParam = apiKey ? `&key=${encodeURIComponent(apiKey)}` : '';
  const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=${Math.max(1, Math.min(12, maxResults))}&printType=books${keyParam}`;

  try {
    let resp = await fetch(url, { signal });
    // Se a chave tiver restrição da Books API, tenta chamada pública anônima (também gratuita!)
    if ((resp.status === 400 || resp.status === 403) && keyParam) {
      resp = await fetch(
        `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=${Math.max(1, Math.min(12, maxResults))}&printType=books`,
        { signal }
      );
    }

    const json = await resp.json().catch(() => null);
    if (!resp.ok) {
      const msg = (json && json.error && json.error.message) || `HTTP ${resp.status}`;
      return { ok: false, code: `HTTP_${resp.status}`, reason: `Google Books indisponível: ${msg}` };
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
      reason: (err && err.message) || 'Falha ao consultar Google Books.'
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

  const { apiKey } = resolveGooglePublicApiKey({ allowFreeFallback: true });
  const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&relevanceLanguage=pt&maxResults=${Math.max(1, Math.min(10, maxResults))}&q=${encodeURIComponent(cleanQuery)}&key=${encodeURIComponent(apiKey)}`;

  try {
    const resp = await fetch(url, { signal });
    const json = await resp.json().catch(() => null);
    if (!resp.ok) {
      const msg = (json && json.error && json.error.message) || `HTTP ${resp.status}`;
      return {
        ok: false,
        code: `HTTP_${resp.status}`,
        reason: /not been used|disabled|accessNotConfigured/i.test(msg)
          ? 'Ative a "YouTube Data API v3" no seu Google Cloud Console.'
          : `YouTube API indisponível (${resp.status}): ${msg}`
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
      reason: (err && err.message) || 'Falha ao buscar vídeos no YouTube.'
    };
  }
}

// FIM google-cloud-services.js

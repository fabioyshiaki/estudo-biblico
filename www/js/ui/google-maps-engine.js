/**
 * Motor Google Maps interativo reutilizável (Maps JavaScript API).
 *
 * Responsabilidade única: carregar a API uma única vez, desenhar mapa/pinos/
 * sobreposição de atlas e oferecer Street View, rotas, lugares próximos e
 * geocodificação reversa. NÃO conhece o modal de mapas nem o Leaflet: quem
 * chama decide a interface e cai para o Leaflet quando `init()` (ou
 * `isGoogleMapsAvailable()`) devolver `{ ok: false, reason }` em pt-BR.
 *
 * Chave e franquia (uma chave por recurso, pedido do Fabio em 16/12/2026):
 * - O mapa interativo carrega UMA vez com a chave do recurso `mapsJs`
 *   (`resolveGoogleResourceApiKey('mapsJs', { allowFreeFallback: false })`:
 *   específica do Maps JavaScript > chave geral > Pro; nunca Free).
 * - Places/Directions/Geocoding pela biblioteca JS usam essa mesma chave
 *   carregada. Se houver chave ESPECÍFICA do recurso (`places`/`directions`/
 *   `geocoding`) DIFERENTE da do `mapsJs`, o pedido vai pelo endpoint REST
 *   oficial daquele recurso com a chave dele; específica igual ou ausente
 *   mantém o caminho JS. Nunca é gravada em log, erro ou retorno.
 * - O panorama Street View embutido é da biblioteca JS: usa a chave do
 *   `mapsJs`. A chave específica `streetView` vale para a foto estática
 *   (fora deste motor), não para o panorama.
 * - Franquia local `maps` (9.500/mês, trava em 95%): 1 chamada por
 *   carregamento bem-sucedido da API (reuso não consome), 1 por pedido de
 *   rota/lugares/geocodificação despachado. Ver `checkGoogleCloudServiceQuota`
 *   e `recordGoogleCloudServiceUsage` em `../ai/google-cloud-auth.js`.
 * - Sem chave, sem internet, serviço desativado ou franquia esgotada:
 *   nada lança exceção; os métodos assíncronos devolvem `{ ok: false, code, reason }`.
 *
 * Rótulo dos pinos: `google.maps.Marker` clássico com `label` do nome.
 * O `AdvancedMarkerElement` exigiria um `mapId` próprio criado no projeto
 * Google Cloud do Fabio (o `DEMO_MAP_ID` do Google é só para teste, não
 * para produção); sem mapId configurado, não forçar a migração — o
 * marcador clássico segue funcionando e o aviso de depreciação que a API
 * emite a cada abertura é descartado do relatório de logs
 * (`isKnownThirdPartyNoise` em `core/logger.js`). Nome visível em todos
 * os pinos (pedido do Fabio, 18/12/2026 — não só no selecionado):
 * rótulo permanente com halo do tema (`.gmaps-engine-pin-label`) e
 * declutter por colisão em pixels na projeção atual — quando dois nomes
 * se sobreporiam, fica o de maior prioridade (focado > pino do escopo >
 * todos os lugares > candidato alternativo, via `labelPriority`) e o
 * outro volta ao aproximar o zoom (recalculado no `idle`). Sem projeção
 * ainda (primeiro desenho), todos os nomes aparecem e o `idle` ajusta.
 *
 * APIs a ativar no projeto de cada chave usada: Maps JavaScript API (mapa e
 * panorama Street View), Places API, Directions API e Geocoding API.
 */

import {
  checkGoogleCloudServiceQuota,
  hasGoogleResourceApiKey,
  recordGoogleCloudServiceUsage,
  resolveGoogleResourceApiKey
} from '../ai/google-cloud-auth.js';
import { fetchGoogleMapsRestJson } from '../ai/google-maps-rest.js';

export const GOOGLE_MAPS_MAP_TYPES = Object.freeze([
  'roadmap',
  'hybrid',
  'terrain',
  'satellite'
]);

const MAPS_JS_URL = 'https://maps.googleapis.com/maps/api/js';
// Endpoints REST oficiais (só quando a chave específica do recurso difere
// da chave do Maps JavaScript carregada — ver `restKeyForResource`).
const PLACES_NEARBY_URL = 'https://maps.googleapis.com/maps/api/place/nearbysearch/json';
const DIRECTIONS_URL = 'https://maps.googleapis.com/maps/api/directions/json';
const GEOCODING_URL = 'https://maps.googleapis.com/maps/api/geocode/json';
const REST_TIMEOUT_MS = 20_000;
// Recusa do mapa nomeia o recurso e onde conferir a chave dele (o chamador
// volta ao OpenStreetMap, como antes).
const MAPS_JS_DENIED_REASON = 'O Google recusou a chave do Maps JavaScript (mapa interativo). '
  + 'Confira a chave específica dele em Configurações → Google Cloud '
  + '(ou a chave geral, se o campo dele estiver vazio) e se a Maps JavaScript API '
  + 'está ativada no projeto dela; voltando ao OpenStreetMap.';
const RESOURCE_LABELS = Object.freeze({
  places: 'Places (lugares próximos)',
  directions: 'Directions (rotas e distância)',
  geocoding: 'Geocoding (endereço moderno)'
});
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_CENTER = Object.freeze({ lat: 31.7767, lng: 35.2353 }); // Jerusalém
const DEFAULT_ZOOM = 7;
const DEFAULT_MAP_TYPE = 'hybrid';
const DENSE_PIN_LIMIT = 12;
const PIN_LABEL_CLASS = 'gmaps-engine-pin-label';
// Caixa estimada do rótulo (fonte 12px) para o declutter por colisão.
const PIN_LABEL_CHAR_PX = 6.8;
const PIN_LABEL_HEIGHT_PX = 18;

// Estado do carregador (módulo): a Maps JS API só pode entrar uma vez por página.
let loadPromise = null;
let apiLoaded = false;
let authFailed = false;
let authFailedKeyFingerprint = '';
let loadedKeyFingerprint = ''; // chave do mapsJs com que a biblioteca entrou
let callbackSeq = 0;
const authFailureListeners = new Set();

// ---------------------------------------------------------------------------
// Ambiente e dependências (injeção opcional só para simulação/teste em Node;
// no aplicativo, nenhum chamador precisa passar `deps`)
// ---------------------------------------------------------------------------

function getWindow(deps) {
  if (deps && typeof deps.getWindow === 'function') return deps.getWindow();
  if (typeof window !== 'undefined') return window;
  return globalThis;
}

function getDocument(deps) {
  if (deps && typeof deps.getDocument === 'function') return deps.getDocument();
  const win = getWindow(deps);
  if (win && win.document) return win.document;
  return typeof document !== 'undefined' ? document : null;
}

function isOnline(deps) {
  const nav = deps && typeof deps.getNavigator === 'function'
    ? deps.getNavigator()
    : (typeof navigator !== 'undefined' ? navigator : null);
  return !nav || nav.onLine !== false;
}

/**
 * Resolve a chave de um recurso (`mapsJs`, `places`, ...) sem nunca expô-la.
 * Devolve `{ apiKey, specific }`: `specific` diz se veio do campo próprio do
 * recurso (e não da chave geral/Pro). Simulações antigas que só injetam
 * `deps.resolveApiKey` (sem `source`) continuam valendo como chave geral —
 * sem específica conhecida, Places/Directions/Geocoding ficam no caminho JS.
 */
function resolveResourceKey(deps, resourceId) {
  try {
    let resolved;
    if (deps && typeof deps.resolveResourceApiKey === 'function') {
      resolved = deps.resolveResourceApiKey(resourceId) || {};
    } else if (deps && typeof deps.resolveApiKey === 'function') {
      resolved = deps.resolveApiKey(resourceId) || {};
    } else {
      resolved = resolveGoogleResourceApiKey(resourceId, { allowFreeFallback: false }) || {};
    }
    if (typeof resolved === 'string') return { apiKey: resolved, specific: false };
    const apiKey = String(resolved.apiKey || '');
    let specific = resolved.source === 'resource_key';
    if (!specific && deps && typeof deps.hasResourceApiKey === 'function') {
      specific = Boolean(deps.hasResourceApiKey(resourceId));
    } else if (!specific && !(deps && (deps.resolveResourceApiKey || deps.resolveApiKey))) {
      specific = hasGoogleResourceApiKey(resourceId);
    }
    return { apiKey, specific: specific && Boolean(apiKey) };
  } catch (err) {
    return { apiKey: '', specific: false };
  }
}

/** Chave do mapa interativo (recurso `mapsJs`). */
function resolveApiKey(deps) {
  return resolveResourceKey(deps, 'mapsJs').apiKey;
}

/**
 * Chave específica do recurso para o caminho REST, ou '' para ficar na
 * biblioteca JS: só há REST quando existe chave própria do recurso E ela
 * difere da chave do `mapsJs` com que a biblioteca foi carregada (a JS não
 * troca de chave depois de entrar). Específica igual/ausente = caminho JS.
 */
function restKeyForResource(deps, resourceId) {
  const { apiKey, specific } = resolveResourceKey(deps, resourceId);
  if (!apiKey || !specific) return '';
  const mapsFingerprint = loadedKeyFingerprint || keyFingerprint(resolveApiKey(deps));
  return keyFingerprint(apiKey) !== mapsFingerprint ? apiKey : '';
}

function checkQuota(deps, units) {
  try {
    const fn = deps && typeof deps.checkQuota === 'function'
      ? deps.checkQuota
      : (n) => checkGoogleCloudServiceQuota('maps', n);
    return fn(units) || { allowed: false, code: 'UNKNOWN', reason: 'Franquia do Google Maps indisponível.' };
  } catch (err) {
    return { allowed: false, code: 'QUOTA_ERROR', reason: 'Não foi possível conferir a franquia do Google Maps.' };
  }
}

function recordUsage(deps, units) {
  try {
    const fn = deps && typeof deps.recordUsage === 'function'
      ? deps.recordUsage
      : (n) => recordGoogleCloudServiceUsage('maps', n);
    fn(units);
  } catch (err) {
    // Registrar franquia nunca pode derrubar o mapa já aberto.
  }
}

/** Impressão digital curta da chave (nunca a chave) p/ detectar troca nas Configurações. */
function keyFingerprint(apiKey) {
  let hash = 0x811c9dc5;
  const text = String(apiKey || '');
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return text ? `${text.length}:${hash.toString(16)}` : '';
}

function getGoogle(deps) {
  const win = getWindow(deps);
  const google = win && win.google;
  return google && google.maps && typeof google.maps.Map === 'function' ? google : null;
}

/** Remove qualquer ocorrência da chave de um texto de erro antes de exibir. */
function sanitize(text, apiKey) {
  let out = String(text || '');
  if (apiKey) out = out.split(apiKey).join('[chave oculta]');
  return out.replace(/([?&]key=)[^&\s]+/gi, '$1[chave oculta]');
}

function failure(code, reason) {
  return { ok: false, code, reason };
}

function quotaInfo(quota) {
  if (!quota || !Number.isFinite(Number(quota.safeFree))) return null;
  const used = Math.max(0, Number(quota.used) || 0);
  const safeFree = Math.max(0, Number(quota.safeFree) || 0);
  return { usado: used, limiteSeguro: safeFree, restante: Math.max(0, safeFree - used) };
}

// ---------------------------------------------------------------------------
// Normalização de coordenadas / limites (aceita os formatos já usados no app)
// ---------------------------------------------------------------------------

function toLatLng(input) {
  if (!input) return null;
  let lat;
  let lng;
  if (Array.isArray(input)) {
    [lat, lng] = input;
  } else if (typeof input === 'object') {
    lat = input.lat !== undefined ? input.lat : input.latitude;
    lng = input.lng !== undefined ? input.lng
      : (input.lon !== undefined ? input.lon : input.longitude);
    // google.maps.LatLng expõe lat()/lng() como funções.
    if (typeof lat === 'function') lat = lat.call(input);
    if (typeof lng === 'function') lng = lng.call(input);
  } else {
    return null;
  }
  lat = Number(lat);
  lng = Number(lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function toBounds(input) {
  if (!input || typeof input !== 'object') return null;
  let south = Number(input.south);
  let west = Number(input.west);
  let north = Number(input.north);
  let east = Number(input.east);
  // google.maps.LatLngBounds: getSouthWest()/getNorthEast().
  if (![south, west, north, east].every(Number.isFinite)
      && typeof input.getSouthWest === 'function'
      && typeof input.getNorthEast === 'function') {
    const sw = toLatLng(input.getSouthWest());
    const ne = toLatLng(input.getNorthEast());
    if (!sw || !ne) return null;
    south = sw.lat; west = sw.lng; north = ne.lat; east = ne.lng;
  }
  if (![south, west, north, east].every(Number.isFinite)) return null;
  if (south < -90 || north > 90 || south >= north) return null;
  if (west < -180 || west > 180 || east < -180 || east > 180 || west === east) return null;
  return { south, west, north, east };
}

function clampZoom(zoom, fallback) {
  const z = Number(zoom);
  if (!Number.isFinite(z)) return fallback;
  return Math.max(2, Math.min(21, Math.round(z)));
}

function normalizeMapType(mapType, fallback) {
  const type = String(mapType || '').trim().toLowerCase();
  return GOOGLE_MAPS_MAP_TYPES.includes(type) ? type : fallback;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------
// Disponibilidade (sem consumir franquia)
// ---------------------------------------------------------------------------

/**
 * Diz se vale tentar o Google Maps agora, sem consumir franquia.
 * @returns {{ok: boolean, code: string, reason: string, jaCarregado: boolean,
 *            franquia: ({usado: number, limiteSeguro: number, restante: number}|null)}}
 */
export function isGoogleMapsAvailable(deps) {
  const jaCarregado = Boolean(getGoogle(deps)) || apiLoaded;
  if (!isOnline(deps)) {
    return { ok: false, code: 'OFFLINE', reason: 'Sem conexão com a internet para carregar o Google Maps.', jaCarregado, franquia: null };
  }
  // Chave trocada nas Configurações depois de uma recusa: libera nova tentativa.
  if (authFailed && keyFingerprint(resolveApiKey(deps)) !== authFailedKeyFingerprint) {
    authFailed = false;
    authFailedKeyFingerprint = '';
  }
  if (authFailed) {
    return { ok: false, code: 'AUTH_FAILED', reason: MAPS_JS_DENIED_REASON, jaCarregado, franquia: null };
  }
  // API já carregada: abrir outro mapa não consome franquia de carregamento
  // (e não depende mais da chave), mas respeita o serviço desativado.
  if (jaCarregado) {
    const quota = checkQuota(deps, 0);
    if (quota.code === 'SERVICE_DISABLED') {
      return { ok: false, code: quota.code, reason: quota.reason, jaCarregado: true, franquia: quotaInfo(quota) };
    }
    return { ok: true, code: 'OK_ALREADY_LOADED', reason: '', jaCarregado: true, franquia: quotaInfo(quota) };
  }
  if (!resolveApiKey(deps)) {
    return { ok: false, code: 'NO_API_KEY', reason: 'Configure a chave específica do Maps JavaScript (ou a chave geral) em Configurações → Google Cloud para usar o Google Maps.', jaCarregado, franquia: null };
  }
  const quota = checkQuota(deps, 1);
  if (!quota.allowed) {
    return {
      ok: false,
      code: quota.code || 'QUOTA_BLOCKED',
      reason: quota.reason || 'Google Maps indisponível no momento.',
      jaCarregado,
      franquia: quotaInfo(quota)
    };
  }
  return { ok: true, code: 'OK', reason: '', jaCarregado: false, franquia: quotaInfo(quota) };
}

// ---------------------------------------------------------------------------
// Carregamento único da Maps JavaScript API
// ---------------------------------------------------------------------------

function installAuthFailureHook(win, deps) {
  if (!win || win.__estudoBiblicoGmapsAuthHook) return;
  const previous = typeof win.gm_authFailure === 'function' ? win.gm_authFailure : null;
  win.__estudoBiblicoGmapsAuthHook = true;
  win.gm_authFailure = function onGmAuthFailure() {
    authFailed = true;
    authFailedKeyFingerprint = keyFingerprint(resolveApiKey(deps));
    for (const listener of [...authFailureListeners]) {
      try { listener(); } catch (err) { /* ouvinte não derruba os demais */ }
    }
    if (previous) {
      try { previous(); } catch (err) { /* noop */ }
    }
  };
}

/**
 * Carrega a API (uma vez; chamadas simultâneas compartilham a promessa).
 * Resolve sempre — sucesso `{ ok: true, jaCarregado }`, falha `{ ok: false, code, reason }`.
 */
function loadGoogleMapsApi(deps, timeoutMs) {
  if (getGoogle(deps)) {
    apiLoaded = true;
    return Promise.resolve({ ok: true, jaCarregado: true });
  }
  if (loadPromise) return loadPromise;

  const availability = isGoogleMapsAvailable(deps);
  if (!availability.ok) return Promise.resolve(availability);

  const apiKey = resolveApiKey(deps);
  const win = getWindow(deps);
  const doc = getDocument(deps);
  if (!win || !doc || typeof doc.createElement !== 'function') {
    return Promise.resolve(failure('NO_DOCUMENT', 'Ambiente sem documento para carregar o Google Maps.'));
  }

  installAuthFailureHook(win, deps);

  let settledFailed = false;
  const promise = new Promise((resolve) => {
    const callbackName = `__estudoBiblicoGoogleMapsReady_${++callbackSeq}`;
    const timeout = Math.max(1_000, Number(timeoutMs) || DEFAULT_TIMEOUT_MS);
    let settled = false;
    let script = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      authFailureListeners.delete(onAuthFailure);
      try { delete win[callbackName]; } catch (err) { win[callbackName] = undefined; }
      if (!result.ok) {
        // Falha não trava o futuro: remove o script e libera nova tentativa.
        settledFailed = true;
        if (loadPromise === promise) loadPromise = null;
        if (script) {
          try { script.remove(); } catch (err) {
            try { script.parentNode && script.parentNode.removeChild(script); } catch (err2) { /* noop */ }
          }
        }
      }
      resolve(result);
    };

    const onAuthFailure = () => {
      authFailedKeyFingerprint = keyFingerprint(apiKey);
      finish(failure('AUTH_FAILED', MAPS_JS_DENIED_REASON));
    };
    authFailureListeners.add(onAuthFailure);

    const timer = setTimeout(() => finish(failure(
      'LOAD_TIMEOUT',
      'O Google Maps demorou demais para carregar. Verifique a conexão e tente de novo.'
    )), timeout);

    win[callbackName] = () => {
      if (!getGoogle(deps)) {
        finish(failure('LOAD_INCOMPLETE', 'O Google Maps carregou de forma incompleta. Tente de novo.'));
        return;
      }
      apiLoaded = true;
      loadedKeyFingerprint = keyFingerprint(apiKey);
      recordUsage(deps, 1); // 1 chamada de franquia por carregamento bem-sucedido
      finish({ ok: true, jaCarregado: false });
    };

    try {
      script = doc.createElement('script');
      script.async = true;
      script.defer = true;
      script.dataset.estudoBiblicoGoogleMaps = '1';
      script.src = `${MAPS_JS_URL}?key=${encodeURIComponent(apiKey)}`
        + '&libraries=places,geometry&language=pt-BR&region=BR&v=weekly&loading=async'
        + `&callback=${encodeURIComponent(callbackName)}`;
      script.onerror = () => finish(failure(
        'LOAD_ERROR',
        'Não foi possível carregar o Google Maps. Verifique a conexão e tente de novo.'
      ));
      const parent = doc.head || doc.body || doc.documentElement;
      if (!parent || typeof parent.appendChild !== 'function') {
        finish(failure('NO_DOCUMENT', 'Ambiente sem documento para carregar o Google Maps.'));
        return;
      }
      parent.appendChild(script);
    } catch (err) {
      finish(failure('LOAD_ERROR', sanitize('Não foi possível carregar o Google Maps. Verifique a conexão e tente de novo.', apiKey)));
    }
  });

  loadPromise = settledFailed ? null : promise;
  return promise;
}

// ---------------------------------------------------------------------------
// Mensagens pt-BR para status das APIs de serviço
// ---------------------------------------------------------------------------

function serviceStatusReason(status, apiLabel, resourceId = '', viaRest = false) {
  switch (String(status || '')) {
    case 'ZERO_RESULTS': return 'Nenhum resultado encontrado para este pedido.';
    case 'NOT_FOUND': return 'Um dos pontos informados não foi encontrado.';
    case 'INVALID_REQUEST': return 'Pedido inválido para o Google Maps.';
    case 'OVER_QUERY_LIMIT': return 'Limite de consultas do Google Maps atingido. Tente mais tarde.';
    case 'REQUEST_DENIED': {
      const label = RESOURCE_LABELS[resourceId] || apiLabel;
      // REST: a recusa é da chave específica do recurso. Biblioteca JS: o
      // pedido saiu com a chave do Maps JavaScript carregada no mapa.
      return viaRest
        ? `O Google recusou a chave específica de ${label}. Confira essa chave em Configurações → Google Cloud e se a ${apiLabel} está ativada no projeto dela.`
        : `O Google recusou o pedido de ${label}, feito com a chave do Maps JavaScript do mapa. Confira essa chave em Configurações → Google Cloud e se a ${apiLabel} está ativada no projeto dela (ou cadastre uma chave específica de ${label}).`;
    }
    case 'MAX_WAYPOINTS_EXCEEDED': return 'Pontos demais neste pedido de rota.';
    case 'UNKNOWN_ERROR': return 'O Google Maps respondeu com erro temporário. Tente de novo.';
    case 'TIMEOUT': return 'O Google Maps demorou demais para responder. Verifique a conexão e tente de novo.';
    case 'NETWORK_ERROR': {
      const label = RESOURCE_LABELS[resourceId] || apiLabel;
      return viaRest
        ? `Não foi possível consultar ${label} com a chave específica dele. Verifique a conexão e tente de novo.`
        : `Não foi possível consultar ${label}. Verifique a conexão e tente de novo.`;
    }
    default: return 'O Google Maps não conseguiu concluir o pedido. Tente de novo.';
  }
}


// ---------------------------------------------------------------------------
// Caminho REST (chave específica do recurso diferente da do mapsJs)
// ---------------------------------------------------------------------------

/**
 * GET JSON num endpoint REST oficial, com a chave só na URL do pedido —
 * nunca em log, erro ou retorno (a URL não sai daqui). Consome 1 chamada de
 * franquia ao despachar, igual ao caminho JS. Places/Directions não têm
 * CORS para a WebView: o caminho é o nativo sem CORS de
 * `fetchGoogleMapsRestJson` (MapReader/CapacitorHttp; `deps.fetch` só em
 * simulação). Devolve `{ json, httpStatus }` ou lança
 * `{ code: 'TIMEOUT' | 'NETWORK_ERROR' }` sem detalhe sensível.
 */
async function restGetJson(deps, url) {
  recordUsage(deps, 1); // pedido despachado consome 1, mesmo sem resposta
  const injectedFetch = deps && typeof deps.fetch === 'function' ? deps.fetch : null;
  const { json, httpStatus } = await fetchGoogleMapsRestJson(url, {
    timeoutMs: REST_TIMEOUT_MS,
    deps: {
      window: getWindow(deps),
      ...(injectedFetch ? { fetch: injectedFetch } : {})
    }
  });
  return { json, httpStatus };
}

/** Status do corpo REST (`OK`, `REQUEST_DENIED`, ...) ou erro de transporte. */
async function restStatusJson(deps, url) {
  try {
    const { json } = await restGetJson(deps, url);
    if (!json || typeof json !== 'object') return { json: null, status: 'UNKNOWN_ERROR' };
    return { json, status: String(json.status || 'UNKNOWN_ERROR') };
  } catch (err) {
    return { json: null, status: err && err.code === 'TIMEOUT' ? 'TIMEOUT' : 'NETWORK_ERROR' };
  }
}

/** Decodifica a polyline codificada da rota REST para [{lat, lng}]. */
function decodeEncodedPolyline(encoded) {
  const text = String(encoded || '');
  const path = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const readDelta = () => {
    let shift = 0;
    let result = 0;
    let byte = 0;
    do {
      if (index >= text.length) return null;
      byte = text.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return (result & 1) ? ~(result >> 1) : (result >> 1);
  };
  while (index < text.length) {
    const dLat = readDelta();
    const dLng = dLat === null ? null : readDelta();
    if (dLat === null || dLng === null) break;
    lat += dLat;
    lng += dLng;
    path.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return path;
}

/** Lugar no formato já devolvido (biblioteca JS e REST têm os mesmos campos). */
function mapPlace(place) {
  const position = place && place.geometry ? toLatLng(place.geometry.location) : null;
  let abertoAgora = null;
  try {
    const hours = place && place.opening_hours;
    if (hours && typeof hours.isOpen === 'function') abertoAgora = Boolean(hours.isOpen());
    else if (hours && typeof hours.open_now === 'boolean') abertoAgora = hours.open_now;
  } catch (err) { abertoAgora = null; }
  return {
    placeId: String((place && place.place_id) || ''),
    nome: String((place && place.name) || ''),
    lat: position ? position.lat : null,
    lng: position ? position.lng : null,
    avaliacao: Number.isFinite(Number(place && place.rating)) ? Number(place.rating) : null,
    totalAvaliacoes: Number.isFinite(Number(place && place.user_ratings_total))
      ? Number(place.user_ratings_total)
      : null,
    endereco: String((place && place.vicinity) || ''),
    tipos: Array.isArray(place && place.types) ? place.types.slice() : [],
    abertoAgora
  };
}

/** Resultado de geocodificação no formato já devolvido (JS e REST iguais). */
function mapGeocodeResult(result) {
  return {
    enderecoFormatado: String((result && result.formatted_address) || ''),
    placeId: String((result && result.place_id) || ''),
    tipos: Array.isArray(result && result.types) ? result.types.slice() : [],
    componentes: (Array.isArray(result && result.address_components)
      ? result.address_components
      : []).map((component) => ({
      nomeLongo: String(component.long_name || ''),
      nomeCurto: String(component.short_name || ''),
      tipos: Array.isArray(component.types) ? component.types.slice() : []
    }))
  };
}

// ---------------------------------------------------------------------------
// Motor
// ---------------------------------------------------------------------------

/**
 * Cria um motor de mapa ligado a um elemento hospedeiro.
 *
 * @param {object} options
 * @param {Element|string} options.host Elemento (ou seletor) dedicado ao mapa.
 * @param {(pin: object) => void} [options.onPinClick] Recebe o pino original clicado.
 * @param {({lat: number, lng: number}) => void} [options.onMapClick]
 * @param {(camera: object) => void} [options.onCameraChanged] No evento `idle` do mapa.
 * @param {({code: string, reason: string}) => void} [options.onError] Falha de autenticação posterior.
 * @param {(visible: boolean) => void} [options.onStreetViewChanged] Panorama abriu/fechou
 *   (botão do app, pegman arrastado ou seta nativa do Street View).
 * @param {boolean} [options.showInfoWindowOnClick] Abre balão com nome/coordenadas ao clicar no pino.
 * @param {number} [options.timeoutMs] Tempo máximo do carregamento da API.
 */
export function createGoogleMapsEngine(options = {}, deps) {
  const opts = options && typeof options === 'object' ? options : {};
  const timeoutMs = opts.timeoutMs;

  let host = null;
  let map = null;
  let infoWindow = null;
  let directionsRenderer = null;
  let directionsPolyline = null; // rota vinda do REST (chave própria de Directions)
  let groundOverlay = null;
  let markers = []; // [{ pin, name, position, marker }]
  let destroyed = false;
  let initPromise = null;
  let authListenerActive = false;
  // Street View: um único panorama (o do próprio mapa), estado deduplicado
  // para o chamador mostrar/esconder controles sem duplicar panorama.
  let streetViewVisible = false;
  let streetViewPanorama = null;
  let streetViewListener = null;

  // Estado pendente: pode ser definido antes do init e é reaplicado nele
  // (inclusive após destroy + novo init).
  let pendingCenter = null;
  let pendingZoom = DEFAULT_ZOOM;
  let pendingMapType = DEFAULT_MAP_TYPE;
  let pendingPins = [];
  let pendingFocusedName = '';
  let pendingOverlay = null;

  function resolveHost() {
    if (host) return host;
    const raw = opts.host;
    if (raw && typeof raw === 'object') {
      host = raw;
    } else if (typeof raw === 'string' && raw.trim()) {
      const doc = getDocument(deps);
      host = doc && typeof doc.querySelector === 'function' ? doc.querySelector(raw) : null;
    }
    return host;
  }

  function google() {
    return getGoogle(deps);
  }

  function notReadyFailure() {
    return failure('NOT_INITIALIZED', 'O Google Maps ainda não foi inicializado.');
  }

  // -- Street View (estado único, sem duplicar panorama) --------------------

  function notifyStreetViewChanged(visible) {
    const next = Boolean(visible);
    if (streetViewVisible === next) return;
    streetViewVisible = next;
    if (typeof opts.onStreetViewChanged === 'function') {
      try { opts.onStreetViewChanged(next); } catch (err) { /* noop */ }
    }
  }

  function panoramaVisible(panorama) {
    try {
      return Boolean(panorama && typeof panorama.getVisible === 'function' && panorama.getVisible());
    } catch (err) {
      return false;
    }
  }

  // Liga o ouvinte uma vez por panorama: cobre entrada pelo pegman e saída
  // pela seta nativa do Google, não só pelos métodos deste motor.
  function ensureStreetViewListener(panorama) {
    if (!panorama || streetViewPanorama === panorama) return;
    const g = google();
    if (streetViewListener && g && g.maps.event && typeof g.maps.event.removeListener === 'function') {
      try { g.maps.event.removeListener(streetViewListener); } catch (err) { /* noop */ }
    }
    streetViewPanorama = panorama;
    streetViewListener = null;
    if (typeof panorama.addListener === 'function') {
      try {
        streetViewListener = panorama.addListener('visible_changed', () => {
          notifyStreetViewChanged(panoramaVisible(panorama));
        });
      } catch (err) { /* sem ouvinte: open/close ainda avisam */ }
    }
  }

  function currentPanorama() {
    if (!map || typeof map.getStreetView !== 'function') return null;
    let panorama = null;
    try { panorama = map.getStreetView(); } catch (err) { panorama = null; }
    if (panorama) ensureStreetViewListener(panorama);
    return panorama;
  }

  // -- Pinos ---------------------------------------------------------------

  function pinIcon(g, isFocused, isSecondary, isAlternative = false) {
    const maps = g.maps;
    if (!maps.SymbolPath || typeof maps.SymbolPath.CIRCLE === 'undefined') return undefined;
    // Pino alternativo ("Todas as possibilidades"): menor, translúcido e
    // âmbar, para não competir com a localização mais provável.
    if (isAlternative) {
      const altIcon = {
        path: maps.SymbolPath.CIRCLE,
        scale: 4.5,
        fillColor: '#f59e0b',
        fillOpacity: 0.45,
        strokeColor: '#92400e',
        strokeOpacity: 0.85,
        strokeWeight: 1.5
      };
      if (typeof maps.Point === 'function') {
        altIcon.labelOrigin = new maps.Point(0, 2.6);
      }
      return altIcon;
    }
    const icon = {
      path: maps.SymbolPath.CIRCLE,
      scale: isFocused ? 9 : (isSecondary ? 5 : 7),
      fillColor: isFocused ? '#b91c1c' : (isSecondary ? '#64748b' : '#2563eb'),
      fillOpacity: 1,
      strokeColor: '#ffffff',
      strokeWeight: isFocused ? 2.5 : 2
    };
    if (typeof maps.Point === 'function') {
      // Rótulo abaixo do ponto, em coordenadas do símbolo.
      icon.labelOrigin = new maps.Point(0, 2.6);
    }
    return icon;
  }

  function pinLabelColors() {
    const doc = getDocument(deps);
    const theme = doc && doc.documentElement
      ? String(doc.documentElement.getAttribute('data-theme') || '')
      : '';
    // Texto + halo (CSS .gmaps-engine-pin-label) seguindo o tema, para
    // ler sobre satélite/atlas nos temas claro e escuro.
    return theme === 'dark'
      ? { text: '#f1f5f9', focused: '#fca5a5', alternative: '#fbbf24' }
      : { text: '#1f2937', focused: '#7f1d1d', alternative: '#92400e' };
  }

  function pinLabelPriority(entry, isFocused) {
    if (isFocused) return 100;
    const declared = Number(entry.pin && entry.pin.labelPriority);
    if (Number.isFinite(declared)) return declared;
    return entry.isAlternative ? 0 : 2;
  }

  /**
   * Quais rótulos cabem sem se sobrepor na projeção/zoom atuais.
   * Greedy por prioridade com grade espacial (showAllPins pode passar de
   * mil pinos). Sem projeção/zoom legível, devolve todos — o `idle`
   * recalcula assim que o mapa assenta.
   */
  function visiblePinLabels() {
    const named = markers.filter((entry) => entry.name);
    const visible = new Set();
    const g = google();
    let projection = null;
    let zoom = NaN;
    try {
      projection = map && typeof map.getProjection === 'function' ? map.getProjection() : null;
      zoom = map && typeof map.getZoom === 'function' ? Number(map.getZoom()) : NaN;
    } catch (err) { projection = null; }
    if (!g || !projection || typeof projection.fromLatLngToPoint !== 'function'
      || !Number.isFinite(zoom) || typeof g.maps.LatLng !== 'function') {
      named.forEach((entry) => visible.add(entry));
      return visible;
    }
    const scale = Math.pow(2, zoom);
    const ranked = named
      .map((entry, index) => {
        const isFocused = !entry.isAlternative
          && Boolean(pendingFocusedName) && entry.name === pendingFocusedName;
        return { entry, index, priority: pinLabelPriority(entry, isFocused) };
      })
      .sort((a, b) => (b.priority - a.priority) || (a.index - b.index));
    const cell = 96;
    const grid = new Map();
    for (const { entry } of ranked) {
      let point = null;
      try {
        point = projection.fromLatLngToPoint(
          new g.maps.LatLng(entry.position.lat, entry.position.lng)
        );
      } catch (err) { point = null; }
      if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
        visible.add(entry);
        continue;
      }
      const width = Math.min(190, entry.name.length * PIN_LABEL_CHAR_PX + 10);
      const box = {
        left: point.x * scale - width / 2,
        right: point.x * scale + width / 2,
        top: point.y * scale + 9,
        bottom: point.y * scale + 9 + PIN_LABEL_HEIGHT_PX
      };
      const cellX = Math.floor(((box.left + box.right) / 2) / cell);
      const cellY = Math.floor(((box.top + box.bottom) / 2) / cell);
      let collides = false;
      for (let dx = -2; dx <= 2 && !collides; dx += 1) {
        for (let dy = -2; dy <= 2 && !collides; dy += 1) {
          const placed = grid.get(`${cellX + dx}:${cellY + dy}`) || [];
          for (const other of placed) {
            if (box.left < other.right + 2 && box.right > other.left - 2
              && box.top < other.bottom + 2 && box.bottom > other.top - 2) {
              collides = true;
              break;
            }
          }
        }
      }
      if (collides) continue;
      visible.add(entry);
      const key = `${cellX}:${cellY}`;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(box);
    }
    return visible;
  }

  function applyPinStyles() {
    const g = google();
    if (!g) return;
    const dense = markers.filter((entry) => !entry.isAlternative).length > DENSE_PIN_LIMIT;
    const visibleLabels = visiblePinLabels();
    const colors = pinLabelColors();
    for (const entry of markers) {
      const isFocused = !entry.isAlternative
        && Boolean(pendingFocusedName) && entry.name === pendingFocusedName;
      const showLabel = Boolean(entry.name) && visibleLabels.has(entry);
      try {
        entry.marker.setIcon(pinIcon(g, isFocused, dense && !isFocused, entry.isAlternative));
        entry.marker.setZIndex(entry.isAlternative ? 320 : (isFocused ? 560 : 500));
        entry.marker.setLabel(showLabel ? {
          text: entry.name,
          color: entry.isAlternative
            ? colors.alternative
            : (isFocused ? colors.focused : colors.text),
          fontSize: entry.isAlternative ? '11px' : (isFocused ? '13px' : '12px'),
          fontWeight: isFocused ? '700' : '600',
          className: PIN_LABEL_CLASS
        } : null);
      } catch (err) { /* marcador já removido */ }
    }
  }

  function clearMarkers() {
    for (const entry of markers) {
      try { entry.marker.setMap(null); } catch (err) { /* noop */ }
    }
    markers = [];
  }

  function renderPins() {
    const g = google();
    clearMarkers();
    if (!map || !g) return 0;
    for (const pin of pendingPins) {
      const position = toLatLng(pin);
      if (!position) continue;
      const name = String((pin && pin.name) || '').trim();
      const isAlternative = Boolean(pin && pin.isAlternativeCandidate);
      const title = String((pin && pin.alternativeTitle) || '').trim() || name;
      const marker = new g.maps.Marker({
        map,
        position,
        title: title || undefined,
        clickable: true,
        opacity: isAlternative ? 0.9 : 1
      });
      const entry = { pin, name, position, marker, isAlternative };
      marker.addListener('click', () => {
        if (name) pendingFocusedName = name;
        applyPinStyles();
        if (opts.showInfoWindowOnClick && infoWindow) {
          infoWindow.setContent(
            `<div style="font:600 13px system-ui,sans-serif;color:#111827">${escapeHtml(title || 'Local')}</div>`
            + `<div style="font:12px system-ui,sans-serif;color:#4b5563">${position.lat.toFixed(5)}, ${position.lng.toFixed(5)}</div>`
          );
          infoWindow.open({ map, anchor: marker });
        }
        if (typeof opts.onPinClick === 'function') {
          try { opts.onPinClick(pin); } catch (err) { /* chamador não derruba o motor */ }
        }
      });
      markers.push(entry);
    }
    applyPinStyles();
    return markers.length;
  }

  // -- Sobreposição de atlas -------------------------------------------------

  function renderOverlay() {
    const g = google();
    if (groundOverlay) {
      try { groundOverlay.setMap(null); } catch (err) { /* noop */ }
      groundOverlay = null;
    }
    if (!map || !g || !pendingOverlay) return false;
    const bounds = toBounds(pendingOverlay.bounds);
    const url = String(pendingOverlay.url || '').trim();
    if (!bounds || !url) return false;
    const opacity = Number.isFinite(Number(pendingOverlay.opacity))
      ? Math.max(0, Math.min(1, Number(pendingOverlay.opacity)))
      : 1;
    groundOverlay = new g.maps.GroundOverlay(
      url,
      new g.maps.LatLngBounds(
        { lat: bounds.south, lng: bounds.west },
        { lat: bounds.north, lng: bounds.east }
      ),
      { opacity, clickable: false }
    );
    if (pendingOverlay.visible !== false) groundOverlay.setMap(map);
    return true;
  }

  // -- Câmera ----------------------------------------------------------------

  function getCamera() {
    if (!map) {
      if (!pendingCenter) return null;
      return {
        lat: pendingCenter.lat,
        lng: pendingCenter.lng,
        zoom: pendingZoom,
        mapType: pendingMapType,
        bounds: null,
        heading: 0,
        tilt: 0
      };
    }
    const center = toLatLng(map.getCenter && map.getCenter());
    return {
      lat: center ? center.lat : pendingCenter && pendingCenter.lat,
      lng: center ? center.lng : pendingCenter && pendingCenter.lng,
      zoom: typeof map.getZoom === 'function' ? map.getZoom() : pendingZoom,
      mapType: typeof map.getMapTypeId === 'function' ? map.getMapTypeId() : pendingMapType,
      bounds: toBounds(map.getBounds && map.getBounds()),
      heading: typeof map.getHeading === 'function' ? (map.getHeading() || 0) : 0,
      tilt: typeof map.getTilt === 'function' ? (map.getTilt() || 0) : 0
    };
  }

  // -- Serviços (rota / lugares / geocodificação) ----------------------------

  function guardService(units) {
    if (!map || !google()) return notReadyFailure();
    if (!isOnline(deps)) return failure('OFFLINE', 'Sem conexão com a internet para consultar o Google Maps.');
    const quota = checkQuota(deps, units);
    if (!quota.allowed) {
      return failure(quota.code || 'QUOTA_BLOCKED', quota.reason || 'Franquia do Google Maps indisponível.');
    }
    return null;
  }

  function routeSummary(result, travelMode) {
    const route = result && Array.isArray(result.routes) ? result.routes[0] : null;
    const leg = route && Array.isArray(route.legs) ? route.legs[0] : null;
    if (!route || !leg) return null;
    return {
      modo: travelMode,
      distanciaMetros: leg.distance ? Number(leg.distance.value) || 0 : 0,
      distanciaTexto: leg.distance ? String(leg.distance.text || '') : '',
      duracaoSegundos: leg.duration ? Number(leg.duration.value) || 0 : 0,
      duracaoTexto: leg.duration ? String(leg.duration.text || '') : '',
      resumo: String(route.summary || ''),
      origemEndereco: String(leg.start_address || ''),
      destinoEndereco: String(leg.end_address || ''),
      etapas: Array.isArray(leg.steps) ? leg.steps.length : 0
    };
  }

  function requestRoute(service, origin, destination, travelMode) {
    return new Promise((resolve) => {
      let settled = false;
      let timer = null;
      const done = (value) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(value);
      };
      timer = setTimeout(() => {
        if (settled) return;
        recordUsage(deps, 1); // pedido foi despachado, mesmo sem resposta
        done({ result: null, status: 'TIMEOUT' });
      }, 20_000);
      try {
        service.route({ origin, destination, travelMode }, (result, status) => {
          if (settled) return;
          recordUsage(deps, 1); // pedido despachado consome 1, mesmo sem rota
          done({ result, status: String(status || '') });
        });
      } catch (err) {
        done({ result: null, status: 'UNKNOWN_ERROR' });
      }
    });
  }


  /** Rota pelo endpoint REST de Directions, com a chave específica dele. */
  async function requestRouteRest(origin, destination, travelMode, apiKey) {
    const point = (value) => (typeof value === 'string' ? value : `${value.lat},${value.lng}`);
    const url = `${DIRECTIONS_URL}?origin=${encodeURIComponent(point(origin))}`
      + `&destination=${encodeURIComponent(point(destination))}`
      + `&mode=${travelMode === 'DRIVING' ? 'driving' : 'walking'}`
      + `&language=pt-BR&region=br&key=${encodeURIComponent(apiKey)}`;
    const { json, status } = await restStatusJson(deps, url);
    return { result: status === 'OK' ? json : null, status };
  }

  function clearRouteDrawing() {
    let had = false;
    if (directionsRenderer) {
      try { directionsRenderer.setMap(null); } catch (err) { /* noop */ }
      had = true;
    }
    if (directionsPolyline) {
      try { directionsPolyline.setMap(null); } catch (err) { /* noop */ }
      directionsPolyline = null;
      had = true;
    }
    return had;
  }

  /** Desenha a rota REST: polyline decodificada do `overview_polyline`. */
  function drawRestRoute(result) {
    const g = google();
    const route = result && Array.isArray(result.routes) ? result.routes[0] : null;
    if (!map || !g || !route || typeof g.maps.Polyline !== 'function') return false;
    let path = decodeEncodedPolyline(route.overview_polyline && route.overview_polyline.points);
    if (path.length < 2) {
      // Reserva: extremos das etapas da primeira perna.
      const leg = Array.isArray(route.legs) ? route.legs[0] : null;
      path = [];
      for (const step of (leg && Array.isArray(leg.steps) ? leg.steps : [])) {
        const start = toLatLng(step && step.start_location);
        const end = toLatLng(step && step.end_location);
        if (start && !path.length) path.push(start);
        if (end) path.push(end);
      }
    }
    if (path.length < 2) return false;
    clearRouteDrawing();
    directionsPolyline = new g.maps.Polyline({
      map,
      path,
      strokeColor: '#b91c1c',
      strokeWeight: 4,
      strokeOpacity: 0.9
    });
    // Mesmo enquadramento que o DirectionsRenderer faria no caminho JS.
    const bounds = route.bounds && toBounds({
      south: route.bounds.southwest && route.bounds.southwest.lat,
      west: route.bounds.southwest && route.bounds.southwest.lng,
      north: route.bounds.northeast && route.bounds.northeast.lat,
      east: route.bounds.northeast && route.bounds.northeast.lng
    });
    if (bounds) engine.fitBounds(bounds, 48);
    return true;
  }

  // -- API pública do motor ----------------------------------------------------

  async function initOnce(initOptions = {}) {
    const initOpts = initOptions && typeof initOptions === 'object' ? initOptions : {};
    destroyed = false;
    ensureAuthListener();

    const center = toLatLng(initOpts.center) || pendingCenter || { ...DEFAULT_CENTER };
    pendingCenter = center;
    pendingZoom = clampZoom(initOpts.zoom, pendingZoom);
    pendingMapType = normalizeMapType(initOpts.mapType, pendingMapType);

    if (map) {
      engine.setView(center.lat, center.lng, pendingZoom);
      engine.setMapType(pendingMapType);
      return { ok: true, jaCarregado: true, jaInicializado: true };
    }

    if (!resolveHost()) {
      return failure('NO_HOST', 'Elemento hospedeiro do mapa não encontrado.');
    }

    const loaded = await loadGoogleMapsApi(deps, timeoutMs);
    if (destroyed) return failure('DESTROYED', 'O mapa foi fechado durante o carregamento.');
    if (!loaded.ok) return loaded;

    const g = google();
    if (!g) return failure('LOAD_INCOMPLETE', 'O Google Maps carregou de forma incompleta. Tente de novo.');

    try {
      map = new g.maps.Map(host, {
        center,
        zoom: pendingZoom,
        mapTypeId: pendingMapType,
        mapTypeControl: false,
        fullscreenControl: false,
        streetViewControl: true,
        zoomControl: true,
        scaleControl: true,
        rotateControl: false,
        clickableIcons: false,
        gestureHandling: 'greedy',
        keyboardShortcuts: false,
        tilt: 0
      });
    } catch (err) {
      map = null;
      return failure('MAP_CREATE_ERROR', 'Não foi possível criar o Google Maps neste aparelho.');
    }

    infoWindow = typeof g.maps.InfoWindow === 'function' ? new g.maps.InfoWindow() : null;

    map.addListener('click', (event) => {
      const position = event && toLatLng(event.latLng);
      if (position && typeof opts.onMapClick === 'function') {
        try { opts.onMapClick(position); } catch (err) { /* noop */ }
      }
    });
    map.addListener('idle', () => {
      const camera = getCamera();
      if (camera) {
        pendingCenter = { lat: camera.lat, lng: camera.lng };
        pendingZoom = clampZoom(camera.zoom, pendingZoom);
        pendingMapType = normalizeMapType(camera.mapType, pendingMapType);
      }
      // Zoom assentou: nomes que colidiam voltam/somem conforme o espaço.
      applyPinStyles();
      if (typeof opts.onCameraChanged === 'function' && camera) {
        try { opts.onCameraChanged(camera); } catch (err) { /* noop */ }
      }
    });

    currentPanorama();
    renderPins();
    renderOverlay();
    return { ok: true, jaCarregado: Boolean(loaded.jaCarregado), jaInicializado: false };
  }

  const engine = {
    /**
     * Carrega a API (se preciso) e cria o mapa no hospedeiro.
     * Nunca lança: devolve `{ ok: true, jaCarregado }` ou `{ ok: false, code, reason }`
     * para o chamador cair no Leaflet.
     */
    init(initOptions = {}) {
      // Chamadas simultâneas compartilham a mesma inicialização (um só mapa).
      if (initPromise) return initPromise;
      initPromise = initOnce(initOptions).finally(() => { initPromise = null; });
      return initPromise;
    },

    isReady() {
      return Boolean(map) && !destroyed;
    },

    /** Escape hatch: instância crua `google.maps.Map` (ou null). */
    getMap() {
      return map;
    },

    /** Recalcula o tamanho após abrir modal/trocar orientação. */
    resize() {
      const g = google();
      if (!map || !g || !g.maps.event || typeof g.maps.event.trigger !== 'function') return false;
      g.maps.event.trigger(map, 'resize');
      return true;
    },

    setMapType(mapType) {
      const type = normalizeMapType(mapType, '');
      if (!type) return false;
      pendingMapType = type;
      if (map && typeof map.setMapTypeId === 'function') map.setMapTypeId(type);
      return true;
    },

    /** Aceita setView(lat, lng, zoom?) ou setView({lat, lng, zoom?}). */
    setView(latOrCenter, lng, zoom) {
      let center = null;
      let nextZoom = zoom;
      if (latOrCenter && typeof latOrCenter === 'object') {
        center = toLatLng(latOrCenter);
        if (nextZoom === undefined) nextZoom = latOrCenter.zoom;
      } else {
        center = toLatLng({ lat: latOrCenter, lng });
      }
      if (!center) return false;
      pendingCenter = center;
      if (nextZoom !== undefined) pendingZoom = clampZoom(nextZoom, pendingZoom);
      if (map) {
        if (typeof map.panTo === 'function') map.panTo(center);
        else if (typeof map.setCenter === 'function') map.setCenter(center);
        if (nextZoom !== undefined && typeof map.setZoom === 'function') map.setZoom(pendingZoom);
      }
      return true;
    },

    /** bounds: {south, west, north, east}; padding: número ou objeto do Google. */
    fitBounds(bounds, padding = 24) {
      const normalized = toBounds(bounds);
      if (!normalized) return false;
      if (!map) {
        pendingCenter = {
          lat: (normalized.south + normalized.north) / 2,
          lng: (normalized.west + normalized.east) / 2
        };
        return true;
      }
      const g = google();
      const latLngBounds = g && typeof g.maps.LatLngBounds === 'function'
        ? new g.maps.LatLngBounds(
          { lat: normalized.south, lng: normalized.west },
          { lat: normalized.north, lng: normalized.east }
        )
        : normalized;
      map.fitBounds(latLngBounds, padding);
      return true;
    },

    getCamera,

    /**
     * Substitui os pinos. `pins`: [{name, lat, lng, ...}] (objeto original é
     * devolvido em onPinClick). Todos ganham nome permanente com
     * declutter por colisão; `labelPriority` maior mantém o nome quando
     * dois se sobreporiam (focado sempre vence). Pino com
     * `isAlternativeCandidate: true` é desenhado menor/translúcido, com
     * nome menor em âmbar e `alternativeTitle` no título.
     * `focusedName`: nome do pino em destaque (ou o próprio pino).
     * Devolve quantos pinos foram desenhados.
     */
    setPins(pins, focusedName) {
      pendingPins = Array.isArray(pins) ? pins.slice() : [];
      if (focusedName !== undefined) {
        pendingFocusedName = focusedName && typeof focusedName === 'object'
          ? String(focusedName.name || '').trim()
          : String(focusedName || '').trim();
      }
      if (!map) return pendingPins.filter((pin) => toLatLng(pin)).length;
      return renderPins();
    },

    /** Destaca um pino já desenhado, sem recriar marcadores. */
    setFocusedPin(focusedName) {
      pendingFocusedName = focusedName && typeof focusedName === 'object'
        ? String(focusedName.name || '').trim()
        : String(focusedName || '').trim();
      applyPinStyles();
      return Boolean(pendingFocusedName);
    },

    /**
     * Sobreposição de atlas via GroundOverlay.
     * `overlay`: {url, bounds: {south, west, north, east}, opacity?, visible?} ou null.
     */
    setOverlay(overlay) {
      if (!overlay) {
        pendingOverlay = null;
        return renderOverlay() || true;
      }
      const bounds = toBounds(overlay.bounds);
      const url = String(overlay.url || '').trim();
      if (!bounds || !url) return false;
      pendingOverlay = {
        url,
        bounds,
        opacity: Number.isFinite(Number(overlay.opacity))
          ? Math.max(0, Math.min(1, Number(overlay.opacity)))
          : 1,
        visible: overlay.visible !== false
      };
      if (!map) return true;
      return renderOverlay();
    },

    /** Ajusta a opacidade sem recriar (nem recarregar) a imagem do atlas. */
    setOverlayOpacity(opacity) {
      const value = Number(opacity);
      if (!Number.isFinite(value) || !pendingOverlay) return false;
      pendingOverlay.opacity = Math.max(0, Math.min(1, value));
      if (groundOverlay && typeof groundOverlay.setOpacity === 'function') {
        groundOverlay.setOpacity(pendingOverlay.opacity);
      }
      return true;
    },

    setOverlayVisible(visible) {
      if (!pendingOverlay) return false;
      pendingOverlay.visible = visible !== false;
      if (groundOverlay) groundOverlay.setMap(pendingOverlay.visible ? map : null);
      return true;
    },

    /**
     * Abre o Street View (panorama do próprio mapa) no ponto.
     * Sem consulta extra de franquia; se não houver imagem no local, o
     * próprio Google mostra o aviso dentro do panorama.
     * O panorama embutido é da biblioteca JS e usa a chave do `mapsJs` —
     * a chave específica de Street View é só para a foto estática, fora
     * daqui. Devolve `true` ou `{ ok: false, code, reason }` nomeando isso
     * (recusa de autenticação posterior cai no `onError`, também nomeando
     * o Maps JavaScript, e o chamador volta ao OpenStreetMap).
     */
    openStreetView(lat, lng, povOptions = {}) {
      const position = toLatLng(
        lat && typeof lat === 'object' ? lat : { lat, lng }
      );
      const unavailable = () => failure(
        'STREET_VIEW_UNAVAILABLE',
        'Street View embutido indisponível: ele usa a biblioteca e a chave do Maps JavaScript. '
        + 'Confira a chave específica dele em Configurações → Google Cloud e se a Maps JavaScript API '
        + 'está ativada no projeto dela (a chave específica de Street View vale só para a foto estática).'
      );
      if (!position) return failure('INVALID_POINTS', 'Informe um ponto válido para abrir o Street View.');
      const panorama = currentPanorama();
      if (!panorama) return unavailable();
      const pov = povOptions && typeof povOptions === 'object' ? povOptions : {};
      try {
        // Mesmo panorama sempre: reabrir só move a vista, nunca empilha outro.
        panorama.setPosition(position);
        panorama.setPov({
          heading: Number.isFinite(Number(pov.heading)) ? Number(pov.heading) : 0,
          pitch: Number.isFinite(Number(pov.pitch)) ? Number(pov.pitch) : 0
        });
        if (Number.isFinite(Number(pov.zoom)) && typeof panorama.setZoom === 'function') {
          panorama.setZoom(Number(pov.zoom));
        }
        if (!panoramaVisible(panorama)) panorama.setVisible(true);
        notifyStreetViewChanged(true);
        return true;
      } catch (err) {
        return unavailable();
      }
    },

    /** Fecha o panorama e volta ao mapa. Idempotente. */
    closeStreetView() {
      const panorama = currentPanorama();
      if (!panorama) {
        notifyStreetViewChanged(false);
        return false;
      }
      try {
        if (panoramaVisible(panorama) || streetViewVisible) panorama.setVisible(false);
        notifyStreetViewChanged(false);
        return true;
      } catch (err) {
        return false;
      }
    },

    isStreetViewOpen() {
      const panorama = currentPanorama();
      return panorama ? panoramaVisible(panorama) : streetViewVisible;
    },

    /**
     * Rota entre dois pontos ({lat, lng}, pino ou endereço em texto).
     * Padrão: a pé, 1 chamada de franquia, desenhando a rota no mapa.
     * Com `{ incluirCarro: true }`, pede também de carro (+1 chamada).
     * Chave específica de Directions diferente da do `mapsJs`: endpoint REST
     * com a chave dela e rota desenhada pela polyline decodificada; igual ou
     * ausente: DirectionsService da biblioteca JS (chave do mapa).
     * Devolve distância/duração/resumo no topo (a pé, ou de carro se só ela
     * existir) e o detalhe em `aPe` / `deCarro`.
     */
    async directionsBetween(origem, destino, routeOptions = {}) {
      const routeOpts = routeOptions && typeof routeOptions === 'object' ? routeOptions : {};
      const incluirCarro = routeOpts.incluirCarro === true;
      const units = incluirCarro ? 2 : 1;
      const blocked = guardService(units);
      if (blocked) return blocked;

      const toRequestPoint = (value) => {
        if (typeof value === 'string' && value.trim()) return value.trim();
        return toLatLng(value);
      };
      const origin = toRequestPoint(origem);
      const destination = toRequestPoint(destino);
      if (!origin || !destination) {
        return failure('INVALID_POINTS', 'Informe origem e destino válidos para traçar a rota.');
      }

      const g = google();
      const restKey = restKeyForResource(deps, 'directions');
      const viaRest = Boolean(restKey);
      if (!viaRest && typeof g.maps.DirectionsService !== 'function') {
        return failure('DIRECTIONS_UNAVAILABLE', 'Serviço de rotas do Google Maps indisponível.');
      }
      const service = viaRest ? null : new g.maps.DirectionsService();
      const travelMode = g.maps.TravelMode || { WALKING: 'WALKING', DRIVING: 'DRIVING' };
      const askRoute = (mode) => (viaRest
        ? requestRouteRest(origin, destination, mode, restKey)
        : requestRoute(service, origin, destination, mode));

      const walking = await askRoute(travelMode.WALKING);
      const aPe = walking.status === 'OK' ? routeSummary(walking.result, 'WALKING') : null;

      let driving = null;
      let deCarro = null;
      if (incluirCarro) {
        driving = await askRoute(travelMode.DRIVING);
        deCarro = driving.status === 'OK' ? routeSummary(driving.result, 'DRIVING') : null;
      }

      const chosen = aPe
        ? { summary: aPe, result: walking.result }
        : (deCarro ? { summary: deCarro, result: driving.result } : null);

      if (!chosen) {
        const status = walking.status !== 'OK' ? walking.status : (driving && driving.status);
        return {
          ...failure(status || 'UNKNOWN_ERROR', serviceStatusReason(status, 'Directions API', 'directions', viaRest)),
          aPe: null,
          deCarro: null,
          chamadasFranquia: units
        };
      }

      if (viaRest) {
        drawRestRoute(chosen.result);
      } else if (typeof g.maps.DirectionsRenderer === 'function') {
        if (directionsPolyline) clearRouteDrawing();
        if (!directionsRenderer) {
          directionsRenderer = new g.maps.DirectionsRenderer({
            suppressMarkers: true,
            polylineOptions: { strokeColor: '#b91c1c', strokeWeight: 4, strokeOpacity: 0.9 }
          });
        }
        directionsRenderer.setMap(map);
        directionsRenderer.setDirections(chosen.result);
      }

      return {
        ok: true,
        ...chosen.summary,
        aPe,
        deCarro,
        erroAPe: aPe ? '' : serviceStatusReason(walking.status, 'Directions API', 'directions', viaRest),
        erroDeCarro: !incluirCarro || deCarro
          ? ''
          : serviceStatusReason(driving && driving.status, 'Directions API', 'directions', viaRest),
        chamadasFranquia: units
      };
    },

    clearDirections() {
      return clearRouteDrawing();
    },

    /**
     * Lugares próximos (Places, 1 chamada de franquia, primeira página).
     * `raioMetros` é limitado a 10–50.000 m. Opções: {keyword, type}.
     * Chave específica de Places diferente da do `mapsJs`: nearbysearch REST
     * com a chave dela; igual ou ausente: PlacesService da biblioteca JS.
     */
    async searchNearbyPlaces(lat, lng, raioMetros = 1_000, placeOptions = {}) {
      const blocked = guardService(1);
      if (blocked) return blocked;
      const center = toLatLng(lat && typeof lat === 'object' ? lat : { lat, lng });
      if (!center) return failure('INVALID_POINTS', 'Informe um ponto válido para buscar lugares próximos.');
      const radius = Math.max(10, Math.min(50_000, Number(raioMetros) || 1_000));
      const placeOpts = placeOptions && typeof placeOptions === 'object' ? placeOptions : {};

      const restKey = restKeyForResource(deps, 'places');
      if (restKey) {
        let url = `${PLACES_NEARBY_URL}?location=${center.lat},${center.lng}`
          + `&radius=${radius}&language=pt-BR`;
        if (placeOpts.keyword) url += `&keyword=${encodeURIComponent(String(placeOpts.keyword))}`;
        if (placeOpts.type) url += `&type=${encodeURIComponent(String(placeOpts.type))}`;
        url += `&key=${encodeURIComponent(restKey)}`;
        const { json, status } = await restStatusJson(deps, url);
        if (status === 'ZERO_RESULTS') return { ok: true, lugares: [], chamadasFranquia: 1 };
        if (status !== 'OK') {
          return {
            ...failure(status, serviceStatusReason(status, 'Places API', 'places', true)),
            lugares: [],
            chamadasFranquia: 1
          };
        }
        const lugares = (Array.isArray(json.results) ? json.results : [])
          .map(mapPlace)
          .filter((place) => place.lat !== null && place.lng !== null);
        return { ok: true, lugares, chamadasFranquia: 1 };
      }

      const g = google();
      const PlacesService = g.maps.places && g.maps.places.PlacesService;
      if (typeof PlacesService !== 'function') {
        return failure('PLACES_UNAVAILABLE', 'Serviço de lugares do Google Maps indisponível.');
      }

      const request = { location: center, radius };
      if (placeOpts.keyword) request.keyword = String(placeOpts.keyword);
      if (placeOpts.type) request.type = String(placeOpts.type);

      return new Promise((resolve) => {
        let settled = false;
        let timer = null;
        const done = (value) => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          resolve(value);
        };
        timer = setTimeout(() => {
          if (settled) return;
          recordUsage(deps, 1);
          done({ ...failure('TIMEOUT', serviceStatusReason('TIMEOUT', 'Places API', 'places')), lugares: [], chamadasFranquia: 1 });
        }, 20_000);
        try {
          const service = new PlacesService(map);
          service.nearbySearch(request, (results, status) => {
            if (settled) return;
            recordUsage(deps, 1);
            const statusText = String(status || '');
            if (statusText === 'ZERO_RESULTS') {
              done({ ok: true, lugares: [], chamadasFranquia: 1 });
              return;
            }
            if (statusText !== 'OK') {
              done({
                ...failure(statusText || 'UNKNOWN_ERROR', serviceStatusReason(statusText, 'Places API', 'places')),
                lugares: [],
                chamadasFranquia: 1
              });
              return;
            }
            const lugares = (Array.isArray(results) ? results : [])
              .map(mapPlace)
              .filter((place) => place.lat !== null && place.lng !== null);
            done({ ok: true, lugares, chamadasFranquia: 1 });
          });
        } catch (err) {
          done(failure('PLACES_ERROR', 'Não foi possível buscar lugares próximos no Google Maps.'));
        }
      });
    },

    /**
     * Endereço moderno do ponto (Geocoder, 1 chamada de franquia).
     * Devolve `enderecoFormatado`, `placeId`, `componentes` e `resultados`.
     * Chave específica de Geocoding diferente da do `mapsJs`: geocode REST
     * (reverso) com a chave dela; igual ou ausente: Geocoder da biblioteca JS.
     */
    async reverseGeocode(lat, lng) {
      const blocked = guardService(1);
      if (blocked) return blocked;
      const position = toLatLng(lat && typeof lat === 'object' ? lat : { lat, lng });
      if (!position) return failure('INVALID_POINTS', 'Informe um ponto válido para identificar o endereço.');

      const restKey = restKeyForResource(deps, 'geocoding');
      if (restKey) {
        const url = `${GEOCODING_URL}?latlng=${position.lat},${position.lng}`
          + `&language=pt-BR&key=${encodeURIComponent(restKey)}`;
        const { json, status } = await restStatusJson(deps, url);
        const results = json && Array.isArray(json.results) ? json.results : [];
        if (status !== 'OK' || !results.length) {
          return {
            ...failure(
              status,
              status === 'ZERO_RESULTS'
                ? 'Nenhum endereço moderno encontrado neste ponto.'
                : serviceStatusReason(status, 'Geocoding API', 'geocoding', true)
            ),
            chamadasFranquia: 1
          };
        }
        const mapped = results.map(mapGeocodeResult);
        return {
          ok: true,
          enderecoFormatado: mapped[0].enderecoFormatado,
          placeId: mapped[0].placeId,
          componentes: mapped[0].componentes,
          resultados: mapped,
          chamadasFranquia: 1
        };
      }

      const g = google();
      if (typeof g.maps.Geocoder !== 'function') {
        return failure('GEOCODER_UNAVAILABLE', 'Serviço de endereços do Google Maps indisponível.');
      }

      return new Promise((resolve) => {
        let settled = false;
        let timer = null;
        const done = (value) => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          resolve(value);
        };
        timer = setTimeout(() => {
          if (settled) return;
          recordUsage(deps, 1);
          done({ ...failure('TIMEOUT', serviceStatusReason('TIMEOUT', 'Geocoding API', 'geocoding')), chamadasFranquia: 1 });
        }, 20_000);
        try {
          const geocoder = new g.maps.Geocoder();
          geocoder.geocode({ location: position }, (results, status) => {
            if (settled) return;
            recordUsage(deps, 1);
            const statusText = String(status || '');
            if (statusText !== 'OK' || !Array.isArray(results) || !results.length) {
              done({
                ...failure(
                  statusText || 'UNKNOWN_ERROR',
                  statusText === 'ZERO_RESULTS'
                    ? 'Nenhum endereço moderno encontrado neste ponto.'
                    : serviceStatusReason(statusText, 'Geocoding API', 'geocoding')
                ),
                chamadasFranquia: 1
              });
              return;
            }
            const mapped = results.map(mapGeocodeResult);
            done({
              ok: true,
              enderecoFormatado: mapped[0].enderecoFormatado,
              placeId: mapped[0].placeId,
              componentes: mapped[0].componentes,
              resultados: mapped,
              chamadasFranquia: 1
            });
          });
        } catch (err) {
          done(failure('GEOCODER_ERROR', 'Não foi possível identificar o endereço deste ponto.'));
        }
      });
    },

    /**
     * Desmonta mapa, pinos, sobreposição e rota. Idempotente.
     * Pinos/sobreposição/câmera pendentes são mantidos para um novo `init()`
     * no mesmo hospedeiro (sem novo consumo de franquia de carregamento).
     */
    destroy() {
      destroyed = true;
      engine.closeStreetView();
      streetViewVisible = false;
      streetViewPanorama = null;
      streetViewListener = null;
      clearMarkers();
      if (groundOverlay) {
        try { groundOverlay.setMap(null); } catch (err) { /* noop */ }
        groundOverlay = null;
      }
      clearRouteDrawing();
      directionsRenderer = null;
      if (infoWindow) {
        try { infoWindow.close(); } catch (err) { /* noop */ }
        infoWindow = null;
      }
      const g = google();
      if (map && g && g.maps.event && typeof g.maps.event.clearInstanceListeners === 'function') {
        try { g.maps.event.clearInstanceListeners(map); } catch (err) { /* noop */ }
      }
      map = null;
      if (host) {
        try { host.innerHTML = ''; } catch (err) { /* hospedeiro falso/sem DOM */ }
      }
    }
  };

  // Falha de autenticação depois do mapa aberto: avisa o chamador cair no Leaflet.
  const onAuthFailure = () => {
    if (typeof opts.onError === 'function') {
      try {
        opts.onError(failure('AUTH_FAILED', MAPS_JS_DENIED_REASON));
      } catch (err) { /* noop */ }
    }
  };
  function ensureAuthListener() {
    if (authListenerActive) return;
    authListenerActive = true;
    authFailureListeners.add(onAuthFailure);
  }
  ensureAuthListener();
  const originalDestroy = engine.destroy;
  engine.destroy = () => {
    authListenerActive = false;
    authFailureListeners.delete(onAuthFailure);
    originalDestroy();
  };

  return engine;
}

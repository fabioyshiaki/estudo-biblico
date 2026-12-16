/**
 * Motor Google Maps interativo reutilizável (Maps JavaScript API).
 *
 * Responsabilidade única: carregar a API uma única vez, desenhar mapa/pinos/
 * sobreposição de atlas e oferecer Street View, rotas, lugares próximos e
 * geocodificação reversa. NÃO conhece o modal de mapas nem o Leaflet: quem
 * chama decide a interface e cai para o Leaflet quando `init()` (ou
 * `isGoogleMapsAvailable()`) devolver `{ ok: false, reason }` em pt-BR.
 *
 * Chave e franquia:
 * - A chave vem SOMENTE de `resolveGooglePublicApiKey({ allowFreeFallback: false })`
 *   (chave salva no aparelho). Nunca é gravada em log, erro ou retorno.
 * - Franquia local `maps` (9.500/mês, trava em 95%): 1 chamada por
 *   carregamento bem-sucedido da API (reuso não consome), 1 por pedido de
 *   rota/lugares/geocodificação despachado. Ver `checkGoogleCloudServiceQuota`
 *   e `recordGoogleCloudServiceUsage` em `../ai/google-cloud-auth.js`.
 * - Sem chave, sem internet, serviço desativado ou franquia esgotada:
 *   nada lança exceção; os métodos assíncronos devolvem `{ ok: false, code, reason }`.
 *
 * Rótulo dos pinos: `google.maps.Marker` clássico (sem `mapId`, que o
 * AdvancedMarker exigiria) com `label` do nome. Para realçar o texto sobre
 * satélite/atlas, o chamador pode estilizar `.gmaps-engine-pin-label`
 * (ex.: `text-shadow` branco). Com mais de 12 pinos, só o focado mantém
 * rótulo permanente (mesma regra de densidade do mapa Leaflet atual);
 * os demais continuam com `title` e clique.
 *
 * APIs a ativar no projeto da chave salva: Maps JavaScript API, Places API,
 * Directions API e Geocoding API (Street View vem com a Maps JavaScript API).
 */

import {
  checkGoogleCloudServiceQuota,
  recordGoogleCloudServiceUsage,
  resolveGooglePublicApiKey
} from '../ai/google-cloud-auth.js';

export const GOOGLE_MAPS_MAP_TYPES = Object.freeze([
  'roadmap',
  'hybrid',
  'terrain',
  'satellite'
]);

const MAPS_JS_URL = 'https://maps.googleapis.com/maps/api/js';
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_CENTER = Object.freeze({ lat: 31.7767, lng: 35.2353 }); // Jerusalém
const DEFAULT_ZOOM = 7;
const DEFAULT_MAP_TYPE = 'hybrid';
const DENSE_PIN_LIMIT = 12;
const PIN_LABEL_CLASS = 'gmaps-engine-pin-label';

// Estado do carregador (módulo): a Maps JS API só pode entrar uma vez por página.
let loadPromise = null;
let apiLoaded = false;
let authFailed = false;
let authFailedKeyFingerprint = '';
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

function resolveApiKey(deps) {
  try {
    const fn = deps && typeof deps.resolveApiKey === 'function'
      ? deps.resolveApiKey
      : () => resolveGooglePublicApiKey({ allowFreeFallback: false });
    const resolved = fn() || {};
    return typeof resolved === 'string' ? resolved : String(resolved.apiKey || '');
  } catch (err) {
    return '';
  }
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
    return { ok: false, code: 'AUTH_FAILED', reason: 'O Google recusou a chave salva para o Maps. Confira a chave e as APIs ativadas no Google Cloud.', jaCarregado, franquia: null };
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
    return { ok: false, code: 'NO_API_KEY', reason: 'Configure a chave de API do Google Cloud em Configurações → IA para usar o Google Maps.', jaCarregado, franquia: null };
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
      finish(failure(
      'AUTH_FAILED',
      'O Google recusou a chave salva para o Maps. Confira a chave, o faturamento e se a Maps JavaScript API está ativada.'
      ));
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

function serviceStatusReason(status, apiLabel) {
  switch (String(status || '')) {
    case 'ZERO_RESULTS': return 'Nenhum resultado encontrado para este pedido.';
    case 'NOT_FOUND': return 'Um dos pontos informados não foi encontrado.';
    case 'INVALID_REQUEST': return 'Pedido inválido para o Google Maps.';
    case 'OVER_QUERY_LIMIT': return 'Limite de consultas do Google Maps atingido. Tente mais tarde.';
    case 'REQUEST_DENIED':
      return `O Google recusou o pedido. Ative a ${apiLabel} no Google Cloud Console para a chave salva.`;
    case 'MAX_WAYPOINTS_EXCEEDED': return 'Pontos demais neste pedido de rota.';
    case 'UNKNOWN_ERROR': return 'O Google Maps respondeu com erro temporário. Tente de novo.';
    case 'TIMEOUT': return 'O Google Maps demorou demais para responder. Verifique a conexão e tente de novo.';
    default: return 'O Google Maps não conseguiu concluir o pedido. Tente de novo.';
  }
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
  let groundOverlay = null;
  let markers = []; // [{ pin, name, position, marker }]
  let destroyed = false;
  let initPromise = null;
  let authListenerActive = false;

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

  // -- Pinos ---------------------------------------------------------------

  function pinIcon(g, isFocused, isSecondary) {
    const maps = g.maps;
    if (!maps.SymbolPath || typeof maps.SymbolPath.CIRCLE === 'undefined') return undefined;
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

  function applyPinStyles() {
    const g = google();
    if (!g) return;
    const dense = markers.length > DENSE_PIN_LIMIT;
    for (const entry of markers) {
      const isFocused = Boolean(pendingFocusedName) && entry.name === pendingFocusedName;
      const showLabel = Boolean(entry.name) && (!dense || isFocused);
      try {
        entry.marker.setIcon(pinIcon(g, isFocused, dense && !isFocused));
        entry.marker.setZIndex(isFocused ? 560 : 500);
        entry.marker.setLabel(showLabel ? {
          text: entry.name,
          color: isFocused ? '#7f1d1d' : '#1f2937',
          fontSize: isFocused ? '13px' : '12px',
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
      const marker = new g.maps.Marker({
        map,
        position,
        title: name || undefined,
        clickable: true
      });
      const entry = { pin, name, position, marker };
      marker.addListener('click', () => {
        if (name) pendingFocusedName = name;
        applyPinStyles();
        if (opts.showInfoWindowOnClick && infoWindow) {
          infoWindow.setContent(
            `<div style="font:600 13px system-ui,sans-serif;color:#111827">${escapeHtml(name || 'Local')}</div>`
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
      if (typeof opts.onCameraChanged === 'function' && camera) {
        try { opts.onCameraChanged(camera); } catch (err) { /* noop */ }
      }
    });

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
     * devolvido em onPinClick). `focusedName`: nome do pino em destaque
     * (ou o próprio pino). Devolve quantos pinos foram desenhados.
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
     */
    openStreetView(lat, lng, povOptions = {}) {
      const position = toLatLng(
        lat && typeof lat === 'object' ? lat : { lat, lng }
      );
      if (!map || !position || typeof map.getStreetView !== 'function') return false;
      const panorama = map.getStreetView();
      if (!panorama) return false;
      const pov = povOptions && typeof povOptions === 'object' ? povOptions : {};
      try {
        panorama.setPosition(position);
        panorama.setPov({
          heading: Number.isFinite(Number(pov.heading)) ? Number(pov.heading) : 0,
          pitch: Number.isFinite(Number(pov.pitch)) ? Number(pov.pitch) : 0
        });
        if (Number.isFinite(Number(pov.zoom)) && typeof panorama.setZoom === 'function') {
          panorama.setZoom(Number(pov.zoom));
        }
        panorama.setVisible(true);
        return true;
      } catch (err) {
        return false;
      }
    },

    closeStreetView() {
      if (!map || typeof map.getStreetView !== 'function') return false;
      const panorama = map.getStreetView();
      if (!panorama) return false;
      try {
        panorama.setVisible(false);
        return true;
      } catch (err) {
        return false;
      }
    },

    /**
     * Rota entre dois pontos ({lat, lng}, pino ou endereço em texto).
     * Padrão: a pé, 1 chamada de franquia, desenhando a rota no mapa.
     * Com `{ incluirCarro: true }`, pede também de carro (+1 chamada).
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
      if (typeof g.maps.DirectionsService !== 'function') {
        return failure('DIRECTIONS_UNAVAILABLE', 'Serviço de rotas do Google Maps indisponível.');
      }
      const service = new g.maps.DirectionsService();
      const travelMode = g.maps.TravelMode || { WALKING: 'WALKING', DRIVING: 'DRIVING' };

      const walking = await requestRoute(service, origin, destination, travelMode.WALKING);
      const aPe = walking.status === 'OK' ? routeSummary(walking.result, 'WALKING') : null;

      let driving = null;
      let deCarro = null;
      if (incluirCarro) {
        driving = await requestRoute(service, origin, destination, travelMode.DRIVING);
        deCarro = driving.status === 'OK' ? routeSummary(driving.result, 'DRIVING') : null;
      }

      const chosen = aPe
        ? { summary: aPe, result: walking.result }
        : (deCarro ? { summary: deCarro, result: driving.result } : null);

      if (!chosen) {
        const status = walking.status !== 'OK' ? walking.status : (driving && driving.status);
        return {
          ...failure(status || 'UNKNOWN_ERROR', serviceStatusReason(status, 'Directions API')),
          aPe: null,
          deCarro: null,
          chamadasFranquia: units
        };
      }

      if (typeof g.maps.DirectionsRenderer === 'function') {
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
        erroAPe: aPe ? '' : serviceStatusReason(walking.status, 'Directions API'),
        erroDeCarro: !incluirCarro || deCarro
          ? ''
          : serviceStatusReason(driving && driving.status, 'Directions API'),
        chamadasFranquia: units
      };
    },

    clearDirections() {
      if (!directionsRenderer) return false;
      try {
        directionsRenderer.setMap(null);
        return true;
      } catch (err) {
        return false;
      }
    },

    /**
     * Lugares próximos (Places, 1 chamada de franquia, primeira página).
     * `raioMetros` é limitado a 10–50.000 m. Opções: {keyword, type}.
     */
    async searchNearbyPlaces(lat, lng, raioMetros = 1_000, placeOptions = {}) {
      const blocked = guardService(1);
      if (blocked) return blocked;
      const center = toLatLng(lat && typeof lat === 'object' ? lat : { lat, lng });
      if (!center) return failure('INVALID_POINTS', 'Informe um ponto válido para buscar lugares próximos.');
      const radius = Math.max(10, Math.min(50_000, Number(raioMetros) || 1_000));
      const placeOpts = placeOptions && typeof placeOptions === 'object' ? placeOptions : {};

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
          done({ ...failure('TIMEOUT', serviceStatusReason('TIMEOUT', 'Places API')), lugares: [], chamadasFranquia: 1 });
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
                ...failure(statusText || 'UNKNOWN_ERROR', serviceStatusReason(statusText, 'Places API')),
                lugares: [],
                chamadasFranquia: 1
              });
              return;
            }
            const lugares = (Array.isArray(results) ? results : []).map((place) => {
              const position = place && place.geometry ? toLatLng(place.geometry.location) : null;
              let abertoAgora = null;
              try {
                if (place.opening_hours && typeof place.opening_hours.isOpen === 'function') {
                  abertoAgora = Boolean(place.opening_hours.isOpen());
                }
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
            }).filter((place) => place.lat !== null && place.lng !== null);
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
     */
    async reverseGeocode(lat, lng) {
      const blocked = guardService(1);
      if (blocked) return blocked;
      const position = toLatLng(lat && typeof lat === 'object' ? lat : { lat, lng });
      if (!position) return failure('INVALID_POINTS', 'Informe um ponto válido para identificar o endereço.');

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
          done({ ...failure('TIMEOUT', serviceStatusReason('TIMEOUT', 'Geocoding API')), chamadasFranquia: 1 });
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
                    : serviceStatusReason(statusText, 'Geocoding API')
                ),
                chamadasFranquia: 1
              });
              return;
            }
            const mapResult = (result) => ({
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
            });
            const mapped = results.map(mapResult);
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
      clearMarkers();
      if (groundOverlay) {
        try { groundOverlay.setMap(null); } catch (err) { /* noop */ }
        groundOverlay = null;
      }
      if (directionsRenderer) {
        try { directionsRenderer.setMap(null); } catch (err) { /* noop */ }
        directionsRenderer = null;
      }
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
        opts.onError(failure(
          'AUTH_FAILED',
          'O Google recusou a chave salva para o Maps. Confira a chave e as APIs ativadas no Google Cloud.'
        ));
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

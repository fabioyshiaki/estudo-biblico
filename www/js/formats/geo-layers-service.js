import { appLogger } from '../core/logger.js';
import {
  isOfflineCacheSupported,
  getCacheRecord,
  listCacheRecords,
  deleteCacheRecord,
  clearOfflineCache,
  getOfflineCacheStats,
  downloadAndCacheTextOrJson,
  downloadAndCacheBlob,
  getCachedBlobUrl,
  formatBytes
} from './offline-cache.js';

const PAUL_JOURNEYS_URL = 'data/paul-journeys.json';
const LINKED_PLACES_URL = 'data/geo-linked-places.json';
const PREF_GEO_LAYERS_KEY = 'estudo_biblico_geo_layers_prefs_v1';

const PKG_KEY_LPF_FULL = 'geo_pkg_theographic_lpf_full_v1';
const PKG_KEY_PLACES_RAW = 'geo_pkg_theographic_places_raw_v1';
const PKG_KEY_OPENBIBLE_GEOM = 'geo_pkg_openbible_geometries_v1';

export const GEO_DOWNLOAD_PACKAGES = [
  {
    id: 'lpf_full',
    cacheKey: PKG_KEY_LPF_FULL,
    title: 'Gazetteer Linked Places completo (GeoJSON)',
    subtitle: 'geo/bible-places.geojson — todas as feições, variantes de nomes por época, certeza das coordenadas e links arqueológicos (OpenBible / Pleiades / Wikidata).',
    approxSize: '~1,8 MB',
    parseAs: 'json',
    urls: [
      'https://raw.githubusercontent.com/robertrouse/theographic-bible-metadata/master/geo/bible-places.geojson',
      'https://raw.githubusercontent.com/robertrouse/theographic-bible-metadata/main/geo/bible-places.geojson'
    ]
  },
  {
    id: 'places_raw',
    cacheKey: PKG_KEY_PLACES_RAW,
    title: 'Metadados estendidos de locais (Theographic)',
    subtitle: 'json/places.json — notas históricas, período de existência (startYear/endYear), subtipos de feição e URIs arqueológicos (Pleiades / DARE / GeoNames).',
    approxSize: '~1,4 MB',
    parseAs: 'json',
    urls: [
      'https://raw.githubusercontent.com/robertrouse/theographic-bible-metadata/master/json/places.json',
      'https://raw.githubusercontent.com/robertrouse/theographic-bible-metadata/main/json/places.json'
    ]
  },
  {
    id: 'openbible_geom',
    cacheKey: PKG_KEY_OPENBIBLE_GEOM,
    title: 'Contornos reais de rios, mares e regiões (OpenBible)',
    subtitle: 'geometry.jsonl — polígonos e traçados reais de territórios, desertos, rios e mares bíblicos prontos para sobrepor no mapa.',
    approxSize: '~1,1 MB',
    parseAs: 'text',
    urls: [
      'https://raw.githubusercontent.com/openbibleinfo/Bible-Geocoding-Data/master/data/geometry.jsonl',
      'https://raw.githubusercontent.com/openbibleinfo/Bible-Geocoding-Data/main/data/geometry.jsonl'
    ]
  }
];

let paulLoadPromise = null;
let paulLoaded = false;
let paulJourneys = [];
let romanProvinces = [];
let romanRoads = [];
let paulSource = '';

let lpfLoadPromise = null;
let lpfLoaded = false;
let lpfSummary = null;
let lpfFullGeoJson = null;
let openBibleGeomGeoJson = null;
let placesRawByNormName = new Map();
let placesRawCount = 0;

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function stripPlaceQualifier(str) {
  return String(str || '')
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .replace(/\s+\d+$/g, '')
    .trim();
}

export function getSavedGeoLayersPrefs() {
  const defaults = {
    showProvinces: false,
    showRoads: false,
    showLinkedAreas: false,
    activeJourneyIds: []
  };
  try {
    const raw = window.localStorage.getItem(PREF_GEO_LAYERS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      showProvinces: Boolean(parsed && parsed.showProvinces),
      showRoads: Boolean(parsed && parsed.showRoads),
      showLinkedAreas: Boolean(parsed && parsed.showLinkedAreas),
      activeJourneyIds: Array.isArray(parsed && parsed.activeJourneyIds)
        ? parsed.activeJourneyIds.map((x) => String(x)).filter(Boolean)
        : []
    };
  } catch (err) {
    return defaults;
  }
}

export function saveGeoLayersPrefs(partial = {}) {
  const next = { ...getSavedGeoLayersPrefs(), ...partial };
  try {
    window.localStorage.setItem(PREF_GEO_LAYERS_KEY, JSON.stringify(next));
  } catch (err) {
    // Ignora erro de persistência
  }
  return next;
}

export function ensurePaulJourneysLoaded() {
  if (paulLoaded) return Promise.resolve(true);
  if (paulLoadPromise) return paulLoadPromise;
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return Promise.resolve(false);
  }

  paulLoadPromise = window.fetch(PAUL_JOURNEYS_URL)
    .then((resp) => (resp && resp.ok ? resp.json() : null))
    .then((payload) => {
      if (payload && Array.isArray(payload.journeys)) {
        paulJourneys = payload.journeys;
        romanProvinces = Array.isArray(payload.provinces) ? payload.provinces : [];
        romanRoads = Array.isArray(payload.roads) ? payload.roads : [];
        paulSource = String(payload.source || '').trim();
        paulLoaded = true;
      }
      return paulLoaded;
    })
    .catch((err) => {
      appLogger.warn('GEO_LAYERS', 'Falha ao carregar data/paul-journeys.json', err);
      return false;
    });

  return paulLoadPromise;
}

function indexRawPlacesLookup(rawList) {
  const map = new Map();
  const records = Array.isArray(rawList)
    ? rawList
    : (rawList && Array.isArray(rawList.records) ? rawList.records : []);

  let count = 0;
  for (const item of records) {
    if (!item || typeof item !== 'object') continue;
    const f = item.fields && typeof item.fields === 'object' ? item.fields : item;
    const title = String(f.displayTitle || f.esvName || f.kjvName || f.name || '').trim();
    if (!title) continue;
    count++;

    const compact = {
      title,
      esvName: String(f.esvName || '').trim(),
      kjvName: String(f.kjvName || '').trim(),
      featureType: String(f.featureType || '').trim(),
      featureSubType: String(f.featureSubType || '').trim(),
      precision: String(f.precision || '').trim(),
      comment: String(f.comment || f.notes || '').trim(),
      startYear: f.startYear ?? null,
      endYear: f.endYear ?? null,
      recogitoUri: String(f.recogitoUri || '').trim()
    };

    const keys = [title, compact.esvName, compact.kjvName, stripPlaceQualifier(title)]
      .map((k) => normalizeAscii(k))
      .filter(Boolean);
    for (const k of keys) {
      if (!map.has(k)) map.set(k, compact);
    }
  }

  placesRawByNormName = map;
  placesRawCount = count;
}

function convertOpenBibleGeometryJsonlToGeoJson(rawText) {
  const lines = String(rawText || '').split(/\r?\n/);
  const features = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (!obj || typeof obj !== 'object') continue;
      const geom = obj.geometry && obj.geometry.type
        ? obj.geometry
        : (obj.geojson && obj.geojson.type ? obj.geojson : null);
      if (!geom || !geom.type || geom.type === 'Point') continue;

      features.push({
        type: 'Feature',
        properties: {
          id: String(obj.id || ''),
          title: String(obj.name || obj.friendly_id || obj.id || 'Área bíblica').trim(),
          source: 'OpenBible.info'
        },
        geometry: geom
      });
    } catch (err) {
      // Ignora linhas inválidas
    }
  }

  return {
    type: 'FeatureCollection',
    source: 'OpenBible.info Geometry Data (CC-BY)',
    features
  };
}

export async function ensureLinkedPlacesLoaded({ forceCacheReload = false } = {}) {
  if (lpfLoaded && !forceCacheReload) return true;
  if (lpfLoadPromise && !forceCacheReload) return lpfLoadPromise;

  lpfLoadPromise = (async () => {
    // 1. Tenta carregar os pacotes já salvos no IndexedDB do dispositivo
    try {
      const [cachedLpf, cachedPlacesRaw, cachedObGeom] = await Promise.all([
        getCacheRecord(PKG_KEY_LPF_FULL),
        getCacheRecord(PKG_KEY_PLACES_RAW),
        getCacheRecord(PKG_KEY_OPENBIBLE_GEOM)
      ]);

      if (cachedLpf && cachedLpf.data && Array.isArray(cachedLpf.data.features)) {
        lpfFullGeoJson = cachedLpf.data;
      } else {
        lpfFullGeoJson = null;
      }

      if (cachedPlacesRaw && cachedPlacesRaw.data) {
        indexRawPlacesLookup(cachedPlacesRaw.data);
      } else {
        placesRawByNormName = new Map();
        placesRawCount = 0;
      }

      if (cachedObGeom && cachedObGeom.data && Array.isArray(cachedObGeom.data.features)) {
        openBibleGeomGeoJson = cachedObGeom.data;
      } else {
        openBibleGeomGeoJson = null;
      }
    } catch (err) {
      // Segue para o bundle embutido
    }

    // 2. Carrega o resumo leve embutido no build (sempre disponível offline)
    if (!lpfSummary && typeof window !== 'undefined' && typeof window.fetch === 'function') {
      try {
        const resp = await window.fetch(LINKED_PLACES_URL);
        if (resp && resp.ok) {
          lpfSummary = await resp.json();
        }
      } catch (err) {
        appLogger.warn('GEO_LAYERS', 'Falha ao carregar data/geo-linked-places.json', err);
      }
    }

    lpfLoaded = Boolean(lpfSummary || lpfFullGeoJson || openBibleGeomGeoJson);
    return lpfLoaded;
  })();

  return lpfLoadPromise;
}

export async function ensureAllGeoLayersLoaded() {
  const [okPaul, okLpf] = await Promise.all([
    ensurePaulJourneysLoaded(),
    ensureLinkedPlacesLoaded()
  ]);
  return Boolean(okPaul || okLpf);
}

export function getPaulJourneys() {
  return paulJourneys.slice();
}

export function getPaulJourneyById(journeyId) {
  const id = String(journeyId || '').trim();
  return paulJourneys.find((j) => j.id === id) || null;
}

export function getRomanProvinces() {
  return romanProvinces.slice();
}

export function getRomanRoads() {
  return romanRoads.slice();
}

/**
 * Devolve uma FeatureCollection GeoJSON com áreas/linhas bíblicas (polígonos de regiões,
 * trajetos de rios, contornos de mares) priorizando os pacotes completos baixados no dispositivo.
 */
export function getLinkedAreasFeatureCollection() {
  const features = [];

  if (openBibleGeomGeoJson && Array.isArray(openBibleGeomGeoJson.features)) {
    for (const f of openBibleGeomGeoJson.features) {
      if (f && f.geometry && f.geometry.type !== 'Point') {
        features.push(f);
      }
    }
  }

  if (lpfFullGeoJson && Array.isArray(lpfFullGeoJson.features)) {
    for (const f of lpfFullGeoJson.features) {
      if (f && f.geometry && f.geometry.type && f.geometry.type !== 'Point') {
        features.push(f);
      }
    }
  } else if (lpfSummary && Array.isArray(lpfSummary.nonPointFeatures)) {
    for (const item of lpfSummary.nonPointFeatures) {
      if (!item || !item.geometry) continue;
      features.push({
        type: 'Feature',
        properties: {
          title: item.title || '',
          featureType: item.featureType || '',
          source: 'Theographic Linked Places'
        },
        geometry: item.geometry
      });
    }
  }

  return {
    type: 'FeatureCollection',
    features
  };
}

/**
 * Retorna variantes históricas de nomes em diferentes épocas/idiomas (Linked Places Format)
 * para um local específico, consultando primeiro o GeoJSON completo baixado e depois o resumo do build.
 */
export function getHistoricalNameVariants(placeOrName) {
  const keys = new Set();
  const addKey = (val) => {
    const clean = String(val || '').trim();
    if (!clean) return;
    keys.add(clean.toLowerCase());
    keys.add(normalizeAscii(clean));
    keys.add(normalizeAscii(stripPlaceQualifier(clean)));
  };

  if (typeof placeOrName === 'string') {
    addKey(placeOrName);
  } else if (placeOrName && typeof placeOrName === 'object') {
    addKey(placeOrName.nameEn);
    addKey(placeOrName.originalName);
    addKey(placeOrName.name);
  }

  if (!keys.size) return [];

  // 1. Consulta o GeoJSON completo baixado (traz citações e idiomas completos)
  if (lpfFullGeoJson && Array.isArray(lpfFullGeoJson.features)) {
    for (const feat of lpfFullGeoJson.features) {
      const title = String((feat.properties && (feat.properties.title || feat.properties.name)) || '').trim();
      if (!title) continue;
      if (!keys.has(title.toLowerCase()) && !keys.has(normalizeAscii(title))) continue;

      const rawNames = Array.isArray(feat.names) ? feat.names : [];
      const out = [];
      const seen = new Set([normalizeAscii(title)]);
      for (const n of rawNames) {
        const label = typeof n === 'string' ? n.trim() : String((n && (n.toponym || n.name)) || '').trim();
        if (!label || seen.has(normalizeAscii(label))) continue;
        seen.add(normalizeAscii(label));
        out.push({
          name: label,
          lang: n && typeof n === 'object' && n.lang ? String(n.lang) : '',
          source: n && typeof n === 'object' && n.citation && n.citation.label ? String(n.citation.label) : ''
        });
      }
      if (out.length) return out.slice(0, 12);
    }
  }

  // 2. Consulta o índice compacto embutido no APK
  const mapObj = lpfSummary && lpfSummary.historicalVariants;
  if (mapObj && typeof mapObj === 'object') {
    for (const k of keys) {
      if (Array.isArray(mapObj[k]) && mapObj[k].length) {
        return mapObj[k].slice(0, 10);
      }
    }
  }

  return [];
}

/**
 * Retorna notas históricas e período de existência quando o pacote `places_raw` foi baixado.
 */
export function getPlaceExtendedMetadata(placeOrName) {
  if (!placesRawByNormName.size) return null;
  const candidates = typeof placeOrName === 'string'
    ? [placeOrName]
    : [
        placeOrName && placeOrName.nameEn,
        placeOrName && placeOrName.originalName,
        placeOrName && placeOrName.name
      ];

  for (const raw of candidates) {
    const norm = normalizeAscii(stripPlaceQualifier(raw));
    if (norm && placesRawByNormName.has(norm)) {
      return placesRawByNormName.get(norm);
    }
  }
  return null;
}

/**
 * Identifica em quais viagens missionárias de Paulo uma cidade/localidade aparece.
 */
export function findJourneysForPlace(placeOrName) {
  if (!paulJourneys.length || !placeOrName) return [];
  const targetKeys = new Set();
  const addKey = (val) => {
    const norm = normalizeAscii(stripPlaceQualifier(val));
    if (norm) targetKeys.add(norm);
  };

  if (typeof placeOrName === 'string') {
    addKey(placeOrName);
  } else if (typeof placeOrName === 'object') {
    addKey(placeOrName.name);
    addKey(placeOrName.nameEn);
    addKey(placeOrName.originalName);
    if (Array.isArray(placeOrName.aliases)) {
      for (const al of placeOrName.aliases) addKey(al);
    }
  }

  const hits = [];
  for (const journey of paulJourneys) {
    const matchedStops = [];
    for (const stop of journey.stops || []) {
      const sPt = normalizeAscii(stripPlaceQualifier(stop.name));
      const sEn = normalizeAscii(stripPlaceQualifier(stop.nameEn));
      if (targetKeys.has(sPt) || targetKeys.has(sEn)) {
        matchedStops.push(stop);
      }
    }
    if (matchedStops.length) {
      hits.push({
        journey,
        stops: matchedStops
      });
    }
  }
  return hits;
}

/**
 * Sugere automaticamente qual(is) viagem(ns) de Paulo correspondem ao livro/capítulo atual.
 */
export function findJourneysForChapter(book, chapter = 1) {
  const b = Number(book) || 0;
  const c = Number(chapter) || 0;
  if (!paulJourneys.length || !b) return [];

  if (b === 44) {
    if (c >= 13 && c <= 14) return [getPaulJourneyById('paul_1')].filter(Boolean);
    if (c >= 15 && c <= 18) return [getPaulJourneyById('paul_2')].filter(Boolean);
    if (c >= 19 && c <= 21) return [getPaulJourneyById('paul_3')].filter(Boolean);
    if (c >= 27 && c <= 28) return [getPaulJourneyById('paul_rome')].filter(Boolean);
  }
  if (b === 48) return [getPaulJourneyById('paul_1'), getPaulJourneyById('paul_2')].filter(Boolean);
  if (b === 52 || b === 53) return [getPaulJourneyById('paul_2')].filter(Boolean);
  if (b === 45 || b === 46 || b === 47) return [getPaulJourneyById('paul_3')].filter(Boolean);
  if (b === 49 || b === 50 || b === 51 || b === 57) return [getPaulJourneyById('paul_rome')].filter(Boolean);
  return [];
}

// ============================================================================
// GERENCIAMENTO DE DOWNLOADS E CACHE PERSISTENTE NO DISPOSITIVO (IndexedDB)
// ============================================================================

export async function getOfflinePackagesStatus() {
  const [records, stats] = await Promise.all([
    listCacheRecords(''),
    getOfflineCacheStats()
  ]);

  const byKey = new Map(records.map((r) => [r.key, r]));

  const packages = GEO_DOWNLOAD_PACKAGES.map((pkg) => {
    const saved = byKey.get(pkg.cacheKey) || null;
    return {
      ...pkg,
      downloaded: Boolean(saved),
      sizeBytes: saved ? saved.sizeBytes : 0,
      sizeLabel: saved ? formatBytes(saved.sizeBytes) : pkg.approxSize,
      savedAt: saved ? saved.savedAt : 0,
      meta: saved ? saved.meta : null
    };
  });

  const customGeoLayers = records.filter((r) => r.category === 'custom_geojson');
  const cachedMediaCount = (stats.byCategory.media && stats.byCategory.media.count) || 0;
  const cachedMediaBytes = (stats.byCategory.media && stats.byCategory.media.bytes) || 0;

  return {
    supported: isOfflineCacheSupported(),
    packages,
    customGeoLayers,
    cachedMediaCount,
    cachedMediaFormatted: formatBytes(cachedMediaBytes),
    totalBytes: stats.totalBytes,
    formattedTotal: stats.formattedTotal
  };
}

export async function downloadGeoPackage(packageId, { onProgress = null } = {}) {
  const pkg = GEO_DOWNLOAD_PACKAGES.find((p) => p.id === packageId);
  if (!pkg) {
    throw new Error(`Pacote desconhecido: ${packageId}`);
  }

  let transform = null;
  if (pkg.id === 'openbible_geom') {
    transform = (rawText) => convertOpenBibleGeometryJsonlToGeoJson(rawText);
  } else if (pkg.id === 'lpf_full') {
    transform = (jsonObj) => {
      if (!jsonObj || !Array.isArray(jsonObj.features)) {
        throw new Error('O arquivo baixado não é um GeoJSON FeatureCollection válido.');
      }
      return jsonObj;
    };
  }

  const res = await downloadAndCacheTextOrJson({
    key: pkg.cacheKey,
    category: 'geo_package',
    title: pkg.title,
    urls: pkg.urls,
    parseAs: pkg.parseAs,
    timeoutMs: 90000,
    onProgress,
    transform,
    meta: { packageId: pkg.id }
  });

  await ensureLinkedPlacesLoaded({ forceCacheReload: true });
  return res;
}

export async function removeGeoPackage(packageId) {
  const pkg = GEO_DOWNLOAD_PACKAGES.find((p) => p.id === packageId);
  if (!pkg) return false;
  const ok = await deleteCacheRecord(pkg.cacheKey);
  await ensureLinkedPlacesLoaded({ forceCacheReload: true });
  return ok;
}

/**
 * Permite baixar e guardar qualquer camada GeoJSON externa informada por URL
 * (ex.: polígonos adicionais do Viz.Bible, rotas ou mapas temáticos).
 */
export async function importCustomGeoJsonUrl(rawUrl, rawTitle = '', { onProgress = null } = {}) {
  const url = String(rawUrl || '').trim();
  if (!/^https?:\/\//i.test(url)) {
    throw new Error('Informe uma URL completa iniciada por https://');
  }

  const derivedTitle = String(rawTitle || '').trim() ||
    url.split('/').pop().replace(/\.(?:geo)?json(?:\?.*)?$/i, '') ||
    'Camada GeoJSON';
  const slug = normalizeAscii(derivedTitle).replace(/[^a-z0-9]+/g, '_').slice(0, 32) || 'layer';
  const key = `custom_geojson_${slug}_${Date.now().toString(36)}`;

  const res = await downloadAndCacheTextOrJson({
    key,
    category: 'custom_geojson',
    title: derivedTitle,
    url,
    parseAs: 'json',
    timeoutMs: 60000,
    onProgress,
    transform: (parsed) => {
      if (!parsed || typeof parsed !== 'object' || (!Array.isArray(parsed.features) && !parsed.type)) {
        throw new Error('O arquivo não possui estrutura GeoJSON válida.');
      }
      return parsed;
    },
    meta: { custom: true }
  });

  return res;
}

export async function getCustomGeoJsonData(key) {
  const rec = await getCacheRecord(key);
  return rec ? rec.data : null;
}

export async function removeCustomGeoJsonLayer(key) {
  return deleteCacheRecord(key);
}

/**
 * Salva uma imagem/foto externa (ou miniatura) no armazenamento local offline.
 */
export async function cacheExternalImage(url, title = '') {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) return '';
  const key = `media_img_${normalizeAscii(cleanUrl).replace(/[^a-z0-9]+/g, '_').slice(0, 64)}`;
  const existing = await getCachedBlobUrl(key);
  if (existing) return existing;

  await downloadAndCacheBlob({
    key,
    category: 'media',
    title: title || cleanUrl,
    url: cleanUrl
  });
  return getCachedBlobUrl(key);
}

export async function clearAllOfflineGeoData() {
  const ok = await clearOfflineCache('');
  lpfFullGeoJson = null;
  openBibleGeomGeoJson = null;
  placesRawByNormName = new Map();
  placesRawCount = 0;
  return ok;
}

export function getGeoLayersStats() {
  const areasCount = getLinkedAreasFeatureCollection().features.length;
  return {
    paulLoaded,
    journeysCount: paulJourneys.length,
    provincesCount: romanProvinces.length,
    roadsCount: romanRoads.length,
    lpfLoaded,
    lpfFullCached: Boolean(lpfFullGeoJson),
    lpfTotalFeatures: lpfFullGeoJson
      ? lpfFullGeoJson.features.length
      : Number(lpfSummary && lpfSummary.totalFeatures) || 0,
    openBibleGeomCached: Boolean(openBibleGeomGeoJson),
    placesRawCount,
    areasCount,
    source: paulSource
  };
}

// Pré-carrega as camadas embutidas em segundo plano ao iniciar o aplicativo
if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
  ensureAllGeoLayersLoaded().catch(() => {});
}

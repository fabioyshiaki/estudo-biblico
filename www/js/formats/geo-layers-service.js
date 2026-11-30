import { appLogger } from '../core/logger.js';
import {
  isOfflineCacheSupported,
  getCacheRecord,
  hasCacheRecord,
  listCacheRecords,
  deleteCacheRecord,
  clearOfflineCache,
  getOfflineCacheStats,
  downloadAndCacheTextOrJson,
  downloadAndCacheBlob,
  getCachedBlobUrl,
  formatBytes
} from './offline-cache.js';

const JOURNEYS_DATA_URL = 'data/paul-journeys.json';
const LINKED_PLACES_URL = 'data/geo-linked-places.json';
const WATER_BODIES_URL = 'data/bible-water-bodies.json';
const OPENBIBLE_PHOTOS_URL = 'data/openbible-photos.json';
const PREF_GEO_LAYERS_KEY = 'estudo_biblico_geo_layers_prefs_v1';

const PKG_KEY_LPF_FULL = 'geo_pkg_theographic_lpf_full_v1';
const PKG_KEY_PLACES_RAW = 'geo_pkg_theographic_places_raw_v1';
const PKG_KEY_OPENBIBLE_SOURCES = 'geo_pkg_openbible_sources_v1';

// Hidrografia bíblica curada embutida como contingência imediata (GeoJSON [lng, lat])
// Caso o arquivo data/bible-water-bodies.json ainda esteja vazio ou inacessível, os rios e mares funcionam na hora.
const FALLBACK_WATER_FEATURES = [
  {
    type: 'Feature',
    properties: { title: 'Mar da Galileia (Genesaré / Quinerete)', nameEn: 'Sea of Galilee', featureType: 'sea', kind: 'water', note: 'Lago de água doce na Galileia (c. 21 km × 13 km), centro do ministério de Jesus.' },
    geometry: {
      type: 'Polygon',
      coordinates: [[[35.565, 32.893], [35.612, 32.891], [35.642, 32.852], [35.646, 32.796], [35.635, 32.742], [35.596, 32.705], [35.568, 32.708], [35.553, 32.749], [35.534, 32.796], [35.518, 32.838], [35.538, 32.874], [35.565, 32.893]]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Mar Morto (Mar Salgado)', nameEn: 'Dead Sea', featureType: 'sea', kind: 'water', note: 'Ponto mais baixo da superfície terrestre (c. -430 m), limite oriental de Judá.' },
    geometry: {
      type: 'Polygon',
      coordinates: [[[35.485, 31.766], [35.566, 31.756], [35.588, 31.662], [35.576, 31.540], [35.552, 31.425], [35.536, 31.300], [35.472, 31.268], [35.488, 31.148], [35.424, 31.048], [35.366, 31.086], [35.374, 31.242], [35.388, 31.420], [35.412, 31.568], [35.448, 31.695], [35.485, 31.766]]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Águas de Merom (Lago Hulé)', nameEn: 'Waters of Merom', featureType: 'sea', kind: 'water', note: 'Vale lacustre ao norte do Mar da Galileia ligado à campanha do norte de Josué (Js 11:5–7).' },
    geometry: {
      type: 'Polygon',
      coordinates: [[[35.592, 33.092], [35.626, 33.090], [35.632, 33.058], [35.608, 33.046], [35.586, 33.066], [35.592, 33.092]]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Mar Vermelho (Golfos de Suez e Ácaba)', nameEn: 'Red Sea', featureType: 'sea', kind: 'water', note: 'Braços setentrionais do Mar Vermelho ladeando a Península do Sinai (Êx 14–15; 1Rs 9:26).' },
    geometry: {
      type: 'MultiPolygon',
      coordinates: [
        [[[32.51, 29.97], [32.60, 29.94], [32.78, 29.40], [33.14, 28.88], [33.55, 28.35], [34.15, 27.72], [34.55, 27.60], [34.48, 28.08], [34.68, 28.58], [34.86, 29.10], [34.98, 29.55], [34.92, 29.56], [34.72, 29.12], [34.50, 28.60], [34.34, 28.02], [34.04, 27.78], [33.70, 27.86], [33.24, 28.48], [32.82, 29.12], [32.52, 29.68], [32.51, 29.97]]]
      ]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Jordão', nameEn: 'Jordan River', featureType: 'river', kind: 'water', note: 'Principal rio de Israel, das nascentes do Hermom até o Mar Morto (Js 3; 2Rs 5; Mt 3).' },
    geometry: {
      type: 'LineString',
      coordinates: [[35.652, 33.248], [35.616, 33.130], [35.612, 33.035], [35.622, 32.948], [35.605, 32.892], [35.572, 32.710], [35.565, 32.620], [35.558, 32.510], [35.552, 32.390], [35.564, 32.265], [35.554, 32.140], [35.542, 32.010], [35.548, 31.880], [35.546, 31.766]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Jarmuque', nameEn: 'Yarmouk River', featureType: 'river', kind: 'water', note: 'Principal afluente oriental do rio Jordão, entre Basã e Gileade.' },
    geometry: {
      type: 'LineString',
      coordinates: [[36.120, 32.735], [35.920, 32.720], [35.750, 32.695], [35.635, 32.665], [35.565, 32.638]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Jaboque', nameEn: 'Jabbok River', featureType: 'river', kind: 'water', note: 'Afluente oriental do Jordão onde Jacó lutou com o anjo em Peniel (Gn 32:22).' },
    geometry: {
      type: 'LineString',
      coordinates: [[35.980, 32.010], [35.995, 32.140], [35.850, 32.195], [35.680, 32.185], [35.556, 32.105]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Arnom', nameEn: 'Arnon River', featureType: 'river', kind: 'water', note: 'Profundo cânion a leste do Mar Morto que separava Moabe dos amorreus (Nm 21:13; Dt 2:24).' },
    geometry: {
      type: 'LineString',
      coordinates: [[36.020, 31.340], [35.860, 31.420], [35.720, 31.455], [35.566, 31.465]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Quisom', nameEn: 'Kishon River', featureType: 'river', kind: 'water', note: 'Atravessa o vale de Jezreel junto ao Monte Carmelo (Jz 4–5; 1Rs 18:40).' },
    geometry: {
      type: 'LineString',
      coordinates: [[35.340, 32.545], [35.230, 32.630], [35.125, 32.715], [35.035, 32.812]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Ribeiro de Cedrom', nameEn: 'Kidron Valley', featureType: 'river', kind: 'water', note: 'Vale torrencial entre Jerusalém e o Monte das Oliveiras descendo até o Mar Morto (2Sm 15:23; Jo 18:1).' },
    geometry: {
      type: 'LineString',
      coordinates: [[35.238, 31.792], [35.241, 31.770], [35.275, 31.732], [35.355, 31.692], [35.432, 31.662]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Ribeiro do Egito (Wadi el-Arish)', nameEn: 'Brook of Egypt', featureType: 'river', kind: 'water', note: 'Fronteira sudoeste tradicional da Terra Prometida (Nm 34:5; Js 15:4).' },
    geometry: {
      type: 'LineString',
      coordinates: [[34.220, 29.850], [34.110, 30.320], [33.940, 30.760], [33.802, 31.142]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Nilo (e Delta)', nameEn: 'Nile River', featureType: 'river', kind: 'water', note: 'Eixo vital do Egito bíblico (Gn 41; Êx 1–7; Is 19).' },
    geometry: {
      type: 'MultiLineString',
      coordinates: [
        [[32.890, 24.090], [32.640, 25.690], [31.690, 26.560], [31.180, 27.180], [30.760, 28.100], [31.110, 29.070], [31.235, 30.050], [31.130, 30.180]],
        [[31.130, 30.180], [30.820, 30.720], [30.420, 31.400]],
        [[31.130, 30.180], [31.250, 30.780], [31.810, 31.490]]
      ]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Eufrates', nameEn: 'Euphrates River', featureType: 'river', kind: 'water', note: 'Grande rio da Mesopotâmia mencionado desde o Éden até o Apocalipse (Gn 2:14; 15:18; Jr 46; Ap 9:14).' },
    geometry: {
      type: 'LineString',
      coordinates: [[38.750, 38.200], [38.015, 36.829], [38.120, 36.020], [39.010, 35.940], [40.140, 35.330], [40.910, 34.450], [42.380, 34.120], [43.780, 33.350], [44.421, 32.542], [45.280, 31.320], [46.103, 30.963], [47.430, 31.000], [48.550, 29.950]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Tigre (Hidequel)', nameEn: 'Tigris River', featureType: 'river', kind: 'water', note: 'Rio oriental da Mesopotâmia junto a Nínive e Assur (Gn 2:14; Dn 10:4).' },
    geometry: {
      type: 'LineString',
      coordinates: [[40.220, 37.910], [41.780, 37.710], [42.360, 37.250], [43.153, 36.359], [43.260, 35.457], [43.880, 34.200], [44.366, 33.315], [45.820, 32.510], [47.150, 31.840], [47.430, 31.000]]
    }
  },
  {
    type: 'Feature',
    properties: { title: 'Rio Litani (Norte da Fenícia)', nameEn: 'Litani River', featureType: 'river', kind: 'water', note: 'Principal curso d\'água do sul do Líbano, ao norte de Tiro e da Alta Galileia.' },
    geometry: {
      type: 'LineString',
      coordinates: [[36.120, 33.950], [35.720, 33.540], [35.530, 33.330], [35.242, 33.335]]
    }
  }
];

export const GEO_DOWNLOAD_PACKAGES = [
  {
    id: 'lpf_full',
    cacheKey: PKG_KEY_LPF_FULL,
    title: 'Gazetteer Linked Places completo (nomes históricos)',
    subtitle: 'geo/bible-places.geojson — variantes de nomes por época, certeza das coordenadas e links arqueológicos (OpenBible / Pleiades / Wikidata) exibidos na ficha dos locais.',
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
    id: 'openbible_sources',
    cacheKey: PKG_KEY_OPENBIBLE_SOURCES,
    title: 'Fontes bibliográficas acadêmicas (OpenBible)',
    subtitle: 'data/source.jsonl — catálogo de atlas, comentários e enciclopédias citados nas pontuações de confiança de cada localidade bíblica.',
    approxSize: '~180 KB',
    parseAs: 'text',
    urls: [
      'https://raw.githubusercontent.com/openbibleinfo/Bible-Geocoding-Data/master/data/source.jsonl',
      'https://raw.githubusercontent.com/openbibleinfo/Bible-Geocoding-Data/main/data/source.jsonl'
    ]
  }
];

let journeysLoadPromise = null;
let journeysLoaded = false;
let routeEras = [];
let allJourneys = [];
let politicalEpochs = [];
let refugeCities = [];
let romanProvinces = [];
let ancientRoads = [];
let journeysSource = '';

let lpfLoadPromise = null;
let lpfLoaded = false;
let lpfSummary = null;
let lpfFullGeoJson = null;
let placesRawByNormName = new Map();
let placesRawCount = 0;
let openBibleSourcesById = new Map();
let openBibleSourcesCount = 0;

let waterLoadPromise = null;
let waterLoaded = false;
let waterBodiesGeoJson = null;

let photosLoadPromise = null;
let photosLoaded = false;
let openBiblePhotosPayload = null;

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

function hashString32(input) {
  const s = String(input || '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function buildPhotoCacheKey(url) {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) return '';
  const tail = cleanUrl.split('/').pop() || 'img';
  const slug = normalizeAscii(tail).replace(/[^a-z0-9]+/g, '_').slice(0, 28) || 'img';
  return `media_img_${slug}_${hashString32(cleanUrl)}`;
}

// ============================================================================
// PREFERÊNCIAS PERSISTENTES DE CAMADAS E ROTAS
// ============================================================================

export function getSavedGeoLayersPrefs() {
  const defaults = {
    activeEpochId: '',
    showProvinces: false,
    showRefugeCities: false,
    showRoads: false,
    roadsEra: 'all', // 'all' | 'ot' | 'nt'
    showWaterBodies: false,
    showLinkedAreas: false,
    activeJourneyIds: []
  };
  try {
    const raw = window.localStorage.getItem(PREF_GEO_LAYERS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const hasExplicitEpoch = parsed && typeof parsed.activeEpochId === 'string';
    const migratedEpoch = hasExplicitEpoch
      ? parsed.activeEpochId.trim()
      : (parsed && parsed.showProvinces ? 'roman_empire' : '');

    return {
      activeEpochId: migratedEpoch,
      showProvinces: migratedEpoch === 'roman_empire' || Boolean(!hasExplicitEpoch && parsed && parsed.showProvinces),
      showRefugeCities: Boolean(parsed && parsed.showRefugeCities),
      showRoads: Boolean(parsed && parsed.showRoads),
      roadsEra: (parsed && (parsed.roadsEra === 'ot' || parsed.roadsEra === 'nt')) ? parsed.roadsEra : 'all',
      showWaterBodies: Boolean(parsed && parsed.showWaterBodies),
      showLinkedAreas: false,
      activeJourneyIds: Array.isArray(parsed && parsed.activeJourneyIds)
        ? parsed.activeJourneyIds.map((x) => String(x)).filter(Boolean)
        : []
    };
  } catch (err) {
    return defaults;
  }
}

export function saveGeoLayersPrefs(partial = {}) {
  const current = getSavedGeoLayersPrefs();
  const next = { ...current, ...partial, showLinkedAreas: false };

  if (Object.prototype.hasOwnProperty.call(partial, 'activeEpochId')) {
    next.showProvinces = next.activeEpochId === 'roman_empire';
  } else if (Object.prototype.hasOwnProperty.call(partial, 'showProvinces')) {
    if (partial.showProvinces && !next.activeEpochId) {
      next.activeEpochId = 'roman_empire';
    } else if (!partial.showProvinces && next.activeEpochId === 'roman_empire') {
      next.activeEpochId = '';
    }
  }

  try {
    window.localStorage.setItem(PREF_GEO_LAYERS_KEY, JSON.stringify(next));
  } catch (err) {
    // Ignora erro de persistência
  }
  return next;
}

// ============================================================================
// CARREGAMENTO DAS CAMADAS EMBUTIDAS E DO CACHE INDEXEDDB
// ============================================================================

export function ensurePaulJourneysLoaded() {
  if (journeysLoaded) return Promise.resolve(true);
  if (journeysLoadPromise) return journeysLoadPromise;
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return Promise.resolve(false);
  }

  journeysLoadPromise = window.fetch(JOURNEYS_DATA_URL)
    .then((resp) => (resp && resp.ok ? resp.json() : null))
    .then((payload) => {
      if (payload && Array.isArray(payload.journeys)) {
        allJourneys = payload.journeys;
        routeEras = Array.isArray(payload.routeEras) ? payload.routeEras : [];
        politicalEpochs = Array.isArray(payload.epochs) ? payload.epochs : [];
        refugeCities = Array.isArray(payload.refugeCities) ? payload.refugeCities : [];
        romanProvinces = Array.isArray(payload.provinces)
          ? payload.provinces
          : ((politicalEpochs.find((e) => e.id === 'roman_empire') || {}).territories || []);
        ancientRoads = Array.isArray(payload.roads) ? payload.roads : [];
        journeysSource = String(payload.source || '').trim();
        journeysLoaded = true;
      }
      return journeysLoaded;
    })
    .catch((err) => {
      appLogger.warn('GEO_LAYERS', 'Falha ao carregar data/paul-journeys.json', err);
      return false;
    });

  return journeysLoadPromise;
}

export function ensureWaterBodiesLoaded() {
  if (waterLoaded) return Promise.resolve(true);
  if (waterLoadPromise) return waterLoadPromise;
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') {
    waterBodiesGeoJson = {
      type: 'FeatureCollection',
      source: 'Hidrografia Bíblica Curada',
      features: FALLBACK_WATER_FEATURES
    };
    waterLoaded = true;
    return Promise.resolve(true);
  }

  waterLoadPromise = window.fetch(WATER_BODIES_URL)
    .then((resp) => (resp && resp.ok ? resp.json() : null))
    .then((payload) => {
      const remoteFeatures = (payload && Array.isArray(payload.features))
        ? payload.features.filter((f) => f && f.geometry && f.geometry.type && f.geometry.type !== 'Point')
        : [];

      if (remoteFeatures.length) {
        waterBodiesGeoJson = {
          type: 'FeatureCollection',
          source: String(payload.source || 'OpenBible.info + Hidrografia Bíblica'),
          features: remoteFeatures
        };
      } else {
        waterBodiesGeoJson = {
          type: 'FeatureCollection',
          source: 'Hidrografia Bíblica Curada',
          features: FALLBACK_WATER_FEATURES
        };
      }
      waterLoaded = true;
      return true;
    })
    .catch((err) => {
      appLogger.warn('GEO_LAYERS', 'Usando hidrografia bíblica curada (falha ao ler data/bible-water-bodies.json)', err);
      waterBodiesGeoJson = {
        type: 'FeatureCollection',
        source: 'Hidrografia Bíblica Curada',
        features: FALLBACK_WATER_FEATURES
      };
      waterLoaded = true;
      return true;
    });

  return waterLoadPromise;
}

export function ensureOpenBiblePhotosLoaded() {
  if (photosLoaded) return Promise.resolve(true);
  if (photosLoadPromise) return photosLoadPromise;
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return Promise.resolve(false);
  }

  photosLoadPromise = window.fetch(OPENBIBLE_PHOTOS_URL)
    .then((resp) => (resp && resp.ok ? resp.json() : null))
    .then((payload) => {
      if (payload && payload.byPlaceIdx && typeof payload.byPlaceIdx === 'object') {
        openBiblePhotosPayload = payload;
        photosLoaded = true;
      }
      return photosLoaded;
    })
    .catch((err) => {
      appLogger.warn('GEO_LAYERS', 'Falha ao carregar data/openbible-photos.json', err);
      return false;
    });

  return photosLoadPromise;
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

function parseOpenBibleSourcesJsonl(rawText) {
  const lines = String(rawText || '').split(/\r?\n/);
  const byId = {};
  let count = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (!obj || !obj.id) continue;
      const id = String(obj.id).trim();
      byId[id] = {
        id,
        title: String(obj.title || obj.short_title || id).trim(),
        author: String(obj.author || obj.editor || '').trim(),
        year: obj.year || obj.date || '',
        url: String(obj.url || '').trim()
      };
      count++;
    } catch (err) {
      // Ignora linha malformada
    }
  }

  return { v: 1, count, byId };
}

function indexOpenBibleSources(parsedObj) {
  const map = new Map();
  const byId = parsedObj && parsedObj.byId && typeof parsedObj.byId === 'object'
    ? parsedObj.byId
    : {};
  for (const [k, v] of Object.entries(byId)) {
    map.set(k, v);
  }
  openBibleSourcesById = map;
  openBibleSourcesCount = map.size;
}

export async function ensureLinkedPlacesLoaded({ forceCacheReload = false } = {}) {
  if (lpfLoaded && !forceCacheReload) return true;
  if (lpfLoadPromise && !forceCacheReload) return lpfLoadPromise;

  lpfLoadPromise = (async () => {
    try {
      const [cachedLpf, cachedPlacesRaw, cachedSources] = await Promise.all([
        getCacheRecord(PKG_KEY_LPF_FULL),
        getCacheRecord(PKG_KEY_PLACES_RAW),
        getCacheRecord(PKG_KEY_OPENBIBLE_SOURCES)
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

      if (cachedSources && cachedSources.data) {
        indexOpenBibleSources(cachedSources.data);
      } else {
        openBibleSourcesById = new Map();
        openBibleSourcesCount = 0;
      }
    } catch (err) {
      // Segue para o bundle embutido
    }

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

    lpfLoaded = Boolean(lpfSummary || lpfFullGeoJson);
    return lpfLoaded;
  })();

  return lpfLoadPromise;
}

export async function ensureAllGeoLayersLoaded() {
  const [okJourneys, okLpf, okWater, okPhotos] = await Promise.all([
    ensurePaulJourneysLoaded(),
    ensureLinkedPlacesLoaded(),
    ensureWaterBodiesLoaded(),
    ensureOpenBiblePhotosLoaded()
  ]);
  return Boolean(okJourneys || okLpf || okWater || okPhotos);
}

// ============================================================================
// CONSULTAS DE ROTAS, ÉPOCAS POLÍTICAS, CIDADES DE REFÚGIO E ESTRADAS
// ============================================================================

export function getRouteEras() {
  return routeEras.slice();
}

export function getAllJourneys({ era = 'all' } = {}) {
  const cleanEra = String(era || 'all').trim();
  if (!cleanEra || cleanEra === 'all') return allJourneys.slice();
  return allJourneys.filter((j) => j && j.era === cleanEra);
}

export function getPaulJourneys() {
  return allJourneys.slice();
}

export function getPaulJourneyById(journeyId) {
  const id = String(journeyId || '').trim();
  return allJourneys.find((j) => j && j.id === id) || null;
}

export function getPoliticalEpochs() {
  return politicalEpochs.slice();
}

export function getPoliticalEpochById(epochId) {
  const id = String(epochId || '').trim();
  return politicalEpochs.find((e) => e && e.id === id) || null;
}

export function getRefugeCities() {
  return refugeCities.slice();
}

export function getRomanProvinces() {
  return romanProvinces.slice();
}

export function getAncientRoads({ era = 'all' } = {}) {
  const cleanEra = String(era || 'all').trim();
  if (!cleanEra || cleanEra === 'all') return ancientRoads.slice();
  return ancientRoads.filter((r) => r && (!r.era || r.era === cleanEra));
}

export function getRomanRoads() {
  return ancientRoads.slice();
}

export function getWaterBodiesFeatureCollection({ kind = 'water' } = {}) {
  const baseFeatures = (waterBodiesGeoJson && Array.isArray(waterBodiesGeoJson.features) && waterBodiesGeoJson.features.length)
    ? waterBodiesGeoJson.features
    : FALLBACK_WATER_FEATURES;

  const nonPoint = baseFeatures.filter(
    (f) => f && f.geometry && f.geometry.type && f.geometry.type !== 'Point'
  );

  const cleanKind = String(kind || 'water').trim();
  if (!cleanKind || cleanKind === 'all') {
    return { type: 'FeatureCollection', features: nonPoint };
  }

  const filtered = nonPoint.filter((f) => !f.properties || !f.properties.kind || f.properties.kind === cleanKind);
  return {
    type: 'FeatureCollection',
    features: filtered.length ? filtered : FALLBACK_WATER_FEATURES
  };
}

export function getLinkedAreasFeatureCollection() {
  return { type: 'FeatureCollection', features: [] };
}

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

export function getOpenBibleSourceById(sourceId) {
  const id = String(sourceId || '').trim();
  return id ? (openBibleSourcesById.get(id) || null) : null;
}

export function getOpenBibleSourcesCount() {
  return openBibleSourcesCount;
}

export function findJourneysForPlace(placeOrName) {
  if (!allJourneys.length || !placeOrName) return [];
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
  for (const journey of allJourneys) {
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

export function findJourneysForChapter(book, chapter = 1) {
  const b = Number(book) || 0;
  const c = Number(chapter) || 1;
  if (!allJourneys.length || !b) return [];

  const matched = [];
  for (const j of allJourneys) {
    if (!j || !Array.isArray(j.matchBooks)) continue;
    const ok = j.matchBooks.some((rule) => (
      Number(rule.book) === b &&
      c >= (Number(rule.minChap) || 1) &&
      c <= (Number(rule.maxChap) || 999)
    ));
    if (ok) matched.push(j);
  }
  if (matched.length) return matched;

  if (b === 44) {
    if (c >= 13 && c <= 14) return [getPaulJourneyById('paul_1')].filter(Boolean);
    if (c >= 15 && c <= 18) return [getPaulJourneyById('paul_2')].filter(Boolean);
    if (c >= 19 && c <= 21) return [getPaulJourneyById('paul_3')].filter(Boolean);
    if (c >= 27 && c <= 28) return [getPaulJourneyById('paul_rome')].filter(Boolean);
  }
  return [];
}

// ============================================================================
// FOTOS CURADAS DO OPENBIBLE.INFO (WIKIMEDIA) + CACHE OFFLINE NO INDEXEDDB
// ============================================================================

export function getOpenBiblePhotosForPlace(placeIdx) {
  const idx = Number(placeIdx);
  if (!Number.isInteger(idx) || idx < 0) return [];
  const mapObj = openBiblePhotosPayload && openBiblePhotosPayload.byPlaceIdx;
  if (!mapObj || !Array.isArray(mapObj[String(idx)])) return [];

  return mapObj[String(idx)]
    .filter((t) => Array.isArray(t) && t[0])
    .map((t) => ({
      url: String(t[0] || ''),
      thumbUrl: String(t[1] || t[0] || ''),
      credit: String(t[2] || 'Wikimedia Commons'),
      license: String(t[3] || 'CC-BY-SA'),
      caption: String(t[4] || ''),
      creditUrl: String(t[5] || ''),
      cacheKey: buildPhotoCacheKey(t[0])
    }));
}

export async function isPhotoCachedOffline(url) {
  const key = buildPhotoCacheKey(url);
  if (!key) return false;
  return hasCacheRecord(key);
}

export async function getCachedPhotoUrl(url) {
  const key = buildPhotoCacheKey(url);
  if (!key) return '';
  return getCachedBlobUrl(key);
}

export async function savePhotoOffline(url, title = '') {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) throw new Error('URL da foto inválida.');
  const key = buildPhotoCacheKey(cleanUrl);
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

export async function removeCachedPhoto(url) {
  const key = buildPhotoCacheKey(url);
  if (!key) return false;
  return deleteCacheRecord(key);
}

export async function cacheExternalImage(url, title = '') {
  return savePhotoOffline(url, title);
}

// ============================================================================
// CALCULADORA DE DISTÂNCIA E TEMPO DE VIAGEM BÍBLICO (HAVERSINE)
// ============================================================================

export function computeDistanceKm(lat1, lng1, lat2, lng2) {
  const la1 = Number(lat1);
  const ln1 = Number(lng1);
  const la2 = Number(lat2);
  const ln2 = Number(lng2);
  if (![la1, ln1, la2, ln2].every(Number.isFinite)) return 0;

  const R = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(la2 - la1);
  const dLng = toRad(ln2 - ln1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(la1)) * Math.cos(toRad(la2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function formatDaysOrHours(km, kmPerDay, kmPerHour) {
  if (!Number.isFinite(km) || km <= 0.1) return '< 15 min';
  const hours = km / kmPerHour;
  if (hours < 1) {
    return `~${Math.max(10, Math.round(hours * 60))} min`;
  }
  if (hours <= 8) {
    const rounded = Math.round(hours * 2) / 2;
    return `~${rounded.toString().replace('.', ',')} h`;
  }
  const days = km / kmPerDay;
  if (days < 1.3) return '~1 dia';
  const roundedDays = days < 10 ? Math.round(days * 2) / 2 : Math.round(days);
  return `~${roundedDays.toString().replace('.', ',')} dias`;
}

export function formatBiblicalDistanceInfo(straightKm, { mode = 'land' } = {}) {
  const straight = Math.max(0, Number(straightKm) || 0);
  const factor = mode === 'sea' ? 1.15 : 1.22;
  const routeKm = straight * factor;

  const stadia = Math.round(routeKm / 0.185);
  const romanMiles = Math.round((routeKm / 1.48) * 10) / 10;
  const sabbathJourneys = Math.round((routeKm / 1.1) * 10) / 10;

  const footLabel = formatDaysOrHours(routeKm, 28, 4.2);
  const caravanLabel = formatDaysOrHours(routeKm, 18, 2.8);
  const shipLabel = formatDaysOrHours(routeKm, 100, 7.5);

  const kmLabel = straight < 10
    ? `${straight.toFixed(1).replace('.', ',')} km`
    : `${Math.round(straight)} km`;
  const routeKmLabel = routeKm < 10
    ? `${routeKm.toFixed(1).replace('.', ',')} km`
    : `${Math.round(routeKm)} km`;

  return {
    straightKm: straight,
    routeKm,
    kmLabel,
    routeKmLabel,
    stadia,
    romanMiles,
    sabbathJourneys,
    footLabel,
    caravanLabel,
    shipLabel,
    primaryTimeLabel: mode === 'sea' ? `${shipLabel} de navio` : `${footLabel} a pé`
  };
}

export function computeJourneySegmentStats(prevStop, curStop) {
  if (!prevStop || !curStop) return null;
  const km = computeDistanceKm(prevStop.lat, prevStop.lng, curStop.lat, curStop.lng);
  if (km < 0.2) return null;
  return formatBiblicalDistanceInfo(km, { mode: curStop.mode === 'sea' ? 'sea' : 'land' });
}

export function computeJourneyTotalStats(journey) {
  if (!journey || !Array.isArray(journey.stops) || journey.stops.length < 2) {
    return null;
  }
  let landKm = 0;
  let seaKm = 0;

  for (let i = 1; i < journey.stops.length; i++) {
    const prev = journey.stops[i - 1];
    const cur = journey.stops[i];
    const segKm = computeDistanceKm(prev.lat, prev.lng, cur.lat, cur.lng);
    if (cur.mode === 'sea') seaKm += segKm * 1.15;
    else landKm += segKm * 1.22;
  }

  const totalKm = Math.round(landKm + seaKm);
  return {
    totalKm,
    landKm: Math.round(landKm),
    seaKm: Math.round(seaKm),
    label: totalKm > 0 ? `~${totalKm.toLocaleString('pt-BR')} km` : ''
  };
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
  if (pkg.id === 'openbible_sources') {
    transform = (rawText) => parseOpenBibleSourcesJsonl(rawText);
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

export async function clearAllOfflineGeoData() {
  const ok = await clearOfflineCache('');
  lpfFullGeoJson = null;
  placesRawByNormName = new Map();
  placesRawCount = 0;
  openBibleSourcesById = new Map();
  openBibleSourcesCount = 0;
  return ok;
}

export function getGeoLayersStats() {
  const waterCount = getWaterBodiesFeatureCollection({ kind: 'water' }).features.length;
  const photoCount = Number(openBiblePhotosPayload && openBiblePhotosPayload.totalPhotos) || 0;

  return {
    paulLoaded: journeysLoaded,
    journeysCount: allJourneys.length,
    epochsCount: politicalEpochs.length,
    provincesCount: romanProvinces.length,
    refugeCount: refugeCities.length,
    roadsCount: ancientRoads.length,
    lpfLoaded,
    lpfFullCached: Boolean(lpfFullGeoJson),
    lpfTotalFeatures: lpfFullGeoJson
      ? lpfFullGeoJson.features.length
      : Number(lpfSummary && lpfSummary.totalFeatures) || 0,
    openBibleGeomCached: waterCount > 0,
    waterBodiesCount: waterCount,
    openBiblePhotoCount: photoCount,
    openBibleSourcesCount,
    placesRawCount,
    areasCount: 0,
    source: journeysSource
  };
}

if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
  ensureAllGeoLayersLoaded().catch(() => {});
}

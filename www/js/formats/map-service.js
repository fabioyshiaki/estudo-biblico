import { appLogger } from '../core/logger.js';
import {
  ensureBiblePlacesLoaded,
  getDatasetLocationsForChapter,
  detectLocationsInVerse,
  getPeriodQueriesForBook,
  estimateBoundsForMapTitle
} from './map-gazetteer.js';

const PREF_ACTIVE_ATLAS_KEY = 'estudo_biblico_active_map_module_v1';
const PREF_ACTIVE_PHOTO_KEY = 'estudo_biblico_active_photo_module_v1';
const PREF_MAP_UI_KEY = 'estudo_biblico_map_ui_prefs_v2';

export const BASE_MAP_LAYERS = [
  {
    id: 'osm',
    name: 'OpenStreetMap',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; Colaboradores do OpenStreetMap',
    maxNativeZoom: 19,
    maxZoom: 18
  },
  {
    id: 'satellite',
    name: 'Satélite (Esri)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Mapa base &copy; Esri',
    maxNativeZoom: 18,
    maxZoom: 18
  },
  {
    id: 'satellite_hybrid',
    name: 'Satélite + Nomes (Esri)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    overlayUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Mapa base &copy; Esri',
    maxNativeZoom: 18,
    maxZoom: 18
  },
  {
    id: 'dare_roman',
    name: 'Império Romano Antigo (DARE)',
    url: 'https://dh.gu.se/tiles/imperium/{z}/{x}/{y}.png',
    attribution: '&copy; Atlas Digital do Império Romano (Lund/Gotemburgo)',
    minNativeZoom: 4,
    maxNativeZoom: 11,
    maxZoom: 18
  },
  {
    id: 'natgeo',
    name: 'Atlas Clássico (NatGeo / Esri)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/NatGeo_World_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Mapa base &copy; Esri — National Geographic',
    maxNativeZoom: 12,
    maxZoom: 18
  },
  {
    id: 'hillshade',
    name: 'Relevo 3D HD (Esri)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Mapa base &copy; Esri (Relevo Sombreado HD)',
    maxNativeZoom: 16,
    maxZoom: 18
  },
  {
    id: 'shaded_relief',
    name: 'Relevo Sombreado (Esri)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Mapa base &copy; Esri (Relevo Sombreado)',
    maxNativeZoom: 13,
    maxZoom: 18
  },
  {
    id: 'esri_topo',
    name: 'Topográfico (Esri)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Mapa base &copy; Esri (Topográfico)',
    maxNativeZoom: 18,
    maxZoom: 18
  },
  {
    id: 'opentopo',
    name: 'Topográfico (Curvas de Nível)',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    subdomains: 'abc',
    attribution: '&copy; OpenTopoMap (CC-BY-SA)',
    maxNativeZoom: 17,
    maxZoom: 18
  },
  {
    id: 'topo',
    name: 'Relevo Físico (Esri)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Physical_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Mapa base &copy; Esri (Relevo Físico)',
    maxNativeZoom: 8,
    maxZoom: 18
  },
  {
    id: 'light_gray',
    name: 'Claro Minimalista (Rotas)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Mapa base &copy; Esri (Fundo Claro)',
    maxNativeZoom: 16,
    maxZoom: 18
  },
  {
    id: 'dark_gray',
    name: 'Escuro (Modo Noturno)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Mapa base &copy; Esri (Fundo Escuro)',
    maxNativeZoom: 16,
    maxZoom: 18
  },
  {
    id: 'offline',
    name: 'Sem mapa base (Offline)',
    url: '',
    attribution: 'Modo Offline',
    maxZoom: 18
  }
];

const PHOTO_PLACE_TERMS = {
  'jerusalem': ['Jerusalem', 'Jerusalém', 'Temple Mount', 'City of David'],
  'belem': ['Bethlehem', 'Belém'],
  'nazare': ['Nazareth', 'Nazaré'],
  'cafarnaum': ['Capernaum', 'Cafarnaum'],
  'betsaida': ['Bethsaida', 'Betsaida'],
  'cana': ['Cana', 'Caná'],
  'corazim': ['Chorazin', 'Korazim', 'Corazim'],
  'magdala': ['Magdala'],
  'naim': ['Nain', 'Naim'],
  'tiberiades': ['Tiberias', 'Tiberíades'],
  'gadara': ['Gadara', 'Gerasa', 'Jerash'],
  'betania': ['Bethany', 'Betânia'],
  'emaus': ['Emmaus', 'Emaús'],
  'getsemani': ['Gethsemane', 'Getsêmani'],
  'golgota': ['Golgotha', 'Calvary', 'Gólgota'],
  'siloe': ['Siloam', 'Siloé'],
  'jerico': ['Jericho', 'Jericó'],
  'hebrom': ['Hebron', 'Hebrom', 'Mamre'],
  'betel': ['Bethel', 'Betel'],
  'siquem': ['Shechem', 'Sychar', 'Siquém'],
  'berseba': ['Beersheba', 'Beer-sheba', 'Berseba'],
  'silo': ['Shiloh', 'Siló'],
  'gilgal': ['Gilgal'],
  'gibeom': ['Gibeon', 'Gibeah', 'Gibeom'],
  'rama': ['Ramah', 'Arimathea', 'Ramá'],
  'mispa': ['Mizpah', 'Mispá'],
  'megido': ['Megiddo', 'Armageddon', 'Megido'],
  'jezreel': ['Jezreel'],
  'da': ['Dan', 'Tel Dan'],
  'hazor': ['Hazor'],
  'laquis': ['Lachish', 'Laquis'],
  'en-gedi': ['En-gedi', 'Engedi', 'Ein Gedi'],
  'gaza': ['Gaza'],
  'asdode': ['Ashdod', 'Azotus', 'Asdode'],
  'ascalom': ['Ashkelon', 'Ascalon', 'Ascalom'],
  'ecrom': ['Ekron', 'Ecrom'],
  'gate': ['Gath', 'Gate'],
  'jope': ['Joppa', 'Jaffa', 'Jope'],
  'lida': ['Lydda', 'Lod', 'Lida'],
  'cesareia': ['Caesarea', 'Cesareia'],
  'tiro': ['Tyre', 'Tiro'],
  'sidom': ['Sidon', 'Sidom'],
  'damasco': ['Damascus', 'Damasco'],
  'samaria': ['Samaria', 'Sebaste'],
  'sodoma': ['Sodom', 'Sodoma'],
  'ur': ['Ur'],
  'hara': ['Haran', 'Harran', 'Harã'],
  'canaa': ['Canaan', 'Canaã'],
  'egito': ['Egypt', 'Egito'],
  'gosen': ['Goshen', 'Gósen'],
  'menfis': ['Memphis', 'Mênfis'],
  'sinai': ['Sinai', 'Horeb'],
  'cades-barneia': ['Kadesh-barnea', 'Kadesh', 'Cades'],
  'midia': ['Midian', 'Midiã'],
  'edom': ['Edom', 'Seir', 'Bozrah', 'Petra'],
  'moabe': ['Moab', 'Moabe'],
  'amom': ['Ammon', 'Rabbah', 'Amman'],
  'gileade': ['Gilead', 'Gileade'],
  'basa': ['Bashan', 'Basã'],
  'babilonia': ['Babylon', 'Babel', 'Babilônia'],
  'ninive': ['Nineveh', 'Nínive'],
  'assiria': ['Assyria', 'Assíria'],
  'persia': ['Persia', 'Susa', 'Persepolis', 'Pérsia'],
  'carquemis': ['Carchemish', 'Carquemis'],
  'ararate': ['Ararat', 'Ararate'],
  'mesopotamia': ['Mesopotamia', 'Mesopotâmia'],
  'siria': ['Syria', 'Aram', 'Síria'],
  'fenicia': ['Phoenicia', 'Fenícia'],
  'arabia': ['Arabia', 'Arábia'],
  'etiopia': ['Ethiopia', 'Cush', 'Etiópia'],
  'libia': ['Libya', 'Cyrene', 'Líbia'],
  'tarsis': ['Tarshish', 'Társis'],
  'galileia': ['Galilee', 'Galileia'],
  'judeia': ['Judea', 'Judaea', 'Judeia'],
  'pereia': ['Perea', 'Pereia'],
  'decapolis': ['Decapolis', 'Decápolis'],
  'idumeia': ['Idumea', 'Idumeia'],
  'antioquia': ['Antioch', 'Antioquia'],
  'tarso': ['Tarsus', 'Tarso'],
  'chipre': ['Cyprus', 'Salamis', 'Paphos', 'Chipre'],
  'perge': ['Perga', 'Pamphylia', 'Attalia', 'Perge'],
  'iconio': ['Iconium', 'Icônio'],
  'listra': ['Lystra', 'Derbe', 'Listra'],
  'galacia': ['Galatia', 'Phrygia', 'Galácia'],
  'troade': ['Troas', 'Trôade'],
  'macedonia': ['Macedonia', 'Neapolis', 'Macedônia'],
  'filipos': ['Philippi', 'Filipos'],
  'tessalonica': ['Thessalonica', 'Berea', 'Tessalônica'],
  'atenas': ['Athens', 'Greece', 'Achaia', 'Atenas'],
  'corinto': ['Corinth', 'Cenchreae', 'Corinto'],
  'efeso': ['Ephesus', 'Éfeso'],
  'esmirna': ['Smyrna', 'Esmirna'],
  'pergamo': ['Pergamum', 'Pergamos', 'Pérgamo'],
  'tiatira': ['Thyatira', 'Tiatira'],
  'sardes': ['Sardis', 'Sardes'],
  'filadelfia': ['Philadelphia', 'Filadélfia'],
  'laodiceia': ['Laodicea', 'Laodiceia'],
  'patmos': ['Patmos'],
  'colossos': ['Colossae', 'Hierapolis', 'Colossos'],
  'mileto': ['Miletus', 'Mileto'],
  'asia': ['Asia'],
  'capadocia': ['Cappadocia', 'Bithynia', 'Cilicia', 'Lycia', 'Capadócia'],
  'creta': ['Crete', 'Creta'],
  'malta': ['Malta', 'Melita'],
  'siracusa': ['Syracuse', 'Rhegium', 'Puteoli', 'Siracusa'],
  'roma': ['Rome', 'Italy', 'Roma'],
  'alexandria': ['Alexandria'],
  'rio jordao': ['Jordan River', 'Jordan', 'Jordão'],
  'rio eufrates': ['Euphrates', 'Eufrates'],
  'rio tigre': ['Tigris', 'Tigre'],
  'rio nilo': ['Nile', 'Nilo'],
  'mar vermelho': ['Red Sea', 'Mar Vermelho'],
  'mar morto': ['Dead Sea', 'Salt Sea', 'Mar Morto'],
  'mar da galileia': ['Sea of Galilee', 'Gennesaret', 'Galilee', 'Tiberias'],
  'monte das oliveiras': ['Mount of Olives', 'Olivet', 'Oliveiras'],
  'monte carmelo': ['Mount Carmel', 'Carmel', 'Carmelo'],
  'monte hermom': ['Mount Hermon', 'Hermon', 'Hermom'],
  'monte tabor': ['Mount Tabor', 'Tabor'],
  'monte nebo': ['Mount Nebo', 'Nebo', 'Pisgah'],
  'monte siao': ['Mount Zion', 'Zion', 'Moriah', 'Sião'],
  'libano': ['Lebanon', 'Líbano']
};

let cachedAllVisualModules = null;
let cachedDirPath = '';
const mapIndexCache = new Map();
const chapterNativeCache = new Map();

export function stripHtmlToPlainText(raw) {
  const input = String(raw || '').trim();
  if (!input) return '';
  const spaced = input
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, ' ');
  if (typeof document !== 'undefined') {
    const tmp = document.createElement('div');
    tmp.innerHTML = spaced;
    return (tmp.textContent || tmp.innerText || '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return spaced
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeMapAttribution(raw) {
  const plain = stripHtmlToPlainText(raw);
  if (!plain) return '';
  return plain
    .replace(/^(?:map\s+)?overlay\s+from\s*:?\s*/i, '')
    .replace(/\bTiles\s*©/gi, 'Mapa base ©')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeVisualModule(mod) {
  if (!mod || typeof mod !== 'object') return mod;
  const cleaned = { ...mod };
  if (typeof cleaned.title === 'string') cleaned.title = stripHtmlToPlainText(cleaned.title);
  if (typeof cleaned.name === 'string') cleaned.name = stripHtmlToPlainText(cleaned.name);
  if (typeof cleaned.abbreviation === 'string') cleaned.abbreviation = stripHtmlToPlainText(cleaned.abbreviation);
  if (typeof cleaned.description === 'string') cleaned.description = stripHtmlToPlainText(cleaned.description);
  if (typeof cleaned.attribution === 'string') cleaned.attribution = sanitizeMapAttribution(cleaned.attribution);
  if (typeof cleaned.copyright === 'string') cleaned.copyright = stripHtmlToPlainText(cleaned.copyright);
  if (typeof cleaned.author === 'string') cleaned.author = stripHtmlToPlainText(cleaned.author);
  if (typeof cleaned.source === 'string') cleaned.source = stripHtmlToPlainText(cleaned.source);
  if (typeof cleaned.comments === 'string') cleaned.comments = stripHtmlToPlainText(cleaned.comments);
  return cleaned;
}

function sanitizeIndexItem(item) {
  if (!item || typeof item !== 'object') return item;
  const cleaned = { ...item };
  if (typeof cleaned.title === 'string') cleaned.title = stripHtmlToPlainText(cleaned.title);
  if (typeof cleaned.tags === 'string') cleaned.tags = stripHtmlToPlainText(cleaned.tags);
  if (typeof cleaned.moduleTitle === 'string') cleaned.moduleTitle = stripHtmlToPlainText(cleaned.moduleTitle);
  if (typeof cleaned.attribution === 'string') cleaned.attribution = sanitizeMapAttribution(cleaned.attribution);
  if (typeof cleaned.description === 'string') cleaned.description = stripHtmlToPlainText(cleaned.description);
  if (typeof cleaned.snippet === 'string') cleaned.snippet = stripHtmlToPlainText(cleaned.snippet);
  return cleaned;
}

function getMapPlugin() {
  if (typeof window === 'undefined') return null;
  const cap = window.Capacitor;
  if (!cap || !cap.Plugins || !cap.Plugins.MapReader) return null;
  return cap.Plugins.MapReader;
}

export function isMapReaderAvailable() {
  return Boolean(getMapPlugin());
}

export function convertLocalFileToSrc(filePath) {
  if (!filePath) return '';
  if (typeof window !== 'undefined' && window.Capacitor && typeof window.Capacitor.convertFileSrc === 'function') {
    return window.Capacitor.convertFileSrc(filePath);
  }
  return filePath;
}

export function clearMapServiceCache() {
  cachedAllVisualModules = null;
  cachedDirPath = '';
  mapIndexCache.clear();
  chapterNativeCache.clear();
}

export function getSavedActiveMapModulePath() {
  try {
    return window.localStorage.getItem(PREF_ACTIVE_ATLAS_KEY) || '';
  } catch (err) {
    return '';
  }
}

export function setSavedActiveMapModulePath(modulePath) {
  try {
    if (modulePath) {
      window.localStorage.setItem(PREF_ACTIVE_ATLAS_KEY, String(modulePath));
    } else {
      window.localStorage.removeItem(PREF_ACTIVE_ATLAS_KEY);
    }
  } catch (err) {
    // Ignora caso localStorage esteja indisponível
  }
}

export function getSavedActivePhotoModulePath() {
  try {
    return window.localStorage.getItem(PREF_ACTIVE_PHOTO_KEY) || '';
  } catch (err) {
    return '';
  }
}

export function setSavedActivePhotoModulePath(modulePath) {
  try {
    if (modulePath) {
      window.localStorage.setItem(PREF_ACTIVE_PHOTO_KEY, String(modulePath));
    } else {
      window.localStorage.removeItem(PREF_ACTIVE_PHOTO_KEY);
    }
  } catch (err) {
    // Ignora caso localStorage esteja indisponível
  }
}

export function getSavedMapUiPrefs() {
  const defaults = {
    baseLayerId: 'osm',
    overlayOpacity: 0.78,
    overlayVisible: true,
    showAllPins: false
  };
  try {
    const raw = window.localStorage.getItem(PREF_MAP_UI_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const op = Number(parsed && parsed.overlayOpacity);
    const baseLayerId = BASE_MAP_LAYERS.some((l) => l.id === (parsed && parsed.baseLayerId))
      ? parsed.baseLayerId
      : defaults.baseLayerId;
    return {
      baseLayerId,
      overlayOpacity: Number.isFinite(op) ? Math.max(0, Math.min(1, op)) : defaults.overlayOpacity,
      overlayVisible: parsed && typeof parsed.overlayVisible === 'boolean' ? parsed.overlayVisible : defaults.overlayVisible,
      showAllPins: Boolean(parsed && parsed.showAllPins)
    };
  } catch (err) {
    return defaults;
  }
}

export function saveMapUiPrefs(partial = {}) {
  const next = { ...getSavedMapUiPrefs(), ...partial };
  try {
    window.localStorage.setItem(PREF_MAP_UI_KEY, JSON.stringify(next));
  } catch (err) {
    // Ignora erro de persistência
  }
  return next;
}

export async function getMapDirectory() {
  const plugin = getMapPlugin();
  if (!plugin) return { path: '', treeUri: '' };
  const res = await plugin.getMapDirectory();
  cachedDirPath = (res && res.path) || '';
  return {
    path: cachedDirPath,
    treeUri: (res && res.treeUri) || ''
  };
}

export async function pickMapDirectory() {
  const plugin = getMapPlugin();
  if (!plugin) {
    throw new Error('Seletor de pasta disponível apenas no aplicativo Android.');
  }
  const res = await plugin.pickMapDirectory();
  clearMapServiceCache();
  cachedDirPath = (res && res.path) || '';
  return res;
}

export async function setMapDirectory(path) {
  const plugin = getMapPlugin();
  if (!plugin) {
    throw new Error('Configuração de pasta disponível apenas no aplicativo Android.');
  }
  const res = await plugin.setMapDirectory({ path: String(path || '').trim() });
  clearMapServiceCache();
  cachedDirPath = (res && res.path) || '';
  return res;
}

export async function listAllVisualModules({ forceRefresh = false } = {}) {
  const plugin = getMapPlugin();
  if (!plugin) {
    return { dirPath: '', modules: [] };
  }
  if (!forceRefresh && Array.isArray(cachedAllVisualModules)) {
    return { dirPath: cachedDirPath, modules: cachedAllVisualModules };
  }

  try {
    const res = await plugin.listMapModules();
    cachedDirPath = (res && res.dirPath) || '';
    const rawList = Array.isArray(res && res.modules) ? res.modules : [];
    cachedAllVisualModules = rawList.map(sanitizeVisualModule);
    return { dirPath: cachedDirPath, modules: cachedAllVisualModules };
  } catch (err) {
    appLogger.error('MAP_LIST', 'Erro ao listar módulos visuais', err);
    return { dirPath: cachedDirPath, modules: [] };
  }
}

export async function listMapModules({ forceRefresh = false } = {}) {
  const { dirPath, modules } = await listAllVisualModules({ forceRefresh });
  return {
    dirPath,
    modules: modules.filter((m) => (m && m.moduleKind ? m.moduleKind !== 'photo' : true))
  };
}

export async function listPhotoModules({ forceRefresh = false } = {}) {
  const { dirPath, modules } = await listAllVisualModules({ forceRefresh });
  return {
    dirPath,
    modules: modules.filter((m) => m && m.moduleKind === 'photo')
  };
}

export async function getMapModuleIndex(modulePath) {
  if (!modulePath) return [];
  if (mapIndexCache.has(modulePath)) {
    return mapIndexCache.get(modulePath);
  }
  const plugin = getMapPlugin();
  if (!plugin) return [];

  try {
    const res = await plugin.getMapIndex({ modulePath });
    const rawItems = Array.isArray(res && res.items) ? res.items : [];
    const items = rawItems.map(sanitizeIndexItem);
    mapIndexCache.set(modulePath, items);
    return items;
  } catch (err) {
    appLogger.error('MAP_INDEX', `Erro ao carregar índice do módulo visual: ${modulePath}`, err);
    return [];
  }
}

export function isValidGeoBounds(bounds) {
  if (!bounds || typeof bounds !== 'object') return false;
  const s = Number(bounds.south);
  const w = Number(bounds.west);
  const n = Number(bounds.north);
  const e = Number(bounds.east);
  if (![s, w, n, e].every(Number.isFinite)) return false;
  if (s < -90 || n > 90 || w < -180 || e > 180) return false;
  return (n - s) > 0.0005 && (e - w) > 0.0005;
}

export function isPointInBounds(lat, lng, bounds) {
  if (!isValidGeoBounds(bounds)) return false;
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return false;
  return la >= bounds.south && la <= bounds.north && ln >= bounds.west && ln <= bounds.east;
}

export function resolveEntryBounds(entryOrItem) {
  if (entryOrItem && isValidGeoBounds(entryOrItem.bounds)) {
    return {
      south: Number(entryOrItem.bounds.south),
      west: Number(entryOrItem.bounds.west),
      north: Number(entryOrItem.bounds.north),
      east: Number(entryOrItem.bounds.east),
      exact: true,
      estimated: false
    };
  }
  const cleanTitle = stripHtmlToPlainText(entryOrItem && (entryOrItem.title || entryOrItem.id || ''));
  const est = estimateBoundsForMapTitle(cleanTitle);
  return {
    south: est.south,
    west: est.west,
    north: est.north,
    east: est.east,
    exact: false,
    estimated: true
  };
}

export async function getMapEntry({ modulePath, id = '', rowid = -1, title = '' }) {
  const plugin = getMapPlugin();
  if (!plugin || !modulePath) return null;

  const entry = await plugin.getMapEntry({
    modulePath,
    id: String(id || ''),
    rowid: Number(rowid) > 0 ? Number(rowid) : -1,
    title: String(title || '')
  });

  if (!entry) return null;

  const images = (Array.isArray(entry.images) ? entry.images : []).map((img) => {
    const cleanImg = {
      ...img,
      url: convertLocalFileToSrc(img.filePath)
    };
    if (typeof cleanImg.title === 'string') cleanImg.title = stripHtmlToPlainText(cleanImg.title);
    if (typeof cleanImg.caption === 'string') cleanImg.caption = stripHtmlToPlainText(cleanImg.caption);
    if (typeof cleanImg.alt === 'string') cleanImg.alt = stripHtmlToPlainText(cleanImg.alt);
    return cleanImg;
  });

  const resolvedBounds = resolveEntryBounds(entry);
  const cleanedEntry = {
    ...entry,
    images,
    resolvedBounds
  };

  if (typeof cleanedEntry.title === 'string') cleanedEntry.title = stripHtmlToPlainText(cleanedEntry.title);
  if (typeof cleanedEntry.moduleTitle === 'string') cleanedEntry.moduleTitle = stripHtmlToPlainText(cleanedEntry.moduleTitle);
  if (typeof cleanedEntry.attribution === 'string') cleanedEntry.attribution = sanitizeMapAttribution(cleanedEntry.attribution);
  if (typeof cleanedEntry.credit === 'string') cleanedEntry.credit = sanitizeMapAttribution(cleanedEntry.credit);
  if (typeof cleanedEntry.copyright === 'string') cleanedEntry.copyright = stripHtmlToPlainText(cleanedEntry.copyright);
  if (typeof cleanedEntry.source === 'string') cleanedEntry.source = stripHtmlToPlainText(cleanedEntry.source);
  if (typeof cleanedEntry.description === 'string') cleanedEntry.description = stripHtmlToPlainText(cleanedEntry.description);
  if (typeof cleanedEntry.tags === 'string') cleanedEntry.tags = stripHtmlToPlainText(cleanedEntry.tags);

  return cleanedEntry;
}

export async function searchMaps(query, { modulePath = '', limit = 20, kind = 'map' } = {}) {
  const plugin = getMapPlugin();
  const clean = String(query || '').trim();
  if (!plugin || !clean) return [];

  try {
    const res = await plugin.searchMaps({
      query: clean,
      modulePath: modulePath || '',
      kind: kind || '',
      limit
    });
    const rawResults = Array.isArray(res && res.results) ? res.results : [];
    return rawResults.map(sanitizeIndexItem);
  } catch (err) {
    appLogger.warn('MAP_SEARCH', `Falha ao pesquisar "${clean}" nos módulos visuais`, err);
    return [];
  }
}

export async function searchPhotos(query, { modulePath = '', limit = 40 } = {}) {
  return searchMaps(query, { modulePath, limit, kind: 'photo' });
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function isTocTitle(title) {
  const norm = normalizeAscii(stripHtmlToPlainText(title)).trim();
  if (!norm) return true;
  return (
    norm.includes('indice dos mapas') ||
    norm.includes('indice de mapas') ||
    norm.includes('indice das fotos') ||
    norm.includes('indice de fotos') ||
    norm === 'table of contents' ||
    norm === 'contents' ||
    norm === 'index' ||
    norm === 'indice' ||
    norm === 'sumario'
  );
}

function isValidNativeVisualEntry(item) {
  if (!item || typeof item !== 'object') return false;
  if (item.hasImage === false) return false;
  const cleanTitle = stripHtmlToPlainText(item.title || '');
  if (!cleanTitle || isTocTitle(cleanTitle)) return false;
  if (/^(?:gospel\s+of\s+|evangelho\s+de\s+)?(?:matthew|mark|luke|john|mateus|marcos|lucas|joao)$/i.test(cleanTitle)) {
    return false;
  }
  return true;
}

/**
 * Confirma se uma entrada vinda da tabela `mapverse` realmente existe no índice
 * do módulo SQLite com imagem válida (evita referências quebradas como "18.png").
 */
function resolveValidNativeItemAgainstIndex(item, indexItems) {
  if (!isValidNativeVisualEntry(item)) return null;
  if (!Array.isArray(indexItems) || !indexItems.length) return null;

  const rowid = Number(item.rowid) || 0;
  const idLow = String(item.id || '').trim().toLowerCase();
  const titleNorm = normalizeAscii(stripHtmlToPlainText(item.title || '')).trim();

  let match = null;
  if (rowid > 0) {
    match = indexItems.find((it) => Number(it.rowid) === rowid) || null;
  }
  if (!match && idLow) {
    match = indexItems.find((it) => it.id && String(it.id).trim().toLowerCase() === idLow) || null;
  }
  if (!match && titleNorm) {
    match = indexItems.find((it) => it.title && normalizeAscii(it.title).trim() === titleNorm) || null;
  }

  if (!match || match.hasImage === false || !match.title || isTocTitle(match.title)) {
    return null;
  }

  return {
    ...item,
    id: match.id || item.id || '',
    rowid: Number(match.rowid) > 0 ? Number(match.rowid) : -1,
    title: match.title,
    bounds: isValidGeoBounds(match.bounds) ? match.bounds : (item.bounds || null),
    hasImage: true
  };
}

export function getPhotoSearchTermsForPlace(placeOrName) {
  const name = typeof placeOrName === 'string'
    ? placeOrName
    : (placeOrName && placeOrName.name) || '';
  const key = normalizeAscii(name).trim();
  const out = [];
  const pushUnique = (t) => {
    const clean = String(t || '').trim();
    if (!clean) return;
    if (!out.some((x) => normalizeAscii(x) === normalizeAscii(clean))) {
      out.push(clean);
    }
  };

  if (key && PHOTO_PLACE_TERMS[key]) {
    for (const term of PHOTO_PLACE_TERMS[key]) {
      pushUnique(term);
    }
  }
  if (placeOrName && typeof placeOrName === 'object') {
    if (placeOrName.nameEn) pushUnique(placeOrName.nameEn);
    if (placeOrName.modernName) pushUnique(placeOrName.modernName);
  }
  pushUnique(name);
  if (placeOrName && Array.isArray(placeOrName.aliases)) {
    for (const a of placeOrName.aliases) {
      pushUnique(a);
    }
  }
  return out;
}

function mergeVerseLocations(datasetLocs, textLocs) {
  const merged = [];
  const seenGeo = new Set();
  const seenNames = new Set();

  const registerNames = (loc) => {
    const normName = normalizeAscii(loc.name).trim();
    if (normName) seenNames.add(normName);
    if (loc.nameEn) {
      const normEn = normalizeAscii(loc.nameEn).trim();
      if (normEn) seenNames.add(normEn);
    }
    if (Array.isArray(loc.aliases)) {
      for (const a of loc.aliases) {
        const na = normalizeAscii(a).trim();
        if (na) seenNames.add(na);
      }
    }
  };

  for (const loc of Array.isArray(datasetLocs) ? datasetLocs : []) {
    if (!loc || !loc.name) continue;
    const normName = normalizeAscii(loc.name).trim();
    const geoKey = `${normName}|${Math.round(Number(loc.lat || 0) * 4)}|${Math.round(Number(loc.lng || 0) * 4)}`;
    if (seenGeo.has(geoKey)) continue;
    seenGeo.add(geoKey);
    registerNames(loc);
    merged.push(loc);
  }

  for (const loc of Array.isArray(textLocs) ? textLocs : []) {
    if (!loc || !loc.name) continue;
    const normName = normalizeAscii(loc.name).trim();
    if (seenNames.has(normName)) continue;
    const closeExisting = merged.some(
      (m) => Math.hypot(Number(m.lat) - Number(loc.lat), Number(m.lng) - Number(loc.lng)) < 0.06
    );
    if (closeExisting) continue;
    registerNames(loc);
    merged.push(loc);
  }

  return merged.slice(0, 12);
}

export async function loadMapMarkersForChapter(book, chapter, verses = []) {
  const resultMap = new Map();
  const plugin = getMapPlugin();
  const cacheKey = `${book}:${chapter}`;
  let nativeByVerse = chapterNativeCache.get(cacheKey);

  const nativeLoadPromise = (async () => {
    if (nativeByVerse) return nativeByVerse;
    let loaded = {};
    if (plugin) {
      const { modules } = await listAllVisualModules();
      const hasAnyMapVerse = modules.some((m) => Boolean(m && m.hasMapVerse));
      if (hasAnyMapVerse) {
        try {
          const res = await plugin.getChapterMapMarkers({ book: Number(book), chapter: Number(chapter) });
          loaded = (res && res.verses && typeof res.verses === 'object') ? res.verses : {};
        } catch (err) {
          appLogger.warn('MAP_CHAPTER', `Erro ao consultar mapverse para ${book}:${chapter}`, err);
        }
      }
    }
    chapterNativeCache.set(cacheKey, loaded);
    if (chapterNativeCache.size > 40) {
      const oldest = chapterNativeCache.keys().next().value;
      if (oldest !== undefined) chapterNativeCache.delete(oldest);
    }
    return loaded;
  })();

  const [resolvedNative] = await Promise.all([
    nativeLoadPromise,
    ensureBiblePlacesLoaded().catch(() => false)
  ]);

  nativeByVerse = resolvedNative || {};
  const datasetByVerse = getDatasetLocationsForChapter(book, chapter);

  // 1. Somente versículos com localização geográfica real (OpenBible ou texto) recebem pino azul
  const verseLocationsMap = new Map();
  const neededModulePaths = new Set();

  for (const vObj of Array.isArray(verses) ? verses : []) {
    const vNum = Number(vObj && vObj.verse);
    if (!vNum) continue;

    const datasetLocs = datasetByVerse.get(vNum) || [];
    const textLocs = detectLocationsInVerse(vObj.html || vObj.text || '');
    const locations = mergeVerseLocations(datasetLocs, textLocs);

    if (!locations.length) continue;

    verseLocationsMap.set(vNum, locations);
    const rawNative = Array.isArray(nativeByVerse[String(vNum)]) ? nativeByVerse[String(vNum)] : [];
    for (const item of rawNative) {
      if (item && item.modulePath) {
        neededModulePaths.add(item.modulePath);
      }
    }
  }

  // 2. Valida entradas `mapverse` contra o índice real de cada módulo (descarta entradas quebradas)
  const indexByModPath = new Map();
  if (neededModulePaths.size > 0) {
    await Promise.all(Array.from(neededModulePaths).map(async (modPath) => {
      const idxItems = await getMapModuleIndex(modPath);
      indexByModPath.set(modPath, idxItems);
    }));
  }

  for (const [vNum, locations] of verseLocationsMap.entries()) {
    const rawNative = Array.isArray(nativeByVerse[String(vNum)]) ? nativeByVerse[String(vNum)] : [];
    const validatedNative = rawNative
      .map(sanitizeIndexItem)
      .map((item) => resolveValidNativeItemAgainstIndex(item, indexByModPath.get(item.modulePath)))
      .filter(Boolean);

    const nativeMaps = validatedNative.filter((item) => !item.moduleKind || item.moduleKind !== 'photo');
    const nativePhotos = validatedNative.filter((item) => item.moduleKind === 'photo');

    resultMap.set(vNum, {
      book: Number(book),
      chapter: Number(chapter),
      verse: vNum,
      nativeMaps,
      nativePhotos,
      locations
    });
  }

  return resultMap;
}

export function buildVerseMapPinHtml(verseNum, markerInfo) {
  if (!markerInfo || !Array.isArray(markerInfo.locations) || !markerInfo.locations.length) {
    return '';
  }

  const locNames = markerInfo.locations.map((l) => l.name).filter(Boolean);
  if (!locNames.length) return '';

  const nativeTitles = (markerInfo.nativeMaps || []).map((m) => stripHtmlToPlainText(m.title)).filter(Boolean);

  const labelParts = [`Localizações: ${locNames.join(', ')}`];
  if (nativeTitles.length) labelParts.push(`Mapas: ${nativeTitles.slice(0, 2).join(', ')}`);
  const titleAttr = labelParts.join(' • ');

  const count = locNames.length;
  const safeTitle = titleAttr
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  return (
    `<button type="button" class="v-map-pin-btn" data-map-verse="${Number(verseNum)}" title="${safeTitle}" aria-label="${safeTitle}">` +
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">' +
        '<path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/>' +
      '</svg>' +
      (count > 1 ? `<span class="v-map-pin-count">${count}</span>` : '') +
    '</button>'
  );
}

export async function resolveMapsForMarker(markerInfo) {
  const { modules } = await listMapModules();
  if (!modules.length) return [];

  const scored = [];
  const seenKey = new Set();

  const pushCandidate = (item, score) => {
    const key = `${item.modulePath}::${item.rowid || item.id || item.title}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    scored.push({ ...item, score });
  };

  const locations = (markerInfo && markerInfo.locations) || [];
  const validLocs = locations.filter(
    (l) => l && Number.isFinite(Number(l.lat)) && Number.isFinite(Number(l.lng))
  );

  const locQueries = [];
  const pushLocQuery = (val) => {
    const clean = String(val || '').trim();
    if (!clean) return;
    if (!locQueries.some((x) => normalizeAscii(x) === normalizeAscii(clean))) {
      locQueries.push(clean);
    }
  };

  for (const loc of locations) {
    pushLocQuery(loc.name);
    if (loc.nameEn) pushLocQuery(loc.nameEn);
    for (const q of loc.queries || []) {
      pushLocQuery(q);
    }
  }

  const periodQueries = markerInfo && markerInfo.book
    ? getPeriodQueriesForBook(markerInfo.book, markerInfo.chapter)
    : [];

  const activePath = getSavedActiveMapModulePath();
  const indexByModPath = new Map();

  await Promise.all(modules.map(async (mod) => {
    const indexItems = await getMapModuleIndex(mod.path);
    indexByModPath.set(mod.path, indexItems);
    const modBonus = mod.path === activePath ? 8 : 0;

    for (const item of indexItems) {
      if (!item.title || isTocTitle(item.title)) continue;
      if (item.hasImage === false) continue;

      const hay = normalizeAscii(`${item.title} ${item.tags || ''}`);
      let score = 0;
      let matchedReason = '';

      if (validLocs.length && isValidGeoBounds(item.bounds)) {
        const covered = validLocs.filter((loc) => isPointInBounds(loc.lat, loc.lng, item.bounds));
        if (covered.length > 0) {
          const span = Math.abs(item.bounds.north - item.bounds.south) * Math.abs(item.bounds.east - item.bounds.west);
          const focusBonus = span < 12 ? 36 : (span < 45 ? 28 : (span < 180 ? 20 : 12));
          const coverageRatio = covered.length / validLocs.length;
          score += Math.round(55 + coverageRatio * 35 + Math.min(covered.length - 1, 4) * 12 + focusBonus);
          matchedReason = covered.length === 1
            ? `Cobre ${covered[0].name}`
            : `Cobre ${covered.slice(0, 2).map((l) => l.name).join(', ')}${covered.length > 2 ? ` (+${covered.length - 2})` : ''}`;
        }
      }

      for (let i = 0; i < locQueries.length; i++) {
        const needle = normalizeAscii(locQueries[i]);
        if (needle.length >= 3 && hay.includes(needle)) {
          score += Math.max(10, 38 - i * 2);
          if (!matchedReason) matchedReason = locQueries[i];
        }
      }

      for (let i = 0; i < periodQueries.length; i++) {
        const needle = normalizeAscii(periodQueries[i]);
        if (needle.length >= 3 && hay.includes(needle)) {
          score += Math.max(6, 20 - i * 2);
          if (!matchedReason) matchedReason = periodQueries[i];
        }
      }

      if (score > 0) {
        pushCandidate({
          id: item.id,
          rowid: item.rowid,
          title: item.title,
          modulePath: mod.path,
          moduleTitle: mod.title || mod.name || mod.fileName,
          hasExactBounds: isValidGeoBounds(item.bounds),
          bounds: item.bounds || null,
          sourceType: matchedReason ? 'location' : 'period',
          matchedReason
        }, score + modBonus);
      }
    }
  }));

  // Adiciona mapas nativos somente se existirem no índice real do módulo
  for (const nm of (markerInfo && markerInfo.nativeMaps) || []) {
    if (!nm || nm.moduleKind === 'photo') continue;
    const validNm = resolveValidNativeItemAgainstIndex(
      sanitizeIndexItem(nm),
      indexByModPath.get(nm.modulePath)
    );
    if (validNm) {
      pushCandidate(validNm, 140);
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 22);
}

export async function resolveOverlaysForPlace(place) {
  if (!place) return [];
  return resolveMapsForMarker({
    book: 0,
    chapter: 0,
    verse: 0,
    nativeMaps: [],
    locations: [place]
  });
}

export async function resolvePhotosForPlace(placeOrName, { limit = 30 } = {}) {
  const { modules } = await listPhotoModules();
  if (!modules.length) return [];

  const terms = getPhotoSearchTermsForPlace(placeOrName);
  if (!terms.length) return [];

  const normTerms = terms.map((t) => normalizeAscii(t)).filter((t) => t.length >= 2);
  const scored = [];
  const seen = new Set();

  await Promise.all(modules.map(async (mod) => {
    const items = await getMapModuleIndex(mod.path);
    const modTitle = mod.title || mod.name || mod.fileName;

    for (const item of items) {
      if (!item.title || isTocTitle(item.title) || item.hasImage === false) continue;
      const titleNorm = normalizeAscii(item.title).trim();
      const tagsNorm = normalizeAscii(item.tags || '').trim();

      let score = 0;
      for (let i = 0; i < normTerms.length; i++) {
        const needle = normTerms[i];
        const weight = i === 0 ? 1.15 : 1.0;

        if (titleNorm === needle) {
          score = Math.max(score, Math.round(110 * weight));
        } else if (titleNorm.startsWith(`${needle} `) || titleNorm.startsWith(`${needle},`) || titleNorm.startsWith(`${needle}-`)) {
          score = Math.max(score, Math.round(92 * weight));
        } else if (needle.length >= 4 && titleNorm.includes(needle)) {
          score = Math.max(score, Math.round(68 * weight));
        } else if (needle.length >= 4 && tagsNorm.includes(needle)) {
          score = Math.max(score, Math.round(45 * weight));
        }
      }

      if (score > 0) {
        const key = `${mod.path}::${item.rowid || item.id || item.title}`;
        if (!seen.has(key)) {
          seen.add(key);
          scored.push({
            id: item.id,
            rowid: item.rowid,
            title: item.title,
            modulePath: mod.path,
            moduleTitle: modTitle,
            score
          });
        }
      }
    }
  }));

  scored.sort((a, b) => (b.score - a.score) || a.title.localeCompare(b.title));
  return scored.slice(0, limit);
}

export async function resolvePhotosForMarker(markerInfo, { limit = 30 } = {}) {
  const results = [];
  const seen = new Set();

  const pushUnique = (item) => {
    const key = `${item.modulePath}::${item.rowid || item.id || item.title}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push(item);
  };

  for (const np of (markerInfo && markerInfo.nativePhotos) || []) {
    pushUnique(sanitizeIndexItem(np));
  }

  const locs = (markerInfo && markerInfo.locations) || [];
  for (const loc of locs) {
    const hits = await resolvePhotosForPlace(loc, { limit });
    for (const h of hits) {
      pushUnique(h);
    }
  }

  return results.slice(0, limit);
}

export function parseInternalMapHref(rawHref) {
  const href = String(rawHref || '').trim();
  if (!href) return null;

  const dMatch = /^#d(\d+)/i.exec(href);
  if (dMatch) {
    return { rowid: Number(dMatch[1]) };
  }

  const jMatch = /^#j\s*(.+)$/i.exec(href);
  if (jMatch) {
    return { title: jMatch[1].trim() };
  }

  return null;
}

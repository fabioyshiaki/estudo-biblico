import { appLogger } from '../core/logger.js';
import { translatePersonName, translatePlaceName } from './people-pt-translator.js';

const THEOGRAPHIC_PEOPLE_URL = 'data/theographic-people.json';

let customDbPath = '';
let loadState = 'idle'; // 'idle' | 'loading' | 'loaded' | 'unavailable'
let loadPromise = null;
let peopleList = []; // 0-based; person.id = idx + 1
let placesList = []; // { name, lat, lon, featureType }
let groupsList = []; // { index, name, originalName }
let chaptersMap = {};
let sourceLabel = 'Theographic Bible Metadata (CC BY-SA 4.0)';

const EPITHET_MAP = {
  'the baptist': 'o Batista',
  'baptist': 'o Batista',
  'iscariot': 'Iscariotes',
  'the canaanite': 'o Cananeu',
  'the zealot': 'o Zelote',
  'of arimathea': 'de Arimateia',
  'of tarsus': 'de Tarso',
  'the tax collector': 'o Publicano',
  'the apostle': 'o Apóstolo',
  'the prophet': 'o Profeta',
  'the king': 'o Rei',
  'the younger': 'o Jovem',
  'the elder': 'o Velho'
};

function toInt(val, fallback = 0) {
  const n = Math.trunc(Number(val));
  return Number.isFinite(n) ? n : fallback;
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function translateSurnameOrEpithet(raw) {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const low = clean.toLowerCase();
  if (EPITHET_MAP[low]) return EPITHET_MAP[low];

  const ofM = /^of\s+(.+)$/i.exec(clean);
  if (ofM) {
    const placePt = translatePlaceName(ofM[1].trim());
    return `de ${placePt || ofM[1].trim()}`;
  }

  return translatePersonName(clean) || clean;
}

function formatLifespan(birthYear, deathYear) {
  const b = birthYear !== null && birthYear !== undefined && Number.isFinite(Number(birthYear))
    ? Math.trunc(Number(birthYear))
    : null;
  const d = deathYear !== null && deathYear !== undefined && Number.isFinite(Number(deathYear))
    ? Math.trunc(Number(deathYear))
    : null;

  const fmt = (y) => (y < 0 ? `${Math.abs(y)} a.C.` : `${y} d.C.`);

  if (b !== null && d !== null) return `${fmt(b)} – ${fmt(d)}`;
  if (b !== null) return `n. ${fmt(b)}`;
  if (d !== null) return `m. ${fmt(d)}`;
  return '';
}

function hydratePlaceRef(rawPlace) {
  if (!Array.isArray(rawPlace) || !rawPlace.length) return null;
  const origName = String(rawPlace[0] || '').trim();
  if (!origName) return null;
  const lat = rawPlace[1] !== null && rawPlace[1] !== undefined && Number.isFinite(Number(rawPlace[1]))
    ? Number(rawPlace[1])
    : null;
  const lon = rawPlace[2] !== null && rawPlace[2] !== undefined && Number.isFinite(Number(rawPlace[2]))
    ? Number(rawPlace[2])
    : null;
  const featureType = String(rawPlace[3] || '').trim();
  const ptName = translatePlaceName(origName) || origName;

  return {
    name: ptName,
    originalName: origName,
    lat,
    lon,
    featureType
  };
}

function hydratePeoplePayload(payload) {
  if (!payload || !Array.isArray(payload.people) || !payload.people.length) {
    loadState = 'unavailable';
    return false;
  }

  placesList = (Array.isArray(payload.places) ? payload.places : [])
    .map(hydratePlaceRef)
    .filter(Boolean);

  groupsList = (Array.isArray(payload.groups) ? payload.groups : [])
    .map((g, idx) => {
      if (!Array.isArray(g) || !g.length) return null;
      const orig = String(g[1] || g[0] || '').trim();
      const pt = String(g[0] || translatePersonName(orig) || orig).trim();
      if (!pt && !orig) return null;
      return {
        index: idx,
        name: pt || orig,
        originalName: orig || pt
      };
    })
    .filter(Boolean);

  const rawPeople = payload.people;
  const hydrated = [];

  for (let i = 0; i < rawPeople.length; i++) {
    const tuple = rawPeople[i];
    if (!Array.isArray(tuple) || !tuple.length) {
      hydrated.push(null);
      continue;
    }

    const originalName = String(tuple[0] || '').trim();
    const name = translatePersonName(originalName) || originalName;
    const gender = String(tuple[1] || '').trim();

    const birthYear = (tuple[2] !== null && tuple[2] !== undefined && Number.isFinite(Number(tuple[2])))
      ? Math.trunc(Number(tuple[2]))
      : null;
    const deathYear = (tuple[3] !== null && tuple[3] !== undefined && Number.isFinite(Number(tuple[3])))
      ? Math.trunc(Number(tuple[3]))
      : null;

    const fatherIds = (Array.isArray(tuple[4]) ? tuple[4] : [])
      .map((idx) => toInt(idx, -1) + 1)
      .filter((id) => id > 0);

    const motherIds = (Array.isArray(tuple[5]) ? tuple[5] : [])
      .map((idx) => toInt(idx, -1) + 1)
      .filter((id) => id > 0);

    const parentIds = Array.from(new Set([...fatherIds, ...motherIds]));

    const spouseIds = (Array.isArray(tuple[6]) ? tuple[6] : [])
      .map((idx) => toInt(idx, -1) + 1)
      .filter((id) => id > 0);

    const childIds = (Array.isArray(tuple[7]) ? tuple[7] : [])
      .map((idx) => toInt(idx, -1) + 1)
      .filter((id) => id > 0);

    const siblingIds = (Array.isArray(tuple[8]) ? tuple[8] : [])
      .map((idx) => toInt(idx, -1) + 1)
      .filter((id) => id > 0);

    const rawVerses = Array.isArray(tuple[12]) ? tuple[12] : [];
    const verses = rawVerses
      .filter((v) => Array.isArray(v) && v.length >= 3)
      .map((v) => [toInt(v[0], 0), toInt(v[1], 0), toInt(v[2], 0)])
      .filter((v) => v[0] > 0 && v[1] > 0 && v[2] > 0);

    const rawSurname = typeof tuple[14] === 'string' ? tuple[14].trim() : '';
    const surname = rawSurname ? translateSurnameOrEpithet(rawSurname) : '';

    const isProperName = tuple[15] !== undefined && tuple[15] !== null
      ? Boolean(Number(tuple[15]))
      : !/^(?:a|an|the)\b/i.test(originalName);

    const birthPlaceIdx = tuple[16] !== undefined && tuple[16] !== null ? toInt(tuple[16], -1) : -1;
    const deathPlaceIdx = tuple[17] !== undefined && tuple[17] !== null ? toInt(tuple[17], -1) : -1;

    const birthPlace = birthPlaceIdx >= 0 && placesList[birthPlaceIdx]
      ? { ...placesList[birthPlaceIdx], index: birthPlaceIdx }
      : null;

    const deathPlace = deathPlaceIdx >= 0 && placesList[deathPlaceIdx]
      ? { ...placesList[deathPlaceIdx], index: deathPlaceIdx }
      : null;

    const groupIndices = Array.isArray(tuple[18]) ? tuple[18] : [];
    const groups = groupIndices
      .map((gIdx) => {
        const idx = toInt(gIdx, -1);
        return idx >= 0 && groupsList[idx] ? groupsList[idx] : null;
      })
      .filter(Boolean);

    const explicitCount = tuple[19] !== undefined && tuple[19] !== null ? toInt(tuple[19], -1) : -1;
    const tuple9Count = typeof tuple[9] === 'number' ? toInt(tuple[9], -1) : -1;
    const verseCount = explicitCount >= 0
      ? explicitCount
      : (tuple9Count >= 0 ? tuple9Count : verses.length);

    let easton = null;
    if (Array.isArray(tuple[20]) && tuple[20].length >= 2) {
      const eTerm = String(tuple[20][0] || '').trim();
      const eDef = String(tuple[20][1] || '').trim();
      if (eTerm && eDef) {
        easton = { term: eTerm, definition: eDef };
      }
    }

    const lifespanLabel = formatLifespan(birthYear, deathYear);
    const searchHay = normalizeAscii([
      name,
      originalName,
      surname,
      rawSurname,
      lifespanLabel,
      birthPlace ? `${birthPlace.name} ${birthPlace.originalName}` : '',
      deathPlace ? `${deathPlace.name} ${deathPlace.originalName}` : '',
      ...groups.map((g) => `${g.name} ${g.originalName}`)
    ].join(' '));

    hydrated.push({
      id: i + 1,
      index: i,
      name,
      originalName,
      surname,
      originalSurname: rawSurname,
      gender,
      isProperName,
      birthYear,
      deathYear,
      lifespanLabel,
      birthPlace,
      deathPlace,
      fatherIds,
      motherIds,
      parentIds,
      spouseIds,
      childIds,
      siblingIds,
      groups,
      verseCount,
      verses,
      easton,
      _searchHay: searchHay
    });
  }

  peopleList = hydrated;
  chaptersMap = (payload.chapters && typeof payload.chapters === 'object') ? payload.chapters : {};
  sourceLabel = String(payload.source || 'Theographic Bible Metadata (CC BY-SA 4.0)').trim();
  loadState = 'loaded';
  return true;
}

export function setPeopleDbPath(path) {
  customDbPath = String(path || '').trim();
}

export function resolvePeopleDbPath() {
  return customDbPath || THEOGRAPHIC_PEOPLE_URL;
}

export function clearPeopleCache() {
  // O JSON embutido no APK é imutável durante a sessão; mantém o estado carregado.
}

export function ensureTheographicPeopleLoaded() {
  if (loadState === 'loaded') return Promise.resolve(true);
  if (loadState === 'unavailable') return Promise.resolve(false);
  if (loadPromise) return loadPromise;
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') {
    loadState = 'unavailable';
    return Promise.resolve(false);
  }

  loadState = 'loading';
  loadPromise = window.fetch(THEOGRAPHIC_PEOPLE_URL)
    .then((resp) => {
      if (!resp || !resp.ok) return null;
      return resp.json();
    })
    .then((payload) => {
      if (payload && hydratePeoplePayload(payload)) {
        return true;
      }
      loadState = 'unavailable';
      return false;
    })
    .catch((err) => {
      loadState = 'unavailable';
      appLogger.warn('PEOPLE_THEO', 'Base de pessoas indisponível no APK atual', err);
      return false;
    });

  return loadPromise;
}

export function hasPeopleDb() {
  return loadState === 'loaded' || loadState === 'loading' || loadState === 'idle';
}

export function isPeopleDbLoaded() {
  return loadState === 'loaded' && peopleList.length > 0;
}

export function getPeopleDatasetInfo() {
  return {
    loaded: isPeopleDbLoaded(),
    source: isPeopleDbLoaded() ? 'theographic' : 'none',
    count: peopleList.filter(Boolean).length,
    groupCount: groupsList.length,
    placeCount: placesList.length,
    attribution: sourceLabel
  };
}

export function getAllPeopleGroups() {
  return groupsList.slice();
}

function toPersonSummary(p) {
  if (!p) return null;
  return {
    id: p.id,
    name: p.name,
    originalName: p.originalName,
    surname: p.surname,
    gender: p.gender,
    isProperName: p.isProperName,
    birthYear: p.birthYear,
    deathYear: p.deathYear,
    lifespanLabel: p.lifespanLabel,
    birthPlace: p.birthPlace,
    deathPlace: p.deathPlace,
    groups: p.groups,
    verseCount: p.verseCount,
    hasEaston: Boolean(p.easton)
  };
}

function getRawPersonById(personId) {
  const pid = toInt(personId, 0);
  if (pid <= 0 || pid > peopleList.length) return null;
  return peopleList[pid - 1] || null;
}

export async function getChapterPeopleMap(book, chapter) {
  const b = toInt(book, 0);
  const c = toInt(chapter, 0);
  const byVerse = new Map();
  if (b <= 0 || c <= 0) return byVerse;

  const ready = await ensureTheographicPeopleLoaded();
  if (!ready) return byVerse;

  const chapObj = chaptersMap[`${b}:${c}`];
  if (!chapObj || typeof chapObj !== 'object') return byVerse;

  for (const [vKey, idxList] of Object.entries(chapObj)) {
    const vNum = toInt(vKey, 0);
    if (vNum <= 0 || !Array.isArray(idxList)) continue;

    const list = [];
    const seen = new Set();
    for (const rawIdx of idxList) {
      const p = getRawPersonById(toInt(rawIdx, -1) + 1);
      if (!p || seen.has(p.id)) continue;
      seen.add(p.id);
      list.push(toPersonSummary(p));
    }

    if (list.length) {
      byVerse.set(vNum, list);
    }
  }

  return byVerse;
}

export async function getPeopleForVerse(book, chapter, verse) {
  const v = toInt(verse, 0);
  if (v <= 0) return [];
  const map = await getChapterPeopleMap(book, chapter);
  return map.get(v) || [];
}

export async function searchPeople(query, { limit = 60, groupIndex = -1 } = {}) {
  const ready = await ensureTheographicPeopleLoaded();
  if (!ready) return [];

  const gIdx = toInt(groupIndex, -1);
  const normQ = normalizeAscii(query);
  const tokens = normQ ? normQ.split(/\s+/).filter(Boolean) : [];
  const maxItems = Math.max(10, Math.min(toInt(limit, 60), 250));

  const out = [];
  for (const p of peopleList) {
    if (!p) continue;
    if (gIdx >= 0 && !p.groups.some((g) => g.index === gIdx)) continue;

    if (tokens.length) {
      let ok = true;
      for (const t of tokens) {
        if (!p._searchHay.includes(t)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
    }

    out.push(toPersonSummary(p));
    if (out.length >= maxItems) break;
  }

  out.sort((a, b) => (b.verseCount - a.verseCount) || a.name.localeCompare(b.name, 'pt'));
  return out;
}

export async function getPersonFamilyContext(personId) {
  const ready = await ensureTheographicPeopleLoaded();
  if (!ready) return null;

  const person = getRawPersonById(personId);
  if (!person) return null;

  const mapIds = (ids) => (Array.isArray(ids) ? ids : [])
    .map((id) => getRawPersonById(id))
    .filter(Boolean)
    .map(toPersonSummary);

  return {
    person: {
      id: person.id,
      index: person.index,
      name: person.name,
      originalName: person.originalName,
      surname: person.surname,
      originalSurname: person.originalSurname,
      gender: person.gender,
      isProperName: person.isProperName,
      birthYear: person.birthYear,
      deathYear: person.deathYear,
      lifespanLabel: person.lifespanLabel,
      birthPlace: person.birthPlace,
      deathPlace: person.deathPlace,
      groups: person.groups.slice(),
      verseCount: person.verseCount,
      verses: person.verses.slice(),
      easton: person.easton ? { ...person.easton } : null
    },
    fathers: mapIds(person.fatherIds),
    mothers: mapIds(person.motherIds),
    parents: mapIds(person.parentIds),
    spouses: mapIds(person.spouseIds),
    children: mapIds(person.childIds),
    siblings: mapIds(person.siblingIds),
    sourceAttribution: sourceLabel
  };
}

export async function getAllDatedPeople() {
  const ready = await ensureTheographicPeopleLoaded();
  if (!ready) return [];

  return peopleList
    .filter((p) => p && (p.birthYear !== null || p.deathYear !== null))
    .map(toPersonSummary);
}

if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
  ensureTheographicPeopleLoaded().catch(() => {});
}

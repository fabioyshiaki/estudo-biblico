import { appLogger } from '../core/logger.js';
import { loadEbAppJson } from './ebapp.js';
import { translatePlaceName } from './people-pt-translator.js';
import {
  BIBLICAL_ERAS,
  getEraMeta,
  formatEventYear,
  parseEventDurationYears,
  translateEventDuration,
  translateEventParticipantName,
  translateEventTitle
} from './events-pt-translator.js';

// Base Theographic: módulo de Aplicações EventosTheographic.ebapp.

const SHORT_BOOK_ABBR = [
  '',
  'Gn', 'Êx', 'Lv', 'Nm', 'Dt', 'Js', 'Jz', 'Rt', '1Sm', '2Sm',
  '1Rs', '2Rs', '1Cr', '2Cr', 'Ed', 'Ne', 'Et', 'Jó', 'Sl', 'Pv',
  'Ec', 'Ct', 'Is', 'Jr', 'Lm', 'Ez', 'Dn', 'Os', 'Jl', 'Am',
  'Ob', 'Jn', 'Mq', 'Na', 'Hc', 'Sf', 'Ag', 'Zc', 'Ml',
  'Mt', 'Mc', 'Lc', 'Jo', 'At', 'Rm', '1Co', '2Co', 'Gl', 'Ef',
  'Fp', 'Cl', '1Ts', '2Ts', '1Tm', '2Tm', 'Tt', 'Fm', 'Hb', 'Tg',
  '1Pe', '2Pe', '1Jo', '2Jo', '3Jo', 'Jd', 'Ap'
];

let loadState = 'idle'; // 'idle' | 'loading' | 'loaded' | 'unavailable'
let loadPromise = null;
let eventsList = []; // 0-based; event.id = idx + 1
let chaptersMap = {};
let sourceLabel = 'Theographic Bible Metadata (CC BY-SA 4.0)';
let pretranslatedCount = 0;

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

function stripPlaceQualifier(str) {
  return String(str || '')
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .replace(/\s+\d+$/g, '')
    .trim();
}

function formatRangeLabel(book, startChap, startVerse, endChap, endVerse) {
  const abbr = SHORT_BOOK_ABBR[book] || String(book);
  if (startChap === endChap) {
    if (startVerse === endVerse) {
      return `${abbr} ${startChap}:${startVerse}`;
    }
    return `${abbr} ${startChap}:${startVerse}–${endVerse}`;
  }
  return `${abbr} ${startChap}:${startVerse}–${endChap}:${endVerse}`;
}

function hydrateRanges(rawRanges) {
  if (!Array.isArray(rawRanges)) return [];
  const out = [];
  for (const r of rawRanges) {
    if (!Array.isArray(r) || r.length < 5) continue;
    const book = toInt(r[0], 0);
    const startChapter = toInt(r[1], 0);
    const startVerse = toInt(r[2], 0);
    const endChapter = toInt(r[3], startChapter);
    const endVerse = toInt(r[4], startVerse);
    if (book <= 0 || startChapter <= 0 || startVerse <= 0) continue;

    out.push({
      book,
      startChapter,
      startVerse,
      endChapter,
      endVerse,
      label: formatRangeLabel(book, startChapter, startVerse, endChapter, endVerse)
    });
  }
  return out;
}

function hydrateEventsPayload(payload) {
  if (!payload || !Array.isArray(payload.events) || !payload.events.length) {
    loadState = 'unavailable';
    return false;
  }

  const hydrated = [];
  let ptCount = 0;

  for (let i = 0; i < payload.events.length; i++) {
    const tuple = payload.events[i];
    if (!Array.isArray(tuple) || !tuple.length) {
      hydrated.push(null);
      continue;
    }

    // Módulo traduzido (v1.1): [0], participantes [6] e lugares [7] já vêm
    // em português; [11] guarda os originais em inglês só para busca.
    // Módulo antigo cai nos mapas em tempo de execução, só como reserva.
    const originais = (tuple[11] && typeof tuple[11] === 'object') ? tuple[11] : null;
    const moduloTraduzido = Boolean(originais);
    const originalTitle = moduloTraduzido
      ? String(originais.tituloOriginal || tuple[0] || '').trim()
      : String(tuple[0] || '').trim();
    const pretranslatedTitle = typeof tuple[10] === 'string' ? tuple[10].trim() : '';
    if (pretranslatedTitle) ptCount++;
    const title = pretranslatedTitle
      || (moduloTraduzido ? String(tuple[0] || '').trim() : '')
      || translateEventTitle(originalTitle) || originalTitle;

    const rawYear = tuple[1];
    const startYear = (rawYear !== null && rawYear !== undefined && Number.isFinite(Number(rawYear)))
      ? Math.trunc(Number(rawYear))
      : null;
    const yearLabel = formatEventYear(startYear);
    const rawDuration = String(tuple[2] || '').trim();
    const duration = translateEventDuration(rawDuration);
    const durationYears = parseEventDurationYears(rawDuration);
    const wholeYears = durationYears >= 1 ? Math.round(durationYears) : 0;
    const endYear = startYear !== null
      ? Math.min(100, startYear + wholeYears)
      : null;

    const era = String(tuple[3] || 'creation_patriarchs').trim();
    const eraMeta = getEraMeta(era);
    const verseCount = toInt(tuple[4], 0);
    const ranges = hydrateRanges(tuple[5]);

    const participantesOriginais = moduloTraduzido && Array.isArray(originais.participantesOriginais)
      ? originais.participantesOriginais : [];
    const participants = (Array.isArray(tuple[6]) ? tuple[6] : [])
      .map((valor, idx) => {
        const texto = String(valor || '').trim();
        if (!texto) return null;
        if (moduloTraduzido) {
          return { name: texto, originalName: String(participantesOriginais[idx] || texto).trim() };
        }
        return {
          name: translateEventParticipantName(texto) || texto,
          originalName: texto
        };
      })
      .filter(Boolean);

    const lugaresOriginais = moduloTraduzido && Array.isArray(originais.lugaresOriginais)
      ? originais.lugaresOriginais : [];
    const locations = (Array.isArray(tuple[7]) ? tuple[7] : [])
      .map((valor, idx) => {
        const texto = String(valor || '').trim();
        if (!texto) return null;
        if (moduloTraduzido) {
          return { name: texto, originalName: String(lugaresOriginais[idx] || texto).trim() };
        }
        return {
          name: translatePlaceName(texto) || texto,
          originalName: texto
        };
      })
      .filter(Boolean);

    const locationNormSet = new Set();
    for (const loc of locations) {
      const nPt = normalizeAscii(loc.name);
      const nPtBase = normalizeAscii(stripPlaceQualifier(loc.name));
      const nOrig = normalizeAscii(loc.originalName);
      const nOrigBase = normalizeAscii(stripPlaceQualifier(loc.originalName));
      if (nPt) locationNormSet.add(nPt);
      if (nPtBase) locationNormSet.add(nPtBase);
      if (nOrig) locationNormSet.add(nOrig);
      if (nOrigBase) locationNormSet.add(nOrigBase);
    }

    const predecessorIds = (Array.isArray(tuple[8]) ? tuple[8] : [])
      .map((idx) => toInt(idx, -1) + 1)
      .filter((id) => id > 0);

    const successorIds = (Array.isArray(tuple[9]) ? tuple[9] : [])
      .map((idx) => toInt(idx, -1) + 1)
      .filter((id) => id > 0);

    const searchParts = [
      title,
      originalTitle,
      yearLabel,
      eraMeta.label,
      ...participants.map((p) => `${p.name} ${p.originalName}`),
      ...locations.map((l) => `${l.name} ${l.originalName}`),
      ...ranges.slice(0, 6).map((r) => r.label)
    ];

    hydrated.push({
      id: i + 1,
      index: i,
      title,
      originalTitle,
      startYear,
      endYear,
      yearLabel,
      duration,
      durationYears,
      rawDuration,
      era: eraMeta.id,
      eraLabel: eraMeta.label,
      eraShortLabel: eraMeta.shortLabel,
      eraColor: eraMeta.color,
      verseCount,
      ranges,
      participants,
      locations,
      predecessorIds,
      successorIds,
      _locationNormSet: locationNormSet,
      _searchHay: normalizeAscii(searchParts.join(' '))
    });
  }

  eventsList = hydrated;
  chaptersMap = (payload.chapters && typeof payload.chapters === 'object') ? payload.chapters : {};
  sourceLabel = String(payload.source || 'Theographic Bible Metadata (CC BY-SA 4.0)').trim();
  pretranslatedCount = ptCount;
  loadState = 'loaded';
  return true;
}

export function ensureTheographicEventsLoaded() {
  if (loadState === 'loaded') return Promise.resolve(true);
  if (loadState === 'unavailable') return Promise.resolve(false);
  if (loadPromise) return loadPromise;
  loadState = 'loading';
  loadPromise = loadEbAppJson('eventos', 'dados')
    .catch(() => null)
    .then((payload) => {
      if (payload && hydrateEventsPayload(payload)) {
        return true;
      }
      loadState = 'unavailable';
      return false;
    })
    .catch((err) => {
      loadState = 'unavailable';
      appLogger.warn('EVENTS_THEO', 'Módulo de Eventos (EventosTheographic.ebapp) não instalado', err);
      return false;
    });

  return loadPromise;
}

export function hasEventsDataset() {
  return loadState === 'loaded' || loadState === 'loading' || loadState === 'idle';
}

export function isEventsDatasetLoaded() {
  return loadState === 'loaded' && eventsList.length > 0;
}

export function getEventsDatasetInfo() {
  return {
    loaded: isEventsDatasetLoaded(),
    count: eventsList.filter(Boolean).length,
    translatedCount: pretranslatedCount,
    attribution: sourceLabel
  };
}

export function getAllBiblicalEras() {
  const counts = new Map();
  for (const ev of eventsList) {
    if (!ev) continue;
    counts.set(ev.era, (counts.get(ev.era) || 0) + 1);
  }
  return BIBLICAL_ERAS.map((era) => ({
    ...era,
    count: counts.get(era.id) || 0
  }));
}

export function clearEventsCache() {
  // O JSON embutido no APK é imutável durante a sessão; mantém o estado carregado.
}

function toEventSummary(ev) {
  if (!ev) return null;
  return {
    id: ev.id,
    title: ev.title,
    originalTitle: ev.originalTitle,
    startYear: ev.startYear,
    endYear: ev.endYear,
    yearLabel: ev.yearLabel,
    duration: ev.duration,
    durationYears: ev.durationYears,
    era: ev.era,
    eraLabel: ev.eraLabel,
    eraShortLabel: ev.eraShortLabel,
    eraColor: ev.eraColor,
    verseCount: ev.verseCount,
    firstRangeLabel: ev.ranges[0] ? ev.ranges[0].label : '',
    participantCount: ev.participants.length,
    locationCount: ev.locations.length
  };
}

function getRawEventById(eventId) {
  const eid = toInt(eventId, 0);
  if (eid <= 0 || eid > eventsList.length) return null;
  return eventsList[eid - 1] || null;
}

function buildPlaceMatchSet(placeOrName) {
  const names = new Set();
  const addName = (val) => {
    const clean = String(val || '').trim();
    if (!clean) return;
    const norm = normalizeAscii(clean);
    if (norm) names.add(norm);
    const base = normalizeAscii(stripPlaceQualifier(clean));
    if (base) names.add(base);
  };

  if (typeof placeOrName === 'string') {
    addName(placeOrName);
    const pt = translatePlaceName(placeOrName);
    if (pt) addName(pt);
  } else if (placeOrName && typeof placeOrName === 'object') {
    addName(placeOrName.name);
    addName(placeOrName.nameEn);
    addName(placeOrName.originalName);
    addName(placeOrName.enName);
    if (Array.isArray(placeOrName.aliases)) {
      for (const al of placeOrName.aliases) {
        addName(al);
      }
    }
  }

  return names;
}

export async function getEventsForPlace(placeOrName, { limit = 40 } = {}) {
  const ready = await ensureTheographicEventsLoaded();
  if (!ready) {
    return { events: [], total: 0 };
  }

  const targetNames = buildPlaceMatchSet(placeOrName);
  if (!targetNames.size) {
    return { events: [], total: 0 };
  }

  const maxItems = Math.max(5, Math.min(toInt(limit, 40), 200));
  const matched = [];

  for (const ev of eventsList) {
    if (!ev || !ev._locationNormSet || !ev._locationNormSet.size) continue;
    let hit = false;
    for (const candidate of targetNames) {
      if (ev._locationNormSet.has(candidate)) {
        hit = true;
        break;
      }
    }
    if (hit) {
      matched.push(ev);
    }
  }

  return {
    events: matched.slice(0, maxItems).map(toEventSummary),
    total: matched.length
  };
}

export async function getChapterEventsMap(book, chapter) {
  const b = toInt(book, 0);
  const c = toInt(chapter, 0);
  const byVerse = new Map();
  if (b <= 0 || c <= 0) return byVerse;

  const ready = await ensureTheographicEventsLoaded();
  if (!ready) return byVerse;

  const chapObj = chaptersMap[`${b}:${c}`];
  if (!chapObj || typeof chapObj !== 'object') return byVerse;

  for (const [vKey, idxList] of Object.entries(chapObj)) {
    const vNum = toInt(vKey, 0);
    if (vNum <= 0 || !Array.isArray(idxList)) continue;

    const list = [];
    const seen = new Set();
    for (const rawIdx of idxList) {
      const ev = getRawEventById(toInt(rawIdx, -1) + 1);
      if (!ev || seen.has(ev.id)) continue;
      seen.add(ev.id);
      list.push(toEventSummary(ev));
    }

    if (list.length) {
      byVerse.set(vNum, list);
    }
  }

  return byVerse;
}

export async function getEventsForVerse(book, chapter, verse) {
  const v = toInt(verse, 0);
  if (v <= 0) return [];
  const map = await getChapterEventsMap(book, chapter);
  return map.get(v) || [];
}

export async function getChapterChronologyRange(book, chapter) {
  const map = await getChapterEventsMap(book, chapter);
  let minYear = Infinity;
  let maxYear = -Infinity;

  for (const list of map.values()) {
    for (const ev of list) {
      if (ev.startYear !== null && Number.isFinite(ev.startYear)) {
        if (ev.startYear < minYear) minYear = ev.startYear;
        if (ev.startYear > maxYear) maxYear = ev.startYear;
      }
    }
  }

  if (!Number.isFinite(minYear)) {
    return { minYear: null, maxYear: null, label: '' };
  }

  const label = minYear === maxYear
    ? formatEventYear(minYear)
    : `${formatEventYear(minYear)} – ${formatEventYear(maxYear)}`;

  return { minYear, maxYear, label };
}

export async function getEventById(eventId) {
  const ready = await ensureTheographicEventsLoaded();
  if (!ready) return null;
  const ev = getRawEventById(eventId);
  if (!ev) return null;
  return {
    ...ev,
    ranges: ev.ranges.slice(),
    participants: ev.participants.slice(),
    locations: ev.locations.slice(),
    predecessorIds: ev.predecessorIds.slice(),
    successorIds: ev.successorIds.slice()
  };
}

export async function listEvents({ era = 'all', query = '', limit = 1000 } = {}) {
  const ready = await ensureTheographicEventsLoaded();
  if (!ready) return [];

  const cleanEra = String(era || 'all').trim();
  const normQ = normalizeAscii(query);
  const tokens = normQ ? normQ.split(/\s+/).filter(Boolean) : [];
  const maxItems = Math.max(10, Math.min(toInt(limit, 1000), 2000));

  const out = [];
  for (const ev of eventsList) {
    if (!ev) continue;
    if (cleanEra && cleanEra !== 'all' && ev.era !== cleanEra) continue;

    if (tokens.length) {
      let allMatch = true;
      for (const t of tokens) {
        if (!ev._searchHay.includes(t)) {
          allMatch = false;
          break;
        }
      }
      if (!allMatch) continue;
    }

    out.push(toEventSummary(ev));
    if (out.length >= maxItems) break;
  }

  return out;
}

export async function getEventDetailContext(eventId) {
  const ready = await ensureTheographicEventsLoaded();
  if (!ready) return null;

  const ev = getRawEventById(eventId);
  if (!ev) return null;

  const predecessors = ev.predecessorIds
    .map((id) => getRawEventById(id))
    .filter(Boolean)
    .map(toEventSummary);

  const successors = ev.successorIds
    .map((id) => getRawEventById(id))
    .filter(Boolean)
    .map(toEventSummary);

  const linkedIds = new Set([ev.id, ...ev.predecessorIds, ...ev.successorIds]);
  const contemporaries = [];

  if (ev.startYear !== null) {
    const evStart = ev.startYear;
    const evEnd = ev.endYear !== null ? Math.max(evStart, ev.endYear) : evStart;
    const windowYears = evStart > -10 ? 8 : (evStart > -600 ? 25 : 50);
    const scored = [];

    for (const other of eventsList) {
      if (!other || linkedIds.has(other.id) || other.startYear === null) continue;
      const oStart = other.startYear;
      const oEnd = other.endYear !== null ? Math.max(oStart, other.endYear) : oStart;
      const overlaps = oStart <= evEnd && oEnd >= evStart;
      const gap = overlaps ? 0 : Math.min(Math.abs(oStart - evEnd), Math.abs(evStart - oEnd));

      if (overlaps || gap <= windowYears) {
        const dist = Math.abs(oStart - evStart);
        scored.push({ other, gap, dist });
      }
    }

    scored.sort((a, b) => (a.gap - b.gap) || (a.dist - b.dist) || (a.other.index - b.other.index));
    for (const item of scored) {
      contemporaries.push(toEventSummary(item.other));
    }
  }

  const prevInTimeline = ev.index > 0 ? toEventSummary(eventsList[ev.index - 1]) : null;
  const nextInTimeline = (ev.index + 1 < eventsList.length)
    ? toEventSummary(eventsList[ev.index + 1])
    : null;

  return {
    event: {
      id: ev.id,
      index: ev.index,
      title: ev.title,
      originalTitle: ev.originalTitle,
      startYear: ev.startYear,
      endYear: ev.endYear,
      yearLabel: ev.yearLabel,
      duration: ev.duration,
      durationYears: ev.durationYears,
      era: ev.era,
      eraLabel: ev.eraLabel,
      eraShortLabel: ev.eraShortLabel,
      eraColor: ev.eraColor,
      verseCount: ev.verseCount,
      ranges: ev.ranges.slice(),
      participants: ev.participants.slice(),
      locations: ev.locations.slice()
    },
    predecessors,
    successors,
    contemporaries,
    prevInTimeline,
    nextInTimeline,
    totalEvents: eventsList.length,
    sourceAttribution: sourceLabel
  };
}

if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
  ensureTheographicEventsLoaded().catch(() => {});
}

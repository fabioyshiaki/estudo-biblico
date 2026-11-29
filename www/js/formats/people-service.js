import { nativeBridge } from '../bridge/native-bridge.js';
import { store } from '../core/store.js';
import { getBookName } from '../core/canon.js';
import { appLogger } from '../core/logger.js';
import {
  translatePersonName,
  translatePlaceName,
  expandPeopleSearchTerms
} from './people-pt-translator.js';

const THEOGRAPHIC_PEOPLE_URL = 'data/theographic-people.json';
const PEOPLE_DB_PATH_KEY = 'estudo_biblico_people_db_path_v1';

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

// Estado do banco nativo legado (peopledata.mybible)
const chapterPeopleCache = new Map();
const personByIdCache = new Map();
const parsedTreeCache = new Map();
let cachedDetectedPath = '';

// Estado da base completa Theographic (embutida no APK via GitHub Actions)
let theoState = 'idle'; // 'idle' | 'loading' | 'loaded' | 'unavailable'
let theoLoadPromise = null;
let theoPeople = []; // índice 0-based; person.id = idx + 1
let theoChapters = {};
let theoSourceLabel = 'Theographic Bible Metadata (CC BY-SA 4.0)';
let theoVersesByPerson = null; // Map<personId, Array<{ book, chapter, verse, ref }>>

function extractRows(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.rows)) return res.rows;
  if (res && Array.isArray(res.results)) return res.results;
  return [];
}

function getField(row, lowerName, fallback = '') {
  if (!row || typeof row !== 'object') return fallback;
  if (row[lowerName] !== undefined && row[lowerName] !== null) return row[lowerName];
  for (const key of Object.keys(row)) {
    if (key.toLowerCase() === lowerName) {
      return row[key] !== undefined && row[key] !== null ? row[key] : fallback;
    }
  }
  return fallback;
}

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

/**
 * Converte uma string de ano bíblico (ex.: "1996 BC", "30 AD", "1996 a.C.", -1996)
 * para inteiro negativo (a.C.) ou positivo (d.C.), ou null se indisponível.
 */
export function parseBiblicalYearNum(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const n = Math.trunc(raw);
    return n !== 0 ? n : null;
  }

  const str = String(raw).trim();
  if (!str) return null;

  if (/^-?\d{1,5}$/.test(str)) {
    const n = Number(str);
    return Number.isFinite(n) && n !== 0 ? Math.trunc(n) : null;
  }

  const bcMatch = /(\d{1,5})\s*(?:BC|B\.C\.|a\.C\.)/i.exec(str);
  if (bcMatch) {
    const n = Number(bcMatch[1]);
    return Number.isFinite(n) && n > 0 ? -Math.trunc(n) : null;
  }

  const adMatch = /(?:AD|A\.D\.|d\.C\.)\s*(\d{1,4})|(\d{1,4})\s*(?:AD|A\.D\.|d\.C\.)/i.exec(str);
  if (adMatch) {
    const n = Number(adMatch[1] || adMatch[2]);
    return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
  }

  return null;
}

export function formatYearNumPt(yearNum) {
  if (yearNum === null || yearNum === undefined || !Number.isFinite(Number(yearNum))) return '';
  const n = Math.trunc(Number(yearNum));
  if (n === 0) return '';
  return n < 0 ? `${Math.abs(n)} a.C.` : `${n} d.C.`;
}

function translateDisambigLabel(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return '';

  let m = /^son of (.+)$/i.exec(clean);
  if (m) return `filho de ${translatePersonName(m[1])}`;
  m = /^daughter of (.+)$/i.exec(clean);
  if (m) return `filha de ${translatePersonName(m[1])}`;
  m = /^father of (.+)$/i.exec(clean);
  if (m) return `pai de ${translatePersonName(m[1])}`;
  m = /^mother of (.+)$/i.exec(clean);
  if (m) return `mãe de ${translatePersonName(m[1])}`;
  m = /^wife of (.+)$/i.exec(clean);
  if (m) return `esposa de ${translatePersonName(m[1])}`;
  m = /^husband of (.+)$/i.exec(clean);
  if (m) return `marido de ${translatePersonName(m[1])}`;
  m = /^brother of (.+)$/i.exec(clean);
  if (m) return `irmão de ${translatePersonName(m[1])}`;
  m = /^sister of (.+)$/i.exec(clean);
  if (m) return `irmã de ${translatePersonName(m[1])}`;
  m = /^king of (.+)$/i.exec(clean);
  if (m) return `rei de ${translatePlaceName(m[1])}`;
  m = /^queen of (.+)$/i.exec(clean);
  if (m) return `rainha de ${translatePlaceName(m[1])}`;
  m = /^priest of (.+)$/i.exec(clean);
  if (m) return `sacerdote de ${translatePlaceName(m[1])}`;

  const simpleMap = {
    prophet: 'profeta',
    prophetess: 'profetisa',
    priest: 'sacerdote',
    'high priest': 'sumo sacerdote',
    apostle: 'apóstolo',
    disciple: 'discípulo',
    king: 'rei',
    queen: 'rainha',
    judge: 'juiz',
    levite: 'levita',
    scribe: 'escriba',
    patriarch: 'patriarca'
  };
  const low = clean.toLowerCase();
  if (simpleMap[low]) return simpleMap[low];

  return clean;
}

function hydrateTheographicPayload(payload) {
  if (!payload || !Array.isArray(payload.people) || !payload.people.length) {
    theoState = 'unavailable';
    return false;
  }

  const list = [];
  for (let i = 0; i < payload.people.length; i++) {
    const tuple = payload.people[i];
    if (!Array.isArray(tuple) || !tuple.length) {
      list.push(null);
      continue;
    }

    const originalName = String(tuple[0] || '').trim();
    const name = translatePersonName(originalName) || originalName;
    const gender = String(tuple[1] || '').trim().toUpperCase();
    const birthYear = String(tuple[2] || '').trim();
    const deathYear = String(tuple[3] || '').trim();
    const birthYearNum = parseBiblicalYearNum(birthYear);
    const deathYearNum = parseBiblicalYearNum(deathYear);
    const birthPlace = translatePlaceName(String(tuple[4] || '').trim());
    const deathPlace = translatePlaceName(String(tuple[5] || '').trim());
    const fatherIdx = toInt(tuple[6], -1);
    const motherIdx = toInt(tuple[7], -1);
    const partnerIds = Array.isArray(tuple[8])
      ? tuple[8].map((idx) => toInt(idx, -1) + 1).filter((id) => id > 0)
      : [];
    const childIds = Array.isArray(tuple[9])
      ? tuple[9].map((idx) => toInt(idx, -1) + 1).filter((id) => id > 0)
      : [];
    const siblingIds = Array.isArray(tuple[10])
      ? tuple[10].map((idx) => toInt(idx, -1) + 1).filter((id) => id > 0)
      : [];
    const disambig = translateDisambigLabel(tuple[11] || '');

    list.push({
      id: i + 1,
      name,
      originalName,
      gender,
      birthYear,
      deathYear,
      birthYearNum,
      deathYearNum,
      birthPlace,
      deathPlace,
      disambig,
      treeId: 0,
      versesRaw: '',
      fatherId: fatherIdx >= 0 ? fatherIdx + 1 : 0,
      motherId: motherIdx >= 0 ? motherIdx + 1 : 0,
      partnerIds,
      childIds,
      siblingIds,
      _normName: normalizeAscii(name),
      _normOrig: normalizeAscii(originalName)
    });
  }

  theoPeople = list;
  theoChapters = (payload.chapters && typeof payload.chapters === 'object') ? payload.chapters : {};
  theoSourceLabel = String(payload.source || 'Theographic Bible Metadata (CC BY-SA 4.0)').trim();
  theoVersesByPerson = null;
  theoState = 'loaded';
  return true;
}

/**
 * Carrega a base completa de pessoas/genealogia Theographic uma única vez em memória.
 */
export function ensureTheographicPeopleLoaded() {
  if (theoState === 'loaded') return Promise.resolve(true);
  if (theoState === 'unavailable') return Promise.resolve(false);
  if (theoLoadPromise) return theoLoadPromise;
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') {
    theoState = 'unavailable';
    return Promise.resolve(false);
  }

  theoState = 'loading';
  theoLoadPromise = window.fetch(THEOGRAPHIC_PEOPLE_URL)
    .then((resp) => {
      if (!resp || !resp.ok) return null;
      return resp.json();
    })
    .then((payload) => {
      if (payload && hydrateTheographicPayload(payload)) {
        return true;
      }
      theoState = 'unavailable';
      return false;
    })
    .catch((err) => {
      theoState = 'unavailable';
      appLogger.warn('PEOPLE_THEO', 'Base Theographic indisponível; usando contingência SQLite se configurada', err);
      return false;
    });

  return theoLoadPromise;
}

export function isUsingTheographicDataset() {
  return theoState === 'loaded' && theoPeople.length > 0;
}

export function getPeopleDatasetInfo() {
  if (isUsingTheographicDataset()) {
    return {
      source: 'theographic',
      count: theoPeople.filter(Boolean).length,
      attribution: theoSourceLabel
    };
  }
  const dbPath = resolvePeopleDbPath();
  if (dbPath) {
    return {
      source: 'sqlite',
      count: 0,
      attribution: 'peopledata.mybible (viz.bible)'
    };
  }
  return {
    source: 'none',
    count: 0,
    attribution: ''
  };
}

function getTheoPerson(personId) {
  const pid = toInt(personId, 0);
  if (pid <= 0 || pid > theoPeople.length) return null;
  return theoPeople[pid - 1] || null;
}

function toPublicPersonSummary(p) {
  if (!p) return null;
  return {
    id: p.id,
    name: p.name,
    originalName: p.originalName,
    gender: p.gender,
    birthYear: p.birthYear,
    deathYear: p.deathYear,
    birthYearNum: p.birthYearNum !== undefined ? p.birthYearNum : parseBiblicalYearNum(p.birthYear),
    deathYearNum: p.deathYearNum !== undefined ? p.deathYearNum : parseBiblicalYearNum(p.deathYear),
    birthPlace: p.birthPlace,
    deathPlace: p.deathPlace,
    disambig: p.disambig || '',
    treeId: p.treeId || 0,
    fatherId: p.fatherId || 0,
    motherId: p.motherId || 0,
    partnerIds: Array.isArray(p.partnerIds) ? p.partnerIds.slice() : [],
    childIds: Array.isArray(p.childIds) ? p.childIds.slice() : [],
    siblingIds: Array.isArray(p.siblingIds) ? p.siblingIds.slice() : [],
    childCount: Array.isArray(p.childIds) ? p.childIds.length : 0
  };
}

function ensureTheoVersesReverseIndex() {
  if (theoVersesByPerson) return theoVersesByPerson;
  const map = new Map();

  for (const [chapKey, verseObj] of Object.entries(theoChapters)) {
    if (!verseObj || typeof verseObj !== 'object') continue;
    const parts = chapKey.split(':');
    const book = toInt(parts[0], 0);
    const chapter = toInt(parts[1], 0);
    if (book <= 0 || chapter <= 0) continue;
    const abbr = SHORT_BOOK_ABBR[book] || String(book);

    for (const [vKey, idxList] of Object.entries(verseObj)) {
      const verse = toInt(vKey, 0);
      if (verse <= 0 || !Array.isArray(idxList)) continue;
      const ref = `${abbr} ${chapter}:${verse}`;

      for (const rawIdx of idxList) {
        const pid = toInt(rawIdx, -1) + 1;
        if (pid <= 0) continue;
        let bucket = map.get(pid);
        if (!bucket) {
          bucket = [];
          map.set(pid, bucket);
        }
        bucket.push({ book, chapter, verse, ref });
      }
    }
  }

  for (const list of map.values()) {
    list.sort((a, b) => (a.book - b.book) || (a.chapter - b.chapter) || (a.verse - b.verse));
  }

  theoVersesByPerson = map;
  return map;
}

function groupRefsByBook(verseItems) {
  const byBook = new Map();
  for (const it of verseItems) {
    let grp = byBook.get(it.book);
    if (!grp) {
      grp = {
        book: it.book,
        name: getBookName(it.book) || SHORT_BOOK_ABBR[it.book] || String(it.book),
        abbr: SHORT_BOOK_ABBR[it.book] || String(it.book),
        count: 0,
        refs: []
      };
      byBook.set(it.book, grp);
    }
    grp.count++;
    grp.refs.push(it.ref);
  }
  return Array.from(byBook.values());
}

/**
 * Monta os dados da Linha do Tempo de vida de uma pessoa (estilo Begat):
 * janela temporal ±25% ao redor da vida + até 6 contemporâneos relevantes da mesma era.
 */
function buildPersonTimelineData(rawPerson, reverseVerseMap) {
  if (!rawPerson) return null;

  let startYear = rawPerson.birthYearNum;
  let endYear = rawPerson.deathYearNum;
  let startEstimated = false;
  let endEstimated = false;

  if (startYear === null && endYear === null) {
    return null;
  }

  if (startYear !== null && endYear === null) {
    endYear = Math.min(100, startYear + 70);
    endEstimated = true;
  } else if (startYear === null && endYear !== null) {
    startYear = Math.max(-4004, endYear - 70);
    startEstimated = true;
  }

  if (endYear < startYear) {
    const tmp = startYear;
    startYear = endYear;
    endYear = tmp;
  }

  const span = Math.max(15, endYear - startYear);
  const pad = Math.max(25, Math.round(span * 0.25));
  const windowStart = Math.max(-4004, startYear - pad);
  const windowEnd = Math.min(100, endYear + pad);

  // Conjunto de familiares próximos (pais, avós, cônjuges, filhos, netos, irmãos)
  const immediateFamily = new Set();
  const extendedFamily = new Set();

  if (rawPerson.fatherId > 0) immediateFamily.add(rawPerson.fatherId);
  if (rawPerson.motherId > 0) immediateFamily.add(rawPerson.motherId);
  for (const id of rawPerson.partnerIds || []) immediateFamily.add(id);
  for (const id of rawPerson.childIds || []) immediateFamily.add(id);
  for (const id of rawPerson.siblingIds || []) extendedFamily.add(id);

  // Avós e netos
  const fatherObj = rawPerson.fatherId > 0 ? getTheoPerson(rawPerson.fatherId) : null;
  const motherObj = rawPerson.motherId > 0 ? getTheoPerson(rawPerson.motherId) : null;
  if (fatherObj) {
    if (fatherObj.fatherId > 0) extendedFamily.add(fatherObj.fatherId);
    if (fatherObj.motherId > 0) extendedFamily.add(fatherObj.motherId);
  }
  if (motherObj) {
    if (motherObj.fatherId > 0) extendedFamily.add(motherObj.fatherId);
    if (motherObj.motherId > 0) extendedFamily.add(motherObj.motherId);
  }
  for (const cid of rawPerson.childIds || []) {
    const ch = getTheoPerson(cid);
    if (!ch) continue;
    for (const gcid of ch.childIds || []) extendedFamily.add(gcid);
  }

  const candidates = [];
  for (const other of theoPeople) {
    if (!other || other.id === rawPerson.id) continue;
    // Ignora entradas divinas sem ciclo humano de vida
    if (other.originalName === 'God' || other.originalName === 'Holy Spirit') continue;

    const ob = other.birthYearNum;
    const od = other.deathYearNum;
    if (ob === null || od === null || od <= ob) continue;

    // Exige sobreposição real de vida
    const overlapStart = Math.max(startYear, ob);
    const overlapEnd = Math.min(endYear, od);
    const overlapYears = overlapEnd - overlapStart;
    if (overlapYears < 0) continue;

    const mentions = reverseVerseMap ? ((reverseVerseMap.get(other.id) || []).length) : 0;
    const familyBonus = immediateFamily.has(other.id)
      ? 260
      : (extendedFamily.has(other.id) ? 140 : 0);
    const mentionScore = Math.min(220, Math.round(Math.sqrt(mentions) * 14));
    const overlapScore = Math.min(60, Math.round(overlapYears / 2));

    candidates.push({
      other,
      score: familyBonus + mentionScore + overlapScore,
      mentions
    });
  }

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.mentions - a.mentions;
  });

  const chosen = candidates
    .slice(0, 6)
    .map((c) => ({
      id: c.other.id,
      name: c.other.name,
      originalName: c.other.originalName,
      gender: c.other.gender,
      birthYear: c.other.birthYear,
      deathYear: c.other.deathYear,
      startYear: c.other.birthYearNum,
      endYear: c.other.deathYearNum,
      mentions: c.mentions,
      isFamily: immediateFamily.has(c.other.id) || extendedFamily.has(c.other.id)
    }))
    .sort((a, b) => (a.startYear - b.startYear) || (a.endYear - b.endYear));

  return {
    personStart: startYear,
    personEnd: endYear,
    startEstimated,
    endEstimated,
    windowStart,
    windowEnd,
    contemporaries: chosen
  };
}

function buildTheographicUnions(person) {
  const partnerIds = Array.isArray(person.partnerIds) ? person.partnerIds : [];
  const childIds = Array.isArray(person.childIds) ? person.childIds : [];
  const unionsByPartnerId = new Map();

  for (const ptId of partnerIds) {
    const pt = getTheoPerson(ptId);
    if (!pt) continue;
    unionsByPartnerId.set(ptId, {
      partner: toPublicPersonSummary(pt),
      children: []
    });
  }

  const unassignedChildren = [];

  for (const cid of childIds) {
    const child = getTheoPerson(cid);
    if (!child) continue;
    const coParentId = child.fatherId === person.id
      ? child.motherId
      : (child.motherId === person.id ? child.fatherId : 0);

    if (coParentId > 0 && coParentId !== person.id) {
      let union = unionsByPartnerId.get(coParentId);
      if (!union) {
        const coParent = getTheoPerson(coParentId);
        union = {
          partner: coParent ? toPublicPersonSummary(coParent) : null,
          children: []
        };
        unionsByPartnerId.set(coParentId, union);
      }
      union.children.push(toPublicPersonSummary(child));
    } else {
      unassignedChildren.push(toPublicPersonSummary(child));
    }
  }

  const unions = Array.from(unionsByPartnerId.values());
  if (unassignedChildren.length) {
    unions.push({
      partner: null,
      children: unassignedChildren
    });
  }

  unions.sort((a, b) => {
    const aHasPartner = a.partner ? 1 : 0;
    const bHasPartner = b.partner ? 1 : 0;
    if (bHasPartner !== aHasPartner) return bHasPartner - aHasPartner;
    return b.children.length - a.children.length;
  });

  return unions;
}

function buildTheographicTreeForPerson(person) {
  if (!person) return { treeRecord: null, pathIds: [] };

  const hasAnyRelative = Boolean(
    person.fatherId > 0 ||
    person.motherId > 0 ||
    person.partnerIds.length > 0 ||
    person.childIds.length > 0 ||
    person.siblingIds.length > 0
  );
  if (!hasAnyRelative) {
    return { treeRecord: null, pathIds: [person.id] };
  }

  const pathIds = [];
  const pathSeen = new Set();
  let cur = person;
  let guard = 0;

  while (cur && !pathSeen.has(cur.id) && guard < 120) {
    guard++;
    pathSeen.add(cur.id);
    pathIds.push(cur.id);
    const nextParentId = cur.fatherId > 0 ? cur.fatherId : cur.motherId;
    cur = nextParentId > 0 ? getTheoPerson(nextParentId) : null;
  }
  pathIds.reverse();

  const rootPerson = getTheoPerson(pathIds[0]) || person;

  const requiredChildOf = new Map();
  for (let i = 0; i < pathIds.length - 1; i++) {
    requiredChildOf.set(pathIds[i], pathIds[i + 1]);
  }

  const reservedForFocus = new Set(person.childIds);
  const pathSet = new Set(pathIds);
  const placed = new Set();

  const nodesById = new Map();
  const parentById = new Map();
  const depthById = new Map();
  let totalNodes = 0;

  function buildNode(p, parentId, depth) {
    if (!p || placed.has(p.id) || depth > 110) return null;
    placed.add(p.id);

    const partnerSummaries = p.partnerIds
      .map((ptId) => getTheoPerson(ptId))
      .filter(Boolean)
      .map((pt) => ({
        id: pt.id,
        name: pt.name,
        originalName: pt.originalName,
        gender: pt.gender,
        birthYear: pt.birthYear,
        deathYear: pt.deathYear
      }));

    const node = {
      id: p.id,
      name: p.name,
      originalName: p.originalName,
      gender: p.gender,
      birthYear: p.birthYear,
      deathYear: p.deathYear,
      disambig: p.disambig || '',
      fatherId: p.fatherId || 0,
      motherId: p.motherId || 0,
      partners: partnerSummaries,
      depth,
      parentId,
      children: [],
      descendantCount: 0
    };

    totalNodes++;
    nodesById.set(p.id, node);
    parentById.set(p.id, parentId);
    depthById.set(p.id, depth);

    const candidateIds = [];
    const reqChildId = requiredChildOf.get(p.id) || 0;
    if (reqChildId > 0) candidateIds.push(reqChildId);

    for (const cid of p.childIds) {
      if (cid === reqChildId) continue;
      if (placed.has(cid)) continue;
      if (pathSet.has(cid) && reqChildId !== cid) continue;
      if (p.id !== person.id && reservedForFocus.has(cid)) continue;

      const cObj = getTheoPerson(cid);
      if (!cObj) continue;

      if (p.id !== person.id) {
        const preferredParent = cObj.fatherId > 0 ? cObj.fatherId : cObj.motherId;
        if (preferredParent !== p.id) continue;
      }

      candidateIds.push(cid);
    }

    let descCount = 0;
    for (const cid of candidateIds) {
      const cObj = getTheoPerson(cid);
      if (!cObj) continue;
      const childNode = buildNode(cObj, p.id, depth + 1);
      if (childNode) {
        node.children.push(childNode);
        descCount += 1 + (childNode.descendantCount || 0);
      }
    }

    node.descendantCount = descCount;
    return node;
  }

  const root = buildNode(rootPerson, 0, 0);
  if (!root) {
    return { treeRecord: null, pathIds: [person.id] };
  }

  return {
    pathIds,
    treeRecord: {
      id: rootPerson.id,
      root,
      nodesById,
      parentById,
      depthById,
      totalNodes
    }
  };
}

function buildFamilyGraph(person, unions) {
  const father = person.fatherId > 0 ? getTheoPerson(person.fatherId) : null;
  const mother = person.motherId > 0 ? getTheoPerson(person.motherId) : null;

  const grandparents = [];
  const pushGp = (p, side) => {
    if (!p) return;
    if (p.fatherId > 0) {
      const gf = getTheoPerson(p.fatherId);
      if (gf) grandparents.push({ ...toPublicPersonSummary(gf), side, role: 'father' });
    }
    if (p.motherId > 0) {
      const gm = getTheoPerson(p.motherId);
      if (gm) grandparents.push({ ...toPublicPersonSummary(gm), side, role: 'mother' });
    }
  };
  pushGp(father, 'paternal');
  pushGp(mother, 'maternal');

  const unionsWithGrandchildren = unions.map((u) => ({
    partner: u.partner,
    children: u.children.map((childSummary) => {
      const childFull = getTheoPerson(childSummary.id);
      const grandchildren = childFull
        ? childFull.childIds
            .map((gcId) => getTheoPerson(gcId))
            .filter(Boolean)
            .map((gc) => toPublicPersonSummary(gc))
        : [];
      const childPartners = childFull
        ? childFull.partnerIds
            .map((cpId) => getTheoPerson(cpId))
            .filter(Boolean)
            .map((cp) => toPublicPersonSummary(cp))
        : [];
      return {
        ...childSummary,
        partners: childPartners,
        grandchildren
      };
    })
  }));

  return {
    grandparents,
    father: father ? toPublicPersonSummary(father) : null,
    mother: mother ? toPublicPersonSummary(mother) : null,
    person: toPublicPersonSummary(person),
    unions: unionsWithGrandchildren
  };
}

// ==========================================================================
// Camada SQLite legada (peopledata.mybible) — preservada como contingência
// ==========================================================================

function normalizePersonRow(row) {
  if (!row) return null;
  const id = toInt(getField(row, 'id', 0), 0);
  if (id <= 0) return null;

  const originalName = String(getField(row, 'name', '')).trim();
  const translatedName = translatePersonName(originalName);
  const rawBirthPlace = String(getField(row, 'birthplace', '')).trim();
  const rawDeathPlace = String(getField(row, 'deathplace', '')).trim();
  const birthYear = String(getField(row, 'birthyear', '')).trim();
  const deathYear = String(getField(row, 'deathyear', '')).trim();

  return {
    id,
    name: translatedName || originalName,
    originalName,
    gender: String(getField(row, 'gender', '')).trim().toUpperCase(),
    birthYear,
    deathYear,
    birthYearNum: parseBiblicalYearNum(birthYear),
    deathYearNum: parseBiblicalYearNum(deathYear),
    birthPlace: translatePlaceName(rawBirthPlace),
    deathPlace: translatePlaceName(rawDeathPlace),
    disambig: '',
    treeId: toInt(getField(row, 'tree_id', 0), 0),
    versesRaw: String(getField(row, 'verses', '')).trim(),
    fatherId: 0,
    motherId: 0,
    partnerIds: [],
    childIds: [],
    siblingIds: []
  };
}

export function getStoredPeopleDbPath() {
  try {
    return String(window.localStorage.getItem(PEOPLE_DB_PATH_KEY) || '').trim();
  } catch (err) {
    return '';
  }
}

export function setPeopleDbPath(path) {
  const clean = String(path || '').trim();
  cachedDetectedPath = clean;
  clearPeopleCache();
  try {
    if (clean) {
      window.localStorage.setItem(PEOPLE_DB_PATH_KEY, clean);
    } else {
      window.localStorage.removeItem(PEOPLE_DB_PATH_KEY);
    }
  } catch (err) {
    // Ignora se localStorage estiver indisponível
  }
}

export function resolvePeopleDbPath() {
  if (cachedDetectedPath) return cachedDetectedPath;

  const saved = getStoredPeopleDbPath();
  if (saved) {
    cachedDetectedPath = saved;
    return saved;
  }

  try {
    const st = store.getState ? store.getState() : {};
    const allMods = [
      ...(Array.isArray(st.modules) ? st.modules : []),
      ...(typeof store.getDictionaries === 'function' ? store.getDictionaries() : [])
    ];
    const hit = allMods.find((m) => {
      if (!m || !m.path) return false;
      const hay = `${m.resourceKind || ''} ${m.formatId || ''} ${m.fileName || ''} ${m.path || ''}`.toLowerCase();
      return m.resourceKind === 'people' || /(?:^|[\\/_.-])(?:people|pessoas|genealog)/i.test(hay);
    });
    if (hit && hit.path) {
      cachedDetectedPath = hit.path;
      return hit.path;
    }
  } catch (err) {
    // Ignora erro de leitura no store
  }

  return '';
}

export function hasPeopleDb() {
  if (theoState === 'loaded' || theoState === 'loading' || theoState === 'idle') {
    return true;
  }
  return Boolean(resolvePeopleDbPath());
}

export function clearPeopleCache() {
  chapterPeopleCache.clear();
  personByIdCache.clear();
  parsedTreeCache.clear();
}

async function runPeopleQuery(sql, params = []) {
  const dbPath = resolvePeopleDbPath();
  if (!dbPath) {
    return [];
  }

  if (typeof nativeBridge.queryPeopleDb === 'function') {
    const res = await nativeBridge.queryPeopleDb(dbPath, sql, params);
    return extractRows(res);
  }

  const res = await nativeBridge.queryModule(dbPath, sql, params);
  return extractRows(res);
}

/**
 * Carrega todas as pessoas citadas no capítulo em memória (Theographic)
 * ou via 1 consulta SQL (peopledata.mybible como contingência).
 */
export async function getChapterPeopleMap(book, chapter) {
  const b = toInt(book, 0);
  const c = toInt(chapter, 0);
  if (b <= 0 || c <= 0) return new Map();

  const theoReady = await ensureTheographicPeopleLoaded();
  if (theoReady) {
    const byVerse = new Map();
    const chapObj = theoChapters[`${b}:${c}`];
    if (!chapObj || typeof chapObj !== 'object') return byVerse;

    for (const [vKey, idxList] of Object.entries(chapObj)) {
      const vNum = toInt(vKey, 0);
      if (vNum <= 0 || !Array.isArray(idxList)) continue;

      const list = [];
      const seen = new Set();
      for (const rawIdx of idxList) {
        const p = getTheoPerson(toInt(rawIdx, -1) + 1);
        if (!p || seen.has(p.id)) continue;
        seen.add(p.id);
        list.push(toPublicPersonSummary(p));
      }
      if (list.length) {
        list.sort((a, bItem) => a.name.localeCompare(bItem.name, 'pt-BR'));
        byVerse.set(vNum, list);
      }
    }
    return byVerse;
  }

  // Fallback: banco SQLite peopledata.mybible
  const dbPath = resolvePeopleDbPath();
  if (!dbPath) return new Map();

  const cacheKey = `${dbPath}::${b}:${c}`;
  if (chapterPeopleCache.has(cacheKey)) {
    return chapterPeopleCache.get(cacheKey);
  }

  const sql =
    'SELECT v.verse AS verse, p.id AS id, p.name AS name, p.gender AS gender, ' +
    'p.birthyear AS birthyear, p.deathyear AS deathyear, ' +
    'p.birthplace AS birthplace, p.deathplace AS deathplace, p.tree_id AS tree_id ' +
    'FROM verse v ' +
    'JOIN people p ON p.id = v.person_id ' +
    'WHERE v.book = ? AND v.chapter = ? ' +
    'ORDER BY v.verse ASC, p.name COLLATE NOCASE ASC';

  try {
    const rows = await runPeopleQuery(sql, [b, c]);
    const byVerse = new Map();

    for (const row of rows) {
      const verseNum = toInt(getField(row, 'verse', 0), 0);
      const person = normalizePersonRow(row);
      if (verseNum <= 0 || !person) continue;

      let list = byVerse.get(verseNum);
      if (!list) {
        list = [];
        byVerse.set(verseNum, list);
      }
      if (!list.some((item) => item.id === person.id)) {
        list.push(person);
      }
    }

    for (const list of byVerse.values()) {
      list.sort((a, bItem) => a.name.localeCompare(bItem.name, 'pt-BR'));
    }

    if (chapterPeopleCache.size > 60) {
      const oldestKey = chapterPeopleCache.keys().next().value;
      if (oldestKey !== undefined) chapterPeopleCache.delete(oldestKey);
    }
    chapterPeopleCache.set(cacheKey, byVerse);
    return byVerse;
  } catch (err) {
    appLogger.warn('PEOPLE_DB', `Falha ao carregar pessoas de ${b}:${c}`, err);
    return new Map();
  }
}

export async function getPeopleForVerse(book, chapter, verse) {
  const v = toInt(verse, 0);
  if (v <= 0) return [];
  const map = await getChapterPeopleMap(book, chapter);
  return map.get(v) || [];
}

export async function getPersonById(personId) {
  const pid = toInt(personId, 0);
  if (pid <= 0) return null;

  const theoReady = await ensureTheographicPeopleLoaded();
  if (theoReady) {
    const p = getTheoPerson(pid);
    return p ? toPublicPersonSummary(p) : null;
  }

  const dbPath = resolvePeopleDbPath();
  if (!dbPath) return null;

  const cacheKey = `${dbPath}::${pid}`;
  if (personByIdCache.has(cacheKey)) {
    return personByIdCache.get(cacheKey);
  }

  const sql =
    'SELECT id, name, gender, birthyear, deathyear, birthplace, deathplace, tree_id, verses ' +
    'FROM people WHERE id = ? LIMIT 1';

  try {
    const rows = await runPeopleQuery(sql, [pid]);
    const person = rows.length ? normalizePersonRow(rows[0]) : null;
    if (person) {
      personByIdCache.set(cacheKey, person);
    }
    return person;
  } catch (err) {
    appLogger.warn('PEOPLE_DB', `Falha ao carregar detalhes da pessoa #${pid}`, err);
    return null;
  }
}

export async function searchPeople(query, limit = 60) {
  const clean = String(query || '').trim();
  const maxRows = Math.max(10, Math.min(toInt(limit, 60), 150));

  const theoReady = await ensureTheographicPeopleLoaded();
  if (theoReady) {
    if (!clean) {
      return theoPeople
        .filter(Boolean)
        .slice(0, maxRows)
        .map(toPublicPersonSummary)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    }

    const normQ = normalizeAscii(clean);
    const expanded = expandPeopleSearchTerms(clean).map(normalizeAscii).filter(Boolean);
    const matches = [];

    for (const p of theoPeople) {
      if (!p) continue;
      let rank = 99;
      if (p._normName === normQ || p._normOrig === normQ) {
        rank = 0;
      } else if (p._normName.startsWith(normQ) || p._normOrig.startsWith(normQ)) {
        rank = 1;
      } else if (p._normName.includes(normQ) || p._normOrig.includes(normQ)) {
        rank = 2;
      } else {
        for (const term of expanded) {
          if (p._normOrig === term) {
            rank = Math.min(rank, 1);
            break;
          }
          if (p._normOrig.startsWith(term)) {
            rank = Math.min(rank, 2);
          } else if (p._normOrig.includes(term)) {
            rank = Math.min(rank, 3);
          }
        }
      }

      if (rank < 99) {
        matches.push({ p, rank });
      }
    }

    matches.sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      const relDiff = (b.p.childIds.length + b.p.partnerIds.length) - (a.p.childIds.length + a.p.partnerIds.length);
      if (a.rank === 0 && relDiff !== 0) return relDiff;
      return a.p.name.localeCompare(b.p.name, 'pt-BR');
    });

    return matches.slice(0, maxRows).map((m) => toPublicPersonSummary(m.p));
  }

  // Fallback SQLite
  const dbPath = resolvePeopleDbPath();
  if (!dbPath) return [];

  if (!clean) {
    try {
      const rows = await runPeopleQuery(
        'SELECT id, name, gender, birthyear, deathyear, birthplace, deathplace, tree_id ' +
        'FROM people ORDER BY name COLLATE NOCASE ASC LIMIT ?',
        [maxRows]
      );
      return rows
        .map(normalizePersonRow)
        .filter(Boolean)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    } catch (err) {
      appLogger.warn('PEOPLE_DB', 'Falha ao listar pessoas', err);
      return [];
    }
  }

  const expanded = expandPeopleSearchTerms(clean);
  const whereClauses = expanded.map(() => 'name LIKE ?').join(' OR ');
  const sql =
    'SELECT id, name, gender, birthyear, deathyear, birthplace, deathplace, tree_id ' +
    `FROM people WHERE ${whereClauses} ` +
    'ORDER BY name COLLATE NOCASE ASC LIMIT ?';

  const params = [...expanded.map((t) => `%${t}%`), maxRows];

  try {
    const rows = await runPeopleQuery(sql, params);
    const normQuery = normalizeAscii(clean);

    return rows
      .map(normalizePersonRow)
      .filter(Boolean)
      .sort((a, b) => {
        const na = normalizeAscii(a.name);
        const nb = normalizeAscii(b.name);
        const aExact = na === normQuery ? 0 : (na.startsWith(normQuery) ? 1 : 2);
        const bExact = nb === normQuery ? 0 : (nb.startsWith(normQuery) ? 1 : 2);
        if (aExact !== bExact) return aExact - bExact;
        return a.name.localeCompare(b.name, 'pt-BR');
      });
  } catch (err) {
    appLogger.warn('PEOPLE_DB', `Falha ao pesquisar pessoas por "${clean}"`, err);
    return [];
  }
}

function indexTreeNodes(rawNode, parentId = 0, depth = 0, ctx = null) {
  const target = ctx || {
    nodesById: new Map(),
    parentById: new Map(),
    depthById: new Map(),
    descendantCountById: new Map(),
    totalNodes: 0
  };

  if (!rawNode || typeof rawNode !== 'object') return null;

  const id = toInt(rawNode.id, 0);
  const originalName = String(rawNode.name || '').trim();
  const name = translatePersonName(originalName) || originalName;
  const rawChildren = Array.isArray(rawNode.children) ? rawNode.children : [];

  const node = {
    id,
    name,
    originalName,
    partners: [],
    depth,
    parentId,
    children: []
  };

  target.totalNodes++;
  if (id > 0 && !target.nodesById.has(id)) {
    target.nodesById.set(id, node);
    target.parentById.set(id, parentId);
    target.depthById.set(id, depth);
  }

  let descCount = 0;
  for (const childRaw of rawChildren) {
    const child = indexTreeNodes(childRaw, id, depth + 1, target);
    if (child) {
      node.children.push(child);
      descCount += 1 + (target.descendantCountById.get(child.id) || 0);
    }
  }

  node.descendantCount = descCount;
  if (id > 0) {
    target.descendantCountById.set(id, descCount);
  }

  return node;
}

export async function getFamilyTreeById(treeId) {
  const tid = toInt(treeId, 0);
  if (tid <= 0) return null;

  const theoReady = await ensureTheographicPeopleLoaded();
  if (theoReady) {
    const p = getTheoPerson(tid);
    if (!p) return null;
    const built = buildTheographicTreeForPerson(p);
    return built.treeRecord;
  }

  const dbPath = resolvePeopleDbPath();
  if (!dbPath) return null;

  const cacheKey = `${dbPath}::tree::${tid}`;
  if (parsedTreeCache.has(cacheKey)) {
    return parsedTreeCache.get(cacheKey);
  }

  try {
    const rows = await runPeopleQuery('SELECT id, tree FROM family_tree WHERE id = ? LIMIT 1', [tid]);
    if (!rows.length) return null;

    const rawJson = String(getField(rows[0], 'tree', '')).trim();
    if (!rawJson) return null;

    const parsed = JSON.parse(rawJson);
    const indexCtx = {
      nodesById: new Map(),
      parentById: new Map(),
      depthById: new Map(),
      descendantCountById: new Map(),
      totalNodes: 0
    };
    const root = indexTreeNodes(parsed, 0, 0, indexCtx);
    if (!root) return null;

    const record = {
      id: tid,
      root,
      nodesById: indexCtx.nodesById,
      parentById: indexCtx.parentById,
      depthById: indexCtx.depthById,
      totalNodes: indexCtx.totalNodes
    };

    if (parsedTreeCache.size > 30) {
      const oldestKey = parsedTreeCache.keys().next().value;
      if (oldestKey !== undefined) parsedTreeCache.delete(oldestKey);
    }
    parsedTreeCache.set(cacheKey, record);
    return record;
  } catch (err) {
    appLogger.warn('PEOPLE_DB', `Falha ao carregar árvore genealógica #${tid}`, err);
    return null;
  }
}

export function getLineagePathIds(treeRecord, personId) {
  const pid = toInt(personId, 0);
  if (!treeRecord || !treeRecord.nodesById || !treeRecord.nodesById.has(pid)) {
    return [];
  }

  const path = [];
  const visited = new Set();
  let cur = pid;

  while (cur > 0 && !visited.has(cur)) {
    visited.add(cur);
    path.push(cur);
    cur = treeRecord.parentById.get(cur) || 0;
  }

  path.reverse();
  return path;
}

export function parseVersesString(versesRaw) {
  const raw = String(versesRaw || '').trim();
  if (!raw) return [];
  return raw
    .split(/\s*,\s*/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function formatBiblicalYear(rawYear) {
  const txt = String(rawYear || '').trim();
  if (!txt) return '';
  return txt
    .replace(/\bBC\b/gi, 'a.C.')
    .replace(/\bAD\b/gi, 'd.C.')
    .replace(/^0+(?=\d)/, '');
}

export function formatGenderLabel(gender) {
  const g = String(gender || '').trim().toUpperCase();
  if (g === 'M') return 'Masculino';
  if (g === 'F') return 'Feminino';
  return '';
}

export async function getPersonLineageContext(personId) {
  const pid = toInt(personId, 0);
  if (pid <= 0) return null;

  const theoReady = await ensureTheographicPeopleLoaded();
  if (theoReady) {
    const rawPerson = getTheoPerson(pid);
    if (!rawPerson) return null;

    const reverseMap = ensureTheoVersesReverseIndex();
    const verseItems = reverseMap.get(pid) || [];
    const parsedVerses = verseItems.map((it) => it.ref);
    const versesByBook = groupRefsByBook(verseItems);

    const fatherRaw = rawPerson.fatherId > 0 ? getTheoPerson(rawPerson.fatherId) : null;
    const motherRaw = rawPerson.motherId > 0 ? getTheoPerson(rawPerson.motherId) : null;
    const fatherNode = fatherRaw ? toPublicPersonSummary(fatherRaw) : null;
    const motherNode = motherRaw ? toPublicPersonSummary(motherRaw) : null;

    const partnerNodes = rawPerson.partnerIds
      .map((id) => getTheoPerson(id))
      .filter(Boolean)
      .map(toPublicPersonSummary);

    const childNodes = rawPerson.childIds
      .map((id) => getTheoPerson(id))
      .filter(Boolean)
      .map(toPublicPersonSummary);

    const siblingNodes = rawPerson.siblingIds
      .map((id) => getTheoPerson(id))
      .filter(Boolean)
      .map((sib) => {
        const sameFather = rawPerson.fatherId > 0 && sib.fatherId === rawPerson.fatherId;
        const sameMother = rawPerson.motherId > 0 && sib.motherId === rawPerson.motherId;
        const siblingKind = (sameFather && sameMother)
          ? 'full'
          : (sameFather ? 'paternal' : (sameMother ? 'maternal' : 'sibling'));
        return {
          ...toPublicPersonSummary(sib),
          siblingKind
        };
      });

    const unions = buildTheographicUnions(rawPerson);
    const familyGraph = buildFamilyGraph(rawPerson, unions);
    const timelineData = buildPersonTimelineData(rawPerson, reverseMap);
    const { treeRecord, pathIds } = buildTheographicTreeForPerson(rawPerson);
    const node = treeRecord ? (treeRecord.nodesById.get(pid) || null) : null;

    return {
      source: 'theographic',
      sourceAttribution: theoSourceLabel,
      person: toPublicPersonSummary(rawPerson),
      treeRecord,
      node,
      pathIds,
      fatherNode,
      motherNode,
      parentNode: fatherNode || motherNode || null,
      partnerNodes,
      siblingNodes,
      childNodes,
      unions,
      familyGraph,
      timelineData,
      parsedVerses,
      versesByBook
    };
  }

  // Fallback: peopledata.mybible (SQLite)
  const person = await getPersonById(pid);
  if (!person) return null;

  const parsedVerses = parseVersesString(person.versesRaw);
  const treeRecord = person.treeId > 0 ? await getFamilyTreeById(person.treeId) : null;

  if (!treeRecord || !treeRecord.nodesById.has(person.id)) {
    return {
      source: 'sqlite',
      sourceAttribution: 'peopledata.mybible (viz.bible)',
      person,
      treeRecord: null,
      node: null,
      pathIds: [person.id],
      fatherNode: null,
      motherNode: null,
      parentNode: null,
      partnerNodes: [],
      siblingNodes: [],
      childNodes: [],
      unions: [],
      familyGraph: null,
      timelineData: null,
      parsedVerses,
      versesByBook: []
    };
  }

  const node = treeRecord.nodesById.get(person.id);
  const pathIds = getLineagePathIds(treeRecord, person.id);
  const parentId = treeRecord.parentById.get(person.id) || 0;
  const parentNode = parentId > 0 ? (treeRecord.nodesById.get(parentId) || null) : null;
  const siblingNodes = parentNode
    ? parentNode.children.filter((c) => c.id !== person.id)
    : [];
  const childNodes = Array.isArray(node.children) ? node.children : [];

  return {
    source: 'sqlite',
    sourceAttribution: 'peopledata.mybible (viz.bible)',
    person,
    treeRecord,
    node,
    pathIds,
    fatherNode: parentNode,
    motherNode: null,
    parentNode,
    partnerNodes: [],
    siblingNodes,
    childNodes,
    unions: childNodes.length ? [{ partner: null, children: childNodes }] : [],
    familyGraph: null,
    timelineData: null,
    parsedVerses,
    versesByBook: []
  };
}

// Pré-carrega a base completa Theographic em segundo plano assim que o app inicia
if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
  ensureTheographicPeopleLoaded().catch(() => {});
}

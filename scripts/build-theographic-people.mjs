import fs from 'node:fs';
import path from 'node:path';

const OUT_FILE = path.resolve(process.cwd(), 'www/data/theographic-people.json');

const BASE_URLS = [
  'https://raw.githubusercontent.com/robertrouse/theographic-bible-metadata/master/json',
  'https://raw.githubusercontent.com/robertrouse/theographic-bible-metadata/main/json'
];

const MAX_SAMPLE_VERSES = 80;
const MAX_BOOK_COUNTS = 12;
const MAX_EASTON_CHARS = 900;

const BOOK_OSIS_TO_NUM = {
  gen: 1, exod: 2, lev: 3, num: 4, deut: 5, josh: 6, judg: 7, ruth: 8,
  '1sam': 9, '2sam': 10, '1kgs': 11, '2kgs': 12, '1chr': 13, '2chr': 14,
  ezra: 15, neh: 16, esth: 17, job: 18, ps: 19, prov: 20, eccl: 21,
  song: 22, isa: 23, jer: 24, lam: 25, ezek: 26, dan: 27, hos: 28,
  joel: 29, amos: 30, obad: 31, jonah: 32, mic: 33, nah: 34, hab: 35,
  zeph: 36, hag: 37, zech: 38, mal: 39,
  matt: 40, mark: 41, luke: 42, john: 43, acts: 44, rom: 45,
  '1cor': 46, '2cor': 47, gal: 48, eph: 49, phil: 50, col: 51,
  '1thess': 52, '2thess': 53, '1tim': 54, '2tim': 55, titus: 56,
  phlm: 57, heb: 58, jas: 59, '1pet': 60, '2pet': 61, '1john': 62,
  '2john': 63, '3john': 64, jude: 65, rev: 66
};

const GROUP_NAME_PT = {
  'reuben': 'Tribo de Rúben',
  'tribe of reuben': 'Tribo de Rúben',
  'reubenites': 'Tribo de Rúben',
  'simeon': 'Tribo de Simeão',
  'tribe of simeon': 'Tribo de Simeão',
  'simeonites': 'Tribo de Simeão',
  'levi': 'Tribo de Levi',
  'tribe of levi': 'Tribo de Levi',
  'levites': 'Levitas (Tribo de Levi)',
  'judah': 'Tribo de Judá',
  'tribe of judah': 'Tribo de Judá',
  'dan': 'Tribo de Dã',
  'tribe of dan': 'Tribo de Dã',
  'danites': 'Tribo de Dã',
  'naphtali': 'Tribo de Naftali',
  'tribe of naphtali': 'Tribo de Naftali',
  'gad': 'Tribo de Gade',
  'tribe of gad': 'Tribo de Gade',
  'gadites': 'Tribo de Gade',
  'asher': 'Tribo de Aser',
  'tribe of asher': 'Tribo de Aser',
  'issachar': 'Tribo de Issacar',
  'tribe of issachar': 'Tribo de Issacar',
  'zebulun': 'Tribo de Zebulom',
  'tribe of zebulun': 'Tribo de Zebulom',
  'joseph': 'Tribo de José',
  'tribe of joseph': 'Tribo de José',
  'ephraim': 'Tribo de Efraim',
  'tribe of ephraim': 'Tribo de Efraim',
  'ephraimites': 'Tribo de Efraim',
  'manasseh': 'Tribo de Manassés',
  'tribe of manasseh': 'Tribo de Manassés',
  'benjamin': 'Tribo de Benjamim',
  'tribe of benjamin': 'Tribo de Benjamim',
  'benjamites': 'Tribo de Benjamim',
  'twelve tribes of israel': 'As Doze Tribos de Israel',
  '12 tribes of israel': 'As Doze Tribos de Israel',
  'apostles': 'Apóstolos',
  'twelve apostles': 'Os Doze Apóstolos',
  '12 apostles': 'Os Doze Apóstolos',
  'disciples': 'Discípulos',
  'prophets': 'Profetas',
  'major prophets': 'Profetas Maiores',
  'minor prophets': 'Profetas Menores',
  'judges': 'Juízes de Israel',
  'kings of israel': 'Reis de Israel',
  'kings of judah': 'Reis de Judá',
  'kings of united israel': 'Reis do Reino Unido',
  'kings': 'Reis',
  'priests': 'Sacerdotes',
  'high priests': 'Sumos Sacerdotes',
  'patriarchs': 'Patriarcas',
  'pharisees': 'Fariseus',
  'sadducees': 'Saduceus',
  'scribes': 'Escribas',
  'sanhedrin': 'Sinédrio',
  'herodians': 'Herodianos',
  'zealots': 'Zelotes',
  'angels': 'Anjos',
  'women': 'Mulheres da Bíblia',
  'samaritans': 'Samaritanos',
  'gentiles': 'Gentios',
  'israelites': 'Israelitas',
  'jews': 'Judeus',
  'romans': 'Romanos',
  'greeks': 'Gregos',
  'egyptians': 'Egípcios',
  'philistines': 'Filisteus',
  'babylonians': 'Babilônios',
  'assyrians': 'Assírios',
  'persians': 'Persas',
  'moabites': 'Moabitas',
  'ammonites': 'Amonitas',
  'edomites': 'Edomitas',
  'midianites': 'Midianitas',
  'amalekites': 'Amalequitas',
  'canaanites': 'Cananeus',
  'amorites': 'Amorreus',
  'hittites': 'Heteus',
  'syrians': 'Sírios',
  'arameans': 'Arameus',
  'chaldeans': 'Caldeus'
};

function unwrapRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.fields && typeof raw.fields === 'object') {
    return {
      _recordId: String(raw.id || '').trim(),
      ...raw.fields,
      id: raw.fields.id || raw.id || ''
    };
  }
  return {
    _recordId: String(raw.id || '').trim(),
    ...raw
  };
}

function asStringArray(val) {
  if (val === null || val === undefined) return [];
  if (Array.isArray(val)) {
    return val
      .map((x) => (x && typeof x === 'object' ? String(x.id || x.name || '').trim() : String(x || '').trim()))
      .filter(Boolean);
  }
  if (typeof val === 'string') {
    const clean = val.trim();
    return clean ? [clean] : [];
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return [String(Math.trunc(val))];
  }
  return [];
}

function asJoinedText(val) {
  if (val === null || val === undefined) return '';
  if (Array.isArray(val)) {
    return val.map((x) => String(x || '').trim()).filter(Boolean).join(', ');
  }
  return String(val).replace(/\s+/g, ' ').trim();
}

function parseRawYearValue(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.trunc(val);
  }
  const str = String(val).trim();
  if (!str) return null;

  // Formato explícito com era ("1040 BC", "30 AD", "4004 a.C.")
  const bcM = /^(\d{1,4})\s*(?:BC|B\.C\.|BCE|a\.C\.)$/i.exec(str);
  if (bcM) return -Number(bcM[1]);

  const adM = /^(\d{1,4})\s*(?:AD|A\.D\.|CE|d\.C\.)$/i.exec(str);
  if (adM) return Number(adM[1]);

  // Formato ISO ou inteiro ("-4003", "-1040", "0", "0030-04-04", "30")
  const isoM = /^(-?\d{1,4})(?:-\d{2}-\d{2})?$/.exec(str);
  if (isoM) {
    const n = Number(isoM[1]);
    return Number.isFinite(n) ? Math.trunc(n) : null;
  }

  return null;
}

function normalizeToTraditionalYear(yearNum, usesAstronomicalZero) {
  if (yearNum === null || yearNum === undefined || !Number.isFinite(yearNum)) return null;
  const y = Math.trunc(yearNum);
  if (usesAstronomicalZero) {
    // Na convenção ISO 8601 astronômica: 0 = 1 a.C., -1 = 2 a.C., -4003 = 4004 a.C.
    return y <= 0 ? y - 1 : y;
  }
  return y === 0 ? -1 : y;
}

function parseOsisRef(rawRef) {
  const clean = String(rawRef || '').trim();
  const m = /^([1-3]?[A-Za-z]+)\.(\d{1,3})\.(\d{1,3})$/.exec(clean);
  if (!m) return null;
  const book = BOOK_OSIS_TO_NUM[m[1].toLowerCase()];
  const chapter = Number(m[2]);
  const verse = Number(m[3]);
  if (!book || !Number.isFinite(chapter) || !Number.isFinite(verse)) return null;
  return { book, chapter, verse };
}

function normalizeGender(raw) {
  const g = String(raw || '').trim().toLowerCase();
  if (!g) return '';
  if (g === 'm' || g === 'male' || g === 'masculino') return 'M';
  if (g === 'f' || g === 'female' || g === 'feminino') return 'F';
  return '';
}

function normalizeIsProperName(raw, fallbackName = '') {
  if (typeof raw === 'boolean') return raw ? 1 : 0;
  if (typeof raw === 'number') return raw > 0 ? 1 : 0;
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'true' || s === '1' || s === 'yes') return 1;
  if (s === 'false' || s === '0' || s === 'no') return 0;

  const clean = String(fallbackName || '').trim();
  if (!clean) return 0;
  if (
    /^(?:a|an|the|one|two|three|four|five|seven|ten|twelve|seventy|some|many|man|woman|men|women|king|queen|priest|prophet|prophetess|angel|boy|girl|child|son|daughter|wife|husband|widow|servant|slave|soldier|centurion|ruler|elder|scribe|pharisee|sadducee|lawyer|leper|blind|lame|deaf|mute|paralytic|demoniac|shepherd|mother|father|brother|sister)\b/i.test(clean)
  ) {
    return 0;
  }
  return 1;
}

function translateGroupTitle(rawTitle) {
  const clean = String(rawTitle || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const low = clean.toLowerCase();
  if (GROUP_NAME_PT[low]) return GROUP_NAME_PT[low];

  const tribeM = /^(?:the\s+)?tribe\s+of\s+(.+)$/i.exec(clean);
  if (tribeM) {
    const innerLow = tribeM[1].trim().toLowerCase();
    if (GROUP_NAME_PT[innerLow]) return GROUP_NAME_PT[innerLow];
    return `Tribo de ${tribeM[1].trim()}`;
  }

  const sonsM = /^(?:the\s+)?sons\s+of\s+(.+)$/i.exec(clean);
  if (sonsM) {
    const innerLow = sonsM[1].trim().toLowerCase();
    const mapped = GROUP_NAME_PT[innerLow];
    if (mapped && mapped.startsWith('Tribo de ')) {
      return `Filhos de ${mapped.slice('Tribo de '.length)}`;
    }
    return `Filhos de ${sonsM[1].trim()}`;
  }

  return clean;
}

function cleanEastonText(rawText, maxLen = MAX_EASTON_CHARS) {
  const s = String(rawText || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => (b || a || ''))
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  if (s.length <= maxLen) return s;
  const cut = s.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > maxLen * 0.7 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

async function fetchJsonFile(fileName) {
  let lastErr = null;
  for (const base of BASE_URLS) {
    const url = `${base}/${fileName}`;
    try {
      const resp = await fetch(url, {
        signal: AbortSignal.timeout(45000),
        headers: { 'User-Agent': 'EstudoBiblicoApp-Builder/1.0' }
      });
      if (!resp.ok) {
        lastErr = new Error(`HTTP ${resp.status} em ${url}`);
        continue;
      }
      const data = await resp.json();
      if (Array.isArray(data)) return data;
      if (data && Array.isArray(data.records)) return data.records;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error(`Falha ao baixar ${fileName}`);
}

async function fetchJsonFileOptional(fileName) {
  try {
    return await fetchJsonFile(fileName);
  } catch (err) {
    console.warn(`[build-theographic-people] Aviso: ${fileName} indisponível (${err.message})`);
    return [];
  }
}

function writeFallbackAndExit(reason) {
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  if (fs.existsSync(OUT_FILE)) {
    console.warn(`::warning::${reason} — mantendo ${OUT_FILE} existente.`);
    return;
  }
  const emptyPayload = {
    v: 3,
    source: 'fallback',
    people: [],
    places: [],
    groups: [],
    easton: [],
    chapters: {}
  };
  fs.writeFileSync(OUT_FILE, JSON.stringify(emptyPayload), 'utf8');
  console.warn(`::warning::${reason} — gerado fallback vazio em ${OUT_FILE}.`);
}

async function buildDataset() {
  console.log('[build-theographic-people] Baixando tabelas do Theographic Bible Metadata...');

  const [rawPeople, rawVerses, rawPlaces, rawGroups, rawEaston, rawPeriods] = await Promise.all([
    fetchJsonFile('people.json'),
    fetchJsonFile('verses.json'),
    fetchJsonFileOptional('places.json'),
    fetchJsonFileOptional('peopleGroups.json'),
    fetchJsonFileOptional('easton.json'),
    fetchJsonFileOptional('periods.json')
  ]);

  if (!rawPeople.length || !rawVerses.length) {
    writeFallbackAndExit('Tabelas people.json ou verses.json retornaram vazias');
    return;
  }

  // 1. Indexa periods.json para resolver birthYear/deathYear quando vierem como record IDs
  const periodByKey = new Map();
  let minPeriodYear = Infinity;
  let hasZeroYear = false;

  for (const raw of rawPeriods) {
    const rec = unwrapRecord(raw);
    if (!rec) continue;
    const yr = parseRawYearValue(rec.yearNum ?? rec.isoYear ?? rec.formattedYear ?? rec.year);
    if (yr === null) continue;

    if (yr < minPeriodYear) minPeriodYear = yr;
    if (yr === 0) hasZeroYear = true;

    const keys = [rec._recordId, rec.id, rec.periodID, rec.formattedYear]
      .map((k) => String(k || '').trim())
      .filter(Boolean);
    for (const k of keys) {
      if (!periodByKey.has(k)) periodByKey.set(k, yr);
    }
  }

  const usesAstronomicalZero = hasZeroYear || minPeriodYear === -4003;
  console.log(
    `[build-theographic-people] periods.json: ${periodByKey.size} chaves ` +
    `(ano mínimo: ${Number.isFinite(minPeriodYear) ? minPeriodYear : 'n/d'}, ISO ano-zero: ${usesAstronomicalZero})`
  );

  const resolveYearField = (rawVal) => {
    for (const token of asStringArray(rawVal)) {
      if (periodByKey.has(token)) {
        return normalizeToTraditionalYear(periodByKey.get(token), usesAstronomicalZero);
      }
      const direct = parseRawYearValue(token);
      if (direct !== null) {
        return normalizeToTraditionalYear(direct, usesAstronomicalZero);
      }
    }
    return null;
  };

  // 2. Indexa places.json (lazy-emit: só grava no JSON final os locais usados em nascimento/morte)
  const placeInfoByKey = new Map();
  const usedPlaces = []; // [origName, lat, lon, featureType]
  const placeCanonicalToUsedIdx = new Map();

  for (const raw of rawPlaces) {
    const rec = unwrapRecord(raw);
    if (!rec) continue;
    const pName = String(rec.displayTitle || rec.kjvName || rec.esvName || rec.name || '').trim();
    if (!pName) continue;

    const lat = Number(rec.latitude ?? rec.lat);
    const lon = Number(rec.longitude ?? rec.lon ?? rec.lng);
    const hasCoords = Number.isFinite(lat) && Number.isFinite(lon);
    const fType = String(rec.featureType || '').trim();
    const canonicalKey = rec._recordId || rec.placeID || pName.toLowerCase();

    const info = {
      canonicalKey,
      tuple: [
        pName,
        hasCoords ? Number(lat.toFixed(5)) : null,
        hasCoords ? Number(lon.toFixed(5)) : null,
        fType
      ]
    };

    const keys = [rec._recordId, rec.id, rec.placeID, rec.placeLookup, pName]
      .map((k) => String(k || '').trim())
      .filter(Boolean);
    for (const k of keys) {
      if (!placeInfoByKey.has(k)) placeInfoByKey.set(k, info);
    }
  }

  const resolveUsedPlaceIdx = (rawVal) => {
    for (const token of asStringArray(rawVal)) {
      const info = placeInfoByKey.get(token);
      if (!info) continue;
      if (placeCanonicalToUsedIdx.has(info.canonicalKey)) {
        return placeCanonicalToUsedIdx.get(info.canonicalKey);
      }
      const idx = usedPlaces.length;
      usedPlaces.push(info.tuple);
      placeCanonicalToUsedIdx.set(info.canonicalKey, idx);
      return idx;
    }
    return -1;
  };

  // 3. Indexa people.json
  const personRecords = [];
  const recordIdToIndex = new Map();

  for (const raw of rawPeople) {
    const rec = unwrapRecord(raw);
    if (!rec) continue;
    const baseName = String(rec.name || rec.displayTitle || rec.kjvName || '').trim();
    if (!baseName) continue;

    const idx = personRecords.length;
    personRecords.push(rec);

    const keys = [rec._recordId, rec.id, rec.personID, rec.personLookup, rec.slug]
      .map((k) => String(k || '').trim())
      .filter(Boolean);
    for (const k of keys) {
      if (!recordIdToIndex.has(k)) recordIdToIndex.set(k, idx);
    }
  }

  const resolvePersonIdx = (refKey) => {
    const k = String(refKey || '').trim();
    if (!k) return -1;
    return recordIdToIndex.has(k) ? recordIdToIndex.get(k) : -1;
  };

  // 4. Indexa peopleGroups.json + vínculos bidirecionais (people.memberOf <-> peopleGroups.members)
  const groupRecordToIdx = new Map();
  const groupsCompact = []; // [ptTitle, origTitle, memberCount]
  const personGroupsSet = Array.from({ length: personRecords.length }, () => new Set());

  for (const raw of rawGroups) {
    const rec = unwrapRecord(raw);
    if (!rec) continue;
    const gTitle = String(rec.groupName || rec.name || rec.title || '').trim();
    if (!gTitle) continue;

    const gIdx = groupsCompact.length;
    groupsCompact.push([translateGroupTitle(gTitle), gTitle, 0]);

    const keys = [rec._recordId, rec.id, rec.groupID, rec.peopleGroupID, gTitle]
      .map((k) => String(k || '').trim())
      .filter(Boolean);
    for (const k of keys) {
      if (!groupRecordToIdx.has(k)) groupRecordToIdx.set(k, gIdx);
    }

    // Vínculo reverso dentro de peopleGroups.json ("members" / "people")
    for (const mk of asStringArray(rec.members || rec.people)) {
      const pIdx = resolvePersonIdx(mk);
      if (pIdx >= 0) personGroupsSet[pIdx].add(gIdx);
    }
  }

  // Vínculo direto dentro de people.json ("memberOf" / "peopleGroups" / "groups")
  for (let i = 0; i < personRecords.length; i++) {
    const rec = personRecords[i];
    const gTokens = [
      ...asStringArray(rec.memberOf),
      ...asStringArray(rec.peopleGroups),
      ...asStringArray(rec.groups)
    ];
    for (const gk of gTokens) {
      if (groupRecordToIdx.has(gk)) {
        personGroupsSet[i].add(groupRecordToIdx.get(gk));
      }
    }
  }

  for (let i = 0; i < personGroupsSet.length; i++) {
    for (const gIdx of personGroupsSet[i]) {
      groupsCompact[gIdx][2]++;
    }
  }

  // 5. Indexa easton.json (deduplicado em usedEaston + vínculos nos dois sentidos)
  const eastonInfoByKey = new Map();
  const eastonByLowerTerm = new Map();
  const usedEaston = []; // [term, definition]
  const eastonCanonicalToUsedIdx = new Map();
  const personEastonSet = Array.from({ length: personRecords.length }, () => new Set());

  const registerUsedEaston = (info) => {
    if (!info) return -1;
    if (eastonCanonicalToUsedIdx.has(info.canonicalKey)) {
      return eastonCanonicalToUsedIdx.get(info.canonicalKey);
    }
    const idx = usedEaston.length;
    usedEaston.push(info.tuple);
    eastonCanonicalToUsedIdx.set(info.canonicalKey, idx);
    return idx;
  };

  for (const raw of rawEaston) {
    const rec = unwrapRecord(raw);
    if (!rec) continue;
    const term = String(rec.termLabel || rec.term || rec.dictLabel || rec.title || '').trim();
    const defText = cleanEastonText(rec.def || rec.dictText || rec.definition || rec.text || '');
    if (!term || !defText) continue;

    const canonicalKey = rec._recordId || rec.eastonID || rec.termID || term.toLowerCase();
    const info = { canonicalKey, tuple: [term, defText] };

    const keys = [rec._recordId, rec.id, rec.eastonID, rec.termID, rec.dictLookup]
      .map((k) => String(k || '').trim())
      .filter(Boolean);
    for (const k of keys) {
      if (!eastonInfoByKey.has(k)) eastonInfoByKey.set(k, info);
    }

    const lowTerm = term.toLowerCase();
    if (!eastonByLowerTerm.has(lowTerm)) {
      eastonByLowerTerm.set(lowTerm, info);
    }

    // Vínculo reverso dentro de easton.json ("personLookup" / "people")
    const linkedPeople = [
      ...asStringArray(rec.personLookup),
      ...asStringArray(rec.people)
    ];
    if (linkedPeople.length) {
      for (const pk of linkedPeople) {
        const pIdx = resolvePersonIdx(pk);
        if (pIdx >= 0) {
          const eIdx = registerUsedEaston(info);
          if (eIdx >= 0) personEastonSet[pIdx].add(eIdx);
        }
      }
    }
  }

  // Conta homônimos por nome para só aplicar fallback nominal de Easton em nomes próprios únicos
  const nameFrequency = new Map();
  for (const rec of personRecords) {
    const nm = String(rec.name || rec.displayTitle || '').trim().toLowerCase();
    if (nm) nameFrequency.set(nm, (nameFrequency.get(nm) || 0) + 1);
  }

  for (let i = 0; i < personRecords.length; i++) {
    const rec = personRecords[i];
    const eTokens = [
      ...asStringArray(rec.easton),
      ...asStringArray(rec.eastonDict),
      ...asStringArray(rec.dictText)
    ];
    for (const ek of eTokens) {
      const info = eastonInfoByKey.get(ek);
      if (info) {
        const eIdx = registerUsedEaston(info);
        if (eIdx >= 0) personEastonSet[i].add(eIdx);
      }
    }

    // Fallback seguro: apenas nome próprio único (sem homônimos) se não veio link explícito
    if (personEastonSet[i].size === 0) {
      const baseName = String(rec.name || rec.displayTitle || '').trim();
      const isProp = normalizeIsProperName(rec.isProperName, baseName) === 1;
      const lowName = baseName.toLowerCase();
      if (isProp && nameFrequency.get(lowName) === 1 && eastonByLowerTerm.has(lowName)) {
        const eIdx = registerUsedEaston(eastonByLowerTerm.get(lowName));
        if (eIdx >= 0) personEastonSet[i].add(eIdx);
      }
    }
  }

  // 6. Relações familiares bidirecionais completas
  const fathersSet = Array.from({ length: personRecords.length }, () => new Set());
  const mothersSet = Array.from({ length: personRecords.length }, () => new Set());
  const spousesSet = Array.from({ length: personRecords.length }, () => new Set());
  const childrenSet = Array.from({ length: personRecords.length }, () => new Set());
  const siblingsSet = Array.from({ length: personRecords.length }, () => new Set());

  for (let i = 0; i < personRecords.length; i++) {
    const rec = personRecords[i];

    for (const fk of asStringArray(rec.father)) {
      const fIdx = resolvePersonIdx(fk);
      if (fIdx >= 0 && fIdx !== i) {
        fathersSet[i].add(fIdx);
        childrenSet[fIdx].add(i);
      }
    }

    for (const mk of asStringArray(rec.mother)) {
      const mIdx = resolvePersonIdx(mk);
      if (mIdx >= 0 && mIdx !== i) {
        mothersSet[i].add(mIdx);
        childrenSet[mIdx].add(i);
      }
    }

    for (const pk of asStringArray(rec.partners || rec.spouses)) {
      const pIdx = resolvePersonIdx(pk);
      if (pIdx >= 0 && pIdx !== i) {
        spousesSet[i].add(pIdx);
        spousesSet[pIdx].add(i);
      }
    }

    for (const ck of asStringArray(rec.children)) {
      const cIdx = resolvePersonIdx(ck);
      if (cIdx >= 0 && cIdx !== i) {
        childrenSet[i].add(cIdx);
        const g = normalizeGender(rec.gender);
        if (g === 'F') mothersSet[cIdx].add(i);
        else if (g === 'M') fathersSet[cIdx].add(i);
      }
    }

    for (const sk of asStringArray(rec.siblings)) {
      const sIdx = resolvePersonIdx(sk);
      if (sIdx >= 0 && sIdx !== i) {
        siblingsSet[i].add(sIdx);
        siblingsSet[sIdx].add(i);
      }
    }
  }

  // Deduz irmãos via pais ou mães em comum (além dos explícitos)
  for (let pIdx = 0; pIdx < personRecords.length; pIdx++) {
    const kids = Array.from(childrenSet[pIdx]);
    if (kids.length < 2) continue;
    for (let a = 0; a < kids.length; a++) {
      for (let b = a + 1; b < kids.length; b++) {
        siblingsSet[kids[a]].add(kids[b]);
        siblingsSet[kids[b]].add(kids[a]);
      }
    }
  }

  // 7. Indexa verses.json nos dois sentidos (verses.people + people.verses)
  const verseByKey = new Map();
  const personVerseKeySet = Array.from({ length: personRecords.length }, () => new Set());
  const personVerses = Array.from({ length: personRecords.length }, () => []);
  const chaptersMap = {};
  const chapterVerseSeen = new Map(); // `${b}:${c}:${v}` -> Set<pIdx>
  let totalLinks = 0;

  const linkPersonToVerse = (pIdx, parsed) => {
    const vKey = `${parsed.book}:${parsed.chapter}:${parsed.verse}`;
    if (!personVerseKeySet[pIdx].has(vKey)) {
      personVerseKeySet[pIdx].add(vKey);
      personVerses[pIdx].push([parsed.book, parsed.chapter, parsed.verse]);
      totalLinks++;
    }

    let seenSet = chapterVerseSeen.get(vKey);
    if (!seenSet) {
      seenSet = new Set();
      chapterVerseSeen.set(vKey, seenSet);
    }
    if (!seenSet.has(pIdx)) {
      seenSet.add(pIdx);
      const chapKey = `${parsed.book}:${parsed.chapter}`;
      if (!chaptersMap[chapKey]) chaptersMap[chapKey] = {};
      const vs = String(parsed.verse);
      if (!chaptersMap[chapKey][vs]) chaptersMap[chapKey][vs] = [];
      chaptersMap[chapKey][vs].push(pIdx);
    }
  };

  for (const rawV of rawVerses) {
    const vRec = unwrapRecord(rawV);
    if (!vRec) continue;

    const osis = vRec.osisRef || vRec.verseID || vRec.id;
    const parsed = parseOsisRef(osis);
    if (!parsed) continue;

    const vKeys = [vRec._recordId, vRec.id, vRec.verseID, vRec.osisRef]
      .map((k) => String(k || '').trim())
      .filter(Boolean);
    for (const k of vKeys) {
      if (!verseByKey.has(k)) verseByKey.set(k, parsed);
    }

    for (const pk of asStringArray(vRec.people)) {
      const pIdx = resolvePersonIdx(pk);
      if (pIdx >= 0) linkPersonToVerse(pIdx, parsed);
    }
  }

  for (let i = 0; i < personRecords.length; i++) {
    for (const vk of asStringArray(personRecords[i].verses)) {
      const parsed = verseByKey.get(vk) || parseOsisRef(vk);
      if (parsed) linkPersonToVerse(i, parsed);
    }
  }

  // Ordena versículos de cada pessoa e calcula distribuição por livro
  const personBookCounts = Array.from({ length: personRecords.length }, () => []);
  for (let i = 0; i < personVerses.length; i++) {
    personVerses[i].sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2]));
    const counts = new Map();
    for (const [b] of personVerses[i]) {
      counts.set(b, (counts.get(b) || 0) + 1);
    }
    personBookCounts[i] = Array.from(counts.entries())
      .sort((a, b) => (b[1] - a[1]) || (a[0] - b[0]))
      .slice(0, MAX_BOOK_COUNTS);
  }

  // 8. Monta tuplas compactas v3 + estatísticas de auditoria
  const stats = {
    withGender: 0,
    properNames: 0,
    anonymous: 0,
    withDisplayTitle: 0,
    withSurname: 0,
    withAlsoCalled: 0,
    withBirthYear: 0,
    withDeathYear: 0,
    withBirthPlace: 0,
    withDeathPlace: 0,
    withGroups: 0,
    withEaston: 0,
    withFamily: 0
  };

  const peopleCompact = personRecords.map((rec, i) => {
    const baseName = String(rec.name || rec.displayTitle || rec.kjvName || '').trim();
    const rawDisplay = String(rec.displayTitle || '').trim();
    const displayTitle = rawDisplay && rawDisplay.toLowerCase() !== baseName.toLowerCase()
      ? rawDisplay
      : '';
    const surname = asJoinedText(rec.surname);
    const alsoCalled = asJoinedText(rec.alsoCalled);
    const gender = normalizeGender(rec.gender);
    const isProperName = normalizeIsProperName(rec.isProperName, baseName);

    const birthYear = resolveYearField(rec.birthYear ?? rec.minYear);
    const deathYear = resolveYearField(rec.deathYear ?? rec.maxYear);
    const birthPlaceIdx = resolveUsedPlaceIdx(rec.birthPlace);
    const deathPlaceIdx = resolveUsedPlaceIdx(rec.deathPlace);

    const groupIndices = Array.from(personGroupsSet[i]).sort((a, b) => a - b);
    const eastonIndices = Array.from(personEastonSet[i]).sort((a, b) => a - b);

    const explicitVerseCount = Number(rec.verseCount);
    const totalMentions = Math.max(
      personVerses[i].length,
      Number.isFinite(explicitVerseCount) ? Math.trunc(explicitVerseCount) : 0
    );

    const fathers = Array.from(fathersSet[i]);
    const mothers = Array.from(mothersSet[i]);
    const spouses = Array.from(spousesSet[i]);
    const children = Array.from(childrenSet[i]);
    const siblings = Array.from(siblingsSet[i]);

    if (gender) stats.withGender++;
    if (isProperName === 1) stats.properNames++;
    else stats.anonymous++;
    if (displayTitle) stats.withDisplayTitle++;
    if (surname) stats.withSurname++;
    if (alsoCalled) stats.withAlsoCalled++;
    if (birthYear !== null) stats.withBirthYear++;
    if (deathYear !== null) stats.withDeathYear++;
    if (birthPlaceIdx >= 0) stats.withBirthPlace++;
    if (deathPlaceIdx >= 0) stats.withDeathPlace++;
    if (groupIndices.length) stats.withGroups++;
    if (eastonIndices.length) stats.withEaston++;
    if (fathers.length || mothers.length || spouses.length || children.length || siblings.length) {
      stats.withFamily++;
    }

    return [
      baseName,                                    // 0: nome base original
      gender,                                      // 1: 'M' | 'F' | ''
      birthYear,                                   // 2: ano nascimento (tradicional: <0 a.C., >0 d.C.)
      deathYear,                                   // 3: ano morte
      fathers,                                     // 4: índices dos pais
      mothers,                                     // 5: índices das mães
      spouses,                                     // 6: índices dos cônjuges
      children,                                    // 7: índices dos filhos
      siblings,                                    // 8: índices dos irmãos
      totalMentions,                               // 9: contagem total de menções
      displayTitle,                                // 10: título de desambiguação (homônimos)
      alsoCalled,                                  // 11: outros nomes / aliases
      personVerses[i].slice(0, MAX_SAMPLE_VERSES), // 12: amostra de versículos [[b, c, v], ...]
      personBookCounts[i],                         // 13: distribuição por livro [[book, count], ...]
      surname,                                     // 14: sobrenome / epíteto
      isProperName,                                // 15: 1 = nome próprio | 0 = anônimo/título
      birthPlaceIdx,                               // 16: índice em payload.places (-1 se ausente)
      deathPlaceIdx,                               // 17: índice em payload.places (-1 se ausente)
      groupIndices,                                // 18: índices em payload.groups
      eastonIndices                                // 19: índices em payload.easton
    ];
  });

  const payload = {
    v: 3,
    source: 'Theographic Bible Metadata (CC BY-SA 4.0)',
    people: peopleCompact,
    places: usedPlaces,
    groups: groupsCompact,
    easton: usedEaston,
    chapters: chaptersMap
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const jsonText = JSON.stringify(payload);
  fs.writeFileSync(OUT_FILE, jsonText, 'utf8');

  const sizeKb = (Buffer.byteLength(jsonText, 'utf8') / 1024).toFixed(1);
  console.log(
    `[build-theographic-people] Gerado ${OUT_FILE} (${sizeKb} KB): ` +
    `${peopleCompact.length} pessoas, ${usedPlaces.length} lugares (nasc./morte), ` +
    `${groupsCompact.length} grupos, ${usedEaston.length} verbetes Easton, ${totalLinks} ligações versículo↔pessoa.`
  );
  console.log(
    `[build-theographic-people] Auditoria de campos -> ` +
    `sexo:${stats.withGender} | próprios:${stats.properNames} | anônimos:${stats.anonymous} | ` +
    `displayTitle:${stats.withDisplayTitle} | surname:${stats.withSurname} | alsoCalled:${stats.withAlsoCalled} | ` +
    `nascAno:${stats.withBirthYear} | morteAno:${stats.withDeathYear} | ` +
    `nascLocal:${stats.withBirthPlace} | morteLocal:${stats.withDeathPlace} | ` +
    `grupos:${stats.withGroups} | easton:${stats.withEaston} | família:${stats.withFamily}`
  );

  // Amostra rápida no log para conferência imediata no GitHub Actions
  const sampleNames = ['abraham', 'david', 'peter', 'paul'];
  for (const target of sampleNames) {
    const found = peopleCompact
      .filter((t) => t[0].toLowerCase() === target)
      .sort((a, b) => b[9] - a[9])[0];
    if (found) {
      const bp = found[16] >= 0 ? usedPlaces[found[16]][0] : '—';
      const dp = found[17] >= 0 ? usedPlaces[found[17]][0] : '—';
      const gr = found[18].map((g) => groupsCompact[g][0]).join(', ') || '—';
      console.log(
        `[build-theographic-people] Teste ${found[0]}: anos=${found[2] ?? '?'}..${found[3] ?? '?'} | ` +
        `nasc=${bp} | morte=${dp} | grupos=[${gr}] | menções=${found[9]} | easton=${found[19].length}`
      );
    }
  }
}

buildDataset().catch((err) => {
  writeFallbackAndExit(
    `Falha ao gerar base Theographic: ${err && err.message ? err.message : String(err)}`
  );
});

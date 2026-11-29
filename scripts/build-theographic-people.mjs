import fs from 'node:fs';
import path from 'node:path';

const OUT_FILE = path.resolve(process.cwd(), 'www/data/theographic-people.json');

const BASE_URLS = [
  'https://raw.githubusercontent.com/robertrouse/theographic-bible-metadata/master/json',
  'https://raw.githubusercontent.com/robertrouse/theographic-bible-metadata/main/json'
];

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
  'simeon': 'Tribo de Simeão',
  'tribe of simeon': 'Tribo de Simeão',
  'levi': 'Tribo de Levi',
  'tribe of levi': 'Tribo de Levi',
  'judah': 'Tribo de Judá',
  'tribe of judah': 'Tribo de Judá',
  'dan': 'Tribo de Dã',
  'tribe of dan': 'Tribo de Dã',
  'naphtali': 'Tribo de Naftali',
  'tribe of naphtali': 'Tribo de Naftali',
  'gad': 'Tribo de Gade',
  'tribe of gad': 'Tribo de Gade',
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
  'manasseh': 'Tribo de Manassés',
  'tribe of manasseh': 'Tribo de Manassés',
  'benjamin': 'Tribo de Benjamim',
  'tribe of benjamin': 'Tribo de Benjamim',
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
  'romans': 'Romanos',
  'egyptians': 'Egípcios',
  'philistines': 'Filisteus',
  'babylonians': 'Babilônios',
  'assyrians': 'Assírios'
};

function unwrapRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.fields && typeof raw.fields === 'object') {
    return {
      id: raw.id || raw.fields.id || raw.fields.personID || raw.fields.placeID || raw.fields.verseID || '',
      ...raw.fields
    };
  }
  return raw;
}

function asStringArray(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val.map((x) => String(x || '').trim()).filter(Boolean);
  if (typeof val === 'string') {
    const clean = val.trim();
    return clean ? [clean] : [];
  }
  return [];
}

function parseYear(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number' && Number.isFinite(val)) return Math.trunc(val);
  const str = String(val).trim();
  const m = /^(-?\d{1,4})/.exec(str);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n !== 0 ? n : null;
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

  // Heurística segura se o campo vier nulo
  const cleanName = String(fallbackName || '').trim();
  if (!cleanName) return 0;
  if (/^(?:a|an|the|one|two|three|four|five|seven|ten|twelve|seventy|some|many|man|woman|men|women|king|queen|priest|prophet|angel|boy|girl|child|son|daughter|wife|husband|widow|servant|slave|soldier|centurion|ruler|elder|scribe|pharisee|sadducee|lawyer|leper|blind|lame|deaf|mute|paralytic|demoniac)\b/i.test(cleanName)) {
    return 0;
  }
  return 1;
}

function translateGroupTitle(rawTitle) {
  const clean = String(rawTitle || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const low = clean.toLowerCase();
  if (GROUP_NAME_PT[low]) return GROUP_NAME_PT[low];

  const tribeM = /^tribe\s+of\s+(.+)$/i.exec(clean);
  if (tribeM) {
    const innerLow = tribeM[1].trim().toLowerCase();
    if (GROUP_NAME_PT[innerLow]) return GROUP_NAME_PT[innerLow];
    return `Tribo de ${tribeM[1].trim()}`;
  }

  return clean;
}

function cleanEastonText(rawText, maxLen = 700) {
  const s = String(rawText || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => (b || a || ''))
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen - 1).trim()}…`;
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
    v: 2,
    source: 'fallback',
    people: [],
    places: [],
    groups: [],
    chapters: {}
  };
  fs.writeFileSync(OUT_FILE, JSON.stringify(emptyPayload), 'utf8');
  console.warn(`::warning::${reason} — gerado fallback vazio em ${OUT_FILE}.`);
}

async function buildDataset() {
  console.log('[build-theographic-people] Baixando tabelas do Theographic Bible Metadata...');

  const [rawPeople, rawVerses, rawPlaces, rawGroups, rawEaston] = await Promise.all([
    fetchJsonFile('people.json'),
    fetchJsonFile('verses.json'),
    fetchJsonFileOptional('places.json'),
    fetchJsonFileOptional('peopleGroups.json'),
    fetchJsonFileOptional('easton.json')
  ]);

  if (!rawPeople.length || !rawVerses.length) {
    writeFallbackAndExit('Tabelas people.json ou verses.json retornaram vazias');
    return;
  }

  // 1. Indexa lugares (places.json) para referenciar nascimento e morte
  const placeRecordToIndex = new Map();
  const placesCompact = []; // [name, lat, lon, featureType]

  for (const raw of rawPlaces) {
    const rec = unwrapRecord(raw);
    if (!rec) continue;
    const pName = String(rec.displayTitle || rec.kjvName || rec.esvName || rec.name || '').trim();
    if (!pName) continue;

    const lat = Number(rec.latitude ?? rec.lat);
    const lon = Number(rec.longitude ?? rec.lon ?? rec.lng);
    const hasCoords = Number.isFinite(lat) && Number.isFinite(lon);
    const fType = String(rec.featureType || '').trim();

    const idx = placesCompact.length;
    placesCompact.push([
      pName,
      hasCoords ? Number(lat.toFixed(5)) : null,
      hasCoords ? Number(lon.toFixed(5)) : null,
      fType
    ]);

    const keys = [rec.id, rec.placeID, rec.placeLookup].map((k) => String(k || '').trim()).filter(Boolean);
    for (const k of keys) {
      if (!placeRecordToIndex.has(k)) {
        placeRecordToIndex.set(k, idx);
      }
    }
  }

  // 2. Indexa grupos bíblicos (peopleGroups.json)
  const groupRecordToIndex = new Map();
  const groupsCompact = []; // [ptTitle, originalTitle]

  for (const raw of rawGroups) {
    const rec = unwrapRecord(raw);
    if (!rec) continue;
    const gTitle = String(rec.groupName || rec.name || rec.title || '').trim();
    if (!gTitle) continue;

    const idx = groupsCompact.length;
    groupsCompact.push([translateGroupTitle(gTitle), gTitle]);

    const keys = [rec.id, rec.groupID, rec.peopleGroupID, gTitle]
      .map((k) => String(k || '').trim())
      .filter(Boolean);
    for (const k of keys) {
      if (!groupRecordToIndex.has(k)) {
        groupRecordToIndex.set(k, idx);
      }
    }
  }

  // 3. Indexa verbetes do Dicionário de Easton (easton.json)
  const eastonByKey = new Map();
  for (const raw of rawEaston) {
    const rec = unwrapRecord(raw);
    if (!rec) continue;
    const term = String(rec.termLabel || rec.term || rec.title || '').trim();
    const defText = cleanEastonText(rec.def || rec.definition || rec.text || '');
    if (!term || !defText) continue;

    const entry = [term, defText];
    const keys = [rec.id, rec.eastonID, rec.termID, term.toLowerCase()]
      .map((k) => String(k || '').trim())
      .filter(Boolean);
    for (const k of keys) {
      if (!eastonByKey.has(k)) {
        eastonByKey.set(k, entry);
      }
    }
  }

  // 4. Indexa pessoas (people.json)
  const personRecords = [];
  const recordIdToIndex = new Map();

  for (const raw of rawPeople) {
    const rec = unwrapRecord(raw);
    if (!rec) continue;

    const displayName = String(rec.displayTitle || rec.name || rec.kjvName || '').trim();
    if (!displayName) continue;

    const idx = personRecords.length;
    personRecords.push(rec);

    const candidateKeys = [rec.id, rec.personID, rec.personLookup]
      .map((k) => String(k || '').trim())
      .filter(Boolean);
    for (const k of candidateKeys) {
      if (!recordIdToIndex.has(k)) {
        recordIdToIndex.set(k, idx);
      }
    }
  }

  const resolvePersonIdx = (refKey) => {
    const k = String(refKey || '').trim();
    if (!k) return -1;
    return recordIdToIndex.has(k) ? recordIdToIndex.get(k) : -1;
  };

  const resolvePlaceIdx = (rawField) => {
    for (const k of asStringArray(rawField)) {
      if (placeRecordToIndex.has(k)) return placeRecordToIndex.get(k);
    }
    return -1;
  };

  // Constrói relações familiares bidirecionais completas (pais, mães, cônjuges, filhos, irmãos)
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

    for (const pk of asStringArray(rec.partners)) {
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
        else fathersSet[cIdx].add(i);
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

  // Completa irmãos a partir de pais ou mães em comum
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

  // 5. Indexa versículos por pessoa e capítulo (verses.json)
  const personVerses = Array.from({ length: personRecords.length }, () => []);
  const chaptersMap = {};
  let totalLinks = 0;

  for (const rawV of rawVerses) {
    const vRec = unwrapRecord(rawV);
    if (!vRec) continue;

    const osis = vRec.osisRef || vRec.verseID || vRec.id;
    const parsed = parseOsisRef(osis);
    if (!parsed) continue;

    const peopleRefs = asStringArray(vRec.people);
    if (!peopleRefs.length) continue;

    const chapKey = `${parsed.book}:${parsed.chapter}`;
    if (!chaptersMap[chapKey]) chaptersMap[chapKey] = {};
    const verseKey = String(parsed.verse);
    if (!chaptersMap[chapKey][verseKey]) chaptersMap[chapKey][verseKey] = [];

    const seenInVerse = new Set();
    for (const pk of peopleRefs) {
      const pIdx = resolvePersonIdx(pk);
      if (pIdx < 0 || seenInVerse.has(pIdx)) continue;
      seenInVerse.add(pIdx);

      chaptersMap[chapKey][verseKey].push(pIdx);
      personVerses[pIdx].push([parsed.book, parsed.chapter, parsed.verse]);
      totalLinks++;
    }
  }

  // Ordena versículos de cada pessoa em ordem canônica
  for (let i = 0; i < personVerses.length; i++) {
    personVerses[i].sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2]));
  }

  // 6. Monta tuplas compactas (retrocompatíveis 0..13 + novos campos 14..20)
  const peopleCompact = personRecords.map((rec, i) => {
    const name = String(rec.displayTitle || rec.name || rec.kjvName || '').trim();
    const surname = String(rec.surname || rec.alsoCalled || '').trim();
    const gender = normalizeGender(rec.gender);
    const isProperName = normalizeIsProperName(rec.isProperName, name);
    const birthYear = parseYear(rec.birthYear);
    const deathYear = parseYear(rec.deathYear);
    const birthPlaceIdx = resolvePlaceIdx(rec.birthPlace);
    const deathPlaceIdx = resolvePlaceIdx(rec.deathPlace);

    const groupIndices = [];
    const seenGroups = new Set();
    for (const gk of asStringArray(rec.peopleGroups || rec.groups)) {
      const gIdx = groupRecordToIndex.has(gk) ? groupRecordToIndex.get(gk) : -1;
      if (gIdx >= 0 && !seenGroups.has(gIdx)) {
        seenGroups.add(gIdx);
        groupIndices.push(gIdx);
      }
    }

    let eastonEntry = null;
    for (const ek of asStringArray(rec.easton)) {
      if (eastonByKey.has(ek)) {
        eastonEntry = eastonByKey.get(ek);
        break;
      }
    }
    if (!eastonEntry) {
      const lowName = name.toLowerCase();
      if (eastonByKey.has(lowName)) {
        eastonEntry = eastonByKey.get(lowName);
      }
    }

    const totalMentions = personVerses[i].length;
    const sampleVerses = personVerses[i].slice(0, 60);

    return [
      name,                                 // 0: nome original
      gender,                               // 1: 'M' | 'F' | ''
      birthYear,                            // 2: ano nascimento (int | null)
      deathYear,                            // 3: ano morte (int | null)
      Array.from(fathersSet[i]),            // 4: índices dos pais
      Array.from(mothersSet[i]),            // 5: índices das mães
      Array.from(spousesSet[i]),            // 6: índices dos cônjuges
      Array.from(childrenSet[i]),           // 7: índices dos filhos
      Array.from(siblingsSet[i]),           // 8: índices dos irmãos
      totalMentions,                        // 9: contagem total de menções (antes ocupação)
      '',                                   // 10: reservado
      '',                                   // 11: reservado
      sampleVerses,                         // 12: lista de versículos [[b, c, v], ...]
      '',                                   // 13: reservado
      surname,                              // 14: sobrenome / epíteto
      isProperName,                         // 15: 1 = nome próprio | 0 = personagem anônimo/título
      birthPlaceIdx,                        // 16: índice em placesCompact (-1 se ausente)
      deathPlaceIdx,                        // 17: índice em placesCompact (-1 se ausente)
      groupIndices,                         // 18: índices em groupsCompact
      totalMentions,                        // 19: contagem total explícita de versículos
      eastonEntry                           // 20: [termoEaston, definicaoResumida] | null
    ];
  });

  const payload = {
    v: 2,
    source: 'Theographic Bible Metadata (CC BY-SA 4.0)',
    people: peopleCompact,
    places: placesCompact,
    groups: groupsCompact,
    chapters: chaptersMap
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const jsonText = JSON.stringify(payload);
  fs.writeFileSync(OUT_FILE, jsonText, 'utf8');

  const sizeKb = (Buffer.byteLength(jsonText, 'utf8') / 1024).toFixed(1);
  console.log(
    `[build-theographic-people] Gerado ${OUT_FILE} (${sizeKb} KB): ` +
    `${peopleCompact.length} pessoas, ${placesCompact.length} lugares, ` +
    `${groupsCompact.length} grupos, ${totalLinks} ligações versículo↔pessoa.`
  );
}

buildDataset().catch((err) => {
  writeFallbackAndExit(
    `Falha ao gerar base Theographic: ${err && err.message ? err.message : String(err)}`
  );
});

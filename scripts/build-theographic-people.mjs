// Leveza (18/12/2026): dado de recurso vira modulo de Aplicacoes (.ebapp)
// no tablet, nao embutido no APK. Este script so gera dados quando chamado
// de proposito para montar o modulo: EBAPP_MODULES=1 node scripts/build-theographic-people.mjs
if (process.env.EBAPP_MODULES !== '1') {
  console.log('[leveza] Geracao embutida desativada; use EBAPP_MODULES=1 para gerar o modulo .ebapp.');
  process.exit(0);
}

import fs from 'node:fs';
import path from 'node:path';
import { applySupplementalLifeDates } from './theographic-people-dates.mjs';

const OUT_FILE = path.resolve(process.cwd(), 'www/data/theographic-people.json');

const BASE_URLS = [
  'https://raw.githubusercontent.com/robertrouse/theographic-bible-metadata/master/json',
  'https://raw.githubusercontent.com/robertrouse/theographic-bible-metadata/main/json'
];

const MAX_SAMPLE_VERSES = 80;
const MAX_BOOK_COUNTS = 12;
const MAX_GROUP_SAMPLE_VERSES = 48;
const MAX_GROUP_BOOK_COUNTS = 10;
const MAX_HUMAN_LIFESPAN = 969; // Matusalém (Gênesis 5:27)

const DIVINE_ORIGINAL_NAMES = new Set([
  'god',
  'holy spirit',
  'spirit of god',
  'spirit of the lord',
  'lord of hosts',
  'almighty',
  'el shaddai',
  'yahweh',
  'yhwh',
  'jehovah'
]);

const NON_MORTAL_ORIGINAL_NAMES = new Set([
  ...DIVINE_ORIGINAL_NAMES,
  'angel of the lord',
  'angel of god',
  'gabriel',
  'satan',
  'devil',
  'lucifer',
  'beelzebul',
  'beelzebub',
  'abaddon',
  'apollyon'
]);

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

const PERSON_TOKEN_PT = {
  'cain': 'Caim',
  'seth': 'Sete',
  'david': 'Davi',
  'jesus': 'Jesus',
  'christ': 'Cristo',
  'john': 'João Batista',
  'john the baptist': 'João Batista',
  'israel': 'Israel',
  'judah': 'Judá',
  'aaron': 'Arão',
  'abraham': 'Abraão',
  'jacob': 'Jacó',
  'moses': 'Moisés'
};

const GROUP_NAME_PT = {
  'genealogy of jesus': 'Genealogia de Jesus',
  'genealogy of christ': 'Genealogia de Jesus',
  'line of cain': 'Linhagem de Caim',
  'line of seth': 'Linhagem de Sete',
  'line of david': 'Linhagem de Davi',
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
  'apostles (post-ascension)': 'Apóstolos (Pós-Ascensão)',
  'apostles (the eleven)': 'Os Onze Apóstolos',
  'twelve apostles': 'Os Doze Apóstolos',
  '12 apostles': 'Os Doze Apóstolos',
  'disciples': 'Discípulos',
  'disciples of john': 'Discípulos de João Batista',
  'disciples of john the baptist': 'Discípulos de João Batista',
  'prophets': 'Profetas',
  'major prophets': 'Profetas Maiores',
  'minor prophets': 'Profetas Menores',
  'judges': 'Juízes de Israel',
  'judges of israel': 'Juízes de Israel',
  'kings of israel': 'Reis de Israel',
  'kings of judah': 'Reis de Judá',
  'kings of united israel': 'Reis do Reino Unido',
  'kings': 'Reis',
  'priests': 'Sacerdotes',
  'chief priests': 'Principais Sacerdotes',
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
  'nation of israel': 'Nação de Israel',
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

const GROUP_DESCRIPTIONS_PT = {
  'genealogy of jesus': 'Linhagem messiânica de Jesus Cristo registrada em Mateus 1 e Lucas 3.',
  'line of cain': 'Genealogia dos descendentes de Caim registrada em Gênesis 4:17–24.',
  'twelve tribes of israel': 'As doze tribos descendentes dos filhos de Jacó (Israel).',
  'twelve apostles': 'Os doze discípulos escolhidos e enviados por Jesus para testemunhar o Evangelho.',
  'apostles': 'Enviados de Cristo responsáveis pelo testemunho apostólico e fundação das igrejas.',
  'apostles (post-ascension)': 'Os doze apóstolos após a ascensão de Jesus, com Matias escolhido no lugar de Judas Iscariotes (Atos 1:26).',
  'apostles (the eleven)': 'Os onze apóstolos fiéis após a morte de Judas Iscariotes e antes da escolha de Matias.',
  'disciples': 'Seguidores de Jesus nos Evangelhos e na Igreja primitiva.',
  'disciples of john': 'Seguidores de João Batista mencionados nos Evangelhos e em Atos dos Apóstolos.',
  'disciples of john the baptist': 'Seguidores de João Batista mencionados nos Evangelhos e em Atos dos Apóstolos.',
  'prophets': 'Porta-vozes levantados por Deus para anunciar Sua Palavra, juízo e esperança.',
  'major prophets': 'Profetas cujos livros bíblicos possuem maior extensão (Isaías, Jeremias, Ezequiel e Daniel).',
  'minor prophets': 'Os doze profetas de livros mais breves no Antigo Testamento (Oseias a Malaquias).',
  'priests': 'Ministros consagrados da linhagem de Arão para o serviço no Tabernáculo e no Templo.',
  'chief priests': 'Líderes do sacerdócio judaico no período do Novo Testamento, frequentemente integrantes do Sinédrio.',
  'high priests': 'Líderes supremos do sacerdócio israelita, responsáveis pelo Dia da Expiação.',
  'levites': 'Membros da tribo de Levi separados para o serviço sagrado, louvor e ensino da Lei.',
  'judges of israel': 'Líderes levantados por Deus para livrar e governar Israel antes da monarquia.',
  'judges': 'Líderes levantados por Deus para livrar e governar Israel antes da monarquia.',
  'kings of united israel': 'Monarcas que governaram todo o Israel unido (Saul, Davi e Salomão).',
  'kings of judah': 'Reis da dinastia davídica que governaram o Reino do Sul (Judá) em Jerusalém.',
  'kings of israel': 'Reis que governaram o Reino do Norte (Israel) após a divisão do reino.',
  'patriarchs': 'Pais fundadores da aliança e da nação de Israel (Abraão, Isaque, Jacó e os doze filhos).',
  'pharisees': 'Grupo religioso judaico do período do Segundo Templo focado na observância estrita da Lei e tradições.',
  'sadducees': 'Grupo sacerdotal e aristocrático ligado ao Templo que não cria na ressurreição.',
  'scribes': 'Escribas e doutores da Lei dedicados à cópia, preservação e interpretação das Escrituras.',
  'sanhedrin': 'Conselho supremo religioso e judicial de Israel em Jerusalém.',
  'nation of israel': 'O povo e a nação de Israel como comunidade da aliança no Antigo e no Novo Testamento.',
  'philistines': 'Povo costeiro da pentápole filisteia, frequente adversário de Israel nos períodos dos Juízes e Reis.',
  'egyptians': 'Habitantes do Egito, ligados à história de José, ao Êxodo e às alianças do Antigo Oriente.',
  'babylonians': 'Império mesopotâmico responsável pelo exílio de Judá sob Nabucodonosor.',
  'assyrians': 'Império do norte da Mesopotâmia que conquistou o Reino do Norte (Israel) em 722 a.C.',
  'persians': 'Império Medo-Persa sob o qual Ciro permitiu o retorno dos judeus e a reconstrução do Templo.',
  'romans': 'Império dominante no Mediterrâneo durante o Novo Testamento.',
  'samaritans': 'Habitantes da região de Samaria com culto centrado no Monte Gerizim.'
};

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function classifyGroupCategory(origTitle, ptTitle) {
  const low = normalizeAscii(`${origTitle || ''} ${ptTitle || ''}`);

  if (/\b(?:tribes?|tribos?|reuben|ruben|simeon|simeao|levi|levites?|levitas?|judah|juda|dan|danites?|naphtali|naftali|gad|gade|asher|aser|issachar|issacar|zebulun|zebulom|joseph|jose|ephraim|efraim|manasseh|manasses|benjamin|benjamim)\b/.test(low)) {
    return 'tribes';
  }
  if (/\b(?:genealogy|genealogia|line of|linhagem|descendencia|house of|casa de)\b/.test(low)) {
    return 'lineages';
  }
  if (/\b(?:apostles?|apostolos?|prophets?|profetas?|priests?|sacerdotes?|kings?|reis?|judges?|juizes?|patriarchs?|patriarcas?|elders?|anciaos?|deacons?|diaconos?)\b/.test(low)) {
    return 'offices';
  }
  if (/\b(?:disciples?|discipulos?|pharisees?|fariseus?|sadducees?|saduceus?|scribes?|escribas?|sanhedrin|sinedrio|herodians?|herodianos?|zealots?|zelotes?|church|igreja|christians?|cristaos?)\b/.test(low)) {
    return 'nt_groups';
  }
  if (/\b(?:nation of|nacao de|israel|israelites?|israelitas?|jews?|judeus?|gentiles?|gentios?|samaritans?|samaritanos?|romans?|romanos?|greeks?|gregos?|egyptians?|egipcios?|philistines?|filisteus?|babylonians?|babilonios?|assyrians?|assirios?|persians?|persas?|moabites?|moabitas?|ammonites?|amonitas?|edomites?|edomitas?|midianites?|midianitas?|amalekites?|amalequitas?|canaanites?|cananeus?|amorites?|amorreus?|hittites?|heteus?|syrians?|sirios?|arameans?|arameus?|chaldeans?|caldeus?|medians?|medos?|ethiopians?|etiopes?|arabs?|arabes?)\b/.test(low)) {
    return 'nations';
  }
  return 'other';
}

function getGroupDescriptionPt(origTitle, ptTitle, category) {
  const low = String(origTitle || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (GROUP_DESCRIPTIONS_PT[low]) return GROUP_DESCRIPTIONS_PT[low];

  if (category === 'tribes' && /^Tribo de /i.test(ptTitle)) {
    return `Descendentes e membros vinculados à ${ptTitle} nas Escrituras.`;
  }
  if (category === 'lineages') {
    return `Linhagem genealógica registrada nas Escrituras (${ptTitle}).`;
  }
  if (category === 'nations') {
    return `Povo ou nação mencionada na narrativa bíblica (${ptTitle}).`;
  }
  return '';
}

function isDivineName(rawName) {
  const clean = String(rawName || '').replace(/^the\s+/i, '').trim().toLowerCase();
  return DIVINE_ORIGINAL_NAMES.has(clean);
}

function isNonMortalName(rawName) {
  const clean = String(rawName || '').replace(/^the\s+/i, '').trim().toLowerCase();
  return NON_MORTAL_ORIGINAL_NAMES.has(clean);
}

function computeTraditionalAge(birthYear, deathYear) {
  if (birthYear === null || deathYear === null) return null;
  if (!Number.isFinite(birthYear) || !Number.isFinite(deathYear)) return null;
  if (deathYear < birthYear) return null;
  return (birthYear < 0 && deathYear > 0) ? (deathYear - birthYear - 1) : (deathYear - birthYear);
}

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

  const bcM = /^(\d{1,4})\s*(?:BC|B\.C\.|BCE|a\.C\.)$/i.exec(str);
  if (bcM) return -Number(bcM[1]);

  const adM = /^(\d{1,4})\s*(?:AD|A\.D\.|CE|d\.C\.)$/i.exec(str);
  if (adM) return Number(adM[1]);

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

function translateTokenForGroup(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  const low = clean.toLowerCase();
  if (PERSON_TOKEN_PT[low]) return PERSON_TOKEN_PT[low];
  if (GROUP_NAME_PT[low]) return GROUP_NAME_PT[low];
  return clean;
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
    return `Tribo de ${translateTokenForGroup(tribeM[1])}`;
  }

  const sonsM = /^(?:the\s+)?sons\s+of\s+(.+)$/i.exec(clean);
  if (sonsM) {
    const innerLow = sonsM[1].trim().toLowerCase();
    const mapped = GROUP_NAME_PT[innerLow];
    if (mapped && mapped.startsWith('Tribo de ')) {
      return `Filhos de ${mapped.slice('Tribo de '.length)}`;
    }
    return `Filhos de ${translateTokenForGroup(sonsM[1])}`;
  }

  const lineM = /^(?:the\s+)?line\s+of\s+(.+)$/i.exec(clean);
  if (lineM) {
    return `Linhagem de ${translateTokenForGroup(lineM[1])}`;
  }

  const houseM = /^(?:the\s+)?house\s+of\s+(.+)$/i.exec(clean);
  if (houseM) {
    return `Casa de ${translateTokenForGroup(houseM[1])}`;
  }

  const discM = /^(?:the\s+)?disciples\s+of\s+(.+)$/i.exec(clean);
  if (discM) {
    return `Discípulos de ${translateTokenForGroup(discM[1])}`;
  }

  const nationM = /^(?:the\s+)?nation\s+of\s+(.+)$/i.exec(clean);
  if (nationM) {
    return `Nação de ${translateTokenForGroup(nationM[1])}`;
  }

  return clean;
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
    v: 4,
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

  const [rawPeople, rawVerses, rawPlaces, rawGroups, rawPeriods, rawEvents] = await Promise.all([
    fetchJsonFile('people.json'),
    fetchJsonFile('verses.json'),
    fetchJsonFileOptional('places.json'),
    fetchJsonFileOptional('peopleGroups.json'),
    fetchJsonFileOptional('periods.json'),
    fetchJsonFileOptional('events.json')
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
  const groupMetaList = [];
  const personGroupsSet = Array.from({ length: personRecords.length }, () => new Set());

  for (const raw of rawGroups) {
    const rec = unwrapRecord(raw);
    if (!rec) continue;
    const gTitle = String(rec.groupName || rec.name || rec.title || '').trim();
    if (!gTitle) continue;

    const ptTitle = translateGroupTitle(gTitle);
    const category = classifyGroupCategory(gTitle, ptTitle);
    const descriptionPt = getGroupDescriptionPt(gTitle, ptTitle, category);
    const rawVerseTokens = [
      ...asStringArray(rec.verses),
      ...asStringArray(rec.verseIDs)
    ];

    const gIdx = groupMetaList.length;
    groupMetaList.push({
      ptTitle,
      origTitle: gTitle,
      category,
      descriptionPt,
      rawVerseTokens,
      memberIndices: new Set()
    });

    const keys = [rec._recordId, rec.id, rec.groupID, rec.peopleGroupID, gTitle]
      .map((k) => String(k || '').trim())
      .filter(Boolean);
    for (const k of keys) {
      if (!groupRecordToIdx.has(k)) groupRecordToIdx.set(k, gIdx);
    }

    for (const mk of asStringArray(rec.members || rec.people)) {
      const pIdx = resolvePersonIdx(mk);
      if (pIdx >= 0) {
        personGroupsSet[pIdx].add(gIdx);
        groupMetaList[gIdx].memberIndices.add(pIdx);
      }
    }
  }

  for (let i = 0; i < personRecords.length; i++) {
    const rec = personRecords[i];
    const gTokens = [
      ...asStringArray(rec.memberOf),
      ...asStringArray(rec.peopleGroups),
      ...asStringArray(rec.groups)
    ];
    for (const gk of gTokens) {
      if (groupRecordToIdx.has(gk)) {
        const gIdx = groupRecordToIdx.get(gk);
        personGroupsSet[i].add(gIdx);
        groupMetaList[gIdx].memberIndices.add(i);
      }
    }
  }

  // 5. Relações familiares bidirecionais completas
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

  // Deduz irmãos via pais humanos em comum (não deduz via Deus para não marcar Adão e Eva como irmãos)
  for (let pIdx = 0; pIdx < personRecords.length; pIdx++) {
    const parentName = String(personRecords[pIdx].name || personRecords[pIdx].displayTitle || '').trim();
    if (isDivineName(parentName)) continue;

    const kids = Array.from(childrenSet[pIdx]);
    if (kids.length < 2) continue;
    for (let a = 0; a < kids.length; a++) {
      for (let b = a + 1; b < kids.length; b++) {
        siblingsSet[kids[a]].add(kids[b]);
        siblingsSet[kids[b]].add(kids[a]);
      }
    }
  }

  // 6. Indexa verses.json nos dois sentidos (verses.people + people.verses + verses.peopleGroups)
  const verseByKey = new Map();
  const personVerseKeySet = Array.from({ length: personRecords.length }, () => new Set());
  const personVerses = Array.from({ length: personRecords.length }, () => []);
  const groupDirectVerses = Array.from({ length: groupMetaList.length }, () => new Map());
  const chaptersMap = {};
  const chapterVerseSeen = new Map();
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

    const vSig = `${parsed.book}:${parsed.chapter}:${parsed.verse}`;
    for (const gk of [...asStringArray(vRec.peopleGroups), ...asStringArray(vRec.groups)]) {
      if (groupRecordToIdx.has(gk)) {
        const gIdx = groupRecordToIdx.get(gk);
        if (!groupDirectVerses[gIdx].has(vSig)) {
          groupDirectVerses[gIdx].set(vSig, [parsed.book, parsed.chapter, parsed.verse]);
        }
      }
    }
  }

  for (let i = 0; i < personRecords.length; i++) {
    for (const vk of asStringArray(personRecords[i].verses)) {
      const parsed = verseByKey.get(vk) || parseOsisRef(vk);
      if (parsed) linkPersonToVerse(i, parsed);
    }
  }

  for (let gIdx = 0; gIdx < groupMetaList.length; gIdx++) {
    for (const vk of groupMetaList[gIdx].rawVerseTokens) {
      const parsed = verseByKey.get(vk) || parseOsisRef(vk);
      if (!parsed) continue;
      const vSig = `${parsed.book}:${parsed.chapter}:${parsed.verse}`;
      if (!groupDirectVerses[gIdx].has(vSig)) {
        groupDirectVerses[gIdx].set(vSig, [parsed.book, parsed.chapter, parsed.verse]);
      }
    }
  }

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

  // 7. Compila passagens e distribuição por livros para cada grupo bíblico (diretas + agregadas dos membros)
  let groupsWithVerses = 0;
  const catStats = {};
  const groupsCompact = groupMetaList.map((g, gIdx) => {
    const memberList = Array.from(g.memberIndices);
    const directMap = groupDirectVerses[gIdx];
    const verseScoreMap = new Map();

    for (const [vSig, ref] of directMap.entries()) {
      verseScoreMap.set(vSig, { ref, hits: 5, direct: true });
    }

    for (const pIdx of memberList) {
      const pName = String(personRecords[pIdx].name || '').trim();
      if (isDivineName(pName)) continue;
      for (const ref of personVerses[pIdx]) {
        const vSig = `${ref[0]}:${ref[1]}:${ref[2]}`;
        const existing = verseScoreMap.get(vSig);
        if (existing) {
          existing.hits++;
        } else {
          verseScoreMap.set(vSig, { ref, hits: 1, direct: false });
        }
      }
    }

    const allEntries = Array.from(verseScoreMap.values());
    const bookCountsMap = new Map();
    for (const item of allEntries) {
      const b = item.ref[0];
      bookCountsMap.set(b, (bookCountsMap.get(b) || 0) + 1);
    }
    const bookCounts = Array.from(bookCountsMap.entries())
      .sort((a, b) => (b[1] - a[1]) || (a[0] - b[0]))
      .slice(0, MAX_GROUP_BOOK_COUNTS);

    const topVerses = allEntries
      .slice()
      .sort((a, b) => (
        (Number(b.direct) - Number(a.direct)) ||
        (b.hits - a.hits) ||
        (a.ref[0] - b.ref[0]) ||
        (a.ref[1] - b.ref[1]) ||
        (a.ref[2] - b.ref[2])
      ))
      .slice(0, MAX_GROUP_SAMPLE_VERSES)
      .map((item) => item.ref)
      .sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2]));

    if (topVerses.length) groupsWithVerses++;
    catStats[g.category] = (catStats[g.category] || 0) + 1;

    return [
      g.ptTitle,          // 0: título em português
      g.origTitle,        // 1: título original
      memberList.length,  // 2: total de membros
      g.category,         // 3: categoria ('tribes' | 'offices' | 'nt_groups' | 'lineages' | 'nations' | 'other')
      g.descriptionPt,    // 4: descrição curta em PT
      topVerses,          // 5: passagens relacionadas [[b, c, v], ...]
      bookCounts,         // 6: distribuição por livro [[book, count], ...]
      allEntries.length   // 7: total de versículos relacionados
    ];
  });

  // 8. Monta tuplas compactas de pessoas com validação bíblica de idades e entidades não mortais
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

    const nonMortal = isNonMortalName(baseName);

    // Usa SOMENTE birthYear e deathYear reais — nunca minYear/maxYear
    let birthYear = nonMortal ? null : resolveYearField(rec.birthYear);
    let deathYear = nonMortal ? null : resolveYearField(rec.deathYear);
    let birthPlaceIdx = nonMortal ? -1 : resolveUsedPlaceIdx(rec.birthPlace);
    let deathPlaceIdx = nonMortal ? -1 : resolveUsedPlaceIdx(rec.deathPlace);

    if (!nonMortal && birthYear !== null && deathYear !== null) {
      const span = computeTraditionalAge(birthYear, deathYear);
      if (span === null || span < 0 || span > MAX_HUMAN_LIFESPAN) {
        deathYear = null;
      }
    }

    const groupIndices = Array.from(personGroupsSet[i]).sort((a, b) => a - b);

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

    return [
      baseName,                                    // 0: nome base original
      gender,                                      // 1: 'M' | 'F' | ''
      birthYear,                                   // 2: ano nascimento real
      deathYear,                                   // 3: ano morte real (validado <= 969 anos)
      fathers,                                     // 4: índices dos pais
      mothers,                                     // 5: índices das mães
      spouses,                                     // 6: índices dos cônjuges
      children,                                    // 7: índices dos filhos
      siblings,                                    // 8: índices dos irmãos
      totalMentions,                               // 9: contagem total de menções
      displayTitle,                                // 10: título de desambiguação
      alsoCalled,                                  // 11: outros nomes / aliases
      personVerses[i].slice(0, MAX_SAMPLE_VERSES), // 12: amostra de versículos
      personBookCounts[i],                         // 13: distribuição por livro
      surname,                                     // 14: sobrenome / epíteto
      isProperName,                                // 15: 1 = nome próprio | 0 = anônimo/título
      birthPlaceIdx,                               // 16: índice em payload.places (-1 se ausente)
      deathPlaceIdx,                               // 17: índice em payload.places (-1 se ausente)
      groupIndices                                 // 18: índices em payload.groups
    ];
  });

  // 8.5. Enriquecimento cronológico suplementar (eventos explícitos + catálogo bíblico-histórico)
  const dateStats = applySupplementalLifeDates({
    peopleCompact,
    personRecords,
    personVerses,
    rawEvents,
    resolvePersonIdx,
    usesAstronomicalZero,
    unwrapRecord,
    asStringArray,
    isNonMortalName
  });

  const payload = {
    v: 4,
    source: 'Theographic Bible Metadata (CC BY-SA 4.0) + Cronologia Bíblica Suplementar',
    people: peopleCompact,
    places: usedPlaces,
    groups: groupsCompact,
    chapters: chaptersMap
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const jsonText = JSON.stringify(payload);
  fs.writeFileSync(OUT_FILE, jsonText, 'utf8');

  const sizeKb = (Buffer.byteLength(jsonText, 'utf8') / 1024).toFixed(1);
  console.log(
    `[build-theographic-people] Gerado ${OUT_FILE} v4 (${sizeKb} KB): ` +
    `${peopleCompact.length} pessoas, ${usedPlaces.length} lugares, ` +
    `${groupsCompact.length} grupos (${groupsWithVerses} com passagens), ${totalLinks} ligações.`
  );
  console.log(
    `[build-theographic-people] Datas de vida: ${dateStats.beforeDated} originais -> ` +
    `${dateStats.afterDated} com data (${dateStats.withBoth} com nascimento e morte; ` +
    `+${dateStats.addedFromEvents} de eventos, +${dateStats.enrichedFromCatalog} do catálogo).`
  );
  console.log('[build-theographic-people] Categorias de grupos:', JSON.stringify(catStats));
}

buildDataset().catch((err) => {
  writeFallbackAndExit(
    `Falha ao gerar base Theographic: ${err && err.message ? err.message : String(err)}`
  );
});

// FIM build-theographic-people.mjs

import { appLogger } from '../core/logger.js';
import { loadEbAppJson } from './ebapp.js';
import { getBookName } from '../core/canon.js';
import { translatePersonName, translatePlaceName } from './people-pt-translator.js';

// Base Theographic: módulo de Aplicações PessoasTheographic.ebapp (fora do app).
const MAX_HUMAN_LIFESPAN = 969; // Matusalém (Gênesis 5:27)

export const PEOPLE_GROUP_CATEGORIES = [
  { id: 'tribes', label: 'Tribos de Israel', shortLabel: 'Tribos', icon: '', color: '#2f6f9f' },
  { id: 'offices', label: 'Ofícios e Liderança', shortLabel: 'Ofícios', icon: '', color: '#9a6324' },
  { id: 'nt_groups', label: 'Grupos do NT', shortLabel: 'Grupos NT', icon: '', color: '#3b7a57' },
  { id: 'lineages', label: 'Linhagens e Genealogias', shortLabel: 'Linhagens', icon: '', color: '#6f4e7c' },
  { id: 'nations', label: 'Povos e Nações', shortLabel: 'Povos', icon: '', color: '#5b6c7d' },
  { id: 'other', label: 'Outros Grupos', shortLabel: 'Outros', icon: '', color: '#64748b' }
];

const GROUP_CATEGORY_BY_ID = new Map(PEOPLE_GROUP_CATEGORIES.map((c) => [c.id, c]));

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

const GROUP_PT_FALLBACK = {
  'genealogy of jesus': 'Genealogia de Jesus',
  'genealogy of christ': 'Genealogia de Jesus',
  'line of cain': 'Linhagem de Caim',
  'line of seth': 'Linhagem de Sete',
  'line of david': 'Linhagem de Davi',
  'judges of israel': 'Juízes de Israel',
  'kings of israel': 'Reis de Israel',
  'kings of judah': 'Reis de Judá',
  'kings of united israel': 'Reis do Reino Unido',
  'apostles': 'Apóstolos',
  'apostles (post-ascension)': 'Apóstolos (Pós-Ascensão)',
  'apostles (the eleven)': 'Os Onze Apóstolos',
  'twelve apostles': 'Os Doze Apóstolos',
  '12 apostles': 'Os Doze Apóstolos',
  'twelve tribes of israel': 'As Doze Tribos de Israel',
  '12 tribes of israel': 'As Doze Tribos de Israel',
  'chief priests': 'Principais Sacerdotes',
  'high priests': 'Sumos Sacerdotes',
  'priests': 'Sacerdotes',
  'disciples': 'Discípulos',
  'disciples of john': 'Discípulos de João Batista',
  'disciples of john the baptist': 'Discípulos de João Batista',
  'scribes': 'Escribas',
  'pharisees': 'Fariseus',
  'sadducees': 'Saduceus',
  'sanhedrin': 'Sinédrio',
  'nation of israel': 'Nação de Israel'
};

const GROUP_DESC_FALLBACK = {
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
  'chief priests': 'Líderes do sacerdócio judaico no período do Novo Testamento, frequentemente integrantes do Sinédrio.',
  'high priests': 'Líderes supremos do sacerdócio israelita, responsáveis pelo Dia da Expiação.',
  'priests': 'Ministros consagrados da linhagem de Arão para o serviço no Tabernáculo e no Templo.',
  'pharisees': 'Grupo religioso judaico do período do Segundo Templo focado na observância estrita da Lei e tradições.',
  'sadducees': 'Grupo sacerdotal e aristocrático ligado ao Templo que não cria na ressurreição.',
  'scribes': 'Escribas e doutores da Lei dedicados à cópia, preservação e interpretação das Escrituras.',
  'sanhedrin': 'Conselho supremo religioso e judicial de Israel em Jerusalém.',
  'nation of israel': 'O povo e a nação de Israel como comunidade da aliança no Antigo e no Novo Testamento.'
};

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

const EPITHET_MAP = {
  'christ': 'Cristo',
  'the christ': 'o Cristo',
  'messiah': 'Messias',
  'the messiah': 'o Messias',
  'the baptist': 'o Batista',
  'baptist': 'o Batista',
  'iscariot': 'Iscariotes',
  'magdalene': 'Madalena',
  'the canaanite': 'o Cananeu',
  'the zealot': 'o Zelote',
  'of arimathea': 'de Arimateia',
  'of tarsus': 'de Tarso',
  'of nazareth': 'de Nazaré',
  'of cyrene': 'de Cirene',
  'of bethany': 'de Betânia',
  'the cyrenian': 'o Cireneu',
  'the alexandrian': 'o Alexandrino',
  'the great': 'o Grande',
  'the younger': 'o Jovem',
  'the elder': 'o Velho',
  'the less': 'o Menor',
  'the tax collector': 'o Publicano',
  'the apostle': 'o Apóstolo',
  'the prophet': 'o Profeta',
  'the prophetess': 'a Profetisa',
  'the king': 'o Rei',
  'the priest': 'o Sacerdote',
  'the scribe': 'o Escriba',
  'the tanner': 'o Curtidor',
  'the coppersmith': 'o Latoeiro',
  'the silversmith': 'o Ourives',
  'the physician': 'o Médico',
  'the shunammite': 'a Sunamita',
  'the tishbite': 'o Tesbita',
  'the gileadite': 'o Gileadata',
  'the hittite': 'o Heteu',
  'the moabite': 'a Moabita',
  'the moabitess': 'a Moabita',
  'the gittite': 'o Geteu',
  'the tekoite': 'o Tecoíta',
  'the carmelite': 'o Carmelita',
  'the benjamite': 'o Benjamita',
  'the levite': 'o Levita',
  'the egyptian': 'o Egípcio',
  'the ethiopian': 'o Etíope',
  'the syrian': 'o Sírio',
  'bar-jonah': 'Barjonas',
  'boanerges': 'Boanerges',
  'cephas': 'Cefas',
  'didymus': 'Dídimo',
  'justus': 'Justo',
  'niger': 'Níger',
  'antipas': 'Antipas',
  'agrippa': 'Agripa',
  'archelaus': 'Arquelau',
  'tetrarch': 'Tetrarca'
};

const EXACT_ANON_PT = {
  'woman of samaria': 'Mulher samaritana',
  'samaritan woman': 'Mulher samaritana',
  'the samaritan woman': 'Mulher samaritana',
  'ethiopian eunuch': 'Eunuco etíope',
  'the ethiopian eunuch': 'Eunuco etíope',
  'queen of sheba': 'Rainha de Sabá',
  'the queen of sheba': 'Rainha de Sabá',
  'angel of the lord': 'Anjo do Senhor',
  'the angel of the lord': 'Anjo do Senhor',
  'angel of god': 'Anjo de Deus',
  'rich young ruler': 'Jovem rico',
  'good samaritan': 'Bom Samaritano',
  'prodigal son': 'Filho Pródigo',
  'syrophoenician woman': 'Mulher siro-fenícia',
  'canaanite woman': 'Mulher cananeia',
  'sinful woman': 'Mulher pecadora',
  'poor widow': 'Viúva pobre',
  'widow of zarephath': 'Viúva de Sarepta',
  'widow of nain': 'Viúva de Naim',
  'witch of endor': 'Médium de En-Dor',
  'medium of endor': 'Médium de En-Dor',
  'wise men': 'Magos do Oriente',
  'magi': 'Magos do Oriente',
  'roman centurion': 'Centurião romano',
  'philippian jailer': 'Carcereiro de Filipos',
  'man born blind': 'Cego de nascença',
  'blind man': 'Homem cego',
  'lame man': 'Homem coxo',
  'paralyzed man': 'Paralítico',
  'leper': 'Leproso',
  'high priest': 'Sumo Sacerdote',
  'pharaoh': 'Faraó',
  'pharaoh\'s daughter': 'Filha de Faraó',
  'lot\'s wife': 'Esposa de Ló',
  'potiphar\'s wife': 'Esposa de Potifar',
  'job\'s wife': 'Esposa de Jó',
  'noah\'s wife': 'Esposa de Noé',
  'peter\'s mother-in-law': 'Sogra de Pedro'
};

const RELATION_PREFIX_PT = {
  'wife of': 'Esposa de',
  'widow of': 'Viúva de',
  'mother of': 'Mãe de',
  'mother-in-law of': 'Sogra de',
  'father of': 'Pai de',
  'father-in-law of': 'Sogro de',
  'son of': 'Filho de',
  'sons of': 'Filhos de',
  'daughter of': 'Filha de',
  'daughters of': 'Filhas de',
  'brother of': 'Irmão de',
  'brothers of': 'Irmãos de',
  'sister of': 'Irmã de',
  'sisters of': 'Irmãs de',
  'husband of': 'Marido de',
  'servant of': 'Servo de',
  'maidservant of': 'Serva de',
  'handmaid of': 'Serva de',
  'concubine of': 'Concubina de',
  'king of': 'Rei de',
  'queen of': 'Rainha de',
  'prince of': 'Príncipe de',
  'princess of': 'Princesa de',
  'governor of': 'Governador de',
  'ruler of': 'Governante de',
  'priest of': 'Sacerdote de',
  'high priest of': 'Sumo Sacerdote de',
  'prophet of': 'Profeta de',
  'captain of': 'Comandante de',
  'man of': 'Homem de',
  'woman of': 'Mulher de',
  'men of': 'Homens de',
  'women of': 'Mulheres de',
  'man from': 'Homem de',
  'woman from': 'Mulher de',
  'people of': 'Povo de',
  'children of': 'Filhos de'
};

const PLACE_RELATION_KEYS = new Set([
  'king of', 'queen of', 'prince of', 'princess of', 'governor of',
  'ruler of', 'man of', 'woman of', 'men of', 'women of',
  'man from', 'woman from', 'people of', 'widow of', 'priest of'
]);

const ROLE_WORD_PT = {
  'king': 'Rei',
  'queen': 'Rainha',
  'prophet': 'Profeta',
  'prophetess': 'Profetisa',
  'priest': 'Sacerdote',
  'high priest': 'Sumo Sacerdote',
  'apostle': 'Apóstolo',
  'disciple': 'Discípulo',
  'judge': 'Juiz',
  'scribe': 'Escriba',
  'pharisee': 'Fariseu',
  'sadducee': 'Saduceu',
  'centurion': 'Centurião',
  'soldier': 'Soldado',
  'governor': 'Governador',
  'deacon': 'Diácono',
  'elder': 'Ancião',
  'levite': 'Levita',
  'shepherd': 'Pastor',
  'widow': 'Viúva',
  'servant': 'Servo',
  'angel': 'Anjo'
};

let customDbPath = '';
let loadState = 'idle'; // 'idle' | 'loading' | 'loaded' | 'unavailable'
let loadPromise = null;
let peopleList = []; // 0-based; person.id = idx + 1
let placesList = []; // { index, name, originalName, lat, lon, featureType }
let groupsList = []; // { index, name, originalName, memberCount, category, categoryLabel, categoryIcon, description, verses, bookCounts, totalVerseCount }
let homonymsByNormName = new Map(); // normPtName -> personId[]
let chaptersMap = {};
let sourceLabel = 'Theographic Bible Metadata (CC BY-SA 4.0)';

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

function capitalizeFirst(str) {
  const s = String(str || '').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

function translateGroupTitleFallback(origTitle, rawPt) {
  const orig = String(origTitle || '').replace(/\s+/g, ' ').trim();
  const pt = String(rawPt || '').replace(/\s+/g, ' ').trim();
  const origLow = orig.toLowerCase();
  const ptLow = pt.toLowerCase();

  if (GROUP_PT_FALLBACK[origLow]) return GROUP_PT_FALLBACK[origLow];
  if (GROUP_PT_FALLBACK[ptLow]) return GROUP_PT_FALLBACK[ptLow];

  if (pt && ptLow !== origLow) return pt;

  const lineM = /^(?:the\s+)?line\s+of\s+(.+)$/i.exec(orig);
  if (lineM) {
    return `Linhagem de ${translatePersonName(lineM[1].trim()) || lineM[1].trim()}`;
  }
  const houseM = /^(?:the\s+)?house\s+of\s+(.+)$/i.exec(orig);
  if (houseM) {
    return `Casa de ${translatePersonName(houseM[1].trim()) || houseM[1].trim()}`;
  }
  const discM = /^(?:the\s+)?disciples\s+of\s+(.+)$/i.exec(orig);
  if (discM) {
    const inner = discM[1].trim();
    const who = inner.toLowerCase() === 'john' ? 'João Batista' : (translatePersonName(inner) || inner);
    return `Discípulos de ${who}`;
  }
  const nationM = /^(?:the\s+)?nation\s+of\s+(.+)$/i.exec(orig);
  if (nationM) {
    const inner = nationM[1].trim();
    return `Nação de ${translatePlaceName(inner) || translatePersonName(inner) || inner}`;
  }

  return pt || translatePersonName(orig) || orig;
}

function inferGroupCategory(origTitle, ptTitle) {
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

function resolveGroupDescriptionFallback(origTitle, ptTitle, category, existingDesc) {
  const cleanExisting = String(existingDesc || '').trim();
  if (cleanExisting) return cleanExisting;

  const origLow = String(origTitle || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (GROUP_DESC_FALLBACK[origLow]) return GROUP_DESC_FALLBACK[origLow];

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

export function getGroupCategoryMeta(categoryId) {
  const clean = String(categoryId || '').trim().toLowerCase();
  return GROUP_CATEGORY_BY_ID.get(clean) || GROUP_CATEGORY_BY_ID.get('other');
}

function isDivineEntity(originalName) {
  const clean = String(originalName || '').replace(/^the\s+/i, '').trim().toLowerCase();
  return DIVINE_ORIGINAL_NAMES.has(clean);
}

function isNonMortalSpirit(originalName) {
  const clean = String(originalName || '').replace(/^the\s+/i, '').trim().toLowerCase();
  return NON_MORTAL_ORIGINAL_NAMES.has(clean);
}

function translateEntityToken(raw, preferPlace = false) {
  const clean = String(raw || '').replace(/^the\s+/i, '').trim();
  if (!clean) return '';
  if (preferPlace) {
    const pl = translatePlaceName(clean);
    if (pl && pl.toLowerCase() !== clean.toLowerCase()) return pl;
  }
  const ps = translatePersonName(clean);
  if (ps && ps.toLowerCase() !== clean.toLowerCase()) return ps;
  if (!preferPlace) {
    const pl = translatePlaceName(clean);
    if (pl && pl.toLowerCase() !== clean.toLowerCase()) return pl;
  }
  return ps || clean;
}

function translateDescriptivePhrase(raw) {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  const low = clean.toLowerCase();
  if (EXACT_ANON_PT[low]) return EXACT_ANON_PT[low];
  if (EPITHET_MAP[low]) return EPITHET_MAP[low];
  if (ROLE_WORD_PT[low]) return ROLE_WORD_PT[low];

  const stripped = clean.replace(/^(?:a|an|the)\s+/i, '').trim();
  const strippedLow = stripped.toLowerCase();
  if (EXACT_ANON_PT[strippedLow]) return EXACT_ANON_PT[strippedLow];
  if (ROLE_WORD_PT[strippedLow]) return ROLE_WORD_PT[strippedLow];

  const possM = /^(.+?)(?:['’]s|['’])\s+(wife|widow|mother-in-law|mother|father-in-law|father|son|sons|daughter|daughters|brother|brothers|sister|sisters|husband|servant|maidservant|handmaid|concubine)$/i.exec(stripped);
  if (possM) {
    const ownerPt = translateEntityToken(possM[1], false);
    const relKey = `${possM[2].toLowerCase()} of`;
    const prefix = RELATION_PREFIX_PT[relKey] || possM[2];
    return `${prefix} ${ownerPt}`;
  }

  for (const [relKey, ptPrefix] of Object.entries(RELATION_PREFIX_PT)) {
    if (strippedLow.startsWith(`${relKey} `)) {
      const rest = stripped.slice(relKey.length + 1).trim();
      if (!rest) return ptPrefix;
      const preferPlace = PLACE_RELATION_KEYS.has(relKey);
      const restPt = translateDescriptivePhrase(rest);
      const finalRest = restPt !== rest ? restPt : translateEntityToken(rest, preferPlace);
      return `${ptPrefix} ${finalRest}`;
    }
  }

  const ofM = /^of\s+(.+)$/i.exec(stripped);
  if (ofM) {
    return `de ${translateEntityToken(ofM[1], true)}`;
  }

  return clean;
}

function translateSurnameOrEpithet(raw) {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const low = clean.toLowerCase();
  if (EPITHET_MAP[low]) return EPITHET_MAP[low];

  const desc = translateDescriptivePhrase(clean);
  if (desc && desc !== clean) return desc;

  return translatePersonName(clean) || clean;
}

function translateDisambiguation(rawDisplayTitle, baseOriginalName) {
  const clean = String(rawDisplayTitle || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const base = String(baseOriginalName || '').trim();
  if (!base || clean.toLowerCase() === base.toLowerCase()) return '';

  const parenM = /^[^(]+\(([^)]+)\)$/.exec(clean);
  if (parenM && parenM[1]) {
    const inner = parenM[1].trim();
    if (/^\d+$/.test(inner)) return `#${inner}`;
    return capitalizeFirst(translateDescriptivePhrase(inner));
  }

  const commaIdx = clean.indexOf(',');
  if (commaIdx > 0) {
    const qualifier = clean.slice(commaIdx + 1).trim();
    if (qualifier) {
      return capitalizeFirst(translateDescriptivePhrase(qualifier));
    }
  }

  if (clean.toLowerCase().startsWith(`${base.toLowerCase()} `)) {
    const tail = clean.slice(base.length).trim();
    if (tail) {
      if (/^\d+$/.test(tail)) return `#${tail}`;
      return translateSurnameOrEpithet(tail);
    }
  }

  return translateDescriptivePhrase(clean);
}

// Desambiguação já em português no módulo traduzido: só extrai o qualificador.
function extractDisambiguationPt(rawDisplayTitle, baseNamePt) {
  const clean = String(rawDisplayTitle || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const base = String(baseNamePt || '').trim();
  if (!base || clean.toLowerCase() === base.toLowerCase()) return '';
  const parenM = /^[^(]+\(([^)]+)\)$/.exec(clean);
  if (parenM && parenM[1]) {
    const inner = parenM[1].trim();
    return /^\d+$/.test(inner) ? `#${inner}` : capitalizeFirst(inner);
  }
  const commaIdx = clean.indexOf(',');
  if (commaIdx > 0) return capitalizeFirst(clean.slice(commaIdx + 1).trim());
  if (clean.toLowerCase().startsWith(`${base.toLowerCase()} `)) {
    return clean.slice(base.length).trim();
  }
  return clean;
}

function parseAlsoCalledList(rawAlsoCalled, primaryNamePt, primaryOrig, jaTraduzido = false) {
  const clean = String(rawAlsoCalled || '').trim();
  if (!clean) return [];

  const seen = new Set([
    normalizeAscii(primaryNamePt),
    normalizeAscii(primaryOrig)
  ]);

  const parts = clean.split(/[;,/]+/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const part of parts) {
    const pt = jaTraduzido ? part : (translatePersonName(part) || part);
    const normPt = normalizeAscii(pt);
    if (!normPt || seen.has(normPt)) continue;
    seen.add(normPt);
    out.push({ name: pt, originalName: part });
  }
  return out;
}

function formatYearTraditional(yearNum) {
  if (yearNum === null || yearNum === undefined || !Number.isFinite(Number(yearNum))) return '';
  const y = Math.trunc(Number(yearNum));
  if (y === 0) return '1 a.C.';
  return y < 0 ? `${Math.abs(y)} a.C.` : `${y} d.C.`;
}

function computeAgeYears(birthYear, deathYear) {
  if (birthYear === null || deathYear === null) return null;
  const b = Math.trunc(Number(birthYear));
  const d = Math.trunc(Number(deathYear));
  if (!Number.isFinite(b) || !Number.isFinite(d) || d <= b) return null;
  const span = (b < 0 && d > 0) ? (d - b - 1) : (d - b);
  return span > 0 && span <= MAX_HUMAN_LIFESPAN ? span : null;
}

function formatLifespan(birthYear, deathYear) {
  const bStr = formatYearTraditional(birthYear);
  const dStr = formatYearTraditional(deathYear);
  if (bStr && dStr) return `${bStr} – ${dStr}`;
  if (bStr) return `n. ${bStr}`;
  if (dStr) return `m. ${dStr}`;
  return '';
}

function hydratePlaceRef(rawPlace, idx) {
  if (!Array.isArray(rawPlace) || !rawPlace.length) return null;
  const origName = String(rawPlace[0] || '').trim();
  if (!origName) return null;
  const lat = rawPlace[1] !== null && rawPlace[1] !== undefined && Number.isFinite(Number(rawPlace[1]))
    ? Number(rawPlace[1])
    : null;
  const lon = rawPlace[2] !== null && rawPlace[2] !== undefined && Number.isFinite(Number(rawPlace[2]))
    ? Number(rawPlace[2])
    : null;
  const featureTypeRaw = String(rawPlace[3] || '').trim();
  // Módulo traduzido (v1.1): [0] já é o nome em português e [4] guarda o
  // nome original só como alias de busca; módulo antigo traz [0] em inglês
  // e cai no mapa em tempo de execução, que fica só como reserva.
  const aliasOriginal = typeof rawPlace[4] === 'string' ? rawPlace[4].trim() : '';
  const ptName = aliasOriginal ? origName : (translatePlaceName(origName) || origName);
  const featureType = ({ City: 'Cidade', Region: 'Região', Mountain: 'Monte' })[featureTypeRaw] || featureTypeRaw;

  return {
    index: idx,
    name: ptName,
    originalName: aliasOriginal || origName,
    lat,
    lon,
    featureType
  };
}

function hydrateBookCounts(rawBookCounts, fallbackVerses) {
  const list = [];
  if (Array.isArray(rawBookCounts) && rawBookCounts.length) {
    for (const pair of rawBookCounts) {
      if (!Array.isArray(pair) || pair.length < 2) continue;
      const book = toInt(pair[0], 0);
      const count = toInt(pair[1], 0);
      if (book < 1 || book > 66 || count <= 0) continue;
      list.push({
        book,
        bookAbbr: SHORT_BOOK_ABBR[book] || String(book),
        bookName: getBookName(book) || SHORT_BOOK_ABBR[book] || String(book),
        count
      });
    }
    return list;
  }

  if (Array.isArray(fallbackVerses) && fallbackVerses.length) {
    const counts = new Map();
    for (const [b] of fallbackVerses) {
      counts.set(b, (counts.get(b) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => (b[1] - a[1]) || (a[0] - b[0]))
      .slice(0, 12)
      .map(([book, count]) => ({
        book,
        bookAbbr: SHORT_BOOK_ABBR[book] || String(book),
        bookName: getBookName(book) || SHORT_BOOK_ABBR[book] || String(book),
        count
      }));
  }

  return list;
}

function hydratePeoplePayload(payload) {
  if (!payload || !Array.isArray(payload.people) || !payload.people.length) {
    loadState = 'unavailable';
    return false;
  }

  placesList = (Array.isArray(payload.places) ? payload.places : [])
    .map((p, idx) => hydratePlaceRef(p, idx));

  groupsList = (Array.isArray(payload.groups) ? payload.groups : [])
    .map((g, idx) => {
      if (!Array.isArray(g) || !g.length) return null;
      const orig = String(g[1] || g[0] || '').trim();
      const rawPt = String(g[0] || '').trim();
      const pt = translateGroupTitleFallback(orig, rawPt);
      if (!pt && !orig) return null;

      const memberCount = g.length >= 3 && Number.isFinite(Number(g[2])) ? toInt(g[2], 0) : 0;
      const storedCat = typeof g[3] === 'string' ? g[3].trim().toLowerCase() : '';
      const resolvedCat = (storedCat && storedCat !== 'other' && GROUP_CATEGORY_BY_ID.has(storedCat))
        ? storedCat
        : inferGroupCategory(orig, pt);
      const catMeta = getGroupCategoryMeta(resolvedCat);
      const description = resolveGroupDescriptionFallback(
        orig,
        pt,
        catMeta.id,
        typeof g[4] === 'string' ? g[4] : ''
      );

      const rawVerses = Array.isArray(g[5]) ? g[5] : [];
      const verses = rawVerses
        .filter((v) => Array.isArray(v) && v.length >= 3)
        .map((v) => [toInt(v[0], 0), toInt(v[1], 0), toInt(v[2], 0)])
        .filter((v) => v[0] > 0 && v[1] > 0 && v[2] > 0);

      const bookCounts = hydrateBookCounts(Array.isArray(g[6]) ? g[6] : null, verses);
      const totalVerseCount = g.length >= 8 && Number.isFinite(Number(g[7]))
        ? toInt(g[7], verses.length)
        : verses.length;

      return {
        index: idx,
        name: pt || orig,
        originalName: orig || pt,
        memberCount,
        category: catMeta.id,
        categoryLabel: catMeta.label,
        categoryIcon: catMeta.icon,
        categoryColor: catMeta.color || '#64748b',
        description,
        verses,
        bookCounts,
        totalVerseCount
      };
    });

  const rawPeople = payload.people;
  const hydrated = [];
  const computedGroupCounts = new Map();
  const homonymMap = new Map();
  const divineIds = new Set();

  for (let i = 0; i < rawPeople.length; i++) {
    const tuple = rawPeople[i];
    if (!Array.isArray(tuple) || !tuple.length) {
      hydrated.push(null);
      continue;
    }

    // Módulo traduzido (v1.1): [0] é o nome em português (padrão ARC) e
    // [19] guarda o nome original em inglês só como alias de busca e para
    // as regras de entidade divina; módulo antigo não tem [19] e usa os
    // mapas em tempo de execução como reserva.
    const aliasOriginal = typeof tuple[19] === 'string' ? tuple[19].trim() : '';
    const moduloTraduzido = Boolean(aliasOriginal);
    const originalName = aliasOriginal || String(tuple[0] || '').trim();
    const isDivine = isDivineEntity(originalName);
    const isNonMortal = isNonMortalSpirit(originalName);
    if (isDivine) divineIds.add(i + 1);

    const isProperName = tuple[15] !== undefined && tuple[15] !== null
      ? Boolean(Number(tuple[15]))
      : !/^(?:a|an|the|man|woman|son|daughter|wife|widow|king|queen)\b/i.test(originalName);

    const name = moduloTraduzido
      ? String(tuple[0] || '').trim()
      : (isProperName
        ? (translatePersonName(originalName) || originalName)
        : (capitalizeFirst(translateDescriptivePhrase(originalName)) || translatePersonName(originalName) || originalName));

    const gender = String(tuple[1] || '').trim();

    let birthYear = (!isNonMortal && tuple[2] !== null && tuple[2] !== undefined && Number.isFinite(Number(tuple[2])))
      ? Math.trunc(Number(tuple[2]))
      : null;
    let deathYear = (!isNonMortal && tuple[3] !== null && tuple[3] !== undefined && Number.isFinite(Number(tuple[3])))
      ? Math.trunc(Number(tuple[3]))
      : null;

    // Salvaguarda em tempo de execução: ninguém pode superar a idade de Matusalém (969 anos, Gn 5:27)
    if (!isNonMortal && birthYear !== null && deathYear !== null) {
      const rawSpan = (birthYear < 0 && deathYear > 0) ? (deathYear - birthYear - 1) : (deathYear - birthYear);
      if (deathYear < birthYear || rawSpan > MAX_HUMAN_LIFESPAN) {
        deathYear = null;
      }
    }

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

    const rawDisplayTitle = typeof tuple[10] === 'string' ? tuple[10].trim() : '';
    const disambiguation = moduloTraduzido
      ? extractDisambiguationPt(rawDisplayTitle, name)
      : translateDisambiguation(rawDisplayTitle, originalName);

    const rawAlsoCalled = typeof tuple[11] === 'string' ? tuple[11].trim() : '';
    const alsoCalled = parseAlsoCalledList(rawAlsoCalled, name, originalName, moduloTraduzido);

    const rawSurname = typeof tuple[14] === 'string' ? tuple[14].trim() : '';
    const surname = moduloTraduzido ? rawSurname : (rawSurname ? translateSurnameOrEpithet(rawSurname) : '');

    const bookCounts = hydrateBookCounts(Array.isArray(tuple[13]) ? tuple[13] : null, verses);

    const birthPlaceIdx = (!isNonMortal && tuple[16] !== undefined && tuple[16] !== null) ? toInt(tuple[16], -1) : -1;
    const deathPlaceIdx = (!isNonMortal && tuple[17] !== undefined && tuple[17] !== null) ? toInt(tuple[17], -1) : -1;

    const birthPlace = birthPlaceIdx >= 0 && placesList[birthPlaceIdx]
      ? { ...placesList[birthPlaceIdx] }
      : null;
    const deathPlace = deathPlaceIdx >= 0 && placesList[deathPlaceIdx]
      ? { ...placesList[deathPlaceIdx] }
      : null;

    const groupIndices = Array.isArray(tuple[18]) ? tuple[18] : [];
    const groups = [];
    for (const rawGIdx of groupIndices) {
      const gIdx = toInt(rawGIdx, -1);
      const grp = gIdx >= 0 ? groupsList[gIdx] : null;
      if (grp) {
        groups.push(grp);
        computedGroupCounts.set(gIdx, (computedGroupCounts.get(gIdx) || 0) + 1);
      }
    }

    let verseCount = typeof tuple[9] === 'number' ? toInt(tuple[9], -1) : -1;
    if (verseCount < 0 && typeof tuple[20] === 'number') {
      verseCount = toInt(tuple[20], -1);
    }
    if (verseCount < 0) verseCount = verses.length;

    const ageYears = isNonMortal ? null : computeAgeYears(birthYear, deathYear);
    const lifespanLabel = isNonMortal ? '' : formatLifespan(birthYear, deathYear);

    const normPtName = normalizeAscii(name);
    if (isProperName && normPtName) {
      let arr = homonymMap.get(normPtName);
      if (!arr) {
        arr = [];
        homonymMap.set(normPtName, arr);
      }
      arr.push(i + 1);
    }

    const searchHay = normalizeAscii([
      name,
      originalName,
      surname,
      rawSurname,
      disambiguation,
      rawDisplayTitle,
      ...alsoCalled.map((a) => `${a.name} ${a.originalName}`),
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
      disambiguation,
      originalDisplayTitle: rawDisplayTitle,
      alsoCalled,
      gender,
      isProperName,
      isDivine,
      isNonMortal,
      birthYear,
      deathYear,
      ageYears,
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
      bookCounts,
      _normName: normPtName,
      _normOrig: normalizeAscii(originalName),
      _searchHay: searchHay
    });
  }

  // Remove vínculo artificial de irmãos quando o único pai em comum é Deus (ex.: Adão e Eva)
  if (divineIds.size > 0) {
    for (const p of hydrated) {
      if (!p || !p.siblingIds.length || !p.parentIds.length) continue;
      const onlyDivineParents = p.parentIds.every((pid) => divineIds.has(pid));
      if (onlyDivineParents) {
        p.siblingIds = p.siblingIds.filter((sid) => !p.spouseIds.includes(sid));
      }
    }
  }

  for (const grp of groupsList) {
    if (!grp) continue;
    if (!grp.memberCount && computedGroupCounts.has(grp.index)) {
      grp.memberCount = computedGroupCounts.get(grp.index);
    }
  }

  peopleList = hydrated;
  homonymsByNormName = homonymMap;
  chaptersMap = (payload.chapters && typeof payload.chapters === 'object') ? payload.chapters : {};
  sourceLabel = String(payload.source || 'Theographic Bible Metadata (CC BY-SA 4.0)').trim();
  loadState = 'loaded';
  return true;
}

export function setPeopleDbPath(path) {
  customDbPath = String(path || '').trim();
}

export function resolvePeopleDbPath() {
  return customDbPath || 'PessoasTheographic.ebapp';
}

export function clearPeopleCache() {
  // O JSON embutido no APK é imutável durante a sessão; mantém o estado carregado.
}

export function ensureTheographicPeopleLoaded() {
  if (loadState === 'loaded') return Promise.resolve(true);
  if (loadPromise) return loadPromise;
  loadState = 'loading';
  loadPromise = loadEbAppJson('pessoas', 'dados')
    .catch(() => null)
    .then((payload) => {
      if (payload && hydratePeoplePayload(payload)) {
        return true;
      }
      loadState = 'unavailable';
      loadPromise = null;
      return false;
    })
    .catch((err) => {
      loadState = 'unavailable';
      loadPromise = null;
      appLogger.warn('PEOPLE_THEO', 'Módulo de Pessoas (PessoasTheographic.ebapp) não instalado', err);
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
  const validGroups = groupsList.filter((g) => g && g.memberCount > 0);
  return {
    loaded: isPeopleDbLoaded(),
    source: isPeopleDbLoaded() ? 'theographic' : 'none',
    count: peopleList.filter(Boolean).length,
    groupCount: validGroups.length || groupsList.filter(Boolean).length,
    placeCount: placesList.filter(Boolean).length,
    attribution: sourceLabel
  };
}

export function getAllPeopleGroups() {
  return groupsList
    .filter((g) => g && g.name)
    .slice()
    .sort((a, b) => (b.memberCount - a.memberCount) || a.name.localeCompare(b.name, 'pt'));
}

export function getPeopleGroupCategories() {
  const counts = new Map();
  for (const g of groupsList) {
    if (!g || !g.name) continue;
    const cid = g.category || 'other';
    counts.set(cid, (counts.get(cid) || 0) + 1);
  }
  return PEOPLE_GROUP_CATEGORIES
    .map((c) => ({
      ...c,
      count: counts.get(c.id) || 0
    }))
    .filter((c) => c.count > 0);
}

function toPersonSummary(p) {
  if (!p) return null;
  return {
    id: p.id,
    name: p.name,
    originalName: p.originalName,
    surname: p.surname,
    disambiguation: p.disambiguation,
    alsoCalled: p.alsoCalled,
    gender: p.gender,
    isProperName: p.isProperName,
    isDivine: p.isDivine,
    isNonMortal: p.isNonMortal,
    birthYear: p.birthYear,
    deathYear: p.deathYear,
    ageYears: p.ageYears,
    lifespanLabel: p.lifespanLabel,
    birthPlace: p.birthPlace,
    deathPlace: p.deathPlace,
    groups: p.groups,
    verseCount: p.verseCount
  };
}

function getRawPersonById(personId) {
  const pid = toInt(personId, 0);
  if (pid <= 0 || pid > peopleList.length) return null;
  return peopleList[pid - 1] || null;
}

export async function getGroupDetailContext(groupIndex) {
  const ready = await ensureTheographicPeopleLoaded();
  if (!ready) return null;

  const gIdx = toInt(groupIndex, -1);
  if (gIdx < 0 || gIdx >= groupsList.length) return null;
  const grp = groupsList[gIdx];
  if (!grp) return null;

  const membersRaw = peopleList
    .filter((p) => p && Array.isArray(p.groups) && p.groups.some((g) => g.index === gIdx))
    .sort((a, b) => (b.verseCount - a.verseCount) || a.name.localeCompare(b.name, 'pt'));

  let verses = Array.isArray(grp.verses) ? grp.verses.slice() : [];
  let bookCounts = Array.isArray(grp.bookCounts) ? grp.bookCounts.slice() : [];
  let totalVerseCount = Number(grp.totalVerseCount) || verses.length;

  // Fallback automático caso o JSON carregado ainda seja v3 (sem passagens pré-calculadas do grupo)
  if (!verses.length && membersRaw.length) {
    const vMap = new Map();
    for (const m of membersRaw) {
      if (m.isDivine) continue;
      for (const ref of m.verses || []) {
        const sig = `${ref[0]}:${ref[1]}:${ref[2]}`;
        const cur = vMap.get(sig);
        if (cur) cur.hits++;
        else vMap.set(sig, { ref, hits: 1 });
      }
    }
    const entries = Array.from(vMap.values());
    totalVerseCount = entries.length;
    verses = entries
      .slice()
      .sort((a, b) => (b.hits - a.hits) || (a.ref[0] - b.ref[0]) || (a.ref[1] - b.ref[1]) || (a.ref[2] - b.ref[2]))
      .slice(0, 48)
      .map((e) => e.ref)
      .sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2]));
    bookCounts = hydrateBookCounts(null, entries.map((e) => e.ref));
  }

  return {
    group: {
      ...grp,
      memberCount: Math.max(grp.memberCount, membersRaw.length)
    },
    members: membersRaw.map(toPersonSummary),
    verses,
    bookCounts,
    totalVerseCount,
    sourceAttribution: sourceLabel
  };
}

function buildPlaceMatchContext(placeOrName) {
  const names = new Set();
  const addName = (val) => {
    const clean = String(val || '').trim();
    if (!clean) return;
    const norm = normalizeAscii(clean);
    if (norm) names.add(norm);
    const base = normalizeAscii(stripPlaceQualifier(clean));
    if (base) names.add(base);
  };

  let lat = null;
  let lng = null;
  let featureType = '';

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
    const rawLat = Number(placeOrName.lat);
    const rawLng = Number(placeOrName.lng ?? placeOrName.lon);
    if (Number.isFinite(rawLat) && Number.isFinite(rawLng)) {
      lat = rawLat;
      lng = rawLng;
    }
    featureType = String(placeOrName.featureType || '').trim().toLowerCase();
  }

  const isBroadFeature =
    featureType === 'region' ||
    featureType === 'sea' ||
    featureType === 'desert' ||
    featureType === 'river';

  return {
    names,
    lat,
    lng,
    hasCoords: lat !== null && lng !== null,
    maxDistDeg: isBroadFeature ? 5.0 : 1.35
  };
}

function matchesPersonPlaceRef(placeRef, ctx) {
  if (!placeRef || !ctx || !ctx.names.size) return false;

  const refCandidates = [
    normalizeAscii(placeRef.name),
    normalizeAscii(stripPlaceQualifier(placeRef.name)),
    normalizeAscii(placeRef.originalName),
    normalizeAscii(stripPlaceQualifier(placeRef.originalName))
  ].filter(Boolean);

  const nameHit = refCandidates.some((c) => ctx.names.has(c));
  if (!nameHit) return false;

  if (ctx.hasCoords && placeRef.lat !== null && placeRef.lon !== null) {
    const pLat = Number(placeRef.lat);
    const pLon = Number(placeRef.lon);
    if (Number.isFinite(pLat) && Number.isFinite(pLon)) {
      const dist = Math.hypot(pLat - ctx.lat, pLon - ctx.lng);
      if (dist > ctx.maxDistDeg) return false;
    }
  }

  return true;
}

export async function getPeopleForPlace(placeOrName, { limit = 40 } = {}) {
  const ready = await ensureTheographicPeopleLoaded();
  if (!ready) {
    return { born: [], died: [], totalBorn: 0, totalDied: 0 };
  }

  const ctx = buildPlaceMatchContext(placeOrName);
  if (!ctx.names.size) {
    return { born: [], died: [], totalBorn: 0, totalDied: 0 };
  }

  const maxItems = Math.max(5, Math.min(toInt(limit, 40), 200));
  const born = [];
  const died = [];

  for (const p of peopleList) {
    if (!p || p.isNonMortal || p.isDivine) continue;
    if (p.birthPlace && matchesPersonPlaceRef(p.birthPlace, ctx)) {
      born.push(p);
    }
    if (p.deathPlace && matchesPersonPlaceRef(p.deathPlace, ctx)) {
      died.push(p);
    }
  }

  const sortPeople = (a, b) => (
    (b.verseCount - a.verseCount) ||
    a.name.localeCompare(b.name, 'pt')
  );
  born.sort(sortPeople);
  died.sort(sortPeople);

  return {
    born: born.slice(0, maxItems).map(toPersonSummary),
    died: died.slice(0, maxItems).map(toPersonSummary),
    totalBorn: born.length,
    totalDied: died.length
  };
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

let personVersesIndex = null;

/**
 * Todos os versículos da pessoa pelo índice por capítulo da base.
 * A lista `verses` da ficha vem cortada (80 itens); o índice
 * `chapters` traz o conjunto completo (ex.: Abraão em Gn 21:33,
 * Berseba, fora do corte). Cacheado na sessão.
 */
export async function getPersonVerseRefs(personId) {
  const ready = await ensureTheographicPeopleLoaded();
  if (!ready) return [];
  if (!personVersesIndex) {
    personVersesIndex = new Map();
    for (const [chapKey, versesObj] of Object.entries(chaptersMap || {})) {
      if (!versesObj || typeof versesObj !== 'object') continue;
      const [book, chapter] = chapKey.split(':').map(Number);
      if (!book || !chapter) continue;
      for (const [verseKey, idxList] of Object.entries(versesObj)) {
        const verse = Number(verseKey);
        if (!verse || !Array.isArray(idxList)) continue;
        for (const rawIdx of idxList) {
          const idx = toInt(rawIdx, -1);
          if (idx < 0) continue;
          let refs = personVersesIndex.get(idx);
          if (!refs) {
            refs = [];
            personVersesIndex.set(idx, refs);
          }
          refs.push([book, chapter, verse]);
        }
      }
    }
    for (const refs of personVersesIndex.values()) {
      refs.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2]));
    }
  }
  const idx = toInt(personId, 0) - 1;
  return idx >= 0 ? (personVersesIndex.get(idx) || []).slice() : [];
}

export async function getPeopleForVerse(book, chapter, verse) {
  const v = toInt(verse, 0);
  if (v <= 0) return [];
  const map = await getChapterPeopleMap(book, chapter);
  return map.get(v) || [];
}

/**
 * Busca pessoas por texto e/ou filtros (grupo, sexo, nome próprio vs anônimo).
 * Aceita tanto `searchPeople(query, 20)` quanto `searchPeople(query, { limit, groupIndex, gender, properFilter })`.
 */
export async function searchPeople(query = '', limitOrOptions = 60) {
  const ready = await ensureTheographicPeopleLoaded();
  if (!ready) return [];

  const opts = (typeof limitOrOptions === 'number')
    ? { limit: limitOrOptions }
    : (limitOrOptions && typeof limitOrOptions === 'object' ? limitOrOptions : {});

  const maxItems = Math.max(5, Math.min(toInt(opts.limit, 60), 300));
  const offsetItems = Math.max(0, toInt(opts.offset, 0));
  const gIdx = opts.groupIndex !== undefined && opts.groupIndex !== null ? toInt(opts.groupIndex, -1) : -1;
  const genderFilter = String(opts.gender || '').trim().toUpperCase();
  const properFilter = String(opts.properFilter || 'all').trim().toLowerCase();
  const sortBy = String(opts.sortBy || 'mentions').trim().toLowerCase();

  const normQ = normalizeAscii(query);
  const tokens = normQ ? normQ.split(/\s+/).filter(Boolean) : [];

  const scored = [];
  for (const p of peopleList) {
    if (!p) continue;
    if (gIdx >= 0 && !p.groups.some((g) => g.index === gIdx)) continue;
    if ((genderFilter === 'M' || genderFilter === 'F') && p.gender !== genderFilter) continue;
    if (properFilter === 'proper' && !p.isProperName) continue;
    if (properFilter === 'anonymous' && p.isProperName) continue;

    let rank = 0;
    if (tokens.length) {
      let ok = true;
      for (const t of tokens) {
        if (!p._searchHay.includes(t)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;

      if (p._normName === normQ || p._normOrig === normQ) {
        rank = 3;
      } else if (
        p._normName.startsWith(normQ) ||
        p._normOrig.startsWith(normQ) ||
        p.alsoCalled.some((a) => normalizeAscii(a.name) === normQ || normalizeAscii(a.originalName) === normQ)
      ) {
        rank = 2;
      } else {
        rank = 1;
      }
    }

    scored.push({ p, rank });
  }

  scored.sort((a, b) => {
    if (b.rank !== a.rank) return b.rank - a.rank;
    if (sortBy === 'name') {
      return a.p.name.localeCompare(b.p.name, 'pt') || (b.p.verseCount - a.p.verseCount);
    }
    if (sortBy === 'chronological') {
      const aY = a.p.birthYear !== null ? a.p.birthYear : (a.p.deathYear !== null ? a.p.deathYear : 999999);
      const bY = b.p.birthYear !== null ? b.p.birthYear : (b.p.deathYear !== null ? b.p.deathYear : 999999);
      if (aY !== bY) return aY - bY;
      return (b.p.verseCount - a.p.verseCount) || a.p.name.localeCompare(b.p.name, 'pt');
    }
    return (b.p.verseCount - a.p.verseCount) || a.p.name.localeCompare(b.p.name, 'pt');
  });

  return scored.slice(offsetItems, offsetItems + maxItems).map((entry) => toPersonSummary(entry.p));
}

export async function getPeopleInGroup(groupIndex, { limit = 200 } = {}) {
  return searchPeople('', { groupIndex, limit });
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

  const homonymIds = (person.isProperName && person._normName && homonymsByNormName.has(person._normName))
    ? homonymsByNormName.get(person._normName).filter((id) => id !== person.id)
    : [];

  const homonyms = homonymIds
    .map((id) => getRawPersonById(id))
    .filter(Boolean)
    .map((raw) => ({
      ...toPersonSummary(raw),
      originalSurname: raw.originalSurname,
      originalDisplayTitle: raw.originalDisplayTitle,
      verses: Array.isArray(raw.verses) ? raw.verses.slice() : []
    }))
    .sort((a, b) => (b.verseCount - a.verseCount) || a.id - b.id);

  return {
    person: {
      id: person.id,
      index: person.index,
      name: person.name,
      originalName: person.originalName,
      surname: person.surname,
      originalSurname: person.originalSurname,
      disambiguation: person.disambiguation,
      originalDisplayTitle: person.originalDisplayTitle,
      alsoCalled: person.alsoCalled.slice(),
      gender: person.gender,
      isProperName: person.isProperName,
      isDivine: person.isDivine,
      isNonMortal: person.isNonMortal,
      birthYear: person.birthYear,
      deathYear: person.deathYear,
      ageYears: person.ageYears,
      lifespanLabel: person.lifespanLabel,
      birthPlace: person.birthPlace,
      deathPlace: person.deathPlace,
      groups: person.groups.slice(),
      verseCount: person.verseCount,
      verses: person.verses.slice(),
      bookCounts: person.bookCounts.slice()
    },
    fathers: mapIds(person.fatherIds),
    mothers: mapIds(person.motherIds),
    parents: mapIds(person.parentIds),
    spouses: mapIds(person.spouseIds),
    children: mapIds(person.childIds),
    siblings: mapIds(person.siblingIds),
    homonyms,
    sourceAttribution: sourceLabel
  };
}

export async function getAllDatedPeople() {
  const ready = await ensureTheographicPeopleLoaded();
  if (!ready) return [];

  return peopleList
    .filter((p) => p && !p.isNonMortal && (p.birthYear !== null || p.deathYear !== null))
    .map(toPersonSummary);
}

if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
  ensureTheographicPeopleLoaded().catch(() => {});
}

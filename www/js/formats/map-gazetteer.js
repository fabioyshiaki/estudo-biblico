// Catálogo geográfico bíblico com coordenadas reais (lat, lng), tipos de feição,
// aliases, hierarquia part-of, proximidade, links externos, confiança acadêmica,
// sítios arqueológicos e candidatas alternativas (OpenBible.info + Theographic).

// Lugares OpenBible/Theographic: módulo GeografiaBiblica.ebapp.
import { loadEbAppJson, ebappMissingMessage } from './ebapp.js';

export const PLACE_FEATURE_TYPES = [
  { code: 'city', label: 'Cidade / Localidade', shortLabel: 'Cidades', icon: '🏛️' },
  { code: 'region', label: 'Região / Território', shortLabel: 'Regiões', icon: '🗺️' },
  { code: 'mountain', label: 'Monte / Colina', shortLabel: 'Montes', icon: '⛰️' },
  { code: 'river', label: 'Rio / Ribeiro', shortLabel: 'Rios', icon: '〰️' },
  { code: 'sea', label: 'Mar / Lago', shortLabel: 'Mares', icon: '🌊' },
  { code: 'island', label: 'Ilha', shortLabel: 'Ilhas', icon: '🏝️' },
  { code: 'valley', label: 'Vale', shortLabel: 'Vales', icon: '🏞️' },
  { code: 'desert', label: 'Deserto', shortLabel: 'Desertos', icon: '🏜️' },
  { code: 'water', label: 'Fonte / Poço / Tanque', shortLabel: 'Fontes', icon: '💧' },
  { code: 'plain', label: 'Planície / Campo', shortLabel: 'Planícies', icon: '🌾' },
  { code: 'structure', label: 'Estrutura / Monumento', shortLabel: 'Estruturas', icon: '🏗️' },
  { code: 'road', label: 'Caminho / Estrada', shortLabel: 'Caminhos', icon: '🛤️' },
  { code: 'other', label: 'Localidade bíblica', shortLabel: 'Outros', icon: '📍' }
];

const FEATURE_TYPE_BY_CODE = new Map(PLACE_FEATURE_TYPES.map((ft) => [ft.code, ft]));

const PRECISION_LABELS = {
  precise: 'Localização precisa',
  center: 'Centro aproximado',
  approx: 'Região aproximada',
  unlocated: 'Localização incerta'
};

const SPATIAL_PLACE_PT_MAP = {
  'armenia': 'Armênia',
  'babylonia': 'Babilônia',
  'babylon': 'Babilônia',
  'assyria': 'Assíria',
  'mesopotamia': 'Mesopotâmia',
  'chaldea': 'Caldeia',
  'shinar': 'Sinar',
  'persia': 'Pérsia',
  'media': 'Média',
  'elam': 'Elão',
  'egypt': 'Egito',
  'syria': 'Síria',
  'palestine': 'Palestina',
  'west bank': 'Cisjordânia',
  'gaza strip': 'Faixa de Gaza',
  'israel': 'Israel',
  'judah': 'Judá',
  'judea': 'Judeia',
  'judaea': 'Judeia',
  'jerusalem': 'Jerusalém',
  'galilee': 'Galileia',
  'samaria': 'Samaria',
  'philistia': 'Filístia',
  'phoenicia': 'Fenícia',
  'canaan': 'Canaã',
  'sinai': 'Sinai',
  'edom': 'Edom',
  'moab': 'Moabe',
  'ammon': 'Amom',
  'gilead': 'Gileade',
  'bashan': 'Basã',
  'golan': 'Golã',
  'negev': 'Neguebe',
  'negeb': 'Neguebe',
  'arabia': 'Arábia',
  'saudi arabia': 'Arábia Saudita',
  'anatolia': 'Anatólia',
  'turkey': 'Turquia',
  'iraq': 'Iraque',
  'iran': 'Irã',
  'jordan': 'Jordânia',
  'jordan river': 'Rio Jordão',
  'lebanon': 'Líbano',
  'ethiopia': 'Etiópia',
  'cush': 'Cuxe',
  'libya': 'Líbia',
  'cyprus': 'Chipre',
  'crete': 'Creta',
  'greece': 'Grécia',
  'macedonia': 'Macedônia',
  'italy': 'Itália',
  'rome': 'Roma',
  'asia': 'Ásia',
  'ur': 'Ur',
  'haran': 'Harã',
  'damascus': 'Damasco',
  'nineveh': 'Nínive',
  'dead sea': 'Mar Morto',
  'red sea': 'Mar Vermelho',
  'sea of galilee': 'Mar da Galileia',
  'mediterranean sea': 'Mar Mediterrâneo',
  'euphrates': 'Rio Eufrates',
  'tigris': 'Rio Tigre',
  'nile': 'Rio Nilo',
  'mount of olives': 'Monte das Oliveiras',
  'mount carmel': 'Monte Carmelo',
  'mount hermon': 'Monte Hermom',
  'mount sinai': 'Monte Sinai',
  'mount zion': 'Monte Sião',
  'kingdom of judah': 'Reino de Judá',
  'kingdom of israel': 'Reino de Israel',
  'benjamin (territory)': 'Benjamim (Território)',
  'angle': 'Ângulo (do Muro)',
  'beautiful gate': 'Porta Formosa',
  'benjamin gate': 'Porta de Benjamim',
  'broad wall': 'Muro Largo',
  'corner gate': 'Porta da Esquina',
  'dung gate': 'Porta do Esterco',
  'east gate': 'Porta Oriental',
  'ephraim gate': 'Porta de Efraim',
  'fish gate': 'Porta do Peixe',
  'fountain gate': 'Porta da Fonte',
  'horse gate': 'Porta dos Cavalos',
  'middle gate': 'Porta do Meio',
  'muster gate': 'Porta da Guarda',
  'new gate': 'Porta Nova',
  'north gate': 'Porta do Norte',
  'old gate': 'Porta Velha',
  'potsherd gate': 'Porta dos Cacos',
  'prison gate': 'Porta da Prisão',
  'sheep gate': 'Porta das Ovelhas',
  'south gate': 'Porta do Sul',
  'valley gate': 'Porta do Vale',
  'water gate': 'Porta das Águas',
  'west gate': 'Porta Ocidental',
  'gareb': 'Garebe',
  'goah': 'Goá',
  'valley of shaveh': 'Vale de Savé'
};

const FEMININE_GEO_PLACES = new Set([
  'armenia', 'babilonia', 'assiria', 'mesopotamia', 'caldeia', 'persia', 'media',
  'siria', 'palestina', 'cisjordania', 'faixa de gaza', 'judeia', 'galileia',
  'samaria', 'filistia', 'fenicia', 'arabia', 'arabia saudita', 'anatolia',
  'turquia', 'jordania', 'etiopia', 'libia', 'grecia', 'macedonia', 'italia', 'asia'
]);

const MASCULINE_GEO_PLACES = new Set([
  'egito', 'iraque', 'ira', 'libano', 'sinai', 'neguebe', 'gola', 'elao',
  'mar morto', 'mar vermelho', 'mar da galileia', 'mar mediterraneo',
  'rio jordao', 'rio eufrates', 'rio tigre', 'rio nilo',
  'monte das oliveiras', 'monte carmelo', 'monte hermom', 'monte sinai', 'monte siao',
  'reino de juda', 'reino de israel'
]);

const CURATED_PART_OF_NAME_FALLBACK = {
  'nazare': 'Galileia',
  'cafarnaum': 'Galileia',
  'betsaida': 'Galileia',
  'cana': 'Galileia',
  'corazim': 'Galileia',
  'magdala': 'Galileia',
  'naim': 'Galileia',
  'tiberiades': 'Galileia',
  'mar da galileia': 'Galileia',
  'monte tabor': 'Galileia',
  'galileia': 'Israel',
  'judeia': 'Israel',
  'samaria': 'Israel',
  'jerusalem': 'Judeia',
  'belem': 'Judeia',
  'betania': 'Judeia',
  'emaus': 'Judeia',
  'hebrom': 'Judeia',
  'jerico': 'Judeia',
  'en-gedi': 'Judeia',
  'laquis': 'Judeia',
  'berseba': 'Judeia',
  'getsemani': 'Jerusalém',
  'golgota': 'Jerusalém',
  'siloe': 'Jerusalém',
  'monte das oliveiras': 'Jerusalém',
  'monte siao': 'Jerusalém',
  'siquem': 'Samaria',
  'tiro': 'Fenícia',
  'sidom': 'Fenícia',
  'damasco': 'Síria',
  'antioquia': 'Síria',
  'efeso': 'Ásia',
  'esmirna': 'Ásia',
  'pergamo': 'Ásia',
  'tiatira': 'Ásia',
  'sardes': 'Ásia',
  'filadelfia': 'Ásia',
  'laodiceia': 'Ásia',
  'mileto': 'Ásia',
  'filipos': 'Macedônia',
  'tessalonica': 'Macedônia',
  'atenas': 'Grécia',
  'corinto': 'Grécia',
  'gosen': 'Egito',
  'menfis': 'Egito',
  'alexandria': 'Egito',
  'ninive': 'Assíria'
};

const PLACE_CATALOG = [
  // Cidades e lugares centrais do AT e NT
  { name: 'Jerusalém', lat: 31.7781, lng: 35.2353, info: 'Cidade de Davi e sede do Templo (Judeia)', aliases: ['Jerusalém', 'Jerusalem', 'Salém', 'Jebus'], queries: ['Jerusalém', 'Jerusalem', 'Palestine'], region: 'jerusalem' },
  { name: 'Belém', lat: 31.7054, lng: 35.2024, info: 'Cidade natal de Davi e de Jesus (Judeia)', aliases: ['Belém', 'Belém-Efrata', 'Efrata', 'Bethlehem'], queries: ['Jerusalém', 'Jerusalem', 'Judean', 'Ministério', 'Life of Christ', 'Palestine'], region: 'judea' },
  { name: 'Nazaré', lat: 32.7021, lng: 35.2978, info: 'Cidade na Baixa Galileia onde Jesus cresceu', aliases: ['Nazaré', 'Nazareth'], queries: ['Galilean', 'Ministério', 'Life of Christ', 'Nazareth', 'Palestine'], region: 'galilee' },
  { name: 'Cafarnaum', lat: 32.8806, lng: 35.5753, info: 'Base do ministério de Jesus junto ao Mar da Galileia', aliases: ['Cafarnaum', 'Capernaum'], queries: ['Galilean', 'Ministério', 'Life of Christ', 'Palestine'], region: 'galilee' },
  { name: 'Betsaida', lat: 32.9102, lng: 35.6305, info: 'Vila de pescadores a nordeste do Mar da Galileia', aliases: ['Betsaida', 'Bethsaida'], queries: ['Galilean', 'Ministério', 'Life of Christ', 'Palestine'], region: 'galilee' },
  { name: 'Caná', lat: 32.7466, lng: 35.3389, info: 'Local do primeiro milagre de Jesus na Galileia', aliases: ['Caná', 'Cana'], queries: ['Galilean', 'Ministério', 'Life of Christ', 'Palestine'], region: 'galilee' },
  { name: 'Corazim', lat: 32.9108, lng: 35.5625, info: 'Cidade galileia ao norte de Cafarnaum', aliases: ['Corazim', 'Chorazin'], queries: ['Galilean', 'Ministério', 'Life of Christ'], region: 'galilee' },
  { name: 'Magdala', lat: 32.8303, lng: 35.5172, info: 'Cidade na margem ocidental do Mar da Galileia', aliases: ['Magdala', 'Dalmanuta'], queries: ['Galilean', 'Ministério', 'Life of Christ'], region: 'galilee' },
  { name: 'Naim', lat: 32.6311, lng: 35.3478, info: 'Vila na Galileia ao sul do Monte Tabor', aliases: ['Naim', 'Nain'], queries: ['Galilean', 'Ministério', 'Life of Christ'], region: 'galilee' },
  { name: 'Tiberíades', lat: 32.7940, lng: 35.5312, info: 'Cidade fundada por Herodes Antipas na Galileia', aliases: ['Tiberíades', 'Tiberias'], queries: ['Galilean', 'Ministério', 'Life of Christ', 'Palestine'], region: 'galilee' },
  { name: 'Gadara', lat: 32.6558, lng: 35.6783, info: 'Cidade da Decápolis a sudeste do Mar da Galileia', aliases: ['Gadara', 'Gerasa', 'Gerasenos', 'Gadarenos'], queries: ['Galilean', 'Ministério', 'Life of Christ', 'Palestine'], region: 'galilee' },
  { name: 'Betânia', lat: 31.7714, lng: 35.2614, info: 'Aldeia no lado oriental do Monte das Oliveiras', aliases: ['Betânia', 'Bethany'], queries: ['Jerusalém', 'Jerusalem', 'Passion', 'Perean', 'Ministério'], region: 'judea' },
  { name: 'Emaús', lat: 31.8394, lng: 34.9894, info: 'Aldeia a oeste de Jerusalém no caminho dos discípulos', aliases: ['Emaús', 'Emmaus'], queries: ['Jerusalém', 'Jerusalem', 'Passion', 'Ministério'], region: 'judea' },
  { name: 'Getsêmani', lat: 31.7794, lng: 35.2397, info: 'Jardim no sopé do Monte das Oliveiras', aliases: ['Getsêmani', 'Gethsemane'], queries: ['Jerusalém', 'Jerusalem', 'Passion'], region: 'jerusalem' },
  { name: 'Gólgota', lat: 31.7785, lng: 35.2297, info: 'Local da crucificação em Jerusalém', aliases: ['Gólgota', 'Calvário', 'Golgotha'], queries: ['Jerusalém', 'Jerusalem', 'Passion'], region: 'jerusalem' },
  { name: 'Siloé', lat: 31.7706, lng: 35.2351, info: 'Tanque ao sul da Cidade de Davi em Jerusalém', aliases: ['Siloé', 'Siloam'], queries: ['Jerusalém', 'Jerusalem'], region: 'jerusalem' },
  { name: 'Jericó', lat: 31.8711, lng: 35.4444, info: 'Cidade no vale do Jordão, próxima ao Mar Morto', aliases: ['Jericó', 'Jericho'], queries: ['Canaã', 'Canaan', 'Tribos', 'Tribes', 'Palestine', 'Judges'], region: 'judea' },
  { name: 'Hebrom', lat: 31.5247, lng: 35.1107, info: 'Antiga cidade na Judeia ligada a Abraão e Davi', aliases: ['Hebrom', 'Hebron', 'Quiriate-Arba', 'Manre'], queries: ['Patriarcas', 'Patriarchs', 'Canaan', 'Tribos', 'Davi', 'David'], region: 'judea' },
  { name: 'Betel', lat: 31.9419, lng: 35.2219, info: 'Local do sonho de Jacó nas montanhas centrais', aliases: ['Betel', 'Bet-El', 'Bethel'], queries: ['Patriarcas', 'Patriarchs', 'Canaan', 'Tribos', 'Tribes', 'Palestine'], region: 'central' },
  { name: 'Siquém', lat: 32.2136, lng: 35.2817, info: 'Vale entre os montes Gerizim e Ebal (Samaria)', aliases: ['Siquém', 'Sicar', 'Shechem'], queries: ['Patriarcas', 'Patriarchs', 'Canaan', 'Tribos', 'Tribes', 'Palestine'], region: 'samaria' },
  { name: 'Berseba', lat: 31.2449, lng: 34.8408, info: 'Fronteira sul de Israel no Neguebe', aliases: ['Berseba', 'Bersebá', 'Beersheba'], queries: ['Patriarcas', 'Patriarchs', 'Canaan', 'Tribos', 'Palestine'], region: 'negev' },
  { name: 'Siló', lat: 32.0558, lng: 35.2894, info: 'Local do Tabernáculo no período dos Juízes', aliases: ['Siló', 'Shiloh'], queries: ['Tribos', 'Tribes', 'Judges', 'Saul', 'Palestine'], region: 'central' },
  { name: 'Gilgal', lat: 31.8830, lng: 35.4830, info: 'Primeiro acampamento de Israel após cruzar o Jordão', aliases: ['Gilgal'], queries: ['Tribos', 'Tribes', 'Judges', 'Saul', 'Canaã'], region: 'central' },
  { name: 'Gibeom', lat: 31.8490, lng: 35.1840, info: 'Cidade em Benjamim ao norte de Jerusalém', aliases: ['Gibeom', 'Gibeá', 'Gibeon'], queries: ['Tribos', 'Tribes', 'Saul', 'Judges'], region: 'central' },
  { name: 'Ramá', lat: 31.8542, lng: 35.2314, info: 'Cidade de Samuel no território de Benjamim', aliases: ['Ramá', 'Arimateia', 'Ramah'], queries: ['Saul', 'Tribos', 'Tribes', 'Palestine'], region: 'central' },
  { name: 'Mispá', lat: 31.8856, lng: 35.2170, info: 'Ponto estratégico de assembleias em Benjamim', aliases: ['Mispá', 'Mizpá', 'Mizpah'], queries: ['Saul', 'Judges', 'Tribos', 'Tribes'], region: 'central' },
  { name: 'Megido', lat: 32.5853, lng: 35.1844, info: 'Fortaleza estratégica no vale de Jezreel', aliases: ['Megido', 'Armagedom', 'Megiddo'], queries: ['Tribos', 'Tribes', 'Palestine', 'Profetas', 'Solomon'], region: 'north' },
  { name: 'Jezreel', lat: 32.5578, lng: 35.3278, info: 'Planície fértil e residência real no norte de Israel', aliases: ['Jezreel', 'Jizreel'], queries: ['Profetas', 'Tribos', 'Palestine', 'Judges'], region: 'north' },
  { name: 'Dã', lat: 33.2489, lng: 35.6522, info: 'Fronteira norte do antigo Israel', aliases: ['Dã'], caseSensitive: true, queries: ['Tribos', 'Tribes', 'Davi', 'David', 'Palestine'], region: 'north' },
  { name: 'Hazor', lat: 33.0169, lng: 35.5681, info: 'Grande cidade cananeia e fortaleza de Salomão', aliases: ['Hazor'], queries: ['Tribos', 'Tribes', 'Canaan', 'Judges'], region: 'north' },
  { name: 'Laquis', lat: 31.5653, lng: 34.8494, info: 'Cidade fortificada da Sefelá de Judá', aliases: ['Laquis', 'Lachish'], queries: ['Assírio', 'Assyrian', 'Profetas', 'Tribos', 'Palestine'], region: 'judea' },
  { name: 'En-Gedi', lat: 31.4628, lng: 35.3886, info: 'Oásis na margem oeste do Mar Morto', aliases: ['En-Gedi', 'Engedi'], queries: ['Saul', 'Davi', 'David', 'Palestine'], region: 'judea' },
  { name: 'Gaza', lat: 31.5017, lng: 34.4668, info: 'Principal cidade filisteia da costa sul', aliases: ['Gaza'], queries: ['Tribos', 'Tribes', 'Judges', 'Apóstolos', 'Apostles', 'Palestine'], region: 'philistia' },
  { name: 'Asdode', lat: 31.7580, lng: 34.6572, info: 'Cidade da pentápole filisteia (Azoto no NT)', aliases: ['Asdode', 'Azoto', 'Ashdod'], queries: ['Tribos', 'Judges', 'Apóstolos', 'Apostles', 'Palestine'], region: 'philistia' },
  { name: 'Ascalom', lat: 31.6658, lng: 34.5478, info: 'Porto filisteu no Mediterrâneo', aliases: ['Ascalom', 'Asquelom', 'Ashkelon'], queries: ['Tribos', 'Judges', 'Palestine'], region: 'philistia' },
  { name: 'Ecrom', lat: 31.7783, lng: 34.8519, info: 'Cidade filisteia na fronteira com Judá e Dã', aliases: ['Ecrom', 'Ekron'], queries: ['Tribos', 'Judges', 'Saul', 'Palestine'], region: 'philistia' },
  { name: 'Gate', lat: 31.7000, lng: 34.8472, info: 'Cidade filisteia de Golias', aliases: ['Gate'], caseSensitive: true, queries: ['Davi', 'David', 'Saul', 'Judges'], region: 'philistia' },
  { name: 'Jope', lat: 32.0543, lng: 34.7516, info: 'Antigo porto mediterrâneo (Jonas e visão de Pedro)', aliases: ['Jope', 'Joppa'], queries: ['Apóstolos', 'Apostles', 'Apostolic', 'Palestine', 'Profetas'], region: 'coast' },
  { name: 'Lida', lat: 31.9514, lng: 34.8953, info: 'Cidade na planície de Sarom (ministério de Pedro)', aliases: ['Lida'], caseSensitive: true, queries: ['Apóstolos', 'Apostles', 'Apostolic', 'Palestine'], region: 'coast' },
  { name: 'Cesareia', lat: 32.5000, lng: 34.8917, info: 'Capital romana da Judeia na costa mediterrânea', aliases: ['Cesareia', 'Cesaréia', 'Cesareia de Filipe', 'Caesarea'], queries: ['Apóstolos', 'Apostles', 'Apostolic', 'Herod', 'Paulo', 'Paul', 'Palestine'], region: 'coast' },
  { name: 'Tiro', lat: 33.2705, lng: 35.1966, info: 'Grande porto fenício no Mediterrâneo', aliases: ['Tiro'], caseSensitive: true, queries: ['Phoenicia', 'Davi', 'Solomon', 'Profetas', 'Paulo', 'Palestine'], region: 'phoenicia' },
  { name: 'Sidom', lat: 33.5606, lng: 35.3758, info: 'Antiga cidade costeira da Fenícia', aliases: ['Sidom', 'Sídon', 'Sidon'], queries: ['Phoenicia', 'Davi', 'Solomon', 'Profetas', 'Paulo', 'Palestine'], region: 'phoenicia' },
  { name: 'Damasco', lat: 33.5138, lng: 36.2765, info: 'Capital da Síria e cidade da conversão de Paulo', aliases: ['Damasco', 'Damascus'], queries: ['Davi', 'Solomon', 'Profetas', 'Apóstolos', 'Apostles', 'Paulo', 'Paul', 'Palestine'], region: 'syria' },
  { name: 'Samaria', lat: 32.2764, lng: 35.1950, info: 'Capital do Reino do Norte (Israel)', aliases: ['Samaria'], queries: ['Profetas', 'Assyrian', 'Palestine', 'Ministério', 'Apóstolos'], region: 'samaria' },
  { name: 'Sodoma', lat: 31.1167, lng: 35.4000, info: 'Região tradicional das cidades da planície (sul do Mar Morto)', aliases: ['Sodoma', 'Gomorra', 'Sodom'], queries: ['Patriarcas', 'Patriarchs', 'Canaan', 'Moses'], region: 'deadsea' },

  // Patriarcas, Êxodo e Deserto
  { name: 'Ur', lat: 30.9628, lng: 46.1031, info: 'Ur dos Caldeus, cidade natal de Abraão na Mesopotâmia', aliases: ['Ur'], caseSensitive: true, queries: ['Patriarcas', 'Patriarchs', 'Empires', 'Babylonian', 'Ancient World'], region: 'mesopotamia' },
  { name: 'Harã', lat: 36.8667, lng: 39.0333, info: 'Cidade na Alta Mesopotâmia onde viveu a família de Abraão', aliases: ['Harã', 'Haran'], queries: ['Patriarcas', 'Patriarchs', 'Canaan', 'Empires'], region: 'mesopotamia' },
  { name: 'Canaã', lat: 31.9500, lng: 35.2000, info: 'Terra prometida entre o Jordão e o Mediterrâneo', aliases: ['Canaã', 'Canaan'], queries: ['Canaã', 'Canaan', 'Patriarcas', 'Patriarchs', 'Êxodo', 'Sojourn'], region: 'canaan' },
  { name: 'Egito', lat: 30.0444, lng: 31.2357, info: 'Terra do Nilo (José, Êxodo e refúgio da sagrada família)', aliases: ['Egito', 'Egypt'], queries: ['Êxodo', 'Exodus', 'Journeyings', 'Sojourn', 'Patriarcas', 'Empires', 'Moses'], region: 'egypt' },
  { name: 'Gósen', lat: 30.7865, lng: 31.8300, info: 'Região oriental do Delta do Nilo habitada pelos hebreus', aliases: ['Gósen', 'Gósem', 'Goshen'], queries: ['Êxodo', 'Exodus', 'Journeyings', 'Sojourn', 'Moses'], region: 'egypt' },
  { name: 'Mênfis', lat: 29.8447, lng: 31.2508, info: 'Antiga capital do Baixo Egito (Nofe)', aliases: ['Mênfis', 'Nofe', 'Memphis'], queries: ['Êxodo', 'Exodus', 'Sojourn', 'Empires', 'Assyrian', 'Babylonian'], region: 'egypt' },
  { name: 'Sinai', lat: 28.5392, lng: 33.9750, info: 'Península e monte da entrega da Lei a Moisés', aliases: ['Sinai', 'Horebe', 'Horeb'], queries: ['Êxodo', 'Exodus', 'Journeyings', 'Sojourn', 'Moses'], region: 'sinai' },
  { name: 'Cades-Barneia', lat: 30.6486, lng: 34.4214, info: 'Oásis no deserto de Parã, base durante o Êxodo', aliases: ['Cades-Barneia', 'Cades', 'Kadesh'], queries: ['Êxodo', 'Exodus', 'Journeyings', 'Sojourn', 'Moses'], region: 'sinai' },
  { name: 'Midiã', lat: 28.5000, lng: 35.0100, info: 'Território a leste do Golfo de Ácaba', aliases: ['Midiã', 'Midian'], queries: ['Êxodo', 'Exodus', 'Journeyings', 'Sojourn', 'Moses'], region: 'sinai' },
  { name: 'Edom', lat: 30.3285, lng: 35.4444, info: 'Região montanhosa de Seir ao sul do Mar Morto', aliases: ['Edom', 'Seir', 'Bozra'], queries: ['Êxodo', 'Exodus', 'Journeyings', 'Davi', 'Solomon', 'Palestine'], region: 'transjordan' },
  { name: 'Moabe', lat: 31.1833, lng: 35.7000, info: 'Planalto a leste do Mar Morto', aliases: ['Moabe', 'Moab'], queries: ['Êxodo', 'Exodus', 'Journeyings', 'Tribos', 'Davi', 'Palestine'], region: 'transjordan' },
  { name: 'Amom', lat: 31.9539, lng: 35.9106, info: 'Reino dos amonitas (Rabá / atual Amã)', aliases: ['Amom', 'Rabá', 'Ammon'], queries: ['Tribos', 'Davi', 'Solomon', 'Palestine'], region: 'transjordan' },
  { name: 'Gileade', lat: 32.3333, lng: 35.7500, info: 'Região montanhosa a leste do rio Jordão', aliases: ['Gileade', 'Gilead'], queries: ['Tribos', 'Tribes', 'Judges', 'Davi', 'Palestine'], region: 'transjordan' },
  { name: 'Basã', lat: 32.8500, lng: 36.1000, info: 'Planalto fértil a nordeste do Mar da Galileia', aliases: ['Basã', 'Bashan'], queries: ['Tribos', 'Tribes', 'Palestine', 'Solomon'], region: 'transjordan' },

  // Impérios e Regiões do Antigo Oriente
  { name: 'Babilônia', lat: 32.5422, lng: 44.4211, info: 'Capital do Império Babilônico junto ao Eufrates (Iraque)', aliases: ['Babilônia', 'Babel', 'Caldeia', 'Sinar', 'Babylon'], queries: ['Babilônico', 'Babylonian', 'Assírio', 'Empires', 'Ancient World', 'Roman'], region: 'babylon' },
  { name: 'Nínive', lat: 36.3594, lng: 43.1528, info: 'Capital do Império Assírio junto ao rio Tigre', aliases: ['Nínive', 'Nineveh'], queries: ['Assírio', 'Assyrian', 'Babylonian', 'Empires', 'Profetas'], region: 'assyria' },
  { name: 'Assíria', lat: 35.4567, lng: 43.2606, info: 'Região central do Império Assírio no norte da Mesopotâmia', aliases: ['Assíria', 'Assyria'], queries: ['Assírio', 'Assyrian', 'Empires', 'Profetas'], region: 'assyria' },
  { name: 'Pérsia', lat: 32.1892, lng: 48.2578, info: 'Império Medo-Persa e capital de inverno Susã (Ester/Neemias)', aliases: ['Pérsia', 'Susã', 'Média', 'Elão', 'Persia'], queries: ['Persian', 'Medo-Persian', 'Babylonian', 'Empires'], region: 'persia' },
  { name: 'Carquemis', lat: 36.8294, lng: 38.0156, info: 'Fortaleza estratégica no Alto Eufrates', aliases: ['Carquemis', 'Carchemish'], queries: ['Assírio', 'Assyrian', 'Babylonian', 'Empires'], region: 'mesopotamia' },
  { name: 'Ararate', lat: 39.7024, lng: 44.2991, info: 'Montes de Ararate no leste da Anatólia', aliases: ['Ararate', 'Ararat'], queries: ['Noah', 'Ancient World', 'Patriarcas', 'Empires'], region: 'ancient' },
  { name: 'Mesopotâmia', lat: 35.5000, lng: 41.0000, info: 'Terra entre os rios Tigre e Eufrates (Arã-Naaraim)', aliases: ['Mesopotâmia', 'Padã-Arã', 'Mesopotamia'], queries: ['Patriarcas', 'Patriarchs', 'Empires', 'Babylonian'], region: 'mesopotamia' },
  { name: 'Síria', lat: 34.8021, lng: 38.9968, info: 'Região de Arã ao norte de Israel', aliases: ['Síria', 'Arã', 'Syria'], queries: ['Profetas', 'Davi', 'Solomon', 'Palestine', 'Paulo', 'Paul'], region: 'syria' },
  { name: 'Fenícia', lat: 33.8547, lng: 35.5018, info: 'Faixa costeira marítima de Tiro e Sidom', aliases: ['Fenícia', 'Phoenicia'], queries: ['Phoenicia', 'Palestine', 'Apóstolos', 'Paulo'], region: 'phoenicia' },
  { name: 'Arábia', lat: 24.5000, lng: 43.0000, info: 'Península Arábica ao sul e leste de Israel', aliases: ['Arábia', 'Sabá', 'Arabia'], queries: ['Ancient World', 'Empires', 'Solomon', 'Paulo'], region: 'arabia' },
  { name: 'Etiópia', lat: 17.5000, lng: 33.5000, info: 'Reino de Cuxe / Núbia ao sul do Egito', aliases: ['Etiópia', 'Cuxe', 'Ethiopia'], queries: ['Ancient World', 'Noah', 'Empires', 'Roman'], region: 'africa' },
  { name: 'Líbia', lat: 32.8250, lng: 21.8578, info: 'Região de Cirene no norte da África', aliases: ['Líbia', 'Cirene', 'Libya'], queries: ['Roman', 'Romano', 'Mediterranean', 'Ancient World'], region: 'africa' },
  { name: 'Társis', lat: 36.5297, lng: -6.2927, info: 'Porto ocidental distante do comércio mediterrâneo', aliases: ['Társis', 'Tarshish'], queries: ['Ancient World', 'Noah', 'Empires', 'Mediterranean'], region: 'mediterranean' },

  // Regiões da Palestina no NT
  { name: 'Galileia', lat: 32.8000, lng: 35.4000, info: 'Província do norte da Palestina no tempo de Jesus', aliases: ['Galileia', 'Galiléia', 'Galilee'], queries: ['Galilean', 'Ministério', 'Life of Christ', 'Palestine', 'Herod'], region: 'galilee' },
  { name: 'Judeia', lat: 31.6500, lng: 35.1500, info: 'Província do sul da Palestina, centrada em Jerusalém', aliases: ['Judeia', 'Judéia', 'Judea'], queries: ['Judean', 'Ministério', 'Life of Christ', 'Palestine', 'Herod'], region: 'judea' },
  { name: 'Pereia', lat: 32.0000, lng: 35.7000, info: 'Região a leste do rio Jordão sob Herodes Antipas', aliases: ['Pereia', 'Peréia', 'Perea'], queries: ['Perean', 'Ministério', 'Life of Christ', 'Palestine', 'Herod'], region: 'transjordan' },
  { name: 'Decápolis', lat: 32.5500, lng: 35.8500, info: 'Liga de dez cidades helenísticas a leste do Jordão', aliases: ['Decápolis', 'Decapolis'], queries: ['Ministério', 'Life of Christ', 'Herod', 'Palestine'], region: 'galilee' },
  { name: 'Idumeia', lat: 31.3500, lng: 34.9500, info: 'Território ao sul da Judeia', aliases: ['Idumeia', 'Iduméia', 'Idumea'], queries: ['Herod', 'Palestine', 'Ministério'], region: 'negev' },

  // Viagens de Paulo, Atos e Apocalipse
  { name: 'Antioquia', lat: 36.2021, lng: 36.1604, info: 'Antioquia da Síria — base das viagens missionárias de Paulo', aliases: ['Antioquia', 'Antioch'], queries: ['Paulo', 'Paul', 'Apóstolos', 'Apostles', 'Apostolic', 'Mediterranean'], region: 'paul' },
  { name: 'Tarso', lat: 36.9165, lng: 34.8952, info: 'Capital da Cilícia e cidade natal do apóstolo Paulo', aliases: ['Tarso', 'Tarsus'], queries: ['Paulo', 'Paul', 'Apóstolos', 'Apostles', 'Apostolic'], region: 'paul' },
  { name: 'Chipre', lat: 35.1264, lng: 33.4299, info: 'Ilha mediterrânea visitada na 1ª viagem de Paulo e Barnabé', aliases: ['Chipre', 'Salamina', 'Pafos', 'Cyprus'], queries: ['First Missionary', 'Paulo', 'Paul', 'Apóstolos', 'Mediterranean'], region: 'paul' },
  { name: 'Perge', lat: 36.9608, lng: 30.8533, info: 'Cidade da Panfília na 1ª viagem missionária', aliases: ['Perge', 'Panfília', 'Atália', 'Perga'], queries: ['First Missionary', 'Paulo', 'Paul'], region: 'paul' },
  { name: 'Icônio', lat: 37.8716, lng: 32.4846, info: 'Cidade da Ásia Menor evangelizada por Paulo e Barnabé', aliases: ['Icônio', 'Iconium'], queries: ['First Missionary', 'Second Missionary', 'Paulo', 'Paul'], region: 'paul' },
  { name: 'Listra', lat: 37.5750, lng: 32.2389, info: 'Cidade da Licaônia (terra de Timóteo)', aliases: ['Listra', 'Derbe', 'Licaônia', 'Lystra'], queries: ['First Missionary', 'Second Missionary', 'Paulo', 'Paul'], region: 'paul' },
  { name: 'Galácia', lat: 39.5000, lng: 32.5000, info: 'Região central da Ásia Menor (Epístola aos Gálatas)', aliases: ['Galácia', 'Frígia', 'Galatia'], queries: ['Second Missionary', 'Third Missionary', 'Paulo', 'Paul', 'Roman'], region: 'paul' },
  { name: 'Trôade', lat: 39.7506, lng: 26.1567, info: 'Porto no mar Egeu onde Paulo teve a visão da Macedônia', aliases: ['Trôade', 'Mísia', 'Troas'], queries: ['Second Missionary', 'Third Missionary', 'Paulo', 'Paul'], region: 'paul' },
  { name: 'Macedônia', lat: 40.9000, lng: 23.5000, info: 'Província romana do norte da Grécia', aliases: ['Macedônia', 'Neápolis', 'Macedonia'], queries: ['Second Missionary', 'Third Missionary', 'Paulo', 'Paul', 'Alexander'], region: 'greece' },
  { name: 'Filipos', lat: 41.0131, lng: 24.2869, info: 'Primeira cidade da Europa evangelizada por Paulo', aliases: ['Filipos', 'Philippi'], queries: ['Second Missionary', 'Third Missionary', 'Paulo', 'Paul'], region: 'greece' },
  { name: 'Tessalônica', lat: 40.6401, lng: 22.9444, info: 'Capital da Macedônia (Cartas aos Tessalonicenses)', aliases: ['Tessalônica', 'Bereia', 'Beréia', 'Thessalonica'], queries: ['Second Missionary', 'Paulo', 'Paul'], region: 'greece' },
  { name: 'Atenas', lat: 37.9715, lng: 23.7257, info: 'Centro filosófico grego (discurso de Paulo no Areópago)', aliases: ['Atenas', 'Grécia', 'Acaia', 'Athens'], queries: ['Second Missionary', 'Greece', 'Paulo', 'Paul', 'Roman'], region: 'greece' },
  { name: 'Corinto', lat: 37.9056, lng: 22.8803, info: 'Grande porto da Acaia (Cartas aos Coríntios)', aliases: ['Corinto', 'Cencreia', 'Corinth'], queries: ['Second Missionary', 'Third Missionary', 'Paulo', 'Paul', 'Greece'], region: 'greece' },
  { name: 'Éfeso', lat: 37.9411, lng: 27.3419, info: 'Capital da província da Ásia e 1ª das Sete Igrejas', aliases: ['Éfeso', 'Ephesus'], queries: ['Seven Churches', 'Third Missionary', 'Paulo', 'Paul', 'Greece'], region: 'asia' },
  { name: 'Esmirna', lat: 38.4237, lng: 27.1428, info: '2ª das Sete Igrejas da Ásia (Apocalipse)', aliases: ['Esmirna', 'Smyrna'], queries: ['Seven Churches', 'Greece', 'Paulo', 'Paul', 'Roman'], region: 'asia' },
  { name: 'Pérgamo', lat: 39.1325, lng: 27.1842, info: '3ª das Sete Igrejas da Ásia (Apocalipse)', aliases: ['Pérgamo', 'Pergamum'], queries: ['Seven Churches', 'Greece', 'Paulo', 'Paul'], region: 'asia' },
  { name: 'Tiatira', lat: 38.9183, lng: 27.8419, info: '4ª das Sete Igrejas da Ásia (Apocalipse)', aliases: ['Tiatira', 'Thyatira'], queries: ['Seven Churches', 'Greece', 'Paulo', 'Paul'], region: 'asia' },
  { name: 'Sardes', lat: 38.4883, lng: 28.0403, info: '5ª das Sete Igrejas da Ásia (Apocalipse)', aliases: ['Sardes', 'Sardis'], queries: ['Seven Churches', 'Greece', 'Paulo', 'Paul'], region: 'asia' },
  { name: 'Filadélfia', lat: 38.3508, lng: 28.5172, info: '6ª das Sete Igrejas da Ásia (Apocalipse)', aliases: ['Filadélfia', 'Philadelphia'], queries: ['Seven Churches', 'Greece', 'Paulo', 'Paul'], region: 'asia' },
  { name: 'Laodiceia', lat: 37.8358, lng: 29.1086, info: '7ª das Sete Igrejas da Ásia (vale do Lico)', aliases: ['Laodiceia', 'Laodicéia', 'Laodicea'], queries: ['Seven Churches', 'Greece', 'Paulo', 'Paul'], region: 'asia' },
  { name: 'Patmos', lat: 37.3106, lng: 26.5472, info: 'Ilha no mar Egeu onde João recebeu o Apocalipse', aliases: ['Patmos'], queries: ['Seven Churches', 'Greece', 'Roman', 'Romano'], region: 'asia' },
  { name: 'Colossos', lat: 37.7867, lng: 29.2617, info: 'Cidade na Frígia (Epístola aos Colossenses)', aliases: ['Colossos', 'Hierápolis', 'Colossae'], queries: ['Third Missionary', 'Seven Churches', 'Paulo', 'Paul'], region: 'asia' },
  { name: 'Mileto', lat: 37.5308, lng: 27.2783, info: 'Porto na Jônia onde Paulo despediu-se dos anciãos de Éfeso', aliases: ['Mileto', 'Miletus'], queries: ['Third Missionary', 'Paulo', 'Paul', 'Seven Churches'], region: 'asia' },
  { name: 'Ásia', lat: 38.5000, lng: 28.0000, info: 'Província romana da Ásia Menor (oeste da atual Turquia)', aliases: ['Ásia'], caseSensitive: true, queries: ['Seven Churches', 'Paulo', 'Paul', 'Roman', 'Mediterranean'], region: 'asia' },
  { name: 'Capadócia', lat: 38.6431, lng: 34.8289, info: 'Província do interior da Ásia Menor', aliases: ['Capadócia', 'Bitínia', 'Cilícia', 'Lícia', 'Cappadocia'], queries: ['Paulo', 'Paul', 'Roman', 'Romano', 'Mediterranean'], region: 'asia' },
  { name: 'Creta', lat: 35.2401, lng: 24.8093, info: 'Ilha mediterrânea (viagem de Paulo e ministério de Tito)', aliases: ['Creta', 'Crete'], queries: ['Voyage to Rome', 'Last Journeys', 'Paulo', 'Paul', 'Mediterranean'], region: 'mediterranean' },
  { name: 'Malta', lat: 35.9375, lng: 14.3754, info: 'Ilha do naufrágio de Paulo a caminho de Roma (Melita)', aliases: ['Malta', 'Melita'], queries: ['Voyage to Rome', 'Paulo', 'Paul', 'Roman', 'Romano'], region: 'rome' },
  { name: 'Siracusa', lat: 37.0755, lng: 15.2866, info: 'Porto da Sicília na rota final de Paulo para Roma', aliases: ['Siracusa', 'Régio', 'Putéoli', 'Syracuse'], queries: ['Voyage to Rome', 'Paulo', 'Paul', 'Roman', 'Romano'], region: 'rome' },
  { name: 'Roma', lat: 41.8902, lng: 12.4922, info: 'Capital do Império Romano (Epístola aos Romanos)', aliases: ['Roma', 'Itália', 'Espanha', 'Rome'], queries: ['Voyage to Rome', 'Romano', 'Roman', 'Paulo', 'Paul'], region: 'rome' },
  { name: 'Alexandria', lat: 31.2001, lng: 29.9187, info: 'Grande metrópole cultural no Egito (Septuaginta e Apolo)', aliases: ['Alexandria'], queries: ['Roman', 'Romano', 'Alexander', 'Mediterranean'], region: 'egypt' },

  // Montes, Rios e Mares
  { name: 'Rio Jordão', lat: 32.1500, lng: 35.5600, info: 'Principal rio de Israel, ligando o Mar da Galileia ao Mar Morto', aliases: ['Jordão', 'Jordan'], queries: ['Palestine', 'Physical', 'Tribos', 'Tribes', 'Ministério'], region: 'palestine' },
  { name: 'Rio Eufrates', lat: 34.4000, lng: 41.0000, info: 'Grande rio da Mesopotâmia', aliases: ['Eufrates', 'Euphrates'], queries: ['Patriarcas', 'Patriarchs', 'Babylonian', 'Assyrian', 'Empires'], region: 'mesopotamia' },
  { name: 'Rio Tigre', lat: 35.5000, lng: 43.3000, info: 'Rio oriental da Mesopotâmia (Hidequel)', aliases: ['Tigre', 'Hidequel'], caseSensitive: true, queries: ['Assyrian', 'Babylonian', 'Empires', 'Patriarcas'], region: 'mesopotamia' },
  { name: 'Rio Nilo', lat: 29.5000, lng: 31.2500, info: 'Principal rio do Egito', aliases: ['Nilo', 'Nile'], queries: ['Êxodo', 'Exodus', 'Journeyings', 'Sojourn', 'Empires'], region: 'egypt' },
  { name: 'Mar Vermelho', lat: 27.9000, lng: 34.2000, info: 'Golfo de Suez / Mar dos Juncos na rota do Êxodo', aliases: ['Mar Vermelho', 'mar Vermelho', 'Red Sea'], queries: ['Êxodo', 'Exodus', 'Journeyings', 'Sojourn', 'Moses'], region: 'sinai' },
  { name: 'Mar Morto', lat: 31.5000, lng: 35.5000, info: 'Mar Salgado no ponto mais baixo da superfície terrestre', aliases: ['Mar Morto', 'mar Morto', 'mar Salgado', 'Mar Salgado', 'Dead Sea'], queries: ['Physical', 'Palestine', 'Tribos', 'Canaan'], region: 'deadsea' },
  { name: 'Mar da Galileia', lat: 32.8231, lng: 35.5831, info: 'Lago de Genesaré / Quinerete na Galileia', aliases: ['Mar da Galileia', 'mar da Galileia', 'mar da Galiléia', 'Genesaré', 'Quinerete', 'Sea of Galilee'], queries: ['Galilean', 'Ministério', 'Life of Christ', 'Physical', 'Palestine'], region: 'galilee' },
  { name: 'Monte das Oliveiras', lat: 31.7780, lng: 35.2450, info: 'Monte imediatamente a leste da Cidade Velha de Jerusalém', aliases: ['Monte das Oliveiras', 'monte das Oliveiras', 'Mount of Olives'], queries: ['Jerusalém', 'Jerusalem', 'Passion'], region: 'jerusalem' },
  { name: 'Monte Carmelo', lat: 32.7333, lng: 35.0439, info: 'Cadeia costeira no norte de Israel (desafio de Elias)', aliases: ['Carmelo', 'Mount Carmel'], queries: ['Profetas', 'Physical', 'Palestine', 'Tribos'], region: 'north' },
  { name: 'Monte Hermom', lat: 33.4162, lng: 35.8570, info: 'Pico mais alto da região, no extremo norte de Israel', aliases: ['Hermom', 'Mount Hermon'], queries: ['Physical', 'Palestine', 'Tribos', 'Davi'], region: 'north' },
  { name: 'Monte Tabor', lat: 32.6872, lng: 35.3908, info: 'Monte isolado no vale de Jezreel (Baixa Galileia)', aliases: ['Tabor', 'Mount Tabor'], queries: ['Physical', 'Judges', 'Palestine', 'Tribos'], region: 'north' },
  { name: 'Monte Nebo', lat: 31.7683, lng: 35.7253, info: 'Monte em Moabe de onde Moisés avistou a Terra Prometida', aliases: ['Nebo', 'Pisga', 'Mount Nebo'], queries: ['Êxodo', 'Exodus', 'Journeyings', 'Sojourn', 'Moses'], region: 'transjordan' },
  { name: 'Monte Sião', lat: 31.7717, lng: 35.2292, info: 'Colina histórica de Jerusalém', aliases: ['Sião', 'Moriá', 'Mount Zion'], queries: ['Jerusalém', 'Jerusalem', 'Davi', 'David'], region: 'jerusalem' },
  { name: 'Líbano', lat: 34.0000, lng: 35.8500, info: 'Cordilheira famosa pelos cedros (ao norte de Israel)', aliases: ['Líbano', 'Lebanon'], queries: ['Physical', 'Palestine', 'Solomon', 'Davi', 'Phoenicia'], region: 'phoenicia' }
];

const REGION_META = {
  jerusalem: { label: 'Jerusalém', queries: ['Jerusalém', 'Jerusalem', 'Palestine'] },
  judea: { label: 'Judeia', queries: ['Judean', 'Palestine', 'Jerusalem', 'Tribes'] },
  galilee: { label: 'Galileia', queries: ['Galilean', 'Ministério', 'Life of Christ', 'Palestine'] },
  samaria: { label: 'Samaria', queries: ['Samaria', 'Palestine', 'Tribes', 'Canaan'] },
  central: { label: 'Região Central', queries: ['Palestine', 'Tribes', 'Canaan', 'Judges'] },
  north: { label: 'Norte de Israel', queries: ['Palestine', 'Tribes', 'Galilee', 'Canaan'] },
  negev: { label: 'Neguebe', queries: ['Palestine', 'Canaan', 'Exodus', 'Journeyings'] },
  philistia: { label: 'Filístia', queries: ['Palestine', 'Judges', 'Tribes'] },
  coast: { label: 'Costa Mediterrânea', queries: ['Palestine', 'Apostles', 'Paul'] },
  phoenicia: { label: 'Fenícia', queries: ['Phoenicia', 'Palestine', 'Solomon'] },
  transjordan: { label: 'Transjordânia', queries: ['Palestine', 'Tribes', 'Exodus', 'Journeyings'] },
  deadsea: { label: 'Mar Morto', queries: ['Palestine', 'Canaan', 'Exodus'] },
  egypt: { label: 'Egito', queries: ['Êxodo', 'Exodus', 'Journeyings', 'Sojourn', 'Moses', 'Egypt'] },
  sinai: { label: 'Sinai e Deserto', queries: ['Êxodo', 'Exodus', 'Journeyings', 'Sojourn', 'Moses', 'Sinai'] },
  syria: { label: 'Síria', queries: ['Syria', 'Damascus', 'Palestine', 'Paul'] },
  mesopotamia: { label: 'Mesopotâmia', queries: ['Patriarchs', 'Babylonian', 'Assyrian', 'Empires'] },
  babylon: { label: 'Babilônia', queries: ['Babylonian', 'Babylon', 'Empires'] },
  assyria: { label: 'Assíria', queries: ['Assyrian', 'Assyria', 'Empires'] },
  persia: { label: 'Pérsia', queries: ['Persian', 'Medo-Persian', 'Empires'] },
  arabia: { label: 'Arábia', queries: ['Arabia', 'Ancient World', 'Empires'] },
  africa: { label: 'Norte da África', queries: ['Roman', 'Ancient World', 'Mediterranean'] },
  asia: { label: 'Ásia Menor', queries: ['Paul', 'Paulo', 'Seven Churches', 'Roman'] },
  greece: { label: 'Grécia e Macedônia', queries: ['Paul', 'Paulo', 'Greece', 'Roman'] },
  paul: { label: 'Rotas Missionárias', queries: ['Paul', 'Paulo', 'Missionary', 'Roman'] },
  rome: { label: 'Itália e Roma', queries: ['Rome', 'Roman', 'Voyage to Rome', 'Paul'] },
  mediterranean: { label: 'Mediterrâneo', queries: ['Mediterranean', 'Paul', 'Roman'] },
  ancient: { label: 'Antigo Oriente', queries: ['Ancient World', 'Noah', 'Empires'] },
  canaan: { label: 'Canaã', queries: ['Canaan', 'Canaã', 'Palestine', 'Tribes'] },
  palestine: { label: 'Terra Bíblica', queries: ['Palestine', 'Canaan', 'Tribes'] }
};

// Bounds aproximados de fallback para mapas sem tabela `map` (ex.: atlas.bok.mybible)
const FALLBACK_OVERLAY_BOUNDS = [
  { match: ['jerusalem', 'jerusal'], bounds: { south: 31.755, west: 35.205, north: 31.800, east: 35.260 } },
  { match: ['roman', 'romano', 'imperio romano'], bounds: { south: 24.0, west: -10.0, north: 56.0, east: 49.0 } },
  { match: ['paulo', 'paul', 'apostolos', 'apostles', 'apostolic', 'mediterranean', 'greece', 'seven churches'], bounds: { south: 30.0, west: 11.0, north: 43.5, east: 38.5 } },
  { match: ['alexander', 'persian', 'medo-persian', 'babylonian', 'assyrian', 'babilon', 'assir', 'empires', 'ancient world', 'noah', 'patriarca', 'patriarch'], bounds: { south: 23.0, west: 25.0, north: 43.5, east: 58.0 } },
  { match: ['exodo', 'exodus', 'sojourn', 'journeyings', 'wanderings', 'moses', 'sinai', 'egypt'], bounds: { south: 27.2, west: 29.5, north: 33.6, east: 37.2 } },
  { match: ['galilean', 'galileia'], bounds: { south: 32.35, west: 34.85, north: 33.35, east: 35.95 } },
  { match: ['judean', 'passion', 'perean'], bounds: { south: 31.15, west: 34.55, north: 32.30, east: 35.95 } },
  { match: ['palestine', 'canaan', 'canaa', 'tribos', 'tribes', 'judges', 'saul', 'davi', 'david', 'salom', 'solomon', 'profetas', 'herod', 'ministerio', 'life of christ', 'physical'], bounds: { south: 29.4, west: 33.8, north: 33.8, east: 37.0 } }
];

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function stripHtmlToPlainText(html) {
  return String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isInternalRecordId(str) {
  const clean = String(str || '').trim();
  if (!clean) return true;
  if (/^rec[a-z0-9]{11,}$/i.test(clean)) return true;
  if (/^[a-z0-9]{15,}$/i.test(clean) && /\d/.test(clean) && /[a-z]/i.test(clean)) return true;
  return false;
}

function capitalizeFirst(str) {
  const s = String(str || '').trim();
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function cleanXmlAndTrailingNum(raw) {
  return String(raw || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/([A-Za-zÀ-ÿ])\s+\d+$/, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function translateSpatialTarget(rawTarget) {
  const clean = cleanXmlAndTrailingNum(rawTarget);
  if (!clean) return '';
  const low = clean.toLowerCase();
  if (SPATIAL_PLACE_PT_MAP[low]) return SPATIAL_PLACE_PT_MAP[low];

  const mountM = /^(?:mount|mt\.?)\s+(.+)$/i.exec(clean);
  if (mountM && mountM[1]) {
    return `Monte ${translateSpatialTarget(mountM[1])}`;
  }
  const valleyM = /^valley\s+of\s+(?:the\s+)?(.+)$/i.exec(clean);
  if (valleyM && valleyM[1]) {
    return `Vale de ${translateSpatialTarget(valleyM[1])}`;
  }
  const riverM = /^river\s+(?:of\s+)?(.+)$/i.exec(clean);
  if (riverM && riverM[1]) {
    return `Rio ${translateSpatialTarget(riverM[1])}`;
  }
  const seaM = /^sea\s+of\s+(?:the\s+)?(.+)$/i.exec(clean);
  if (seaM && seaM[1]) {
    return `Mar de ${translateSpatialTarget(seaM[1])}`;
  }

  return clean;
}

function sanitizeRuntimePlaceName(rawPt, rawEn = '') {
  const pt = cleanXmlAndTrailingNum(rawPt);
  const en = cleanXmlAndTrailingNum(rawEn);
  const enLow = en.toLowerCase();

  if (enLow && SPATIAL_PLACE_PT_MAP[enLow]) {
    return SPATIAL_PLACE_PT_MAP[enLow];
  }
  if (!pt) return translateSpatialTarget(en);

  const ptLow = pt.toLowerCase();
  if (SPATIAL_PLACE_PT_MAP[ptLow]) {
    return SPATIAL_PLACE_PT_MAP[ptLow];
  }

  // Corrige eventuais nomes deformados que ainda estejam em arquivos pré-gerados
  return pt
    .replace(/^Quingdom\s+de\s+/i, 'Reino de ')
    .replace(/\(\s*Territori\s*\)/gi, '(Território)')
    .replace(/^Benjamin\s*\(/i, 'Benjamim (')
    .replace(/^Broad\s+Wal$/i, 'Muro Largo')
    .replace(/^Fis\s+Gate$/i, 'Porta do Peixe')
    .replace(/^Efraim\s+Gate$/i, 'Porta de Efraim')
    .replace(/^Vale\s+de\s+Save$/i, 'Vale de Savé');
}

function joinModifierWithPlace(mod, placeLabel) {
  const cleanPlace = String(placeLabel || '').trim();
  const normPlace = normalizeAscii(cleanPlace);
  const isFem = FEMININE_GEO_PLACES.has(normPlace);
  const isMasc = MASCULINE_GEO_PLACES.has(normPlace);
  const prepDe = isFem ? 'da' : (isMasc ? 'do' : 'de');

  if (mod === '<') {
    return cleanPlace ? `Dentro ${prepDe} ${cleanPlace}` : 'Dentro de';
  }
  if (mod === 'along') {
    return cleanPlace ? `Ao longo ${prepDe} ${cleanPlace}` : 'Ao longo de';
  }
  if (mod === 'near') {
    if (!cleanPlace) return 'Próximo a';
    if (isFem) return `Próximo à ${cleanPlace}`;
    if (isMasc) return `Próximo ao ${cleanPlace}`;
    return `Próximo a ${cleanPlace}`;
  }
  if (mod === 'on') {
    if (!cleanPlace) return 'Sobre';
    if (isFem) return `Sobre a ${cleanPlace}`;
    if (isMasc) return `Sobre o ${cleanPlace}`;
    return `Sobre ${cleanPlace}`;
  }
  if (mod === '>') {
    return cleanPlace ? `Região ao redor ${prepDe} ${cleanPlace}` : 'Região ao redor de';
  }
  return cleanPlace;
}

function dedupeStrings(items) {
  const out = [];
  const seen = new Set();
  for (const item of items) {
    const clean = String(item || '').trim();
    if (!clean || isInternalRecordId(clean)) continue;
    const key = normalizeAscii(clean);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function getInitialLetter(name) {
  const norm = normalizeAscii(name).trim();
  if (!norm) return '';
  const ch = norm.charAt(0).toUpperCase();
  return ch >= 'A' && ch <= 'Z' ? ch : '';
}

export function getFeatureTypeMeta(code) {
  const clean = String(code || '').trim().toLowerCase();
  return FEATURE_TYPE_BY_CODE.get(clean) || FEATURE_TYPE_BY_CODE.get('other');
}

export function getPrecisionLabel(precision) {
  const clean = String(precision || '').trim().toLowerCase();
  return PRECISION_LABELS[clean] || '';
}

export function getConfidenceMeta(confidence, trend = 0) {
  if (confidence === null || confidence === undefined || !Number.isFinite(Number(confidence))) {
    return null;
  }
  const score = Math.max(0, Math.min(1000, Math.round(Number(confidence))));
  const percent = Math.round(score / 10);

  let tier = 'low';
  let label = 'Incerta';
  if (score >= 850) {
    tier = 'very-high';
    label = 'Confiança muito alta';
  } else if (score >= 650) {
    tier = 'high';
    label = 'Confiança alta';
  } else if (score >= 400) {
    tier = 'medium';
    label = 'Provável';
  } else if (score >= 180) {
    tier = 'debated';
    label = 'Possível / debatida';
  }

  const tr = Math.trunc(Number(trend) || 0);
  const trendLabel = tr > 0
    ? 'Apoio crescente'
    : (tr < 0 ? 'Apoio em declínio' : '');

  return {
    score,
    percent,
    tier,
    label,
    trend: tr,
    trendLabel
  };
}

export function getModifierLabel(modifier, modernName = '') {
  const mod = String(modifier || '').trim().toLowerCase();
  const rawSite = cleanXmlAndTrailingNum(modernName);

  if (!rawSite || /^(?:unknown\s+location|unidentifiable|unknown)$/i.test(rawSite)) {
    return '';
  }

  // Já veio traduzido como frase espacial completa em português (ex.: "a até 200 km de Ur")
  if (/^(?:a\s+até|dentro\s+d[aeo]|próximo\s+[aàao]|ao\s+longo\s+d[aeo]|sobre\s+|entre\s+|ao\s+norte\s+|ao\s+sul\s+|a\s+leste\s+|a\s+oeste\s+|a\s+nordeste\s+|a\s+noroeste\s+|a\s+sudeste\s+|a\s+sudoeste\s+|região\s+ao\s+redor)/i.test(rawSite)) {
    return capitalizeFirst(rawSite);
  }

  // Frases espaciais em inglês vindas do OpenBible (ex.: "within 200 km of Ur 2", "in Babylonia")
  const withinM = /^within\s+([\d.,]+)\s*(km|miles?|m)\s+of\s+(?:the\s+)?(.+)$/i.exec(rawSite);
  if (withinM) {
    const unit = /^mile/i.test(withinM[2]) ? 'milhas' : withinM[2].toLowerCase();
    return `A até ${withinM[1]} ${unit} de ${translateSpatialTarget(withinM[3])}`;
  }

  const betweenM = /^between\s+(.+?)\s+and\s+(.+)$/i.exec(rawSite);
  if (betweenM) {
    return `Entre ${translateSpatialTarget(betweenM[1])} e ${translateSpatialTarget(betweenM[2])}`;
  }

  const dirM = /^(north|south|east|west|northeast|northwest|southeast|southwest)\s+of\s+(?:the\s+)?(.+)$/i.exec(rawSite);
  if (dirM) {
    const dirMap = {
      north: 'Ao norte de',
      south: 'Ao sul de',
      east: 'A leste de',
      west: 'A oeste de',
      northeast: 'A nordeste de',
      northwest: 'A noroeste de',
      southeast: 'A sudeste de',
      southwest: 'A sudoeste de'
    };
    const ptDir = dirMap[dirM[1].toLowerCase()] || 'Próximo a';
    return `${ptDir} ${translateSpatialTarget(dirM[2])}`;
  }

  const inM = /^(?:in|inside)\s+(?:the\s+)?(.+)$/i.exec(rawSite);
  if (inM) {
    return joinModifierWithPlace(mod || '<', translateSpatialTarget(inM[1]));
  }

  const nearM = /^(?:near|close\s+to)\s+(?:the\s+)?(.+)$/i.exec(rawSite);
  if (nearM) {
    return joinModifierWithPlace(mod || 'near', translateSpatialTarget(nearM[1]));
  }

  const alongM = /^along\s+(?:the\s+)?(.+)$/i.exec(rawSite);
  if (alongM) {
    return joinModifierWithPlace(mod || 'along', translateSpatialTarget(alongM[1]));
  }

  const onM = /^on\s+(?:the\s+)?(.+)$/i.exec(rawSite);
  if (onM) {
    return joinModifierWithPlace(mod || 'on', translateSpatialTarget(onM[1]));
  }

  const emM = /^em\s+(.+)$/i.exec(rawSite);
  if (emM) {
    return mod
      ? joinModifierWithPlace(mod, translateSpatialTarget(emM[1]))
      : `Em ${translateSpatialTarget(emM[1])}`;
  }

  const translatedSite = translateSpatialTarget(rawSite);
  return mod ? joinModifierWithPlace(mod, translatedSite) : translatedSite;
}

function inferFeatureTypeFromCurated(entry) {
  const n = normalizeAscii(entry && entry.name);
  const info = normalizeAscii(entry && entry.info);
  if (/^rio\b/.test(n)) return 'river';
  if (/^mar\b/.test(n)) return 'sea';
  if (/^monte\b/.test(n) || /\b(?:cordilheira|montes de|pico|colina|monte)\b/.test(info)) return 'mountain';
  if (/\bilha\b/.test(info)) return 'island';
  if (/\b(?:tanque|oasis|fonte|poco)\b/.test(info)) return 'water';
  if (/\b(?:jardim|planicie)\b/.test(info)) return 'plain';
  if (/\bvale\b/.test(info) && !/\bcidade\b/.test(info)) return 'valley';
  if (/\bdeserto\b/.test(info) && !/\boasis\b/.test(info)) return 'desert';
  if (/\bcrucificacao\b/.test(info)) return 'structure';
  if (/\b(?:provincia|regiao|territorio|imperio|reino|planalto|peninsula|terra|faixa costeira|liga de dez)\b/.test(info)) {
    return 'region';
  }
  return 'city';
}

const ENRICHED_CURATED_CATALOG = PLACE_CATALOG.map((entry) => {
  const ftCode = entry.featureType || inferFeatureTypeFromCurated(entry);
  const ftMeta = getFeatureTypeMeta(ftCode);
  return {
    ...entry,
    nameEn: entry.aliases && entry.aliases.length ? entry.aliases[entry.aliases.length - 1] : entry.name,
    featureType: ftMeta.code,
    featureTypeLabel: ftMeta.label,
    featureIcon: ftMeta.icon,
    datasetIndex: -1,
    partOfIdx: -1,
    nearIndices: [],
    extLinks: null,
    precision: '',
    confidence: null,
    trend: 0,
    modernName: '',
    modifier: '',
    radiusMeters: 0,
    sourceCount: 0,
    candidates: [],
    photoCount: 0
  };
});

const COMPILED_PLACES = ENRICHED_CURATED_CATALOG.map((entry) => {
  const sortedAliases = entry.aliases.slice().sort((a, b) => b.length - a.length);
  const patternBody = sortedAliases.map(escapeRegExp).join('|');
  const flags = entry.caseSensitive ? 'u' : 'iu';
  return {
    ...entry,
    regex: new RegExp(`(?<![\\p{L}\\p{N}])(?:${patternBody})(?![\\p{L}\\p{N}])`, flags)
  };
});

// Índice rápido dos 121 locais curados para enriquecer a base completa sem misturar homônimos distantes
const CURATED_BY_NORM_KEY = new Map();
for (let i = 0; i < ENRICHED_CURATED_CATALOG.length; i++) {
  const curated = ENRICHED_CURATED_CATALOG[i];
  const keys = [curated.name, ...(curated.aliases || [])];
  for (const k of keys) {
    const norm = normalizeAscii(k).trim();
    if (!norm) continue;
    let bucket = CURATED_BY_NORM_KEY.get(norm);
    if (!bucket) {
      bucket = [];
      CURATED_BY_NORM_KEY.set(norm, bucket);
    }
    if (!bucket.some((x) => x.idx === i)) {
      bucket.push({ idx: i, entry: curated });
    }
  }
}

function findMatchingCuratedMatch(namePt, nameEn, lat, lng) {
  const candidates = [];
  const kPt = normalizeAscii(namePt).trim();
  const kEn = normalizeAscii(nameEn).trim();
  if (kPt && CURATED_BY_NORM_KEY.has(kPt)) candidates.push(...CURATED_BY_NORM_KEY.get(kPt));
  if (kEn && CURATED_BY_NORM_KEY.has(kEn)) candidates.push(...CURATED_BY_NORM_KEY.get(kEn));

  let best = null;
  let bestDist = Infinity;
  for (const item of candidates) {
    const c = item.entry;
    const d = Math.hypot(Number(lat) - Number(c.lat), Number(lng) - Number(c.lng));
    // Limite de ~1.35° evita confundir homônimos (ex.: Sucote no Egito vs Sucote na Transjordânia)
    if (d <= 1.35 && d < bestDist) {
      bestDist = d;
      best = item;
    }
  }
  return best ? { ...best, dist: bestDist } : null;
}

let datasetLoadPromise = null;
let datasetLoaded = false;
let datasetLoadError = '';
let datasetPlaces = [];
let datasetChapters = {};
let datasetPlacesByBook = new Map();
let verseRefsByDatasetIdx = null;
let childrenByDatasetIdx = new Map();
let mergedAllPlaces = ENRICHED_CURATED_CATALOG.slice();
let placesByNormKey = new Map();
// Enriquecimento do ponto 6 (GeografiaBiblica v1.2): meta do cruzamento
// com o OpenBible Geocoding Data; null em módulo antigo sem o campo.
let datasetEnrichmentMeta = null;

function rebuildPlaceNameIndex() {
  const map = new Map();
  const addKey = (raw, place) => {
    const norm = normalizeAscii(raw).trim();
    if (!norm) return;
    let arr = map.get(norm);
    if (!arr) {
      arr = [];
      map.set(norm, arr);
    }
    if (!arr.includes(place)) arr.push(place);
  };

  for (const p of mergedAllPlaces) {
    addKey(p.name, p);
    if (p.nameEn) addKey(p.nameEn, p);
    if (p.modernName) addKey(p.modernName, p);
    for (const al of p.aliases || []) {
      addKey(al, p);
    }
  }
  placesByNormKey = map;
}

function rebuildBookPlacesIndex() {
  const byBook = new Map();

  for (const [chapKey, versesObj] of Object.entries(datasetChapters || {})) {
    if (!versesObj || typeof versesObj !== 'object') continue;
    const parts = chapKey.split(':');
    const bookNum = Number(parts[0]);
    const chapNum = Number(parts[1]);
    if (!Number.isInteger(bookNum) || bookNum < 1 || bookNum > 66) continue;

    let bookBucket = byBook.get(bookNum);
    if (!bookBucket) {
      bookBucket = new Map();
      byBook.set(bookNum, bookBucket);
    }

    for (const idxList of Object.values(versesObj)) {
      if (!Array.isArray(idxList)) continue;
      for (const rawIdx of idxList) {
        const place = datasetPlaces[Number(rawIdx)];
        if (!place) continue;
        const sig = `${normalizeAscii(place.name)}|${place.lat.toFixed(2)}|${place.lng.toFixed(2)}`;
        let rec = bookBucket.get(sig);
        if (!rec) {
          rec = { place, mentionCount: 0, chapters: new Set() };
          bookBucket.set(sig, rec);
        }
        rec.mentionCount += 1;
        if (Number.isInteger(chapNum) && chapNum > 0) rec.chapters.add(chapNum);
      }
    }
  }

  const finalized = new Map();
  for (const [bookNum, bucket] of byBook.entries()) {
    const list = Array.from(bucket.values())
      .map((rec) => ({
        place: rec.place,
        mentionCount: rec.mentionCount,
        chapters: Array.from(rec.chapters).sort((a, b) => a - b)
      }))
      .sort((a, b) => (b.mentionCount - a.mentionCount) || a.place.name.localeCompare(b.place.name, 'pt'));
    finalized.set(bookNum, list);
  }

  datasetPlacesByBook = finalized;
}

rebuildPlaceNameIndex();

function hydrateCandidates(rawCands) {
  if (!Array.isArray(rawCands) || !rawCands.length) return [];
  return rawCands
    .filter((c) => Array.isArray(c) && c.length >= 3 && Number.isFinite(Number(c[1])) && Number.isFinite(Number(c[2])))
    .map((c) => {
      const cleanName = cleanXmlAndTrailingNum(c[0]) || 'Hipótese alternativa';
      return {
        name: cleanName,
        lat: Number(c[1]),
        lng: Number(c[2]),
        confidence: Number.isFinite(Number(c[3])) ? Math.max(0, Math.min(1000, Math.round(Number(c[3])))) : 0,
        modifier: typeof c[4] === 'string' ? c[4].trim().toLowerCase() : '',
        radiusMeters: Number.isFinite(Number(c[5])) && Number(c[5]) > 0 ? Math.round(Number(c[5])) : 0
      };
    });
}

function hydrateDatasetPayload(payload) {
  if (!payload || !Array.isArray(payload.places) || !payload.places.length) {
    return;
  }

  const hydrated = [];
  const combined = ENRICHED_CURATED_CATALOG.slice();
  const existingKeys = new Set(
    ENRICHED_CURATED_CATALOG.map((p) => `${normalizeAscii(p.name)}|${Math.round(p.lat * 2)}|${Math.round(p.lng * 2)}`)
  );
  const childMap = new Map();

  // Pré-passe: cada lugar curado fica com UMA entrada da base — a de nome
  // exato vence a que só casa por alias (ex.: "Jebus" é alias de Jerusalém e
  // vem antes na base, mas quem representa Jerusalém é a entrada "Jerusalém",
  // com suas 955 refs; Jebus segue como lugar próprio). Sem nome exato, vale
  // a alias mais próxima das coordenadas curadas.
  const curatedWinnerByIdx = new Map();
  for (let i = 0; i < payload.places.length; i++) {
    const tuple = payload.places[i];
    if (!Array.isArray(tuple) || tuple.length < 4) continue;
    const rawEn = cleanXmlAndTrailingNum(tuple[1] || '');
    const rawPt = sanitizeRuntimePlaceName(tuple[0] || '', rawEn);
    const lat = Number(tuple[2]);
    const lng = Number(tuple[3]);
    if ((!rawPt && !rawEn) || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const match = findMatchingCuratedMatch(rawPt, rawEn, lat, lng);
    if (!match) continue;
    const curatedNorm = normalizeAscii(match.entry.name).trim();
    const exact = normalizeAscii(rawPt).trim() === curatedNorm
      || normalizeAscii(rawEn).trim() === curatedNorm;
    // Entre homônimos exatos, vence o registro com confiança da base
    // completa antes da distância: "Jerusalem's" (sem confiança nem
    // versículos) fica a metros de Jerusalém e roubava a representação
    // da entrada "Jerusalém" (confiança 1000, 955 refs) só por estar
    // um pouco mais perto das coordenadas curadas.
    const confidence = (tuple[12] !== null && tuple[12] !== undefined
      && Number.isFinite(Number(tuple[12]))) ? Number(tuple[12]) : -1;
    const prev = curatedWinnerByIdx.get(match.idx);
    if (!prev
      || (exact && !prev.exact)
      || (exact === prev.exact && confidence > prev.confidence)
      || (exact === prev.exact && confidence === prev.confidence
        && match.dist < prev.dist)) {
      curatedWinnerByIdx.set(match.idx, {
        datasetIdx: i, exact, dist: match.dist, confidence
      });
    }
  }

  for (let i = 0; i < payload.places.length; i++) {
    const tuple = payload.places[i];
    if (!Array.isArray(tuple) || tuple.length < 4) {
      hydrated.push(null);
      continue;
    }

    const rawEn = cleanXmlAndTrailingNum(tuple[1] || '');
    const rawPt = sanitizeRuntimePlaceName(tuple[0] || '', rawEn);
    const lat = Number(tuple[2]);
    const lng = Number(tuple[3]);
    const infoPt = String(tuple[4] || 'Localidade bíblica').trim();
    const region = String(tuple[5] || 'palestine').trim();

    // Campos v2 (6..11)
    const rawFeatureType = typeof tuple[6] === 'string' ? tuple[6].trim().toLowerCase() : '';
    const rawAliases = Array.isArray(tuple[7])
      ? tuple[7].filter((a) => !isInternalRecordId(a))
      : [];
    const partOfIdx = Number.isInteger(tuple[8]) ? tuple[8] : -1;
    const nearIndices = Array.isArray(tuple[9])
      ? tuple[9].map((n) => Math.trunc(Number(n))).filter((n) => Number.isFinite(n) && n >= 0)
      : [];
    const extLinks = (tuple[10] && typeof tuple[10] === 'object') ? { ...tuple[10] } : null;
    const precision = typeof tuple[11] === 'string' ? tuple[11].trim().toLowerCase() : '';

    // Campos v3 (12..19)
    const rawConf = tuple[12];
    const confidence = (rawConf !== null && rawConf !== undefined && Number.isFinite(Number(rawConf)))
      ? Math.max(0, Math.min(1000, Math.round(Number(rawConf))))
      : null;
    const trend = Number.isFinite(Number(tuple[13])) ? Math.trunc(Number(tuple[13])) : 0;
    const modernName = cleanXmlAndTrailingNum(tuple[14] || '');
    const modifier = typeof tuple[15] === 'string' ? tuple[15].trim().toLowerCase() : '';
    const radiusMeters = Number.isFinite(Number(tuple[16])) && Number(tuple[16]) > 0
      ? Math.round(Number(tuple[16]))
      : 0;
    const sourceCount = Number.isFinite(Number(tuple[17])) && Number(tuple[17]) > 0
      ? Math.trunc(Number(tuple[17]))
      : 0;
    const candidates = hydrateCandidates(tuple[18]);
    const photoCount = Number.isFinite(Number(tuple[19])) && Number(tuple[19]) > 0
      ? Math.trunc(Number(tuple[19]))
      : 0;
    // Campo v1.2 (20): enriquecimento do OpenBible Geocoding Data —
    // identificações alternativas com confiança, tipo detalhado e fontes
    // (índices no catálogo `fontesCatalogo` do payload, resolvidos aqui).
    // Módulo antigo sem o campo: null, ficha segue como antes.
    const rawEnrichment = (tuple[20] && typeof tuple[20] === 'object') ? tuple[20] : null;
    const enrichment = rawEnrichment
      ? {
        ...rawEnrichment,
        fontesDetalhadas: (Array.isArray(rawEnrichment.fontes) ? rawEnrichment.fontes : [])
          .map((entry) => {
            const fonteIdx = Array.isArray(entry) ? Math.trunc(Number(entry[0])) : -1;
            const catalogo = Array.isArray(payload.fontesCatalogo)
              ? payload.fontesCatalogo[fonteIdx] : null;
            if (!catalogo) return null;
            return {
              nome: String(catalogo.nome || ''),
              ano: catalogo.ano || '',
              tipo: String(catalogo.tipo || ''),
              nota: Array.isArray(entry) ? String(entry[1] || '') : ''
            };
          })
          .filter(Boolean)
      }
      : null;

    if ((!rawPt && !rawEn) || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      hydrated.push(null);
      continue;
    }

    const curatedMatch = findMatchingCuratedMatch(rawPt, rawEn, lat, lng);
    const curatedWinner = curatedMatch ? curatedWinnerByIdx.get(curatedMatch.idx) : null;
    const curated = (curatedMatch && curatedWinner && curatedWinner.datasetIdx === i)
      ? curatedMatch.entry
      : null;
    const regionInfo = REGION_META[region] || REGION_META.palestine;

    const ftCode = rawFeatureType && FEATURE_TYPE_BY_CODE.has(rawFeatureType)
      ? rawFeatureType
      : (curated ? curated.featureType : 'other');
    const ftMeta = getFeatureTypeMeta(ftCode);

    const v3Fields = {
      confidence,
      trend,
      modernName,
      modifier,
      radiusMeters,
      sourceCount,
      candidates,
      photoCount,
      enrichment
    };

    let placeObj;
    if (curated) {
      placeObj = {
        name: curated.name,
        nameEn: rawEn || curated.nameEn || curated.name,
        lat: curated.lat,
        lng: curated.lng,
        info: curated.info,
        aliases: dedupeStrings([...(curated.aliases || []), rawPt, rawEn, ...rawAliases]),
        queries: dedupeStrings([...(curated.queries || []), rawPt, rawEn, ...regionInfo.queries]),
        region: curated.region || region,
        featureType: ftMeta.code,
        featureTypeLabel: ftMeta.label,
        featureIcon: ftMeta.icon,
        datasetIndex: i,
        partOfIdx,
        nearIndices,
        extLinks,
        precision,
        ...v3Fields
      };
    } else {
      const displayName = rawPt || rawEn;
      const fullInfo = regionInfo && regionInfo.label
        ? `${infoPt} (${regionInfo.label})`
        : infoPt;
      placeObj = {
        name: displayName,
        nameEn: rawEn || displayName,
        lat,
        lng,
        info: fullInfo,
        aliases: dedupeStrings([displayName, rawEn, ...rawAliases]),
        queries: dedupeStrings([displayName, rawEn, ...regionInfo.queries]),
        region,
        featureType: ftMeta.code,
        featureTypeLabel: ftMeta.label,
        featureIcon: ftMeta.icon,
        datasetIndex: i,
        partOfIdx,
        nearIndices,
        extLinks,
        precision,
        ...v3Fields
      };
    }

    hydrated.push(placeObj);

    if (partOfIdx >= 0 && partOfIdx !== i) {
      let children = childMap.get(partOfIdx);
      if (!children) {
        children = [];
        childMap.set(partOfIdx, children);
      }
      children.push(i);
    }

    if (curated && curatedMatch) {
      combined[curatedMatch.idx] = placeObj;
    } else {
      const dedupeKey = `${normalizeAscii(placeObj.name)}|${Math.round(placeObj.lat * 2)}|${Math.round(placeObj.lng * 2)}`;
      if (!existingKeys.has(dedupeKey)) {
        existingKeys.add(dedupeKey);
        combined.push(placeObj);
      }
    }
  }

  datasetPlaces = hydrated;
  datasetEnrichmentMeta = (payload.enriquecimento && typeof payload.enriquecimento === 'object')
    ? payload.enriquecimento : null;
  datasetChapters = (payload.chapters && typeof payload.chapters === 'object') ? payload.chapters : {};
  verseRefsByDatasetIdx = null;
  childrenByDatasetIdx = childMap;
  mergedAllPlaces = combined;
  rebuildPlaceNameIndex();
  rebuildBookPlacesIndex();
  datasetLoaded = true;
}

/**
 * Carrega a base completa de localidades bíblicas (OpenBible.info + Theographic) uma única vez em memória.
 */
export function ensureBiblePlacesLoaded() {
  if (datasetLoaded) return Promise.resolve(true);
  if (datasetLoadPromise) return datasetLoadPromise;
  // Módulo ausente/ilegível nunca derruba a tela: resolve false, guarda o
  // motivo em pt-BR para o recurso afetado avisar e limpa a promessa para
  // tentar de novo depois que o módulo for instalado.
  datasetLoadPromise = loadEbAppJson('geografia', 'lugares')
    .then((payload) => {
      hydrateDatasetPayload(payload);
      datasetLoadError = '';
      return datasetLoaded;
    })
    .catch((err) => {
      datasetLoadError = (err && err.message) ? err.message : ebappMissingMessage('geografia');
      return false;
    })
    .finally(() => {
      if (!datasetLoaded) datasetLoadPromise = null;
    });

  return datasetLoadPromise;
}

export function isBiblePlacesDatasetLoaded() {
  return datasetLoaded;
}

export function getBiblePlacesLoadError() {
  return datasetLoaded ? '' : datasetLoadError;
}

export function getBiblePlacesStats() {
  let withConfidence = 0;
  let withCandidates = 0;
  let withModernName = 0;
  let withEnrichment = 0;
  for (const p of datasetPlaces) {
    if (!p) continue;
    if (p.confidence !== null && p.confidence !== undefined) withConfidence++;
    if (Array.isArray(p.candidates) && p.candidates.length) withCandidates++;
    if (p.modernName) withModernName++;
    if (p.enrichment) withEnrichment++;
  }
  return {
    loaded: datasetLoaded,
    totalPlaces: mergedAllPlaces.length,
    datasetPlaces: datasetPlaces.filter(Boolean).length,
    chapterCount: Object.keys(datasetChapters).length,
    withConfidence,
    withCandidates,
    withModernName,
    withEnrichment
  };
}

/**
 * Meta do enriquecimento v1.2 (fonte, licença, nota da escala de
 * confiança e quantos lugares cruzaram); null em módulo antigo. A ficha
 * usa para declarar o lugar sem cruzamento seguro sem inventar vínculo.
 */
export function getPlaceEnrichmentMeta() {
  return datasetEnrichmentMeta;
}

export function getPlaceFeatureTypes() {
  const counts = new Map();
  for (const p of mergedAllPlaces) {
    const code = p && p.featureType ? p.featureType : 'other';
    counts.set(code, (counts.get(code) || 0) + 1);
  }
  return PLACE_FEATURE_TYPES
    .map((ft) => ({
      ...ft,
      count: counts.get(ft.code) || 0
    }))
    .filter((ft) => ft.count > 0);
}

export function getPlaceInitialLetters({ featureType = 'all' } = {}) {
  const cleanType = String(featureType || 'all').trim().toLowerCase();
  const counts = new Map();
  for (const p of mergedAllPlaces) {
    if (!p) continue;
    if (cleanType && cleanType !== 'all' && p.featureType !== cleanType) continue;
    const ltr = getInitialLetter(p.name);
    if (!ltr) continue;
    counts.set(ltr, (counts.get(ltr) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'))
    .map(([letter, count]) => ({ letter, count }));
}

export function getPlaceByDatasetIndex(idx) {
  const n = Math.trunc(Number(idx));
  if (!Number.isFinite(n) || n < 0 || n >= datasetPlaces.length) return null;
  return datasetPlaces[n] || null;
}

export function getPlaceExternalLinks(place) {
  if (!place || !place.extLinks || typeof place.extLinks !== 'object') return [];
  const ext = place.extLinks;
  const links = [];

  if (ext.ob) {
    links.push({
      id: 'openbible',
      label: 'OpenBible.info',
      url: `https://www.openbible.info/geo/ancient/${ext.ob}`
    });
  }
  if (ext.pl) {
    links.push({
      id: 'pleiades',
      label: 'Pleiades',
      url: `https://pleiades.stoa.org/places/${ext.pl}`
    });
  }
  if (ext.wd) {
    links.push({
      id: 'wikidata',
      label: 'Wikidata',
      url: `https://www.wikidata.org/wiki/${ext.wd}`
    });
  }
  if (ext.dare) {
    links.push({
      id: 'dare',
      label: 'Atlas DARE',
      url: `https://imperium.ahlfeldt.se/places/${ext.dare}`
    });
  }
  if (ext.gn) {
    links.push({
      id: 'geonames',
      label: 'GeoNames',
      url: `https://www.geonames.org/${ext.gn}`
    });
  }

  return links;
}

export function resolveEnrichedPlace(placeOrName) {
  if (!placeOrName) return null;
  if (typeof placeOrName === 'string') {
    return findPlaceByName(placeOrName);
  }
  if (typeof placeOrName !== 'object') return null;

  if (Number.isInteger(placeOrName.datasetIndex) && placeOrName.datasetIndex >= 0) {
    const byIdx = getPlaceByDatasetIndex(placeOrName.datasetIndex);
    if (byIdx) return byIdx;
  }

  const lat = Number(placeOrName.lat);
  const lng = Number(placeOrName.lng ?? placeOrName.lon);
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lng);

  const nameKeys = dedupeStrings([
    placeOrName.name,
    placeOrName.originalName,
    placeOrName.nameEn,
    placeOrName.enName,
    placeOrName.modernName
  ]);

  let best = null;
  let bestDist = Infinity;

  for (const rawName of nameKeys) {
    const norm = normalizeAscii(rawName).trim();
    const hits = placesByNormKey.get(norm);
    if (!hits || !hits.length) continue;

    if (!hasCoords) {
      return hits[0];
    }

    for (const h of hits) {
      const d = Math.hypot(Number(h.lat) - lat, Number(h.lng) - lng);
      if (d <= 1.5 && d < bestDist) {
        bestDist = d;
        best = h;
      }
    }
  }

  if (best) return best;

  const byName = (placeOrName.name ? findPlaceByName(placeOrName.name) : null) ||
    (placeOrName.originalName ? findPlaceByName(placeOrName.originalName) : null);
  if (byName) return byName;

  const ftMeta = getFeatureTypeMeta(placeOrName.featureType || 'other');
  return {
    name: String(placeOrName.name || placeOrName.originalName || 'Local').trim(),
    nameEn: String(placeOrName.nameEn || placeOrName.originalName || placeOrName.name || '').trim(),
    lat: hasCoords ? lat : null,
    lng: hasCoords ? lng : null,
    info: String(placeOrName.info || ftMeta.label).trim(),
    aliases: Array.isArray(placeOrName.aliases) ? placeOrName.aliases.slice() : [],
    queries: Array.isArray(placeOrName.queries) ? placeOrName.queries.slice() : [],
    region: placeOrName.region || 'palestine',
    featureType: ftMeta.code,
    featureTypeLabel: ftMeta.label,
    featureIcon: ftMeta.icon,
    datasetIndex: -1,
    partOfIdx: -1,
    nearIndices: [],
    extLinks: placeOrName.extLinks || null,
    precision: placeOrName.precision || '',
    confidence: placeOrName.confidence ?? null,
    trend: placeOrName.trend || 0,
    modernName: placeOrName.modernName || '',
    modifier: placeOrName.modifier || '',
    radiusMeters: placeOrName.radiusMeters || 0,
    sourceCount: placeOrName.sourceCount || 0,
    candidates: Array.isArray(placeOrName.candidates) ? placeOrName.candidates.slice() : [],
    photoCount: placeOrName.photoCount || 0,
    enrichment: placeOrName.enrichment || null
  };
}

export function getPlaceHierarchy(placeOrName) {
  const place = resolveEnrichedPlace(placeOrName);
  if (!place) {
    return { ancestors: [], parent: null, children: [], nearby: [] };
  }

  const ancestors = [];
  const visitedIdx = new Set();
  const visitedNames = new Set([normalizeAscii(place.name)]);
  if (place.datasetIndex >= 0) visitedIdx.add(place.datasetIndex);

  let cur = place;
  for (let depth = 0; depth < 6; depth++) {
    let nextParent = null;
    if (cur.partOfIdx >= 0 && !visitedIdx.has(cur.partOfIdx)) {
      nextParent = getPlaceByDatasetIndex(cur.partOfIdx);
    }
    if (!nextParent) {
      const fbName = CURATED_PART_OF_NAME_FALLBACK[normalizeAscii(cur.name)];
      if (fbName && !visitedNames.has(normalizeAscii(fbName))) {
        nextParent = findPlaceByName(fbName);
      }
    }
    if (!nextParent) break;

    const nextNorm = normalizeAscii(nextParent.name);
    if (visitedNames.has(nextNorm)) break;
    if (nextParent.datasetIndex >= 0) {
      if (visitedIdx.has(nextParent.datasetIndex)) break;
      visitedIdx.add(nextParent.datasetIndex);
    }
    visitedNames.add(nextNorm);
    ancestors.push(nextParent);
    cur = nextParent;
  }

  const children = [];
  if (place.datasetIndex >= 0 && childrenByDatasetIdx.has(place.datasetIndex)) {
    const seenChild = new Set();
    for (const cIdx of childrenByDatasetIdx.get(place.datasetIndex)) {
      const child = getPlaceByDatasetIndex(cIdx);
      if (!child) continue;
      const key = normalizeAscii(child.name);
      if (seenChild.has(key)) continue;
      seenChild.add(key);
      children.push(child);
    }
    children.sort((a, b) => a.name.localeCompare(b.name, 'pt'));
  }

  const nearby = [];
  if (Array.isArray(place.nearIndices) && place.nearIndices.length) {
    const seenNear = new Set([normalizeAscii(place.name)]);
    for (const nIdx of place.nearIndices) {
      const np = getPlaceByDatasetIndex(nIdx);
      if (!np) continue;
      const key = normalizeAscii(np.name);
      if (seenNear.has(key)) continue;
      seenNear.add(key);
      nearby.push(np);
    }
  }

  return {
    ancestors,
    parent: ancestors[0] || null,
    children,
    nearby
  };
}

export function searchKnownPlaces(query = '', { featureType = 'all', letter = '', limit = 80 } = {}) {
  const normQ = normalizeAscii(query).trim();
  const tokens = normQ ? normQ.split(/\s+/).filter(Boolean) : [];
  const cleanType = String(featureType || 'all').trim().toLowerCase();
  const cleanLetter = String(letter || '').trim().toUpperCase().slice(0, 1);
  const maxItems = Math.max(10, Math.min(Math.trunc(Number(limit) || 80), 300));

  const scored = [];
  for (const p of mergedAllPlaces) {
    if (!p) continue;
    if (cleanType && cleanType !== 'all' && p.featureType !== cleanType) continue;
    if (cleanLetter && getInitialLetter(p.name) !== cleanLetter) continue;

    let rank = 0;
    if (tokens.length) {
      const regMeta = REGION_META[p.region];
      const candNames = Array.isArray(p.candidates) ? p.candidates.map((c) => c.name) : [];
      const hay = normalizeAscii([
        p.name,
        p.nameEn || '',
        p.modernName || '',
        p.info || '',
        p.featureTypeLabel || '',
        regMeta ? regMeta.label : '',
        ...(p.aliases || []),
        ...candNames
      ].join(' '));

      let allMatch = true;
      for (const t of tokens) {
        if (!hay.includes(t)) {
          allMatch = false;
          break;
        }
      }
      if (!allMatch) continue;

      const normName = normalizeAscii(p.name);
      const normMod = normalizeAscii(p.modernName || '');
      if (normName === normQ || (normMod && normMod === normQ)) rank = 3;
      else if (normName.startsWith(normQ) || (normMod && normMod.startsWith(normQ))) rank = 2;
      else rank = 1;
    }

    scored.push({ p, rank });
  }

  if (tokens.length) {
    scored.sort((a, b) => (b.rank - a.rank) || a.p.name.localeCompare(b.p.name, 'pt'));
  } else if (cleanLetter) {
    scored.sort((a, b) => a.p.name.localeCompare(b.p.name, 'pt'));
  }

  return scored.slice(0, maxItems).map((item) => item.p);
}

/**
 * Retorna um Map<verseNumber, Place[]> com todas as localidades registradas
 * no dataset completo para o capítulo informado (independente da tradução bíblica).
 */
export function getDatasetLocationsForChapter(book, chapter) {
  const byVerse = new Map();
  if (!datasetLoaded || !datasetPlaces.length) return byVerse;

  const chapKey = `${Number(book) || 0}:${Number(chapter) || 0}`;
  const chapObj = datasetChapters[chapKey];
  if (!chapObj || typeof chapObj !== 'object') return byVerse;

  for (const [vKey, idxList] of Object.entries(chapObj)) {
    const vNum = Number(vKey);
    if (!Number.isFinite(vNum) || vNum <= 0 || !Array.isArray(idxList)) continue;

    const versePlaces = [];
    const seen = new Set();

    for (const idx of idxList) {
      const place = datasetPlaces[Number(idx)];
      if (!place) continue;
      const sig = `${normalizeAscii(place.name)}|${place.lat.toFixed(2)}|${place.lng.toFixed(2)}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      versePlaces.push(place);
      if (versePlaces.length >= 12) break;
    }

    if (versePlaces.length) {
      byVerse.set(vNum, versePlaces);
    }
  }

  return byVerse;
}

/**
 * Retorna a lista deduplicada de localidades mencionadas em um capítulo inteiro (com os versículos).
 */
export function getDatasetLocationsForChapterUnique(book, chapter) {
  const byVerse = getDatasetLocationsForChapter(book, chapter);
  const map = new Map();

  for (const [vNum, list] of byVerse.entries()) {
    for (const place of list) {
      const sig = `${normalizeAscii(place.name)}|${place.lat.toFixed(2)}|${place.lng.toFixed(2)}`;
      let rec = map.get(sig);
      if (!rec) {
        rec = { place, verses: [] };
        map.set(sig, rec);
      }
      rec.verses.push(vNum);
    }
  }

  return Array.from(map.values())
    .map((rec) => ({
      ...rec.place,
      verses: rec.verses.sort((a, b) => a - b)
    }))
    .sort((a, b) => (b.verses.length - a.verses.length) || a.name.localeCompare(b.name, 'pt'));
}

/**
 * Retorna todas as localidades mencionadas em um livro bíblico inteiro (1..66),
 * ordenadas por frequência de menção.
 */
export function getDatasetLocationsForBook(book, { limit = 160 } = {}) {
  const b = Math.trunc(Number(book));
  if (!datasetLoaded || !Number.isInteger(b) || b < 1 || b > 66) return [];
  const list = datasetPlacesByBook.get(b) || [];
  const maxItems = Math.max(10, Math.min(Math.trunc(Number(limit) || 160), 400));
  return list.slice(0, maxItems).map((rec) => ({
    ...rec.place,
    mentionCount: rec.mentionCount,
    chapters: rec.chapters
  }));
}

function buildVerseRefsIndex() {
  const byIdx = new Map();
  for (const [chapKey, versesObj] of Object.entries(datasetChapters || {})) {
    if (!versesObj || typeof versesObj !== 'object') continue;
    const parts = chapKey.split(':');
    const bookNum = Number(parts[0]);
    const chapNum = Number(parts[1]);
    if (!Number.isInteger(bookNum) || bookNum < 1 || bookNum > 66) continue;
    if (!Number.isInteger(chapNum) || chapNum < 1) continue;

    for (const [verseKey, idxList] of Object.entries(versesObj)) {
      const verseNum = Number(verseKey);
      if (!Number.isInteger(verseNum) || verseNum < 1 || !Array.isArray(idxList)) continue;
      for (const rawIdx of idxList) {
        const idx = Number(rawIdx);
        if (!Number.isInteger(idx) || idx < 0 || !datasetPlaces[idx]) continue;
        let refs = byIdx.get(idx);
        if (!refs) {
          refs = [];
          byIdx.set(idx, refs);
        }
        refs.push({ book: bookNum, chapter: chapNum, verse: verseNum });
      }
    }
  }

  for (const refs of byIdx.values()) {
    refs.sort((a, b) => (a.book - b.book) || (a.chapter - b.chapter) || (a.verse - b.verse));
    // Remove duplicatas do mesmo versículo (índice repetido na mesma lista)
    for (let i = refs.length - 1; i > 0; i--) {
      const cur = refs[i];
      const prev = refs[i - 1];
      if (cur.book === prev.book && cur.chapter === prev.chapter && cur.verse === prev.verse) {
        refs.splice(i, 1);
      }
    }
  }
  return byIdx;
}

/**
 * Retorna os versículos onde o lugar aparece na base OpenBible/Theographic,
 * agrupados por livro (1..66) e ordenados por capítulo/versículo:
 * { total, books: [{ book, refs: [{ chapter, verse }] }] }.
 * Aceita o objeto do lugar ou o datasetIndex. Sem base carregada ou sem
 * vínculo com a base, retorna { total: 0, books: [] }.
 */
export function getPlaceVerseRefs(placeOrIndex) {
  const empty = { total: 0, books: [] };
  if (!datasetLoaded || !datasetPlaces.length) return empty;

  let idx = -1;
  if (typeof placeOrIndex === 'number') {
    idx = Math.trunc(placeOrIndex);
  } else if (placeOrIndex && typeof placeOrIndex === 'object') {
    const resolved = resolveEnrichedPlace(placeOrIndex);
    idx = resolved && Number.isInteger(resolved.datasetIndex) ? resolved.datasetIndex : -1;
  }
  if (idx < 0 || idx >= datasetPlaces.length || !datasetPlaces[idx]) return empty;

  if (!verseRefsByDatasetIdx) {
    verseRefsByDatasetIdx = buildVerseRefsIndex();
  }
  const refs = verseRefsByDatasetIdx.get(idx) || [];
  if (!refs.length) return empty;

  const books = [];
  for (const ref of refs) {
    let group = books[books.length - 1];
    if (!group || group.book !== ref.book) {
      group = { book: ref.book, refs: [] };
      books.push(group);
    }
    group.refs.push({ chapter: ref.chapter, verse: ref.verse });
  }
  return { total: refs.length, books };
}

/**
 * Retorna a contagem de localidades identificadas para cada um dos 66 livros bíblicos.
 */
export function getBooksWithPlaceCounts() {
  const out = [];
  for (let b = 1; b <= 66; b++) {
    const list = datasetPlacesByBook.get(b);
    out.push({
      book: b,
      count: list ? list.length : 0
    });
  }
  return out;
}

export function getAllKnownPlaces() {
  return mergedAllPlaces.slice();
}

export function findPlaceByName(query) {
  const clean = normalizeAscii(query).trim();
  if (!clean) return null;
  const indexed = placesByNormKey.get(clean);
  if (indexed && indexed.length) {
    const exactPrimary = indexed.find((p) => normalizeAscii(p.name) === clean);
    return exactPrimary || indexed[0];
  }
  return null;
}

export function estimateBoundsForMapTitle(title) {
  const norm = normalizeAscii(title);
  if (!norm) return null;
  for (const entry of FALLBACK_OVERLAY_BOUNDS) {
    for (const kw of entry.match) {
      if (norm.includes(kw)) {
        return { ...entry.bounds, estimated: true };
      }
    }
  }
  return { south: 29.4, west: 33.8, north: 33.8, east: 37.0, estimated: true };
}

export function getPeriodQueriesForBook(book, chapter = 1) {
  const b = Number(book) || 1;
  const c = Number(chapter) || 1;

  if (b === 1) {
    return c <= 11
      ? ['Ancient World', 'Noah', 'Patriarcas', 'Patriarchs']
      : ['Patriarcas', 'Patriarchs', 'Canaan', 'Canaã', 'Moses'];
  }
  if (b >= 2 && b <= 5) {
    return ['Êxodo', 'Exodus', 'Journeyings', 'Sojourn', 'Moses', 'Canaã'];
  }
  if (b === 6) {
    return ['Tribos', 'Tribes', 'Canaã', 'Canaan', 'Palestine'];
  }
  if (b === 7 || b === 8) {
    return ['Judges', 'Tribos', 'Tribes', 'Palestine'];
  }
  if (b === 9) {
    return ['Saul', 'Davi', 'David', 'Tribos', 'Palestine'];
  }
  if (b === 10 || b === 11 || b === 13 || b === 14) {
    return ['Davi', 'Salomão', 'David', 'Solomon', 'Profetas', 'Palestine'];
  }
  if (b === 12 || (b >= 23 && b <= 39)) {
    return ['Profetas', 'Assírio', 'Babilônico', 'Assyrian', 'Babylonian', 'Persian', 'Palestine'];
  }
  if (b >= 15 && b <= 17) {
    return ['Persian', 'Medo-Persian', 'Babilônico', 'Babylonian'];
  }
  if (b >= 40 && b <= 43) {
    return ['Ministério', 'Life of Christ', 'Jerusalém', 'Jerusalem', 'Herod', 'Palestine'];
  }
  if (b === 44) {
    return c <= 12
      ? ['Apóstolos', 'Apostles', 'Apostolic', 'Palestine', 'Jerusalem']
      : ['Paulo', 'Paul', 'Missionary', 'Voyage to Rome', 'Roman'];
  }
  if (b >= 45 && b <= 65) {
    return ['Paulo', 'Paul', 'Romano', 'Roman', 'Mediterranean', 'Greece'];
  }
  if (b === 66) {
    return ['Seven Churches', 'Greece', 'Romano', 'Roman', 'Mediterranean'];
  }
  return ['Palestine', 'Canaã', 'Patriarcas'];
}

export function detectLocationsInVerse(verseTextOrHtml) {
  const plain = stripHtmlToPlainText(verseTextOrHtml);
  if (!plain || plain.length < 3) return [];

  const found = [];
  const seen = new Set();

  for (const place of COMPILED_PLACES) {
    if (place.regex.test(plain)) {
      if (!seen.has(place.name)) {
        seen.add(place.name);
        const enriched = resolveEnrichedPlace(place) || place;
        found.push(enriched);
      }
      if (found.length >= 6) break;
    }
  }

  return found;
}

// Pré-carrega a base completa em segundo plano assim que o app inicia no WebView
if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
  ensureBiblePlacesLoaded().catch(() => {});
}

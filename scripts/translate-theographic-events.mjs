// Leveza (18/12/2026): dado de recurso vira modulo de Aplicacoes (.ebapp)
// no tablet, nao embutido no APK. Este script so gera dados quando chamado
// de proposito para montar o modulo: EBAPP_MODULES=1 node scripts/translate-theographic-events.mjs
if (process.env.EBAPP_MODULES !== '1') {
  console.log('[leveza] Geracao embutida desativada; use EBAPP_MODULES=1 para gerar o modulo .ebapp.');
  process.exit(0);
}

import fs from 'node:fs';
import path from 'node:path';

const EVENTS_FILE = path.resolve(process.cwd(), 'www/data/theographic-events.json');
const OVERRIDES_FILE = path.resolve(process.cwd(), 'scripts/events-pt-overrides.json');

const CLIENTS5_BATCH_SIZE = 25;
const GTX_BATCH_SIZE = 12;
const REQUEST_TIMEOUT_MS = 10000;
const BATCH_DELAY_MS = 180;
const MAX_RUNTIME_MS = 75000;
const MAX_CONSECUTIVE_ERRORS = 2;

const BIBLICAL_NAMES_PT = {
  'adam': 'Adão', 'eve': 'Eva', 'cain': 'Caim', 'abel': 'Abel', 'seth': 'Sete',
  'enosh': 'Enos', 'enos': 'Enos', 'kenan': 'Cainã', 'cainan': 'Cainã',
  'mahalalel': 'Maalalel', 'mahlalel': 'Maalalel', 'mahalaleel': 'Maalalel',
  'jared': 'Jarede', 'enoch': 'Enoque', 'methuselah': 'Matusalém', 'lamech': 'Lameque',
  'noah': 'Noé', 'shem': 'Sem', 'ham': 'Cam', 'japheth': 'Jafé', 'nimrod': 'Ninrode',
  'arphaxad': 'Arfaxade', 'arpachshad': 'Arfaxade', 'salah': 'Salá', 'shelah': 'Salá',
  'eber': 'Éber', 'peleg': 'Pelegue', 'reu': 'Reú', 'serug': 'Serugue',
  'nahor': 'Naor', 'terah': 'Terá', 'abram': 'Abrão', 'abraham': 'Abraão',
  'sarai': 'Sarai', 'sarah': 'Sara', 'lot': 'Ló', 'hagar': 'Agar', 'ishmael': 'Ismael',
  'isaac': 'Isaque', 'rebekah': 'Rebeca', 'esau': 'Esaú', 'jacob': 'Jacó',
  'leah': 'Lia', 'rachel': 'Raquel', 'reuben': 'Rúben', 'simeon': 'Simeão',
  'levi': 'Levi', 'judah': 'Judá', 'dan': 'Dã', 'naphtali': 'Naftali', 'gad': 'Gade',
  'asher': 'Aser', 'issachar': 'Issacar', 'zebulun': 'Zebulom', 'joseph': 'José',
  'benjamin': 'Benjamim', 'dinah': 'Diná', 'ephraim': 'Efraim', 'manasseh': 'Manassés',
  'job': 'Jó', 'moses': 'Moisés', 'aaron': 'Arão', 'miriam': 'Miriã',
  'joshua': 'Josué', 'caleb': 'Calebe', 'othniel': 'Otniel', 'ehud': 'Eúde',
  'shamgar': 'Sangar', 'deborah': 'Débora', 'barak': 'Baraque', 'gideon': 'Gideão',
  'abimelech': 'Abimeleque', 'tola': 'Tola', 'jair': 'Jair', 'jephthah': 'Jefté',
  'ibzan': 'Ibsã', 'elon': 'Elom', 'abdon': 'Abdom', 'samson': 'Sansão',
  'ruth': 'Rute', 'boaz': 'Boaz', 'eli': 'Eli', 'hannah': 'Ana', 'samuel': 'Samuel',
  'saul': 'Saul', 'jonathan': 'Jônatas', 'ish-bosheth': 'Isbosete', 'david': 'Davi',
  'solomon': 'Salomão', 'rehoboam': 'Roboão', 'abijah': 'Abias', 'abijam': 'Abias',
  'asa': 'Asa', 'jehoshaphat': 'Josafá', 'jehoram': 'Jeorão', 'joram': 'Jorão',
  'ahaziah': 'Acazias', 'athaliah': 'Atalia', 'joash': 'Joás', 'jehoash': 'Jeoás',
  'amaziah': 'Amazias', 'uzziah': 'Uzias', 'azariah': 'Azarias', 'jotham': 'Jotão',
  'ahaz': 'Acaz', 'hezekiah': 'Ezequias', 'amon': 'Amom', 'josiah': 'Josias',
  'jehoahaz': 'Jeoacaz', 'jehoiakim': 'Jeoaquim', 'jehoiachin': 'Joaquim',
  'zedekiah': 'Zedequias', 'jeroboam': 'Jeroboão', 'nadab': 'Nadabe', 'baasha': 'Baasa',
  'elah': 'Elá', 'zimri': 'Zinri', 'omri': 'Onri', 'ahab': 'Acabe', 'jezebel': 'Jezabel',
  'jehu': 'Jeú', 'menahem': 'Menaém', 'pekahiah': 'Pecaías', 'pekah': 'Peca',
  'hoshea': 'Oseias', 'elijah': 'Elias', 'elisha': 'Eliseu', 'isaiah': 'Isaías',
  'jeremiah': 'Jeremias', 'ezekiel': 'Ezequiel', 'daniel': 'Daniel', 'hosea': 'Oseias',
  'joel': 'Joel', 'amos': 'Amós', 'obadiah': 'Obadias', 'jonah': 'Jonas',
  'micah': 'Miqueias', 'nahum': 'Naum', 'habakkuk': 'Habacuque', 'zephaniah': 'Sofonias',
  'haggai': 'Ageu', 'zechariah': 'Zacarias', 'malachi': 'Malaquias',
  'ezra': 'Esdras', 'nehemiah': 'Neemias', 'esther': 'Ester', 'mordecai': 'Mardoqueu',
  'zerubbabel': 'Zorobabel', 'nebuchadnezzar': 'Nabucodonosor', 'cyrus': 'Ciro',
  'darius': 'Dario', 'artaxerxes': 'Artaxerxes', 'xerxes': 'Assuero', 'ahasuerus': 'Assuero',
  'john the baptist': 'João Batista', 'john baptist': 'João Batista',
  'jesus': 'Jesus', 'mary': 'Maria', 'peter': 'Pedro', 'paul': 'Paulo',
  'john': 'João', 'james': 'Tiago', 'stephen': 'Estêvão', 'barnabas': 'Barnabé',
  'timothy': 'Timóteo', 'titus': 'Tito', 'luke': 'Lucas', 'mark': 'Marcos',
  'matthew': 'Mateus', 'philip': 'Filipe', 'andrew': 'André', 'thomas': 'Tomé',
  'judas': 'Judas', 'matthias': 'Matias', 'lazarus': 'Lázaro', 'herod': 'Herodes'
};

const EXACT_BIBLICAL_PT = {
  'creation': 'A Criação',
  'the creation': 'A Criação',
  'creation of all things': 'Criação de todas as coisas',
  'creation of adam and eve': 'Criação de Adão e Eva',
  'the fall': 'A Queda da Humanidade',
  'the fall of man': 'A Queda da Humanidade',
  'fall of man': 'A Queda da Humanidade',
  'cain kills abel': 'Caim mata Abel',
  'god curses cain': 'Deus amaldiçoa Caim',
  'the flood': 'O Dilúvio',
  'tower of babel': 'A Torre de Babel',
  'wilderness wanderings': 'Peregrinação no Deserto',
  'ten commandments given': 'Entrega dos Dez Mandamentos',
  'the ten commandments given': 'Entrega dos Dez Mandamentos',
  'tabernacle built': 'Construção do Tabernáculo',
  'crossing jordan into canaan': 'Travessia do Jordão para Canaã',
  'war with canaanites': 'Guerra contra os cananeus',
  'dividing the land': 'Divisão da Terra',
  'jesus growing up': 'Infância e crescimento de Jesus',
  'john baptist begins ministry': 'João Batista inicia seu ministério',
  'john the baptist begins ministry': 'João Batista inicia seu ministério',
  'john baptizes jesus': 'João batiza Jesus',
  'temptations of jesus': 'Tentações de Jesus',
  'jesus leaves judea for galilee': 'Jesus deixa a Judeia rumo à Galileia',
  'jesus visits galilee': 'Jesus visita a Galileia',
  'sermon on the mount': 'Sermão do Monte',
  'seaside parables and miracle': 'Parábolas à beira-mar e milagre',
  'capernaum miracles': 'Milagres em Cafarnaum',
  'gadarene demoniacs': 'Endemoninhados gadarenos',
  'heals leper': 'Cura do leproso',
  'heals centurion\'s servant': 'Cura do servo do centurião',
  'heals man with palsy': 'Cura do paralítico',
  'jesus calls matthew': 'Jesus chama Mateus',
  'fasting question': 'Questão sobre o jejum',
  'parable of wineskins': 'Parábola dos odres',
  'parable of the wineskins': 'Parábola dos odres',
  'apostles chosen': 'Escolha dos doze apóstolos',
  'jesus\' message on john baptist': 'Mensagem de Jesus sobre João Batista',
  'jesus\'s message on john baptist': 'Mensagem de Jesus sobre João Batista',
  'jesus message on john baptist': 'Mensagem de Jesus sobre João Batista',
  'woe to chorazin and bethsaida': 'Ais contra Corazim e Betsaida',
  'corn on sabbath': 'Espigas colhidas no sábado',
  'heals withered hand': 'Cura da mão ressequida',
  'heals multitudes': 'Cura das multidões',
  'heals woman with 18-year infirmity': 'Cura da mulher encurvada há 18 anos',
  'mustard seed and leaven teaching': 'Ensino do grão de mostarda e do fermento',
  'bread of life sermon': 'Sermão do Pão da Vida',
  'feast of tabernacles': 'Festa dos Tabernáculos',
  'woman caught in adultery': 'Mulher surpreendida em adultério',
  'light of the world/i am discourse': 'Luz do Mundo e discurso "Eu Sou"',
  'heals blind man': 'Cura do cego de nascença',
  'healing of blind man': 'Cura do cego de nascença',
  'good shepherd teaching': 'Ensino do Bom Pastor',
  'feast of dedication': 'Festa da Dedicação',
  'jesus teaches in perea': 'Jesus ensina na Pereia',
  'heals blind bartimaeus': 'Cura do cego Bartimeu',
  'holy week': 'Semana da Paixão',
  'holy spirit is promised': 'Promessa do Espírito Santo',
  'holy spirit comes': 'Vinda do Espírito Santo',
  'jesus ascends to heaven': 'Ascensão de Jesus ao céu',
  'matthias replaces judas': 'Matias substitui Judas',
  'peter preaches at pentecost': 'Pedro prega no Pentecostes',
  'church grows': 'A Igreja cresce',
  'lame man healed': 'Cura do homem coxo',
  'peter preaches at solomon\'s portico': 'Pedro prega no Pórtico de Salomão',
  'peter preaches in solomon\'s portico': 'Pedro prega no Pórtico de Salomão',
  'plot to kill paul': 'Conspiração para matar Paulo',
  'mission to macedonia and greece': 'Missão na Macedônia e Grécia',
  'paul appeals to caesar': 'Paulo apela para César',
  'agrippa and bernice meet festus': 'Agripa e Berenice encontram Festo',
  'paul goes before agrippa': 'Paulo comparece diante de Agripa',
  'voyage to rome begins': 'Início da viagem para Roma',
  'paul sent to felix': 'Paulo é enviado a Félix',
  'paul\'s voyage to rome': 'Viagem de Paulo a Roma',
  'paul is shipwrecked by storm': 'Paulo sofre naufrágio em tempestade',
  'paul stays in malta': 'Paulo permanece em Malta',
  'paul arrives in rome': 'Paulo chega a Roma',
  'paul\'s 1st roman imprisonment': '1ª Prisão de Paulo em Roma',
  'paul\'s 2nd roman imprisonment': '2ª Prisão de Paulo em Roma'
};

const COMMON_ENGLISH_TITLE_WORDS = new Set([
  'adultery', 'all', 'anointed', 'anointing', 'apostle', 'apostles', 'ark', 'army',
  'arrest', 'arrested', 'ascends', 'ascension', 'battle', 'begins', 'betrayal', 'birth',
  'blind', 'blood', 'book', 'born', 'bread', 'built', 'burial', 'burning', 'bush',
  'call', 'calling', 'captured', 'captivity', 'caught', 'census', 'centurion', 'child',
  'children', 'chosen', 'church', 'cities', 'city', 'cleansing', 'commandments',
  'conquest', 'conspiracy', 'conversion', 'converted', 'corn', 'council', 'covenant',
  'creation', 'crossing', 'crucifixion', 'curse', 'curses', 'daughter', 'day', 'days',
  'dead', 'death', 'dedication', 'defeat', 'deliverance', 'demon', 'demoniac', 'demoniacs',
  'demons', 'desert', 'destroyed', 'destruction', 'disciple', 'disciples', 'discourse',
  'divided', 'dividing', 'division', 'dream', 'dreams', 'drought', 'earth', 'earthquake',
  'elders', 'empire', 'ends', 'entry', 'epistle', 'evil', 'exile', 'exodus', 'faith',
  'fall', 'famine', 'farewell', 'fasting', 'father', 'feast', 'feeding', 'fiery', 'final',
  'fire', 'first', 'flees', 'flight', 'flood', 'found', 'furnace', 'garden', 'gate',
  'given', 'golden', 'good', 'gospel', 'governor', 'great', 'growing', 'grows', 'hand',
  'healed', 'healing', 'heals', 'heaven', 'heavens', 'high', 'hill', 'holy', 'house',
  'imprisonment', 'infirmity', 'invasion', 'island', 'jailer', 'journey', 'journeys',
  'judge', 'judges', 'judgment', 'king', 'kingdom', 'kings', 'lame', 'land', 'last',
  'law', 'leaven', 'leper', 'leprosy', 'letter', 'letters', 'life', 'lifetime', 'light',
  'lions', 'lord', 'lost', 'man', 'manna', 'marriage', 'martyrdom', 'men', 'message',
  'ministry', 'miracle', 'miracles', 'mission', 'missionary', 'mother', 'mount',
  'mountain', 'multitude', 'multitudes', 'murder', 'mustard', 'nation', 'nations',
  'new', 'offering', 'old', 'oppression', 'palace', 'palsy', 'parable', 'parables',
  'paralytic', 'passover', 'peace', 'people', 'persecution', 'pillar', 'plague',
  'plagues', 'plot', 'poor', 'portico', 'prayer', 'preaches', 'preaching', 'priest',
  'priests', 'prince', 'prison', 'prisoner', 'promised', 'prophecies', 'prophecy',
  'prophet', 'prophets', 'queen', 'question', 'raising', 'rebellion', 'rebuilding',
  'rebuilt', 'reform', 'reign', 'reigns', 'resurrection', 'return', 'returns', 'revelation',
  'revival', 'rich', 'riot', 'river', 'road', 'rock', 'roman', 'rule', 'rules', 'sabbath',
  'sacrifice', 'salt', 'salvation', 'scroll', 'sea', 'seaside', 'second', 'seed', 'sermon',
  'serpent', 'servant', 'servants', 'seven', 'sheep', 'shepherd', 'ship', 'shipwreck',
  'shipwrecked', 'sick', 'siege', 'sign', 'signs', 'sin', 'sinful', 'sister', 'slave',
  'slavery', 'sold', 'soldiers', 'son', 'song', 'sons', 'speech', 'spies', 'spirit',
  'star', 'stays', 'stoning', 'storm', 'subjugation', 'sun', 'supper', 'synagogue',
  'tabernacle', 'tabernacles', 'tax', 'teacher', 'teachers', 'teaches', 'teaching',
  'temple', 'temptation', 'temptations', 'ten', 'tested', 'things', 'third', 'throne',
  'tomb', 'tongues', 'tower', 'transfiguration', 'trial', 'trials', 'tribe', 'tribes',
  'triumphal', 'twelve', 'unclean', 'upper', 'valley', 'victory', 'vision', 'visions',
  'visit', 'visits', 'voyage', 'wall', 'walls', 'wanderings', 'war', 'water', 'way',
  'wedding', 'week', 'well', 'widow', 'wife', 'wilderness', 'wind', 'wineskins', 'wise',
  'withered', 'woe', 'woman', 'women', 'word', 'world', 'worship', 'writes', 'year', 'years', 'young'
]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function loadOverrides() {
  const map = new Map();
  if (!fs.existsSync(OVERRIDES_FILE)) return map;
  try {
    const raw = JSON.parse(fs.readFileSync(OVERRIDES_FILE, 'utf8'));
    if (raw && typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw)) {
        const cleanK = String(k || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const cleanV = String(v || '').replace(/\s+/g, ' ').trim();
        if (cleanK && cleanV) map.set(cleanK, cleanV);
      }
    }
  } catch (err) {
    console.warn(`[translate-events] Aviso ao ler overrides: ${err.message}`);
  }
  return map;
}

function tryDeterministicTranslation(rawTitle, overridesMap) {
  const clean = String(rawTitle || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  const low = clean.toLowerCase();
  if (overridesMap.has(low)) return overridesMap.get(low);
  if (EXACT_BIBLICAL_PT[low]) return EXACT_BIBLICAL_PT[low];

  let m;
  if ((m = /^(?:The\s+)?(?:Lifetime|Life)\s+of\s+(.+)$/i.exec(clean))) {
    const ptName = BIBLICAL_NAMES_PT[m[1].trim().toLowerCase()];
    if (ptName) return `Vida de ${ptName}`;
  }
  if ((m = /^(?:The\s+)?Birth\s+of\s+(.+)$/i.exec(clean))) {
    const ptName = BIBLICAL_NAMES_PT[m[1].trim().toLowerCase()];
    if (ptName) return `Nascimento de ${ptName}`;
  }
  if ((m = /^(?:The\s+)?Death\s+of\s+(.+)$/i.exec(clean))) {
    const ptName = BIBLICAL_NAMES_PT[m[1].trim().toLowerCase()];
    if (ptName) return `Morte de ${ptName}`;
  }
  if ((m = /^(?:The\s+)?Reign\s+of\s+(.+)$/i.exec(clean))) {
    const ptName = BIBLICAL_NAMES_PT[m[1].trim().toLowerCase()];
    if (ptName) return `Reinado de ${ptName}`;
  }

  return '';
}

function prepareEnglishForMT(rawTitle) {
  let s = String(rawTitle || '').replace(/\s+/g, ' ').trim();

  s = s
    .replace(/\bJohn\s+Baptist\b/gi, 'John the Baptist')
    .replace(/\bPalsy\b/gi, 'paralysis')
    .replace(/\bWineskins\b/gi, 'wineskins')
    .replace(/\bWithered\s+Hand\b/gi, 'withered hand')
    .replace(/\b18-year\s+Infirmity\b/gi, '18-year infirmity')
    .replace(/\bCorn\s+on\s+Sabbath\b/gi, 'Plucking grain on the Sabbath')
    .replace(/\bI\s+am\s+discourse\b/gi, '"I Am" discourse')
    .replace(/\b1st\s+Roman\s+imprisonment\b/gi, 'first imprisonment in Rome')
    .replace(/\b2nd\s+Roman\s+imprisonment\b/gi, 'second imprisonment in Rome');

  if (/^Heals\s+(.+)$/i.test(s)) {
    s = s.replace(/^Heals\s+(.+)$/i, 'Healing of $1');
  } else if (/^(.+?)\s+teaching$/i.test(s)) {
    s = s.replace(/^(.+?)\s+teaching$/i, 'Teaching about $1');
  } else if (/^(.+?)\s+Sermon$/i.test(s)) {
    s = s.replace(/^(.+?)\s+Sermon$/i, 'Sermon on $1');
  } else if (/^(.+?)\s+Question$/i.test(s)) {
    s = s.replace(/^(.+?)\s+Question$/i, 'Question about $1');
  }

  const tokens = s.split(' ');
  const normalized = tokens.map((tok, idx) => {
    if (idx === 0) return tok;
    const m = /^([^A-Za-z]*)([A-Za-z]+)([^A-Za-z]*)$/.exec(tok);
    if (!m) return tok;
    const [, lead, word, trail] = m;
    const low = word.toLowerCase();
    if (COMMON_ENGLISH_TITLE_WORDS.has(low)) {
      return `${lead}${low}${trail}`;
    }
    return tok;
  });

  return normalized.join(' ');
}

function polishBiblicalPortuguese(rawPt) {
  let s = String(rawPt || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '')
    .trim();

  const fixes = [
    [/\bJoão,?\s+o\s+Batista\b/gi, 'João Batista'],
    [/\bCafarnaúm\b/gi, 'Cafarnaum'],
    [/\bCorazin\b/gi, 'Corazim'],
    [/\bBetsáida\b/gi, 'Betsaida'],
    [/\bPerea\b/gi, 'Pereia'],
    [/\bMahlalel\b/gi, 'Maalalel'],
    [/\bMahalalel\b/gi, 'Maalalel'],
    [/\bJared\b/gi, 'Jarede'],
    [/\bMethuselah\b/gi, 'Matusalém'],
    [/\bEnoch\b/gi, 'Enoque'],
    [/\bespírito\s+santo\b/gi, 'Espírito Santo'],
    [/\bespírito\s+de\s+deus\b/gi, 'Espírito de Deus'],
    [/\bfilho\s+de\s+deus\b/gi, 'Filho de Deus'],
    [/\bfilho\s+do\s+homem\b/gi, 'Filho do Homem'],
    [/\breino\s+de\s+deus\b/gi, 'Reino de Deus'],
    [/\breino\s+dos\s+céus\b/gi, 'Reino dos Céus'],
    [/\bpeles\s+de\s+vinho\b/gi, 'odres'],
    [/\bodres\s+de\s+vinho\b/gi, 'odres'],
    [/\bmão\s+murcha\b/gi, 'mão ressequida'],
    [/\bmão\s+seca\b/gi, 'mão ressequida'],
    [/\bhomem\s+com\s+paralisia\b/gi, 'paralítico'],
    [/\bCura\s+de\s+leproso\b/gi, 'Cura do leproso'],
    [/\bCura\s+de\s+paralítico\b/gi, 'Cura do paralítico'],
    [/\bCura\s+de\s+homem\s+cego\b/gi, 'Cura do cego'],
    [/\bCura\s+de\s+cego\s+Bartimeu\b/gi, 'Cura do cego Bartimeu'],
    [/\bCura\s+de\s+servo\s+do\s+centurião\b/gi, 'Cura do servo do centurião'],
    [/\bCura\s+de\s+mão\s+ressequida\b/gi, 'Cura da mão ressequida'],
    [/\bCura\s+de\s+multidões\b/gi, 'Cura das multidões'],
    [/\bAi\s+de\s+Corazim\b/gi, 'Ais contra Corazim'],
    [/\bprimeira\s+prisão\s+em\s+Roma\b/gi, '1ª prisão em Roma'],
    [/\bsegunda\s+prisão\s+em\s+Roma\b/gi, '2ª prisão em Roma'],
    [/\bprimeira\s+viagem\s+missionária\b/gi, '1ª viagem missionária'],
    [/\bsegunda\s+viagem\s+missionária\b/gi, '2ª viagem missionária'],
    [/\bterceira\s+viagem\s+missionária\b/gi, '3ª viagem missionária'],
    [/\bVida\s+útil\s+de\b/gi, 'Vida de'],
    [/\bTempo\s+de\s+vida\s+de\b/gi, 'Vida de'],
    [/\bDuração\s+da\s+vida\s+de\b/gi, 'Vida de']
  ];

  for (const [re, rep] of fixes) {
    s = s.replace(re, rep);
  }

  s = s.replace(/\s+/g, ' ').trim();
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Motor 1: Google clients5 (aceita múltiplos parâmetros `q` e retorna array 1-para-1,
 * imune a desalinhamento de quebras de linha).
 */
async function callClients5Batch(texts) {
  const params = new URLSearchParams();
  for (const t of texts) {
    params.append('q', t);
  }

  const resp = await fetch(
    'https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=en&tl=pt',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36'
      },
      body: params.toString(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    }
  );

  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }

  const data = await resp.json();
  if (!Array.isArray(data) || data.length !== texts.length) {
    throw new Error(`Resposta inesperada (${Array.isArray(data) ? data.length : 'não-array'} para ${texts.length})`);
  }

  return data.map((item) => {
    if (typeof item === 'string') return item.trim();
    if (Array.isArray(item) && typeof item[0] === 'string') return item[0].trim();
    return '';
  });
}

/**
 * Motor 2 (contingência): Google gtx via GET com prefixo numerado [0], [1], ...
 * Sem recursão: se falhar, retorna vazio para não travar o build.
 */
async function callGtxNumberedBatch(texts) {
  const numbered = texts.map((t, idx) => `[${idx}] ${t}`).join('\n');
  const url =
    'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=pt&dt=t&q=' +
    encodeURIComponent(numbered);

  const resp = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36'
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });

  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }

  const data = await resp.json();
  if (!Array.isArray(data) || !Array.isArray(data[0])) {
    throw new Error('Formato inesperado');
  }

  const fullText = data[0]
    .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
    .join('');

  const out = new Array(texts.length).fill('');
  const lines = fullText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let matchedByTag = 0;

  for (const line of lines) {
    const m = /^\[(\d+)\]\s*(.+)$/.exec(line);
    if (m) {
      const idx = Number(m[1]);
      if (idx >= 0 && idx < texts.length && !out[idx]) {
        out[idx] = m[2].trim();
        matchedByTag++;
      }
    }
  }

  if (matchedByTag === 0 && lines.length === texts.length) {
    return lines;
  }

  return out;
}

async function run() {
  const startedAt = Date.now();

  if (!fs.existsSync(EVENTS_FILE)) {
    console.warn(`[translate-events] Arquivo ${EVENTS_FILE} não encontrado — etapa ignorada.`);
    return;
  }

  let payload;
  try {
    payload = JSON.parse(fs.readFileSync(EVENTS_FILE, 'utf8'));
  } catch (err) {
    console.warn(`[translate-events] Falha ao ler JSON de eventos: ${err.message}`);
    return;
  }

  if (!payload || !Array.isArray(payload.events) || !payload.events.length) {
    console.warn('[translate-events] Lista de eventos vazia — nada para traduzir.');
    return;
  }

  const overridesMap = loadOverrides();
  const events = payload.events;

  const uniquePendingMap = new Map();
  const resolvedByRaw = new Map();
  let deterministicCount = 0;

  for (const tuple of events) {
    if (!Array.isArray(tuple) || !tuple.length) continue;
    const rawTitle = String(tuple[0] || '').replace(/\s+/g, ' ').trim();
    if (!rawTitle) continue;
    if (resolvedByRaw.has(rawTitle) || uniquePendingMap.has(rawTitle)) continue;

    const det = tryDeterministicTranslation(rawTitle, overridesMap);
    if (det) {
      resolvedByRaw.set(rawTitle, polishBiblicalPortuguese(det));
      deterministicCount++;
    } else {
      uniquePendingMap.set(rawTitle, prepareEnglishForMT(rawTitle));
    }
  }

  const pendingEntries = Array.from(uniquePendingMap.entries());
  console.log(
    `[translate-events] Total: ${events.length} eventos | Diretos: ${deterministicCount} | ` +
    `Pendentes para tradução neural: ${pendingEntries.length}`
  );

  let clients5Success = 0;
  let gtxSuccess = 0;
  let clients5Errors = 0;
  let gtxErrors = 0;
  let clients5Disabled = false;
  let gtxDisabled = false;
  let timedOut = false;

  // 1ª passada: Motor clients5 (array 1-para-1 em lotes de 25)
  for (let i = 0; i < pendingEntries.length; i += CLIENTS5_BATCH_SIZE) {
    if (clients5Disabled) break;
    if (Date.now() - startedAt > MAX_RUNTIME_MS) {
      timedOut = true;
      break;
    }

    const slice = pendingEntries.slice(i, i + CLIENTS5_BATCH_SIZE);
    try {
      const translated = await callClients5Batch(slice.map(([, prep]) => prep));
      clients5Errors = 0;
      for (let j = 0; j < slice.length; j++) {
        const [rawTitle] = slice[j];
        const pt = String(translated[j] || '').trim();
        if (pt) {
          resolvedByRaw.set(rawTitle, polishBiblicalPortuguese(pt));
          clients5Success++;
        }
      }
    } catch (err) {
      clients5Errors++;
      console.warn(`[translate-events] Motor clients5 falhou no lote ${i}: ${err.message}`);
      if (clients5Errors >= MAX_CONSECUTIVE_ERRORS) {
        clients5Disabled = true;
        console.warn('[translate-events] Disjuntor ativado para clients5; alternando para gtx.');
      }
    }

    if (!clients5Disabled && i + CLIENTS5_BATCH_SIZE < pendingEntries.length) {
      await sleep(BATCH_DELAY_MS);
    }
  }

  // 2ª passada: apenas os itens que eventualmente restaram, via motor gtx numerado
  const remainingEntries = pendingEntries.filter(([rawTitle]) => !resolvedByRaw.has(rawTitle));
  for (let i = 0; i < remainingEntries.length; i += GTX_BATCH_SIZE) {
    if (gtxDisabled) break;
    if (Date.now() - startedAt > MAX_RUNTIME_MS) {
      timedOut = true;
      break;
    }

    const slice = remainingEntries.slice(i, i + GTX_BATCH_SIZE);
    try {
      const translated = await callGtxNumberedBatch(slice.map(([, prep]) => prep));
      gtxErrors = 0;
      for (let j = 0; j < slice.length; j++) {
        const [rawTitle] = slice[j];
        const pt = String(translated[j] || '').trim();
        if (pt) {
          resolvedByRaw.set(rawTitle, polishBiblicalPortuguese(pt));
          gtxSuccess++;
        }
      }
    } catch (err) {
      gtxErrors++;
      console.warn(`[translate-events] Motor gtx falhou no lote ${i}: ${err.message}`);
      if (gtxErrors >= MAX_CONSECUTIVE_ERRORS) {
        gtxDisabled = true;
        console.warn('[translate-events] Disjuntor ativado para gtx; encerrando tradução remota.');
      }
    }

    if (!gtxDisabled && i + GTX_BATCH_SIZE < remainingEntries.length) {
      await sleep(BATCH_DELAY_MS);
    }
  }

  let appliedCount = 0;
  const sampleChecks = [];
  const interestingRe = /(?:gadarene|wineskins|palsy|infirmity|adultery|withered|growing up|chorazin|mustard|pentecost|portico|shipwrecked|creation of all)/i;

  for (const tuple of events) {
    if (!Array.isArray(tuple) || !tuple.length) continue;
    const rawTitle = String(tuple[0] || '').replace(/\s+/g, ' ').trim();
    const ptTitle = resolvedByRaw.get(rawTitle) || '';

    while (tuple.length < 10) {
      tuple.push([]);
    }
    tuple[10] = ptTitle;
    if (ptTitle) appliedCount++;

    if (sampleChecks.length < 15 && interestingRe.test(rawTitle)) {
      sampleChecks.push(`  • "${rawTitle}" -> "${ptTitle || '(vazio)'}"`);
    }
  }

  payload.v = 2;
  payload.ptTranslatedCount = appliedCount;
  fs.writeFileSync(EVENTS_FILE, JSON.stringify(payload), 'utf8');

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(
    `[translate-events] Concluído em ${elapsedSec}s: ${appliedCount}/${events.length} eventos traduzidos ` +
    `(diretos: ${deterministicCount}, clients5: ${clients5Success}, gtx: ${gtxSuccess}` +
    `${timedOut ? ', interrompido por limite de tempo' : ''}).`
  );
  if (sampleChecks.length) {
    console.log('[translate-events] Amostra de verificação:\n' + sampleChecks.join('\n'));
  }
}

run().catch((err) => {
  console.warn(`[translate-events] Erro não fatal: ${err && err.message ? err.message : String(err)}`);
});

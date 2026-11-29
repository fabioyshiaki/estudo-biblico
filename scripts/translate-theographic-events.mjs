import fs from 'node:fs';
import path from 'node:path';

const EVENTS_FILE = path.resolve(process.cwd(), 'www/data/theographic-events.json');
const OVERRIDES_FILE = path.resolve(process.cwd(), 'scripts/events-pt-overrides.json');

const BATCH_SIZE = 18;
const BATCH_DELAY_MS = 260;

// Nomes bíblicos consagrados em português (padrão Almeida/NVI) para eventos de Nascimento/Morte/Vida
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

// Traduções teológicas e bíblicas exatas para expressões arcaicas ou curtas do Theographic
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

// Palavras comuns em inglês que aparecem capitalizadas (Title Case) no Theographic
// e devem virar minúsculas antes da tradução neural para não serem confundidas com nomes próprios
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

/**
 * Tenta tradução determinística imediata (override manual, mapa bíblico exato,
 * ou eventos padronizados de Nascimento/Morte/Vida/Reinado de personagem conhecido).
 */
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

/**
 * Normaliza estruturas abreviadas e Title Case do Theographic antes da tradução neural,
 * garantindo que o tradutor interprete a frase inteira com gramática natural.
 */
function prepareEnglishForMT(rawTitle) {
  let s = String(rawTitle || '').replace(/\s+/g, ' ').trim();

  // Normaliza termos bíblicos/arcaicos KJV e abreviações recorrentes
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

  // Reestrutura títulos telegráficos sem sujeito ou com substantivo invertido
  if (/^Heals\s+(.+)$/i.test(s)) {
    s = s.replace(/^Heals\s+(.+)$/i, 'Healing of $1');
  } else if (/^(.+?)\s+teaching$/i.test(s)) {
    s = s.replace(/^(.+?)\s+teaching$/i, 'Teaching about $1');
  } else if (/^(.+?)\s+Sermon$/i.test(s)) {
    s = s.replace(/^(.+?)\s+Sermon$/i, 'Sermon on $1');
  } else if (/^(.+?)\s+Question$/i.test(s)) {
    s = s.replace(/^(.+?)\s+Question$/i, 'Question about $1');
  }

  // Converte palavras comuns em Title Case para minúsculas (exceto a 1ª palavra e nomes próprios)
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

/**
 * Padroniza a tradução neural resultante para o português bíblico brasileiro (Almeida/NVI).
 */
function polishBiblicalPortuguese(rawPt) {
  let s = String(rawPt || '')
    .replace(/\s+/g, ' ')
    .trim();

  // Remove ponto final solto que tradutores neurais às vezes acrescentam em títulos
  s = s.replace(/\.+$/, '').trim();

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
    [/\bPórtico\s+de\s+Salomão\b/gi, 'Pórtico de Salomão'],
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
 * Traduz um bloco de textos usando o endpoint neural do Google Translate (POST).
 */
async function callGoogleTranslateBatch(texts) {
  const joined = texts.join('\n\n');
  const body = new URLSearchParams({ q: joined });

  const resp = await fetch(
    'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=pt&dt=t',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) EstudoBiblicoBuilder/1.0'
      },
      body: body.toString(),
      signal: AbortSignal.timeout(30000)
    }
  );

  if (!resp.ok) {
    throw new Error(`Google Translate HTTP ${resp.status}`);
  }

  const data = await resp.json();
  if (!Array.isArray(data) || !Array.isArray(data[0])) {
    throw new Error('Resposta inesperada do Google Translate');
  }

  const fullText = data[0]
    .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
    .join('');

  let parts = fullText.split(/\r?\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (parts.length !== texts.length) {
    const bySingle = fullText.split(/\r?\n+/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (bySingle.length === texts.length) {
      parts = bySingle;
    }
  }

  if (parts.length !== texts.length) {
    throw new Error(`Desalinhamento no lote (${parts.length} retornados para ${texts.length} enviados)`);
  }

  return parts;
}

/**
 * Contingência individual via MyMemory caso o motor principal falhe em algum item.
 */
async function callMyMemorySingle(text) {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=en|pt-BR`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'EstudoBiblicoBuilder/1.0' },
    signal: AbortSignal.timeout(20000)
  });
  if (!resp.ok) {
    throw new Error(`MyMemory HTTP ${resp.status}`);
  }
  const data = await resp.json();
  const translated = data && data.responseData && typeof data.responseData.translatedText === 'string'
    ? data.responseData.translatedText.trim()
    : '';
  if (!translated || /MYMEMORY WARNING/i.test(translated)) {
    throw new Error('MyMemory indisponível ou limite excedido');
  }
  return translated;
}

/**
 * Traduz um lote com garantia estrita de alinhamento 1-para-1:
 * se um lote desalinhar ou falhar, divide ao meio recursivamente até item individual.
 */
async function translateBatchSafe(items) {
  if (!items.length) return [];

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const translated = await callGoogleTranslateBatch(items);
      return translated;
    } catch (err) {
      if (attempt === 1 && items.length > 1) {
        await sleep(500);
        continue;
      }
      if (items.length > 1) {
        const mid = Math.ceil(items.length / 2);
        const left = await translateBatchSafe(items.slice(0, mid));
        await sleep(220);
        const right = await translateBatchSafe(items.slice(mid));
        return [...left, ...right];
      }
      // Item único falhou no Google: tenta MyMemory como contingência
      try {
        const fallback = await callMyMemorySingle(items[0]);
        return [fallback];
      } catch (err2) {
        return [''];
      }
    }
  }
  return items.map(() => '');
}

async function run() {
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

  const uniquePendingMap = new Map(); // rawTitle -> preparedEnglish
  const resolvedByRaw = new Map(); // rawTitle -> ptTitle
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
    `[translate-events] Total de eventos: ${events.length} | ` +
    `Tradução bíblica direta: ${deterministicCount} | ` +
    `Para tradução neural no build: ${pendingEntries.length}`
  );

  let neuralSuccess = 0;
  let neuralFailed = 0;

  for (let i = 0; i < pendingEntries.length; i += BATCH_SIZE) {
    const slice = pendingEntries.slice(i, i + BATCH_SIZE);
    const preparedTexts = slice.map(([, prep]) => prep);
    const results = await translateBatchSafe(preparedTexts);

    for (let j = 0; j < slice.length; j++) {
      const [rawTitle] = slice[j];
      const rawPt = String(results[j] || '').trim();
      if (rawPt) {
        resolvedByRaw.set(rawTitle, polishBiblicalPortuguese(rawPt));
        neuralSuccess++;
      } else {
        neuralFailed++;
      }
    }

    if (i + BATCH_SIZE < pendingEntries.length) {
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

    if (sampleChecks.length < 18 && interestingRe.test(rawTitle)) {
      sampleChecks.push(`  • "${rawTitle}" -> "${ptTitle || '(vazio)'}"`);
    }
  }

  payload.v = 2;
  payload.ptTranslatedCount = appliedCount;

  fs.writeFileSync(EVENTS_FILE, JSON.stringify(payload), 'utf8');

  console.log(
    `[translate-events] Concluído: ${appliedCount}/${events.length} eventos com título em português gravado ` +
    `(diretos: ${deterministicCount}, neurais: ${neuralSuccess}, falhas: ${neuralFailed}).`
  );
  if (sampleChecks.length) {
    console.log('[translate-events] Amostra de verificação:\n' + sampleChecks.join('\n'));
  }
}

run().catch((err) => {
  console.warn(`[translate-events] Erro não fatal: ${err && err.message ? err.message : String(err)}`);
});

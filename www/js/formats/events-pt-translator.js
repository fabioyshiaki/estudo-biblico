import { translatePersonName } from './people-pt-translator.js';

export const BIBLICAL_ERAS = [
  {
    id: 'creation_patriarchs',
    label: 'Criação e Patriarcas',
    shortLabel: 'Patriarcas',
    rangeLabel: 'Criação – 1800 a.C.',
    color: '#8e6b3e'
  },
  {
    id: 'exodus_wilderness',
    label: 'Êxodo e Deserto',
    shortLabel: 'Êxodo',
    rangeLabel: '1800 – 1407 a.C.',
    color: '#b86a27'
  },
  {
    id: 'conquest_judges',
    label: 'Conquista e Juízes',
    shortLabel: 'Juízes',
    rangeLabel: '1406 – 1051 a.C.',
    color: '#7c8230'
  },
  {
    id: 'united_kingdom',
    label: 'Reino Unido',
    shortLabel: 'Reino Unido',
    rangeLabel: '1050 – 931 a.C.',
    color: '#2f6f9f'
  },
  {
    id: 'divided_kingdom',
    label: 'Reino Dividido e Profetas',
    shortLabel: 'Reino Dividido',
    rangeLabel: '930 – 587 a.C.',
    color: '#5a5ca8'
  },
  {
    id: 'exile_return',
    label: 'Exílio e Retorno',
    shortLabel: 'Exílio',
    rangeLabel: '586 – 5 a.C.',
    color: '#8c4b7d'
  },
  {
    id: 'life_of_jesus',
    label: 'Vida de Jesus',
    shortLabel: 'Evangelhos',
    rangeLabel: '5 a.C. – 30 d.C.',
    color: '#b8322a'
  },
  {
    id: 'early_church',
    label: 'Igreja Primitiva',
    shortLabel: 'Atos e Cartas',
    rangeLabel: '30 – 100 d.C.',
    color: '#2c8266'
  }
];

const ERA_BY_ID = new Map(BIBLICAL_ERAS.map((e) => [e.id, e]));

// Nomes bíblicos consagrados em português (padrão Almeida/NVI) para participantes e padrões seguros
const KNOWN_NAMES_PT = {
  'god': 'Deus', 'jesus': 'Jesus', 'christ': 'Cristo', 'messiah': 'Messias',
  'holy spirit': 'Espírito Santo', 'the holy spirit': 'Espírito Santo',
  'spirit of god': 'Espírito de Deus', 'angel of the lord': 'Anjo do Senhor',
  'satan': 'Satanás', 'devil': 'Diabo',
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
  'job': 'Jó', 'pharaoh': 'Faraó', 'moses': 'Moisés', 'aaron': 'Arão', 'miriam': 'Miriã',
  'joshua': 'Josué', 'caleb': 'Calebe', 'othniel': 'Otniel', 'ehud': 'Eúde',
  'shamgar': 'Sangar', 'deborah': 'Débora', 'barak': 'Baraque', 'gideon': 'Gideão',
  'abimelech': 'Abimeleque', 'tola': 'Tola', 'jair': 'Jair', 'jephthah': 'Jefté',
  'ibzan': 'Ibsã', 'elon': 'Elom', 'abdon': 'Abdom', 'samson': 'Sansão',
  'cushan-rishathaim': 'Cusã-Risataim', 'ruth': 'Rute', 'boaz': 'Boaz',
  'eli': 'Eli', 'hannah': 'Ana', 'samuel': 'Samuel', 'saul': 'Saul',
  'jonathan': 'Jônatas', 'ish-bosheth': 'Isbosete', 'david': 'Davi', 'solomon': 'Salomão',
  'rehoboam': 'Roboão', 'abijah': 'Abias', 'abijam': 'Abias', 'asa': 'Asa',
  'jehoshaphat': 'Josafá', 'jehoram': 'Jeorão', 'joram': 'Jorão',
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
  'mary': 'Maria', 'martha': 'Marta', 'lazarus': 'Lázaro', 'elizabeth': 'Isabel',
  'john': 'João', 'peter': 'Pedro', 'simon': 'Simão', 'andrew': 'André',
  'james': 'Tiago', 'philip': 'Filipe', 'matthew': 'Mateus', 'thomas': 'Tomé',
  'judas': 'Judas', 'matthias': 'Matias', 'stephen': 'Estêvão', 'paul': 'Paulo',
  'barnabas': 'Barnabé', 'silas': 'Silas', 'timothy': 'Timóteo', 'titus': 'Tito',
  'luke': 'Lucas', 'mark': 'Marcos', 'cornelius': 'Cornélio',
  'herod': 'Herodes', 'pilate': 'Pilatos', 'caesar': 'César',
  'felix': 'Félix', 'festus': 'Festo', 'agrippa': 'Agripa', 'bernice': 'Berenice'
};

const KNOWN_PLACES_PT = {
  'jerusalem': 'Jerusalém', 'samaria': 'Samaria', 'israel': 'Israel', 'judah': 'Judá',
  'canaan': 'Canaã', 'egypt': 'Egito', 'jericho': 'Jericó', 'babylon': 'Babilônia',
  'assyria': 'Assíria', 'nineveh': 'Nínive', 'galilee': 'Galileia', 'judea': 'Judeia',
  'perea': 'Pereia', 'capernaum': 'Cafarnaum', 'rome': 'Roma', 'malta': 'Malta',
  'macedonia': 'Macedônia', 'greece': 'Grécia', 'patmos': 'Patmos', 'sinai': 'Sinai'
};

// Reserva exata para builds sem internet (no build normal do GitHub Actions o tuple[10] tem prioridade)
const EXACT_FALLBACK_MAP = {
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
  'the tower of babel': 'A Torre de Babel',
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

const translatedTitleCache = new Map();

export function getEraMeta(eraId) {
  return ERA_BY_ID.get(eraId) || BIBLICAL_ERAS[0];
}

export function formatEventYear(yearNum) {
  if (yearNum === null || yearNum === undefined || yearNum === '') return '';
  const n = Math.trunc(Number(yearNum));
  if (!Number.isFinite(n) || n === 0) return '';
  if (n < 0) return `${Math.abs(n)} a.C.`;
  return `${n} d.C.`;
}

/**
 * Converte a duração bruta do evento (ex.: "P40Y", "P930Y", "P7D", "40Y", "6 months")
 * em duração aproximada em anos para dimensionar as barras horizontais.
 */
export function parseEventDurationYears(rawDuration) {
  const clean = String(rawDuration || '').trim();
  if (!clean) return 0;

  const iso = /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/i.exec(clean);
  if (iso && (iso[1] || iso[2] || iso[3] || iso[4] || iso[5] || iso[6])) {
    const years = Number(iso[1] || 0);
    const months = Number(iso[2] || 0) / 12;
    const weeks = Number(iso[3] || 0) / 52;
    const days = Number(iso[4] || 0) / 365;
    return years + months + weeks + days;
  }

  const shortM = /^(\d+)\s*([YMWD])$/i.exec(clean);
  if (shortM) {
    const n = Number(shortM[1]);
    const u = shortM[2].toUpperCase();
    if (u === 'Y') return n;
    if (u === 'M') return n / 12;
    if (u === 'W') return n / 52;
    if (u === 'D') return n / 365;
  }

  const yrM = /(\d+)\s*years?/i.exec(clean);
  if (yrM) return Number(yrM[1]);
  const moM = /(\d+)\s*months?/i.exec(clean);
  if (moM) return Number(moM[1]) / 12;
  const dyM = /(\d+)\s*days?/i.exec(clean);
  if (dyM) return Number(dyM[1]) / 365;

  return 0;
}

export function translateEventDuration(rawDuration) {
  const clean = String(rawDuration || '').trim();
  if (!clean) return '';

  const iso = /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/i.exec(clean);
  if (iso && (iso[1] || iso[2] || iso[3] || iso[4] || iso[5] || iso[6])) {
    const parts = [];
    if (iso[1]) {
      const n = Number(iso[1]);
      parts.push(`${n} ${n === 1 ? 'ano' : 'anos'}`);
    }
    if (iso[2]) {
      const n = Number(iso[2]);
      parts.push(`${n} ${n === 1 ? 'mês' : 'meses'}`);
    }
    if (iso[3]) {
      const n = Number(iso[3]);
      parts.push(`${n} ${n === 1 ? 'semana' : 'semanas'}`);
    }
    if (iso[4]) {
      const n = Number(iso[4]);
      parts.push(`${n} ${n === 1 ? 'dia' : 'dias'}`);
    }
    if (iso[5]) {
      const n = Number(iso[5]);
      parts.push(`${n} ${n === 1 ? 'hora' : 'horas'}`);
    }
    if (iso[6]) {
      const n = Number(iso[6]);
      parts.push(`${n} ${n === 1 ? 'minuto' : 'minutos'}`);
    }
    if (parts.length <= 1) return parts[0] || '';
    return `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}`;
  }

  const shortM = /^(\d+)\s*([YMWDH])$/i.exec(clean);
  if (shortM) {
    const n = Number(shortM[1]);
    const u = shortM[2].toUpperCase();
    if (u === 'Y') return `${n} ${n === 1 ? 'ano' : 'anos'}`;
    if (u === 'M') return `${n} ${n === 1 ? 'mês' : 'meses'}`;
    if (u === 'W') return `${n} ${n === 1 ? 'semana' : 'semanas'}`;
    if (u === 'D') return `${n} ${n === 1 ? 'dia' : 'dias'}`;
    if (u === 'H') return `${n} ${n === 1 ? 'hora' : 'horas'}`;
  }

  return clean
    .replace(/\byears?\b/gi, (m) => (/s$/i.test(m) ? 'anos' : 'ano'))
    .replace(/\bmonths?\b/gi, (m) => (/s$/i.test(m) ? 'meses' : 'mês'))
    .replace(/\bweeks?\b/gi, (m) => (/s$/i.test(m) ? 'semanas' : 'semana'))
    .replace(/\bdays?\b/gi, (m) => (/s$/i.test(m) ? 'dias' : 'dia'))
    .replace(/\bhours?\b/gi, (m) => (/s$/i.test(m) ? 'horas' : 'hora'))
    .replace(/\babout\b/gi, 'cerca de')
    .replace(/\bapprox\.?\b/gi, 'aprox.');
}

/**
 * Traduz nomes de participantes de eventos (incluindo "Holy Spirit" -> "Espírito Santo").
 */
export function translateEventParticipantName(rawName) {
  const clean = String(rawName || '').trim();
  if (!clean) return '';
  const low = clean.toLowerCase();
  if (KNOWN_NAMES_PT[low]) return KNOWN_NAMES_PT[low];
  return translatePersonName(clean) || clean;
}

/**
 * Tradutor local de reserva (usado apenas se o título em português pré-gerado no build
 * em tuple[10] não estiver disponível). Nunca aplica transliteração fonética cega em
 * palavras comuns inglesas, evitando deformações e misturas de idiomas.
 */
export function translateEventTitle(rawTitle) {
  const clean = String(rawTitle || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  if (translatedTitleCache.has(clean)) {
    return translatedTitleCache.get(clean);
  }

  const low = clean.toLowerCase();
  let result = '';

  if (EXACT_FALLBACK_MAP[low]) {
    result = EXACT_FALLBACK_MAP[low];
  } else {
    let m;
    if ((m = /^(?:The\s+)?(?:Lifetime|Life)\s+of\s+(.+)$/i.exec(clean))) {
      const pt = KNOWN_NAMES_PT[m[1].trim().toLowerCase()];
      if (pt) result = `Vida de ${pt}`;
    } else if ((m = /^(?:The\s+)?Birth\s+of\s+(.+)$/i.exec(clean))) {
      const pt = KNOWN_NAMES_PT[m[1].trim().toLowerCase()];
      if (pt) result = `Nascimento de ${pt}`;
    } else if ((m = /^(?:The\s+)?Death\s+of\s+(.+)$/i.exec(clean))) {
      const pt = KNOWN_NAMES_PT[m[1].trim().toLowerCase()];
      if (pt) result = `Morte de ${pt}`;
    } else if ((m = /^(?:The\s+)?Reign\s+of\s+(.+)$/i.exec(clean))) {
      const pt = KNOWN_NAMES_PT[m[1].trim().toLowerCase()];
      if (pt) result = `Reinado de ${pt}`;
    } else if ((m = /^(.+?)['’]s\s+(Kingdom|Reign)\s+begins$/i.exec(clean))) {
      const pt = KNOWN_NAMES_PT[m[1].trim().toLowerCase()];
      if (pt) {
        const noun = m[2].toLowerCase() === 'kingdom' ? 'Reino' : 'Reinado';
        result = `Início do ${noun} de ${pt}`;
      }
    } else if ((m = /^(?:The\s+)?(Subjugation|Oppression|Deliverance)\s+by\s+(.+)$/i.exec(clean))) {
      const pt = KNOWN_NAMES_PT[m[2].trim().toLowerCase()];
      if (pt) {
        const nMap = { subjugation: 'Subjugação', oppression: 'Opressão', deliverance: 'Libertação' };
        result = `${nMap[m[1].toLowerCase()]} por ${pt}`;
      }
    } else if ((m = /^(?:The\s+)?(Fall|Destruction|Conquest|Siege)\s+of\s+(.+)$/i.exec(clean))) {
      const pt = KNOWN_PLACES_PT[m[2].trim().toLowerCase()];
      if (pt) {
        const nMap = { fall: 'Queda', destruction: 'Destruição', conquest: 'Conquista', siege: 'Cerco' };
        result = `${nMap[m[1].toLowerCase()]} de ${pt}`;
      }
    } else if ((m = /^(?:The\s+)?(Prophecies|Prophecy|Ministry|Call|Calling)\s+of\s+(.+)$/i.exec(clean))) {
      const pt = KNOWN_NAMES_PT[m[2].trim().toLowerCase()];
      if (pt) {
        const nMap = {
          prophecies: 'Profecias',
          prophecy: 'Profecia',
          ministry: 'Ministério',
          call: 'Chamado',
          calling: 'Chamado'
        };
        result = `${nMap[m[1].toLowerCase()]} de ${pt}`;
      }
    }
  }

  const finalTitle = result || clean;
  translatedTitleCache.set(clean, finalTitle);
  return finalTitle;
}

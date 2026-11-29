import {
  translatePersonName,
  translatePlaceName
} from './people-pt-translator.js';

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

// Dicionário direto dos eventos bíblicos mais conhecidos no Theographic
const EXACT_EVENT_MAP = {
  'creation': 'A Criação',
  'the creation': 'A Criação',
  'creation of the world': 'Criação do Mundo',
  'the fall': 'A Queda da Humanidade',
  'the fall of man': 'A Queda da Humanidade',
  'cain kills abel': 'Caim mata Abel',
  'the flood': 'O Dilúvio',
  'noah and the flood': 'Noé e o Dilúvio',
  'the great flood': 'O Grande Dilúvio',
  'god\'s covenant with noah': 'Aliança de Deus com Noé',
  'tower of babel': 'A Torre de Babel',
  'the tower of babel': 'A Torre de Babel',
  'call of abram': 'O Chamado de Abrão',
  'the call of abram': 'O Chamado de Abrão',
  'call of abraham': 'O Chamado de Abraão',
  'abram enters canaan': 'Abrão entra em Canaã',
  'abram and lot separate': 'Separação de Abrão e Ló',
  'abram rescues lot': 'Abrão resgata Ló',
  'abram meets melchizedek': 'Abrão encontra Melquisedeque',
  'god\'s covenant with abram': 'Aliança de Deus com Abrão',
  'god\'s covenant with abraham': 'Aliança de Deus com Abraão',
  'covenant of circumcision': 'Aliança da Circuncisão',
  'destruction of sodom and gomorrah': 'Destruição de Sodoma e Gomorra',
  'sodom and gomorrah': 'Sodoma e Gomorra',
  'binding of isaac': 'Sacrifício de Isaque (Moriá)',
  'sacrifice of isaac': 'Sacrifício de Isaque',
  'abraham tested': 'Abraão é provado por Deus',
  'isaac and rebekah': 'Isaque e Rebeca',
  'esau sells his birthright': 'Esaú vende a primogenitura',
  'jacob steals esau\'s blessing': 'Jacó recebe a bênção de Isaque',
  'jacob\'s ladder': 'A Escada de Jacó em Betel',
  'jacob\'s dream': 'O Sonho de Jacó em Betel',
  'jacob wrestles with god': 'Jacó luta com Deus em Peniel',
  'jacob and esau reconcile': 'Reconciliação de Jacó e Esaú',
  'joseph sold into slavery': 'José é vendido como escravo',
  'joseph sold into egypt': 'José é vendido ao Egito',
  'joseph interprets pharaoh\'s dreams': 'José interpreta os sonhos de Faraó',
  'joseph rules egypt': 'José governa o Egito',
  'jacob moves to egypt': 'Jacó e sua família descem ao Egito',
  'job\'s trial': 'A Provação de Jó',
  'israelites enslaved in egypt': 'Escravidão de Israel no Egito',
  'birth of moses': 'Nascimento de Moisés',
  'moses flees to midian': 'Moisés foge para Midiã',
  'the burning bush': 'A Sarça Ardente',
  'moses and the burning bush': 'Moisés e a Sarça Ardente',
  'the ten plagues': 'As Dez Pragas do Egito',
  'ten plagues': 'As Dez Pragas do Egito',
  'plagues of egypt': 'As Pragas do Egito',
  'the first passover': 'A Primeira Páscoa',
  'passover': 'A Páscoa',
  'the exodus': 'O Êxodo do Egito',
  'exodus from egypt': 'Êxodo do Egito',
  'crossing the red sea': 'Travessia do Mar Vermelho',
  'parting of the red sea': 'Abertura do Mar Vermelho',
  'manna and quail': 'O Maná e as Codornizes',
  'water from the rock': 'Água da Rocha',
  'ten commandments': 'Os Dez Mandamentos',
  'the ten commandments': 'Os Dez Mandamentos',
  'mount sinai': 'No Monte Sinai',
  'law given at sinai': 'Entrega da Lei no Sinai',
  'the golden calf': 'O Bezerro de Ouro',
  'golden calf': 'O Bezerro de Ouro',
  'building the tabernacle': 'Construção do Tabernáculo',
  'tabernacle completed': 'Conclusão do Tabernáculo',
  'twelve spies': 'Os Doze Espias em Canaã',
  'the twelve spies': 'Os Doze Espias em Canaã',
  'wandering in the wilderness': 'Peregrinação no Deserto',
  'korah\'s rebellion': 'Rebelião de Corá',
  'the bronze serpent': 'A Serpente de Bronze',
  'balaam and balak': 'Balaão e Balaque',
  'crossing the jordan': 'Travessia do Rio Jordão',
  'fall of jericho': 'Queda de Jericó',
  'battle of jericho': 'Batalha de Jericó',
  'sin of achan': 'O Pecado de Acã',
  'battle of ai': 'Batalha de Ai',
  'sun stands still': 'O Sol se detém em Gibeom',
  'conquest of canaan': 'Conquista de Canaã',
  'division of the land': 'Divisão da Terra entre as Tribos',
  'period of the judges': 'Período dos Juízes',
  'deborah and barak': 'Débora e Baraque',
  'gideon\'s victory': 'Vitória de Gideão',
  'samson and delilah': 'Sansão e Dalila',
  'ruth and boaz': 'Rute e Boaz',
  'call of samuel': 'O Chamado de Samuel',
  'ark captured by philistines': 'A Arca capturada pelos filisteus',
  'saul anointed king': 'Saul é ungido rei',
  'reign of saul': 'Reinado de Saul',
  'david anointed king': 'Davi é ungido rei',
  'david and goliath': 'Davi e Golias',
  'david and jonathan': 'Davi e Jônatas',
  'david flees from saul': 'Davi foge de Saul',
  'death of saul': 'Morte de Saul',
  'reign of david': 'Reinado de Davi',
  'david captures jerusalem': 'Davi conquista Jerusalém',
  'ark brought to jerusalem': 'A Arca é levada a Jerusalém',
  'davidic covenant': 'Aliança Davídica',
  'david and bathsheba': 'Davi e Bate-Seba',
  'absalom\'s rebellion': 'Rebelião de Absalão',
  'reign of solomon': 'Reinado de Salomão',
  'solomon\'s wisdom': 'A Sabedoria de Salomão',
  'building of the temple': 'Construção do Templo de Salomão',
  'solomon builds the temple': 'Salomão constrói o Templo',
  'dedication of the temple': 'Dedicação do Templo',
  'queen of sheba visits solomon': 'A Rainha de Sabá visita Salomão',
  'the kingdom divides': 'Divisão do Reino',
  'kingdom divided': 'Divisão do Reino',
  'divided kingdom': 'Reino Dividido',
  'elijah and the prophets of baal': 'Elias e os profetas de Baal',
  'elijah on mount carmel': 'Elias no Monte Carmelo',
  'elijah taken to heaven': 'Elias é arrebatado ao céu',
  'elisha succeeds elijah': 'Eliseu sucede a Elias',
  'naaman healed': 'Cura de Naamã',
  'jonah and nineveh': 'Jonas e Nínive',
  'fall of samaria': 'Queda de Samaria (Reino do Norte)',
  'fall of israel': 'Queda do Reino de Israel',
  'assyrian captivity': 'Cativeiro Assírio',
  'hezekiah\'s reform': 'Reforma de Ezequias',
  'sennacherib invades judah': 'Senaqueribe invade Judá',
  'josiah\'s reform': 'Reforma de Josias',
  'book of the law found': 'Descoberta do Livro da Lei',
  'battle of carchemish': 'Batalha de Carquemis',
  'fall of jerusalem': 'Queda de Jerusalém',
  'destruction of jerusalem': 'Destruição de Jerusalém',
  'destruction of the temple': 'Destruição do Templo',
  'babylonian exile': 'Exílio Babilônico',
  'babylonian captivity': 'Cativeiro Babilônico',
  'the fiery furnace': 'A Fornalha Ardente',
  'handwriting on the wall': 'A Escrita na Parede',
  'fall of babylon': 'Queda da Babilônia',
  'daniel in the lions\' den': 'Daniel na Cova dos Leões',
  'decree of cyrus': 'Decreto de Ciro',
  'return from exile': 'Retorno do Exílio',
  'rebuilding the temple': 'Reconstrução do Templo',
  'second temple dedicated': 'Dedicação do Segundo Templo',
  'esther becomes queen': 'Ester torna-se rainha',
  'purim': 'Festa de Purim',
  'ezra returns to jerusalem': 'Esdras retorna a Jerusalém',
  'nehemiah rebuilds the wall': 'Neemias reconstrói os muros',
  'rebuilding the wall': 'Reconstrução dos Muros de Jerusalém',
  'prophecies of isaiah': 'Profecias de Isaías',
  'prophecies of jeremiah': 'Profecias de Jeremias',
  'prophecies of ezekiel': 'Profecias de Ezequiel',
  'prophecies of daniel': 'Profecias de Daniel',
  'birth of john the baptist': 'Nascimento de João Batista',
  'annunciation': 'Anunciação a Maria',
  'birth of jesus': 'Nascimento de Jesus',
  'visit of the magi': 'Visita dos Magos',
  'flight to egypt': 'Fuga para o Egito',
  'jesus at the temple': 'Jesus no Templo aos 12 anos',
  'ministry of john the baptist': 'Ministério de João Batista',
  'baptism of jesus': 'Batismo de Jesus',
  'temptation of jesus': 'Tentação de Jesus no Deserto',
  'calling of the disciples': 'Chamado dos Discípulos',
  'wedding at cana': 'Bodas de Caná',
  'cleansing of the temple': 'Purificação do Templo',
  'jesus and nicodemus': 'Jesus e Nicodemos',
  'woman at the well': 'A Mulher Samaritana no Poço',
  'sermon on the mount': 'Sermão do Monte',
  'jesus calms the storm': 'Jesus acalma a tempestade',
  'feeding of the 5000': 'Multiplicação dos Pães (5.000)',
  'feeding of the five thousand': 'Multiplicação dos Pães (5.000)',
  'jesus walks on water': 'Jesus anda sobre as águas',
  'peter\'s confession': 'Confissão de Pedro',
  'the transfiguration': 'A Transfiguração',
  'transfiguration': 'A Transfiguração',
  'raising of lazarus': 'Ressurreição de Lázaro',
  'holy week': 'Semana da Paixão (Semana Santa)',
  'passion week': 'Semana da Paixão',
  'triumphal entry': 'Entrada Triunfal em Jerusalém',
  'the last supper': 'A Última Ceia',
  'last supper': 'A Última Ceia',
  'agony in gethsemane': 'Agonia no Getsêmani',
  'arrest of jesus': 'Prisão de Jesus',
  'trial of jesus': 'Julgamento de Jesus',
  'crucifixion': 'Crucificação de Jesus',
  'crucifixion of jesus': 'Crucificação de Jesus',
  'burial of jesus': 'Sepultamento de Jesus',
  'the resurrection': 'A Ressurreição de Jesus',
  'resurrection': 'A Ressurreição de Jesus',
  'resurrection of jesus': 'Ressurreição de Jesus',
  'road to emmaus': 'Caminho de Emaús',
  'the great commission': 'A Grande Comissão',
  'great commission': 'A Grande Comissão',
  'the ascension': 'A Ascensão de Jesus',
  'ascension': 'A Ascensão de Jesus',
  'ascension of jesus': 'Ascensão de Jesus',
  'pentecost': 'Pentecostes',
  'day of pentecost': 'Dia de Pentecostes',
  'the early church': 'A Igreja Primitiva',
  'stoning of stephen': 'Apedrejamento de Estêvão',
  'martyrdom of stephen': 'Martírio de Estêvão',
  'conversion of saul': 'Conversão de Saulo (Paulo)',
  'conversion of paul': 'Conversão de Paulo',
  'cornelius converted': 'Conversão de Cornélio',
  'paul\'s first missionary journey': '1ª Viagem Missionária de Paulo',
  'first missionary journey': '1ª Viagem Missionária de Paulo',
  'jerusalem council': 'Concílio de Jerusalém',
  'council of jerusalem': 'Concílio de Jerusalém',
  'paul\'s second missionary journey': '2ª Viagem Missionária de Paulo',
  'second missionary journey': '2ª Viagem Missionária de Paulo',
  'paul\'s third missionary journey': '3ª Viagem Missionária de Paulo',
  'third missionary journey': '3ª Viagem Missionária de Paulo',
  'paul arrested in jerusalem': 'Prisão de Paulo em Jerusalém',
  'paul\'s voyage to rome': 'Viagem de Paulo a Roma',
  'voyage to rome': 'Viagem de Paulo a Roma',
  'paul in rome': 'Paulo em Roma',
  'john on patmos': 'João na Ilha de Patmos',
  'revelation to john': 'Apocalipse revelado a João'
};

// Glossário de termos comuns em títulos compostos de eventos
const WORD_GLOSSARY = {
  'and': 'e',
  'or': 'ou',
  'of': 'de',
  'the': '',
  'a': '',
  'an': '',
  'in': 'em',
  'at': 'em',
  'on': 'em',
  'to': 'para',
  'into': 'para',
  'from': 'de',
  'by': 'por',
  'for': 'para',
  'with': 'com',
  'against': 'contra',
  'over': 'sobre',
  'near': 'perto de',
  'before': 'diante de',
  'after': 'após',
  'during': 'durante',
  'between': 'entre',
  'under': 'sob',
  'birth': 'Nascimento',
  'born': 'nasce',
  'death': 'Morte',
  'dies': 'morre',
  'died': 'morreu',
  'reign': 'Reinado',
  'reigns': 'reina',
  'king': 'rei',
  'kings': 'reis',
  'queen': 'rainha',
  'prince': 'príncipe',
  'prophet': 'profeta',
  'prophets': 'profetas',
  'prophecy': 'Profecia',
  'prophecies': 'Profecias',
  'priest': 'sacerdote',
  'priests': 'sacerdotes',
  'judge': 'juiz',
  'judges': 'juízes',
  'apostle': 'apóstolo',
  'apostles': 'apóstolos',
  'disciple': 'discípulo',
  'disciples': 'discípulos',
  'lord': 'Senhor',
  'angel': 'anjo',
  'angels': 'anjos',
  'spirit': 'Espírito',
  'holy': 'Santo',
  'temple': 'Templo',
  'tabernacle': 'Tabernáculo',
  'ark': 'Arca',
  'covenant': 'Aliança',
  'law': 'Lei',
  'altar': 'Altar',
  'sacrifice': 'Sacrifício',
  'offering': 'Oferta',
  'prayer': 'Oração',
  'song': 'Cântico',
  'psalm': 'Salmo',
  'dream': 'Sonho',
  'dreams': 'Sonhos',
  'vision': 'Visão',
  'visions': 'Visões',
  'blessing': 'Bênção',
  'curse': 'Maldição',
  'miracle': 'Milagre',
  'miracles': 'Milagres',
  'healing': 'Cura',
  'heals': 'cura',
  'healed': 'curado',
  'parable': 'Parábola',
  'sermon': 'Sermão',
  'ministry': 'Ministério',
  'mission': 'Missão',
  'missionary': 'missionária',
  'journey': 'Viagem',
  'journeys': 'Viagens',
  'voyage': 'Viagem',
  'battle': 'Batalha',
  'war': 'Guerra',
  'siege': 'Cerco',
  'conquest': 'Conquista',
  'capture': 'Captura',
  'captured': 'capturado',
  'captures': 'conquista',
  'defeat': 'Derrota',
  'defeats': 'derrota',
  'victory': 'Vitória',
  'fall': 'Queda',
  'destruction': 'Destruição',
  'destroys': 'destrói',
  'rebellion': 'Rebelião',
  'revolt': 'Revolta',
  'exile': 'Exílio',
  'captivity': 'Cativeiro',
  'return': 'Retorno',
  'returns': 'retorna',
  'flees': 'foge',
  'flight': 'Fuga',
  'escape': 'Fuga',
  'enters': 'entra em',
  'leaves': 'deixa',
  'visits': 'visita',
  'meets': 'encontra',
  'marries': 'casa-se com',
  'marriage': 'Casamento',
  'wedding': 'Bodas',
  'anointed': 'ungido',
  'anoints': 'unge',
  'crowned': 'coroado',
  'becomes': 'torna-se',
  'builds': 'constrói',
  'building': 'Construção',
  'rebuilds': 'reconstrói',
  'rebuilding': 'Reconstrução',
  'dedication': 'Dedicação',
  'reform': 'Reforma',
  'reforms': 'Reformas',
  'call': 'Chamado',
  'calling': 'Chamado',
  'called': 'chamado',
  'chosen': 'escolhido',
  'trial': 'Julgamento',
  'arrest': 'Prisão',
  'arrested': 'preso',
  'prison': 'prisão',
  'imprisoned': 'preso',
  'killed': 'morto',
  'kills': 'mata',
  'slays': 'mata',
  'murder': 'assassinato',
  'sin': 'Pecado',
  'repentance': 'Arrependimento',
  'judgment': 'Juízo',
  'plague': 'Praga',
  'plagues': 'Pragas',
  'famine': 'Fome',
  'flood': 'Dilúvio',
  'fire': 'Fogo',
  'water': 'Água',
  'sea': 'Mar',
  'river': 'Rio',
  'mount': 'Monte',
  'mountain': 'Monte',
  'wilderness': 'Deserto',
  'desert': 'Deserto',
  'land': 'Terra',
  'city': 'Cidade',
  'wall': 'Muro',
  'walls': 'Muros',
  'gate': 'Porta',
  'house': 'Casa',
  'palace': 'Palácio',
  'throne': 'Trono',
  'kingdom': 'Reino',
  'tribes': 'Tribos',
  'tribe': 'Tribo',
  'israelites': 'israelitas',
  'philistines': 'filisteus',
  'egyptians': 'egípcios',
  'babylonians': 'babilônios',
  'assyrians': 'assírios',
  'syrians': 'sírios',
  'moabites': 'moabitas',
  'ammonites': 'amonitas',
  'edomites': 'edomitas',
  'midianites': 'midianitas',
  'amalekites': 'amalequitas',
  'canaanites': 'cananeus',
  'romans': 'romanos',
  'jews': 'judeus',
  'gentiles': 'gentios',
  'church': 'Igreja',
  'letter': 'Carta',
  'letters': 'Cartas',
  'epistle': 'Epístola',
  'book': 'Livro',
  'gospel': 'Evangelho',
  'first': '1ª',
  'second': '2ª',
  'third': '3ª',
  'fourth': '4ª',
  'final': 'final',
  'great': 'grande',
  'new': 'novo',
  'old': 'antigo',
  'son': 'filho',
  'sons': 'filhos',
  'daughter': 'filha',
  'daughters': 'filhas',
  'wife': 'esposa',
  'brother': 'irmão',
  'brothers': 'irmãos',
  'sister': 'irmã',
  'father': 'pai',
  'mother': 'mãe',
  'people': 'povo',
  'army': 'exército',
  'feast': 'Festa',
  'festival': 'Festa',
  'passover': 'Páscoa',
  'sabbath': 'Sábado',
  'years': 'anos',
  'year': 'ano',
  'days': 'dias',
  'day': 'dia',
  'months': 'meses',
  'month': 'mês',
  'week': 'semana',
  'weeks': 'semanas'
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

export function translateEventDuration(rawDuration) {
  const clean = String(rawDuration || '').trim();
  if (!clean) return '';

  // Formato ISO-8601 (ex.: "P40Y", "P1Y6M", "P7D", "P3W", "PT3H")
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

  // Formato abreviado (ex.: "40Y", "6M", "7D")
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

  // Formato textual em inglês
  return clean
    .replace(/\byears?\b/gi, (m) => (/s$/i.test(m) ? 'anos' : 'ano'))
    .replace(/\bmonths?\b/gi, (m) => (/s$/i.test(m) ? 'meses' : 'mês'))
    .replace(/\bweeks?\b/gi, (m) => (/s$/i.test(m) ? 'semanas' : 'semana'))
    .replace(/\bdays?\b/gi, (m) => (/s$/i.test(m) ? 'dias' : 'dia'))
    .replace(/\bhours?\b/gi, (m) => (/s$/i.test(m) ? 'horas' : 'hora'))
    .replace(/\babout\b/gi, 'cerca de')
    .replace(/\bapprox\.?\b/gi, 'aprox.');
}

function translateEntityOrPhrase(raw, preferPlace = false) {
  const clean = String(raw || '').trim().replace(/^the\s+/i, '');
  if (!clean) return '';

  const low = clean.toLowerCase();
  if (EXACT_EVENT_MAP[low]) return EXACT_EVENT_MAP[low];

  if (/\s+and\s+/i.test(clean)) {
    const parts = clean.split(/\s+and\s+/i).map((p) => translateEntityOrPhrase(p, preferPlace));
    return parts.join(' e ');
  }

  if (preferPlace) {
    const pl = translatePlaceName(clean);
    if (pl && pl.toLowerCase() !== low) return pl;
  }

  const ps = translatePersonName(clean);
  if (ps && ps.toLowerCase() !== low) return ps;

  if (!preferPlace) {
    const pl = translatePlaceName(clean);
    if (pl && pl.toLowerCase() !== low) return pl;
  }

  return translateFallbackTokens(clean);
}

function translateFallbackTokens(rawTitle) {
  const words = String(rawTitle || '').trim().split(/\s+/);
  const out = [];

  for (let i = 0; i < words.length; i++) {
    const tok = words[i];
    const m = /^([^A-Za-z0-9]*)([A-Za-z0-9'-]+)([^A-Za-z0-9]*)$/.exec(tok);
    if (!m) {
      out.push(tok);
      continue;
    }

    const [, lead, core, trail] = m;
    const low = core.toLowerCase();

    if (Object.prototype.hasOwnProperty.call(WORD_GLOSSARY, low)) {
      const mapped = WORD_GLOSSARY[low];
      if (mapped) {
        const finalWord = i === 0
          ? mapped.charAt(0).toUpperCase() + mapped.slice(1)
          : mapped;
        out.push(`${lead}${finalWord}${trail}`);
      }
      continue;
    }

    // Possessivos (ex.: "David's" -> "de Davi")
    if (/^[A-Z][a-zA-Z-]+'s$/.test(core)) {
      const base = core.slice(0, -2);
      const ptBase = translatePersonName(base) || base;
      out.push(`${lead}de ${ptBase}${trail}`);
      continue;
    }

    // Nomes próprios capitalizados (pessoas ou lugares)
    if (/^[A-Z]/.test(core)) {
      const ptPerson = translatePersonName(core);
      const ptPlace = translatePlaceName(core);
      const chosen = (ptPlace && ptPlace.toLowerCase() !== low)
        ? ptPlace
        : (ptPerson || core);
      out.push(`${lead}${chosen}${trail}`);
      continue;
    }

    out.push(tok);
  }

  const joined = out.join(' ').replace(/\s+/g, ' ').trim();
  return joined ? joined.charAt(0).toUpperCase() + joined.slice(1) : rawTitle;
}

/**
 * Traduz o título de um evento do Theographic Bible Metadata para o português bíblico.
 */
export function translateEventTitle(rawTitle) {
  const clean = String(rawTitle || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  if (translatedTitleCache.has(clean)) {
    return translatedTitleCache.get(clean);
  }

  const low = clean.toLowerCase();
  let result = '';

  if (EXACT_EVENT_MAP[low]) {
    result = EXACT_EVENT_MAP[low];
  } else {
    let m;
    if ((m = /^(?:The\s+)?Birth of (.+)$/i.exec(clean))) {
      result = `Nascimento de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Death of (.+)$/i.exec(clean))) {
      result = `Morte de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Reign of (.+)$/i.exec(clean))) {
      result = `Reinado de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Prophecies of (.+)$/i.exec(clean))) {
      result = `Profecias de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Prophecy of (.+)$/i.exec(clean))) {
      result = `Profecia de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Ministry of (.+)$/i.exec(clean))) {
      result = `Ministério de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Call(?:ing)? of (.+)$/i.exec(clean))) {
      result = `Chamado de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Marriage of (.+?) and (.+)$/i.exec(clean))) {
      result = `Casamento de ${translateEntityOrPhrase(m[1], false)} e ${translateEntityOrPhrase(m[2], false)}`;
    } else if ((m = /^(?:The\s+)?Fall of (.+)$/i.exec(clean))) {
      result = `Queda de ${translateEntityOrPhrase(m[1], true)}`;
    } else if ((m = /^(?:The\s+)?Destruction of (.+)$/i.exec(clean))) {
      result = `Destruição de ${translateEntityOrPhrase(m[1], true)}`;
    } else if ((m = /^(?:The\s+)?Conquest of (.+)$/i.exec(clean))) {
      result = `Conquista de ${translateEntityOrPhrase(m[1], true)}`;
    } else if ((m = /^(?:The\s+)?Capture of (.+)$/i.exec(clean))) {
      result = `Tomada de ${translateEntityOrPhrase(m[1], true)}`;
    } else if ((m = /^(?:The\s+)?Siege of (.+)$/i.exec(clean))) {
      result = `Cerco de ${translateEntityOrPhrase(m[1], true)}`;
    } else if ((m = /^(?:The\s+)?Battle (?:of|at) (.+)$/i.exec(clean))) {
      result = `Batalha de ${translateEntityOrPhrase(m[1], true)}`;
    } else if ((m = /^(?:The\s+)?Healing of (.+)$/i.exec(clean))) {
      result = `Cura de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Parable of (?:the\s+)?(.+)$/i.exec(clean))) {
      result = `Parábola: ${translateFallbackTokens(m[1])}`;
    } else if ((m = /^(.+?) becomes king of (.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} torna-se rei de ${translateEntityOrPhrase(m[2], true)}`;
    } else if ((m = /^(.+?) becomes king$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} torna-se rei`;
    } else if ((m = /^(.+?) dies$/i.exec(clean))) {
      result = `Morte de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(.+?) (?:is )?born$/i.exec(clean))) {
      result = `Nascimento de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(.+?) marries (.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} casa-se com ${translateEntityOrPhrase(m[2], false)}`;
    } else if ((m = /^(.+?) flees to (.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} foge para ${translateEntityOrPhrase(m[2], true)}`;
    } else if ((m = /^(.+?) returns to (.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} retorna a ${translateEntityOrPhrase(m[2], true)}`;
    } else if ((m = /^(.+?)'s\s+(Trial|Vision|Dream|Prayer|Song|Covenant|Blessing|Sin|Rebellion|Journey|Ministry|Reform|Reign|Conversion|Victory|Death|Birth)$/i.exec(clean))) {
      const nounMap = {
        trial: 'Provação',
        vision: 'Visão',
        dream: 'Sonho',
        prayer: 'Oração',
        song: 'Cântico',
        covenant: 'Aliança',
        blessing: 'Bênção',
        sin: 'Pecado',
        rebellion: 'Rebelião',
        journey: 'Viagem',
        ministry: 'Ministério',
        reform: 'Reforma',
        reign: 'Reinado',
        conversion: 'Conversão',
        victory: 'Vitória',
        death: 'Morte',
        birth: 'Nascimento'
      };
      const ptNoun = nounMap[m[2].toLowerCase()] || m[2];
      result = `${ptNoun} de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:Paul|Peter|John|James|Jude)'s (?:First |Second |Third )?(?:Letter|Epistle) to (.+)$/i.exec(clean))) {
      result = translateFallbackTokens(clean);
    } else {
      result = translateFallbackTokens(clean);
    }
  }

  translatedTitleCache.set(clean, result);
  return result;
}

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

// Nomes próprios, livros bíblicos e lugares que nunca devem passar pelo transliterador hebraico
const PROPER_NOUN_MAP = {
  'god': 'Deus', 'jesus': 'Jesus', 'christ': 'Cristo', 'messiah': 'Messias',
  'holy spirit': 'Espírito Santo', 'the holy spirit': 'Espírito Santo',
  'spirit of god': 'Espírito de Deus', 'angel of the lord': 'Anjo do Senhor',
  'satan': 'Satanás', 'devil': 'Diabo',
  'adam': 'Adão', 'eve': 'Eva', 'cain': 'Caim', 'abel': 'Abel', 'seth': 'Sete',
  'enosh': 'Enos', 'enos': 'Enos', 'kenan': 'Cainã', 'cainan': 'Cainã',
  'mahalalel': 'Maalalel', 'mahlalel': 'Maalalel', 'mahalaleel': 'Maalalel',
  'jared': 'Jarede', 'enoch': 'Enoque', 'methuselah': 'Matusalém', 'lamech': 'Lameque',
  'noah': 'Noé', 'shem': 'Sem', 'ham': 'Cam', 'japheth': 'Jafé', 'nimrod': 'Ninrode',
  'abram': 'Abrão', 'abraham': 'Abraão', 'sarai': 'Sarai', 'sarah': 'Sara',
  'lot': 'Ló', 'hagar': 'Agar', 'ishmael': 'Ismael', 'isaac': 'Isaque', 'rebekah': 'Rebeca',
  'esau': 'Esaú', 'jacob': 'Jacó', 'leah': 'Lia', 'rachel': 'Raquel', 'joseph': 'José',
  'benjamin': 'Benjamim', 'judah': 'Judá', 'levi': 'Levi', 'job': 'Jó',
  'pharaoh': 'Faraó', 'moses': 'Moisés', 'aaron': 'Arão', 'miriam': 'Miriã',
  'joshua': 'Josué', 'caleb': 'Calebe', 'rahab': 'Raabe', 'achan': 'Acã',
  'othniel': 'Otniel', 'ehud': 'Eúde', 'deborah': 'Débora', 'barak': 'Baraque',
  'gideon': 'Gideão', 'jephthah': 'Jefté', 'samson': 'Sansão', 'delilah': 'Dalila',
  'ruth': 'Rute', 'boaz': 'Boaz', 'naomi': 'Noemi', 'eli': 'Eli', 'hannah': 'Ana',
  'samuel': 'Samuel', 'saul': 'Saul', 'jonathan': 'Jônatas', 'david': 'Davi',
  'goliath': 'Golias', 'bathsheba': 'Bate-Seba', 'absalom': 'Absalão', 'solomon': 'Salomão',
  'rehoboam': 'Roboão', 'jeroboam': 'Jeroboão', 'ahab': 'Acabe', 'jezebel': 'Jezabel',
  'elijah': 'Elias', 'elisha': 'Eliseu', 'naaman': 'Naamã', 'jehu': 'Jeú',
  'hezekiah': 'Ezequias', 'manasseh': 'Manassés', 'josiah': 'Josias',
  'nebuchadnezzar': 'Nabucodonosor', 'belshazzar': 'Belsazar', 'cyrus': 'Ciro', 'darius': 'Dario',
  'artaxerxes': 'Artaxerxes', 'ahasuerus': 'Assuero', 'xerxes': 'Xerxes',
  'ezra': 'Esdras', 'nehemiah': 'Neemias', 'esther': 'Ester', 'mordecai': 'Mardoqueu', 'haman': 'Hamã',
  'isaiah': 'Isaías', 'jeremiah': 'Jeremias', 'ezekiel': 'Ezequiel', 'daniel': 'Daniel',
  'hosea': 'Oseias', 'joel': 'Joel', 'amos': 'Amós', 'obadiah': 'Obadias', 'jonah': 'Jonas',
  'micah': 'Miqueias', 'nahum': 'Naum', 'habakkuk': 'Habacuque', 'zephaniah': 'Sofonias',
  'haggai': 'Ageu', 'zechariah': 'Zacarias', 'malachi': 'Malaquias',
  'mary': 'Maria', 'martha': 'Marta', 'lazarus': 'Lázaro', 'elizabeth': 'Isabel',
  'john': 'João', 'peter': 'Pedro', 'simon': 'Simão', 'andrew': 'André',
  'james': 'Tiago', 'philip': 'Filipe', 'bartholomew': 'Bartolomeu', 'nathanael': 'Natanael',
  'matthew': 'Mateus', 'thomas': 'Tomé', 'judas': 'Judas', 'jude': 'Judas',
  'matthias': 'Matias', 'stephen': 'Estêvão', 'paul': 'Paulo', 'barnabas': 'Barnabé',
  'silas': 'Silas', 'timothy': 'Timóteo', 'titus': 'Tito', 'luke': 'Lucas', 'mark': 'Marcos',
  'cornelius': 'Cornélio', 'ananias': 'Ananias', 'sapphira': 'Safira', 'gamaliel': 'Gamaliel',
  'apollos': 'Apolo', 'aquila': 'Áquila', 'priscilla': 'Priscila', 'lydia': 'Lídia',
  'dorcas': 'Dorcas', 'tabitha': 'Tabita', 'aeneas': 'Eneias', 'eutychus': 'Êutico',
  'philemon': 'Filemom', 'onesimus': 'Onésimo', 'demetrius': 'Demétrio', 'gallio': 'Gálio',
  'herod': 'Herodes', 'pilate': 'Pilatos', 'caiaphas': 'Caifás', 'barabbas': 'Barrabás',
  'nicodemus': 'Nicodemos', 'zacchaeus': 'Zaqueu', 'caesar': 'César', 'augustus': 'Augusto',
  'tiberius': 'Tibério', 'claudius': 'Cláudio', 'nero': 'Nero',
  'felix': 'Félix', 'festus': 'Festo', 'agrippa': 'Agripa', 'bernice': 'Berenice',
  'pentecost': 'Pentecostes', 'passover': 'Páscoa', 'sabbath': 'Sábado',
  // Lugares e regiões (AT + NT)
  'jerusalem': 'Jerusalém', 'bethlehem': 'Belém', 'nazareth': 'Nazaré', 'capernaum': 'Cafarnaum',
  'bethany': 'Betânia', 'jericho': 'Jericó', 'emmaus': 'Emaús', 'cana': 'Caná',
  'galilee': 'Galileia', 'judea': 'Judeia', 'judaea': 'Judeia', 'samaria': 'Samaria',
  'israel': 'Israel', 'canaan': 'Canaã', 'egypt': 'Egito', 'sinai': 'Sinai', 'midian': 'Midiã',
  'moab': 'Moabe', 'edom': 'Edom', 'ammon': 'Amom', 'philistia': 'Filístia',
  'babylon': 'Babilônia', 'assyria': 'Assíria', 'nineveh': 'Nínive', 'persia': 'Pérsia',
  'syria': 'Síria', 'damascus': 'Damasco', 'antioch': 'Antioquia', 'tarsus': 'Tarso',
  'caesarea': 'Cesareia', 'joppa': 'Jope', 'lydda': 'Lida', 'tyre': 'Tiro', 'sidon': 'Sidom',
  'cyprus': 'Chipre', 'crete': 'Creta', 'malta': 'Malta', 'patmos': 'Patmos',
  'macedonia': 'Macedônia', 'greece': 'Grécia', 'achaia': 'Acaia', 'rome': 'Roma',
  'italy': 'Itália', 'spain': 'Espanha', 'asia': 'Ásia', 'galatia': 'Galácia',
  'phrygia': 'Frígia', 'pamphylia': 'Panfília', 'pisidia': 'Pisídia', 'cilicia': 'Cilícia',
  'lycaonia': 'Licaônia', 'mysia': 'Mísia', 'bithynia': 'Bitínia', 'cappadocia': 'Capadócia',
  'pontus': 'Ponto', 'troas': 'Trôade', 'philippi': 'Filipos', 'thessalonica': 'Tessalônica',
  'berea': 'Bereia', 'beroea': 'Bereia', 'athens': 'Atenas', 'corinth': 'Corinto',
  'ephesus': 'Éfeso', 'miletus': 'Mileto', 'lystra': 'Listra', 'derbe': 'Derbe',
  'iconium': 'Icônio', 'perga': 'Perge', 'colossae': 'Colossos', 'laodicea': 'Laodiceia',
  'smyrna': 'Esmirna', 'pergamum': 'Pérgamo', 'thyatira': 'Tiatira', 'sardis': 'Sardes',
  'philadelphia': 'Filadélfia', 'jordan': 'Jordão', 'euphrates': 'Eufrates', 'nile': 'Nilo',
  'sodom': 'Sodoma', 'gomorrah': 'Gomorra', 'hebron': 'Hebrom', 'bethel': 'Betel',
  'shechem': 'Siquém', 'shiloh': 'Siló', 'beersheba': 'Berseba', 'megiddo': 'Megido',
  'gethsemane': 'Getsêmani', 'golgotha': 'Gólgota', 'calvary': 'Calvário',
  // Livros epistolares
  'romans': 'Romanos', 'corinthians': 'Coríntios', 'galatians': 'Gálatas',
  'ephesians': 'Efésios', 'philippians': 'Filipenses', 'colossians': 'Colossenses',
  'thessalonians': 'Tessalonicenses', 'hebrews': 'Hebreus', 'revelation': 'Apocalipse',
  'genesis': 'Gênesis', 'exodus': 'Êxodo', 'leviticus': 'Levítico', 'numbers': 'Números',
  'deuteronomy': 'Deuteronômio', 'psalms': 'Salmos', 'proverbs': 'Provérbios',
  'ecclesiastes': 'Eclesiastes', 'lamentations': 'Lamentações', 'acts': 'Atos'
};

// Eventos exatos mais frequentes no Theographic (AT, Evangelhos, Atos, Cartas e Apocalipse)
const EXACT_EVENT_MAP = {
  'creation': 'A Criação',
  'the creation': 'A Criação',
  'creation of all things': 'Criação de todas as coisas',
  'creation of the world': 'Criação do Mundo',
  'creation of adam and eve': 'Criação de Adão e Eva',
  'the fall': 'A Queda da Humanidade',
  'the fall of man': 'A Queda da Humanidade',
  'fall of man': 'A Queda da Humanidade',
  'cain kills abel': 'Caim mata Abel',
  'god curses cain': 'Deus amaldiçoa Caim',
  'the flood': 'O Dilúvio',
  'noah and the flood': 'Noé e o Dilúvio',
  'the great flood': 'O Grande Dilúvio',
  'flood begins': 'Início do Dilúvio',
  'flood ends': 'Fim do Dilúvio',
  'tower of babel': 'A Torre de Babel',
  'the tower of babel': 'A Torre de Babel',
  'call of abram': 'Chamado de Abrão',
  'call of abraham': 'Chamado de Abraão',
  'sodom and gomorrah': 'Sodoma e Gomorra',
  'sodom and gomorrah destroyed': 'Destruição de Sodoma e Gomorra',
  'destruction of sodom and gomorrah': 'Destruição de Sodoma e Gomorra',
  'binding of isaac': 'Sacrifício de Isaque (Moriá)',
  'sacrifice of isaac': 'Sacrifício de Isaque',
  'jacob\'s ladder': 'A Escada de Jacó em Betel',
  'jacob\'s dream': 'O Sonho de Jacó em Betel',
  'jacob wrestles with god': 'Jacó luta com Deus em Peniel',
  'joseph sold into slavery': 'José é vendido como escravo',
  'joseph sold into egypt': 'José é vendido ao Egito',
  'job\'s trial': 'A Provação de Jó',
  'moses flees pharaoh': 'Moisés foge de Faraó',
  'moses flees to midian': 'Moisés foge para Midiã',
  'the burning bush': 'A Sarça Ardente',
  'ten plagues': 'As Dez Pragas do Egito',
  'the ten plagues': 'As Dez Pragas do Egito',
  'exodus from egypt': 'Êxodo do Egito',
  'the exodus': 'O Êxodo do Egito',
  'crossing the red sea': 'Travessia do Mar Vermelho',
  'wilderness wanderings': 'Peregrinação no Deserto',
  'wandering in the wilderness': 'Peregrinação no Deserto',
  'ten commandments': 'Os Dez Mandamentos',
  'ten commandments given': 'Entrega dos Dez Mandamentos',
  'the ten commandments given': 'Entrega dos Dez Mandamentos',
  'the golden calf': 'O Bezerro de Ouro',
  'golden calf': 'O Bezerro de Ouro',
  'tabernacle built': 'Construção do Tabernáculo',
  'building the tabernacle': 'Construção do Tabernáculo',
  'crossing jordan into canaan': 'Travessia do Jordão para Canaã',
  'crossing the jordan into canaan': 'Travessia do Jordão para Canaã',
  'war with canaanites': 'Guerra contra os cananeus',
  'war with the canaanites': 'Guerra contra os cananeus',
  'dividing the land': 'Divisão da Terra',
  'division of the land': 'Divisão da Terra entre as Tribos',
  'fall of jericho': 'Queda de Jericó',
  'david and goliath': 'Davi e Golias',
  'reign of saul': 'Reinado de Saul',
  'reign of david': 'Reinado de Davi',
  'reign of solomon': 'Reinado de Salomão',
  'temple built': 'Construção do Templo',
  'solomon\'s temple built': 'Construção do Templo de Salomão',
  'temple destroyed': 'Destruição do Templo',
  'the kingdom divides': 'Divisão do Reino',
  'kingdom divided': 'Divisão do Reino',
  'fall of samaria': 'Queda de Samaria',
  'fall of israel': 'Queda de Israel',
  'fall of jerusalem': 'Queda de Jerusalém',
  'babylonian exile': 'Exílio Babilônico',
  'babylonian captivity': 'Cativeiro Babilônico',
  'return from exile': 'Retorno do Exílio',
  'second temple built': 'Construção do Segundo Templo',
  'second temple dedicated': 'Dedicação do Segundo Templo',
  'birth of jesus': 'Nascimento de Jesus',
  'baptism of jesus': 'Batismo de Jesus',
  'temptation of jesus': 'Tentação de Jesus no Deserto',
  'sermon on the mount': 'Sermão do Monte',
  'the transfiguration': 'A Transfiguração',
  'transfiguration': 'A Transfiguração',
  'holy week': 'Semana da Paixão',
  'triumphal entry': 'Entrada Triunfal em Jerusalém',
  'the last supper': 'A Última Ceia',
  'last supper': 'A Última Ceia',
  'crucifixion': 'Crucificação de Jesus',
  'crucifixion of jesus': 'Crucificação de Jesus',
  'the resurrection': 'A Ressurreição de Jesus',
  'resurrection': 'A Ressurreição de Jesus',
  'resurrection of jesus': 'Ressurreição de Jesus',
  'the great commission': 'A Grande Comissão',
  'great commission': 'A Grande Comissão',
  'the ascension': 'A Ascensão de Jesus',
  'ascension': 'A Ascensão de Jesus',
  'jesus ascends to heaven': 'Ascensão de Jesus ao céu',
  // Atos e Igreja Primitiva (incluindo todos os títulos vistos no print e similares)
  'holy spirit is promised': 'Promessa do Espírito Santo',
  'the holy spirit is promised': 'Promessa do Espírito Santo',
  'holy spirit comes': 'Vinda do Espírito Santo',
  'the holy spirit comes': 'Vinda do Espírito Santo',
  'day of pentecost': 'Dia de Pentecostes',
  'pentecost': 'Pentecostes',
  'matthias replaces judas': 'Matias substitui Judas',
  'peter preaches at pentecost': 'Pedro prega no Pentecostes',
  'church grows': 'A Igreja cresce',
  'the church grows': 'A Igreja cresce',
  'lame man healed': 'Cura do homem coxo',
  'healing of the lame man': 'Cura do homem coxo',
  'peter preaches at solomon\'s portico': 'Pedro prega no Pórtico de Salomão',
  'peter preaches in solomon\'s portico': 'Pedro prega no Pórtico de Salomão',
  'peter and john arrested': 'Prisão de Pedro e João',
  'ananias and sapphira': 'Ananias e Safira',
  'ananias and sapphira die': 'Morte de Ananias e Safira',
  'seven deacons chosen': 'Escolha dos sete diáconos',
  'stoning of stephen': 'Apedrejamento de Estêvão',
  'martyrdom of stephen': 'Martírio de Estêvão',
  'conversion of saul': 'Conversão de Saulo (Paulo)',
  'conversion of paul': 'Conversão de Paulo',
  'jerusalem council': 'Concílio de Jerusalém',
  'council of jerusalem': 'Concílio de Jerusalém',
  'paul\'s first missionary journey': '1ª Viagem Missionária de Paulo',
  'paul\'s second missionary journey': '2ª Viagem Missionária de Paulo',
  'paul\'s third missionary journey': '3ª Viagem Missionária de Paulo',
  'mission to macedonia and greece': 'Missão na Macedônia e Grécia',
  'plot to kill paul': 'Conspiração para matar Paulo',
  'paul sent to felix': 'Paulo é enviado a Félix',
  'paul appeals to caesar': 'Paulo apela para César',
  'agrippa and bernice meet festus': 'Agripa e Berenice encontram Festo',
  'paul goes before agrippa': 'Paulo comparece diante de Agripa',
  'voyage to rome begins': 'Início da viagem para Roma',
  'paul\'s voyage to rome': 'Viagem de Paulo a Roma',
  'voyage to rome': 'Viagem a Roma',
  'paul is shipwrecked by storm': 'Paulo sofre naufrágio em tempestade',
  'paul is shipwrecked by a storm': 'Paulo sofre naufrágio em tempestade',
  'paul stays in malta': 'Paulo permanece em Malta',
  'paul arrives in rome': 'Paulo chega a Roma',
  'paul\'s 1st roman imprisonment': '1ª Prisão de Paulo em Roma',
  'paul\'s first roman imprisonment': '1ª Prisão de Paulo em Roma',
  'paul\'s 2nd roman imprisonment': '2ª Prisão de Paulo em Roma',
  'paul\'s second roman imprisonment': '2ª Prisão de Paulo em Roma',
  'paul in rome': 'Paulo em Roma',
  'john on patmos': 'João na Ilha de Patmos',
  'revelation to john': 'Apocalipse revelado a João'
};

// Substituições de expressões compostas ANTES da tradução palavra por palavra
const PHRASE_REPLACEMENTS = [
  [/\b(?:the\s+)?holy\s+spirit\b/gi, 'Espírito Santo'],
  [/\b(?:the\s+)?high\s+priest\b/gi, 'Sumo Sacerdote'],
  [/\bchief\s+priests\b/gi, 'principais sacerdotes'],
  [/\bsolomon['’]s\s+portico\b/gi, 'Pórtico de Salomão'],
  [/\b(?:the\s+)?promised\s+land\b/gi, 'Terra Prometida'],
  [/\b(?:the\s+)?red\s+sea\b/gi, 'Mar Vermelho'],
  [/\b(?:the\s+)?dead\s+sea\b/gi, 'Mar Morto'],
  [/\b(?:the\s+)?sea\s+of\s+galilee\b/gi, 'Mar da Galileia'],
  [/\b(?:the\s+)?mount\s+of\s+olives\b/gi, 'Monte das Oliveiras'],
  [/\b(?:the\s+)?garden\s+of\s+eden\b/gi, 'Jardim do Éden'],
  [/\b(?:the\s+)?ark\s+of\s+the\s+covenant\b/gi, 'Arca da Aliança'],
  [/\b(?:the\s+)?ten\s+commandments\b/gi, 'Dez Mandamentos'],
  [/\b(?:the\s+)?golden\s+calf\b/gi, 'Bezerro de Ouro'],
  [/\b(?:the\s+)?bronze\s+serpent\b/gi, 'Serpente de Bronze'],
  [/\b(?:the\s+)?burning\s+bush\b/gi, 'Sarça Ardente'],
  [/\b(?:the\s+)?fiery\s+furnace\b/gi, 'Fornalha Ardente'],
  [/\b(?:the\s+)?lions['’]?\s+den\b/gi, 'Cova dos Leões'],
  [/\b(?:the\s+)?upper\s+room\b/gi, 'Cenáculo'],
  [/\b(?:the\s+)?great\s+commission\b/gi, 'Grande Comissão'],
  [/\b(?:the\s+)?last\s+supper\b/gi, 'Última Ceia'],
  [/\b(?:the\s+)?good\s+samaritan\b/gi, 'Bom Samaritano'],
  [/\b(?:the\s+)?prodigal\s+son\b/gi, 'Filho Pródigo'],
  [/\b(?:the\s+)?ethiopian\s+eunuch\b/gi, 'eunuco etíope'],
  [/\b(?:the\s+)?samaritan\s+woman\b/gi, 'mulher samaritana'],
  [/\b(?:the\s+)?roman\s+centurion\b/gi, 'centurião romano'],
  [/\b(?:the\s+)?roman\s+empire\b/gi, 'Império Romano'],
  [/\b1st\s+roman\s+imprisonment\b/gi, '1ª prisão em Roma'],
  [/\b2nd\s+roman\s+imprisonment\b/gi, '2ª prisão em Roma'],
  [/\bfirst\s+roman\s+imprisonment\b/gi, '1ª prisão em Roma'],
  [/\bsecond\s+roman\s+imprisonment\b/gi, '2ª prisão em Roma'],
  [/\broman\s+imprisonment\b/gi, 'prisão em Roma'],
  [/\b1st\s+missionary\s+journey\b/gi, '1ª viagem missionária'],
  [/\b2nd\s+missionary\s+journey\b/gi, '2ª viagem missionária'],
  [/\b3rd\s+missionary\s+journey\b/gi, '3ª viagem missionária'],
  [/\bfirst\s+missionary\s+journey\b/gi, '1ª viagem missionária'],
  [/\bsecond\s+missionary\s+journey\b/gi, '2ª viagem missionária'],
  [/\bthird\s+missionary\s+journey\b/gi, '3ª viagem missionária'],
  [/\bmissionary\s+journey\b/gi, 'viagem missionária'],
  [/\bhouse\s+arrest\b/gi, 'prisão domiciliar'],
  [/\blong\s+day\b/gi, 'dia longo'],
  [/\blost\s+sheep\b/gi, 'ovelha perdida'],
  [/\blost\s+coin\b/gi, 'dracma perdida'],
  [/\blost\s+son\b/gi, 'filho perdido'],
  [/\blost\s+tribes\b/gi, 'tribos perdidas'],
  [/\blive\s+in\b/gi, 'vive em'],
  [/\blives\s+in\b/gi, 'vive em'],
  [/\blived\s+in\b/gi, 'viveu em'],
  [/\bstays\s+in\b/gi, 'permanece em'],
  [/\bstayed\s+in\b/gi, 'permaneceu em'],
  [/\barrives\s+(?:in|at)\b/gi, 'chega a'],
  [/\barrived\s+(?:in|at)\b/gi, 'chegou a'],
  [/\bgoes\s+before\b/gi, 'comparece diante de'],
  [/\bwent\s+before\b/gi, 'compareceu diante de'],
  [/\bstands\s+before\b/gi, 'comparece diante de'],
  [/\bappears\s+before\b/gi, 'comparece diante de'],
  [/\bappeals\s+to\b/gi, 'apela para'],
  [/\bappealed\s+to\b/gi, 'apelou para'],
  [/\bis\s+shipwrecked\s+by\s+(?:a\s+)?storm\b/gi, 'sofre naufrágio em tempestade'],
  [/\bis\s+shipwrecked\b/gi, 'sofre naufrágio'],
  [/\bshipwrecked\s+at\b/gi, 'naufraga em'],
  [/\bplot\s+to\s+kill\b/gi, 'Conspiração para matar'],
  [/\bplots\s+to\s+kill\b/gi, 'conspira para matar'],
  [/\bascends\s+to\s+heaven\b/gi, 'ascende ao céu'],
  [/\bascended\s+to\s+heaven\b/gi, 'ascendeu ao céu'],
  [/\btaken\s+to\s+heaven\b/gi, 'arrebatado ao céu'],
  [/\bsent\s+to\b/gi, 'enviado a'],
  [/\bsent\s+out\b/gi, 'enviado em missão'],
  [/\bflees\s+from\b/gi, 'foge de'],
  [/\bflees\s+to\b/gi, 'foge para'],
  [/\bfled\s+from\b/gi, 'fugiu de'],
  [/\bfled\s+to\b/gi, 'fugiu para'],
  [/\benters\s+into\b/gi, 'entra em'],
  [/\benters\b/gi, 'entra em'],
  [/\breturns\s+to\b/gi, 'retorna a'],
  [/\breturned\s+to\b/gi, 'retornou a'],
  [/\bturns\s+back\b/gi, 'retrocede'],
  [/\bcomes\s+to\b/gi, 'chega a'],
  [/\bgoes\s+to\b/gi, 'vai para'],
  [/\bwent\s+to\b/gi, 'foi para'],
  [/\bpreaches\s+at\b/gi, 'prega em'],
  [/\bpreaches\s+in\b/gi, 'prega em'],
  [/\bpreached\s+at\b/gi, 'pregou em'],
  [/\bpreached\s+in\b/gi, 'pregou em'],
  [/\bteaches\s+in\b/gi, 'ensina em'],
  [/\bteaches\s+at\b/gi, 'ensina em'],
  [/\bfrom\s+the\s+dead\b/gi, 'dentre os mortos'],
  [/\ball\s+things\b/gi, 'todas as coisas'],
  [/\bliving\s+water\b/gi, 'água viva'],
  [/\bnew\s+covenant\b/gi, 'Nova Aliança'],
  [/\bold\s+covenant\b/gi, 'Antiga Aliança'],
  [/\blord['’]s\s+supper\b/gi, 'Ceia do Senhor'],
  [/\blord['’]s\s+prayer\b/gi, 'Oração do Pai-Nosso'],
  [/\bgolden\s+rule\b/gi, 'Regra Áurea'],
  [/\bsermon\s+on\s+the\s+mount\b/gi, 'Sermão do Monte'],
  [/\bday\s+of\s+atonement\b/gi, 'Dia da Expiação'],
  [/\bfeast\s+of\s+tabernacles\b/gi, 'Festa dos Tabernáculos'],
  [/\bfeast\s+of\s+booths\b/gi, 'Festa dos Tabernáculos'],
  [/\bfeast\s+of\s+weeks\b/gi, 'Festa das Semanas'],
  [/\bfeast\s+of\s+unleavened\s+bread\b/gi, 'Festa dos Pães Asmos'],
  [/\bfalse\s+prophets\b/gi, 'falsos profetas'],
  [/\bfalse\s+teachers\b/gi, 'falsos mestres'],
  [/\bevil\s+spirit\b/gi, 'espírito maligno'],
  [/\bunclean\s+spirit\b/gi, 'espírito imundo'],
  [/\bwilderness\s+wanderings\b/gi, 'Peregrinação no Deserto'],
  [/\blight\s+of\s+the\s+world\b/gi, 'Luz do Mundo'],
  [/\bsalt\s+of\s+the\s+earth\b/gi, 'Sal da Terra'],
  [/\blittle\s+children\b/gi, 'criancinhas'],
  [/\bwise\s+men\b/gi, 'magos'],
  [/\btax\s+collector\b/gi, 'cobrador de impostos'],
  [/\btax\s+collectors\b/gi, 'cobradores de impostos'],
  [/\blord\s+god\b/gi, 'Senhor Deus'],
  [/\bson\s+of\s+god\b/gi, 'Filho de Deus'],
  [/\bson\s+of\s+man\b/gi, 'Filho do Homem'],
  [/\bking\s+of\s+the\s+jews\b/gi, 'Rei dos Judeus'],
  [/\bkingdom\s+of\s+god\b/gi, 'Reino de Deus'],
  [/\bkingdom\s+of\s+heaven\b/gi, 'Reino dos Céus'],
  [/\bword\s+of\s+god\b/gi, 'Palavra de Deus'],
  [/\bchildren\s+of\s+israel\b/gi, 'filhos de Israel'],
  [/\bpeople\s+of\s+israel\b/gi, 'povo de Israel'],
  [/\blaw\s+of\s+moses\b/gi, 'Lei de Moisés'],
  [/\bbook\s+of\s+the\s+law\b/gi, 'Livro da Lei'],
  [/\bcity\s+of\s+david\b/gi, 'Cidade de Davi'],
  [/\bhouse\s+of\s+david\b/gi, 'Casa de Davi'],
  [/\btribe\s+of\s+judah\b/gi, 'Tribo de Judá'],
  [/\btribe\s+of\s+levi\b/gi, 'Tribo de Levi'],
  [/\btribe\s+of\s+benjamin\b/gi, 'Tribo de Benjamim'],
  [/\blife\s+in\s+christ\b/gi, 'vida em Cristo'],
  [/\blife\s+of\b/gi, 'Vida de'],
  [/\blifetime\s+of\b/gi, 'Vida de'],
  // Adjetivo + substantivo invertidos em inglês
  [/\blame\s+man\b/gi, 'homem coxo'],
  [/\bblind\s+man\b/gi, 'homem cego'],
  [/\bdeaf\s+man\b/gi, 'homem surdo'],
  [/\bmute\s+man\b/gi, 'homem mudo'],
  [/\bparalyzed\s+man\b/gi, 'homem paralítico'],
  [/\bdead\s+man\b/gi, 'homem morto'],
  [/\brich\s+man\b/gi, 'homem rico'],
  [/\byoung\s+man\b/gi, 'jovem'],
  [/\bpoor\s+widow\b/gi, 'viúva pobre'],
  [/\bsinful\s+woman\b/gi, 'mulher pecadora'],
  [/\bcanaanite\s+woman\b/gi, 'mulher cananeia'],
  [/\broman\s+governor\b/gi, 'governador romano'],
  [/\broman\s+citizenship\b/gi, 'cidadania romana'],
  [/\broman\s+soldiers\b/gi, 'soldados romanos'],
  [/\bjewish\s+leaders\b/gi, 'líderes judeus'],
  [/\bearly\s+church\b/gi, 'Igreja Primitiva'],
  [/\bnew\s+jerusalem\b/gi, 'Nova Jerusalém'],
  [/\bsecond\s+temple\b/gi, 'Segundo Templo'],
  [/\bfirst\s+temple\b/gi, 'Primeiro Templo'],
  [/\bnorthern\s+kingdom\b/gi, 'Reino do Norte'],
  [/\bsouthern\s+kingdom\b/gi, 'Reino do Sul'],
  [/\bunited\s+kingdom\b/gi, 'Reino Unido'],
  [/\bdivided\s+kingdom\b/gi, 'Reino Dividido']
];

// Glossário amplo de palavras inglesas comuns em eventos bíblicos (AT + NT)
const WORD_GLOSSARY = {
  // Artigos, preposições, conjunções e pronomes
  'and': 'e', 'or': 'ou', 'of': 'de', 'the': '', 'a': '', 'an': '',
  'in': 'em', 'at': 'em', 'on': 'em', 'to': 'para', 'into': 'para',
  'from': 'de', 'by': 'por', 'for': 'para', 'with': 'com', 'against': 'contra',
  'over': 'sobre', 'near': 'perto de', 'before': 'diante de', 'after': 'após',
  'during': 'durante', 'between': 'entre', 'under': 'sob', 'through': 'por meio de',
  'about': 'sobre', 'around': 'ao redor de', 'across': 'através de', 'along': 'ao longo de',
  'among': 'entre', 'without': 'sem', 'toward': 'em direção a', 'towards': 'em direção a',
  'until': 'até', 'while': 'enquanto', 'when': 'quando', 'where': 'onde',
  'who': 'que', 'which': 'que', 'that': 'que', 'because': 'porque', 'as': 'como',
  'his': 'seu', 'her': 'sua', 'their': 'seus', 'its': 'seu', 'our': 'nosso', 'my': 'meu', 'your': 'teu',
  'all': 'todos', 'both': 'ambos', 'many': 'muitos', 'some': 'alguns', 'other': 'outro', 'others': 'outros',
  'not': 'não', 'no': 'sem', 'again': 'novamente', 'back': 'de volta', 'out': 'fora', 'up': 'acima', 'down': 'abaixo',

  // Verbos auxiliares e conjugações frequentes
  'is': 'é', 'are': 'são', 'was': 'foi', 'were': 'foram', 'be': 'ser', 'been': 'sido',
  'has': 'tem', 'have': 'têm', 'had': 'teve', 'does': 'faz', 'did': 'fez', 'will': 'irá',
  'comes': 'vem', 'come': 'vem', 'came': 'veio', 'coming': 'vinda',
  'goes': 'vai', 'go': 'vai', 'went': 'foi', 'going': 'indo',
  'stays': 'permanece', 'stay': 'permanece', 'stayed': 'permaneceu',
  'remains': 'permanece', 'remained': 'permaneceu', 'waits': 'aguarda', 'waited': 'aguardou',
  'grows': 'cresce', 'grow': 'cresce', 'grew': 'cresceu', 'growth': 'crescimento',
  'spreads': 'espalha-se', 'spread': 'espalha-se', 'multiplies': 'multiplica-se', 'increases': 'aumenta',
  'replaces': 'substitui', 'replace': 'substitui', 'replaced': 'substituído',
  'succeeds': 'sucede a', 'succeeded': 'sucedeu a',
  'appeals': 'apela', 'appeal': 'apelo', 'appealed': 'apelou',
  'meets': 'encontra', 'meet': 'encontra', 'met': 'encontrou',
  'visits': 'visita', 'visit': 'visita', 'visited': 'visitou',
  'arrives': 'chega', 'arrive': 'chega', 'arrived': 'chegou', 'arrival': 'chegada',
  'departs': 'parte', 'depart': 'parte', 'departed': 'partiu', 'departure': 'partida',
  'leaves': 'deixa', 'leave': 'deixa', 'left': 'deixou',
  'enters': 'entra', 'enter': 'entra', 'entered': 'entrou', 'entry': 'entrada',
  'returns': 'retorna', 'return': 'retorno', 'returned': 'retornou',
  'travels': 'viaja', 'travel': 'viagem', 'traveled': 'viajou',
  'sails': 'navega', 'sail': 'navega', 'sailed': 'navegou',
  'walks': 'anda', 'walk': 'anda', 'walked': 'andou',
  'stands': 'permanece', 'stand': 'fica', 'stood': 'ficou',
  'falls': 'cai', 'fall': 'queda', 'fell': 'caiu',
  'rises': 'levanta-se', 'rise': 'ascensão', 'rose': 'levantou-se',
  'ascends': 'ascende', 'ascend': 'ascende', 'ascended': 'ascendeu', 'ascension': 'ascensão',
  'descends': 'desce', 'descend': 'desce', 'descended': 'desceu',
  'flee': 'foge', 'flees': 'foge', 'fled': 'fugiu', 'flight': 'fuga',
  'escape': 'fuga', 'escapes': 'escapa', 'escaped': 'escapou',
  'hides': 'esconde-se', 'hide': 'esconde-se', 'hid': 'escondeu-se',
  'leads': 'conduz', 'lead': 'conduz', 'led': 'conduziu',
  'guides': 'guia', 'guided': 'guiado', 'follows': 'segue', 'followed': 'seguiu',
  'brings': 'traz', 'bring': 'traz', 'brought': 'trazido',
  'takes': 'toma', 'take': 'toma', 'took': 'tomou', 'taken': 'levado',
  'gives': 'entrega', 'give': 'dá', 'gave': 'deu', 'given': 'entregue', 'giving': 'entrega',
  'receives': 'recebe', 'receive': 'recebe', 'received': 'recebido',
  'makes': 'faz', 'make': 'faz', 'made': 'feito',
  'creates': 'cria', 'create': 'cria', 'created': 'criado', 'creation': 'criação',
  'builds': 'constrói', 'build': 'constrói', 'built': 'construído', 'building': 'construção',
  'rebuilds': 'reconstrói', 'rebuild': 'reconstrói', 'rebuilt': 'reconstruído', 'rebuilding': 'reconstrução',
  'destroys': 'destrói', 'destroy': 'destrói', 'destroyed': 'destruído', 'destruction': 'destruição',
  'breaks': 'quebra', 'broke': 'quebrou', 'broken': 'quebrado',
  'burns': 'queima', 'burned': 'queimado', 'burnt': 'queimado',
  'kill': 'matar', 'kills': 'mata', 'killed': 'morto',
  'slay': 'matar', 'slays': 'mata', 'slew': 'matou', 'slain': 'morto',
  'murder': 'assassinato', 'murders': 'assassina', 'murdered': 'assassinado', 'assassination': 'assassinato', 'assassinated': 'assassinado',
  'beheads': 'decapita', 'beheaded': 'decapitado', 'executes': 'executa', 'executed': 'executado',
  'stones': 'apedreja', 'stoned': 'apedrejado', 'stoning': 'apedrejamento',
  'crucifies': 'crucifica', 'crucified': 'crucificado', 'crucifixion': 'crucificação',
  'dies': 'morre', 'die': 'morre', 'died': 'morreu', 'death': 'morte',
  'buries': 'sepulta', 'buried': 'sepultado', 'burial': 'sepultamento',
  'raises': 'ressuscita', 'raise': 'ressuscita', 'raised': 'ressuscitado', 'raising': 'ressurreição', 'resurrection': 'ressurreição',
  'heals': 'cura', 'heal': 'curar', 'healed': 'curado', 'healing': 'cura',
  'saves': 'salva', 'save': 'salvar', 'saved': 'salvo', 'salvation': 'salvação',
  'rescues': 'resgata', 'rescue': 'resgate', 'rescued': 'resgatado',
  'delivers': 'liberta', 'deliver': 'libertar', 'delivered': 'libertado', 'deliverance': 'libertação',
  'frees': 'liberta', 'freed': 'libertado', 'releases': 'solta', 'released': 'solto',
  'helps': 'ajuda', 'helped': 'ajudado', 'protects': 'protege', 'protected': 'protegido',
  'fights': 'luta', 'fought': 'lutou', 'wrestles': 'luta',
  'attacks': 'ataca', 'attack': 'ataque', 'attacked': 'atacado',
  'invades': 'invade', 'invaded': 'invadido', 'invasion': 'invasão',
  'besieges': 'cerca', 'besieged': 'cercado', 'siege': 'cerco',
  'conquers': 'conquista', 'conquered': 'conquistado', 'conquest': 'conquista',
  'captures': 'conquista', 'capture': 'captura', 'captured': 'capturado',
  'defeats': 'derrota', 'defeat': 'derrota', 'defeated': 'derrotado',
  'overthrows': 'derruba', 'overthrown': 'derrubado',
  'rebels': 'rebela-se', 'rebellion': 'rebelião', 'revolt': 'revolta', 'conspiracy': 'conspiração',
  'betrays': 'trai', 'betrayed': 'traído', 'betrayal': 'traição',
  'denies': 'nega', 'denied': 'negado', 'deceives': 'engana', 'deceived': 'enganado',
  'steals': 'rouba', 'stole': 'roubou', 'stolen': 'roubado',
  'sells': 'vende', 'sold': 'vendido', 'buys': 'compra', 'bought': 'comprado',
  'offers': 'oferece', 'offered': 'oferecido', 'offering': 'oferta',
  'sacrifices': 'sacrifica', 'sacrifice': 'sacrifício', 'sacrificed': 'sacrificado',
  'worships': 'adora', 'worship': 'adoração', 'worshiped': 'adorado',
  'praises': 'louva', 'praise': 'louvor', 'prays': 'ora', 'pray': 'orar', 'prayed': 'orou', 'prayer': 'oração',
  'fasts': 'jejua', 'fasting': 'jejum', 'weeps': 'chora', 'mourns': 'lamenta', 'rejoices': 'alegra-se',
  'sings': 'canta', 'song': 'cântico',
  'speaks': 'fala', 'spoke': 'falou', 'says': 'diz', 'said': 'disse', 'tells': 'diz', 'told': 'disse',
  'asks': 'pede', 'asked': 'pediu', 'answers': 'responde', 'answered': 'respondeu',
  'calls': 'chama', 'call': 'chamado', 'calling': 'chamado', 'called': 'chamado',
  'names': 'nomeia', 'named': 'nomeado', 'chooses': 'escolhe', 'chose': 'escolheu', 'chosen': 'escolhido',
  'appoints': 'nomeia', 'appointed': 'nomeado', 'anoints': 'unge', 'anointed': 'ungido', 'anointing': 'unção',
  'crowns': 'coroa', 'crowned': 'coroado', 'becomes': 'torna-se', 'became': 'tornou-se',
  'sends': 'envia', 'send': 'enviar', 'sent': 'enviado',
  'preaches': 'prega', 'preach': 'pregar', 'preached': 'pregou', 'preaching': 'pregação',
  'teaches': 'ensina', 'teach': 'ensinar', 'taught': 'ensinou', 'teaching': 'ensino',
  'proclaims': 'proclama', 'proclaimed': 'proclamado',
  'prophesies': 'profetiza', 'prophecy': 'profecia', 'prophecies': 'profecias',
  'warns': 'adverte', 'warned': 'advertido', 'rebukes': 'repreende', 'confronts': 'confronta',
  'tests': 'prova', 'tested': 'provado', 'tempts': 'tenta', 'tempted': 'tentado', 'temptation': 'tentação',
  'judges': 'julga', 'judge': 'juiz', 'judged': 'julgado', 'judgment': 'juízo', 'judgeship': 'governo',
  'condemns': 'condena', 'condemned': 'condenado', 'punishes': 'castiga', 'punished': 'castigado', 'punishment': 'castigo',
  'forgives': 'perdoa', 'forgiven': 'perdoado', 'forgiveness': 'perdão',
  'blesses': 'abençoa', 'blessed': 'abençoado', 'blessing': 'bênção',
  'curses': 'amaldiçoa', 'cursed': 'amaldiçoado', 'curse': 'maldição',
  'promises': 'promete', 'promise': 'promessa', 'promised': 'prometido',
  'swears': 'jura', 'vows': 'faz voto', 'obeys': 'obedece', 'disobeys': 'desobedece',
  'sins': 'peca', 'sin': 'pecado', 'repents': 'arrepende-se', 'repentance': 'arrependimento',
  'believes': 'crê', 'believed': 'creu', 'trusts': 'confia',
  'baptizes': 'batiza', 'baptized': 'batizado', 'baptism': 'batismo',
  'converts': 'converte', 'converted': 'convertido', 'conversion': 'conversão',
  'finds': 'encontra', 'find': 'encontrar', 'found': 'encontrado',
  'seeks': 'busca', 'sees': 'vê', 'saw': 'viu', 'hears': 'ouve', 'heard': 'ouviu',
  'reveals': 'revela', 'revealed': 'revelado', 'appears': 'aparece', 'appeared': 'apareceu',
  'shows': 'mostra', 'interprets': 'interpreta', 'interpreted': 'interpretou', 'explains': 'explica',
  'reads': 'lê', 'writes': 'escreve', 'write': 'escrever', 'wrote': 'escreveu', 'written': 'escrito',
  'arrests': 'prende', 'arrest': 'prisão', 'arrested': 'preso',
  'imprisons': 'prende', 'imprisoned': 'preso', 'imprisonment': 'prisão', 'prison': 'prisão', 'jail': 'prisão',
  'persecutes': 'persegue', 'persecuted': 'perseguido', 'persecution': 'perseguição',
  'scatters': 'dispersa', 'scattered': 'disperso', 'gathers': 'reúne', 'gathered': 'reunido',
  'begins': 'começa', 'begin': 'começa', 'began': 'começou', 'beginning': 'início',
  'ends': 'termina', 'end': 'fim', 'ended': 'encerrado', 'finishes': 'conclui', 'completed': 'concluído',
  'continues': 'continua', 'rests': 'descansa', 'rest': 'descanso',
  'feeds': 'alimenta', 'feeding': 'multiplicação', 'calms': 'acalma', 'stills': 'acalma',
  'turns': 'transforma', 'changes': 'muda', 'casts': 'expulsa', 'drives': 'expulsa', 'expels': 'expulsa',
  'exiles': 'exila', 'exiled': 'exilado', 'exile': 'exílio', 'captivity': 'cativeiro', 'deportation': 'deportação',
  'separates': 'separa-se', 'separate': 'separam-se', 'reconciles': 'reconcilia-se', 'reconcile': 'reconciliam-se',
  'marries': 'casa-se com', 'married': 'casado', 'marriage': 'casamento', 'wedding': 'bodas',
  'plot': 'conspiração', 'plots': 'conspira', 'plotted': 'conspirou',
  'shipwreck': 'naufrágio', 'shipwrecked': 'naufragado',
  'debates': 'debate', 'debate': 'debate', 'disputes': 'disputa', 'dispute': 'disputa',
  'defends': 'defende', 'defense': 'defesa', 'testifies': 'testemunha', 'witnesses': 'testemunha',
  'establishes': 'estabelece', 'established': 'estabelecido', 'founds': 'funda', 'founded': 'fundado',
  'restores': 'restaura', 'restored': 'restaurado', 'restoration': 'restauração',
  'renews': 'renova', 'cleanses': 'purifica', 'cleansing': 'purificação',
  'dedicates': 'dedica', 'dedicated': 'dedicado', 'dedication': 'dedicação',
  'reigns': 'reina', 'reign': 'reinado', 'rules': 'governa', 'rule': 'governo', 'governs': 'governa',
  'serves': 'serve', 'suffers': 'sofre', 'wins': 'vence', 'loses': 'perde', 'lost': 'perdido',
  'plunders': 'saqueia', 'sacks': 'saqueia', 'spares': 'poupa',
  'accepts': 'aceita', 'rejects': 'rejeita', 'refuses': 'recusa', 'allows': 'permite', 'forbids': 'proíbe',
  'commands': 'ordena', 'commanded': 'ordenado', 'orders': 'ordena', 'decrees': 'decreta', 'decree': 'decreto',
  'summons': 'convoca', 'invites': 'convida', 'welcomes': 'acolhe', 'honors': 'honra',
  'mocks': 'zomba', 'mocked': 'zombado', 'beats': 'espanca', 'beaten': 'espancado', 'flogged': 'açoitado',
  'binds': 'amarra', 'bound': 'amarrado', 'chained': 'acorrentado',
  'settles': 'estabelece-se', 'camps': 'acampa', 'marches': 'marcha', 'wanders': 'peregrina',
  'prepares': 'prepara', 'provides': 'provê', 'collects': 'recolhe', 'shares': 'compartilha',
  'divides': 'divide', 'dividing': 'divisão', 'division': 'divisão', 'divided': 'dividido',
  'unites': 'une', 'united': 'unido', 'joins': 'junta-se', 'parts': 'abre', 'parting': 'abertura',
  'opens': 'abre', 'opened': 'aberto', 'closes': 'fecha', 'washes': 'lava', 'touches': 'toca', 'kisses': 'beija',
  'celebrates': 'celebra', 'keeps': 'guarda', 'observes': 'observa',

  // Substantivos e adjetivos bíblicos / históricos
  'lifetime': 'vida', 'life': 'vida', 'birth': 'nascimento', 'born': 'nasce',
  'subjugation': 'subjugação', 'oppression': 'opressão', 'servitude': 'servidão',
  'wanderings': 'peregrinação', 'wandering': 'peregrinação', 'sojourn': 'peregrinação',
  'crossing': 'travessia', 'crosses': 'atravessa',
  'commandments': 'mandamentos', 'commandment': 'mandamento',
  'ten': 'dez', 'twelve': 'doze', 'seven': 'sete', 'forty': 'quarenta', 'three': 'três', 'two': 'dois', 'one': 'um',
  '1st': '1ª', '2nd': '2ª', '3rd': '3ª', '4th': '4ª', '5th': '5ª', '6th': '6ª', '7th': '7ª',
  'first': '1ª', 'second': '2ª', 'third': '3ª', 'fourth': '4ª', 'last': 'última', 'final': 'final',
  'king': 'rei', 'kings': 'reis', 'queen': 'rainha', 'prince': 'príncipe', 'governor': 'governador',
  'prophet': 'profeta', 'prophets': 'profetas', 'prophetess': 'profetisa',
  'priest': 'sacerdote', 'priests': 'sacerdotes', 'high': 'sumo',
  'apostle': 'apóstolo', 'apostles': 'apóstolos', 'disciple': 'discípulo', 'disciples': 'discípulos',
  'lord': 'Senhor', 'angel': 'anjo', 'angels': 'anjos', 'spirit': 'Espírito', 'spirits': 'espíritos', 'holy': 'Santo',
  'temple': 'Templo', 'tabernacle': 'Tabernáculo', 'ark': 'Arca', 'portico': 'Pórtico',
  'covenant': 'Aliança', 'law': 'Lei', 'altar': 'Altar',
  'psalm': 'Salmo', 'psalms': 'Salmos', 'dream': 'Sonho', 'dreams': 'Sonhos', 'vision': 'Visão', 'visions': 'Visões',
  'miracle': 'Milagre', 'miracles': 'Milagres', 'sign': 'sinal', 'signs': 'sinais', 'wonders': 'prodígios',
  'parable': 'Parábola', 'sermon': 'Sermão', 'speech': 'Discurso', 'address': 'Discurso', 'farewell': 'Despedida',
  'ministry': 'Ministério', 'mission': 'Missão', 'missionary': 'missionária',
  'journey': 'Viagem', 'journeys': 'Viagens', 'voyage': 'Viagem',
  'battle': 'Batalha', 'war': 'Guerra', 'victory': 'Vitória', 'peace': 'Paz', 'alliance': 'Aliança', 'treaty': 'Tratado',
  'trial': 'Julgamento', 'trials': 'Provações', 'court': 'Tribunal', 'sanhedrin': 'Sinédrio',
  'plague': 'Praga', 'plagues': 'Pragas', 'famine': 'Fome', 'drought': 'Seca', 'earthquake': 'Terremoto',
  'storm': 'tempestade', 'tempest': 'tempestade', 'flood': 'Dilúvio', 'fire': 'Fogo', 'water': 'Água',
  'sea': 'Mar', 'river': 'Rio', 'lake': 'Lago', 'island': 'Ilha', 'coast': 'Costa', 'harbor': 'Porto',
  'mount': 'Monte', 'mountain': 'Monte', 'hill': 'Colina', 'valley': 'Vale', 'plain': 'Planície', 'cave': 'Caverna',
  'wilderness': 'Deserto', 'desert': 'Deserto', 'land': 'Terra', 'earth': 'Terra', 'world': 'Mundo',
  'city': 'Cidade', 'cities': 'Cidades', 'town': 'Cidade', 'village': 'Aldeia',
  'wall': 'Muro', 'walls': 'Muros', 'gate': 'Porta', 'house': 'Casa', 'home': 'Casa', 'palace': 'Palácio',
  'throne': 'Trono', 'kingdom': 'Reino', 'empire': 'Império', 'nation': 'Nação', 'nations': 'Nações',
  'tribes': 'Tribos', 'tribe': 'Tribo', 'census': 'Censo', 'numbering': 'Recenseamento',
  'church': 'Igreja', 'churches': 'Igrejas', 'council': 'Concílio', 'synagogue': 'Sinagoga', 'synagogues': 'Sinagogas',
  'letter': 'Carta', 'letters': 'Cartas', 'epistle': 'Epístola', 'epistles': 'Epístolas', 'book': 'Livro', 'gospel': 'Evangelho', 'scroll': 'Rolo',
  'man': 'homem', 'men': 'homens', 'woman': 'mulher', 'women': 'mulheres', 'child': 'criança', 'children': 'filhos',
  'son': 'filho', 'sons': 'filhos', 'daughter': 'filha', 'daughters': 'filhas',
  'wife': 'esposa', 'wives': 'esposas', 'husband': 'marido', 'brother': 'irmão', 'brothers': 'irmãos', 'sister': 'irmã',
  'father': 'pai', 'mother': 'mãe', 'family': 'família', 'people': 'povo', 'crowd': 'multidão', 'multitude': 'multidão',
  'army': 'exército', 'soldiers': 'soldados', 'soldier': 'soldado', 'centurion': 'centurião', 'guard': 'guarda', 'guards': 'guardas',
  'jailer': 'carcereiro', 'prisoner': 'prisioneiro', 'prisoners': 'prisioneiros',
  'spies': 'espias', 'elders': 'anciãos', 'deacons': 'diáconos', 'deacon': 'diácono',
  'scribes': 'escribas', 'pharisees': 'fariseus', 'sadducees': 'saduceus',
  'believers': 'crentes', 'christians': 'cristãos', 'converts': 'convertidos',
  'martyr': 'mártir', 'martyrdom': 'martírio', 'riot': 'tumulto', 'uproar': 'tumulto',
  'widow': 'viúva', 'leper': 'leproso', 'leprosy': 'lepra', 'lame': 'coxo', 'blind': 'cego', 'deaf': 'surdo', 'mute': 'mudo',
  'paralytic': 'paralítico', 'sick': 'enfermo', 'dead': 'morto', 'demon': 'demônio', 'demons': 'demônios',
  'shepherd': 'pastor', 'shepherds': 'pastores', 'servant': 'servo', 'servants': 'servos',
  'slave': 'escravo', 'slaves': 'escravos', 'slavery': 'escravidão', 'enslaved': 'escravizado',
  'eunuch': 'eunuco', 'magi': 'magos', 'leaders': 'líderes',
  'feast': 'Festa', 'festival': 'Festa', 'years': 'anos', 'year': 'ano', 'days': 'dias', 'day': 'dia',
  'months': 'meses', 'month': 'mês', 'week': 'semana', 'weeks': 'semanas',
  'heavens': 'céus', 'heaven': 'céu', 'sun': 'sol', 'moon': 'lua', 'star': 'estrela',
  'cross': 'cruz', 'tomb': 'túmulo', 'grave': 'sepultura', 'rock': 'rocha', 'well': 'poço', 'pool': 'tanque',
  'bread': 'pão', 'loaves': 'pães', 'wine': 'vinho', 'fish': 'peixe', 'manna': 'maná', 'oil': 'azeite', 'blood': 'sangue',
  'ship': 'navio', 'boat': 'barco', 'road': 'caminho', 'way': 'caminho', 'tent': 'tenda', 'camp': 'acampamento',
  'tower': 'torre', 'pillar': 'coluna', 'cloud': 'nuvem', 'wind': 'vento', 'rain': 'chuva', 'light': 'luz', 'darkness': 'trevas',
  'tongue': 'língua', 'tongues': 'línguas', 'voice': 'voz', 'word': 'palavra', 'faith': 'fé', 'grace': 'graça', 'love': 'amor',
  'truth': 'verdade', 'wisdom': 'sabedoria', 'glory': 'glória', 'power': 'poder', 'things': 'coisas',
  'golden': 'de ouro', 'bronze': 'de bronze', 'silver': 'de prata', 'stone': 'de pedra', 'calf': 'bezerro',
  'serpent': 'serpente', 'lion': 'leão', 'lions': 'leões', 'lamb': 'Cordeiro', 'dove': 'pomba', 'sheep': 'ovelha',
  'great': 'grande', 'new': 'novo', 'old': 'antigo', 'young': 'jovem', 'good': 'bom', 'evil': 'mal', 'wicked': 'ímpio', 'righteous': 'justo',
  'reform': 'Reforma', 'reforms': 'Reformas', 'revival': 'Avivamento',
  // Gentílicos
  'israelites': 'israelitas', 'philistines': 'filisteus', 'egyptians': 'egípcios',
  'babylonians': 'babilônios', 'assyrians': 'assírios', 'syrians': 'sírios',
  'moabites': 'moabitas', 'ammonites': 'amonitas', 'edomites': 'edomitas',
  'midianites': 'midianitas', 'amalekites': 'amalequitas', 'canaanites': 'cananeus',
  'amorites': 'amorreus', 'hittites': 'heteus', 'arameans': 'arameus',
  'chaldeans': 'caldeus', 'persians': 'persas', 'greeks': 'gregos',
  'romans': 'romanos', 'roman': 'romano', 'greek': 'grego', 'hebrew': 'hebraico',
  'jews': 'judeus', 'jewish': 'judaico', 'gentiles': 'gentios', 'gentile': 'gentio', 'samaritans': 'samaritanos'
};

const ENGLISH_COMMON_SUFFIX_RE = /(?:tion|sion|ment|ments|ings?|ness|ance|ence|ship|ible|able|less|ous|ive|fully|ally|ized|ised|ed)$/i;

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

export function translateEventParticipantName(rawName) {
  const clean = String(rawName || '').trim();
  if (!clean) return '';
  const low = clean.toLowerCase();
  if (PROPER_NOUN_MAP[low]) return PROPER_NOUN_MAP[low];
  return translatePersonName(clean) || clean;
}

function translateSingleProperNoun(word, preferPlace = false) {
  const clean = String(word || '').trim();
  if (!clean) return '';
  const low = clean.toLowerCase();

  if (PROPER_NOUN_MAP[low]) return PROPER_NOUN_MAP[low];
  if (Object.prototype.hasOwnProperty.call(WORD_GLOSSARY, low)) {
    return WORD_GLOSSARY[low] || clean;
  }
  if (ENGLISH_COMMON_SUFFIX_RE.test(clean)) return clean;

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

  return ps || clean;
}

function applyPhraseReplacements(text) {
  let out = String(text || '');
  for (const [re, rep] of PHRASE_REPLACEMENTS) {
    out = out.replace(re, rep);
  }
  return out;
}

function translateEntityOrPhrase(raw, preferPlace = false) {
  const clean = String(raw || '').trim().replace(/^the\s+/i, '');
  if (!clean) return '';

  const low = clean.toLowerCase();
  if (PROPER_NOUN_MAP[low]) return PROPER_NOUN_MAP[low];
  if (EXACT_EVENT_MAP[low]) return EXACT_EVENT_MAP[low];

  if (/\s+and\s+/i.test(clean)) {
    const parts = clean.split(/\s+and\s+/i).map((p) => translateEntityOrPhrase(p, preferPlace));
    return parts.join(' e ');
  }

  if (!clean.includes(' ')) {
    return translateSingleProperNoun(clean, preferPlace);
  }

  if (preferPlace) {
    const pl = translatePlaceName(clean);
    if (pl && pl.toLowerCase() !== low && !ENGLISH_COMMON_SUFFIX_RE.test(clean)) return pl;
  }

  return translateFallbackTokens(clean);
}

function translateFallbackTokens(rawTitle) {
  const prepped = applyPhraseReplacements(rawTitle);
  const words = prepped.trim().split(/\s+/);
  const out = [];

  for (let i = 0; i < words.length; i++) {
    const tok = words[i];
    const m = /^([^A-Za-zÀ-ÿ0-9]*)([A-Za-zÀ-ÿ0-9'’-]+)([^A-Za-zÀ-ÿ0-9]*)$/.exec(tok);
    if (!m) {
      out.push(tok);
      continue;
    }

    const [, lead, core, trail] = m;
    const low = core.toLowerCase();

    // Se já contém acento português, preserva sem re-transliterar
    if (/[À-ÿ]/.test(core)) {
      out.push(tok);
      continue;
    }

    // Possessivo ("Paul's", "Moses'") seguido de 1 ou 2 palavras (ex.: "Paul's 1st prisão", "David's reign")
    const possM = /^([A-Z][a-zA-Z-]+)(?:['’]s|['’])$/.exec(core);
    if (possM && i + 1 < words.length) {
      const ownerPt = translateSingleProperNoun(possM[1], false);
      const nextTok = words[i + 1];
      const nm = /^([^A-Za-zÀ-ÿ0-9]*)([A-Za-zÀ-ÿ0-9'’-]+)([^A-Za-zÀ-ÿ0-9]*)$/.exec(nextTok);
      if (nm) {
        const nextCore = nm[2];
        const nextLow = nextCore.toLowerCase();
        const mappedNext = /[À-ÿ]/.test(nextCore)
          ? nextCore
          : (PROPER_NOUN_MAP[nextLow] || WORD_GLOSSARY[nextLow] || '');
        if (mappedNext) {
          const finalNoun = i === 0
            ? mappedNext.charAt(0).toUpperCase() + mappedNext.slice(1)
            : mappedNext;
          out.push(`${lead}${finalNoun} de ${ownerPt}${nm[3]}`);
          i++;
          continue;
        }
      }
      out.push(`${lead}de ${ownerPt}${trail}`);
      continue;
    }

    if (PROPER_NOUN_MAP[low]) {
      out.push(`${lead}${PROPER_NOUN_MAP[low]}${trail}`);
      continue;
    }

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

    if (/^[A-Z]/.test(core) && !ENGLISH_COMMON_SUFFIX_RE.test(core)) {
      const chosen = translateSingleProperNoun(core, false);
      out.push(`${lead}${chosen}${trail}`);
      continue;
    }

    out.push(tok);
  }

  return out.join(' ');
}

function polishPortugueseTitle(raw) {
  let s = String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/\b(em|de|para|por|com)\s+\1\b/gi, '$1')
    .replace(/\bchega\s+a\s+em\b/gi, 'chega a')
    .replace(/\bchega\s+em\s+Roma\b/gi, 'chega a Roma')
    .replace(/\benviado\s+a\s+para\b/gi, 'enviado a')
    .replace(/\bapela\s+para\s+para\b/gi, 'apela para')
    .replace(/\bcomparece\s+diante\s+de\s+diante\s+de\b/gi, 'comparece diante de')
    .replace(/\bem\s+Pentecostes\b/gi, 'no Pentecostes')
    .replace(/\bem\s+Pórtico\s+de\s+Salomão\b/gi, 'no Pórtico de Salomão')
    .replace(/\bem\s+Templo\b/gi, 'no Templo')
    .replace(/\bem\s+Deserto\b/gi, 'no Deserto')
    .replace(/\bem\s+Egito\b/gi, 'no Egito')
    .replace(/\bpara\s+céu\b/gi, 'ao céu')
    .replace(/\bpara\s+Macedônia\b/gi, 'na Macedônia')
    .replace(/\bTravessia de Rio Jordão\b/g, 'Travessia do Rio Jordão')
    .replace(/\bDivisão de Terra\b/g, 'Divisão da Terra')
    .replace(/\bConstrução de Tabernáculo\b/g, 'Construção do Tabernáculo')
    .replace(/\bConstrução de Templo\b/g, 'Construção do Templo')
    .replace(/\bDestruição de Templo\b/g, 'Destruição do Templo')
    .replace(/\bEntrega de Dez Mandamentos\b/g, 'Entrega dos Dez Mandamentos')
    .replace(/\bIgreja cresce\b/g, 'A Igreja cresce')
    .replace(/\s+/g, ' ')
    .trim();

  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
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
    if ((m = /^(.+?)['’]s\s+(1st|2nd|3rd|4th|First|Second|Third|Fourth)\s+Roman\s+imprisonment$/i.exec(clean))) {
      const ordMap = { '1st': '1ª', first: '1ª', '2nd': '2ª', second: '2ª', '3rd': '3ª', third: '3ª', '4th': '4ª', fourth: '4ª' };
      const ord = ordMap[m[2].toLowerCase()] || m[2];
      result = `${ord} Prisão de ${translateEntityOrPhrase(m[1], false)} em Roma`;
    } else if ((m = /^(.+?)['’]s\s+(1st|2nd|3rd|First|Second|Third)\s+Missionary\s+Journey$/i.exec(clean))) {
      const ordMap = { '1st': '1ª', first: '1ª', '2nd': '2ª', second: '2ª', '3rd': '3ª', third: '3ª' };
      const ord = ordMap[m[2].toLowerCase()] || m[2];
      result = `${ord} Viagem Missionária de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Creation of (.+)$/i.exec(clean))) {
      result = `Criação de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?(?:Lifetime|Life) of (.+)$/i.exec(clean))) {
      result = `Vida de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Birth of (.+)$/i.exec(clean))) {
      result = `Nascimento de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Death of (.+)$/i.exec(clean))) {
      result = `Morte de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Reign of (.+?) over (.+)$/i.exec(clean))) {
      result = `Reinado de ${translateEntityOrPhrase(m[1], false)} sobre ${translateEntityOrPhrase(m[2], true)}`;
    } else if ((m = /^(?:The\s+)?Reign of (.+)$/i.exec(clean))) {
      result = `Reinado de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(.+?)['’]s\s+(Kingdom|Reign)\s+begins$/i.exec(clean))) {
      const noun = m[2].toLowerCase() === 'kingdom' ? 'Reino' : 'Reinado';
      result = `Início do ${noun} de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(.+?)\s+begins$/i.exec(clean))) {
      result = `Início: ${translateFallbackTokens(m[1])}`;
    } else if ((m = /^(?:The\s+)?(Subjugation|Oppression|Deliverance)\s+by\s+(.+)$/i.exec(clean))) {
      const nMap = { subjugation: 'Subjugação', oppression: 'Opressão', deliverance: 'Libertação' };
      result = `${nMap[m[1].toLowerCase()]} por ${translateEntityOrPhrase(m[2], false)}`;
    } else if ((m = /^Mission\s+to\s+(.+)$/i.exec(clean))) {
      result = `Missão em ${translateEntityOrPhrase(m[1], true)}`;
    } else if ((m = /^Plot\s+to\s+kill\s+(.+)$/i.exec(clean))) {
      result = `Conspiração para matar ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(.+?)\s+replaces\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} substitui ${translateEntityOrPhrase(m[2], false)}`;
    } else if ((m = /^(.+?)\s+appeals\s+to\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} apela para ${translateEntityOrPhrase(m[2], false)}`;
    } else if ((m = /^(.+?)\s+(?:goes|stands|appears)\s+before\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} comparece diante de ${translateEntityOrPhrase(m[2], false)}`;
    } else if ((m = /^(.+?)\s+sent\s+to\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} é enviado a ${translateEntityOrPhrase(m[2], false)}`;
    } else if ((m = /^(.+?)\s+stays\s+in\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} permanece em ${translateEntityOrPhrase(m[2], true)}`;
    } else if ((m = /^(.+?)\s+arrives\s+(?:in|at)\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} chega a ${translateEntityOrPhrase(m[2], true)}`;
    } else if ((m = /^(.+?)\s+curses\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} amaldiçoa ${translateEntityOrPhrase(m[2], false)}`;
    } else if ((m = /^(.+?)\s+blesses\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} abençoa ${translateEntityOrPhrase(m[2], false)}`;
    } else if ((m = /^(.+?)\s+flees\s+to\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} foge para ${translateEntityOrPhrase(m[2], true)}`;
    } else if ((m = /^(.+?)\s+flees\s+(?:from\s+)?(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} foge de ${translateEntityOrPhrase(m[2], false)}`;
    } else if ((m = /^Crossing\s+(?:the\s+)?(.+?)\s+into\s+(.+)$/i.exec(clean))) {
      result = `Travessia de ${translateEntityOrPhrase(m[1], true)} para ${translateEntityOrPhrase(m[2], true)}`;
    } else if ((m = /^Crossing\s+(?:the\s+)?(.+)$/i.exec(clean))) {
      result = `Travessia de ${translateEntityOrPhrase(m[1], true)}`;
    } else if ((m = /^Dividing\s+(?:the\s+)?(.+)$/i.exec(clean))) {
      result = `Divisão de ${translateEntityOrPhrase(m[1], true)}`;
    } else if ((m = /^(.+?)\s+(Given|Built|Rebuilt|Destroyed|Dedicated|Healed|Arrested|Martyred)$/i.exec(clean))) {
      const pMap = {
        given: 'Entrega de', built: 'Construção de', rebuilt: 'Reconstrução de',
        destroyed: 'Destruição de', dedicated: 'Dedicação de', healed: 'Cura de',
        arrested: 'Prisão de', martyred: 'Martírio de'
      };
      result = `${pMap[m[2].toLowerCase()]} ${translateFallbackTokens(m[1])}`;
    } else if ((m = /^(?:The\s+)?(Prophecies|Prophecy|Ministry|Call|Calling|Fall|Destruction|Conquest|Capture|Siege|Healing|Martyrdom|Conversion|Arrest|Trial|Stoning)\s+of\s+(.+)$/i.exec(clean))) {
      const nounMap = {
        prophecies: 'Profecias', prophecy: 'Profecia', ministry: 'Ministério',
        call: 'Chamado', calling: 'Chamado', fall: 'Queda', destruction: 'Destruição',
        conquest: 'Conquista', capture: 'Tomada', siege: 'Cerco', healing: 'Cura',
        martyrdom: 'Martírio', conversion: 'Conversão', arrest: 'Prisão',
        trial: 'Julgamento', stoning: 'Apedrejamento'
      };
      const preferPlace = ['fall', 'destruction', 'conquest', 'capture', 'siege'].includes(m[1].toLowerCase());
      result = `${nounMap[m[1].toLowerCase()]} de ${translateEntityOrPhrase(m[2], preferPlace)}`;
    } else if ((m = /^(?:The\s+)?Battle\s+(?:of|at)\s+(.+)$/i.exec(clean))) {
      result = `Batalha de ${translateEntityOrPhrase(m[1], true)}`;
    } else if ((m = /^(?:The\s+)?War\s+(?:with|against)\s+(?:the\s+)?(.+)$/i.exec(clean))) {
      result = `Guerra contra ${translateFallbackTokens(m[1])}`;
    } else if ((m = /^(?:The\s+)?Parable\s+of\s+(?:the\s+)?(.+)$/i.exec(clean))) {
      result = `Parábola: ${translateFallbackTokens(m[1])}`;
    } else if ((m = /^(.+?)\s+writes\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} escreve ${translateFallbackTokens(m[2])}`;
    } else if ((m = /^(.+?)['’]s\s+(Life|Lifetime|Trial|Vision|Dream|Prayer|Song|Covenant|Blessing|Sin|Rebellion|Journey|Voyage|Ministry|Reform|Reign|Conversion|Victory|Death|Birth|Kingdom|Martyrdom|Speech|Defense|Farewell)$/i.exec(clean))) {
      const nounMap = {
        life: 'Vida', lifetime: 'Vida', trial: 'Provação', vision: 'Visão',
        dream: 'Sonho', prayer: 'Oração', song: 'Cântico', covenant: 'Aliança',
        blessing: 'Bênção', sin: 'Pecado', rebellion: 'Rebelião', journey: 'Viagem',
        voyage: 'Viagem', ministry: 'Ministério', reform: 'Reforma', reign: 'Reinado',
        conversion: 'Conversão', victory: 'Vitória', death: 'Morte', birth: 'Nascimento',
        kingdom: 'Reino', martyrdom: 'Martírio', speech: 'Discurso', defense: 'Defesa', farewell: 'Despedida'
      };
      result = `${nounMap[m[2].toLowerCase()]} de ${translateEntityOrPhrase(m[1], false)}`;
    } else {
      result = translateFallbackTokens(clean);
    }
  }

  result = polishPortugueseTitle(result);
  translatedTitleCache.set(clean, result);
  return result;
}

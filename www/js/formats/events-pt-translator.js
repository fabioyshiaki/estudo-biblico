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

// Correções diretas para nomes próprios e entes divinos que não devem passar pelo transliterador
const ENTITY_NAME_OVERRIDES = {
  'god': 'Deus',
  'jesus': 'Jesus',
  'holy spirit': 'Espírito Santo',
  'the holy spirit': 'Espírito Santo',
  'spirit of god': 'Espírito de Deus',
  'angel of the lord': 'Anjo do Senhor',
  'adam': 'Adão',
  'eve': 'Eva',
  'cain': 'Caim',
  'abel': 'Abel',
  'seth': 'Sete',
  'enosh': 'Enos',
  'enos': 'Enos',
  'kenan': 'Cainã',
  'cainan': 'Cainã',
  'mahalalel': 'Maalalel',
  'mahlalel': 'Maalalel',
  'mahalaleel': 'Maalalel',
  'jared': 'Jarede',
  'enoch': 'Enoque',
  'methuselah': 'Matusalém',
  'lamech': 'Lameque',
  'noah': 'Noé',
  'shem': 'Sem',
  'ham': 'Cam',
  'japheth': 'Jafé',
  'nimrod': 'Ninrode',
  'pharaoh': 'Faraó',
  'job': 'Jó'
};

// Mapeamento direto dos títulos reais presentes no Theographic Bible Metadata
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
  'god\'s covenant with noah': 'Aliança de Deus com Noé',
  'tower of babel': 'A Torre de Babel',
  'the tower of babel': 'A Torre de Babel',
  'confusion of tongues': 'Confusão das Línguas em Babel',
  'call of abram': 'Chamado de Abrão',
  'the call of abram': 'Chamado de Abrão',
  'call of abraham': 'Chamado de Abraão',
  'abram enters canaan': 'Abrão entra em Canaã',
  'abram goes to egypt': 'Abrão desce ao Egito',
  'abram and lot separate': 'Separação de Abrão e Ló',
  'abram rescues lot': 'Abrão resgata Ló',
  'abram meets melchizedek': 'Abrão encontra Melquisedeque',
  'god\'s covenant with abram': 'Aliança de Deus com Abrão',
  'god\'s covenant with abraham': 'Aliança de Deus com Abraão',
  'covenant of circumcision': 'Aliança da Circuncisão',
  'destruction of sodom and gomorrah': 'Destruição de Sodoma e Gomorra',
  'sodom and gomorrah': 'Sodoma e Gomorra',
  'sodom and gomorrah destroyed': 'Destruição de Sodoma e Gomorra',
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
  'israelites move to egypt': 'Israel desce ao Egito',
  'sojourn in egypt': 'Peregrinação de Israel no Egito',
  'seven years of plenty': 'Sete Anos de Fartura no Egito',
  'seven years of famine': 'Sete Anos de Fome no Egito',
  'job\'s trial': 'A Provação de Jó',
  'israelites enslaved in egypt': 'Escravidão de Israel no Egito',
  'birth of moses': 'Nascimento de Moisés',
  'moses flees pharaoh': 'Moisés foge de Faraó',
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
  'wilderness wanderings': 'Peregrinação no Deserto',
  'wandering in the wilderness': 'Peregrinação no Deserto',
  'manna and quail': 'O Maná e as Codornizes',
  'water from the rock': 'Água da Rocha',
  'ten commandments': 'Os Dez Mandamentos',
  'the ten commandments': 'Os Dez Mandamentos',
  'ten commandments given': 'Entrega dos Dez Mandamentos',
  'the ten commandments given': 'Entrega dos Dez Mandamentos',
  'mount sinai': 'No Monte Sinai',
  'law given at sinai': 'Entrega da Lei no Sinai',
  'the golden calf': 'O Bezerro de Ouro',
  'golden calf': 'O Bezerro de Ouro',
  'tabernacle built': 'Construção do Tabernáculo',
  'building the tabernacle': 'Construção do Tabernáculo',
  'tabernacle completed': 'Conclusão do Tabernáculo',
  'twelve spies': 'Os Doze Espias em Canaã',
  'the twelve spies': 'Os Doze Espias em Canaã',
  'korah\'s rebellion': 'Rebelião de Corá',
  'the bronze serpent': 'A Serpente de Bronze',
  'balaam and balak': 'Balaão e Balaque',
  'crossing the jordan': 'Travessia do Rio Jordão',
  'crossing jordan into canaan': 'Travessia do Jordão para Canaã',
  'crossing the jordan into canaan': 'Travessia do Jordão para Canaã',
  'war with canaanites': 'Guerra contra os cananeus',
  'war with the canaanites': 'Guerra contra os cananeus',
  'fall of jericho': 'Queda de Jericó',
  'battle of jericho': 'Batalha de Jericó',
  'sin of achan': 'O Pecado de Acã',
  'battle of ai': 'Batalha de Ai',
  'sun stands still': 'O Sol se detém em Gibeom',
  'conquest of canaan': 'Conquista de Canaã',
  'dividing the land': 'Divisão da Terra',
  'division of the land': 'Divisão da Terra entre as Tribos',
  'period of the judges': 'Período dos Juízes',
  'deborah and barak': 'Débora e Baraque',
  'gideon\'s victory': 'Vitória de Gideão',
  'samson and delilah': 'Sansão e Dalila',
  'ruth and boaz': 'Rute e Boaz',
  'call of samuel': 'Chamado de Samuel',
  'ark captured by philistines': 'A Arca capturada pelos filisteus',
  'saul anointed king': 'Saul é ungido rei',
  'reign of saul': 'Reinado de Saul',
  'david anointed king': 'Davi é ungido rei',
  'david and goliath': 'Davi e Golias',
  'david and jonathan': 'Davi e Jônatas',
  'david flees from saul': 'Davi foge de Saul',
  'david flees saul': 'Davi foge de Saul',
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
  'temple built': 'Construção do Templo',
  'solomon\'s temple built': 'Construção do Templo de Salomão',
  'solomon builds the temple': 'Salomão constrói o Templo',
  'dedication of the temple': 'Dedicação do Templo',
  'temple dedicated': 'Dedicação do Templo',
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
  'temple destroyed': 'Destruição do Templo',
  'babylonian exile': 'Exílio Babilônico',
  'babylonian captivity': 'Cativeiro Babilônico',
  'the fiery furnace': 'A Fornalha Ardente',
  'handwriting on the wall': 'A Escrita na Parede',
  'fall of babylon': 'Queda da Babilônia',
  'daniel in the lions\' den': 'Daniel na Cova dos Leões',
  'decree of cyrus': 'Decreto de Ciro',
  'return from exile': 'Retorno do Exílio',
  'rebuilding the temple': 'Reconstrução do Templo',
  'second temple built': 'Construção do Segundo Templo',
  'second temple dedicated': 'Dedicação do Segundo Templo',
  'esther becomes queen': 'Ester torna-se rainha',
  'purim': 'Festa de Purim',
  'ezra returns to jerusalem': 'Esdras retorna a Jerusalém',
  'nehemiah rebuilds the wall': 'Neemias reconstrói os muros',
  'rebuilding the wall': 'Reconstrução dos Muros de Jerusalém',
  'walls rebuilt': 'Reconstrução dos Muros',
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

// Glossário amplo de substantivos, verbos, adjetivos e preposições usados nos títulos do Theographic
const WORD_GLOSSARY = {
  'and': 'e', 'or': 'ou', 'of': 'de', 'the': '', 'a': '', 'an': '',
  'in': 'em', 'at': 'em', 'on': 'em', 'to': 'para', 'into': 'para',
  'from': 'de', 'by': 'por', 'for': 'para', 'with': 'com', 'against': 'contra',
  'over': 'sobre', 'near': 'perto de', 'before': 'diante de', 'after': 'após',
  'during': 'durante', 'between': 'entre', 'under': 'sob', 'through': 'por meio de',
  'all': 'todas as', 'things': 'coisas', 'everything': 'tudo', 'man': 'homem', 'men': 'homens',
  'creation': 'Criação', 'creates': 'cria', 'created': 'criado',
  'lifetime': 'Vida', 'life': 'Vida',
  'birth': 'Nascimento', 'born': 'nasce',
  'death': 'Morte', 'dies': 'morre', 'died': 'morreu',
  'reign': 'Reinado', 'reigns': 'reina', 'rules': 'governa', 'rule': 'Governo',
  'judges': 'julga', 'judge': 'juiz', 'judgeship': 'Governo',
  'begins': 'começa', 'begin': 'começa', 'beginning': 'Início',
  'ends': 'termina', 'end': 'Fim', 'ended': 'encerrado',
  'given': 'entregue', 'gives': 'entrega', 'giving': 'Entrega',
  'built': 'construído', 'builds': 'constrói', 'building': 'Construção',
  'rebuilt': 'reconstruído', 'rebuilds': 'reconstrói', 'rebuilding': 'Reconstrução',
  'completed': 'concluído', 'dedicated': 'dedicado', 'dedication': 'Dedicação',
  'destroyed': 'destruído', 'destroys': 'destrói', 'destruction': 'Destruição',
  'subjugation': 'Subjugação', 'oppression': 'Opressão', 'servitude': 'Servidão',
  'deliverance': 'Libertação', 'delivered': 'libertado', 'rescues': 'resgata', 'rescue': 'Resgate',
  'wanderings': 'Peregrinação', 'wandering': 'Peregrinação', 'sojourn': 'Peregrinação',
  'crossing': 'Travessia', 'crosses': 'atravessa',
  'dividing': 'Divisão', 'division': 'Divisão', 'divided': 'dividido', 'divides': 'divide',
  'commandments': 'Mandamentos', 'commandment': 'Mandamento',
  'ten': 'Dez', 'twelve': 'Doze', 'seven': 'Sete', 'forty': 'Quarenta', 'three': 'Três', 'two': 'Dois', 'one': 'Um',
  'king': 'rei', 'kings': 'reis', 'queen': 'rainha', 'prince': 'príncipe', 'governor': 'governador',
  'prophet': 'profeta', 'prophets': 'profetas', 'prophecy': 'Profecia', 'prophecies': 'Profecias', 'prophesies': 'profetiza',
  'priest': 'sacerdote', 'priests': 'sacerdotes', 'high': 'sumo',
  'apostle': 'apóstolo', 'apostles': 'apóstolos', 'disciple': 'discípulo', 'disciples': 'discípulos',
  'lord': 'Senhor', 'angel': 'anjo', 'angels': 'anjos', 'spirit': 'Espírito', 'holy': 'Santo',
  'temple': 'Templo', 'tabernacle': 'Tabernáculo', 'ark': 'Arca',
  'covenant': 'Aliança', 'law': 'Lei', 'altar': 'Altar',
  'sacrifice': 'Sacrifício', 'sacrifices': 'sacrifica', 'offering': 'Oferta',
  'prayer': 'Oração', 'prays': 'ora', 'song': 'Cântico', 'psalm': 'Salmo', 'psalms': 'Salmos',
  'dream': 'Sonho', 'dreams': 'Sonhos', 'vision': 'Visão', 'visions': 'Visões',
  'blessing': 'Bênção', 'blesses': 'abençoa', 'curse': 'Maldição', 'curses': 'amaldiçoa', 'cursed': 'amaldiçoado',
  'miracle': 'Milagre', 'miracles': 'Milagres',
  'healing': 'Cura', 'heals': 'cura', 'healed': 'curado',
  'parable': 'Parábola', 'sermon': 'Sermão', 'speech': 'Discurso', 'farewell': 'Despedida',
  'ministry': 'Ministério', 'mission': 'Missão', 'missionary': 'missionária',
  'journey': 'Viagem', 'journeys': 'Viagens', 'voyage': 'Viagem', 'travels': 'viagens',
  'battle': 'Batalha', 'war': 'Guerra', 'siege': 'Cerco', 'besieges': 'cerca', 'invades': 'invade', 'invasion': 'Invasão',
  'conquest': 'Conquista', 'conquers': 'conquista',
  'capture': 'Captura', 'captured': 'capturado', 'captures': 'conquista',
  'defeat': 'Derrota', 'defeats': 'derrota', 'defeated': 'derrotado',
  'victory': 'Vitória', 'fall': 'Queda', 'falls': 'cai',
  'rebellion': 'Rebelião', 'rebels': 'rebela-se', 'revolt': 'Revolta', 'conspiracy': 'Conspiração',
  'exile': 'Exílio', 'exiled': 'exilado', 'captivity': 'Cativeiro', 'deportation': 'Deportação',
  'return': 'Retorno', 'returns': 'retorna', 'restoration': 'Restauração',
  'flees': 'foge de', 'flee': 'fuga', 'flight': 'Fuga', 'escape': 'Fuga', 'escapes': 'escapa',
  'enters': 'entra em', 'leaves': 'deixa', 'departs': 'parte de', 'arrives': 'chega em',
  'visits': 'visita', 'visit': 'Visita', 'meets': 'encontra',
  'marries': 'casa-se com', 'marriage': 'Casamento', 'wedding': 'Bodas',
  'anointed': 'ungido', 'anoints': 'unge', 'anointing': 'Unção',
  'crowned': 'coroado', 'becomes': 'torna-se', 'appointed': 'nomeado', 'chosen': 'escolhido',
  'reform': 'Reforma', 'reforms': 'Reformas', 'revival': 'Avivamento', 'repentance': 'Arrependimento',
  'call': 'Chamado', 'calling': 'Chamado', 'called': 'chamado', 'sent': 'enviado', 'sends': 'envia',
  'trial': 'Julgamento', 'trials': 'Provações', 'arrest': 'Prisão', 'arrested': 'preso', 'prison': 'prisão', 'imprisoned': 'preso',
  'killed': 'morto', 'kills': 'mata', 'slays': 'mata', 'murder': 'assassinato', 'assassination': 'Assassinato', 'assassinated': 'assassinado',
  'sin': 'Pecado', 'sins': 'peca', 'judgment': 'Juízo', 'punishment': 'Castigo',
  'plague': 'Praga', 'plagues': 'Pragas', 'famine': 'Fome', 'drought': 'Seca', 'earthquake': 'Terremoto',
  'flood': 'Dilúvio', 'fire': 'Fogo', 'water': 'Água', 'sea': 'Mar', 'river': 'Rio',
  'mount': 'Monte', 'mountain': 'Monte', 'wilderness': 'Deserto', 'desert': 'Deserto',
  'land': 'Terra', 'earth': 'Terra', 'world': 'Mundo', 'city': 'Cidade', 'cities': 'Cidades',
  'wall': 'Muro', 'walls': 'Muros', 'gate': 'Porta', 'house': 'Casa', 'palace': 'Palácio',
  'throne': 'Trono', 'kingdom': 'Reino', 'empire': 'Império', 'nation': 'Nação', 'nations': 'Nações',
  'tribes': 'Tribos', 'tribe': 'Tribo', 'census': 'Censo', 'numbering': 'Recenseamento',
  'israelites': 'israelitas', 'philistines': 'filisteus', 'egyptians': 'egípcios',
  'babylonians': 'babilônios', 'assyrians': 'assírios', 'syrians': 'sírios',
  'moabites': 'moabitas', 'ammonites': 'amonitas', 'edomites': 'edomitas',
  'midianites': 'midianitas', 'amalekites': 'amalequitas', 'canaanites': 'cananeus',
  'amorites': 'amorreus', 'hittites': 'heteus', 'aram': 'Arã', 'arameans': 'arameus',
  'chaldeans': 'caldeus', 'persians': 'persas', 'greeks': 'gregos',
  'romans': 'romanos', 'jews': 'judeus', 'gentiles': 'gentios', 'samaritans': 'samaritanos',
  'church': 'Igreja', 'churches': 'Igrejas', 'council': 'Concílio',
  'letter': 'Carta', 'letters': 'Cartas', 'epistle': 'Epístola', 'writes': 'escreve', 'written': 'escrito',
  'book': 'Livro', 'gospel': 'Evangelho', 'scroll': 'Rolo',
  'first': '1ª', 'second': '2ª', 'third': '3ª', 'fourth': '4ª', 'last': 'última', 'final': 'final',
  'great': 'grande', 'new': 'novo', 'old': 'antigo', 'young': 'jovem', 'northern': 'do Norte', 'southern': 'do Sul',
  'son': 'filho', 'sons': 'filhos', 'daughter': 'filha', 'daughters': 'filhas',
  'wife': 'esposa', 'wives': 'esposas', 'brother': 'irmão', 'brothers': 'irmãos',
  'sister': 'irmã', 'father': 'pai', 'mother': 'mãe', 'family': 'família',
  'people': 'povo', 'army': 'exército', 'spies': 'espias', 'elders': 'anciãos',
  'feast': 'Festa', 'festival': 'Festa', 'passover': 'Páscoa', 'sabbath': 'Sábado',
  'years': 'anos', 'year': 'ano', 'days': 'dias', 'day': 'dia',
  'months': 'meses', 'month': 'mês', 'week': 'semana', 'weeks': 'semanas',
  'peace': 'Paz', 'rest': 'Descanso', 'prosperity': 'Prosperidade', 'alliance': 'Aliança', 'treaty': 'Tratado',
  'sold': 'vendido', 'slavery': 'escravidão', 'enslaved': 'escravizado',
  'found': 'encontrado', 'lost': 'perdido', 'stolen': 'roubado', 'tested': 'provado', 'tempted': 'tentado',
  'raised': 'ressuscitado', 'raising': 'Ressurreição', 'resurrection': 'Ressurreição', 'ascension': 'Ascensão',
  'crucifixion': 'Crucificação', 'crucified': 'crucificado', 'burial': 'Sepultamento', 'buried': 'sepultado',
  'baptism': 'Batismo', 'baptized': 'batizado', 'conversion': 'Conversão', 'converted': 'convertido',
  'preaches': 'prega', 'preaching': 'Pregação', 'teaches': 'ensina', 'teaching': 'Ensino',
  'heavens': 'céus', 'heaven': 'céu', 'sun': 'sol', 'moon': 'lua', 'star': 'estrela',
  'golden': 'de ouro', 'bronze': 'de bronze', 'silver': 'de prata', 'stone': 'de pedra', 'calf': 'bezerro',
  'serpent': 'serpente', 'lions': 'leões', 'den': 'cova', 'furnace': 'fornalha', 'fiery': 'ardente',
  'wicked': 'ímpio', 'righteous': 'justo', 'evil': 'mal', 'good': 'bom'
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

/**
 * Converte a duração bruta do evento (ex.: "P40Y", "P930Y", "P7D", "40Y", "6 months")
 * em duração aproximada em anos (número decimal >= 0) para dimensionar as barras horizontais.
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
  if (ENTITY_NAME_OVERRIDES[low]) return ENTITY_NAME_OVERRIDES[low];
  return translatePersonName(clean) || clean;
}

function translateSingleProperNoun(word, preferPlace = false) {
  const clean = String(word || '').trim();
  if (!clean) return '';
  const low = clean.toLowerCase();

  if (ENTITY_NAME_OVERRIDES[low]) {
    return ENTITY_NAME_OVERRIDES[low];
  }

  if (Object.prototype.hasOwnProperty.call(WORD_GLOSSARY, low)) {
    return WORD_GLOSSARY[low] || clean;
  }

  if (ENGLISH_COMMON_SUFFIX_RE.test(clean)) {
    return clean;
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

  return ps || clean;
}

function translateEntityOrPhrase(raw, preferPlace = false) {
  const clean = String(raw || '').trim().replace(/^the\s+/i, '');
  if (!clean) return '';

  const low = clean.toLowerCase();
  if (ENTITY_NAME_OVERRIDES[low]) return ENTITY_NAME_OVERRIDES[low];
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

    if (/^[A-Z][a-zA-Z-]+'s$/.test(core) && i + 1 < words.length) {
      const nextTok = words[i + 1];
      const nm = /^([^A-Za-z0-9]*)([A-Za-z0-9'-]+)([^A-Za-z0-9]*)$/.exec(nextTok);
      if (nm) {
        const nextLow = nm[2].toLowerCase();
        if (Object.prototype.hasOwnProperty.call(WORD_GLOSSARY, nextLow) && WORD_GLOSSARY[nextLow]) {
          const base = core.slice(0, -2);
          const ptOwner = translateSingleProperNoun(base, false);
          let ptNoun = WORD_GLOSSARY[nextLow];
          if (i === 0) ptNoun = ptNoun.charAt(0).toUpperCase() + ptNoun.slice(1);
          out.push(`${lead}${ptNoun} de ${ptOwner}${nm[3]}`);
          i++;
          continue;
        }
      }
    }

    if (ENTITY_NAME_OVERRIDES[low]) {
      out.push(`${lead}${ENTITY_NAME_OVERRIDES[low]}${trail}`);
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

    if (/^[A-Z][a-zA-Z-]+'s$/.test(core)) {
      const base = core.slice(0, -2);
      const ptBase = translateSingleProperNoun(base, false);
      out.push(`${lead}de ${ptBase}${trail}`);
      continue;
    }

    if (/^[A-Z]/.test(core) && !ENGLISH_COMMON_SUFFIX_RE.test(core)) {
      const chosen = translateSingleProperNoun(core, false);
      out.push(`${lead}${chosen}${trail}`);
      continue;
    }

    out.push(tok);
  }

  const joined = out
    .join(' ')
    .replace(/\s+de\s+de\s+/gi, ' de ')
    .replace(/\s+/g, ' ')
    .trim();
  return joined ? joined.charAt(0).toUpperCase() + joined.slice(1) : rawTitle;
}

function capitalizeFirst(str) {
  const s = String(str || '').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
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
    if ((m = /^(?:The\s+)?Creation of (.+)$/i.exec(clean))) {
      result = `Criação de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Lifetime of (.+)$/i.exec(clean))) {
      result = `Vida de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Life of (.+)$/i.exec(clean))) {
      result = `Vida de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Birth of (.+)$/i.exec(clean))) {
      result = `Nascimento de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Death of (.+)$/i.exec(clean))) {
      result = `Morte de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Reign of (.+?) over (.+)$/i.exec(clean))) {
      result = `Reinado de ${translateEntityOrPhrase(m[1], false)} sobre ${translateEntityOrPhrase(m[2], true)}`;
    } else if ((m = /^(?:The\s+)?Reign of (.+)$/i.exec(clean))) {
      result = `Reinado de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(.+?)'s\s+Kingdom\s+begins$/i.exec(clean))) {
      result = `Início do Reino de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(.+?)'s\s+Reign\s+begins$/i.exec(clean))) {
      result = `Início do Reinado de ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Subjugation by (.+)$/i.exec(clean))) {
      result = `Subjugação por ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Oppression by (.+)$/i.exec(clean))) {
      result = `Opressão por ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(?:The\s+)?Deliverance by (.+)$/i.exec(clean))) {
      result = `Libertação por ${translateEntityOrPhrase(m[1], false)}`;
    } else if ((m = /^(.+?)\s+curses\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} amaldiçoa ${translateEntityOrPhrase(m[2], false)}`;
    } else if ((m = /^(.+?)\s+blesses\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} abençoa ${translateEntityOrPhrase(m[2], false)}`;
    } else if ((m = /^(.+?)\s+judges\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} julga ${translateEntityOrPhrase(m[2], true)}`;
    } else if ((m = /^(.+?)\s+rules\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} governa ${translateEntityOrPhrase(m[2], true)}`;
    } else if ((m = /^(.+?)\s+reigns\s+over\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} reina sobre ${translateEntityOrPhrase(m[2], true)}`;
    } else if ((m = /^(.+?)\s+flees\s+to\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} foge para ${translateEntityOrPhrase(m[2], true)}`;
    } else if ((m = /^(.+?)\s+flees\s+from\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} foge de ${translateEntityOrPhrase(m[2], false)}`;
    } else if ((m = /^(.+?)\s+flees\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} foge de ${translateEntityOrPhrase(m[2], false)}`;
    } else if ((m = /^Crossing\s+(?:the\s+)?(.+?)\s+into\s+(.+)$/i.exec(clean))) {
      result = `Travessia de ${translateEntityOrPhrase(m[1], true)} para ${translateEntityOrPhrase(m[2], true)}`;
    } else if ((m = /^Crossing\s+(?:the\s+)?(.+)$/i.exec(clean))) {
      result = `Travessia de ${translateEntityOrPhrase(m[1], true)}`;
    } else if ((m = /^Dividing\s+(?:the\s+)?(.+)$/i.exec(clean))) {
      result = `Divisão de ${translateEntityOrPhrase(m[1], true)}`;
    } else if ((m = /^(.+?)\s+Given$/i.exec(clean))) {
      result = `Entrega de ${translateFallbackTokens(m[1])}`;
    } else if ((m = /^(.+?)\s+Built$/i.exec(clean))) {
      result = `Construção de ${translateFallbackTokens(m[1])}`;
    } else if ((m = /^(.+?)\s+Rebuilt$/i.exec(clean))) {
      result = `Reconstrução de ${translateFallbackTokens(m[1])}`;
    } else if ((m = /^(.+?)\s+Destroyed$/i.exec(clean))) {
      result = `Destruição de ${translateFallbackTokens(m[1])}`;
    } else if ((m = /^(.+?)\s+Dedicated$/i.exec(clean))) {
      result = `Dedicação de ${translateFallbackTokens(m[1])}`;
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
    } else if ((m = /^(?:The\s+)?War (?:with|against) (?:the\s+)?(.+)$/i.exec(clean))) {
      result = `Guerra contra ${translateFallbackTokens(m[1])}`;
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
    } else if ((m = /^(.+?) returns to (.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} retorna a ${translateEntityOrPhrase(m[2], true)}`;
    } else if ((m = /^(.+?)\s+writes\s+(.+)$/i.exec(clean))) {
      result = `${translateEntityOrPhrase(m[1], false)} escreve ${translateFallbackTokens(m[2])}`;
    } else if ((m = /^(.+?)'s\s+(Life|Lifetime|Trial|Vision|Dream|Prayer|Song|Covenant|Blessing|Sin|Rebellion|Journey|Ministry|Reform|Reign|Conversion|Victory|Death|Birth|Kingdom)$/i.exec(clean))) {
      const nounMap = {
        life: 'Vida', lifetime: 'Vida', trial: 'Provação', vision: 'Visão',
        dream: 'Sonho', prayer: 'Oração', song: 'Cântico', covenant: 'Aliança',
        blessing: 'Bênção', sin: 'Pecado', rebellion: 'Rebelião', journey: 'Viagem',
        ministry: 'Ministério', reform: 'Reforma', reign: 'Reinado',
        conversion: 'Conversão', victory: 'Vitória', death: 'Morte',
        birth: 'Nascimento', kingdom: 'Reino'
      };
      const ptNoun = nounMap[m[2].toLowerCase()] || m[2];
      result = `${ptNoun} de ${translateEntityOrPhrase(m[1], false)}`;
    } else {
      result = translateFallbackTokens(clean);
    }
  }

  result = capitalizeFirst(
    result
      .replace(/\bTravessia de Rio Jordão\b/g, 'Travessia do Rio Jordão')
      .replace(/\bDivisão de Terra\b/g, 'Divisão da Terra')
      .replace(/\bConstrução de Tabernáculo\b/g, 'Construção do Tabernáculo')
      .replace(/\bConstrução de Templo\b/g, 'Construção do Templo')
      .replace(/\bDestruição de Templo\b/g, 'Destruição do Templo')
      .replace(/\bEntrega de Dez Mandamentos\b/g, 'Entrega dos Dez Mandamentos')
  );

  translatedTitleCache.set(clean, result);
  return result;
}

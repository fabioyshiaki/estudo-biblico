// Épocas políticas bíblicas, 6 Cidades de Refúgio (Js 20) e Estradas Antigas (AT/NT)
// Coordenadas no padrão Leaflet [lat, lng]

export const ROUTE_ERAS = [
  { id: 'patriarchs', label: 'Patriarcas', shortLabel: 'Patriarcas', icon: '⛺' },
  { id: 'exodus_conquest', label: 'Êxodo e Conquista', shortLabel: 'Êxodo/Josué', icon: '🏜️' },
  { id: 'monarchy_exile', label: 'Monarquia e Exílio', shortLabel: 'Reis/Exílio', icon: '👑' },
  { id: 'jesus', label: 'Ministério de Jesus', shortLabel: 'Jesus', icon: '✝️' },
  { id: 'church_paul', label: 'Igreja e Paulo', shortLabel: 'Atos/Paulo', icon: '⛵' }
];

export const REFUGE_CITIES = [
  {
    id: 'refuge_kedesh',
    name: 'Quedes (Galileia)',
    nameEn: 'Kedesh',
    tribe: 'Naftali',
    side: 'Ocidente do Jordão',
    lat: 33.1125,
    lng: 35.5333,
    ref: { book: 6, chapter: 20, verse: 7, label: 'Js 20:7' },
    note: 'Cidade de refúgio do norte, nas montanhas de Naftali (Alta Galileia).'
  },
  {
    id: 'refuge_shechem',
    name: 'Siquém',
    nameEn: 'Shechem',
    tribe: 'Efraim',
    side: 'Ocidente do Jordão',
    lat: 32.2136,
    lng: 35.2817,
    ref: { book: 6, chapter: 20, verse: 7, label: 'Js 20:7' },
    note: 'Cidade de refúgio central, nas montanhas de Efraim entre os montes Ebal e Gerizim.'
  },
  {
    id: 'refuge_hebron',
    name: 'Hebrom (Quiriate-Arba)',
    nameEn: 'Hebron',
    tribe: 'Judá',
    side: 'Ocidente do Jordão',
    lat: 31.5247,
    lng: 35.1107,
    ref: { book: 6, chapter: 20, verse: 7, label: 'Js 20:7' },
    note: 'Cidade de refúgio do sul, na região montanhosa de Judá.'
  },
  {
    id: 'refuge_golan',
    name: 'Golã',
    nameEn: 'Golan',
    tribe: 'Manassés Oriental',
    side: 'Oriente do Jordão',
    lat: 32.8017,
    lng: 35.9481,
    ref: { book: 6, chapter: 20, verse: 8, label: 'Js 20:8' },
    note: 'Cidade de refúgio em Basã, na meia tribo oriental de Manassés.'
  },
  {
    id: 'refuge_ramoth',
    name: 'Ramote-Gileade',
    nameEn: 'Ramoth-gilead',
    tribe: 'Gade',
    side: 'Oriente do Jordão',
    lat: 32.5586,
    lng: 35.9992,
    ref: { book: 6, chapter: 20, verse: 8, label: 'Js 20:8' },
    note: 'Cidade de refúgio em Gileade, território da tribo de Gade.'
  },
  {
    id: 'refuge_bezer',
    name: 'Bezer',
    nameEn: 'Bezer',
    tribe: 'Rúben',
    side: 'Oriente do Jordão',
    lat: 31.6150,
    lng: 35.8750,
    ref: { book: 6, chapter: 20, verse: 8, label: 'Js 20:8' },
    note: 'Cidade de refúgio no planalto do deserto, território da tribo de Rúben.'
  }
];

export const POLITICAL_EPOCHS = [
  {
    id: 'tribes_12',
    order: 1,
    name: 'As 12 Tribos de Israel (Js 13–19)',
    shortName: '12 Tribos',
    period: 'c. 1400–1050 a.C.',
    scripture: 'Js 13–21',
    hasRefugeCities: true,
    summary: 'Repartição das heranças tribais em Canaã e na Transjordânia (com as 6 Cidades de Refúgio de Josué 20). Levi recebeu 48 cidades distribuídas entre as tribos.',
    territories: [
      {
        id: 'tr_asher', name: 'Aser', capital: 'Aco / Tiro (fronteira)', color: '#0ea5e9',
        labelAt: [33.04, 35.16],
        note: 'Faixa costeira fértil ao norte, do Carmelo até a fronteira de Sidom (Js 19:24–31).',
        polygon: [[33.36, 35.22], [33.32, 35.42], [32.72, 35.22], [32.76, 34.98], [33.10, 35.09], [33.36, 35.22]]
      },
      {
        id: 'tr_naphtali', name: 'Naftali', capital: 'Hazor / Quedes', color: '#0284c7',
        labelAt: [33.02, 35.48],
        note: 'Alta Galileia interior e margem oeste do Mar da Galileia (Js 19:32–39).',
        polygon: [[33.34, 35.42], [33.28, 35.68], [32.72, 35.56], [32.75, 35.34], [33.08, 35.30], [33.34, 35.42]]
      },
      {
        id: 'tr_zebulun', name: 'Zebulom', capital: 'Belém da Galileia / Nazaré (região)', color: '#06b6d4',
        labelAt: [32.75, 35.24],
        note: 'Baixa Galileia ocidental entre Aser, Naftali e Issacar (Js 19:10–16).',
        polygon: [[32.86, 35.14], [32.86, 35.37], [32.68, 35.37], [32.66, 35.12], [32.86, 35.14]]
      },
      {
        id: 'tr_issachar', name: 'Issacar', capital: 'Jezreel / Suném', color: '#14b8a6',
        labelAt: [32.58, 35.42],
        note: 'Vale fértil de Jezreel, Monte Tabor e acesso ao Jordão (Js 19:17–23).',
        polygon: [[32.72, 35.30], [32.72, 35.57], [32.47, 35.56], [32.48, 35.25], [32.72, 35.30]]
      },
      {
        id: 'tr_manasseh_w', name: 'Manassés (Ocidental)', capital: 'Megido / Tirza / Dotã', color: '#10b981',
        labelAt: [32.38, 35.18],
        note: 'Norte da região montanhosa central até o litoral de Dor e o vale de Jezreel (Js 17).',
        polygon: [[32.66, 34.94], [32.55, 35.56], [32.22, 35.55], [32.24, 34.86], [32.66, 34.94]]
      },
      {
        id: 'tr_manasseh_e', name: 'Manassés (Oriental / Basã)', capital: 'Astarote / Golã', color: '#059669',
        labelAt: [32.86, 35.96],
        note: 'Planalto de Basã e Golã a leste do Mar da Galileia (Js 13:29–31).',
        polygon: [[33.28, 35.68], [33.24, 36.40], [32.48, 36.25], [32.50, 35.60], [33.28, 35.68]]
      },
      {
        id: 'tr_ephraim', name: 'Efraim', capital: 'Siló / Siquém', color: '#16a34a',
        labelAt: [32.08, 35.18],
        note: 'Coração montanhoso de Israel; abrigou o Tabernáculo em Siló (Js 16).',
        polygon: [[32.24, 34.86], [32.22, 35.54], [31.94, 35.50], [31.96, 34.96], [32.24, 34.86]]
      },
      {
        id: 'tr_dan', name: 'Dã (Herança Inicial)', capital: 'Zorá / Estaol / Jope', color: '#84cc16',
        labelAt: [31.95, 34.86],
        note: 'Planície costeira ocidental; parte da tribo migrou depois para Laís/Dã no extremo norte (Js 19:40–48; Jz 18).',
        polygon: [[32.14, 34.74], [32.10, 35.00], [31.78, 35.02], [31.82, 34.70], [32.14, 34.74]]
      },
      {
        id: 'tr_benjamin', name: 'Benjamim', capital: 'Gibeom / Gibeá / Jericó', color: '#eab308',
        labelAt: [31.86, 35.26],
        note: 'Faixa estratégica entre Efraim e Judá, incluindo Betel, Gibeá, Jericó e o norte de Jerusalém (Js 18:11–28).',
        polygon: [[31.95, 35.02], [31.94, 35.51], [31.76, 35.50], [31.77, 35.04], [31.95, 35.02]]
      },
      {
        id: 'tr_judah', name: 'Judá', capital: 'Hebrom / Jerusalém / Belém', color: '#d97706',
        labelAt: [31.54, 35.12],
        note: 'Maior território ocidental, abrangendo as montanhas de Judá, a Sefelá e o deserto até o Mar Morto (Js 15).',
        polygon: [[31.78, 34.74], [31.76, 35.46], [31.05, 35.38], [31.08, 34.74], [31.42, 34.68], [31.78, 34.74]]
      },
      {
        id: 'tr_simeon', name: 'Simeão', capital: 'Berseba / Ziclague', color: '#f59e0b',
        labelAt: [31.22, 34.76],
        note: 'Herança encravada no sul de Judá, centrada no Neguebe e em Berseba (Js 19:1–9).',
        polygon: [[31.40, 34.54], [31.38, 34.98], [31.04, 34.96], [31.06, 34.50], [31.40, 34.54]]
      },
      {
        id: 'tr_gad', name: 'Gade', capital: 'Ramote-Gileade / Maanaim', color: '#8b5cf6',
        labelAt: [32.18, 35.78],
        note: 'Região montanhosa de Gileade e margem oriental do vale do Jordão (Js 13:24–28).',
        polygon: [[32.50, 35.56], [32.48, 36.10], [31.88, 36.02], [31.88, 35.55], [32.50, 35.56]]
      },
      {
        id: 'tr_reuben', name: 'Rúben', capital: 'Hesbom / Medeba / Bezer', color: '#a855f7',
        labelAt: [31.65, 35.78],
        note: 'Planalto da Transjordânia desde o ribeiro de Arnom até as planícies de Moabe (Js 13:15–23).',
        polygon: [[31.88, 35.54], [31.88, 36.04], [31.44, 36.00], [31.44, 35.55], [31.88, 35.54]]
      },
      {
        id: 'tr_philistia', name: 'Filístia (Pentápole)', capital: 'Gaza / Asdode / Ascalom / Ecrom / Gate', color: '#dc2626',
        labelAt: [31.58, 34.54],
        note: 'Cinco cidades-Estado filisteias no litoral sul, constantes adversárias nos dias de Juízes e Samuel.',
        polygon: [[31.84, 34.62], [31.78, 34.78], [31.34, 34.62], [31.42, 34.36], [31.84, 34.62]]
      }
    ]
  },
  {
    id: 'divided_kingdom',
    order: 2,
    name: 'Reino Dividido e Vizinhos (c. 930–722 a.C.)',
    shortName: 'Reino Dividido',
    period: '930–722 a.C.',
    scripture: '1Rs 12 – 2Rs 17',
    hasRefugeCities: false,
    summary: 'Após Salomão, a monarquia divide-se entre o Reino do Norte (Israel, 10 tribos) e o Reino do Sul (Judá, dinastia davídica), cercados por Arã, Fenícia, Filístia, Amom, Moabe e Edom.',
    territories: [
      {
        id: 'dk_israel', name: 'Reino de Israel (Norte)', capital: 'Samaria (antes Siquém / Tirza)', color: '#2563eb',
        labelAt: [32.42, 35.34],
        note: 'Dez tribos sob Jeroboão e dinastias posteriores até a queda para a Assíria em 722 a.C.',
        polygon: [[33.26, 35.12], [33.24, 35.95], [31.92, 35.85], [31.92, 34.86], [32.82, 35.00], [33.26, 35.12]]
      },
      {
        id: 'dk_judah', name: 'Reino de Judá (Sul)', capital: 'Jerusalém', color: '#d97706',
        labelAt: [31.48, 35.06],
        note: 'Tribos de Judá e Benjamim (com Simeão), preservando o Templo e a linhagem de Davi até 586 a.C.',
        polygon: [[31.90, 34.78], [31.86, 35.48], [30.95, 35.34], [31.02, 34.56], [31.44, 34.68], [31.90, 34.78]]
      },
      {
        id: 'dk_philistia', name: 'Filístia', capital: 'Gaza / Asdode / Ecrom', color: '#dc2626',
        labelAt: [31.56, 34.50],
        note: 'Faixa costeira a oeste de Judá.',
        polygon: [[31.86, 34.62], [31.80, 34.78], [31.26, 34.52], [31.42, 34.32], [31.86, 34.62]]
      },
      {
        id: 'dk_phoenicia', name: 'Fenícia', capital: 'Tiro / Sidom', color: '#7c3aed',
        labelAt: [33.55, 35.42],
        note: 'Potência marítima e comercial aliada de Salomão e posteriormente de Acabe.',
        polygon: [[34.40, 35.75], [34.35, 36.02], [33.15, 35.38], [33.20, 35.12], [34.40, 35.75]]
      },
      {
        id: 'dk_aram', name: 'Arã (Síria)', capital: 'Damasco', color: '#059669',
        labelAt: [33.42, 36.45],
        note: 'Reino arameu liderado por Ben-Hadade e Hazael em frequentes guerras por Ramote-Gileade.',
        polygon: [[34.25, 36.05], [34.20, 37.30], [32.65, 37.05], [32.72, 35.95], [34.25, 36.05]]
      },
      {
        id: 'dk_ammon', name: 'Amom', capital: 'Rabá (Amã)', color: '#0d9488',
        labelAt: [31.98, 36.05],
        note: 'Descendentes de Ló a leste de Gileade.',
        polygon: [[32.30, 35.86], [32.30, 36.40], [31.76, 36.32], [31.76, 35.84], [32.30, 35.86]]
      },
      {
        id: 'dk_moab', name: 'Moabe', capital: 'Dibom / Quir-Haresete', color: '#ea580c',
        labelAt: [31.34, 35.86],
        note: 'Planalto a leste do Mar Morto (Estela de Mesa, 2Rs 3).',
        polygon: [[31.76, 35.56], [31.76, 36.22], [30.98, 36.12], [30.98, 35.52], [31.76, 35.56]]
      },
      {
        id: 'dk_edom', name: 'Edom', capital: 'Bozra / Sela', color: '#b91c1c',
        labelAt: [30.42, 35.62],
        note: 'Descendentes de Esaú nas montanhas de Seir, ao sul do Mar Morto (Obadias).',
        polygon: [[30.98, 35.34], [30.98, 36.05], [29.55, 35.82], [29.60, 34.96], [30.98, 35.34]]
      }
    ]
  },
  {
    id: 'ot_empires',
    order: 3,
    name: 'Grandes Impérios do Antigo Testamento',
    shortName: 'Impérios AT',
    period: 'séc. XV–V a.C.',
    scripture: 'Êx; 2Rs; Is; Jr; Ez; Dn; Ed; Ne; Et',
    hasRefugeCities: false,
    summary: 'Visão comparativa dos quatro grandes centros imperiais que moldaram a história de Israel: Egito, Assíria, Babilônia e Império Medo-Persa.',
    territories: [
      {
        id: 'emp_egypt', name: 'Egito', capital: 'Mênfis / Tebas / Zoã', color: '#ca8a04',
        labelAt: [29.4, 31.2],
        note: 'Potência do Vale do Nilo desde José e o Êxodo até Faraó Neco em Megido.',
        polygon: [[31.5, 28.8], [31.3, 33.4], [25.5, 33.2], [25.5, 29.2], [31.5, 28.8]]
      },
      {
        id: 'emp_assyria', name: 'Império Assírio (Núcleo e Expansão)', capital: 'Nínive / Assur', color: '#dc2626',
        labelAt: [36.4, 42.1],
        note: 'Conquistou o Reino do Norte em 722 a.C. (Salmaneser V / Sargão II) e sitiou Jerusalém sob Senaqueribe em 701 a.C.',
        polygon: [[38.0, 37.5], [38.0, 45.0], [34.5, 44.8], [34.3, 36.5], [38.0, 37.5]]
      },
      {
        id: 'emp_babylon', name: 'Império Neobabilônico', capital: 'Babilônia', color: '#7c3aed',
        labelAt: [32.7, 44.2],
        note: 'Sob Nabucodonosor II, destruiu Jerusalém (586 a.C.) e levou Judá ao exílio por 70 anos.',
        polygon: [[34.8, 38.0], [34.6, 46.8], [30.2, 47.6], [30.5, 38.5], [34.8, 38.0]]
      },
      {
        id: 'emp_persia', name: 'Império Medo-Persa', capital: 'Susã / Ecbatana / Persépolis', color: '#059669',
        labelAt: [32.4, 49.6],
        note: 'Sob Ciro, Dario e Artaxerxes, decretou o retorno dos judeus e a reconstrução do Templo e de Jerusalém (Ed, Ne, Et).',
        polygon: [[37.2, 45.2], [37.0, 54.0], [28.5, 53.5], [29.5, 46.5], [37.2, 45.2]]
      }
    ]
  },
  {
    id: 'jesus_palestine',
    order: 4,
    name: 'Palestina no Tempo de Jesus (séc. I)',
    shortName: 'Tempo de Jesus',
    period: 'c. 4 a.C.–37 d.C.',
    scripture: 'Mt; Mc; Lc 3:1; Jo',
    hasRefugeCities: false,
    summary: 'Divisão política herdada após Herodes, o Grande (Lucas 3:1): Judeia/Samaria sob prefeito romano, Galileia e Pereia sob Herodes Antipas, Itureia/Gaulanite sob Filipe e a Liga da Decápolis.',
    territories: [
      {
        id: 'jp_judea', name: 'Judeia, Samaria e Idumeia (Prefeito Romano)', capital: 'Cesareia / Jerusalém', color: '#dc2626',
        labelAt: [31.82, 35.10],
        note: 'Província governada por Pôncio Pilatos (26–36 d.C.); reúne Judeia, Samaria e Idumeia.',
        polygon: [[32.54, 34.86], [32.48, 35.56], [31.12, 35.42], [31.16, 34.44], [32.08, 34.74], [32.54, 34.86]]
      },
      {
        id: 'jp_galilee', name: 'Galileia (Herodes Antipas)', capital: 'Tiberíades / Séforis', color: '#2563eb',
        labelAt: [32.84, 35.34],
        note: 'Centro do ministério de Jesus (Nazaré, Caná, Cafarnaum, Naim e Mar da Galileia).',
        polygon: [[33.18, 35.12], [33.16, 35.60], [32.55, 35.55], [32.58, 35.06], [33.18, 35.12]]
      },
      {
        id: 'jp_perea', name: 'Pereia (Herodes Antipas)', capital: 'Maquero / Betarã', color: '#3b82f6',
        labelAt: [31.92, 35.68],
        note: 'Faixa a leste do rio Jordão também governada por Herodes Antipas; palco do ministério de João Batista e da subida final de Jesus.',
        polygon: [[32.42, 35.56], [32.40, 35.86], [31.48, 35.84], [31.48, 35.55], [32.42, 35.56]]
      },
      {
        id: 'jp_philip', name: 'Itureia, Traconites e Gaulanite (Tetrarca Filipe)', capital: 'Cesareia de Filipe / Betsaida', color: '#059669',
        labelAt: [33.05, 35.92],
        note: 'Território ao nordeste do Mar da Galileia governado por Filipe, filho de Herodes (Lc 3:1).',
        polygon: [[33.42, 35.62], [33.38, 36.45], [32.72, 36.32], [32.74, 35.62], [33.42, 35.62]]
      },
      {
        id: 'jp_decapolis', name: 'Decápolis', capital: 'Citópolis / Gadara / Gerasa', color: '#d97706',
        labelAt: [32.52, 35.94],
        note: 'Confederação de dez cidades de cultura greco-romana ligadas à província da Síria (Mc 5:20; 7:31).',
        polygon: [[32.74, 35.60], [32.72, 36.32], [32.16, 36.26], [32.22, 35.58], [32.74, 35.60]]
      },
      {
        id: 'jp_phoenicia', name: 'Fenícia / Síria Romana', capital: 'Tiro / Sidom', color: '#7c3aed',
        labelAt: [33.42, 35.34],
        note: 'Região litorânea ao norte visitada por Jesus no episódio da mulher siro-fenícia (Mc 7:24).',
        polygon: [[33.76, 35.32], [33.70, 35.70], [33.16, 35.42], [33.18, 35.08], [33.76, 35.32]]
      },
      {
        id: 'jp_nabatea', name: 'Reino Nabateu', capital: 'Petra', color: '#b45309',
        labelAt: [30.78, 35.72],
        note: 'Reino árabe do rei Aretas IV (2Co 11:32), fronteiriço à Pereia e à Judeia.',
        polygon: [[31.48, 35.56], [31.48, 36.35], [29.95, 36.15], [30.05, 35.15], [31.48, 35.56]]
      }
    ]
  },
  {
    id: 'roman_empire',
    order: 5,
    name: 'Províncias Romanas do Século I (Atos e Epístolas)',
    shortName: 'Império Romano',
    period: 'c. 45–95 d.C.',
    scripture: 'Atos; Epístolas; Apocalipse',
    hasRefugeCities: false,
    summary: 'Mapa administrativo do Mediterrâneo Oriental no século I d.C., integrando as províncias percorridas por Paulo e as igrejas do Novo Testamento.',
    territories: [
      {
        id: 'italia', name: 'Itália', capital: 'Roma', color: '#8e44ad',
        labelAt: [42.0, 13.3],
        polygon: [[44.2, 10.0], [43.5, 13.7], [41.5, 16.2], [38.0, 16.0], [38.2, 15.2], [40.7, 13.9], [41.9, 12.2], [44.2, 10.0]]
      },
      {
        id: 'sicilia', name: 'Sicília', capital: 'Siracusa', color: '#9b59b6',
        labelAt: [37.5, 14.2],
        polygon: [[38.2, 12.5], [38.3, 15.6], [36.7, 15.2], [37.0, 13.5], [38.2, 12.5]]
      },
      {
        id: 'macedonia', name: 'Macedônia', capital: 'Tessalônica', color: '#2980b9',
        labelAt: [40.9, 22.8],
        polygon: [[41.9, 20.5], [41.6, 24.9], [40.2, 24.4], [39.9, 22.7], [40.0, 20.2], [41.9, 20.5]]
      },
      {
        id: 'achaia', name: 'Acaia', capital: 'Corinto', color: '#3498db',
        labelAt: [38.1, 22.6],
        polygon: [[39.8, 20.8], [39.4, 23.3], [37.6, 24.2], [36.5, 22.5], [37.8, 21.1], [39.8, 20.8]]
      },
      {
        id: 'creta', name: 'Creta', capital: 'Gortina', color: '#16a085',
        labelAt: [35.2, 24.9],
        polygon: [[35.6, 23.5], [35.4, 26.3], [34.9, 26.1], [35.0, 23.5], [35.6, 23.5]]
      },
      {
        id: 'asia', name: 'Ásia (Ásia Menor)', capital: 'Éfeso', color: '#27ae60',
        labelAt: [38.5, 28.1],
        polygon: [[40.2, 26.1], [40.0, 29.8], [37.1, 29.9], [36.6, 27.3], [38.5, 26.2], [40.2, 26.1]]
      },
      {
        id: 'galatia', name: 'Galácia (e Pisídia/Licaônia)', capital: 'Ancira', color: '#d35400',
        labelAt: [38.6, 32.3],
        polygon: [[40.5, 30.2], [40.2, 34.4], [37.2, 33.7], [37.4, 30.6], [39.0, 29.9], [40.5, 30.2]]
      },
      {
        id: 'pamphylia_lycia', name: 'Lícia e Panfília', capital: 'Perge / Mirra', color: '#e67e22',
        labelAt: [36.7, 30.4],
        polygon: [[37.3, 28.8], [37.2, 32.2], [36.1, 31.8], [36.1, 29.0], [37.3, 28.8]]
      },
      {
        id: 'cilicia', name: 'Cilícia', capital: 'Tarso', color: '#c0392b',
        labelAt: [36.9, 34.7],
        polygon: [[37.6, 32.4], [37.4, 36.4], [36.5, 36.1], [36.2, 33.0], [37.6, 32.4]]
      },
      {
        id: 'cyprus', name: 'Chipre', capital: 'Pafos', color: '#f39c12',
        labelAt: [35.0, 33.2],
        polygon: [[35.7, 34.6], [34.6, 33.1], [35.0, 32.2], [35.4, 33.6], [35.7, 34.6]]
      },
      {
        id: 'syria', name: 'Síria', capital: 'Antioquia', color: '#e74c3c',
        labelAt: [35.1, 36.8],
        polygon: [[37.2, 35.9], [36.9, 38.5], [33.1, 37.3], [33.1, 35.1], [36.2, 35.8], [37.2, 35.9]]
      },
      {
        id: 'judea', name: 'Judeia (e Galileia/Samaria)', capital: 'Cesareia / Jerusalém', color: '#1abc9c',
        labelAt: [31.9, 35.2],
        polygon: [[33.2, 35.0], [33.1, 35.9], [31.0, 35.7], [31.1, 34.3], [32.6, 34.8], [33.2, 35.0]]
      },
      {
        id: 'egypt', name: 'Egito', capital: 'Alexandria', color: '#b7950b',
        labelAt: [30.1, 31.3],
        polygon: [[31.5, 29.3], [31.2, 33.3], [27.5, 33.5], [27.5, 29.5], [31.5, 29.3]]
      }
    ]
  }
];

export const ANCIENT_ROADS = [
  // Grandes estradas comerciais do Antigo Testamento
  {
    id: 'patriarchs_way',
    era: 'ot',
    name: 'Caminho dos Patriarcas (Estrada da Crista Central)',
    note: 'Eixo montanhoso norte–sul ligando Berseba, Hebrom, Belém, Jerusalém, Betel, Siló, Siquém e Dotã — percorrido por Abraão, Jacó, Davi e Jesus.',
    coords: [[31.2449, 34.8408], [31.5247, 35.1107], [31.7054, 35.2024], [31.7781, 35.2353], [31.9419, 35.2219], [32.0558, 35.2894], [32.2136, 35.2817], [32.4136, 35.2400], [32.5578, 35.3278]]
  },
  {
    id: 'kings_highway',
    era: 'ot',
    name: 'Estrada dos Reis (King\'s Highway)',
    note: 'Grande rota transjordaniana de Eziom-Geber (Ácaba) a Damasco passando por Edom, Moabe, Rabá (Amom) e Gileade (Nm 20:17; 21:22).',
    coords: [[29.5500, 34.9500], [30.3200, 35.4800], [30.8400, 35.6000], [31.5000, 35.7800], [31.8000, 35.8100], [31.9500, 35.9300], [32.5586, 35.9992], [32.8500, 36.0200], [33.5138, 36.2765]]
  },
  {
    id: 'via_maris_ot',
    era: 'ot',
    name: 'Via Maris (Estrada do Mar)',
    note: 'Principal rodovia internacional do Antigo Oriente conectando o Egito à Mesopotâmia via Gaza, Afeque, passo de Megido, Mar da Galileia, Hazor e Damasco.',
    coords: [[30.8000, 31.8333], [31.1300, 33.8000], [31.5017, 34.4668], [31.7580, 34.6572], [32.1058, 34.9317], [32.5850, 35.1844], [32.8806, 35.5753], [33.0169, 35.5681], [33.5138, 36.2765]]
  },
  // Estradas imperiais romanas (Novo Testamento)
  {
    id: 'via_egnatia',
    era: 'nt',
    name: 'Via Egnatia',
    note: 'Estrada militar romana ligando o Adriático à Trácia; percorrida por Paulo entre Neápolis, Filipos, Anfípolis, Apolônia e Tessalônica (At 16–17).',
    coords: [[41.32, 19.45], [41.11, 20.80], [40.80, 21.40], [40.6401, 22.9444], [40.6350, 23.4850], [40.8244, 23.8481], [41.0131, 24.2869], [40.9396, 24.4069], [41.05, 26.30]]
  },
  {
    id: 'via_appia',
    era: 'nt',
    name: 'Via Ápia (Via Appia)',
    note: 'Estrada consular romana percorrida por Paulo de Putéoli, Praça de Ápio e Três Vendas até Roma (At 28:13–16).',
    coords: [[40.8240, 14.1223], [41.10, 13.85], [41.29, 13.25], [41.4517, 13.0283], [41.5861, 12.8783], [41.8902, 12.4922]]
  },
  {
    id: 'via_sebaste',
    era: 'nt',
    name: 'Via Sebaste (Ásia Menor)',
    note: 'Rede rodoviária da Galácia e Pisídia ligando Perge, Antioquia da Pisídia, Icônio, Listra, Derbe, Tarso e Antioquia da Síria (1ª e 2ª viagens).',
    coords: [[36.9608, 30.8533], [37.75, 30.65], [38.3056, 31.1897], [37.8716, 32.4846], [37.5750, 32.2389], [37.3536, 33.1642], [37.18, 34.78], [36.9165, 34.8952], [36.2021, 36.1604]]
  },
  {
    id: 'asia_royal_road',
    era: 'nt',
    name: 'Estrada Ocidental da Ásia (Circuito das 7 Igrejas)',
    note: 'Estrada postal circular da província da Ásia ligando Trôade, Pérgamo, Tiatira, Sardes, Filadélfia, Laodiceia, Éfeso e Esmirna.',
    coords: [[39.7506, 26.1567], [39.4906, 26.3369], [39.1325, 27.1842], [38.4237, 27.1428], [37.9411, 27.3419], [37.8358, 29.1086], [38.3508, 28.5172], [38.4883, 28.0403], [38.9186, 27.8386], [39.1325, 27.1842]]
  },
  {
    id: 'via_maris',
    era: 'nt',
    name: 'Estrada Costeira Romana do Levante',
    note: 'Rota costeira romana conectando Antioquia da Síria, Sidom, Tiro, Ptolemaida, Cesareia Marítima e o acesso a Jerusalém.',
    coords: [[36.2021, 36.1604], [34.88, 35.88], [33.5606, 35.3758], [33.2705, 35.1966], [32.9278, 35.0818], [32.5000, 34.8917], [31.7781, 35.2353]]
  }
];

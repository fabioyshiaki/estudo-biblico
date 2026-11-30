// Rotas bíblicas estruturadas do Antigo Testamento (coordenadas WGS84 + referências clicáveis)

export const OT_ROUTES = [
  {
    id: 'ot_abraham',
    order: 1,
    era: 'patriarchs',
    eraLabel: 'Patriarcas',
    name: 'Jornada de Abraão',
    shortName: 'Abraão',
    period: 'c. 2091–1991 a.C.',
    scriptureRange: 'Gn 11:31–25:10',
    actsRange: 'Gn 11:31–25:10',
    scriptureStart: { book: 1, chapter: 12, verse: 1 },
    actsStart: { book: 1, chapter: 12, verse: 1 },
    color: '#b45309',
    isTraditional: false,
    matchBooks: [{ book: 1, minChap: 11, maxChap: 25 }],
    summary: 'Chamado de Ur dos Caldeus, Abraão atravessa o Crescente Fértil até Canaã, peregrina pelo Egito, resgata Ló até Dã e recebe a promessa da aliança entre Hebrom, Berseba e o Monte Moriá.',
    companions: [
      { name: 'Abraão', originalName: 'Abraham', note: 'Patriarca da aliança' },
      { name: 'Sara', originalName: 'Sarah', note: 'Esposa de Abraão (Gn 11:29–23:19)' },
      { name: 'Ló', originalName: 'Lot', note: 'Sobrinho que parte de Ur até Betel (Gn 11:31–13:11)' },
      { name: 'Isaque', originalName: 'Isaac', note: 'Filho da promessa (Gn 21–22)' },
      { name: 'Terá', originalName: 'Terah', note: 'Pai de Abraão, de Ur até Harã (Gn 11:31–32)' }
    ],
    lettersWritten: [
      { book: 1, chapter: 12, verse: 1, label: 'Chamado de Abrão (Gn 12)' },
      { book: 1, chapter: 15, verse: 1, label: 'Aliança em Hebrom (Gn 15)' },
      { book: 1, chapter: 22, verse: 1, label: 'Sacrifício no Moriá (Gn 22)' }
    ],
    stops: [
      {
        seq: 1, name: 'Ur dos Caldeus', nameEn: 'Ur', lat: 30.9628, lng: 46.1031,
        province: 'Mesopotâmia', mode: 'start',
        acts: [{ book: 1, chapter: 11, verse: 31, label: 'Gn 11:31' }, { book: 44, chapter: 7, verse: 2, label: 'At 7:2–4' }],
        note: 'Cidade suméria no baixo Eufrates de onde Terá sai com Abrão, Sarai e Ló rumo a Canaã.'
      },
      {
        seq: 2, name: 'Harã', nameEn: 'Haran', lat: 36.8667, lng: 39.0333,
        province: 'Padã-Arã', mode: 'land',
        acts: [{ book: 1, chapter: 12, verse: 1, label: 'Gn 12:1–5' }],
        note: 'Após a morte de Terá, Abrão recebe o chamado definitivo aos 75 anos e segue para Canaã.'
      },
      {
        seq: 3, name: 'Siquém (Carvalho de Moré)', nameEn: 'Shechem', lat: 32.2136, lng: 35.2817,
        province: 'Canaã', mode: 'land',
        acts: [{ book: 1, chapter: 12, verse: 6, label: 'Gn 12:6–7' }],
        note: 'Primeiro altar erguido em Canaã após o Senhor prometer a terra à sua descendência.'
      },
      {
        seq: 4, name: 'Betel e Ai', nameEn: 'Bethel', lat: 31.9419, lng: 35.2219,
        province: 'Canaã', mode: 'land',
        acts: [{ book: 1, chapter: 12, verse: 8, label: 'Gn 12:8' }, { book: 1, chapter: 13, verse: 3, label: 'Gn 13:3–11' }],
        note: 'Segundo altar nas montanhas centrais; local da separação pacífica entre Abrão e Ló.'
      },
      {
        seq: 5, name: 'Egito', nameEn: 'Egypt', lat: 30.0444, lng: 31.2357,
        province: 'Egito', mode: 'land',
        acts: [{ book: 1, chapter: 12, verse: 10, label: 'Gn 12:10–20' }],
        note: 'Refúgio temporário durante grande fome em Canaã; retorno rico para o Neguebe e Betel.'
      },
      {
        seq: 6, name: 'Hebrom (Carvalhais de Manre)', nameEn: 'Hebron', lat: 31.5247, lng: 35.1107,
        province: 'Canaã', mode: 'land',
        acts: [{ book: 1, chapter: 13, verse: 18, label: 'Gn 13:18' }, { book: 1, chapter: 18, verse: 1, label: 'Gn 18:1–33' }],
        note: 'Residência principal de Abraão: aliança de Gênesis 15, visita dos três mensageiros e compra da caverna de Macpela (Gn 23).'
      },
      {
        seq: 7, name: 'Dã e Hobá (Resgate de Ló)', nameEn: 'Dan', lat: 33.2489, lng: 35.6522,
        province: 'Norte de Canaã', mode: 'land',
        acts: [{ book: 1, chapter: 14, verse: 14, label: 'Gn 14:14–16' }],
        note: 'Perseguição noturna com 318 homens contra Quedorlaomer para libertar Ló até o norte de Damasco.'
      },
      {
        seq: 8, name: 'Salém (Encontro com Melquisedeque)', nameEn: 'Jerusalem', lat: 31.7781, lng: 35.2353,
        province: 'Canaã', mode: 'land',
        acts: [{ book: 1, chapter: 14, verse: 18, label: 'Gn 14:18–20' }],
        note: 'Melquisedeque, rei de Salém e sacerdote do Deus Altíssimo, abençoa Abrão com pão e vinho.'
      },
      {
        seq: 9, name: 'Gerar', nameEn: 'Gerar', lat: 31.3833, lng: 34.6067,
        province: 'Neguebe / Filístia', mode: 'land',
        acts: [{ book: 1, chapter: 20, verse: 1, label: 'Gn 20:1–18' }],
        note: 'Estadia junto ao rei Abimeleque no sul de Canaã antes do nascimento de Isaque.'
      },
      {
        seq: 10, name: 'Berseba', nameEn: 'Beersheba', lat: 31.2449, lng: 34.8408,
        province: 'Neguebe', mode: 'land',
        acts: [{ book: 1, chapter: 21, verse: 31, label: 'Gn 21:31–34' }],
        note: 'Poço do juramento entre Abraão e Abimeleque; planta uma tamargueira e invoca o Deus Eterno.'
      },
      {
        seq: 11, name: 'Monte Moriá', nameEn: 'Mount Moriah', lat: 31.7781, lng: 35.2353,
        province: 'Canaã', mode: 'land',
        acts: [{ book: 1, chapter: 22, verse: 2, label: 'Gn 22:1–19' }, { book: 14, chapter: 3, verse: 1, label: '2Cr 3:1' }],
        note: 'Três dias de caminhada desde Berseba; prova de fé com Isaque e provisão do carneiro ("O Senhor proverá").'
      },
      {
        seq: 12, name: 'Hebrom (Caverna de Macpela)', nameEn: 'Hebron', lat: 31.5247, lng: 35.1107,
        province: 'Canaã', mode: 'land',
        acts: [{ book: 1, chapter: 23, verse: 19, label: 'Gn 23:19' }, { book: 1, chapter: 25, verse: 8, label: 'Gn 25:8–10' }],
        note: 'Primeira propriedade legal de Abraão em Canaã, onde são sepultados Sara e o próprio Abraão.'
      }
    ]
  },
  {
    id: 'ot_jacob',
    order: 2,
    era: 'patriarchs',
    eraLabel: 'Patriarcas',
    name: 'Jornada de Jacó (Harã e Retorno)',
    shortName: 'Jacó',
    period: 'c. 1929–1900 a.C.',
    scriptureRange: 'Gn 28:10–35:29',
    actsRange: 'Gn 28:10–35:29',
    scriptureStart: { book: 1, chapter: 28, verse: 10 },
    actsStart: { book: 1, chapter: 28, verse: 10 },
    color: '#d97706',
    isTraditional: false,
    matchBooks: [{ book: 1, minChap: 28, maxChap: 35 }],
    summary: 'Fugindo de Esaú, Jacó recebe a visão da escada em Betel, vive vinte anos com Labão em Harã e retorna pela Transjordânia, onde recebe o nome de Israel em Peniel.',
    companions: [
      { name: 'Jacó', originalName: 'Jacob', note: 'Renomeado Israel em Peniel (Gn 32:28)' },
      { name: 'Raquel', originalName: 'Rachel', note: 'Esposa de Jacó, sepultada junto a Belém (Gn 35:19)' },
      { name: 'Lia', originalName: 'Leah', note: 'Esposa de Jacó, mãe de seis tribos' },
      { name: 'Esaú', originalName: 'Esau', note: 'Reconciliação no retorno à Transjordânia (Gn 33)' }
    ],
    lettersWritten: [
      { book: 1, chapter: 28, verse: 12, label: 'Escada de Jacó em Betel (Gn 28)' },
      { book: 1, chapter: 32, verse: 24, label: 'Luta no vau de Jaboque (Gn 32)' }
    ],
    stops: [
      {
        seq: 1, name: 'Berseba', nameEn: 'Beersheba', lat: 31.2449, lng: 34.8408,
        province: 'Neguebe', mode: 'start',
        acts: [{ book: 1, chapter: 28, verse: 10, label: 'Gn 28:10' }],
        note: 'Partida solitária de Jacó rumo a Harã após receber a bênção de Isaque.'
      },
      {
        seq: 2, name: 'Betel (Luz)', nameEn: 'Bethel', lat: 31.9419, lng: 35.2219,
        province: 'Canaã', mode: 'land',
        acts: [{ book: 1, chapter: 28, verse: 11, label: 'Gn 28:11–22' }],
        note: 'Sonho da escada que ligava a terra ao céu; Jacó unge a pedra e faz voto ao Senhor.'
      },
      {
        seq: 3, name: 'Harã (Padã-Arã)', nameEn: 'Haran', lat: 36.8667, lng: 39.0333,
        province: 'Mesopotâmia', mode: 'land',
        acts: [{ book: 1, chapter: 29, verse: 1, label: 'Gn 29:1–31:21' }],
        note: 'Vinte anos servindo a Labão; casamentos com Lia e Raquel e nascimento de onze filhos e Diná.'
      },
      {
        seq: 4, name: 'Montes de Gileade (Mispá)', nameEn: 'Gilead', lat: 32.3333, lng: 35.7500,
        province: 'Transjordânia', mode: 'land',
        acts: [{ book: 1, chapter: 31, verse: 21, label: 'Gn 31:21–55' }],
        note: 'Labão alcança Jacó após sete dias; firmam o pacto de paz em Galeede / Mispá.'
      },
      {
        seq: 5, name: 'Maanaim', nameEn: 'Mahanaim', lat: 32.1950, lng: 35.6750,
        province: 'Transjordânia', mode: 'land',
        acts: [{ book: 1, chapter: 32, verse: 1, label: 'Gn 32:1–2' }],
        note: 'Anjos de Deus vêm ao encontro de Jacó ("Dois Acampamentos") antes de enfrentar Esaú.'
      },
      {
        seq: 6, name: 'Peniel (Rio Jaboque)', nameEn: 'Penuel', lat: 32.1860, lng: 35.6550,
        province: 'Transjordânia', mode: 'land',
        acts: [{ book: 1, chapter: 32, verse: 22, label: 'Gn 32:22–32' }],
        note: 'Luta noturna junto ao vau de Jaboque; Jacó recebe o novo nome de Israel.'
      },
      {
        seq: 7, name: 'Sucote', nameEn: 'Succoth', lat: 32.1967, lng: 35.6025,
        province: 'Vale do Jordão', mode: 'land',
        acts: [{ book: 1, chapter: 33, verse: 17, label: 'Gn 33:17' }],
        note: 'Após a reconciliação com Esaú, constrói casa e cabanas para o gado.'
      },
      {
        seq: 8, name: 'Siquém', nameEn: 'Shechem', lat: 32.2136, lng: 35.2817,
        province: 'Canaã', mode: 'land',
        acts: [{ book: 1, chapter: 33, verse: 18, label: 'Gn 33:18–34:31' }],
        note: 'Compra um terreno junto à cidade e ergue o altar El-Eloé-Israel.'
      },
      {
        seq: 9, name: 'Betel (Renovação)', nameEn: 'Bethel', lat: 31.9419, lng: 35.2219,
        province: 'Canaã', mode: 'land',
        acts: [{ book: 1, chapter: 35, verse: 1, label: 'Gn 35:1–15' }],
        note: 'Cumprimento do voto original e confirmação da promessa patriarcal.'
      },
      {
        seq: 10, name: 'Belém (Efrata)', nameEn: 'Bethlehem', lat: 31.7054, lng: 35.2024,
        province: 'Canaã', mode: 'land',
        acts: [{ book: 1, chapter: 35, verse: 16, label: 'Gn 35:16–20' }],
        note: 'Nascimento de Benjamim e morte e sepultamento de Raquel no caminho de Efrata.'
      },
      {
        seq: 11, name: 'Hebrom', nameEn: 'Hebron', lat: 31.5247, lng: 35.1107,
        province: 'Canaã', mode: 'land',
        acts: [{ book: 1, chapter: 35, verse: 27, label: 'Gn 35:27–29' }],
        note: 'Reencontro com seu pai Isaque em Manre antes da morte deste aos 180 anos.'
      }
    ]
  },
  {
    id: 'ot_joseph',
    order: 3,
    era: 'patriarchs',
    eraLabel: 'Patriarcas',
    name: 'José e a Descida ao Egito',
    shortName: 'José no Egito',
    period: 'c. 1898–1805 a.C.',
    scriptureRange: 'Gn 37:1–50:26',
    actsRange: 'Gn 37:1–50:26',
    scriptureStart: { book: 1, chapter: 37, verse: 12 },
    actsStart: { book: 1, chapter: 37, verse: 12 },
    color: '#ca8a04',
    isTraditional: false,
    matchBooks: [{ book: 1, minChap: 37, maxChap: 50 }],
    summary: 'Enviado de Hebrom para procurar os irmãos, José é vendido em Dotã, elevado a governador no Egito, acolhe a família em Gósen e lidera o cortejo fúnebre de Jacó de volta a Hebrom.',
    companions: [
      { name: 'José', originalName: 'Joseph', note: 'Filho de Jacó, governador do Egito' },
      { name: 'Jacó', originalName: 'Jacob', note: 'Desce ao Egito com 70 pessoas (Gn 46)' },
      { name: 'Judá', originalName: 'Judah', note: 'Intercessor por Benjamim (Gn 44)' },
      { name: 'Benjamim', originalName: 'Benjamin', note: 'Irmão mais novo de José' }
    ],
    lettersWritten: [
      { book: 1, chapter: 37, verse: 17, label: 'José vendido em Dotã (Gn 37)' },
      { book: 1, chapter: 46, verse: 1, label: 'Descida de Israel ao Egito (Gn 46)' },
      { book: 1, chapter: 50, verse: 7, label: 'Cortejo até Macpela (Gn 50)' }
    ],
    stops: [
      {
        seq: 1, name: 'Hebrom (Vale de Hebrom)', nameEn: 'Hebron', lat: 31.5247, lng: 35.1107,
        province: 'Canaã', mode: 'start',
        acts: [{ book: 1, chapter: 37, verse: 14, label: 'Gn 37:14' }],
        note: 'Jacó envia José, aos 17 anos, para saber notícias dos irmãos que apascentavam o rebanho.'
      },
      {
        seq: 2, name: 'Siquém', nameEn: 'Shechem', lat: 32.2136, lng: 35.2817,
        province: 'Canaã', mode: 'land',
        acts: [{ book: 1, chapter: 37, verse: 15, label: 'Gn 37:15–17' }],
        note: 'Um homem informa a José que os irmãos seguiram para Dotã.'
      },
      {
        seq: 3, name: 'Dotã', nameEn: 'Dothan', lat: 32.4136, lng: 35.2400,
        province: 'Canaã', mode: 'land',
        acts: [{ book: 1, chapter: 37, verse: 17, label: 'Gn 37:17–28' }],
        note: 'Jogado numa cisterna junto à rota das caravanas e vendido por 20 peças de prata aos ismaelitas.'
      },
      {
        seq: 4, name: 'Berseba (Visão de Jacó)', nameEn: 'Beersheba', lat: 31.2449, lng: 34.8408,
        province: 'Neguebe', mode: 'land',
        acts: [{ book: 1, chapter: 46, verse: 1, label: 'Gn 46:1–5' }],
        note: 'Anos depois, Jacó oferece sacrifícios aqui e Deus promete descer com ele ao Egito e fazê-lo grande nação.'
      },
      {
        seq: 5, name: 'Gósen', nameEn: 'Goshen', lat: 30.7865, lng: 31.8300,
        province: 'Delta do Nilo', mode: 'land',
        acts: [{ book: 1, chapter: 46, verse: 28, label: 'Gn 46:28–47:11' }],
        note: 'Reencontro emocionante entre Jacó e José; terra fértil onde Israel se multiplica por gerações.'
      },
      {
        seq: 6, name: 'Mênfis / Om (Corte do Faraó)', nameEn: 'Memphis', lat: 29.8447, lng: 31.2508,
        province: 'Egito', mode: 'land',
        acts: [{ book: 1, chapter: 41, verse: 41, label: 'Gn 41:41–46' }],
        note: 'Sede administrativa do Baixo Egito onde José interpreta os sonhos do Faraó e administra os celeiros.'
      },
      {
        seq: 7, name: 'Hebrom (Sepultamento de Jacó)', nameEn: 'Hebron', lat: 31.5247, lng: 35.1107,
        province: 'Canaã', mode: 'land',
        acts: [{ book: 1, chapter: 50, verse: 7, label: 'Gn 50:7–14' }],
        note: 'Grande cortejo egípcio e israelita conduz o corpo de Jacó até a caverna de Macpela.'
      }
    ]
  },
  {
    id: 'ot_exodus',
    order: 4,
    era: 'exodus_conquest',
    eraLabel: 'Êxodo e Conquista',
    name: 'Rota do Êxodo e Deserto',
    shortName: 'Êxodo',
    period: 'c. 1446–1406 a.C. (ou séc. XIII a.C.)',
    scriptureRange: 'Êx 12:37–Dt 34:12',
    actsRange: 'Êx 12:37–Dt 34:12',
    scriptureStart: { book: 2, chapter: 12, verse: 37 },
    actsStart: { book: 2, chapter: 12, verse: 37 },
    color: '#dc2626',
    isTraditional: true,
    matchBooks: [
      { book: 2, minChap: 12, maxChap: 40 },
      { book: 4, minChap: 10, maxChap: 33 },
      { book: 5, minChap: 1, maxChap: 34 }
    ],
    summary: 'Traçado tradicional pela Península do Sinai (vários acampamentos e o próprio Monte Sinai possuem identificações debatidas entre estudiosos). Acompanhe o itinerário de Êxodo e Números 33.',
    companions: [
      { name: 'Moisés', originalName: 'Moses', note: 'Libertador e legislador de Israel' },
      { name: 'Arão', originalName: 'Aaron', note: 'Sumo Sacerdote, falecido no Monte Hor (Nm 20:28)' },
      { name: 'Miriã', originalName: 'Miriam', note: 'Profetisa, falecida em Cades (Nm 20:1)' },
      { name: 'Josué', originalName: 'Joshua', note: 'Auxiliar de Moisés e sucessor (Êx 17:9; Dt 34:9)' },
      { name: 'Calebe', originalName: 'Caleb', note: 'Espia fiel enviado de Cades-Barneia (Nm 13–14)' }
    ],
    lettersWritten: [
      { book: 2, chapter: 14, verse: 1, label: 'Travessia do Mar Vermelho (Êx 14)' },
      { book: 2, chapter: 20, verse: 1, label: 'Os Dez Mandamentos (Êx 20)' },
      { book: 4, chapter: 33, verse: 1, label: 'Lista das 42 jornadas (Nm 33)' }
    ],
    stops: [
      {
        seq: 1, name: 'Ramessés', nameEn: 'Rameses', lat: 30.8000, lng: 31.8333,
        province: 'Gósen (Egito)', mode: 'start',
        acts: [{ book: 2, chapter: 12, verse: 37, label: 'Êx 12:37' }, { book: 4, chapter: 33, verse: 3, label: 'Nm 33:3–5' }],
        note: 'Ponto de partida de Israel após a noite da Páscoa.'
      },
      {
        seq: 2, name: 'Sucote', nameEn: 'Succoth', lat: 30.5520, lng: 32.0990,
        province: 'Egito Oriental', mode: 'land',
        acts: [{ book: 2, chapter: 12, verse: 37, label: 'Êx 12:37' }, { book: 2, chapter: 13, verse: 20, label: 'Êx 13:20' }],
        note: 'Primeiro acampamento após a saída; instituição dos pães asmos.'
      },
      {
        seq: 3, name: 'Etã', nameEn: 'Etham', lat: 30.6000, lng: 32.2800,
        province: 'Borda do Deserto', mode: 'land',
        acts: [{ book: 2, chapter: 13, verse: 20, label: 'Êx 13:20–22' }],
        note: 'Na extremidade do deserto, guiados pela coluna de nuvem e pela coluna de fogo.'
      },
      {
        seq: 4, name: 'Mar Vermelho (Pi-Hairote)', nameEn: 'Red Sea', lat: 30.0000, lng: 32.5500,
        province: 'Istmo de Suez', mode: 'sea',
        acts: [{ book: 2, chapter: 14, verse: 2, label: 'Êx 14:2–31' }, { book: 2, chapter: 15, verse: 1, label: 'Êx 15:1–21' }],
        note: 'Abertura das águas, livramento definitivo do exército de Faraó e cântico de Moisés e Miriã.'
      },
      {
        seq: 5, name: 'Mara e Elim', nameEn: 'Elim', lat: 29.2900, lng: 32.9800,
        province: 'Deserto de Sur', mode: 'land',
        acts: [{ book: 2, chapter: 15, verse: 23, label: 'Êx 15:23–27' }],
        note: 'Águas amargas purificadas em Mara; descanso junto às 12 fontes e 70 palmeiras de Elim.'
      },
      {
        seq: 6, name: 'Deserto de Sim', nameEn: 'Sin', lat: 28.9500, lng: 33.3000,
        province: 'Sinai', mode: 'land',
        acts: [{ book: 2, chapter: 16, verse: 1, label: 'Êx 16:1–35' }],
        note: 'Primeira provisão do maná e das codornizes, com a observância semanal do sábado.'
      },
      {
        seq: 7, name: 'Refidim', nameEn: 'Rephidim', lat: 28.7100, lng: 33.6200,
        province: 'Sinai', mode: 'land',
        acts: [{ book: 2, chapter: 17, verse: 1, label: 'Êx 17:1–16' }],
        note: 'Água da rocha em Massá/Meribá e vitória sobre os amalequitas com as mãos erguidas de Moisés.'
      },
      {
        seq: 8, name: 'Monte Sinai / Horebe', nameEn: 'Mount Sinai', lat: 28.5392, lng: 33.9750,
        province: 'Península do Sinai (trad.)', mode: 'land',
        acts: [{ book: 2, chapter: 19, verse: 1, label: 'Êx 19–24' }, { book: 2, chapter: 40, verse: 1, label: 'Êx 40 (Tabernáculo)' }],
        note: 'Quase um ano acampados: entrega dos Dez Mandamentos, aliança mosaica e construção do Tabernáculo.'
      },
      {
        seq: 9, name: 'Hazerote', nameEn: 'Hazeroth', lat: 28.8900, lng: 34.4200,
        province: 'Sinai Oriental', mode: 'land',
        acts: [{ book: 4, chapter: 11, verse: 35, label: 'Nm 11:35–12:16' }],
        note: 'Após Quibrote-Hataavá, episódio da oposição de Miriã e Arão.'
      },
      {
        seq: 10, name: 'Cades-Barneia', nameEn: 'Kadesh-barnea', lat: 30.6486, lng: 34.4214,
        province: 'Deserto de Parã / Zim', mode: 'land',
        acts: [{ book: 4, chapter: 13, verse: 26, label: 'Nm 13–14' }, { book: 4, chapter: 20, verse: 1, label: 'Nm 20:1–13' }],
        note: 'Envio dos doze espias, sentença dos 40 anos no deserto e morte de Miriã.'
      },
      {
        seq: 11, name: 'Eziom-Geber', nameEn: 'Ezion-geber', lat: 29.5500, lng: 34.9500,
        province: 'Golfo de Ácaba', mode: 'land',
        acts: [{ book: 4, chapter: 33, verse: 35, label: 'Nm 33:35–36' }, { book: 5, chapter: 2, verse: 8, label: 'Dt 2:8' }],
        note: 'Contorno ao sul de Edom antes de subir pelo leste em direção a Moabe.'
      },
      {
        seq: 12, name: 'Monte Hor', nameEn: 'Mount Hor', lat: 30.3175, lng: 35.4070,
        province: 'Fronteira de Edom', mode: 'land',
        acts: [{ book: 4, chapter: 20, verse: 22, label: 'Nm 20:22–29' }],
        note: 'Morte de Arão e transmissão das vestes sacerdotais a seu filho Eleazar.'
      },
      {
        seq: 13, name: 'Planícies de Moabe (Sitim)', nameEn: 'Shittim', lat: 31.8360, lng: 35.6500,
        province: 'Moabe', mode: 'land',
        acts: [{ book: 4, chapter: 22, verse: 1, label: 'Nm 22–26' }, { book: 5, chapter: 1, verse: 1, label: 'Dt 1–33' }],
        note: 'Último grande acampamento defronte a Jericó: oráculos de Balaão, segundo censo e discursos de Deuteronômio.'
      },
      {
        seq: 14, name: 'Monte Nebo (Pisga)', nameEn: 'Mount Nebo', lat: 31.7683, lng: 35.7253,
        province: 'Moabe', mode: 'land',
        acts: [{ book: 5, chapter: 34, verse: 1, label: 'Dt 34:1–8' }],
        note: 'Moisés contempla toda a Terra Prometida e morre aos 120 anos.'
      }
    ]
  },
  {
    id: 'ot_joshua',
    order: 5,
    era: 'exodus_conquest',
    eraLabel: 'Êxodo e Conquista',
    name: 'Conquista de Canaã (Josué)',
    shortName: 'Josué',
    period: 'c. 1406–1399 a.C.',
    scriptureRange: 'Js 3:1–18:1',
    actsRange: 'Js 3:1–18:1',
    scriptureStart: { book: 6, chapter: 3, verse: 1 },
    actsStart: { book: 6, chapter: 3, verse: 1 },
    color: '#ea580c',
    isTraditional: false,
    matchBooks: [{ book: 6, minChap: 1, maxChap: 24 }],
    summary: 'A estratégia em três frentes conduzida por Josué a partir de Gilgal: campanha central (Jericó e Ai), campanha do sul (coalizão de cinco reis) e campanha do norte (Hazor), culminando em Siló.',
    companions: [
      { name: 'Josué', originalName: 'Joshua', note: 'Comandante de Israel na conquista' },
      { name: 'Calebe', originalName: 'Caleb', note: 'Conquista Hebrom aos 85 anos (Js 14:6–15)' },
      { name: 'Raabe', originalName: 'Rahab', note: 'Acolheu os espias em Jericó (Js 2; 6:25)' },
      { name: 'Eleazar', originalName: 'Eleazar', note: 'Sumo Sacerdote na repartição da terra (Js 14:1)' }
    ],
    lettersWritten: [
      { book: 6, chapter: 6, verse: 1, label: 'Queda de Jericó (Js 6)' },
      { book: 6, chapter: 10, verse: 12, label: 'Sol detido sobre Gibeom (Js 10)' },
      { book: 6, chapter: 24, verse: 1, label: 'Renovação em Siquém (Js 24)' }
    ],
    stops: [
      {
        seq: 1, name: 'Sitim', nameEn: 'Shittim', lat: 31.8360, lng: 35.6500,
        province: 'Transjordânia', mode: 'start',
        acts: [{ book: 6, chapter: 2, verse: 1, label: 'Js 2:1–3:1' }],
        note: 'Envio dos dois espias a Jericó e preparação para cruzar o rio Jordão.'
      },
      {
        seq: 2, name: 'Gilgal', nameEn: 'Gilgal', lat: 31.8830, lng: 35.4830,
        province: 'Vale do Jordão', mode: 'land',
        acts: [{ book: 6, chapter: 4, verse: 19, label: 'Js 4:19–5:12' }],
        note: 'Base militar permanente após atravessar o Jordão a seco; erguem doze pedras memoriais e celebram a Páscoa.'
      },
      {
        seq: 3, name: 'Jericó', nameEn: 'Jericho', lat: 31.8711, lng: 35.4444,
        province: 'Canaã Central', mode: 'land',
        acts: [{ book: 6, chapter: 6, verse: 1, label: 'Js 6:1–27' }],
        note: 'Sete dias de marcha com a Arca da Aliança; queda das muralhas e livramento de Raabe.'
      },
      {
        seq: 4, name: 'Ai', nameEn: 'Ai', lat: 31.9169, lng: 35.2611,
        province: 'Canaã Central', mode: 'land',
        acts: [{ book: 6, chapter: 7, verse: 2, label: 'Js 7–8' }],
        note: 'Acesso estratégico ao planalto central conquistado por emboscada após o episódio de Acã.'
      },
      {
        seq: 5, name: 'Siquém (Ebal e Gerizim)', nameEn: 'Shechem', lat: 32.2136, lng: 35.2817,
        province: 'Montes de Efraim', mode: 'land',
        acts: [{ book: 6, chapter: 8, verse: 30, label: 'Js 8:30–35' }, { book: 6, chapter: 24, verse: 1, label: 'Js 24:1–28' }],
        note: 'Leitura pública da Lei entre os montes Ebal e Gerizim; palco posterior da despedida de Josué.'
      },
      {
        seq: 6, name: 'Gibeom e Bete-Horom', nameEn: 'Gibeon', lat: 31.8490, lng: 35.1840,
        province: 'Campanha do Sul', mode: 'land',
        acts: [{ book: 6, chapter: 9, verse: 3, label: 'Js 9–10:14' }],
        note: 'Aliança dos gibeonitas e marcha noturna de Josué derrotando a coalizão dos cinco reis amorreus.'
      },
      {
        seq: 7, name: 'Laquis', nameEn: 'Lachish', lat: 31.5653, lng: 34.8494,
        province: 'Sefelá (Sul)', mode: 'land',
        acts: [{ book: 6, chapter: 10, verse: 31, label: 'Js 10:31–35' }],
        note: 'Fortaleza chave da planície ocidental tomada na campanha do sul.'
      },
      {
        seq: 8, name: 'Hebrom e Debir', nameEn: 'Hebron', lat: 31.5247, lng: 35.1107,
        province: 'Montanhas de Judá', mode: 'land',
        acts: [{ book: 6, chapter: 10, verse: 36, label: 'Js 10:36–39' }, { book: 6, chapter: 14, verse: 13, label: 'Js 14:13–15' }],
        note: 'Consolidação do território montanhoso do sul, entregue depois por herança a Calebe.'
      },
      {
        seq: 9, name: 'Hazor (Campanha do Norte)', nameEn: 'Hazor', lat: 33.0169, lng: 35.5681,
        province: 'Alta Galileia', mode: 'land',
        acts: [{ book: 6, chapter: 11, verse: 1, label: 'Js 11:1–15' }],
        note: 'Vitória junto às Águas de Merom e tomada de Hazor, "cabeça de todos aqueles reinos".'
      },
      {
        seq: 10, name: 'Siló', nameEn: 'Shiloh', lat: 32.0558, lng: 35.2894,
        province: 'Efraim', mode: 'land',
        acts: [{ book: 6, chapter: 18, verse: 1, label: 'Js 18:1–10' }],
        note: 'Montagem do Tabernáculo e conclusão da repartição das heranças tribais.'
      }
    ]
  },
  {
    id: 'ot_ark',
    order: 6,
    era: 'monarchy_exile',
    eraLabel: 'Monarquia e Exílio',
    name: 'Percurso da Arca da Aliança',
    shortName: 'Arca da Aliança',
    period: 'c. 1100–960 a.C.',
    scriptureRange: '1Sm 4:1–2Sm 6:19; 1Rs 8',
    actsRange: '1Sm 4–7; 2Sm 6; 1Rs 8',
    scriptureStart: { book: 9, chapter: 4, verse: 1 },
    actsStart: { book: 9, chapter: 4, verse: 1 },
    color: '#9333ea',
    isTraditional: false,
    matchBooks: [
      { book: 9, minChap: 4, maxChap: 7 },
      { book: 10, minChap: 6, maxChap: 6 },
      { book: 13, minChap: 13, maxChap: 16 }
    ],
    summary: 'Da captura na batalha de Ebenézer até a entrada triunfal em Jerusalém: o trajeto da Arca pelas cidades filisteias, seu retorno milagroso e a entronização no Templo de Salomão.',
    companions: [
      { name: 'Samuel', originalName: 'Samuel', note: 'Profeta e juiz em Siló e Ramá' },
      { name: 'Eli', originalName: 'Eli', note: 'Sacerdote em Siló (1Sm 4:13–18)' },
      { name: 'Davi', originalName: 'David', note: 'Conduz a Arca para Jerusalém (2Sm 6)' },
      { name: 'Salomão', originalName: 'Solomon', note: 'Coloca a Arca no Santo dos Santos (1Rs 8)' }
    ],
    lettersWritten: [
      { book: 9, chapter: 5, verse: 1, label: 'A Arca em Asdode (1Sm 5)' },
      { book: 10, chapter: 6, verse: 12, label: 'Entrada em Jerusalém (2Sm 6)' },
      { book: 11, chapter: 8, verse: 1, label: 'Dedicação do Templo (1Rs 8)' }
    ],
    stops: [
      {
        seq: 1, name: 'Siló', nameEn: 'Shiloh', lat: 32.0558, lng: 35.2894,
        province: 'Efraim', mode: 'start',
        acts: [{ book: 9, chapter: 4, verse: 3, label: '1Sm 4:3–4' }],
        note: 'Santuário onde a Arca permanecia desde os dias de Josué antes de ser levada ao campo de batalha.'
      },
      {
        seq: 2, name: 'Ebenézer / Afeque', nameEn: 'Aphek', lat: 32.1058, lng: 34.9317,
        province: 'Fronteira Filisteia', mode: 'land',
        acts: [{ book: 9, chapter: 4, verse: 1, label: '1Sm 4:1–11' }],
        note: 'Derrota de Israel diante dos filisteus, morte de Hofni e Fineias e captura da Arca.'
      },
      {
        seq: 3, name: 'Asdode', nameEn: 'Ashdod', lat: 31.7580, lng: 34.6572,
        province: 'Filístia', mode: 'land',
        acts: [{ book: 9, chapter: 5, verse: 1, label: '1Sm 5:1–7' }],
        note: 'Colocada no templo de Dagom; a estátua cai prostrada diante da Arca e pragas atingem a cidade.'
      },
      {
        seq: 4, name: 'Gate', nameEn: 'Gath', lat: 31.7000, lng: 34.8472,
        province: 'Filístia', mode: 'land',
        acts: [{ book: 9, chapter: 5, verse: 8, label: '1Sm 5:8–9' }],
        note: 'Transferida pelos príncipes filisteus, provoca grande pânico e tumores na população.'
      },
      {
        seq: 5, name: 'Ecrom', nameEn: 'Ekron', lat: 31.7783, lng: 34.8519,
        province: 'Filístia', mode: 'land',
        acts: [{ book: 9, chapter: 5, verse: 10, label: '1Sm 5:10–6:12' }],
        note: 'Os moradores clamam pela devolução imediata; após sete meses, a Arca segue num carro novo puxado por duas vacas.'
      },
      {
        seq: 6, name: 'Bete-Semes', nameEn: 'Beth-shemesh', lat: 31.7506, lng: 34.9744,
        province: 'Judá', mode: 'land',
        acts: [{ book: 9, chapter: 6, verse: 12, label: '1Sm 6:12–21' }],
        note: 'Primeira cidade israelita a receber a Arca de volta no vale de Soreque.'
      },
      {
        seq: 7, name: 'Quiriate-Jearim', nameEn: 'Kiriath-jearim', lat: 31.8067, lng: 35.1067,
        province: 'Judá / Benjamim', mode: 'land',
        acts: [{ book: 9, chapter: 7, verse: 1, label: '1Sm 7:1–2' }, { book: 10, chapter: 6, verse: 2, label: '2Sm 6:2–11' }],
        note: 'Guardada na casa de Abinadabe por décadas até Davi iniciar o traslado (passando pela casa de Obede-Edom).'
      },
      {
        seq: 8, name: 'Jerusalém (Cidade de Davi e Templo)', nameEn: 'Jerusalem', lat: 31.7781, lng: 35.2353,
        province: 'Judá', mode: 'land',
        acts: [{ book: 10, chapter: 6, verse: 12, label: '2Sm 6:12–19' }, { book: 11, chapter: 8, verse: 1, label: '1Rs 8:1–11' }],
        note: 'Entrada celebrada com cânticos sob Davi e posterior entronização definitiva no Templo de Salomão.'
      }
    ]
  },
  {
    id: 'ot_david',
    order: 7,
    era: 'monarchy_exile',
    eraLabel: 'Monarquia e Exílio',
    name: 'Fuga de Davi de Saul',
    shortName: 'Fuga de Davi',
    period: 'c. 1020–1010 a.C.',
    scriptureRange: '1Sm 19:1–2Sm 2:4',
    actsRange: '1Sm 19–30 (e Salmos)',
    scriptureStart: { book: 9, chapter: 19, verse: 11 },
    actsStart: { book: 9, chapter: 19, verse: 11 },
    color: '#0d9488',
    isTraditional: false,
    matchBooks: [
      { book: 9, minChap: 19, maxChap: 31 },
      { book: 19, minChap: 34, maxChap: 34 },
      { book: 19, minChap: 52, maxChap: 59 },
      { book: 19, minChap: 142, maxChap: 142 }
    ],
    summary: 'O itinerário de Davi fugindo do rei Saul pelas montanhas, cavernas e desertos de Judá até a coroação em Hebrom — cenário histórico direto de vários Salmos de Davi.',
    companions: [
      { name: 'Davi', originalName: 'David', note: 'Ungido por Samuel, perseguido por Saul' },
      { name: 'Jônatas', originalName: 'Jonathan', note: 'Amigo fiel que renova a aliança em Zife (1Sm 23:16)' },
      { name: 'Abiatar', originalName: 'Abiathar', note: 'Sacerdote sobrevivente de Nobe (1Sm 22:20)' },
      { name: 'Abigail', originalName: 'Abigail', note: 'Esposa sábia de Carmelo/Maom (1Sm 25)' }
    ],
    lettersWritten: [
      { book: 19, chapter: 59, verse: 1, label: 'Sl 59 (Fuga de Gibeá)' },
      { book: 19, chapter: 52, verse: 1, label: 'Sl 52 (Doegue em Nobe)' },
      { book: 19, chapter: 34, verse: 1, label: 'Sl 34 e 56 (Em Gate)' },
      { book: 19, chapter: 57, verse: 1, label: 'Sl 57 e 142 (Caverna de Adulão)' },
      { book: 19, chapter: 54, verse: 1, label: 'Sl 54 (Traição dos zifeus)' }
    ],
    stops: [
      {
        seq: 1, name: 'Gibeá de Saul', nameEn: 'Gibeah', lat: 31.8233, lng: 35.2314,
        province: 'Benjamim', mode: 'start',
        acts: [{ book: 9, chapter: 19, verse: 11, label: '1Sm 19:11–17' }],
        lettersWrittenHere: [{ book: 19, chapter: 59, verse: 1, label: 'Salmo 59' }],
        note: 'Mical desce Davi pela janela à noite para escapar dos guardas de Saul.'
      },
      {
        seq: 2, name: 'Ramá (Naiote)', nameEn: 'Ramah', lat: 31.8542, lng: 35.2314,
        province: 'Benjamim', mode: 'land',
        acts: [{ book: 9, chapter: 19, verse: 18, label: '1Sm 19:18–24' }],
        note: 'Davi busca refúgio junto ao profeta Samuel antes da despedida definitiva de Jônatas.'
      },
      {
        seq: 3, name: 'Nobe', nameEn: 'Nob', lat: 31.7970, lng: 35.2420,
        province: 'Benjamim', mode: 'land',
        acts: [{ book: 9, chapter: 21, verse: 1, label: '1Sm 21:1–9' }],
        lettersWrittenHere: [{ book: 19, chapter: 52, verse: 1, label: 'Salmo 52' }],
        note: 'Recebe pães da proposição e a espada de Golias do sacerdote Aimeleque.'
      },
      {
        seq: 4, name: 'Gate', nameEn: 'Gath', lat: 31.7000, lng: 34.8472,
        province: 'Filístia', mode: 'land',
        acts: [{ book: 9, chapter: 21, verse: 10, label: '1Sm 21:10–15' }],
        lettersWrittenHere: [
          { book: 19, chapter: 34, verse: 1, label: 'Salmo 34' },
          { book: 19, chapter: 56, verse: 1, label: 'Salmo 56' }
        ],
        note: 'Reconhecido na corte do rei filisteu Aquis, finge loucura para escapar com vida.'
      },
      {
        seq: 5, name: 'Caverna de Adulão', nameEn: 'Adullam', lat: 31.6464, lng: 34.9997,
        province: 'Sefelá de Judá', mode: 'land',
        acts: [{ book: 9, chapter: 22, verse: 1, label: '1Sm 22:1–2' }],
        lettersWrittenHere: [
          { book: 19, chapter: 57, verse: 1, label: 'Salmo 57' },
          { book: 19, chapter: 142, verse: 1, label: 'Salmo 142' }
        ],
        note: 'Cerca de 400 homens aflitos e endividados reúnem-se ao redor de Davi.'
      },
      {
        seq: 6, name: 'Mispá de Moabe', nameEn: 'Moab', lat: 31.2500, lng: 35.7200,
        province: 'Moabe', mode: 'land',
        acts: [{ book: 9, chapter: 22, verse: 3, label: '1Sm 22:3–5' }],
        note: 'Davi deixa seus pais em segurança sob proteção do rei de Moabe (terra de sua bisavó Rute).'
      },
      {
        seq: 7, name: 'Queila', nameEn: 'Keilah', lat: 31.6131, lng: 35.0044,
        province: 'Judá', mode: 'land',
        acts: [{ book: 9, chapter: 23, verse: 1, label: '1Sm 23:1–13' }],
        note: 'Liberta a cidade de um ataque filisteu, mas precisa sair ao descobrir que seria entregue a Saul.'
      },
      {
        seq: 8, name: 'Deserto de Zife', nameEn: 'Ziph', lat: 31.4775, lng: 35.1375,
        province: 'Deserto de Judá', mode: 'land',
        acts: [{ book: 9, chapter: 23, verse: 14, label: '1Sm 23:14–28' }],
        lettersWrittenHere: [{ book: 19, chapter: 54, verse: 1, label: 'Salmo 54' }],
        note: 'Último encontro encorajador com Jônatas em Horesa; os zifeus denunciam o esconderijo de Davi.'
      },
      {
        seq: 9, name: 'En-Gedi', nameEn: 'En-gedi', lat: 31.4628, lng: 35.3886,
        province: 'Mar Morto', mode: 'land',
        acts: [{ book: 9, chapter: 24, verse: 1, label: '1Sm 24:1–22' }],
        note: 'Oásis de cavernas onde Davi poupa a vida de Saul cortando apenas a ponta de seu manto.'
      },
      {
        seq: 10, name: 'Ziclague', nameEn: 'Ziklag', lat: 31.3880, lng: 34.6810,
        province: 'Neguebe', mode: 'land',
        acts: [{ book: 9, chapter: 27, verse: 6, label: '1Sm 27:6; 30:1–31' }],
        note: 'Base de Davi por 16 meses; após saque amalequita, recupera tudo e recebe a notícia da morte de Saul.'
      },
      {
        seq: 11, name: 'Hebrom (Coroação)', nameEn: 'Hebron', lat: 31.5247, lng: 35.1107,
        province: 'Judá', mode: 'land',
        acts: [{ book: 10, chapter: 2, verse: 1, label: '2Sm 2:1–4' }],
        note: 'Fim da fuga: os homens de Judá ungem Davi rei em Hebrom, onde reina por sete anos e meio.'
      }
    ]
  },
  {
    id: 'ot_elijah_elisha',
    order: 8,
    era: 'monarchy_exile',
    eraLabel: 'Monarquia e Exílio',
    name: 'Ministério de Elias e Eliseu',
    shortName: 'Elias e Eliseu',
    period: 'c. 870–800 a.C.',
    scriptureRange: '1Rs 17:1–2Rs 6:23',
    actsRange: '1Rs 17–2Rs 6',
    scriptureStart: { book: 11, chapter: 17, verse: 1 },
    actsStart: { book: 11, chapter: 17, verse: 1 },
    color: '#0284c7',
    isTraditional: false,
    matchBooks: [
      { book: 11, minChap: 17, maxChap: 21 },
      { book: 12, minChap: 1, maxChap: 9 }
    ],
    summary: 'Do desafio no Monte Carmelo à voz suave no Horebe, passando pelo arrebatamento junto ao Jordão e pelos milagres de Eliseu em Suném, Dotã e Samaria.',
    companions: [
      { name: 'Elias', originalName: 'Elijah', note: 'Profeta tesbita de Gileade' },
      { name: 'Eliseu', originalName: 'Elisha', note: 'Sucessor de Elias com porção dobrada do Espírito' },
      { name: 'Acabe', originalName: 'Ahab', note: 'Rei de Israel em Samaria e Jezreel' },
      { name: 'Naamã', originalName: 'Naaman', note: 'Comandante sírio curado no Jordão (2Rs 5)' }
    ],
    lettersWritten: [
      { book: 11, chapter: 18, verse: 20, label: 'Desafio no Monte Carmelo (1Rs 18)' },
      { book: 11, chapter: 19, verse: 8, label: 'Elias no Monte Horebe (1Rs 19)' },
      { book: 12, chapter: 2, verse: 1, label: 'Arrebatamento de Elias (2Rs 2)' }
    ],
    stops: [
      {
        seq: 1, name: 'Tisbe / Ribeiro de Querite', nameEn: 'Cherith', lat: 32.3000, lng: 35.6400,
        province: 'Gileade', mode: 'start',
        acts: [{ book: 11, chapter: 17, verse: 1, label: '1Rs 17:1–7' }],
        note: 'Após anunciar a seca a Acabe, Elias é sustentado por corvos junto ao ribeiro de Querite.'
      },
      {
        seq: 2, name: 'Sarepta', nameEn: 'Zarephath', lat: 33.4530, lng: 35.2910,
        province: 'Fenícia', mode: 'land',
        acts: [{ book: 11, chapter: 17, verse: 8, label: '1Rs 17:8–24' }],
        note: 'Milagre da farinha e do azeite e ressurreição do filho da viúva gentia.'
      },
      {
        seq: 3, name: 'Monte Carmelo', nameEn: 'Mount Carmel', lat: 32.7333, lng: 35.0439,
        province: 'Israel (Norte)', mode: 'land',
        acts: [{ book: 11, chapter: 18, verse: 19, label: '1Rs 18:19–46' }],
        note: 'Confronto com os 450 profetas de Baal; fogo desce do céu e a chuva encerra 3 anos e meio de seca.'
      },
      {
        seq: 4, name: 'Jezreel', nameEn: 'Jezreel', lat: 32.5578, lng: 35.3278,
        province: 'Vale de Jezreel', mode: 'land',
        acts: [{ book: 11, chapter: 18, verse: 46, label: '1Rs 18:46–19:3' }],
        note: 'Residência de inverno de Acabe; ameaça de Jezabel desencadeia a fuga para o sul.'
      },
      {
        seq: 5, name: 'Berseba', nameEn: 'Beersheba', lat: 31.2449, lng: 34.8408,
        province: 'Judá (Sul)', mode: 'land',
        acts: [{ book: 11, chapter: 19, verse: 3, label: '1Rs 19:3–7' }],
        note: 'Elias deixa seu moço, caminha um dia pelo deserto e é fortalecido por um anjo.'
      },
      {
        seq: 6, name: 'Monte Horebe (Sinai)', nameEn: 'Horeb', lat: 28.5392, lng: 33.9750,
        province: 'Sinai', mode: 'land',
        acts: [{ book: 11, chapter: 19, verse: 8, label: '1Rs 19:8–18' }],
        note: 'Deus se revela não no vento ou no fogo, mas num cicio tranquilo e suave, comissionando Eliseu.'
      },
      {
        seq: 7, name: 'Abel-Meolá', nameEn: 'Abel-meholah', lat: 32.3680, lng: 35.5200,
        province: 'Vale do Jordão', mode: 'land',
        acts: [{ book: 11, chapter: 19, verse: 19, label: '1Rs 19:19–21' }],
        note: 'Elias lança seu manto sobre Eliseu enquanto este arava com doze juntas de bois.'
      },
      {
        seq: 8, name: 'Betel, Jericó e Rio Jordão', nameEn: 'Jericho', lat: 31.8711, lng: 35.4444,
        province: 'Vale do Jordão', mode: 'land',
        acts: [{ book: 12, chapter: 2, verse: 1, label: '2Rs 2:1–18' }],
        note: 'Última visita aos filhos dos profetas; águas do Jordão abertas e arrebatamento de Elias num redemoinho.'
      },
      {
        seq: 9, name: 'Suném', nameEn: 'Shunem', lat: 32.6056, lng: 35.3347,
        province: 'Vale de Jezreel', mode: 'land',
        acts: [{ book: 12, chapter: 4, verse: 8, label: '2Rs 4:8–37' }],
        note: 'Hospitalidade da mulher sunamita e ressurreição de seu filho por meio de Eliseu.'
      },
      {
        seq: 10, name: 'Dotã e Samaria', nameEn: 'Samaria', lat: 32.2764, lng: 35.1950,
        province: 'Israel (Norte)', mode: 'land',
        acts: [{ book: 12, chapter: 6, verse: 13, label: '2Rs 6:13–23' }, { book: 12, chapter: 5, verse: 1, label: '2Rs 5 (Naamã)' }],
        note: 'Cavalos e carros de fogo visíveis ao servo de Eliseu em Dotã; livramento de Samaria.'
      }
    ]
  },
  {
    id: 'ot_exile_return',
    order: 9,
    era: 'monarchy_exile',
    eraLabel: 'Monarquia e Exílio',
    name: 'Exílio e Retorno a Jerusalém',
    shortName: 'Exílio e Retorno',
    period: '722–445 a.C.',
    scriptureRange: '2Rs 17, 24–25; Ed 1–8; Ne 2',
    actsRange: '2Rs 17,25; Ed 1–8; Ne 2',
    scriptureStart: { book: 12, chapter: 25, verse: 1 },
    actsStart: { book: 12, chapter: 25, verse: 1 },
    color: '#475569',
    isTraditional: false,
    matchBooks: [
      { book: 12, minChap: 17, maxChap: 17 },
      { book: 12, minChap: 24, maxChap: 25 },
      { book: 15, minChap: 1, maxChap: 10 },
      { book: 16, minChap: 1, maxChap: 13 },
      { book: 26, minChap: 1, maxChap: 3 },
      { book: 27, minChap: 1, maxChap: 6 }
    ],
    summary: 'As deportações de Israel para a Assíria (722 a.C.) e de Judá para a Babilônia (605–586 a.C.), seguidas pelas caravanas de retorno sob Zorobabel, Esdras e Neemias.',
    companions: [
      { name: 'Daniel', originalName: 'Daniel', note: 'Levado em 605 a.C. para a Babilônia (Dn 1)' },
      { name: 'Ezequiel', originalName: 'Ezekiel', note: 'Profeta junto ao rio Quebar (Ez 1:1)' },
      { name: 'Zorobabel', originalName: 'Zerubbabel', note: 'Liderou o 1º retorno em 538 a.C. (Ed 2)' },
      { name: 'Esdras', originalName: 'Ezra', note: 'Liderou o 2º retorno em 458 a.C. (Ed 7–8)' },
      { name: 'Neemias', originalName: 'Nehemiah', note: 'Partiu de Susã em 445 a.C. para reconstruir os muros (Ne 2)' }
    ],
    lettersWritten: [
      { book: 19, chapter: 137, verse: 1, label: 'Sl 137 (Junto aos rios da Babilônia)' },
      { book: 15, chapter: 1, verse: 1, label: 'Decreto de Ciro (Ed 1)' },
      { book: 16, chapter: 2, verse: 1, label: 'Viagem de Neemias (Ne 2)' }
    ],
    stops: [
      {
        seq: 1, name: 'Samaria (Queda do Reino do Norte)', nameEn: 'Samaria', lat: 32.2764, lng: 35.1950,
        province: 'Israel', mode: 'start',
        acts: [{ book: 12, chapter: 17, verse: 6, label: '2Rs 17:6' }],
        note: '722 a.C.: conquista assíria e deportação das dez tribos do norte rumo a Gozã, Habor e Nínive.'
      },
      {
        seq: 2, name: 'Jerusalém (Queda de Judá)', nameEn: 'Jerusalem', lat: 31.7781, lng: 35.2353,
        province: 'Judá', mode: 'land',
        acts: [{ book: 12, chapter: 24, verse: 14, label: '2Rs 24:14–25:21' }],
        note: 'Três ondas de deportação por Nabucodonosor (605, 597 e 586 a.C.), com a destruição do Templo.'
      },
      {
        seq: 3, name: 'Ribla', nameEn: 'Riblah', lat: 34.4500, lng: 36.5500,
        province: 'Síria (Hamate)', mode: 'land',
        acts: [{ book: 12, chapter: 25, verse: 6, label: '2Rs 25:6–7' }],
        note: 'Quartel-general de Nabucodonosor onde o rei Zedequias é julgado.'
      },
      {
        seq: 4, name: 'Carquemis', nameEn: 'Carchemish', lat: 36.8294, lng: 38.0156,
        province: 'Alto Eufrates', mode: 'land',
        acts: [{ book: 24, chapter: 46, verse: 2, label: 'Jr 46:2' }],
        note: 'Passagem obrigatória pelo arco fértil do Eufrates tanto na ida ao cativeiro quanto nas viagens de retorno.'
      },
      {
        seq: 5, name: 'Gozã / Nínive (Exílio Assírio)', nameEn: 'Nineveh', lat: 36.3594, lng: 43.1528,
        province: 'Assíria', mode: 'land',
        acts: [{ book: 12, chapter: 17, verse: 6, label: '2Rs 17:6' }],
        note: 'Destino dos deportados do Reino do Norte ao longo do rio Habor e da capital assíria.'
      },
      {
        seq: 6, name: 'Babilônia (e Rio Quebar)', nameEn: 'Babylon', lat: 32.5422, lng: 44.4211,
        province: 'Babilônia', mode: 'land',
        acts: [{ book: 26, chapter: 1, verse: 1, label: 'Ez 1:1–3' }, { book: 27, chapter: 1, verse: 1, label: 'Dn 1:1–6' }, { book: 15, chapter: 8, verse: 15, label: 'Ed 8:15–31' }],
        note: 'Cativeiro de 70 anos: ministérios de Daniel e Ezequiel e partida das caravanas de Zorobabel e Esdras.'
      },
      {
        seq: 7, name: 'Susã (Capital Persa)', nameEn: 'Susa', lat: 32.1892, lng: 48.2578,
        province: 'Pérsia', mode: 'land',
        acts: [{ book: 16, chapter: 1, verse: 1, label: 'Ne 1:1–2:8' }, { book: 17, chapter: 1, verse: 2, label: 'Et 1:2' }],
        note: 'Palácio de inverno persa: história de Ester e comissionamento de Neemias por Artaxerxes em 445 a.C.'
      },
      {
        seq: 8, name: 'Jerusalém (Reconstrução)', nameEn: 'Jerusalem', lat: 31.7781, lng: 35.2353,
        province: 'Província de Judá (Pérsia)', mode: 'land',
        acts: [{ book: 15, chapter: 6, verse: 15, label: 'Ed 6:15' }, { book: 16, chapter: 6, verse: 15, label: 'Ne 6:15' }],
        note: 'Reconstrução do Segundo Templo (516 a.C.), ensino da Lei por Esdras e reconstrução dos muros em 52 dias.'
      }
    ]
  }
];

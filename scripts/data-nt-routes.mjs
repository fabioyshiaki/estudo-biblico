// Rotas bíblicas estruturadas do Novo Testamento (coordenadas WGS84 + referências clicáveis)

export const NT_ROUTES = [
  {
    id: 'nt_jesus_early',
    order: 10,
    era: 'jesus',
    eraLabel: 'Jesus',
    name: 'Jesus — Infância e Início do Ministério',
    shortName: 'Jesus (Início)',
    period: 'c. 5 a.C.–28 d.C.',
    scriptureRange: 'Mt 1–4; Lc 1–4; Jo 1–4',
    actsRange: 'Mt 1–4; Lc 1–4; Jo 1–4',
    scriptureStart: { book: 42, chapter: 2, verse: 1 },
    actsStart: { book: 42, chapter: 2, verse: 1 },
    color: '#0369a1',
    isTraditional: false,
    matchBooks: [
      { book: 40, minChap: 1, maxChap: 4 },
      { book: 42, minChap: 1, maxChap: 4 },
      { book: 43, minChap: 1, maxChap: 4 }
    ],
    summary: 'Do nascimento em Belém e da fuga para o Egito ao batismo no Jordão, tentação no deserto, primeiro sinal em Caná e encontro com a mulher samaritana em Sicar.',
    companions: [
      { name: 'Jesus', originalName: 'Jesus', note: 'Messias e Filho de Deus' },
      { name: 'Maria', originalName: 'Mary', note: 'Mãe de Jesus (Lc 1–2; Jo 2)' },
      { name: 'José', originalName: 'Joseph', note: 'Pai adotivo de Jesus (Mt 1–2; Lc 2)' },
      { name: 'João Batista', originalName: 'John the Baptist', note: 'Precursor junto ao rio Jordão (Jo 1:29)' },
      { name: 'André', originalName: 'Andrew', note: 'Um dos primeiros discípulos chamados (Jo 1:40)' }
    ],
    lettersWritten: [
      { book: 42, chapter: 2, verse: 1, label: 'Nascimento em Belém (Lc 2)' },
      { book: 40, chapter: 3, verse: 13, label: 'Batismo no Jordão (Mt 3)' },
      { book: 43, chapter: 2, verse: 1, label: 'Bodas em Caná (Jo 2)' },
      { book: 43, chapter: 4, verse: 4, label: 'Samaritana em Sicar (Jo 4)' }
    ],
    stops: [
      {
        seq: 1, name: 'Nazaré (Anunciação)', nameEn: 'Nazareth', lat: 32.7021, lng: 35.2978,
        province: 'Galileia', mode: 'start',
        acts: [{ book: 42, chapter: 1, verse: 26, label: 'Lc 1:26–38' }, { book: 42, chapter: 2, verse: 4, label: 'Lc 2:4' }],
        note: 'Aldeia galileia onde o anjo Gabriel anuncia a Maria o nascimento de Jesus; ponto de partida para o recenseamento em Belém.'
      },
      {
        seq: 2, name: 'Belém da Judeia', nameEn: 'Bethlehem', lat: 31.7054, lng: 35.2024,
        province: 'Judeia', mode: 'land',
        acts: [{ book: 42, chapter: 2, verse: 4, label: 'Lc 2:4–20' }, { book: 40, chapter: 2, verse: 1, label: 'Mt 2:1–12' }],
        note: 'Cidade de Davi onde Jesus nasce, é visitado pelos pastores e, posteriormente, adorado pelos magos do Oriente.'
      },
      {
        seq: 3, name: 'Jerusalém (Templo)', nameEn: 'Jerusalem', lat: 31.7781, lng: 35.2353,
        province: 'Judeia', mode: 'land',
        acts: [{ book: 42, chapter: 2, verse: 22, label: 'Lc 2:22–38' }, { book: 42, chapter: 2, verse: 41, label: 'Lc 2:41–51' }],
        note: 'Apresentação no Templo diante de Simeão e Ana; aos 12 anos, Jesus é encontrado entre os doutores da Lei.'
      },
      {
        seq: 4, name: 'Egito (Fuga de Herodes)', nameEn: 'Egypt', lat: 30.0444, lng: 31.2357,
        province: 'Egito', mode: 'land',
        acts: [{ book: 40, chapter: 2, verse: 13, label: 'Mt 2:13–21' }],
        note: 'Refúgio da Sagrada Família até a morte de Herodes, o Grande, cumprindo a profecia de Oseias 11:1.'
      },
      {
        seq: 5, name: 'Nazaré (Juventude)', nameEn: 'Nazareth', lat: 32.7021, lng: 35.2978,
        province: 'Galileia', mode: 'land',
        acts: [{ book: 40, chapter: 2, verse: 23, label: 'Mt 2:23' }, { book: 42, chapter: 2, verse: 52, label: 'Lc 2:51–52' }],
        note: 'Jesus cresce em sabedoria, estatura e graça trabalhando como carpinteiro.'
      },
      {
        seq: 6, name: 'Rio Jordão (Betânia do Além-Jordão)', nameEn: 'Jordan River', lat: 31.8367, lng: 35.5469,
        province: 'Pereia / Judeia', mode: 'land',
        acts: [{ book: 40, chapter: 3, verse: 13, label: 'Mt 3:13–17' }, { book: 43, chapter: 1, verse: 28, label: 'Jo 1:28–34' }],
        note: 'Batismo por João Batista, descida do Espírito Santo como pomba e testemunho do Pai; chamada dos primeiros discípulos.'
      },
      {
        seq: 7, name: 'Deserto da Judeia', nameEn: 'Wilderness of Judea', lat: 31.8744, lng: 35.4314,
        province: 'Judeia', mode: 'land',
        acts: [{ book: 40, chapter: 4, verse: 1, label: 'Mt 4:1–11' }, { book: 42, chapter: 4, verse: 1, label: 'Lc 4:1–13' }],
        note: 'Quarenta dias de jejum e vitória sobre as três tentações por meio das Escrituras.'
      },
      {
        seq: 8, name: 'Caná da Galileia', nameEn: 'Cana', lat: 32.7466, lng: 35.3389,
        province: 'Galileia', mode: 'land',
        acts: [{ book: 43, chapter: 2, verse: 1, label: 'Jo 2:1–11' }, { book: 43, chapter: 4, verse: 46, label: 'Jo 4:46–54' }],
        note: 'Primeiro sinal (água transformada em vinho) e, no retorno da Judeia, cura à distância do filho do oficial real.'
      },
      {
        seq: 9, name: 'Jerusalém (1ª Páscoa e Nicodemos)', nameEn: 'Jerusalem', lat: 31.7781, lng: 35.2353,
        province: 'Judeia', mode: 'land',
        acts: [{ book: 43, chapter: 2, verse: 13, label: 'Jo 2:13–25' }, { book: 43, chapter: 3, verse: 1, label: 'Jo 3:1–21' }],
        note: 'Purificação inicial do Templo e diálogo noturno com Nicodemos sobre o novo nascimento.'
      },
      {
        seq: 10, name: 'Sicar (Poço de Jacó)', nameEn: 'Sychar', lat: 32.2094, lng: 35.2853,
        province: 'Samaria', mode: 'land',
        acts: [{ book: 43, chapter: 4, verse: 4, label: 'Jo 4:4–42' }],
        note: 'Conversa sobre a água viva e a verdadeira adoração; muitos samaritanos creem em Jesus como Salvador do mundo.'
      }
    ]
  },
  {
    id: 'nt_jesus_galilee',
    order: 11,
    era: 'jesus',
    eraLabel: 'Jesus',
    name: 'Jesus — Ministério na Galileia e Arredores',
    shortName: 'Jesus (Galileia)',
    period: 'c. 28–29 d.C.',
    scriptureRange: 'Mt 4–18; Mc 1–9; Lc 4–9',
    actsRange: 'Mt 4–18; Mc 1–9; Lc 4–9',
    scriptureStart: { book: 40, chapter: 4, verse: 13 },
    actsStart: { book: 40, chapter: 4, verse: 13 },
    color: '#0284c7',
    isTraditional: false,
    matchBooks: [
      { book: 40, minChap: 5, maxChap: 18 },
      { book: 41, minChap: 1, maxChap: 9 },
      { book: 42, minChap: 5, maxChap: 9 },
      { book: 43, minChap: 6, maxChap: 6 }
    ],
    summary: 'Com sede em Cafarnaum, Jesus anuncia o Reino ao redor do Mar da Galileia, escolhe os Doze, prega o Sermão do Monte e estende sua missão até Tiro, Sidom, Decápolis e Cesareia de Filipe.',
    companions: [
      { name: 'Jesus', originalName: 'Jesus', note: 'Mestre e Senhor' },
      { name: 'Pedro', originalName: 'Peter', note: 'Confissão messiânica em Cesareia de Filipe (Mt 16:16)' },
      { name: 'Tiago', originalName: 'James', note: 'Filho de Zebedeu, testemunha da Transfiguração' },
      { name: 'João', originalName: 'John', note: 'Discípulo amado, testemunha da Transfiguração' },
      { name: 'Mateus', originalName: 'Matthew', note: 'Chamado da coletoria em Cafarnaum (Mt 9:9)' }
    ],
    lettersWritten: [
      { book: 40, chapter: 5, verse: 1, label: 'Sermão do Monte (Mt 5–7)' },
      { book: 41, chapter: 4, verse: 35, label: 'Tempestade acalmada (Mc 4)' },
      { book: 40, chapter: 16, verse: 13, label: 'Confissão de Pedro (Mt 16)' },
      { book: 40, chapter: 17, verse: 1, label: 'Transfiguração (Mt 17)' }
    ],
    stops: [
      {
        seq: 1, name: 'Nazaré (Sinagoga)', nameEn: 'Nazareth', lat: 32.7021, lng: 35.2978,
        province: 'Galileia', mode: 'start',
        acts: [{ book: 42, chapter: 4, verse: 16, label: 'Lc 4:16–30' }],
        note: 'Leitura de Isaías 61 na sinagoga declarando o cumprimento da profecia; rejeição pelos conterrâneos.'
      },
      {
        seq: 2, name: 'Cafarnaum (Base do Ministério)', nameEn: 'Capernaum', lat: 32.8806, lng: 35.5753,
        province: 'Galileia', mode: 'land',
        acts: [{ book: 40, chapter: 4, verse: 13, label: 'Mt 4:13–23' }, { book: 41, chapter: 2, verse: 1, label: 'Mc 2:1–14' }, { book: 43, chapter: 6, verse: 59, label: 'Jo 6:22–59' }],
        note: 'Sede principal na Galileia: cura da sogra de Pedro, paralítico descido pelo telhado, servo do centurião e discurso do Pão da Vida.'
      },
      {
        seq: 3, name: 'Mar da Galileia e Monte das Bem-Aventuranças', nameEn: 'Sea of Galilee', lat: 32.8680, lng: 35.5560,
        province: 'Galileia', mode: 'sea',
        acts: [{ book: 40, chapter: 5, verse: 1, label: 'Mt 5–7' }, { book: 40, chapter: 13, verse: 1, label: 'Mt 13 (Parábolas)' }, { book: 41, chapter: 4, verse: 35, label: 'Mc 4:35–41' }],
        note: 'Sermão do Monte, ensino de parábolas no barco, tempestade acalmada e caminhada sobre as águas.'
      },
      {
        seq: 4, name: 'Naim', nameEn: 'Nain', lat: 32.6311, lng: 35.3478,
        province: 'Galileia', mode: 'land',
        acts: [{ book: 42, chapter: 7, verse: 11, label: 'Lc 7:11–17' }],
        note: 'Ressurreição do filho único da viúva junto à porta da cidade.'
      },
      {
        seq: 5, name: 'Gadara / Gerasa (Margem Leste)', nameEn: 'Gerasa', lat: 32.8261, lng: 35.6500,
        province: 'Decápolis', mode: 'sea',
        acts: [{ book: 41, chapter: 5, verse: 1, label: 'Mc 5:1–20' }, { book: 42, chapter: 8, verse: 26, label: 'Lc 8:26–39' }],
        note: 'Libertação do endemoninhado gadareno ("Legião"), enviado como testemunha por toda a Decápolis.'
      },
      {
        seq: 6, name: 'Betsaida', nameEn: 'Bethsaida', lat: 32.9102, lng: 35.6305,
        province: 'Gaulanite / Galileia', mode: 'sea',
        acts: [{ book: 42, chapter: 9, verse: 10, label: 'Lc 9:10–17' }, { book: 41, chapter: 8, verse: 22, label: 'Mc 8:22–26' }],
        note: 'Terra natal de Pedro, André e Filipe; multiplicação dos cinco pães e dois peixes para cinco mil homens e cura do cego.'
      },
      {
        seq: 7, name: 'Tiro e Sidom', nameEn: 'Tyre', lat: 33.2705, lng: 35.1966,
        province: 'Fenícia', mode: 'land',
        acts: [{ book: 40, chapter: 15, verse: 21, label: 'Mt 15:21–28' }, { book: 41, chapter: 7, verse: 24, label: 'Mc 7:24–30' }],
        note: 'Retiro ao norte gentílico onde Jesus elogia a grande fé da mulher siro-fenícia (cananeia) e cura sua filha.'
      },
      {
        seq: 8, name: 'Decápolis', nameEn: 'Decapolis', lat: 32.7790, lng: 35.6590,
        province: 'Decápolis', mode: 'land',
        acts: [{ book: 41, chapter: 7, verse: 31, label: 'Mc 7:31–8:9' }],
        note: 'Cura do surdo-mudo ("Efatá") e multiplicação dos pães para quatro mil pessoas.'
      },
      {
        seq: 9, name: 'Cesareia de Filipe', nameEn: 'Caesarea Philippi', lat: 33.2481, lng: 35.6944,
        province: 'Itureia', mode: 'land',
        acts: [{ book: 40, chapter: 16, verse: 13, label: 'Mt 16:13–28' }, { book: 41, chapter: 8, verse: 27, label: 'Mc 8:27–38' }],
        note: 'Ponto de virada dos Evangelhos: Pedro confessa "Tu és o Cristo" e Jesus anuncia pela primeira vez sua paixão e ressurreição.'
      },
      {
        seq: 10, name: 'Monte da Transfiguração', nameEn: 'Mount Tabor', lat: 32.6872, lng: 35.3908,
        province: 'Galileia (trad. Tabor / alt. Hermom)', mode: 'land',
        acts: [{ book: 40, chapter: 17, verse: 1, label: 'Mt 17:1–9' }, { book: 42, chapter: 9, verse: 28, label: 'Lc 9:28–36' }],
        note: 'Jesus é transfigurado diante de Pedro, Tiago e João, conversando com Moisés e Elias (tradição aponta o Tabor; vários estudiosos sugerem o Monte Hermom, próximo a Cesareia de Filipe).'
      }
    ]
  },
  {
    id: 'nt_jesus_passion',
    order: 12,
    era: 'jesus',
    eraLabel: 'Jesus',
    name: 'Jesus — Jornada Final, Paixão e Ressurreição',
    shortName: 'Jesus (Paixão)',
    period: 'c. 29–30 d.C. (ou 33 d.C.)',
    scriptureRange: 'Lc 9:51–24:53; Jo 11–21',
    actsRange: 'Lc 9:51–24; Jo 11–21',
    scriptureStart: { book: 42, chapter: 9, verse: 51 },
    actsStart: { book: 42, chapter: 9, verse: 51 },
    color: '#be123c',
    isTraditional: false,
    matchBooks: [
      { book: 40, minChap: 19, maxChap: 28 },
      { book: 41, minChap: 10, maxChap: 16 },
      { book: 42, minChap: 10, maxChap: 24 },
      { book: 43, minChap: 11, maxChap: 21 }
    ],
    summary: 'A subida decisiva da Galileia rumo a Jerusalém passando pela Pereia, Jericó e Betânia, a Semana da Paixão, a ressurreição, o caminho de Emaús, a aparição na Galileia e a Ascensão.',
    companions: [
      { name: 'Jesus', originalName: 'Jesus', note: 'Cordeiro de Deus e Senhor ressurreto' },
      { name: 'Pedro', originalName: 'Peter', note: 'Restaurado às margens do Mar da Galileia (Jo 21)' },
      { name: 'Maria Madalena', originalName: 'Mary Magdalene', note: 'Primeira testemunha do Cristo ressurreto (Jo 20)' },
      { name: 'Lázaro', originalName: 'Lazarus', note: 'Ressuscitado em Betânia (Jo 11)' },
      { name: 'Tomé', originalName: 'Thomas', note: 'Confessa "Senhor meu e Deus meu" (Jo 20:28)' }
    ],
    lettersWritten: [
      { book: 43, chapter: 11, verse: 1, label: 'Ressurreição de Lázaro (Jo 11)' },
      { book: 42, chapter: 19, verse: 28, label: 'Entrada Triunfal (Lc 19)' },
      { book: 43, chapter: 19, verse: 17, label: 'Crucificação (Jo 19)' },
      { book: 42, chapter: 24, verse: 13, label: 'Caminho de Emaús (Lc 24)' }
    ],
    stops: [
      {
        seq: 1, name: 'Galileia (Partida para Jerusalém)', nameEn: 'Galilee', lat: 32.7200, lng: 35.3800,
        province: 'Galileia', mode: 'start',
        acts: [{ book: 42, chapter: 9, verse: 51, label: 'Lc 9:51–56' }],
        note: 'Jesus "manifestou no semblante a intrépida resolução de ir para Jerusalém".'
      },
      {
        seq: 2, name: 'Pereia (Além do Jordão)', nameEn: 'Perea', lat: 32.1500, lng: 35.6200,
        province: 'Pereia', mode: 'land',
        acts: [{ book: 42, chapter: 10, verse: 1, label: 'Lc 10–18' }, { book: 40, chapter: 19, verse: 1, label: 'Mt 19:1–2' }],
        note: 'Envio dos setenta, parábolas do Bom Samaritano e do Filho Pródigo e ensino sobre o Reino.'
      },
      {
        seq: 3, name: 'Jericó', nameEn: 'Jericho', lat: 31.8711, lng: 35.4444,
        province: 'Judeia', mode: 'land',
        acts: [{ book: 42, chapter: 18, verse: 35, label: 'Lc 18:35–19:10' }, { book: 41, chapter: 10, verse: 46, label: 'Mc 10:46–52' }],
        note: 'Cura do cego Bartimeu e conversão de Zaqueu antes da última subida íngreme para Jerusalém.'
      },
      {
        seq: 4, name: 'Betânia', nameEn: 'Bethany', lat: 31.7714, lng: 35.2614,
        province: 'Judeia', mode: 'land',
        acts: [{ book: 43, chapter: 11, verse: 1, label: 'Jo 11:1–44' }, { book: 43, chapter: 12, verse: 1, label: 'Jo 12:1–8' }],
        note: 'Casa de Marta, Maria e Lázaro; ressurreição de Lázaro e unção de Jesus com nardo puro.'
      },
      {
        seq: 5, name: 'Jerusalém (Paixão e Ressurreição)', nameEn: 'Jerusalem', lat: 31.7781, lng: 35.2353,
        province: 'Judeia', mode: 'land',
        acts: [{ book: 40, chapter: 21, verse: 1, label: 'Mt 21–28' }, { book: 43, chapter: 13, verse: 1, label: 'Jo 13–20' }],
        note: 'Entrada triunfal, Última Ceia, agonia no Getsêmani, julgamento, crucificação no Gólgota e sepulcro vazio no terceiro dia.'
      },
      {
        seq: 6, name: 'Emaús', nameEn: 'Emmaus', lat: 31.8392, lng: 34.9897,
        province: 'Judeia (sítio debatido)', mode: 'land',
        acts: [{ book: 42, chapter: 24, verse: 13, label: 'Lc 24:13–35' }],
        note: 'Jesus caminha com dois discípulos explicando todas as Escrituras e é reconhecido ao partir o pão (localização debatida entre Emaús-Nicópolis, Abu Ghosh e El-Qubeibeh).'
      },
      {
        seq: 7, name: 'Mar da Galileia (Tiberíades)', nameEn: 'Sea of Galilee', lat: 32.8740, lng: 35.5650,
        province: 'Galileia', mode: 'land',
        acts: [{ book: 43, chapter: 21, verse: 1, label: 'Jo 21:1–25' }, { book: 40, chapter: 28, verse: 16, label: 'Mt 28:16–20' }],
        note: 'Pesca maravilhosa, restauração tríplice de Pedro ("Apascenta as minhas ovelhas") e a Grande Comissão.'
      },
      {
        seq: 8, name: 'Monte das Oliveiras (Ascensão)', nameEn: 'Mount of Olives', lat: 31.7779, lng: 35.2457,
        province: 'Judeia', mode: 'land',
        acts: [{ book: 42, chapter: 24, verse: 50, label: 'Lc 24:50–53' }, { book: 44, chapter: 1, verse: 9, label: 'At 1:9–12' }],
        note: 'Promessa do poder do Espírito Santo até os confins da terra e ascensão de Jesus aos céus.'
      }
    ]
  },
  {
    id: 'nt_acts_early',
    order: 13,
    era: 'church_paul',
    eraLabel: 'Igreja e Paulo',
    name: 'Atos 8–12 — Expansão (Filipe e Pedro)',
    shortName: 'Atos 8–12',
    period: 'c. 34–44 d.C.',
    scriptureRange: 'At 8:1–12:25',
    actsRange: 'At 8:1–12:25',
    scriptureStart: { book: 44, chapter: 8, verse: 1 },
    actsStart: { book: 44, chapter: 8, verse: 1 },
    color: '#0f766e',
    isTraditional: false,
    matchBooks: [{ book: 44, minChap: 8, maxChap: 12 }],
    summary: 'A ponte geográfica de Atos 1:8: após a dispersão em Jerusalém, Filipe evangeliza Samaria e a estrada de Gaza, Pedro abre a porta aos gentios em Cesareia e nasce a igreja missionária de Antioquia.',
    companions: [
      { name: 'Filipe', originalName: 'Philip', note: 'Evangelista em Samaria, Gaza e Cesareia (At 8)' },
      { name: 'Pedro', originalName: 'Peter', note: 'Ministério em Samaria, Lida, Jope e Cesareia (At 8–11)' },
      { name: 'João', originalName: 'John', note: 'Acompanha Pedro a Samaria (At 8:14)' },
      { name: 'Barnabé', originalName: 'Barnabas', note: 'Enviado de Jerusalém a Antioquia (At 11:22)' },
      { name: 'Saulo (Paulo)', originalName: 'Paul', note: 'Conversão a caminho de Damasco e ensino em Antioquia (At 9; 11:25)' }
    ],
    lettersWritten: [
      { book: 44, chapter: 8, verse: 26, label: 'Filipe e o eunuco etíope (At 8)' },
      { book: 44, chapter: 9, verse: 1, label: 'Conversão de Saulo (At 9)' },
      { book: 44, chapter: 10, verse: 1, label: 'Pedro na casa de Cornélio (At 10)' }
    ],
    stops: [
      {
        seq: 1, name: 'Jerusalém', nameEn: 'Jerusalem', lat: 31.7781, lng: 35.2353,
        province: 'Judeia', mode: 'start',
        acts: [{ book: 44, chapter: 8, verse: 1, label: 'At 8:1–4' }],
        note: 'Após o martírio de Estêvão, a perseguição dispersa os discípulos pela Judeia e Samaria.'
      },
      {
        seq: 2, name: 'Samaria', nameEn: 'Samaria', lat: 32.2764, lng: 35.1950,
        province: 'Samaria', mode: 'land',
        acts: [{ book: 44, chapter: 8, verse: 5, label: 'At 8:5–25' }],
        note: 'Filipe anuncia Cristo com grande alegria na cidade; Pedro e João confirmam a obra e oram pelo Espírito Santo.'
      },
      {
        seq: 3, name: 'Caminho de Gaza', nameEn: 'Gaza', lat: 31.5017, lng: 34.4668,
        province: 'Judeia (Sul)', mode: 'land',
        acts: [{ book: 44, chapter: 8, verse: 26, label: 'At 8:26–39' }],
        note: 'Filipe explica Isaías 53 ao alto oficial etíope da rainha Candace e o batiza no caminho.'
      },
      {
        seq: 4, name: 'Azoto (Asdode)', nameEn: 'Ashdod', lat: 31.7580, lng: 34.6572,
        province: 'Planície Costeira', mode: 'land',
        acts: [{ book: 44, chapter: 8, verse: 40, label: 'At 8:40' }],
        note: 'Filipe segue evangelizando todas as cidades da planície costeira até fixar residência em Cesareia.'
      },
      {
        seq: 5, name: 'Lida', nameEn: 'Lydda', lat: 31.9514, lng: 34.8953,
        province: 'Sarom (Judeia)', mode: 'land',
        acts: [{ book: 44, chapter: 9, verse: 32, label: 'At 9:32–35' }],
        note: 'Pedro cura o paralítico Eneias, levando os moradores de Lida e Sarom ao Senhor.'
      },
      {
        seq: 6, name: 'Jope', nameEn: 'Joppa', lat: 32.0543, lng: 34.7517,
        province: 'Costa da Judeia', mode: 'land',
        acts: [{ book: 44, chapter: 9, verse: 36, label: 'At 9:36–10:23' }],
        note: 'Ressurreição de Tabita (Dorcas) e visão do lençol no terraço de Simão, o curtidor.'
      },
      {
        seq: 7, name: 'Cesareia Marítima', nameEn: 'Caesarea', lat: 32.5000, lng: 34.8917,
        province: 'Judeia', mode: 'land',
        acts: [{ book: 44, chapter: 10, verse: 24, label: 'At 10:24–48' }],
        note: 'Pentecostes dos gentios na casa do centurião romano Cornélio.'
      },
      {
        seq: 8, name: 'Damasco', nameEn: 'Damascus', lat: 33.5138, lng: 36.2765,
        province: 'Síria', mode: 'land',
        acts: [{ book: 44, chapter: 9, verse: 1, label: 'At 9:1–25' }],
        note: 'Encontro de Saulo com o Cristo ressurreto na estrada; batizado por Ananias, começa a pregar Jesus nas sinagogas.'
      },
      {
        seq: 9, name: 'Antioquia da Síria', nameEn: 'Antioch', lat: 36.2021, lng: 36.1604,
        province: 'Síria', mode: 'land',
        acts: [{ book: 44, chapter: 11, verse: 19, label: 'At 11:19–30' }],
        note: 'Primeira grande igreja mista de judeus e gentios; Barnabé traz Saulo de Tarso e os discípulos são chamados cristãos pela primeira vez.'
      }
    ]
  },
  {
    id: 'paul_1',
    order: 14,
    era: 'church_paul',
    eraLabel: 'Igreja e Paulo',
    name: '1ª Viagem Missionária de Paulo',
    shortName: 'Paulo — 1ª Viagem',
    period: 'c. 46–48 d.C.',
    scriptureRange: 'At 13:1–14:28',
    actsRange: 'At 13:1–14:28',
    scriptureStart: { book: 44, chapter: 13, verse: 1 },
    actsStart: { book: 44, chapter: 13, verse: 1 },
    color: '#c0392b',
    isTraditional: false,
    matchBooks: [
      { book: 44, minChap: 13, maxChap: 14 },
      { book: 48, minChap: 1, maxChap: 6 }
    ],
    summary: 'Enviados pela igreja de Antioquia da Síria, Paulo e Barnabé evangelizam Chipre e as cidades da Galácia do Sul (Pisídia e Licaônia), estabelecendo presbíteros em cada igreja.',
    companions: [
      { name: 'Paulo', originalName: 'Paul', note: 'Apóstolo aos gentios' },
      { name: 'Barnabé', originalName: 'Barnabas', note: 'Companheiro em toda a viagem' },
      { name: 'João Marcos', originalName: 'John Mark', note: 'Auxiliar de Antioquia até Perge (At 13:5,13)' }
    ],
    lettersWritten: [
      { book: 48, chapter: 1, verse: 1, label: 'Gálatas (possível datação antiga, c. 48–49 d.C.)' }
    ],
    stops: [
      {
        seq: 1, name: 'Antioquia da Síria', nameEn: 'Antioch', lat: 36.2021, lng: 36.1604,
        province: 'Síria', mode: 'start',
        acts: [{ book: 44, chapter: 13, verse: 1, label: 'At 13:1–3' }],
        note: 'Igreja-mãe missionária onde o Espírito Santo separa Barnabé e Saulo para a obra.'
      },
      {
        seq: 2, name: 'Selêucia', nameEn: 'Seleucia', lat: 36.1250, lng: 35.9219,
        province: 'Síria', mode: 'land',
        acts: [{ book: 44, chapter: 13, verse: 4, label: 'At 13:4' }],
        note: 'Porto mediterrâneo de Antioquia de onde embarcam para Chipre.'
      },
      {
        seq: 3, name: 'Salamina', nameEn: 'Salamis', lat: 35.1847, lng: 33.9025,
        province: 'Chipre', mode: 'sea',
        acts: [{ book: 44, chapter: 13, verse: 5, label: 'At 13:5' }],
        note: 'Anunciam a Palavra nas sinagogas judaicas com o auxílio de João Marcos.'
      },
      {
        seq: 4, name: 'Pafos', nameEn: 'Paphos', lat: 34.7575, lng: 32.4067,
        province: 'Chipre', mode: 'land',
        acts: [{ book: 44, chapter: 13, verse: 6, label: 'At 13:6–12' }],
        note: 'Encontro com o procônsul Sérgio Paulo e confronto com o mago Elimas (Barjesus); Saulo passa a ser chamado Paulo.'
      },
      {
        seq: 5, name: 'Perge', nameEn: 'Perga', lat: 36.9608, lng: 30.8533,
        province: 'Panfília', mode: 'sea',
        acts: [{ book: 44, chapter: 13, verse: 13, label: 'At 13:13' }],
        note: 'Chegada à Ásia Menor; João Marcos se separa do grupo e retorna a Jerusalém.'
      },
      {
        seq: 6, name: 'Antioquia da Pisídia', nameEn: 'Pisidian Antioch', lat: 38.3056, lng: 31.1897,
        province: 'Galácia', mode: 'land',
        acts: [{ book: 44, chapter: 13, verse: 14, label: 'At 13:14–52' }],
        lettersAddressed: [{ book: 48, chapter: 1, verse: 1, label: 'Gálatas' }],
        note: 'Grande discurso na sinagoga; diante da rejeição de líderes locais, voltam-se abertamente aos gentios.'
      },
      {
        seq: 7, name: 'Icônio', nameEn: 'Iconium', lat: 37.8716, lng: 32.4846,
        province: 'Galácia', mode: 'land',
        acts: [{ book: 44, chapter: 14, verse: 1, label: 'At 14:1–5' }],
        lettersAddressed: [{ book: 48, chapter: 1, verse: 1, label: 'Gálatas' }],
        note: 'Muitos judeus e gregos creem com sinais e prodígios, mas uma conspiração força a saída para a Licaônia.'
      },
      {
        seq: 8, name: 'Listra', nameEn: 'Lystra', lat: 37.5750, lng: 32.2389,
        province: 'Galácia', mode: 'land',
        acts: [{ book: 44, chapter: 14, verse: 6, label: 'At 14:6–20' }],
        lettersAddressed: [{ book: 48, chapter: 1, verse: 1, label: 'Gálatas' }],
        note: 'Cura do aleijado de nascença; multidão tenta oferecer sacrifícios a Barnabé e Paulo; Paulo é apedrejado e sobrevive.'
      },
      {
        seq: 9, name: 'Derbe', nameEn: 'Derbe', lat: 37.3536, lng: 33.1642,
        province: 'Galácia', mode: 'land',
        acts: [{ book: 44, chapter: 14, verse: 20, label: 'At 14:20–21' }],
        lettersAddressed: [{ book: 48, chapter: 1, verse: 1, label: 'Gálatas' }],
        note: 'Fazem muitos discípulos e iniciam o retorno visitando novamente Listra, Icônio e Antioquia da Pisídia.'
      },
      {
        seq: 10, name: 'Atália', nameEn: 'Attalia', lat: 36.8841, lng: 30.7056,
        province: 'Panfília', mode: 'land',
        acts: [{ book: 44, chapter: 14, verse: 25, label: 'At 14:24–25' }],
        note: 'Após pregarem novamente em Perge, descem ao porto de Atália para embarcar de volta à Síria.'
      },
      {
        seq: 11, name: 'Antioquia da Síria (Retorno)', nameEn: 'Antioch', lat: 36.2021, lng: 36.1604,
        province: 'Síria', mode: 'sea',
        acts: [{ book: 44, chapter: 14, verse: 26, label: 'At 14:26–28' }],
        note: 'Relatam à igreja tudo o que Deus fizera abrindo aos gentios a porta da fé.'
      }
    ]
  },
  {
    id: 'paul_2',
    order: 15,
    era: 'church_paul',
    eraLabel: 'Igreja e Paulo',
    name: '2ª Viagem Missionária de Paulo',
    shortName: 'Paulo — 2ª Viagem',
    period: 'c. 49–52 d.C.',
    scriptureRange: 'At 15:36–18:22',
    actsRange: 'At 15:36–18:22',
    scriptureStart: { book: 44, chapter: 15, verse: 36 },
    actsStart: { book: 44, chapter: 15, verse: 36 },
    color: '#1f6feb',
    isTraditional: false,
    matchBooks: [
      { book: 44, minChap: 15, maxChap: 18 },
      { book: 52, minChap: 1, maxChap: 5 },
      { book: 53, minChap: 1, maxChap: 3 }
    ],
    summary: 'Após o Concílio de Jerusalém, Paulo e Silas revisitam as igrejas da Ásia Menor, recrutam Timóteo e atravessam o Mar Egeu para levar o Evangelho à Europa (Macedônia e Acaia).',
    companions: [
      { name: 'Paulo', originalName: 'Paul', note: 'Líder da expedição' },
      { name: 'Silas', originalName: 'Silas', note: 'Companheiro desde Antioquia (At 15:40)' },
      { name: 'Timóteo', originalName: 'Timothy', note: 'Junta-se em Listra (At 16:1–3)' },
      { name: 'Lucas', originalName: 'Luke', note: 'Junta-se em Trôade até Filipos (At 16:10)' },
      { name: 'Áquila', originalName: 'Aquila', note: 'Colaborador em Corinto e viagem a Éfeso (At 18:2,18)' },
      { name: 'Priscila', originalName: 'Priscilla', note: 'Colaboradora em Corinto e viagem a Éfeso (At 18:2,18)' }
    ],
    lettersWritten: [
      { book: 52, chapter: 1, verse: 1, label: '1 Tessalonicenses (escrita em Corinto, c. 50–51 d.C.)' },
      { book: 53, chapter: 1, verse: 1, label: '2 Tessalonicenses (escrita em Corinto, c. 51 d.C.)' }
    ],
    stops: [
      {
        seq: 1, name: 'Antioquia da Síria', nameEn: 'Antioch', lat: 36.2021, lng: 36.1604,
        province: 'Síria', mode: 'start',
        acts: [{ book: 44, chapter: 15, verse: 36, label: 'At 15:36–40' }],
        note: 'Paulo escolhe Silas e parte por terra através da Síria e da Cilícia.'
      },
      {
        seq: 2, name: 'Tarso', nameEn: 'Tarsus', lat: 36.9165, lng: 34.8952,
        province: 'Cilícia', mode: 'land',
        acts: [{ book: 44, chapter: 15, verse: 41, label: 'At 15:41' }],
        note: 'Passagem pela Cilícia, região natal de Paulo, confirmando as igrejas.'
      },
      {
        seq: 3, name: 'Derbe', nameEn: 'Derbe', lat: 37.3536, lng: 33.1642,
        province: 'Galácia', mode: 'land',
        acts: [{ book: 44, chapter: 16, verse: 1, label: 'At 16:1' }],
        note: 'Reencontro com os discípulos da 1ª viagem entregando as decisões de Jerusalém.'
      },
      {
        seq: 4, name: 'Listra', nameEn: 'Lystra', lat: 37.5750, lng: 32.2389,
        province: 'Galácia', mode: 'land',
        acts: [{ book: 44, chapter: 16, verse: 1, label: 'At 16:1–5' }],
        note: 'Timóteo, bem testemunhado pelos irmãos em Listra e Icônio, une-se à equipe.'
      },
      {
        seq: 5, name: 'Icônio', nameEn: 'Iconium', lat: 37.8716, lng: 32.4846,
        province: 'Galácia', mode: 'land',
        acts: [{ book: 44, chapter: 16, verse: 2, label: 'At 16:2–6' }],
        note: 'Atravessam a Frígia e a Galácia, guiados pelo Espírito Santo até a Mísia.'
      },
      {
        seq: 6, name: 'Trôade', nameEn: 'Troas', lat: 39.7506, lng: 26.1567,
        province: 'Ásia', mode: 'land',
        acts: [{ book: 44, chapter: 16, verse: 8, label: 'At 16:8–10' }],
        note: 'Visão noturna do varão macedônio pedindo ajuda; Lucas passa a integrar a narrativa ("nós").'
      },
      {
        seq: 7, name: 'Samotrácia', nameEn: 'Samothrace', lat: 40.4833, lng: 25.5167,
        province: 'Macedônia', mode: 'sea',
        acts: [{ book: 44, chapter: 16, verse: 11, label: 'At 16:11' }],
        note: 'Escala insular na travessia direta de Trôade rumo à Europa.'
      },
      {
        seq: 8, name: 'Neápolis', nameEn: 'Neapolis', lat: 40.9396, lng: 24.4069,
        province: 'Macedônia', mode: 'sea',
        acts: [{ book: 44, chapter: 16, verse: 11, label: 'At 16:11' }],
        note: 'Porto de desembarque na Macedônia, ponto inicial da Via Egnatia na região.'
      },
      {
        seq: 9, name: 'Filipos', nameEn: 'Philippi', lat: 41.0131, lng: 24.2869,
        province: 'Macedônia', mode: 'land',
        acts: [{ book: 44, chapter: 16, verse: 12, label: 'At 16:12–40' }],
        lettersAddressed: [{ book: 50, chapter: 1, verse: 1, label: 'Filipenses' }],
        note: 'Primeira igreja na Europa: conversão de Lídia, prisão de Paulo e Silas, terremoto e conversão do carcereiro.'
      },
      {
        seq: 10, name: 'Anfípolis', nameEn: 'Amphipolis', lat: 40.8244, lng: 23.8481,
        province: 'Macedônia', mode: 'land',
        acts: [{ book: 44, chapter: 17, verse: 1, label: 'At 17:1' }],
        note: 'Etapa pela Via Egnatia rumo a Tessalônica.'
      },
      {
        seq: 11, name: 'Apolônia', nameEn: 'Apollonia', lat: 40.6350, lng: 23.4850,
        province: 'Macedônia', mode: 'land',
        acts: [{ book: 44, chapter: 17, verse: 1, label: 'At 17:1' }],
        note: 'Segunda estação intermediária na Via Egnatia.'
      },
      {
        seq: 12, name: 'Tessalônica', nameEn: 'Thessalonica', lat: 40.6401, lng: 22.9444,
        province: 'Macedônia', mode: 'land',
        acts: [{ book: 44, chapter: 17, verse: 1, label: 'At 17:1–9' }],
        lettersAddressed: [
          { book: 52, chapter: 1, verse: 1, label: '1 Tessalonicenses' },
          { book: 53, chapter: 1, verse: 1, label: '2 Tessalonicenses' }
        ],
        note: 'Prega três sábados na sinagoga; casa de Jasom é atacada durante tumulto na capital macedônica.'
      },
      {
        seq: 13, name: 'Bereia', nameEn: 'Berea', lat: 40.5244, lng: 22.2024,
        province: 'Macedônia', mode: 'land',
        acts: [{ book: 44, chapter: 17, verse: 10, label: 'At 17:10–14' }],
        note: 'Os bereanos examinam diariamente as Escrituras para conferir a pregação.'
      },
      {
        seq: 14, name: 'Atenas', nameEn: 'Athens', lat: 37.9715, lng: 23.7257,
        province: 'Acaia', mode: 'sea',
        acts: [{ book: 44, chapter: 17, verse: 15, label: 'At 17:15–34' }],
        note: 'Discurso no Areópago diante de filósofos epicureus e estoicos sobre o Deus desconhecido.'
      },
      {
        seq: 15, name: 'Corinto', nameEn: 'Corinth', lat: 37.9056, lng: 22.8803,
        province: 'Acaia', mode: 'land',
        acts: [{ book: 44, chapter: 18, verse: 1, label: 'At 18:1–18' }],
        lettersWrittenHere: [
          { book: 52, chapter: 1, verse: 1, label: '1 Tessalonicenses' },
          { book: 53, chapter: 1, verse: 1, label: '2 Tessalonicenses' }
        ],
        lettersAddressed: [
          { book: 46, chapter: 1, verse: 1, label: '1 Coríntios' },
          { book: 47, chapter: 1, verse: 1, label: '2 Coríntios' }
        ],
        note: 'Permanece 18 meses trabalhando com Áquila e Priscila; comparece diante do procônsul Gálio e escreve 1 e 2 Tessalonicenses.'
      },
      {
        seq: 16, name: 'Cencreia', nameEn: 'Cenchreae', lat: 37.8825, lng: 22.9897,
        province: 'Acaia', mode: 'land',
        acts: [{ book: 44, chapter: 18, verse: 18, label: 'At 18:18' }],
        note: 'Porto oriental de Corinto onde Paulo cumpre voto e embarca para a Síria com Priscila e Áquila.'
      },
      {
        seq: 17, name: 'Éfeso', nameEn: 'Ephesus', lat: 37.9411, lng: 27.3419,
        province: 'Ásia', mode: 'sea',
        acts: [{ book: 44, chapter: 18, verse: 19, label: 'At 18:19–21' }],
        lettersAddressed: [{ book: 49, chapter: 1, verse: 1, label: 'Efésios' }],
        note: 'Breve visita à sinagoga; Priscila e Áquila permanecem na cidade e instruem Apolo.'
      },
      {
        seq: 18, name: 'Cesareia', nameEn: 'Caesarea', lat: 32.5000, lng: 34.8917,
        province: 'Judeia', mode: 'sea',
        acts: [{ book: 44, chapter: 18, verse: 22, label: 'At 18:22' }],
        note: 'Desembarque na Judeia antes de subir para saudar a igreja de Jerusalém.'
      },
      {
        seq: 19, name: 'Jerusalém', nameEn: 'Jerusalem', lat: 31.7781, lng: 35.2353,
        province: 'Judeia', mode: 'land',
        acts: [{ book: 44, chapter: 18, verse: 22, label: 'At 18:22' }],
        note: 'Saúda a igreja-mãe em Jerusalém antes de descer para Antioquia.'
      },
      {
        seq: 20, name: 'Antioquia da Síria (Retorno)', nameEn: 'Antioch', lat: 36.2021, lng: 36.1604,
        province: 'Síria', mode: 'land',
        acts: [{ book: 44, chapter: 18, verse: 22, label: 'At 18:22–23' }],
        note: 'Encerramento da 2ª viagem missionária.'
      }
    ]
  },
  {
    id: 'paul_3',
    order: 16,
    era: 'church_paul',
    eraLabel: 'Igreja e Paulo',
    name: '3ª Viagem Missionária de Paulo',
    shortName: 'Paulo — 3ª Viagem',
    period: 'c. 53–57 d.C.',
    scriptureRange: 'At 18:23–21:17',
    actsRange: 'At 18:23–21:17',
    scriptureStart: { book: 44, chapter: 18, verse: 23 },
    actsStart: { book: 44, chapter: 18, verse: 23 },
    color: '#1b8a5a',
    isTraditional: false,
    matchBooks: [
      { book: 44, minChap: 19, maxChap: 21 },
      { book: 45, minChap: 1, maxChap: 16 },
      { book: 46, minChap: 1, maxChap: 16 },
      { book: 47, minChap: 1, maxChap: 13 }
    ],
    summary: 'Centrada num ministério de cerca de três anos em Éfeso, seguido pela coleta para os santos em Jerusalém através da Macedônia e da Grécia, onde Paulo escreve suas grandes epístolas.',
    companions: [
      { name: 'Paulo', originalName: 'Paul', note: 'Apóstolo aos gentios' },
      { name: 'Timóteo', originalName: 'Timothy', note: 'Enviado à Macedônia e presente no retorno (At 19:22; 20:4)' },
      { name: 'Lucas', originalName: 'Luke', note: 'Acompanha de Filipos até Jerusalém (At 20:5–21:17)' },
      { name: 'Aristarco', originalName: 'Aristarchus', note: 'De Tessalônica (At 19:29; 20:4)' },
      { name: 'Tíquico', originalName: 'Tychicus', note: 'Da Ásia, delegação da coleta (At 20:4)' },
      { name: 'Trófimo', originalName: 'Trophimus', note: 'De Éfeso, acompanha até Jerusalém (At 20:4; 21:29)' },
      { name: 'Gaio', originalName: 'Gaius', note: 'De Derbe (At 20:4)' }
    ],
    lettersWritten: [
      { book: 46, chapter: 1, verse: 1, label: '1 Coríntios (escrita em Éfeso, c. 55 d.C.)' },
      { book: 47, chapter: 1, verse: 1, label: '2 Coríntios (escrita na Macedônia, c. 55–56 d.C.)' },
      { book: 45, chapter: 1, verse: 1, label: 'Romanos (escrita em Corinto, c. 57 d.C.)' }
    ],
    stops: [
      {
        seq: 1, name: 'Antioquia da Síria', nameEn: 'Antioch', lat: 36.2021, lng: 36.1604,
        province: 'Síria', mode: 'start',
        acts: [{ book: 44, chapter: 18, verse: 23, label: 'At 18:23' }],
        note: 'Partida para fortalecer os discípulos da Galácia e da Frígia.'
      },
      {
        seq: 2, name: 'Galácia e Frígia', nameEn: 'Galatia', lat: 38.6500, lng: 31.4000,
        province: 'Galácia', mode: 'land',
        acts: [{ book: 44, chapter: 18, verse: 23, label: 'At 18:23' }],
        lettersAddressed: [{ book: 48, chapter: 1, verse: 1, label: 'Gálatas' }],
        note: 'Percorre sistematicamente a região fortalecendo todas as comunidades.'
      },
      {
        seq: 3, name: 'Éfeso', nameEn: 'Ephesus', lat: 37.9411, lng: 27.3419,
        province: 'Ásia', mode: 'land',
        acts: [{ book: 44, chapter: 19, verse: 1, label: 'At 19:1–41' }],
        lettersWrittenHere: [{ book: 46, chapter: 1, verse: 1, label: '1 Coríntios' }],
        lettersAddressed: [
          { book: 49, chapter: 1, verse: 1, label: 'Efésios' },
          { book: 54, chapter: 1, verse: 1, label: '1 Timóteo' },
          { book: 55, chapter: 1, verse: 1, label: '2 Timóteo' }
        ],
        note: 'Ensina diariamente na escola de Tirano por dois anos; toda a província da Ásia ouve o Evangelho; tumulto dos ourives de Ártemis.'
      },
      {
        seq: 4, name: 'Trôade', nameEn: 'Troas', lat: 39.7506, lng: 26.1567,
        province: 'Ásia', mode: 'land',
        acts: [
          { book: 44, chapter: 20, verse: 1, label: 'At 20:1' },
          { book: 47, chapter: 2, verse: 12, label: '2Co 2:12–13' }
        ],
        note: 'Porta aberta para o Evangelho enquanto aguarda notícias de Tito sobre Corinto.'
      },
      {
        seq: 5, name: 'Filipos (Macedônia)', nameEn: 'Philippi', lat: 41.0131, lng: 24.2869,
        province: 'Macedônia', mode: 'sea',
        acts: [{ book: 44, chapter: 20, verse: 1, label: 'At 20:1–2' }],
        lettersWrittenHere: [{ book: 47, chapter: 1, verse: 1, label: '2 Coríntios' }],
        lettersAddressed: [{ book: 50, chapter: 1, verse: 1, label: 'Filipenses' }],
        note: 'Reencontra Tito na Macedônia e escreve 2 Coríntios; organiza a oferta para Jerusalém.'
      },
      {
        seq: 6, name: 'Corinto', nameEn: 'Corinth', lat: 37.9056, lng: 22.8803,
        province: 'Acaia', mode: 'land',
        acts: [{ book: 44, chapter: 20, verse: 2, label: 'At 20:2–3' }],
        lettersWrittenHere: [{ book: 45, chapter: 1, verse: 1, label: 'Romanos' }],
        lettersAddressed: [
          { book: 46, chapter: 1, verse: 1, label: '1 Coríntios' },
          { book: 47, chapter: 1, verse: 1, label: '2 Coríntios' }
        ],
        note: 'Passa três meses na Grécia e dita a Epístola aos Romanos (Rm 16:22–23); uma cilada muda sua rota de retorno para a Macedônia.'
      },
      {
        seq: 7, name: 'Filipos (Retorno)', nameEn: 'Philippi', lat: 41.0131, lng: 24.2869,
        province: 'Macedônia', mode: 'land',
        acts: [{ book: 44, chapter: 20, verse: 3, label: 'At 20:3–6' }],
        note: 'Celebra os dias dos Pães Asmos e navega com Lucas de volta a Trôade.'
      },
      {
        seq: 8, name: 'Trôade (Retorno)', nameEn: 'Troas', lat: 39.7506, lng: 26.1567,
        province: 'Ásia', mode: 'sea',
        acts: [{ book: 44, chapter: 20, verse: 6, label: 'At 20:6–12' }],
        note: 'Partir do pão no primeiro dia da semana; queda e restauração do jovem Êutico.'
      },
      {
        seq: 9, name: 'Assos', nameEn: 'Assos', lat: 39.4906, lng: 26.3369,
        province: 'Ásia', mode: 'land',
        acts: [{ book: 44, chapter: 20, verse: 13, label: 'At 20:13–14' }],
        note: 'Paulo caminha por terra até Assos e reembarca com os companheiros.'
      },
      {
        seq: 10, name: 'Mitilene', nameEn: 'Mitylene', lat: 39.1072, lng: 26.5547,
        province: 'Ásia', mode: 'sea',
        acts: [{ book: 44, chapter: 20, verse: 14, label: 'At 20:14' }],
        note: 'Navegação costeira pela ilha de Lesbos rumo ao sul.'
      },
      {
        seq: 11, name: 'Samos', nameEn: 'Samos', lat: 37.7548, lng: 26.9778,
        province: 'Ásia', mode: 'sea',
        acts: [{ book: 44, chapter: 20, verse: 15, label: 'At 20:15' }],
        note: 'Passagem por Quios e parada em Samos antes de Mileto.'
      },
      {
        seq: 12, name: 'Mileto', nameEn: 'Miletus', lat: 37.5308, lng: 27.2783,
        province: 'Ásia', mode: 'sea',
        acts: [{ book: 44, chapter: 20, verse: 15, label: 'At 20:15–38' }],
        note: 'Emocionante discurso de despedida aos presbíteros de Éfeso.'
      },
      {
        seq: 13, name: 'Cós', nameEn: 'Cos', lat: 36.8933, lng: 27.2889,
        province: 'Ásia', mode: 'sea',
        acts: [{ book: 44, chapter: 21, verse: 1, label: 'At 21:1' }],
        note: 'Rota direta entre as ilhas do Dodecaneso.'
      },
      {
        seq: 14, name: 'Rodes', nameEn: 'Rhodes', lat: 36.4430, lng: 28.2278,
        province: 'Ásia', mode: 'sea',
        acts: [{ book: 44, chapter: 21, verse: 1, label: 'At 21:1' }],
        note: 'Escala portuária estratégica no sudeste do Egeu.'
      },
      {
        seq: 15, name: 'Pátara', nameEn: 'Patara', lat: 36.2603, lng: 29.3142,
        province: 'Lícia', mode: 'sea',
        acts: [{ book: 44, chapter: 21, verse: 1, label: 'At 21:1–2' }],
        note: 'Trocam para um navio de travessia em alto-mar com destino à Fenícia.'
      },
      {
        seq: 16, name: 'Tiro', nameEn: 'Tyre', lat: 33.2705, lng: 35.1966,
        province: 'Síria', mode: 'sea',
        acts: [{ book: 44, chapter: 21, verse: 3, label: 'At 21:3–6' }],
        note: 'Sete dias com os discípulos e oração ajoelhados na praia.'
      },
      {
        seq: 17, name: 'Ptolemaida', nameEn: 'Ptolemais', lat: 32.9278, lng: 35.0818,
        province: 'Síria', mode: 'sea',
        acts: [{ book: 44, chapter: 21, verse: 7, label: 'At 21:7' }],
        note: 'Último trecho marítimo antes de seguir para Cesareia.'
      },
      {
        seq: 18, name: 'Cesareia', nameEn: 'Caesarea', lat: 32.5000, lng: 34.8917,
        province: 'Judeia', mode: 'land',
        acts: [{ book: 44, chapter: 21, verse: 8, label: 'At 21:8–14' }],
        note: 'Hóspedes na casa de Filipe, o evangelista; profecia de Ágabo sobre a prisão em Jerusalém.'
      },
      {
        seq: 19, name: 'Jerusalém', nameEn: 'Jerusalem', lat: 31.7781, lng: 35.2353,
        province: 'Judeia', mode: 'land',
        acts: [{ book: 44, chapter: 21, verse: 15, label: 'At 21:15–36' }],
        note: 'Entrega da coleta aos irmãos, recepção por Tiago e prisão no Templo.'
      }
    ]
  },
  {
    id: 'paul_rome',
    order: 17,
    era: 'church_paul',
    eraLabel: 'Igreja e Paulo',
    name: 'Viagem de Paulo a Roma',
    shortName: 'Paulo a Roma',
    period: 'c. 59–60 d.C.',
    scriptureRange: 'At 27:1–28:31',
    actsRange: 'At 27:1–28:31',
    scriptureStart: { book: 44, chapter: 27, verse: 1 },
    actsStart: { book: 44, chapter: 27, verse: 1 },
    color: '#7c3aed',
    isTraditional: false,
    matchBooks: [
      { book: 44, minChap: 27, maxChap: 28 },
      { book: 49, minChap: 1, maxChap: 6 },
      { book: 50, minChap: 1, maxChap: 4 },
      { book: 51, minChap: 1, maxChap: 4 },
      { book: 57, minChap: 1, maxChap: 1 }
    ],
    summary: 'Após apelar para César em Cesareia, Paulo navega como prisioneiro sob escolta do centurião Júlio, sobrevive ao naufrágio em Malta e prega o Reino de Deus na capital do Império Romano.',
    companions: [
      { name: 'Paulo', originalName: 'Paul', note: 'Prisioneiro apelando a César' },
      { name: 'Lucas', originalName: 'Luke', note: 'Testemunha ocular de toda a travessia (At 27:1)' },
      { name: 'Aristarco', originalName: 'Aristarchus', note: 'Macedônio de Tessalônica (At 27:2)' },
      { name: 'Júlio', originalName: 'Julius', note: 'Centurião da corte imperial (At 27:1,43)' }
    ],
    lettersWritten: [
      { book: 49, chapter: 1, verse: 1, label: 'Efésios (Epístola da Prisão, Roma)' },
      { book: 50, chapter: 1, verse: 1, label: 'Filipenses (Epístola da Prisão, Roma)' },
      { book: 51, chapter: 1, verse: 1, label: 'Colossenses (Epístola da Prisão, Roma)' },
      { book: 57, chapter: 1, verse: 1, label: 'Filemom (Epístola da Prisão, Roma)' }
    ],
    stops: [
      {
        seq: 1, name: 'Cesareia', nameEn: 'Caesarea', lat: 32.5000, lng: 34.8917,
        province: 'Judeia', mode: 'start',
        acts: [{ book: 44, chapter: 27, verse: 1, label: 'At 27:1–2' }],
        note: 'Após dois anos preso sob Félix e Festo (e defesa diante de Agripa), Paulo embarca num navio de Adramítio.'
      },
      {
        seq: 2, name: 'Sidom', nameEn: 'Sidon', lat: 33.5606, lng: 35.3758,
        province: 'Síria', mode: 'sea',
        acts: [{ book: 44, chapter: 27, verse: 3, label: 'At 27:3' }],
        note: 'Júlio trata Paulo com humanidade, permitindo que visite os amigos locais.'
      },
      {
        seq: 3, name: 'Mirra', nameEn: 'Myra', lat: 36.2591, lng: 29.9853,
        province: 'Lícia', mode: 'sea',
        acts: [{ book: 44, chapter: 27, verse: 5, label: 'At 27:5–6' }],
        note: 'Navegando ao abrigo de Chipre, transferem-se para um cargueiro alexandrino de trigo rumo à Itália.'
      },
      {
        seq: 4, name: 'Cnido', nameEn: 'Cnidus', lat: 36.6861, lng: 27.3750,
        province: 'Ásia', mode: 'sea',
        acts: [{ book: 44, chapter: 27, verse: 7, label: 'At 27:7' }],
        note: 'Ventos contrários impedem a rota direta pelo norte de Creta.'
      },
      {
        seq: 5, name: 'Salmone', nameEn: 'Salmone', lat: 35.1980, lng: 26.3110,
        province: 'Creta', mode: 'sea',
        acts: [{ book: 44, chapter: 27, verse: 7, label: 'At 27:7' }],
        note: 'Contornam o cabo oriental de Creta buscando abrigo no litoral sul.'
      },
      {
        seq: 6, name: 'Bons Portos', nameEn: 'Fair Havens', lat: 34.9267, lng: 24.8056,
        province: 'Creta', mode: 'sea',
        acts: [{ book: 44, chapter: 27, verse: 8, label: 'At 27:8–12' }],
        note: 'Paulo adverte contra prosseguir no outono, mas a tripulação decide tentar alcançar Fenice.'
      },
      {
        seq: 7, name: 'Cauda', nameEn: 'Cauda', lat: 34.8350, lng: 24.0850,
        province: 'Creta', mode: 'sea',
        acts: [{ book: 44, chapter: 27, verse: 16, label: 'At 27:14–26' }],
        note: 'A tempestade Euroaquilão arrasta o navio por 14 dias no Mar Adriático; um anjo assegura a Paulo que todos sobreviverão.'
      },
      {
        seq: 8, name: 'Malta', nameEn: 'Malta', lat: 35.9375, lng: 14.3754,
        province: 'Sicília', mode: 'sea',
        acts: [{ book: 44, chapter: 27, verse: 27, label: 'At 27:27–28:11' }],
        note: 'Naufrágio com todos os 276 ocupantes salvos; episódio da víbora e cura do pai de Públio durante os 3 meses de inverno.'
      },
      {
        seq: 9, name: 'Siracusa', nameEn: 'Syracuse', lat: 37.0755, lng: 15.2866,
        province: 'Sicília', mode: 'sea',
        acts: [{ book: 44, chapter: 28, verse: 12, label: 'At 28:12' }],
        note: 'Retomada da viagem na primavera num navio de Alexandria; parada de três dias na Sicília.'
      },
      {
        seq: 10, name: 'Régio', nameEn: 'Rhegium', lat: 38.1113, lng: 15.6476,
        province: 'Itália', mode: 'sea',
        acts: [{ book: 44, chapter: 28, verse: 13, label: 'At 28:13' }],
        note: 'Passagem pelo Estreito de Messina com vento sul favorável.'
      },
      {
        seq: 11, name: 'Putéoli', nameEn: 'Puteoli', lat: 40.8240, lng: 14.1223,
        province: 'Itália', mode: 'sea',
        acts: [{ book: 44, chapter: 28, verse: 13, label: 'At 28:13–14' }],
        note: 'Desembarque definitivo na Itália; recebidos por cristãos locais por sete dias.'
      },
      {
        seq: 12, name: 'Praça de Ápio', nameEn: 'Forum of Appius', lat: 41.4517, lng: 13.0283,
        province: 'Itália', mode: 'land',
        acts: [{ book: 44, chapter: 28, verse: 15, label: 'At 28:15' }],
        note: 'Irmãos de Roma vêm ao encontro de Paulo pela Via Ápia, dando-lhe ânimo.'
      },
      {
        seq: 13, name: 'Três Vendas', nameEn: 'Three Taverns', lat: 41.5861, lng: 12.8783,
        province: 'Itália', mode: 'land',
        acts: [{ book: 44, chapter: 28, verse: 15, label: 'At 28:15' }],
        note: 'Segundo grupo de irmãos romanos acolhe Paulo na reta final da Via Ápia.'
      },
      {
        seq: 14, name: 'Roma', nameEn: 'Rome', lat: 41.8902, lng: 12.4922,
        province: 'Itália', mode: 'land',
        acts: [{ book: 44, chapter: 28, verse: 16, label: 'At 28:16–31' }],
        lettersWrittenHere: [
          { book: 49, chapter: 1, verse: 1, label: 'Efésios' },
          { book: 50, chapter: 1, verse: 1, label: 'Filipenses' },
          { book: 51, chapter: 1, verse: 1, label: 'Colossenses' },
          { book: 57, chapter: 1, verse: 1, label: 'Filemom' }
        ],
        lettersAddressed: [{ book: 45, chapter: 1, verse: 1, label: 'Romanos' }],
        note: 'Dois anos em casa alugada sob guarda militar, pregando o Reino de Deus e ensinando acerca do Senhor Jesus Cristo com toda ousadia.'
      }
    ]
  },
  {
    id: 'nt_seven_churches',
    order: 18,
    era: 'church_paul',
    eraLabel: 'Igreja e Paulo',
    name: 'Sete Igrejas do Apocalipse',
    shortName: '7 Igrejas (Ap)',
    period: 'c. 95 d.C.',
    scriptureRange: 'Ap 1:9–3:22',
    actsRange: 'Ap 1:9–3:22',
    scriptureStart: { book: 66, chapter: 1, verse: 9 },
    actsStart: { book: 66, chapter: 1, verse: 9 },
    color: '#db2777',
    isTraditional: false,
    matchBooks: [{ book: 66, minChap: 1, maxChap: 3 }],
    summary: 'Partindo do exílio de João na ilha de Patmos, o circuito segue exatamente a estrada postal circular romana da província da Ásia na ordem das sete cartas de Apocalipse 2–3.',
    companions: [
      { name: 'João', originalName: 'John', note: 'Apóstolo exilado em Patmos por causa da Palavra (Ap 1:9)' }
    ],
    lettersWritten: [
      { book: 66, chapter: 1, verse: 9, label: 'Visão em Patmos (Ap 1)' },
      { book: 66, chapter: 2, verse: 1, label: 'Éfeso, Esmirna, Pérgamo e Tiatira (Ap 2)' },
      { book: 66, chapter: 3, verse: 1, label: 'Sardes, Filadélfia e Laodiceia (Ap 3)' }
    ],
    stops: [
      {
        seq: 1, name: 'Ilha de Patmos', nameEn: 'Patmos', lat: 37.3090, lng: 26.5472,
        province: 'Ásia (Mar Egeu)', mode: 'start',
        acts: [{ book: 66, chapter: 1, verse: 9, label: 'Ap 1:9–20' }],
        lettersWrittenHere: [{ book: 66, chapter: 1, verse: 1, label: 'Apocalipse' }],
        note: 'Ilha rochosa do Egeu onde João recebe a revelação do Cristo glorificado no Dia do Senhor.'
      },
      {
        seq: 2, name: 'Éfeso', nameEn: 'Ephesus', lat: 37.9411, lng: 27.3419,
        province: 'Ásia', mode: 'sea',
        acts: [{ book: 66, chapter: 2, verse: 1, label: 'Ap 2:1–7' }],
        lettersAddressed: [{ book: 66, chapter: 2, verse: 1, label: 'Carta a Éfeso (Ap 2:1–7)' }],
        note: 'Porta marítima do circuito postal; elogiada pela perseverança e discernimento, exortada a retornar ao primeiro amor.'
      },
      {
        seq: 3, name: 'Esmirna', nameEn: 'Smyrna', lat: 38.4237, lng: 27.1428,
        province: 'Ásia', mode: 'land',
        acts: [{ book: 66, chapter: 2, verse: 8, label: 'Ap 2:8–11' }],
        lettersAddressed: [{ book: 66, chapter: 2, verse: 8, label: 'Carta a Esmirna (Ap 2:8–11)' }],
        note: 'Igreja fiel em meio à tribulação e pobreza; nenhuma repreensão, apenas promessa da coroa da vida.'
      },
      {
        seq: 4, name: 'Pérgamo', nameEn: 'Pergamum', lat: 39.1325, lng: 27.1842,
        province: 'Ásia', mode: 'land',
        acts: [{ book: 66, chapter: 2, verse: 12, label: 'Ap 2:12–17' }],
        lettersAddressed: [{ book: 66, chapter: 2, verse: 12, label: 'Carta a Pérgamo (Ap 2:12–17)' }],
        note: 'Sede do culto imperial ("onde está o trono de Satanás"); elogiada por reter o nome de Cristo até o martírio de Antipas.'
      },
      {
        seq: 5, name: 'Tiatira', nameEn: 'Thyatira', lat: 38.9186, lng: 27.8386,
        province: 'Ásia', mode: 'land',
        acts: [{ book: 66, chapter: 2, verse: 18, label: 'Ap 2:18–29' }],
        lettersAddressed: [{ book: 66, chapter: 2, verse: 18, label: 'Carta a Tiatira (Ap 2:18–29)' }],
        note: 'Centro de guildas comerciais (terra de Lídia, At 16:14); advertida contra tolerar o ensino de "Jezabel".'
      },
      {
        seq: 6, name: 'Sardes', nameEn: 'Sardis', lat: 38.4883, lng: 28.0403,
        province: 'Ásia', mode: 'land',
        acts: [{ book: 66, chapter: 3, verse: 1, label: 'Ap 3:1–6' }],
        lettersAddressed: [{ book: 66, chapter: 3, verse: 1, label: 'Carta a Sardes (Ap 3:1–6)' }],
        note: 'Antiga capital da Lídia tomada de surpresa na história; chamada a vigiar e fortalecer o que resta.'
      },
      {
        seq: 7, name: 'Filadélfia', nameEn: 'Philadelphia', lat: 38.3508, lng: 28.5172,
        province: 'Ásia', mode: 'land',
        acts: [{ book: 66, chapter: 3, verse: 7, label: 'Ap 3:7–13' }],
        lettersAddressed: [{ book: 66, chapter: 3, verse: 7, label: 'Carta a Filadélfia (Ap 3:7–13)' }],
        note: 'Igreja de pouca força, mas fiel à Palavra; recebe a promessa de uma porta aberta que ninguém pode fechar.'
      },
      {
        seq: 8, name: 'Laodiceia', nameEn: 'Laodicea', lat: 37.8358, lng: 29.1086,
        province: 'Ásia (Vale do Lico)', mode: 'land',
        acts: [{ book: 66, chapter: 3, verse: 14, label: 'Ap 3:14–22' }],
        lettersAddressed: [{ book: 66, chapter: 3, verse: 14, label: 'Carta a Laodiceia (Ap 3:14–22)' }],
        note: 'Cidade bancária, têxtil e médica abastecida por aqueduto de água morna (próxima a Colossos e Hierápolis); chamada ao zelo e arrependimento.'
      }
    ]
  }
];

/**
 * Catálogo puro de Orações, Discursos e Cânticos da Bíblia
 * (Fase 3, lote F3-4, 19/12/2026): ~80 registros reais do AT
 * e do NT com quem fala, para quem, lugar, ocasião e pontos
 * principais. Referências são Fato; os pontos são orientação
 * de leitura. Nenhum texto bíblico embutido — a leitura vem
 * da Bíblia escolhida pelo usuário.
 *
 * Item: { id, kind, testament, title, speaker, audience,
 *   placeName, occasion, outline, book, chapter, startVerse,
 *   endVerse }
 */

export const PRAYER_KINDS = Object.freeze([
  { id: 'todos', label: 'Todos', color: '#64748b' },
  { id: 'oracao', label: 'Orações', color: '#2563eb' },
  { id: 'discurso', label: 'Discursos e Sermões', color: '#b45309' },
  { id: 'cantico', label: 'Cânticos e Hinos', color: '#0d9488' }
]);

function item(id, kind, title, speaker, audience, placeName, occasion,
  outline, book, chapter, startVerse, endVerse) {
  return {
    id, kind, testament: book <= 39 ? 'AT' : 'NT', title, speaker,
    audience, placeName, occasion, outline, book, chapter,
    startVerse, endVerse
  };
}

export const PRAYERS_SPEECHES_SONGS = Object.freeze([
  // ---- Orações (AT) ----
  item('abraao-sodoma', 'oracao', 'Intercessão de Abraão por Sodoma', 'Abraão', 'Deus', 'Hebrom',
    'Antes da destruição de Sodoma', ['Justo e ímpio tratados igual?', 'De 50 a 10 justos', 'Humildade: pó e cinza'], 1, 18, 22, 33),
  item('jaco-peniel', 'oracao', 'Jacó luta e ora em Peniel', 'Jacó', 'Deus (o anjo)', 'Peniel',
    'Na véspera do encontro com Esaú', ['Não te deixarei, se não me abençoares', 'Novo nome: Israel', 'Bênção ao amanhecer'], 1, 32, 24, 32),
  item('moises-sinai', 'oracao', 'Intercessão de Moisés após o bezerro de ouro', 'Moisés', 'Deus', 'Monte Sinai',
    'Depois da idolatria do povo', ['Lembra-te de Abraão, Isaque e Jacó', 'Risca-me do teu livro', 'Mostra-me a tua glória'], 2, 32, 11, 14),
  item('ana-oracao', 'oracao', 'Oração de Ana por um filho', 'Ana', 'Deus', 'Siló',
    'Estéril e provocada por Penina', ['Voto: o filho será do Senhor', 'Eli a julga embriagada', 'Samuel é concedido'], 9, 1, 9, 20),
  item('davi-alianca', 'oracao', 'Oração de Davi após a aliança', 'Davi', 'Deus', 'Jerusalém',
    'Ao receber a promessa da casa eterna', ['Quem sou eu, Senhor?', 'Grandeza de Deus', 'Confirma a tua palavra'], 10, 7, 18, 29),
  item('salomao-dedicacao', 'oracao', 'Oração de Salomão na dedicação do Templo', 'Salomão', 'Deus e o povo', 'Jerusalém',
    'Dedicação do Templo', ['Deus não cabe nos céus', 'Ouve do céu e perdoa', 'Casos: seca, guerra, exílio, estrangeiro'], 11, 8, 22, 53),
  item('elias-carmelo', 'oracao', 'Oração de Elias no monte Carmelo', 'Elias', 'Deus', 'Monte Carmelo',
    'Confronto com os profetas de Baal', ['Responde-me, Senhor', 'Para que o povo saiba', 'Fogo que consome tudo'], 11, 18, 36, 39),
  item('ezequias-carta', 'oracao', 'Oração de Ezequias com a carta de Senaqueribe', 'Ezequias', 'Deus', 'Jerusalém',
    'Cerco assírio a Jerusalém', ['Carta aberta diante do Senhor', 'Tu és Deus de todos os reinos', 'Salva-nos para que saibam'], 12, 19, 14, 19),
  item('esdras-confissao', 'oracao', 'Confissão de Esdras pelos casamentos mistos', 'Esdras', 'Deus', 'Jerusalém',
    'Retorno do exílio', ['Vergonha de levantar o rosto', 'Culpa desde os pais', 'Graça de um remanescente'], 15, 9, 5, 15),
  item('neemias-oracao', 'oracao', 'Oração de Neemias pela cidade em ruínas', 'Neemias', 'Deus', 'Susã',
    'Ao ouvir dos muros derrubados', ['Deus grande e temível', 'Confissão do povo', 'Concede-me graça diante do rei'], 16, 1, 4, 11),
  item('neemias-confissao', 'oracao', 'Grande confissão dos levitas', 'Levitas', 'Deus e o povo', 'Jerusalém',
    'Depois da leitura da Lei', ['História da fidelidade de Deus', 'Rebeldia repetida do povo', 'Grande misericórdia'], 16, 9, 5, 37),
  item('daniel-confissao', 'oracao', 'Oração de Daniel pelos setenta anos', 'Daniel', 'Deus', 'Babilônia',
    'Ao ler Jeremias no exílio', ['Confissão sem desculpas', 'Por amor do teu nome', 'Resposta: as setenta semanas'], 27, 9, 3, 19),
  item('jonas-oracao', 'oracao', 'Oração de Jonas dentro do grande peixe', 'Jonas', 'Deus', '',
    'Fuga de Nínive e tempestade', ['Das profundezas clamei', 'A salvação vem do Senhor', 'Voto de gratidão'], 32, 2, 1, 10),
  item('habacuque-oracao', 'oracao', 'Oração de Habacuque', 'Habacuque', 'Deus', '',
    'Diante da invasão caldeia', ['Aviva a tua obra', 'Deus vem de Temã', 'Ainda que a figueira não floresça'], 35, 3, 1, 19),
  item('salmo51', 'oracao', 'Salmo 51 — confissão de Davi', 'Davi', 'Deus', 'Jerusalém',
    'Após Bate-Seba, confrontado por Natã', ['Cria em mim um coração puro', 'Não retires o teu Espírito', 'Sacrifício: espírito quebrantado'], 19, 51, 1, 19),
  item('salmo90', 'oracao', 'Salmo 90 — oração de Moisés', 'Moisés', 'Deus', '',
    'Fragilidade da vida humana', ['Mil anos como um dia', 'Ensina-nos a contar os dias', 'Confirma a obra das nossas mãos'], 19, 90, 1, 17),
  // ---- Orações (NT) ----
  item('pai-nosso', 'oracao', 'Pai-Nosso', 'Jesus', 'Discípulos', '',
    'Ensino sobre a oração no Sermão do Monte', ['Santificado seja o teu nome', 'Pão de cada dia', 'Perdão e livramento'], 40, 6, 9, 13),
  item('getsemani', 'oracao', 'Oração no Getsêmani', 'Jesus', 'Pai', 'Jerusalém',
    'Na noite da prisão', ['Afasta de mim este cálice', 'Não a minha vontade', 'Vigiai e orai'], 40, 26, 36, 46),
  item('oracao-sacerdotal', 'oracao', 'Oração Sacerdotal de Jesus', 'Jesus', 'Pai', 'Jerusalém',
    'Última noite com os discípulos', ['Glorifica o teu Filho', 'Guarda-os em teu nome', 'Para que sejam um'], 43, 17, 1, 26),
  item('igreja-perseguida', 'oracao', 'Oração da igreja perseguida', 'Igreja de Jerusalém', 'Deus', 'Jerusalém',
    'Após a soltura de Pedro e João', ['Soberano Senhor', 'Ameaças dos reis (Sl 2)', 'Concede ousadia; lugar treme'], 44, 4, 23, 31),
  item('estevao-oracao', 'oracao', 'Oração de Estêvão ao morrer', 'Estêvão', 'Jesus', 'Jerusalém',
    'Apedrejamento', ['Vejo os céus abertos', 'Recebe o meu espírito', 'Não lhes imputes este pecado'], 44, 7, 54, 60),
  item('paulo-efesios1', 'oracao', 'Oração de Paulo pelos efésios', 'Paulo', 'Deus', 'Éfeso',
    'Abertura da carta', ['Espírito de sabedoria', 'Olhos do coração iluminados', 'Grandeza do poder de Deus'], 49, 1, 15, 23),
  item('paulo-efesios3', 'oracao', 'Oração de Paulo: fortalecidos no homem interior', 'Paulo', 'Pai', '',
    'Pelos gentios incluídos no mistério', ['Cristo habite no coração', 'Arraigados em amor', 'Plenitude de Deus'], 49, 3, 14, 21),
  item('paulo-filipenses', 'oracao', 'Oração de Paulo pelos filipenses', 'Paulo', 'Deus', 'Filipos',
    'Gratidão pela parceria no evangelho', ['Amor cresça em conhecimento', 'Frutos de justiça', 'Até o dia de Cristo'], 50, 1, 3, 11),
  item('paulo-colossenses', 'oracao', 'Oração de Paulo pelos colossenses', 'Paulo', 'Deus', 'Colossos',
    'Igreja que ele não conhecia pessoalmente', ['Pleno conhecimento da vontade', 'Fortalecidos com poder', 'Ação de graças ao Pai'], 51, 1, 9, 14),
  item('jesus-cruz', 'oracao', 'Orações de Jesus na cruz', 'Jesus', 'Pai', 'Jerusalém',
    'Crucificação', ['Pai, perdoa-lhes', 'Deus meu, por que me desamparaste?', 'Nas tuas mãos entrego o espírito'], 42, 23, 34, 46),
  item('cornelio-oracao', 'oracao', 'Orações de Cornélio lembradas', 'Cornélio', 'Deus', 'Cesareia',
    'Abertura aos gentios', ['Esmolas e orações subiram', 'Visão do anjo', 'Pedro é chamado'], 44, 10, 1, 8),
  item('paulo-silas-prisao', 'oracao', 'Paulo e Silas oram e cantam na prisão', 'Paulo e Silas', 'Deus', 'Filipos',
    'Presos após libertar a jovem adivinha', ['Hinos à meia-noite', 'Terremoto e portas abertas', 'Carcereiro convertido'], 44, 16, 25, 34),
  item('apocalipse-oracao', 'oracao', '“Vem, Senhor Jesus”', 'João e a igreja', 'Jesus', 'Patmos',
    'Fecho do Apocalipse', ['O Espírito e a noiva dizem: vem', 'Quem tem sede, venha', 'Amém, vem, Senhor Jesus'], 66, 22, 17, 21),

  // ---- Discursos (AT) ----
  item('moises-discursos', 'discurso', 'Discursos finais de Moisés', 'Moisés', 'Israel', 'Moabe',
    'Antes de entrar na terra', ['Revisão da história', 'Lei repetida e aplicada', 'Bênçãos e escolha: vida ou morte'], 5, 1, 1, 30),
  item('josue-despedida', 'discurso', 'Despedida de Josué em Siquém', 'Josué', 'Tribos de Israel', 'Siquém',
    'Renovação da aliança', ['História da graça de Deus', 'Escolhei hoje a quem servireis', 'Eu e minha casa serviremos ao Senhor'], 6, 24, 1, 28),
  item('samuel-discurso', 'discurso', 'Discurso de despedida de Samuel', 'Samuel', 'Israel', 'Gilgal',
    'Início do reinado de Saul', ['Testemunho de integridade', 'Rebeldia ao pedir rei', 'Não vos desvieis'], 9, 12, 1, 25),
  item('jeremias-templo', 'discurso', 'Sermão do Templo de Jeremias', 'Jeremias', 'Judá', 'Jerusalém',
    'Confiança falsa no Templo', ['Emendai os vossos caminhos', 'Não confieis em palavras falsas', 'Siló como aviso'], 24, 7, 1, 34),
  item('isaias-servo', 'discurso', 'Cântico do Servo sofredor', 'Isaías', 'Israel', '',
    'Exílio e restauração', ['Desprezado e rejeitado', 'Levou as nossas dores', 'Justificará a muitos'], 23, 53, 1, 12),
  item('ezequiel-ossos', 'discurso', 'Visão dos ossos secos pregada', 'Ezequiel', 'Exilados', 'Babilônia',
    'Desespero nacional', ['Poderão reviver estes ossos?', 'Profetiza ao espírito', 'Abrirei os vossos túmulos'], 26, 37, 1, 14),
  item('ageu-discurso', 'discurso', 'Ageu exorta a reconstruir o Templo', 'Ageu', 'Zorobabel e o povo', 'Jerusalém',
    'Obra parada há anos', ['Considerai os vossos caminhos', 'Semeais muito, colheis pouco', 'Eu sou convosco'], 37, 1, 1, 15),
  item('malaquias-discurso', 'discurso', 'Disputas de Malaquias com o povo', 'Malaquias', 'Judá', 'Jerusalém',
    'Culto descuidado no pós-exílio', ['Eu vos amei', 'Ofertas defeituosas', 'Dízimos e o mensageiro'], 39, 1, 1, 14),
  // ---- Discursos (NT) ----
  item('sermao-monte', 'discurso', 'Sermão do Monte', 'Jesus', 'Discípulos e multidão', 'Galileia',
    'Início do ministério', ['Bem-aventuranças', 'Sal da terra, luz do mundo', 'Justiça maior que a dos fariseus'], 40, 5, 1, 48),
  item('parabolas-reino', 'discurso', 'Parábolas do Reino', 'Jesus', 'Multidão e discípulos', 'Galileia',
    'Ensino junto ao mar', ['Semeador e solos', 'Joio e trigo', 'Tesouro, pérola e rede'], 40, 13, 1, 52),
  item('discurso-pao-vida', 'discurso', 'Discurso do Pão da Vida', 'Jesus', 'Multidão e discípulos', 'Cafarnaum',
    'Após a multiplicação dos pães', ['Eu sou o pão da vida', 'Quem crê tem vida eterna', 'Palavras de vida eterna'], 43, 6, 22, 71),
  item('discurso-cenaculo', 'discurso', 'Discurso do Cenáculo', 'Jesus', 'Discípulos', 'Jerusalém',
    'Última ceia', ['Novo mandamento do amor', 'Outro Consolador', 'Eu sou a videira'], 43, 13, 31, 38),
  item('sermao-profetico', 'discurso', 'Sermão Profético', 'Jesus', 'Discípulos', 'Jerusalém',
    'Diante do Templo', ['Sinais e tribulação', 'Vinda do Filho do homem', 'Vigiai: virgens e talentos'], 40, 24, 1, 51),
  item('pedro-pentecostes', 'discurso', 'Sermão de Pedro no Pentecostes', 'Pedro', 'Multidão em Jerusalém', 'Jerusalém',
    'Descida do Espírito', ['Joel se cumpriu', 'Jesus ressuscitado e exaltado', 'Arrependei-vos e sede batizados'], 44, 2, 14, 41),
  item('pedro-portico', 'discurso', 'Pedro no Pórtico de Salomão', 'Pedro', 'Povo no Templo', 'Jerusalém',
    'Após curar o coxo', ['Não foi nosso poder', 'Matasteis o Autor da vida', 'Tempos de refrigério'], 44, 3, 11, 26),
  item('estevao-defesa', 'discurso', 'Defesa de Estêvão diante do Sinédrio', 'Estêvão', 'Sinédrio', 'Jerusalém',
    'Acusação de blasfêmia', ['História de Israel relida', 'Deus não habita em casas feitas por mãos', 'Sempre resistis ao Espírito'], 44, 7, 1, 53),
  item('paulo-antioquia', 'discurso', 'Paulo em Antioquia da Pisídia', 'Paulo', 'Sinagoga', 'Antioquia da Pisídia',
    'Primeira viagem missionária', ['História até Davi', 'Jesus ressuscitado', 'Justificação pela fé'], 44, 13, 16, 41),
  item('paulo-areopago', 'discurso', 'Paulo no Areópago de Atenas', 'Paulo', 'Filósofos atenienses', 'Atenas',
    'Altar ao Deus desconhecido', ['Deus criador de tudo', 'Nele vivemos e nos movemos', 'Arrependimento e juízo'], 44, 17, 22, 34),
  item('paulo-mileto', 'discurso', 'Despedida de Paulo aos presbíteros de Éfeso', 'Paulo', 'Presbíteros de Éfeso', 'Mileto',
    'Rumo a Jerusalém', ['Ministério com lágrimas', 'Lobos virão', 'Mais bem-aventurado é dar'], 44, 20, 17, 38),
  item('paulo-agripa', 'discurso', 'Defesa de Paulo perante Agripa', 'Paulo', 'Rei Agripa e Festo', 'Cesareia',
    'Apelo a César', ['Conversão no caminho', 'Obediente à visão celestial', 'Por pouco me persuades'], 44, 26, 1, 32),
  item('joao-batista-discurso', 'discurso', 'Pregação de João Batista', 'João Batista', 'Multidões', 'Rio Jordão',
    'Preparação do caminho', ['Arrependei-vos', 'Frutos dignos de arrependimento', 'O que vem é mais poderoso'], 40, 3, 1, 12),
  item('jesus-nazare', 'discurso', 'Jesus prega em Nazaré', 'Jesus', 'Sinagoga de Nazaré', 'Nazaré',
    'Início do ministério', ['Isaías 61 se cumpre hoje', 'Profeta sem honra', 'Rejeição e tentativa de morte'], 42, 4, 16, 30),
  item('discurso-missao', 'discurso', 'Discurso de missão aos Doze', 'Jesus', 'Doze discípulos', 'Galileia',
    'Envio dos Doze', ['Pregai: o Reino chegou', 'Ovelhas entre lobos', 'Quem vos recebe, a mim recebe'], 40, 10, 1, 42),
  item('discurso-igreja', 'discurso', 'Discurso sobre a comunidade', 'Jesus', 'Discípulos', 'Galileia',
    'Humildade e perdão', ['Como criança', 'Ovelha perdida', 'Perdoar setenta vezes sete'], 40, 18, 1, 35),

  // ---- Cânticos (AT) ----
  item('cantico-mar', 'cantico', 'Cântico do Mar', 'Moisés e Miriã', 'Israel', 'Mar Vermelho',
    'Logo após a travessia', ['Cantarei ao Senhor', 'Carros de Faraó no mar', 'Quem é como tu entre os deuses?'], 2, 15, 1, 21),
  item('cantico-moises', 'cantico', 'Cântico de Moisés', 'Moisés', 'Israel', 'Moabe',
    'Testemunho antes da morte', ['Deus é a Rocha', 'Ingratidão de Jesurum', 'Vingança e restauração'], 5, 32, 1, 43),
  item('cantico-debora', 'cantico', 'Cântico de Débora', 'Débora e Baraque', 'Israel', '',
    'Vitória sobre Sísera', ['Desperta, Débora', 'Estrelas lutaram', 'Jael e a estaca'], 7, 5, 1, 31),
  item('cantico-ana', 'cantico', 'Cântico de Ana', 'Ana', 'Deus', 'Siló',
    'Ao entregar Samuel', ['Meu coração exulta', 'Deus levanta o pobre do pó', 'O ungido do Senhor'], 9, 2, 1, 10),
  item('lamento-davi', 'cantico', 'Lamento de Davi por Saul e Jônatas', 'Davi', 'Judá', 'Ziclague',
    'Morte de Saul e Jônatas', ['Como caíram os valentes', 'Montes de Gilboa sem orvalho', 'Angústia por Jônatas'], 10, 1, 17, 27),
  item('cantico-davi', 'cantico', 'Cântico de Davi pela libertação', 'Davi', 'Deus', 'Jerusalém',
    'Fim das guerras', ['Senhor é minha rocha', 'Desceu e me resgatou', 'Misericórdia ao ungido'], 10, 22, 1, 51),
  item('cantico-vinha', 'cantico', 'Cântico da Vinha', 'Isaías', 'Judá', 'Jerusalém',
    'Juízo sobre a nação', ['Vinha cuidada com amor', 'Uvas bravas', 'Deus espera justiça'], 23, 5, 1, 7),
  item('cantico-ezequias', 'cantico', 'Cântico de Ezequias recuperado', 'Ezequias', 'Deus', 'Jerusalém',
    'Cura da doença mortal', ['No meio dos dias desci', 'Tu lançaste meus pecados atrás', 'Viverei e te louvarei'], 23, 38, 9, 20),
  item('salmo23', 'cantico', 'Salmo 23 — o Senhor é meu pastor', 'Davi', 'Deus', '',
    'Confiança e cuidado', ['Nada me faltará', 'Vale da sombra da morte', 'Bondade e misericórdia'], 19, 23, 1, 6),
  item('salmo19', 'cantico', 'Salmo 19 — céus e Lei', 'Davi', 'Deus', '',
    'Revelação na criação e na palavra', ['Céus declaram a glória', 'Lei perfeita que restaura', 'Palavras aceitáveis'], 19, 19, 1, 14),
  item('salmo136', 'cantico', 'Salmo 136 — porque a sua misericórdia dura para sempre', 'Congregação', 'Deus', 'Jerusalém',
    'Liturgia de ação de graças', ['Criação', 'Êxodo e conquista', 'Refrão em cada verso'], 19, 136, 1, 26),
  item('salmo150', 'cantico', 'Salmo 150 — louvai ao Senhor', 'Congregação', 'Deus', 'Jerusalém',
    'Fecho do Saltério', ['Louvai no santuário', 'Todos os instrumentos', 'Tudo que respira louve'], 19, 150, 1, 6),
  item('cantico-habacuque', 'cantico', 'Cântico de Habacuque', 'Habacuque', 'Deus', '',
    'Confiança na escassez', ['Deus vem em majestade', 'Ainda que falte tudo', 'Pés como os da corça'], 35, 3, 1, 19),
  // ---- Cânticos (NT) ----
  item('magnificat', 'cantico', 'Magnificat de Maria', 'Maria', 'Deus', 'Judá',
    'Visita a Isabel', ['Minha alma engrandece ao Senhor', 'Derrubou os poderosos', 'Misericórdia de geração em geração'], 42, 1, 46, 55),
  item('benedictus', 'cantico', 'Benedictus de Zacarias', 'Zacarias', 'Deus', 'Judá',
    'Nascimento de João Batista', ['Visitou e redimiu o povo', 'Aliança e juramento', 'Sol nascente das alturas'], 42, 1, 68, 79),
  item('nunc-dimittis', 'cantico', 'Nunc Dimittis de Simeão', 'Simeão', 'Deus', 'Jerusalém',
    'Apresentação de Jesus no Templo', ['Despede em paz o teu servo', 'Meus olhos viram a salvação', 'Luz para os gentios'], 42, 2, 29, 32),
  item('hino-filipenses', 'cantico', 'Hino Cristológico de Filipenses', 'Paulo (hino da igreja)', 'Filipenses', 'Filipos',
    'Humildade de Cristo', ['Forma de Deus, servo', 'Obediente até a cruz', 'Toda língua confesse'], 50, 2, 6, 11),
  item('hino-colossenses', 'cantico', 'Hino de Colossenses', 'Paulo (hino da igreja)', 'Colossenses', 'Colossos',
    'Supremacia de Cristo', ['Imagem do Deus invisível', 'Tudo criado por ele e para ele', 'Reconciliação pelo sangue'], 51, 1, 15, 20),
  item('hino-1timoteo', 'cantico', 'Hino de 1 Timóteo', 'Paulo (confissão da igreja)', 'Timóteo', 'Éfeso',
    'Mistério da piedade', ['Manifestado em carne', 'Justificado no Espírito', 'Recebido na glória'], 54, 3, 16, 16),
  item('cantico-trono', 'cantico', 'Cântico do Trono', 'Seres viventes e anciãos', 'Deus', '',
    'Visão do céu', ['Santo, santo, santo', 'Digno és, Senhor', 'Criaste todas as coisas'], 66, 4, 8, 11),
  item('cantico-cordeiro', 'cantico', 'Cântico novo ao Cordeiro', 'Anciãos e anjos', 'Cordeiro', '',
    'Livro selado aberto', ['Digno de tomar o livro', 'Compraste com teu sangue', 'Reino e sacerdotes'], 66, 5, 9, 14),
  item('cantico-apocalipse11', 'cantico', 'Cântico dos reinos de Cristo', 'Vozes no céu', 'Deus', '',
    'Sétima trombeta', ['Reino do mundo tornou-se de Cristo', 'Reinará para sempre', 'Tempo de julgar e recompensar'], 66, 11, 15, 19),
  item('cantico-moises-cordeiro', 'cantico', 'Cântico de Moisés e do Cordeiro', 'Vencedores da besta', 'Deus', '',
    'Antes das taças da ira', ['Grandes e admiráveis obras', 'Rei das nações', 'Teus juízos manifestos'], 66, 15, 3, 4),
  item('cantico-apocalipse19', 'cantico', 'Aleluia das bodas do Cordeiro', 'Grande multidão no céu', 'Deus', '',
    'Queda da Babilônia', ['Aleluia: salvação e glória', 'Verdadeiros e justos juízos', 'Bodas do Cordeiro'], 66, 19, 1, 10),
  item('gloria-excelsis', 'cantico', 'Glória a Deus nas alturas', 'Multidão celestial', 'Deus', 'Belém',
    'Nascimento de Jesus', ['Glória a Deus nas alturas', 'Paz na terra', 'Boa vontade para com os homens'], 42, 2, 13, 14)
]);

export function getPrayerKind(kindId) {
  return PRAYER_KINDS.find((k) => k.id === kindId) || PRAYER_KINDS[0];
}

export function listPrayersSpeechesSongs({ kind = 'todos', testament = 'todos', query = '' } = {}) {
  const q = String(query || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim();
  return PRAYERS_SPEECHES_SONGS.filter((entry) => {
    if (kind !== 'todos' && entry.kind !== kind) return false;
    if (testament !== 'todos' && entry.testament !== testament) return false;
    if (!q) return true;
    const hay = (`${entry.title} ${entry.speaker} ${entry.audience} `
      + `${entry.placeName} ${entry.occasion}`)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    return hay.includes(q);
  });
}

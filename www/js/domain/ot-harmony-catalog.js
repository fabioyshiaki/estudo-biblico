/**
 * Catálogo puro da Harmonia do Antigo Testamento (Fase 3, lote
 * F3-1, 19/12/2026): relatos paralelos do AT em 5 grupos.
 *
 * Só referências e notas curtas de orientação — nenhum texto
 * bíblico embutido (o texto vem da Bíblia escolhida pelo usuário,
 * lido por ot-harmony-service.js). As referências são Fato; a
 * nota de cada relato é orientação de leitura (o que comparar),
 * não veredito sobre dependência literária.
 *
 * Entrada: nenhuma. Saída: OT_HARMONY_GROUPS / OT_HARMONY_CATALOG
 * congelados. Cada relato:
 *   { id, group, title, note, columns: [{ refLabel, book,
 *     chapter, startVerse, endVerse, ranges }] }
 * `ranges` lista todos os trechos da coluna ([cap, vIni, vFim]);
 * chapter/startVerse/endVerse repetem o primeiro trecho.
 */

export const OT_HARMONY_GROUPS = Object.freeze([
  { id: 'reis-cronicas', label: 'Reis × Crônicas', color: '#2563eb' },
  { id: 'lei', label: 'Lei: Êxodo × Deuteronômio', color: '#b45309' },
  { id: 'salmos-historicos', label: 'Salmos × Históricos', color: '#0d9488' },
  { id: 'profetas-reis', label: 'Profetas × Reis', color: '#7c3aed' },
  { id: 'esdras-neemias', label: 'Esdras × Neemias', color: '#be185d' }
]);

function col(refLabel, book, ranges) {
  const [chapter, startVerse, endVerse] = ranges[0];
  return { refLabel, book, chapter, startVerse, endVerse, ranges };
}

function entry(id, group, title, note, columns) {
  return { id, group, title, note, columns };
}

export const OT_HARMONY_CATALOG = Object.freeze([
  // ---- Reis × Crônicas (e Samuel × Crônicas) ----
  entry('genealogias-adao', 'reis-cronicas', 'De Adão a Abraão nas genealogias',
    'Crônicas resume Gênesis 5 e 11 numa lista corrida, sem as idades e os anos de cada patriarca.',
    [col('Gn 5:1–32', 1, [[5, 1, 32]]), col('1Cr 1:1–27', 13, [[1, 1, 27]])]),
  entry('saul-gilboa', 'reis-cronicas', 'Morte de Saul no monte Gilboa',
    'Crônicas acrescenta o juízo teológico: Saul morreu por sua infidelidade e por consultar a médium.',
    [col('1Sm 31:1–13', 9, [[31, 1, 13]]), col('1Cr 10:1–14', 13, [[10, 1, 14]])]),
  entry('davi-rei', 'reis-cronicas', 'Davi reconhecido rei sobre todo o Israel',
    'Samuel conta os sete anos em Hebrom e a tomada de Jerusalém; Crônicas vai direto à unção nacional.',
    [col('2Sm 5:1–16', 10, [[5, 1, 16]]), col('1Cr 11:1–9', 13, [[11, 1, 9]])]),
  entry('valentes-davi', 'reis-cronicas', 'Os valentes de Davi',
    'As listas têm nomes e números diferentes em vários pontos; compare quem entra e quem sai.',
    [col('2Sm 23:8–39', 10, [[23, 8, 39]]), col('1Cr 11:10–47', 13, [[11, 10, 47]])]),
  entry('arca-jerusalem', 'reis-cronicas', 'Transferência da Arca para Jerusalém',
    'Exclusivo em Crônicas: a lista dos levitas, os cantores nomeados e o salmo de ação de graças.',
    [col('2Sm 6:1–23', 10, [[6, 1, 23]]),
     col('1Cr 13:1–14; 15:1–16:3', 13, [[13, 1, 14], [15, 1, 29], [16, 1, 3]])]),
  entry('alianca-davidica', 'reis-cronicas', 'Aliança de Deus com Davi',
    'Crônicas omite a cláusula de disciplina do filho que pecar (2Sm 7:14) e sublinha o reino para sempre.',
    [col('2Sm 7:1–29', 10, [[7, 1, 29]]), col('1Cr 17:1–27', 13, [[17, 1, 27]])]),
  entry('vitorias-davi', 'reis-cronicas', 'Vitórias de Davi sobre os vizinhos',
    'Resumo das guerras; os números de carros e cavaleiros variam entre os dois relatos.',
    [col('2Sm 8:1–18', 10, [[8, 1, 18]]), col('1Cr 18:1–17', 13, [[18, 1, 17]])]),
  entry('guerra-amom-aram', 'reis-cronicas', 'Guerra contra Amom e os arameus',
    'O insulto aos mensageiros e a batalha em duas frentes, com Joabe e Abisai.',
    [col('2Sm 10:1–19', 10, [[10, 1, 19]]), col('1Cr 19:1–19', 13, [[19, 1, 19]])]),
  entry('raba-amom', 'reis-cronicas', 'Tomada de Rabá dos amonitas',
    'Crônicas pula todo o episódio de Bate-Seba e Urias e retoma a história na queda de Rabá.',
    [col('2Sm 12:26–31', 10, [[12, 26, 31]]), col('1Cr 20:1–3', 13, [[20, 1, 3]])]),
  entry('censo-davi', 'reis-cronicas', 'O censo de Davi e a praga',
    'Quem incitou Davi difere: a ira do Senhor em Samuel, Satanás em Crônicas; os totais também variam.',
    [col('2Sm 24:1–25', 10, [[24, 1, 25]]), col('1Cr 21:1–30', 13, [[21, 1, 30]])]),
  entry('davi-instrucoes', 'reis-cronicas', 'Últimas instruções de Davi a Salomão',
    'Reis registra as ordens sobre Joabe e Simei; Crônicas, a entrega pública do projeto do Templo.',
    [col('1Rs 2:1–12', 11, [[2, 1, 12]]),
     col('1Cr 28:1–29:25', 13, [[28, 1, 21], [29, 1, 25]])]),
  entry('sabedoria-salomao', 'reis-cronicas', 'Sonho de Salomão em Gibeão e sua sabedoria',
    'O juízo das duas mães só aparece em Reis; Crônicas enfatiza riquezas e honra.',
    [col('1Rs 3:1–28', 11, [[3, 1, 28]]), col('2Cr 1:1–17', 14, [[1, 1, 17]])]),
  entry('construcao-templo', 'reis-cronicas', 'Construção do Templo de Salomão',
    'Medidas e detalhes do pórtico e dos querubins com diferenças pontuais entre os relatos.',
    [col('1Rs 6:1–38', 11, [[6, 1, 38]]), col('2Cr 3:1–17', 14, [[3, 1, 17]])]),
  entry('mobilia-templo', 'reis-cronicas', 'Mobília e utensílios do Templo',
    'O mar de fundição e as bacias: compare capacidades e quantidades nos dois textos.',
    [col('1Rs 7:13–51', 11, [[7, 13, 51]]), col('2Cr 4:1–22', 14, [[4, 1, 22]])]),
  entry('dedicacao-templo', 'reis-cronicas', 'Dedicação do Templo e oração de Salomão',
    'Crônicas acrescenta o fogo que desce do céu e a segunda resposta de Deus à noite.',
    [col('1Rs 8:1–66', 11, [[8, 1, 66]]),
     col('2Cr 5:2–7:10', 14, [[5, 2, 14], [6, 1, 42], [7, 1, 10]])]),
  entry('rainha-saba', 'reis-cronicas', 'Rainha de Sabá e a glória de Salomão',
    'Visita, presentes e o inventário da riqueza: números de ouro e cavalos variam.',
    [col('1Rs 10:1–29', 11, [[10, 1, 29]]), col('2Cr 9:1–28', 14, [[9, 1, 28]])]),
  entry('divisao-reino', 'reis-cronicas', 'Divisão do reino sob Roboão e Jeroboão',
    'Crônicas continua com o aviso do profeta Semaías e as fortificações de Roboão.',
    [col('1Rs 12:1–24', 11, [[12, 1, 24]]),
     col('2Cr 10:1–11:4', 14, [[10, 1, 19], [11, 1, 4]])]),
  entry('roboao-sisaque', 'reis-cronicas', 'Roboão e a invasão de Sisaque',
    'Crônicas detalha a humilhação do rei e dos príncipes diante do profeta.',
    [col('1Rs 14:21–31', 11, [[14, 21, 31]]), col('2Cr 12:1–16', 14, [[12, 1, 16]])]),
  entry('abias', 'reis-cronicas', 'Reinado de Abias (Abijão)',
    'Reis resume em poucos versículos; Crônicas traz o discurso de Abias e a batalha contra Jeroboão.',
    [col('1Rs 15:1–8', 11, [[15, 1, 8]]), col('2Cr 13:1–22', 14, [[13, 1, 22]])]),
  entry('asa', 'reis-cronicas', 'Reinado de Asa',
    'Crônicas acrescenta a vitória sobre Zerá, o etíope, e a prisão do vidente Hanani.',
    [col('1Rs 15:9–24', 11, [[15, 9, 24]]),
     col('2Cr 14:1–16:14', 14, [[14, 1, 15], [15, 1, 19], [16, 1, 14]])]),
  entry('micaia-acabe', 'reis-cronicas', 'Micaías, Acabe e Josafá em Ramote-Gileade',
    'Relato quase idêntico nos dois livros — bom para medir a sobreposição lexical.',
    [col('1Rs 22:1–40', 11, [[22, 1, 40]]), col('2Cr 18:1–34', 14, [[18, 1, 34]])]),
  entry('josafa', 'reis-cronicas', 'Reinado de Josafá',
    'Crônicas expande: juízes nomeados, a coalizão de Moabe e Amom e o coro de levitas.',
    [col('1Rs 22:41–50', 11, [[22, 41, 50]]),
     col('2Cr 17:1–20:37', 14, [[17, 1, 19], [18, 1, 34], [19, 1, 11], [20, 1, 37]])]),
  entry('jorao-juda', 'reis-cronicas', 'Reinado de Jorão de Judá',
    'Crônicas traz a carta de Elias e a doença do rei, ausentes em Reis.',
    [col('2Rs 8:16–24', 12, [[8, 16, 24]]), col('2Cr 21:1–20', 14, [[21, 1, 20]])]),
  entry('joas', 'reis-cronicas', 'Joás escondido, coroado e a reforma do Templo',
    'Crônicas acrescenta a morte de Zacarias, filho de Joiada, e a invasão arameia.',
    [col('2Rs 11:1–12:21', 12, [[11, 1, 21], [12, 1, 21]]),
     col('2Cr 22:10–24:27', 14, [[22, 10, 12], [23, 1, 21], [24, 1, 27]])]),
  entry('amazias', 'reis-cronicas', 'Reinado de Amazias',
    'Crônicas detalha os mercenários israelitas dispensados e o profeta que o repreende.',
    [col('2Rs 14:1–20', 12, [[14, 1, 20]]), col('2Cr 25:1–28', 14, [[25, 1, 28]])]),
  entry('uzias', 'reis-cronicas', 'Reinado de Uzias (Azarias)',
    'Crônicas explica a lepra: o rei queimou incenso no Templo e foi resistido pelos sacerdotes.',
    [col('2Rs 15:1–7', 12, [[15, 1, 7]]), col('2Cr 26:1–23', 14, [[26, 1, 23]])]),
  entry('jotao', 'reis-cronicas', 'Reinado de Jotão',
    'Resumo breve nos dois; Crônicas sublinha as construções e a vitória sobre Amom.',
    [col('2Rs 15:32–38', 12, [[15, 32, 38]]), col('2Cr 27:1–9', 14, [[27, 1, 9]])]),
  entry('acaz', 'reis-cronicas', 'Reinado de Acaz',
    'Crônicas acrescenta a derrota para Israel e a libertação dos cativos por Obede.',
    [col('2Rs 16:1–20', 12, [[16, 1, 20]]), col('2Cr 28:1–27', 14, [[28, 1, 27]])]),
  entry('manasses', 'reis-cronicas', 'Reinado de Manassés',
    'Só Crônicas conta a prisão na Babilônia, a oração e o arrependimento do rei.',
    [col('2Rs 21:1–18', 12, [[21, 1, 18]]), col('2Cr 33:1–20', 14, [[33, 1, 20]])]),
  entry('josias', 'reis-cronicas', 'Reforma de Josias e a grande Páscoa',
    'O livro achado no Templo e a Páscoa: Crônicas detalha a organização dos levitas.',
    [col('2Rs 22:1–23:30', 12, [[22, 1, 20], [23, 1, 30]]),
     col('2Cr 34:1–35:27', 14, [[34, 1, 33], [35, 1, 27]])]),
  entry('jeoaquim-joaquim', 'reis-cronicas', 'Jeoaquim e Joaquim diante da Babilônia',
    'Crônicas resume as deportações; Reis detalha o cerco e os tesouros levados.',
    [col('2Rs 23:36–24:17', 12, [[23, 36, 37], [24, 1, 17]]),
     col('2Cr 36:5–10', 14, [[36, 5, 10]])]),
  entry('queda-jerusalem-cronicas', 'reis-cronicas', 'Queda de Jerusalém e o decreto de Ciro',
    'Crônicas fecha com a terra desolada e o decreto de Ciro para reconstruir o Templo.',
    [col('2Rs 24:18–25:30', 12, [[24, 18, 20], [25, 1, 30]]),
     col('2Cr 36:11–23', 14, [[36, 11, 23]])]),

  // ---- Lei ----
  entry('dez-mandamentos', 'lei', 'Os Dez Mandamentos',
    'Compare o motivo do sábado (criação × libertação do Egito) e a ordem dos desejos cobiçados.',
    [col('Êx 20:1–17', 2, [[20, 1, 17]]), col('Dt 5:6–21', 5, [[5, 6, 21]])]),
  entry('festas', 'lei', 'Calendário das festas',
    'Quatro listas do mesmo calendário, cada uma com seu enfoque: peregrinação, santidade, ofertas, alegria.',
    [col('Êx 23:14–19', 2, [[23, 14, 19]]), col('Lv 23:1–44', 3, [[23, 1, 44]]),
     col('Nm 28:16–29:40', 4, [[28, 16, 31], [29, 1, 40]]),
     col('Dt 16:1–17', 5, [[16, 1, 17]])]),
  entry('escravos', 'lei', 'Leis sobre escravos hebreus',
    'Deuteronômio acrescenta a provisão generosa na libertação e iguala a escrava ao escravo.',
    [col('Êx 21:1–11', 2, [[21, 1, 11]]), col('Lv 25:39–46', 3, [[25, 39, 46]]),
     col('Dt 15:12–18', 5, [[15, 12, 18]])]),
  entry('ano-sabatico', 'lei', 'Ano sabático e remissão de dívidas',
    'Do descanso da terra em Êxodo e Levítico à remissão das dívidas em Deuteronômio.',
    [col('Êx 23:10–11', 2, [[23, 10, 11]]), col('Lv 25:1–7', 3, [[25, 1, 7]]),
     col('Dt 15:1–11', 5, [[15, 1, 11]])]),
  entry('cidades-refugio', 'lei', 'Cidades de refúgio',
    'Números detalha o julgamento; Deuteronômio ilustra o homicídio involuntário com o machado.',
    [col('Nm 35:9–34', 4, [[35, 9, 34]]), col('Dt 19:1–13', 5, [[19, 1, 13]]),
     col('Js 20:1–9', 6, [[20, 1, 9]])]),
  entry('dizimos', 'lei', 'Os dízimos',
    'Dízimo dos levitas, dízimo da festa e dízimo do terceiro ano para o pobre.',
    [col('Lv 27:30–33', 3, [[27, 30, 33]]), col('Nm 18:21–32', 4, [[18, 21, 32]]),
     col('Dt 14:22–29', 5, [[14, 22, 29]])]),
  entry('alimentos', 'lei', 'Animais puros e impuros',
    'As listas de Levítico e Deuteronômio têm diferenças de ordem e de espécies citadas.',
    [col('Lv 11:1–47', 3, [[11, 1, 47]]), col('Dt 14:3–21', 5, [[14, 3, 21]])]),
  entry('bencaos-maldicoes', 'lei', 'Bênçãos e maldições da aliança',
    'Levítico 26 e Deuteronômio 28: a mesma estrutura, com Deuteronômio bem mais extenso nas maldições.',
    [col('Lv 26:1–46', 3, [[26, 1, 46]]), col('Dt 28:1–68', 5, [[28, 1, 68]])]),
  entry('lei-do-rei', 'lei', 'A lei do rei e o pedido de um rei',
    'Deuteronômio prevê o rei limitado pela lei; Samuel mostra o pedido do povo e seus custos.',
    [col('Dt 17:14–20', 5, [[17, 14, 20]]), col('1Sm 8:10–22', 9, [[8, 10, 22]])]),
  entry('morte-moises', 'lei', 'Morte de Moisés e sucessão de Josué',
    'Números registra a investidura de Josué; Deuteronômio, a vista da terra e a morte no Nebo.',
    [col('Nm 27:12–23', 4, [[27, 12, 23]]), col('Dt 34:1–12', 5, [[34, 1, 12]])]),

  // ---- Salmos × Históricos ----
  entry('cantico-davi-salmo18', 'salmos-historicos', 'Cântico de Davi (2Sm 22 × Sl 18)',
    'O mesmo cântico no livro histórico e no Saltério, com variantes de palavras e do título.',
    [col('2Sm 22:1–51', 10, [[22, 1, 51]]), col('Sl 18:1–50', 19, [[18, 1, 50]])]),
  entry('salmo-arca', 'salmos-historicos', 'Salmo da Arca montado de três salmos',
    'O salmo de 1Cr 16 costura trechos dos Salmos 105, 96 e 106.',
    [col('1Cr 16:8–36', 13, [[16, 8, 36]]), col('Sl 105:1–15', 19, [[105, 1, 15]]),
     col('Sl 96:1–13', 19, [[96, 1, 13]]),
     col('Sl 106:1, 47–48', 19, [[106, 1, 1], [106, 47, 48]])]),
  entry('salmo-14-53', 'salmos-historicos', '“Disse o tolo” (Sl 14 × Sl 53)',
    'Quase idênticos; muda o nome divino predominante (Senhor × Deus).',
    [col('Sl 14:1–7', 19, [[14, 1, 7]]), col('Sl 53:1–6', 19, [[53, 1, 6]])]),
  entry('salmo-40-70', 'salmos-historicos', 'Súplica urgente (Sl 40 × Sl 70)',
    'O fim do Salmo 40 reaparece como salmo próprio, com pequenas variantes.',
    [col('Sl 40:13–17', 19, [[40, 13, 17]]), col('Sl 70:1–5', 19, [[70, 1, 5]])]),
  entry('salmo-108', 'salmos-historicos', 'Salmo 108 montado dos Salmos 57 e 60',
    'Louvor de Sl 57 e oração de batalha de Sl 60 unidos num salmo novo.',
    [col('Sl 57:7–11; 60:5–12', 19, [[57, 7, 11], [60, 5, 12]]),
     col('Sl 108:1–13', 19, [[108, 1, 13]])]),
  entry('idolos-salmos', 'salmos-historicos', 'Os ídolos têm boca, mas não falam',
    'A sátira contra os ídolos aparece nos Salmos 115 e 135 com a mesma redação.',
    [col('Sl 115:4–8', 19, [[115, 4, 8]]), col('Sl 135:15–18', 19, [[135, 15, 18]])]),

  // ---- Profetas × Reis ----
  entry('senaqueribe', 'profetas-reis', 'Senaqueribe diante de Jerusalém',
    'Três relatos da mesma crise: Reis e Isaías quase idênticos; Crônicas resume e sublinha a oração.',
    [col('2Rs 18:13–19:37', 12, [[18, 13, 37], [19, 1, 37]]),
     col('Is 36:1–37:38', 23, [[36, 1, 22], [37, 1, 38]]),
     col('2Cr 32:1–23', 14, [[32, 1, 23]])]),
  entry('doenca-ezequias', 'profetas-reis', 'Doença de Ezequias e os enviados da Babilônia',
    'Isaías inclui o cântico de Ezequias recuperado, ausente em Reis.',
    [col('2Rs 20:1–21', 12, [[20, 1, 21]]),
     col('Is 38:1–39:8', 23, [[38, 1, 22], [39, 1, 8]])]),
  entry('queda-jerusalem-jeremias', 'profetas-reis', 'Queda de Jerusalém em Reis e Jeremias',
    'Jeremias 52 repete 2 Reis 25 com acréscimos; Jeremias 39 conta do ponto de vista do profeta.',
    [col('2Rs 25:1–30', 12, [[25, 1, 30]]), col('Jr 52:1–34', 24, [[52, 1, 34]]),
     col('Jr 39:1–18', 24, [[39, 1, 18]])]),
  entry('sermao-templo', 'profetas-reis', 'Sermão do Templo de Jeremias',
    'O mesmo episódio em duas formas: o sermão (Jr 7) e o julgamento que se seguiu (Jr 26).',
    [col('Jr 7:1–34', 24, [[7, 1, 34]]), col('Jr 26:1–24', 24, [[26, 1, 24]])]),
  entry('visao-nacoes', 'profetas-reis', 'Espadas viram arados (Isaías × Miqueias)',
    'A visão das nações subindo ao monte do Senhor, palavra por palavra nos dois profetas.',
    [col('Is 2:2–4', 23, [[2, 2, 4]]), col('Mq 4:1–3', 33, [[4, 1, 3]])]),
  entry('oraculo-edom', 'profetas-reis', 'Oráculo contra Edom (Obadias × Jeremias)',
    'Obadias e Jeremias 49 compartilham imagens e frases sobre a queda de Edom.',
    [col('Ob 1:1–9', 31, [[1, 1, 9]]), col('Jr 49:7–22', 24, [[49, 7, 22]])]),
  entry('repatriados', 'esdras-neemias', 'Lista dos que voltaram do exílio',
    'A mesma lista em Esdras e Neemias, com números de famílias divergentes em vários itens.',
    [col('Ed 2:1–70', 15, [[2, 1, 70]]), col('Ne 7:6–73', 16, [[7, 6, 73]])])
]);

export function getOtHarmonyGroup(groupId) {
  return OT_HARMONY_GROUPS.find((g) => g.id === groupId) || OT_HARMONY_GROUPS[0];
}

export function listOtHarmonyEntries(groupId = 'todos', query = '') {
  const q = String(query || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim();
  return OT_HARMONY_CATALOG.filter((e) => {
    if (groupId && groupId !== 'todos' && e.group !== groupId) return false;
    if (!q) return true;
    const hay = `${e.title} ${e.note} ${e.columns.map((c) => c.refLabel).join(' ')}`
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    return hay.includes(q);
  });
}

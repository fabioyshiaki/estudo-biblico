/**
 * Catálogo das 42 viagens e rotas bíblicas guiadas (Fase 3, lotes
 * F3-11/F3-12, 19/12/2026), nas 8 épocas do plano. Paradas em ordem,
 * com referência bíblica, modo de chegada (terrestre/marítima),
 * acontecimento e marcador honesto de sítio debatido (`debated`).
 * Coordenadas do catálogo são aproximações de atlas (2 casas) para a
 * rota funcionar sem módulo; quando o GeografiaBiblica.ebapp está
 * instalado, o serviço (guided-journeys-service.js) substitui pela
 * coordenada da base OpenBible/Theographic. Selo da viagem: Fato =
 * itinerário descrito no texto; Inferência = rota/sítios debatidos.
 * Distâncias e dias são Modelo (serviço), nunca fato.
 */

export const JOURNEY_ERAS = Object.freeze([
  { id: 'patriarcas', label: 'Patriarcas', color: '#b45309' },
  { id: 'exodo', label: 'Êxodo e Conquista', color: '#d92323' },
  { id: 'juizes-davi', label: 'Juízes e Davi', color: '#7b2cbf' },
  { id: 'reis-profetas', label: 'Reis e Profetas', color: '#1457d9' },
  { id: 'exilio', label: 'Exílio e Retorno', color: '#0097a7' },
  { id: 'jesus', label: 'Jesus', color: '#1e9e3a' },
  { id: 'igreja-paulo', label: 'Igreja Primitiva e Paulo', color: '#ee6c00' },
  { id: 'estradas', label: 'Grandes Estradas', color: '#3a4452' },
]);

function stop(name, nameEn, lat, lng, debated, book, chapter, verse, refLabel, mode, event) {
  return { name, nameEn, lat, lng, debated, book, chapter, verse, refLabel, mode, event };
}

export const BIBLICAL_JOURNEYS = Object.freeze([
  {
    id: "abraao-ur-canaa", eraId: "patriarcas", title: "Abraão: de Ur dos Caldeus a Canaã",
    color: '#b45309', kind: 'terrestre', refs: "Gn 11:31–12:9",
    people: "Abraão, Sara, Ló", evidence: "Inferência",
    summary: "A chamada de Abraão e a entrada na terra prometida.",
    stops: [
      stop("Ur dos Caldeus", "Ur", 30.96, 46.1, false, 1, 11, 31, "Gn 11:31", 'terrestre', "Saída de Ur dos Caldeus com Terá e a família."),
      stop("Harã", "Haran", 36.86, 39.03, false, 1, 11, 31, "Gn 11:31", 'terrestre', "Estadia em Harã; morte de Terá."),
      stop("Siquém", "Shechem", 32.21, 35.26, false, 1, 12, 6, "Gn 12:6", 'terrestre', "Chegada a Siquém; promessa da terra à descendência."),
      stop("Betel", "Bethel", 31.93, 35.22, false, 1, 12, 8, "Gn 12:8", 'terrestre', "Altar entre Betel e Ai; invocação do nome do Senhor."),
      stop("Berseba (Neguebe)", "Beersheba", 31.24, 34.79, false, 1, 12, 9, "Gn 12:9", 'terrestre', "Jornada continuada para o Neguebe."),
    ]
  },
  {
    id: "abraao-egito", eraId: "patriarcas", title: "Abraão ao Egito e Retorno a Hebrom",
    color: '#b45309', kind: 'mista', refs: "Gn 12:10–13:18",
    people: "Abraão, Sara, Ló", evidence: "Inferência",
    summary: "Fome, descida ao Egito e separação de Ló.",
    stops: [
      stop("Berseba (Neguebe)", "Beersheba", 31.24, 34.79, false, 1, 12, 9, "Gn 12:9", 'terrestre', "No Neguebe, a fome aperta a terra."),
      stop("Egito", "Egypt", 29.85, 31.25, false, 1, 12, 10, "Gn 12:10", 'terrestre', "Descida ao Egito; Sara tomada e devolvida."),
      stop("Berseba (Neguebe)", "Beersheba", 31.24, 34.79, false, 1, 13, 1, "Gn 13:1", 'terrestre', "Retorno ao Neguebe, rico em gado, prata e ouro."),
      stop("Betel", "Bethel", 31.93, 35.22, false, 1, 13, 3, "Gn 13:3", 'terrestre', "De volta ao lugar do altar; separação de Ló."),
      stop("Hebrom (Manre)", "Hebron", 31.53, 35.1, false, 1, 13, 18, "Gn 13:18", 'terrestre', "Tendas junto aos carvalhos de Manre; altar ao Senhor."),
    ]
  },
  {
    id: "resgate-lo", eraId: "patriarcas", title: "Resgate de Ló por Abraão",
    color: '#b45309', kind: 'terrestre', refs: "Gn 14:13–24",
    people: "Abraão, Ló, Melquisedeque", evidence: "Inferência",
    summary: "Perseguição dos reis e bênção de Melquisedeque.",
    stops: [
      stop("Hebrom (Manre)", "Hebron", 31.53, 35.1, false, 1, 14, 13, "Gn 14:13", 'terrestre', "Notícia da captura de Ló chega a Manre."),
      stop("Dã", "Dan", 33.25, 35.65, false, 1, 14, 14, "Gn 14:14", 'terrestre', "Perseguição até Dã com 318 homens treinados."),
      stop("Hobá (norte de Damasco)", "Hobah", 33.6, 36.3, true, 1, 14, 15, "Gn 14:15", 'terrestre', "Ataque noturno até Hobá, ao norte de Damasco."),
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 1, 14, 18, "Gn 14:18", 'terrestre', "Vale de Savé: Melquisedeque, rei de Salém, abençoa Abraão."),
      stop("Hebrom (Manre)", "Hebron", 31.53, 35.1, false, 1, 14, 24, "Gn 14:24", 'terrestre', "Retorno com os bens e as pessoas resgatadas."),
    ]
  },
  {
    id: "abraao-moria", eraId: "patriarcas", title: "Abraão ao Monte Moriá (Isaque)",
    color: '#b45309', kind: 'terrestre', refs: "Gn 22:1–19",
    people: "Abraão, Isaque", evidence: "Inferência",
    summary: "A prova de Abraão e o carneiro providenciado.",
    stops: [
      stop("Berseba (Neguebe)", "Beersheba", 31.24, 34.79, false, 1, 22, 2, "Gn 22:2", 'terrestre', "Ordem de oferecer Isaque na terra de Moriá."),
      stop("Monte Moriá (Jerusalém)", "Moriah", 31.78, 35.24, true, 1, 22, 9, "Gn 22:9", 'terrestre', "Altar no monte; o anjo detém a mão de Abraão."),
      stop("Berseba (Neguebe)", "Beersheba", 31.24, 34.79, false, 1, 22, 19, "Gn 22:19", 'terrestre', "Retorno a Berseba com Isaque."),
    ]
  },
  {
    id: "jaco-pada-ara", eraId: "patriarcas", title: "Fuga e Retorno de Jacó (Padã-Arã)",
    color: '#b45309', kind: 'terrestre', refs: "Gn 28–35",
    people: "Jacó, Raquel, Lia", evidence: "Inferência",
    summary: "Escada em Betel, anos em Harã e luta em Peniel.",
    stops: [
      stop("Berseba (Neguebe)", "Beersheba", 31.24, 34.79, false, 1, 28, 10, "Gn 28:10", 'terrestre', "Jacó foge de Esaú rumo a Harã."),
      stop("Betel", "Bethel", 31.93, 35.22, false, 1, 28, 19, "Gn 28:19", 'terrestre', "Sonho da escada; o lugar se chama Betel."),
      stop("Harã", "Haran", 36.86, 39.03, false, 1, 29, 1, "Gn 29:1", 'terrestre', "Chegada a Padã-Arã; Raquel junto ao poço."),
      stop("Mizpá de Gileade", "Mizpah of Gilead", 32.28, 35.68, true, 1, 31, 49, "Gn 31:49", 'terrestre', "Aliança com Labão em Mizpá de Gileade."),
      stop("Maanaim", "Mahanaim", 32.19, 35.61, true, 1, 32, 2, "Gn 32:2", 'terrestre', "Anjos de Deus ao encontro de Jacó."),
      stop("Peniel (Jaboque)", "Peniel", 32.17, 35.61, true, 1, 32, 30, "Gn 32:30", 'terrestre', "Luta até o amanhecer; Jacó recebe o nome Israel."),
      stop("Sucote", "Succoth", 32.2, 35.62, true, 1, 33, 17, "Gn 33:17", 'terrestre', "Casa e cabanas para o gado em Sucote."),
      stop("Siquém", "Shechem", 32.21, 35.26, false, 1, 33, 18, "Gn 33:18", 'terrestre', "Compra do campo e altar em Siquém."),
      stop("Betel", "Bethel", 31.93, 35.22, false, 1, 35, 15, "Gn 35:15", 'terrestre', "Retorno a Betel; renovação da promessa."),
      stop("Belém (Efrata)", "Bethlehem", 31.7, 35.21, false, 1, 35, 19, "Gn 35:19", 'terrestre', "Morte de Raquel no caminho de Efrata."),
      stop("Hebrom (Manre)", "Hebron", 31.53, 35.1, false, 1, 35, 27, "Gn 35:27", 'terrestre', "Jacó chega a Isaque, em Manre."),
    ]
  },
  {
    id: "jose-jaco-egito", eraId: "patriarcas", title: "José Vendido e Descida de Jacó ao Egito",
    color: '#b45309', kind: 'terrestre', refs: "Gn 37, 46, 50",
    people: "José, Jacó", evidence: "Inferência",
    summary: "Da cisterna de Dotã à sepultura em Macpela.",
    stops: [
      stop("Hebrom (Manre)", "Hebron", 31.53, 35.1, false, 1, 37, 14, "Gn 37:14", 'terrestre', "José enviado a procurar os irmãos."),
      stop("Siquém", "Shechem", 32.21, 35.26, false, 1, 37, 14, "Gn 37:14", 'terrestre', "Irmãos apascentando perto de Siquém."),
      stop("Dotã", "Dothan", 32.41, 35.24, false, 1, 37, 17, "Gn 37:17", 'terrestre', "Cisterna e venda aos ismaelitas em Dotã."),
      stop("Ón (Heliópolis)", "On", 30.13, 31.29, false, 1, 41, 45, "Gn 41:45", 'terrestre', "José governa o Egito; casamento com Asenate de Ón."),
      stop("Gósen", "Goshen", 30.85, 31.85, true, 1, 46, 28, "Gn 46:28", 'terrestre', "Jacó e a família se estabelecem em Gósen."),
      stop("Atade", "Atad", 31.65, 35.35, true, 1, 50, 10, "Gn 50:10", 'terrestre', "Cortejo fúnebre de Jacó chora em Atade."),
      stop("Hebrom (Manre)", "Hebron", 31.53, 35.1, false, 1, 50, 13, "Gn 50:13", 'terrestre', "Sepultamento na caverna de Macpela."),
    ]
  },
  {
    id: "moises-midia", eraId: "exodo", title: "Fuga de Moisés para Midiã e Retorno ao Egito",
    color: '#d92323', kind: 'terrestre', refs: "Êx 2–4",
    people: "Moisés, Zípora", evidence: "Inferência",
    summary: "Sarça ardente e volta para libertar Israel.",
    stops: [
      stop("Egito", "Egypt", 29.85, 31.25, false, 2, 2, 15, "Êx 2:15", 'terrestre', "Moisés foge do faraó após matar o egípcio."),
      stop("Midiã", "Midian", 28.5, 35.0, true, 2, 2, 15, "Êx 2:15", 'terrestre', "Refúgio em Midiã; casamento com Zípora."),
      stop("Monte Horebe/Sinai", "Mount Sinai", 28.54, 33.98, true, 2, 3, 1, "Êx 3:1", 'terrestre', "Sarça ardente no Horebe; chamada de Moisés."),
      stop("Egito", "Egypt", 29.85, 31.25, false, 2, 4, 20, "Êx 4:20", 'terrestre', "Retorno ao Egito com a vara de Deus."),
    ]
  },
  {
    id: "exodo-deserto", eraId: "exodo", title: "O Êxodo e as Estações no Deserto (40 anos)",
    color: '#d92323', kind: 'terrestre', refs: "Êx 12–Nm 33",
    people: "Moisés, Arão", evidence: "Inferência",
    summary: "Estações de Nm 33; vários sítios do Sinai são debatidos.",
    stops: [
      stop("Ramessés", "Rameses", 30.8, 31.83, true, 2, 12, 37, "Êx 12:37", 'terrestre', "Partida de Ramessés na noite da Páscoa."),
      stop("Sucote (Egito)", "Succoth (Egypt)", 30.55, 32.28, true, 2, 12, 37, "Êx 12:37", 'terrestre', "Primeira estação: Sucote."),
      stop("Etã", "Etham", 30.45, 32.45, true, 2, 13, 20, "Êx 13:20", 'terrestre', "Acampamento em Etã, à beira do deserto."),
      stop("Pi-Hairote / Mar Vermelho", "Pi Hahiroth", 30.05, 32.55, true, 2, 14, 2, "Êx 14:2", 'terrestre', "Travessia do mar; o exército do faraó submerge."),
      stop("Mara", "Marah", 29.85, 32.65, true, 2, 15, 23, "Êx 15:23", 'terrestre', "Águas amargas de Mara tornadas doces."),
      stop("Elim", "Elim", 29.3, 32.95, true, 2, 15, 27, "Êx 15:27", 'terrestre', "Doze fontes e setenta palmeiras em Elim."),
      stop("Deserto de Sim", "Wilderness of Sin", 29.05, 33.15, true, 2, 16, 1, "Êx 16:1", 'terrestre', "Maná e codornizes no deserto de Sim."),
      stop("Refidim", "Rephidim", 28.95, 33.85, true, 2, 17, 8, "Êx 17:8", 'terrestre', "Água da rocha e batalha contra Amaleque."),
      stop("Monte Horebe/Sinai", "Mount Sinai", 28.54, 33.98, true, 2, 19, 2, "Êx 19:2", 'terrestre', "Aliança, Dez Mandamentos e tabernáculo."),
      stop("Quibrote-Hataavá", "Kibroth Hattaavah", 28.85, 34.35, true, 2, 11, 34, "Nm 11:34", 'terrestre', "Codornizes e juízo em Quibrote-Hataavá."),
      stop("Hazerote", "Hazeroth", 28.85, 34.55, true, 4, 11, 35, "Nm 11:35", 'terrestre', "Miriã ferida de lepra em Hazerote."),
      stop("Cades-Barneia", "Kadesh Barnea", 30.68, 34.42, false, 4, 13, 26, "Nm 13:26", 'terrestre', "Relato dos espias; geração condenada a vagar."),
      stop("Monte Hor", "Mount Hor", 30.32, 35.41, true, 4, 20, 28, "Nm 20:28", 'terrestre', "Morte de Arão no monte Hor."),
      stop("Eziom-Geber (Ácaba)", "Ezion Geber", 29.55, 34.98, false, 4, 33, 35, "Nm 33:35", 'terrestre', "Estação em Eziom-Geber, junto ao mar Vermelho."),
      stop("Ribeiro de Zerede", "Zered", 30.98, 35.6, false, 5, 2, 13, "Dt 2:13", 'terrestre', "Travessia do ribeiro de Zerede."),
      stop("Arnom", "Arnon", 31.47, 35.57, false, 4, 21, 13, "Nm 21:13", 'terrestre', "Acampamento além do Arnom."),
      stop("Monte Nebo", "Mount Nebo", 31.77, 35.73, false, 5, 34, 1, "Dt 34:1", 'terrestre', "Moisés vê a terra do monte Nebo e morre."),
      stop("Campinas de Moabe", "Plains of Moab", 31.85, 35.65, false, 4, 22, 1, "Nm 22:1", 'terrestre', "Israel acampa nas campinas de Moabe."),
    ]
  },
  {
    id: "espias", eraId: "exodo", title: "Exploração dos 12 Espias em Canaã",
    color: '#d92323', kind: 'terrestre', refs: "Nm 13",
    people: "Josué, Calebe", evidence: "Inferência",
    summary: "Quarenta dias de reconhecimento da terra.",
    stops: [
      stop("Cades-Barneia", "Kadesh Barnea", 30.68, 34.42, false, 4, 13, 3, "Nm 13:3", 'terrestre', "Doze espias enviados do deserto de Parã."),
      stop("Berseba (Neguebe)", "Beersheba", 31.24, 34.79, false, 4, 13, 22, "Nm 13:22", 'terrestre', "Subida pelo Neguebe."),
      stop("Hebrom (Manre)", "Hebron", 31.53, 35.1, false, 4, 13, 22, "Nm 13:22", 'terrestre', "Vale de Escol: cacho de uvas carregado por dois."),
      stop("Lebo-Hamate", "Lebo Hamath", 34.45, 36.35, true, 4, 13, 21, "Nm 13:21", 'terrestre', "Reconhecimento até Lebo-Hamate, no norte."),
      stop("Cades-Barneia", "Kadesh Barnea", 30.68, 34.42, false, 4, 13, 26, "Nm 13:26", 'terrestre', "Retorno com frutos e o relato que divide o povo."),
    ]
  },
  {
    id: "conquista-josue", eraId: "exodo", title: "Conquista de Canaã por Josué",
    color: '#d92323', kind: 'terrestre', refs: "Js 3–18",
    people: "Josué", evidence: "Fato",
    summary: "Campanhas do centro, do sul e do norte.",
    stops: [
      stop("Sitim", "Shittim", 31.85, 35.68, false, 6, 3, 1, "Js 3:1", 'terrestre', "Partida de Sitim para o Jordão."),
      stop("Rio Jordão (travessia)", "Jordan River", 31.84, 35.55, false, 6, 3, 17, "Js 3:17", 'terrestre', "Travessia do Jordão em terra seca."),
      stop("Gilgal", "Gilgal", 31.87, 35.46, true, 6, 5, 9, "Js 5:9", 'terrestre', "Circuncisão e Páscoa em Gilgal."),
      stop("Jericó", "Jericho", 31.87, 35.44, false, 6, 6, 20, "Js 6:20", 'terrestre', "Muros de Jericó caem ao som das trombetas."),
      stop("Ai", "Ai", 31.92, 35.26, false, 6, 8, 19, "Js 8:19", 'terrestre', "Emboscada e tomada de Ai."),
      stop("Siquém", "Shechem", 32.21, 35.26, false, 6, 8, 33, "Js 8:33", 'terrestre', "Bênção e maldição entre Ebal e Gerizim."),
      stop("Gibeom", "Gibeon", 31.85, 35.18, false, 6, 10, 12, "Js 10:12", 'terrestre', "Sol detido sobre Gibeom."),
      stop("Aijalom", "Aijalon", 31.84, 35.02, false, 6, 10, 12, "Js 10:12", 'terrestre', "Lua sobre o vale de Aijalom."),
      stop("Maquedá", "Makkedah", 31.7, 34.92, true, 6, 10, 16, "Js 10:16", 'terrestre', "Cinco reis escondidos na caverna de Maquedá."),
      stop("Libna", "Libnah", 31.63, 34.9, true, 6, 10, 29, "Js 10:29", 'terrestre', "Tomada de Libna."),
      stop("Laquis", "Lachish", 31.57, 34.85, false, 6, 10, 32, "Js 10:32", 'terrestre', "Tomada de Laquis."),
      stop("Hebrom (Manre)", "Hebron", 31.53, 35.1, false, 6, 10, 36, "Js 10:36", 'terrestre', "Tomada de Hebrom."),
      stop("Debir", "Debir", 31.45, 34.92, true, 6, 10, 38, "Js 10:38", 'terrestre', "Tomada de Debir; campanha do sul concluída."),
      stop("Águas de Merom", "Waters of Merom", 33.08, 35.57, false, 6, 11, 7, "Js 11:7", 'terrestre', "Vitória junto às águas de Merom."),
      stop("Hazor", "Hazor", 33.02, 35.57, false, 6, 11, 10, "Js 11:10", 'terrestre', "Hazor tomada e queimada."),
      stop("Siló", "Shiloh", 32.06, 35.29, false, 6, 18, 1, "Js 18:1", 'terrestre', "Tenda da congregação armada em Siló."),
    ]
  },
  {
    id: "noemi-rute", eraId: "exodo", title: "Ida e Retorno de Noemi e Rute",
    color: '#d92323', kind: 'terrestre', refs: "Rt 1",
    people: "Noemi, Rute", evidence: "Fato",
    summary: "Fome em Belém, luto em Moabe e lealdade de Rute.",
    stops: [
      stop("Belém (Efrata)", "Bethlehem", 31.7, 35.21, false, 8, 1, 1, "Rt 1:1", 'terrestre', "Fome nos dias dos juízes; família parte de Belém."),
      stop("Campos de Moabe", "Moab", 31.75, 35.75, false, 8, 1, 2, "Rt 1:2", 'terrestre', "Anos em Moabe; mortes de Elimeleque e dos filhos."),
      stop("Belém (Efrata)", "Bethlehem", 31.7, 35.21, false, 8, 1, 19, "Rt 1:19", 'terrestre', "Retorno de Noemi e Rute no início da colheita."),
    ]
  },
  {
    id: "gideao", eraId: "juizes-davi", title: "Campanha de Gideão contra os Midianitas",
    color: '#7b2cbf', kind: 'terrestre', refs: "Jz 6–8",
    people: "Gideão", evidence: "Inferência",
    summary: "Trezentos homens e perseguição além do Jordão.",
    stops: [
      stop("Ofra", "Ophrah", 32.62, 35.32, true, 7, 6, 11, "Jz 6:11", 'terrestre', "Chamada de Gideão junto ao carvalho de Ofra."),
      stop("Fonte de Harode", "Harod", 32.55, 35.36, false, 7, 7, 1, "Jz 7:1", 'terrestre', "Seleção dos 300 junto à fonte de Harode."),
      stop("Vale de Jezreel", "Jezreel Valley", 32.55, 35.3, false, 7, 7, 22, "Jz 7:22", 'terrestre', "Trombetas e cântaros: o acampamento se desfaz."),
      stop("Bete-Sita", "Beth Shittah", 32.5, 35.5, true, 7, 7, 22, "Jz 7:22", 'terrestre', "Fuga dos midianitas até Bete-Sita."),
      stop("Rio Jordão (travessia)", "Jordan River", 31.84, 35.55, false, 7, 7, 24, "Jz 7:24", 'terrestre', "Vaus do Jordão tomados pelos efraimitas."),
      stop("Sucote", "Succoth", 32.2, 35.62, true, 7, 8, 5, "Jz 8:5", 'terrestre', "Sucote recusa pão aos perseguidores."),
      stop("Peniel (Jaboque)", "Peniel", 32.17, 35.61, true, 7, 8, 8, "Jz 8:8", 'terrestre', "Peniel também recusa ajuda."),
      stop("Carcor", "Karkor", 31.95, 36.85, true, 7, 8, 10, "Jz 8:10", 'terrestre', "Zeba e Zalmuna capturados em Carcor."),
    ]
  },
  {
    id: "arca-jerusalem", eraId: "juizes-davi", title: "Percurso da Arca da Aliança até Jerusalém",
    color: '#7b2cbf', kind: 'terrestre', refs: "1Sm 4–7; 2Sm 6",
    people: "Samuel, Davi", evidence: "Fato",
    summary: "Captura pelos filisteus e subida a Jerusalém.",
    stops: [
      stop("Siló", "Shiloh", 32.06, 35.29, false, 9, 4, 3, "1Sm 4:3", 'terrestre', "Arca levada de Siló ao campo de batalha."),
      stop("Ebenézer/Afeque", "Aphek", 32.1, 34.93, false, 9, 4, 10, "1Sm 4:10", 'terrestre', "Derrota em Ebenézer/Afeque; arca capturada."),
      stop("Asdode", "Ashdod", 31.8, 34.64, false, 9, 5, 1, "1Sm 5:1", 'terrestre', "Dagom cai diante da arca em Asdode."),
      stop("Gate", "Gath", 31.7, 34.85, true, 9, 5, 8, "1Sm 5:8", 'terrestre', "Arca transferida para Gate."),
      stop("Ecrom", "Ekron", 31.78, 34.85, false, 9, 5, 10, "1Sm 5:10", 'terrestre', "Ecrom recebe a arca e clama."),
      stop("Bete-Semes", "Beth Shemesh", 31.76, 34.99, false, 9, 6, 13, "1Sm 6:13", 'terrestre', "Carro de vacas traz a arca a Bete-Semes."),
      stop("Quiriate-Jearim", "Kiriath Jearim", 31.81, 35.1, false, 9, 7, 1, "1Sm 7:1", 'terrestre', "Arca guardada na casa de Abinadabe."),
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 10, 6, 17, "2Sm 6:17", 'terrestre', "Davi traz a arca a Jerusalém com danças e sacrifícios."),
    ]
  },
  {
    id: "fugas-davi-saul", eraId: "juizes-davi", title: "Fugas de Davi diante de Saul",
    color: '#7b2cbf', kind: 'terrestre', refs: "1Sm 19–30; 2Sm 2",
    people: "Davi", evidence: "Fato",
    summary: "Anos de fuga até a unção em Hebrom.",
    stops: [
      stop("Gibeá", "Gibeah", 31.82, 35.23, false, 9, 19, 10, "1Sm 19:10", 'terrestre', "Lança de Saul contra Davi em Gibeá."),
      stop("Ramá", "Ramah", 31.9, 35.21, false, 9, 19, 18, "1Sm 19:18", 'terrestre', "Refúgio com Samuel em Ramá."),
      stop("Nobe", "Nob", 31.79, 35.25, true, 9, 21, 1, "1Sm 21:1", 'terrestre', "Pão sagrado e espada de Golias em Nobe."),
      stop("Gate", "Gath", 31.7, 34.85, true, 9, 21, 10, "1Sm 21:10", 'terrestre', "Davi finge loucura diante de Aquis, em Gate."),
      stop("Caverna de Adulão", "Adullam", 31.65, 34.98, false, 9, 22, 1, "1Sm 22:1", 'terrestre', "Caverna de Adulão reúne os endividados."),
      stop("Mispa de Moabe", "Mizpah of Moab", 31.72, 35.72, true, 9, 22, 3, "1Sm 22:3", 'terrestre', "Pais de Davi abrigados em Mispa de Moabe."),
      stop("Floresta de Herete", "Hereth", 31.62, 35.12, true, 9, 22, 5, "1Sm 22:5", 'terrestre', "Floresta de Herete, por ordem de Gade."),
      stop("Queila", "Keilah", 31.62, 35.0, false, 9, 23, 5, "1Sm 23:5", 'terrestre', "Livramento de Queila dos filisteus."),
      stop("Zife", "Ziph", 31.45, 35.12, false, 9, 23, 14, "1Sm 23:14", 'terrestre', "Deserto de Zife; Jônatas fortalece Davi."),
      stop("Maom", "Maon", 31.41, 35.14, false, 9, 23, 24, "1Sm 23:24", 'terrestre', "Saul quase cerca Davi no deserto de Maom."),
      stop("En-Gedi", "En Gedi", 31.46, 35.39, false, 9, 24, 3, "1Sm 24:3", 'terrestre', "Davi poupa Saul na caverna de En-Gedi."),
      stop("Ziclague", "Ziklag", 31.4, 34.68, true, 9, 27, 6, "1Sm 27:6", 'terrestre', "Aquis entrega Ziclague a Davi."),
      stop("Hebrom (Manre)", "Hebron", 31.53, 35.1, false, 10, 2, 4, "2Sm 2:4", 'terrestre', "Unção como rei de Judá em Hebrom."),
    ]
  },
  {
    id: "fuga-absalao", eraId: "juizes-davi", title: "Fuga de Davi diante de Absalão e Retorno",
    color: '#7b2cbf', kind: 'terrestre', refs: "2Sm 15–19",
    people: "Davi, Absalão", evidence: "Fato",
    summary: "Revolta do filho e restauração do rei.",
    stops: [
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 10, 15, 14, "2Sm 15:14", 'terrestre', "Fuga apressada de Jerusalém."),
      stop("Ribeiro de Cedrom", "Kidron", 31.78, 35.24, false, 10, 15, 23, "2Sm 15:23", 'terrestre', "Travessia do ribeiro de Cedrom chorando."),
      stop("Monte das Oliveiras", "Mount of Olives", 31.78, 35.25, false, 10, 15, 30, "2Sm 15:30", 'terrestre', "Subida do monte das Oliveiras descalço."),
      stop("Baurim", "Bahurim", 31.8, 35.27, false, 10, 16, 5, "2Sm 16:5", 'terrestre', "Simei amaldiçoa Davi em Baurim."),
      stop("Rio Jordão (travessia)", "Jordan River", 31.84, 35.55, false, 10, 17, 22, "2Sm 17:22", 'terrestre', "Travessia noturna do Jordão."),
      stop("Maanaim", "Mahanaim", 32.19, 35.61, true, 10, 17, 24, "2Sm 17:24", 'terrestre', "Refúgio e suprimentos em Maanaim."),
      stop("Floresta de Efraim", "Forest of Ephraim", 32.25, 35.65, true, 10, 18, 6, "2Sm 18:6", 'terrestre', "Batalha na floresta de Efraim; morte de Absalão."),
      stop("Gilgal", "Gilgal", 31.87, 35.46, true, 10, 19, 15, "2Sm 19:15", 'terrestre', "Judá recebe o rei de volta em Gilgal."),
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 10, 19, 40, "2Sm 19:40", 'terrestre', "Retorno a Jerusalém."),
    ]
  },
  {
    id: "salomao-saba", eraId: "reis-profetas", title: "Frota de Salomão (Ofir) e Rota da Rainha de Sabá",
    color: '#1457d9', kind: 'mista', refs: "1Rs 9:26–10:13",
    people: "Salomão, rainha de Sabá", evidence: "Inferência",
    summary: "Ouro de Ofir e caravana da Arábia do Sul; sítios debatidos.",
    stops: [
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 11, 9, 26, "1Rs 9:26", 'terrestre', "Salomão prepara a frota e recebe a rainha de Sabá."),
      stop("Eziom-Geber (Ácaba)", "Ezion Geber", 29.55, 34.98, false, 11, 9, 26, "1Rs 9:26", 'terrestre', "Navios construídos em Eziom-Geber, junto a Elate."),
      stop("Ofir (região debatida)", "Ophir", 15.0, 44.0, true, 11, 9, 28, "1Rs 9:28", 'maritima', "Viagem a Ofir: 420 talentos de ouro."),
      stop("Sabá (Arábia do Sul)", "Sheba", 15.42, 45.35, true, 11, 10, 1, "1Rs 10:1", 'terrestre', "Caravana da rainha de Sabá parte com especiarias."),
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 11, 10, 2, "1Rs 10:2", 'terrestre', "Enigma, presentes e louvor em Jerusalém."),
    ]
  },
  {
    id: "elias", eraId: "reis-profetas", title: "Ministério e Fugas de Elias",
    color: '#1457d9', kind: 'terrestre', refs: "1Rs 17–2Rs 2",
    people: "Elias, Eliseu", evidence: "Fato",
    summary: "Do Querite ao Carmelo, do Horebe ao redemoinho.",
    stops: [
      stop("Tisbe (Gileade)", "Tishbe", 32.35, 35.72, true, 11, 17, 1, "1Rs 17:1", 'terrestre', "Elias anuncia a seca a Acabe."),
      stop("Samaria", "Samaria", 32.28, 35.2, false, 11, 17, 1, "1Rs 17:1", 'terrestre', "Palavra diante do rei em Samaria."),
      stop("Ribeiro de Querite", "Cherith", 32.3, 35.55, true, 11, 17, 5, "1Rs 17:5", 'terrestre', "Corvos alimentam Elias junto ao Querite."),
      stop("Sarepta (Sidom)", "Zarephath", 33.45, 35.3, false, 11, 17, 9, "1Rs 17:9", 'terrestre', "Viúva de Sarepta; farinha e azeite não faltam."),
      stop("Monte Carmelo", "Mount Carmel", 32.73, 35.05, false, 11, 18, 19, "1Rs 18:19", 'terrestre', "Fogo do céu no Carmelo diante dos profetas de Baal."),
      stop("Jezreel", "Jezreel", 32.56, 35.33, false, 11, 18, 46, "1Rs 18:46", 'terrestre', "Elias corre diante do carro de Acabe até Jezreel."),
      stop("Berseba (Neguebe)", "Beersheba", 31.24, 34.79, false, 11, 19, 3, "1Rs 19:3", 'terrestre', "Fuga de Jezabel até Berseba."),
      stop("Monte Horebe/Sinai", "Mount Sinai", 28.54, 33.98, true, 11, 19, 8, "1Rs 19:8", 'terrestre', "Quarenta dias até o Horebe; voz mansa e delicada."),
      stop("Abel-Meolá", "Abel Meholah", 32.3, 35.52, true, 11, 19, 19, "1Rs 19:19", 'terrestre', "Capa lançada sobre Eliseu, que lavrava."),
      stop("Betel", "Bethel", 31.93, 35.22, false, 12, 2, 2, "2Rs 2:2", 'terrestre', "Despedida em Betel."),
      stop("Jericó", "Jericho", 31.87, 35.44, false, 12, 2, 4, "2Rs 2:4", 'terrestre', "Despedida em Jericó."),
      stop("Rio Jordão (travessia)", "Jordan River", 31.84, 35.55, false, 12, 2, 11, "2Rs 2:11", 'terrestre', "Além do Jordão: Elias sobe num redemoinho."),
    ]
  },
  {
    id: "eliseu-naama", eraId: "reis-profetas", title: "Ministério Itinerante de Eliseu e Rota de Naamã",
    color: '#1457d9', kind: 'terrestre', refs: "2Rs 2–8",
    people: "Eliseu, Naamã", evidence: "Fato",
    summary: "Milagres em Israel e cura do general sírio.",
    stops: [
      stop("Rio Jordão (travessia)", "Jordan River", 31.84, 35.55, false, 12, 2, 14, "2Rs 2:14", 'terrestre', "Manto de Elias abre as águas do Jordão."),
      stop("Jericó", "Jericho", 31.87, 35.44, false, 12, 2, 21, "2Rs 2:21", 'terrestre', "Águas de Jericó saradas com sal."),
      stop("Betel", "Bethel", 31.93, 35.22, false, 12, 2, 23, "2Rs 2:23", 'terrestre', "Subida a Betel."),
      stop("Monte Carmelo", "Mount Carmel", 32.73, 35.05, false, 12, 2, 25, "2Rs 2:25", 'terrestre', "Eliseu passa pelo Carmelo."),
      stop("Samaria", "Samaria", 32.28, 35.2, false, 12, 3, 1, "2Rs 3:1", 'terrestre', "Base do ministério em Samaria."),
      stop("Suném", "Shunem", 32.6, 35.33, false, 12, 4, 8, "2Rs 4:8", 'terrestre', "Filho da sunamita prometido e ressuscitado."),
      stop("Gilgal", "Gilgal", 31.87, 35.46, true, 12, 4, 38, "2Rs 4:38", 'terrestre', "Morte na panela tirada em Gilgal."),
      stop("Dotã", "Dothan", 32.41, 35.24, false, 12, 6, 17, "2Rs 6:17", 'terrestre', "Carros de fogo ao redor de Dotã."),
      stop("Damasco", "Damascus", 33.51, 36.29, false, 12, 8, 7, "2Rs 8:7", 'terrestre', "Eliseu em Damasco anuncia Hazael."),
    ]
  },
  {
    id: "jonas", eraId: "reis-profetas", title: "Viagem de Jonas (Fuga para Társis e Missão a Nínive)",
    color: '#1457d9', kind: 'mista', refs: "Jn 1–4",
    people: "Jonas", evidence: "Inferência",
    summary: "Fuga pelo mar, grande peixe e pregação em Nínive.",
    stops: [
      stop("Gate-Hefer", "Gath Hepher", 32.74, 35.33, false, 12, 14, 25, "2Rs 14:25", 'terrestre', "Jonas, de Gate-Hefer, recebe a ordem."),
      stop("Jope", "Joppa", 32.05, 34.75, false, 32, 1, 3, "Jn 1:3", 'terrestre', "Embarque para Társis em Jope."),
      stop("Mar Mediterrâneo (rumo a Társis)", "Mediterranean Sea", 34.0, 30.0, true, 32, 1, 15, "Jn 1:15", 'maritima', "Tempestade; Jonas lançado ao mar e engolido."),
      stop("Jope", "Joppa", 32.05, 34.75, false, 32, 2, 10, "Jn 2:10", 'maritima', "O peixe vomita Jonas em terra seca."),
      stop("Nínive", "Nineveh", 36.36, 43.15, false, 32, 3, 3, "Jn 3:3", 'terrestre', "Pregação em Nínive; a cidade se arrepende."),
    ]
  },
  {
    id: "senaqueribe", eraId: "reis-profetas", title: "Campanha de Senaqueribe contra Judá",
    color: '#1457d9', kind: 'terrestre', refs: "2Rs 18–19; Is 36–37",
    people: "Senaqueribe, Ezequias", evidence: "Fato",
    summary: "Cerco frustrado de Jerusalém em 701 a.C.",
    stops: [
      stop("Nínive", "Nineveh", 36.36, 43.15, false, 12, 19, 36, "2Rs 19:36", 'terrestre', "Capital assíria de onde parte a campanha."),
      stop("Sidom", "Sidon", 33.56, 35.37, false, 23, 36, 2, "Is 36:2", 'terrestre', "Costa fenícia submetida no avanço."),
      stop("Jope", "Joppa", 32.05, 34.75, false, 23, 36, 2, "Is 36:2", 'terrestre', "Planície costeira sob domínio assírio."),
      stop("Ecrom", "Ekron", 31.78, 34.85, false, 12, 18, 13, "2Rs 18:13", 'terrestre', "Cidades fortificadas de Judá tomadas."),
      stop("Laquis", "Lachish", 31.57, 34.85, false, 12, 18, 14, "2Rs 18:14", 'terrestre', "Ezequias negocia a partir de Laquis sitiada."),
      stop("Libna", "Libnah", 31.63, 34.9, true, 12, 19, 8, "2Rs 19:8", 'terrestre', "Rabsaqué encontra o rei guerreando em Libna."),
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 12, 19, 35, "2Rs 19:35", 'terrestre', "Anjo fere o acampamento; cerco levantado."),
    ]
  },
  {
    id: "jeremias-egito", eraId: "reis-profetas", title: "Jornada de Jeremias até o Egito",
    color: '#1457d9', kind: 'terrestre', refs: "Jr 1, 39–44",
    people: "Jeremias, Baruque", evidence: "Fato",
    summary: "Da queda de Jerusalém ao refúgio forçado em Tafnes.",
    stops: [
      stop("Anatote", "Anathoth", 31.82, 35.26, false, 24, 1, 1, "Jr 1:1", 'terrestre', "Jeremias, sacerdote de Anatote, é chamado."),
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 24, 39, 2, "Jr 39:2", 'terrestre', "Queda de Jerusalém; Jeremias libertado."),
      stop("Ramá", "Ramah", 31.9, 35.21, false, 24, 40, 1, "Jr 40:1", 'terrestre', "Solto das correntes em Ramá."),
      stop("Mispa", "Mizpah", 31.89, 35.22, false, 24, 40, 6, "Jr 40:6", 'terrestre', "Com Gedalias em Mispa; assassinato do governador."),
      stop("Belém (Efrata)", "Bethlehem", 31.7, 35.21, false, 24, 41, 17, "Jr 41:17", 'terrestre', "Parada em Gerute-Quimã, junto a Belém."),
      stop("Tafnes (Egito)", "Tahpanhes", 30.86, 32.18, false, 24, 43, 7, "Jr 43:7", 'terrestre', "Levado ao Egito contra a palavra do Senhor."),
    ]
  },
  {
    id: "deportacoes-assirias", eraId: "reis-profetas", title: "Deportações Assírias do Reino do Norte",
    color: '#1457d9', kind: 'terrestre', refs: "2Rs 15:29; 17:6",
    people: "Tiglate-Pileser, Salmaneser", evidence: "Inferência",
    summary: "Exílio de Israel para a Assíria e a Média (732/722 a.C.).",
    stops: [
      stop("Hazor", "Hazor", 33.02, 35.57, false, 12, 15, 29, "2Rs 15:29", 'terrestre', "Galileia tomada por Tiglate-Pileser."),
      stop("Samaria", "Samaria", 32.28, 35.2, false, 12, 17, 6, "2Rs 17:6", 'terrestre', "Queda de Samaria após três anos de cerco."),
      stop("Damasco", "Damascus", 33.51, 36.29, false, 12, 16, 9, "2Rs 16:9", 'terrestre', "Damasco conquistada e deportada."),
      stop("Harã", "Haran", 36.86, 39.03, false, 12, 17, 6, "2Rs 17:6", 'terrestre', "Exilados assentados em Harã."),
      stop("Hala", "Halah", 36.2, 43.4, true, 12, 17, 6, "2Rs 17:6", 'terrestre', "Assentamentos em Hala."),
      stop("Rio Habor (Gozã)", "Habor", 36.85, 40.05, false, 12, 17, 6, "2Rs 17:6", 'terrestre', "Junto ao rio Habor, em Gozã."),
      stop("Cidades dos Medos", "Media", 35.7, 51.4, true, 12, 17, 6, "2Rs 17:6", 'terrestre', "Cidades dos medos recebem exilados."),
    ]
  },
  {
    id: "deportacoes-babilonicas", eraId: "exilio", title: "Deportações Babilônicas (605, 597 e 586 a.C.)",
    color: '#0097a7', kind: 'terrestre', refs: "2Rs 24–25; Dn 1; Ez 1–3",
    people: "Daniel, Ezequiel", evidence: "Inferência",
    summary: "Três levas de exílio até a Babilônia.",
    stops: [
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 12, 24, 10, "2Rs 24:10", 'terrestre', "Primeiras deportações; Daniel levado jovem."),
      stop("Ribla", "Riblah", 34.45, 36.55, false, 12, 25, 6, "2Rs 25:6", 'terrestre', "Zedequias julgado em Ribla."),
      stop("Carquemis", "Carchemish", 36.83, 38.02, false, 24, 46, 2, "Jr 46:2", 'terrestre', "Vitória babilônica sobre o Egito em Carquemis."),
      stop("Rio Eufrates", "Euphrates", 35.95, 39.0, false, 24, 51, 63, "Jr 51:63", 'terrestre', "Travessia do Eufrates rumo ao exílio."),
      stop("Babilônia", "Babylon", 32.54, 44.42, false, 27, 1, 1, "Dn 1:1", 'terrestre', "Daniel e os amigos na corte de Nabucodonosor."),
      stop("Tel-Abibe (Canal Quebar)", "Tel Abib", 32.15, 44.65, true, 26, 3, 15, "Ez 3:15", 'terrestre', "Ezequiel entre os exilados junto ao Quebar."),
    ]
  },
  {
    id: "retorno-zorobabel", eraId: "exilio", title: "1.º Retorno do Exílio — Zorobabel e Jesua",
    color: '#0097a7', kind: 'terrestre', refs: "Ed 1–2",
    people: "Zorobabel, Jesua", evidence: "Inferência",
    summary: "Decreto de Ciro e volta para reconstruir o templo (538 a.C.).",
    stops: [
      stop("Babilônia", "Babylon", 32.54, 44.42, false, 15, 1, 1, "Ed 1:1", 'terrestre', "Decreto de Ciro liberta os exilados."),
      stop("Rio Eufrates", "Euphrates", 35.95, 39.0, false, 15, 2, 1, "Ed 2:1", 'terrestre', "Caravana cruza o Eufrates."),
      stop("Carquemis", "Carchemish", 36.83, 38.02, false, 15, 2, 1, "Ed 2:1", 'terrestre', "Rota do norte, por Carquemis/Alepo."),
      stop("Hamate", "Hamath", 35.13, 36.75, false, 15, 2, 1, "Ed 2:1", 'terrestre', "Descida pela Síria, por Hamate."),
      stop("Damasco", "Damascus", 33.51, 36.29, false, 15, 2, 1, "Ed 2:1", 'terrestre', "Passagem por Damasco."),
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 15, 3, 8, "Ed 3:8", 'terrestre', "Fundamentos do templo lançados."),
    ]
  },
  {
    id: "retorno-esdras", eraId: "exilio", title: "2.º Retorno do Exílio — Esdras",
    color: '#0097a7', kind: 'terrestre', refs: "Ed 7–8",
    people: "Esdras", evidence: "Inferência",
    summary: "Caravana de Esdras com jejum junto ao rio Aava (458 a.C.).",
    stops: [
      stop("Babilônia", "Babylon", 32.54, 44.42, false, 15, 7, 6, "Ed 7:6", 'terrestre', "Esdras parte da Babilônia com a lei de Deus."),
      stop("Rio Aava", "Ahava River", 33.4, 43.8, true, 15, 8, 21, "Ed 8:21", 'terrestre', "Jejum e humilhação junto ao rio Aava."),
      stop("Rio Eufrates", "Euphrates", 35.95, 39.0, false, 15, 8, 31, "Ed 8:31", 'terrestre', "Partida do Aava sob a mão de Deus."),
      stop("Damasco", "Damascus", 33.51, 36.29, false, 15, 8, 31, "Ed 8:31", 'terrestre', "Rota pela Síria."),
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 15, 7, 9, "Ed 7:9", 'terrestre', "Chegada a Jerusalém no quinto mês."),
    ]
  },
  {
    id: "retorno-neemias", eraId: "exilio", title: "3.º Retorno do Exílio — Neemias",
    color: '#0097a7', kind: 'terrestre', refs: "Ne 2",
    people: "Neemias", evidence: "Fato",
    summary: "Do palácio de Susã à reconstrução dos muros (445 a.C.).",
    stops: [
      stop("Susã", "Susa", 32.19, 48.26, false, 16, 1, 1, "Ne 1:1", 'terrestre', "Neemias, copeiro em Susã, ouve dos muros caídos."),
      stop("Babilônia", "Babylon", 32.54, 44.42, false, 16, 2, 7, "Ne 2:7", 'terrestre', "Cartas do rei para os governadores além do rio."),
      stop("Rio Eufrates", "Euphrates", 35.95, 39.0, false, 16, 2, 9, "Ne 2:9", 'terrestre', "Travessia com escolta de oficiais e cavaleiros."),
      stop("Damasco", "Damascus", 33.51, 36.29, false, 16, 2, 9, "Ne 2:9", 'terrestre', "Província de Além-do-Rio."),
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 16, 2, 11, "Ne 2:11", 'terrestre', "Inspeção noturna dos muros."),
    ]
  },
  {
    id: "nascimento-fuga", eraId: "jesus", title: "Nascimento, Fuga ao Egito e Retorno à Galileia",
    color: '#1e9e3a', kind: 'terrestre', refs: "Mt 2; Lc 1–2",
    people: "Jesus, Maria, José", evidence: "Inferência",
    summary: "Belém, templo, fuga de Herodes e Nazaré.",
    stops: [
      stop("Nazaré", "Nazareth", 32.7, 35.3, false, 42, 2, 4, "Lc 2:4", 'terrestre', "José e Maria partem de Nazaré para o recenseamento."),
      stop("Belém (Efrata)", "Bethlehem", 31.7, 35.21, false, 42, 2, 7, "Lc 2:7", 'terrestre', "Nascimento de Jesus; manjedoura e pastores."),
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 42, 2, 22, "Lc 2:22", 'terrestre', "Apresentação no templo; Simeão e Ana."),
      stop("Egito", "Egypt", 29.85, 31.25, false, 40, 2, 14, "Mt 2:14", 'terrestre', "Fuga noturna para o Egito diante de Herodes."),
      stop("Nazaré", "Nazareth", 32.7, 35.3, false, 40, 2, 23, "Mt 2:23", 'terrestre', "Retorno e moradia em Nazaré."),
    ]
  },
  {
    id: "batismo-inicio", eraId: "jesus", title: "Batismo, Tentação e Início do Ministério",
    color: '#1e9e3a', kind: 'terrestre', refs: "Mt 3–4; Jo 1–4",
    people: "Jesus", evidence: "Fato",
    summary: "Do Jordão a Cafarnaum, passando por Samaria.",
    stops: [
      stop("Nazaré", "Nazareth", 32.7, 35.3, false, 41, 1, 9, "Mc 1:9", 'terrestre', "Jesus vem de Nazaré ao Jordão."),
      stop("Betânia além do Jordão", "Bethany beyond Jordan", 31.84, 35.55, true, 43, 1, 28, "Jo 1:28", 'terrestre', "Batismo por João além do Jordão."),
      stop("Deserto da Judeia", "Judean Desert", 31.75, 35.35, false, 40, 4, 1, "Mt 4:1", 'terrestre', "Quarenta dias de tentação no deserto."),
      stop("Caná", "Cana", 32.75, 35.34, true, 43, 2, 1, "Jo 2:1", 'terrestre', "Água transformada em vinho nas bodas de Caná."),
      stop("Cafarnaum", "Capernaum", 32.88, 35.58, false, 43, 2, 12, "Jo 2:12", 'terrestre', "Descida a Cafarnaum com a família e os discípulos."),
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 43, 2, 13, "Jo 2:13", 'terrestre', "Páscoa e purificação do templo."),
      stop("Sicar (Samaria)", "Sychar", 32.21, 35.28, false, 43, 4, 5, "Jo 4:5", 'terrestre', "Samaritana junto ao poço de Jacó."),
      stop("Nazaré", "Nazareth", 32.7, 35.3, false, 42, 4, 16, "Lc 4:16", 'terrestre', "Rejeição na sinagoga de Nazaré."),
      stop("Cafarnaum", "Capernaum", 32.88, 35.58, false, 40, 4, 13, "Mt 4:13", 'terrestre', "Base do ministério em Cafarnaum."),
    ]
  },
  {
    id: "ministerio-galileia", eraId: "jesus", title: "Ministério na Galileia e ao Redor do Mar da Galileia",
    color: '#1e9e3a', kind: 'mista', refs: "Mt 4–14; Mc 1–6; Lc 4–9",
    people: "Jesus, discípulos", evidence: "Fato",
    summary: "Ensino, curas e parábolas junto ao lago.",
    stops: [
      stop("Cafarnaum", "Capernaum", 32.88, 35.58, false, 41, 1, 21, "Mc 1:21", 'terrestre', "Ensino e cura na sinagoga de Cafarnaum."),
      stop("Corazim", "Chorazin", 32.91, 35.56, false, 40, 11, 21, "Mt 11:21", 'terrestre', "Ai de Corazim, que viu os milagres."),
      stop("Betsaida", "Bethsaida", 32.91, 35.63, true, 41, 8, 22, "Mc 8:22", 'terrestre', "Cego curado em Betsaida."),
      stop("Naim", "Nain", 32.63, 35.35, false, 42, 7, 11, "Lc 7:11", 'terrestre', "Filho da viúva de Naim ressuscitado."),
      stop("Magdala", "Magdala", 32.83, 35.52, false, 40, 15, 39, "Mt 15:39", 'terrestre', "Chegada à região de Magdala."),
      stop("Gadara/Gerasa", "Gadara", 32.66, 35.68, false, 41, 5, 1, "Mc 5:1", 'maritima', "Endemoninhado geraseno liberto."),
      stop("Genesaré", "Gennesaret", 32.85, 35.53, false, 41, 6, 53, "Mc 6:53", 'maritima', "Travessia e curas em Genesaré."),
      stop("Monte das Bem-Aventuranças", "Mount of Beatitudes", 32.88, 35.55, true, 40, 5, 1, "Mt 5:1", 'terrestre', "Sermão do Monte."),
    ]
  },
  {
    id: "retiro-norte", eraId: "jesus", title: "Retiro ao Norte (Tiro, Sidom, Decápolis e Cesareia de Filipe)",
    color: '#1e9e3a', kind: 'terrestre', refs: "Mt 15–17; Mc 7–9",
    people: "Jesus, Pedro", evidence: "Fato",
    summary: "Confissão de Pedro e transfiguração.",
    stops: [
      stop("Cafarnaum", "Capernaum", 32.88, 35.58, false, 41, 7, 24, "Mc 7:24", 'terrestre', "Partida para a região de Tiro."),
      stop("Tiro", "Tyre", 33.27, 35.2, false, 41, 7, 24, "Mc 7:24", 'terrestre', "Filha da siro-fenícia curada."),
      stop("Sidom", "Sidon", 33.56, 35.37, false, 41, 7, 31, "Mc 7:31", 'terrestre', "Passagem por Sidom."),
      stop("Gadara/Gerasa", "Gadara", 32.66, 35.68, false, 41, 7, 31, "Mc 7:31", 'terrestre', "Surdo curado na Decápolis."),
      stop("Dalmanuta", "Dalmanutha", 32.83, 35.53, true, 41, 8, 10, "Mc 8:10", 'maritima', "Barco para Dalmanuta; fariseus pedem sinal."),
      stop("Betsaida", "Bethsaida", 32.91, 35.63, true, 41, 8, 22, "Mc 8:22", 'terrestre', "Cego de Betsaida vê claramente."),
      stop("Cesareia de Filipe", "Caesarea Philippi", 33.25, 35.69, false, 40, 16, 16, "Mt 16:16", 'terrestre', "Pedro confessa: Tu és o Cristo."),
      stop("Monte da Transfiguração", "Mount of Transfiguration", 32.69, 35.39, true, 40, 17, 2, "Mt 17:2", 'terrestre', "Transfiguração diante de Pedro, Tiago e João."),
      stop("Cafarnaum", "Capernaum", 32.88, 35.58, false, 41, 9, 33, "Mc 9:33", 'terrestre', "Retorno a Cafarnaum; quem é o maior?"),
    ]
  },
  {
    id: "ultima-subida", eraId: "jesus", title: "Última Subida a Jerusalém (Pereia e Judeia)",
    color: '#1e9e3a', kind: 'terrestre', refs: "Lc 9:51–19:44; Jo 11–12",
    people: "Jesus", evidence: "Fato",
    summary: "Rosto firme rumo a Jerusalém.",
    stops: [
      stop("Cafarnaum", "Capernaum", 32.88, 35.58, false, 42, 9, 51, "Lc 9:51", 'terrestre', "Jesus firma o rosto para ir a Jerusalém."),
      stop("Samaria", "Samaria", 32.28, 35.2, false, 42, 9, 52, "Lc 9:52", 'terrestre', "Aldeia samaritana recusa hospedagem."),
      stop("Pereia", "Perea", 31.95, 35.65, false, 40, 19, 1, "Mt 19:1", 'terrestre', "Ensino além do Jordão, na Pereia."),
      stop("Betânia", "Bethany", 31.77, 35.26, false, 43, 11, 1, "Jo 11:1", 'terrestre', "Lázaro ressuscitado em Betânia."),
      stop("Efraim", "Ephraim", 31.94, 35.33, true, 43, 11, 54, "Jo 11:54", 'terrestre', "Retiro para Efraim com os discípulos."),
      stop("Jericó", "Jericho", 31.87, 35.44, false, 42, 19, 1, "Lc 19:1", 'terrestre', "Zaqueu desce da figueira em Jericó."),
      stop("Betfagé", "Bethphage", 31.78, 35.26, false, 40, 21, 1, "Mt 21:1", 'terrestre', "Jumentinho preparado em Betfagé."),
      stop("Monte das Oliveiras", "Mount of Olives", 31.78, 35.25, false, 42, 19, 37, "Lc 19:37", 'terrestre', "Descida do monte das Oliveiras com louvores."),
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 42, 19, 41, "Lc 19:41", 'terrestre', "Jesus chora sobre Jerusalém."),
    ]
  },
  {
    id: "semana-paixao", eraId: "jesus", title: "Semana da Paixão e Aparições do Ressuscitado",
    color: '#1e9e3a', kind: 'terrestre', refs: "Mt 26–28; Lc 24; Jo 18–21",
    people: "Jesus, discípulos", evidence: "Fato",
    summary: "Ceia, cruz, túmulo vazio e ascensão.",
    stops: [
      stop("Betânia", "Bethany", 31.77, 35.26, false, 40, 26, 6, "Mt 26:6", 'terrestre', "Unção em Betânia, na casa de Simão."),
      stop("Templo (Jerusalém)", "Temple", 31.78, 35.24, false, 41, 11, 15, "Mc 11:15", 'terrestre', "Purificação do templo."),
      stop("Cenáculo", "Upper Room", 31.77, 35.23, true, 42, 22, 12, "Lc 22:12", 'terrestre', "Última Ceia na sala mobiliada."),
      stop("Getsêmani", "Gethsemane", 31.78, 35.24, false, 40, 26, 36, "Mt 26:36", 'terrestre', "Agonia e prisão no Getsêmani."),
      stop("Casa de Caifás", "House of Caiaphas", 31.77, 35.23, true, 40, 26, 57, "Mt 26:57", 'terrestre', "Julgamento diante de Caifás."),
      stop("Pretório", "Praetorium", 31.78, 35.23, true, 43, 18, 28, "Jo 18:28", 'terrestre', "Diante de Pilatos no pretório."),
      stop("Gólgota", "Golgotha", 31.78, 35.23, true, 43, 19, 17, "Jo 19:17", 'terrestre', "Crucificação no Gólgota."),
      stop("Túmulo", "Tomb", 31.78, 35.23, true, 43, 20, 1, "Jo 20:1", 'terrestre', "Túmulo vazio; Maria Madalena vê o Senhor."),
      stop("Estrada de Emaús", "Emmaus", 31.84, 35.01, true, 42, 24, 15, "Lc 24:15", 'terrestre', "Estrada de Emaús: corações ardendo."),
      stop("Mar da Galileia", "Sea of Galilee", 32.83, 35.58, false, 43, 21, 1, "Jo 21:1", 'terrestre', "Aparição junto ao mar de Tiberíades."),
      stop("Monte das Oliveiras", "Mount of Olives", 31.78, 35.25, false, 44, 1, 12, "At 1:12", 'terrestre', "Ascensão do monte das Oliveiras."),
    ]
  },
  {
    id: "filipe-pedro", eraId: "igreja-paulo", title: "Missão de Filipe e Pedro na Judeia, Samaria e Costa",
    color: '#ee6c00', kind: 'terrestre', refs: "At 8–10",
    people: "Filipe, Pedro", evidence: "Fato",
    summary: "Evangelho rompe fronteiras até os gentios.",
    stops: [
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 44, 8, 1, "At 8:1", 'terrestre', "Perseguição dispersa a igreja de Jerusalém."),
      stop("Samaria", "Samaria", 32.28, 35.2, false, 44, 8, 5, "At 8:5", 'terrestre', "Filipe prega Cristo em Samaria."),
      stop("Estrada de Gaza", "Gaza Road", 31.65, 34.75, false, 44, 8, 26, "At 8:26", 'terrestre', "Eunuco etíope batizado na estrada de Gaza."),
      stop("Azoto", "Azotus", 31.8, 34.64, false, 44, 8, 40, "At 8:40", 'terrestre', "Filipe evangeliza de Azoto em diante."),
      stop("Lida", "Lydda", 31.95, 34.9, false, 44, 9, 32, "At 9:32", 'terrestre', "Eneias curado em Lida."),
      stop("Jope", "Joppa", 32.05, 34.75, false, 44, 9, 36, "At 9:36", 'terrestre', "Dorcas ressuscitada em Jope."),
      stop("Cesareia Marítima", "Caesarea Maritima", 32.5, 34.89, false, 44, 10, 24, "At 10:24", 'terrestre', "Espírito Santo sobre a casa de Cornélio."),
    ]
  },
  {
    id: "conversao-paulo", eraId: "igreja-paulo", title: "Conversão de Paulo e Primeiros Anos",
    color: '#ee6c00', kind: 'terrestre', refs: "At 9, 11; Gl 1",
    people: "Paulo, Barnabé", evidence: "Fato",
    summary: "Do caminho de Damasco a Antioquia.",
    stops: [
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 44, 9, 1, "At 9:1", 'terrestre', "Saulo pede cartas contra os discípulos."),
      stop("Damasco", "Damascus", 33.51, 36.29, false, 44, 9, 3, "At 9:3", 'terrestre', "Luz no caminho; cegueira e batismo."),
      stop("Arábia", "Arabia", 30.5, 36.5, true, 48, 1, 17, "Gl 1:17", 'terrestre', "Retiro na Arábia."),
      stop("Damasco", "Damascus", 33.51, 36.29, false, 48, 1, 17, "Gl 1:17", 'terrestre', "Retorno a Damasco; fuga pelo muro."),
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 44, 9, 26, "At 9:26", 'terrestre', "Barnabé apresenta Saulo aos apóstolos."),
      stop("Cesareia Marítima", "Caesarea Maritima", 32.5, 34.89, false, 44, 9, 30, "At 9:30", 'terrestre', "Irmãos o conduzem a Cesareia."),
      stop("Tarso", "Tarsus", 36.92, 34.9, false, 44, 9, 30, "At 9:30", 'terrestre', "Anos em Tarso, sua cidade."),
      stop("Antioquia da Síria", "Antioch (Syria)", 36.2, 36.16, false, 44, 11, 26, "At 11:26", 'terrestre', "Um ano ensinando em Antioquia: nasce o nome cristãos."),
    ]
  },
  {
    id: "paulo-1", eraId: "igreja-paulo", title: "1.ª Viagem Missionária de Paulo",
    color: '#ee6c00', kind: 'mista', refs: "At 13–14",
    people: "Paulo, Barnabé", evidence: "Fato",
    summary: "Chipre e Galácia do sul; igrejas plantadas.",
    stops: [
      stop("Antioquia da Síria", "Antioch (Syria)", 36.2, 36.16, false, 44, 13, 2, "At 13:2", 'terrestre', "Envio pelo Espírito Santo e pela igreja."),
      stop("Selêucia", "Seleucia", 36.12, 35.92, false, 44, 13, 4, "At 13:4", 'terrestre', "Descida ao porto de Selêucia."),
      stop("Salamina", "Salamis", 35.18, 33.9, false, 44, 13, 5, "At 13:5", 'maritima', "Pregação nas sinagogas de Salamina."),
      stop("Pafos", "Paphos", 34.77, 32.42, false, 44, 13, 6, "At 13:6", 'terrestre', "Elimas cego; procônsul crê em Pafos."),
      stop("Perge", "Perga", 36.96, 30.85, false, 44, 13, 13, "At 13:13", 'maritima', "João Marcos volta; chegada a Perge."),
      stop("Antioquia da Pisídia", "Antioch (Pisidia)", 38.31, 31.19, false, 44, 13, 14, "At 13:14", 'terrestre', "Sermão na sinagoga; volta-se aos gentios."),
      stop("Icônio", "Iconium", 37.87, 32.48, false, 44, 13, 51, "At 13:51", 'terrestre', "Multidão dividida em Icônio."),
      stop("Listra", "Lystra", 37.58, 32.35, true, 44, 14, 8, "At 14:8", 'terrestre', "Coxo curado; Paulo apedrejado em Listra."),
      stop("Derbe", "Derbe", 37.35, 33.35, true, 44, 14, 20, "At 14:20", 'terrestre', "Muitos discípulos em Derbe."),
      stop("Listra", "Lystra", 37.58, 32.35, true, 44, 14, 21, "At 14:21", 'terrestre', "Retorno fortalecendo as igrejas."),
      stop("Icônio", "Iconium", 37.87, 32.48, false, 44, 14, 21, "At 14:21", 'terrestre', "Presbíteros constituídos."),
      stop("Antioquia da Pisídia", "Antioch (Pisidia)", 38.31, 31.19, false, 44, 14, 21, "At 14:21", 'terrestre', "Perseverança nas tribulações."),
      stop("Perge", "Perga", 36.96, 30.85, false, 44, 14, 25, "At 14:25", 'terrestre', "Palavra anunciada em Perge."),
      stop("Atália", "Attalia", 36.88, 30.7, false, 44, 14, 25, "At 14:25", 'terrestre', "Descida a Atália, porto de retorno."),
      stop("Antioquia da Síria", "Antioch (Syria)", 36.2, 36.16, false, 44, 14, 26, "At 14:26", 'maritima', "Relato à igreja que os enviou."),
    ]
  },
  {
    id: "paulo-2", eraId: "igreja-paulo", title: "2.ª Viagem Missionária de Paulo",
    color: '#ee6c00', kind: 'mista', refs: "At 15:36–18:22",
    people: "Paulo, Silas, Timóteo", evidence: "Fato",
    summary: "Chamado macedônico e chegada à Europa.",
    stops: [
      stop("Antioquia da Síria", "Antioch (Syria)", 36.2, 36.16, false, 44, 15, 40, "At 15:40", 'terrestre', "Paulo e Silas partem recomendados pelos irmãos."),
      stop("Tarso", "Tarsus", 36.92, 34.9, false, 44, 15, 41, "At 15:41", 'terrestre', "Síria e Cilícia confirmadas."),
      stop("Derbe", "Derbe", 37.35, 33.35, true, 44, 16, 1, "At 16:1", 'terrestre', "Chegada a Derbe."),
      stop("Listra", "Lystra", 37.58, 32.35, true, 44, 16, 1, "At 16:1", 'terrestre', "Timóteo junta-se à equipe em Listra."),
      stop("Icônio", "Iconium", 37.87, 32.48, false, 44, 16, 2, "At 16:2", 'terrestre', "Bom testemunho dos irmãos de Icônio."),
      stop("Trôade", "Troas", 39.75, 26.16, false, 44, 16, 8, "At 16:8", 'terrestre', "Visão do varão macedônio em Trôade."),
      stop("Samotrácia", "Samothrace", 40.47, 25.52, false, 44, 16, 11, "At 16:11", 'maritima', "Navegação direta a Samotrácia."),
      stop("Neápolis", "Neapolis", 40.94, 24.41, false, 44, 16, 11, "At 16:11", 'maritima', "Desembarque em Neápolis."),
      stop("Filipos", "Philippi", 41.01, 24.29, false, 44, 16, 12, "At 16:12", 'terrestre', "Lídia, prisão e carcereiro: primeira igreja da Europa."),
      stop("Anfípolis", "Amphipolis", 40.82, 23.85, false, 44, 17, 1, "At 17:1", 'terrestre', "Passagem por Anfípolis pela Via Egnatia."),
      stop("Apolônia", "Apollonia", 40.63, 23.43, false, 44, 17, 1, "At 17:1", 'terrestre', "Passagem por Apolônia."),
      stop("Tessalônica", "Thessalonica", 40.64, 22.94, false, 44, 17, 1, "At 17:1", 'terrestre', "Três sábados de debate em Tessalônica."),
      stop("Bereia", "Berea", 40.52, 22.2, false, 44, 17, 10, "At 17:10", 'terrestre', "Bereanos examinam as Escrituras diariamente."),
      stop("Atenas", "Athens", 37.98, 23.73, false, 44, 17, 16, "At 17:16", 'terrestre', "Areópago: ao Deus desconhecido."),
      stop("Corinto", "Corinth", 37.91, 22.88, false, 44, 18, 1, "At 18:1", 'terrestre', "Ano e meio em Corinto com Áquila e Priscila."),
      stop("Cencreia", "Cenchreae", 37.88, 22.99, false, 44, 18, 18, "At 18:18", 'terrestre', "Voto e corte de cabelo em Cencreia."),
      stop("Éfeso", "Ephesus", 37.94, 27.34, false, 44, 18, 19, "At 18:19", 'maritima', "Breve parada em Éfeso."),
      stop("Cesareia Marítima", "Caesarea Maritima", 32.5, 34.89, false, 44, 18, 22, "At 18:22", 'maritima', "Desembarque em Cesareia; saudação à igreja."),
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 44, 18, 22, "At 18:22", 'terrestre', "Subida a Jerusalém."),
      stop("Antioquia da Síria", "Antioch (Syria)", 36.2, 36.16, false, 44, 18, 22, "At 18:22", 'terrestre', "Retorno a Antioquia."),
    ]
  },
  {
    id: "paulo-3", eraId: "igreja-paulo", title: "3.ª Viagem Missionária de Paulo",
    color: '#ee6c00', kind: 'mista', refs: "At 18:23–21:17",
    people: "Paulo", evidence: "Fato",
    summary: "Éfeso, Macedônia, Grécia e despedida em Mileto.",
    stops: [
      stop("Antioquia da Síria", "Antioch (Syria)", 36.2, 36.16, false, 44, 18, 23, "At 18:23", 'terrestre', "Nova partida confirmando os discípulos."),
      stop("Galácia/Frígia", "Galatia/Phrygia", 38.8, 31.5, false, 44, 18, 23, "At 18:23", 'terrestre', "Região da Galácia e Frígia percorrida."),
      stop("Éfeso", "Ephesus", 37.94, 27.34, false, 44, 19, 1, "At 19:1", 'terrestre', "Dois anos na escola de Tirano; tumulto dos ourives."),
      stop("Trôade", "Troas", 39.75, 26.16, false, 44, 20, 6, "At 20:6", 'maritima', "Sete dias em Trôade; Êutico ressuscitado."),
      stop("Filipos", "Philippi", 41.01, 24.29, false, 44, 20, 6, "At 20:6", 'maritima', "Páscoa em Filipos."),
      stop("Tessalônica", "Thessalonica", 40.64, 22.94, false, 44, 20, 4, "At 20:4", 'terrestre', "Companheiros da Macedônia na comitiva."),
      stop("Corinto", "Corinth", 37.91, 22.88, false, 44, 20, 2, "At 20:2", 'terrestre', "Três meses na Grécia; carta aos Romanos."),
      stop("Filipos", "Philippi", 41.01, 24.29, false, 44, 20, 6, "At 20:6", 'terrestre', "Retorno por Filipos após a conspiração."),
      stop("Trôade", "Troas", 39.75, 26.16, false, 44, 20, 6, "At 20:6", 'maritima', "Reencontro com a equipe em Trôade."),
      stop("Assôs", "Assos", 39.49, 26.34, false, 44, 20, 13, "At 20:13", 'terrestre', "Paulo vai a pé até Assôs."),
      stop("Mitilene", "Mitylene", 39.1, 26.55, false, 44, 20, 14, "At 20:14", 'maritima', "Navegação a Mitilene."),
      stop("Quios", "Chios", 38.37, 26.13, false, 44, 20, 15, "At 20:15", 'maritima', "Passagem em frente a Quios."),
      stop("Samos", "Samos", 37.75, 26.98, false, 44, 20, 15, "At 20:15", 'maritima', "Escala em Samos."),
      stop("Mileto", "Miletus", 37.53, 27.28, false, 44, 20, 17, "At 20:17", 'maritima', "Despedida dos presbíteros de Éfeso."),
      stop("Cós", "Cos", 36.89, 27.29, false, 44, 21, 1, "At 21:1", 'maritima', "Curso direto a Cós."),
      stop("Rodes", "Rhodes", 36.44, 28.22, false, 44, 21, 1, "At 21:1", 'maritima', "Escala em Rodes."),
      stop("Pátara", "Patara", 36.26, 29.31, false, 44, 21, 1, "At 21:1", 'maritima', "Troca de navio em Pátara."),
      stop("Tiro", "Tyre", 33.27, 35.2, false, 44, 21, 3, "At 21:3", 'maritima', "Sete dias com os discípulos de Tiro."),
      stop("Ptolemaida", "Ptolemais", 32.93, 35.08, false, 44, 21, 7, "At 21:7", 'maritima', "Um dia com os irmãos de Ptolemaida."),
      stop("Cesareia Marítima", "Caesarea Maritima", 32.5, 34.89, false, 44, 21, 8, "At 21:8", 'terrestre', "Casa de Filipe; profecia de Ágabo."),
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 44, 21, 17, "At 21:17", 'terrestre', "Recepção alegre em Jerusalém."),
    ]
  },
  {
    id: "paulo-roma", eraId: "igreja-paulo", title: "Viagem de Paulo Prisioneiro a Roma",
    color: '#ee6c00', kind: 'mista', refs: "At 23–28",
    people: "Paulo", evidence: "Fato",
    summary: "Naufrágio em Malta e chegada a Roma.",
    stops: [
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 44, 23, 11, "At 23:11", 'terrestre', "Senhor promete: testemunharás também em Roma."),
      stop("Antipátride", "Antipatris", 32.1, 34.93, false, 44, 23, 31, "At 23:31", 'terrestre', "Escolta noturna até Antipátride."),
      stop("Cesareia Marítima", "Caesarea Maritima", 32.5, 34.89, false, 44, 23, 33, "At 23:33", 'terrestre', "Dois anos preso em Cesareia."),
      stop("Sidom", "Sidon", 33.56, 35.37, false, 44, 27, 3, "At 27:3", 'maritima', "Licença de visitar os amigos em Sidom."),
      stop("Mirra", "Myra", 36.26, 29.98, false, 44, 27, 5, "At 27:5", 'maritima', "Troca para navio alexandrino em Mirra."),
      stop("Cnido", "Cnidus", 36.69, 27.38, false, 44, 27, 7, "At 27:7", 'maritima', "Ventos contrários junto a Cnido."),
      stop("Bons Portos (Creta)", "Fair Havens", 34.93, 24.75, false, 44, 27, 8, "At 27:8", 'maritima', "Inverno recusado em Bons Portos, Creta."),
      stop("Clauda", "Clauda", 34.85, 24.58, false, 44, 27, 16, "At 27:16", 'maritima', "Bote recolhido sob Clauda na tempestade."),
      stop("Malta", "Malta", 35.9, 14.45, false, 44, 28, 1, "At 28:1", 'maritima', "Naufrágio; víbora e curas em Malta."),
      stop("Siracusa", "Syracuse", 37.08, 15.29, false, 44, 28, 12, "At 28:12", 'maritima', "Três dias em Siracusa."),
      stop("Régio", "Rhegium", 38.11, 15.65, false, 44, 28, 13, "At 28:13", 'maritima', "Vento sul leva a Régio."),
      stop("Putéoli", "Puteoli", 40.82, 14.12, false, 44, 28, 13, "At 28:13", 'maritima', "Sete dias com os irmãos de Putéoli."),
      stop("Fórum de Ápio", "Forum of Appius", 41.47, 13.02, false, 44, 28, 15, "At 28:15", 'terrestre', "Irmãos de Roma ao encontro no Fórum de Ápio."),
      stop("Três Vendas", "Three Taverns", 41.62, 12.85, true, 44, 28, 15, "At 28:15", 'terrestre', "Encontro nas Três Vendas; Paulo cobra ânimo."),
      stop("Roma", "Rome", 41.9, 12.5, false, 44, 28, 16, "At 28:16", 'terrestre', "Casa alugada em Roma pregando sem impedimento."),
    ]
  },
  {
    id: "sete-igrejas", eraId: "igreja-paulo", title: "Patmos e Rota das Sete Igrejas da Ásia",
    color: '#ee6c00', kind: 'terrestre', refs: "Ap 1–3",
    people: "João", evidence: "Fato",
    summary: "Cartas às sete igrejas em circuito pela Ásia.",
    stops: [
      stop("Patmos", "Patmos", 37.31, 26.55, false, 66, 1, 9, "Ap 1:9", 'terrestre', "João exilado em Patmos recebe a revelação."),
      stop("Éfeso", "Ephesus", 37.94, 27.34, false, 66, 2, 1, "Ap 2:1", 'maritima', "Éfeso: abandonaste o primeiro amor."),
      stop("Esmirna", "Smyrna", 38.42, 27.14, false, 66, 2, 8, "Ap 2:8", 'terrestre', "Esmirna: sê fiel até a morte."),
      stop("Pérgamo", "Pergamum", 39.13, 27.18, false, 66, 2, 12, "Ap 2:12", 'terrestre', "Pérgamo: onde está o trono de Satanás."),
      stop("Tiatira", "Thyatira", 38.92, 27.84, false, 66, 2, 18, "Ap 2:18", 'terrestre', "Tiatira: toleras Jezabel."),
      stop("Sardes", "Sardis", 38.49, 28.04, false, 66, 3, 1, "Ap 3:1", 'terrestre', "Sardes: tens nome de vivo, mas estás morto."),
      stop("Filadélfia", "Philadelphia", 38.35, 28.52, false, 66, 3, 7, "Ap 3:7", 'terrestre', "Filadélfia: porta aberta que ninguém fecha."),
      stop("Laodiceia", "Laodicea", 37.84, 29.11, false, 66, 3, 14, "Ap 3:14", 'terrestre', "Laodiceia: nem frio nem quente."),
    ]
  },
  {
    id: "via-maris", eraId: "estradas", title: "Via Maris (\"Caminho do Mar\")",
    color: '#3a4452', kind: 'terrestre', refs: "Is 9:1",
    people: "—", evidence: "Inferência",
    summary: "Estrada costeira do Egito à Mesopotâmia.",
    stops: [
      stop("Delta do Egito", "Nile Delta", 30.9, 31.1, false, 23, 9, 1, "Is 9:1", 'terrestre', "Delta do Nilo: porta do Egito."),
      stop("Gaza", "Gaza", 31.5, 34.47, false, 23, 9, 1, "Is 9:1", 'terrestre', "Gaza, entroncamento costeiro."),
      stop("Asquelom", "Ashkelon", 31.67, 34.57, false, 23, 9, 1, "Is 9:1", 'terrestre', "Portos filisteus da planície."),
      stop("Asdode", "Ashdod", 31.8, 34.64, false, 23, 9, 1, "Is 9:1", 'terrestre', "Asdode na estrada do mar."),
      stop("Ebenézer/Afeque", "Aphek", 32.1, 34.93, false, 23, 9, 1, "Is 9:1", 'terrestre', "Afeque guarda a passagem para o interior."),
      stop("Megido", "Megiddo", 32.59, 35.18, false, 23, 9, 1, "Is 9:1", 'terrestre', "Megido controla o passo do Carmelo."),
      stop("Hazor", "Hazor", 33.02, 35.57, false, 23, 9, 1, "Is 9:1", 'terrestre', "Hazor, grande cidade do norte."),
      stop("Damasco", "Damascus", 33.51, 36.29, false, 23, 9, 1, "Is 9:1", 'terrestre', "Damasco, nó de caravanas."),
      stop("Mesopotâmia", "Mesopotamia", 33.0, 44.0, false, 23, 9, 1, "Is 9:1", 'terrestre', "Rumo ao Eufrates e à Mesopotâmia."),
    ]
  },
  {
    id: "estrada-real", eraId: "estradas", title: "Estrada Real (\"Caminho do Rei\")",
    color: '#3a4452', kind: 'terrestre', refs: "Nm 20:17; 21:22",
    people: "—", evidence: "Inferência",
    summary: "Platô transjordânico de Edom a Damasco.",
    stops: [
      stop("Eziom-Geber (Ácaba)", "Ezion Geber", 29.55, 34.98, false, 4, 20, 17, "Nm 20:17", 'terrestre', "Extremo sul, junto ao golfo de Ácaba."),
      stop("Edom (Petra)", "Petra", 30.33, 35.44, false, 4, 20, 17, "Nm 20:17", 'terrestre', "Edom recusa passagem pela estrada do rei."),
      stop("Campos de Moabe", "Moab", 31.75, 35.75, false, 5, 2, 8, "Dt 2:8", 'terrestre', "Contorno de Moabe pelo deserto."),
      stop("Hesbom", "Heshbon", 31.8, 35.81, false, 4, 21, 22, "Nm 21:22", 'terrestre', "Seom recusa a estrada; Hesbom é tomada."),
      stop("Rabá-Amom", "Rabbah", 31.95, 35.93, false, 5, 3, 11, "Dt 3:11", 'terrestre', "Rabá dos amonitas no platô."),
      stop("Ramote-Gileade", "Ramoth Gilead", 32.35, 35.73, true, 5, 4, 43, "Dt 4:43", 'terrestre', "Cidade de refúgio em Gileade."),
      stop("Ashtarote", "Ashtaroth", 32.85, 36.02, true, 5, 1, 4, "Dt 1:4", 'terrestre', "Basã de Ogue, rei de Ashtarote."),
      stop("Damasco", "Damascus", 33.51, 36.29, false, 23, 17, 1, "Is 17:1", 'terrestre', "Destino norte: Damasco."),
    ]
  },
  {
    id: "estrada-patriarcas-incenso", eraId: "estradas", title: "Estrada dos Patriarcas (Cume Central) e Rota do Incenso",
    color: '#3a4452', kind: 'terrestre', refs: "Gn 12–35; 1Rs 10",
    people: "—", evidence: "Inferência",
    summary: "Espinha dorsal de Berseba a Jezreel e o incenso do sul.",
    stops: [
      stop("Berseba (Neguebe)", "Beersheba", 31.24, 34.79, false, 1, 21, 33, "Gn 21:33", 'terrestre', "Abraão planta tamargueira em Berseba."),
      stop("Hebrom (Manre)", "Hebron", 31.53, 35.1, false, 1, 23, 2, "Gn 23:2", 'terrestre', "Macpela comprada em Hebrom."),
      stop("Belém (Efrata)", "Bethlehem", 31.7, 35.21, false, 35, 5, 2, "Mq 5:2", 'terrestre', "Belém Efrata no caminho do cume."),
      stop("Jerusalém", "Jerusalem", 31.78, 35.22, false, 1, 14, 18, "Gn 14:18", 'terrestre', "Salém/Jerusalém no centro da estrada."),
      stop("Betel", "Bethel", 31.93, 35.22, false, 1, 28, 19, "Gn 28:19", 'terrestre', "Betel, casa de Deus."),
      stop("Siló", "Shiloh", 32.06, 35.29, false, 9, 1, 3, "1Sm 1:3", 'terrestre', "Santuário de Siló."),
      stop("Siquém", "Shechem", 32.21, 35.26, false, 1, 12, 6, "Gn 12:6", 'terrestre', "Siquém entre Ebal e Gerizim."),
      stop("Dotã", "Dothan", 32.41, 35.24, false, 1, 37, 17, "Gn 37:17", 'terrestre', "Dotã, passagem para a planície."),
      stop("Jezreel", "Jezreel", 32.56, 35.33, false, 11, 18, 45, "1Rs 18:45", 'terrestre', "Jezreel fecha o cume ao norte."),
      stop("Sabá (Arábia do Sul)", "Sheba", 15.42, 45.35, true, 11, 10, 2, "1Rs 10:2", 'terrestre', "Derivação do incenso: Arábia do Sul por Petra e Gaza."),
    ]
  },
]);

export function guidedJourneyById(id) {
  return BIBLICAL_JOURNEYS.find((journey) => journey.id === id) || null;
}

export function guidedJourneysByEra(eraId) {
  if (!eraId || eraId === 'todas') return BIBLICAL_JOURNEYS.slice();
  return BIBLICAL_JOURNEYS.filter((journey) => journey.eraId === eraId);
}

export function guidedJourneyEra(eraId) {
  return JOURNEY_ERAS.find((era) => era.id === eraId) || null;
}

export const LITERARY_FORM_META = {
  narrative: { label: 'Narrativa Histórica', color: '#2563eb' },
  patriarchal: { label: 'Narrativa Primeva / Patriarcal', color: '#1d4ed8' },
  law: { label: 'Código Legal & Ritual', color: '#b45309' },
  poetry: { label: 'Poesia & Hinário', color: '#7c3aed' },
  wisdom: { label: 'Literatura Sapiencial', color: '#6d28d9' },
  prophecy_judgment: { label: 'Oráculo de Juízo', color: '#e11d48' },
  prophecy_salvation: { label: 'Oráculo de Restauração', color: '#059669' },
  apocalyptic: { label: 'Visão Apocalíptica', color: '#9333ea' },
  discourse: { label: 'Discurso / Sermão', color: '#0d9488' },
  doctrine: { label: 'Exposição Doutrinária', color: '#0284c7' },
  parenesis: { label: 'Exortação Ética / Prática', color: '#0f766e' },
  genealogy: { label: 'Genealogia / Censo / Lista', color: '#64748b' }
};

export const CANON_LITERARY_DIVISIONS = {
  1: {
    structure: 'Estruturado em 10 fórmulas "Toledot" (Gerações), dividindo a história primeva e patriarcal.',
    sections: [
      { range: 'Gn 1:1–2:3', startCh: 1, startV: 1, form: 'patriarchal', title: 'Prólogo Cósmico: A Criação em Sete Dias', summary: 'Narrativa litúrgica e estruturada da criação por meio da Palavra soberana de Deus.' },
      { range: 'Gn 2:4–4:26', startCh: 2, startV: 4, form: 'patriarchal', title: 'Éden, Queda e Primeiras Gerações', summary: 'Criação do homem e da mulher, transgressão, promessa redentora (3:15) e Caim e Abel.' },
      { range: 'Gn 5:1–6:8', startCh: 5, startV: 1, form: 'genealogy', title: 'Genealogia de Adão a Noé', summary: 'Linhagem setita preservada em meio à crescente corrupção humana.' },
      { range: 'Gn 6:9–9:29', startCh: 6, startV: 9, form: 'patriarchal', title: 'O Dilúvio e a Aliança Noética', summary: 'Juízo pelas águas, preservação na Arca e aliança universal selada com o arco-íris.' },
      { range: 'Gn 10:1–11:32', startCh: 10, startV: 1, form: 'genealogy', title: 'Tábua das Nações e Torre de Babel', summary: 'Dispersão linguística e geográfica dos povos e transição até Terá e Abrão.' },
      { range: 'Gn 12:1–25:18', startCh: 12, startV: 1, form: 'patriarchal', title: 'Ciclo de Abraão', summary: 'Chamado, aliança (caps. 15 e 17), Sodoma, nascimento de Isaque e prova no Moriá.' },
      { range: 'Gn 25:19–36:43', startCh: 25, startV: 19, form: 'patriarchal', title: 'Ciclo de Isaque e Jacó', summary: 'Primogenitura, escada de Betel, anos em Harã, luta no Jaboque e 12 filhos de Israel.' },
      { range: 'Gn 37:1–50:26', startCh: 37, startV: 1, form: 'narrative', title: 'Novela de José no Egito', summary: 'Narrativa contínua sobre a providência divina transformando a traição dos irmãos em salvação.' }
    ]
  },
  2: {
    structure: 'Transição da escravidão no Egito para a Aliança no Sinai e a construção do Tabernáculo.',
    sections: [
      { range: 'Êx 1:1–4:31', startCh: 1, startV: 1, form: 'narrative', title: 'Opressão no Egito e Chamado de Moisés', summary: 'Nascimento de Moisés, revelação do nome YHWH na sarça ardente e retorno ao Egito.' },
      { range: 'Êx 5:1–11:10', startCh: 5, startV: 1, form: 'narrative', title: 'Confronto com Faraó e as Dez Pragas', summary: 'Juízos progressivos contra os deuses do Egito culminando no anúncio da morte dos primogênitos.' },
      { range: 'Êx 12:1–15:21', startCh: 12, startV: 1, form: 'narrative', title: 'Páscoa, Êxodo e Travessia do Mar Vermelho', summary: 'Instituição memorial da Páscoa, saída do Egito e cântico triunfal de Moisés e Miriã.' },
      { range: 'Êx 15:22–18:27', startCh: 15, startV: 22, form: 'narrative', title: 'Jornada pelo Deserto até o Sinai', summary: 'Maná, água da rocha em Refidim, vitória sobre Amaleque e conselho de Jetro.' },
      { range: 'Êx 19:1–24:18', startCh: 19, startV: 1, form: 'law', title: 'Teofania no Sinai, Decálogo e Livro da Aliança', summary: 'Entrega dos Dez Mandamentos, leis civis/sociais e ratificação da aliança com sangue.' },
      { range: 'Êx 25:1–40:38', startCh: 25, startV: 1, form: 'law', title: 'Projeto do Tabernáculo, Bezerro de Ouro e Glória', summary: 'Instruções do santuário, crise da idolatria, intercessão de Moisés e enchimento pela nuvem da glória.' }
    ]
  },
  3: {
    structure: 'Manual sacerdotal de santidade, dividido entre culto sacrificial (1–16) e ética da santidade (17–27).',
    sections: [
      { range: 'Lv 1:1–7:38', startCh: 1, startV: 1, form: 'law', title: 'Leis dos Cinco Sacrifícios e Ofertas', summary: 'Regulamentos para holocausto, manjares, pacífica, pecado e culpa.' },
      { range: 'Lv 8:1–10:20', startCh: 8, startV: 1, form: 'narrative', title: 'Consagração dos Sacerdotes e Nadabe e Abiú', summary: 'Inauguração do ministério levítico e juízo sobre o fogo estranho.' },
      { range: 'Lv 11:1–15:33', startCh: 11, startV: 1, form: 'law', title: 'Leis de Pureza e Impureza Ritual', summary: 'Alimentos puros/impuros, purificação pós-parto, lepra e fluxos corporais.' },
      { range: 'Lv 16:1–34', startCh: 16, startV: 1, form: 'law', title: 'O Dia da Expiação (Yom Kippur)', summary: 'Ritual anual do sumo sacerdote no Santo dos Santos e o bode emissário.' },
      { range: 'Lv 17:1–27:34', startCh: 17, startV: 1, form: 'law', title: 'Código de Santidade, Festas e Votos', summary: 'Ética comunitária, calendário das festas (cap. 23), Ano Sabático, Jubileu e bênçãos/maldições.' }
    ]
  },
  4: {
    structure: 'Organizado geograficamente em três acampamentos: Sinai (1–10), Cades/Deserto (11–21) e Planícies de Moabe (22–36).',
    sections: [
      { range: 'Nm 1:1–10:10', startCh: 1, startV: 1, form: 'genealogy', title: 'Primeiro Censo e Organização do Acampamento', summary: 'Contagem das 12 tribos, deveres dos levitas, voto de nazireu e bênção sacerdotal.' },
      { range: 'Nm 10:11–14:45', startCh: 10, startV: 11, form: 'narrative', title: 'Do Sinai a Cades-Barneia: Espias e Incredulidade', summary: 'Murmurações, relatório dos 12 espias e sentença de 40 anos peregrinando no deserto.' },
      { range: 'Nm 15:1–21:35', startCh: 15, startV: 1, form: 'narrative', title: 'Rebelião de Corá, Água de Meribá e Serpente de Bronze', summary: 'Crises de liderança, vara de Arão, pecado de Moisés em Meribá e vitórias na Transjordânia.' },
      { range: 'Nm 22:1–25:18', startCh: 22, startV: 1, form: 'prophecy_salvation', title: 'Oráculos de Balaão e Pecado em Baal-Peor', summary: 'Quatro bênçãos proféticas sobre Israel proferidas por Balaão e zelo de Fineias.' },
      { range: 'Nm 26:1–36:13', startCh: 26, startV: 1, form: 'genealogy', title: 'Segundo Censo e Preparação para Canaã', summary: 'Nova geração contada, herança das filhas de Zelofeade, sucessão de Josué e cidades de refúgio.' }
    ]
  },
  5: {
    structure: 'Estruturado como tratado de aliança do Antigo Oriente em três grandes discursos de Moisés.',
    sections: [
      { range: 'Dt 1:1–4:43', startCh: 1, startV: 1, form: 'discourse', title: '1º Discurso: Retrospectiva Histórica e Exortação', summary: 'Revisão da jornada desde Horebe até Moabe e chamado à fidelidade exclusiva.' },
      { range: 'Dt 4:44–11:32', startCh: 4, startV: 44, form: 'discourse', title: '2º Discurso (Parte A): Decálogo e o Shemá', summary: 'Repetição dos Dez Mandamentos, o "Ouve, ó Israel" (6:4) e o amor a Deus de todo o coração.' },
      { range: 'Dt 12:1–26:19', startCh: 12, startV: 1, form: 'law', title: '2º Discurso (Parte B): Código Deuteronômico', summary: 'Centralização do culto, leis sobre reis, profetas, justiça social, dízimos e primícias.' },
      { range: 'Dt 27:1–30:20', startCh: 27, startV: 1, form: 'discourse', title: '3º Discurso: Bênçãos, Maldições e Escolha da Vida', summary: 'Cerimônia nos montes Gerizim e Ebal e apelo final: "Escolhe, pois, a vida".' },
      { range: 'Dt 31:1–34:12', startCh: 31, startV: 1, form: 'poetry', title: 'Cântico de Moisés, Bênção às Tribos e Morte', summary: 'Comissionamento de Josué, cântico profético (cap. 32), bênção (cap. 33) e morte no monte Nebo.' }
    ]
  },
  6: {
    structure: 'Dividido entre Entrada (1–5), Conquista (6–12), Repartição (13–21) e Renovação da Aliança (22–24).',
    sections: [
      { range: 'Js 1:1–5:15', startCh: 1, startV: 1, form: 'narrative', title: 'Comissionamento de Josué e Travessia do Jordão', summary: 'Espias em Jericó (Raabe), travessia milagrosa do Jordão e circuncisão em Gilgal.' },
      { range: 'Js 6:1–12:24', startCh: 6, startV: 1, form: 'narrative', title: 'Campanhas de Conquista de Canaã', summary: 'Queda de Jericó, pecado de Acã em Ai, tratado com os gibeonitas e vitórias no sul e no norte.' },
      { range: 'Js 13:1–21:45', startCh: 13, startV: 1, form: 'genealogy', title: 'Repartição da Terra entre as Doze Tribos', summary: 'Herança de Calebe, fronteiras tribais, cidades de refúgio e cidades levíticas.' },
      { range: 'Js 22:1–24:33', startCh: 22, startV: 1, form: 'discourse', title: 'Discursos de Despedida e Pacto em Siquém', summary: 'Altar junto ao Jordão e desafio histórico: "Escolhei hoje a quem sirvais".' }
    ]
  },
  7: {
    structure: 'Prólogo duplo (1–3), ciclo espiral de 12 juízes (3–16) e epílogo duplo de caos moral (17–21).',
    sections: [
      { range: 'Jz 1:1–3:6', startCh: 1, startV: 1, form: 'narrative', title: 'Prólogo: Conquista Incompleta e Ciclo de Apostasia', summary: 'Fracasso em expulsar os cananeus e introdução do ciclo pecado–opressão–clamor–libertação.' },
      { range: 'Jz 3:7–8:35', startCh: 3, startV: 7, form: 'narrative', title: 'Primeiros Juízes: Otniel, Eúde, Débora e Gideão', summary: 'Cântico poético de Débora (cap. 5) e vitória de Gideão com 300 homens contra Midiã.' },
      { range: 'Jz 9:1–16:31', startCh: 9, startV: 1, form: 'narrative', title: 'Abimeleque, Jefté e Ciclo de Sansão', summary: 'Usurpação em Siquém, voto de Jefté e feitos de Sansão contra os filisteus.' },
      { range: 'Jz 17:1–21:25', startCh: 17, startV: 1, form: 'narrative', title: 'Epílogo: Idolatria de Mica e Guerra contra Benjamim', summary: 'Retrato da anarquia espiritual ("cada um fazia o que parecia reto aos seus olhos").' }
    ]
  },
  8: {
    structure: 'Novela histórica simétrica em quatro atos, culminando na genealogia davídica.',
    sections: [
      { range: 'Rt 1:1–22', startCh: 1, startV: 1, form: 'narrative', title: 'Ato 1: Luto em Moabe e Lealdade de Rute', summary: 'Noemi fica viúva e Rute declara sua famosa confissão de fé e fidelidade.' },
      { range: 'Rt 2:1–23', startCh: 2, startV: 1, form: 'narrative', title: 'Ato 2: Rute Respiga no Campo de Boaz', summary: 'Providência divina conduz Rute às terras do parente resgatador Boaz.' },
      { range: 'Rt 3:1–18', startCh: 3, startV: 1, form: 'narrative', title: 'Ato 3: Pedido de Resgate na Eira', summary: 'Rute pede cobertura legal de casamento redentor sob as asas do Deus de Israel.' },
      { range: 'Rt 4:1–22', startCh: 4, startV: 1, form: 'genealogy', title: 'Ato 4: Resgate Legal e Genealogia até Davi', summary: 'Casamento de Boaz e Rute, nascimento de Obede e ponte direta para o rei Davi.' }
    ]
  },
  9: {
    structure: 'Transição da teocracia dos juízes para a monarquia: Samuel (1–7), Saul (8–15) e Davi perseguido (16–31).',
    sections: [
      { range: '1Sm 1:1–7:17', startCh: 1, startV: 1, form: 'narrative', title: 'Nascimento, Chamado e Ministério de Samuel', summary: 'Cântico de Ana (cap. 2), captura da Arca e vitória em Ebenézer.' },
      { range: '1Sm 8:1–15:35', startCh: 8, startV: 1, form: 'narrative', title: 'Ascensão e Rejeição do Rei Saul', summary: 'Pedido do povo por um rei, unção de Saul, vitórias iniciais e desobediência contra Amaleque.' },
      { range: '1Sm 16:1–20:42', startCh: 16, startV: 1, form: 'narrative', title: 'Unção de Davi, Golias e Amizade com Jônatas', summary: 'Escolha do coração de Davi, derrota de Golias e crescente inveja de Saul.' },
      { range: '1Sm 21:1–31:13', startCh: 21, startV: 1, form: 'narrative', title: 'Davi Fugitivo no Deserto e Morte de Saul', summary: 'Davi poupa Saul duas vezes, episódio de Abigail e morte de Saul no monte Gilboa.' }
    ]
  },
  10: {
    structure: 'Triunfos de Davi (1–10), pecado com Bate-Seba (11–12), crises familiares (13–20) e apêndices (21–24).',
    sections: [
      { range: '2Sm 1:1–10:19', startCh: 1, startV: 1, form: 'narrative', title: 'Consolidação do Reino e Aliança Davídica', summary: 'Reinado em Hebrom e Jerusalém, chegada da Arca e promessa eterna do cap. 7.' },
      { range: '2Sm 11:1–12:31', startCh: 11, startV: 1, form: 'narrative', title: 'Pecado com Bate-Seba e Confronto de Natã', summary: 'Adultério, morte de Urias, parábola de Natã e arrependimento de Davi.' },
      { range: '2Sm 13:1–20:26', startCh: 13, startV: 1, form: 'narrative', title: 'Crises na Família e Rebelião de Absalão', summary: 'Consequências dentro da casa de Davi, fuga de Jerusalém e restauração ao trono.' },
      { range: '2Sm 21:1–24:25', startCh: 21, startV: 1, form: 'poetry', title: 'Apêndices: Cântico de Davi e Eira de Araúna', summary: 'Salmo de livramento (cap. 22), últimos valentes e compra do local do futuro Templo.' }
    ]
  },
  11: {
    structure: 'Glória e queda de Salomão (1–11) seguidas pela divisão do reino e ministério de Elias (12–22).',
    sections: [
      { range: '1Rs 1:1–4:34', startCh: 1, startV: 1, form: 'narrative', title: 'Sucessão e Sabedoria de Salomão', summary: 'Oração por sabedoria em Gibeom, julgamento famoso e administração próspera.' },
      { range: '1Rs 5:1–8:66', startCh: 5, startV: 1, form: 'narrative', title: 'Construção e Dedicação do Templo', summary: 'Arquitetura do santuário, entrada da Arca e oração dedicatoria de Salomão.' },
      { range: '1Rs 9:1–16:34', startCh: 9, startV: 1, form: 'narrative', title: 'Idolatria de Salomão e Cisma dos Dois Reinos', summary: 'Divisão entre Roboão (Judá) e Jeroboão I (Israel) e ascensão da casa de Onri.' },
      { range: '1Rs 17:1–22:53', startCh: 17, startV: 1, form: 'narrative', title: 'Profeta Elias contra Acabe e Jezabel', summary: 'Seca, desafio no Monte Carmelo, brisa suave no Horebe e vinha de Nabote.' }
    ]
  },
  12: {
    structure: 'Ministério de Eliseu (1–13), queda do Reino do Norte (14–17) e últimos dias de Judá até o exílio (18–25).',
    sections: [
      { range: '2Rs 1:1–8:15', startCh: 1, startV: 1, form: 'narrative', title: 'Arrebatamento de Elias e Milagres de Eliseu', summary: 'Porção dobrada do espírito, sunamita, cura de Naamã e livramento de Samaria.' },
      { range: '2Rs 8:16–17:41', startCh: 8, startV: 16, form: 'narrative', title: 'Revolta de Jeú até a Queda de Samaria (722 a.C.)', summary: 'Juízo sobre a casa de Acabe, usurpação de Atalia e deportação de Israel pela Assíria.' },
      { range: '2Rs 18:1–23:30', startCh: 18, startV: 1, form: 'narrative', title: 'Reformas de Ezequias e Josias em Judá', summary: 'Livramento contra Senaqueribe, apostasia de Manassés e descoberta do Livro da Lei.' },
      { range: '2Rs 23:31–25:30', startCh: 23, startV: 31, form: 'narrative', title: 'Declínio Final e Queda de Jerusalém (586 a.C.)', summary: 'Cerco de Nabucodonosor, destruição do Templo e exílio babilônico.' }
    ]
  },
  13: {
    structure: 'Relê a história sob perspectiva sacerdotal: genealogias (1–9) e reinado idealizado de Davi (10–29).',
    sections: [
      { range: '1Cr 1:1–9:44', startCh: 1, startV: 1, form: 'genealogy', title: 'Genealogias de Adão até o Pós-Exílio', summary: 'Ênfase especial nas tribos de Judá (linhagem real) e Levi (culto do Templo).' },
      { range: '1Cr 10:1–16:43', startCh: 10, startV: 1, form: 'narrative', title: 'Ascensão de Davi e Trazida da Arca', summary: 'Conquista de Jerusalém, valentes de Davi e estabelecimento do louvor levítico.' },
      { range: '1Cr 17:1–21:30', startCh: 17, startV: 1, form: 'narrative', title: 'Aliança Davídica, Guerras e Eira de Ornã', summary: 'Promessa do trono eterno e definição do local exato para edificar o Templo.' },
      { range: '1Cr 22:1–29:30', startCh: 22, startV: 1, form: 'law', title: 'Preparativos, Turnos Levíticos e Transição a Salomão', summary: 'Organização detalhada dos sacerdotes, músicos, porteiros e ofertas voluntárias.' }
    ]
  },
  14: {
    structure: 'Foco exclusivo no reino davídico de Judá, destacando a fidelidade ao Templo e os avivamentos.',
    sections: [
      { range: '2Cr 1:1–9:31', startCh: 1, startV: 1, form: 'narrative', title: 'Salomão e a Glória do Templo', summary: 'Construção, consagração, resposta divina em 7:14 e visita da rainha de Sabá.' },
      { range: '2Cr 10:1–20:37', startCh: 10, startV: 1, form: 'narrative', title: 'De Roboão a Josafá: Primeiras Reformas', summary: 'Reformas de Asa e Josafá e vitória pelo louvor contra Moabe e Amom.' },
      { range: '2Cr 21:1–32:33', startCh: 21, startV: 1, form: 'narrative', title: 'De Jeorão a Ezequias: Restauração do Culto', summary: 'Reinado de Joás, orgulho de Uzias, apostasia de Acaz e grande Páscoa de Ezequias.' },
      { range: '2Cr 33:1–36:23', startCh: 33, startV: 1, form: 'narrative', title: 'Manassés, Josias, Exílio e Decreto de Ciro', summary: 'Arrependimento de Manassés, reforma de Josias, queda de Jerusalém e esperança de retorno.' }
    ]
  },
  15: {
    structure: 'Dois retornos do exílio: reconstrução do Templo sob Zorobabel (1–6) e reforma espiritual sob Esdras (7–10).',
    sections: [
      { range: 'Ed 1:1–2:70', startCh: 1, startV: 1, form: 'genealogy', title: 'Decreto de Ciro e Lista dos Primeiros Exilados', summary: 'Autorização persa para voltar a Jerusalém e censo dos quase 50 mil repatriados.' },
      { range: 'Ed 3:1–6:22', startCh: 3, startV: 1, form: 'narrative', title: 'Reconstrução e Dedicação do Segundo Templo', summary: 'Altar erguido, oposição samaritana, pregação de Ageu/Zacarias e conclusão em 516 a.C.' },
      { range: 'Ed 7:1–10:44', startCh: 7, startV: 1, form: 'narrative', title: 'Chegada de Esdras e Reforma da Aliança', summary: 'Segunda caravana, oração penitencial de Esdras e separação dos casamentos mistos.' }
    ]
  },
  16: {
    structure: 'Reconstrução física dos muros (1–7) e reconstrução espiritual da comunidade pela Lei (8–13).',
    sections: [
      { range: 'Ne 1:1–2:20', startCh: 1, startV: 1, form: 'narrative', title: 'Oração de Neemias e Viagem a Jerusalém', summary: 'Copeiro do rei Artaxerxes obtém comissão real e inspeciona os muros à noite.' },
      { range: 'Ne 3:1–7:73', startCh: 3, startV: 1, form: 'narrative', title: 'Reconstrução dos Muros em 52 Dias', summary: 'Trabalho coordenado pelas portas da cidade, oposição de Sambalate e justiça social.' },
      { range: 'Ne 8:1–10:39', startCh: 8, startV: 1, form: 'discourse', title: 'Leitura da Lei por Esdras e Renovação do Pacto', summary: 'Avivamento na Festa dos Tabernáculos, confissão nacional e assinatura da aliança.' },
      { range: 'Ne 11:1–13:31', startCh: 11, startV: 1, form: 'narrative', title: 'Repovoamento, Dedicação dos Muros e Reformas Finais', summary: 'Consagração festiva dos muros e zelo pelo sábado, dízimos e pureza do Templo.' }
    ]
  },
  17: {
    structure: 'Narrativa dramática de reversão providencial (peripécia) durante o Império Persa.',
    sections: [
      { range: 'Et 1:1–2:23', startCh: 1, startV: 1, form: 'narrative', title: 'Deposição de Vasti e Ascensão de Ester', summary: 'Banquete de Assuero em Susã, escolha de Hadassa (Ester) e lealdade de Mardoqueu.' },
      { range: 'Et 3:1–5:14', startCh: 3, startV: 1, form: 'narrative', title: 'Decreto de Extermínio de Hamã e Coragem de Ester', summary: 'Jejum de três dias ("se perecer, pereci") e primeiro banquete real.' },
      { range: 'Et 6:1–7:10', startCh: 6, startV: 1, form: 'narrative', title: 'A Grande Reversão: Honra a Mardoqueu e Queda de Hamã', summary: 'Insônia do rei vira a história e Hamã é enforcado na própria forca.' },
      { range: 'Et 8:1–10:3', startCh: 8, startV: 1, form: 'narrative', title: 'Contra-Decreto Real e Instituição da Festa de Purim', summary: 'Livramento dos judeus em todo o império e celebração memorial anual.' }
    ]
  },
  18: {
    structure: 'Prólogo e epílogo em prosa emoldurando ciclos poéticos de debate sapiencial e discursos divinos.',
    sections: [
      { range: 'Jó 1:1–2:13', startCh: 1, startV: 1, form: 'narrative', title: 'Prólogo em Prosa: As Provas de Jó', summary: 'Conselho celestial, perda dos bens, filhos e saúde, e chegada dos três amigos.' },
      { range: 'Jó 3:1–27:23', startCh: 3, startV: 1, form: 'poetry', title: 'Três Ciclos de Diálogos com Elifaz, Bildade e Zofar', summary: 'Lamento de Jó e debate poético sobre sofrimento, justiça retributiva e integridade.' },
      { range: 'Jó 28:1–31:40', startCh: 28, startV: 1, form: 'wisdom', title: 'Hino à Sabedoria e Defesa Final de Jó', summary: 'Poema sobre onde se acha a sabedoria (cap. 28) e juramento de inocência de Jó.' },
      { range: 'Jó 32:1–37:24', startCh: 32, startV: 1, form: 'discourse', title: 'Discursos do Jovem Eliú', summary: 'Intervenção destacando o caráter pedagógico e disciplinar do sofrimento.' },
      { range: 'Jó 38:1–42:17', startCh: 38, startV: 1, form: 'poetry', title: 'Resposta de Deus no Redemoinho e Restauração', summary: 'Interrogatório cósmico do Criador, humilhação de Jó e restauração em dobro.' }
    ]
  },
  19: {
    structure: 'Saltério dividido editorialmente em 5 Livros (espelhando o Pentateuco), reunindo hinos, lamentos e salmos reais.',
    sections: [
      { range: 'Sl 1:1–41:13', startCh: 1, startV: 1, form: 'poetry', title: 'Livro I (Sl 1–41): Salmos Davídicos Iniciais', summary: 'Abertura com os dois caminhos (Sl 1) e o Rei ungido (Sl 2); predominam lamentos individuais e confiança.' },
      { range: 'Sl 42:1–72:20', startCh: 42, startV: 1, form: 'poetry', title: 'Livro II (Sl 42–72): Filhos de Corá, Asafe e Davi', summary: 'Inclui o salmo penitencial Sl 51 e encerra com a oração pelo rei ideal (Sl 72).' },
      { range: 'Sl 73:1–89:52', startCh: 73, startV: 1, form: 'poetry', title: 'Livro III (Sl 73–89): Crise do Exílio e Aliança Davídica', summary: 'Salmos de Asafe e Corá refletindo sobre a aparente prosperidade dos ímpios e a queda do trono.' },
      { range: 'Sl 90:1–106:48', startCh: 90, startV: 1, form: 'poetry', title: 'Livro IV (Sl 90–106): O Senhor Reina Soberano', summary: 'Inicia com a oração de Moisés (Sl 90) e celebra a realeza universal de Deus (Sl 93–100).' },
      { range: 'Sl 107:1–150:6', startCh: 107, startV: 1, form: 'poetry', title: 'Livro V (Sl 107–150): Romagem, Halel e Louvor Final', summary: 'Salmo 119 (acróstico à Lei), Cânticos dos Degraus (120–134) e sinfonia final de Aleluias (146–150).' }
    ]
  },
  20: {
    structure: 'Coletânea de coleções sapienciais: discursos paternos (1–9) e dísticos curtos (10–31).',
    sections: [
      { range: 'Pv 1:1–9:18', startCh: 1, startV: 1, form: 'wisdom', title: 'Prólogo: Discursos sobre o Temor do Senhor e a Sabedoria', summary: 'Poemas extensos personificando a Sabedoria (cap. 8) em contraste com a Insensatez.' },
      { range: 'Pv 10:1–22:16', startCh: 10, startV: 1, form: 'wisdom', title: 'Coleção Principal de Provérbios de Salomão', summary: '375 dísticos antitéticos e sintéticos sobre trabalho, palavras, justiça e família.' },
      { range: 'Pv 22:17–24:34', startCh: 22, startV: 17, form: 'wisdom', title: 'Trinta Ditos dos Sábios', summary: 'Conselhos práticos sobre moderação, integridade e prudência social.' },
      { range: 'Pv 25:1–29:27', startCh: 25, startV: 1, form: 'wisdom', title: 'Provérbios de Salomão Copiados pelos Homens de Ezequias', summary: 'Comparações vívidas sobre liderança, autocontrole e amizade.' },
      { range: 'Pv 30:1–31:31', startCh: 30, startV: 1, form: 'poetry', title: 'Palavras de Agur, Lemuel e Acróstico da Mulher Virtuosa', summary: 'Enigmas numéricos de Agur e poema alfabético sobre a mulher sábia (31:10–31).' }
    ]
  },
  21: {
    structure: 'Investigação filosófico-sapiencial de Qohelet emoldurada por inclusão ("Vaidade de vaidades").',
    sections: [
      { range: 'Ec 1:1–2:26', startCh: 1, startV: 1, form: 'wisdom', title: 'Tese da Fugacidade (Hebel) e Experimento do Rei', summary: 'Ciclos da natureza e busca de sentido no prazer, riquezas e realizações.' },
      { range: 'Ec 3:1–6:12', startCh: 3, startV: 1, form: 'wisdom', title: 'Soberania do Tempo, Injustiças e Limites da Riqueza', summary: 'Poema "Tudo tem o seu tempo" (3:1–8) e reflexões sobre trabalho e solidão.' },
      { range: 'Ec 7:1–11:6', startCh: 7, startV: 1, form: 'wisdom', title: 'Sabedoria Prática diante da Incerteza da Vida', summary: 'Provérbios sobre moderação, amizade, alegria com a família e diligência.' },
      { range: 'Ec 11:7–12:14', startCh: 11, startV: 7, form: 'poetry', title: 'Alegoria da Velhice e Conclusão: Teme a Deus', summary: 'Chamado a lembrar do Criador na juventude e síntese final de todo o dever humano.' }
    ]
  },
  22: {
    structure: 'Ciclo de poemas líricos celebrando o amor conjugal, o desejo e a fidelidade.',
    sections: [
      { range: 'Ct 1:1–2:7', startCh: 1, startV: 1, form: 'poetry', title: 'Cortejo e Anseio Mútuo', summary: 'Diálogo poético de admiração e desejo entre a Sulamita e o Amado.' },
      { range: 'Ct 2:8–3:5', startCh: 2, startV: 8, form: 'poetry', title: 'Chegada na Primavera e Busca Noturna', summary: 'Convite primaveril ("levanta-te, querida minha") e sonho de busca pela cidade.' },
      { range: 'Ct 3:6–5:1', startCh: 3, startV: 6, form: 'poetry', title: 'Cortejo Nupcial e Noite de Núpcias', summary: 'Celebração do casamento e consumação do amor no jardim fechado.' },
      { range: 'Ct 5:2–8:14', startCh: 5, startV: 2, form: 'poetry', title: 'Saudade, Reencontro e Hino ao Amor Forte como a Morte', summary: 'Elogios mútuos e declaração ápice (8:6–7) de que muitas águas não podem apagar o amor.' }
    ]
  },
  23: {
    structure: 'Dividido entre Oráculos de Juízo (1–35), Interlúdio Histórico (36–39) e Livro da Consolação (40–66).',
    sections: [
      { range: 'Is 1:1–12:6', startCh: 1, startV: 1, form: 'prophecy_judgment', title: 'Oráculos contra Judá/Jerusalém e Ciclo de Emanuel', summary: 'Vocação de Isaías no Templo (cap. 6) e promessas do Filho/Príncipe da Paz (caps. 7, 9, 11).' },
      { range: 'Is 13:1–23:18', startCh: 13, startV: 1, form: 'prophecy_judgment', title: 'Oráculos contra as Nações Estrangeiras', summary: 'Soberania de Deus sobre Babilônia, Assíria, Filisteia, Moabe, Damasco, Egito e Tiro.' },
      { range: 'Is 24:1–35:10', startCh: 24, startV: 1, form: 'apocalyptic', title: 'Apocalipse de Isaías e Ais sobre Alianças Humanas', summary: 'Juízo cósmico, banquete no monte Sião (cap. 25) e florescimento do deserto (cap. 35).' },
      { range: 'Is 36:1–39:8', startCh: 36, startV: 1, form: 'narrative', title: 'Interlúdio Histórico: Ezequias, Senaqueribe e Babilônia', summary: 'Livramento de Jerusalém em 701 a.C. e anúncio do futuro exílio babilônico.' },
      { range: 'Is 40:1–55:13', startCh: 40, startV: 1, form: 'prophecy_salvation', title: 'Livro da Consolação e os 4 Cânticos do Servo', summary: 'Consolo ao exílio, Ciro como instrumento e o Servo Sofredor expiatório (52:13–53:12).' },
      { range: 'Is 56:1–66:24', startCh: 56, startV: 1, form: 'prophecy_salvation', title: 'Glória Futura de Sião e Novos Céus e Nova Terra', summary: 'Jejum verdadeiro (cap. 58), Ungido do Espírito (cap. 61) e consumação escatológica.' }
    ]
  },
  24: {
    structure: 'Combina oráculos poéticos de juízo, confissões pessoais do profeta, biografia em prosa e o Livro da Consolação.',
    sections: [
      { range: 'Jr 1:1–20:18', startCh: 1, startV: 1, form: 'prophecy_judgment', title: 'Vocação de Jeremias e Sermões contra a Apostasia de Judá', summary: 'Sermão do Templo (cap. 7), visita ao oleiro (cap. 18) e lamentos íntimos do profeta.' },
      { range: 'Jr 21:1–29:32', startCh: 21, startV: 1, form: 'prophecy_judgment', title: 'Confrontos com Reis, Falsos Profetas e os 70 Anos', summary: 'Anúncio do cativeiro de 70 anos e carta aos exilados na Babilônia (cap. 29).' },
      { range: 'Jr 30:1–33:26', startCh: 30, startV: 1, form: 'prophecy_salvation', title: 'Livro da Consolação e a Nova Aliança', summary: 'Promessa de restauração e da Nova Aliança escrita no coração (31:31–34).' },
      { range: 'Jr 34:1–45:5', startCh: 34, startV: 1, form: 'narrative', title: 'Narrativas de Baruque: Cerco e Queda de Jerusalém', summary: 'Rolo queimado por Jeoaquim, prisão na cisterna, queda em 586 a.C. e fuga para o Egito.' },
      { range: 'Jr 46:1–52:34', startCh: 46, startV: 1, form: 'prophecy_judgment', title: 'Oráculos contra as Nações e Apêndice Histórico', summary: 'Juízos sobre Egito, Filisteia, Moabe, Amom, Edom, Damasco e Babilônia (caps. 50–51).' }
    ]
  },
  25: {
    structure: 'Cinco poemas fúnebres (qinah) compostos como acrósticos alfabéticos hebraicos sobre a queda de Jerusalém.',
    sections: [
      { range: 'Lm 1:1–22', startCh: 1, startV: 1, form: 'poetry', title: 'Poema 1: Sião como Viúva Solitária', summary: 'Acróstico de 22 estrofes lamentando a desolação de Jerusalém.' },
      { range: 'Lm 2:1–22', startCh: 2, startV: 1, form: 'poetry', title: 'Poema 2: A Ira Justa do Senhor sobre o Santuário', summary: 'Reconhecimento de que a destruição veio do juízo divino pelo pecado persistente.' },
      { range: 'Lm 3:1–66', startCh: 3, startV: 1, form: 'poetry', title: 'Poema 3 (Ápice Central): "As Misericórdias do Senhor se Renova"', summary: 'Acróstico triplo de 66 versículos passando da angústia à esperança na fidelidade de Deus.' },
      { range: 'Lm 4:1–22', startCh: 4, startV: 1, form: 'poetry', title: 'Poema 4: O Contraste entre o Passado Glorioso e o Cerco', summary: 'Descrição dramática da fome e sofrimento durante o cerco babilônico.' },
      { range: 'Lm 5:1–22', startCh: 5, startV: 1, form: 'poetry', title: 'Poema 5: Oração Comunitária por Restauração', summary: 'Súplica final de 22 versículos: "Converte-nos a ti, Senhor, e seremos convertidos".' }
    ]
  },
  26: {
    structure: 'Simetria rígida: Juízo sobre Judá (1–24), Oráculos contra as Nações (25–32) e Restauração de Israel (33–48).',
    sections: [
      { range: 'Ez 1:1–3:27', startCh: 1, startV: 1, form: 'apocalyptic', title: 'Visão do Trono-Carruagem e Chamado como Atalaia', summary: 'Teofania dos quatro seres viventes junto ao rio Quebar e comissão profética.' },
      { range: 'Ez 4:1–24:27', startCh: 4, startV: 1, form: 'prophecy_judgment', title: 'Atos Simbólicos e Partida da Glória do Templo', summary: 'Sinais do cerco, partida da glória (caps. 8–11) e parábolas da infidelidade de Jerusalém.' },
      { range: 'Ez 25:1–32:32', startCh: 25, startV: 1, form: 'prophecy_judgment', title: 'Oráculos contra Sete Nações Vizinhas', summary: 'Juízos detalhados contra Amom, Moabe, Edom, Filisteia, Tiro (caps. 26–28), Sidom e Egito.' },
      { range: 'Ez 33:1–39:29', startCh: 33, startV: 1, form: 'prophecy_salvation', title: 'Novo Coração, Vale de Ossos Secos e Gogue', summary: 'Bons pastores (cap. 34), regeneração pelo Espírito (cap. 36) e ressurreição nacional (cap. 37).' },
      { range: 'Ez 40:1–48:35', startCh: 40, startV: 1, form: 'apocalyptic', title: 'Visão do Novo Templo, Rio da Vida e "O Senhor Está Ali"', summary: 'Arquitetura simbólica do santuário restaurado, retorno da glória e rio curador (cap. 47).' }
    ]
  },
  27: {
    structure: 'Bilíngue (hebraico e aramaico), dividido em narrativas de corte (1–6) e visões apocalípticas (7–12).',
    sections: [
      { range: 'Dn 1:1–2:49', startCh: 1, startV: 1, form: 'narrative', title: 'Fidelidade na Babilônia e a Estátua dos Quatro Impérios', summary: 'Jovens hebreus na corte e sonho de Nabucodonosor sobre os reinos e a Pedra eterna.' },
      { range: 'Dn 3:1–6:28', startCh: 3, startV: 1, form: 'narrative', title: 'Fornalha Ardente, Escrita na Parede e Cova dos Leões', summary: 'Provas de fidelidade sob reis babilônios e medos-persas demonstrando a soberania do Altíssimo.' },
      { range: 'Dn 7:1–9:27', startCh: 7, startV: 1, form: 'apocalyptic', title: 'Quatro Animais, Filho do Homem e as 70 Semanas', summary: 'Visões escatológicas, oração penitencial de Daniel e profecia cronológica das 70 semanas.' },
      { range: 'Dn 10:1–12:13', startCh: 10, startV: 1, form: 'apocalyptic', title: 'Conflito Espiritual, Tempo do Fim e Ressurreição', summary: 'Visão final sobre guerras históricas, grande tribulação e ressurreição dos mortos.' }
    ]
  },
  28: {
    structure: 'Drama conjugal profético (1–3) seguido por oráculos sobre o amor pactual de Deus e a infidelidade de Israel (4–14).',
    sections: [
      { range: 'Os 1:1–3:5', startCh: 1, startV: 1, form: 'narrative', title: 'O Casamento Simbólico de Oseias e Gômer', summary: 'Sinal vivo da infidelidade espiritual de Israel e do amor redentor que resgata a esposa.' },
      { range: 'Os 4:1–10:15', startCh: 4, startV: 1, form: 'prophecy_judgment', title: 'Processo Judicial (Rib) contra o Reino do Norte', summary: 'Acusação por falta de conhecimento de Deus ("misericórdia quero, e não sacrifício" — 6:6).' },
      { range: 'Os 11:1–14:9', startCh: 11, startV: 1, form: 'prophecy_salvation', title: 'Compaixão Paterna e Chamado ao Arrependimento', summary: 'Lamento amoroso de Deus por Efraim (cap. 11) e promessa final de cura da rebeldia.' }
    ]
  },
  29: {
    structure: 'Da praga histórica de gafanhotos (1–2) para o Dia do Senhor e o derramamento do Espírito (2–3).',
    sections: [
      { range: 'Jl 1:1–2:17', startCh: 1, startV: 1, form: 'prophecy_judgment', title: 'Praga de Gafanhotos e Chamado ao Jejum', summary: 'Convocação solene: "Rasgai o vosso coração, e não as vossas vestes".' },
      { range: 'Jl 2:18–32', startCh: 2, startV: 18, form: 'prophecy_salvation', title: 'Restauração das Colheitas e Derramamento do Espírito', summary: 'Promessa citada em Pentecostes (At 2:17–21) sobre o Espírito sobre toda a carne.' },
      { range: 'Jl 3:1–21', startCh: 3, startV: 1, form: 'apocalyptic', title: 'Juízo das Nações no Vale de Josafá', summary: 'Vindicação final do povo de Deus e bênção permanente em Sião.' }
    ]
  },
  30: {
    structure: 'Oito oráculos contra nações (1–2), sermões de justiça social (3–6) e cinco visões de juízo (7–9).',
    sections: [
      { range: 'Am 1:1–2:16', startCh: 1, startV: 1, form: 'prophecy_judgment', title: 'Oito Oráculos: Nações Vizinhas, Judá e Israel', summary: 'Clímax retórico ("por três transgressões e por quatro") atingindo o próprio Israel.' },
      { range: 'Am 3:1–6:14', startCh: 3, startV: 1, form: 'prophecy_judgment', title: 'Sermões contra a Opressão e o Culto Hipócrita', summary: 'Denúncia da injustiça contra os pobres: "Corra o juízo como as águas" (5:24).' },
      { range: 'Am 7:1–9:10', startCh: 7, startV: 1, form: 'apocalyptic', title: 'Cinco Visões Simbólicas (Prumo e Cesto de Frutos)', summary: 'Confronto com o sacerdote Amazias em Betel e anúncio da "fome de ouvir a palavra do Senhor".' },
      { range: 'Am 9:11–15', startCh: 9, startV: 11, form: 'prophecy_salvation', title: 'Restauração do Tabernáculo Caído de Davi', summary: 'Epílogo messiânico citado por Tiago no Concílio de Jerusalém (At 15:16).' }
    ]
  },
  31: {
    structure: 'Menor livro do AT (1 capítulo), composto como oráculo poético contra o orgulho de Edom.',
    sections: [
      { range: 'Ob 1:1–14', startCh: 1, startV: 1, form: 'prophecy_judgment', title: 'A Soberba de Edom e sua Traição contra Judá', summary: 'Condenação por exultar e saquear Jerusalém no dia da calamidade.' },
      { range: 'Ob 1:15–21', startCh: 1, startV: 15, form: 'prophecy_salvation', title: 'O Dia do Senhor sobre as Nações e o Reino de Deus', summary: 'Lei da retribuição ("como tu fizeste, assim se fará contigo") e triunfo de Sião.' }
    ]
  },
  32: {
    structure: 'Narrativa didático-profética em quatro capítulos paralelos (fuga, oração, pregação e lição).',
    sections: [
      { range: 'Jn 1:1–17', startCh: 1, startV: 1, form: 'narrative', title: 'Fuga para Társis e Tempestade no Mar', summary: 'Jonas foge da missão a Nínive, marinheiros pagãos temem a Deus e o grande peixe o engole.' },
      { range: 'Jn 2:1–10', startCh: 2, startV: 1, form: 'poetry', title: 'Salmo de Ação de Graças no Ventre do Peixe', summary: 'Oração poética tecida com citações dos Salmos: "Ao Senhor pertence a salvação".' },
      { range: 'Jn 3:1–10', startCh: 3, startV: 1, form: 'narrative', title: 'Pregação em Nínive e Arrependimento Geral', summary: 'Toda a cidade jejua e Deus suspende a destruição anunciada.' },
      { range: 'Jn 4:1–11', startCh: 4, startV: 1, form: 'narrative', title: 'A Planta e a Lição da Compaixão Divina', summary: 'Deus confronta a ira de Jonas revelando sua misericórdia pelas multidões.' }
    ]
  },
  33: {
    structure: 'Três ciclos alternando juízo e esperança (1–2, 3–5, 6–7), cada um iniciado por "Ouvi".',
    sections: [
      { range: 'Mq 1:1–2:13', startCh: 1, startV: 1, form: 'prophecy_judgment', title: 'Ciclo 1: Juízo sobre Samaria e Jerusalém', summary: 'Denúncia dos latifundiários opressores e promessa do Pastor que reúne o remanescente.' },
      { range: 'Mq 3:1–5:15', startCh: 3, startV: 1, form: 'prophecy_salvation', title: 'Ciclo 2: Líderes Corruptos e o Governante de Belém', summary: 'Contraste entre a queda de Sião e o nascimento do Messias em Belém Efrata (5:2).' },
      { range: 'Mq 6:1–7:20', startCh: 6, startV: 1, form: 'prophecy_salvation', title: 'Ciclo 3: Controvérsia do Senhor e Hino ao Perdão', summary: 'Síntese ética (6:8: justiça, misericórdia e humildade) e louvor ao Deus que perdoa (7:18–20).' }
    ]
  },
  34: {
    structure: 'Oráculo poético celebrando a justiça soberana de Deus na queda da cruel capital assíria Nínive.',
    sections: [
      { range: 'Na 1:1–15', startCh: 1, startV: 1, form: 'poetry', title: 'Hino Teofânico: O Senhor é Bom e Justo Juiz', summary: 'Acróstico parcial proclamando a santidade de Deus e boas-novas de paz a Judá.' },
      { range: 'Na 2:1–13', startCh: 2, startV: 1, form: 'prophecy_judgment', title: 'O Cerco e a Inundação de Nínive', summary: 'Descrição vívida do ataque militar e saque da "cova dos leões".' },
      { range: 'Na 3:1–19', startCh: 3, startV: 1, form: 'prophecy_judgment', title: 'Ai da Cidade Sanguinária: Queda Irreversível', summary: 'Comparação com a queda de Tebas (Nô-Amom) e ruína definitiva da Assíria.' }
    ]
  },
  35: {
    structure: 'Diálogo entre as perplexidades do profeta e as respostas de Deus (1–2), encerrado por um salmo litúrgico (3).',
    sections: [
      { range: 'Hc 1:1–2:1', startCh: 1, startV: 1, form: 'narrative', title: 'Dois Clamares de Habacuque sobre o Mal e a Babilônia', summary: 'Por que Deus tolera a injustiça em Judá e usa os cruéis caldeus como instrumento?' },
      { range: 'Hc 2:2–20', startCh: 2, startV: 2, form: 'prophecy_judgment', title: '"O Justo Viverá pela sua Fé" e os Cinco Ais', summary: 'Princípio fundamental da fé (2:4) seguido de cinco ais contra a opressão e idolatria.' },
      { range: 'Hc 3:1–19', startCh: 3, startV: 1, form: 'poetry', title: 'Oração de Habacuque: Alegria Inabalável em Deus', summary: 'Teofania poética e confissão clássica: "Ainda que a figueira não floresça... eu me alegrarei".' }
    ]
  },
  36: {
    structure: 'Do juízo universal e local no Dia do Senhor (1–2) para a purificação e cântico sobre Sião (3).',
    sections: [
      { range: 'Sf 1:1–18', startCh: 1, startV: 1, form: 'prophecy_judgment', title: 'O Grande Dia do Senhor sobre Judá', summary: 'Juízo contra a idolatria sincretista e a indiferença espiritual em Jerusalém.' },
      { range: 'Sf 2:1–3:8', startCh: 2, startV: 1, form: 'prophecy_judgment', title: 'Chamado à Humildade e Juízo sobre as Nações', summary: 'Exortação a buscar o Senhor e oráculos contra Filisteia, Moabe, Amom, Etiópia e Assíria.' },
      { range: 'Sf 3:9–20', startCh: 3, startV: 9, form: 'prophecy_salvation', title: 'Conversão dos Povos e Deus Exultando sobre Sião', summary: 'Purificação dos lábios das nações e promessa de que o Senhor se alegrará com cânticos.' }
    ]
  },
  37: {
    structure: 'Quatro mensagens proféticas datadas com precisão no 2º ano de Dario I (520 a.C.).',
    sections: [
      { range: 'Ag 1:1–15', startCh: 1, startV: 1, form: 'discourse', title: '1ª Mensagem (1º de Elul): Priorizar a Casa de Deus', summary: 'Repreensão por morarem em casas apaineladas enquanto o Templo jaz em ruínas.' },
      { range: 'Ag 2:1–9', startCh: 2, startV: 1, form: 'prophecy_salvation', title: '2ª Mensagem (21 de Tisri): A Glória Maior da Segunda Casa', summary: 'Encorajamento aos idosos: "A glória desta última casa será maior do que a da primeira".' },
      { range: 'Ag 2:10–19', startCh: 2, startV: 10, form: 'discourse', title: '3ª Mensagem (24 de Quisleu): Pureza e Bênção', summary: 'Consulta sacerdotal mostrando que a santidade não se transmite por contato, mas a impureza sim.' },
      { range: 'Ag 2:20–23', startCh: 2, startV: 20, form: 'prophecy_salvation', title: '4ª Mensagem (24 de Quisleu): Zorobabel como Anel de Selar', summary: 'Reafirmação da promessa messiânica sobre a linhagem de Davi.' }
    ]
  },
  38: {
    structure: 'Oito visões noturnas (1–6), ensino sobre jejuns (7–8) e dois grandes oráculos messiânicos (9–14).',
    sections: [
      { range: 'Zc 1:1–6:15', startCh: 1, startV: 1, form: 'apocalyptic', title: 'Chamado ao Retorno e Oito Visões Noturnas', summary: 'Visões dos cavaleiros, candelabro de ouro ("não por força nem por violência"), rolo e coroação de Josué.' },
      { range: 'Zc 7:1–8:23', startCh: 7, startV: 1, form: 'discourse', title: 'A Questão dos Jejuns e a Restauração de Jerusalém', summary: 'Deus exige justiça e misericórdia em lugar de jejuns formais e promete paz em Sião.' },
      { range: 'Zc 9:1–11:17', startCh: 9, startV: 1, form: 'prophecy_salvation', title: '1º Oráculo: O Rei Humilde e o Pastor Rejeitado', summary: 'Entrada no jumentinho (9:9) e venda do pastor por 30 moedas de prata (11:12).' },
      { range: 'Zc 12:1–14:21', startCh: 12, startV: 1, form: 'apocalyptic', title: '2º Oráculo: O Traspassado e o Reinado Universal do Senhor', summary: 'Pranto sobre aquele a quem traspassaram (12:10), fonte purificadora (13:1) e Dia do Senhor (14).' }
    ]
  },
  39: {
    structure: 'Estruturado em seis controvérsias dialógicas ("Vós dizeis... Mas o Senhor diz") fechando o Antigo Testamento.',
    sections: [
      { range: 'Ml 1:1–2:9', startCh: 1, startV: 1, form: 'prophecy_judgment', title: 'Disputas 1 e 2: Amor de Deus e Culto Profanado', summary: 'Repreensão aos sacerdotes que oferecem animais defeituosos no altar.' },
      { range: 'Ml 2:10–16', startCh: 2, startV: 10, form: 'parenesis', title: 'Disputa 3: Infidelidade Conjugal e Aliança do Casamento', summary: 'Condenação do divórcio leviano e da quebra da aliança com a mulher da mocidade.' },
      { range: 'Ml 2:17–3:12', startCh: 2, startV: 17, form: 'prophecy_judgment', title: 'Disputas 4 e 5: O Mensageiro da Aliança e os Dízimos', summary: 'Anúncio do precursor e desafio de fidelidade nos dízimos e ofertas.' },
      { range: 'Ml 3:13–4:6', startCh: 3, startV: 13, form: 'prophecy_salvation', title: 'Disputa 6: O Sol da Justiça e a Volta de Elias', summary: 'Distinção final entre justos e ímpios e promessa do precursor antes do Dia do Senhor.' }
    ]
  },
  40: {
    structure: 'Arquitetado em torno de cinco grandes blocos de discurso de Jesus intercalados por narrativas.',
    sections: [
      { range: 'Mt 1:1–4:25', startCh: 1, startV: 1, form: 'narrative', title: 'Genealogia Real, Infância, Batismo e Tentação', summary: 'Apresentação de Jesus como Filho de Davi, Filho de Abraão e Emanuel.' },
      { range: 'Mt 5:1–7:29', startCh: 5, startV: 1, form: 'discourse', title: '1º Discurso: O Sermão do Monte (Ética do Reino)', summary: 'Bem-aventuranças, cumprimento da Lei, Pai Nosso e os dois alicerces.' },
      { range: 'Mt 8:1–10:42', startCh: 8, startV: 1, form: 'discourse', title: 'Ciclo de Milagres e 2º Discurso: Missão dos Doze', summary: 'Autoridade sobre doenças, natureza e demônios e instruções missionárias (cap. 10).' },
      { range: 'Mt 11:1–13:52', startCh: 11, startV: 1, form: 'discourse', title: 'Rejeição Crescente e 3º Discurso: Parábolas do Reino', summary: 'Sete parábolas sobre os mistérios do Reino dos céus (cap. 13).' },
      { range: 'Mt 13:53–18:35', startCh: 13, startV: 53, form: 'discourse', title: 'Confissão de Pedro e 4º Discurso: Vida Comunitária', summary: 'Transfiguração e ensinamentos sobre humildade, disciplina e perdão (cap. 18).' },
      { range: 'Mt 19:1–25:46', startCh: 19, startV: 1, form: 'discourse', title: 'Jerusalém e 5º Discurso: Sermão Profético das Oliveiras', summary: 'Entrada triunfal, ais aos fariseus (cap. 23) e parábolas escatológicas (caps. 24–25).' },
      { range: 'Mt 26:1–28:20', startCh: 26, startV: 1, form: 'narrative', title: 'Paixão, Ressurreição e a Grande Comissão', summary: 'Crucificação, túmulo vazio e ordem de fazer discípulos de todas as nações.' }
    ]
  },
  41: {
    structure: 'Narrativa ágil dividida em duas metades pela confissão de Pedro em Cesareia de Filipe (8:27).',
    sections: [
      { range: 'Mc 1:1–3:35', startCh: 1, startV: 1, form: 'narrative', title: 'Início do Evangelho e Autoridade na Galileia', summary: 'Batismo, primeiras curas, controvérsias sobre o sábado e escolha dos Doze.' },
      { range: 'Mc 4:1–8:26', startCh: 4, startV: 1, form: 'narrative', title: 'Parábolas, Milagres Poderosos e Missão aos Gentios', summary: 'Tempestade acalmada, gadareno, filha de Jairo, multiplicações dos pães e cura em Decápolis.' },
      { range: 'Mc 8:27–10:52', startCh: 8, startV: 27, form: 'discourse', title: 'A Virada: Confissão de Pedro e Caminho da Cruz', summary: 'Três anúncios da Paixão, Transfiguração e ensino do Servo ("veio para servir" — 10:45).' },
      { range: 'Mc 11:1–13:37', startCh: 11, startV: 1, form: 'discourse', title: 'Ministério Final em Jerusalém e Discurso Escatológico', summary: 'Purificação do Templo, debates e apelo à vigilância (cap. 13).' },
      { range: 'Mc 14:1–16:20', startCh: 14, startV: 1, form: 'narrative', title: 'Paixão, Morte na Cruz e Ressurreição', summary: 'Getsêmani, julgamento, crucificação e proclamação do túmulo vazio.' }
    ]
  },
  42: {
    structure: 'Historiografia ordenada destacando a viagem prolongada a Jerusalém (9:51–19:27) e a graça aos marginalizados.',
    sections: [
      { range: 'Lc 1:1–2:52', startCh: 1, startV: 1, form: 'narrative', title: 'Prólogo e Narrativas da Infância de João e Jesus', summary: 'Cânticos proféticos (Magnificat, Benedictus, Nunc Dimittis), Belém e Jesus aos 12 anos.' },
      { range: 'Lc 3:1–4:13', startCh: 3, startV: 1, form: 'narrative', title: 'Preparação, Batismo, Genealogia Universal e Tentação', summary: 'Genealogia remontando até Adão (3:38) para destacar Cristo como Salvador de todos.' },
      { range: 'Lc 4:14–9:50', startCh: 4, startV: 14, form: 'narrative', title: 'Ministério na Galileia e Sermão da Planície', summary: 'Manifesto na sinagoga de Nazaré (4:18), curas, Naim e Transfiguração.' },
      { range: 'Lc 9:51–19:27', startCh: 9, startV: 51, form: 'discourse', title: 'A Grande Viagem a Jerusalém (Parábolas Exclusivas)', summary: 'Bom Samaritano, Filho Pródigo, Rico e Lázaro, Fariseu e Publicano e Zaqueu.' },
      { range: 'Lc 19:28–23:56', startCh: 19, startV: 28, form: 'narrative', title: 'Semana Final, Última Ceia e Crucificação', summary: 'Choro sobre Jerusalém, instituição da Ceia, julgamento diante de Herodes e perdão na cruz.' },
      { range: 'Lc 24:1–53', startCh: 24, startV: 1, form: 'narrative', title: 'Caminho de Emaús, Aparições e Ascensão', summary: 'Jesus explica as Escrituras aos dois discípulos e ascende abençoando os apóstolos.' }
    ]
  },
  43: {
    structure: 'Estruturado em Prólogo (1), Livro dos Sinais (2–12), Livro da Glória (13–20) e Epílogo (21).',
    sections: [
      { range: 'Jo 1:1–51', startCh: 1, startV: 1, form: 'doctrine', title: 'Prólogo do Logos Eterno e Primeiros Testemunhos', summary: 'O Verbo encarnado (1:1–18), testemunho de João Batista e chamado dos primeiros discípulos.' },
      { range: 'Jo 2:1–12:50', startCh: 2, startV: 1, form: 'narrative', title: 'O Livro dos Sinais (7 Milagres e Discursos "Eu Sou")', summary: 'Caná, Nicodemos, Samaritana, Betesda, Pão da Vida, cego de nascença e ressurreição de Lázaro.' },
      { range: 'Jo 13:1–17:26', startCh: 13, startV: 1, form: 'discourse', title: 'Livro da Glória (Parte A): Lava-Pés, Cenáculo e Oração Sacerdotal', summary: 'Novo mandamento, promessa do Consolador, Videira Verdadeira e oração pela unidade (cap. 17).' },
      { range: 'Jo 18:1–20:31', startCh: 18, startV: 1, form: 'narrative', title: 'Livro da Glória (Parte B): Paixão e Ressurreição', summary: 'Julgamento diante de Pilatos, cruz ("Está consumado"), Maria Madalena e Tomé.' },
      { range: 'Jo 21:1–25', startCh: 21, startV: 1, form: 'narrative', title: 'Epílogo no Mar de Tiberíades: Restauração de Pedro', summary: 'Pesca dos 153 peixes e tríplice comissão pastoral ("Apascenta as minhas ovelhas").' }
    ]
  },
  44: {
    structure: 'Segue o programa geográfico de At 1:8: Jerusalém (1–7), Judeia/Samaria (8–12) e Confins da Terra (13–28).',
    sections: [
      { range: 'At 1:1–2:47', startCh: 1, startV: 1, form: 'narrative', title: 'Ascensão, Pentecostes e Nascimento da Igreja', summary: 'Derramamento do Espírito Santo, sermão de Pedro e comunhão dos primeiros crentes.' },
      { range: 'At 3:1–8:3', startCh: 3, startV: 1, form: 'narrative', title: 'Testemunho em Jerusalém, Sinédrio e Martírio de Estêvão', summary: 'Expansão apostólica, escolha dos sete diáconos e discurso/martírio de Estêvão.' },
      { range: 'At 8:4–12:25', startCh: 8, startV: 4, form: 'narrative', title: 'Expansão para Samaria, Conversão de Saulo e Cornélio', summary: 'Filipe e o eunuco etíope, conversão no caminho de Damasco (cap. 9) e abertura aos gentios (cap. 10).' },
      { range: 'At 13:1–21:16', startCh: 13, startV: 1, form: 'narrative', title: 'As Três Viagens Missionárias de Paulo e Concílio de Jerusalém', summary: 'Igrejas na Ásia Menor, Concílio (cap. 15) e evangelização de Filipos, Tessalônica, Corinto e Éfeso.' },
      { range: 'At 21:17–28:31', startCh: 21, startV: 17, form: 'narrative', title: 'Prisão em Jerusalém, Defesas e Chegada a Roma', summary: 'Defesas diante de Félix, Festo e Agripa, naufrágio em Malta e pregação em Roma.' }
    ]
  },
  45: {
    structure: 'Tratado sistemático sobre o Evangelho (1–11) seguido por aplicação ética na vida cristã (12–16).',
    sections: [
      { range: 'Rm 1:1–17', startCh: 1, startV: 1, form: 'doctrine', title: 'Saudação e Tese Central: O Poder de Deus para Salvação', summary: 'O Evangelho revela a justiça de Deus pela fé ("o justo viverá pela fé").' },
      { range: 'Rm 1:18–3:20', startCh: 1, startV: 18, form: 'doctrine', title: 'Universalidade do Pecado (Gentios e Judeus)', summary: 'Demonstração de que toda a humanidade está debaixo do pecado e carece da glória de Deus.' },
      { range: 'Rm 3:21–5:21', startCh: 3, startV: 21, form: 'doctrine', title: 'Justificação pela Graça mediante a Fé', summary: 'Redenção em Cristo, exemplo de Abraão (cap. 4), paz com Deus e contraste Adão × Cristo.' },
      { range: 'Rm 6:1–8:39', startCh: 6, startV: 1, form: 'doctrine', title: 'Santificação, Liberdade da Lei e Vida no Espírito', summary: 'União com Cristo, conflito interior (cap. 7) e segurança inabalável no amor de Deus (cap. 8).' },
      { range: 'Rm 9:1–11:36', startCh: 9, startV: 1, form: 'doctrine', title: 'Soberania de Deus e o Futuro de Israel e dos Gentios', summary: 'Eleição, justiça pela fé, oliveira enxertada e doxologia da sabedoria divina.' },
      { range: 'Rm 12:1–16:27', startCh: 12, startV: 1, form: 'parenesis', title: 'Sacrifício Vivo, Autoridades, Amor e Saudações', summary: 'Ética comunitária, submissão civil, acolhimento aos fracos na fé e saudações finais.' }
    ]
  },
  46: {
    structure: 'Resposta pastoral sequencial às divisões relatadas (1–6) e às perguntas escritas da igreja (7–16).',
    sections: [
      { range: '1Co 1:1–4:21', startCh: 1, startV: 1, form: 'parenesis', title: 'Divisões Partidárias e a Sabedoria da Cruz', summary: 'Contraste entre a retórica humana e Cristo crucificado, poder e sabedoria de Deus.' },
      { range: '1Co 5:1–6:20', startCh: 5, startV: 1, form: 'parenesis', title: 'Disciplina Eclesiástica, Litígios e Pureza Sexual', summary: 'O corpo do crente como santuário do Espírito Santo glorificando a Deus.' },
      { range: '1Co 7:1–11:1', startCh: 7, startV: 1, form: 'parenesis', title: 'Casamento, Liberdade Cristã e Alimentos Sacrificados', summary: 'Princípio de abrir mão dos próprios direitos pelo amor ao irmão mais fraco.' },
      { range: '1Co 11:2–14:40', startCh: 11, startV: 2, form: 'doctrine', title: 'Ordem no Culto, Ceia do Senhor, Dons e o Hino ao Amor', summary: 'Dignidade na Ceia (cap. 11), corpo de Cristo (cap. 12), supremacia do amor (cap. 13) e edificação.' },
      { range: '1Co 15:1–16:24', startCh: 15, startV: 1, form: 'doctrine', title: 'A Ressurreição de Cristo e dos Mortos', summary: 'Fundamento histórico da ressurreição, corpo glorificado e coleta para Jerusalém.' }
    ]
  },
  47: {
    structure: 'Defesa emocional e teológica do ministério apostólico da Nova Aliança (1–7), coleta (8–9) e autoridade (10–13).',
    sections: [
      { range: '2Co 1:1–2:13', startCh: 1, startV: 1, form: 'narrative', title: 'Consolo nas Aflições e Integridade de Paulo', summary: 'Deus de toda consolação e perdão ao ofensor arrependido em Corinto.' },
      { range: '2Co 2:14–7:16', startCh: 2, startV: 14, form: 'doctrine', title: 'Glória do Ministério da Nova Aliança e Reconciliação', summary: 'Tesouro em vasos de barro (cap. 4) e embaixadores da reconciliação (5:17–21).' },
      { range: '2Co 8:1–9:15', startCh: 8, startV: 1, form: 'parenesis', title: 'Teologia da Generosidade e Coleta aos Santos', summary: 'Exemplo das igrejas da Macedônia e princípio de semear com alegria.' },
      { range: '2Co 10:1–13:13', startCh: 10, startV: 1, form: 'parenesis', title: 'Vindicação Apostólica: Poder Aperfeiçoado na Fraqueza', summary: 'Confronto com os "superapóstolos", espinho na carne e bênção apostólica final.' }
    ]
  },
  48: {
    structure: 'Carta de combate teológico: defesa pessoal (1–2), argumento doutrinário (3–4) e liberdade no Espírito (5–6).',
    sections: [
      { range: 'Gl 1:1–2:21', startCh: 1, startV: 1, form: 'narrative', title: 'Origem Divina do Evangelho e Confronto em Antioquia', summary: 'Nenhum outro evangelho, aprovação em Jerusalém e justificação pela fé (2:16).' },
      { range: 'Gl 3:1–4:31', startCh: 3, startV: 1, form: 'doctrine', title: 'Promessa a Abraão, Função da Lei e Filiação por Adoção', summary: 'A Lei como tutor até Cristo, herdeiros na plenitude dos tempos e alegoria de Sara e Agar.' },
      { range: 'Gl 5:1–6:18', startCh: 5, startV: 1, form: 'parenesis', title: 'Liberdade Cristã, Obras da Carne e Fruto do Espírito', summary: 'Andar pelo Espírito (5:16–25), levar as cargas uns dos outros e gloriar-se apenas na cruz.' }
    ]
  },
  49: {
    structure: 'Divisão simétrica perfeita: Riquezas em Cristo (caps. 1–3) e Andar digno da vocação (caps. 4–6).',
    sections: [
      { range: 'Ef 1:1–3:21', startCh: 1, startV: 1, form: 'doctrine', title: 'Bênçãos Espirituais, Graça e Unidade na Igreja', summary: 'Eleição e redenção (cap. 1), salvos pela graça (2:8–10) e judeus/gentios num só corpo.' },
      { range: 'Ef 4:1–5:21', startCh: 4, startV: 1, form: 'parenesis', title: 'Unidade do Corpo, Dons Ministeriais e Nova Humanidade', summary: 'Crescimento à estatura de Cristo, despojar o velho homem e encher-se do Espírito.' },
      { range: 'Ef 5:22–6:24', startCh: 5, startV: 22, form: 'parenesis', title: 'Relações Domésticas (Cristo e a Igreja) e Armadura de Deus', summary: 'Casamento como reflexo de Cristo e a Igreja e combate espiritual (6:10–18).' }
    ]
  },
  50: {
    structure: 'Epístola da alegria escrita da prisão, centrada no hino da humilhação e exaltação de Cristo (2:5–11).',
    sections: [
      { range: 'Fp 1:1–30', startCh: 1, startV: 1, form: 'narrative', title: 'Gratidão, Progresso do Evangelho na Prisão e "Viver é Cristo"', summary: 'As cadeias de Paulo avançam a missão; exortação a viver de modo digno do Evangelho.' },
      { range: 'Fp 2:1–30', startCh: 2, startV: 1, form: 'poetry', title: 'Hino Cristológico da Kenosis e Exemplos de Timóteo/Epafrodito', summary: 'Humilhação até a morte de cruz e exaltação suprema do nome de Jesus (2:5–11).' },
      { range: 'Fp 3:1–21', startCh: 3, startV: 1, form: 'doctrine', title: 'Justiça pela Fé em Cristo e Cidadania Celestial', summary: 'Renúncia aos privilégios religiosos antigos para ganhar Cristo e prosseguir para o alvo.' },
      { range: 'Fp 4:1–23', startCh: 4, startV: 1, form: 'parenesis', title: 'Alegria Permanente, Paz de Deus e Contentamento', summary: 'Não andar ansiosos, cultivar pensamentos nobres e "tudo posso naquele que me fortalece".' }
    ]
  },
  51: {
    structure: 'Supremacia cósmica de Cristo contra sincretismos (1–2) e vida ressurreta transformada (3–4).',
    sections: [
      { range: 'Cl 1:1–2:5', startCh: 1, startV: 1, form: 'poetry', title: 'Hino da Supremacia de Cristo na Criação e na Igreja', summary: 'Cristo como imagem do Deus invisível, Primogênito e plenitude da Divindade (1:15–20).' },
      { range: 'Cl 2:6–23', startCh: 2, startV: 6, form: 'doctrine', title: 'Plenitude em Cristo contra Filosofias e Legalismo', summary: 'A cédula de dívida cravada na cruz e liberdade de regras ascéticas humanas.' },
      { range: 'Cl 3:1–4:18', startCh: 3, startV: 1, form: 'parenesis', title: 'Buscar as Coisas do Alto e Vida Nova no Lar', summary: 'Revestir-se de compaixão e amor, deixar a Palavra de Cristo habitar ricamente e recomendações.' }
    ]
  },
  52: {
    structure: 'Encorajamento pastoral (1–3) e instruções sobre santidade e a volta de Cristo (4–5).',
    sections: [
      { range: '1Ts 1:1–3:13', startCh: 1, startV: 1, form: 'narrative', title: 'Fé Exemplar dos Tessalonicenses e Afeto Apostólico', summary: 'Conversão dos ídolos para servir ao Deus vivo e boas notícias trazidas por Timóteo.' },
      { range: '1Ts 4:1–12', startCh: 4, startV: 1, form: 'parenesis', title: 'Santificação Sexual, Amor Fraterno e Trabalho Honesto', summary: 'Viver de modo agradável a Deus e trabalhar tranquilamente com as próprias mãos.' },
      { range: '1Ts 4:13–5:28', startCh: 4, startV: 13, form: 'apocalyptic', title: 'A Vinda do Senhor, Ressurreição e Vigilância', summary: 'Consolo sobre os que dormem em Cristo (4:13–18) e filhos da luz aguardando o Dia do Senhor.' }
    ]
  },
  53: {
    structure: 'Consolo na perseguição (1), esclarecimento escatológico (2) e disciplina contra a ociosidade (3).',
    sections: [
      { range: '2Ts 1:1–12', startCh: 1, startV: 1, form: 'doctrine', title: 'Perseverança nas Tribulações e Justiça na Vinda de Cristo', summary: 'Crescimento da fé e alívio prometido na revelação gloriosa do Senhor Jesus.' },
      { range: '2Ts 2:1–17', startCh: 2, startV: 1, form: 'apocalyptic', title: 'A Apostasia e o Homem da Iniquidade', summary: 'Correção de alarmes falsos: eventos que precedem o Dia do Senhor e firmeza na verdade.' },
      { range: '2Ts 3:1–18', startCh: 3, startV: 1, form: 'parenesis', title: 'Pedido de Oração e Ordem contra a Ociosidade', summary: 'Exemplo trabalhador de Paulo ("quem não quer trabalhar, também não coma").' }
    ]
  },
  54: {
    structure: 'Manual pastoral para Timóteo ordenar a doutrina, a adoração e a liderança da igreja em Éfeso.',
    sections: [
      { range: '1Tm 1:1–20', startCh: 1, startV: 1, form: 'parenesis', title: 'Combate aos Falsos Mestres e Testemunho da Graça', summary: 'A sã doutrina centrada no amor e Paulo como exemplo supremo da paciência de Cristo.' },
      { range: '1Tm 2:1–3:16', startCh: 2, startV: 1, form: 'parenesis', title: 'Oração Pública, Qualificações de Presbíteros e Diáconos', summary: 'Um só Mediador (2:5), requisitos de caráter para líderes e hino do mistério da piedade (3:16).' },
      { range: '1Tm 4:1–5:25', startCh: 4, startV: 1, form: 'parenesis', title: 'Fidelidade Ministerial e Cuidado com Grupos na Igreja', summary: 'Exercício na piedade, exemplo na juventude e cuidado pastoral com idosos e viúvas.' },
      { range: '1Tm 6:1–21', startCh: 6, startV: 1, form: 'parenesis', title: 'Contentamento, Perigo da Avareza e Bom Combate da Fé', summary: 'Piedade com contentamento como grande ganho e guarda do depósito confiado.' }
    ]
  },
  55: {
    structure: 'Testamento espiritual final de Paulo antes do martírio em Roma, chamando Timóteo à fidelidade.',
    sections: [
      { range: '2Tm 1:1–2:26', startCh: 1, startV: 1, form: 'parenesis', title: 'Não se Envergonhar do Evangelho e Perseverar como Soldado', summary: 'Reavivar o dom de Deus, sofrer pelo Evangelho e manejar bem a palavra da verdade (2:15).' },
      { range: '2Tm 3:1–17', startCh: 3, startV: 1, form: 'doctrine', title: 'Tempos Difíceis e a Suficiência das Escrituras Inspiradas', summary: 'Toda Escritura é inspirada por Deus (theopneustos) e útil para equipar o servo de Deus.' },
      { range: '2Tm 4:1–22', startCh: 4, startV: 1, form: 'narrative', title: 'Prega a Palavra e Despedida Final ("Combati o Bom Combate")', summary: 'Solene encargo ministerial e palavras finais de vitória aguardando a coroa da justiça.' }
    ]
  },
  56: {
    structure: 'Organização das igrejas em Creta (1) e vínculo inseparável entre sã doutrina e boas obras (2–3).',
    sections: [
      { range: 'Tt 1:1–16', startCh: 1, startV: 1, form: 'parenesis', title: 'Constituição de Presbíteros e Silenciamento de Falsos Mestres', summary: 'Perfil moral dos líderes locais em Creta para refutar os insubordinados.' },
      { range: 'Tt 2:1–15', startCh: 2, startV: 1, form: 'doctrine', title: 'Conduta por Faixas Etárias e a Graça Educadora', summary: 'A graça de Deus manifestou-se salvando e educando para viver com sobriedade e piedade (2:11–14).' },
      { range: 'Tt 3:1–15', startCh: 3, startV: 1, form: 'doctrine', title: 'Regeneração pelo Espírito e Zelo pelas Boas Obras', summary: 'Salvos não por obras de justiça, mas pelo lavar regenerador e renovador do Espírito (3:5).' }
    ]
  },
  57: {
    structure: 'Bilhete pessoal modelo de intercessão cristã e reconciliação fraterna.',
    sections: [
      { range: 'Fm 1:1–7', startCh: 1, startV: 1, form: 'narrative', title: 'Saudação e Ação de Graças pelo Amor de Filemom', summary: 'Elogio à fé e ao amor de Filemom que reanima o coração dos santos.' },
      { range: 'Fm 1:8–21', startCh: 1, startV: 8, form: 'parenesis', title: 'Apelo em Favor de Onésimo: Não mais Escravo, mas Irmão', summary: 'Paulo assume qualquer dívida de Onésimo e pede que seja recebido como ao próprio apóstolo.' },
      { range: 'Fm 1:22–25', startCh: 1, startV: 22, form: 'narrative', title: 'Pedido de Hospedagem e Bênção Final', summary: 'Esperança de libertação mediante as orações da igreja doméstica.' }
    ]
  },
  58: {
    structure: 'Sermão escrito alternando exposição da supremacia de Cristo (1–10) com cinco advertências solenes e fé (11–13).',
    sections: [
      { range: 'Hb 1:1–2:18', startCh: 1, startV: 1, form: 'doctrine', title: 'Cristo Superior aos Profetas e aos Anjos', summary: 'O Filho como resplendor da glória de Deus que assumiu nossa humanidade para nos socorrer.' },
      { range: 'Hb 3:1–4:16', startCh: 3, startV: 1, form: 'discourse', title: 'Superior a Moisés e o Descanso Sabático de Deus', summary: 'Advertência contra endurecer o coração e acesso confiado ao trono da graça (4:16).' },
      { range: 'Hb 5:1–7:28', startCh: 5, startV: 1, form: 'doctrine', title: 'Sumo Sacerdote Eterno segundo a Ordem de Melquisedeque', summary: 'Chamado à maturidade espiritual e superioridade do sacerdócio eterno de Jesus.' },
      { range: 'Hb 8:1–10:18', startCh: 8, startV: 1, form: 'doctrine', title: 'Nova Aliança, Santuário Celestial e Sacrifício Único', summary: 'O sangue de Cristo purifica a consciência de uma vez por todas, cumprindo as sombras da Lei.' },
      { range: 'Hb 10:19–13:25', startCh: 10, startV: 19, form: 'parenesis', title: 'Galeria dos Heróis da Fé (Cap. 11) e Perseverança', summary: 'Correr com perseverança olhando para Jesus, Autor e Consumador da fé (12:2).' }
    ]
  },
  59: {
    structure: 'Sabedoria prática do Novo Testamento em cinco capítulos sobre provações, fé operosa, língua e oração.',
    sections: [
      { range: 'Tg 1:1–27', startCh: 1, startV: 1, form: 'wisdom', title: 'Alegria nas Provações e Praticantes da Palavra', summary: 'Pedir sabedoria com fé e não ser apenas ouvinte esquecido, mas praticante.' },
      { range: 'Tg 2:1–26', startCh: 2, startV: 1, form: 'doctrine', title: 'Contra a Acepção de Pessoas e Fé com Obras', summary: 'A fé viva manifesta-se necessariamente em obras de obediência e misericórdia.' },
      { range: 'Tg 3:1–4:12', startCh: 3, startV: 1, form: 'wisdom', title: 'O Domínio da Língua, Sabedoria do Alto e Humildade', summary: 'Contraste entre a sabedoria terrena e a do alto; sujeitar-se a Deus e resistir ao diabo.' },
      { range: 'Tg 4:13–5:20', startCh: 4, startV: 13, form: 'parenesis', title: 'Planos sob a Vontade de Deus, Paciência e Poder da Oração', summary: 'Advertência aos ricos opressores, paciência até a vinda do Senhor e oração da fé.' }
    ]
  },
  60: {
    structure: 'Encorajamento aos peregrinos dispersos: identidade gloriosa (1–2:10), testemunho no sofrimento (2:11–4:11) e esperança (4:12–5:14).',
    sections: [
      { range: '1Pe 1:1–2:10', startCh: 1, startV: 1, form: 'doctrine', title: 'Nova Vida, Pedra Viva e Sacerdócio Real', summary: 'Herança incorruptível, santidade e identidade do povo de Deus como nação santa.' },
      { range: '1Pe 2:11–3:12', startCh: 2, startV: 11, form: 'parenesis', title: 'Conduta Exemplar entre os Gentios e no Lar', summary: 'Submissão cidadã, exemplo de Cristo ao sofrer injustamente e harmonia conjugal.' },
      { range: '1Pe 3:13–4:19', startCh: 3, startV: 13, form: 'parenesis', title: 'Sofrer por Causa da Justiça e Mente de Cristo', summary: 'Estar sempre preparado para responder pela razão da esperança com mansidão (3:15).' },
      { range: '1Pe 5:1–14', startCh: 5, startV: 1, form: 'parenesis', title: 'Pastoreio Voluntário, Humildade e Firmeza na Graça', summary: 'Conselhos aos presbíteros, lançar sobre Deus toda ansiedade e vigilância sóbria.' }
    ]
  },
  61: {
    structure: 'Crescimento na graça (1), denúncia de falsos mestres (2) e certeza da vinda do Dia do Senhor (3).',
    sections: [
      { range: '2Pe 1:1–21', startCh: 1, startV: 1, form: 'doctrine', title: 'Virtudes Cristãs e a Palavra Profética Confirmada', summary: 'Testemunho ocular da Transfiguração e inspiração das Escrituras pelo Espírito Santo.' },
      { range: '2Pe 2:1–22', startCh: 2, startV: 1, form: 'prophecy_judgment', title: 'Retrato e Juízo Certo dos Falsos Mestres', summary: 'Exemplos históricos de juízo (anjos caídos, Dilúvio, Sodoma) e alerta contra a libertinagem.' },
      { range: '2Pe 3:1–18', startCh: 3, startV: 1, form: 'apocalyptic', title: 'A Paciência de Deus, o Dia do Senhor e Novos Céus', summary: 'Resposta aos escarnecedores e chamado a crescer na graça e no conhecimento de Cristo.' }
    ]
  },
  62: {
    structure: 'Testes cíclicos da comunhão com Deus (luz, obediência, amor fraternal e fé no Filho de Deus).',
    sections: [
      { range: '1Jo 1:1–2:2', startCh: 1, startV: 1, form: 'doctrine', title: 'O Verbo da Vida, Andar na Luz e Cristo nosso Advogado', summary: 'Comunhão apostólica, confissão de pecados e propiciação pelos nossos pecados.' },
      { range: '1Jo 2:3–29', startCh: 2, startV: 3, form: 'parenesis', title: 'Guardar os Mandamentos, Não Amar o Mundo e os Anticristos', summary: 'O novo mandamento do amor e permanência na unção da verdade.' },
      { range: '1Jo 3:1–4:6', startCh: 3, startV: 1, form: 'doctrine', title: 'Filhos de Deus, Amor em Ação e Discernimento dos Espíritos', summary: 'Prova de que passamos da morte para a vida pelo amor prático aos irmãos.' },
      { range: '1Jo 4:7–5:21', startCh: 4, startV: 7, form: 'doctrine', title: 'Deus é Amor e Certeza da Vida Eterna no Filho', summary: 'O amor perfeito lança fora o medo e testemunho de Deus acerca de Jesus Cristo (5:11–13).' }
    ]
  },
  63: {
    structure: 'Carta breve equilibrando verdade doutrinária e amor prático diante de mestres itinerantes enganadores.',
    sections: [
      { range: '2Jo 1:1–6', startCh: 1, startV: 1, form: 'parenesis', title: 'Andar na Verdade e no Mandamento do Amor', summary: 'Alegria do presbítero ao ver os filhos andando na verdade desde o princípio.' },
      { range: '2Jo 1:7–13', startCh: 1, startV: 7, form: 'doctrine', title: 'Vigilância contra os que Negam a Encarnação de Cristo', summary: 'Não dar apoio missionário nem hospedagem doutrinária aos enganadores.' }
    ]
  },
  64: {
    structure: 'Contraste pessoal entre a hospitalidade fiel de Gaio/Demétrio e a arrogância de Diótrefes.',
    sections: [
      { range: '3Jo 1:1–8', startCh: 1, startV: 1, form: 'narrative', title: 'Elogio à Hospitalidade Fiel de Gaio', summary: 'Apoiar os obreiros itinerantes torna a igreja cooperadora da verdade.' },
      { range: '3Jo 1:9–15', startCh: 1, startV: 9, form: 'parenesis', title: 'O Mau Exemplo de Diótrefes e o Bom Testemunho de Demétrio', summary: 'Exortação a imitar não o mal, mas o bem, pois quem pratica o bem procede de Deus.' }
    ]
  },
  65: {
    structure: 'Epístola urgente exortando a batalhar pela fé (1–4), exemplos de juízo (5–16) e perseverança (17–25).',
    sections: [
      { range: 'Jd 1:1–4', startCh: 1, startV: 1, form: 'parenesis', title: 'Chamado a Batalhar pela Fé Entregue aos Santos', summary: 'Alerta contra homens ímpios que transformam a graça de Deus em libertinagem.' },
      { range: 'Jd 1:5–16', startCh: 1, startV: 5, form: 'prophecy_judgment', title: 'Tríades Históricas de Apostasia e Juízo', summary: 'Exemplos de Israel no deserto, anjos rebeldes, Sodoma, Caim, Balaão e Corá.' },
      { range: 'Jd 1:17–25', startCh: 1, startV: 17, form: 'poetry', title: 'Edificação na Fé, Misericórdia e Doxologia Suprema', summary: 'Conservar-se no amor de Deus e louvor àquele que é poderoso para nos guardar de tropeçar.' }
    ]
  },
  66: {
    structure: 'Revelação apocalíptica em séries setenárias (7 cartas, 7 selos, 7 trombetas, 7 taças) até a Nova Criação.',
    sections: [
      { range: 'Ap 1:1–20', startCh: 1, startV: 1, form: 'apocalyptic', title: 'Prólogo e Visão do Cristo Glorificado em Patmos', summary: 'O Filho do Homem entre os sete candeeiros de ouro com as chaves da morte e do Hades.' },
      { range: 'Ap 2:1–3:22', startCh: 2, startV: 1, form: 'discourse', title: 'As Sete Cartas às Igrejas da Ásia', summary: 'Diagnóstico espiritual, chamadas ao arrependimento e promessas aos vencedores.' },
      { range: 'Ap 4:1–5:14', startCh: 4, startV: 1, form: 'apocalyptic', title: 'Liturgia do Trono Celestial e o Cordeiro Digno', summary: 'Adoração ao Criador e ao Cordeiro imolado que abre o livro selado com sete selos.' },
      { range: 'Ap 6:1–8:5', startCh: 6, startV: 1, form: 'apocalyptic', title: 'Os Sete Selos e a Multidão Vestida de Branco', summary: 'Quatro cavaleiros, mártires sob o altar, selamento dos 144 mil e silêncio no céu.' },
      { range: 'Ap 8:6–11:19', startCh: 8, startV: 6, form: 'apocalyptic', title: 'As Sete Trombetas e as Duas Testemunhas', summary: 'Advertências de juízo, o livrinho doce e amargo e proclamação do Reino de Cristo (11:15).' },
      { range: 'Ap 12:1–16:21', startCh: 12, startV: 1, form: 'apocalyptic', title: 'O Grande Conflito (Mulher, Dragão, Bestas) e as Sete Taças', summary: 'Vitória pelo sangue do Cordeiro (12:11), marca da besta (cap. 13) e consumação da ira divina.' },
      { range: 'Ap 17:1–22:21', startCh: 17, startV: 1, form: 'apocalyptic', title: 'Queda de Babilônia, Bodas do Cordeiro e Nova Jerusalém', summary: 'Triunfo do Rei dos Reis (cap. 19), Milênio, Trono Branco (cap. 20) e Novos Céus e Nova Terra.' }
    ]
  }
};

export function getLiteraryDivisionsForBook(bookId) {
  const b = Number(bookId) || 0;
  const entry = CANON_LITERARY_DIVISIONS[b] || null;
  if (!entry) return null;
  return {
    book: b,
    structure: entry.structure,
    sections: entry.sections.map((sec) => {
      const meta = LITERARY_FORM_META[sec.form] || LITERARY_FORM_META.narrative;
      return {
        ...sec,
        formLabel: meta.label,
        formColor: meta.color
      };
    })
  };
}

/**
 * Catálogo puro de Alianças e Promessas (Fase 3, lote F3-5,
 * 19/12/2026): as 6 grandes alianças da progressão bíblica
 * (Adâmica, Noética, Abraâmica, Mosaica, Davídica e Nova
 * Aliança) + alianças secundárias/pessoais e renovações.
 * Referências, mediador e sinal são Fato (texto bíblico);
 * a classificação condicional/incondicional é Modelo
 * (leitura teológica tradicional, declarada na tela).
 * Nenhum texto bíblico embutido — a leitura vem da Bíblia
 * escolhida pelo usuário.
 *
 * Item: { id, group: 'grande'|'outra', order, title, color,
 *   classification, mediator, beneficiary, sign, summary,
 *   promises: [...], keyRefs: [{book,chapter,startVerse,
 *   endVerse,label}], ntEchoes: [refs], personQuery,
 *   prophecyTerms: [...] }
 */

function ref(book, chapter, startVerse, endVerse, label) {
  return { book, chapter, startVerse, endVerse: endVerse || startVerse, label };
}

function item(cfg) {
  return Object.freeze({
    ...cfg,
    promises: Object.freeze(cfg.promises || []),
    keyRefs: Object.freeze(cfg.keyRefs || []),
    ntEchoes: Object.freeze(cfg.ntEchoes || []),
    prophecyTerms: Object.freeze(cfg.prophecyTerms || [])
  });
}

export const COVENANTS = Object.freeze([
  item({
    id: 'adamica', group: 'grande', order: 1, title: 'Aliança Adâmica (Protoevangelho)',
    color: '#7b4a21', classification: 'Promessa / incondicional (Modelo)',
    mediator: 'Adão (representante da humanidade)', beneficiary: 'Humanidade e a criação',
    sign: 'Sem sinal físico; o sinal é a própria promessa da descendência',
    summary: 'Após a queda, Deus anuncia inimizade entre a serpente e a mulher e promete que a descendência dela esmagará a cabeça da serpente — primeira promessa de redenção.',
    promises: ['Descendência da mulher fere a cabeça da serpente (Gn 3:15)',
      'Maldição sobre a serpente e o solo, mas a história não termina em juízo',
      'Deus veste Adão e Eva antes de expulsá-los do jardim (Gn 3:21)'],
    keyRefs: [ref(1, 1, 26, 28, 'Gn 1:26–28'), ref(1, 2, 15, 17, 'Gn 2:15–17'),
      ref(1, 3, 14, 19, 'Gn 3:14–19'), ref(1, 3, 15, 15, 'Gn 3:15')],
    ntEchoes: [ref(45, 5, 12, 21, 'Rm 5:12–21'), ref(46, 15, 21, 22, '1Co 15:21–22'),
      ref(66, 12, 9, 11, 'Ap 12:9–11')],
    personQuery: 'Adão', prophecyTerms: ['descendência da mulher', 'serpente', 'protoevangelho']
  }),
  item({
    id: 'noetica', group: 'grande', order: 2, title: 'Aliança Noética',
    color: '#0097a7', classification: 'Incondicional / promessa universal (Modelo)',
    mediator: 'Noé', beneficiary: 'Toda a humanidade e todo ser vivente',
    sign: 'Arco-íris nas nuvens',
    summary: 'Depois do dilúvio, Deus promete nunca mais destruir a terra com águas e firma a estabilidade das estações com toda a criação.',
    promises: ['Nunca mais dilúvio para destruir a terra (Gn 9:11)',
      'Semeadura e colheita, frio e calor, dia e noite não cessarão (Gn 8:22)',
      'Bênção de frutificar e encher a terra renovada (Gn 9:1)'],
    keyRefs: [ref(1, 6, 17, 18, 'Gn 6:17–18'), ref(1, 8, 20, 22, 'Gn 8:20–22'),
      ref(1, 9, 1, 17, 'Gn 9:1–17')],
    ntEchoes: [ref(60, 3, 20, 21, '1Pe 3:20–21'), ref(61, 3, 6, 7, '2Pe 3:6–7')],
    personQuery: 'Noé', prophecyTerms: ['arco-íris', 'dilúvio', 'noé']
  }),
  item({
    id: 'abraamica', group: 'grande', order: 3, title: 'Aliança Abraâmica',
    color: '#b45309', classification: 'Promessa / incondicional (Modelo)',
    mediator: 'Abraão', beneficiary: 'Abraão, sua descendência e, nela, todas as famílias da terra',
    sign: 'Circuncisão',
    summary: 'Deus promete a Abraão terra, descendência incontável e bênção para todas as nações; em Gn 15 Deus passa sozinho entre as partes, assumindo o compromisso.',
    promises: ['Terra prometida à descendência (Gn 15:18–21)',
      'Descendência como as estrelas do céu (Gn 15:5)',
      'Em ti serão benditas todas as famílias da terra (Gn 12:3)',
      'Pai de muitas nações; reis sairão de ti (Gn 17:4–6)'],
    keyRefs: [ref(1, 12, 1, 3, 'Gn 12:1–3'), ref(1, 15, 1, 21, 'Gn 15:1–21'),
      ref(1, 17, 1, 14, 'Gn 17:1–14'), ref(1, 22, 15, 18, 'Gn 22:15–18')],
    ntEchoes: [ref(48, 3, 6, 16, 'Gl 3:6–16'), ref(45, 4, 13, 25, 'Rm 4:13–25'),
      ref(58, 6, 13, 20, 'Hb 6:13–20')],
    personQuery: 'Abraão', prophecyTerms: ['abraão', 'descendência', 'terra prometida', 'bênção às nações']
  }),
  item({
    id: 'mosaica', group: 'grande', order: 4, title: 'Aliança Mosaica (Sinaítica)',
    color: '#1457d9', classification: 'Condicional / bilateral (Modelo)',
    mediator: 'Moisés', beneficiary: 'Israel como reino de sacerdotes e nação santa',
    sign: 'Sábado (Êx 31:13) e o sangue aspergido sobre o povo (Êx 24:8)',
    summary: 'No Sinai, Israel recebe a Lei e se compromete a obedecer; bênçãos pela obediência e maldições pela desobediência marcam os termos, renovados nas planícies de Moabe.',
    promises: ['Reino de sacerdotes e nação santa, se obedecer (Êx 19:5–6)',
      'Bênçãos na terra pela obediência (Dt 28:1–14)',
      'Deus habita no meio do povo (Êx 25:8; Lv 26:11–12)',
      'Profeta como Moisés será levantado (Dt 18:15–18)'],
    keyRefs: [ref(2, 19, 3, 8, 'Êx 19:3–8'), ref(2, 20, 1, 17, 'Êx 20:1–17'),
      ref(2, 24, 1, 11, 'Êx 24:1–11'), ref(5, 29, 10, 15, 'Dt 29:10–15 (Moabe)')],
    ntEchoes: [ref(48, 3, 19, 25, 'Gl 3:19–25'), ref(58, 8, 6, 13, 'Hb 8:6–13'),
      ref(44, 3, 22, 26, 'At 3:22–26')],
    personQuery: 'Moisés', prophecyTerms: ['sinai', 'lei', 'profeta como moisés', 'sábado']
  }),
  item({
    id: 'davidica', group: 'grande', order: 5, title: 'Aliança Davídica',
    color: '#7b2cbf', classification: 'Promessa / incondicional com disciplina (Modelo)',
    mediator: 'Davi', beneficiary: 'A casa de Davi e o reino de Israel',
    sign: 'Sem sinal físico; o trono estabelecido para sempre é o penhor',
    summary: 'Deus promete a Davi casa, reino e trono estabelecidos para sempre; o filho que pecar será disciplinado, mas a misericórdia não se apartará como se apartou de Saul.',
    promises: ['Casa e reino firmados para sempre (2Sm 7:16)',
      'O descendente edificará casa ao nome de Deus (2Sm 7:13)',
      'Disciplina sem retirada da misericórdia (2Sm 7:14–15)',
      'Trono como o sol e a lua diante de Deus (Sl 89:35–37)'],
    keyRefs: [ref(10, 7, 8, 16, '2Sm 7:8–16'), ref(19, 89, 20, 37, 'Sl 89:20–37'),
      ref(23, 9, 6, 7, 'Is 9:6–7'), ref(24, 23, 5, 6, 'Jr 23:5–6')],
    ntEchoes: [ref(42, 1, 32, 33, 'Lc 1:32–33'), ref(44, 2, 29, 36, 'At 2:29–36'),
      ref(66, 22, 16, 16, 'Ap 22:16')],
    personQuery: 'Davi', prophecyTerms: ['davi', 'trono', 'renovo', 'filho de davi']
  }),
  item({
    id: 'nova', group: 'grande', order: 6, title: 'Nova Aliança',
    color: '#d92323', classification: 'Promessa / incondicional (Modelo)',
    mediator: 'Jesus, mediador da nova aliança (Hb 9:15)',
    beneficiary: 'A casa de Israel e a casa de Judá — e todos os que creem',
    sign: 'Cálice da nova aliança no sangue de Jesus (Lc 22:20); o Espírito no coração (Ez 36:27)',
    summary: 'Anunciada por Jeremias e Ezequiel: lei escrita no coração, conhecimento de Deus para todos, perdão definitivo dos pecados e Espírito novo — inaugurada na última ceia.',
    promises: ['Lei no interior, escrita no coração (Jr 31:33)',
      'Todos conhecerão o Senhor, do menor ao maior (Jr 31:34)',
      'Perdão completo: dos pecados não me lembrarei mais (Jr 31:34)',
      'Coração novo e Espírito novo (Ez 36:26–27)'],
    keyRefs: [ref(24, 31, 31, 34, 'Jr 31:31–34'), ref(26, 36, 24, 28, 'Ez 36:24–28'),
      ref(42, 22, 19, 20, 'Lc 22:19–20'), ref(58, 8, 8, 12, 'Hb 8:8–12')],
    ntEchoes: [ref(47, 3, 6, 18, '2Co 3:6–18'), ref(58, 10, 14, 18, 'Hb 10:14–18'),
      ref(46, 11, 23, 26, '1Co 11:23–26')],
    personQuery: 'Jesus', prophecyTerms: ['nova aliança', 'coração novo', 'perdão dos pecados', 'espírito novo']
  }),
  // ---- Outras alianças e renovações ----
  item({
    id: 'sal', group: 'outra', order: 7, title: 'Aliança do Sal',
    color: '#64748b', classification: 'Perpétua (Modelo)',
    mediator: 'Arão e seus filhos', beneficiary: 'O sacerdócio levítico e a casa de Davi',
    sign: 'Sal — símbolo de permanência e incorruptibilidade',
    summary: 'As porções sagradas são dadas a Arão e sua descendência como aliança de sal para sempre; Abias lembra o mesmo termo para o reino dado a Davi.',
    promises: ['Porções sagradas como estatuto perpétuo (Nm 18:19)'],
    keyRefs: [ref(4, 18, 19, 19, 'Nm 18:19'), ref(14, 13, 5, 5, '2Cr 13:5')],
    ntEchoes: [ref(40, 5, 13, 13, 'Mt 5:13')],
    personQuery: 'Arão', prophecyTerms: ['sal', 'sacerdócio']
  }),
  item({
    id: 'levi', group: 'outra', order: 8, title: 'Aliança com Levi',
    color: '#0d9488', classification: 'Condicional, violada pelos sacerdotes (Modelo)',
    mediator: 'Levi', beneficiary: 'A tribo de Levi e o povo ensinado por ela',
    sign: 'Vida e paz; temor reverente diante do nome de Deus',
    summary: 'Malaquias lembra a aliança de vida e paz com Levi, mestre fiel da verdade, para acusar os sacerdotes que a corromperam.',
    promises: ['Vida e paz para quem teme o nome (Ml 2:5)',
      'Lei da verdade na boca, muitos afastados da iniquidade (Ml 2:6)'],
    keyRefs: [ref(39, 2, 4, 9, 'Ml 2:4–9'), ref(5, 33, 8, 11, 'Dt 33:8–11')],
    ntEchoes: [ref(58, 7, 11, 17, 'Hb 7:11–17')],
    personQuery: 'Levi', prophecyTerms: ['levi', 'sacerdote', 'mensageiro']
  }),
  item({
    id: 'fineias', group: 'outra', order: 9, title: 'Aliança com Fineias',
    color: '#1e9e3a', classification: 'Promessa por zelo (Modelo)',
    mediator: 'Fineias, filho de Eleazar', beneficiary: 'Fineias e sua descendência sacerdotal',
    sign: 'Sacerdócio perpétuo para sua descendência',
    summary: 'Pelo zelo que deteve a praga em Baal-Peor, Deus concede a Fineias aliança de paz e sacerdócio perpétuo.',
    promises: ['Aliança de paz (Nm 25:12)', 'Sacerdócio perpétuo à descendência (Nm 25:13)'],
    keyRefs: [ref(4, 25, 10, 13, 'Nm 25:10–13'), ref(19, 106, 30, 31, 'Sl 106:30–31')],
    ntEchoes: [],
    personQuery: 'Fineias', prophecyTerms: ['fineias', 'sacerdócio perpétuo']
  }),
  item({
    id: 'jonatas-davi', group: 'outra', order: 10, title: 'Aliança de Jônatas e Davi',
    color: '#ee6c00', classification: 'Pessoal / lealdade (Modelo)',
    mediator: 'Jônatas e Davi', beneficiary: 'Davi, Jônatas e suas casas',
    sign: 'Manto, armadura, espada, arco e cinto dados a Davi (1Sm 18:4)',
    summary: 'Jônatas ama Davi como a própria alma e firma aliança de lealdade, protegendo-o de Saul e pedindo misericórdia para sua casa.',
    promises: ['Lealdade mútua e proteção (1Sm 20:12–17)',
      'Misericórdia para a casa de Jônatas (1Sm 20:14–15; cumprida em 2Sm 9)'],
    keyRefs: [ref(9, 18, 1, 4, '1Sm 18:1–4'), ref(9, 20, 12, 17, '1Sm 20:12–17'),
      ref(9, 23, 16, 18, '1Sm 23:16–18')],
    ntEchoes: [],
    personQuery: 'Jônatas', prophecyTerms: ['jônatas', 'lealdade']
  }),
  item({
    id: 'josue-siquem', group: 'outra', order: 11, title: 'Renovação em Siquém (Josué)',
    color: '#3a4452', classification: 'Renovação condicional (Modelo)',
    mediator: 'Josué', beneficiary: 'Israel reunido em Siquém',
    sign: 'Grande pedra erguida junto ao carvalho como testemunha',
    summary: 'Josué recapitula a história da graça e o povo escolhe servir ao Senhor; estatutos e pedra-testemunha selam a renovação.',
    promises: ['Eu e a minha casa serviremos ao Senhor (Js 24:15)',
      'O povo se compromete a servir e obedecer (Js 24:24)'],
    keyRefs: [ref(6, 24, 14, 27, 'Js 24:14–27')],
    ntEchoes: [],
    personQuery: 'Josué', prophecyTerms: ['siquém', 'josué']
  }),
  item({
    id: 'josias-neemias', group: 'outra', order: 12, title: 'Renovações de Josias e Neemias',
    color: '#f27d9d', classification: 'Renovação condicional (Modelo)',
    mediator: 'Josias; depois Esdras, Neemias e os levitas',
    beneficiary: 'Judá reformado; a comunidade do retorno do exílio',
    sign: 'Livro da Lei lido em voz alta e compromisso selado por escrito (Ne 9:38)',
    summary: 'Ao achar o Livro da Lei, Josias renova a aliança com todo o povo; séculos depois, a comunidade restaurada confessa, sela o compromisso e jura andar na Lei.',
    promises: ['Andar após o Senhor de todo o coração (2Rs 23:3)',
      'Compromisso selado pelos príncipes, levitas e sacerdotes (Ne 9:38)'],
    keyRefs: [ref(12, 23, 1, 3, '2Rs 23:1–3'), ref(14, 34, 29, 33, '2Cr 34:29–33'),
      ref(16, 9, 32, 38, 'Ne 9:32–38'), ref(16, 10, 28, 39, 'Ne 10:28–39')],
    ntEchoes: [],
    personQuery: 'Josias', prophecyTerms: ['josias', 'reforma', 'livro da lei']
  })
]);

export const COVENANT_FILTERS = Object.freeze([
  { id: 'todas', label: 'Todas' },
  ...COVENANTS.filter((c) => c.group === 'grande')
    .map((c) => ({ id: c.id, label: `${c.order}. ${c.title.replace(/^Aliança | \(.*\)$/g, '')}` })),
  { id: 'outras', label: 'Outras alianças' }
]);

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim();
}

/** Lista filtrada por pílula (todas/grande específica/outras) e busca livre. */
export function listCovenants({ filter = 'todas', query = '' } = {}) {
  const q = normalizeText(query);
  return COVENANTS.filter((c) => {
    if (filter === 'outras' && c.group !== 'outra') return false;
    if (filter !== 'todas' && filter !== 'outras' && c.id !== filter) return false;
    if (!q) return true;
    const haystack = normalizeText([
      c.title, c.mediator, c.beneficiary, c.sign, c.summary,
      c.classification, ...c.promises,
      ...c.keyRefs.map((r) => r.label), ...c.prophecyTerms
    ].join(' '));
    return q.split(/\s+/).every((tok) => haystack.includes(tok));
  });
}

/**
 * Casa profecias do comentário Profecias Payne com os termos da aliança.
 * Entrada: lista crua do módulo + aliança. Saída: até `limit`
 * itens { refLabel, prophet, desc, status } — cruzamento por
 * termo é Modelo, declarado na tela.
 */
export function matchCovenantProphecies(prophecies, covenant, limit = 8) {
  if (!Array.isArray(prophecies) || !covenant) return [];
  const terms = (covenant.prophecyTerms || []).map(normalizeText).filter(Boolean);
  if (!terms.length) return [];
  const scored = [];
  for (const item of prophecies) {
    if (!item || typeof item !== 'object') continue;
    const haystack = normalizeText([
      item.desc || '', item.sub || '', item.category || '',
      Array.isArray(item.keywords) ? item.keywords.join(' ') : ''
    ].join(' '));
    const hits = terms.filter((t) => haystack.includes(t)).length;
    if (hits > 0) scored.push({ item, hits });
  }
  scored.sort((a, b) => b.hits - a.hits);
  return scored.slice(0, Math.max(1, limit)).map(({ item }) => ({
    refLabel: String(item.ref || ''),
    prophet: String(item.prophet || ''),
    desc: String(item.desc || '').slice(0, 280),
    status: String(item.status || '')
  }));
}

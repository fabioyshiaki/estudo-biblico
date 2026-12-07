/**
 * Dicionário 100% off-line em português para todas as camadas linguísticas do banco `macula_bible.db`:
 * - Morfologia Hebraica/Aramaica (WLC / OSHB) e Grega (SBLGNT / Nestle 1904)
 * - Classes de Orações Condicionais do NT Grego (Clear-Bible/nt-conditionals)
 * - Falantes e Citações Diretas/Aninhadas (Clear-Bible/speaker-quotations)
 * - 93 Domínios Semânticos de Louw-Nida + ramos principais do SDBH
 * - Papéis Sintáticos (Lowfat), Papéis Semânticos (frame) e Adjuntos Circunstanciais (adjunct-types)
 * - Paletas de cores de alto contraste para Participantes (P1..P10) e Camadas da Árvore Sintática (N1..N6)
 */

function normKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

// =============================================================================
// 0. PALETAS VISUAIS (PARTICIPANTES & CAMADAS DA ÁRVORE SINTÁTICA)
// =============================================================================

export const PARTICIPANT_PALETTE = Object.freeze([
  { color: '#2563eb', soft: 'rgba(37, 99, 235, 0.14)', border: 'rgba(37, 99, 235, 0.58)' },  // Azul
  { color: '#059669', soft: 'rgba(5, 150, 105, 0.14)', border: 'rgba(5, 150, 105, 0.58)' },  // Esmeralda
  { color: '#d97706', soft: 'rgba(217, 119, 6, 0.15)', border: 'rgba(217, 119, 6, 0.60)' },  // Âmbar
  { color: '#7c3aed', soft: 'rgba(124, 58, 237, 0.14)', border: 'rgba(124, 58, 237, 0.58)' },// Violeta
  { color: '#dc2626', soft: 'rgba(220, 38, 38, 0.13)', border: 'rgba(220, 38, 38, 0.58)' },  // Carmim
  { color: '#0891b2', soft: 'rgba(8, 145, 178, 0.14)', border: 'rgba(8, 145, 178, 0.58)' },  // Ciano
  { color: '#db2777', soft: 'rgba(219, 39, 119, 0.13)', border: 'rgba(219, 39, 119, 0.58)' },// Rosa
  { color: '#4f46e5', soft: 'rgba(79, 70, 229, 0.14)', border: 'rgba(79, 70, 229, 0.58)' },  // Índigo
  { color: '#65a30d', soft: 'rgba(101, 163, 13, 0.14)', border: 'rgba(101, 163, 13, 0.58)' },// Oliva
  { color: '#ea580c', soft: 'rgba(234, 88, 12, 0.14)', border: 'rgba(234, 88, 12, 0.58)' }   // Laranja
]);

export const SYNTAX_DEPTH_COLORS = Object.freeze([
  { color: '#2563eb', bg: 'rgba(37, 99, 235, 0.06)', label: 'Camada 1' },   // Azul Royal
  { color: '#059669', bg: 'rgba(5, 150, 105, 0.06)', label: 'Camada 2' },   // Esmeralda
  { color: '#d97706', bg: 'rgba(217, 119, 6, 0.07)', label: 'Camada 3' },   // Âmbar
  { color: '#7c3aed', bg: 'rgba(124, 58, 237, 0.06)', label: 'Camada 4' },  // Violeta
  { color: '#db2777', bg: 'rgba(219, 39, 119, 0.06)', label: 'Camada 5' },  // Rosa
  { color: '#0891b2', bg: 'rgba(8, 145, 178, 0.06)', label: 'Camada 6' }    // Ciano
]);

export function getParticipantColor(index) {
  const safeIdx = Math.abs(Number(index) || 0) % PARTICIPANT_PALETTE.length;
  return PARTICIPANT_PALETTE[safeIdx];
}

export function getSyntaxDepthColor(depth) {
  const safeIdx = Math.abs(Number(depth) || 0) % SYNTAX_DEPTH_COLORS.length;
  return SYNTAX_DEPTH_COLORS[safeIdx];
}

// =============================================================================
// 1. CLASSES GRAMATICAIS (POS) — AT + NT
// =============================================================================

export const POS_PT = Object.freeze({
  noun: 'Substantivo',
  n: 'Substantivo',
  subs: 'Substantivo',
  verb: 'Verbo',
  v: 'Verbo',
  adj: 'Adjetivo',
  adjective: 'Adjetivo',
  adv: 'Advérbio',
  adverb: 'Advérbio',
  pron: 'Pronome',
  pronoun: 'Pronome',
  prep: 'Preposição',
  preposition: 'Preposição',
  conj: 'Conjunção',
  conjunction: 'Conjunção',
  det: 'Artigo',
  art: 'Artigo',
  article: 'Artigo',
  ptcl: 'Partícula',
  particle: 'Partícula',
  prt: 'Partícula',
  intj: 'Interjeição',
  interjection: 'Interjeição',
  num: 'Numeral',
  numeral: 'Numeral',
  suffix: 'Sufixo',
  prefix: 'Prefixo',
  proper: 'Nome próprio',
  propernoun: 'Nome próprio',
  neg: 'Partícula negativa',
  interrogative: 'Interrogativo',
  relative: 'Pronome relativo',
  demonstrative: 'Pronome demonstrativo',
  personal: 'Pronome pessoal',
  reflexive: 'Pronome reflexivo',
  reciprocal: 'Pronome recíproco',
  indefinite: 'Pronome indefinido'
});

// =============================================================================
// 2. TRONCOS VERBAIS HEBRAICOS E ARAMAICOS (BINYANIM)
// =============================================================================

export const BINYAN_PT = Object.freeze({
  qal: { label: 'Qal', summary: 'Ação simples (voz ativa básica)' },
  niphal: { label: 'Niphal', summary: 'Ação simples passiva ou reflexiva' },
  piel: { label: 'Piel', summary: 'Ação intensiva, factitiva ou resultativa (ativa)' },
  pual: { label: 'Pual', summary: 'Passiva do Piel (intensiva/factitiva passiva)' },
  hiphil: { label: 'Hiphil', summary: 'Ação causativa ativa ("fazer fazer")' },
  hophal: { label: 'Hophal', summary: 'Passiva do Hiphil (causativa passiva)' },
  hithpael: { label: 'Hitpael', summary: 'Ação reflexiva ou recíproca intensiva' },
  hitpael: { label: 'Hitpael', summary: 'Ação reflexiva ou recíproca intensiva' },
  hishtaphel: { label: 'Hishtaphel', summary: 'Reflexiva causativa (ex.: prostrar-se)' },
  polel: { label: 'Polel', summary: 'Variante intensiva ativa (verbos ocos/geminados)' },
  polal: { label: 'Polal', summary: 'Passiva do Polel' },
  hithpolel: { label: 'Hitpolel', summary: 'Reflexiva do Polel' },
  poel: { label: 'Poel', summary: 'Variante intensiva ativa' },
  poal: { label: 'Poal', summary: 'Passiva do Poel' },
  hithpoel: { label: 'Hitpoel', summary: 'Reflexiva do Poel' },
  pilpel: { label: 'Pilpel', summary: 'Intensiva reduplicada ativa' },
  polpal: { label: 'Polpal', summary: 'Passiva do Pilpel' },
  hithpalpel: { label: 'Hitpalpel', summary: 'Reflexiva do Pilpel' },
  nitpael: { label: 'Nitpael', summary: 'Passiva/reflexiva tardia' },
  // Aramaico bíblico (Daniel / Esdras)
  peal: { label: 'Peal (Aramaico)', summary: 'Ação simples ativa no aramaico' },
  peil: { label: 'Peil (Aramaico)', summary: 'Ação simples passiva no aramaico' },
  pael: { label: 'Pael (Aramaico)', summary: 'Ação intensiva ativa no aramaico' },
  haphel: { label: 'Haphel (Aramaico)', summary: 'Ação causativa ativa no aramaico' },
  aphel: { label: 'Aphel (Aramaico)', summary: 'Ação causativa ativa no aramaico' },
  hophalaram: { label: 'Hophal (Aramaico)', summary: 'Causativa passiva no aramaico' },
  shaphel: { label: 'Shaphel (Aramaico)', summary: 'Causativa ativa (forma Sh-) no aramaico' },
  ithpeel: { label: 'Ithpeel (Aramaico)', summary: 'Passiva/reflexiva do Peal' },
  ithpaal: { label: 'Ithpaal (Aramaico)', summary: 'Passiva/reflexiva do Pael' },
  ittaphal: { label: 'Ittaphal (Aramaico)', summary: 'Passiva/reflexiva do Haphel/Aphel' },
  hishtaphal: { label: 'Hishtaphal (Aramaico)', summary: 'Passiva/reflexiva do Shaphel' }
});

// =============================================================================
// 3. TEMPOS, VOZES, MODOS, CASOS, ESTADOS, PESSOA, NÚMERO E GÊNERO
// =============================================================================

export const TENSE_PT = Object.freeze({
  present: 'Presente',
  pres: 'Presente',
  imperfect: 'Imperfeito',
  impf: 'Imperfeito',
  future: 'Futuro',
  fut: 'Futuro',
  aorist: 'Aoristo',
  aor: 'Aoristo',
  perfect: 'Perfeito',
  perf: 'Perfeito',
  pluperfect: 'Mais-que-perfeito',
  plup: 'Mais-que-perfeito',
  // Conjugações / aspectos hebraicos
  qatal: 'Perfeito (Qatal)',
  yiqtol: 'Imperfeito (Yiqtol)',
  wayyiqtol: 'Narrativo (Wayyiqtol)',
  weqatal: 'Sequencial (Weqatal)',
  sequentialperfect: 'Perfeito sequencial (Weqatal)',
  sequentialimperfect: 'Imperfeito consecutivo (Wayyiqtol)',
  cohortative: 'Coortativo',
  jussive: 'Jussivo'
});

export const VOICE_PT = Object.freeze({
  active: 'Ativa',
  act: 'Ativa',
  middle: 'Média',
  mid: 'Média',
  passive: 'Passiva',
  pass: 'Passiva',
  middlepassive: 'Média/Passiva',
  midpass: 'Média/Passiva',
  deponent: 'Deponente',
  middledeponent: 'Média deponente',
  passivedeponent: 'Passiva deponente'
});

export const MOOD_PT = Object.freeze({
  indicative: 'Indicativo',
  ind: 'Indicativo',
  imperative: 'Imperativo',
  impv: 'Imperativo',
  imp: 'Imperativo',
  subjunctive: 'Subjuntivo',
  subj: 'Subjuntivo',
  optative: 'Optativo',
  opt: 'Optativo',
  infinitive: 'Infinitivo',
  inf: 'Infinitivo',
  infinitiveconstruct: 'Infinitivo construto',
  infinitiveabsolute: 'Infinitivo absoluto',
  participle: 'Particípio',
  ptcp: 'Particípio',
  part: 'Particípio',
  participleactive: 'Particípio ativo',
  participlepassive: 'Particípio passivo',
  cohortative: 'Coortativo',
  jussive: 'Jussivo',
  qatal: 'Perfeito (Qatal)',
  yiqtol: 'Imperfeito (Yiqtol)',
  wayyiqtol: 'Narrativo (Wayyiqtol)',
  weqatal: 'Sequencial (Weqatal)'
});

export const CASE_OR_STATE_PT = Object.freeze({
  // Casos gregos (NT)
  nominative: 'Nominativo',
  nom: 'Nominativo',
  genitive: 'Genitivo',
  gen: 'Genitivo',
  dative: 'Dativo',
  dat: 'Dativo',
  accusative: 'Acusativo',
  acc: 'Acusativo',
  vocative: 'Vocativo',
  voc: 'Vocativo',
  // Estados e subtipos hebraicos/aramaicos (AT)
  absolute: 'Estado absoluto',
  abs: 'Estado absoluto',
  construct: 'Estado construto',
  const: 'Estado construto',
  cstr: 'Estado construto',
  determined: 'Estado determinado',
  det: 'Estado determinado',
  emphatic: 'Estado enfático',
  definitearticle: 'Artigo definido',
  common: 'Comum',
  proper: 'Próprio',
  gentilic: 'Gentílico',
  cardinal: 'Cardinal',
  ordinal: 'Ordinal',
  cardinalnumber: 'Numeral cardinal',
  ordinalnumber: 'Numeral ordinal',
  pronominalsuffix: 'Sufixo pronominal',
  directionalhe: 'He direcional',
  paragogicnun: 'Nun paragógico',
  paragogiche: 'He paragógico',
  directobjectmarker: 'Marcador de objeto direto',
  affirmation: 'Afirmação',
  exhortation: 'Exortação',
  interrogative: 'Interrogativo',
  negative: 'Negação',
  demonstrative: 'Demonstrativo',
  personal: 'Pessoal',
  relative: 'Relativo',
  indefinite: 'Indefinido'
});

export const PERSON_PT = Object.freeze({
  '1': '1.ª pess.',
  '2': '2.ª pess.',
  '3': '3.ª pess.',
  first: '1.ª pess.',
  second: '2.ª pess.',
  third: '3.ª pess.',
  p1: '1.ª pess.',
  p2: '2.ª pess.',
  p3: '3.ª pess.'
});

export const NUMBER_PT = Object.freeze({
  singular: 'Sing.',
  sg: 'Sing.',
  s: 'Sing.',
  plural: 'Pl.',
  pl: 'Pl.',
  p: 'Pl.',
  dual: 'Dual',
  du: 'Dual',
  d: 'Dual'
});

export const GENDER_PT = Object.freeze({
  masculine: 'Masc.',
  masc: 'Masc.',
  m: 'Masc.',
  feminine: 'Fem.',
  fem: 'Fem.',
  f: 'Fem.',
  neuter: 'Neutro',
  neut: 'Neutro',
  n: 'Neutro',
  common: 'Comum',
  comm: 'Comum',
  c: 'Comum',
  both: 'Comum'
});

// =============================================================================
// 4. CLASSES DE ORAÇÕES CONDICIONAIS DO NT GREGO (NT-CONDITIONALS)
// =============================================================================

export const CONDITIONAL_CLASS_PT = Object.freeze({
  '1st': {
    id: '1st',
    label: '1.ª Classe (Assumida como real)',
    shortLabel: '1.ª Classe',
    color: '#059669',
    translationHint: 'Equivale a "se [e é verdade]" / "já que" / "visto que".',
    explanation: 'O falante assume a condição como verdadeira para fins de argumento (não implica necessariamente dúvida; depende do contexto).'
  },
  '2nd': {
    id: '2nd',
    label: '2.ª Classe (Contrária ao fato)',
    shortLabel: '2.ª Classe',
    color: '#e11d48',
    translationHint: 'Equivale a "se fosse [mas não é]" / "se tivesse sido [mas não foi]".',
    explanation: 'A gramática grega indica que o falante trata a condição como irreal ou não cumprida na realidade.'
  },
  '3rd': {
    id: '3rd',
    label: '3.ª Classe (Eventual / Provável / Geral)',
    shortLabel: '3.ª Classe',
    color: '#2563eb',
    translationHint: 'Equivale a "se porventura" / "caso" / "sempre que".',
    explanation: 'Apresenta uma condição futura contingente, eventual ou uma verdade geral (construída tipicamente com ἐάν + subjuntivo).'
  },
  '4th': {
    id: '4th',
    label: '4.ª Classe (Remota / Optativa)',
    shortLabel: '4.ª Classe',
    color: '#7c3aed',
    translationHint: 'Equivale a "se por acaso viesse a..." (hipótese remota).',
    explanation: 'Construção rara no NT (com modo optativo) que expressa uma possibilidade considerada distante ou puramente concebível.'
  },
  mixed: {
    id: 'mixed',
    label: 'Condicional Mista',
    shortLabel: 'Mista',
    color: '#d97706',
    translationHint: 'Combina prótase de uma classe com apódose de outra.',
    explanation: 'Exige leitura atenta de ambas as cláusulas, pois o tempo ou a realidade muda entre a condição e a consequência.'
  },
  implied: {
    id: 'implied',
    label: 'Condicional Implícita',
    shortLabel: 'Implícita',
    color: '#0284c7',
    translationHint: 'Sentido condicional sem partícula "se" explícita (ex.: particípio ou imperativo).',
    explanation: 'A relação lógica "se... então..." surge pela estrutura sintática mesmo sem usar εἰ ou ἐάν.'
  },
  other: {
    id: 'other',
    label: 'Condicional (Outro padrão)',
    shortLabel: 'Condicional',
    color: '#64748b',
    translationHint: 'Verifique a prótase e a apódose no texto grego.',
    explanation: 'Construção condicional catalogada no SBLGNT com nuance específica descrita nas notas.'
  }
});

// =============================================================================
// 5. FALANTES E CITAÇÕES (SPEAKER-QUOTATIONS)
// =============================================================================

export const SPEAKER_KIND_PT = Object.freeze({
  divine: { id: 'divine', label: 'Deus / Voz Divina', shortLabel: 'Deus', color: '#b45309' },
  jesus: { id: 'jesus', label: 'Jesus Cristo', shortLabel: 'Jesus', color: '#dc2626' },
  angel: { id: 'angel', label: 'Anjo / Mensageiro Celeste', shortLabel: 'Anjo', color: '#0284c7' },
  human: { id: 'human', label: 'Personagem Bíblico', shortLabel: 'Personagem', color: '#2563eb' },
  group: { id: 'group', label: 'Grupo / Multidão', shortLabel: 'Grupo', color: '#0d9488' },
  adversary: { id: 'adversary', label: 'Opositor / Adversário', shortLabel: 'Opositor', color: '#7c3aed' },
  other: { id: 'other', label: 'Outro Falante', shortLabel: 'Falante', color: '#64748b' }
});

export const COMMON_SPEAKERS_PT = Object.freeze({
  god: 'Deus',
  yhwh: 'SENHOR (YHWH)',
  yahweh: 'SENHOR (YHWH)',
  lord: 'Senhor',
  jesus: 'Jesus',
  christ: 'Cristo',
  holyspirit: 'Espírito Santo',
  spiritofgod: 'Espírito de Deus',
  angel: 'Anjo',
  angelofthelord: 'Anjo do SENHOR',
  gabriel: 'Gabriel',
  michael: 'Miguel',
  moses: 'Moisés',
  aaron: 'Arão',
  abraham: 'Abraão',
  sarah: 'Sara',
  isaac: 'Isaque',
  jacob: 'Jacó',
  joseph: 'José',
  joshua: 'Josué',
  balaam: 'Balaão',
  balak: 'Balaque',
  donkey: 'Jumenta de Balaão',
  samuel: 'Samuel',
  saul: 'Saul',
  david: 'Davi',
  solomon: 'Salomão',
  elijah: 'Elias',
  elisha: 'Eliseu',
  isaiah: 'Isaías',
  jeremiah: 'Jeremias',
  ezekiel: 'Ezequiel',
  daniel: 'Daniel',
  job: 'Jó',
  eliphaz: 'Elifaz',
  bildad: 'Bildade',
  zophar: 'Zofar',
  elihu: 'Eliú',
  psalmist: 'Salmista',
  peter: 'Pedro',
  simonpeter: 'Simão Pedro',
  paul: 'Paulo',
  john: 'João',
  johnthebaptist: 'João Batista',
  james: 'Tiago',
  mary: 'Maria',
  martha: 'Marta',
  pilate: 'Pilatos',
  herod: 'Herodes',
  pharisees: 'Fariseus',
  sadducees: 'Saduceus',
  scribes: 'Escribas',
  disciples: 'Discípulos',
  crowd: 'Multidão',
  multitude: 'Multidão',
  people: 'Povo',
  israelites: 'Israelitas',
  satan: 'Satanás',
  devil: 'Diabo',
  serpent: 'Serpente',
  narrator: 'Narrador'
});

// =============================================================================
// 6. PAPÉIS SINTÁTICOS (LOWFAT), PAPÉIS SEMÂNTICOS (FRAME) E ADJUNTOS
// =============================================================================

export const SYNTAX_ROLE_PT = Object.freeze({
  s: 'Sujeito',
  subj: 'Sujeito',
  subject: 'Sujeito',
  v: 'Verbo / Predicador',
  vc: 'Verbo de Ligação',
  p: 'Predicado',
  pred: 'Predicado',
  o: 'Objeto Direto',
  obj: 'Objeto Direto',
  o2: 'Segundo Objeto',
  io: 'Objeto Indireto',
  adv: 'Adjunto Adverbial',
  adj: 'Adjunto Adnominal',
  app: 'Aposto',
  appos: 'Aposto',
  voc: 'Vocativo',
  aux: 'Auxiliar',
  neg: 'Negação',
  conj: 'Conjunção',
  cc: 'Conjunção Coordenativa',
  cs: 'Conjunção Subordinativa',
  cl: 'Oração',
  clause: 'Oração',
  np: 'Sintagma Nominal',
  vp: 'Sintagma Verbal',
  pp: 'Sintagma Preposicional',
  adjp: 'Sintagma Adjetival',
  advp: 'Sintagma Adverbial',
  disc: 'Marcador Discursivo'
});

export const SEMANTIC_FRAME_ROLE_PT = Object.freeze({
  a0: 'Agente (quem age)',
  a1: 'Paciente / Tema (quem recebe)',
  a2: 'Destinatário / Instrumento / Atributo',
  a3: 'Origem / Beneficiário',
  a4: 'Destino / Alvo',
  v: 'Ação / Verbo',
  agent: 'Agente',
  patient: 'Paciente',
  theme: 'Tema',
  experiencer: 'Experienciador',
  recipient: 'Destinatário',
  beneficiary: 'Beneficiário',
  instrument: 'Instrumento',
  location: 'Local',
  source: 'Origem',
  goal: 'Alvo / Destino',
  cause: 'Causa',
  manner: 'Modo',
  time: 'Tempo',
  purpose: 'Propósito'
});

export const ADJUNCT_TYPE_PT = Object.freeze({
  time: 'Tempo',
  temporal: 'Tempo',
  place: 'Lugar',
  location: 'Lugar',
  spatial: 'Lugar / Espaço',
  direction: 'Direção',
  source: 'Origem',
  goal: 'Destino / Alvo',
  cause: 'Causa / Razão',
  reason: 'Causa / Razão',
  purpose: 'Propósito / Finalidade',
  result: 'Resultado / Consequência',
  manner: 'Modo',
  means: 'Meio / Instrumento',
  instrument: 'Instrumento',
  agency: 'Agente da Passiva',
  agent: 'Agente',
  accompaniment: 'Companhia / Associação',
  association: 'Associação',
  concession: 'Concessão ("embora")',
  concessive: 'Concessão',
  condition: 'Condição ("se")',
  conditional: 'Condição',
  comparison: 'Comparação',
  degree: 'Grau / Intensidade',
  measure: 'Medida / Extensão',
  reference: 'Referência / A respeito de',
  respect: 'Referência / Aspecto',
  beneficiary: 'Benefício / Em favor de',
  advantage: 'Em favor de',
  disadvantage: 'Contra / Em prejuízo de',
  substitution: 'Substituição ("em lugar de")',
  price: 'Preço / Valor',
  content: 'Conteúdo',
  circumstance: 'Circunstância'
});

// Códigos sintáticos curtos que NÃO são tipos de adjunto (filtrados caso um banco antigo os contenha)
const NON_ADJUNCT_ROLE_CODES = new Set([
  'v', 'vc', 's', 'o', 'o2', 'io', 'p', 'c', 'cl', 'adv', 'adj', 'cc', 'cs', 'aux', 'neg', 'voc'
]);

// =============================================================================
// 7. OS 93 DOMÍNIOS SEMÂNTICOS OFICIAIS DE LOUW-NIDA (NT)
// =============================================================================

export const LOUW_NIDA_DOMAINS_PT = Object.freeze({
  1: 'Objetos e Características Geográficas',
  2: 'Substâncias Naturais',
  3: 'Plantas',
  4: 'Animais',
  5: 'Alimentos e Condimentos',
  6: 'Artefatos e Objetos',
  7: 'Construções e Estruturas',
  8: 'Corpo e Partes do Corpo',
  9: 'Pessoas',
  10: 'Parentesco e Família',
  11: 'Grupos e Classes de Pessoas',
  12: 'Seres e Poderes Sobrenaturais',
  13: 'Ser, Tornar-se, Existir, Acontecer',
  14: 'Eventos e Estados Físicos',
  15: 'Movimento Linear e Deslocamento',
  16: 'Movimento Não Linear',
  17: 'Posturas Corporais',
  18: 'Ligação, Fixação e Contato',
  19: 'Impacto Físico',
  20: 'Violência, Dano, Destruição e Morte',
  21: 'Perigo, Risco, Segurança e Salvação',
  22: 'Aflição, Dificuldade e Alívio',
  23: 'Processos e Estados Fisiológicos',
  24: 'Percepção Sensorial',
  25: 'Atitudes e Emoções',
  26: 'Faculdades Psicológicas e Interiores',
  27: 'Aprender e Investigar',
  28: 'Conhecer',
  29: 'Memória e Lembrança',
  30: 'Pensar, Planejar e Julgar',
  31: 'Crer, Confiar e Manter Convicção',
  32: 'Entender e Discernir',
  33: 'Comunicação e Fala',
  34: 'Associação e Comunhão',
  35: 'Ajuda, Serviço e Cuidado',
  36: 'Guiar, Disciplinar e Seguir',
  37: 'Controle, Autoridade e Governo',
  38: 'Punir e Recompensar',
  39: 'Hostilidade, Conflito e Oposição',
  40: 'Reconciliação e Perdão',
  41: 'Comportamento e Conduta',
  42: 'Realizar, Agir e Trabalhar',
  43: 'Agricultura',
  44: 'Pecuária e Pesca',
  45: 'Construção e Edificação',
  46: 'Atividades Domésticas',
  47: 'Atividades com Líquidos e Massas',
  48: 'Atividades com Tecidos',
  49: 'Vestuário e Adorno',
  50: 'Competições e Jogos',
  51: 'Festas e Celebrações',
  52: 'Funerais e Sepultamento',
  53: 'Atividades Religiosas e Culto',
  54: 'Atividades Marítimas',
  55: 'Atividades Militares',
  56: 'Tribunais e Procedimentos Legais',
  57: 'Posse, Transferência e Troca',
  58: 'Natureza, Classe e Exemplo',
  59: 'Quantidade',
  60: 'Número',
  61: 'Sequência e Ordem',
  62: 'Arranjar e Organizar',
  63: 'Todo, Unidade, Parte e Divisão',
  64: 'Comparação',
  65: 'Valor e Qualidade',
  66: 'Adequado e Inadequado',
  67: 'Tempo',
  68: 'Aspecto da Ação',
  69: 'Afirmação e Negação',
  70: 'Real e Irreal',
  71: 'Modo e Possibilidade',
  72: 'Verdadeiro e Falso',
  73: 'Genuíno e Falso',
  74: 'Capaz e Habilidade',
  75: 'Adequado e Qualificado',
  76: 'Poder e Força',
  77: 'Pronto e Preparado',
  78: 'Grau e Intensidade',
  79: 'Características de Objetos',
  80: 'Espaço',
  81: 'Dimensões Espaciais',
  82: 'Orientações Espaciais',
  83: 'Posições Espaciais',
  84: 'Extensões Espaciais',
  85: 'Existência no Espaço',
  86: 'Peso',
  87: 'Posição Social e Honra',
  88: 'Qualidades Morais e Éticas',
  89: 'Relações Lógicas',
  90: 'Relações de Caso e Participação',
  91: 'Marcadores Discursivos',
  92: 'Referenciais Discursivos e Pronomes',
  93: 'Nomes de Pessoas e Lugares'
});

// Ramos principais hierárquicos do SDBH (`lexdomain` no Antigo Testamento)
export const SDBH_ROOT_BRANCH_PT = Object.freeze({
  '001': 'Entidades e Objetos',
  '001001': 'Seres Vivos e Sobrenaturais',
  '001002': 'Corpo e Partes Físicas',
  '001003': 'Plantas e Alimentos',
  '001004': 'Artefatos e Objetos',
  '001005': 'Construções e Lugares',
  '001006': 'Natureza, Clima e Cosmos',
  '002': 'Eventos, Ações e Estados',
  '002001': 'Estados Físicos e Atributos',
  '002002': 'Movimento, Postura e Ação Física',
  '002003': 'Vida Social, Aliança e Culto',
  '002004': 'Cognição, Emoção e Comunicação',
  '003': 'Relacionais e Nomes Próprios',
  '003001': 'Nomes Próprios e Grupos',
  '003002': 'Relações Lógicas e Discursivas'
});

// =============================================================================
// 8. FUNÇÕES UTILITÁRIAS DE TRADUÇÃO E FORMATAÇÃO PARA A UI E IA GEMINI
// =============================================================================

export function translatePosPt(rawPos) {
  const k = normKey(rawPos);
  if (!k) return '';
  return POS_PT[k] || String(rawPos).trim();
}

export function translateBinyanPt(rawStem) {
  const k = normKey(rawStem);
  if (!k) return null;
  return BINYAN_PT[k] || { label: String(rawStem).trim(), summary: '' };
}

export function translateTensePt(rawTense) {
  const k = normKey(rawTense);
  if (!k) return '';
  return TENSE_PT[k] || String(rawTense).trim();
}

export function translateVoicePt(rawVoice) {
  const k = normKey(rawVoice);
  if (!k) return '';
  return VOICE_PT[k] || String(rawVoice).trim();
}

export function translateMoodPt(rawMood) {
  const k = normKey(rawMood);
  if (!k) return '';
  return MOOD_PT[k] || String(rawMood).trim();
}

export function translateCaseOrStatePt(rawCase) {
  const k = normKey(rawCase);
  if (!k) return '';
  return CASE_OR_STATE_PT[k] || String(rawCase).trim();
}

export function translateSyntaxRolePt(rawRole) {
  const k = normKey(rawRole);
  if (!k) return '';
  return SYNTAX_ROLE_PT[k] || String(rawRole).trim();
}

export function translateAdjunctPt(rawAdjunct) {
  const k = normKey(rawAdjunct);
  if (!k || NON_ADJUNCT_ROLE_CODES.has(k)) return '';
  return ADJUNCT_TYPE_PT[k] || String(rawAdjunct).trim();
}

export function getConditionalMetaPt(condClass) {
  const k = String(condClass || 'other').trim().toLowerCase();
  return CONDITIONAL_CLASS_PT[k] || CONDITIONAL_CLASS_PT.other;
}

export function getSpeakerKindMetaPt(kind) {
  const k = String(kind || 'other').trim().toLowerCase();
  return SPEAKER_KIND_PT[k] || SPEAKER_KIND_PT.other;
}

export function translateSpeakerNamePt(rawName) {
  const clean = String(rawName || '').trim();
  if (!clean) return '';
  const exact = COMMON_SPEAKERS_PT[normKey(clean)];
  if (exact) return exact;

  if (clean.includes('|') || clean.includes(',')) {
    const sep = clean.includes('|') ? '|' : ',';
    return clean
      .split(sep)
      .map((part) => {
        const trimmed = part.trim();
        return COMMON_SPEAKERS_PT[normKey(trimmed)] || trimmed;
      })
      .filter(Boolean)
      .join(', ');
  }
  return clean;
}

/**
 * Traduz um código Louw-Nida (ex.: "25.43", "33.69", "025") para o domínio em português.
 */
export function translateLouwNidaDomainPt(lnOrDomain) {
  const s = String(lnOrDomain || '').trim();
  if (!s) return '';
  const codes = s.split(/[\s,;|]+/).filter(Boolean);
  const labels = [];
  const seen = new Set();

  for (const part of codes) {
    const m = part.match(/^0*(\d{1,3})/);
    if (!m) continue;
    const num = Number(m[1]);
    if (seen.has(num)) continue;
    seen.add(num);
    const pt = LOUW_NIDA_DOMAINS_PT[num];
    if (pt) labels.push(`${num}. ${pt}`);
  }
  return labels.length ? labels.join(' • ') : s;
}

/**
 * Traduz um código `lexdomain` do SDBH (AT) para rótulo em português sem exibir números longos crus.
 */
export function translateSdbhDomainPt(lexDomain) {
  const s = String(lexDomain || '').trim();
  if (!s) return '';
  const parts = s.split(/[\s,;|]+/).filter(Boolean);
  const labels = [];
  const seen = new Set();

  for (const code of parts) {
    if (!/^\d{3,}$/.test(code)) {
      if (!seen.has(code)) {
        seen.add(code);
        labels.push(code);
      }
      continue;
    }
    const branch6 = code.length >= 6 ? SDBH_ROOT_BRANCH_PT[code.slice(0, 6)] : '';
    const branch3 = SDBH_ROOT_BRANCH_PT[code.slice(0, 3)] || '';
    const lbl = branch6 || branch3;
    if (lbl && !seen.has(lbl)) {
      seen.add(lbl);
      labels.push(lbl);
    }
  }
  return labels.length ? labels.join(' • ') : '';
}

/**
 * Traduz um domínio semântico unificado (AT SDBH ou NT Louw-Nida).
 */
export function translateSemanticDomainPt(token) {
  if (!token || typeof token !== 'object') return '';
  if (token.testament === 'NT') {
    if (token.ln_code) return translateLouwNidaDomainPt(token.ln_code);
    if (token.domain_code) return translateLouwNidaDomainPt(token.domain_code);
    return '';
  }
  if (token.domain_code) return translateSdbhDomainPt(token.domain_code);
  return '';
}

/**
 * Gera rótulo legível para o sentido SDBH (AT) ou wordsense (NT),
 * evitando expor códigos numéricos longos crus de 12–18 dígitos na interface.
 */
export function formatSenseLabelPt(token) {
  if (!token || typeof token !== 'object') return '';
  const rawSense = String(token.sense_id || token.senseId || '').trim();
  const senseNum = String(token.sense_num || token.senseNum || '').trim();
  if (!rawSense) return '';

  const isLongNumericCode = /^\d{7,}$/.test(rawSense);
  if (isLongNumericCode) {
    const dom = translateSemanticDomainPt(token);
    if (senseNum && dom) return `${dom} (sentido #${senseNum})`;
    if (senseNum) return `Sentido SDBH #${senseNum}`;
    if (dom) return `${dom} (sentido SDBH)`;
    return 'Sentido SDBH indexado';
  }

  return senseNum ? `${rawSense} (sentido #${senseNum})` : rawSense;
}

/**
 * Analisa `semantic_frame` suportando tanto separação por `;` / `|` quanto separação por espaço
 * entre papéis (ex.: "A0:n55001001001 A1:n55001006006" ou "A0:040010010021; A1:040010010042").
 * Cada entrada devolve `targetRefs` (array de IDs individuais) para resolução de nomes e cores.
 */
export function parseSemanticFramePt(frameRaw) {
  const s = String(frameRaw || '').trim();
  if (!s) return [];

  const entries = [];
  const roleRegex = /(?:^|[\s;|]+)([A-Za-z][A-Za-z0-9_-]*)\s*:\s*([^\s;|]+(?:\s+(?![A-Za-z][A-Za-z0-9_-]*\s*:)[^\s;|]+)*)/g;
  let match;

  while ((match = roleRegex.exec(s)) !== null) {
    const roleKey = String(match[1] || '').trim();
    const rawTarget = String(match[2] || '').trim();
    const targetRefs = rawTarget
      .split(/[\s,]+/)
      .map((x) => x.trim())
      .filter(Boolean);
    const rolePt = SEMANTIC_FRAME_ROLE_PT[normKey(roleKey)] || roleKey;
    entries.push({
      roleKey,
      rolePt,
      targetRef: targetRefs[0] || rawTarget,
      targetRefs
    });
  }

  if (entries.length) return entries;

  // Fallback para entradas sem dois-pontos
  for (const part of s.split(/[;|]+/)) {
    const clean = part.trim();
    if (!clean) continue;
    const rolePt = SEMANTIC_FRAME_ROLE_PT[normKey(clean)] || clean;
    entries.push({ roleKey: clean, rolePt, targetRef: '', targetRefs: [] });
  }
  return entries;
}

/**
 * Gera a linha morfológica legível em português para qualquer token (AT ou NT).
 */
export function formatTokenMorphPt(token) {
  if (!token || typeof token !== 'object') return '';
  const parts = [];
  const isOT = token.testament === 'OT';

  const posPt = translatePosPt(token.pos);
  if (posPt) parts.push(posPt);

  if (isOT) {
    const binyan = translateBinyanPt(token.stem_or_tense);
    if (binyan && binyan.label) parts.push(binyan.label);
    const moodPt = translateMoodPt(token.mood);
    if (moodPt) parts.push(moodPt);
  } else {
    const tensePt = translateTensePt(token.stem_or_tense);
    const voicePt = translateVoicePt(token.voice);
    const moodPt = translateMoodPt(token.mood);
    if (tensePt) parts.push(tensePt);
    if (voicePt) parts.push(voicePt);
    if (moodPt) parts.push(moodPt);
  }

  const casePt = translateCaseOrStatePt(token.gram_case);
  if (casePt && casePt.toLowerCase() !== posPt.toLowerCase()) {
    parts.push(casePt);
  }

  const pPt = PERSON_PT[normKey(token.person)] || '';
  const nPt = NUMBER_PT[normKey(token.number)] || '';
  const gPt = GENDER_PT[normKey(token.gender)] || '';
  const png = [pPt, gPt, nPt].filter(Boolean).join(' ');
  if (png) parts.push(png);

  if (!parts.length && token.morph) {
    return String(token.morph);
  }
  return parts.join(' • ');
}

// FIM macula-pt-labels.js

/**
 * Dicionário 100% off-line em português + integração com o cache permanente PT-BR (`macula-pt-cache.js`)
 * e com os 3 modos independentes de exibição (`pt` | `both` | `orig`) para:
 * - Falantes (`speaker`), Glosas (`gloss`) e Notas Condicionais (`note`).
 * - Curadoria fixa de glosas funcionais críticas (ex.: `the` -> `o/a`, nunca `os`) e sanitização
 *   automática de artefatos de cache (`no.[dia]`, `no[o]`, grafias corrompidas de nomes bíblicos).
 * - Morfologia Hebraica/Aramaica (WLC / OSHB) e Grega (SBLGNT / Nestle 1904 / LXX).
 * - Classes, Tempos, Forças Ilocucionárias e limpeza de cláusulas JSON de Orações Condicionais do NT.
 * - Crítica Textual SBLGNT × Nestle 1904 (`diff_kind`) e Tipos de Nós Sintáticos Lowfat (`node.t`).
 * - 93 Domínios Semânticos de Louw-Nida + ramos principais do SDBH.
 * - Papéis Sintáticos (Lowfat), Papéis Semânticos (frame) e Adjuntos Circunstanciais (adjunct-types).
 * - Paletas de cores de alto contraste para Participantes (P1..P10) e Camadas da Árvore Sintática (N1..N6).
 */

import {
  getCachedMaculaPt,
  getMaculaPtDisplayMode
} from './macula-pt-cache.js';

function normKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

function normGlossLookupKey(raw) {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function stripGreekDiacritics(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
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
// 0B. CURADORIA FIXA DE GLOSAS CRÍTICAS (SOBREPÕE DISTORÇÕES DE CACHE EM PT-BR)
// =============================================================================

export const CURATED_GLOSS_PT = Object.freeze({
  'the': 'o/a',
  '(the)': '(o/a)',
  '[the]': '[o/a]',
  'the.': 'o/a',
  'a': 'um/uma',
  'an': 'um/uma',
  'and': 'e',
  'and; even': 'e; também',
  'and; also': 'e; também',
  'but; and': 'mas; e',
  'in': 'em',
  'in.[the]': 'no/na',
  'in.the': 'no/na',
  'in[the]': 'no/na',
  'on': 'sobre',
  'on.[the]': 'sobre o/a',
  'on.the': 'sobre o/a',
  'on.[day]': 'no [dia]',
  'in.[day]': 'no [dia]',
  'to': 'para',
  'to.[the]': 'ao/à',
  'to.the': 'ao/à',
  'to; toward': 'para; até',
  'toward; to': 'para; até',
  'of': 'de',
  'of.[the]': 'do/da',
  'of.the': 'do/da',
  'from': 'de',
  'from.[the]': 'do/da',
  'from.the': 'do/da',
  'for': 'para',
  'with': 'com',
  'by': 'por',
  'down; by': 'conforme; por',
  'not': 'não',
  'no; not': 'não',
  'all': 'todo(s)',
  'all; every': 'todo; cada',
  'every; all': 'cada; todo',
  'one; unit': 'um; primeiro',
  'he; him': 'ele; o',
  'she; her': 'ela; a',
  'they; them': 'eles; os',
  'you': 'tu/vós',
  'i; me': 'eu; me',
  'we; us': 'nós',
  'who; which': 'que; o qual',
  'as much as; as many as': 'tudo quanto',
  'happen; become': 'aconteceu; tornar-se',
  'talk; speak': 'falar; dizer',
  'direct; enjoin': 'ordenar; mandar',
  'lord; master': 'Senhor; mestre',
  'god': 'Deus',
  'yahweh': 'YHWH',
  'lord': 'Senhor',
  'moses': 'Moisés',
  'moses; mosheh': 'Moisés',
  'israel': 'Israel',
  'aaron': 'Arão',
  'jacob': 'Jacó',
  'abraham': 'Abraão',
  'isaac': 'Isaque',
  'david': 'Davi',
  'egypt': 'Egito',
  'jerusalem': 'Jerusalém',
  'pharaoh': 'Faraó'
});

export function getCuratedGlossPt(rawGloss) {
  const key = normGlossLookupKey(rawGloss);
  if (!key) return '';
  return Object.prototype.hasOwnProperty.call(CURATED_GLOSS_PT, key)
    ? CURATED_GLOSS_PT[key]
    : '';
}

export function isGlossCuratedPt(rawGloss) {
  return Boolean(getCuratedGlossPt(rawGloss));
}

/**
 * Higieniza traduções salvas no cache para eliminar pontuação técnica do hebraico
 * (`no.[dia]` -> `no [dia]`, `no[o]` -> `no`) e distorções conhecidas de modelo leve.
 */
export function sanitizeCachedGlossPt(rawPt, origEn = '') {
  let s = String(rawPt || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';

  // Corrige corrupção ortográfica conhecida de Moisés na LXX
  if (/\bmoses\b/i.test(origEn) || /m[oó]seus\s*;\s*mosefs/i.test(s)) {
    s = s.replace(/m[oó]seus\s*;\s*mosefs/gi, 'Moisés');
    if (/^m[oó]s[eu]{1,2}f?s$/i.test(s)) return 'Moisés';
  }

  // Limpa artefatos hebraicos de ponto + colchete (ex.: "no.[dia]" -> "no [dia]", "em.[o]" -> "no")
  s = s.replace(/\.\[/g, ' [');
  s = s.replace(/\b(no|na|nos|nas|do|da|dos|das|ao|à|aos|às)\s*\[\s*(?:o|a|os|as|o\/a)\s*\]/gi, '$1');
  s = s.replace(/\bem\s*\[\s*o\s*\]/gi, 'no');
  s = s.replace(/\bem\s*\[\s*a\s*\]/gi, 'na');
  s = s.replace(/\bde\s*\[\s*o\s*\]/gi, 'do');
  s = s.replace(/\bde\s*\[\s*a\s*\]/gi, 'da');

  // Remove ponto residual grudado entre duas palavras reais (sem afetar abreviações como "prep." ou "1.ª")
  s = s.replace(/([A-Za-zÀ-ÿ]{2,})\.([A-Za-zÀ-ÿ]{2,})/g, '$1 $2');

  return s.replace(/\s+/g, ' ').trim();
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
// 4. RÓTULOS TÉCNICOS FIXOS (CRÍTICA TEXTUAL, NÓS SINTÁTICOS, CONDICIONAIS)
// =============================================================================

export const DIFF_KIND_PT = Object.freeze({
  wording: 'Diferença de texto / palavras',
  order: 'Ordem das palavras',
  missinginn1904: 'Ausente no Nestle 1904',
  missinginsblgnt: 'Ausente no SBLGNT',
  omission: 'Omissão',
  addition: 'Acréscimo',
  substitution: 'Substituição',
  spelling: 'Grafia / ortografia',
  punctuation: 'Pontuação'
});

export const SYNTAX_NODE_TYPE_PT = Object.freeze({
  apposition: 'Aposto',
  appos: 'Aposto',
  coordinate: 'Coordenado',
  coord: 'Coordenado',
  coordination: 'Coordenação',
  subordinate: 'Subordinado',
  subord: 'Subordinado',
  subordination: 'Subordinação',
  relative: 'Relativa',
  participial: 'Participial',
  participle: 'Particípio',
  infinitival: 'Infinitiva',
  infinitive: 'Infinitivo',
  conditional: 'Condicional',
  temporal: 'Temporal',
  causal: 'Causal',
  purpose: 'Final / Propósito',
  result: 'Consecutiva / Resultado',
  concessive: 'Concessiva',
  comparative: 'Comparativa',
  interrogative: 'Interrogativa',
  imperative: 'Imperativa',
  vocative: 'Vocativo',
  nominal: 'Nominal',
  verbal: 'Verbal',
  verbless: 'Sem verbo explícito',
  genitiveabsolute: 'Genitivo absoluto',
  directspeech: 'Discurso direto',
  indirectspeech: 'Discurso indireto',
  complement: 'Complemento',
  modifier: 'Modificador',
  predicative: 'Predicativo',
  attributive: 'Atributivo',
  compound: 'Composto',
  complex: 'Complexo',
  simple: 'Simples',
  main: 'Principal',
  dependent: 'Dependente',
  independent: 'Independente',
  parenthetical: 'Parentético',
  elliptical: 'Elíptico',
  clause: 'Oração',
  group: 'Grupo',
  phrase: 'Sintagma',
  construct: 'Cadeia construta',
  constructchain: 'Cadeia construta'
});

export const CONDITIONAL_TIME_PT = Object.freeze({
  present: 'Presente',
  past: 'Passado',
  future: 'Futuro',
  gnomic: 'Gnômico / Atemporal',
  timeless: 'Atemporal',
  general: 'Geral',
  omnitemporal: 'Atemporal / Geral',
  presentfuture: 'Presente / Futuro',
  pastpresent: 'Passado / Presente',
  pastfuture: 'Passado / Futuro',
  mixed: 'Misto'
});

export const CONDITIONAL_ILLOCUTION_PT = Object.freeze({
  argue: 'Argumentação',
  argument: 'Argumentação',
  assert: 'Afirmação',
  assertion: 'Afirmação',
  statement: 'Declaração',
  declare: 'Declaração',
  command: 'Mandamento / Ordem',
  directive: 'Diretiva / Exortação',
  exhort: 'Exortação',
  exhortation: 'Exortação',
  prohibit: 'Proibição',
  prohibition: 'Proibição',
  question: 'Pergunta',
  ask: 'Pergunta',
  rhetoricalquestion: 'Pergunta retórica',
  rhetorical: 'Retórica',
  warn: 'Advertência',
  warning: 'Advertência',
  promise: 'Promessa',
  threat: 'Ameaça',
  threaten: 'Ameaça',
  request: 'Pedido / Súplica',
  wish: 'Desejo',
  oath: 'Juramento',
  curse: 'Maldição',
  bless: 'Bênção',
  blessing: 'Bênção',
  concede: 'Concessão',
  concession: 'Concessão',
  explain: 'Explicação',
  explanation: 'Explicação',
  infer: 'Inferência / Conclusão',
  inference: 'Inferência / Conclusão',
  rebuke: 'Repreensão',
  encourage: 'Encorajamento',
  encouragement: 'Encorajamento',
  challenge: 'Desafio',
  offer: 'Oferta',
  inform: 'Informação',
  instruct: 'Instrução',
  instruction: 'Instrução',
  persuade: 'Persuasão',
  justify: 'Justificação',
  defend: 'Defesa'
});

// =============================================================================
// 5. CLASSES DE ORAÇÕES CONDICIONAIS DO NT GREGO (NT-CONDITIONALS)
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

/**
 * Remove envelopes JSON de cláusulas gregas (ex.: `{"p1": "εἰ γὰρ..."}` ou `{"q1": "πῶς..."}`)
 * deixando apenas o texto grego limpo.
 */
export function cleanClauseJsonText(rawText) {
  const s = String(rawText || '').trim();
  if (!s) return '';
  if (!s.includes('{')) return s;

  const extractObjValues = (piece) => {
    const trimmed = String(piece || '').trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const obj = JSON.parse(trimmed);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          const vals = Object.values(obj)
            .map((v) => String(v || '').trim())
            .filter(Boolean);
          if (vals.length) return vals.join(' ; ');
        }
      } catch (err) {
        // segue
      }
    }
    return trimmed;
  };

  if (s.includes(' ; ')) {
    return s.split(' ; ').map(extractObjValues).filter(Boolean).join(' ; ');
  }
  return extractObjValues(s);
}

export function inferConditionalClassFromGreek(currentClass, protasisText, apodosisText) {
  const cls = String(currentClass || 'other').trim().toLowerCase();
  if (cls && cls !== 'other' && CONDITIONAL_CLASS_PT[cls]) {
    return cls;
  }
  const prot = stripGreekDiacritics(cleanClauseJsonText(protasisText));
  const apod = stripGreekDiacritics(cleanClauseJsonText(apodosisText));
  if (!prot) return 'other';

  if (/(?:^|[\s,.;·(])(?:εαν|καν)(?:$|[\s,.;·)])/.test(prot)) {
    return '3rd';
  }
  if (/(?:^|[\s,.;·(])(?:ει|ειπερ|ειγε)(?:$|[\s,.;·)])/.test(prot)) {
    if (/(?:^|[\s,.;·(])αν(?:$|[\s,.;·)])/.test(apod)) {
      return '2nd';
    }
    return '1st';
  }
  return 'other';
}

// =============================================================================
// 6. FALANTES, CITAÇÕES E TIPOS DE DISCURSO (SPEAKER-QUOTATIONS)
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

export const QUOTE_TYPE_PT = Object.freeze({
  hypothetical: 'Fala hipotética',
  dialogue: 'Diálogo',
  direct: 'Discurso direto',
  indirect: 'Discurso indireto',
  implicit: 'Fala implícita',
  implied: 'Fala implícita',
  oldtestament: 'Citação do AT',
  quotation: 'Citação',
  quote: 'Citação',
  embedded: 'Citação embutida',
  proverb: 'Provérbio / Ditado',
  rhetorical: 'Fala retórica',
  prayer: 'Oração',
  singing: 'Cântico',
  song: 'Cântico',
  shouting: 'Clamor / Brado',
  loud: 'Em alta voz',
  whispering: 'Sussurro',
  thought: 'Pensamento interior',
  internal: 'Pensamento interior',
  letter: 'Carta / Escrito',
  written: 'Texto escrito',
  prophecy: 'Profecia',
  normal: ''
});

export const COMMON_SPEAKERS_PT = Object.freeze({
  god: 'Deus',
  yhwh: 'YHWH',
  yahweh: 'YHWH',
  lord: 'Senhor',
  thelord: 'SENHOR',
  almighty: 'Todo-Poderoso',
  lordgod: 'Senhor Deus',
  lordgodalmighty: 'Senhor Deus Todo-Poderoso',
  jesus: 'Jesus',
  christ: 'Cristo',
  jesuschrist: 'Jesus Cristo',
  sonofman: 'Filho do Homem',
  someonelikeasonofman: 'Alguém semelhante a um filho de homem',
  onelikeasonofman: 'Alguém semelhante a um filho de homem',
  lamb: 'Cordeiro',
  thelamb: 'O Cordeiro',
  alphaandomega: 'Alfa e Ômega',
  firstandlast: 'Primeiro e Último',
  holyspirit: 'Espírito Santo',
  spirit: 'Espírito',
  thespirit: 'O Espírito',
  spiritofgod: 'Espírito de Deus',
  bride: 'A Noiva',
  thebride: 'A Noiva',
  spiritandbride: 'O Espírito e a Noiva',
  voicelikeatrumpet: 'Voz como de trombeta',
  voicefromheaven: 'Voz do céu',
  voicefromthethrone: 'Voz vinda do trono',
  voicefromthealtar: 'Voz vinda do altar',
  loudvoice: 'Grande voz',
  loudvoicefromheaven: 'Grande voz do céu',
  loudvoicefromthethrone: 'Grande voz do trono',
  angel: 'Anjo',
  angelofthelord: 'Anjo do SENHOR',
  mightyangel: 'Anjo forte',
  strongangel: 'Anjo forte',
  gabriel: 'Gabriel',
  michael: 'Miguel',
  fourlivingcreatures: 'Quatro seres viventes',
  livingcreatures: 'Seres viventes',
  twentyfourelders: 'Vinte e quatro anciãos',
  adam: 'Adão',
  eve: 'Eva',
  cain: 'Caim',
  abel: 'Abel',
  noah: 'Noé',
  abraham: 'Abraão',
  abram: 'Abrão',
  sarah: 'Sara',
  sarai: 'Sarai',
  hagar: 'Agar',
  lot: 'Ló',
  isaac: 'Isaque',
  rebekah: 'Rebeca',
  jacob: 'Jacó',
  esau: 'Esaú',
  laban: 'Labão',
  rachel: 'Raquel',
  leah: 'Lia',
  joseph: 'José',
  judah: 'Judá',
  benjamin: 'Benjamim',
  pharaoh: 'Faraó',
  moses: 'Moisés',
  aaron: 'Arão',
  miriam: 'Miriã',
  jethro: 'Jetro',
  joshua: 'Josué',
  caleb: 'Calebe',
  balaam: 'Balaão',
  balak: 'Balaque',
  donkey: 'Jumenta de Balaão',
  deborah: 'Débora',
  gideon: 'Gideão',
  samson: 'Sansão',
  delilah: 'Dalila',
  ruth: 'Rute',
  naomi: 'Noemi',
  boaz: 'Boaz',
  hannah: 'Ana',
  eli: 'Eli',
  samuel: 'Samuel',
  saul: 'Saul',
  jonathan: 'Jônatas',
  david: 'Davi',
  goliath: 'Golias',
  nathan: 'Natã',
  bathsheba: 'Bate-Seba',
  absalom: 'Absalão',
  joab: 'Joabe',
  solomon: 'Salomão',
  rehoboam: 'Roboão',
  jeroboam: 'Jeroboão',
  elijah: 'Elias',
  elisha: 'Eliseu',
  ahab: 'Acabe',
  jezebel: 'Jezabel',
  jehoshaphat: 'Josafá',
  naaman: 'Naamã',
  hezekiah: 'Ezequias',
  josiah: 'Josias',
  nebuchadnezzar: 'Nabucodonosor',
  cyrus: 'Ciro',
  darius: 'Dario',
  ezra: 'Esdras',
  nehemiah: 'Neemias',
  esther: 'Ester',
  mordecai: 'Mardoqueu',
  haman: 'Hamã',
  job: 'Jó',
  eliphaz: 'Elifaz',
  bildad: 'Bildade',
  zophar: 'Zofar',
  elihu: 'Eliú',
  psalmist: 'Salmista',
  isaiah: 'Isaías',
  jeremiah: 'Jeremias',
  ezekiel: 'Ezequiel',
  daniel: 'Daniel',
  hosea: 'Oséias',
  joel: 'Joel',
  amos: 'Amós',
  jonah: 'Jonas',
  micah: 'Miqueias',
  habakkuk: 'Habacuque',
  haggai: 'Ageu',
  zechariah: 'Zacarias',
  malachi: 'Malaquias',
  elizabeth: 'Isabel',
  mary: 'Maria',
  martha: 'Marta',
  lazarus: 'Lázaro',
  johnthebaptist: 'João Batista',
  peter: 'Pedro',
  simonpeter: 'Simão Pedro',
  andrew: 'André',
  james: 'Tiago',
  john: 'João',
  philip: 'Filipe',
  thomas: 'Tomé',
  matthew: 'Mateus',
  judas: 'Judas',
  judasiscariot: 'Judas Iscariotes',
  nicodemus: 'Nicodemos',
  pilate: 'Pilatos',
  herod: 'Herodes',
  caiaphas: 'Caifás',
  stephen: 'Estêvão',
  paul: 'Paulo',
  apollos: 'Apolo',
  cephas: 'Cefas',
  barnabas: 'Barnabé',
  silas: 'Silas',
  timothy: 'Timóteo',
  titus: 'Tito',
  cornelius: 'Cornélio',
  felix: 'Félix',
  festus: 'Festo',
  agrippa: 'Agripa',
  pharisees: 'Fariseus',
  sadducees: 'Saduceus',
  scribes: 'Escribas',
  disciples: 'Discípulos',
  apostles: 'Apóstolos',
  crowd: 'Multidão',
  multitude: 'Multidão',
  people: 'Povo',
  israel: 'Israel',
  israelites: 'Israelitas',
  jews: 'Judeus',
  jewishleaders: 'Líderes judeus',
  chiefpriests: 'Sumos sacerdotes',
  elders: 'Anciãos',
  soldiers: 'Soldados',
  servants: 'Servos',
  babylon: 'Babilônia',
  egypt: 'Egito',
  egyptians: 'Egípcios',
  tyre: 'Tiro',
  sidon: 'Sidom',
  syria: 'Síria',
  aram: 'Arã',
  assyria: 'Assíria',
  moab: 'Moabe',
  edom: 'Edom',
  ammon: 'Amom',
  philistines: 'Filisteus',
  jerusalem: 'Jerusalém',
  samaria: 'Samaria',
  galilee: 'Galileia',
  nazareth: 'Nazaré',
  rome: 'Roma',
  ephesus: 'Éfeso',
  corinth: 'Corinto',
  nineveh: 'Nínive',
  damascus: 'Damasco',
  sodom: 'Sodoma',
  midian: 'Midiã',
  canaan: 'Canaã',
  heaven: 'Céu',
  earth: 'Terra',
  satan: 'Satanás',
  devil: 'Diabo',
  serpent: 'Serpente',
  demon: 'Demônio',
  demons: 'Demônios',
  unclean: 'Espírito imundo',
  uncleanspirit: 'Espírito imundo',
  evilspirit: 'Espírito maligno',
  narrator: 'Narrador',
  scripture: 'Escritura',
  korah: 'Corá'
});

// Rótulos compostos de falantes da base de citações (Clear-Bible/FCBH) que a
// tradução estática precisa resolver sem depender do cache de IA — o cache já
// traduziu "narrator-ROM" como "narrador de 1Co" no aparelho do Fabio.
const SPEAKER_BOOK_PT = Object.freeze({
  GEN: 'Gênesis', EXO: 'Êxodo', LEV: 'Levítico', NUM: 'Números', DEU: 'Deuteronômio',
  JOS: 'Josué', JDG: 'Juízes', RUT: 'Rute', '1SA': '1 Samuel', '2SA': '2 Samuel',
  '1KI': '1 Reis', '2KI': '2 Reis', '1CH': '1 Crônicas', '2CH': '2 Crônicas',
  EZR: 'Esdras', NEH: 'Neemias', EST: 'Ester', JOB: 'Jó', PSA: 'Salmos',
  PRO: 'Provérbios', ECC: 'Eclesiastes', SNG: 'Cantares', ISA: 'Isaías',
  JER: 'Jeremias', LAM: 'Lamentações', EZK: 'Ezequiel', DAN: 'Daniel',
  HOS: 'Oseias', JOL: 'Joel', AMO: 'Amós', OBA: 'Obadias', JON: 'Jonas',
  MIC: 'Miqueias', NAM: 'Naum', HAB: 'Habacuque', ZEP: 'Sofonias', HAG: 'Ageu',
  ZEC: 'Zacarias', MAL: 'Malaquias', MAT: 'Mateus', MRK: 'Marcos', LUK: 'Lucas',
  JHN: 'João', ACT: 'Atos', ROM: 'Romanos', '1CO': '1 Coríntios',
  '2CO': '2 Coríntios', GAL: 'Gálatas', EPH: 'Efésios', PHP: 'Filipenses',
  COL: 'Colossenses', '1TH': '1 Tessalonicenses', '2TH': '2 Tessalonicenses',
  '1TI': '1 Timóteo', '2TI': '2 Timóteo', TIT: 'Tito', PHM: 'Filemom',
  HEB: 'Hebreus', JAS: 'Tiago', '1PE': '1 Pedro', '2PE': '2 Pedro',
  '1JN': '1 João', '2JN': '2 João', '3JN': '3 João', JUD: 'Judas', REV: 'Apocalipse'
});

const SPEAKER_COMPOUND_PATTERNS = [
  {
    re: /^narrator[- ]([1-3]?[A-Z]{2,3})$/i,
    pt: (m) => `narrador de ${SPEAKER_BOOK_PT[m[1].toUpperCase()] || m[1].toUpperCase()}`
  },
  { re: /^we\s*\(the apostles, including paul\)$/i, pt: () => 'nós (os apóstolos, incluindo Paulo)' },
  { re: /^we\s*\(believers\)$/i, pt: () => 'nós (crentes)' },
  { re: /^one of you$/i, pt: () => 'um de vós (interlocutor)' },
  { re: /^molded thing$/i, pt: () => 'coisa formada (o vaso)' },
  { re: /^you\s*\(hypothetical(?:\s+gentile)?\)$/i, pt: (m) => (/gentile/i.test(m[0]) ? 'tu (gentio hipotético)' : 'tu (interlocutor hipotético)') }
];

function translateSpeakerCompoundStaticPt(clean) {
  for (const pat of SPEAKER_COMPOUND_PATTERNS) {
    const m = pat.re.exec(clean);
    if (m) return pat.pt(m);
  }
  return '';
}

const SPEAKER_PREFIX_PATTERNS = [
  { re: /^follower\s+of\s+(.+)$/i, pt: 'Seguidor de' },
  { re: /^followers\s+of\s+(.+)$/i, pt: 'Seguidores de' },
  { re: /^people\s+of\s+(.+)$/i, pt: 'Povo de' },
  { re: /^king\s+of\s+(.+)$/i, pt: 'Rei de' },
  { re: /^queen\s+of\s+(.+)$/i, pt: 'Rainha de' },
  { re: /^men\s+of\s+(.+)$/i, pt: 'Homens de' },
  { re: /^women\s+of\s+(.+)$/i, pt: 'Mulheres de' },
  { re: /^sons\s+of\s+(.+)$/i, pt: 'Filhos de' },
  { re: /^children\s+of\s+(.+)$/i, pt: 'Filhos de' },
  { re: /^elders\s+of\s+(.+)$/i, pt: 'Anciãos de' },
  { re: /^servants\s+of\s+(.+)$/i, pt: 'Servos de' },
  { re: /^servant\s+of\s+(.+)$/i, pt: 'Servo de' },
  { re: /^disciples\s+of\s+(.+)$/i, pt: 'Discípulos de' },
  { re: /^angel\s+of\s+(.+)$/i, pt: 'Anjo de' },
  { re: /^spirit\s+of\s+(.+)$/i, pt: 'Espírito de' },
  { re: /^messenger\s+of\s+(.+)$/i, pt: 'Mensageiro de' },
  { re: /^messengers\s+of\s+(.+)$/i, pt: 'Mensageiros de' },
  { re: /^prophet\s+of\s+(.+)$/i, pt: 'Profeta de' },
  { re: /^prophets\s+of\s+(.+)$/i, pt: 'Profetas de' },
  { re: /^wife\s+of\s+(.+)$/i, pt: 'Esposa de' },
  { re: /^mother\s+of\s+(.+)$/i, pt: 'Mãe de' },
  { re: /^father\s+of\s+(.+)$/i, pt: 'Pai de' },
  { re: /^brother\s+of\s+(.+)$/i, pt: 'Irmão de' },
  { re: /^brothers\s+of\s+(.+)$/i, pt: 'Irmãos de' },
  { re: /^daughter\s+of\s+(.+)$/i, pt: 'Filha de' }
];

// =============================================================================
// 7. PAPÉIS SINTÁTICOS (LOWFAT), PAPÉIS SEMÂNTICOS (FRAME) E ADJUNTOS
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

const NON_ADJUNCT_ROLE_CODES = new Set([
  'v', 'vc', 's', 'o', 'o2', 'io', 'p', 'c', 'cl', 'adv', 'adj', 'cc', 'cs', 'aux', 'neg', 'voc'
]);

// =============================================================================
// 8. OS 93 DOMÍNIOS SEMÂNTICOS OFICIAIS DE LOUW-NIDA (NT) + SDBH (AT)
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
// 9. FUNÇÕES UTILITÁRIAS DE TRADUÇÃO, MODOS DE EXIBIÇÃO E SANITIZAÇÃO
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

export function translateSyntaxNodeTypePt(rawType) {
  const clean = String(rawType || '').trim();
  if (!clean) return '';
  const k = normKey(clean);
  if (SYNTAX_NODE_TYPE_PT[k]) return SYNTAX_NODE_TYPE_PT[k];
  if (SYNTAX_ROLE_PT[k]) return SYNTAX_ROLE_PT[k];
  return clean;
}

export function translateDiffKindPt(rawKind) {
  const clean = String(rawKind || '').trim();
  if (!clean) return 'Diferença de texto / palavras';
  const k = normKey(clean);
  return DIFF_KIND_PT[k] || clean;
}

export function translateConditionalTimePt(rawTime) {
  const clean = String(rawTime || '').trim();
  if (!clean) return '';
  const k = normKey(clean);
  if (CONDITIONAL_TIME_PT[k]) return CONDITIONAL_TIME_PT[k];
  return clean
    .split(/[\/|,;]+/)
    .map((p) => CONDITIONAL_TIME_PT[normKey(p)] || p.trim())
    .filter(Boolean)
    .join(' / ');
}

export function translateConditionalIllocutionPt(rawForce) {
  const clean = String(rawForce || '').trim();
  if (!clean) return '';
  const k = normKey(clean);
  if (CONDITIONAL_ILLOCUTION_PT[k]) return CONDITIONAL_ILLOCUTION_PT[k];
  return clean
    .split(/[\/|,;]+/)
    .map((p) => CONDITIONAL_ILLOCUTION_PT[normKey(p)] || p.trim())
    .filter(Boolean)
    .join(' / ');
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

/**
 * Formata uma glosa respeitando o modo de exibição escolhido para `gloss` (`pt` | `both` | `orig`),
 * aplicando primeiro a curadoria fixa (ex.: `the` -> `o/a`) e sanitizando artefatos de cache.
 */
export function formatGlossByDisplayMode(rawGloss) {
  const orig = String(rawGloss || '').replace(/\s+/g, ' ').trim();
  const mode = getMaculaPtDisplayMode('gloss');
  if (!orig) {
    return { mode, orig: '', pt: '', display: '', secondary: '', combined: '', isTranslated: false };
  }

  const curatedPt = getCuratedGlossPt(orig);
  const cachedPt = curatedPt ? '' : sanitizeCachedGlossPt(getCachedMaculaPt('gloss', orig), orig);
  const pt = curatedPt || cachedPt;
  const hasDiff = Boolean(pt && pt.toLowerCase() !== orig.toLowerCase());

  if (mode === 'orig' || !pt) {
    return {
      mode,
      orig,
      pt,
      display: orig,
      secondary: '',
      combined: orig,
      isTranslated: Boolean(pt)
    };
  }

  if (mode === 'both') {
    return {
      mode,
      orig,
      pt,
      display: pt,
      secondary: hasDiff ? orig : '',
      combined: hasDiff ? `${pt} / ${orig}` : pt,
      isTranslated: true
    };
  }

  return {
    mode,
    orig,
    pt,
    display: pt,
    secondary: '',
    combined: pt,
    isTranslated: true
  };
}

export function translateGlossPt(rawGloss, { fallbackOriginal = false, ignoreDisplayMode = false } = {}) {
  const clean = String(rawGloss || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (ignoreDisplayMode) {
    const curated = getCuratedGlossPt(clean);
    if (curated) return curated;
    const cached = sanitizeCachedGlossPt(getCachedMaculaPt('gloss', clean), clean);
    return cached || (fallbackOriginal ? clean : '');
  }
  const info = formatGlossByDisplayMode(clean);
  if (info.mode === 'orig') {
    return fallbackOriginal ? info.orig : '';
  }
  if (!info.pt) {
    return fallbackOriginal ? info.orig : '';
  }
  return info.combined;
}

/**
 * Formata uma nota/categoria de condicional respeitando o modo escolhido para `note` (`pt` | `both` | `orig`).
 */
export function formatConditionalNoteByDisplayMode(rawNote) {
  const orig = String(rawNote || '').replace(/\s+/g, ' ').trim();
  const mode = getMaculaPtDisplayMode('note');
  if (!orig) {
    return { mode, orig: '', pt: '', display: '', secondary: '', combined: '', isTranslated: false };
  }

  const pt = getCachedMaculaPt('note', orig);
  const hasDiff = Boolean(pt && pt.toLowerCase() !== orig.toLowerCase());

  if (mode === 'orig' || !pt) {
    return {
      mode,
      orig,
      pt,
      display: orig,
      secondary: '',
      combined: orig,
      isTranslated: Boolean(pt)
    };
  }

  if (mode === 'both') {
    return {
      mode,
      orig,
      pt,
      display: pt,
      secondary: hasDiff ? orig : '',
      combined: hasDiff ? `${pt} (${orig})` : pt,
      isTranslated: true
    };
  }

  return {
    mode,
    orig,
    pt,
    display: pt,
    secondary: '',
    combined: pt,
    isTranslated: true
  };
}

export function translateConditionalNotePt(rawNote, { ignoreDisplayMode = false } = {}) {
  const clean = String(rawNote || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (ignoreDisplayMode) {
    return getCachedMaculaPt('note', clean) || clean;
  }
  return formatConditionalNoteByDisplayMode(clean).combined;
}

export function classifySpeakerKindFromName(speakerLabel, fallbackKind = 'other') {
  const low = String(speakerLabel || '').trim().toLowerCase();
  if (!low) return fallbackKind || 'other';
  if (/(?:jesus|christ|cristo|messiah|messias|son of man|filho do homem|filho de homem|lamb|cordeiro|alpha and omega|alfa e ômega|first and last|primeiro e último)/.test(low)) {
    return 'jesus';
  }
  if (/(?:angel|anjo|gabriel|michael|miguel|cherub|querubim|seraph|serafim|living creatures|seres viventes)/.test(low)) {
    return 'angel';
  }
  if (/(?:^|\b)(?:god|deus|yhwh|yahweh|senhor|lord|holy spirit|espírito santo|spirit of god|father|almighty|todo-poderoso)(?:\b|$)|(?:voice like a trumpet|voz como de trombeta|voice from heaven|voz do céu|voice from the throne|voz vinda do trono|loud voice from heaven|grande voz do céu)/.test(low)) {
    return 'divine';
  }
  if (/(?:satan|satanás|devil|diabo|serpent|serpente|demon|demônio|unclean spirit|evil spirit|espírito imundo|espírito maligno|pharisee|fariseu|sadducee|saduceu|scribe|escriba)/.test(low)) {
    return 'adversary';
  }
  if (/(?:crowd|multidão|multitude|people|povo|disciples|discípulos|israelites|israelitas|soldiers|soldados|elders|anciãos|leaders|líderes|men of|women of|followers|seguidores|servants|servos|sons of|filhos de)/.test(low)) {
    return 'group';
  }
  return 'human';
}

export function translateQuoteDeliveryPt(rawDelivery) {
  const clean = String(rawDelivery || '').trim();
  if (!clean) return '';
  const parts = clean.split(/[•|,;/]+/).map((p) => p.trim()).filter(Boolean);
  const out = [];
  const seen = new Set();

  for (const part of parts) {
    const k = normKey(part);
    if (!k || k === 'normal') continue;
    const translated = Object.prototype.hasOwnProperty.call(QUOTE_TYPE_PT, k)
      ? QUOTE_TYPE_PT[k]
      : part;
    if (translated && !seen.has(translated.toLowerCase())) {
      seen.add(translated.toLowerCase());
      out.push(translated);
    }
  }
  return out.join(' • ');
}

function isSingleSpeakerPhraseStaticallyCovered(rawPhrase) {
  const clean = String(rawPhrase || '').trim();
  if (!clean) return true;
  if (translateSpeakerCompoundStaticPt(clean)) return true;

  const parenMatch = /^(.+?)\s*\(([^()]+)\)$/.exec(clean);
  if (parenMatch) {
    return isSingleSpeakerPhraseStaticallyCovered(parenMatch[1])
      && isSingleSpeakerPhraseStaticallyCovered(parenMatch[2]);
  }

  if (Object.prototype.hasOwnProperty.call(COMMON_SPEAKERS_PT, normKey(clean))) {
    return true;
  }

  for (const pat of SPEAKER_PREFIX_PATTERNS) {
    const m = pat.re.exec(clean);
    if (m && m[1]) {
      return isSingleSpeakerPhraseStaticallyCovered(m[1]);
    }
  }

  return false;
}

export function isSpeakerStaticallyTranslatedPt(rawName) {
  const clean = String(rawName || '').trim();
  if (!clean) return true;
  if (clean.includes('|') || clean.includes(',') || clean.includes(';')) {
    const parts = clean.split(/[|,;]+/).map((p) => p.trim()).filter(Boolean);
    return parts.length > 0 && parts.every((p) => isSingleSpeakerPhraseStaticallyCovered(p));
  }
  return isSingleSpeakerPhraseStaticallyCovered(clean);
}

function translateSingleSpeakerPhraseStaticPt(rawPhrase) {
  const clean = String(rawPhrase || '').trim();
  if (!clean) return '';

  // Curadoria estática vence o cache de IA: rótulo composto e nome exato do
  // dicionário não podem ser sobrescritos por tradução guardada errada.
  const compound = translateSpeakerCompoundStaticPt(clean);
  if (compound) return compound;
  const exactFirst = COMMON_SPEAKERS_PT[normKey(clean)];
  if (exactFirst) return exactFirst;

  const cached = getCachedMaculaPt('speaker', clean);
  if (cached) return cached;

  const parenMatch = /^(.+?)\s*\(([^()]+)\)$/.exec(clean);
  if (parenMatch) {
    const left = translateSingleSpeakerPhraseStaticPt(parenMatch[1]);
    const right = translateSingleSpeakerPhraseStaticPt(parenMatch[2]);
    if (left && right && left.toLowerCase() !== right.toLowerCase()) {
      return `${left} (${right})`;
    }
    return left || right || clean;
  }

  const exact = COMMON_SPEAKERS_PT[normKey(clean)];
  if (exact) return exact;

  for (const pat of SPEAKER_PREFIX_PATTERNS) {
    const m = pat.re.exec(clean);
    if (m && m[1]) {
      const target = translateSingleSpeakerPhraseStaticPt(m[1]);
      return `${pat.pt} ${target}`;
    }
  }

  return clean;
}

function computePureSpeakerPt(clean) {
  if (!clean) return '';

  const compound = translateSpeakerCompoundStaticPt(clean);
  if (compound) return compound;
  const exact = COMMON_SPEAKERS_PT[normKey(clean)];
  if (exact) return exact;
  // Rótulo composto por vírgulas todo coberto pela curadoria estática também
  // ignora o cache (ex.: "narrator-ROM, we (believers)" já veio errado dele).
  if ((clean.includes('|') || clean.includes(',') || clean.includes(';'))
    && isSpeakerStaticallyTranslatedPt(clean)) {
    return clean
      .split(/[|,;]+/)
      .map((part) => translateSingleSpeakerPhraseStaticPt(part))
      .filter(Boolean)
      .join(', ');
  }

  const cached = getCachedMaculaPt('speaker', clean);
  if (cached) return cached;

  if (clean.includes('|') || clean.includes(',') || clean.includes(';')) {
    return clean
      .split(/[|,;]+/)
      .map((part) => translateSingleSpeakerPhraseStaticPt(part))
      .filter(Boolean)
      .join(', ');
  }
  return translateSingleSpeakerPhraseStaticPt(clean);
}

export function parseRawSpeakerPayload(rawLabel, rawId = '', rawDelivery = '', rawKind = 'other') {
  const candStrings = [String(rawLabel || '').trim(), String(rawId || '').trim()];
  let parsedObj = null;

  for (const s of candStrings) {
    if (s.startsWith('{') && s.endsWith('}')) {
      try {
        const obj = JSON.parse(s);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          parsedObj = obj;
          break;
        }
      } catch (err) {
        // segue para texto normal
      }
    }
  }

  let cleanId = String(rawId || '').trim();
  let cleanLabel = String(rawLabel || '').trim();
  let deliveryRaw = String(rawDelivery || '').trim();

  if (parsedObj) {
    const alias = typeof parsedObj.Alias === 'string' ? parsedObj.Alias.trim() : '';
    const defId = typeof parsedObj.DefaultCharacterId === 'string' ? parsedObj.DefaultCharacterId.trim() : '';
    const charIds = Array.isArray(parsedObj.CharacterIds)
      ? parsedObj.CharacterIds.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    const qType = typeof parsedObj.QuoteType === 'string' ? parsedObj.QuoteType.trim() : '';
    const qDeliv = typeof parsedObj.QuoteDelivery === 'string' ? parsedObj.QuoteDelivery.trim() : '';

    cleanId = defId || charIds[0] || alias || '';
    if (alias) {
      cleanLabel = alias;
    } else if (charIds.length > 1) {
      cleanLabel = charIds.join(', ');
    } else {
      cleanLabel = defId || charIds[0] || '';
    }

    deliveryRaw = [deliveryRaw, qType, qDeliv].filter(Boolean).join(' • ');
  } else {
    if (cleanId.startsWith('{')) cleanId = '';
    if (cleanLabel.startsWith('{')) cleanLabel = '';
  }

  const finalRaw = cleanLabel || cleanId || '';
  const speakerLabelPurePt = computePureSpeakerPt(finalRaw) || finalRaw || 'Falante';
  const displayMode = getMaculaPtDisplayMode('speaker');
  const hasDiff = Boolean(
    finalRaw &&
    speakerLabelPurePt &&
    speakerLabelPurePt.toLowerCase() !== finalRaw.toLowerCase()
  );

  let speakerLabelPrimary = speakerLabelPurePt;
  let speakerLabelSecondary = '';
  let speakerLabelPt = speakerLabelPurePt;

  if (displayMode === 'orig') {
    speakerLabelPrimary = finalRaw || speakerLabelPurePt;
    speakerLabelSecondary = '';
    speakerLabelPt = speakerLabelPrimary;
  } else if (displayMode === 'both') {
    speakerLabelPrimary = speakerLabelPurePt;
    speakerLabelSecondary = hasDiff ? finalRaw : '';
    speakerLabelPt = hasDiff ? `${speakerLabelPurePt} / ${finalRaw}` : speakerLabelPurePt;
  }

  const deliveryType = translateQuoteDeliveryPt(deliveryRaw);
  const speakerKind = classifySpeakerKindFromName(finalRaw || speakerLabelPurePt, rawKind);

  return {
    speakerId: cleanId || finalRaw,
    speakerLabel: finalRaw,
    speakerLabelPurePt,
    speakerLabelPrimary: speakerLabelPrimary || 'Falante',
    speakerLabelSecondary,
    speakerLabelPt: speakerLabelPt || 'Falante',
    speakerDisplayMode: displayMode,
    speakerKind,
    deliveryType
  };
}

export function translateSpeakerNamePt(rawName, { ignoreDisplayMode = false } = {}) {
  const clean = String(rawName || '').trim();
  if (!clean) return '';

  if (clean.startsWith('{') && clean.endsWith('}')) {
    const parsed = parseRawSpeakerPayload(clean);
    return ignoreDisplayMode ? parsed.speakerLabelPurePt : parsed.speakerLabelPt;
  }

  const purePt = computePureSpeakerPt(clean) || clean;
  if (ignoreDisplayMode) return purePt;

  const mode = getMaculaPtDisplayMode('speaker');
  if (mode === 'orig') return clean;
  if (mode === 'both' && purePt.toLowerCase() !== clean.toLowerCase()) {
    return `${purePt} / ${clean}`;
  }
  return purePt;
}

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

  for (const part of s.split(/[;|]+/)) {
    const clean = part.trim();
    if (!clean) continue;
    const rolePt = SEMANTIC_FRAME_ROLE_PT[normKey(clean)] || clean;
    entries.push({ roleKey: clean, rolePt, targetRef: '', targetRefs: [] });
  }
  return entries;
}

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

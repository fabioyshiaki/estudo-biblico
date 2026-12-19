/**
 * Fundação (Família 1 das 70 ferramentas, 19/12/2026) — motor comum de:
 * 1 Grafo de conhecimento pessoal vivo, 2 Concordância da Biblioteca
 * ancorada na Bíblia, 3 Busca semântica multilíngue offline e
 * 4 Identificador de citação disfarçada.
 *
 * Semântica: índice LSA (TF-IDF + SVD) da ARC no módulo
 * FundacaoSemantica.ebapp (31.105 versículos, vetores int8). Proximidade
 * é Modelo/Inferência com prova visível (termos que aproximaram), nunca
 * fato. Citação bíblica exibida é o texto exato da ARC do módulo.
 * Consulta em português, inglês ou espanhol: dicionário de equivalências
 * teológicas traduz os termos para os radicais da ARC antes da projeção.
 * Nada pesado embutido: sem o módulo, erro honesto em pt-BR (ebapp.js).
 */
import { loadEbAppJson, clearEbAppCache } from './ebapp.js';
import { getBookMeta } from '../core/canon.js';

const STOP = new Set(('a o e de do da dos das em no na nos nas um uma uns umas que se por pelo pela pelos pelas '
  + 'para com sem ao aos seu sua seus suas meu minha teu tua ele ela eles elas nos vos eu tu '
  + 'foi foram era eram ser sao esta estao estava ha havia como mais mas tambem ja nao sim ou quando '
  + 'onde quem qual quais isso isto aquilo esse essa este esta esses essas estes estas aquele aquela '
  + 'lhe lhes me te sobre entre ate apos antes depois porque pois entao assim muito pouco '
  + 'todo toda todos todas outro outra outros outras mesmo mesma dia dias ano anos vez vezes coisa '
  + 'coisas homem homens filho filhos pai mae senhor senhores rei reis terra ceu ceus povo povos '
  + 'disse dizia dizem falar falou fizeram fez faz fazem indo veio vieram vai vao eis aqui ali la '
  + 'ainda agora sempre nunca cada algum alguma nenhum nenhuma qualquer seja sejam sendo tendo sido '
  + 'ter tem tinha tinham pode podem deve devem quer querem sabe sabem ve viu ver olha olhar '
  + 'the and of to in is was were for with that this from by an be are as at on not '
  + 'el la los las un una unos unas que de en y o a con por para se su al del es lo como mas').split(/\s+/));

const SUFFIXES = ['mente', 'idades', 'idade', 'adores', 'adoras', 'ador', 'adora',
  'acoes', 'acao', 'oes', 'ao', 'encias', 'encia', 'antes', 'ante',
  'entes', 'ente', 'ados', 'adas', 'ado', 'ada', 'idos', 'idas',
  'ido', 'ida', 'ando', 'endo', 'indo', 'aram', 'eram', 'iram',
  'aria', 'eria', 'iria', 'asse', 'esse', 'isse', 'ava', 'eva',
  'ou', 'eu', 'iu', 'ei', 'am', 'em', 'es', 's', 'a', 'o', 'e'];

export function normalizeFundacaoText(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function stemFundacao(w) {
  if (w.length <= 4) return w;
  for (const suf of SUFFIXES) {
    if (w.endsWith(suf) && w.length - suf.length >= 3) return w.slice(0, w.length - suf.length);
  }
  return w;
}

export function tokenizeFundacao(text) {
  const out = [];
  for (const w of normalizeFundacaoText(text).match(/[a-z]+/g) || []) {
    if ((w.length < 3 && w !== 'fe') || STOP.has(w)) continue;
    out.push(stemFundacao(w));
  }
  return out;
}

// Equivalências EN/ES (e sinônimos PT) → palavras da ARC. Consulta
// multilíngue offline sem modelo externo: cada termo estrangeiro vira o
// radical português correspondente antes da projeção no índice.
const EQUIV = {
  god: 'deus', lord: 'senhor', christ: 'cristo', jesus: 'jesus', spirit: 'espirito',
  holy: 'santo', faith: 'fe', grace: 'graca', love: 'amor', sin: 'pecado', sins: 'pecado',
  forgiveness: 'perdao', forgive: 'perdoar', mercy: 'misericordia', peace: 'paz',
  comfort: 'consolo', comforts: 'consola', suffer: 'sofrer', suffering: 'sofrimento',
  unjustly: 'injustamente', injustice: 'injustica', righteous: 'justo',
  righteousness: 'justica', justification: 'justificacao', salvation: 'salvacao',
  save: 'salvar', saved: 'salvo', kingdom: 'reino', heaven: 'ceu', earth: 'terra',
  prayer: 'oracao', pray: 'orar', worship: 'adoracao', praise: 'louvor',
  temple: 'templo', sacrifice: 'sacrificio', priest: 'sacerdote', prophet: 'profeta',
  king: 'rei', shepherd: 'pastor', sheep: 'ovelha', lamb: 'cordeiro',
  covenant: 'alianca', law: 'lei', commandment: 'mandamento', wisdom: 'sabedoria',
  truth: 'verdade', life: 'vida', death: 'morte', resurrection: 'ressurreicao',
  cross: 'cruz', blood: 'sangue', bread: 'pao', water: 'agua', light: 'luz',
  darkness: 'trevas', heart: 'coracao', soul: 'alma', body: 'corpo', flesh: 'carne',
  world: 'mundo', people: 'povo', nation: 'nacao', enemy: 'inimigo', war: 'guerra',
  fear: 'temor', hope: 'esperanca', joy: 'alegria', sorrow: 'tristeza',
  anger: 'ira', wrath: 'ira', judgment: 'juizo', glory: 'gloria', honor: 'honra',
  blessing: 'bencao', curse: 'maldicao', promise: 'promessa', miracle: 'milagre',
  healing: 'cura', heal: 'curar', sick: 'enfermo', poor: 'pobre', widow: 'viuva',
  orphan: 'orfao', stranger: 'estrangeiro', exile: 'exilio', captivity: 'cativeiro',
  freedom: 'liberdade', slave: 'escravo', servant: 'servo', master: 'senhor',
  wife: 'mulher', husband: 'marido', children: 'filhos', father: 'pai', mother: 'mae',
  brother: 'irmao', sister: 'irma', marriage: 'casamento', adultery: 'adulterio',
  murder: 'homicidio', steal: 'furtar', lie: 'mentira', pride: 'soberba',
  humility: 'humildade', repentance: 'arrependimento', repent: 'arrepender',
  baptism: 'batismo', church: 'igreja', gospel: 'evangelho', apostle: 'apostolo',
  disciple: 'discipulo', angel: 'anjo', devil: 'diabo', satan: 'satanas',
  hell: 'inferno', eternal: 'eterno', eternity: 'eternidade', creation: 'criacao',
  creator: 'criador', beginning: 'principio', end: 'fim', day: 'dia', night: 'noite',
  morning: 'manha', mountain: 'monte', river: 'rio', sea: 'mar', desert: 'deserto',
  city: 'cidade', jerusalem: 'jerusalem', israel: 'israel', judah: 'juda',
  refuge: 'refugio', strength: 'forca', shield: 'escudo', rock: 'rocha',
  trust: 'confianca', obey: 'obedecer', obedience: 'obediencia', rebellion: 'rebeliao',
  idolatry: 'idolatria', idol: 'idolo', altar: 'altar', offering: 'oferta',
  tithe: 'dizimo', fasting: 'jejum', sabbath: 'sabado', feast: 'festa',
  passover: 'pascoa', wine: 'vinho', oil: 'azeite', gold: 'ouro', silver: 'prata',
  dios: 'deus', senor: 'senhor', cristo: 'cristo', espiritu: 'espirito',
  santo: 'santo', gracia: 'graca', amor: 'amor', pecado: 'pecado', perdon: 'perdao',
  misericordia: 'misericordia', paz: 'paz', consuelo: 'consolo', sufrir: 'sofrer',
  sufrimiento: 'sofrimento', injusticia: 'injustica', justicia: 'justica',
  salvacion: 'salvacao', reino: 'reino', cielo: 'ceu', tierra: 'terra',
  oracion: 'oracao', alabanza: 'louvor', templo: 'templo', sacrificio: 'sacrificio',
  sacerdote: 'sacerdote', profeta: 'profeta', rey: 'rei', pastor: 'pastor',
  oveja: 'ovelha', cordero: 'cordeiro', alianza: 'alianca', ley: 'lei',
  sabiduria: 'sabedoria', verdad: 'verdade', vida: 'vida', muerte: 'morte',
  resurreccion: 'ressurreicao', cruz: 'cruz', sangre: 'sangue', pan: 'pao',
  agua: 'agua', luz: 'luz', tinieblas: 'trevas', corazon: 'coracao', alma: 'alma',
  cuerpo: 'corpo', carne: 'carne', mundo: 'mundo', pueblo: 'povo', enemigo: 'inimigo',
  temor: 'temor', esperanza: 'esperanca', gozo: 'alegria', tristeza: 'tristeza',
  ira: 'ira', juicio: 'juizo', gloria: 'gloria', bendicion: 'bencao',
  promesa: 'promessa', milagro: 'milagre', sanidad: 'cura', pobre: 'pobre',
  viuda: 'viuva', huerfano: 'orfao', exilio: 'exilio', libertad: 'liberdade',
  siervo: 'servo', esposa: 'mulher', esposo: 'marido', hijos: 'filhos',
  padre: 'pai', madre: 'mae', hermano: 'irmao', matrimonio: 'casamento',
  arrepentimiento: 'arrependimento', bautismo: 'batismo', iglesia: 'igreja',
  evangelio: 'evangelho', apostol: 'apostolo', discipulo: 'discipulo',
  angel: 'anjo', diablo: 'diabo', infierno: 'inferno', eterno: 'eterno',
  creacion: 'criacao', principio: 'principio', refugio: 'refugio',
  fortaleza: 'forca', escudo: 'escudo', roca: 'rocha', confianza: 'confianca',
  obediencia: 'obediencia', idolatria: 'idolatria', altar: 'altar',
  ofrenda: 'oferta', diezmo: 'dizimo', ayuno: 'jejum', fiesta: 'festa',
  pascua: 'pascoa', vino: 'vinho', aceite: 'azeite', oro: 'ouro', plata: 'prata',
  consolacao: 'consolo', sofrimento: 'sofrimento', angustia: 'angustia',
  aflicao: 'aflicao', tribulacao: 'tribulacao', redencao: 'redencao',
  santificacao: 'santidade', glorificacao: 'gloria', reconciliacao: 'reconciliacao'
};

let indexCache = null;
let indexPromise = null;

function decodeInt8(b64, scale) {
  const bin = atob(String(b64 || ''));
  const out = new Float32Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    const v = bin.charCodeAt(i);
    out[i] = (v > 127 ? v - 256 : v) * scale;
  }
  return out;
}

export async function loadFundacaoSemantica() {
  if (indexCache) return indexCache;
  if (!indexPromise) {
    indexPromise = (async () => {
      const dados = await loadEbAppJson('fundacao-semantica', 'dados');
      const vocabIndex = new Map((dados.vocab || []).map((t, i) => [t, i]));
      const verseIndex = new Map();
      (dados.versiculos || []).forEach((v, i) => verseIndex.set(`${v[0]}:${v[1]}:${v[2]}`, i));
      indexCache = {
        dims: Number(dados.dims) || 160,
        vocab: dados.vocab || [],
        vocabIndex,
        idf: dados.idf || [],
        termVec: decodeInt8(dados.termVecB64, Number(dados.termScale) || 1),
        docVec: decodeInt8(dados.docVecB64, Number(dados.docScale) || 1),
        verses: dados.versiculos || [],
        verseIndex
      };
      return indexCache;
    })().catch((err) => { indexPromise = null; throw err; });
  }
  return indexPromise;
}

export function clearFundacaoSemanticaCache() {
  indexCache = null;
  indexPromise = null;
  clearEbAppCache('fundacao-semantica');
}

export function arcVerseText(index, book, chapter, verse) {
  if (!index) return '';
  const i = index.verseIndex.get(`${book}:${chapter}:${verse}`);
  return i === undefined ? '' : String(index.verses[i][3] || '');
}

function queryVector(index, text) {
  const { dims, vocabIndex, idf, termVec } = index;
  const q = new Float32Array(dims);
  const used = [];
  const unknown = [];
  const seen = new Set();
  for (const raw of normalizeFundacaoText(text).match(/[a-z]+/g) || []) {
    if ((raw.length < 3 && raw !== 'fe') || STOP.has(raw)) continue;
    const equiv = EQUIV[raw];
    const stem = stemFundacao(equiv || raw);
    const j = vocabIndex.get(stem);
    if (j === undefined) {
      if (!seen.has(raw)) unknown.push(raw);
      seen.add(raw);
      continue;
    }
    if (seen.has(stem)) continue;
    seen.add(stem);
    used.push({ termo: raw, radical: stem, traduzido: equiv && equiv !== raw ? equiv : '' });
    const w = idf[j] || 1;
    const base = j * dims;
    for (let d = 0; d < dims; d += 1) q[d] += w * termVec[base + d];
  }
  let norm = 0;
  for (let d = 0; d < dims; d += 1) norm += q[d] * q[d];
  norm = Math.sqrt(norm) || 1;
  for (let d = 0; d < dims; d += 1) q[d] /= norm;
  return { q, used, unknown };
}

function topHits(index, q, limit, exclude = null) {
  const { dims, docVec, verses } = index;
  const scored = [];
  for (let i = 0; i < verses.length; i += 1) {
    if (exclude && exclude.has(i)) continue;
    let s = 0;
    const base = i * dims;
    for (let d = 0; d < dims; d += 1) s += docVec[base + d] * q[d];
    scored.push([s, i]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  return scored.slice(0, limit);
}

// Prova visível: termos do versículo mais próximos da consulta no espaço
// latente + termos literais compartilhados.
function whyTerms(index, q, verseText, used) {
  const { dims, vocabIndex, termVec } = index;
  const usedStems = new Set(used.map((u) => u.radical));
  const cand = [];
  for (const stem of new Set(tokenizeFundacao(verseText))) {
    const j = vocabIndex.get(stem);
    if (j === undefined) continue;
    let s = 0;
    const base = j * dims;
    let tn = 0;
    for (let d = 0; d < dims; d += 1) { s += termVec[base + d] * q[d]; tn += termVec[base + d] ** 2; }
    cand.push({ stem, score: s / (Math.sqrt(tn) || 1), literal: usedStems.has(stem) });
  }
  cand.sort((a, b) => (b.literal - a.literal) || (b.score - a.score));
  return cand.slice(0, 5);
}

export async function searchSemantic(text, { limit = 60 } = {}) {
  const index = await loadFundacaoSemantica();
  const { q, used, unknown } = queryVector(index, text);
  if (!used.length) return { used, unknown, hits: [], totalVerses: index.verses.length };
  const hits = topHits(index, q, limit).map(([score, i]) => {
    const [book, chapter, verse, verseText] = index.verses[i];
    return {
      book, chapter, verse, text: verseText, score,
      why: whyTerms(index, q, verseText, used)
    };
  });
  return { used, unknown, hits, totalVerses: index.verses.length };
}

function ngrams(tokens, n) {
  const out = new Set();
  for (let i = 0; i + n <= tokens.length; i += 1) out.add(tokens.slice(i, i + n).join(' '));
  return out;
}

/**
 * Citação disfarçada: combina correspondência literal (n-gramas de
 * radicais contra o texto da ARC) com proximidade semântica. Literal
 * forte = Fato verificável; o resto é candidato Inferência com escore.
 */
export async function identifyCitation(text, { limit = 30 } = {}) {
  const index = await loadFundacaoSemantica();
  const clean = String(text || '').trim();
  const { q, used, unknown } = queryVector(index, clean);
  // Comparação literal tolera flexão verbal (cobre/cobrirá): chave de
  // 5 letras do radical, só nesta conferência — o índice usa o radical cheio.
  const litKey = (t) => t.slice(0, 5);
  const inTokens = tokenizeFundacao(clean).map(litKey);
  const inTri = ngrams(inTokens, 3);
  const inBi = ngrams(inTokens, 2);
  const inSet = new Set(inTokens);
  const semantic = new Map(topHits(index, q, 400).map(([s, i]) => [i, s]));
  const candIdx = new Set(semantic.keys());
  // Varredura literal em todos os versículos: 31 mil textos curtos, local.
  const literal = new Map();
  index.verses.forEach((v, i) => {
    const vt = tokenizeFundacao(v[3]).map(litKey);
    if (!vt.length) return;
    let tri = 0;
    for (const g of ngrams(vt, 3)) if (inTri.has(g)) tri += 1;
    let bi = 0;
    for (const g of ngrams(vt, 2)) if (inBi.has(g)) bi += 1;
    let shared = 0;
    for (const t of new Set(vt)) if (inSet.has(t)) shared += 1;
    if (tri || bi >= 1 || shared >= 3) {
      literal.set(i, { tri, bi, shared, verseTokens: new Set(vt).size });
      candIdx.add(i);
    }
  });
  const hits = [...candIdx].map((i) => {
    const [book, chapter, verse, verseText] = index.verses[i];
    const lit = literal.get(i) || { tri: 0, bi: 0, shared: 0, verseTokens: 1 };
    const sem = semantic.get(i) || 0;
    const coverage = lit.shared / Math.max(1, Math.min(inSet.size, lit.verseTokens));
    const score = sem * 0.55 + Math.min(1, lit.tri * 0.34 + lit.bi * 0.12) * 0.3 + coverage * 0.15;
    return {
      book, chapter, verse, text: verseText, score, semantic: sem,
      literal: lit, coverage,
      selo: lit.tri >= 2 || coverage >= 0.75 ? 'Fato' : 'Inferência',
      why: whyTerms(index, q, verseText, used)
    };
  }).filter((h) => h.score > 0.08)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return { used, unknown, hits };
}

// ---- Concordância da Biblioteca: formas de referência e classificação ----

const REF_ALIASES = {
  1: ['Gn', 'Gen', 'Gênesis', 'Genesis'], 2: ['Êx', 'Ex', 'Êxodo', 'Exodo'],
  3: ['Lv', 'Levítico'], 4: ['Nm', 'Números'], 5: ['Dt', 'Deuteronômio'],
  6: ['Js', 'Josué'], 7: ['Jz', 'Juízes'], 8: ['Rt', 'Rute'],
  9: ['1Sm', '1 Samuel', 'I Samuel'], 10: ['2Sm', '2 Samuel', 'II Samuel'],
  11: ['1Rs', '1 Reis', 'I Reis'], 12: ['2Rs', '2 Reis', 'II Reis'],
  13: ['1Cr', '1 Crônicas'], 14: ['2Cr', '2 Crônicas'], 15: ['Ed', 'Esdras'],
  16: ['Ne', 'Neemias'], 17: ['Et', 'Ester'], 18: ['Jó', 'Jo'],
  19: ['Sl', 'Salmos', 'Salmo', 'Ps'], 20: ['Pv', 'Provérbios', 'Prov'],
  21: ['Ec', 'Eclesiastes'], 22: ['Ct', 'Cantares', 'Cântico dos Cânticos'],
  23: ['Is', 'Isaías'], 24: ['Jr', 'Jeremias'], 25: ['Lm', 'Lamentações'],
  26: ['Ez', 'Ezequiel'], 27: ['Dn', 'Daniel'], 28: ['Os', 'Oseias'],
  29: ['Jl', 'Joel'], 30: ['Am', 'Amós'], 31: ['Ob', 'Obadias'],
  32: ['Jn', 'Jonas'], 33: ['Mq', 'Miqueias'], 34: ['Na', 'Naum'],
  35: ['Hc', 'Habacuque'], 36: ['Sf', 'Sofonias'], 37: ['Ag', 'Ageu'],
  38: ['Zc', 'Zacarias'], 39: ['Ml', 'Malaquias'], 40: ['Mt', 'Mateus'],
  41: ['Mc', 'Marcos'], 42: ['Lc', 'Lucas'], 43: ['Jo', 'João'],
  44: ['At', 'Atos'], 45: ['Rm', 'Romanos', 'Rom'], 46: ['1Co', '1 Coríntios', 'I Coríntios'],
  47: ['2Co', '2 Coríntios', 'II Coríntios'], 48: ['Gl', 'Gálatas'],
  49: ['Ef', 'Efésios'], 50: ['Fp', 'Filipenses'], 51: ['Cl', 'Colossenses'],
  52: ['1Ts', '1 Tessalonicenses'], 53: ['2Ts', '2 Tessalonicenses'],
  54: ['1Tm', '1 Timóteo'], 55: ['2Tm', '2 Timóteo'], 56: ['Tt', 'Tito'],
  57: ['Fm', 'Filemom'], 58: ['Hb', 'Hebreus'], 59: ['Tg', 'Tiago'],
  60: ['1Pe', '1 Pedro', 'I Pedro'], 61: ['2Pe', '2 Pedro', 'II Pedro'],
  62: ['1Jo', '1 João'], 63: ['2Jo', '2 João'], 64: ['3Jo', '3 João'],
  65: ['Jd', 'Judas'], 66: ['Ap', 'Apocalipse']
};

export function referenceSearchForms(book, chapter, verse) {
  const meta = getBookMeta(book);
  const names = [...new Set([meta.abbr, meta.name, ...(REF_ALIASES[book] || [])])].filter(Boolean);
  const forms = [];
  for (const name of names) {
    forms.push(`${name} ${chapter}:${verse}`, `${name} ${chapter}.${verse}`,
      `${name} ${chapter},${verse}`);
  }
  return [...new Set(forms)];
}

export function classifyLibrarySnippet(snippet, book, chapter, verse, verseText) {
  const normSnippet = normalizeFundacaoText(snippet);
  const forms = referenceSearchForms(book, chapter, verse);
  const hasRef = forms.some((f) => normSnippet.includes(normalizeFundacaoText(f)));
  const verseStems = new Set(tokenizeFundacao(verseText));
  const snipStems = new Set(tokenizeFundacao(snippet));
  let shared = 0;
  for (const t of verseStems) if (snipStems.has(t)) shared += 1;
  const coverage = verseStems.size ? shared / verseStems.size : 0;
  if (coverage >= 0.55) return { tipo: 'Citação literal', selo: 'Fato', coverage };
  if (hasRef) return { tipo: 'Referência explícita', selo: 'Fato', coverage };
  return { tipo: 'Discussão provável', selo: 'Inferência', coverage };
}

// ---- Grafo: ligações manuais, fixados e citações confirmadas (locais) ----

const GRAPH_KEY = 'go_bible_fundacao_grafo_v1';
const CITATION_KEY = 'go_bible_fundacao_citacoes_v1';

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch (err) { return fallback; }
}

function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (err) { /* aparelho cheio: segue */ }
}

export function loadGraphPersonal() {
  const data = readJson(GRAPH_KEY, { links: [], pins: [], removed: [] });
  return {
    links: Array.isArray(data.links) ? data.links : [],
    pins: Array.isArray(data.pins) ? data.pins : [],
    removed: Array.isArray(data.removed) ? data.removed : []
  };
}

export function saveGraphPersonal(data) { writeJson(GRAPH_KEY, data); }

export function loadConfirmedCitations() {
  const data = readJson(CITATION_KEY, { items: [] });
  return Array.isArray(data.items) ? data.items : [];
}

export function saveConfirmedCitations(items) { writeJson(CITATION_KEY, { items }); }

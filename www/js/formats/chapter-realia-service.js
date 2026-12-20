/**
 * Realia do Capítulo (N25, Fase 2 Lote 13, 19/12/2026): plantas,
 * animais, minerais/pedras, objetos/vestes e alimentos de um capítulo.
 *
 * Cruzamento só de dados já no tablet, sem módulo novo:
 *  1. Léxicos temáticos UBS (UBSOpenLicense.ebapp, fauna/flora/realia)
 *     via ubsTematicoDoCapitulo — verbete entra se cita o capítulo;
 *  2. Tokens do capítulo no Texto Original (strong, lemma, domínio,
 *     glosa) casados pelo lema normalizado, para Strong/glosa/domínio
 *     e para candidatos sem verbete UBS (selo Inferência);
 *  3. Dicionário UBS por Strong (ubsDicionarioPorStrong) e foto de
 *     museu (objetosMuseusBusca) só sob demanda, na tela.
 * Módulo ausente degrada nomeando o arquivo; vazio não é erro.
 * Identificação debatida (texto da UBS ou título ainda transliterado)
 * recebe selo Inferência — nada é inventado para preencher lacuna.
 */
import { getMaculaChapterTokens } from './macula-service.js';
import { limparCodigosReferenciaUbs } from '../core/canon.js';
import {
  ubsTematicoDoCapitulo, ubsDicionarioPorStrong, objetosMuseusBusca
} from './fontes-novas-service.js';

export const REALIA_CATEGORIES = Object.freeze([
  { id: 'plantas', label: 'Plantas e Árvores', color: '#65a30d' },
  { id: 'animais', label: 'Animais', color: '#3a4452' },
  { id: 'minerais', label: 'Minerais e Pedras', color: '#78716c' },
  { id: 'objetos', label: 'Objetos e Vestes', color: '#7b4a21' },
  { id: 'alimentos', label: 'Alimentos', color: '#ee6c00' }
]);

const MINERAL_RE = /pedra|ferro|ouro|prata|bronze|cobre|metal|mineral|mármore|alabastro|ônix|safira|rubi|esmeralda|jaspe|coral|pérola|marfim|argila|barro/i;
const DEBATED_RE = /debat|incert|não se sabe|nao se sabe|identifica[çc][ãa]o (é )?(discut|debat|duvidos)|talvez seja|possivelmente (é|seja)|há dúvida|ha duvida|controvers/i;
const SKIP_TITLE_RE = /sumário|introdução|bibliografia|glossário|referências$/i;

function clean(value) { return String(value == null ? '' : value).trim(); }

/** Lema comparável: sem pontos vocálicos hebraicos nem acentos gregos. */
export function normalizeRealiaLemma(value) {
  return clean(value)
    .replace(/[֑-ׇ]/g, '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/ς/g, 'σ')
    .toLowerCase()
    .replace(/[^a-zα-ωא-ת]/g, '');
}

function lemmaParts(lema) {
  return clean(lema).split(/[,;]/).map((p) => p.trim()).filter(Boolean);
}

function categoryOf(colecao, chave, tituloPt) {
  const top = clean(chave).split('.')[0];
  if (colecao === 'fauna') return 'animais';
  if (colecao === 'flora') return top === '3' ? 'alimentos' : 'plantas';
  // realia: 9 = comida e bebida; título mineral vai para Minerais.
  if (top === '9') return 'alimentos';
  if (MINERAL_RE.test(clean(tituloPt))) return 'minerais';
  return 'objetos';
}

function parseDados(row) {
  try {
    const d = typeof row.dados_json === 'string' ? JSON.parse(row.dados_json) : row.dados_json;
    return d && typeof d === 'object' ? d : {};
  } catch (err) { return {}; }
}

function ubsItem(row, book, chapter, tokensByLemma) {
  const tituloPt = clean(row.titulo_pt);
  if (!tituloPt || SKIP_TITLE_RE.test(tituloPt)) return null;
  if (clean(row.chave) === '0' || clean(row.chave).startsWith('0.')) return null;
  const dados = parseDados(row);
  const verses = new Set();
  const lemas = [];
  const translits = [];
  for (const secao of (Array.isArray(dados.secoes) ? dados.secoes : [])) {
    for (const conj of (Array.isArray(secao.conjuntos_linguisticos) ? secao.conjuntos_linguisticos : [])) {
      const refs = (Array.isArray(conj.referencias) ? conj.referencias : [])
        .filter((r) => Number(r.livro_num) === book && Number(r.capitulo) === chapter);
      if (!refs.length) continue;
      refs.forEach((r) => { if (Number(r.versiculo) >= 1) verses.add(Number(r.versiculo)); });
      lemmaParts(conj.lema).forEach((p) => { if (!lemas.includes(p)) lemas.push(p); });
      if (clean(conj.transliteracao) && !translits.includes(clean(conj.transliteracao))) {
        translits.push(clean(conj.transliteracao));
      }
    }
  }
  if (!verses.size) return null;

  const paragraphs = [];
  let debated = false;
  for (const secao of (Array.isArray(dados.secoes) ? dados.secoes : [])) {
    for (const p of (Array.isArray(secao.paragrafos) ? secao.paragrafos : [])) {
      const pt = clean(p && p.pt);
      const en = clean(p && p.en);
      if (DEBATED_RE.test(pt) || DEBATED_RE.test(en)) debated = true;
      if (pt && paragraphs.length < 3) paragraphs.push(limparCodigosReferenciaUbs(pt));
    }
  }
  // Título ainda na forma transliterada/inglesa da fonte (ex.: verbetes
  // de aves impuras de Lv 11) = identificação não assentada na UBS.
  const tituloEn = clean(row.titulo_en);
  const untranslated = Boolean(tituloEn) && tituloPt.toLowerCase() === tituloEn.toLowerCase();
  if (untranslated) debated = true;

  const matched = [];
  const seenToken = new Set();
  for (const lema of lemas) {
    for (const token of (tokensByLemma.get(normalizeRealiaLemma(lema)) || [])) {
      const key = `${token.verse}|${token.posIdx}|${token.lemma}`;
      if (seenToken.has(key)) continue;
      seenToken.add(key);
      matched.push(token);
    }
  }
  const strongs = [...new Set(matched.map((t) => clean(t.strong)).filter(Boolean))];
  const glosses = [...new Set(matched
    .map((t) => clean(t.glossPt) || clean(t.glossEn)).filter(Boolean))];
  const domains = [...new Set(matched.map((t) => clean(t.domainPt)).filter(Boolean))];

  return {
    id: `ubs:${row.colecao}:${row.chave}`,
    source: 'ubs',
    category: categoryOf(row.colecao, row.chave, tituloPt),
    colecao: clean(row.colecao),
    chave: clean(row.chave),
    namePt: tituloPt,
    nameEn: tituloEn,
    lemas,
    translits,
    strongs,
    glosses,
    domains,
    verses: [...verses].sort((a, b) => a - b),
    explanation: paragraphs,
    debated,
    untranslated,
    tokenMatched: matched.length > 0
  };
}

/** Categoria de um token sem verbete UBS, só onde o domínio é preciso. */
function tokenCategory(token) {
  const domain = clean(token.domainPt);
  const ln = Number(String(token.lnCode || token.domainCode || '').split('.')[0]);
  if (token.testament === 'NT' && Number.isFinite(ln)) {
    if (ln === 2) return 'minerais';
    if (ln === 3) return 'plantas';
    if (ln === 4) return 'animais';
    if (ln === 5) return 'alimentos';
    if (ln === 6 || ln === 49) return 'objetos';
    return '';
  }
  if (/plantas e alimentos/i.test(domain)) return 'plantas';
  if (/artefatos e objetos/i.test(domain)) return 'objetos';
  return '';
}

function tokenOnlyItems(tokens, coveredLemmas) {
  const byKey = new Map();
  for (const token of tokens) {
    const lemma = clean(token.lemma);
    if (!lemma || token.isImplicit) continue;
    const norm = normalizeRealiaLemma(lemma);
    if (!norm || coveredLemmas.has(norm)) continue;
    const category = tokenCategory(token);
    if (!category) continue;
    const key = `${category}|${norm}|${clean(token.strong)}`;
    if (!byKey.has(key)) {
      byKey.set(key, {
        id: `token:${key}`,
        source: 'token',
        category,
        colecao: '',
        chave: '',
        namePt: clean(token.glossPt) || clean(token.glossEn) || lemma,
        nameEn: '',
        lemas: [lemma],
        translits: clean(token.translit) ? [clean(token.translit)] : [],
        strongs: clean(token.strong) ? [clean(token.strong)] : [],
        glosses: [clean(token.glossPt) || clean(token.glossEn)].filter(Boolean),
        domains: [clean(token.domainPt)].filter(Boolean),
        verses: [],
        explanation: [],
        debated: true,
        untranslated: false,
        tokenMatched: true
      });
    }
    const item = byKey.get(key);
    if (Number(token.verse) >= 1 && !item.verses.includes(Number(token.verse))) {
      item.verses.push(Number(token.verse));
    }
  }
  const items = [...byKey.values()];
  items.forEach((i) => i.verses.sort((a, b) => a - b));
  return items;
}

/**
 * Realia de um capítulo. Nunca rejeita por módulo ausente: devolve
 * `degraded` nomeando o arquivo e o que ainda dá para mostrar.
 */
export async function loadChapterRealia(book, chapter) {
  const b = Number(book) || 0;
  const c = Number(chapter) || 0;
  const degraded = [];
  const withTimeout = (promise, ms) => Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(null), ms))
  ]);
  const [tokensResult, ubsResult] = await Promise.all([
    withTimeout(getMaculaChapterTokens(b, c), 20000)
      .then((r) => r || { available: false, tokens: [], timeout: true })
      .catch((err) => ({ available: false, tokens: [], error: err })),
    withTimeout(ubsTematicoDoCapitulo(b, c), 20000).then(
      (rows) => (rows === null ? { rows: null, timeout: true } : { rows: Array.isArray(rows) ? rows : [] }),
      (err) => ({ rows: null, error: err })
    )
  ]);

  const tokens = tokensResult && Array.isArray(tokensResult.tokens) ? tokensResult.tokens : [];
  const maculaAvailable = Boolean(tokensResult && tokensResult.available);
  if (!maculaAvailable) {
    degraded.push('Texto Original (macula_bible.db) não encontrado no aparelho: '
      + 'sem Strong, glosa e candidatos por domínio; os verbetes UBS do capítulo seguem abaixo.');
  }

  const tokensByLemma = new Map();
  for (const token of tokens) {
    const norm = normalizeRealiaLemma(token.lemma);
    if (!norm) continue;
    if (!tokensByLemma.has(norm)) tokensByLemma.set(norm, []);
    tokensByLemma.get(norm).push(token);
  }

  let items = [];
  const ubsAvailable = Array.isArray(ubsResult.rows);
  if (!ubsAvailable) {
    degraded.push('UBSOpenLicense.ebapp não instalado ou ilegível: sem os léxicos de fauna, '
      + 'flora e realia, restam só os candidatos do Texto Original. Baixe o arquivo na conversa, '
      + 'mova para EstudoBiblico/Download e abra o aplicativo.');
  } else {
    items = ubsResult.rows
      .map((row) => ubsItem(row, b, c, tokensByLemma))
      .filter(Boolean);
  }

  const coveredLemmas = new Set();
  items.forEach((item) => item.lemas.forEach((lema) => {
    const norm = normalizeRealiaLemma(lema);
    if (norm) coveredLemmas.add(norm);
  }));
  const candidates = maculaAvailable ? tokenOnlyItems(tokens, coveredLemmas) : [];

  const all = [...items, ...candidates].sort((x, y) => {
    const cx = REALIA_CATEGORIES.findIndex((cat) => cat.id === x.category);
    const cy = REALIA_CATEGORIES.findIndex((cat) => cat.id === y.category);
    if (cx !== cy) return cx - cy;
    if (x.source !== y.source) return x.source === 'ubs' ? -1 : 1;
    return (x.verses[0] || 0) - (y.verses[0] || 0)
      || x.namePt.localeCompare(y.namePt, 'pt-BR');
  });

  const counts = {};
  REALIA_CATEGORIES.forEach((cat) => {
    counts[cat.id] = all.filter((i) => i.category === cat.id).length;
  });

  return {
    book: b,
    chapter: c,
    items: all,
    counts,
    ubsCount: items.length,
    candidateCount: candidates.length,
    tokenCount: tokens.length,
    edition: clean(tokensResult && tokensResult.edition),
    maculaAvailable,
    ubsAvailable,
    degraded
  };
}

/**
 * Verbete do dicionário semântico UBS por Strong (sob demanda).
 * Devolve definição curta em pt-BR quando a fonte a traz; sem
 * inventar tradução quando só há inglês (declara o idioma).
 */
export async function loadRealiaDictionaryEntry(strong) {
  const rows = await ubsDicionarioPorStrong(strong);
  const out = [];
  for (const row of (Array.isArray(rows) ? rows : [])) {
    let dados = {};
    try { dados = JSON.parse(row.dados_json || '{}'); } catch (err) { dados = {}; }
    const definitions = [];
    for (const base of (Array.isArray(dados.BaseForms) ? dados.BaseForms : [])) {
      for (const meaning of (Array.isArray(base.LEXMeanings) ? base.LEXMeanings : [])) {
        for (const sense of (Array.isArray(meaning.LEXSenses) ? meaning.LEXSenses : [])) {
          const text = clean(sense.DefinitionShort) || clean(sense.DefinitionLong);
          if (text) definitions.push({ lang: clean(sense.LanguageCode) || 'pt', text });
        }
      }
    }
    out.push({
      lingua: clean(row.lingua),
      lema: clean(row.lema),
      definitions: definitions.slice(0, 3)
    });
  }
  return out;
}

/**
 * Foto de objeto semelhante de museu (sob demanda, só Objetos/Minerais):
 * busca pelo nome em inglês do verbete. Quem chama só exibe se a
 * imagem carregar dentro do app; se não carregar, sem foto.
 */
export async function loadRealiaMuseumPhoto(nameEn) {
  const words = clean(nameEn).toLowerCase()
    .replace(/[^a-z\s-]/g, ' ').split(/\s+/)
    .filter((w) => w.length >= 4 && !['with', 'from', 'that', 'this'].includes(w));
  for (const word of words.slice(0, 3)) {
    const result = await objetosMuseusBusca(word, 6, 0);
    const items = result && Array.isArray(result.items) ? result.items : [];
    const withImage = items.find((i) => clean(i.imagem_pequena_url) || clean(i.imagem_url));
    if (withImage) {
      return {
        term: word,
        title: clean(withImage.titulo),
        museum: clean(withImage.museu),
        license: clean(withImage.licenca) || 'CC0-1.0',
        credit: clean(withImage.credito),
        imageUrl: clean(withImage.imagem_pequena_url) || clean(withImage.imagem_url)
      };
    }
  }
  return null;
}

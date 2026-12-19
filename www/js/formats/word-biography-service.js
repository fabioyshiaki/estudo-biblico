/**
 * Motor de Biografia da Palavra (Item 9 do plano das 24 ferramentas,
 * 19/12/2026).
 *
 * A vida de um lema na Bíblia inteira: ocorrências da base do Texto
 * Original, distribuição canônica por livro, colocações frequentes
 * (vizinhos no mesmo versículo), como traduções em português o
 * renderizam (RenderizacoesPT — nunca rotulado ARC) e, sob demanda,
 * Septuaginta/Peshitta em amostra das ocorrências e verbete UBS.
 * Trava anti-falácia etimológica: nenhum sentido é afirmado sem a
 * lista clicável de ocorrências que o sustenta — a tela mostra
 * ocorrências, não conclusões de dicionário disfarçadas.
 * Ocorrências/colocações/renderizações = Fato; divisão em sentidos
 * = Inferência (não calculada aqui).
 */
import { getBookName } from '../core/canon.js';
import {
  searchMaculaOccurrences, getMaculaVerseBundle
} from './macula-service.js';
import { getRenderizacoesDoStrong } from './renderizacoes-pt-service.js';
import {
  lxxVersiculo, orientaisDoVersiculo, ubsDicionarioPorStrong
} from './fontes-novas-service.js';

const OCCURRENCE_LIMIT = 500;
const COLLOCATION_SAMPLE = 48;
const STOP_LEMMAS = new Set([
  'ו', 'ה', 'ב', 'ל', 'מ', 'כ', 'את', 'אל', 'על', 'מן', 'אשר', 'כי',
  'לא', 'הוא', 'היא', 'כל', 'זה', 'אני', 'אתה', 'הם',
  'καί', 'δέ', 'ὁ', 'ἐν', 'εἰς', 'ἐκ', 'πρός', 'διά', 'κατά',
  'μετά', 'περί', 'ὑπό', 'ἀπό', 'ἐπί', 'παρά', 'ὡς', 'ὅτι', 'γάρ',
  'οὖν', 'ἀλλά', 'οὐ', 'μή', 'ἐγώ', 'σύ', 'αὐτός', 'οὗτος', 'ἐκεῖνος'
]);

function withTimeout(promise, fallback, ms = 12000) {
  return Promise.race([
    promise,
    new Promise((resolve) => { setTimeout(() => resolve(fallback), ms); })
  ]);
}

export function normalizeStrong(value) {
  const clean = String(value || '').trim().toUpperCase();
  return /^[GH]\d{1,5}$/.test(clean) ? clean : '';
}

/**
 * Núcleo: ocorrências, distribuição, colocações e renderizações.
 * Sem base no aparelho, occurrences volta vazio e available=false
 * quando a consulta nem responde.
 */
export async function getWordBiography({ strong = '', lemma = '' } = {}) {
  const s = normalizeStrong(strong);
  const l = String(lemma || '').trim();
  if (!s && !l) {
    return { available: true, occurrences: [], truncated: false,
      distribution: [], collocations: [], renderizacoes: [],
      renderizacoesError: '', lemma: '', translit: '', gloss: '' };
  }
  const occurrences = await withTimeout(
    searchMaculaOccurrences({
      strong: s, lemma: s ? '' : l, limit: OCCURRENCE_LIMIT
    }).catch(() => null),
    null
  );
  if (occurrences === null) {
    return { available: false, occurrences: [], truncated: false,
      distribution: [], collocations: [], renderizacoes: [],
      renderizacoesError: '', lemma: l, translit: '', gloss: '' };
  }
  const truncated = occurrences.length >= OCCURRENCE_LIMIT;

  const byBook = new Map();
  for (const occ of occurrences) {
    byBook.set(occ.book, (byBook.get(occ.book) || 0) + 1);
  }
  const distribution = [...byBook.entries()]
    .map(([book, count]) => ({ book, name: getBookName(book), count }))
    .sort((a, b) => a.book - b.book);

  const collocationCounts = new Map();
  const sample = occurrences.slice(0, COLLOCATION_SAMPLE);
  const seenVerses = new Set();
  for (const occ of sample) {
    const key = `${occ.book}|${occ.chapter}|${occ.verse}`;
    if (seenVerses.has(key)) continue;
    seenVerses.add(key);
    const bundle = await withTimeout(
      getMaculaVerseBundle(occ.book, occ.chapter, occ.verse)
        .catch(() => null),
      null, 6000
    );
    if (!bundle || !bundle.available) continue;
    const seenInVerse = new Set();
    for (const token of bundle.tokens || []) {
      const lemmaNeighbor = String(token.lemma || '').trim();
      if (!lemmaNeighbor || STOP_LEMMAS.has(lemmaNeighbor)) continue;
      if (s && token.strong === s) continue;
      if (!s && lemmaNeighbor === l) continue;
      if (seenInVerse.has(lemmaNeighbor)) continue;
      seenInVerse.add(lemmaNeighbor);
      const current = collocationCounts.get(lemmaNeighbor)
        || { lemma: lemmaNeighbor, strong: token.strong || '',
          gloss: token.glossDisplay || '', count: 0 };
      current.count += 1;
      collocationCounts.set(lemmaNeighbor, current);
    }
  }
  const collocations = [...collocationCounts.values()]
    .filter((c) => c.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, 24);

  let renderizacoes = [];
  let renderizacoesError = '';
  if (s) {
    const rows = await withTimeout(
      getRenderizacoesDoStrong(s)
        .catch((err) => ({ __error: String((err && err.message) || err || '') })),
      { __error: 'tempo esgotado' }
    );
    if (rows && rows.__error) renderizacoesError = rows.__error;
    else if (Array.isArray(rows)) {
      renderizacoes = rows.map((row) => ({
        surface: row.surface,
        count: (Number(row.eflomal) || 0) + (Number(row.gloss) || 0),
        editions: Number(row.edicoes) || 0
      })).filter((r) => r.surface && r.count > 0);
    }
  }

  const first = occurrences[0] || {};
  return {
    available: true,
    occurrences,
    truncated,
    distribution,
    collocations,
    collocationSampleVerses: seenVerses.size,
    renderizacoes,
    renderizacoesError,
    lemma: first.lemma || l,
    translit: first.translit || '',
    gloss: first.glossDisplay || ''
  };
}

/**
 * Grupos sob demanda: LXX e Peshitta em amostra das ocorrências,
 * verbete UBS. Cada fonte degrada sozinha com o erro em pt-BR.
 */
export async function getWordBiographyGroups({ strong = '', occurrences = [] } = {}) {
  const s = normalizeStrong(strong);
  const sample = occurrences.slice(0, 8);
  const [lxxRows, orientalRows, ubsRows] = await Promise.all([
    Promise.all(sample.map(async (occ) => {
      const row = await withTimeout(
        lxxVersiculo(occ.book, occ.chapter, occ.verse)
          .catch((err) => ({ __error: String((err && err.message) || err || '') })),
        { __error: 'tempo esgotado' }, 8000
      );
      return { occ, row };
    })),
    Promise.all(sample.map(async (occ) => {
      const rows = await withTimeout(
        orientaisDoVersiculo(occ.book, occ.chapter, occ.verse)
          .catch((err) => ({ __error: String((err && err.message) || err || '') })),
        { __error: 'tempo esgotado' }, 8000
      );
      return { occ, rows };
    })),
    s
      ? withTimeout(ubsDicionarioPorStrong(s)
        .catch((err) => ({ __error: String((err && err.message) || err || '') })),
      { __error: 'tempo esgotado' }, 8000)
      : Promise.resolve([])
  ]);

  const lxxError = (lxxRows.find((r) => r.row && r.row.__error) || {})
    .row?.__error || '';
  const lxx = lxxRows
    .filter((r) => r.row && !r.row.__error && (r.row.item || r.row.parMt))
    .map((r) => ({
      refPt: r.occ.refPt,
      book: r.occ.book, chapter: r.occ.chapter, verse: r.occ.verse,
      text: String((r.row.item && (r.row.item.texto || r.row.item.text))
        || r.row.parMt || '').slice(0, 400)
    }));

  const orientalError = (orientalRows.find((r) => r.rows && r.rows.__error) || {})
    .rows?.__error || '';
  const peshitta = [];
  for (const { occ, rows } of orientalRows) {
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const text = String(row.texto || row.text || row.conteudo || '').trim();
      if (!text) continue;
      peshitta.push({
        refPt: occ.refPt,
        book: occ.book, chapter: occ.chapter, verse: occ.verse,
        source: row.fonte_pt || row.nome_pt || row.versao || 'Versões orientais',
        text: text.slice(0, 400)
      });
    }
  }

  return {
    lxx, lxxError,
    peshitta: peshitta.slice(0, 8), orientalError,
    ubsError: ubsRows && ubsRows.__error ? ubsRows.__error : '',
    ubs: Array.isArray(ubsRows) ? ubsRows.slice(0, 3) : []
  };
}

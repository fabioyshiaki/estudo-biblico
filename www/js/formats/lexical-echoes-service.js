/**
 * Motor de alusões e ecos lexicais (N6 do Lote 10, Fase 2,
 * 19/12/2026).
 *
 * TF-IDF determinístico sobre lemas originais da base do Texto
 * Original: lemas de conteúdo raros do versículo de origem
 * (frequência global limitada), versículos do mesmo testamento
 * que compartilham pelo menos 2 deles, escore = soma dos IDF
 * (log do total de versículos / versículos com o lema).
 *
 * Selos: lemas raros exatos compartilhados e frequências = Fato;
 * escore e ranking = Modelo; dependência literária = Inferência
 * (coincidência lexical sugere eco, não prova alusão).
 * Candidatos já nas referências cruzadas ganham selo próprio.
 */
import { getXrefsForVerse } from './xref-service.js';
import {
  editionForBook, findVersesSharingLemmas, getLemmaIndex,
  getLexiconDbStatus, getTotalVerses, getVerseTokens,
  initPtCacheSafe, isContentToken
} from './original-lexicon-analytics.js';

const MAX_ORIGIN_LEMMAS = 14;
const MAX_CANDIDATES = 200;

function xrefVerseKeys(xrefs) {
  const keys = new Set();
  for (const x of xrefs || []) {
    if (!x) continue;
    const endVerse = x.endChapter === x.startChapter
      ? Math.min(x.endVerse, x.startVerse + 12) : x.startVerse;
    for (let v = x.startVerse; v <= endVerse; v += 1) {
      keys.add(`${x.book}:${x.startChapter}:${v}`);
    }
  }
  return keys;
}

/**
 * Ecos lexicais do versículo.
 * maxFreq: teto de frequência global (ocorrências) do lema raro.
 */
export async function analyzeLexicalEchoes({
  book = 66, chapter = 1, verse = 13, maxFreq = 300
} = {}) {
  await initPtCacheSafe();
  const status = await getLexiconDbStatus();
  const b = Number(book) || 66;
  const c = Number(chapter) || 1;
  const v = Number(verse) || 1;
  const edition = editionForBook(b);
  const base = {
    available: status.available,
    expectedPath: status.expectedPath,
    book: b, chapter: c, verse: v, edition,
    testamentLabel: b >= 40 ? 'Novo Testamento' : 'Antigo Testamento',
    maxFreq: Number(maxFreq) || 300,
    originLemmas: [],
    commonLemmas: [],
    items: [],
    xrefAvailable: false
  };
  if (!status.available) return base;

  const [originTokens, index, totalVerses, xrefs] = await Promise.all([
    getVerseTokens(b, c, v),
    getLemmaIndex(edition),
    getTotalVerses(edition),
    getXrefsForVerse(b, c, v).catch(() => [])
  ]);
  base.xrefAvailable = Array.isArray(xrefs) && xrefs.length > 0;
  const xrefKeys = xrefVerseKeys(xrefs);

  const seen = new Set();
  const origin = [];
  for (const tok of originTokens) {
    if (!isContentToken(tok)) continue;
    const key = `${tok.lemma}|${String(tok.strong || '').toUpperCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const stats = index.get(key);
    if (!stats) continue;
    const idf = Math.log(Math.max(2, totalVerses) / Math.max(1, stats.verseTotal));
    origin.push({
      lemma: tok.lemma, strong: tok.strong, surface: tok.surface,
      translit: tok.translit, gloss: tok.gloss,
      total: stats.total, verseTotal: stats.verseTotal, idf
    });
  }
  origin.sort((x, y) => y.idf - x.idf);
  base.commonLemmas = origin.filter((l) => l.total > base.maxFreq);
  base.originLemmas = origin
    .filter((l) => l.total <= base.maxFreq)
    .slice(0, MAX_ORIGIN_LEMMAS);
  if (base.originLemmas.length < 2) return base;

  const byLemma = new Map(base.originLemmas.map((l) => [l.lemma, l]));
  const candidates = await findVersesSharingLemmas({
    edition,
    lemmas: base.originLemmas.map((l) => l.lemma)
  });
  const items = [];
  for (const cand of candidates) {
    if (cand.book === b && cand.chapter === c && cand.verse === v) continue;
    const shared = [...cand.shared.entries()]
      .map(([lemma, tok]) => {
        const originLemma = byLemma.get(lemma);
        if (!originLemma) return null;
        return {
          lemma,
          strong: originLemma.strong,
          surface: tok.surface,
          translit: originLemma.translit,
          gloss: originLemma.gloss,
          total: originLemma.total,
          verseTotal: originLemma.verseTotal,
          idf: originLemma.idf
        };
      })
      .filter(Boolean)
      .sort((x, y) => y.idf - x.idf);
    if (shared.length < 2) continue;
    const score = shared.reduce((sum, l) => sum + l.idf, 0);
    items.push({
      book: cand.book, chapter: cand.chapter, verse: cand.verse,
      shared,
      score: Math.round(score * 100) / 100,
      inXrefs: xrefKeys.has(`${cand.book}:${cand.chapter}:${cand.verse}`),
      sameBook: cand.book === b
    });
  }
  items.sort((x, y) => y.score - x.score
    || y.shared.length - x.shared.length
    || x.book - y.book || x.chapter - y.chapter || x.verse - y.verse);
  base.items = items.slice(0, MAX_CANDIDATES);
  base.truncated = items.length > MAX_CANDIDATES;
  base.totalCandidates = items.length;
  return base;
}

/**
 * Motor AT Hebraico × Septuaginta × NT (N1 do Lote 10, Fase 2,
 * 19/12/2026).
 *
 * Dado um versículo, acha os pares entre Testamentos nas
 * referências cruzadas já instaladas e monta os três textos:
 * hebraico e grego do NT da base do Texto Original, Septuaginta
 * de Rahlfs do módulo LXXMorfologia — com a correspondência de
 * versificação TM↔LXX do próprio módulo (pares_mt_lxx), para não
 * comparar o versículo errado nos Salmos e afins.
 *
 * Comparação lexical LXX × NT: lemas de conteúdo compartilhados
 * (Fato) e percentual de sobreposição (Modelo, fórmula declarada).
 * Sem módulo LXX, degrada só essa coluna com aviso em pt-BR.
 */
import { formatReference, getBookName } from '../core/canon.js';
import { ensureXrefManifestLoaded, getXrefsForVerse } from './xref-service.js';
import { ebappMissingMessage, loadEbAppJson } from './ebapp.js';
import { lxxSlugDoLivro } from './fontes-novas-service.js';
import {
  getLexiconDbStatus, getVerseTokens, initPtCacheSafe,
  isContentToken, normalizeGreekLemma
} from './original-lexicon-analytics.js';

const MAX_RANGE_VERSES = 4;

/** Pares NT↔AT do versículo, ranqueados pelos votos das referências. */
export async function getCrossTestamentPairs(book, chapter, verse) {
  const b = Number(book) || 0;
  const xrefAvailable = await ensureXrefManifestLoaded().catch(() => false);
  const xrefs = xrefAvailable
    ? await getXrefsForVerse(b, chapter, verse).catch(() => [])
    : [];
  const originIsNt = b >= 40;
  const pairs = (xrefs || [])
    .filter((x) => x && (originIsNt ? x.book <= 39 : x.book >= 40))
    .map((x) => {
      const at = originIsNt
        ? {
          book: x.book, chapter: x.startChapter, verse: x.startVerse,
          endChapter: x.endChapter, endVerse: x.endVerse
        }
        : { book: b, chapter: Number(chapter), verse: Number(verse), endChapter: Number(chapter), endVerse: Number(verse) };
      const nt = originIsNt
        ? { book: b, chapter: Number(chapter), verse: Number(verse), endChapter: Number(chapter), endVerse: Number(verse) }
        : {
          book: x.book, chapter: x.startChapter, verse: x.startVerse,
          endChapter: x.endChapter, endVerse: x.endVerse
        };
      return {
        id: `${at.book}:${at.chapter}:${at.verse}-${nt.book}:${nt.chapter}:${nt.verse}`,
        at, nt,
        votes: Number(x.votes) || 0,
        atLabel: formatReference(at.book, at.chapter, at.verse)
          + (at.endVerse !== at.verse && at.endChapter === at.chapter
            ? `–${at.endVerse}` : ''),
        ntLabel: formatReference(nt.book, nt.chapter, nt.verse)
          + (nt.endVerse !== nt.verse && nt.endChapter === nt.chapter
            ? `–${nt.endVerse}` : '')
      };
    });
  const seen = new Set();
  const deduped = pairs
    .filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    })
    .sort((x, y) => y.votes - x.votes)
    .slice(0, 12);
  return { pairs: deduped, xrefAvailable };
}

async function tokensForRange(ref) {
  const verses = [];
  const endVerse = ref.endChapter === ref.chapter
    ? Math.min(ref.endVerse, ref.verse + MAX_RANGE_VERSES - 1)
    : ref.verse;
  for (let v = ref.verse; v <= endVerse; v += 1) {
    const tokens = await getVerseTokens(ref.book, ref.chapter, v);
    verses.push({ verse: v, tokens });
  }
  return verses;
}

let paresCache = null;
export function clearOtLxxNtCache() { paresCache = null; }
async function loadLxxForAtRef(atRef) {
  const slug = lxxSlugDoLivro(atRef.book);
  if (!slug) {
    return {
      available: false,
      message: `O módulo da Septuaginta não cobre ${getBookName(atRef.book)}.`,
      verses: [], versificationNote: ''
    };
  }
  let dados;
  try {
    dados = await loadEbAppJson('lxx-morfologia', `livro:${slug}`);
  } catch (err) {
    return {
      available: false,
      message: String((err && err.message) || ebappMissingMessage('lxx-morfologia')),
      verses: [], versificationNote: ''
    };
  }
  // Correspondência TM → LXX do próprio módulo: pares
  // [slug, refLxx, ?, refsTm[], método, nota].
  let pares = [];
  try {
    if (!paresCache) {
      paresCache = await loadEbAppJson('lxx-morfologia', 'pares_mt_lxx');
    }
    pares = paresCache.pares || [];
  } catch (err) {
    pares = [];
  }
  const verses = [];
  const notes = [];
  const endVerse = atRef.endChapter === atRef.chapter
    ? Math.min(atRef.endVerse, atRef.verse + MAX_RANGE_VERSES - 1)
    : atRef.verse;
  for (let v = atRef.verse; v <= endVerse; v += 1) {
    const tmRef = `${atRef.chapter}:${v}`;
    const par = pares.find((p) => p[0] === slug
      && Array.isArray(p[3]) && p[3].includes(tmRef));
    const lxxRef = par ? String(par[1]) : tmRef;
    if (par && lxxRef !== tmRef) {
      notes.push(`TM ${tmRef} = LXX ${lxxRef} (numeração diferente na Septuaginta).`);
    } else if (!par && pares.length) {
      notes.push(`Sem par de versificação para TM ${tmRef}; mostrando LXX ${lxxRef} pela mesma numeração.`);
    }
    const item = (dados.versiculos || []).find((x) => x.ref === lxxRef) || null;
    verses.push({
      verse: v,
      lxxRef,
      tokens: item && Array.isArray(item.tokens)
        ? item.tokens.map((t) => ({
          surface: String(t[0] || ''),
          lemma: String(t[1] || ''),
          parsing: String(t[2] || ''),
          pos: String(t[3] || '')
        }))
        : []
    });
  }
  return {
    available: true,
    message: '',
    bookNamePt: String(dados.nome_pt_arc || getBookName(atRef.book)),
    verses,
    versificationNote: [...new Set(notes)].join(' ')
  };
}

function contentLemmasGreek(tokens) {
  const map = new Map();
  for (const tok of tokens || []) {
    const lemma = String(tok.lemma || '').trim();
    if (!lemma) continue;
    if (tok.posKind && !isContentToken(tok)) continue;
    const pos = String(tok.pos || '').toLowerCase();
    if (['article', 'preposition', 'conjunction', 'pronoun', 'particle'].includes(pos)) {
      continue;
    }
    const key = normalizeGreekLemma(lemma);
    if (key && !map.has(key)) map.set(key, lemma);
  }
  return map;
}

/**
 * Monta o comparador de um par: textos originais dos três lados e
 * sobreposição lexical LXX × NT.
 */
export async function loadOtLxxNtPair(pair) {
  await initPtCacheSafe();
  const status = await getLexiconDbStatus();
  const [atVerses, ntVerses, lxx] = await Promise.all([
    tokensForRange(pair.at),
    tokensForRange(pair.nt),
    loadLxxForAtRef(pair.at)
  ]);
  const ntTokens = ntVerses.flatMap((v) => v.tokens);
  const lxxTokens = (lxx.verses || []).flatMap((v) => v.tokens);
  const ntLemmas = contentLemmasGreek(ntTokens);
  const lxxLemmas = contentLemmasGreek(lxxTokens);
  const shared = [...ntLemmas.entries()]
    .filter(([key]) => lxxLemmas.has(key))
    .map(([, lemma]) => lemma)
    .sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const pctNt = ntLemmas.size
    ? Math.round((shared.length / ntLemmas.size) * 100) : 0;
  const union = new Set([...ntLemmas.keys(), ...lxxLemmas.keys()]).size;
  const jaccard = union ? Math.round((shared.length / union) * 100) : 0;
  const verdict = !lxx.available || !lxxTokens.length
    ? 'Sem texto da Septuaginta para comparar neste par.'
    : pctNt >= 70
      ? 'O NT acompanha de perto a Septuaginta neste trecho.'
      : pctNt >= 40
        ? 'O NT acompanha a Septuaginta em parte do vocabulário.'
        : 'Pouca sobreposição: citação livre, outra fonte grega ou tradução própria do hebraico são possibilidades a investigar.';
  return {
    pair,
    dbAvailable: status.available,
    expectedPath: status.expectedPath,
    atVerses,
    ntVerses,
    lxx,
    sharedLemmas: shared,
    ntLemmaCount: ntLemmas.size,
    lxxLemmaCount: lxxLemmas.size,
    pctNt,
    jaccard,
    verdict
  };
}

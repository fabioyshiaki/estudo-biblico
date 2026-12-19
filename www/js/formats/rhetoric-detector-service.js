/**
 * Motor de Estrutura Retórica (Item 20 do plano das 24 ferramentas,
 * 19/12/2026).
 *
 * Generaliza a retórica do Apocalipse para qualquer perícope:
 * detector determinístico sobre lemas da base do Texto Original
 * (somente leitura) — inclusio (abertura × fechamento), paralelismo
 * (A-B / A'-B'), quiasmo/espelho (A-B-C-B'-A') e fórmulas refrão —
 * sempre com escore de confiança 0-100% e a lista exata de
 * lemas/fórmulas que sustenta cada par. Quando o livro é Apocalipse
 * e o módulo RetoricaApocalipse está instalado, a análise documentada
 * da unidade narrativa entra como referência ao lado do detector.
 *
 * Unidades: versículos, ou blocos fechados por fórmula repetida
 * (ex.: os dias de Gênesis 1 fecham com «houve tarde e manhã» e o
 * sétimo dia fica fora do pareamento). Selos: repetições/fórmulas =
 * Fato; estrutura e escore = Modelo; intenção do autor = Inferência.
 * Candidato computacional nunca é apresentado como fato.
 */
import { formatReference, getChapterMaxVerse } from '../core/canon.js';
import { getMaculaVerseBundle } from './macula-service.js';
import { loadPericopesPt } from './pericopes-pt-service.js';
import {
  loadRetoricaApocalipse, retoricaUnidadeDoVersiculo
} from './retorica-apocalipse-service.js';

// Lemas de função/fórmula narrativa que não provam pareamento de
// conteúdo (continuam contando como fórmula refrão).
const STOP_LEMMAS = new Set([
  'ו', 'ה', 'את', 'אל', 'על', 'מן', 'כי', 'אשר', 'לא', 'כל', 'היה',
  'אמר', 'אלהים', 'יום', 'ערב', 'בקר', 'ראה', 'טוב', 'זה', 'הוא',
  'και', 'δε', 'γαρ', 'ο', 'η', 'το', 'εν', 'εις', 'εκ', 'προς',
  'αυτος', 'ουτος', 'ειμι', 'λεγω', 'θεος'
]);

export function normalizeLemmaKey(lemma) {
  return String(lemma || '')
    .normalize('NFD')
    .replace(/[̀-֑ͯ-ֽֿ-ׇ]/g, '')
    .replace(/ς/g, 'σ')
    .trim()
    .toLowerCase();
}

// Esqueleto consonantal leve: tira prefixo hebraico comum para
// אור (luz) encontrar מאור (luzeiro) sem inventar raiz.
function skeleton(key) {
  let s = key.replace(/[aeiouαεηιουω]/g, '');
  if (s.length > 3 && /^[מהובלכש]/.test(s)) s = s.slice(1);
  return s;
}

function verseRefs(book, chapterStart, verseStart, chapterEnd, verseEnd, cap = 80) {
  const out = [];
  let chapter = Math.max(1, Number(chapterStart) || 1);
  const lastChapter = Math.max(chapter, Number(chapterEnd) || chapter);
  while (chapter <= lastChapter && out.length < cap) {
    const maxVerse = getChapterMaxVerse(book, chapter) || 60;
    const from = chapter === chapterStart ? Math.max(1, Number(verseStart) || 1) : 1;
    const to = chapter === lastChapter
      ? Math.min(maxVerse, Math.max(from, Number(verseEnd) || from))
      : maxVerse;
    for (let verse = from; verse <= to && out.length < cap; verse += 1) {
      out.push({ book, chapter, verse });
    }
    chapter += 1;
  }
  return out;
}

function rangeLabel(book, refs) {
  if (!refs.length) return formatReference(book, 1, 1);
  const first = refs[0];
  const last = refs[refs.length - 1];
  if (refs.length === 1) return formatReference(book, first.chapter, first.verse);
  return `${formatReference(book, first.chapter, first.verse)}–${
    last.chapter === first.chapter ? last.verse : `${last.chapter}:${last.verse}`}`;
}

/** Perícopes do livro numa fonte do módulo PericopesPT. */
export async function listBookPericopes(book, sourceId = 'bsb') {
  try {
    const data = await loadPericopesPt();
    const bookData = data && data.livros && data.livros[String(book)];
    const sources = (data && data.fontes) || [];
    if (!bookData) return { available: false, sources, items: [] };
    const rows = bookData[sourceId] || bookData.bsb
      || Object.values(bookData)[0] || [];
    return {
      available: true,
      sources,
      items: rows.map((row) => ({
        chapterStart: Number(row[0]) || 1,
        verseStart: Number(row[1]) || 1,
        chapterEnd: Number(row[2]) || Number(row[0]) || 1,
        verseEnd: Number(row[3]) || Number(row[1]) || 1,
        title: String(row[4] || '')
      }))
    };
  } catch (err) {
    return {
      available: false, sources: [], items: [],
      missingMessage: String((err && err.message) || err || '')
    };
  }
}

function buildUnits(verses, unitMode) {
  const verseUnits = verses.map((verse, i) => ({
    index: i,
    label: formatReference(verse.book, verse.chapter, verse.verse),
    book: verse.book, chapter: verse.chapter, verse: verse.verse,
    chapterEnd: verse.chapter, verseEnd: verse.verse,
    verses: [verse]
  }));
  if (unitMode !== 'blocos' || verses.length < 6) return verseUnits;

  // Fórmula de fechamento: bigrama de lemas que aparece em >=3
  // versículos e tende a fechar unidade (ex.: ערב+בקר em Gn 1).
  const bigramVerses = new Map();
  verses.forEach((verse, i) => {
    const keys = verse.lemmaKeys;
    const seen = new Set();
    for (let k = 0; k + 1 < keys.length; k += 1) {
      const bg = `${keys[k]} ${keys[k + 1]}`;
      if (seen.has(bg)) continue;
      seen.add(bg);
      if (!bigramVerses.has(bg)) bigramVerses.set(bg, []);
      bigramVerses.get(bg).push(i);
    }
  });
  const closers = [...bigramVerses.entries()]
    .filter(([, idxs]) => idxs.length >= 3)
    .sort((a, b) => b[1].length - a[1].length);
  if (!closers.length) return verseUnits;
  const closingIdx = new Set(closers[0][1]);
  // Só fecha bloco se os fechamentos dividem o trecho em >=3 blocos.
  const blocks = [];
  let start = 0;
  verses.forEach((verse, i) => {
    if (closingIdx.has(i) && i >= start) {
      blocks.push([start, i]);
      start = i + 1;
    }
  });
  if (start < verses.length) blocks.push([start, verses.length - 1]);
  if (blocks.length < 3) return verseUnits;
  return blocks.map(([from, to], i) => {
    const first = verses[from];
    const last = verses[to];
    return {
      index: i,
      label: from === to
        ? formatReference(first.book, first.chapter, first.verse)
        : `${formatReference(first.book, first.chapter, first.verse)}–${
          last.chapter === first.chapter ? last.verse : `${last.chapter}:${last.verse}`}`,
      book: first.book, chapter: first.chapter, verse: first.verse,
      chapterEnd: last.chapter, verseEnd: last.verse,
      verses: verses.slice(from, to + 1),
      closingFormula: closers[0][0]
    };
  });
}

function unitLemmaProfile(unit) {
  const counts = new Map();
  const display = new Map();
  for (const verse of unit.verses) {
    for (const token of verse.tokens) {
      const key = normalizeLemmaKey(token.lemma);
      if (!key || STOP_LEMMAS.has(key)) continue;
      counts.set(key, (counts.get(key) || 0) + 1);
      if (!display.has(key)) display.set(key, token.lemma);
    }
  }
  return { counts, display };
}

function pairSimilarity(a, b, idf) {
  const shared = [];
  let score = 0;
  let total = 0;
  const keysA = [...a.counts.keys()];
  const keysB = [...b.counts.keys()];
  const skelB = new Map(keysB.map((k) => [skeleton(k), k]));
  const matchedB = new Set();
  for (const key of keysA) {
    const weight = idf.get(key) || 1;
    total += weight;
    if (b.counts.has(key)) {
      shared.push(a.display.get(key) || key);
      score += weight;
      matchedB.add(key);
    } else {
      const sk = skeleton(key);
      const other = sk.length >= 2 ? skelB.get(sk) : null;
      const contained = keysB.find((k2) => !matchedB.has(k2)
        && sk.length >= 2 && skeleton(k2).includes(sk));
      const hit = other || contained;
      if (hit && hit !== key) {
        shared.push(`${a.display.get(key) || key} ~ ${b.display.get(hit) || hit}`);
        score += weight * 0.7;
        matchedB.add(hit);
      }
    }
  }
  for (const key of keysB) {
    if (!matchedB.has(key)) total += (idf.get(key) || 1) * 0.5;
  }
  const ratio = total > 0 ? score / total : 0;
  return { ratio, shared };
}

function detectStructures(units, profiles, verses) {
  const n = units.length;
  const df = new Map();
  profiles.forEach((profile) => {
    profile.counts.forEach((_, key) => df.set(key, (df.get(key) || 0) + 1));
  });
  const idf = new Map([...df.entries()]
    .map(([key, count]) => [key, Math.log(1 + n / count)]));
  const sim = [];
  for (let i = 0; i < n; i += 1) {
    sim.push([]);
    for (let j = 0; j < n; j += 1) {
      sim[i].push(i === j
        ? { ratio: 1, shared: [] }
        : pairSimilarity(profiles[i], profiles[j], idf));
    }
  }
  const structures = [];
  const pairObj = (a, b) => ({
    a, b,
    score: Math.round(Math.min(100, sim[a][b].ratio * 220)),
    shared: sim[a][b].shared.slice(0, 8)
  });

  // Paralelismo: pareamento ganancioso dos pares mais fortes sem
  // reusar unidade (A-B / A'-B' na ordem do texto).
  if (n >= 4) {
    const candidates = [];
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        if (sim[i][j].shared.length) {
          candidates.push({ a: i, b: j, ratio: sim[i][j].ratio });
        }
      }
    }
    candidates.sort((x, y) => y.ratio - x.ratio);
    const used = new Set();
    const pairs = [];
    for (const cand of candidates) {
      if (used.has(cand.a) || used.has(cand.b)) continue;
      if (pairs.length >= Math.floor(n / 2)) break;
      used.add(cand.a); used.add(cand.b);
      pairs.push(pairObj(cand.a, cand.b));
    }
    pairs.sort((x, y) => x.a - y.a);
    if (pairs.length >= 2) {
      const mean = pairs.reduce((sum, p) => sum + p.score, 0) / pairs.length;
      structures.push({
        id: 'paralelismo', type: 'paralelismo',
        label: 'Paralelismo (pareamento por vocabulário)',
        score: Math.round(mean),
        pairs,
        unpaired: units.map((u) => u.index).filter((i) => !used.has(i)),
        note: 'Pares escolhidos pela maior sobreposição de lemas de conteúdo (peso maior para lema raro no trecho).'
      });
    }
  }

  // Quiasmo/espelho: i pareado com n-1-i.
  if (n >= 4) {
    const pairs = [];
    for (let i = 0; i < Math.floor(n / 2); i += 1) {
      pairs.push(pairObj(i, n - 1 - i));
    }
    const withEvidence = pairs.filter((p) => p.shared.length);
    if (withEvidence.length >= Math.ceil(pairs.length / 2)) {
      const mean = pairs.reduce((sum, p) => sum + p.score, 0) / pairs.length;
      structures.push({
        id: 'quiasmo', type: 'quiasmo',
        label: 'Quiasmo / espelho (A-B-…-B′-A′)',
        score: Math.round(mean),
        pairs,
        unpaired: n % 2 ? [Math.floor(n / 2)] : [],
        note: 'Espelho posicional: primeira unidade com a última, segunda com a penúltima, e assim por diante.'
      });
    }
  }

  // Inclusio: abertura × fechamento.
  if (n >= 3 && sim[0][n - 1].shared.length) {
    structures.push({
      id: 'inclusio', type: 'inclusio',
      label: 'Inclusio (abertura × fechamento)',
      score: pairObj(0, n - 1).score,
      pairs: [pairObj(0, n - 1)],
      unpaired: units.slice(1, -1).map((u) => u.index),
      note: 'A primeira e a última unidade compartilham vocabulário de conteúdo — possível moldura do trecho.'
    });
  }

  // Fórmulas refrão: trigramas/bigramas de lemas repetidos.
  const formulaMap = new Map();
  verses.forEach((verse) => {
    const keys = verse.lemmaKeys;
    const seen = new Set();
    for (let size = 3; size >= 2; size -= 1) {
      for (let k = 0; k + size <= keys.length; k += 1) {
        const gram = keys.slice(k, k + size).join(' ');
        if (seen.has(gram)) continue;
        seen.add(gram);
        if (!formulaMap.has(gram)) {
          formulaMap.set(gram, {
            formula: verse.lemmaDisplays.slice(k, k + size).join(' '),
            refs: [], size
          });
        }
        formulaMap.get(gram).refs.push(
          formatReference(verse.book, verse.chapter, verse.verse)
        );
      }
    }
  });
  const formulas = [...formulaMap.values()]
    .filter((f) => f.refs.length >= 3)
    .sort((a, b) => b.size - a.size || b.refs.length - a.refs.length)
    .filter((f, i, arr) => !arr.slice(0, i).some(
      (other) => other.formula.includes(f.formula)
        && other.refs.length >= f.refs.length
    ))
    .slice(0, 8);

  structures.sort((a, b) => b.score - a.score);
  return { structures, formulas };
}

/**
 * Analisa o trecho. unitMode: 'versiculos' | 'blocos'.
 * Sem a base do Texto Original, available:false (a tela degrada).
 */
export async function detectRhetoric({
  book = 1, chapterStart = 1, verseStart = 1,
  chapterEnd = 0, verseEnd = 0, unitMode = 'blocos'
} = {}) {
  const b = Number(book) || 1;
  const refs = verseRefs(b, chapterStart, verseStart, chapterEnd, verseEnd);
  const label = rangeLabel(b, refs);
  // Paralelo com teto de espera: base ausente degrada, nunca trava.
  const bundles = await Promise.race([
    Promise.all(refs.map((ref) => getMaculaVerseBundle(
      ref.book, ref.chapter, ref.verse
    ).catch(() => null))),
    new Promise((resolve) => {
      setTimeout(() => resolve(refs.map(() => null)), 20000);
    })
  ]);
  const available = bundles.some((bundle) => bundle && bundle.available);
  if (!available) {
    return {
      available: false, rangeLabel: label, units: [], structures: [],
      formulas: [], apocalypse: null
    };
  }
  const verses = refs.map((ref, i) => {
    const bundle = bundles[i];
    const tokens = bundle && bundle.available ? bundle.tokens : [];
    const content = tokens.filter((t) => !t.isImplicit && t.lemma);
    return {
      ...ref,
      refPt: formatReference(ref.book, ref.chapter, ref.verse),
      originalText: tokens.filter((t) => !t.isImplicit)
        .map((t) => t.surface).join(' '),
      tokens,
      lemmaKeys: content.map((t) => normalizeLemmaKey(t.lemma)),
      lemmaDisplays: content.map((t) => t.lemma)
    };
  });
  const units = buildUnits(verses, unitMode);
  const profiles = units.map(unitLemmaProfile);
  const { structures, formulas } = detectStructures(units, profiles, verses);

  let apocalypse = null;
  if (b === 66) {
    try {
      const dados = await Promise.race([
        loadRetoricaApocalipse(),
        new Promise((resolve) => { setTimeout(() => resolve(null), 10000); })
      ]);
      if (dados) {
        const unidade = retoricaUnidadeDoVersiculo(
          dados, refs[0].chapter, refs[0].verse
        );
        if (unidade) {
          apocalypse = {
            intervalo: unidade.intervalo || '',
            validacaoEstavel: Boolean(unidade.validacaoEstavel),
            vetores: [...(dados.vetores || [])]
              .map((vetor) => ({
                rotulo: vetor.rotulo,
                valor: Number(unidade.vetores[vetor.id]) || 0
              }))
              .sort((x, y) => y.valor - x.valor),
            metodo: dados.metodo || '',
            limitacoes: dados.limitacoes || '',
            atribuicao: dados.atribuicao || ''
          };
        }
      }
    } catch (err) {
      apocalypse = null;
    }
  }

  return {
    available: true,
    rangeLabel: label,
    isRtl: b <= 39,
    unitMode,
    units: units.map((unit) => ({
      index: unit.index,
      label: unit.label,
      book: unit.book, chapter: unit.chapter, verse: unit.verse,
      chapterEnd: unit.chapterEnd, verseEnd: unit.verseEnd,
      verseRefs: unit.verses.map((v) => ({
        book: v.book, chapter: v.chapter, verse: v.verse, refPt: v.refPt
      })),
      originalText: unit.verses.map((v) => v.originalText).join(' ')
    })),
    structures,
    formulas,
    apocalypse
  };
}

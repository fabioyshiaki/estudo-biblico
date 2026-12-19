/**
 * Motor de comparação entre Bíblias instaladas (N7 Radar de
 * Divergência e N10 Consistência do Tradutor, Lote 11 da Fase 2,
 * 19/12/2026).
 *
 * N7: para um capítulo, lê o texto limpo de 2 a 10 Bíblias
 * escolhidas pelo Fabio (nunca uma versão fixa) e pontua cada
 * versículo pela divergência lexical média entre pares de
 * traduções: 1 − Jaccard das palavras de conteúdo (sem acento,
 * sem pontuação, sem palavras funcionais) combinado com a
 * diferença relativa de comprimento. Textos são Fato; o índice
 * é Modelo — mede diferença de vocabulário, não erro nem
 * qualidade de tradução. Leitura em lotes com progresso e
 * cancelamento: capítulo de até 10 Bíblias nunca trava a tela.
 *
 * A leitura do capítulo entra por função injetada
 * (readChapterPlainVerses da tela), para o motor ficar puro e
 * testável fora do aparelho.
 */

const STOPWORDS = new Set((
  // português
  'a o os as e de do da dos das em no na nos nas por pelo pela pelos pelas para com sem que se '
  + 'ao aos à às um uma uns umas é são foi foram ser está estão era eram como mas ou '
  + 'ele ela eles elas eu tu nós vós me te lhe lhes meu minha seu sua seus suas este esta '
  + 'esse essa isso isto aquele aquela aquilo já não sim também muito mais menos quando '
  + 'onde quem qual quais porque pois então assim sobre entre até após antes desde contra '
  + 'lhe lhes vos nos lo la los las '
  // espanhol / inglês (Bíblias instaladas podem ser de outro idioma;
  // a comparação continua lexical e declarada)
  + 'el la los las un una unos unas y en del al es son fue con por para que se su sus '
  + 'the of and to in is was were be been for with by on at from as it its this that '
  + 'he she they we you i his her their our your my him them us who whom which what '
  + 'not no but or if then than so such into upon over under'
).split(/\s+/));

/** Palavra normalizada para comparação: minúsculas, sem acento. */
export function normalizeCompareWord(word) {
  return String(word || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Palavras de conteúdo do texto, normalizadas e na ordem.
 * Fora: pontuação, acento, palavras funcionais e palavras de
 * uma letra. Números ficam (divergência de número é real).
 */
export function tokenizeContentWords(text) {
  const raw = String(text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
  const tokens = raw.match(/[a-z0-9]+/g) || [];
  return tokens.filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

function jaccardDistance(setA, setB) {
  if (!setA.size && !setB.size) return 0;
  let inter = 0;
  for (const item of setA) if (setB.has(item)) inter += 1;
  const union = setA.size + setB.size - inter;
  return union ? 1 - inter / union : 0;
}

/**
 * Divergência de um versículo entre os textos dados.
 * texts: array de textos limpos ('' = versão sem o versículo).
 * Devolve { score (0..1 ou null se menos de 2 textos),
 * presentCount, exclusive: [Set por texto] } — palavra exclusiva
 * é a de conteúdo que só aparece naquela tradução.
 */
export function verseDivergence(texts) {
  const list = Array.isArray(texts) ? texts : [];
  const tokenSets = list.map((t) => new Set(tokenizeContentWords(t)));
  const present = list
    .map((t, i) => ({ text: String(t || '').trim(), i }))
    .filter((x) => x.text);
  const exclusive = tokenSets.map(() => new Set());
  if (present.length < 2) {
    return { score: null, presentCount: present.length, exclusive };
  }
  const counts = new Map();
  for (const { i } of present) {
    for (const token of tokenSets[i]) {
      counts.set(token, (counts.get(token) || 0) + 1);
    }
  }
  for (const { i } of present) {
    for (const token of tokenSets[i]) {
      if (counts.get(token) === 1) exclusive[i].add(token);
    }
  }
  let sum = 0;
  let pairs = 0;
  for (let a = 0; a < present.length; a += 1) {
    for (let b = a + 1; b < present.length; b += 1) {
      const i = present[a].i;
      const j = present[b].i;
      const lenA = tokenSets[i].size;
      const lenB = tokenSets[j].size;
      const lenDiff = Math.max(lenA, lenB)
        ? Math.abs(lenA - lenB) / Math.max(lenA, lenB) : 0;
      sum += 0.75 * jaccardDistance(tokenSets[i], tokenSets[j])
        + 0.25 * lenDiff;
      pairs += 1;
    }
  }
  return {
    score: pairs ? sum / pairs : null,
    presentCount: present.length,
    exclusive
  };
}

async function runBatches(items, concurrency, worker, isCancelled) {
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      if (isCancelled && isCancelled()) return;
      const idx = cursor;
      cursor += 1;
      await worker(items[idx], idx);
    }
  }
  const workers = [];
  const limit = Math.max(1, Math.min(concurrency || 3, items.length || 1));
  for (let i = 0; i < limit; i += 1) workers.push(next());
  await Promise.all(workers);
}

/**
 * Radar de um capítulo.
 * bibles: [{ path, label }] (2 a 10); readChapter(path, book,
 * chapter) -> Promise<Map<versículo, texto limpo>>.
 * onProgress(done, total, label); isCancelled() -> boolean.
 * Versão que não lê o capítulo entra em missing (declarado,
 * nunca fingido como texto vazio do capítulo inteiro).
 */
export async function analyzeChapterDivergence({
  bibles = [], book = 1, chapter = 1,
  readChapter, onProgress = null, isCancelled = null
} = {}) {
  const list = (Array.isArray(bibles) ? bibles : []).slice(0, 10);
  const b = Number(book) || 1;
  const c = Number(chapter) || 1;
  const chapters = new Array(list.length).fill(null);
  let done = 0;
  await runBatches(list, 3, async (bible, idx) => {
    try {
      const map = await readChapter(bible.path, b, c);
      chapters[idx] = map instanceof Map ? map : new Map();
    } catch (err) {
      chapters[idx] = new Map();
    }
    done += 1;
    if (onProgress && !(isCancelled && isCancelled())) {
      onProgress(done, list.length, bible.label || '');
    }
  }, isCancelled);
  if (isCancelled && isCancelled()) {
    return { cancelled: true, book: b, chapter: c, verses: [], missing: [] };
  }
  const missing = list
    .filter((bible, idx) => !chapters[idx] || chapters[idx].size === 0)
    .map((bible) => bible.label || bible.path);
  const verseNums = new Set();
  for (const map of chapters) {
    if (map) for (const v of map.keys()) verseNums.add(v);
  }
  const verses = [...verseNums].sort((x, y) => x - y).map((verse) => {
    const texts = list.map((bible, idx) => ({
      path: bible.path,
      label: bible.label || bible.path,
      text: (chapters[idx] && chapters[idx].get(verse)) || ''
    }));
    const result = verseDivergence(texts.map((t) => t.text));
    return {
      verse,
      score: result.score,
      presentCount: result.presentCount,
      texts: texts.map((t, idx) => ({
        ...t,
        exclusive: [...result.exclusive[idx]].sort().slice(0, 14)
      }))
    };
  });
  return { cancelled: false, book: b, chapter: c, verses, missing };
}

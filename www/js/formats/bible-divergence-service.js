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
        exclusive: [...result.exclusive[idx]].sort((a, b) => a.localeCompare(b, 'pt-BR')).slice(0, 14)
      }))
    };
  });
  return { cancelled: false, book: b, chapter: c, verses, missing };
}

/* ------------------------------------------------------------------ */
/* N10 — Consistência do tradutor (Perfil da Tradução)                 */
/* ------------------------------------------------------------------ */

const PT_SUFFIXES = [
  'mente', 'ando', 'endo', 'indo', 'ados', 'adas', 'ado', 'ada',
  'ou', 'ei', 'am', 'ar', 'er', 'ir', 'a', 'e', 'o', 's'
];

/**
 * Radical leve de palavra em português para agrupar formas da
 * mesma renderização (ama/amou/amar/amado → am; graça → grac).
 * É heurística declarada (Modelo), não lematizador.
 */
export function stemPtWord(word) {
  let stem = normalizeCompareWord(word);
  for (const suffix of PT_SUFFIXES) {
    if (stem.length - suffix.length >= 2 && stem.endsWith(suffix)) {
      stem = stem.slice(0, -suffix.length);
      break;
    }
  }
  return stem;
}

function normalizeStrongCode(value) {
  const clean = String(value || '').trim().toUpperCase();
  const match = /^([GH])0*(\d{1,5})$/.exec(clean);
  return match ? `${match[1]}${Number(match[2])}` : '';
}

function isJfa11Label(label) {
  return /1911|jfa\s*11/i.test(String(label || ''));
}

/**
 * Agrupa superfícies candidatas (RenderizacoesPT/glosa) por
 * radical: { stem -> { label, surfaces:Set } }.
 */
export function buildRenderingCandidates(surfaces) {
  const byStem = new Map();
  for (const surface of surfaces || []) {
    const clean = String(surface || '').trim().toLowerCase();
    if (!clean) continue;
    for (const word of clean.split(/\s+/)) {
      const norm = normalizeCompareWord(word);
      if (norm.length < 2 || STOPWORDS.has(norm)) continue;
      const stem = stemPtWord(norm);
      if (!byStem.has(stem)) byStem.set(stem, { label: clean, surfaces: new Set() });
      byStem.get(stem).surfaces.add(norm);
    }
  }
  return byStem;
}

/**
 * Renderização provável do lema neste versículo (Modelo):
 * forma candidata exata vence; senão, radical igual.
 * Devolve o rótulo do grupo ou ''.
 */
export function findRenderingInVerse(text, candidatesByStem) {
  const tokens = tokenizeContentWords(text);
  for (const token of tokens) {
    for (const group of candidatesByStem.values()) {
      if (group.surfaces.has(token)) return group.label;
    }
  }
  for (const token of tokens) {
    const group = candidatesByStem.get(stemPtWord(token));
    if (group) return group.label;
  }
  return '';
}

function strideSample(items, size) {
  if (items.length <= size) return items.slice();
  const out = [];
  const step = items.length / size;
  for (let i = 0; i < size; i += 1) out.push(items[Math.floor(i * step)]);
  return out;
}

async function defaultDeps() {
  const [macula, renderizacoes, consulta] = await Promise.all([
    import('./macula-service.js'),
    import('./renderizacoes-pt-service.js'),
    import('./consulta-ponto14-service.js')
  ]);
  return {
    searchOccurrences: ({ strong, lemma, limit }) => macula.searchMaculaOccurrences({
      strong, lemma: strong ? '' : lemma, limit
    }),
    getCandidates: async (strong) => {
      if (!strong) return [];
      const rows = await renderizacoes.getRenderizacoesDoStrong(strong)
        .catch(() => []);
      return (Array.isArray(rows) ? rows : [])
        .map((row) => row.surface)
        .filter(Boolean);
    },
    getAlignment: (book, chapter, verse) => consulta
      .getAlinhamentosDoVersiculo(book, chapter, verse)
      .catch(() => [])
  };
}

/**
 * Consistência de 1 a 3 Bíblias escolhidas para um lema/Strong.
 * Ocorrências da base do Texto Original (amostra espaçada pelo
 * cânon, até 120); leitura dos versículos em lotes com progresso
 * e cancelar. Método por Bíblia, declarado no resultado:
 * - 'alinhamento': só para Almeida 1911 (JFA11) no NT, usando o
 *   AlinhamentosJFA11 (Fato para aquela edição, nunca ARC);
 * - 'candidatos': formas conhecidas em português
 *   (RenderizacoesPT + glosa) procuradas no versículo (Modelo);
 * - 'frequencia': sem candidatas, radicais mais frequentes nos
 *   versículos das ocorrências (Modelo fraco, declarado).
 * Concordância = fatia da renderização mais usada; variedade =
 * nº de renderizações distintas encontradas.
 */
export async function analyzeWordTranslationConsistency({
  strong = '', lemma = '', bibles = [], scope = 'biblia',
  book = 0, sampleSize = 80, readChapter,
  deps = null, onProgress = null, isCancelled = null
} = {}) {
  const strongCode = normalizeStrongCode(strong);
  const lemmaText = String(lemma || '').trim();
  const list = (Array.isArray(bibles) ? bibles : []).slice(0, 3);
  const size = Math.max(10, Math.min(120, Number(sampleSize) || 80));
  const services = deps || await defaultDeps();

  const found = await services.searchOccurrences({
    strong: strongCode, lemma: lemmaText, limit: 500
  }).catch(() => null);
  if (found === null) {
    return { available: false, cancelled: false, occurrences: [], bibles: [] };
  }
  let occurrences = Array.isArray(found) ? found : [];
  const totalFound = occurrences.length;
  const truncated = totalFound >= 500;
  if (scope === 'livro' && Number(book) > 0) {
    occurrences = occurrences.filter((o) => o.book === Number(book));
  } else if (scope === 'testamento') {
    const nt = strongCode.startsWith('G')
      || (occurrences[0] && occurrences[0].book >= 40);
    occurrences = occurrences.filter((o) => (nt ? o.book >= 40 : o.book <= 39));
  }
  const sampled = strideSample(occurrences, size);
  const first = sampled[0] || occurrences[0] || {};
  const glossWords = String(first.glossDisplay || '')
    .split(/[^A-Za-zÀ-ÿ]+/).filter(Boolean);

  let candidateSurfaces = [];
  try {
    candidateSurfaces = await services.getCandidates(strongCode);
  } catch (err) { candidateSurfaces = []; }
  const candidates = buildRenderingCandidates([
    ...candidateSurfaces, ...glossWords
  ]);

  // Leitura dos capítulos necessários, Bíblia × capítulo em lotes.
  const chapterKeys = [...new Set(sampled.map((o) => `${o.book}|${o.chapter}`))];
  const tasks = [];
  list.forEach((bible, bibleIdx) => {
    chapterKeys.forEach((key) => tasks.push({ bible, bibleIdx, key }));
  });
  const chapterTexts = list.map(() => new Map());
  let done = 0;
  await runBatches(tasks, 3, async (task) => {
    const [b, c] = task.key.split('|').map(Number);
    try {
      const map = await readChapter(task.bible.path, b, c);
      chapterTexts[task.bibleIdx].set(task.key, map instanceof Map ? map : new Map());
    } catch (err) {
      chapterTexts[task.bibleIdx].set(task.key, new Map());
    }
    done += 1;
    if (onProgress && !(isCancelled && isCancelled())) {
      onProgress(done, tasks.length, task.bible.label || '');
    }
  }, isCancelled);
  if (isCancelled && isCancelled()) {
    return { available: true, cancelled: true, occurrences: sampled, bibles: [] };
  }

  const verseText = (bibleIdx, occ) => {
    const map = chapterTexts[bibleIdx].get(`${occ.book}|${occ.chapter}`);
    return (map && map.get(occ.verse)) || '';
  };

  const results = [];
  for (let bibleIdx = 0; bibleIdx < list.length; bibleIdx += 1) {
    const bible = list[bibleIdx];
    const useAlignment = isJfa11Label(bible.label) && strongCode.startsWith('G');
    let method = useAlignment ? 'alinhamento'
      : candidates.size ? 'candidatos' : 'frequencia';
    let effectiveCandidates = candidates;
    if (method === 'frequencia') {
      const stemCounts = new Map();
      for (const occ of sampled) {
        const stems = new Set(
          tokenizeContentWords(verseText(bibleIdx, occ)).map(stemPtWord)
        );
        for (const stem of stems) {
          stemCounts.set(stem, (stemCounts.get(stem) || 0) + 1);
        }
      }
      const top = [...stemCounts.entries()]
        .filter(([, count]) => sampled.length && count / sampled.length >= 0.15)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([stem]) => stem);
      effectiveCandidates = buildRenderingCandidates(top);
      if (!effectiveCandidates.size) method = 'sem-metodo';
    }

    const groups = new Map();
    let analyzed = 0;
    let missingVerses = 0;
    for (const occ of sampled) {
      const text = verseText(bibleIdx, occ);
      if (!text) { missingVerses += 1; continue; }
      analyzed += 1;
      let label = '';
      if (method === 'alinhamento') {
        const rows = await services.getAlignment(occ.book, occ.chapter, occ.verse)
          .catch(() => []);
        const hit = (Array.isArray(rows) ? rows : []).find(
          (row) => normalizeStrongCode(row.strong) === strongCode
        );
        label = hit ? String(hit.portugues || '').trim().toLowerCase() : '';
        if (isCancelled && isCancelled()) {
          return { available: true, cancelled: true, occurrences: sampled, bibles: [] };
        }
      } else if (method !== 'sem-metodo') {
        label = findRenderingInVerse(text, effectiveCandidates);
      }
      if (!label) continue;
      if (!groups.has(label)) groups.set(label, { label, count: 0, examples: [] });
      const group = groups.get(label);
      group.count += 1;
      if (group.examples.length < 8) {
        group.examples.push({
          book: occ.book, chapter: occ.chapter, verse: occ.verse, text
        });
      }
    }
    const withRendering = [...groups.values()]
      .reduce((sum, g) => sum + g.count, 0);
    const renderings = [...groups.values()]
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'pt-BR'))
      .map((g) => ({
        ...g,
        share: withRendering ? g.count / withRendering : 0
      }));
    results.push({
      path: bible.path,
      label: bible.label || bible.path,
      method,
      analyzed,
      missingVerses,
      withRendering,
      variety: renderings.length,
      concordance: renderings.length ? renderings[0].share : 0,
      renderings
    });
  }

  return {
    available: true,
    cancelled: false,
    strong: strongCode,
    lemma: first.lemma || lemmaText,
    translit: first.translit || '',
    gloss: first.glossDisplay || '',
    totalFound,
    truncated,
    scopeTotal: occurrences.length,
    sampled: sampled.length,
    candidateCount: candidates.size,
    bibles: results
  };
}

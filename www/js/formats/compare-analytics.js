import { analyzeBibleTextScope } from './analytics-service.js';

export const COMPARE_PRESETS = [
  { id: 'john_vs_synoptics', label: 'João × Sinóticos', scopeA: { type: 'book', book: 43 }, scopeB: { type: 'group', groupId: 'synoptics' } },
  { id: 'romans_vs_james', label: 'Romanos × Tiago', scopeA: { type: 'book', book: 45 }, scopeB: { type: 'book', book: 59 } },
  { id: 'ot_vs_nt', label: 'AT × NT', scopeA: { type: 'group', groupId: 'ot' }, scopeB: { type: 'group', groupId: 'nt' } },
  { id: 'psalms_vs_proverbs', label: 'Salmos × Provérbios', scopeA: { type: 'book', book: 19 }, scopeB: { type: 'book', book: 20 } },
  { id: 'paul_vs_general', label: 'Paulinas × Gerais', scopeA: { type: 'group', groupId: 'pauline' }, scopeB: { type: 'group', groupId: 'general' } }
];

function extractSamples(wordObj, limit = 25) {
  if (!wordObj) return [];
  const raw = Array.isArray(wordObj.samples) ? wordObj.samples : (Array.isArray(wordObj.occurrences) ? wordObj.occurrences : []);
  return raw.slice(0, limit).map((s) => ({
    book: Number(s.book) || 0,
    chapter: Number(s.chapter) || 0,
    verse: Number(s.verse) || 1,
    ref: s.ref || '',
    snippet: s.snippet || ''
  })).filter((s) => s.book > 0 && s.chapter > 0);
}

export async function compareBibleScopes({
  bible = null,
  scopeA = { type: 'book', book: 43 },
  scopeB = { type: 'group', groupId: 'synoptics' },
  mode = 'words',
  filterStopwords = true,
  thematicFocus = true,
  onProgress = null,
  signal = null
} = {}) {
  const resA = await analyzeBibleTextScope({
    bible,
    scope: scopeA,
    mode,
    filterStopwords,
    thematicFocus,
    minLength: 2,
    maxWords: 450,
    signal,
    onProgress: (p) => {
      if (typeof onProgress === 'function') {
        onProgress({ phase: 'A', scopeLabel: p.scopeLabel, percent: Math.round((p.percent || 0) * 0.5) });
      }
    }
  });

  if (signal && signal.aborted) throw new Error('Análise cancelada.');

  const resB = await analyzeBibleTextScope({
    bible,
    scope: scopeB,
    mode,
    filterStopwords,
    thematicFocus,
    minLength: 2,
    maxWords: 450,
    signal,
    onProgress: (p) => {
      if (typeof onProgress === 'function') {
        onProgress({ phase: 'B', scopeLabel: p.scopeLabel, percent: 50 + Math.round((p.percent || 0) * 0.5) });
      }
    }
  });

  const mapA = new Map((resA.words || []).map((w) => [w.key, w]));
  const mapB = new Map((resB.words || []).map((w) => [w.key, w]));

  const totA = Math.max(1, Number(resA.filteredTokens || resA.totalTokens || 1));
  const totB = Math.max(1, Number(resB.filteredTokens || resB.totalTokens || 1));

  const allKeys = new Set([...mapA.keys(), ...mapB.keys()]);
  const distinctiveA = [];
  const distinctiveB = [];
  const shared = [];

  let sharedCount = 0;

  for (const key of allKeys) {
    const wA = mapA.get(key) || null;
    const wB = mapB.get(key) || null;
    const cA = wA ? wA.count : 0;
    const cB = wB ? wB.count : 0;

    const rateA = (cA / totA) * 10000;
    const rateB = (cB / totB) * 10000;
    const label = (wA && wA.label) || (wB && wB.label) || key;

    const samplesA = extractSamples(wA, 25);
    const samplesB = extractSamples(wB, 25);

    if (cA > 0 && cB > 0) {
      sharedCount++;
      const totalRate = rateA + rateB;
      const balanceA = totalRate > 0 ? Math.round((rateA / totalRate) * 100) : 50;
      shared.push({
        key,
        label,
        countA: cA,
        countB: cB,
        rateA: Number(rateA.toFixed(1)),
        rateB: Number(rateB.toFixed(1)),
        balanceA,
        balanceB: 100 - balanceA,
        combinedScore: Math.min(rateA, rateB) * 2 + Math.log1p(cA + cB),
        samplesA,
        samplesB
      });
    }

    if (cA >= 2) {
      const ratioA = (rateA + 0.5) / (rateB + 0.5);
      if (ratioA >= 1.45 || cB === 0) {
        distinctiveA.push({
          key,
          label,
          countA: cA,
          countB: cB,
          rateA: Number(rateA.toFixed(1)),
          rateB: Number(rateB.toFixed(1)),
          score: ratioA * Math.log1p(cA),
          exclusive: cB === 0,
          samples: samplesA,
          firstSample: samplesA[0] || null
        });
      }
    }

    if (cB >= 2) {
      const ratioB = (rateB + 0.5) / (rateA + 0.5);
      if (ratioB >= 1.45 || cA === 0) {
        distinctiveB.push({
          key,
          label,
          countA: cA,
          countB: cB,
          rateA: Number(rateA.toFixed(1)),
          rateB: Number(rateB.toFixed(1)),
          score: ratioB * Math.log1p(cB),
          exclusive: cA === 0,
          samples: samplesB,
          firstSample: samplesB[0] || null
        });
      }
    }
  }

  distinctiveA.sort((a, b) => b.score - a.score);
  distinctiveB.sort((a, b) => b.score - a.score);
  shared.sort((a, b) => b.combinedScore - a.combinedScore);

  const unionSize = Math.max(1, allKeys.size);
  const similarityPct = Math.round((sharedCount / unionSize) * 100);

  return {
    mode,
    bibleLabel: resA.bibleLabel || resB.bibleLabel || 'Bíblia',
    sideA: {
      scopeLabel: resA.scopeLabel,
      totalWords: resA.totalTokens || 0,
      uniqueWords: resA.uniqueCount || mapA.size
    },
    sideB: {
      scopeLabel: resB.scopeLabel,
      totalWords: resB.totalTokens || 0,
      uniqueWords: resB.uniqueCount || mapB.size
    },
    sharedCount,
    similarityPct,
    distinctiveA: distinctiveA.slice(0, 28),
    distinctiveB: distinctiveB.slice(0, 28),
    shared: shared.slice(0, 32)
  };
}

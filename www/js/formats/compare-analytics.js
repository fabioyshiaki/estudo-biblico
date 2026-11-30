import { analyzeBibleTextScope } from './analytics-service.js';

const MAX_COMPARE_CACHE = 12;
const compareCache = new Map();

export const COMPARE_PRESETS = [
  {
    id: 'john_vs_synoptics',
    label: 'João × Sinóticos',
    scopeA: { type: 'book', book: 43 },
    scopeB: { type: 'group', groupId: 'synoptics' }
  },
  {
    id: 'romans_vs_james',
    label: 'Romanos × Tiago',
    scopeA: { type: 'book', book: 45 },
    scopeB: { type: 'book', book: 59 }
  },
  {
    id: 'psalms_vs_proverbs',
    label: 'Salmos × Provérbios',
    scopeA: { type: 'book', book: 19 },
    scopeB: { type: 'book', book: 20 }
  },
  {
    id: 'daniel_vs_revelation',
    label: 'Daniel × Apocalipse',
    scopeA: { type: 'book', book: 27 },
    scopeB: { type: 'book', book: 66 }
  },
  {
    id: 'paul_vs_general',
    label: 'Paulinas × Gerais',
    scopeA: { type: 'group', groupId: 'pauline' },
    scopeB: { type: 'group', groupId: 'general_epistles' }
  },
  {
    id: 'ot_vs_nt',
    label: 'Antigo × Novo Testamento',
    scopeA: { type: 'group', groupId: 'ot' },
    scopeB: { type: 'group', groupId: 'nt' }
  }
];

export function clearCompareAnalyticsCache() {
  compareCache.clear();
}

function scopeSignature(scope) {
  if (!scope || typeof scope !== 'object') return 'bk:1';
  if (scope.type === 'group') return `gr:${scope.groupId || 'gospels'}`;
  if (scope.type === 'chapter') return `ch:${scope.book || 1}:${scope.chapter || 1}`;
  return `bk:${scope.book || 1}`;
}

/**
 * Compara o perfil lexical de dois escopos bíblicos (Lado A vs. Lado B)
 * identificando palavras-assinatura de cada lado, vocabulário compartilhado
 * e índice de similaridade lexical.
 */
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
  const biblePath = bible ? bible.path : 'active';
  const cacheKey = [
    biblePath,
    scopeSignature(scopeA),
    scopeSignature(scopeB),
    mode,
    filterStopwords ? '1' : '0',
    thematicFocus ? '1' : '0'
  ].join('|');

  if (compareCache.has(cacheKey)) {
    const hit = compareCache.get(cacheKey);
    compareCache.delete(cacheKey);
    compareCache.set(cacheKey, hit);
    return hit;
  }

  const reportProgress = (phase, prog) => {
    if (typeof onProgress !== 'function') return;
    const basePct = phase === 'A' ? 0 : 50;
    const subPct = Math.round((Number(prog && prog.percent) || 0) * 0.5);
    onProgress({
      phase,
      scopeLabel: (prog && prog.scopeLabel) || '',
      percent: Math.min(99, basePct + subPct)
    });
  };

  const resA = await analyzeBibleTextScope({
    bible,
    scope: scopeA,
    mode,
    filterStopwords,
    thematicFocus,
    minLength: 2,
    maxWords: 450,
    signal,
    onProgress: (p) => reportProgress('A', p)
  });

  if (signal && signal.aborted) {
    throw new Error('Análise cancelada.');
  }

  const resB = await analyzeBibleTextScope({
    bible,
    scope: scopeB,
    mode,
    filterStopwords,
    thematicFocus,
    minLength: 2,
    maxWords: 450,
    signal,
    onProgress: (p) => reportProgress('B', p)
  });

  if (signal && signal.aborted) {
    throw new Error('Análise cancelada.');
  }

  const mapA = new Map();
  for (const w of resA.words || []) mapA.set(w.key, w);

  const mapB = new Map();
  for (const w of resB.words || []) mapB.set(w.key, w);

  const allKeys = new Set([...mapA.keys(), ...mapB.keys()]);
  const totalWordsA = Math.max(1, Number(resA.totalRawWords) || 1);
  const totalWordsB = Math.max(1, Number(resB.totalRawWords) || 1);

  const distinctiveA = [];
  const distinctiveB = [];
  const shared = [];

  let dotProduct = 0;
  let normSqA = 0;
  let normSqB = 0;
  let sharedCount = 0;
  let onlyACount = 0;
  let onlyBCount = 0;

  for (const key of allKeys) {
    const wA = mapA.get(key) || null;
    const wB = mapB.get(key) || null;

    const countA = wA ? wA.count : 0;
    const countB = wB ? wB.count : 0;
    const rateA = wA ? wA.perThousand : 0;
    const rateB = wB ? wB.perThousand : 0;

    dotProduct += rateA * rateB;
    normSqA += rateA * rateA;
    normSqB += rateB * rateB;

    if (countA > 0 && countB > 0) sharedCount++;
    else if (countA > 0) onlyACount++;
    else if (countB > 0) onlyBCount++;

    // Taxas suavizadas (por 1.000 palavras) para evitar divisão por zero
    const smoothA = ((countA + 0.5) / (totalWordsA + 500)) * 1000;
    const smoothB = ((countB + 0.5) / (totalWordsB + 500)) * 1000;
    const logRatioAB = Math.log2(smoothA / smoothB);

    const label = (wA && wA.label) || (wB && wB.label) || key;
    const isStrong = Boolean((wA && wA.isStrong) || (wB && wB.isStrong));
    const sampleOccA = wA && wA.occurrences && wA.occurrences[0] ? wA.occurrences[0] : null;
    const sampleOccB = wB && wB.occurrences && wB.occurrences[0] ? wB.occurrences[0] : null;

    const entry = {
      key,
      label,
      isStrong,
      countA,
      countB,
      rateA,
      rateB,
      ratioAoverB: rateB > 0 ? Number((rateA / rateB).toFixed(2)) : null,
      ratioBoverA: rateA > 0 ? Number((rateB / rateA).toFixed(2)) : null,
      exclusiveA: countA > 0 && countB === 0,
      exclusiveB: countB > 0 && countA === 0,
      sampleOccA,
      sampleOccB
    };

    if (countA >= 2 && logRatioAB > 0.35) {
      distinctiveA.push({
        ...entry,
        score: Number((logRatioAB * Math.log10(countA + 1.5)).toFixed(3))
      });
    }

    if (countB >= 2 && logRatioAB < -0.35) {
      distinctiveB.push({
        ...entry,
        score: Number((Math.abs(logRatioAB) * Math.log10(countB + 1.5)).toFixed(3))
      });
    }

    if (countA > 0 && countB > 0) {
      const harmonicRate = (2 * rateA * rateB) / Math.max(0.0001, rateA + rateB);
      shared.push({
        ...entry,
        harmonicRate: Number(harmonicRate.toFixed(2))
      });
    }
  }

  distinctiveA.sort((a, b) => (b.score - a.score) || (b.countA - a.countA));
  distinctiveB.sort((a, b) => (b.score - a.score) || (b.countB - a.countB));
  shared.sort((a, b) => (b.harmonicRate - a.harmonicRate) || ((b.countA + b.countB) - (a.countA + a.countB)));

  const denom = Math.sqrt(normSqA) * Math.sqrt(normSqB);
  const similarityPct = denom > 0 ? Math.min(100, Math.round((dotProduct / denom) * 100)) : 0;

  const result = {
    bibleLabel: resA.bibleLabel,
    mode: resA.mode,
    filterStopwords: Boolean(filterStopwords),
    thematicFocus: Boolean(thematicFocus),
    similarityPct,
    sharedCount,
    onlyACount,
    onlyBCount,
    sideA: {
      scopeLabel: resA.scopeLabel,
      totalBooks: resA.totalBooks,
      totalChapters: resA.totalChapters,
      totalVerses: resA.totalVerses,
      totalRawWords: resA.totalRawWords,
      uniqueCount: resA.uniqueCount,
      vocabDensityPct: resA.vocabDensityPct
    },
    sideB: {
      scopeLabel: resB.scopeLabel,
      totalBooks: resB.totalBooks,
      totalChapters: resB.totalChapters,
      totalVerses: resB.totalVerses,
      totalRawWords: resB.totalRawWords,
      uniqueCount: resB.uniqueCount,
      vocabDensityPct: resB.vocabDensityPct
    },
    distinctiveA: distinctiveA.slice(0, 30),
    distinctiveB: distinctiveB.slice(0, 30),
    shared: shared.slice(0, 30)
  };

  compareCache.set(cacheKey, result);
  if (compareCache.size > MAX_COMPARE_CACHE) {
    const oldestKey = compareCache.keys().next().value;
    if (oldestKey !== undefined) compareCache.delete(oldestKey);
  }

  return result;
}

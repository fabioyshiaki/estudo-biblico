/**
 * Comparação lexical pura entre dois relatos paralelos (Fase 3,
 * lote F3-1, 19/12/2026).
 *
 * Entrada: dois textos (na versão escolhida pelo usuário).
 * Saída determinística: termos de conteúdo compartilhados e
 * exclusivos de cada lado (com contagens) e a sobreposição
 * lexical (% de termos únicos compartilhados sobre o total de
 * termos únicos dos dois lados — índice de Jaccard).
 * É Modelo, não Fato: mede vocabulário na tradução escolhida,
 * não prova dependência literária entre os relatos originais.
 * Sem DOM, sem rede, sem armazenamento.
 */

const STOPWORDS = new Set((
  'a ao aos as com como da das de do dos e ela ele em entre era eram ' +
  'essa esse esta este eu foi foram ha isso ja lhe lhes mais mas me ' +
  'mesmo meu minha na nao nas nem no nos nossa nosso num numa o os ou ' +
  'para pela pelas pelo pelos por qual quando que quem se sem ser seu ' +
  'sua suas sobre tambem te teu tua um uma umas uns vos lhe'
).split(/\s+/));

/** Normaliza uma palavra para comparação (sem acento/caixa). */
export function normalizeHarmonyToken(word) {
  return String(word || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Contagem de termos de conteúdo de um texto: Map termo → vezes. */
export function countHarmonyTerms(text) {
  const counts = new Map();
  const words = String(text || '').split(/[^A-Za-zÀ-ÖØ-öø-ÿ0-9]+/);
  for (const raw of words) {
    const term = normalizeHarmonyToken(raw);
    if (term.length < 3 || STOPWORDS.has(term)) continue;
    counts.set(term, (counts.get(term) || 0) + 1);
  }
  return counts;
}

function sortedTerms(counts, otherCounts) {
  return [...counts.entries()]
    .map(([term, count]) => ({ term, count, otherCount: otherCounts.get(term) || 0 }))
    .sort((a, b) => (b.count - a.count) || a.term.localeCompare(b.term, 'pt-BR'));
}

/**
 * Compara dois textos. Saída:
 * { shared: [{term,count,otherCount}], onlyA: [...], onlyB: [...],
 *   overlapPercent, termsA, termsB }
 */
export function compareHarmonyTexts(textA, textB) {
  const countsA = countHarmonyTerms(textA);
  const countsB = countHarmonyTerms(textB);
  const shared = sortedTerms(
    new Map([...countsA].filter(([term]) => countsB.has(term))), countsB);
  const onlyA = sortedTerms(
    new Map([...countsA].filter(([term]) => !countsB.has(term))), countsB);
  const onlyB = sortedTerms(
    new Map([...countsB].filter(([term]) => !countsA.has(term))), countsA);
  const union = new Set([...countsA.keys(), ...countsB.keys()]).size;
  return {
    shared,
    onlyA,
    onlyB,
    overlapPercent: union ? Math.round((shared.length / union) * 100) : 0,
    termsA: countsA.size,
    termsB: countsB.size
  };
}

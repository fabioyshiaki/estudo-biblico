/**
 * Agricultura e Calendário (Item 45 do plano das 24 ferramentas,
 * 19/12/2026). Lê o módulo ClimaAgricola.ebapp (scripts/
 * build-clima-agricola.py): regiões, chuvas iniciais/tardias em nível
 * qualitativo, ciclo plantio/colheita, meses hebraicos, culturas e
 * rebanhos. Sem o módulo, erro honesto nomeando arquivo e pasta —
 * a tela degrada só neste recurso.
 *
 * Selos: ciclos gerais documentados = Fato; aplicação de médias
 * regionais a um episódio específico = Modelo.
 */
import { loadEbAppJson, ebappMissingMessage } from './ebapp.js';

let cache = null;

export async function loadAgricultureData() {
  if (cache) return cache;
  try {
    cache = await loadEbAppJson('clima-agricola', 'dados');
  } catch (err) {
    throw new Error(ebappMissingMessage('clima-agricola'));
  }
  return cache;
}

export function hebrewMonthsForGregorian(data, gregorianMonth) {
  // gregorianMonth 1-12; correspondência aproximada declarada na tela.
  const map = {
    1: [10, 11], 2: [11, 12], 3: [12, 1], 4: [1, 2], 5: [2, 3],
    6: [3, 4], 7: [4, 5], 8: [5, 6], 9: [6, 7], 10: [7, 8],
    11: [8, 9], 12: [9, 10]
  };
  const nums = map[gregorianMonth] || [];
  return (data.mesesHebraicos || []).filter((m) => nums.includes(m.num));
}

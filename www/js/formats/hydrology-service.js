/**
 * Água e Sobrevivência (Item 38, 19/12/2026).
 * Lê o módulo HidrologiaBiblica.ebapp: estruturas documentadas
 * dentro/fora das muralhas + calculadora de cerco sempre em FAIXA.
 * Selos: estrutura escavada = Fato; autoria/finalidade/capacidade =
 * Inferência; dias de resistência = Modelo.
 */
import { loadEbAppJson, ebappMissingMessage } from './ebapp.js';

let cache = null;

export async function loadHydrologyData() {
  if (cache) return cache;
  try {
    cache = await loadEbAppJson('hidrologia-biblica', 'dados');
  } catch (err) {
    throw new Error(ebappMissingMessage('hidrologia-biblica'));
  }
  return cache;
}

/**
 * Dias de resistência em faixa: reserva interna conhecida (soma das
 * faixas de capacidade das estruturas dentro das muralhas da cidade)
 * ÷ (população × litros/pessoa/dia em faixa). Fonte perene dentro
 * das muralhas muda o quadro e é declarada à parte.
 */
export function siegeRange(data, cidade, { populacao, litrosMin, litrosMax, estacao }) {
  const internas = (data.estruturas || [])
    .filter((e) => e.cidade === cidade && e.dentroMuralhas);
  const comCapacidade = internas.filter((e) => Array.isArray(e.capacidadeLitros));
  const reservaMin = comCapacidade.reduce((sum, e) => sum + e.capacidadeLitros[0], 0);
  const reservaMax = comCapacidade.reduce((sum, e) => sum + e.capacidadeLitros[1], 0);
  const fontePerene = internas.some((e) => e.tipo === 'túnel' || e.tipo === 'poço');
  const pop = Math.max(1, Number(populacao) || 1);
  const chuva = estacao === 'chuvosa' ? 1.25 : 1;
  const diasMin = (reservaMin * chuva) / (pop * Math.max(1, litrosMax));
  const diasMax = (reservaMax * chuva) / (pop * Math.max(1, litrosMin));
  return {
    internas, comCapacidade, reservaMin, reservaMax, fontePerene,
    diasMin, diasMax
  };
}

export function formatLiters(liters) {
  const value = Number(liters) || 0;
  if (value >= 1000000) {
    return `${(value / 1000000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} milhões de L`;
  }
  if (value >= 1000) return `${Math.round(value / 1000).toLocaleString('pt-BR')} mil L`;
  return `${Math.round(value).toLocaleString('pt-BR')} L`;
}

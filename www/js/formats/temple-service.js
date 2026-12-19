/**
 * Templo em Camadas (Item 48 do plano das 24 ferramentas, 19/12/2026).
 * Lê o módulo TemploCamadas.ebapp (scripts/build-templo-camadas.py):
 * Salomão, Pós-Exílio, Herodes e plataforma atual na mesma escala
 * (grade em côvados), visão de Ezequiel em camada separada, nunca
 * fundida. Sem o módulo, erro honesto nomeando arquivo e pasta.
 *
 * Selos: dimensão do texto/muro existente = Fato; posição/planta
 * reconstruída = Inferência; conversão côvado↔metro = Modelo.
 */
import { loadEbAppJson, ebappMissingMessage } from './ebapp.js';

let cache = null;

export async function loadTempleData() {
  if (cache) return cache;
  try {
    cache = await loadEbAppJson('templo-camadas', 'dados');
  } catch (err) {
    throw new Error(ebappMissingMessage('templo-camadas'));
  }
  return cache;
}

/** Côvados → metros com o côvado escolhido (faixa declarada na tela). */
export function cubitsToMeters(cubits, cubitCm) {
  return (Number(cubits) || 0) * (Number(cubitCm) || 45) / 100;
}

export function formatMeters(meters) {
  const value = Number(meters) || 0;
  if (value >= 100) return `${Math.round(value).toLocaleString('pt-BR')} m`;
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} m`;
}

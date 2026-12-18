import { loadEbAppJson, clearEbAppCache } from './ebapp.js';

let cache = null;

export async function loadSankeySecoes() {
  if (!cache) cache = await loadEbAppJson('sankey-secoes', 'dados');
  return cache;
}

export async function loadSankeySecoesManifesto() {
  return loadEbAppJson('sankey-secoes', 'manifesto');
}

export function clearSankeySecoesCache() {
  cache = null;
  clearEbAppCache('sankey-secoes');
}

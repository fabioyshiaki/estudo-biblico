import { loadEbAppJson } from './ebapp.js';

let cache = null;
export async function loadPseudepigrafos() {
  if (!cache) cache = await loadEbAppJson('pseudepigrafos-ocp', 'dados');
  return cache;
}
export async function loadPseudepigrafosManifesto() {
  return loadEbAppJson('pseudepigrafos-ocp', 'manifesto');
}

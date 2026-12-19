/**
 * EXCLUSÃO PENDENTE (lote A22b, 19/12/2026): arquivo órfão confirmado —
 * 0 importadores ativos (estático, dinâmico e por string) no aplicativo.
 * A publicação por snapshot não exclui arquivo, então ele fica marcado
 * aqui e no registro do lote até haver rota de exclusão; não religar
 * nem importar sem o Fabio pedir. Só era importado pela aba Pseudoepígrafos removida; sai junto com ela.
 */
import { loadEbAppJson } from './ebapp.js';

let cache = null;
export async function loadPseudepigrafos() {
  if (!cache) cache = await loadEbAppJson('pseudepigrafos-ocp', 'dados');
  return cache;
}
export async function loadPseudepigrafosManifesto() {
  return loadEbAppJson('pseudepigrafos-ocp', 'manifesto');
}

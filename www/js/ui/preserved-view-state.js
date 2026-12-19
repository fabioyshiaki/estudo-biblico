/**
 * Estado preservado das telas de estudo (Fase 1/2): escolhas e
 * resultados montados pelo usuário sobrevivem a sair da tela —
 * seguir uma referência e voltar remonta a vista, e sem isto ela
 * nascia do zero (defeito do Dossiê, 19/12/2026). Só memória da
 * sessão, por chave de tela; nada vai para o disco aqui.
 */
const store = new Map();

export function preservedViewState(key) {
  if (!store.has(key)) store.set(key, {});
  return store.get(key);
}

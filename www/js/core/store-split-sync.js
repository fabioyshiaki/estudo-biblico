/**
 * Sincronização da divisão de tela (lote A23a): o segundo lado é o
 * mesmo aplicativo (mesmas fontes, configurações e dados), mas navega
 * por conta própria. A navegação dele fica na sessionStorage do
 * próprio quadro (SPLIT_PANE_NAV_KEY); preferências e overrides de
 * módulo são compartilhados e sincronizados pelo canal abaixo.
 * Entrada/saída: mensagens simples { type, ... } com `from` carimbado.
 * Erro: canal indisponível é ignorado (o storage compartilhado vale).
 */

export const SPLIT_PANE_NAV_KEY = 'estudo_biblico_split_pane_nav_v1';
const SPLIT_SYNC_CHANNEL = 'estudo_biblico_split_sync_v1';

function isInSplitPane() {
  try {
    return typeof window !== 'undefined' &&
      window.parent && window.parent !== window;
  } catch (err) {
    return false;
  }
}

export const IN_SPLIT_PANE = isInSplitPane();
export const SPLIT_INSTANCE_ID = IN_SPLIT_PANE ? 'pane' : 'main';

export let splitSyncChannel = null;
try {
  if (typeof BroadcastChannel !== 'undefined') {
    splitSyncChannel = new BroadcastChannel(SPLIT_SYNC_CHANNEL);
  }
} catch (err) {
  splitSyncChannel = null;
}

export function broadcastSplitSync(message) {
  try {
    if (splitSyncChannel) {
      splitSyncChannel.postMessage({ ...message, from: SPLIT_INSTANCE_ID });
    }
  } catch (err) { /* sincronização é reforço; o storage compartilhado vale */ }
}

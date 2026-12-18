/**
 * Coordenador único de menus, popovers e folhas (pedido de Fabio,
 * 18/12/2026): abrir um menu fecha qualquer outro, em todo o
 * aplicativo — inclusive na divisão de tela.
 *
 * Causa do defeito das capturas: cada área tinha o seu sistema de
 * menu da barra superior (Exegese, IA, Ferramentas, Biblioteca,
 * Mapas, Linha do Tempo, Personagens, Estúdio Visual...) e o menu
 * principal (shell-menus.js) só fechava os dele. O fundo (backdrop)
 * dos menus das áreas fica abaixo da barra superior, então tocar nas
 * três barrinhas com o menu da caixa aberto abria o menu principal
 * por cima, sem fechar o de baixo.
 *
 * Como funciona, na raiz compartilhada:
 * 1. Cada sistema registra o seu fechador real (o que também zera o
 *    estado interno e a caixa ativa da barra), com o elemento
 *    hospedeiro do menu. Fechar pelo coordenador nunca deixa estado
 *    "aberto" fantasma para o próximo toque virar fechamento.
 * 2. Quem abre um menu chama claimMenu(dono, âncora): fecha todos os
 *    outros registrados e varre painéis órfãos no DOM.
 * 3. Um observador de mutações cobre os sistemas que montam o painel
 *    por innerHTML no hospedeiro (menus das caixas das áreas): painel
 *    novo no documento fecha os demais, exceto o dono cujo hospedeiro
 *    contém o painel. Isso vale também para menu futuro que siga o
 *    mesmo padrão de classes, sem precisar lembrar de chamar claim.
 * 4. Menu aninhado de verdade não fecha o pai: o seletor temático
 *    aberto de dentro de uma folha/menu marca o painel como aninhado
 *    com a âncora, e o pai que contém a âncora fica aberto. Fora
 *    isso, um menu por vez.
 * 5. Divisão de tela: o segundo lado é um iframe (outro documento).
 *    Abrir menu num lado avisa o outro por postMessage para fechar
 *    os menus dele — nenhum lado fica com menu aberto por cima do
 *    outro nem os dois lados com menus ao mesmo tempo.
 */

const PANEL_SELECTOR = [
  '.ms-popover-panel',
  '.ms-bottom-sheet',
  '[class*="-menu-panel"]',
  '.lib-dropdown-panel',
  '.lib-popover-panel',
  '.tsp-menu',
  '.sab-menu:not(.hidden)',
  '.ena-menu',
  '.we-popover',
  '.we-file-menu',
  '.wap-popover',
  '.vam-panel',
  '.app-tabs-sheet',
  '.ai-qa-sheet',
  '.fhp-card',
  '.map-layers-popover:not(.hidden)',
  '.modal-sheet',
  '.we-file-menu',
  '.we-ctx-menu.is-open',
  '.ms-history-dropdown:not(.hidden)',
  // Folhas/diálogos: abrir um fecha os menus (mas a varredura não
  // remove folha nenhuma — só o fechador registrado).
  '.ai-bg-sheet',
  '.lib-ai-sheet',
  '.lib-book-action-sheet',
  '.lib-dialog-sheet',
  '.lib-dup-sheet',
  '.nb-dialog-sheet',
  '.osrc-sheet',
  '.eri-sheet',
  '.ibox-sheet',
  '[class*="-dialog-sheet"]'
].join(',');

// Painéis que a varredura pode remover quando órfãos. Folhas/modais
// (.modal-sheet, .app-tabs-sheet, .ai-qa-sheet, .fhp-card) só fecham
// pelo fechador registrado — remover o DOM delas deixaria o estado
// do dono quebrado.
const SWEEP_SELECTOR = [
  '.ms-popover-panel',
  '.ms-bottom-sheet',
  '[class*="-menu-panel"]',
  '.lib-dropdown-panel',
  '.lib-popover-panel',
  '.tsp-menu',
  '.ena-menu',
  '.we-popover',
  '.wap-popover',
  '.vam-panel'
  // Fora da varredura: .sab-menu e .map-layers-popover são elementos
  // reutilizados pelo dono — só o fechador registrado os fecha.
].join(',');

const BACKDROP_SELECTOR = [
  '.ms-popover-backdrop',
  '.ms-sheet-backdrop',
  '[class*="-menu-backdrop"]',
  '.lib-menu-backdrop',
  '.vam-backdrop',
  '.fhp-backdrop',
  '.tsp-backdrop',
  '.ena-menu-backdrop'
].join(',');

const instanceId = `eb-menus-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const closers = new Set();
const nestedAnchors = new WeakMap();
let observer = null;
let messageListenerInstalled = false;
let closing = false;

function safeElement(entry) {
  try {
    return typeof entry.getElement === 'function' ? entry.getElement() : null;
  } catch (err) {
    return null;
  }
}

function pruneDisconnected() {
  for (const entry of Array.from(closers)) {
    if (!entry.pruneWhenDisconnected) continue;
    const el = safeElement(entry);
    if (!el || !el.isConnected) closers.delete(entry);
  }
}

function isKept(el, keepRoots) {
  for (const root of keepRoots) {
    if (!root) continue;
    if (root === el || root.contains(el) || el.contains(root)) return true;
  }
  return false;
}

function sweepOrphanPanels(keepRoots) {
  if (typeof document === 'undefined') return;
  document.querySelectorAll(SWEEP_SELECTOR).forEach((el) => {
    if (!isKept(el, keepRoots)) el.remove();
  });
  document.querySelectorAll(BACKDROP_SELECTOR).forEach((el) => {
    if (!isKept(el, keepRoots)) el.remove();
  });
}

function broadcastCloseMenus() {
  if (typeof window === 'undefined') return;
  const message = { type: 'eb-close-menus', from: instanceId };
  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(message, window.location.origin);
    }
  } catch (err) { /* sem pai acessível: só este lado fecha */ }
  try {
    const frame = document.getElementById('eb-split-frame');
    if (frame && frame.contentWindow) {
      frame.contentWindow.postMessage(message, window.location.origin);
    }
  } catch (err) { /* segundo lado ainda carregando */ }
}

function closeOthers({ exceptOwner = '', exceptPanel = null, anchorEl = null, broadcast = true } = {}) {
  if (typeof document === 'undefined' || closing) return;
  closing = true;
  try {
    pruneDisconnected();
    const keepRoots = [exceptPanel, anchorEl].filter(Boolean);
    for (const entry of Array.from(closers)) {
      if (exceptOwner && entry.owner === exceptOwner) continue;
      const el = safeElement(entry);
      // Só fecha quem está realmente aberto: chamar o fechador de
      // uma área oculta (aba viva em segundo plano) reconfiguraria
      // a barra superior da área ativa por cima dela.
      if (entry.getElement) {
        const open = Boolean(el && el.isConnected &&
          (el.matches(PANEL_SELECTOR) || el.querySelector(PANEL_SELECTOR)));
        if (!open) continue;
      }
      // O dono cujo hospedeiro contém o painel novo é quem abriu.
      if (el && exceptPanel && el.contains(exceptPanel)) continue;
      // Pai de menu aninhado (ex.: folha com o seletor aberto dentro).
      if (el && anchorEl && el.contains(anchorEl)) continue;
      try {
        entry.close();
      } catch (err) { /* fechador quebrado não trava os outros */ }
    }
    sweepOrphanPanels(keepRoots);
  } finally {
    closing = false;
  }
  if (broadcast) broadcastCloseMenus();
}

/**
 * Registra o fechador real de um sistema de menu. `getElement`
 * devolve o hospedeiro/painel atual (para reconhecer o dono do
 * painel novo e o pai de menu aninhado). Áreas montadas por
 * instância usam pruneWhenDisconnected para o registro morrer com
 * a área desmontada. Devolve a função de cancelar o registro.
 */
export function registerMenuCloser(owner, close, getElement = null, { pruneWhenDisconnected = false } = {}) {
  if (typeof close !== 'function') return () => {};
  ensureMenuCoordinator();
  const entry = {
    owner: String(owner || ''),
    close,
    getElement: typeof getElement === 'function' ? getElement : null,
    pruneWhenDisconnected: Boolean(pruneWhenDisconnected)
  };
  closers.add(entry);
  return () => closers.delete(entry);
}

/**
 * Quem vai abrir um menu chama isto antes: fecha todos os outros
 * (registrados e órfãos no DOM), menos o pai que contém a âncora.
 */
export function claimMenu(owner, anchorEl = null) {
  ensureMenuCoordinator();
  closeOthers({ exceptOwner: String(owner || ''), anchorEl });
}

export function closeAllMenus({ exceptOwner = '', anchorEl = null } = {}) {
  ensureMenuCoordinator();
  closeOthers({ exceptOwner: String(exceptOwner || ''), anchorEl });
}

/**
 * Marca um painel como aninhado dentro do menu/folha que contém a
 * âncora (seletor temático aberto de dentro de uma folha): abrir
 * esse painel não fecha o pai.
 */
export function markMenuPanelNested(panelEl, anchorEl) {
  if (panelEl && anchorEl) nestedAnchors.set(panelEl, anchorEl);
}

function handleAddedPanels(mutations) {
  if (closing) return;
  const panels = [];
  for (const mutation of mutations) {
    for (const node of mutation.addedNodes) {
      if (!node || node.nodeType !== 1) continue;
      if (typeof node.matches === 'function' && node.matches(PANEL_SELECTOR)) {
        panels.push(node);
      }
      if (node.firstElementChild && typeof node.querySelectorAll === 'function') {
        node.querySelectorAll(PANEL_SELECTOR).forEach((el) => panels.push(el));
      }
    }
  }
  for (const panel of panels) {
    if (!panel.isConnected) continue;
    const anchorEl = nestedAnchors.get(panel) || null;
    closeOthers({ exceptPanel: panel, anchorEl });
  }
}

export function ensureMenuCoordinator() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  if (!observer && typeof MutationObserver !== 'undefined' && document.body) {
    observer = new MutationObserver(handleAddedPanels);
    observer.observe(document.body, { childList: true, subtree: true });
  }

  if (!messageListenerInstalled) {
    messageListenerInstalled = true;
    window.addEventListener('message', (ev) => {
      if (ev.origin !== window.location.origin) return;
      if (!ev.data || typeof ev.data !== 'object') return;
      if (ev.data.type !== 'eb-close-menus') return;
      if (ev.data.from === instanceId) return;
      // Menu abriu no outro lado da divisão: fecha os deste lado,
      // sem devolver o aviso (nada de vai-e-volta entre os lados).
      closeOthers({ broadcast: false });
    });
  }
}

ensureMenuCoordinator();

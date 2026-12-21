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
 * 5. Toque/clique fora fecha (pedido de Fabio, 18/12/2026, menu
 *    "Aplicações na Exegese" aberto e clicar fora não fechava):
 *    a varredura de órfãos removia o fundo (backdrop) do menu
 *    recém-aberto — ele é irmão do painel, não estava entre os
 *    mantidos — e sem fundo não havia onde o toque de fora cair.
 *    A varredura agora preserva o fundo do painel mantido, e um
 *    ouvinte global fecha, depois do clique, todo menu/popover que
 *    já estava aberto e não contém o alvo (cobre menu sem fundo e
 *    área acima do fundo, como a barra superior). Quem o clique
 *    abriu não fecha (não estava aberto no início do clique), quem
 *    o clique fechou pelo botão que abre/fecha já saiu do DOM, e
 *    tocar dentro do pai não fecha o pai de menu aninhado.
 *    Dentro/fora é fotografado no início do clique, nunca depois:
 *    recolher/expandir uma seção redesenha o corpo da folha por
 *    innerHTML e o botão tocado sai do DOM — conferir
 *    panel.contains(alvo) depois do clique concluía, errado, que
 *    o toque tinha sido fora e fechava a folha inteira (pedido de
 *    Fabio, 18/12/2026, folha de opções do leitor). Recolher ou
 *    expandir seção nunca fecha a folha; toque fora de verdade
 *    continua fechando.
 * 6. Divisão de tela: a regra vale POR PAINEL (Fabio, 19/12/2026):
 *    abrir um menu fecha os outros do mesmo painel, sem fechar o
 *    menu do outro painel. Por isso não há aviso entre os lados.
 * 7. Painéis das caixas da barra superior da Busca Global e do
 *    Estúdio Visual (.us-top-panel/.vs-top-panel, filtros inclusive)
 *    escapavam dos seletores: o menu principal abria por cima do
 *    painel de filtros sem fechá-lo (captura de 19/12/2026). Eles
 *    entram como [class*="-top-panel"] em painel e toque-fora.
 * 8. Gaveta de opções dos Mapas/Fotos (.map-drawer, ex.: Camadas do
 *    Mapa) escapava dos seletores: tocar no mapa não fechava as
 *    opções (captura de Fabio, 20/12/2026). Ela entra em painel e
 *    toque-fora só quando marcada data-close-outside="1" (gaveta de
 *    opções: Camadas, rotas, lugares, mapas, pasta, galeria); gaveta
 *    que é aplicação inteira (Viagens Guiadas, Pessoas e Lugares,
 *    Viagem e Alcance, Água, Campo de Visão) não fecha ao tocar no
 *    mapa, que faz parte do uso dela. É elemento reutilizado pelo
 *    dono, então fora da
 *    varredura — só o fechador registrado (que zera openDrawer)
 *    fecha, nunca remover o DOM dela.
 */

const PANEL_SELECTOR = [
  '.ms-popover-panel',
  '.ms-bottom-sheet',
  '[class*="-menu-panel"]',
  '[class*="-top-panel"]',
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
  '.map-drawer:not(.hidden)[data-close-outside="1"]',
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
  '.exg-note-sheet',
  '.desks-sheet',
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
  // Fora da varredura: .sab-menu, .map-layers-popover e .map-drawer
  // são elementos reutilizados pelo dono — só o fechador registrado
  // os fecha.
].join(',');

const BACKDROP_SELECTOR = [
  '.ms-popover-backdrop',
  '.ms-sheet-backdrop',
  '[class*="-menu-backdrop"]',
  '.lib-menu-backdrop',
  '.vam-backdrop',
  '[class*="-top-backdrop"]',
  '.fhp-backdrop',
  '.tsp-backdrop',
  '.ena-menu-backdrop'
].join(',');

// Menus/popovers que o toque fora fecha. Folhas/diálogos
// (.modal-sheet, .app-tabs-sheet, .ai-qa-sheet, *-dialog-sheet)
// ficam de fora: fechar é pelo botão/fechador deles.
const OUTSIDE_PANEL_SELECTOR = [
  '.ms-popover-panel',
  '.ms-bottom-sheet',
  '[class*="-menu-panel"]',
  '[class*="-top-panel"]',
  '.lib-dropdown-panel',
  '.lib-popover-panel',
  '.tsp-menu',
  '.sab-menu:not(.hidden)',
  '.ena-menu',
  '.we-popover',
  '.we-file-menu',
  '.wap-popover',
  '.vam-panel',
  '.fhp-card',
  '.map-layers-popover:not(.hidden)',
  '.map-drawer:not(.hidden)[data-close-outside="1"]',
  '.we-ctx-menu.is-open',
  '.ms-history-dropdown:not(.hidden)'
].join(',');

const instanceId = `eb-menus-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const closers = new Set();
const nestedAnchors = new WeakMap();
let observer = null;
let messageListenerInstalled = false;
let outsideListenerInstalled = false;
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

function isKeptBackdrop(el, keepRoots) {
  if (isKept(el, keepRoots)) return true;
  for (const root of keepRoots) {
    if (!root) continue;
    // Fundo do menu recém-aberto: irmão do painel (shell, seletor
    // temático, versículo) ou no mesmo hospedeiro dele (Exegese e
    // áreas da barra superior). Removê-lo deixava o menu sem o
    // toque de fora para fechar.
    if (el.nextElementSibling === root || el.previousElementSibling === root) return true;
    const parent = el.parentElement;
    if (parent && parent !== document.body && parent !== document.documentElement &&
        parent.contains(root)) return true;
  }
  return false;
}

function sweepOrphanPanels(keepRoots) {
  if (typeof document === 'undefined') return;
  document.querySelectorAll(SWEEP_SELECTOR).forEach((el) => {
    if (!isKept(el, keepRoots)) el.remove();
  });
  document.querySelectorAll(BACKDROP_SELECTOR).forEach((el) => {
    if (!isKeptBackdrop(el, keepRoots)) el.remove();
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

function closeOthers({ exceptOwner = '', exceptPanel = null, anchorEl = null, broadcast = false } = {}) {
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

// Painéis que o Voltar do Android fecha antes de voltar de tela:
// menus/popovers do toque-fora mais folhas/diálogos com fechador
// registrado. Folha sem fechador que feche de verdade não consome
// o Voltar (senão o gesto ficava preso nela para sempre).
const BACK_PANEL_SELECTOR = [
  OUTSIDE_PANEL_SELECTOR,
  '.modal-sheet',
  '.app-tabs-sheet',
  '.ai-qa-sheet',
  '.ai-bg-sheet',
  '.lib-ai-sheet',
  '.lib-book-action-sheet',
  '.lib-dialog-sheet',
  '.lib-dup-sheet',
  '.nb-dialog-sheet',
  '.osrc-sheet',
  '.eri-sheet',
  '.ibox-sheet',
  '.exg-note-sheet',
  '.desks-sheet',
  '[class*="-dialog-sheet"]'
].join(',');

/**
 * Fecha o que estiver aberto (menu/painel/folha) para o Voltar do
 * Android. Devolve true só se algo realmente fechou — painel
 * visível que nenhum fechador fecha não consome o gesto.
 */
export function closeOpenMenusForBack() {
  if (typeof document === 'undefined') return false;
  ensureMenuCoordinator();
  const before = Array.from(
    document.querySelectorAll(BACK_PANEL_SELECTOR)
  ).filter(panelIsVisible);
  if (!before.length) return false;
  closeOthers({});
  const stillOpen = before.filter(
    (el) => el.isConnected && !el.classList.contains('hidden') &&
      panelIsVisible(el));
  return stillOpen.length < before.length;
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
  // Só o painel mais novo do lote manda: processar todos faria o
  // primeiro fechar o dono do segundo, que acabou de abrir.
  const panel = panels.filter((el) => el.isConnected).pop();
  if (panel) {
    const anchorEl = nestedAnchors.get(panel) || null;
    closeOthers({ exceptPanel: panel, anchorEl });
  }
}

function panelIsVisible(el) {
  if (!el || !el.isConnected) return false;
  try {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
  } catch (err) { /* sem estilo computado: vale o retângulo */ }
  return el.getClientRects().length > 0;
}

function entryOwnsPanel(entry, panel) {
  const el = safeElement(entry);
  if (!el) return false;
  return el === panel || el.contains(panel) || panel.contains(el) ||
    el.nextElementSibling === panel || el.previousElementSibling === panel;
}

function closePanelsClickedOutside(target, panelsBefore, targetAncestors) {
  if (closing || !target || target.nodeType !== 1) return;
  const called = new Set();
  for (const panel of panelsBefore) {
    // Fechou pelo próprio clique (botão que abre/fecha, item do
    // menu, fundo): nada a fazer. Menu aberto por este clique não
    // está em panelsBefore, então nunca fecha aqui.
    // O alvo estava dentro deste painel no início do clique: nunca
    // fecha, mesmo que o clique tenha redesenhado o painel e o
    // botão tocado já não esteja no DOM (recolher/expandir seção).
    if (!panel.isConnected || targetAncestors.has(panel) ||
        panel.contains(target)) continue;
    let matched = false;
    for (const entry of Array.from(closers)) {
      if (called.has(entry) || !entryOwnsPanel(entry, panel)) continue;
      // Pai de menu aninhado: o alvo está dentro do hospedeiro dele
      // (folha/menu que contém a âncora) — só o aninhado fecha.
      const el = safeElement(entry);
      if (el && el !== panel && (targetAncestors.has(el) || el.contains(target)) &&
          !panel.contains(el)) continue;
      matched = true;
      called.add(entry);
      try {
        entry.close();
      } catch (err) { /* fechador quebrado não trava os outros */ }
    }
    if (!matched && panel.isConnected && panel.matches(SWEEP_SELECTOR)) {
      const backdrop = panel.previousElementSibling;
      if (backdrop && backdrop.matches(BACKDROP_SELECTOR)) backdrop.remove();
      panel.remove();
    }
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

  if (!outsideListenerInstalled) {
    outsideListenerInstalled = true;
    // Captura só fotografa quem já estava aberto; o fechamento roda
    // depois do clique inteiro, para o botão que abre/fecha e o
    // menu novo aberto pelo mesmo clique não serem desfeitos.
    document.addEventListener('click', (ev) => {
      const panelsBefore = Array.from(
        document.querySelectorAll(OUTSIDE_PANEL_SELECTOR)
      ).filter(panelIsVisible);
      if (!panelsBefore.length) return;
      const target = ev.target;
      // Fotografia da ancestralidade do alvo ANTES de qualquer
      // tratador do clique rodar: recolher/expandir seção redesenha
      // a folha por innerHTML e destaca o botão tocado do DOM, e
      // conferir contains() depois fecharia a folha por engano.
      const targetAncestors = new Set();
      for (let node = target; node && node.nodeType === 1; node = node.parentElement) {
        targetAncestors.add(node);
      }
      window.setTimeout(
        () => closePanelsClickedOutside(target, panelsBefore, targetAncestors), 0);
    }, true);
  }
}

ensureMenuCoordinator();

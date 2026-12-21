/**
 * Divisão de tela global (pedido de Fabio, 17/12/2026).
 *
 * Uma única divisão para o aplicativo inteiro, substituindo as antigas
 * (Mesa Exegética em 2 painéis / réplicas da Exegese, já desmontadas).
 *
 * Como funciona:
 * - Opção "Dividir a tela" dentro do menu ⋮ (seção Tela, em
 *   shell-menus.js), acessível em qualquer tela que mostre a barra.
 *   Ativa/desativa a divisão; sem botão na barra superior (pedido de
 *   Fabio, 17/12/2026). No segundo lado a opção aparece desabilitada:
 *   nada de divisão dentro da divisão.
 * - O lado principal é ESTA instância do app, sem remontar nada: o corpo
 *   da página vira o painel (transform cria o bloco de contenção dos
 *   elementos fixos, então modais, folhas e menus desta instância ficam
 *   confinados ao painel). Texto não salvo, rolagem e seleção não se
 *   perdem ao abrir/fechar/girar.
 * - O outro lado é uma segunda instância completa do app num iframe:
 *   qualquer aplicação, aplicação dentro de aplicação, configuração ou
 *   janela pode ser aberta nele, com barra superior própria. Ao abrir
 *   pela primeira vez, o menu de recursos dele é acionado para Fabio
 *   escolher o que abrir. É o MESMO aplicativo, não um novo: herda a
 *   ponte nativa do Capacitor e o armazenamento do quadro principal
 *   (shim em index.html + native-bridge.js), então enxerga as mesmas
 *   fontes/módulos, configurações e dados salvos; só a navegação de
 *   cada lado é independente (store.js).
 * - Retrato: um painel em cima, outro embaixo. Paisagem: lado a lado.
 *   Girar o tablet reorganiza mantendo as duas telas e a proporção.
 * - Divisor arrastável ajusta a proporção (persistida); botões no
 *   divisor trocam os lados e fecham a divisão. Fechar só esconde o
 *   segundo lado (iframe vivo, oculto): reabrir restaura as duas telas
 *   como estavam.
 *
 * Limites honestos:
 * - Seletores nativos do Android (arquivo, pasta, impressão, compartilhar)
 *   e diálogos do sistema abrem por cima da tela inteira e voltam; não
 *   vivem dentro de um painel.
 * - Os dois lados compartilham o armazenamento do aparelho: editar a
 *   MESMA nota/estudo nos dois lados ao mesmo tempo pode sobrescrever;
 *   o salvamento automático de cada lado grava no mesmo registro.
 * - No painel principal, código que mede window.innerWidth/innerHeight
 *   (e CSS em vw/dvh) enxerga a tela total do tablet — era o defeito dos
 *   menus "quebrados" na divisão (seletor de passagem, termos etc. com
 *   88dvh num painel de meia altura). Correção na raiz: este módulo
 *   publica --eb-panel-w/--eb-panel-h (tamanho real do painel) e o CSS
 *   de ajustes-fabio.css limita toda janela/menu sobreposto a esse
 *   tamanho, com rolagem interna; menus posicionados por JS são
 *   recolhidos para dentro do painel (clampOverlaysToPanel). No segundo
 *   lado (iframe) a viewport já é o painel, e as variáveis acompanham.
 */

const RATIO_KEY = 'estudo_biblico_split_ratio_v1';
const STATE_KEY = 'estudo_biblico_split_state_v1';
const PANE_NAME = 'eb-split-pane';
const SYNC_LOCK_KEY = 'estudo_biblico_split_sync_lock_v1';

let frameEl = null;
let dividerEl = null;
let active = false;
let swapped = false;
let ratio = 0.5;
let frameLoadedOnce = false;
let paneSplitState = { active: false, swapped: false, syncLocked: false };
let syncLocked = false;
let splitInitialized = false;
let emittingSyntheticResize = false;
let dragRafId = 0;
let pendingDragRatio = null;

function loadSyncLock() {
  try { syncLocked = window.localStorage.getItem(SYNC_LOCK_KEY) === '1'; }
  catch (err) { syncLocked = false; }
  return syncLocked;
}

export function isSplitSyncLocked() {
  // O armazenamento é compartilhado entre os lados: leitura direta
  // enxerga o cadeado na hora, mesmo antes da mensagem chegar.
  try { return window.localStorage.getItem(SYNC_LOCK_KEY) === '1'; }
  catch (err) { return Boolean(syncLocked || paneSplitState.syncLocked); }
}

export function setSplitSyncLocked(next) {
  syncLocked = Boolean(next);
  try { window.localStorage.setItem(SYNC_LOCK_KEY, syncLocked ? '1' : '0'); }
  catch (err) { /* preferência opcional; estado vai por mensagem */ }
  refreshSyncButton();
  if (!isInsideSplitPane()) publishSplitState();
  window.dispatchEvent(new CustomEvent('app:split-sync-lock-changed', {
    detail: { syncLocked }
  }));
  return syncLocked;
}

function refreshSyncButton() {
  const btn = dividerEl?.querySelector('[data-eb-split-sync]');
  if (!btn) return;
  const locked = isSplitSyncLocked();
  btn.classList.toggle('is-active', locked);
  btn.setAttribute('aria-pressed', locked ? 'true' : 'false');
  btn.title = locked
    ? 'Passagem sincronizada entre os dois lados (toque para destravar)'
    : 'Sincronizar passagem entre os dois lados';
  btn.setAttribute('aria-label', btn.title);
  const shackle = btn.querySelector('[data-eb-lock-shackle]');
  if (shackle) shackle.setAttribute('d', locked
    ? 'M8 11V8a4 4 0 0 1 8 0v3'
    : 'M8 11V8a4 4 0 0 1 7.8-1.2');
}

/**
 * N27 — envia a passagem ao outro lado quando o cadeado está ligado.
 * Anti-loop por origem explícita: a passagem recebida é aplicada com
 * `source: 'split-sync'` no evento de estado (app.js/store.js) e esse
 * caminho nunca reenvia — sem janela fixa de tempo que também
 * bloquearia uma navegação legítima logo depois de receber.
 */
export function broadcastSplitPassage({ book, chapter, verse } = {}) {
  const b = Number(book) || 0; const c = Number(chapter) || 0;
  const v = Number(verse) > 0 ? Number(verse) : 1;
  if (!b || !c) return false;
  if (!isSplitSyncLocked()) return false;
  if (!active && !isInsideSplitPane()) return false;
  const message = { type: 'eb-split-sync-passage', book: b, chapter: c, verse: v, ts: Date.now() };
  try {
    if (isInsideSplitPane()) {
      window.parent.postMessage(message, window.location.origin);
      return true;
    }
    if (frameEl && frameEl.contentWindow) {
      frameEl.contentWindow.postMessage(message, window.location.origin);
      return true;
    }
  } catch (err) { /* outro lado ainda carregando */ }
  return false;
}

function receiveSplitPassage(data) {
  if (!data || typeof data !== 'object') return;
  const book = Number(data.book) || 0;
  const chapter = Number(data.chapter) || 0;
  const verse = Number(data.verse) > 0 ? Number(data.verse) : 1;
  if (!book || !chapter) return;
  window.dispatchEvent(new CustomEvent('app:split-sync-passage', {
    detail: { book, chapter, verse, source: 'split-sync' }
  }));
}

function isInsideSplitPane() {
  try {
    return window.self !== window.top || window.name === PANE_NAME;
  } catch (err) {
    return true;
  }
}

export function isInSplitPane() {
  return isInsideSplitPane();
}

// Tamanho estavel da janela: abrir o teclado encolhe a altura visivel
// (innerHeight) sem girar o tablet, e comparar innerHeight x
// innerWidth fazia a divisao empilhada virar lado a lado (Fabio,
// 21/12/2026). A largura nao muda com o teclado, entao guardamos a
// maior altura vista para a largura atual; girar muda a largura e
// recomeca a medida. No aplicativo nativo, a orientacao fisica do
// aparelho (screen.orientation) manda; fora dele (navegador/demo),
// vale o tamanho estavel.
let stableViewport = { w: 0, h: 0 };
function stableSize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (w !== stableViewport.w) stableViewport = { w, h };
  else if (h > stableViewport.h) stableViewport.h = h;
  return stableViewport;
}

function isPortrait() {
  try {
    const type = window.screen && window.screen.orientation
      && window.screen.orientation.type;
    const native = Boolean(window.Capacitor
      && typeof window.Capacitor.isNativePlatform === 'function'
      && window.Capacitor.isNativePlatform());
    if (native && typeof type === 'string') {
      if (type.startsWith('portrait')) return true;
      if (type.startsWith('landscape')) return false;
    }
  } catch (err) { /* cai para o tamanho estavel */ }
  const size = stableSize();
  return size.h >= size.w;
}

function clampRatio(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0.5;
  return Math.min(0.75, Math.max(0.25, n));
}

function loadRatio() {
  try {
    ratio = clampRatio(window.localStorage.getItem(RATIO_KEY));
  } catch (err) {
    ratio = 0.5;
  }
}

function saveRatio() {
  try {
    window.localStorage.setItem(RATIO_KEY, String(ratio));
  } catch (err) { /* preferência é opcional */ }
}

function panelSize() {
  // Tamanho real do painel principal. Sem divisão, é a tela toda.
  // Altura estavel: o teclado por cima nao encolhe o painel.
  const size = stableSize();
  if (!active) return { w: size.w, h: size.h };
  return isPortrait()
    ? { w: size.w, h: Math.round(ratio * size.h) }
    : { w: Math.round(ratio * size.w), h: size.h };
}

const OVERLAY_SELECTOR = [
  '.modal-sheet', '.ms-popover-panel', '.ms-bottom-sheet',
  '[class*="-menu-panel"]', '[class*="-popover"]', '[class*="-dropdown-panel"]',
  '[class*="-dialog-sheet"]', '.tsp-menu', '.sab-menu', '.ena-menu',
  '.ai-qa-sheet', '.app-tabs-sheet', '.floating-popup', '.verse-actions-menu'
].join(',');

let clampQueued = false;
function clampOverlaysToPanel() {
  // Menus posicionados por JS medindo window.innerWidth/innerHeight
  // nascem fora do painel (ou maiores que ele). Recolhe cada janela
  // sobreposta visível para dentro do painel; o teto de tamanho e a
  // rolagem interna são do CSS (ajustes-fabio.css, --eb-panel-w/h).
  if (!active || clampQueued) return;
  clampQueued = true;
  requestAnimationFrame(() => {
    clampQueued = false;
    if (!active) return;
    const panel = document.body.getBoundingClientRect();
    document.querySelectorAll(OVERLAY_SELECTOR).forEach((el) => {
      if (el.closest('#eb-split-divider')) return;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const style = window.getComputedStyle(el);
      if (style.position !== 'fixed' && style.position !== 'absolute') return;
      let touched = false;
      // Coordenadas de elemento fixo confinado pelo transform do body
      // são relativas à origem do painel.
      if (el.style.left && rect.right > panel.right) {
        const left = Math.max(8, panel.width - rect.width - 8);
        el.style.left = `${Math.round(left)}px`;
        touched = true;
      }
      if (el.style.top && rect.bottom > panel.bottom) {
        const top = Math.max(8, panel.height - rect.height - 8);
        el.style.top = `${Math.round(top)}px`;
        touched = true;
      }
      if (touched) el.dataset.ebPanelClamped = '1';
    });
  });
}

function clearOverlayClamps() {
  document.querySelectorAll('[data-eb-panel-clamped]').forEach((el) => {
    el.style.removeProperty('left');
    el.style.removeProperty('top');
    delete el.dataset.ebPanelClamped;
  });
}

let overlayObserver = null;
function watchOverlays() {
  // Observer de subtree só enquanto a divisão está ativa: fora dela
  // ele só gastava CPU a cada mutação do aplicativo inteiro.
  if (typeof MutationObserver === 'undefined') return;
  if (!active) {
    if (overlayObserver) { overlayObserver.disconnect(); overlayObserver = null; }
    return;
  }
  if (overlayObserver) return;
  overlayObserver = new MutationObserver(() => clampOverlaysToPanel());
  overlayObserver.observe(document.body, { childList: true, subtree: true });
}

function publishSplitState() {
  // O segundo lado precisa saber se está em cima/esquerda ou embaixo/
  // direita para a regra de abertura (clique em cima/esquerda abre no
  // outro painel; clique embaixo/direita muda o próprio painel).
  paneSplitState = { active, swapped, syncLocked: isSplitSyncLocked() };
  try {
    window.localStorage.setItem(STATE_KEY, JSON.stringify(paneSplitState));
  } catch (err) { /* estado também vai por postMessage */ }
  try {
    frameEl?.contentWindow?.postMessage(
      { type: 'eb-split-state', ...paneSplitState }, window.location.origin);
  } catch (err) { /* iframe ainda carregando; lê do armazenamento */ }
}

function readSplitState() {
  if (!isInsideSplitPane()) return { active, swapped };
  try {
    const raw = window.localStorage.getItem(STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        paneSplitState = { active: Boolean(parsed.active), swapped: Boolean(parsed.swapped), syncLocked: Boolean(parsed.syncLocked) };
      }
    }
  } catch (err) { /* usa o último estado recebido por mensagem */ }
  return paneSplitState;
}

/**
 * Regra de abertura de Bíblia/Comentário/Dicionário/Biblioteca
 * (pedido de Fabio, 17/12/2026; sem popup):
 * - sem divisão: abre nela mesma ('self');
 * - clique no painel de cima (retrato) ou da esquerda (paisagem):
 *   abre no outro painel ('other'), sem mexer onde clicou;
 * - clique no painel debaixo ou da direita: ele mesmo muda ('self').
 * O painel principal é cima/esquerda, salvo quando os lados foram
 * trocados (⇄); o segundo lado é sempre o oposto.
 */
export function getResourceOpenTarget() {
  const state = readSplitState();
  if (!state.active) return 'self';
  const iAmTopOrLeft = isInsideSplitPane() ? state.swapped : !state.swapped;
  return iAmTopOrLeft ? 'other' : 'self';
}

export function sendResourceToOtherPane(kind, payload = {}) {
  const message = { type: 'eb-open-resource', kind, payload };
  try {
    if (isInsideSplitPane()) {
      window.parent.postMessage(message, window.location.origin);
      return true;
    }
    if (frameEl && frameEl.contentWindow) {
      frameEl.contentWindow.postMessage(message, window.location.origin);
      return true;
    }
  } catch (err) { /* cai para abertura local no chamador */ }
  return false;
}

function applyLayout() {
  const root = document.documentElement;
  root.style.setProperty('--eb-split-ratio', String(ratio));
  const stable = stableSize();
  root.style.setProperty('--eb-stable-w', `${stable.w}px`);
  root.style.setProperty('--eb-stable-h', `${stable.h}px`);
  const size = panelSize();
  root.style.setProperty('--eb-panel-w', `${size.w}px`);
  root.style.setProperty('--eb-panel-h', `${size.h}px`);
  if (active) clampOverlaysToPanel(); else clearOverlayClamps();
  if (!isInsideSplitPane()) publishSplitState();
  document.body.classList.toggle('eb-split-active', active);
  document.body.classList.toggle('eb-split-portrait', active && isPortrait());
  document.body.classList.toggle('eb-split-landscape', active && !isPortrait());
  document.body.classList.toggle('eb-split-swapped', active && swapped);
  watchOverlays();
  // Quem mede a tela (mapas, leitor, editores) precisa saber do novo
  // tamanho. A guarda impede o nosso próprio listener de resize de
  // reagendar applyLayout() — era um loop infinito de 60 ms (~16×/s)
  // enquanto a divisão estava ativa.
  emittingSyntheticResize = true;
  try {
    window.dispatchEvent(new Event('resize'));
  } finally {
    emittingSyntheticResize = false;
  }
}

function ensureFrame() {
  if (frameEl) return frameEl;
  frameEl = document.createElement('iframe');
  frameEl.id = 'eb-split-frame';
  frameEl.name = PANE_NAME;
  frameEl.title = 'Segundo lado da tela dividida';
  frameEl.setAttribute('aria-label', 'Segundo lado da tela dividida');
  frameEl.addEventListener('load', () => {
    publishSplitState();
    if (frameLoadedOnce) return;
    frameLoadedOnce = true;
    // Primeira abertura: aciona o menu de recursos do segundo lado para
    // Fabio escolher o que abrir nele (aplicação, sub-aplicação ou
    // configuração). Depois disso o estado dele é preservado.
    window.setTimeout(() => {
      try {
        frameEl.contentWindow.postMessage({ type: 'eb-split-open-resource-menu' }, window.location.origin);
      } catch (err) { /* segundo lado abre na última tela dele */ }
    }, 900);
  });
  frameEl.src = '/';
  document.documentElement.appendChild(frameEl);
  return frameEl;
}

function ensureDivider() {
  if (dividerEl) return dividerEl;
  dividerEl = document.createElement('div');
  dividerEl.id = 'eb-split-divider';
  dividerEl.setAttribute('role', 'separator');
  dividerEl.setAttribute('aria-label', 'Divisor da tela. Arraste para ajustar a proporção.');
  dividerEl.innerHTML = `
    <span class="eb-split-grip" aria-hidden="true"></span>
    <button type="button" class="eb-split-divider-btn" data-eb-split-sync aria-pressed="false"
      aria-label="Sincronizar passagem entre os dois lados"
      title="Sincronizar passagem entre os dois lados"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path data-eb-lock-shackle d="M8 11V8a4 4 0 0 1 7.8-1.2"/><rect x="5" y="11" width="14" height="9" rx="2"/></svg></button>
    <button type="button" class="eb-split-divider-btn" data-eb-split-swap
      aria-label="Trocar os lados" title="Trocar os lados">⇄</button>
    <button type="button" class="eb-split-divider-btn" data-eb-split-close
      aria-label="Fechar divisão de tela" title="Fechar divisão">×</button>
  `;
  document.documentElement.appendChild(dividerEl);

  dividerEl.querySelector('[data-eb-split-sync]').addEventListener('click', (ev) => {
    ev.stopPropagation();
    setSplitSyncLocked(!isSplitSyncLocked());
  });
  refreshSyncButton();
  dividerEl.querySelector('[data-eb-split-close]').addEventListener('click', (ev) => {
    ev.stopPropagation();
    setSplitActive(false);
  });
  dividerEl.querySelector('[data-eb-split-swap]').addEventListener('click', (ev) => {
    ev.stopPropagation();
    swapped = !swapped;
    applyLayout();
  });

  let drag = null;
  dividerEl.addEventListener('pointerdown', (ev) => {
    if (ev.target.closest('button')) return;
    drag = { pointerId: ev.pointerId };
    try { dividerEl.setPointerCapture(ev.pointerId); } catch (err) { /* sem captura */ }
    ev.preventDefault();
  });
  dividerEl.addEventListener('pointermove', (ev) => {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const portrait = isPortrait();
    const total = portrait ? stableSize().h : window.innerWidth;
    const pos = portrait ? ev.clientY : ev.clientX;
    if (!total) return;
    // ratio é o tamanho do painel principal; se os lados estão trocados,
    // o painel principal é o segundo, então inverte.
    pendingDragRatio = clampRatio(swapped ? 1 - pos / total : pos / total);
    if (dragRafId) return;
    dragRafId = window.requestAnimationFrame(() => {
      dragRafId = 0;
      if (pendingDragRatio === null) return;
      ratio = pendingDragRatio;
      pendingDragRatio = null;
      applyLayout();
    });
  });
  const endDrag = (ev) => {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    drag = null;
    if (dragRafId) { window.cancelAnimationFrame(dragRafId); dragRafId = 0; }
    if (pendingDragRatio !== null) {
      ratio = pendingDragRatio;
      pendingDragRatio = null;
      applyLayout();
    }
    saveRatio();
  };
  dividerEl.addEventListener('pointerup', endDrag);
  dividerEl.addEventListener('pointercancel', endDrag);
  return dividerEl;
}

export function setSplitActive(next) {
  active = Boolean(next);
  if (active) {
    ensureFrame();
    ensureDivider();
  }
  applyLayout();
}

export function toggleSplitScreen() {
  setSplitActive(!active);
}

export function isSplitActive() {
  return active;
}

export function initGlobalSplitScreen() {
  if (typeof document === 'undefined') return;
  if (splitInitialized) return;
  splitInitialized = true;

  if (isInsideSplitPane()) {
    // Segundo lado: sem dividir de novo (nada de divisão dentro da
    // divisão; a opção no ⋮ aparece desabilitada) e ouvindo o pedido
    // de abrir o menu de recursos.
    document.body.classList.add('eb-in-split-pane');
    // Aqui a viewport já é o painel; as variáveis acompanham para o
    // mesmo CSS de teto/rolagem valer nos dois lados.
    const publishPanelSize = () => {
      document.documentElement.style.setProperty('--eb-panel-w', `${window.innerWidth}px`);
      document.documentElement.style.setProperty('--eb-panel-h', `${window.innerHeight}px`);
    };
    publishPanelSize();
    window.addEventListener('resize', publishPanelSize);
    window.addEventListener('message', (ev) => {
      if (ev.origin !== window.location.origin) return;
      if (!ev.data || typeof ev.data !== 'object') return;
      if (ev.data.type === 'eb-split-state') {
        paneSplitState = { active: Boolean(ev.data.active), swapped: Boolean(ev.data.swapped), syncLocked: Boolean(ev.data.syncLocked) };
      } else if (ev.data.type === 'eb-split-sync-passage') {
        receiveSplitPassage(ev.data);
      } else if (ev.data.type === 'eb-split-open-resource-menu') {
        document.getElementById('btn-main-menu')?.click();
      } else if (ev.data.type === 'eb-open-resource') {
        window.dispatchEvent(new CustomEvent('app:open-resource-here', {
          detail: { kind: ev.data.kind, payload: ev.data.payload || {} }
        }));
      }
    });
    return;
  }

  loadRatio();
  loadSyncLock();

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    if (!active || emittingSyntheticResize) return;
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(applyLayout, 60);
  });
  window.addEventListener('orientationchange', () => {
    if (active) window.setTimeout(applyLayout, 120);
  });

  // Abertura vinda do segundo lado (clique em cima/esquerda lá abre aqui).
  window.addEventListener('message', (ev) => {
    if (ev.origin !== window.location.origin) return;
    if (!frameEl || ev.source !== frameEl.contentWindow) return;
    if (ev.data && ev.data.type === 'eb-open-resource') {
      window.dispatchEvent(new CustomEvent('app:open-resource-here', {
        detail: { kind: ev.data.kind, payload: ev.data.payload || {} }
      }));
    } else if (ev.data && ev.data.type === 'eb-split-sync-passage') {
      receiveSplitPassage(ev.data);
    }
  });

  // Acesso programático (menu ⋮ ou outras superfícies podem alternar).
  window.addEventListener('app:toggle-split-screen', () => toggleSplitScreen());
}

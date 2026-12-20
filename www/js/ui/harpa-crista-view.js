/**
 * Harpa Cristã — aplicação do menu principal (pedido do Fabio,
 * 19/12/2026): hinos 1–640 com Letra | Cifras | Ouvir no YouTube (pedido do Fabio, 20/12/2026 às 07:20: terceira opção que pesquisa no YouTube os hinos da Harpa Cristã pelo número selecionado).
 * Criar/tocar música e as partituras foram retirados a pedido do
 * Fabio (19/12/2026, partituras às 21:26: "deixar letras e cifras,
 * e limpar rastros") — não reintroduzir sem ele pedir; nenhum
 * arquivo do tablet dele é apagado por isso. A letra vem do módulo `HarpaCrista.ebapp`
 * (arquivos enviados pelo Fabio, para uso dele no aparelho; o
 * conteúdo não vai para o GitHub). Cifras são lidas no tablet do
 * `HARPACRISTA-cifrada.bok.mybible` na pasta books do MySword.
 * Sem popup: o hino mora na área acoplada; estado (busca, hino,
 * aba) é preservado ao sair e voltar.
 * Os hinos moram na primeira caixa da barra superior (correção do
 * Fabio, 19/12/2026 às 19:26: "não é isso, quero os hinos na
 * primeira caixa da barra"): a caixa mostra o hino atual e abre a
 * lista de hinos num menu logo abaixo dela, com busca no topo do
 * menu (número, título ou trecho da letra) e rolagem infinita;
 * escolher abre o hino na mesma tela e fecha o menu. A lista que
 * morava no corpo saiu — duplicava esse menu; a Harpa abre no
 * hino salvo (ou no hino 1) e a lista vive só na primeira caixa.
 * Letra | Cifras | Ouvir no YouTube moram na segunda caixa: a caixa
 * mostra a opção atual e abre as opções num menu logo abaixo
 * dela, da largura dela e sem véu de tela cheia; escolher troca
 * o conteúdo na mesma tela, sem página separada. As linhas da
 * lista não têm selos Letra/Cifras (Fabio, 19/12/2026
 * às 19:23: "não quero as opções aqui"): só número, título e
 * primeiro verso.
 */

import {
  getWorkspaceState,
  patchWorkspaceState
} from '../core/workspace-state.js';
import {
  setWorkspaceTopbarConfig,
  clearWorkspaceTopbarOwner,
  getWorkspaceTopbarAnchorTop
} from '../core/workspace-topbar-bridge.js';
import { claimMenu, registerMenuCloser } from './menu-coordinator.js';
import { clearEbAppCache } from '../formats/ebapp.js';
import {
  HARPA_EBAPP_ID,
  HARPA_CIFRADA_FILE,
  HARPA_CIFRADA_FOLDER,
  loadHarpaIndice,
  loadHarpaLetra,
  searchHarpaHinos,
  findHarpaCifrada,
  loadHarpaCifra,
  clearHarpaServiceCaches
} from '../formats/harpa-service.js';
import { searchYouTubeBibleVideos } from '../ai/google-cloud-services.js';
import { userErrorMessage } from '../core/user-facing-error.js';
import { resolveDictionaryImageUrl } from '../formats/media-cache.js';

const BATCH = 60;
const ABAS = [['letra', 'Letra'], ['cifras', 'Cifras'], ['youtube', 'Ouvir no YouTube']];
// Resultados do YouTube por hino nesta sessão: trocar de aba e
// voltar não gasta outra busca da franquia.
const youtubeCache = new Map();

function abaLabel(id) {
  const found = ABAS.find(([abaId]) => abaId === id);
  return found ? found[1] : 'Letra';
}
let activeClose = null;

// Estado vivo da área: sair para outra área e voltar não apaga
// busca, hino aberto nem aba (mesma regra das demais aplicações).
// Sem hino salvo a Harpa abre no hino 1: o corpo mostra um hino,
// a lista mora no menu da primeira caixa.
const viewState = {
  query: '',
  numero: 1,
  aba: 'letra'
};

let stateLoaded = false;

function loadSavedState() {
  if (stateLoaded) return;
  stateLoaded = true;
  const saved = getWorkspaceState('harpa') || {};
  if (typeof saved.query === 'string') viewState.query = saved.query;
  if (Number(saved.numero) > 0) viewState.numero = Number(saved.numero);
  // Aba salva antiga 'partitura' cai em Letra (removida em 19/12/2026).
  if (['letra', 'cifras', 'youtube'].includes(saved.aba)) viewState.aba = saved.aba;
}

function persistState() {
  patchWorkspaceState('harpa', {
    query: viewState.query,
    numero: viewState.numero,
    aba: viewState.aba
  });
}

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function ensureHarpaStyles() {
  if (document.getElementById('harpa-crista-styles')) return;
  const st = document.createElement('style');
  st.id = 'harpa-crista-styles';
  st.textContent = `
    .harpa-overlay{position:fixed;inset:0;z-index:60;background:var(--bg-app);color:var(--text-main);display:flex;flex-direction:column}
    .harpa-overlay.ws-docked-overlay{top:var(--topbar-h,56px)}
    .harpa-body{flex:1;overflow-y:auto;padding:14px 16px 32px;box-sizing:border-box}
    .harpa-wrap{max-width:880px;margin:0 auto}
    .harpa-menu-panel--hinos{display:flex;flex-direction:column;padding:0;overflow:hidden}
    .harpa-menu-search{padding:10px 10px 6px}
    .harpa-menu-search input{width:100%;min-height:44px;border:1px solid var(--border);border-radius:999px;background:var(--bg-surface);color:var(--text-main);padding:0 16px;font-size:16px;box-sizing:border-box}
    .harpa-menu-count{color:var(--text-muted);font-size:13px;padding:2px 14px 6px}
    .harpa-menu-list{position:relative;flex:1;overflow-y:auto;padding-bottom:6px}
    .harpa-menu-row{display:flex;gap:12px;align-items:center;width:100%;text-align:left;background:transparent;border:0;border-left:3px solid transparent;padding:8px 14px 8px 11px;color:var(--text-main);cursor:pointer;box-sizing:border-box;font-family:inherit}
    .harpa-menu-row:active{background:var(--accent-soft)}
    .harpa-menu-row.is-active{border-left-color:var(--accent);background:var(--accent-soft)}
    .harpa-num{font-weight:700;color:var(--accent);min-width:42px;font-size:17px}
    .harpa-row-main{flex:1;min-width:0}
    .harpa-row-title{display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .harpa-row-first{display:block;color:var(--text-muted);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .harpa-card{background:var(--bg-surface);border:1px solid var(--border);border-radius:14px;padding:16px;margin-bottom:12px}
    .harpa-card-title{font-weight:700;margin-bottom:8px}
    .harpa-muted{color:var(--text-muted);font-size:14px;line-height:1.55}
    .harpa-btn{display:inline-flex;align-items:center;gap:6px;min-height:40px;border:1px solid var(--border);border-radius:999px;background:var(--bg-elevated);color:var(--text-main);padding:0 16px;font-size:14px;font-weight:600;cursor:pointer}
    .harpa-btn.is-primary{background:var(--accent);border-color:var(--accent);color:var(--accent-text)}
    .harpa-btn:disabled{opacity:.55;cursor:default}
    .harpa-menu-backdrop{position:fixed;inset:0;z-index:1535;background:transparent}
    .harpa-menu-panel{position:fixed;z-index:1540;border-radius:var(--v3-radius-card,10px);border:1px solid var(--border);background:var(--bg-elevated,var(--bg-surface));color:var(--text-main);box-shadow:0 12px 32px rgba(0,0,0,.28);padding:4px 0;box-sizing:border-box}
    .harpa-menu-item{width:100%;min-height:44px;padding:8px 14px;border:0;border-left:3px solid transparent;background:transparent;color:var(--text-main);font-family:inherit;font-size:15px;font-weight:600;text-align:left;cursor:pointer;display:flex;align-items:center;box-sizing:border-box}
    .harpa-menu-item.is-active{border-left-color:var(--accent);background:var(--accent-soft);color:var(--accent)}
    #harpa-tab-body{margin-top:12px}
    .harpa-hymn-title{font-size:24px;font-weight:700;margin:2px 0 2px}
    .harpa-hymn-sub{color:var(--text-muted);font-size:14px}
    .harpa-letra{font-size:18px;line-height:1.65}
    .harpa-letra .estrofe{margin:0 0 16px}
    .harpa-letra .coro{margin:0 0 16px;padding-left:14px;border-left:3px solid var(--accent)}
    .harpa-letra .coro-label{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--accent);margin-bottom:4px}
    .harpa-letra .assinatura{margin:0 0 16px;text-align:right;color:var(--text-muted);font-size:13px}
    .harpa-cifra{font-size:16px;line-height:1.6;overflow-x:auto}
    .harpa-cifra img{max-width:100%;height:auto}
    .harpa-cifra-full{margin:0 -16px}
    .harpa-cifra-full .harpa-img-viewport{border-left:none;border-right:none;border-radius:0}
    .harpa-img-viewport{overflow:hidden;border:1px solid var(--border);border-radius:12px;background:#fff;touch-action:pan-y}
    .harpa-img-inner{transform-origin:0 0}
    .harpa-img-inner img{display:block;width:100%;height:auto}
    .harpa-img-tools{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}
    .harpa-btn.is-active{background:var(--accent);border-color:var(--accent);color:var(--accent-text)}
    .harpa-yt-row{display:flex;gap:12px;align-items:flex-start;padding:12px 0;border-bottom:1px solid var(--border)}
    .harpa-yt-row:last-child{border-bottom:0}
    .harpa-yt-thumb{width:144px;height:82px;object-fit:cover;border-radius:8px;flex-shrink:0}
    .harpa-yt-main{flex:1;min-width:0}
    .harpa-yt-title{font-weight:700;line-height:1.35}
    .harpa-yt-meta{color:var(--text-muted);font-size:13px;margin-top:2px}
    .harpa-yt-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
    .harpa-yt-actions a{text-decoration:none}
    .harpa-end{text-align:center;color:var(--text-muted);font-size:13px;padding:14px 0 4px}
  `;
  document.head.appendChild(st);
}

export function closeHarpaModal() {
  if (typeof activeClose === 'function') {
    const fn = activeClose;
    activeClose = null;
    fn();
  }
}

export function openHarpaModal({ restoreMemory = true } = {}) {
  closeHarpaModal();
  ensureHarpaStyles();
  loadSavedState();
  if (!restoreMemory) {
    viewState.numero = 1;
  }

  const overlay = document.createElement('div');
  overlay.id = 'harpa-overlay';
  overlay.className = 'harpa-overlay ws-docked-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', 'Harpa Cristã');
  overlay.setAttribute('data-bref-skip', '1');
  overlay.innerHTML = '<div class="harpa-body" id="harpa-body"><div class="harpa-wrap" id="harpa-wrap"></div></div><div id="harpa-menu-host"></div>';
  document.body.appendChild(overlay);

  const bodyEl = overlay.querySelector('#harpa-body');
  const wrapEl = overlay.querySelector('#harpa-wrap');
  const menuHostEl = overlay.querySelector('#harpa-menu-host');
  // Qual menu da barra está aberto: '' | 'hinos' (1.ª caixa) |
  // 'abas' (2.ª caixa). Um só por vez, no mesmo hospedeiro.
  let menuAberto = '';
  let menuSeq = 0;
  let destroyed = false;
  let seq = 0;
  let indice = null;
  let resultados = [];
  let shown = 0;
  let observer = null;
  let searchDebounce = null;

  function syncTopbar() {
    const hymn = indice
      ? indice.hinos.find((h) => h.n === viewState.numero)
      : null;
    setWorkspaceTopbarConfig('harpa', {
      primaryLabel: hymn ? `${hymn.n}. ${hymn.titulo}` : 'Harpa Cristã',
      primaryTitle: 'Escolher o hino',
      primaryHasCaret: true,
      primaryActive: menuAberto === 'hinos',
      onPrimaryClick: toggleHinosMenu,
      showPrevNext: true,
      prevDisabled: viewState.numero <= 1,
      nextDisabled: viewState.numero >= 640,
      onPrevClick: () => openHymn(viewState.numero - 1),
      onNextClick: () => openHymn(viewState.numero + 1),
      secondaryLabel: abaLabel(viewState.aba),
      secondaryTitle: 'Letra, cifras ou ouvir no YouTube',
      secondaryActive: menuAberto === 'abas',
      onSecondaryClick: toggleAbaMenu
    });
    const caixa1El = document.getElementById('btn-ws-top-primary');
    if (caixa1El) {
      caixa1El.setAttribute('aria-haspopup', 'menu');
      caixa1El.setAttribute('aria-expanded', String(menuAberto === 'hinos'));
    }
    const caixa2El = document.getElementById('btn-ws-top-secondary');
    if (caixa2El) {
      caixa2El.setAttribute('aria-haspopup', 'menu');
      caixa2El.setAttribute('aria-expanded', String(menuAberto === 'abas'));
    }
  }

  /* Menus das duas caixas, abertos logo abaixo da própria caixa
   * (pedidos do Fabio, 19/12/2026: às 19:05 as opções abaixo da
   * segunda caixa, sem página separada; às 19:26 os hinos na
   * primeira caixa). Menu suspenso da caixa: bordas alinhadas às
   * dela, sem véu (o fundo transparente só recolhe o toque de
   * fora), sem cabeçalho. Um só por vez (coordenador de menus),
   * fecha ao tocar fora ou com Escape; escolher troca na mesma
   * tela e fecha. */
  function closeMenu(sync = true) {
    if (!menuAberto && !menuHostEl.innerHTML) return;
    menuAberto = '';
    menuSeq += 1;
    window.clearTimeout(searchDebounce);
    if (observer) observer.disconnect();
    observer = null;
    menuHostEl.innerHTML = '';
    if (sync && !destroyed) syncTopbar();
  }

  registerMenuCloser('harpa', () => closeMenu(), () => menuHostEl,
    { pruneWhenDisconnected: true });

  // Âncora do menu na caixa: topo logo abaixo da barra superior (a
  // barra fica acima da área acoplada; começar acima dela
  // esconderia o topo do menu atrás da barra) e borda esquerda
  // alinhada à da caixa, deslocando só o mínimo para não vazar
  // da tela (caixa estreita na divisão).
  function menuAnchor(rect, larguraMinima) {
    const topPx = Math.max(
      getWorkspaceTopbarAnchorTop(),
      rect ? Math.round(rect.bottom) + 4 : 0
    );
    const panelW = Math.round(Math.min(
      Math.max(rect ? rect.width : 240, larguraMinima),
      Math.max(160, window.innerWidth - 16)
    ));
    const leftPx = rect
      ? Math.max(8, Math.min(window.innerWidth - panelW - 8, Math.round(rect.left)))
      : 8;
    return { topPx, leftPx, panelW };
  }

  /* Menu da primeira caixa: os hinos, com busca no topo do menu.
   * A primeira caixa tem 196px fixos (setas + hino atual); o menu
   * alinha a borda esquerda nela e abre com pelo menos 320px,
   * como os demais menus da primeira caixa do aplicativo — em
   * 196px o título e o primeiro verso de cada hino truncariam.
   * Linha só com número, título e primeiro verso, sem selos. */
  async function toggleHinosMenu() {
    if (menuAberto === 'hinos') {
      closeMenu();
      return;
    }
    const caixaEl = document.getElementById('ws-top-box1');
    claimMenu('harpa', caixaEl);
    menuAberto = 'hinos';
    const myMenuSeq = ++menuSeq;
    const { topPx, leftPx, panelW } = menuAnchor(
      caixaEl?.getBoundingClientRect(), 320);
    menuHostEl.innerHTML = `
      <div class="harpa-menu-backdrop" data-harpa-menu-bg="1" data-bref-skip="1"></div>
      <div class="harpa-menu-panel harpa-menu-panel--hinos" role="menu" aria-label="Hinos da Harpa Cristã"
        style="top:${topPx}px;left:${leftPx}px;width:${panelW}px;max-height:calc(100dvh - ${topPx + 12}px)" data-bref-skip="1">
        <div class="harpa-menu-search">
          <input type="search" id="harpa-q" placeholder="Número, título ou trecho da letra"
            value="${esc(viewState.query)}" aria-label="Buscar hino">
        </div>
        <div class="harpa-menu-count" id="harpa-count"></div>
        <div class="harpa-menu-list" id="harpa-list">
          <div class="harpa-end">Carregando os hinos…</div>
          <div id="harpa-sentinel"></div>
        </div>
      </div>`;
    menuHostEl.querySelector('[data-harpa-menu-bg]')?.addEventListener('click', () => closeMenu());
    const input = menuHostEl.querySelector('#harpa-q');
    input.addEventListener('input', () => {
      window.clearTimeout(searchDebounce);
      searchDebounce = window.setTimeout(async () => {
        if (destroyed || menuAberto !== 'hinos' || myMenuSeq !== menuSeq) return;
        viewState.query = input.value;
        persistState();
        const encontrados = await searchHarpaHinos(viewState.query).catch(() => []);
        if (destroyed || menuAberto !== 'hinos' || myMenuSeq !== menuSeq) return;
        resultados = encontrados;
        shown = 0;
        const listEl = menuHostEl.querySelector('#harpa-list');
        if (listEl) {
          listEl.innerHTML = '<div id="harpa-sentinel"></div>';
          listEl.scrollTop = 0;
        }
        appendMenuBatch();
      }, 220);
    });
    syncTopbar();
    try {
      await ensureIndice();
      resultados = await searchHarpaHinos(viewState.query);
    } catch (err) {
      if (!destroyed && menuAberto === 'hinos' && myMenuSeq === menuSeq) {
        const listEl = menuHostEl.querySelector('#harpa-list');
        if (listEl) {
          listEl.innerHTML = `<div class="harpa-end">${esc(userErrorMessage(err, 'Não foi possível carregar os hinos.'))}</div>`;
        }
      }
      return;
    }
    if (destroyed || menuAberto !== 'hinos' || myMenuSeq !== menuSeq) return;
    shown = 0;
    const listEl = menuHostEl.querySelector('#harpa-list');
    if (listEl) listEl.innerHTML = '<div id="harpa-sentinel"></div>';
    appendMenuBatch();
    // Sem busca, o menu abre já no hino atual: carrega lotes até
    // ele entrar na lista e rola até ele (o hino atual vem marcado).
    if (!viewState.query.trim()) {
      while (shown < resultados.length
        && !resultados.slice(0, shown).some((h) => h.n === viewState.numero)) {
        appendMenuBatch();
      }
      const atualEl = menuHostEl.querySelector(
        `[data-harpa-hymn="${viewState.numero}"]`);
      if (atualEl && listEl) {
        listEl.scrollTop = Math.max(0,
          atualEl.offsetTop - listEl.clientHeight / 2);
      }
    }
  }

  function appendMenuBatch() {
    const listEl = menuHostEl.querySelector('#harpa-list');
    const countEl = menuHostEl.querySelector('#harpa-count');
    const sentinel = menuHostEl.querySelector('#harpa-sentinel');
    if (!listEl || !sentinel) return;
    const next = resultados.slice(shown, shown + BATCH);
    shown += next.length;
    sentinel.insertAdjacentHTML('beforebegin', next.map((h) => `
      <button type="button" class="harpa-menu-row${h.n === viewState.numero ? ' is-active' : ''}"
        data-harpa-hymn="${h.n}" role="menuitem"${h.n === viewState.numero ? ' aria-current="true"' : ''}>
        <span class="harpa-num">${h.n}</span>
        <span class="harpa-row-main">
          <span class="harpa-row-title">${esc(h.titulo)}</span>
          <span class="harpa-row-first">${esc(h.primeiraLinha || '')}</span>
        </span>
      </button>`).join(''));
    listEl.querySelectorAll('[data-harpa-hymn]').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => openHymn(Number(btn.dataset.harpaHymn)));
    });
    if (countEl) {
      countEl.textContent = resultados.length === 640
        ? '640 hinos'
        : resultados.length === 1 ? '1 hino encontrado' : `${resultados.length} hinos encontrados`;
    }
    if (observer) observer.disconnect();
    if (shown < resultados.length) {
      sentinel.innerHTML = '<div class="harpa-end">Carregando mais hinos…</div>';
      observer = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) appendMenuBatch();
      }, { root: listEl, rootMargin: '400px' });
      observer.observe(sentinel);
    } else {
      sentinel.innerHTML = resultados.length
        ? '<div class="harpa-end">Fim da lista</div>'
        : '<div class="harpa-end">Nenhum hino encontrado para essa busca.</div>';
    }
  }

  /* Menu da segunda caixa: Letra | Cifras | Ouvir no YouTube, da mesma
   * largura da caixa e bordas alinhadas às dela (correção de
   * 19/12/2026 já aprovada no desenho; só o fechamento virou
   * comum com o menu de hinos). */
  function toggleAbaMenu() {
    if (menuAberto === 'abas') {
      closeMenu();
      return;
    }
    const caixaEl = document.getElementById('btn-ws-top-secondary');
    claimMenu('harpa', caixaEl);
    menuAberto = 'abas';
    menuSeq += 1;
    const { topPx, leftPx, panelW } = menuAnchor(
      caixaEl?.getBoundingClientRect(), 200);
    menuHostEl.innerHTML = `
      <div class="harpa-menu-backdrop" data-harpa-menu-bg="1" data-bref-skip="1"></div>
      <div class="harpa-menu-panel" role="menu" aria-label="Letra, cifras ou ouvir no YouTube"
        style="top:${topPx}px;left:${leftPx}px;width:${panelW}px" data-bref-skip="1">
        ${ABAS.map(([id, label]) => `
          <button type="button" class="harpa-menu-item${viewState.aba === id ? ' is-active' : ''}"
            data-harpa-aba="${id}" role="menuitemradio" aria-checked="${viewState.aba === id}">${label}</button>`).join('')}
      </div>`;
    menuHostEl.querySelector('[data-harpa-menu-bg]')?.addEventListener('click', () => closeMenu());
    menuHostEl.querySelectorAll('[data-harpa-aba]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.harpaAba;
        closeMenu(false);
        if (next && next !== viewState.aba) {
          viewState.aba = next;
          persistState();
        }
        renderHymn();
      });
    });
    syncTopbar();
  }

  function onHarpaKeydown(ev) {
    if (menuAberto && ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      closeMenu();
    }
  }
  document.addEventListener('keydown', onHarpaKeydown, true);

  function showError(err, retry) {
    // Título pelo tipo do erro (lote A16): "Módulo não instalado" só
    // quando é mesmo falta do módulo; o resto é falha de leitura.
    const raw = String((err && err.message) || '');
    const titulo = /falta .* no tablet|não instalado/i.test(raw)
      ? 'Módulo não instalado'
      : 'Não foi possível carregar';
    wrapEl.innerHTML = `
      <section class="harpa-card">
        <div class="harpa-card-title">${titulo}</div>
        <p class="harpa-muted">${esc(userErrorMessage(err, 'Não foi possível carregar a Harpa Cristã.'))}</p>
        <button type="button" class="harpa-btn" data-harpa-retry="1">Tentar de novo</button>
      </section>`;
    wrapEl.querySelector('[data-harpa-retry]')?.addEventListener('click', () => {
      clearEbAppCache(HARPA_EBAPP_ID);
      clearHarpaServiceCaches();
      indice = null;
      retry();
    });
  }

  async function ensureIndice() {
    if (!indice) indice = await loadHarpaIndice();
    return indice;
  }

  /* ---------------- Hino ---------------- */

  function openHymn(numero) {
    closeMenu(false);
    const n = Math.max(1, Math.min(640, Number(numero) || 1));
    viewState.numero = n;
    persistState();
    renderHymn();
  }

  async function renderHymn() {
    const mySeq = ++seq;
    try {
      await ensureIndice();
    } catch (err) {
      if (!destroyed && mySeq === seq) showError(err, renderHymn);
      return;
    }
    if (destroyed || mySeq !== seq) return;
    const hymn = indice.hinos.find((h) => h.n === viewState.numero) || indice.hinos[0];
    if (!hymn) return;
    viewState.numero = hymn.n;
    syncTopbar();
    wrapEl.innerHTML = `
      <div class="harpa-hymn-title">${hymn.n}. ${esc(hymn.titulo)}</div>
      <div class="harpa-hymn-sub">Harpa Cristã</div>
      <div id="harpa-tab-body"></div>`;
    bodyEl.scrollTop = 0;
    const tabBody = wrapEl.querySelector('#harpa-tab-body');
    if (viewState.aba === 'cifras') await renderCifras(tabBody, hymn, mySeq);
    else if (viewState.aba === 'youtube') await renderYouTube(tabBody, hymn, mySeq);
    else await renderLetra(tabBody, hymn, mySeq);
  }

  async function renderLetra(tabBody, hymn, mySeq) {
    tabBody.innerHTML = '<section class="harpa-card"><p class="harpa-muted">Carregando a letra…</p></section>';
    try {
      const data = await loadHarpaLetra(hymn.n);
      if (destroyed || mySeq !== seq) return;
      const blocos = Array.isArray(data && data.blocos) ? data.blocos : [];
      tabBody.innerHTML = `
        <section class="harpa-card harpa-letra">
          ${blocos.map((b) => b.tipo === 'coro'
            ? `<div class="coro"><div class="coro-label">Coro</div>${b.linhas.map((l) => `<div>${esc(l)}</div>`).join('')}</div>`
            : b.tipo === 'assinatura'
              ? `<div class="assinatura">${b.linhas.map((l) => esc(l)).join(' ')}</div>`
              : `<div class="estrofe">${b.linhas.map((l) => `<div>${esc(l)}</div>`).join('')}</div>`).join('')}
        </section>`;
    } catch (err) {
      if (!destroyed && mySeq === seq) showError(err, renderHymn);
    }
  }


  /* Terceira opção (Fabio, 20/12/2026): pesquisa no YouTube os
   * hinos da Harpa Cristã pelo número selecionado, com o título
   * para acertar o hino. Resultados dentro do aplicativo pela
   * chave já existente; sem chave/franquia, abre a busca. */
  async function renderYouTube(tabBody, hymn, mySeq) {
    const busca = `Harpa Cristã ${hymn.n} ${hymn.titulo}`;
    const buscaUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(busca)}`;
    tabBody.innerHTML = '<section class="harpa-card"><p class="harpa-muted">Pesquisando no YouTube…</p></section>';
    let res = youtubeCache.get(hymn.n);
    if (!res) {
      res = await searchYouTubeBibleVideos(busca, { maxResults: 8 })
        .catch(() => ({ ok: false, reason: 'Falha ao buscar vídeos no YouTube.' }));
      if (res && res.ok) youtubeCache.set(hymn.n, res);
    }
    if (destroyed || mySeq !== seq) return;
    if (!res || !res.ok || !res.items.length) {
      const motivo = res && !res.ok && res.reason
        ? `<p class="harpa-muted">${esc(res.reason)}</p>`
        : '<p class="harpa-muted">Nenhum vídeo encontrado para este hino.</p>';
      tabBody.innerHTML = `
        <section class="harpa-card">
          <div class="harpa-card-title">Ouvir no YouTube</div>
          ${motivo}
          <a class="harpa-btn is-primary" href="${esc(buscaUrl)}" target="_blank" rel="noopener noreferrer">Abrir a busca no YouTube</a>
        </section>`;
      return;
    }
    tabBody.innerHTML = `
      <section class="harpa-card">
        <div class="harpa-card-title">Ouvir no YouTube</div>
        <p class="harpa-muted">Busca: ${esc(busca)} · ${res.items.length} ${res.items.length === 1 ? 'vídeo encontrado' : 'vídeos encontrados'}</p>
        ${res.items.map((v) => `
          <div class="harpa-yt-row">
            ${v.thumbnail ? `<img class="harpa-yt-thumb" src="${esc(v.thumbnail)}" alt="" loading="lazy" decoding="async">` : ''}
            <div class="harpa-yt-main">
              <div class="harpa-yt-title">${esc(v.title)}</div>
              <div class="harpa-yt-meta">${esc(v.channelTitle)}${v.publishedAt ? ` · ${esc(v.publishedAt)}` : ''}</div>
              <div class="harpa-yt-actions">
                <a class="harpa-btn is-primary" href="${esc(v.url)}" target="_blank" rel="noopener noreferrer">Assistir</a>
              </div>
            </div>
          </div>`).join('')}
        <div class="harpa-yt-actions">
          <a class="harpa-btn" href="${esc(buscaUrl)}" target="_blank" rel="noopener noreferrer">Ver mais no YouTube</a>
        </div>
      </section>`;
  }

  async function renderCifras(tabBody, hymn, mySeq, force = false) {
    tabBody.innerHTML = '<section class="harpa-card"><p class="harpa-muted">Procurando as cifras no tablet…</p></section>';
    const diag = await findHarpaCifrada(force).catch(() => ({ path: '', searched: [], candidates: [] }));
    if (destroyed || mySeq !== seq) return;
    const path = diag.path || '';
    if (!path) {
      tabBody.innerHTML = `
        <section class="harpa-card">
          <div class="harpa-card-title">Arquivo de cifras não encontrado</div>
          <p class="harpa-muted">Procurei o arquivo de cifras da Harpa (nome com
          <strong>harpa</strong> e <strong>cifra</strong>, como ${esc(HARPA_CIFRADA_FILE)})
          nos módulos registrados, nas pastas das fontes e nas pastas conhecidas do
          MySword e do aplicativo, e não achei. Onde procurei:</p>
          <p class="harpa-muted">${(diag.searched || []).map((f) => esc(f)).join('<br>') || '—'}</p>
          ${(diag.candidates || []).length ? `<p class="harpa-muted">Arquivos de Harpa que vi (nenhum é o de cifras):<br>${diag.candidates.map((c) => esc(c)).join('<br>')}</p>` : ''}
          <p class="harpa-muted">Se o arquivo está em outra pasta, mova-o para
          <strong>${esc(HARPA_CIFRADA_FOLDER)}</strong> ou registre a pasta dele em
          Configurações → Fontes, e toque em procurar de novo.</p>
          <button type="button" class="harpa-btn" data-harpa-cifra-retry="1">Procurar de novo</button>
        </section>`;
      tabBody.querySelector('[data-harpa-cifra-retry]')?.addEventListener('click', () => {
        renderCifras(tabBody, hymn, mySeq, true);
      });
      return;
    }
    const cifra = await loadHarpaCifra(hymn.n, hymn.titulo).catch(() => null);
    if (destroyed || mySeq !== seq) return;
    if (!cifra || !cifra.html) {
      const diagCifra = (cifra && cifra.diag) || {};
      const vizinhos = (diagCifra.neighbors || [])
        .map((v) => esc(v.title)).join('<br>');
      tabBody.innerHTML = `
        <section class="harpa-card">
          <div class="harpa-card-title">Sem cifra deste hino no arquivo</div>
          <p class="harpa-muted">O arquivo de cifras foi encontrado no tablet (${esc(path.split('/').pop() || path)}),
          mas não achei a cifra do hino ${hymn.n} nele. O que procurei:</p>
          <p class="harpa-muted">${(diagCifra.searched || []).map((f) => esc(f)).join('<br>') || '—'}</p>
          ${diagCifra.journal ? `<p class="harpa-muted">No arquivo, este hino está como “${esc(diagCifra.journal.title)}”.</p>` : ''}
          ${vizinhos ? `<p class="harpa-muted">Hinos vizinhos que o arquivo traz:<br>${vizinhos}</p>` : ''}
          ${cifra && cifra.error ? `<p class="harpa-muted">Motivo: ${esc(cifra.error)}</p>` : ''}
          <p class="harpa-muted">Se a cifra deste hino existe em outro arquivo de cifras,
          coloque esse arquivo na pasta ${esc(HARPA_CIFRADA_FOLDER)} e abra a aba Cifras de novo.</p>
        </section>`;
      return;
    }
    tabBody.innerHTML = `
      <section class="harpa-card harpa-cifra">${cifra.html}</section>`;
    // Imagem do hino cifrado guardada dentro do .bok: resolve pelo
    // mesmo caminho das imagens de dicionário/comentário.
    // Fabio, 19/12/2026 (hino 3): havendo imagem, mostrar somente a
    // imagem, cheia na largura da tela, sem o texto da letra acima;
    // texto só quando não há imagem (cifra em texto de verdade).
    const imgs = Array.from(tabBody.querySelectorAll('img[data-dct-img-src]'));
    const resolvidas = [];
    const falhas = [];
    for (const img of imgs) {
      const rawSrc = img.getAttribute('data-dct-img-src') || '';
      try {
        const res = await resolveDictionaryImageUrl(cifra.modulePath, rawSrc, {});
        const url = typeof res === 'string' ? res : (res && res.url) || '';
        if (url) resolvidas.push(url);
        else {
          const motivo = (res && res.error) ? ` Motivo: ${res.error}.` : '';
          falhas.push(`Imagem da cifra não carregada (${rawSrc}): procurei na tabela data do arquivo pelo nome e pelas variantes do número.${motivo}`);
        }
      } catch (err) {
        falhas.push(`Imagem da cifra não carregada (${rawSrc}). Motivo: ${err && err.message ? err.message : 'erro ao ler a tabela data'}.`);
      }
      if (destroyed || mySeq !== seq) return;
    }
    if (resolvidas.length) {
      tabBody.innerHTML = `
        <div class="harpa-img-tools">
          <button type="button" class="harpa-btn" data-harpa-zoom="-1" aria-label="Diminuir zoom">−</button>
          <button type="button" class="harpa-btn" data-harpa-zoom="1" aria-label="Aumentar zoom">+</button>
          <button type="button" class="harpa-btn" data-harpa-zoom="0">Ajustar à largura</button>
          <span class="harpa-muted">Role a página normalmente · pinça para ampliar</span>
        </div>
        <div class="harpa-cifra-full">
          <div class="harpa-img-viewport" id="harpa-img-vp">
            <div class="harpa-img-inner" id="harpa-img-inner">
              ${resolvidas.map((url, i) => `<img src="${esc(url)}" decoding="async" alt="Cifra do hino ${hymn.n}${resolvidas.length > 1 ? `, parte ${i + 1} de ${resolvidas.length}` : ''}">`).join('')}
            </div>
          </div>
        </div>
        ${falhas.length ? `<p class="harpa-muted">${falhas.map((f) => esc(f)).join('<br>')}</p>` : ''}`;
      setupImageZoom(tabBody);
    } else if (falhas.length) {
      tabBody.innerHTML = `
        <section class="harpa-card">
          <div class="harpa-card-title">Imagem da cifra não carregada</div>
          <p class="harpa-muted">${falhas.map((f) => esc(f)).join('<br>')}</p>
        </section>`;
    }
  }

  function setupImageZoom(tabBody) {
    const vp = tabBody.querySelector('#harpa-img-vp');
    const inner = tabBody.querySelector('#harpa-img-inner');
    if (!vp || !inner) return;
    // Fabio, 19/12/2026: gesto vertical rola a página normalmente.
    // O zoom muda a largura da imagem (a altura acompanha no fluxo da
    // página), então rolar continua mostrando a imagem inteira;
    // um dedo só move para o lado quando ampliada, pinça amplia.
    let scale = 1;
    let tx = 0;
    const clamp = () => {
      scale = Math.max(1, Math.min(5, scale));
      const w = vp.clientWidth;
      tx = Math.min(0, Math.max(w - w * scale, tx));
      if (scale === 1) tx = 0;
    };
    // Zoom fluido (lote A16): pointermove só agenda um quadro; a
    // largura (que refaz o layout) muda no máximo uma vez por
    // quadro, e o deslocamento lateral vai por transform.
    let applyRaf = 0;
    const applyNow = () => {
      applyRaf = 0;
      clamp();
      inner.style.width = `${scale * 100}%`;
      inner.style.transform = `translateX(${tx}px)`;
    };
    const apply = () => {
      if (!applyRaf) applyRaf = window.requestAnimationFrame(applyNow);
    };
    tabBody.querySelectorAll('[data-harpa-zoom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dir = Number(btn.dataset.harpaZoom);
        if (dir === 0) { scale = 1; tx = 0; }
        else scale *= dir > 0 ? 1.35 : 1 / 1.35;
        apply();
      });
    });
    const pointers = new Map();
    let lastDist = 0;
    vp.addEventListener('pointerdown', (ev) => {
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pointers.size === 1 && scale > 1) {
        try { vp.setPointerCapture(ev.pointerId); } catch (err) { /* segue */ }
      }
      if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        lastDist = Math.hypot(a.x - b.x, a.y - b.y);
        pointers.forEach((_, id) => { try { vp.setPointerCapture(id); } catch (err) { /* segue */ } });
      }
    });
    vp.addEventListener('pointermove', (ev) => {
      const prev = pointers.get(ev.pointerId);
      if (!prev) return;
      const dx = ev.clientX - prev.x;
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pointers.size === 1 && scale > 1) {
        tx += dx;
        apply();
      } else if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (lastDist > 0) {
          scale *= dist / lastDist;
          apply();
        }
        lastDist = dist;
      }
    });
    const release = (ev) => {
      pointers.delete(ev.pointerId);
      if (pointers.size < 2) lastDist = 0;
    };
    vp.addEventListener('pointerup', release);
    vp.addEventListener('pointercancel', release);
    apply();
  }

  activeClose = () => {
    destroyed = true;
    closeMenu(false);
    document.removeEventListener('keydown', onHarpaKeydown, true);
    persistState();
    clearWorkspaceTopbarOwner('harpa');
    for (const id of ['btn-ws-top-primary', 'btn-ws-top-secondary']) {
      const caixaEl = document.getElementById(id);
      caixaEl?.removeAttribute('aria-haspopup');
      caixaEl?.removeAttribute('aria-expanded');
    }
    overlay.remove();
  };

  syncTopbar();
  renderHymn();

  return { close: closeHarpaModal };
}

// FIM harpa-crista-view.js

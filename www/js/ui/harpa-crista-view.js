/**
 * Harpa Cristã — aplicação do menu principal (pedido do Fabio,
 * 19/12/2026): hinos 1–640 com Letra | Cifras | Partitura.
 * A função de criar/tocar música foi retirada a pedido do Fabio
 * (19/12/2026); dados salvos e módulo ficam intactos. Letra e partitura vêm do módulo `HarpaCrista.ebapp`
 * (arquivos enviados pelo Fabio, para uso dele no aparelho; o
 * conteúdo não vai para o GitHub). Cifras são lidas no tablet do
 * `HARPACRISTA-cifrada.bok.mybible` na pasta books do MySword.
 * Sem popup: lista e hino moram na mesma área acoplada; estado
 * (busca, hino, aba, rolagem) é preservado ao sair e voltar.
 * Letra | Cifras | Partitura moram na segunda caixa da barra
 * superior (pedido do Fabio, 19/12/2026): a caixa mostra a opção
 * atual e abre as opções num menu logo abaixo dela, da largura
 * dela e sem véu de tela cheia; escolher troca o conteúdo na
 * mesma tela, sem página separada. A lista continua no voltar
 * "Todos os hinos" do corpo e tocando na primeira caixa.
 */

import { renderUiIcon } from './ui-icons.js';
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
  loadHarpaPartitura,
  searchHarpaHinos,
  findHarpaCifrada,
  loadHarpaCifra,
  loadHarpaCifraNumeros,
  clearHarpaServiceCaches
} from '../formats/harpa-service.js';
import { userErrorMessage } from '../core/user-facing-error.js';
import { resolveDictionaryImageUrl } from '../formats/media-cache.js';

const BATCH = 60;
const ABAS = [['letra', 'Letra'], ['cifras', 'Cifras'], ['partitura', 'Partitura']];

function abaLabel(id) {
  const found = ABAS.find(([abaId]) => abaId === id);
  return found ? found[1] : 'Letra';
}
let activeClose = null;

// Estado vivo da área: sair para outra área e voltar não apaga
// busca, hino aberto nem aba (mesma regra das demais aplicações).
const viewState = {
  query: '',
  numero: 0,
  aba: 'letra',
  scrollTop: 0
};

let stateLoaded = false;

function loadSavedState() {
  if (stateLoaded) return;
  stateLoaded = true;
  const saved = getWorkspaceState('harpa') || {};
  if (typeof saved.query === 'string') viewState.query = saved.query;
  if (Number(saved.numero) > 0) viewState.numero = Number(saved.numero);
  if (['letra', 'cifras', 'partitura'].includes(saved.aba)) viewState.aba = saved.aba;
  if (Number(saved.scrollTop) > 0) viewState.scrollTop = Number(saved.scrollTop);
}

function persistState() {
  patchWorkspaceState('harpa', {
    query: viewState.query,
    numero: viewState.numero,
    aba: viewState.aba,
    scrollTop: Math.round(viewState.scrollTop) || 0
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
    .harpa-search{display:flex;gap:8px;align-items:center;margin-bottom:10px}
    .harpa-search input{flex:1;min-height:44px;border:1px solid var(--border);border-radius:999px;background:var(--bg-surface);color:var(--text-main);padding:0 16px;font-size:16px;box-sizing:border-box}
    .harpa-count{color:var(--text-muted);font-size:13px;margin:4px 2px 10px}
    .harpa-row{display:flex;gap:12px;align-items:center;width:100%;text-align:left;background:var(--bg-surface);border:1px solid var(--border);border-radius:12px;padding:10px 14px;margin-bottom:8px;color:var(--text-main);cursor:pointer;box-sizing:border-box}
    .harpa-row:active{background:var(--accent-soft)}
    .harpa-num{font-weight:700;color:var(--accent);min-width:42px;font-size:17px}
    .harpa-row-main{flex:1;min-width:0}
    .harpa-row-title{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .harpa-row-first{color:var(--text-muted);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .harpa-badges{display:flex;flex-direction:row;flex-wrap:wrap;gap:4px;justify-content:flex-end;flex-shrink:0;max-width:46%}
    .harpa-about{margin:0 2px 10px}
    .harpa-about>summary{min-height:44px;display:flex;align-items:center;color:var(--text-muted);font-size:13px;cursor:pointer;list-style:none}
    .harpa-badge{font-size:12px;color:var(--text-muted);border:1px solid var(--border);border-radius:999px;padding:2px 8px;white-space:nowrap}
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
    .harpa-cifra{font-size:16px;line-height:1.6;overflow-x:auto}
    .harpa-cifra img{max-width:100%;height:auto}
    .harpa-cifra-full{margin:0 -16px}
    .harpa-cifra-full .harpa-score-viewport{border-left:none;border-right:none;border-radius:0}
    .harpa-score-viewport{overflow:hidden;border:1px solid var(--border);border-radius:12px;background:#fff;touch-action:pan-y}
    .harpa-score-inner{transform-origin:0 0}
    .harpa-score-inner img{display:block;width:100%;height:auto}
    .harpa-score-tools{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}
    .harpa-btn.is-active{background:var(--accent);border-color:var(--accent);color:var(--accent-text)}
    .harpa-end{text-align:center;color:var(--text-muted);font-size:13px;padding:14px 0 4px}
    .harpa-back{display:inline-flex;align-items:center;gap:4px;background:none;border:none;color:var(--accent);font-size:15px;font-weight:600;cursor:pointer;padding:6px 0}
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
    viewState.numero = 0;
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
  let menuOpen = false;
  let destroyed = false;
  let seq = 0;
  let indice = null;
  let resultados = [];
  let cifraNumeros = null;
  let shown = 0;
  let observer = null;
  let searchDebounce = null;

  function voltarParaLista() {
    closeAbaMenu(false);
    viewState.numero = 0;
    persistState();
    renderList();
  }

  function syncTopbar() {
    const hymn = indice && viewState.numero
      ? indice.hinos.find((h) => h.n === viewState.numero)
      : null;
    setWorkspaceTopbarConfig('harpa', {
      primaryLabel: hymn ? `${hymn.n}. ${hymn.titulo}` : 'Harpa Cristã',
      primaryTitle: hymn ? 'Voltar para todos os hinos' : 'Harpa Cristã — hinos 1 a 640',
      onPrimaryClick: hymn ? voltarParaLista : null,
      showPrevNext: Boolean(hymn),
      prevDisabled: !hymn || hymn.n <= 1,
      nextDisabled: !hymn || hymn.n >= 640,
      onPrevClick: hymn ? () => openHymn(hymn.n - 1) : null,
      onNextClick: hymn ? () => openHymn(hymn.n + 1) : null,
      secondaryLabel: hymn ? abaLabel(viewState.aba) : '',
      secondaryTitle: 'Letra, cifras ou partitura',
      secondaryActive: Boolean(hymn && menuOpen),
      onSecondaryClick: hymn ? toggleAbaMenu : null
    });
    const caixaEl = document.getElementById('btn-ws-top-secondary');
    if (caixaEl) {
      if (hymn) {
        caixaEl.setAttribute('aria-haspopup', 'menu');
        caixaEl.setAttribute('aria-expanded', String(menuOpen));
      } else {
        caixaEl.removeAttribute('aria-haspopup');
        caixaEl.removeAttribute('aria-expanded');
      }
    }
  }

  /* Menu da segunda caixa: Letra | Cifras | Partitura, aberto logo
   * abaixo dela (pedido do Fabio, 19/12/2026: "não quero as opções
   * numa página separada, mas abra abaixo da caixa da barra
   * superior"). A versão anterior já ancorava as coordenadas, mas
   * lia como folha/página separada: véu escuro de tela cheia,
   * largura fixa de 280px diferente da caixa e cabeçalho "Mostrar".
   * Agora é um menu suspenso da própria caixa: mesma largura e
   * bordas alinhadas às dela, sem véu (o fundo transparente só
   * recolhe o toque de fora), sem cabeçalho. Um só por vez
   * (coordenador de menus), fecha ao tocar fora ou com Escape;
   * escolher troca na mesma tela. */
  function closeAbaMenu(sync = true) {
    if (!menuOpen && !menuHostEl.innerHTML) return;
    menuOpen = false;
    menuHostEl.innerHTML = '';
    if (sync && !destroyed) syncTopbar();
  }

  registerMenuCloser('harpa', () => closeAbaMenu(), () => menuHostEl,
    { pruneWhenDisconnected: true });

  function toggleAbaMenu() {
    if (menuOpen) {
      closeAbaMenu();
      return;
    }
    const caixaEl = document.getElementById('btn-ws-top-secondary');
    claimMenu('harpa', caixaEl);
    menuOpen = true;
    const rect = caixaEl?.getBoundingClientRect();
    // Logo abaixo da caixa: encosta no fim da barra superior (a
    // barra fica acima da área acoplada; começar acima dela
    // esconderia o topo do menu atrás da barra).
    const topPx = Math.max(
      getWorkspaceTopbarAnchorTop(),
      rect ? Math.round(rect.bottom) + 4 : 0
    );
    // Mesma largura da caixa, bordas alinhadas; só encolhe/desloca
    // o mínimo para não vazar da tela (caixa estreita na divisão).
    const panelW = Math.round(Math.min(
      Math.max(rect ? rect.width : 240, 200),
      Math.max(160, window.innerWidth - 16)
    ));
    const leftPx = rect
      ? Math.max(8, Math.min(window.innerWidth - panelW - 8, Math.round(rect.left)))
      : 8;
    menuHostEl.innerHTML = `
      <div class="harpa-menu-backdrop" data-harpa-menu-bg="1" data-bref-skip="1"></div>
      <div class="harpa-menu-panel" role="menu" aria-label="Letra, cifras ou partitura"
        style="top:${topPx}px;left:${leftPx}px;width:${panelW}px" data-bref-skip="1">
        ${ABAS.map(([id, label]) => `
          <button type="button" class="harpa-menu-item${viewState.aba === id ? ' is-active' : ''}"
            data-harpa-aba="${id}" role="menuitemradio" aria-checked="${viewState.aba === id}">${label}</button>`).join('')}
      </div>`;
    menuHostEl.querySelector('[data-harpa-menu-bg]')?.addEventListener('click', () => closeAbaMenu());
    menuHostEl.querySelectorAll('[data-harpa-aba]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.harpaAba;
        closeAbaMenu(false);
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
    if (menuOpen && ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      closeAbaMenu();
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

  /* ---------------- Lista ---------------- */

  async function renderList() {
    const mySeq = ++seq;
    closeAbaMenu(false);
    syncTopbar();
    wrapEl.innerHTML = '<section class="harpa-card"><div class="harpa-card-title">Carregando a Harpa Cristã…</div></section>';
    try {
      await ensureIndice();
      resultados = await searchHarpaHinos(viewState.query);
      cifraNumeros = await loadHarpaCifraNumeros().catch(() => null);
    } catch (err) {
      if (!destroyed && mySeq === seq) showError(err, renderList);
      return;
    }
    if (destroyed || mySeq !== seq) return;
    shown = 0;
    const cobertura = indice.cobertura || {};
    const semPartitura = Array.isArray(cobertura.semPartitura) ? cobertura.semPartitura : [];
    wrapEl.innerHTML = `
      <div class="harpa-search">
        <input type="search" id="harpa-q" placeholder="Número, título ou trecho da letra"
          value="${esc(viewState.query)}" aria-label="Buscar hino">
      </div>
      <div class="harpa-count" id="harpa-count"></div>
      <details class="harpa-about"><summary>Sobre os arquivos ▾</summary>
        <p class="harpa-muted">Letra completa dos hinos 1–640.${semPartitura.length ? ` O PDF de partituras enviado traz ${Number(cobertura.hinosComPartitura) || 0} hinos com partitura; os demais aparecem marcados “sem partitura no arquivo”.` : ''} As cifras vêm do arquivo ${esc(HARPA_CIFRADA_FILE)} no tablet${cifraNumeros ? `, com ${cifraNumeros.size} ${cifraNumeros.size === 1 ? 'hino' : 'hinos'}` : ' (arquivo ainda não encontrado)'}.</p>
      </details>
      <div id="harpa-list"></div>
      <div id="harpa-sentinel"></div>`;
    const input = wrapEl.querySelector('#harpa-q');
    input.addEventListener('input', () => {
      window.clearTimeout(searchDebounce);
      searchDebounce = window.setTimeout(async () => {
        if (destroyed || mySeq !== seq) return;
        viewState.query = input.value;
        viewState.scrollTop = 0;
        persistState();
        const encontrados = await searchHarpaHinos(viewState.query).catch(() => []);
        if (destroyed || mySeq !== seq) return;
        resultados = encontrados;
        shown = 0;
        const listEl = wrapEl.querySelector('#harpa-list');
        if (listEl) listEl.innerHTML = '';
        appendBatch();
        bodyEl.scrollTop = 0;
      }, 220);
    });
    appendBatch();
    // Rolagem salva além dos primeiros 60 hinos (lote A16): carrega
    // lotes até a lista cobrir a posição, senão o scrollTop era
    // cortado no fim do primeiro lote e a posição se perdia.
    const alvoScroll = viewState.scrollTop || 0;
    while (shown < resultados.length
      && bodyEl.scrollHeight < alvoScroll + bodyEl.clientHeight) {
      appendBatch();
    }
    bodyEl.scrollTop = alvoScroll;
    syncTopbar();
  }

  function appendBatch() {
    const listEl = wrapEl.querySelector('#harpa-list');
    const countEl = wrapEl.querySelector('#harpa-count');
    const sentinel = wrapEl.querySelector('#harpa-sentinel');
    if (!listEl || !sentinel) return;
    const next = resultados.slice(shown, shown + BATCH);
    shown += next.length;
    listEl.insertAdjacentHTML('beforeend', next.map((h) => `
      <button type="button" class="harpa-row" data-harpa-hymn="${h.n}">
        <span class="harpa-num">${h.n}</span>
        <span class="harpa-row-main">
          <span class="harpa-row-title">${esc(h.titulo)}</span><br>
          <span class="harpa-row-first">${esc(h.primeiraLinha || '')}</span>
        </span>
        <span class="harpa-badges">
          <span class="harpa-badge">Letra</span>
          ${cifraNumeros && cifraNumeros.has(h.n) ? '<span class="harpa-badge">Cifras</span>' : ''}
          ${h.temPartitura ? '<span class="harpa-badge">Partitura</span>' : '<span class="harpa-badge">sem partitura</span>'}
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
        if (entries.some((e) => e.isIntersecting)) appendBatch();
      }, { root: bodyEl, rootMargin: '600px' });
      observer.observe(sentinel);
    } else {
      sentinel.innerHTML = resultados.length
        ? '<div class="harpa-end">Fim da lista</div>'
        : '<div class="harpa-end">Nenhum hino encontrado para essa busca.</div>';
    }
  }

  /* ---------------- Hino ---------------- */

  function openHymn(numero) {
    closeAbaMenu(false);
    window.clearTimeout(searchDebounce);
    const n = Math.max(1, Math.min(640, Number(numero) || 1));
    // A rolagem da lista NÃO zera ao abrir o hino (lote A16): voltar
    // para "Todos os hinos" retorna à mesma posição, mesmo além dos
    // primeiros 60. Quem zera é uma busca nova.
    if (!viewState.numero) viewState.scrollTop = bodyEl.scrollTop;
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
    if (!hymn) { renderList(); return; }
    viewState.numero = hymn.n;
    syncTopbar();
    wrapEl.innerHTML = `
      <button type="button" class="harpa-back" data-harpa-back="1">${renderUiIcon('chevronLeft', { size: 16 })} Todos os hinos</button>
      <div class="harpa-hymn-title">${hymn.n}. ${esc(hymn.titulo)}</div>
      <div class="harpa-hymn-sub">Harpa Cristã${hymn.temPartitura ? '' : ' · sem partitura no arquivo enviado'}</div>
      <div id="harpa-tab-body"></div>`;
    wrapEl.querySelector('[data-harpa-back]')?.addEventListener('click', voltarParaLista);
    bodyEl.scrollTop = 0;
    const tabBody = wrapEl.querySelector('#harpa-tab-body');
    if (viewState.aba === 'cifras') await renderCifras(tabBody, hymn, mySeq);
    else if (viewState.aba === 'partitura') await renderPartitura(tabBody, hymn, mySeq);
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
            : `<div class="estrofe">${b.linhas.map((l) => `<div>${esc(l)}</div>`).join('')}</div>`).join('')}
        </section>
        <button type="button" class="harpa-btn" data-harpa-goto-score="1">Ver partitura</button>`;
      tabBody.querySelector('[data-harpa-goto-score]')?.addEventListener('click', () => {
        viewState.aba = 'partitura';
        persistState();
        renderHymn();
      });
    } catch (err) {
      if (!destroyed && mySeq === seq) showError(err, renderHymn);
    }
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
        <div class="harpa-score-tools">
          <button type="button" class="harpa-btn" data-harpa-zoom="-1" aria-label="Diminuir zoom">−</button>
          <button type="button" class="harpa-btn" data-harpa-zoom="1" aria-label="Aumentar zoom">+</button>
          <button type="button" class="harpa-btn" data-harpa-zoom="0">Ajustar à largura</button>
          <span class="harpa-muted">Role a página normalmente · pinça para ampliar</span>
        </div>
        <div class="harpa-cifra-full">
          <div class="harpa-score-viewport" id="harpa-score-vp">
            <div class="harpa-score-inner" id="harpa-score-inner">
              ${resolvidas.map((url, i) => `<img src="${esc(url)}" alt="Cifra do hino ${hymn.n}${resolvidas.length > 1 ? `, parte ${i + 1} de ${resolvidas.length}` : ''}">`).join('')}
            </div>
          </div>
        </div>
        ${falhas.length ? `<p class="harpa-muted">${falhas.map((f) => esc(f)).join('<br>')}</p>` : ''}`;
      setupScoreZoom(tabBody);
    } else if (falhas.length) {
      tabBody.innerHTML = `
        <section class="harpa-card">
          <div class="harpa-card-title">Imagem da cifra não carregada</div>
          <p class="harpa-muted">${falhas.map((f) => esc(f)).join('<br>')}</p>
        </section>`;
    }
  }

  async function renderPartitura(tabBody, hymn, mySeq) {
    if (!hymn.temPartitura) {
      tabBody.innerHTML = `
        <section class="harpa-card">
          <div class="harpa-card-title">Sem partitura deste hino no arquivo enviado</div>
          <p class="harpa-muted">O PDF com partituras que você enviou não traz todos os hinos
          (ele salta faixas inteiras), e este hino não está nele — por isso não há imagem de
          partitura no módulo. A letra está completa na opção Letra, e as cifras, se o arquivo
          estiver no tablet, na opção Cifras — na segunda caixa da barra superior.</p>
        </section>`;
      return;
    }
    tabBody.innerHTML = '<section class="harpa-card"><p class="harpa-muted">Carregando a partitura…</p></section>';
    let data = null;
    try {
      data = await loadHarpaPartitura(hymn.n);
    } catch (err) {
      if (!destroyed && mySeq === seq) showError(err, renderHymn);
      return;
    }
    if (destroyed || mySeq !== seq) return;
    const imagens = Array.isArray(data && data.imagens) ? data.imagens : [];
    if (!imagens.length) {
      tabBody.innerHTML = '<section class="harpa-card"><p class="harpa-muted">O módulo não traz imagem de partitura deste hino.</p></section>';
      return;
    }
    tabBody.innerHTML = `
      <div class="harpa-score-tools">
        <button type="button" class="harpa-btn" data-harpa-zoom="-1" aria-label="Diminuir zoom">−</button>
        <button type="button" class="harpa-btn" data-harpa-zoom="1" aria-label="Aumentar zoom">+</button>
        <button type="button" class="harpa-btn" data-harpa-zoom="0">Ajustar à largura</button>
        <span class="harpa-muted">Role a página normalmente · pinça para ampliar</span>
      </div>
      <div class="harpa-score-viewport" id="harpa-score-vp">
        <div class="harpa-score-inner" id="harpa-score-inner">
          ${imagens.map((img, i) => `<img src="${esc(img.dados)}" alt="Partitura do hino ${hymn.n}${imagens.length > 1 ? `, parte ${i + 1} de ${imagens.length}` : ''}">`).join('')}
        </div>
      </div>
      <p class="harpa-muted">Imagem separada do PDF enviado por você${data.paginasPdf ? ` (página(s) ${esc(String(data.paginasPdf))} do PDF)` : ''}, para uso no seu aparelho.</p>`;
    setupScoreZoom(tabBody);
  }

  function setupScoreZoom(tabBody) {
    const vp = tabBody.querySelector('#harpa-score-vp');
    const inner = tabBody.querySelector('#harpa-score-inner');
    if (!vp || !inner) return;
    // Fabio, 19/12/2026: gesto vertical rola a página normalmente.
    // O zoom muda a largura da imagem (a altura acompanha no fluxo da
    // página), então rolar continua mostrando a partitura inteira;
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

  bodyEl.addEventListener('scroll', () => {
    if (!viewState.numero) {
      viewState.scrollTop = bodyEl.scrollTop;
    }
  }, { passive: true });

  activeClose = () => {
    destroyed = true;
    window.clearTimeout(searchDebounce);
    closeAbaMenu(false);
    document.removeEventListener('keydown', onHarpaKeydown, true);
    if (observer) observer.disconnect();
    persistState();
    clearWorkspaceTopbarOwner('harpa');
    const caixaEl = document.getElementById('btn-ws-top-secondary');
    caixaEl?.removeAttribute('aria-haspopup');
    caixaEl?.removeAttribute('aria-expanded');
    overlay.remove();
  };

  if (viewState.numero > 0 && restoreMemory) renderHymn();
  else renderList();

  return { close: closeHarpaModal };
}

// FIM harpa-crista-view.js

/**
 * Harpa Cristã — aplicação do menu principal (pedido do Fabio,
 * 19/12/2026): hinos 1–640 com Letra | Cifras | Partitura e tocar a
 * partitura. Letra e partitura vêm do módulo `HarpaCrista.ebapp`
 * (arquivos enviados pelo Fabio, para uso dele no aparelho; o
 * conteúdo não vai para o GitHub). Cifras são lidas no tablet do
 * `HARPACRISTA-cifrada.bok.mybible` na pasta books do MySword.
 * Sem popup: lista e hino moram na mesma área acoplada; estado
 * (busca, hino, aba, rolagem) é preservado ao sair e voltar.
 */

import { renderUiIcon } from './ui-icons.js';
import {
  getWorkspaceState,
  patchWorkspaceState
} from '../core/workspace-state.js';
import {
  setWorkspaceTopbarConfig,
  clearWorkspaceTopbarOwner
} from '../core/workspace-topbar-bridge.js';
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
  getCachedHarpaNotas,
  clearCachedHarpaNotas,
  readHarpaScoreWithAi,
  playHarpaNotas
} from '../formats/harpa-service.js';
import { resolveDictionaryImageUrl } from '../formats/media-cache.js';

const BATCH = 60;
let activeClose = null;

// Estado vivo da área: sair para outra área e voltar não apaga
// busca, hino aberto nem aba (mesma regra das demais aplicações).
const viewState = {
  query: '',
  numero: 0,
  aba: 'letra',
  scrollTop: 0,
  andamento: 0,
  transposicao: 0,
  metronomo: false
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
    .harpa-badge{font-size:11px;color:var(--text-muted);border:1px solid var(--border);border-radius:999px;padding:2px 8px;white-space:nowrap}
    .harpa-card{background:var(--bg-surface);border:1px solid var(--border);border-radius:14px;padding:16px;margin-bottom:12px}
    .harpa-card-title{font-weight:700;margin-bottom:8px}
    .harpa-muted{color:var(--text-muted);font-size:14px;line-height:1.55}
    .harpa-btn{display:inline-flex;align-items:center;gap:6px;min-height:40px;border:1px solid var(--border);border-radius:999px;background:var(--bg-elevated);color:var(--text-main);padding:0 16px;font-size:14px;font-weight:600;cursor:pointer}
    .harpa-btn.is-primary{background:var(--accent);border-color:var(--accent);color:var(--accent-text)}
    .harpa-btn:disabled{opacity:.55;cursor:default}
    .harpa-pills{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}
    .harpa-pill{min-height:40px;border:1px solid var(--border);border-radius:999px;background:var(--bg-surface);color:var(--text-main);padding:0 18px;font-size:14px;font-weight:600;cursor:pointer}
    .harpa-pill.is-active{background:var(--accent);border-color:var(--accent);color:var(--accent-text)}
    .harpa-hymn-title{font-size:24px;font-weight:700;margin:2px 0 2px}
    .harpa-hymn-sub{color:var(--text-muted);font-size:14px}
    .harpa-letra{font-size:18px;line-height:1.65}
    .harpa-letra .estrofe{margin:0 0 16px}
    .harpa-letra .coro{margin:0 0 16px;padding-left:14px;border-left:3px solid var(--accent)}
    .harpa-letra .coro-label{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--accent);margin-bottom:4px}
    .harpa-cifra{font-size:16px;line-height:1.6;overflow-x:auto}
    .harpa-cifra img{max-width:100%;height:auto}
    .harpa-score-viewport{overflow:hidden;border:1px solid var(--border);border-radius:12px;background:#fff;touch-action:none;cursor:grab}
    .harpa-score-inner{transform-origin:0 0}
    .harpa-score-inner img{display:block;width:100%;height:auto}
    .harpa-score-tools{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}
    .harpa-player{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
    .harpa-player label{font-size:13px;color:var(--text-muted);display:inline-flex;gap:6px;align-items:center}
    .harpa-player input[type=range]{width:130px}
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
  overlay.innerHTML = '<div class="harpa-body" id="harpa-body"><div class="harpa-wrap" id="harpa-wrap"></div></div>';
  document.body.appendChild(overlay);

  const bodyEl = overlay.querySelector('#harpa-body');
  const wrapEl = overlay.querySelector('#harpa-wrap');
  let destroyed = false;
  let seq = 0;
  let player = null;
  let indice = null;
  let resultados = [];
  let shown = 0;
  let observer = null;

  const stopPlayer = () => {
    if (player) {
      player.stop();
      player = null;
    }
  };

  function syncTopbar() {
    const hymn = indice && viewState.numero
      ? indice.hinos.find((h) => h.n === viewState.numero)
      : null;
    setWorkspaceTopbarConfig('harpa', {
      primaryLabel: hymn ? `${hymn.n}. ${hymn.titulo}` : 'Harpa Cristã',
      primaryTitle: 'Harpa Cristã — hinos 1 a 640',
      showPrevNext: Boolean(hymn),
      prevDisabled: !hymn || hymn.n <= 1,
      nextDisabled: !hymn || hymn.n >= 640,
      onPrevClick: hymn ? () => openHymn(hymn.n - 1) : null,
      onNextClick: hymn ? () => openHymn(hymn.n + 1) : null,
      secondaryLabel: hymn ? 'Todos os hinos' : '',
      onSecondaryClick: hymn ? () => { viewState.numero = 0; persistState(); renderList(); } : null
    });
  }

  function showError(err, retry) {
    wrapEl.innerHTML = `
      <section class="harpa-card">
        <div class="harpa-card-title">Módulo não instalado</div>
        <p class="harpa-muted">${esc(err && err.message ? err.message : 'Não foi possível carregar a Harpa Cristã.')}</p>
        <button type="button" class="harpa-btn" data-harpa-retry="1">Tentar de novo</button>
      </section>`;
    wrapEl.querySelector('[data-harpa-retry]')?.addEventListener('click', () => {
      clearEbAppCache(HARPA_EBAPP_ID);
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
    stopPlayer();
    syncTopbar();
    wrapEl.innerHTML = '<section class="harpa-card"><div class="harpa-card-title">Carregando a Harpa Cristã…</div></section>';
    try {
      await ensureIndice();
      resultados = await searchHarpaHinos(viewState.query);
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
      ${semPartitura.length ? `<p class="harpa-muted">Letra completa dos hinos 1–640. O PDF de partituras enviado traz ${Number(cobertura.hinosComPartitura) || 0} hinos com partitura (os demais aparecem marcados “sem partitura no arquivo”); a lista exata está no manifesto do módulo.</p>` : ''}
      <div id="harpa-list"></div>
      <div id="harpa-sentinel"></div>`;
    const input = wrapEl.querySelector('#harpa-q');
    let debounce = null;
    input.addEventListener('input', () => {
      window.clearTimeout(debounce);
      debounce = window.setTimeout(async () => {
        viewState.query = input.value;
        viewState.scrollTop = 0;
        persistState();
        resultados = await searchHarpaHinos(viewState.query).catch(() => []);
        shown = 0;
        const listEl = wrapEl.querySelector('#harpa-list');
        if (listEl) listEl.innerHTML = '';
        appendBatch();
      }, 220);
    });
    appendBatch();
    bodyEl.scrollTop = viewState.scrollTop || 0;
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
        ${h.temPartitura ? '' : '<span class="harpa-badge">sem partitura no arquivo</span>'}
      </button>`).join(''));
    listEl.querySelectorAll('[data-harpa-hymn]').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => openHymn(Number(btn.dataset.harpaHymn)));
    });
    if (countEl) {
      countEl.textContent = resultados.length === 640
        ? '640 hinos'
        : `${resultados.length} hino(s) encontrado(s)`;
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
    const n = Math.max(1, Math.min(640, Number(numero) || 1));
    viewState.numero = n;
    viewState.scrollTop = 0;
    persistState();
    renderHymn();
  }

  async function renderHymn() {
    const mySeq = ++seq;
    stopPlayer();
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
      <div class="harpa-pills" role="tablist" aria-label="Letra, cifras ou partitura">
        ${[['letra', 'Letra'], ['cifras', 'Cifras'], ['partitura', 'Partitura']].map(([id, label]) => `
          <button type="button" class="harpa-pill${viewState.aba === id ? ' is-active' : ''}"
            data-harpa-tab="${id}" role="tab" aria-selected="${viewState.aba === id}">${label}</button>`).join('')}
      </div>
      <div id="harpa-tab-body"></div>`;
    wrapEl.querySelector('[data-harpa-back]')?.addEventListener('click', () => {
      viewState.numero = 0;
      persistState();
      renderList();
    });
    wrapEl.querySelectorAll('[data-harpa-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        viewState.aba = btn.dataset.harpaTab;
        persistState();
        renderHymn();
      });
    });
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
        <button type="button" class="harpa-btn" data-harpa-goto-score="1">Ver partitura e tocar</button>`;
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
    const cifra = await loadHarpaCifra(hymn.n).catch(() => null);
    if (destroyed || mySeq !== seq) return;
    if (!cifra || !cifra.html) {
      tabBody.innerHTML = `
        <section class="harpa-card">
          <div class="harpa-card-title">Sem cifra deste hino no arquivo</div>
          <p class="harpa-muted">O arquivo de cifras foi encontrado no tablet (${esc(path.split('/').pop() || path)}),
          mas não traz o hino ${hymn.n} (ou ele está em formato que o aplicativo não conseguiu ler).</p>
        </section>`;
      return;
    }
    tabBody.innerHTML = `<section class="harpa-card harpa-cifra">${cifra.html}</section>`;
    // Imagem do hino cifrado guardada dentro do .bok: resolve pelo
    // mesmo caminho das imagens de dicionário/comentário.
    const imgs = Array.from(tabBody.querySelectorAll('img[data-dct-img-src]'));
    for (const img of imgs) {
      const rawSrc = img.getAttribute('data-dct-img-src') || '';
      try {
        const res = await resolveDictionaryImageUrl(cifra.modulePath, rawSrc, {});
        const url = typeof res === 'string' ? res : (res && res.url) || '';
        if (url) img.src = url;
        else img.replaceWith(document.createTextNode(`Imagem da cifra não carregada (${rawSrc}).`));
      } catch (err) {
        img.replaceWith(document.createTextNode(`Imagem da cifra não carregada (${rawSrc}).`));
      }
      if (destroyed || mySeq !== seq) return;
    }
  }

  async function renderPartitura(tabBody, hymn, mySeq) {
    if (!hymn.temPartitura) {
      tabBody.innerHTML = `
        <section class="harpa-card">
          <div class="harpa-card-title">Sem partitura deste hino no arquivo enviado</div>
          <p class="harpa-muted">O PDF com partituras que você enviou não traz todos os hinos
          (ele salta faixas inteiras), e este hino não está nele — por isso não há imagem de
          partitura no módulo. A letra está completa na aba Letra, e as cifras, se o arquivo
          estiver no tablet, na aba Cifras.</p>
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
    const cached = getCachedHarpaNotas(hymn.n);
    tabBody.innerHTML = `
      <section class="harpa-card">
        <div class="harpa-card-title">Tocar a partitura</div>
        <div id="harpa-player-zone"></div>
      </section>
      <div class="harpa-score-tools">
        <button type="button" class="harpa-btn" data-harpa-zoom="-1" aria-label="Diminuir zoom">−</button>
        <button type="button" class="harpa-btn" data-harpa-zoom="1" aria-label="Aumentar zoom">+</button>
        <button type="button" class="harpa-btn" data-harpa-zoom="0">Ajustar à largura</button>
        <span class="harpa-muted">Arraste para mover · pinça para ampliar</span>
      </div>
      <div class="harpa-score-viewport" id="harpa-score-vp">
        <div class="harpa-score-inner" id="harpa-score-inner">
          ${imagens.map((img, i) => `<img src="${esc(img.dados)}" alt="Partitura do hino ${hymn.n}${imagens.length > 1 ? `, parte ${i + 1} de ${imagens.length}` : ''}">`).join('')}
        </div>
      </div>
      <p class="harpa-muted">Imagem separada do PDF enviado por você${data.paginasPdf ? ` (página(s) ${esc(String(data.paginasPdf))} do PDF)` : ''}, para uso no seu aparelho.</p>`;
    setupScoreZoom(tabBody);
    renderPlayer(tabBody.querySelector('#harpa-player-zone'), hymn, imagens, cached);
  }

  function setupScoreZoom(tabBody) {
    const vp = tabBody.querySelector('#harpa-score-vp');
    const inner = tabBody.querySelector('#harpa-score-inner');
    if (!vp || !inner) return;
    let scale = 1;
    let tx = 0;
    let ty = 0;
    const apply = () => {
      inner.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    };
    const clamp = () => {
      scale = Math.max(1, Math.min(5, scale));
      const w = vp.clientWidth;
      const h = inner.scrollHeight;
      tx = Math.min(0, Math.max(w - w * scale, tx));
      ty = Math.min(0, Math.max(vp.clientHeight - h * scale, ty));
      if (scale === 1) { tx = 0; ty = 0; }
    };
    tabBody.querySelectorAll('[data-harpa-zoom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dir = Number(btn.dataset.harpaZoom);
        if (dir === 0) { scale = 1; tx = 0; ty = 0; }
        else scale *= dir > 0 ? 1.35 : 1 / 1.35;
        clamp();
        apply();
      });
    });
    const pointers = new Map();
    let lastDist = 0;
    vp.addEventListener('pointerdown', (ev) => {
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      vp.setPointerCapture(ev.pointerId);
    });
    vp.addEventListener('pointermove', (ev) => {
      const prev = pointers.get(ev.pointerId);
      if (!prev) return;
      const dx = ev.clientX - prev.x;
      const dy = ev.clientY - prev.y;
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pointers.size === 1 && scale > 1) {
        tx += dx;
        ty += dy;
        clamp();
        apply();
      } else if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (lastDist > 0) {
          scale *= dist / lastDist;
          clamp();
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

  function renderPlayer(zone, hymn, imagens, cached) {
    if (!zone) return;
    if (!cached) {
      zone.innerHTML = `
        <p class="harpa-muted">O aplicativo lê a partitura abaixo com a IA já configurada
        (Gemini, com a sua chave — a imagem é enviada para a leitura) e guarda as notas
        no aparelho: depois, tocar é offline. A leitura é experimental e pode errar
        nota ou ritmo; confira ouvindo com a imagem na tela.</p>
        <button type="button" class="harpa-btn is-primary" data-harpa-read="1">Ler partitura com IA e tocar</button>
        <p class="harpa-muted" data-harpa-player-msg></p>`;
      zone.querySelector('[data-harpa-read]')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        const msg = zone.querySelector('[data-harpa-player-msg]');
        btn.disabled = true;
        const controller = new AbortController();
        let stageText = 'Lendo a partitura…';
        const startedAt = Date.now();
        const tick = () => {
          const sec = Math.round((Date.now() - startedAt) / 1000);
          btn.textContent = `${stageText} (${sec}s)`;
        };
        tick();
        const timer = window.setInterval(tick, 1000);
        if (msg) {
          msg.innerHTML = '<button type="button" class="harpa-btn" data-harpa-read-cancel="1">Cancelar leitura</button>';
          msg.querySelector('[data-harpa-read-cancel]')?.addEventListener('click', () => controller.abort());
        }
        try {
          const entry = await readHarpaScoreWithAi(hymn.n, hymn.titulo, imagens, {
            signal: controller.signal,
            onStage: (txt) => { stageText = txt; tick(); }
          });
          window.clearInterval(timer);
          renderPlayer(zone, hymn, imagens, entry);
          startPlaying(zone, hymn, entry);
        } catch (err) {
          window.clearInterval(timer);
          btn.disabled = false;
          btn.textContent = 'Ler partitura com IA e tocar';
          const detail = `Hino ${hymn.n} · ${stageText} · ${err && err.message ? err.message : err}${err && err.status ? ` · HTTP ${err.status}` : ''}${err && err.code ? ` · ${err.code}` : ''}`;
          if (msg) {
            msg.innerHTML = `${esc(err && err.message ? err.message : 'A leitura falhou. Tente de novo.')} <button type="button" class="harpa-btn" data-harpa-copy-err="1">Copiar erro</button>`;
            msg.querySelector('[data-harpa-copy-err]')?.addEventListener('click', async (e2) => {
              try { await navigator.clipboard.writeText(detail); e2.currentTarget.textContent = 'Erro copiado'; }
              catch (e3) { e2.currentTarget.textContent = detail; }
            });
          }
        }
      });
      return;
    }
    if (!viewState.andamento) viewState.andamento = cached.andamento || 72;
    zone.innerHTML = `
      <div class="harpa-player">
        <button type="button" class="harpa-btn is-primary" data-harpa-play="1">Tocar</button>
        <button type="button" class="harpa-btn" data-harpa-stop="1" disabled>Parar</button>
        <label>Andamento <input type="range" min="40" max="160" step="1" value="${viewState.andamento}" data-harpa-bpm>
          <span data-harpa-bpm-label>${viewState.andamento}</span></label>
        <label>Tom
          <button type="button" class="harpa-btn" data-harpa-transpose="-1" aria-label="Baixar meio tom">−</button>
          <span data-harpa-transpose-label>${viewState.transposicao > 0 ? '+' : ''}${viewState.transposicao}</span>
          <button type="button" class="harpa-btn" data-harpa-transpose="1" aria-label="Subir meio tom">+</button>
        </label>
        <label><input type="checkbox" data-harpa-metronome ${viewState.metronomo ? 'checked' : ''}> Metrônomo</label>
      </div>
      <p class="harpa-muted">${cached.notas.length} notas (melodia e baixo) de ${esc(cached.fonte || 'leitura guardada no aparelho')}${cached.compasso ? ` · compasso ${esc(cached.compasso)}` : ''}${cached.armadura ? ` · ${esc(cached.armadura)}` : ''}. Leitura experimental: se alguma nota sair errada, apague e leia de novo.
        <button type="button" class="harpa-btn" data-harpa-reread="1">Apagar leitura e reler</button></p>
      <p class="harpa-muted" data-harpa-player-msg></p>`;
    zone.querySelector('[data-harpa-play]')?.addEventListener('click', () => startPlaying(zone, hymn, cached));
    zone.querySelector('[data-harpa-stop]')?.addEventListener('click', () => {
      stopPlayer();
      syncPlayerButtons(zone, false);
    });
    const bpm = zone.querySelector('[data-harpa-bpm]');
    bpm?.addEventListener('input', () => {
      viewState.andamento = Number(bpm.value) || 72;
      const label = zone.querySelector('[data-harpa-bpm-label]');
      if (label) label.textContent = String(viewState.andamento);
    });
    zone.querySelectorAll('[data-harpa-transpose]').forEach((btn) => {
      btn.addEventListener('click', () => {
        viewState.transposicao = Math.max(-6, Math.min(6,
          viewState.transposicao + Number(btn.dataset.harpaTranspose)));
        const label = zone.querySelector('[data-harpa-transpose-label]');
        if (label) label.textContent = `${viewState.transposicao > 0 ? '+' : ''}${viewState.transposicao}`;
      });
    });
    zone.querySelector('[data-harpa-metronome]')?.addEventListener('change', (ev) => {
      viewState.metronomo = Boolean(ev.currentTarget.checked);
    });
    zone.querySelector('[data-harpa-reread]')?.addEventListener('click', () => {
      stopPlayer();
      clearCachedHarpaNotas(hymn.n);
      renderPlayer(zone, hymn, imagens, null);
    });
  }

  function syncPlayerButtons(zone, playing) {
    const playBtn = zone.querySelector('[data-harpa-play]');
    const stopBtn = zone.querySelector('[data-harpa-stop]');
    if (playBtn) playBtn.disabled = playing;
    if (stopBtn) stopBtn.disabled = !playing;
  }

  function startPlaying(zone, hymn, entry) {
    stopPlayer();
    const msg = zone.querySelector('[data-harpa-player-msg]');
    try {
      player = playHarpaNotas(entry, {
        andamento: viewState.andamento || entry.andamento,
        transposicao: viewState.transposicao,
        metronomo: viewState.metronomo,
        onEnd: () => {
          player = null;
          syncPlayerButtons(zone, false);
          if (msg) msg.textContent = 'Fim do hino.';
        }
      });
      syncPlayerButtons(zone, true);
      if (msg) msg.textContent = `Tocando o hino ${hymn.n}…`;
    } catch (err) {
      if (msg) msg.textContent = err && err.message ? err.message : 'Não foi possível tocar.';
    }
  }

  bodyEl.addEventListener('scroll', () => {
    if (!viewState.numero) {
      viewState.scrollTop = bodyEl.scrollTop;
    }
  }, { passive: true });

  activeClose = () => {
    destroyed = true;
    stopPlayer();
    if (observer) observer.disconnect();
    persistState();
    clearWorkspaceTopbarOwner('harpa');
    overlay.remove();
  };

  if (viewState.numero > 0 && restoreMemory) renderHymn();
  else renderList();

  return { close: closeHarpaModal };
}

// FIM harpa-crista-view.js

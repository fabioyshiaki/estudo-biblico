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
  loadHarpaCifraNumeros,
  readHarpaScoreBySystems,
  resolveHarpaScore
} from '../formats/harpa-service.js';
import {
  deleteStoredHarpaScore,
  midiToPtName
} from '../formats/harpa-score-schema.js';
import {
  createHarpaAudioPlayer,
  HARPA_TIMBRES,
  HARPA_VOICE_MIXES
} from '../formats/harpa-audio-engine.js';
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
  metronomo: false,
  timbre: 'organ',
  voiceMix: 'satb',
  repeatAll: false
};

const PLAYER_PREFS_KEY = 'gobible_harpa_player_prefs_v1';
let prefsLoaded = false;
function loadPlayerPrefs() {
  if (prefsLoaded) return;
  prefsLoaded = true;
  try {
    const prefs = JSON.parse(window.localStorage.getItem(PLAYER_PREFS_KEY) || '{}');
    if (['organ', 'piano', 'choir'].includes(prefs.timbre)) viewState.timbre = prefs.timbre;
    if (HARPA_VOICE_MIXES.some(([id]) => id === prefs.voiceMix)) viewState.voiceMix = prefs.voiceMix;
    viewState.metronomo = Boolean(prefs.metronomo);
  } catch (err) { /* preferências padrão */ }
}
function savePlayerPrefs() {
  try {
    window.localStorage.setItem(PLAYER_PREFS_KEY, JSON.stringify({
      timbre: viewState.timbre,
      voiceMix: viewState.voiceMix,
      metronomo: viewState.metronomo
    }));
  } catch (err) { /* sem guardar */ }
}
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
    .harpa-badges{display:flex;flex-direction:column;gap:4px;align-items:flex-end;flex-shrink:0}
    .harpa-about{margin:0 2px 10px}
    .harpa-about>summary{min-height:44px;display:flex;align-items:center;color:var(--text-muted);font-size:13px;cursor:pointer;list-style:none}
    .harpa-badge{font-size:12px;color:var(--text-muted);border:1px solid var(--border);border-radius:999px;padding:2px 8px;white-space:nowrap}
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
    .harpa-player{display:flex;flex-direction:column;gap:10px}
    .harpa-player-main{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
    .harpa-player-main .harpa-btn{min-height:44px}
    .harpa-player-time{font-variant-numeric:tabular-nums;color:var(--text-muted);font-size:var(--fs-3)}
    .harpa-player-bar{font-weight:600;font-size:var(--fs-4)}
    .harpa-progress{width:100%;min-height:32px;accent-color:var(--accent)}
    .harpa-player-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
    .harpa-player-row .harpa-row-label{font-size:var(--fs-2);color:var(--text-muted);min-width:52px}
    .harpa-player label{font-size:var(--fs-3);color:var(--text-muted);display:inline-flex;gap:6px;align-items:center}
    .harpa-player input[type=range]{width:150px;accent-color:var(--accent)}
    .harpa-seal{display:inline-block;border:1px solid var(--border);border-radius:var(--radius-pill);padding:1px 9px;font-size:var(--fs-1);font-weight:700}
    .harpa-seal.modelo{color:var(--ev-modelo);border-color:var(--ev-modelo)}
    .harpa-seal.fato{color:var(--ev-fato);border-color:var(--ev-fato)}
    .harpa-seal.inferencia{color:var(--ev-inferencia);border-color:var(--ev-inferencia)}
    .harpa-settings{border:1px solid var(--border);border-radius:var(--radius-card);padding:0 12px}
    .harpa-settings>summary{cursor:pointer;padding:11px 0;font-weight:700;font-size:var(--fs-4)}
    .harpa-settings-body{display:flex;flex-direction:column;gap:10px;padding:0 0 12px}
    .harpa-editor-bars{display:flex;gap:6px;flex-wrap:wrap}
    .harpa-editor-bars .harpa-pill{padding:0 12px}
    .harpa-pill.has-warning{border-color:var(--ev-inferencia);color:var(--ev-inferencia)}
    .harpa-pill.has-warning.is-active{background:var(--ev-inferencia);color:#fff}
    .harpa-editor-warning{color:var(--ev-inferencia);font-size:var(--fs-3);line-height:1.5;margin:0}
    .harpa-editor-notes{display:flex;flex-direction:column;gap:6px}
    .harpa-editor-note{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
    .harpa-editor-note-name{min-width:76px;font-weight:700;font-size:var(--fs-4)}
    .harpa-editor-note .harpa-btn{min-height:44px;min-width:44px;justify-content:center}
    .harpa-editor-note select{min-height:44px;border:1px solid var(--border);border-radius:var(--radius-pill);background:var(--bg-surface);color:var(--text-main);padding:0 10px;font-size:var(--fs-3)}
    .harpa-editor-sum{font-weight:700;font-size:var(--fs-3)}
    .harpa-editor-sum.is-ok{color:var(--ev-fato)}
    .harpa-editor-sum.is-warn{color:var(--ev-inferencia)}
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
  overlay.innerHTML = '<div class="harpa-body" id="harpa-body"><div class="harpa-wrap" id="harpa-wrap"></div></div>';
  document.body.appendChild(overlay);

  const bodyEl = overlay.querySelector('#harpa-body');
  const wrapEl = overlay.querySelector('#harpa-wrap');
  let destroyed = false;
  let seq = 0;
  let player = null;
  let indice = null;
  let resultados = [];
  let cifraNumeros = null;
  let shown = 0;
  let observer = null;

  const stopPlayer = () => {
    if (player) {
      if (typeof player.destroy === 'function') player.destroy();
      else player.stop();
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
        <span class="harpa-badges">
          <span class="harpa-badge">Letra</span>
          ${cifraNumeros && cifraNumeros.has(h.n) ? '<span class="harpa-badge">Cifras</span>' : ''}
          ${h.temPartitura ? '<span class="harpa-badge">Partitura</span>' : '<span class="harpa-badge">sem partitura no arquivo</span>'}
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

  // H5A: acompanhamento offline quando a cifra é texto.
  async function renderChordAccompaniment(zone, hymn, cifraHtml) {
    if (!zone) return;
    try {
      const { parseHarpaChordsFromHtml, chordsToHarpaScoreV2 } =
        await import('../formats/harpa-chord-engine.js');
      const parsed = parseHarpaChordsFromHtml(cifraHtml);
      if (!parsed.available) {
        zone.innerHTML = `<p class="harpa-muted">${parsed.reason === 'cifra_em_imagem'
          ? 'A cifra deste hino está como imagem no arquivo, então não dá para gerar o acompanhamento offline sem inventar acorde. A leitura da partitura continua na aba Partitura.'
          : 'Não achei acordes suficientes em texto nesta cifra para gerar o acompanhamento.'}</p>`;
        return;
      }
      let compasso = viewState.chordCompasso || '4/4';
      const draw = () => {
        zone.innerHTML = `
          <p class="harpa-muted">${parsed.chords.length} acordes lidos da cifra
          (${esc(parsed.chords.slice(0, 12).map((c) => c.token).join(' · '))}${parsed.chords.length > 12 ? '…' : ''}).
          O acompanhamento é harmônico (baixo e vozes do acorde), não a melodia da partitura.</p>
          <div class="harpa-player-row"><span class="harpa-row-label">Compasso</span>
            ${['4/4', '3/4', '6/8'].map((c) => `<button type="button" class="harpa-pill${compasso === c ? ' is-active' : ''}" data-chord-compasso="${c}">${c}</button>`).join('')}
          </div>
          <div class="harpa-player-row">
            <button type="button" class="harpa-btn is-primary" data-chord-play="1">Tocar acompanhamento das cifras (offline)</button>
          </div>
          <div data-chord-player></div>`;
        zone.querySelectorAll('[data-chord-compasso]').forEach((btn) => {
          btn.addEventListener('click', () => {
            compasso = btn.dataset.chordCompasso;
            viewState.chordCompasso = compasso;
            draw();
          });
        });
        zone.querySelector('[data-chord-play]')?.addEventListener('click', () => {
          const score = chordsToHarpaScoreV2(parsed.chords, {
            numero: hymn.n,
            compasso,
            andamento: viewState.andamento || 78
          });
          const playerZone = zone.querySelector('[data-chord-player]');
          if (score && playerZone) {
            renderPlayer(playerZone, hymn, [], score, null);
            startPlaying(playerZone, hymn, score);
          }
        });
      };
      draw();
    } catch (err) {
      zone.innerHTML = `<p class="harpa-muted">Não foi possível preparar o acompanhamento: ${esc(err && err.message ? err.message : err)}</p>`;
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
          ${cifra && cifra.error ? `<p class="harpa-muted">Motivo: ${esc(cifra.error)}</p>` : ''}
        </section>`;
      return;
    }
    tabBody.innerHTML = `
      <section class="harpa-card">
        <div class="harpa-card-title">Acompanhamento das cifras</div>
        <div id="harpa-chord-zone"><p class="harpa-muted">Conferindo se a cifra está em texto…</p></div>
      </section>
      <section class="harpa-card harpa-cifra">${cifra.html}</section>`;
    renderChordAccompaniment(tabBody.querySelector('#harpa-chord-zone'), hymn, cifra.html);
    // Imagem do hino cifrado guardada dentro do .bok: resolve pelo
    // mesmo caminho das imagens de dicionário/comentário.
    const imgs = Array.from(tabBody.querySelectorAll('img[data-dct-img-src]'));
    for (const img of imgs) {
      const rawSrc = img.getAttribute('data-dct-img-src') || '';
      try {
        const res = await resolveDictionaryImageUrl(cifra.modulePath, rawSrc, {});
        const url = typeof res === 'string' ? res : (res && res.url) || '';
        if (url) img.src = url;
        else {
          const motivo = (res && res.error) ? ` Motivo: ${res.error}.` : '';
          img.replaceWith(document.createTextNode(
            `Imagem da cifra não carregada (${rawSrc}): procurei na tabela data do arquivo pelo nome e pelas variantes do número.${motivo}`
          ));
        }
      } catch (err) {
        img.replaceWith(document.createTextNode(
          `Imagem da cifra não carregada (${rawSrc}). Motivo: ${err && err.message ? err.message : 'erro ao ler a tabela data'}.`
        ));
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
    const [score, letra] = await Promise.all([
      resolveHarpaScore(hymn.n).catch(() => null),
      loadHarpaLetra(hymn.n).catch(() => null)
    ]);
    if (destroyed || mySeq !== seq) return;
    const letraBlocos = letra && Array.isArray(letra.blocos) ? letra.blocos : null;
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
    renderPlayer(tabBody.querySelector('#harpa-player-zone'), hymn, imagens, score, letraBlocos);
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

  function fmtTime(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function originSeal(score) {
    if (score.origem === 'usuario') return '<span class="harpa-seal fato">Conferido por você</span>';
    if (score.origem === 'modulo_musica') return '<span class="harpa-seal fato">Música do módulo</span>';
    if (score.origem === 'cifra') return '<span class="harpa-seal inferencia">Acompanhamento das cifras</span>';
    return '<span class="harpa-seal modelo">Leitura por IA (experimental)</span>';
  }

  function renderPlayer(zone, hymn, imagens, score, letraBlocos = null) {
    if (!zone) return;
    loadPlayerPrefs();
    if (!score) {
      zone.innerHTML = `
        <p class="harpa-muted">O aplicativo recorta cada sistema da partitura abaixo
        neste aparelho e lê sistema a sistema com a IA já configurada
        (Gemini, com a sua chave — cada faixa é enviada para a leitura) e guarda as notas
        no aparelho: depois, tocar é offline. A leitura é experimental e pode errar
        nota ou ritmo; confira ouvindo com a imagem na tela.</p>
        <div class="harpa-player-row" role="group" aria-label="Modo de leitura">
          <span class="harpa-player-label">Leitura</span>
          <button type="button" class="harpa-pill${viewState.readMode !== 'completo' ? ' is-active' : ''}" data-harpa-read-mode="rapido">Rápida (melodia + baixo)</button>
          <button type="button" class="harpa-pill${viewState.readMode === 'completo' ? ' is-active' : ''}" data-harpa-read-mode="completo">Completa (4 vozes)</button>
        </div>
        <div class="harpa-player-row">
          <button type="button" class="harpa-btn is-primary" data-harpa-read="1">Ler partitura com IA e tocar</button>
          <button type="button" class="harpa-btn" data-harpa-chords="1">Tocar acompanhamento das cifras (offline)</button>
        </div>
        <div data-harpa-chord-zone></div>
        <p class="harpa-muted" data-harpa-player-msg></p>`;
      zone.querySelector('[data-harpa-chords]')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        btn.disabled = true;
        btn.textContent = 'Procurando a cifra deste hino…';
        const cifra = await loadHarpaCifra(hymn.n).catch(() => null);
        btn.disabled = false;
        btn.textContent = 'Tocar acompanhamento das cifras (offline)';
        const chordZone = zone.querySelector('[data-harpa-chord-zone]');
        if (!cifra || !cifra.html) {
          if (chordZone) {
            chordZone.innerHTML = `<p class="harpa-muted">Sem cifra deste hino no arquivo${cifra && cifra.error ? ` — motivo: ${esc(cifra.error)}` : ''}. Veja a aba Cifras.</p>`;
          }
          return;
        }
        renderChordAccompaniment(chordZone, hymn, cifra.html);
      });
      zone.querySelectorAll('[data-harpa-read-mode]').forEach((pill) => {
        pill.addEventListener('click', () => {
          viewState.readMode = pill.dataset.harpaReadMode;
          zone.querySelectorAll('[data-harpa-read-mode]').forEach((p) => {
            p.classList.toggle('is-active', p === pill);
          });
        });
      });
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
          let cifraAcordes = null;
          try {
            const cifra = await loadHarpaCifra(hymn.n).catch(() => null);
            if (cifra && cifra.html) {
              const { parseHarpaChordsFromHtml } =
                await import('../formats/harpa-chord-engine.js');
              const parsed = parseHarpaChordsFromHtml(cifra.html);
              if (parsed.available) cifraAcordes = parsed.chords.map((c) => c.token);
            }
          } catch (err) { /* sem cifra em texto: validação segue sem cruzar */ }
          const newScore = await readHarpaScoreBySystems(hymn.n, hymn.titulo, imagens, {
            modo: viewState.readMode === 'completo' ? 'completo' : 'rapido',
            letraBlocos,
            cifraAcordes,
            signal: controller.signal,
            onStage: (txt) => { stageText = txt; tick(); }
          });
          window.clearInterval(timer);
          renderPlayer(zone, hymn, imagens, newScore, letraBlocos);
          if (newScore) startPlaying(zone, hymn, newScore);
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

    if (!viewState.andamento) viewState.andamento = score.andamento || 72;
    const totalNotas = score.compassos.reduce(
      (acc, bar) => acc + ['s', 'a', 't', 'b'].reduce(
        (a2, v) => a2 + (bar[v] || []).filter((x) => x.midi > 0).length, 0), 0);
    const avisos = (score.validacao && score.validacao.avisos) || [];
    const estrofes = Array.isArray(letraBlocos)
      ? Math.max(1, letraBlocos.filter((b) => b && b.tipo !== 'coro').length)
      : 1;
    const temCoro = score.compassos.some((bar) => bar.secao === 'coro');
    zone.innerHTML = `
      <div class="harpa-player">
        <div class="harpa-player-main">
          <button type="button" class="harpa-btn is-primary" data-harpa-play="1">Tocar</button>
          <button type="button" class="harpa-btn" data-harpa-stop="1">Parar</button>
          ${temCoro ? '<button type="button" class="harpa-btn" data-harpa-coro="1">Ir ao coro</button>' : ''}
          <span class="harpa-player-time" data-harpa-time>0:00 / 0:00</span>
          <span class="harpa-player-bar" data-harpa-bar-label></span>
        </div>
        <input type="range" class="harpa-progress" min="0" max="1000" step="1" value="0"
          data-harpa-progress aria-label="Progresso do hino por compasso">
        <div class="harpa-player-row"><span class="harpa-row-label">Timbre</span>
          ${HARPA_TIMBRES.map(([id, label]) => `<button type="button" class="harpa-pill${viewState.timbre === id ? ' is-active' : ''}" data-harpa-timbre="${id}">${label}</button>`).join('')}
        </div>
        <div class="harpa-player-row"><span class="harpa-row-label">Vozes</span>
          ${HARPA_VOICE_MIXES.map(([id, label]) => `<button type="button" class="harpa-pill${viewState.voiceMix === id ? ' is-active' : ''}" data-harpa-mix="${id}">${label}</button>`).join('')}
        </div>
        <details class="harpa-settings">
          <summary>Ajustes (andamento, tom, estrofes, metrônomo)</summary>
          <div class="harpa-settings-body">
            <label>Andamento
              <button type="button" class="harpa-btn" data-harpa-bpm-step="-2" aria-label="Diminuir andamento">−</button>
              <input type="range" min="40" max="160" step="1" value="${viewState.andamento}" data-harpa-bpm>
              <button type="button" class="harpa-btn" data-harpa-bpm-step="2" aria-label="Aumentar andamento">+</button>
              <span data-harpa-bpm-label>${viewState.andamento}</span></label>
            <label>Tom
              <button type="button" class="harpa-btn" data-harpa-transpose="-1" aria-label="Baixar meio tom">−</button>
              <span data-harpa-transpose-label></span>
              <button type="button" class="harpa-btn" data-harpa-transpose="1" aria-label="Subir meio tom">+</button>
            </label>
            <div class="harpa-player-row"><span class="harpa-row-label">Repetir</span>
              <button type="button" class="harpa-pill${!viewState.repeatAll ? ' is-active' : ''}" data-harpa-repeat="1">1 vez</button>
              <button type="button" class="harpa-pill${viewState.repeatAll ? ' is-active' : ''}" data-harpa-repeat="all">Todas as estrofes (${estrofes}×)</button>
            </div>
            <label><input type="checkbox" data-harpa-metronome ${viewState.metronomo ? 'checked' : ''}> Metrônomo</label>
          </div>
        </details>
        <p class="harpa-muted">${originSeal(score)}
          ${score.compassos.length} compassos · ${totalNotas} notas${score.compasso ? ` · compasso ${esc(score.compasso)}` : ''}${score.armadura ? ` · ${esc(score.armadura)}` : ''}${avisos.length ? ` · ${avisos.length} aviso(s) da conferência automática` : ' · conferência automática sem avisos'}.
          ${score.origem === 'usuario' ? '' : 'Se alguma nota sair errada, confira e corrija abaixo ou apague a leitura e leia de novo.'}
          <button type="button" class="harpa-btn" data-harpa-reread="1">Apagar leitura e reler</button></p>
        <p class="harpa-muted" data-harpa-player-msg></p>
        <div data-harpa-editor></div>
      </div>`;

    const transposeLabel = () => {
      const el = zone.querySelector('[data-harpa-transpose-label]');
      if (!el) return;
      const base = score.tonalidade || '';
      const sinal = viewState.transposicao > 0 ? `+${viewState.transposicao}` : String(viewState.transposicao);
      el.textContent = base
        ? `${base} (${sinal})`
        : `${sinal} semitom(ns)`;
    };
    transposeLabel();

    const ensurePlayer = (scoreOverride = null) => {
      if (!scoreOverride && player && player.__harpaNumero === hymn.n) return player;
      stopPlayer();
      player = createHarpaAudioPlayer(scoreOverride || score, {
        bpm: viewState.andamento || score.andamento,
        transpose: viewState.transposicao,
        timbre: viewState.timbre,
        voiceMix: viewState.voiceMix,
        metronome: viewState.metronomo,
        repeatCount: viewState.repeatAll ? estrofes : 1,
        onProgress: (p) => syncPlayerUi(zone, hymn, p),
        onEnd: () => {
          const msg = zone.querySelector('[data-harpa-player-msg]');
          if (msg) msg.textContent = 'Fim do hino.';
          syncPlayButton(zone, false);
        }
      });
      player.__harpaNumero = hymn.n;
      return player;
    };
    zone.__harpaEnsurePlayer = ensurePlayer;
    zone.__harpaScore = score;

    zone.querySelector('[data-harpa-play]')?.addEventListener('click', () => {
      const p = ensurePlayer();
      if (p.isPlaying()) {
        p.pause();
        syncPlayButton(zone, false, true);
      } else {
        p.play();
        syncPlayButton(zone, true);
        const msg = zone.querySelector('[data-harpa-player-msg]');
        if (msg) msg.textContent = `Tocando o hino ${hymn.n}…`;
      }
    });
    zone.querySelector('[data-harpa-stop]')?.addEventListener('click', () => {
      if (player) player.stop();
      syncPlayButton(zone, false);
    });
    zone.querySelector('[data-harpa-coro]')?.addEventListener('click', () => {
      const p = ensurePlayer();
      if (p.seekToCoro() && !p.isPlaying()) {
        p.play();
        syncPlayButton(zone, true);
      }
    });
    const progress = zone.querySelector('[data-harpa-progress]');
    progress?.addEventListener('input', () => {
      const p = ensurePlayer();
      p.seekToBeat((Number(progress.value) / 1000) * p.totalBeats());
    });
    zone.querySelectorAll('[data-harpa-timbre]').forEach((btn) => {
      btn.addEventListener('click', () => {
        viewState.timbre = btn.dataset.harpaTimbre;
        savePlayerPrefs();
        zone.querySelectorAll('[data-harpa-timbre]').forEach((b) =>
          b.classList.toggle('is-active', b === btn));
        if (player) player.setTimbre(viewState.timbre);
      });
    });
    zone.querySelectorAll('[data-harpa-mix]').forEach((btn) => {
      btn.addEventListener('click', () => {
        viewState.voiceMix = btn.dataset.harpaMix;
        savePlayerPrefs();
        zone.querySelectorAll('[data-harpa-mix]').forEach((b) =>
          b.classList.toggle('is-active', b === btn));
        if (player) player.setVoiceMix(viewState.voiceMix);
      });
    });
    const bpm = zone.querySelector('[data-harpa-bpm]');
    const applyBpm = (value) => {
      viewState.andamento = Math.max(40, Math.min(160, Number(value) || 72));
      if (bpm) bpm.value = String(viewState.andamento);
      const label = zone.querySelector('[data-harpa-bpm-label]');
      if (label) label.textContent = String(viewState.andamento);
      if (player) player.setBpm(viewState.andamento);
    };
    bpm?.addEventListener('input', () => applyBpm(bpm.value));
    zone.querySelectorAll('[data-harpa-bpm-step]').forEach((btn) => {
      btn.addEventListener('click', () =>
        applyBpm(viewState.andamento + Number(btn.dataset.harpaBpmStep)));
    });
    zone.querySelectorAll('[data-harpa-transpose]').forEach((btn) => {
      btn.addEventListener('click', () => {
        viewState.transposicao = Math.max(-6, Math.min(6,
          viewState.transposicao + Number(btn.dataset.harpaTranspose)));
        transposeLabel();
        if (player) player.setTranspose(viewState.transposicao);
      });
    });
    zone.querySelectorAll('[data-harpa-repeat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        viewState.repeatAll = btn.dataset.harpaRepeat === 'all';
        zone.querySelectorAll('[data-harpa-repeat]').forEach((b) =>
          b.classList.toggle('is-active', b === btn));
        if (player) player.setRepeatCount(viewState.repeatAll ? estrofes : 1);
      });
    });
    zone.querySelector('[data-harpa-metronome]')?.addEventListener('change', (ev) => {
      viewState.metronomo = Boolean(ev.currentTarget.checked);
      savePlayerPrefs();
      if (player) player.setMetronome(viewState.metronomo);
    });
    zone.querySelector('[data-harpa-reread]')?.addEventListener('click', async () => {
      stopPlayer();
      await deleteStoredHarpaScore(hymn.n);
      renderPlayer(zone, hymn, imagens, null, letraBlocos);
    });
    // H4: conferência/correção nota a nota + MIDI, grupo fechado.
    const editorZone = zone.querySelector('[data-harpa-editor]');
    if (editorZone) {
      import('./harpa-score-editor.js').then(({ mountHarpaScoreEditor }) => {
        mountHarpaScoreEditor(editorZone, {
          score,
          hymn,
          letraBlocos,
          getTimbre: () => viewState.timbre,
          ensurePlayer,
          onSaved: (saved) => {
            stopPlayer();
            renderPlayer(zone, hymn, imagens, saved, letraBlocos);
          }
        });
      }).catch(() => { /* editor é apoio; player segue sem ele */ });
    }
    // Tempo total já visível antes de tocar.
    const timeEl = zone.querySelector('[data-harpa-time]');
    if (timeEl) {
      const p = ensurePlayer();
      timeEl.textContent = `0:00 / ${fmtTime(p.totalSec())}`;
      const barEl = zone.querySelector('[data-harpa-bar-label]');
      if (barEl) barEl.textContent = `Compasso 0/${score.compassos.length}`;
    }
  }

  function syncPlayButton(zone, playing, paused = false) {
    const playBtn = zone.querySelector('[data-harpa-play]');
    if (playBtn) playBtn.textContent = playing ? 'Pausar' : (paused ? 'Continuar' : 'Tocar');
  }

  function syncPlayerUi(zone, hymn, p) {
    const timeEl = zone.querySelector('[data-harpa-time]');
    if (timeEl) timeEl.textContent = `${fmtTime(p.elapsedSec)} / ${fmtTime(p.totalSec)}`;
    const barEl = zone.querySelector('[data-harpa-bar-label]');
    if (barEl) {
      barEl.textContent = `Compasso ${p.barNumber}/${p.totalBars}`
        + (p.totalVerses > 1 ? ` · Estrofe ${p.currentVerse}/${p.totalVerses}` : '')
        + (p.secao === 'coro' ? ' · Coro' : '');
    }
    const progress = zone.querySelector('[data-harpa-progress]');
    if (progress && document.activeElement !== progress) {
      progress.value = String(Math.round((p.beat / Math.max(0.001, p.totalBeats)) * 1000));
    }
    syncPlayButton(zone, p.isPlaying, p.isPaused);
    highlightScoreSystem(zone, p.sistemaIndex);
  }

  function highlightScoreSystem(zone, sistemaIndex) {
    const wrap = zone.closest('#harpa-tab-body') || document;
    const inner = wrap.querySelector('#harpa-score-inner');
    if (!inner) return;
    let faixa = inner.querySelector('.harpa-system-highlight');
    const score = zone.__harpaScore;
    const sistema = score && Array.isArray(score.sistemas)
      ? score.sistemas[sistemaIndex]
      : null;
    if (!sistema) {
      if (faixa) faixa.remove();
      return;
    }
    const imgs = inner.querySelectorAll('img');
    const img = imgs[sistema.imgIndex] || imgs[0];
    if (!img) return;
    if (!faixa) {
      faixa = document.createElement('div');
      faixa.className = 'harpa-system-highlight';
      faixa.style.cssText = 'position:absolute;left:0;right:0;pointer-events:none;'
        + 'background:var(--accent-soft);border-top:2px solid var(--accent);'
        + 'border-bottom:2px solid var(--accent);box-sizing:border-box';
      inner.style.position = 'relative';
      inner.appendChild(faixa);
    }
    const top = img.offsetTop + sistema.y0 * img.offsetHeight;
    const height = Math.max(8, (sistema.y1 - sistema.y0) * img.offsetHeight);
    faixa.style.top = `${top}px`;
    faixa.style.height = `${height}px`;
  }

  function startPlaying(zone, hymn, score) {
    const ensure = zone.__harpaEnsurePlayer;
    if (!ensure) return;
    const p = ensure();
    p.play();
    syncPlayButton(zone, true);
    const msg = zone.querySelector('[data-harpa-player-msg]');
    if (msg) msg.textContent = `Tocando o hino ${hymn.n}…`;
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

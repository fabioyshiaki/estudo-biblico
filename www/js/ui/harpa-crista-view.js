/**
 * Harpa Cristã — aplicação do menu principal (pedido do Fabio,
 * 19/12/2026): hinos 1–640 com Letra | Cifras | Ouvir no YouTube (pedido do Fabio, 20/12/2026 às 07:20: terceira opção que pesquisa no YouTube os hinos da Harpa Cristã pelo número selecionado).
 * Criar música e as partituras foram retirados a pedido do
 * Fabio (19/12/2026, partituras às 21:26: "deixar letras e cifras,
 * e limpar rastros") — não reintroduzir sem ele pedir; nenhum
 * arquivo do tablet dele é apagado por isso. Dentro da Letra fica
 * o player do áudio local do hino (pedido do Fabio em 20/12/2026
 * às 07:25: "coloque também a opção de tocar um áudio, mas ela vai
 * aparecer dentro onde está a letra, e pode usar o design do
 * player do tts"), tocando o arquivo dele na pasta do cartão
 * indicada por ele, achado pelo número e nome no início do nome
 * do arquivo; nenhum áudio embutido. A letra vem do módulo `HarpaCrista.ebapp`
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
import { clearEbAppCache, deviceLabel } from '../formats/ebapp.js';
import { pickLibraryFolder } from './library-folder-picker.js';
import {
  HARPA_EBAPP_ID,
  HARPA_CIFRADA_FILE,
  HARPA_CIFRADA_FOLDER,
  loadHarpaIndice,
  loadHarpaLetra,
  searchHarpaHinos,
  findHarpaCifrada,
  loadHarpaCifra,
  findHarpaAudio,
  setHarpaAudioFolder,
  requestHarpaAudioPermission,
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
    .harpa-yt-player{margin:10px 0 4px}
    .harpa-yt-frame{position:relative;width:100%;aspect-ratio:16/9;background:#000;border-radius:10px;overflow:hidden}
    .harpa-yt-frame iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
    /* Player do áudio local: mesmo desenho do player de voz alta
       (tts-player-bar.js) — cartão arredondado, caixinha de
       equalizador, título com selo, barra de progresso com tempos
       e transporte circular; classes próprias para não depender
       dos estilos do TTS estarem carregados nesta tela. */
    @keyframes harpaAudioWave{0%,100%{transform:scaleY(.35)}50%{transform:scaleY(1)}}
    .harpa-audio{border-radius:20px;border:1px solid var(--border);background:var(--bg-elevated,var(--bg-surface));color:var(--text-main);box-shadow:0 10px 28px rgba(0,0,0,.18);padding:12px 14px 13px;margin-bottom:12px;display:flex;flex-direction:column;gap:9px;user-select:none}
    .harpa-audio-head{display:flex;align-items:center;gap:9px}
    .harpa-audio-eq{width:34px;height:34px;border-radius:11px;background:var(--accent-soft);color:var(--accent);display:inline-flex;align-items:center;justify-content:center;gap:2.5px;flex-shrink:0}
    .harpa-audio-eq i{width:3px;height:14px;border-radius:2px;background:currentColor;transform:scaleY(.38)}
    .harpa-audio.is-playing .harpa-audio-eq i{animation:harpaAudioWave .9s ease-in-out infinite}
    .harpa-audio.is-playing .harpa-audio-eq i:nth-child(2){animation-delay:.18s;height:17px}
    .harpa-audio.is-playing .harpa-audio-eq i:nth-child(3){animation-delay:.34s;height:12px}
    .harpa-audio-info{flex:1;min-width:0}
    .harpa-audio-title-line{display:flex;align-items:center;gap:6px;min-width:0}
    .harpa-audio-title{font-size:14px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .harpa-audio-badge{padding:2px 7px;border-radius:999px;font-size:11px;font-weight:700;background:var(--accent-soft);color:var(--accent);flex-shrink:0}
    .harpa-audio-sub{font-size:12px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
    .harpa-audio-msg{font-size:14px;line-height:1.55;color:var(--text-muted)}
    .harpa-audio-scrub{-webkit-appearance:none;appearance:none;width:100%;height:5px;border-radius:999px;background:rgba(127,127,127,.22);outline:none;cursor:pointer;margin:4px 0 2px}
    .harpa-audio-scrub::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:14px;height:14px;border-radius:50%;background:var(--accent);border:2px solid var(--bg-elevated,#fff);box-shadow:0 1px 4px rgba(0,0,0,.32);cursor:pointer}
    .harpa-audio-times{display:flex;justify-content:space-between;font-size:12px;font-variant-numeric:tabular-nums;color:var(--text-muted)}
    .harpa-audio-transport{display:flex;align-items:center;justify-content:space-between;gap:6px}
    .harpa-audio-center{display:inline-flex;align-items:center;justify-content:center;gap:8px}
    .harpa-audio-icon{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border:0;border-radius:50%;background:transparent;color:var(--text-main);cursor:pointer}
    .harpa-audio-icon:active:not(:disabled){transform:scale(.92)}
    .harpa-audio-icon:disabled{opacity:.32;cursor:default}
    .harpa-audio-play{display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;border:0;border-radius:50%;background:var(--accent);color:var(--accent-text,#fff);box-shadow:0 6px 16px rgba(0,0,0,.22);cursor:pointer;flex-shrink:0}
    .harpa-audio-play:active{transform:scale(.93)}
    .harpa-audio-speed{min-width:48px;height:36px;padding:0 10px;border-radius:999px;border:1px solid var(--border);background:var(--bg-app);color:var(--text-main);font-family:inherit;font-size:13px;font-weight:800;font-variant-numeric:tabular-nums;cursor:pointer}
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
  // Áudio local tocando na Letra: trocar de hino/aba ou fechar a
  // Harpa para o som (o elemento sai da tela no redesenho, mas sem
  // pausar ele continuaria tocando fora da tela).
  let harpaAudioEl = null;

  function stopHarpaAudio() {
    if (!harpaAudioEl) return;
    try { harpaAudioEl.pause(); } catch (err) { /* já parado */ }
    harpaAudioEl.removeAttribute('src');
    try { harpaAudioEl.load(); } catch (err) { /* sem fonte */ }
    harpaAudioEl = null;
  }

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
    const titulo = /falta .* neste (celular|tablet|aparelho)|não instalado/i.test(raw)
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
    stopHarpaAudio();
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
        <div id="harpa-audio-host"></div>
        <section class="harpa-card harpa-letra">
          ${blocos.map((b) => b.tipo === 'coro'
            ? `<div class="coro"><div class="coro-label">Coro</div>${b.linhas.map((l) => `<div>${esc(l)}</div>`).join('')}</div>`
            : b.tipo === 'assinatura'
              ? `<div class="assinatura">${b.linhas.map((l) => esc(l)).join(' ')}</div>`
              : `<div class="estrofe">${b.linhas.map((l) => `<div>${esc(l)}</div>`).join('')}</div>`).join('')}
        </section>`;
      // Player do áudio local dentro da Letra (Fabio, 20/12/2026),
      // acima do texto; procurar o arquivo não trava a letra.
      mountHarpaAudioPlayer(tabBody.querySelector('#harpa-audio-host'), hymn, mySeq);
    } catch (err) {
      if (!destroyed && mySeq === seq) showError(err, renderHymn);
    }
  }


  /* Player do áudio local do hino, dentro da Letra (Fabio,
   * 20/12/2026 às 07:25), com o desenho do player de voz alta:
   * equalizador, título com selo, progresso com tempos, velocidade,
   * voltar/avançar 10 segundos, tocar/pausar e hino anterior/
   * próximo. O arquivo é o dele, na pasta do cartão indicada por
   * ele, achado pelo número e nome no início do nome do arquivo;
   * nada embutido. Pasta ou arquivo ausente: aviso claro em pt-BR
   * com botão de procurar de novo, sem quebrar a Letra. */
  async function mountHarpaAudioPlayer(host, hymn, mySeq, force = false) {
    if (!host) return;
    const headHtml = (sub) => `
      <div class="harpa-audio-head">
        <div class="harpa-audio-eq" aria-hidden="true"><i></i><i></i><i></i></div>
        <div class="harpa-audio-info">
          <div class="harpa-audio-title-line">
            <span class="harpa-audio-title">${hymn.n}. ${esc(hymn.titulo)}</span>
            <span class="harpa-audio-badge">Áudio do aparelho</span>
          </div>
          <div class="harpa-audio-sub">${esc(sub)}</div>
        </div>
      </div>`;
    host.innerHTML = `<section class="harpa-audio" aria-label="Áudio do hino">
      ${headHtml('Procurando o áudio deste hino no cartão…')}</section>`;
    const found = await findHarpaAudio(hymn.n, hymn.titulo, { force })
      .catch(() => ({ path: '', name: '', total: 0, reason: 'pasta' }));
    if (destroyed || mySeq !== seq || !host.isConnected) return;
    if (!found.path) {
      const semPermissao = found.reason === 'permissao';
      const msg = semPermissao
        ? 'O aplicativo está sem permissão de acesso a todos os arquivos, '
          + 'então o Android esconde a pasta de áudios do cartão. Toque em '
          + '"Permitir acesso aos arquivos", conceda o acesso na tela do '
          + 'Android, volte e toque em "Procurar de novo". A letra abre normalmente sem o áudio.'
        : found.reason === 'pasta' || !found.total
          ? `Os áudios dos hinos não estão neste ${deviceLabel()}. `
            + 'Se eles estiverem numa pasta daqui, toque em "Escolher a pasta"; a letra abre normalmente sem o áudio.'
          : `A pasta de áudios foi encontrada (${found.total} ${found.total === 1 ? 'arquivo' : 'arquivos'}), `
            + `mas nenhum arquivo começa com o número ${hymn.n} e o nome deste hino. A letra abre normalmente sem o áudio.`;
      host.innerHTML = `<section class="harpa-audio" aria-label="Áudio do hino">
        ${headHtml('Áudio não encontrado')}
        <p class="harpa-audio-msg">${esc(msg)}</p>
        <div>
          ${semPermissao ? '<button type="button" class="harpa-btn" data-harpa-audio-permitir="1">Permitir acesso aos arquivos</button> ' : ''}
          <button type="button" class="harpa-btn" data-harpa-audio-choose="1">Escolher a pasta</button>
          <button type="button" class="harpa-btn" data-harpa-audio-retry="1">Procurar de novo</button>
        </div>
      </section>`;
      host.querySelector('[data-harpa-audio-permitir]')?.addEventListener('click', async () => {
        await requestHarpaAudioPermission();
      });
      host.querySelector('[data-harpa-audio-retry]')?.addEventListener('click', () => {
        mountHarpaAudioPlayer(host, hymn, mySeq, true);
      });
      host.querySelector('[data-harpa-audio-choose]')?.addEventListener('click', async () => {
        const chosen = await pickLibraryFolder({
          title: 'Pasta dos áudios da Harpa Cristã',
          confirmLabel: 'Usar esta pasta'
        }).catch(() => null);
        if (!chosen || destroyed || mySeq !== seq || !host.isConnected) return;
        setHarpaAudioFolder(chosen);
        mountHarpaAudioPlayer(host, hymn, mySeq, true);
      });
      return;
    }
    const cap = window.Capacitor
      || (window.parent && window.parent !== window ? window.parent.Capacitor : null);
    const src = cap && typeof cap.convertFileSrc === 'function'
      ? cap.convertFileSrc(found.path)
      : '';
    if (!src) {
      host.innerHTML = `<section class="harpa-audio" aria-label="Áudio do hino">
        ${headHtml(found.name)}
        <p class="harpa-audio-msg">O arquivo foi encontrado (${esc(found.name)}), mas tocar o áudio só funciona no aplicativo neste aparelho.</p>
      </section>`;
      return;
    }
    const IC = {
      play: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l11.1-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14z"></path></svg>',
      pause: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4.5" height="16" rx="1.4"></rect><rect x="13.5" y="4" width="4.5" height="16" rx="1.4"></rect></svg>',
      prev: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4" y="5" width="2.5" height="14" rx="1"></rect><path d="M19 6.2v11.6a1 1 0 0 1-1.56.83L8.8 12.83a1 1 0 0 1 0-1.66l8.64-5.8A1 1 0 0 1 19 6.2z"></path></svg>',
      next: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="17.5" y="5" width="2.5" height="14" rx="1"></rect><path d="M5 6.2v11.6a1 1 0 0 0 1.56.83l8.64-5.8a1 1 0 0 0 0-1.66l-8.64-5.8A1 1 0 0 0 5 6.2z"></path></svg>',
      rew: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"></path><path d="M3 3v5h5"></path><text x="12" y="15.3" text-anchor="middle" fill="currentColor" stroke="none" font-size="7.6" font-weight="800" font-family="system-ui,sans-serif">10</text></svg>',
      fwd: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"></path><path d="M21 3v5h-5"></path><text x="12" y="15.3" text-anchor="middle" fill="currentColor" stroke="none" font-size="7.6" font-weight="800" font-family="system-ui,sans-serif">10</text></svg>'
    };
    host.innerHTML = `<section class="harpa-audio" aria-label="Áudio do hino">
      ${headHtml(found.name)}
      <div>
        <input type="range" class="harpa-audio-scrub" min="0" max="1000" step="1" value="0"
          aria-label="Progresso do áudio">
        <div class="harpa-audio-times"><span data-harpa-audio-cur>00:00</span><span data-harpa-audio-tot>00:00</span></div>
      </div>
      <div class="harpa-audio-transport">
        <button type="button" class="harpa-audio-speed" data-harpa-audio-speed="1"
          title="Alterar velocidade" aria-label="Alterar velocidade">1x</button>
        <div class="harpa-audio-center">
          <button type="button" class="harpa-audio-icon" data-harpa-audio-prev="1"
            title="Hino anterior" aria-label="Hino anterior" ${hymn.n <= 1 ? 'disabled' : ''}>${IC.prev}</button>
          <button type="button" class="harpa-audio-icon" data-harpa-audio-rew="1"
            title="Voltar 10 segundos" aria-label="Voltar 10 segundos">${IC.rew}</button>
          <button type="button" class="harpa-audio-play" data-harpa-audio-toggle="1"
            title="Tocar" aria-label="Tocar">${IC.play}</button>
          <button type="button" class="harpa-audio-icon" data-harpa-audio-fwd="1"
            title="Avançar 10 segundos" aria-label="Avançar 10 segundos">${IC.fwd}</button>
          <button type="button" class="harpa-audio-icon" data-harpa-audio-next="1"
            title="Próximo hino" aria-label="Próximo hino" ${hymn.n >= 640 ? 'disabled' : ''}>${IC.next}</button>
        </div>
        <span style="min-width:48px" aria-hidden="true"></span>
      </div>
      <p class="harpa-audio-msg" data-harpa-audio-error hidden></p>
    </section>`;
    const card = host.querySelector('.harpa-audio');
    const scrub = host.querySelector('.harpa-audio-scrub');
    const curEl = host.querySelector('[data-harpa-audio-cur]');
    const totEl = host.querySelector('[data-harpa-audio-tot]');
    const toggleBtn = host.querySelector('[data-harpa-audio-toggle]');
    const speedBtn = host.querySelector('[data-harpa-audio-speed]');
    const errorEl = host.querySelector('[data-harpa-audio-error]');
    const audio = new Audio(src);
    audio.preload = 'metadata';
    harpaAudioEl = audio;
    const clock = (s) => {
      const t = Math.max(0, Math.round(Number(s) || 0));
      return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    };
    let scrubbing = false;
    const paintProgress = () => {
      const dur = Number(audio.duration) || 0;
      const pct = dur > 0 ? Math.min(100, (audio.currentTime / dur) * 100) : 0;
      if (!scrubbing) scrub.value = String(Math.round(pct * 10));
      scrub.style.background = `linear-gradient(to right, var(--accent) ${pct.toFixed(1)}%, rgba(127,127,127,.22) ${pct.toFixed(1)}%)`;
      curEl.textContent = clock(audio.currentTime);
      totEl.textContent = clock(dur);
    };
    const paintToggle = () => {
      const playing = !audio.paused && !audio.ended;
      toggleBtn.innerHTML = playing ? IC.pause : IC.play;
      toggleBtn.title = playing ? 'Pausar' : 'Tocar';
      toggleBtn.setAttribute('aria-label', toggleBtn.title);
      card.classList.toggle('is-playing', playing);
    };
    audio.addEventListener('loadedmetadata', paintProgress);
    audio.addEventListener('timeupdate', paintProgress);
    audio.addEventListener('play', paintToggle);
    audio.addEventListener('pause', paintToggle);
    audio.addEventListener('ended', () => { paintToggle(); paintProgress(); });
    audio.addEventListener('error', () => {
      errorEl.hidden = false;
      errorEl.textContent = `Não foi possível tocar este arquivo (${found.name}). `
        + 'Ele pode estar danificado ou num formato que o tablet não toca; a letra continua disponível.';
      paintToggle();
    });
    toggleBtn.addEventListener('click', () => {
      if (audio.paused || audio.ended) {
        if (audio.ended) audio.currentTime = 0;
        errorEl.hidden = true;
        audio.play().catch(() => {
          errorEl.hidden = false;
          errorEl.textContent = 'Não foi possível começar a tocar este arquivo. Toque de novo; se continuar, confira o cartão.';
        });
      } else {
        audio.pause();
      }
    });
    host.querySelector('[data-harpa-audio-rew]')?.addEventListener('click', () => {
      audio.currentTime = Math.max(0, audio.currentTime - 10);
      paintProgress();
    });
    host.querySelector('[data-harpa-audio-fwd]')?.addEventListener('click', () => {
      const dur = Number(audio.duration) || 0;
      audio.currentTime = dur > 0
        ? Math.min(dur, audio.currentTime + 10)
        : audio.currentTime + 10;
      paintProgress();
    });
    host.querySelector('[data-harpa-audio-prev]')?.addEventListener('click', () => openHymn(hymn.n - 1));
    host.querySelector('[data-harpa-audio-next]')?.addEventListener('click', () => openHymn(hymn.n + 1));
    const speeds = [0.75, 1, 1.25, 1.5];
    let speedIdx = 1;
    speedBtn.addEventListener('click', () => {
      speedIdx = (speedIdx + 1) % speeds.length;
      audio.playbackRate = speeds[speedIdx];
      speedBtn.textContent = `${String(speeds[speedIdx]).replace('.', ',')}x`;
    });
    scrub.addEventListener('input', () => {
      scrubbing = true;
      const dur = Number(audio.duration) || 0;
      const ratio = Number(scrub.value) / 1000;
      curEl.textContent = clock(dur * ratio);
      scrub.style.background = `linear-gradient(to right, var(--accent) ${(ratio * 100).toFixed(1)}%, rgba(127,127,127,.22) ${(ratio * 100).toFixed(1)}%)`;
    });
    const commitScrub = () => {
      if (!scrubbing) return;
      scrubbing = false;
      const dur = Number(audio.duration) || 0;
      if (dur > 0) audio.currentTime = dur * (Number(scrub.value) / 1000);
      paintProgress();
    };
    scrub.addEventListener('change', commitScrub);
    scrub.addEventListener('pointerup', commitScrub);
    paintProgress();
    paintToggle();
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
        <p class="harpa-muted">Busca: ${esc(busca)} · ${res.items.length} ${res.items.length === 1 ? 'vídeo encontrado' : 'vídeos encontrados'} · o vídeo toca aqui dentro, sem sair do aplicativo</p>
        <div class="harpa-yt-player" data-harpa-yt-player hidden></div>
        ${res.items.map((v, i) => `
          <div class="harpa-yt-row">
            ${v.thumbnail ? `<img class="harpa-yt-thumb" src="${esc(v.thumbnail)}" alt="" loading="lazy" decoding="async">` : ''}
            <div class="harpa-yt-main">
              <div class="harpa-yt-title">${esc(v.title)}</div>
              <div class="harpa-yt-meta">${esc(v.channelTitle)}${v.publishedAt ? ` · ${esc(v.publishedAt)}` : ''}</div>
              <div class="harpa-yt-actions">
                <button type="button" class="harpa-btn is-primary" data-harpa-yt-play="${i}">Assistir aqui</button>
              </div>
            </div>
          </div>`).join('')}
      </section>`;
    // Fabio, 20/12/2026 às 07:34: "YouTube quero que rode dentro e
    // não saia para o aplicativo" — player incorporado oficial do
    // YouTube na própria tela; fechar volta à lista. Sem baixar
    // vídeo nem contornar anúncio.
    const playerHost = tabBody.querySelector('[data-harpa-yt-player]');
    const fecharVideo = () => {
      playerHost.hidden = true;
      playerHost.innerHTML = '';
    };
    tabBody.querySelectorAll('[data-harpa-yt-play]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const v = res.items[Number(btn.dataset.harpaYtPlay)];
        if (!v || !/^[A-Za-z0-9_-]{6,20}$/.test(v.videoId)) return;
        playerHost.innerHTML = `
          <div class="harpa-yt-frame">
            <iframe src="https://www.youtube-nocookie.com/embed/${esc(v.videoId)}?autoplay=1&rel=0"
              title="${esc(v.title)}" loading="lazy"
              allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
          </div>
          <div class="harpa-yt-title" style="margin-top:8px">${esc(v.title)}</div>
          <div class="harpa-yt-meta">${esc(v.channelTitle)}</div>
          <div class="harpa-yt-actions">
            <button type="button" class="harpa-btn" data-harpa-yt-close="1">Fechar vídeo e voltar à lista</button>
          </div>`;
        playerHost.hidden = false;
        playerHost.querySelector('[data-harpa-yt-close]')
          ?.addEventListener('click', fecharVideo);
        playerHost.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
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
    stopHarpaAudio();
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

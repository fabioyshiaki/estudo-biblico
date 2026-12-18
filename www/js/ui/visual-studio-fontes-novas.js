/**
 * Estúdio Visual → Fontes novas (18/12/2026): cinco abas de consulta aos
 * módulos .ebapp instalados no tablet, pelo serviço fontes-novas-service.js
 * (somente leitura; nenhum dado embutido aqui):
 *  - Epigrafia Antiga (IIP CC BY-NC / EDH CC BY-SA, licença por item);
 *  - Moedas, Fotos e Museus (ODbL / Matson sem restrições conhecidas —
 *    não é CC0 / museus CC0; imagem só sob demanda e só quando liberada);
 *  - Estradas e Lugares Antigos (Itiner-e CC BY, certeza por segmento
 *    sempre visível — conjecturada não é fato; Pleiades CC BY 3.0);
 *  - Christian Pure (rótulo de modelo/inferência e licença sempre
 *    visíveis, por conjunto);
 *  - Léxicos da Natureza (UBS fauna/flora/realia, CC BY-SA; português da
 *    UBS, não necessariamente a forma da ARC).
 * Padrão visual Festas (vs-card + grade de cartões), busca com rolagem
 * infinita por sentinela (sem botão "Mostrar mais"), detalhe na própria
 * tela (sem popup) e erro de módulo ausente honesto com "Tentar de novo".
 * Controles na 2ª caixa quando acoplado, como Mar Morto/Sankey; sem a
 * barra de duas caixas, os controles voltam para a tela.
 */

import { escapeHtml, formatIntBr, ensureVisualStudioStyles } from './visual-studio-renderers.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel } from '../core/auto-load-more.js';
import {
  epigrafiaBusca, moedasBusca, moedaExemplares, fotosHistoricasBusca,
  objetosMuseusBusca, estradasBusca, lugaresAntigosBusca,
  christianPureConjunto, ubsTematicoBusca
} from '../formats/fontes-novas-service.js';

const PAGE = 30;
const esc = escapeHtml;

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-fontes-novas-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-fontes-novas-styles';
  style.textContent = `
    .fn-muted { color: var(--text-muted, #626d7a); font-size: 12.5px; line-height: 1.5; }
    .fn-search { width: 100%; box-sizing: border-box; padding: 9px 12px; border-radius: 999px;
      border: 1px solid var(--border, rgba(0,0,0,.18)); background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b); font-size: 13.5px; font-family: inherit; }
    .fn-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(255px, 1fr)); gap: 9px; }
    .fn-card-btn { text-align: left; cursor: pointer; font-family: inherit; color: inherit;
      padding: 12px; border-radius: 10px; border: 1px solid var(--border);
      background: var(--bg-app); display: flex; flex-direction: column; gap: 5px; width: 100%; box-sizing: border-box; }
    .fn-cat { font-size: 12px; font-weight: 700; text-transform: uppercase; }
    .fn-snippet { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
    .fn-credit { font-size: 11.5px; color: var(--text-muted, #626d7a); line-height: 1.55; overflow-wrap: anywhere; }
    .fn-detail { flex: 1; min-width: 250px; padding: 13px; border-radius: 10px;
      border: 1.5px solid var(--border); background: var(--bg-app); }
    .fn-dl { display: grid; grid-template-columns: minmax(110px, auto) 1fr; gap: 4px 12px; margin: 8px 0; }
    .fn-dl dt { font-size: 12px; font-weight: 700; color: var(--text-muted, #626d7a); }
    .fn-dl dd { margin: 0; overflow-wrap: anywhere; line-height: 1.5; }
    .fn-texto { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.65; }
    .fn-img { max-width: 100%; height: auto; border-radius: 10px; border: 1px solid var(--border); display: block; }
    .fn-warn { border-left: 4px solid #b45309; padding: 8px 12px; background: var(--bg-app);
      border-radius: 0 10px 10px 0; line-height: 1.55; }
    .fn-details > summary { cursor: pointer; list-style: none; }
    .fn-details > summary::-webkit-details-marker { display: none; }
  `;
  document.head.appendChild(style);
}

function limpo(v) { return String(v ?? '').trim(); }
function tem(v) { return limpo(v) !== '' && limpo(v) !== 'null'; }

/** Ano da fonte (negativo = a.C.) em rótulo legível; vazio se ausente. */
function anoRotulo(v) {
  const n = Number(v);
  if (!tem(v) || !Number.isFinite(n) || n === 0) return '';
  return n < 0 ? `${formatIntBr(-n)} a.C.` : `${formatIntBr(n)} d.C.`;
}
function anosRotulo(inicio, fim) {
  const a = anoRotulo(inicio); const b = anoRotulo(fim);
  if (a && b) return a === b ? a : `${a} – ${b}`;
  return a || b;
}

/** Mensagem de erro segura para a tela: nunca SQL nem exceção crua. */
function erroSeguro(err) {
  const msg = limpo(err && err.message);
  if (!msg || /\b(select|insert|update|delete|sqlite|syntaxerror|typeerror|referenceerror)\b/i.test(msg)) {
    return 'Não foi possível ler o módulo instalado no tablet. Confira se o arquivo está na pasta de Aplicações e toque em Tentar de novo.';
  }
  return msg;
}

function dlHtml(pares) {
  const rows = pares.filter(([, v]) => tem(v))
    .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  return rows ? `<dl class="fn-dl">${rows}</dl>` : '';
}

function creditCardHtml(texto) {
  return `<section class="vs-card"><div class="vs-card-title">Fonte e licença</div>
    <div class="fn-credit">${texto}</div></section>`;
}

/**
 * Bloco de imagem sob demanda: nada carrega da rede até o toque. A
 * licença vai junto do botão e continua visível depois de mostrar.
 */
function imagemSobDemandaHtml(key, url, licencaTexto, rotulo = 'Mostrar imagem') {
  if (!tem(url)) return '';
  return `<div data-fn-img-wrap="${esc(key)}">
    <button type="button" class="vs-chip-btn" data-fn-img="${esc(key)}" data-fn-img-url="${esc(url)}">${esc(rotulo)}</button>
    <div class="fn-credit" style="margin-top:4px;">${esc(licencaTexto)} A imagem é buscada na internet só ao tocar (não fica guardada no módulo).</div>
  </div>`;
}

/* ------------------------------------------------------------------ */
/* Motor comum das abas de busca paginada (servidor, por sentinela)    */
/* ------------------------------------------------------------------ */

/**
 * cfg: {
 *   titulo, cor, introHtml(state), creditHtml(state),
 *   modos: [{ id, label, placeholder, exemplos: [] }],
 *   buscar(modo, termo, limite, deslocamento) -> { total|null, items, hasMore? },
 *   cartao(item, modo) -> { categoria, titulo, linhas: [], rodape },
 *   detalhe(item, modo, ctx) -> html (ctx.imagem(key,url,licenca,rotulo)),
 *   detalheExtra(item, modo) -> Promise<html> (opcional, ex.: exemplares),
 *   vazioDica(modo, termo) -> texto quando nada é encontrado,
 *   rotuloTopo(state) -> texto da 2ª caixa
 * }
 */
function mountBuscaTab(container, opts, cfg) {
  if (!container) return () => {};
  ensureVisualStudioStyles();
  ensureStyles();
  const {
    docked = false,
    registerTopControls = null,
    syncTopControls = null,
    onNavigateVerse = null
  } = opts || {};

  const state = {
    modo: cfg.modos[0].id,
    termo: '',
    items: [],
    total: null,
    hasMore: false,
    loading: true,
    loadingMore: false,
    error: null,
    moreError: null,
    selected: null,
    detailExtraHtml: '',
    detailExtraLoading: false
  };
  let destroyed = false;
  let requestSeq = 0;
  let debounce = null;
  let listScrollTop = 0;
  const shownImages = new Map(); // key -> url (só depois do toque)

  const modoAtual = () => cfg.modos.find((m) => m.id === state.modo) || cfg.modos[0];

  function notifyTop(rebuild = true) {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown: rebuild });
    }
  }

  /* ----- controles (2ª caixa quando acoplado; na tela quando não) ----- */
  function controlsHtml() {
    const modo = modoAtual();
    const modos = cfg.modos.length > 1
      ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
          ${cfg.modos.map((m) => `<button type="button" class="vs-chip-btn${m.id === state.modo ? ' is-active' : ''}" data-fn-modo="${esc(m.id)}">${esc(m.label)}</button>`).join('')}
        </div>`
      : '';
    const exemplos = (modo.exemplos || []).length
      ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;align-items:center;">
          <span class="fn-muted">Exemplos:</span>
          ${modo.exemplos.map((e) => `<button type="button" class="vs-chip-btn" data-fn-exemplo="${esc(e)}">${esc(e)}</button>`).join('')}
        </div>`
      : '';
    return `<section class="vs-card">
      ${modos}
      <input type="search" class="fn-search" data-fn-search="1"
        placeholder="${esc(modo.placeholder || 'Buscar…')}"
        value="${esc(state.termo)}" autocomplete="off" aria-label="Buscar em ${esc(cfg.titulo)}">
      ${exemplos}
    </section>`;
  }

  function bindControls(root) {
    const input = root.querySelector('[data-fn-search]');
    if (input) {
      input.addEventListener('input', () => {
        state.termo = input.value;
        if (debounce) clearTimeout(debounce);
        debounce = setTimeout(() => { state.selected = null; load(true); }, 350);
      });
    }
    root.querySelectorAll('[data-fn-modo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-fn-modo') || cfg.modos[0].id;
        if (next === state.modo) return;
        state.modo = next;
        state.selected = null;
        renderControlsSlot();
        load(true);
        notifyTop(true);
      });
    });
    root.querySelectorAll('[data-fn-exemplo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.termo = btn.getAttribute('data-fn-exemplo') || '';
        state.selected = null;
        renderControlsSlot();
        load(true);
        notifyTop(true);
      });
    });
  }

  /* ----- resultados ----- */
  function countText() {
    if (state.total != null) {
      return `${formatIntBr(state.total)} resultado(s)${state.termo.trim() ? ` para “${state.termo.trim()}”` : ''} — mostrando ${formatIntBr(state.items.length)}`;
    }
    return `Mostrando ${formatIntBr(state.items.length)} resultado(s)${state.hasMore ? ' — role para carregar mais' : ''}`;
  }

  function cardHtml(item, idx) {
    const c = cfg.cartao(item, state.modo) || {};
    const cor = c.cor || cfg.cor;
    const linhas = (c.linhas || []).filter(tem)
      .map((l) => `<span class="fn-muted">${esc(l)}</span>`).join('');
    return `<button type="button" class="fn-card-btn" data-fn-open="${idx}"
        style="border-left:4px solid ${cor};">
      ${tem(c.categoria) ? `<span class="fn-cat" style="color:${cor};">${esc(c.categoria)}</span>` : ''}
      <strong>${esc(c.titulo || 'Sem título')}</strong>
      ${tem(c.resumo) ? `<span class="fn-muted fn-snippet">${esc(c.resumo)}</span>` : ''}
      ${linhas}
      ${tem(c.rodape) ? `<span class="fn-credit" style="margin-top:auto;">${esc(c.rodape)}</span>` : ''}
    </button>`;
  }

  function listHtml() {
    const intro = typeof cfg.introHtml === 'function' ? cfg.introHtml(state) : '';
    let corpo = '';
    if (state.loading) {
      corpo = '<div class="fn-muted">Consultando o módulo instalado no tablet…</div>';
    } else if (state.error) {
      corpo = `<div class="fn-warn">${esc(state.error)}</div>
        <div style="margin-top:10px;"><button type="button" class="vs-chip-btn" data-fn-retry="1">Tentar de novo</button></div>`;
    } else if (!state.items.length) {
      corpo = `<div class="fn-muted">${esc(cfg.vazioDica ? cfg.vazioDica(state.modo, state.termo) : 'Nada encontrado para esta busca.')}</div>`;
    } else {
      corpo = `<div class="fn-grid">${state.items.map(cardHtml).join('')}</div>
        ${state.moreError
          ? `<div class="fn-warn" style="margin-top:10px;">${esc(state.moreError)}</div>
             <div style="margin-top:8px;"><button type="button" class="vs-chip-btn" data-fn-retry-more="1">Tentar carregar mais de novo</button></div>`
          : (state.hasMore
            ? buildAutoLoadSentinelHtml({ attrs: 'data-fn-more="1"', text: `Carregando mais (${formatIntBr(state.items.length)}${state.total != null ? ` de ${formatIntBr(state.total)}` : ''} mostrados)…` })
            : '')}`;
    }
    return `<section class="vs-card">
      <div class="vs-card-head">
        <span class="vs-card-title">${esc(cfg.titulo)}${cfg.modos.length > 1 ? ` — ${esc(modoAtual().label)}` : ''}</span>
        <span class="fn-muted">${state.loading || state.error ? '' : esc(countText())}</span>
      </div>
      ${intro}
      ${corpo}
    </section>
    ${typeof cfg.creditHtml === 'function' ? cfg.creditHtml(state) : ''}`;
  }

  function detailHtml() {
    const item = state.selected;
    const ctx = {
      imagem: (key, url, licenca, rotulo) => (shownImages.has(key)
        ? `<div><img class="fn-img" data-fn-img-el="${esc(key)}" src="${esc(shownImages.get(key))}" alt="Imagem de ${esc(cfg.titulo)}" loading="lazy">
             <div class="fn-credit" style="margin-top:4px;">${esc(licenca)}</div></div>`
        : imagemSobDemandaHtml(key, url, licenca, rotulo))
    };
    const extra = state.detailExtraLoading
      ? '<div class="fn-muted" style="margin-top:10px;">Carregando detalhes do módulo…</div>'
      : state.detailExtraHtml;
    return `<section class="vs-card">
      <div class="vs-card-head">
        <span class="vs-card-title">${esc(cfg.titulo)}${cfg.modos.length > 1 ? ` — ${esc(modoAtual().label)}` : ''}</span>
        <button type="button" class="vs-chip-btn" data-fn-back="1">Voltar à lista</button>
      </div>
      <div class="fn-detail" style="border-color:${cfg.cor};">${cfg.detalhe(item, state.modo, ctx)}${extra}</div>
    </section>
    ${typeof cfg.creditHtml === 'function' ? cfg.creditHtml(state) : ''}`;
  }

  function resultsEl() { return container.querySelector('[data-fn-results]'); }

  function renderResults(preserveScroll = false) {
    if (destroyed) return;
    const host = resultsEl();
    if (!host) return;
    const scrollTop = preserveScroll ? container.scrollTop : null;
    host.innerHTML = state.selected ? detailHtml() : listHtml();
    if (scrollTop != null) container.scrollTop = scrollTop;
    bindResults(host);
  }

  function renderControlsSlot() {
    if (destroyed || docked) return;
    const slot = container.querySelector('[data-fn-controls]');
    if (!slot) return;
    slot.innerHTML = controlsHtml();
    bindControls(slot);
  }

  function bindResults(host) {
    host.querySelector('[data-fn-retry]')?.addEventListener('click', () => load(true));
    host.querySelector('[data-fn-retry-more]')?.addEventListener('click', () => loadMore());
    host.querySelectorAll('[data-fn-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = state.items[Number(btn.getAttribute('data-fn-open'))];
        if (item) openDetail(item);
      });
    });
    host.querySelector('[data-fn-back]')?.addEventListener('click', () => {
      state.selected = null;
      state.detailExtraHtml = '';
      renderResults();
      container.scrollTop = listScrollTop;
      notifyTop(false);
    });
    host.querySelectorAll('[data-fn-img]').forEach((btn) => {
      btn.addEventListener('click', () => {
        shownImages.set(btn.getAttribute('data-fn-img'), btn.getAttribute('data-fn-img-url') || '');
        renderResults(true);
      });
    });
    host.querySelectorAll('[data-fn-img-el]').forEach((img) => {
      img.addEventListener('error', () => {
        const key = img.getAttribute('data-fn-img-el');
        shownImages.delete(key);
        const wrap = img.parentElement;
        if (wrap) {
          wrap.innerHTML = `<div class="fn-warn">Não foi possível carregar esta imagem agora (sem internet ou endereço fora do ar). O restante dos dados continua disponível acima.</div>`;
        }
      }, { once: true });
    });
    host.querySelectorAll('[data-fn-ref]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = String(btn.getAttribute('data-fn-ref') || '').split('.').map(Number);
        if (book && chapter && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
    bindAutoLoadSentinel(host, '[data-fn-more]', () => loadMore());
  }

  function openDetail(item) {
    listScrollTop = container.scrollTop;
    state.selected = item;
    state.detailExtraHtml = '';
    state.detailExtraLoading = Boolean(cfg.detalheExtra);
    renderResults();
    container.scrollTop = 0;
    notifyTop(false);
    if (cfg.detalheExtra) {
      const seq = ++requestSeq;
      cfg.detalheExtra(item, state.modo, {
        imagem: (key, url, licenca, rotulo) => (shownImages.has(key)
          ? `<div><img class="fn-img" data-fn-img-el="${esc(key)}" src="${esc(shownImages.get(key))}" alt="Imagem de ${esc(cfg.titulo)}" loading="lazy">
               <div class="fn-credit" style="margin-top:4px;">${esc(licenca)}</div></div>`
          : imagemSobDemandaHtml(key, url, licenca, rotulo))
      }).then((html) => {
        if (destroyed || seq !== requestSeq || state.selected !== item) return;
        state.detailExtraLoading = false;
        state.detailExtraHtml = html || '';
        renderResults(true);
      }).catch((err) => {
        if (destroyed || seq !== requestSeq || state.selected !== item) return;
        state.detailExtraLoading = false;
        state.detailExtraHtml = `<div class="fn-warn" style="margin-top:10px;">${esc(erroSeguro(err))}</div>`;
        renderResults(true);
      });
    }
  }

  async function load(reset) {
    const seq = ++requestSeq;
    if (reset) {
      state.items = [];
      state.total = null;
      state.hasMore = false;
      state.moreError = null;
    }
    state.loading = true;
    state.error = null;
    renderResults();
    try {
      const res = await cfg.buscar(state.modo, state.termo.trim(), PAGE, 0);
      if (destroyed || seq !== requestSeq) return;
      state.items = Array.isArray(res.items) ? res.items : [];
      state.total = res.total == null ? null : Number(res.total);
      state.hasMore = res.hasMore != null
        ? Boolean(res.hasMore)
        : (state.total != null && state.items.length < state.total);
      state.loading = false;
      renderResults();
      notifyTop(false);
    } catch (err) {
      if (destroyed || seq !== requestSeq) return;
      state.loading = false;
      state.error = erroSeguro(err);
      renderResults();
      notifyTop(false);
    }
  }

  async function loadMore() {
    if (state.loading || state.loadingMore || !state.hasMore || state.selected) return;
    const seq = requestSeq;
    state.loadingMore = true;
    state.moreError = null;
    try {
      const res = await cfg.buscar(state.modo, state.termo.trim(), PAGE, state.items.length);
      if (destroyed || seq !== requestSeq) return;
      const novos = Array.isArray(res.items) ? res.items : [];
      state.items = state.items.concat(novos);
      if (res.total != null) state.total = Number(res.total);
      state.hasMore = res.hasMore != null
        ? Boolean(res.hasMore)
        : (state.total != null ? state.items.length < state.total : novos.length === PAGE);
      if (!novos.length) state.hasMore = false;
      state.loadingMore = false;
      renderResults(true);
    } catch (err) {
      if (destroyed || seq !== requestSeq) return;
      state.loadingMore = false;
      state.moreError = erroSeguro(err);
      renderResults(true);
    }
  }

  container.setAttribute('data-ai-no-translate', '1');
  container.innerHTML = `${docked ? '' : '<div data-fn-controls="1"></div>'}<div data-fn-results="1"></div>`;
  renderControlsSlot();

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => (cfg.rotuloTopo ? cfg.rotuloTopo(state) : cfg.titulo),
      hasDot: () => Boolean(state.termo.trim() || state.selected
        || (cfg.modos.length > 1 && state.modo !== cfg.modos[0].id)),
      buildHtml: () => controlsHtml(),
      bind: (slotEl) => bindControls(slotEl),
      onRefresh: () => load(true)
    });
  }

  load(true);
  return () => {
    destroyed = true;
    if (debounce) clearTimeout(debounce);
  };
}

/* ------------------------------------------------------------------ */
/* 1 — Epigrafia Antiga                                                */
/* ------------------------------------------------------------------ */

function epigrafiaLicenca(item) {
  const lic = limpo(item.licenca);
  if (limpo(item.fonte).toUpperCase() === 'IIP') {
    return `IIP (Inscriptions of Israel/Palestine) — ${lic || 'CC BY-NC 4.0'}: uso não comercial, com atribuição.`;
  }
  return `EDH (Epigraphic Database Heidelberg) — ${lic || 'CC BY-SA 4.0'}: com atribuição e compartilhamento pela mesma licença.`;
}

export function renderEpigrafiaTab(container, opts = {}) {
  return mountBuscaTab(container, opts, {
    titulo: 'Epigrafia Antiga',
    cor: '#8a6d3b',
    modos: [{
      id: 'inscricoes',
      label: 'Inscrições',
      placeholder: 'Buscar por lugar, região ou trecho do texto (ex.: Roma, Corinth)…',
      exemplos: ['Roma', 'Corinth', 'Caesarea']
    }],
    introHtml: () => `<div class="fn-muted" style="margin-bottom:9px;">Inscrições antigas do IIP (Levante) e do EDH (mundo romano). Os nomes de lugar estão na forma da fonte — por isso “Corinth” encontra e “Corinto” pode não encontrar. A licença de cada inscrição aparece no cartão e no detalhe; o IIP é CC BY-NC (uso não comercial).</div>`,
    creditHtml: () => creditCardHtml(
      'Dados do módulo EpigrafiaAntiga.ebapp: IIP — Inscriptions of Israel/Palestine (CC BY-NC 4.0, uso não comercial) e EDH — Epigraphic Database Heidelberg (CC BY-SA 4.0). A licença vale por item, conforme a fonte indicada em cada cartão. Tradução, quando a fonte traz, é a tradução em inglês da própria fonte, declarada como tal — não é tradução do aplicativo.'),
    buscar: (modo, termo, limite, deslocamento) => epigrafiaBusca(termo, limite, deslocamento),
    cartao: (item) => ({
      categoria: `${limpo(item.fonte) || 'Inscrição'} · ${limpo(item.licenca)}`,
      titulo: limpo(item.local_antigo) || limpo(item.local_moderno) || limpo(item.id) || 'Inscrição',
      resumo: limpo(item.texto),
      linhas: [
        [item.local_moderno && item.local_moderno !== item.local_antigo ? `Hoje: ${item.local_moderno}` : '',
          item.regiao_pt, item.pais_pt].filter(tem).join(' · '),
        [item.data_rotulo_pt, item.lingua_pt, item.genero_pt, item.objeto_pt].filter(tem).join(' · ')
      ],
      rodape: epigrafiaLicenca(item)
    }),
    detalhe: (item, modo, ctx) => {
      const titulo = limpo(item.local_antigo) || limpo(item.local_moderno) || limpo(item.id);
      const traducao = tem(item.traducao_original_en)
        ? `<h4 style="margin:12px 0 4px;">Tradução da fonte (em inglês)</h4>
           <div class="fn-muted">Tradução publicada pela fonte, em inglês — mostrada no original, sem tradução do aplicativo.</div>
           <div class="fn-texto">${esc(item.traducao_original_en)}</div>`
        : `<div class="fn-muted" style="margin-top:12px;">A fonte não traz tradução para esta inscrição.</div>`;
      const coords = tem(item.lat) && tem(item.lon)
        ? `${item.lat}, ${item.lon}` : '';
      return `<div class="fn-cat" style="color:#8a6d3b;">${esc(limpo(item.fonte))} · ${esc(limpo(item.licenca))}</div>
        <div style="font-size:16px;font-weight:700;color:#8a6d3b;">${esc(titulo)}</div>
        ${dlHtml([
          ['Identificador na fonte', item.id],
          ['Lugar antigo', item.local_antigo],
          ['Lugar moderno', item.local_moderno],
          ['Região', [item.regiao_pt, item.pais_pt].filter(tem).join(' · ')],
          ['Datação', item.data_rotulo_pt],
          ['Língua', item.lingua_pt],
          ['Gênero', item.genero_pt],
          ['Objeto/suporte', item.objeto_pt],
          ['Coordenadas', coords],
          ['Endereço na fonte', item.url]
        ])}
        <h4 style="margin:12px 0 4px;">Texto da inscrição</h4>
        ${tem(item.texto)
          ? `<div class="fn-texto">${esc(item.texto)}</div>`
          : '<div class="fn-muted">A fonte não traz o texto transcrito desta inscrição.</div>'}
        ${traducao}
        <div style="margin-top:12px;">${ctx.imagem(`epi:${item.fonte}:${item.id}`, item.imagem_url, epigrafiaLicenca(item))}</div>
        <div class="fn-credit" style="margin-top:10px;">Licença deste item: ${esc(epigrafiaLicenca(item))}</div>`;
    },
    vazioDica: (modo, termo) => (termo
      ? `Nenhuma inscrição encontrada para “${termo}”. Os nomes de lugar estão na forma da fonte (em geral latina ou inglesa): tente “Corinth” em vez de “Corinto”, “Caesarea”, “Roma” ou um trecho do texto.`
      : 'Nenhuma inscrição neste módulo.'),
    rotuloTopo: (state) => (state.termo.trim() ? `“${state.termo.trim()}”` : 'IIP + EDH')
  });
}

/* ------------------------------------------------------------------ */
/* 2 — Moedas, Fotos e Museus                                          */
/* ------------------------------------------------------------------ */

const MATSON_DIREITOS = 'Coleção Matson (Library of Congress): sem restrições conhecidas de publicação — isso não é CC0; a avaliação de direitos é do usuário.';

function exemplarLiberado(ex) {
  return ex.imagem_liberada === 1 || ex.imagem_liberada === '1' || ex.imagem_liberada === true;
}

export function renderMoedasFotosTab(container, opts = {}) {
  return mountBuscaTab(container, opts, {
    titulo: 'Moedas, Fotos e Museus',
    cor: '#7b4a21',
    modos: [
      {
        id: 'moedas', label: 'Moedas',
        placeholder: 'Buscar moeda por nome, autoridade, casa da moeda ou denominação (ex.: denário)…',
        exemplos: ['denário', 'Augusto', 'Roma']
      },
      {
        id: 'fotos', label: 'Fotos históricas',
        placeholder: 'Buscar foto por título ou lugar (ex.: Jerusalem, Belém)…',
        exemplos: ['Jerusalem', 'Belém']
      },
      {
        id: 'objetos', label: 'Objetos de museus',
        placeholder: 'Buscar objeto por título, cultura ou procedência (títulos em inglês)…',
        exemplos: ['lamp', 'coin']
      }
    ],
    introHtml: (state) => `<div class="fn-muted" style="margin-bottom:9px;">${esc({
      moedas: 'Tipos de moeda antiga (metadados ODbL). A imagem de um exemplar só aparece quando a coleção a liberou — exemplar sem imagem liberada não mostra imagem.',
      fotos: 'Fotografias históricas da coleção Matson (Library of Congress), em geral do fim do século XIX e início do XX. Títulos na forma da fonte, em inglês — “Jerusalem” encontra; “Jerusalém” pode não encontrar. Direitos: sem restrições conhecidas, o que não é CC0.',
      objetos: 'Objetos de museus (Met, Cleveland e Smithsonian) em CC0. Títulos e culturas na forma da fonte, em inglês.'
    }[state.modo] || '')} Nenhuma imagem carrega sozinha: ela só é buscada ao tocar em “Mostrar imagem”.</div>`,
    creditHtml: () => creditCardHtml(
      'Dados do módulo MoedasFotosMuseus.ebapp. Moedas: metadados sob ODbL-1.0; imagem de exemplar só quando a coleção a liberou, com a licença da coleção indicada no item. Fotos: coleção Matson, Library of Congress — sem restrições conhecidas de publicação, o que não é CC0; a avaliação de direitos é do usuário. Objetos: Metropolitan Museum of Art, Cleveland Museum of Art e Smithsonian Institution, CC0-1.0.'),
    buscar: (modo, termo, limite, deslocamento) => {
      if (modo === 'fotos') return fotosHistoricasBusca(termo, limite, deslocamento);
      if (modo === 'objetos') return objetosMuseusBusca(termo, limite, deslocamento);
      return moedasBusca(termo, limite, deslocamento);
    },
    cartao: (item, modo) => {
      if (modo === 'fotos') {
        return {
          categoria: `Foto histórica · Matson`,
          titulo: limpo(item.titulo) || 'Fotografia sem título',
          linhas: [
            [item.lugar_pt, item.data].filter(tem).join(' · '),
            tem(item.criador) ? `Criador: ${item.criador}` : ''
          ],
          rodape: limpo(item.direitos) || MATSON_DIREITOS
        };
      }
      if (modo === 'objetos') {
        return {
          categoria: `${limpo(item.museu) || 'Museu'} · ${limpo(item.licenca) || 'CC0'}`,
          titulo: limpo(item.titulo) || 'Objeto sem título',
          linhas: [
            [item.cultura_pt, item.periodo, item.data_texto].filter(tem).join(' · '),
            limpo(item.meio_pt)
          ],
          rodape: `Licença da imagem e dos dados: ${limpo(item.licenca) || 'CC0-1.0'}.`
        };
      }
      const exemplares = Number(item.exemplares_total) || 0;
      const livres = Number(item.exemplares_com_imagem_livre) || 0;
      return {
        categoria: `Moeda · ${limpo(item.licenca_metadados) || 'ODbL'}`,
        titulo: limpo(item.rotulo_pt) || 'Moeda sem rótulo',
        linhas: [
          [item.autoridade_pt, item.casa_moeda_pt].filter(tem).join(' · '),
          [item.denominacao_pt, item.material_pt, anosRotulo(item.ano_inicio, item.ano_fim)].filter(tem).join(' · ')
        ],
        rodape: exemplares
          ? `${formatIntBr(exemplares)} exemplar(es) conhecido(s); ${livres ? `${formatIntBr(livres)} com imagem liberada` : 'nenhum com imagem liberada'}. Metadados ${limpo(item.licenca_metadados) || 'ODbL-1.0'}.`
          : `Sem exemplares registrados. Metadados ${limpo(item.licenca_metadados) || 'ODbL-1.0'}.`
      };
    },
    detalhe: (item, modo, ctx) => {
      if (modo === 'fotos') {
        const direitos = limpo(item.direitos) || MATSON_DIREITOS;
        return `<div class="fn-cat" style="color:#7b4a21;">Foto histórica · Coleção Matson</div>
          <div style="font-size:16px;font-weight:700;color:#7b4a21;">${esc(limpo(item.titulo) || 'Fotografia sem título')}</div>
          <div class="fn-muted">Título na forma da fonte, em inglês.</div>
          ${dlHtml([
            ['Lugar', item.lugar_pt],
            ['Data', item.data],
            ['Criador', item.criador],
            ['Página do item (Library of Congress)', item.item_url]
          ])}
          <div class="fn-warn" style="margin:10px 0;">Direitos: ${esc(direitos)}</div>
          ${ctx.imagem(`foto:${item.id}`, limpo(item.imagem_url) || item.miniatura_url, direitos)}`;
      }
      if (modo === 'objetos') {
        const licenca = `Licença: ${limpo(item.licenca) || 'CC0-1.0'} (${limpo(item.museu) || 'museu'}).`;
        return `<div class="fn-cat" style="color:#7b4a21;">${esc(limpo(item.museu))} · ${esc(limpo(item.licenca) || 'CC0')}</div>
          <div style="font-size:16px;font-weight:700;color:#7b4a21;">${esc(limpo(item.titulo) || 'Objeto sem título')}</div>
          <div class="fn-muted">Título e descrição na forma da fonte, em inglês.</div>
          ${dlHtml([
            ['Cultura', item.cultura_pt],
            ['Período', item.periodo],
            ['Data', item.data_texto],
            ['Material/técnica', item.meio_pt],
            ['Crédito', item.credito],
            ['Página do item no museu', item.item_url]
          ])}
          ${ctx.imagem(`obj:${item.id}`, limpo(item.imagem_url) || item.imagem_pequena_url, licenca)}`;
      }
      return `<div class="fn-cat" style="color:#7b4a21;">Moeda · metadados ${esc(limpo(item.licenca_metadados) || 'ODbL-1.0')}</div>
        <div style="font-size:16px;font-weight:700;color:#7b4a21;">${esc(limpo(item.rotulo_pt) || 'Moeda sem rótulo')}</div>
        ${dlHtml([
          ['Autoridade', item.autoridade_pt],
          ['Casa da moeda', item.casa_moeda_pt],
          ['Denominação', item.denominacao_pt],
          ['Material', item.material_pt],
          ['Datação', anosRotulo(item.ano_inicio, item.ano_fim)],
          ['Exemplares conhecidos', tem(item.exemplares_total) ? formatIntBr(Number(item.exemplares_total) || 0) : ''],
          ['Com imagem liberada', tem(item.exemplares_com_imagem_livre) ? formatIntBr(Number(item.exemplares_com_imagem_livre) || 0) : ''],
          ['Página do tipo (Canoa)', item.url_canoa]
        ])}
        <div class="fn-credit">Metadados sob ${esc(limpo(item.licenca_metadados) || 'ODbL-1.0')}. A imagem de cada exemplar tem a licença da coleção guardiã e só é mostrada quando liberada.</div>`;
    },
    detalheExtra: async (item, modo, ctx) => {
      if (modo !== 'moedas') return '';
      const exemplares = await moedaExemplares(item.id, 6);
      if (!exemplares.length) {
        return '<div class="fn-muted" style="margin-top:12px;">Nenhum exemplar registrado para este tipo de moeda.</div>';
      }
      const blocos = exemplares.map((ex, i) => {
        const liberada = exemplarLiberado(ex);
        const licenca = `Coleção ${limpo(ex.colecao) || 'não informada'} — licença ${limpo(ex.licenca_colecao) || 'não informada'}.`;
        const medidas = [
          tem(ex.peso_g) ? `${ex.peso_g} g` : '',
          tem(ex.diametro_mm) ? `${ex.diametro_mm} mm` : '',
          tem(ex.identificador) ? `nº ${ex.identificador}` : ''
        ].filter(Boolean).join(' · ');
        const imagens = liberada
          ? `<div style="display:flex;flex-direction:column;gap:10px;margin-top:8px;">
              ${ctx.imagem(`moeda:${item.id}:${i}:anv`, ex.anverso_url, licenca, 'Mostrar anverso')}
              ${ctx.imagem(`moeda:${item.id}:${i}:rev`, ex.reverso_url, licenca, 'Mostrar reverso')}
            </div>`
          : `<div class="fn-muted" style="margin-top:6px;">Imagem não liberada nesta coleção — por isso ela não é mostrada aqui.</div>`;
        return `<div style="border-top:1px solid var(--border);padding:10px 0;">
          <strong>Exemplar ${i + 1}</strong>
          <div class="fn-muted">${esc([limpo(ex.colecao), medidas].filter(Boolean).join(' · '))}</div>
          <div class="fn-credit">${esc(licenca)}${liberada ? ' Imagem liberada pela coleção.' : ''}</div>
          ${imagens}
        </div>`;
      }).join('');
      return `<h4 style="margin:14px 0 2px;">Exemplares</h4>${blocos}`;
    },
    vazioDica: (modo, termo) => {
      if (!termo) return 'Nada neste módulo para mostrar.';
      if (modo === 'fotos') return `Nenhuma foto encontrada para “${termo}”. Os títulos estão em inglês: tente “Jerusalem”, “Bethlehem” ou o lugar em português quando houver (ex.: “Belém”).`;
      if (modo === 'objetos') return `Nenhum objeto encontrado para “${termo}”. Títulos e culturas estão em inglês: tente “lamp”, “coin” ou deixe a busca vazia para navegar.`;
      return `Nenhuma moeda encontrada para “${termo}”. Tente a denominação (“denário”), a autoridade (“Augusto”) ou a casa da moeda.`;
    },
    rotuloTopo: (state) => {
      const label = { moedas: 'Moedas', fotos: 'Fotos históricas', objetos: 'Objetos' }[state.modo] || 'Moedas';
      return state.termo.trim() ? `${label} · “${state.termo.trim()}”` : label;
    }
  });
}

/* ------------------------------------------------------------------ */
/* 3 — Estradas e Lugares Antigos                                      */
/* ------------------------------------------------------------------ */

const CERTEZA_EXPLICACAO = {
  certa: 'Traçado considerado certo pela fonte (Itiner-e).',
  conjecturada: 'Traçado conjecturado: é uma reconstrução proposta pela fonte, não um fato comprovado — o caminho exato pode ter sido outro.',
  'hipotética': 'Traçado hipotético: hipótese de trabalho da fonte, sem comprovação — não trate como fato.'
};
const CERTEZA_COR = { certa: '#059669', conjecturada: '#b45309', 'hipotética': '#e11d48' };

export function renderEstradasTab(container, opts = {}) {
  return mountBuscaTab(container, opts, {
    titulo: 'Estradas e Lugares Antigos',
    cor: '#0097a7',
    modos: [
      {
        id: 'estradas', label: 'Estradas',
        placeholder: 'Buscar estrada por nome ou itinerário (ex.: Via, Jerusalem)…',
        exemplos: ['Via', 'Jerusalem']
      },
      {
        id: 'lugares', label: 'Lugares (Pleiades)',
        placeholder: 'Buscar lugar antigo por nome (ex.: Jerusalem, Sardes, Roma)…',
        exemplos: ['Jerusalem', 'Sardes', 'Roma']
      }
    ],
    introHtml: (state) => `<div class="fn-muted" style="margin-bottom:9px;">${esc(state.modo === 'lugares'
      ? 'Lugares do gazetteer Pleiades (CC BY 3.0), com a precisão da localização declarada por item. Quando há correspondência com um lugar bíblico conhecido, o nome aparece no cartão.'
      : 'Segmentos de estradas romanas do Itiner-e (CC BY). A certeza de cada segmento aparece no cartão: a maioria é conjecturada — reconstrução proposta, não fato comprovado. Esta é a aba de busca; a camada sobre o mapa é outra frente.')}</div>`,
    creditHtml: () => creditCardHtml(
      'Dados do módulo EstradasELugaresAntigos.ebapp: estradas do Itiner-e (CC BY), com a certeza de cada segmento preservada da fonte — segmento conjecturado ou hipotético não é fato; lugares do Pleiades (CC BY 3.0), com a precisão declarada por item.'),
    buscar: (modo, termo, limite, deslocamento) => (modo === 'lugares'
      ? lugaresAntigosBusca(termo, limite, deslocamento)
      : estradasBusca(termo, limite, deslocamento)),
    cartao: (item, modo) => {
      if (modo === 'lugares') {
        return {
          categoria: `Lugar antigo · precisão ${limpo(item.precisaoPt) || 'não informada'}`,
          titulo: limpo(item.titulo) || 'Lugar sem nome',
          linhas: [
            tem(item.lugarBiblicoNome) ? `Lugar bíblico correspondente: ${item.lugarBiblicoNome}` : '',
            limpo(item.tiposPt),
            tem(item.lat) && tem(item.lon) ? `Coordenadas: ${item.lat}, ${item.lon}` : ''
          ],
          rodape: 'Pleiades (CC BY 3.0).'
        };
      }
      const certeza = limpo(item.certezaPt) || 'não informada';
      const km = Number(item.comprimentoKm);
      return {
        cor: CERTEZA_COR[certeza] || '#0097a7',
        categoria: `${limpo(item.tipoPt) || 'Estrada'} · certeza: ${certeza}`,
        titulo: limpo(item.nome) || 'Segmento sem nome',
        linhas: [
          tem(item.itinerario) ? `Itinerário: ${item.itinerario}` : '',
          [Number.isFinite(km) && km > 0 ? `${km.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km` : '',
            anosRotulo(item.anoInicio, item.anoFim)].filter(Boolean).join(' · ')
        ],
        rodape: CERTEZA_EXPLICACAO[certeza] || 'Certeza do traçado conforme a fonte (Itiner-e, CC BY).'
      };
    },
    detalhe: (item, modo) => {
      if (modo === 'lugares') {
        return `<div class="fn-cat" style="color:#0097a7;">Lugar antigo · Pleiades</div>
          <div style="font-size:16px;font-weight:700;color:#0097a7;">${esc(limpo(item.titulo) || 'Lugar sem nome')}</div>
          ${dlHtml([
            ['Lugar bíblico correspondente', item.lugarBiblicoNome],
            ['Tipos', item.tiposPt],
            ['Precisão da localização', item.precisaoPt],
            ['Coordenadas', tem(item.lat) && tem(item.lon) ? `${item.lat}, ${item.lon}` : ''],
            ['Identificador Pleiades', item.pleiadesId],
            ['Endereço no Pleiades', item.uri]
          ])}
          <div class="fn-credit">Fonte: Pleiades (CC BY 3.0). A precisão indicada é a da fonte: “aproximada (grosseira)” não é ponto exato.</div>`;
      }
      const certeza = limpo(item.certezaPt) || 'não informada';
      const km = Number(item.comprimentoKm);
      const caixa = [item.minLat, item.minLon, item.maxLat, item.maxLon].every(tem)
        ? `latitude ${item.minLat} a ${item.maxLat}; longitude ${item.minLon} a ${item.maxLon}` : '';
      return `<div class="fn-cat" style="color:${CERTEZA_COR[certeza] || '#0097a7'};">${esc(limpo(item.tipoPt) || 'Estrada')} · certeza: ${esc(certeza)}</div>
        <div style="font-size:16px;font-weight:700;color:#0097a7;">${esc(limpo(item.nome) || 'Segmento sem nome')}</div>
        <div class="fn-warn" style="margin:10px 0;">${esc(CERTEZA_EXPLICACAO[certeza] || 'Certeza do traçado conforme a fonte.')}</div>
        ${dlHtml([
          ['Itinerário', item.itinerario],
          ['Comprimento do segmento', Number.isFinite(km) && km > 0 ? `${km.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km` : ''],
          ['Período de uso (fonte)', anosRotulo(item.anoInicio, item.anoFim)],
          ['Área do segmento', caixa]
        ])}
        <div class="fn-credit">Fonte: Itiner-e (CC BY). A certeza é por segmento: um itinerário pode misturar trechos certos e conjecturados.</div>`;
    },
    vazioDica: (modo, termo) => {
      if (!termo) return 'Nada neste módulo para mostrar.';
      return modo === 'lugares'
        ? `Nenhum lugar encontrado para “${termo}”. Os nomes estão na forma do Pleiades, em geral latina ou inglesa: tente “Jerusalem”, “Sardes” ou “Roma”.`
        : `Nenhuma estrada encontrada para “${termo}”. Tente um itinerário (“Via”) ou um nome de lugar na forma da fonte (“Jerusalem”).`;
    },
    rotuloTopo: (state) => {
      const label = state.modo === 'lugares' ? 'Lugares (Pleiades)' : 'Estradas';
      return state.termo.trim() ? `${label} · “${state.termo.trim()}”` : label;
    }
  });
}

/* ------------------------------------------------------------------ */
/* 5 — Léxicos da Natureza (UBS fauna / flora / realia)                */
/* ------------------------------------------------------------------ */

function ubsDados(item) {
  try {
    const d = typeof item.dados_json === 'string' ? JSON.parse(item.dados_json) : item.dados_json;
    return d && typeof d === 'object' ? d : {};
  } catch (err) {
    return {};
  }
}

function ubsSecaoHtml(secao) {
  const titulo = limpo(secao.titulo_pt) || limpo(secao.titulo_en);
  const subtitulo = limpo(secao.subtitulo_pt) || limpo(secao.subtitulo_en);
  const conjuntos = (Array.isArray(secao.conjuntos_linguisticos) ? secao.conjuntos_linguisticos : [])
    .map((c) => {
      const refs = (Array.isArray(c.referencias) ? c.referencias : []).map((r) => {
        if (r && r.livro_num && r.capitulo) {
          const rotulo = limpo(r.referencia_pt) || `${r.livro || ''} ${r.capitulo}:${r.versiculo || 1}`;
          return `<button type="button" class="app-open-ref-btn" data-fn-ref="${Number(r.livro_num)}.${Number(r.capitulo)}.${Number(r.versiculo) || 1}" title="Abrir na Bíblia">${esc(rotulo)}</button>`;
        }
        return '';
      }).filter(Boolean).join(' ');
      const lema = [limpo(c.lema), limpo(c.transliteracao) ? `(${c.transliteracao})` : '',
        limpo(c.lingua) ? `— ${c.lingua}` : ''].filter(Boolean).join(' ');
      if (!lema && !refs) return '';
      return `<div style="margin:6px 0;">${lema ? `<strong>${esc(lema)}</strong>` : ''}${refs ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px;">${refs}</div>` : ''}</div>`;
    }).join('');
  const paragrafos = (Array.isArray(secao.paragrafos) ? secao.paragrafos : [])
    .map((p) => {
      if (p && tem(p.pt)) return `<p style="margin:6px 0;line-height:1.65;">${esc(p.pt)}</p>`;
      if (p && tem(p.en)) {
        return `<p style="margin:6px 0;line-height:1.65;">${esc(p.en)}</p>
          <div class="fn-credit">Parágrafo no original em inglês: a fonte não traz a tradução dele.</div>`;
      }
      return '';
    }).join('');
  if (!titulo && !conjuntos && !paragrafos) return '';
  return `<div style="border-top:1px solid var(--border);padding:10px 0;">
    ${titulo ? `<h4 style="margin:0 0 4px;">${esc(titulo)}</h4>` : ''}
    ${subtitulo ? `<div class="fn-muted">${esc(subtitulo)}</div>` : ''}
    ${conjuntos}${paragrafos}
  </div>`;
}

export function renderLexicosUbsTab(container, opts = {}) {
  return mountBuscaTab(container, opts, {
    titulo: 'Léxicos da Natureza (UBS)',
    cor: '#1e9e3a',
    modos: [
      { id: 'fauna', label: 'Fauna', placeholder: 'Buscar animal pelo nome em português ou inglês (ex.: camaleão)…', exemplos: ['camaleão', 'ovelha'] },
      { id: 'flora', label: 'Flora', placeholder: 'Buscar planta pelo nome em português ou inglês (ex.: oliveira)…', exemplos: ['oliveira', 'figueira'] },
      { id: 'realia', label: 'Realia (objetos e costumes)', placeholder: 'Buscar objeto ou costume (ex.: vinho)…', exemplos: ['vinho', 'altar'] }
    ],
    introHtml: () => `<div class="fn-muted" style="margin-bottom:9px;">Léxicos temáticos da UBS (fauna, flora e realia): verbetes com os termos hebraicos/gregos, as passagens onde aparecem e a discussão de identificação. O português é o da UBS, não necessariamente a forma da ARC; as referências abrem na Bíblia pela regra do painel.</div>`,
    creditHtml: () => creditCardHtml(
      'Dados do módulo UBSOpenLicense.ebapp — léxicos temáticos UBS sob CC BY-SA. Português oficial da UBS (não necessariamente a forma da ARC); título em inglês mantido como referência da fonte. As imagens referenciadas pela fonte não entram nesta tela.'),
    buscar: async (colecao, termo, limite, deslocamento) => {
      // O serviço devolve só a página (sem total): pede um a mais para
      // saber se há próxima página sem inventar contagem.
      const rows = await ubsTematicoBusca(colecao, termo, limite + 1, deslocamento);
      const items = Array.isArray(rows) ? rows : [];
      return { total: null, items: items.slice(0, limite), hasMore: items.length > limite };
    },
    cartao: (item, modo) => {
      const d = ubsDados(item);
      return {
        categoria: `${{ fauna: 'Fauna', flora: 'Flora', realia: 'Realia' }[modo] || 'UBS'} · verbete ${limpo(item.chave)}`,
        titulo: limpo(item.titulo_pt) || limpo(d.titulo_pt) || 'Verbete sem título',
        linhas: [tem(d.titulo_en) ? `Na fonte (inglês): ${d.titulo_en}` : '']
      };
    },
    detalhe: (item, modo) => {
      const d = ubsDados(item);
      const indice = (Array.isArray(d.indice) ? d.indice : [])
        .map((i) => limpo(i && (i.descricao_pt || i.descricao_en))).filter(Boolean);
      const secoes = (Array.isArray(d.secoes) ? d.secoes : []).map(ubsSecaoHtml).join('');
      return `<div class="fn-cat" style="color:#1e9e3a;">${esc({ fauna: 'Fauna', flora: 'Flora', realia: 'Realia' }[modo] || 'UBS')} · verbete ${esc(limpo(item.chave))}</div>
        <div style="font-size:16px;font-weight:700;color:#1e9e3a;">${esc(limpo(item.titulo_pt) || limpo(d.titulo_pt) || 'Verbete sem título')}</div>
        ${tem(d.titulo_en) ? `<div class="fn-muted">Na fonte (inglês): ${esc(d.titulo_en)}</div>` : ''}
        ${indice.length ? `<h4 style="margin:12px 0 4px;">Neste verbete</h4><ul style="margin:0;padding-left:18px;line-height:1.6;">${indice.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}
        ${secoes || '<div class="fn-muted" style="margin-top:10px;">Este verbete é só de sumário/introdução na fonte, sem discussão própria.</div>'}
        <div class="fn-credit" style="margin-top:10px;">UBS Open License (CC BY-SA); português da UBS, não necessariamente a forma da ARC.</div>`;
    },
    vazioDica: (modo, termo) => (termo
      ? `Nenhum verbete encontrado para “${termo}” nesta coleção. Tente o nome em português ou em inglês, ou deixe a busca vazia para navegar pelos verbetes.`
      : 'Nenhum verbete nesta coleção.'),
    rotuloTopo: (state) => {
      const label = { fauna: 'Fauna (UBS)', flora: 'Flora (UBS)', realia: 'Realia (UBS)' }[state.modo] || 'UBS';
      return state.termo.trim() ? `${label} · “${state.termo.trim()}”` : label;
    }
  });
}

/* ------------------------------------------------------------------ */
/* 4 — Christian Pure (conjuntos com rótulo de modelo e licença)       */
/* ------------------------------------------------------------------ */

const CP_CONJUNTOS = [
  { id: 'eventos_naturais', label: 'Eventos naturais' },
  { id: 'autoria_livros', label: 'Autoria dos livros' },
  { id: 'frases', label: 'Frases conferidas' },
  { id: 'copias_nt', label: 'Cópias do NT' },
  { id: 'monte_sinai', label: 'Monte Sinai' },
  { id: 'datas_pascoa', label: 'Datas da Páscoa' }
];
const CP_TABELA_LABEL = {
  eventos: 'Eventos', fontes: 'Fontes', candidatos_sismicos: 'Candidatos sísmicos',
  visibilidade_eclipses: 'Visibilidade de eclipses', contagens_eclipses: 'Contagens de eclipses',
  registro_de_graus: 'Registro de graus', lugares_acrescentados: 'Lugares acrescentados',
  livros: 'Livros', frases: 'Frases', manuscritos: 'Manuscritos', picos: 'Picos propostos', anos: 'Anos'
};

function cpValorTexto(v) {
  if (v == null) return '';
  if (typeof v === 'boolean') return v ? 'sim' : 'não';
  if (typeof v === 'number') return Number.isInteger(v) ? formatIntBr(v) : String(v).replace('.', ',');
  return limpo(v);
}

function cpRegistroTitulo(colunas, registro) {
  const preferida = colunas.findIndex((c) => /^(evento|livro|frase|nome|manuscrito|ano)/i.test(limpo(c.rotulo)));
  const idx = preferida >= 0 ? preferida : Math.min(1, colunas.length - 1);
  return cpValorTexto(registro[idx]) || 'Registro';
}

export function renderChristianPureTab(container, opts = {}) {
  if (!container) return () => {};
  ensureVisualStudioStyles();
  ensureStyles();
  const {
    docked = false,
    registerTopControls = null,
    syncTopControls = null
  } = opts || {};

  const state = {
    conjunto: CP_CONJUNTOS[0].id,
    tabela: '',
    termo: '',
    shown: PAGE,
    loading: true,
    error: null
  };
  const cache = new Map(); // chave -> conjunto já lido do módulo
  let destroyed = false;
  let requestSeq = 0;
  let debounce = null;

  const conjuntoLabel = () => (CP_CONJUNTOS.find((c) => c.id === state.conjunto) || {}).label || 'Christian Pure';
  const dados = () => cache.get(state.conjunto) || null;
  const tabelas = () => {
    const d = dados();
    return d && d.tabelas && typeof d.tabelas === 'object' ? d.tabelas : {};
  };
  const tabelaAtual = () => {
    const t = tabelas();
    if (state.tabela && t[state.tabela]) return state.tabela;
    const nomes = Object.keys(t);
    return nomes.find((n) => (t[n].registros || []).length) || nomes[0] || '';
  };

  function notifyTop(rebuild = true) {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown: rebuild });
    }
  }

  function controlsHtml() {
    const t = tabelas();
    const atual = tabelaAtual();
    const chipsTabelas = Object.keys(t).length > 1
      ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
          ${Object.keys(t).map((nome) => `<button type="button" class="vs-chip-btn${nome === atual ? ' is-active' : ''}" data-cp-tabela="${esc(nome)}">${esc(CP_TABELA_LABEL[nome] || nome)} (${formatIntBr((t[nome].registros || []).length)})</button>`).join('')}
        </div>`
      : '';
    return `<section class="vs-card">
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
        ${CP_CONJUNTOS.map((c) => `<button type="button" class="vs-chip-btn${c.id === state.conjunto ? ' is-active' : ''}" data-cp-conjunto="${esc(c.id)}">${esc(c.label)}</button>`).join('')}
      </div>
      <input type="search" class="fn-search" data-cp-search="1"
        placeholder="Buscar dentro de ${esc(conjuntoLabel())}…"
        value="${esc(state.termo)}" autocomplete="off" aria-label="Buscar em Christian Pure">
      ${chipsTabelas}
    </section>`;
  }

  function bindControls(root) {
    root.querySelectorAll('[data-cp-conjunto]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-cp-conjunto') || CP_CONJUNTOS[0].id;
        if (next === state.conjunto) return;
        state.conjunto = next;
        state.tabela = '';
        state.termo = '';
        state.shown = PAGE;
        renderControlsSlot();
        load();
        notifyTop(true);
      });
    });
    root.querySelectorAll('[data-cp-tabela]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tabela = btn.getAttribute('data-cp-tabela') || '';
        state.shown = PAGE;
        renderControlsSlot();
        renderResults();
        notifyTop(true);
      });
    });
    const input = root.querySelector('[data-cp-search]');
    if (input) {
      input.addEventListener('input', () => {
        state.termo = input.value;
        if (debounce) clearTimeout(debounce);
        debounce = setTimeout(() => { state.shown = PAGE; renderResults(true); }, 250);
      });
    }
  }

  function filtrados() {
    const t = tabelas()[tabelaAtual()];
    const registros = t && Array.isArray(t.registros) ? t.registros : [];
    const termo = state.termo.trim().toLowerCase();
    if (!termo) return registros;
    return registros.filter((r) => (Array.isArray(r) ? r : [r])
      .some((v) => cpValorTexto(v).toLowerCase().includes(termo)));
  }

  function registroHtml(colunas, registro) {
    const titulo = cpRegistroTitulo(colunas, registro);
    const pares = colunas
      .map((c, i) => [limpo(c.rotulo) || `Campo ${i + 1}`, cpValorTexto(registro[i])])
      .filter(([, v]) => tem(v));
    const resumo = pares
      .filter(([k, v]) => v !== titulo && !/^id/i.test(k) && v.length <= 90)
      .slice(0, 3)
      .map(([k, v]) => `${k}: ${v}`)
      .join(' · ');
    return `<details class="fn-details fn-card-btn" style="border-left:4px solid #7b2cbf;cursor:default;">
      <summary>
        <span class="fn-cat" style="color:#7b2cbf;">${esc(CP_TABELA_LABEL[tabelaAtual()] || tabelaAtual())}</span>
        <strong style="display:block;margin-top:3px;">${esc(titulo)}</strong>
        ${resumo ? `<span class="fn-muted" style="display:block;margin-top:3px;">${esc(resumo)}</span>` : ''}
        <span class="fn-credit" style="display:block;margin-top:5px;">Toque para ver todos os campos</span>
      </summary>
      ${dlHtml(pares)}
    </details>`;
  }

  function resultsHtml() {
    if (state.loading) {
      return `<section class="vs-card"><div class="vs-card-head"><span class="vs-card-title">Christian Pure — ${esc(conjuntoLabel())}</span></div>
        <div class="fn-muted">Lendo o conjunto do módulo instalado no tablet…</div></section>`;
    }
    if (state.error || !dados()) {
      return `<section class="vs-card"><div class="vs-card-head"><span class="vs-card-title">Christian Pure — ${esc(conjuntoLabel())}</span></div>
        <div class="fn-warn">${esc(state.error || 'Não foi possível ler este conjunto do módulo.')}</div>
        <div style="margin-top:10px;"><button type="button" class="vs-chip-btn" data-cp-retry="1">Tentar de novo</button></div></section>`;
    }
    const d = dados();
    const t = tabelas()[tabelaAtual()] || { colunas: [], registros: [] };
    const colunas = Array.isArray(t.colunas) ? t.colunas : [];
    const lista = filtrados();
    const mostrados = lista.slice(0, state.shown);
    const contagens = d.contagens && typeof d.contagens === 'object'
      ? Object.entries(d.contagens)
        .filter(([, v]) => typeof v === 'number')
        .map(([k, v]) => `<span class="vs-q-badge" style="background:var(--bg-surface);border:1px solid #7b2cbf;color:var(--text-main);">${esc(k.replace(/_/g, ' '))}: ${formatIntBr(v)}</span>`)
        .join(' ')
      : '';
    const corpo = !lista.length
      ? `<div class="fn-muted">${state.termo.trim()
        ? `Nada encontrado para “${esc(state.termo.trim())}” nesta tabela. Limpe a busca ou troque de tabela/conjunto nos controles.`
        : 'Esta tabela está vazia na fonte (nenhum registro) — declarado, sem preenchimento inventado.'}</div>`
      : `<div class="fn-grid">${mostrados.map((r) => registroHtml(colunas, Array.isArray(r) ? r : [r])).join('')}</div>
        ${lista.length > mostrados.length
          ? buildAutoLoadSentinelHtml({ attrs: 'data-cp-more="1"', text: `Carregando mais (${formatIntBr(mostrados.length)} de ${formatIntBr(lista.length)})…` })
          : ''}`;
    return `<section class="vs-card">
      <div class="vs-card-head">
        <span class="vs-card-title">${esc(limpo(d.titulo) || `Christian Pure — ${conjuntoLabel()}`)}</span>
        <span class="fn-muted">${formatIntBr(lista.length)} registro(s)${state.termo.trim() ? ` para “${esc(state.termo.trim())}”` : ''} — mostrando ${formatIntBr(mostrados.length)}</span>
      </div>
      ${tem(d.rotulo_modelo) ? `<div class="fn-warn" style="margin-bottom:9px;"><strong>Rótulo do modelo/inferência:</strong> ${esc(d.rotulo_modelo)}</div>` : ''}
      ${contagens ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:9px;">${contagens}</div>` : ''}
      ${tem(d.notas) ? `<div class="fn-muted" style="margin-bottom:9px;">${esc(d.notas)}</div>` : ''}
      ${corpo}
    </section>
    ${creditCardHtml(`Licença deste conjunto: <strong>${esc(limpo(d.licenca) || 'não informada na fonte')}</strong>. Créditos: ${esc(limpo(d.creditos) || 'Christian Pure, Bible Data.')} O rótulo de modelo/inferência acima faz parte dos dados: avaliação, hipótese ou cálculo da fonte não é fato assentado.`)}`;
  }

  function renderResults(preserveScroll = false) {
    if (destroyed) return;
    const host = container.querySelector('[data-cp-results]');
    if (!host) return;
    const scrollTop = preserveScroll ? container.scrollTop : null;
    host.innerHTML = resultsHtml();
    if (scrollTop != null) container.scrollTop = scrollTop;
    host.querySelector('[data-cp-retry]')?.addEventListener('click', () => {
      cache.delete(state.conjunto);
      load();
    });
    bindAutoLoadSentinel(host, '[data-cp-more]', () => {
      state.shown += PAGE;
      renderResults(true);
    });
  }

  function renderControlsSlot() {
    if (destroyed || docked) return;
    const slot = container.querySelector('[data-cp-controls]');
    if (!slot) return;
    slot.innerHTML = controlsHtml();
    bindControls(slot);
  }

  async function load() {
    const seq = ++requestSeq;
    if (cache.has(state.conjunto)) {
      state.loading = false;
      state.error = null;
      renderControlsSlot();
      renderResults();
      notifyTop(false);
      return;
    }
    state.loading = true;
    state.error = null;
    renderResults();
    try {
      const d = await christianPureConjunto(state.conjunto);
      if (destroyed || seq !== requestSeq) return;
      if (!d || typeof d !== 'object') throw new Error('O conjunto veio vazio do módulo instalado.');
      cache.set(state.conjunto, d);
      state.loading = false;
      renderControlsSlot();
      renderResults();
      notifyTop(true);
    } catch (err) {
      if (destroyed || seq !== requestSeq) return;
      state.loading = false;
      state.error = erroSeguro(err);
      renderResults();
      notifyTop(false);
    }
  }

  container.setAttribute('data-ai-no-translate', '1');
  container.innerHTML = `${docked ? '' : '<div data-cp-controls="1"></div>'}<div data-cp-results="1"></div>`;
  renderControlsSlot();

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => conjuntoLabel(),
      hasDot: () => Boolean(state.termo.trim() || state.conjunto !== CP_CONJUNTOS[0].id),
      buildHtml: () => controlsHtml(),
      bind: (slotEl) => bindControls(slotEl),
      onRefresh: () => { cache.delete(state.conjunto); load(); }
    });
  }

  load();
  return () => {
    destroyed = true;
    if (debounce) clearTimeout(debounce);
  };
}

// FIM visual-studio-fontes-novas.js

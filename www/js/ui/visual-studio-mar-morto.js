/**
 * Estúdio Visual → Mar Morto (ponto 11, item 7, 18/12/2026): todos os
 * Manuscritos do Mar Morto do módulo MarMorto.ebapp (ETCBC/CACCHT DSS
 * 2.0.5, CC BY-NC 4.0 — uso não comercial, licença na tela), sem poda:
 * 1.001 registros de rolo e 500.995 palavras. Trechos bíblicos
 * alinhados por versículo à ARC com botão para abrir na Bíblia pela
 * regra do painel, sem popup; sectários com glosa pt-BR e tradução
 * fluente preliminar marcada como tradução do fragmento, nunca ARC.
 * Sem fotografias (o dataset não contém; IAA sem licença conferida).
 */

import { escapeHtml, formatIntBr, ensureVisualStudioStyles } from './visual-studio-renderers.js';
import {
  loadMarMortoIndice, loadMarMortoRolo, clearMarMortoCache, marMortoSearchKey
} from '../formats/mar-morto-service.js';
import { CANON_BOOKS } from '../core/canon.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel } from '../core/auto-load-more.js';

const TIPO_LABEL = {
  biblico: 'Rolo bíblico',
  sectario: 'Não bíblico / sectário',
  misto: 'Misto'
};
const RELACAO_LABEL = {
  'identica-ao-tm': 'consonantes idênticas ao Texto Massorético',
  'fragmento-compativel-com-o-tm': 'fragmento compatível com o Texto Massorético',
  'divergente-ou-incompleto-em-relacao-ao-tm': 'divergente ou incompleto em relação ao Texto Massorético'
};
const PAGE = 60;

function livroIdDe(nome) {
  const key = marMortoSearchKey(nome);
  const livro = CANON_BOOKS.find((b) => marMortoSearchKey(b.name) === key);
  return livro ? livro.id : 0;
}

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-mar-morto-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-mar-morto-styles';
  style.textContent = `
    .mm-muted { color: var(--text-muted, #626d7a); font-size: 12.5px; line-height: 1.5; }
    .mm-search { width: 100%; box-sizing: border-box; min-height: 44px; padding: 9px 12px; border-radius: 999px;
      border: 1px solid var(--border, rgba(0,0,0,.18)); background: var(--bg-app, #f7f5f0);
      color: var(--text-main, #1f242b); font-size: 13.5px; font-family: inherit; }
    .mm-rtl { direction: rtl; text-align: right; font-size: 16.5px; line-height: 1.85;
      overflow-wrap: anywhere; unicode-bidi: plaintext; }
    .mm-trecho { border-top: 1px solid var(--border, rgba(0,0,0,.09)); padding: 9px 2px; }
    .mm-trecho:first-of-type { border-top: 0; }
    .mm-arc { font-style: italic; font-size: 13.5px; line-height: 1.6; color: var(--text-muted, #626d7a); }
    .mm-credit { font-size: 12px; color: var(--text-muted, #626d7a); line-height: 1.55; overflow-wrap: anywhere; }
  `;
  document.head.appendChild(style);
}

function erroPt(err) {
  const msg = String((err && err.message) || '').trim();
  if (!msg || /failed to fetch|networkerror|load failed|typeerror|syntaxerror/i.test(msg)) {
    return 'Não foi possível ler o módulo MarMorto.ebapp instalado no tablet. Confira se o arquivo está em EstudoBiblico/Download e toque em Tentar de novo.';
  }
  return msg;
}

function creditHtml() {
  return `<section class="vs-card"><div class="vs-card-title">Fonte e licença</div>
    <div class="mm-credit">Dados: ETCBC/CACCHT Dead Sea Scrolls dataset 2.0.5 — transcrições e morfologia de Martin G. Abegg Jr. (principalmente DJD), conversão Jacobs/Naaijer/Roorda. Licença CC BY-NC 4.0: uso não comercial, com atribuição; glosa e tradução pt-BR são adaptação indicada. Sem fotografias: o dataset não contém imagens e as da Autoridade de Antiguidades de Israel não têm licença conferida.</div></section>`;
}

function searchControlsHtml(state) {
  const filtro = (id, label) => `<button type="button" class="vs-chip-btn${state.tipo === id ? ' is-active' : ''}" data-mm-tipo="${id}">${label}</button>`;
  return `<section class="vs-card">
    <input type="search" class="mm-search" data-mm-search="1"
      placeholder="Buscar rolo (ex.: 1QS, Isaías, Regra, CD, 4Q)…"
      value="${escapeHtml(state.query)}" autocomplete="off">
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
      ${filtro('', 'Todos')}${filtro('biblico', 'Bíblicos')}${filtro('sectario', 'Não bíblicos')}${filtro('misto', 'Mistos')}
    </div>
  </section>`;
}

function listHtml(banco, state) {
  const key = marMortoSearchKey(state.query);
  const list = banco.rolos.filter((r) => (!state.tipo || r.tipo === state.tipo)
    && (!key || marMortoSearchKey(`${r.id} ${r.nomePt} ${r.referenciaBiblica || ''}`).includes(key)));
  const shown = list.slice(0, state.listShown);
  const cor = '#8a6d3b';
  return `<section class="vs-card">
    <div class="vs-card-head">
      <span class="vs-card-title">${formatIntBr(list.length)} ${list.length === 1 ? 'rolo' : 'rolos'}</span>
      <span style="color:var(--text-muted);">toque num rolo para abrir</span>
    </div>
    <div class="mm-muted">Dataset inteiro, sem poda: 1.001 registros, 500.995 palavras, transcrição com marcas crítico-textuais e morfologia. Trechos bíblicos alinhados à ARC; sectários com glosa pt-BR palavra a palavra. Uso não comercial (CC BY-NC 4.0).</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(255px,1fr));gap:9px;">
    ${shown.map((r) => `
      <button type="button" data-mm-open="${escapeHtml(r.chave)}"
        style="text-align:left;cursor:pointer;font-family:inherit;color:inherit;padding:12px;border-radius:10px;border:1px solid var(--border);border-left:4px solid ${cor};background:var(--bg-app);display:flex;flex-direction:column;gap:5px;">
        <span style="font-size:12px;font-weight:700;text-transform:uppercase;color:${cor};">${escapeHtml(TIPO_LABEL[r.tipo] || r.tipo || 'Rolo')}${r.lingua ? ` · ${escapeHtml(r.lingua)}` : ''}</span>
        <strong>${escapeHtml(r.nomePt || r.id)}</strong>
        <span class="mm-muted" style="margin-top:auto;">${formatIntBr(r.totalPalavras || 0)} ${(r.totalPalavras || 0) === 1 ? 'palavra' : 'palavras'} • ${formatIntBr(r.totalTrechos || 0)} ${(r.totalTrechos || 0) === 1 ? 'trecho' : 'trechos'}</span>
      </button>`).join('') || '<div class="mm-muted">Nenhum rolo encontrado para esta busca.</div>'}
    </div>
    ${list.length > shown.length ? buildAutoLoadSentinelHtml({ attrs: 'data-mm-more-list="1"', text: `Carregando mais rolos (${formatIntBr(list.length - shown.length)} restantes)…` }) : ''}
  </section>
  ${creditHtml()}`;
}

function trechoHtml(t) {
  const livroId = t.livro ? livroIdDe(t.livro) : 0;
  const marcas = t.marcas && typeof t.marcas === 'object'
    ? Object.entries(t.marcas).filter(([, n]) => n).map(([k, n]) => `${k}: ${n}`).join(' • ')
    : '';
  return `<div class="mm-trecho">
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
      ${livroId && t.capitulo ? `<button type="button" class="app-open-ref-btn" data-mm-ref="${livroId}.${Number(t.capitulo)}.${Number(t.versiculo) || 1}" title="Abrir na Bíblia">${escapeHtml(t.refArc || t.ref || '')}</button>`
        : `<strong>${escapeHtml(t.ref || '')}</strong>`}
      ${t.relacaoTM ? `<span class="mm-muted">${escapeHtml(RELACAO_LABEL[t.relacaoTM] || t.relacaoTM)}</span>` : ''}
      ${t.versificacaoDivergente ? '<span class="mm-muted">versificação TM × ARC divergente (referência já convertida)</span>' : ''}
    </div>
    <div class="mm-rtl">${escapeHtml(t.original || '')}</div>
    ${t.traducaoFluentePt ? `<div><strong>Tradução do fragmento:</strong> ${escapeHtml(t.traducaoFluentePt)}</div>` : ''}
    ${t.tipoTraducao === 'arc-referencia-alinhada' && t.traducaoPt
      ? `<div class="mm-arc">ARC (referência alinhada): “${escapeHtml(t.traducaoPt)}”</div>`
      : (t.glosaPt ? `<div class="mm-muted">Glosa pt-BR palavra a palavra: ${escapeHtml(t.glosaPt)}</div>` : '')}
    ${marcas ? `<div class="mm-muted">Marcas crítico-textuais — ${escapeHtml(marcas)}</div>` : ''}
  </div>`;
}

function detailHtml(rolo, state) {
  const trechos = Array.isArray(rolo.trechos) ? rolo.trechos : [];
  const shown = trechos.slice(0, state.trechoShown);
  return `<section class="vs-card">
      <div class="vs-card-head">
        <span class="vs-card-title">${escapeHtml(rolo.nomePt || rolo.id)}</span>
        <button type="button" class="vs-chip-btn" data-mm-back="1">Voltar à lista</button>
      </div>
      <div class="mm-muted">${escapeHtml(TIPO_LABEL[rolo.tipo] || '')}${rolo.lingua ? ` • ${escapeHtml(rolo.lingua)}` : ''} • ${formatIntBr(rolo.totalPalavras || 0)} ${(rolo.totalPalavras || 0) === 1 ? 'palavra' : 'palavras'} • ${formatIntBr(trechos.length)} ${trechos.length === 1 ? 'trecho' : 'trechos'}. [letra] = reconstruído; ponto sobre a letra = leitura incerta.</div>
    </section>
    <section class="vs-card">
      ${shown.map(trechoHtml).join('') || '<div class="mm-muted">Sem trechos neste rolo.</div>'}
      ${trechos.length > shown.length ? buildAutoLoadSentinelHtml({ attrs: 'data-mm-more-trechos="1"', text: `Carregando mais trechos (${formatIntBr(trechos.length - shown.length)} restantes)…` }) : ''}
    </section>
    ${creditHtml()}`;
}

export function renderMarMortoTab(container, opts = {}) {
  if (!container) return () => {};
  ensureVisualStudioStyles();
  ensureStyles();
  const {
    onNavigateVerse = null,
    docked = false,
    registerTopControls = null,
    syncTopControls = null
  } = opts || {};
  const state = { query: '', tipo: '', selectedChave: '', listShown: PAGE, trechoShown: PAGE };
  let destroyed = false;
  let banco = null;
  let rolo = null;
  let loadError = null;
  let loading = true;

  function notifyTopControls() {
    if (docked && typeof syncTopControls === 'function') syncTopControls({ rebuildDropdown: true });
  }

  function bindSearch(root) {
    const input = root.querySelector('[data-mm-search]');
    if (input) {
      input.addEventListener('input', () => {
        state.query = input.value;
        state.selectedChave = '';
        rolo = null;
        state.listShown = PAGE;
        render();
      });
    }
    root.querySelectorAll('[data-mm-tipo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tipo = btn.getAttribute('data-mm-tipo') || '';
        state.selectedChave = '';
        rolo = null;
        state.listShown = PAGE;
        render();
        notifyTopControls();
      });
    });
  }

  function render() {
    if (destroyed) return;
    container.setAttribute('data-ai-no-translate', '1');
    if (loading) {
      container.innerHTML = `<section class="vs-card"><div class="vs-card-title">Manuscritos do Mar Morto</div>
        <div class="mm-muted">Carregando o índice de rolos…</div></section>`;
      return;
    }
    if (loadError || !banco) {
      container.innerHTML = `<section class="vs-card"><div class="vs-card-title">Módulo não instalado</div>
        <div class="mm-muted">${escapeHtml(erroPt(loadError))}</div>
        <div><button type="button" class="vs-chip-btn" data-mm-retry="1">Tentar de novo</button></div></section>`;
      container.querySelector('[data-mm-retry]')?.addEventListener('click', () => load());
      return;
    }
    container.innerHTML = `
      ${docked ? '' : searchControlsHtml(state)}
      ${state.selectedChave
        ? (rolo ? detailHtml(rolo, state)
          : '<section class="vs-card"><div class="mm-muted">Carregando o rolo…</div></section>')
        : listHtml(banco, state)}`;
    bindSearch(container);
    container.querySelectorAll('[data-mm-open]').forEach((btn) => {
      btn.addEventListener('click', () => openRolo(btn.getAttribute('data-mm-open') || ''));
    });
    container.querySelector('[data-mm-back]')?.addEventListener('click', () => {
      state.selectedChave = '';
      rolo = null;
      render();
      notifyTopControls();
    });
    bindAutoLoadSentinel(container, '[data-mm-more-list]', () => {
      const scrollTop = container.scrollTop;
      state.listShown += PAGE;
      render();
      container.scrollTop = scrollTop;
    });
    bindAutoLoadSentinel(container, '[data-mm-more-trechos]', () => {
      const scrollTop = container.scrollTop;
      state.trechoShown += PAGE;
      render();
      container.scrollTop = scrollTop;
    });
    container.querySelectorAll('[data-mm-ref]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = String(btn.getAttribute('data-mm-ref') || '').split('.').map(Number);
        if (book && chapter && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  function openRolo(chave) {
    state.selectedChave = chave;
    state.trechoShown = PAGE;
    rolo = null;
    render();
    notifyTopControls();
    loadMarMortoRolo(chave)
      .then((value) => {
        if (destroyed || state.selectedChave !== chave) return;
        rolo = value;
        render();
        notifyTopControls();
      })
      .catch((err) => {
        if (destroyed) return;
        loadError = err;
        render();
      });
  }

  function load() {
    loading = true;
    loadError = null;
    render();
    loadMarMortoIndice()
      .then((value) => {
        if (destroyed) return;
        banco = value;
        loading = false;
        render();
        notifyTopControls();
      })
      .catch((err) => {
        if (destroyed) return;
        loading = false;
        loadError = err;
        render();
        notifyTopControls();
      });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        if (rolo) return rolo.nomePt || rolo.id;
        return state.query.trim() ? `"${state.query.trim()}"` : '1.001 rolos';
      },
      hasDot: () => Boolean(state.query.trim() || state.tipo || state.selectedChave),
      buildHtml: () => (loading
        ? '<section class="vs-card"><div class="mm-muted">Carregando o índice…</div></section>'
        : (loadError || !banco)
          ? `<section class="vs-card"><div class="mm-muted">${escapeHtml(erroPt(loadError))}</div>
              <div><button type="button" class="vs-chip-btn" data-mm-retry="1">Tentar de novo</button></div></section>`
          : searchControlsHtml(state)),
      bind: (slotEl) => {
        slotEl.querySelector('[data-mm-retry]')?.addEventListener('click', () => {
          clearMarMortoCache();
          load();
        });
        bindSearch(slotEl);
      }
    });
  }

  load();
  return () => { destroyed = true; };
}

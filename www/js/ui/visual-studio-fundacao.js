/**
 * Estúdio Visual → Fundação (Família 1 das 70 ferramentas, 19/12/2026):
 * Grafo de Conhecimento, Concordância da Biblioteca e Sentido e Citação
 * (Busca por Sentido + Citação Disfarçada unidas, 19/12/2026). Reaproveita Referências Cruzadas, Pessoas
 * (Theographic), Catena, Notas, Nave e a busca de texto da Biblioteca;
 * o índice semântico da ARC vive no módulo FundacaoSemantica.ebapp.
 * Selo em tudo: Fato / Inferência / Modelo, com a prova visível.
 * Sem popup das quatro áreas: versículo abre pelo onNavigateVerse.
 */
import { CANON_BOOKS, getBookMeta, formatReference, getChapterMaxVerse } from '../core/canon.js';
import { store } from '../core/store.js';
import { mountEbAppGate } from './ebapp-gate.js';
import {
  loadFundacaoSemantica, clearFundacaoSemanticaCache, searchSemantic,
  identifyCitation, arcVerseText, referenceSearchForms,
  classifyLibrarySnippet, loadGraphPersonal, saveGraphPersonal,
  loadConfirmedCitations, saveConfirmedCitations, tokenizeFundacao
} from '../formats/fundacao-service.js';
import { getXrefsForVerse } from '../formats/xref-service.js';
import { getPeopleForVerse, searchPeople } from '../formats/people-service.js';
import { getCatenaPage } from '../formats/catena-service.js';
import { listAllExegesisNotes, saveExegesisNote } from '../formats/verse-user-data.js';
import { getDataPackageRecords } from '../formats/data-packages-service.js';
import { queryLibraryBooks, getLibrarySummary } from '../formats/library-service.js';
import { searchPdfText, getPdfGlobalCacheSummary, indexPdfBookForSearchWithControls } from '../formats/library-pdf-ocr-service.js';
import { searchEnrichedLibraryBooks } from '../formats/library-study-service.js';
import { searchAcrossCommentaries } from '../formats/commentary-search.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel } from '../core/auto-load-more.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  createVerseTextLoader
} from './comparison-version-picker.js';

// Versão de comparação escolhível (lote A18b; regra do Fabio:
// comparação nunca é a ARC fixa). O índice semântico continua sendo
// o da ARC por construção — isso é declarado na tela como prova —
// mas o texto exibido ao lado de cada passagem é o da versão que o
// usuário escolher (qualquer Bíblia instalada; padrão = leitura).
// Sem texto na versão escolhida, cai para o texto do índice,
// rotulado como ARC (índice), nunca disfarçado de outra versão.
function makeComparisonText(scopeKey, state, render) {
  const loader = createVerseTextLoader({
    getPath: () => state.cmpPath,
    onBatchReady: () => { if (!state.destroyedFlag) render(); }
  });
  return {
    loader,
    pickerHtml: () => renderComparisonBibleSelectHtml(scopeKey, { label: 'Versão de comparação' }),
    bindPicker: (root) => bindComparisonBibleSelect(root, scopeKey, (path) => {
      state.cmpPath = path;
      loader.clear();
      render();
    }),
    // { text, label } para exibir: versão escolhida quando lida;
    // senão o texto do índice ARC, rotulado como tal.
    display(b, c, v, arcText) {
      const chosen = state.cmpPath ? loader.textFor(b, c, v) : null;
      if (chosen) return { text: chosen, label: getComparisonBibleLabel(scopeKey) };
      return { text: arcText || '', label: 'ARC (índice)' };
    }
  };
}

// Preserva a rolagem do ancestral rolável (#vs-body) ao redesenhar
// com innerHTML — sem isso cada render jogava a tela para o topo.
function withPreservedScroll(container, paint) {
  let scroller = container;
  while (scroller && scroller !== document.body
    && !(scroller.scrollHeight > scroller.clientHeight + 4)) {
    scroller = scroller.parentElement;
  }
  const top = scroller ? scroller.scrollTop : 0;
  paint();
  if (scroller && top > 0) scroller.scrollTop = top;
}

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-fundacao-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-fundacao-styles';
  style.textContent = `
    .fd-wrap { display:flex; flex-direction:column; gap:12px; }
    .fd-muted { color:var(--text-muted,#626d7a); font-size:12.5px; line-height:1.45; }
    .fd-row { display:flex; gap:8px; flex-wrap:wrap; align-items:end; }
    .fd-field { display:flex; flex-direction:column; gap:4px; font-size:12px; font-weight:700; color:var(--text-muted,#626d7a); }
    .fd-input, .fd-area { border:1px solid var(--border,rgba(0,0,0,.16)); border-radius:10px;
      background:var(--bg-app,#f7f5f0); color:var(--text-main,#1f242b); padding:10px 12px;
      font:inherit; font-size:14px; width:100%; box-sizing:border-box; }
    .fd-area { min-height:92px; resize:vertical; }
    .fd-btn { border:1px solid var(--accent,#2561a0); background:var(--accent,#2561a0); color:var(--accent-text,#fff);
      border-radius:999px; padding:9px 16px; font:inherit; font-weight:800; cursor:pointer; }
    .fd-btn.ghost { background:transparent; color:var(--accent,#2561a0); }
    .fd-btn.small { padding:5px 11px; font-size:12.5px; min-height:36px; }
    .fd-btn:disabled { opacity:.55; cursor:default; }
    .fd-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(255px,1fr)); gap:9px; }
    .fd-card { border:1px solid var(--border,rgba(0,0,0,.11)); border-left:4px solid var(--accent,#2561a0);
      border-radius:10px; background:var(--bg-app,#f7f5f0); padding:12px; display:flex;
      flex-direction:column; gap:6px; text-align:left; color:var(--text-main,#1f242b); }
    .fd-card-head { display:flex; justify-content:space-between; gap:8px; align-items:baseline; }
    .fd-ref { font-weight:800; font-size:14px; }
    .fd-score { font-weight:800; color:var(--accent,#2561a0); font-variant-numeric:tabular-nums; white-space:nowrap; }
    .fd-verse { font-size:13.5px; line-height:1.5; }
    .fd-track { height:5px; border-radius:999px; background:rgba(128,128,128,.18); overflow:hidden; }
    .fd-fill { height:100%; border-radius:999px; background:var(--accent,#2561a0); }
    .fd-chip { border:1px solid var(--border,rgba(0,0,0,.18)); background:transparent; color:inherit;
      border-radius:999px; padding:4px 10px; font:inherit; font-size:12.5px; cursor:pointer; min-height:36px; }
    .fd-chip.is-active { background:var(--accent,#2561a0); border-color:var(--accent,#2561a0); color:var(--accent-text,#fff); font-weight:800; }
    .fd-group { border:1px solid var(--border,rgba(0,0,0,.11)); border-radius:10px;
      background:var(--bg-app,#f7f5f0); padding:0; }
    .fd-group > summary { cursor:pointer; padding:11px 12px; font-weight:800; font-size:13px;
      text-transform:uppercase; letter-spacing:.04em; list-style:none; display:flex;
      justify-content:space-between; gap:8px; }
    .fd-group > summary::-webkit-details-marker { display:none; }
    .fd-group-body { padding:0 12px 12px; display:flex; flex-direction:column; gap:8px; }
    .fd-edge { display:flex; gap:8px; align-items:baseline; width:100%; text-align:left; cursor:pointer;
      border:1px solid var(--border,rgba(0,0,0,.11)); border-radius:10px; background:transparent;
      color:var(--text-main,#1f242b); font:inherit; padding:9px 11px; }
    .fd-edge .rel { font-size:var(--fs-1,12px); font-weight:800; text-transform:uppercase; color:var(--accent,#2561a0); white-space:nowrap; }
    .fd-graph { width:100%; height:340px; border:1px solid var(--border,rgba(0,0,0,.11));
      border-radius:10px; background:var(--bg-app,#f7f5f0); touch-action:none; }
    .fd-snip { font-size:13px; line-height:1.5; }
    .fd-end { text-align:center; padding:10px 12px; }
    .fd-snip mark { background:rgba(37,97,160,.22); color:inherit; border-radius:3px; padding:0 2px; }
    /* Concordância da Biblioteca (escolha do Fabio, 19/12/2026):
       índice lateral Buscador/Indexador; Buscador em duas etapas e um
       botão, sem caixas competindo; Indexador como aprovado. */
    .fd-conc-rail { display:grid; grid-template-columns:230px minmax(0,1fr); gap:22px; align-items:start; }
    .fd-conc-nav { display:flex; flex-direction:column; gap:8px; position:sticky; top:8px; }
    .fd-conc-nav button { min-height:64px; text-align:left; border:1px solid var(--border,rgba(0,0,0,.14));
      border-radius:14px; background:var(--bg-surface,#fff); color:var(--text-main,#1f242b);
      padding:12px; cursor:pointer; font:inherit; font-size:16px; font-weight:700; }
    .fd-conc-nav button small { display:block; font-weight:400; opacity:.75; margin-top:3px; font-size:13px; }
    .fd-conc-nav button.is-active { background:var(--accent,#2561a0); border-color:var(--accent,#2561a0); color:var(--accent-text,#fff); }
    .fd-conc-ref { font-size:22px; font-weight:800; margin:2px 0 6px; }
    .fd-conc-verse { font-family:Georgia,serif; font-size:19px; line-height:1.65; margin:0 0 4px; }
    .fd-conc-seg { display:flex; background:rgba(128,128,128,.14); border-radius:999px; padding:5px; max-width:520px; margin:16px 0 8px; }
    .fd-conc-seg button { flex:1; min-height:48px; border:0; border-radius:999px; background:transparent;
      font:inherit; font-size:15.5px; font-weight:700; cursor:pointer; color:var(--text-muted,#626d7a); padding:8px 10px; }
    .fd-conc-seg button.is-active { background:var(--accent,#2561a0); color:var(--accent-text,#fff); }
    .fd-conc-link { background:none; border:0; color:var(--accent,#2561a0); font:inherit; font-size:15px;
      cursor:pointer; min-height:44px; padding:6px 4px; text-decoration:underline; text-underline-offset:3px; }
    .fd-conc-status { min-height:24px; color:var(--accent,#2561a0); font-weight:600; font-size:14px; margin:8px 0 0; }
    .fd-conc-divider { border:0; border-top:1px solid var(--border,rgba(0,0,0,.11)); margin:20px 0 8px; }
    .fd-conc-filters .fd-chip { min-height:44px; padding:8px 14px; font-size:14px; }
    .fd-conc-stats { display:grid; grid-template-columns:repeat(3,1fr); gap:10px; margin:12px 0; }
    .fd-conc-stat { border:1px solid var(--border,rgba(0,0,0,.11)); border-radius:14px; padding:14px;
      background:var(--bg-surface,#fff); }
    .fd-conc-num { font-size:28px; font-weight:800; font-variant-numeric:tabular-nums; }
    .fd-conc-bar { height:10px; background:rgba(128,128,128,.18); border-radius:99px; overflow:hidden; margin-top:12px; }
    .fd-conc-bar i { display:block; height:100%; background:var(--accent,#2561a0); }
    .fd-conc-kv { display:flex; justify-content:space-between; gap:12px;
      border-top:1px solid var(--border,rgba(0,0,0,.11)); padding:9px 0; font-size:14px; }
    .fd-conc-batch .fd-chip { min-height:44px; padding:8px 15px; font-size:15px; }
    .fd-conc-rail .fd-btn { min-height:44px; }
    @media (max-width:750px) {
      .fd-conc-rail { grid-template-columns:1fr; gap:14px; }
      .fd-conc-nav { flex-direction:row; position:static; }
      .fd-conc-nav button { flex:1; }
      .fd-conc-stats { grid-template-columns:1fr; }
    }
  `;
  document.head.appendChild(style);
}

const refLabel = (b, c, v) => `${getBookMeta(b).abbr} ${c}:${v}`;

function versePickerHtml(state, prefix) {
  const books = CANON_BOOKS.filter((b) => b.id <= 66)
    .map((b) => `<option value="${b.id}"${b.id === state.book ? ' selected' : ''}>${escapeHtml(b.name)}</option>`).join('');
  const meta = getBookMeta(state.book);
  const chapters = Array.from({ length: meta.chapters || 1 }, (_, i) => i + 1)
    .map((c) => `<option value="${c}"${c === state.chapter ? ' selected' : ''}>${c}</option>`).join('');
  const maxVerse = getChapterMaxVerse(state.book, state.chapter) || 1;
  const verses = Array.from({ length: maxVerse }, (_, i) => i + 1)
    .map((v) => `<option value="${v}"${v === state.verse ? ' selected' : ''}>${v}</option>`).join('');
  return `<div class="fd-row">
    <label class="fd-field">Livro<select class="vs-select" data-${prefix}-book="1">${books}</select></label>
    <label class="fd-field">Capítulo<select class="vs-select" data-${prefix}-chapter="1">${chapters}</select></label>
    <label class="fd-field">Versículo<select class="vs-select" data-${prefix}-verse="1">${verses}</select></label>
  </div>`;
}

function bindVersePicker(root, state, prefix, onChange) {
  root.querySelector(`[data-${prefix}-book]`)?.addEventListener('change', (ev) => {
    state.book = Number(ev.target.value) || 1; state.chapter = 1; state.verse = 1; onChange();
  });
  root.querySelector(`[data-${prefix}-chapter]`)?.addEventListener('change', (ev) => {
    state.chapter = Number(ev.target.value) || 1; state.verse = 1; onChange();
  });
  root.querySelector(`[data-${prefix}-verse]`)?.addEventListener('change', (ev) => {
    state.verse = Number(ev.target.value) || 1; onChange();
  });
}

function initialVerse(opts) {
  const cur = store.getState() || {};
  return {
    book: Number(opts.initialBook) || Number(cur.book) || 45,
    chapter: Number(opts.initialChapter) || Number(cur.chapter) || 3,
    verse: Number(opts.initialVerse) || Number(cur.verse) || 28
  };
}

function topControls(opts, label, controlsHtml, bindControls, onRefresh) {
  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => label(),
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh
    });
  }
}

// ---------- 3+4. Sentido e Citação (tela unida, pedido do Fabio 19/12/2026) ----------
// Busca por Sentido e Citação Disfarçada eram parecidas demais para duas
// abas: mesmo campo, mesmo índice, mesmos cartões. Uma tela só, dois modos:
// "Identificar citação" (trecho sem referência → candidatas com prova
// literal + semântica, cadeia, confirmar/descartar) e "Buscar por sentido"
// (ideia em PT/EN/ES → passagens ordenadas, escopos Bíblia/Comentários/
// Biblioteca). Texto e resultados de cada modo sobrevivem à troca de modo.

export function renderSentidoCitacaoTab(container, opts = {}) {
  if (!container) return () => {};
  ensureStyles();
  const state = {
    mode: opts.initialMode === 'citacao' ? 'citacao' : 'sentido',
    text: '', scope: 'biblia', busy: false,
    sentido: null, extra: null, citacao: null, error: '',
    visibleSentido: 20, visibleCitacao: 12,
    chains: {}, confirmed: loadConfirmedCitations(),
    cmpPath: getSelectedComparisonBiblePath('fundacao-sentido-citacao'),
    destroyedFlag: false
  };
  let destroyed = false;
  const cmp = makeComparisonText('fundacao-sentido-citacao', state, () => render());
  const isCitacao = () => state.mode === 'citacao';

  const controlsHtml = () => `
    <div class="fd-row" style="margin-bottom:8px;">
      ${[['citacao', 'Identificar citação'], ['sentido', 'Buscar por sentido']]
        .map(([id, label]) => `<button type="button" class="fd-chip${state.mode === id ? ' is-active' : ''}" data-fd-mode="${id}">${label}</button>`).join('')}
    </div>
    <div class="fd-field"><span>${isCitacao()
      ? 'Trecho sem referência (cole de um livro, comentário ou sermão)'
      : 'Buscar por sentido (português, inglês ou espanhol)'}</span>
      <textarea class="fd-area" data-fd-text="1" placeholder="${isCitacao()
        ? 'Ex.: o amor cobre uma multidão de pecados'
        : 'Ex.: Deus consola quem sofre injustamente'}">${escapeHtml(state.text)}</textarea></div>
    <div class="fd-row" style="margin-top:8px;">
      ${isCitacao() ? '' : [['biblia', 'Bíblia'], ['comentarios', 'Comentários'], ['biblioteca', 'Biblioteca']]
        .map(([id, label]) => `<button type="button" class="fd-chip${state.scope === id ? ' is-active' : ''}" data-fd-scope="${id}">${label}</button>`).join('')}
      <button type="button" class="fd-btn" data-fd-run="1" ${state.busy ? 'disabled' : ''}>${state.busy
        ? (isCitacao() ? 'Identificando…' : 'Buscando…')
        : (isCitacao() ? 'Identificar citação' : 'Buscar por sentido')}</button>
    </div>
    ${cmp.pickerHtml()}`;

  // Clique explícito numa opção da caixa (modo, escopo, buscar) tem
  // de refletir na caixa aberta na hora, mesmo com o campo de texto
  // ainda focado no aparelho (Fabio, 20/12/2026: "quando clico a
  // caixa não muda, mas a aplicação muda atrás"). O render seguinte
  // força a reconstrução; foco/valor do campo são preservados pelo
  // mecanismo compartilhado. Render assíncrono sem clique continua
  // respeitando quem está digitando.
  let forceControlsOnce = false;
  function bindControls(root) {
    root.querySelectorAll('[data-fd-mode]').forEach((btn) => btn.addEventListener('click', () => {
      state.mode = btn.getAttribute('data-fd-mode'); state.error = '';
      forceControlsOnce = true; render();
    }));
    root.querySelector('[data-fd-text]')?.addEventListener('input', (ev) => { state.text = ev.target.value; });
    root.querySelector('[data-fd-text]')?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey && !isCitacao()) { ev.preventDefault(); run(); }
    });
    root.querySelectorAll('[data-fd-scope]').forEach((btn) => btn.addEventListener('click', () => {
      state.scope = btn.getAttribute('data-fd-scope');
      forceControlsOnce = true; render();
    }));
    root.querySelector('[data-fd-run]')?.addEventListener('click', () => {
      forceControlsOnce = true; run();
    });
    cmp.bindPicker(root);
  }

  function run() { return isCitacao() ? runIdentify() : runSearch(); }

  async function runSearch() {
    const query = state.text.trim();
    if (query.length < 3 || state.busy) return;
    state.busy = true; state.error = ''; state.visibleSentido = 20; render();
    try {
      state.sentido = await searchSemantic(query, { limit: 80 });
      state.extra = null;
      if (state.scope !== 'biblia' && state.sentido.used.length) {
        const terms = [...new Set(state.sentido.used.map((u) => u.traduzido || u.termo))].join(' ');
        if (state.scope === 'comentarios') {
          const mods = (store.getCommentaries ? store.getCommentaries() : []).slice(0, 12);
          const res = await searchAcrossCommentaries(mods, terms, { limit: 40 }).catch(() => null);
          state.extra = { kind: 'comentarios', terms, items: (res && res.items) || [] };
        } else {
          const res = await searchEnrichedLibraryBooks({ query: terms, limit: 25 }).catch(() => null);
          state.extra = { kind: 'biblioteca', terms, items: (res && res.items) || [], ftsMode: res && res.ftsMode };
        }
      }
    } catch (err) {
      state.error = 'Não foi possível buscar agora. Confira se o módulo Fundação Semântica está no tablet e tente de novo.';
    } finally {
      state.busy = false;
      if (!destroyed) render();
    }
  }

  async function runIdentify() {
    if (state.text.trim().length < 8 || state.busy) return;
    state.busy = true; state.error = ''; state.visibleCitacao = 12; render();
    try {
      state.citacao = await identifyCitation(state.text, { limit: 40 });
    } catch (err) {
      state.error = 'Não foi possível identificar agora. Confira o módulo Fundação Semântica e tente de novo.';
    } finally {
      state.busy = false;
      if (!destroyed) render();
    }
  }

  async function loadChain(hit) {
    const key = `${hit.book}:${hit.chapter}:${hit.verse}`;
    if (state.chains[key]) return;
    state.chains[key] = { loading: true };
    render();
    const xrefs = await getXrefsForVerse(hit.book, hit.chapter, hit.verse).catch(() => []);
    const index = await loadFundacaoSemantica().catch(() => null);
    state.chains[key] = {
      loading: false,
      total: (xrefs || []).length,
      items: (xrefs || []).slice(0, 12).map((x) => ({
        book: x.book, chapter: x.startChapter, verse: x.startVerse, votes: x.votes,
        text: index ? arcVerseText(index, x.book, x.startChapter, x.startVerse) : ''
      }))
    };
    if (!destroyed) render();
  }

  async function confirmHit(hit) {
    const item = {
      id: `cit_${Date.now().toString(36)}`, trecho: state.text.trim(),
      book: hit.book, chapter: hit.chapter, verse: hit.verse,
      ref: formatReference(hit.book, hit.chapter, hit.verse), selo: hit.selo,
      confirmadoEm: new Date().toISOString()
    };
    state.confirmed = [item, ...state.confirmed];
    saveConfirmedCitations(state.confirmed);
    await saveExegesisNote({
      title: `Citação identificada — ${item.ref}`,
      body: `Trecho: “${item.trecho}”\nPassagem candidata confirmada: ${item.ref} (texto do índice ARC): “${hit.text}”`,
      tags: ['citação disfarçada'],
      anchors: [{ type: 'verse', resourceKind: 'bible', book: hit.book, chapter: hit.chapter, verse: hit.verse }]
    }).catch(() => null);
    render();
  }

  function sentidoCard(hit) {
    const pct = Math.max(0, Math.min(100, Math.round(hit.score * 100)));
    const why = hit.why.map((w) => w.literal ? `<strong>${escapeHtml(w.stem)}</strong>` : escapeHtml(w.stem)).join(' · ');
    return `<article class="fd-card">
      <div class="fd-card-head"><span class="fd-ref">${escapeHtml(formatReference(hit.book, hit.chapter, hit.verse))}</span>
        <span class="fd-score">${pct}%</span></div>
      <div class="fd-track"><div class="fd-fill" style="width:${pct}%"></div></div>
      ${(() => { const d = cmp.display(hit.book, hit.chapter, hit.verse, hit.text); return `<p class="fd-verse">“${escapeHtml(d.text)}” <span class="fd-muted">(${escapeHtml(d.label)})</span></p>`; })()}
      <p class="fd-muted">Por que este resultado? Termos próximos no índice: ${why || '—'} </p>
      <div class="fd-row"><button type="button" class="fd-btn small ghost" data-fd-open="${hit.book}:${hit.chapter}:${hit.verse}">Abrir passagem</button></div>
    </article>`;
  }

  function citacaoCard(hit, idx) {
    const pct = Math.max(0, Math.min(100, Math.round(hit.score * 100)));
    const key = `${hit.book}:${hit.chapter}:${hit.verse}`;
    const chain = state.chains[key];
    const chainHtml = !chain ? '' : chain.loading
      ? '<p class="fd-muted">Reconstruindo a cadeia pelas referências cruzadas…</p>'
      : `<div class="fd-group-body" style="padding:0;">${chain.items.length
        ? chain.items.map((c) => `<button type="button" class="fd-edge" data-fd-open="${c.book}:${c.chapter}:${c.verse}">
            <span class="rel">retoma</span><span><strong>${escapeHtml(refLabel(c.book, c.chapter, c.verse))}</strong>
            ${(() => { const d = cmp.display(c.book, c.chapter, c.verse, c.text); return d.text ? ` — “${escapeHtml(d.text.slice(0, 140))}” (${escapeHtml(d.label)})` : ''; })()}</span></button>`).join('')
        : '<p class="fd-muted">Sem referências cruzadas registradas para esta passagem.</p>'}${chain.total > chain.items.length ? `<p class="fd-muted">Mostrando ${chain.items.length} de ${chain.total} referências cruzadas da cadeia.</p>` : ''}</div>`;
    return `<article class="fd-card">
      <div class="fd-card-head"><span class="fd-ref">${escapeHtml(formatReference(hit.book, hit.chapter, hit.verse))}</span>
        <span class="fd-score">${pct}%</span></div>
      <div class="fd-track"><div class="fd-fill" style="width:${pct}%"></div></div>
      ${(() => { const d = cmp.display(hit.book, hit.chapter, hit.verse, hit.text); return `<p class="fd-verse">“${escapeHtml(d.text)}” <span class="fd-muted">(${escapeHtml(d.label)})</span></p>`; })()}
      <p class="fd-muted">literal: ${hit.literal.tri} ${hit.literal.tri === 1 ? 'sequência' : 'sequências'} de 3 palavras, ${hit.literal.shared} ${hit.literal.shared === 1 ? 'palavra' : 'palavras'} em comum
        (cobertura ${Math.round(hit.coverage * 100)}%) · sentido: ${Math.round(hit.semantic * 100)}%</p>
      <div class="fd-row">
        <button type="button" class="fd-btn small ghost" data-fd-open="${key}">Abrir passagem</button>
        <button type="button" class="fd-btn small ghost" data-fd-chain="${idx}">Ver cadeia</button>
        <button type="button" class="fd-btn small" data-fd-confirm="${idx}">Confirmar</button>
        <button type="button" class="fd-btn small ghost" data-fd-discard="${idx}">Descartar</button>
      </div>${chainHtml}</article>`;
  }

  function sentidoBody() {
    const r = state.sentido;
    if (state.error) return `<p class="fd-muted">${escapeHtml(state.error)}</p>`;
    if (state.busy) return '<p class="fd-muted">Comparando o sentido da frase com os 31.105 versículos da ARC, tudo no aparelho…</p>';
    if (!r) return `<p class="fd-muted">Escreva a ideia com as suas palavras — não precisa ser a palavra exata do texto.
      Exemplos: “Deus consola quem sofre injustamente”, “God comforts those who suffer”, “perdón de los pecados por la fe”.</p>`;
    if (!r.used.length) return `<p class="fd-muted">Nenhum termo da frase está no índice da ARC (${escapeHtml(r.unknown.join(', '))}). Tente outras palavras.</p>`;
    const used = r.used.map((u) => u.traduzido ? `${escapeHtml(u.termo)} → ${escapeHtml(u.traduzido)}` : escapeHtml(u.termo)).join(' · ');
    let body = `<p class="fd-muted">Termos usados: ${used}${r.unknown.length ? ` · fora do índice: ${escapeHtml(r.unknown.join(', '))}` : ''}.
      Proximidade calculada por modelo local (LSA sobre a ARC) — indica onde olhar, não prova que a passagem “fala disso”. </p>
      <div class="fd-grid">${r.hits.slice(0, state.visibleSentido).map(sentidoCard).join('')}</div>
      ${state.visibleSentido < r.hits.length ? buildAutoLoadSentinelHtml({ id: 'fd-sentido-sentinel' })
        : `<p class="fd-muted fd-end">Fim da lista — ${r.hits.length} de ${r.hits.length} ${r.hits.length === 1 ? 'passagem' : 'passagens'}.</p>`}`;
    if (state.extra) {
      const items = state.extra.items.slice(0, 25);
      body += `<details class="fd-group"><summary><span>${state.extra.kind === 'comentarios' ? 'Comentários' : 'Biblioteca'} pelos termos expandidos</span><span>${items.length}</span></summary>
        <div class="fd-group-body"><p class="fd-muted">Busca literal pelos termos “${escapeHtml(state.extra.terms)}” nos módulos instalados; o sentido foi calculado na ARC.${state.extra.items.length > items.length ? ` Mostrando ${items.length} de ${state.extra.items.length} resultados.` : ''} </p>
        ${items.length ? items.map((it) => `<article class="fd-card"><div class="fd-ref">${escapeHtml(it.title || it.moduleTitle || it.abbr || formatReference(it.book || 1, it.chapter || 1, it.fromVerse || it.verse || 1))}</div>
          <p class="fd-snip">${escapeHtml(String(it.snippet || it.text || it.data || '').replace(/<[^>]*>/g, ' ').slice(0, 320))}</p></article>`).join('')
          : '<p class="fd-muted">Nenhum resultado literal com esses termos nos módulos consultados.</p>'}
        </div></details>`;
    }
    return body;
  }

  function citacaoBody() {
    const r = state.citacao;
    let body = '';
    if (state.error) body = `<p class="fd-muted">${escapeHtml(state.error)}</p>`;
    else if (state.busy) body = '<p class="fd-muted">Comparando o trecho com os 31.105 versículos da ARC (literal + sentido)…</p>';
    else if (!r) body = '<p class="fd-muted">Cole o trecho e toque em Identificar citação. Candidatas vêm ordenadas por proximidade, com a prova literal e semântica ao lado.</p>';
    else if (!r.hits.length) body = '<p class="fd-muted">Nenhuma candidata acima do limiar. O trecho pode ser paráfrase distante ou não bíblico.</p>';
    else body = `<p class="fd-muted">${r.hits.length} ${r.hits.length === 1 ? 'candidata' : 'candidatas'}. Correspondência literal verificável vem primeiro; o resto é candidato com escore. Confirmar grava nota ligada às duas pontas.</p>
      <div class="fd-grid">${r.hits.slice(0, state.visibleCitacao).map(citacaoCard).join('')}</div>
      ${state.visibleCitacao < r.hits.length ? buildAutoLoadSentinelHtml({ id: 'fd-citacao-sentinel' })
        : `<p class="fd-muted fd-end">Fim da lista — ${r.hits.length} de ${r.hits.length} ${r.hits.length === 1 ? 'candidata' : 'candidatas'}.</p>`}`;
    const confirmedHtml = state.confirmed.length ? `<details class="fd-group"><summary><span>Citações confirmadas</span><span>${state.confirmed.length}</span></summary>
      <div class="fd-group-body">${state.confirmed.map((c) => `<article class="fd-card">
        <div class="fd-ref">${escapeHtml(c.ref)} </div>
        <p class="fd-snip">“${escapeHtml(c.trecho)}”</p></article>`).join('')}</div></details>` : '';
    return body + confirmedHtml;
  }

  function render() {
    withPreservedScroll(container, () => {
    container.innerHTML = `<div class="fd-wrap">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">${isCitacao()
          ? 'Reconhece citação ou eco bíblico sem referência.'
          : 'Passagens ordenadas por sentido, com a prova — nenhuma resposta escrita por IA.'}</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">${isCitacao()
          ? 'A prova literal (sequências de palavras em comum) vem primeiro; o escore de sentido ordena o resto. Ver cadeia reconstrói o caminho pelas referências cruzadas (OpenBible), e Confirmar grava uma nota ligada às duas passagens.'
          : 'Tudo no aparelho: índice de sentido da ARC no módulo Fundação Semântica. O percentual é proximidade calculada — indica onde olhar, não prova que a passagem fala disso. O texto ao lado é o da versão de comparação que você escolher.'}</p></details>
      
      ${isCitacao() ? citacaoBody() : sentidoBody()}</div>`;
    bindControls(container);
    container.querySelectorAll('[data-fd-open]').forEach((btn) => btn.addEventListener('click', () => {
      const [book, chapter, verse] = btn.getAttribute('data-fd-open').split(':').map(Number);
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse({ book, chapter, verse });
    }));
    container.querySelectorAll('[data-fd-chain]').forEach((btn) => btn.addEventListener('click', () => {
      loadChain(state.citacao.hits[Number(btn.getAttribute('data-fd-chain'))]);
    }));
    container.querySelectorAll('[data-fd-confirm]').forEach((btn) => btn.addEventListener('click', () => {
      confirmHit(state.citacao.hits[Number(btn.getAttribute('data-fd-confirm'))]);
    }));
    container.querySelectorAll('[data-fd-discard]').forEach((btn) => btn.addEventListener('click', () => {
      state.citacao.hits.splice(Number(btn.getAttribute('data-fd-discard')), 1);
      render();
    }));
    const sentinel = container.querySelector('#fd-sentido-sentinel, #fd-citacao-sentinel');
    if (sentinel) bindAutoLoadSentinel(container, `#${sentinel.id}`, () => {
      if (isCitacao()) state.visibleCitacao += 12; else state.visibleSentido += 20;
      render();
    });
    if (typeof opts.syncTopControls === 'function') {
      const force = forceControlsOnce;
      forceControlsOnce = false;
      opts.syncTopControls(force ? { rebuildDropdown: true } : undefined);
    }
    });
  }

  topControls(opts, () => 'Sentido e Citação', controlsHtml, bindControls,
    () => { clearFundacaoSemanticaCache(); state.sentido = null; state.citacao = null; render(); });
  const cleanupGate = mountEbAppGate(container, 'fundacao-semantica',
    async () => { await loadFundacaoSemantica(); },
    () => { render(); return () => {}; });
  return () => { destroyed = true; state.destroyedFlag = true; cmp.loader.dispose(); if (typeof cleanupGate === 'function') cleanupGate(); };
}

// Atalhos antigos: abrem a tela unida já no modo certo.
export function renderBuscaSentidoTab(container, opts = {}) {
  return renderSentidoCitacaoTab(container, { ...opts, initialMode: 'sentido' });
}
export function renderCitacaoDisfarcadaTab(container, opts = {}) {
  return renderSentidoCitacaoTab(container, { ...opts, initialMode: 'citacao' });
}

// ---------- 1. Grafo de conhecimento pessoal vivo ----------

const GRAPH_SOURCES = [
  ['biblia', 'Bíblia'], ['pessoas', 'Pessoas'], ['temas', 'Temas'],
  ['notas', 'Minhas notas'], ['patristica', 'Recepção patrística'],
  ['sentido', 'Mesmo sentido'], ['manual', 'Minhas ligações']
];

export function renderGrafoTab(container, opts = {}) {
  if (!container) return () => {};
  ensureStyles();
  const state = {
    ...initialVerse(opts), busy: false, error: '', edges: [], centerText: '',
    sources: new Set(GRAPH_SOURCES.map(([id]) => id)), evidence: null,
    personal: loadGraphPersonal(), manualTarget: '', manualWhy: '', view: { k: 1, x: 0, y: 0 },
    cmpPath: getSelectedComparisonBiblePath('fundacao-grafo'),
    destroyedFlag: false
  };
  let destroyed = false;
  const cmp = makeComparisonText('fundacao-grafo', state, () => render());
  const centerKey = () => `${state.book}:${state.chapter}:${state.verse}`;

  const controlsHtml = () => `${versePickerHtml(state, 'fdg')}
    <div class="fd-row" style="margin-top:8px;">
      ${GRAPH_SOURCES.map(([id, label]) => `<button type="button" class="fd-chip${state.sources.has(id) ? ' is-active' : ''}" data-fdg-source="${id}">${label}</button>`).join('')}
    </div>
    ${cmp.pickerHtml()}`;

  function bindControls(root) {
    bindVersePicker(root, state, 'fdg', () => { loadGraph(); });
    root.querySelectorAll('[data-fdg-source]').forEach((btn) => btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-fdg-source');
      if (state.sources.has(id)) state.sources.delete(id); else state.sources.add(id);
      render();
    }));
    cmp.bindPicker(root);
  }

  async function loadGraph() {
    state.busy = true; state.error = ''; state.evidence = null; render();
    const { book, chapter, verse } = state;
    try {
      // Fonte lenta ou ausente degrada só ela: prazo por fonte, grafo abre.
      const comPrazo = (p, fallback) => Promise.race([
        Promise.resolve(p).catch(() => fallback),
        new Promise((resolve) => setTimeout(() => resolve(fallback), 6000))
      ]);
      const [index, xrefs, people, catena, notes, naveRecords] = await Promise.all([
        comPrazo(loadFundacaoSemantica(), null),
        comPrazo(getXrefsForVerse(book, chapter, verse), []),
        comPrazo(getPeopleForVerse(book, chapter, verse), []),
        comPrazo(getCatenaPage(book, chapter, verse, 0), { total: 0, items: [] }),
        comPrazo(listAllExegesisNotes(), []),
        comPrazo(getDataPackageRecords('nave-topicos'), null)
      ]);
      state.centerText = index ? arcVerseText(index, book, chapter, verse) : '';
      const edges = [];
      (xrefs || []).slice(0, 40).forEach((x) => edges.push({
        id: `xref:${x.book}:${x.startChapter}:${x.startVerse}`, source: 'biblia',
        rel: 'relacionado a', label: refLabel(x.book, x.startChapter, x.startVerse),
        book: x.book, chapter: x.startChapter, verse: x.startVerse, selo: 'Fato',
        evidence: `Referência cruzada OpenBible (${formatIntBr(x.votes || 0)} votos).`
          + (index ? ` “${arcVerseText(index, x.book, x.startChapter, x.startVerse)}” (ARC, índice)` : '')
      }));
      (people || []).forEach((p) => edges.push({
        id: `person:${p.id}`, source: 'pessoas', rel: 'citado em',
        label: p.name || 'Pessoa', selo: 'Fato',
        evidence: `Pessoa ligada a ${formatReference(book, chapter, verse)} na base Theographic`
          + `${p.verseCount ? ` (${formatIntBr(p.verseCount)} versículos)` : ''}.`
      }));
      if (Array.isArray(naveRecords)) {
        naveRecords.forEach((topic) => {
          const hit = (topic.subtopics || []).some((s) => (s.refs || [])
            .some((r) => r.book === book && r.chapter === chapter && r.verse === verse));
          if (hit) edges.push({
            id: `topic:${topic.id}`, source: 'temas', rel: 'mesmo tema',
            label: topic.name, selo: 'Fato',
            evidence: `Índice Tópico de Nave: ${formatIntBr(topic.refCount || 0)} referências neste tema.`
          });
        });
      }
      (notes || []).forEach((note) => {
        const anchored = (note.anchors || []).some((a) => Number(a.book) === book
          && Number(a.chapter) === chapter && Number(a.verse) === verse);
        const mentions = String(note.body || '').includes(refLabel(book, chapter, verse));
        if (anchored || mentions) edges.push({
          id: `note:${note.id}`, source: 'notas', rel: 'minha nota',
          label: note.title || 'Nota sem título', selo: 'Fato',
          evidence: String(note.body || '').replace(/<[^>]*>/g, ' ').slice(0, 400)
        });
      });
      (catena.items || []).forEach((c) => edges.push({
        id: `catena:${c.id}`, source: 'patristica', rel: 'citado por',
        label: `${c.autor}${c.ano ? ` (${c.ano})` : ''}`, selo: 'Fato',
        evidence: `${c.obra || 'Catena patrística'} — ${String(c.textoEn || '').slice(0, 360)}`
      }));
      if (state.centerText) {
        const sem = await searchSemantic(state.centerText, { limit: 14 }).catch(() => null);
        (sem ? sem.hits : [])
          .filter((h) => !(h.book === book && h.chapter === chapter && h.verse === verse))
          .slice(0, 10)
          .forEach((h) => edges.push({
            id: `sem:${h.book}:${h.chapter}:${h.verse}`, source: 'sentido',
            rel: 'mesmo sentido', label: refLabel(h.book, h.chapter, h.verse),
            book: h.book, chapter: h.chapter, verse: h.verse, selo: 'Inferência',
            evidence: `Proximidade semântica ${Math.round(h.score * 100)}% (modelo LSA sobre a ARC). “${h.text}” (ARC, índice)`
          }));
      }
      state.personal.links
        .filter((l) => l.from === centerKey() || l.to === centerKey())
        .forEach((l) => {
          const other = l.from === centerKey() ? l.to : l.from;
          const [b, c, v] = other.split(':').map(Number);
          edges.push({
            id: `manual:${l.id}`, source: 'manual', rel: 'minha ligação',
            label: refLabel(b, c, v), book: b, chapter: c, verse: v, selo: 'Fato',
            evidence: l.why || 'Ligação criada por você, sem justificativa escrita.'
          });
        });
      const removed = new Set(state.personal.removed);
      state.edges = edges.filter((e) => !removed.has(`${centerKey()}|${e.id}`));
    } catch (err) {
      state.error = 'Não foi possível montar o grafo agora. Tente de novo; as fontes que faltarem aparecem vazias, sem travar as demais.';
    } finally {
      state.busy = false;
      if (!destroyed) render();
    }
  }

  function graphSvg(edges) {
    const shown = edges.slice(0, 28);
    const cx = 400; const cy = 170;
    const nodes = shown.map((e, i) => {
      const angle = (i / Math.max(1, shown.length)) * Math.PI * 2 - Math.PI / 2;
      const radius = i % 2 ? 118 : 142;
      const x = cx + Math.cos(angle) * radius * 1.9;
      const y = cy + Math.sin(angle) * radius * 0.92;
      return { e, x, y };
    });
    const lines = nodes.map(({ x, y }) => `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="rgba(128,128,128,.45)" stroke-width="1"/>`).join('');
    const circles = nodes.map(({ e, x, y }, i) => `
      <g data-fdg-node="${i}" style="cursor:pointer;">
        <circle cx="${x}" cy="${y}" r="17" fill="var(--accent,#2561a0)" opacity="${e.selo === 'Fato' ? '0.92' : '0.45'}"/>
        <text x="${x}" y="${y + 30}" text-anchor="middle" font-size="12" fill="var(--text-main,#1f242b)">${escapeHtml(e.label.slice(0, 22))}</text>
      </g>`).join('');
    return `<svg class="fd-graph" viewBox="0 0 800 340" role="img" aria-label="Grafo de ligações de ${escapeHtml(formatReference(state.book, state.chapter, state.verse))}">
      <g transform="translate(${state.view.x} ${state.view.y}) scale(${state.view.k})">${lines}${circles}
      <circle cx="${cx}" cy="${cy}" r="26" fill="#b45309"/>
      <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="12" font-weight="800" fill="#fff">${escapeHtml(refLabel(state.book, state.chapter, state.verse))}</text></g></svg>
      <p class="fd-muted">Toque num nó para ver a evidência; nó de versículo recentra o grafo. Arraste para mover, pinça ou botões para zoom.
      Nó forte: ligação registrada nas fontes. Nó claro: mesmo sentido, proximidade calculada pelo modelo local.${edges.length > shown.length ? ` O desenho mostra ${shown.length} de ${edges.length} ligações; todas estão nas listas abaixo.` : ''}</p>
      <div class="fd-row"><button type="button" class="fd-btn small ghost" data-fdg-zoom="in">Zoom +</button>
      <button type="button" class="fd-btn small ghost" data-fdg-zoom="out">Zoom −</button>
      <button type="button" class="fd-btn small ghost" data-fdg-zoom="reset">Recentrar vista</button>
      <button type="button" class="fd-btn small ghost" data-fdg-pin="1">${state.personal.pins.includes(centerKey()) ? 'Desafixar centro' : 'Fixar centro'}</button></div>`;
  }

  function render() {
    withPreservedScroll(container, () => renderInner());
  }
  function renderInner() {
    const edges = state.edges.filter((e) => state.sources.has(e.source));
    const groups = GRAPH_SOURCES
      .map(([id, label]) => [id, label, edges.filter((e) => e.source === id)])
      .filter(([, , list]) => list.length);
    const evidenceHtml = state.evidence ? `<article class="fd-card" style="border-left-color:var(--accent,#2561a0);">
      <div class="fd-card-head"><span class="fd-ref">${escapeHtml(state.evidence.label)}</span></div>
      <p class="fd-muted">Relação: <strong>${escapeHtml(state.evidence.rel)}</strong> · fonte: ${escapeHtml(GRAPH_SOURCES.find(([id]) => id === state.evidence.source)?.[1] || state.evidence.source)}</p>
      <p class="fd-snip">${escapeHtml(state.evidence.evidence)}</p>
      <div class="fd-row">
        ${state.evidence.book ? `<button type="button" class="fd-btn small" data-fdg-recenter="1">Recentrar aqui</button>
        <button type="button" class="fd-btn small ghost" data-fdg-open="1">Abrir passagem</button>` : ''}
        <button type="button" class="fd-btn small ghost" data-fdg-remove="1">Remover esta ligação</button>
      </div></article>` : '';
    container.innerHTML = `<div class="fd-wrap">
      <section class="vs-card">
        ${opts.docked ? '' : controlsHtml()}
        <p class="fd-muted" style="margin-top:8px;">Centro: <strong>${escapeHtml(formatReference(state.book, state.chapter, state.verse))}</strong>
        ${state.centerText ? (() => { const d = cmp.display(state.book, state.chapter, state.verse, state.centerText); return `— “${escapeHtml(d.text)}” (${escapeHtml(d.label)})`; })() : ''}</p>
        ${state.busy ? '<p class="fd-muted">Reunindo referências, pessoas, temas, notas e recepção…</p>'
          : state.error ? `<p class="fd-muted">${escapeHtml(state.error)}</p>`
            : edges.length ? graphSvg(edges) : '<p class="fd-muted">Nenhuma ligação nas fontes marcadas para este versículo.</p>'}
      </section>
      ${evidenceHtml}
      ${groups.map(([id, label, list]) => `<details class="fd-group"><summary><span>${label}</span><span>${list.length}</span></summary>
        <div class="fd-group-body">${list.map((e) => `<button type="button" class="fd-edge" data-fdg-edge="${escapeHtml(e.id)}">
          <span class="rel">${escapeHtml(e.rel)}</span><span><strong>${escapeHtml(e.label)}</strong> </span></button>`).join('')}</div></details>`).join('')}
      <details class="fd-group"><summary><span>Criar ligação manual</span><span>${state.personal.links.length}</span></summary>
        <div class="fd-group-body">
          <label class="fd-field">Versículo de destino (ex.: Hb 7:3)<input class="fd-input" data-fdg-manual-target="1" value="${escapeHtml(state.manualTarget)}"></label>
          <label class="fd-field">Justificativa<input class="fd-input" data-fdg-manual-why="1" value="${escapeHtml(state.manualWhy)}" placeholder="Por que estes textos se ligam?"></label>
          <div class="fd-row"><button type="button" class="fd-btn small" data-fdg-manual-add="1">Ligar ao centro</button>
          <button type="button" class="fd-btn small ghost" data-fdg-save-view="1">Salvar vista em nota</button></div>
          ${state.personal.pins.length ? `<p class="fd-muted">Centros fixados: ${state.personal.pins.map((p) => escapeHtml(refLabel(...p.split(':').map(Number)))).join(' · ')}</p>` : ''}
        </div></details>
    </div>`;
    bindControls(container);
    const shown = edges.slice(0, 28);
    container.querySelectorAll('[data-fdg-node]').forEach((node) => node.addEventListener('click', () => {
      state.evidence = shown[Number(node.getAttribute('data-fdg-node'))];
      render();
    }));
    container.querySelectorAll('[data-fdg-edge]').forEach((btn) => btn.addEventListener('click', () => {
      state.evidence = edges.find((e) => e.id === btn.getAttribute('data-fdg-edge')) || null;
      render();
    }));
    container.querySelector('[data-fdg-recenter]')?.addEventListener('click', () => {
      const e = state.evidence;
      state.book = e.book; state.chapter = e.chapter; state.verse = e.verse;
      loadGraph();
    });
    container.querySelector('[data-fdg-open]')?.addEventListener('click', () => {
      const e = state.evidence;
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse({ book: e.book, chapter: e.chapter, verse: e.verse });
    });
    container.querySelector('[data-fdg-remove]')?.addEventListener('click', () => {
      const e = state.evidence;
      if (e.source === 'manual') {
        const id = e.id.replace('manual:', '');
        state.personal.links = state.personal.links.filter((l) => l.id !== id);
      } else {
        state.personal.removed = [...state.personal.removed, `${centerKey()}|${e.id}`];
      }
      saveGraphPersonal(state.personal);
      state.evidence = null;
      loadGraph();
    });
    container.querySelectorAll('[data-fdg-zoom]').forEach((btn) => btn.addEventListener('click', () => {
      const act = btn.getAttribute('data-fdg-zoom');
      if (act === 'in') state.view.k = Math.min(3, state.view.k * 1.25);
      else if (act === 'out') state.view.k = Math.max(0.5, state.view.k / 1.25);
      else state.view = { k: 1, x: 0, y: 0 };
      render();
    }));
    container.querySelector('[data-fdg-pin]')?.addEventListener('click', () => {
      const key = centerKey();
      state.personal.pins = state.personal.pins.includes(key)
        ? state.personal.pins.filter((p) => p !== key) : [...state.personal.pins, key];
      saveGraphPersonal(state.personal);
      render();
    });
    const svg = container.querySelector('.fd-graph');
    if (svg) {
      let drag = null; let pinch = 0;
      svg.addEventListener('pointerdown', (ev) => { drag = { x: ev.clientX, y: ev.clientY }; });
      svg.addEventListener('pointermove', (ev) => {
        if (!drag) return;
        state.view.x += (ev.clientX - drag.x) * 1.6;
        state.view.y += (ev.clientY - drag.y) * 1.6;
        drag = { x: ev.clientX, y: ev.clientY };
        const g = svg.querySelector('g');
        if (g) g.setAttribute('transform', `translate(${state.view.x} ${state.view.y}) scale(${state.view.k})`);
      });
      svg.addEventListener('pointerup', () => { drag = null; });
      svg.addEventListener('touchmove', (ev) => {
        if (ev.touches.length !== 2) return;
        ev.preventDefault();
        const dist = Math.hypot(ev.touches[0].clientX - ev.touches[1].clientX,
          ev.touches[0].clientY - ev.touches[1].clientY);
        if (pinch) state.view.k = Math.max(0.5, Math.min(3, state.view.k * (dist / pinch)));
        pinch = dist;
        const g = svg.querySelector('g');
        if (g) g.setAttribute('transform', `translate(${state.view.x} ${state.view.y}) scale(${state.view.k})`);
      }, { passive: false });
      svg.addEventListener('touchend', () => { pinch = 0; });
    }
    container.querySelector('[data-fdg-manual-target]')?.addEventListener('input', (ev) => { state.manualTarget = ev.target.value; });
    container.querySelector('[data-fdg-manual-why]')?.addEventListener('input', (ev) => { state.manualWhy = ev.target.value; });
    container.querySelector('[data-fdg-manual-add]')?.addEventListener('click', async () => {
      const parsed = parseReferenceInput(state.manualTarget);
      if (!parsed) { state.error = 'Não reconheci o versículo de destino. Use o formato Hb 7:3 ou Hebreus 7:3.'; render(); return; }
      state.personal.links = [...state.personal.links, {
        id: `link_${Date.now().toString(36)}`, from: centerKey(),
        to: `${parsed.book}:${parsed.chapter}:${parsed.verse}`, why: state.manualWhy.trim()
      }];
      saveGraphPersonal(state.personal);
      state.manualTarget = ''; state.manualWhy = '';
      loadGraph();
    });
    container.querySelector('[data-fdg-save-view]')?.addEventListener('click', async () => {
      const lines = edges.map((e) => `- ${e.rel}: ${e.label}`);
      await saveExegesisNote({
        title: `Grafo — ${formatReference(state.book, state.chapter, state.verse)}`,
        body: `“${state.centerText}” (ARC, índice)\n${lines.join('\n')}`,
        tags: ['grafo'],
        anchors: [{ type: 'verse', resourceKind: 'bible', book: state.book, chapter: state.chapter, verse: state.verse }]
      }).catch(() => null);
      state.error = '';
      render();
    });
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  topControls(opts, () => `Grafo · ${refLabel(state.book, state.chapter, state.verse)}`,
    controlsHtml, bindControls, () => loadGraph());
  loadGraph();
  return () => { destroyed = true; state.destroyedFlag = true; cmp.loader.dispose(); };
}

function parseReferenceInput(raw) {
  const m = String(raw || '').trim().match(/^(.+?)\s+(\d+)\s*[:.,]\s*(\d+)$/);
  if (!m) return null;
  const name = m[1].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const book = CANON_BOOKS.find((b) => b.id <= 66 && [b.name, b.abbr]
    .some((n) => n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') === name));
  if (!book) return null;
  return { book: book.id, chapter: Number(m[2]), verse: Number(m[3]) };
}

// ---------- 2. Concordância integral da Biblioteca ancorada na Bíblia ----------

export function renderConcordanciaBibliotecaTab(container, opts = {}) {
  if (!container) return () => {};
  ensureStyles();
  // Escolha do Fabio (19/12/2026): Indexador e Buscador separados de
  // verdade, no índice lateral aprovado; Buscador no exemplo 3 — duas
  // etapas (Consulta rápida / PDFs indexados), um botão só, filtros
  // discretos atrás de toque e sem caixas competindo. Nenhuma função
  // saiu: consulta rápida, varredura de 200 com parar/continuar,
  // indexação em lotes com parar/continuar, filtros por tipo e
  // autor/ano/idioma, versão de comparação escolhível e resultados
  // agrupados por livro abrindo na página.
  const state = {
    ...initialVerse(opts),
    panel: opts.initialPanel === 'indexador' ? 'indexador' : 'buscador',
    searchMode: 'rapida', filtersOpen: false, cmpOpen: false,
    busy: false, scanning: false, cancel: false,
    error: '', verseText: '', summary: null, cache: null, pdfTotal: 0,
    enriched: [], groups: new Map(), scanned: 0, scanTotal: 0, scanOffset: 0,
    searched: false, filterType: 'todos', filterText: '', visibleGroups: 12,
    indexing: false, indexCancel: false, indexBatch: 20, indexOffset: 0,
    indexDoneSession: 0, indexRemaining: 0, indexStatus: '',
    indexLastBatch: 'nenhum nesta sessão',
    cmpPath: getSelectedComparisonBiblePath('fundacao-concordancia'),
    destroyedFlag: false
  };
  let destroyed = false;
  const cmp = makeComparisonText('fundacao-concordancia', state, () => render());

  // 2.ª caixa: só a passagem e a versão de comparação. As ações moram
  // na tela, cada uma na sua funcionalidade — nada duplicado no topo.
  const controlsHtml = (includeCmp = true) => `${versePickerHtml(state, 'fdb')}${includeCmp ? cmp.pickerHtml() : ''}`;

  function bindControls(root) {
    bindVersePicker(root, state, 'fdb', () => {
      state.groups = new Map(); state.enriched = []; state.scanned = 0;
      state.scanOffset = 0; state.scanTotal = 0; state.searched = false;
      state.error = ''; state.visibleGroups = 12;
      loadVerse();
    });
    cmp.bindPicker(root);
  }

  async function refreshCounts() {
    const [summary, cache, pdfs] = await Promise.all([
      getLibrarySummary().catch(() => null),
      getPdfGlobalCacheSummary().catch(() => null),
      queryLibraryBooks({ tab: 'all', format: 'pdf', sortBy: 'title', limit: 1, offset: 0 }).catch(() => null)
    ]);
    if (summary) state.summary = summary;
    if (cache) state.cache = cache;
    if (pdfs && Number(pdfs.total)) state.pdfTotal = Number(pdfs.total);
  }

  async function loadVerse() {
    const index = await loadFundacaoSemantica().catch(() => null);
    state.verseText = index ? arcVerseText(index, state.book, state.chapter, state.verse) : '';
    if (!state.summary) await refreshCounts();
    if (!destroyed) render();
  }

  function addHit(book, hit) {
    const key = book.path || String(book.id || book.title);
    if (!state.groups.has(key)) {
      state.groups.set(key, {
        title: book.title || book.fileName || 'Livro sem título',
        author: book.author || '', year: book.year || book.pubYear || '',
        language: book.language || '', path: book.path || '', hits: []
      });
    }
    const group = state.groups.get(key);
    const snippet = String(hit.snippet || hit.text || hit.context || '').replace(/<[^>]*>/g, ' ').trim();
    if (!snippet || group.hits.some((h) => h.page === hit.page && h.snippet === snippet)) return;
    const cls = classifyLibrarySnippet(snippet, state.book, state.chapter, state.verse, state.verseText);
    group.hits.push({ page: hit.page || hit.pageNumber || 0, snippet, ...cls });
  }

  async function runQuick() {
    if (state.busy) return;
    state.busy = true; state.error = ''; render();
    try {
      const forms = referenceSearchForms(state.book, state.chapter, state.verse);
      const [enriched, meta] = await Promise.all([
        searchEnrichedLibraryBooks({ query: forms[0], limit: 40 }).catch(() => null),
        queryLibraryBooks({ query: forms[1] || forms[0], limit: 40 }).catch(() => null)
      ]);
      state.enriched = (enriched && enriched.items) || [];
      ((meta && meta.items) || []).forEach((book) => addHit(book, {
        snippet: `${book.title || ''} ${book.author || ''} — ${forms[0]}`
      }));
      state.searched = true;
    } catch (err) {
      state.error = 'Não foi possível consultar a Biblioteca agora. Confira se ela está registrada no aparelho e tente de novo.';
    } finally {
      state.busy = false;
      if (!destroyed) render();
    }
  }

  async function runScan() {
    if (state.scanning) return;
    state.scanning = true; state.cancel = false; state.error = ''; render();
    let batchScanned = 0;
    try {
      const page = await queryLibraryBooks({
        tab: 'all', format: 'pdf', sortBy: 'title', limit: 200, offset: state.scanOffset
      });
      const books = (page && page.items) || [];
      state.scanTotal = Number(page && page.total) || books.length;
      if (books.length) state.pdfTotal = state.scanTotal;
      const forms = referenceSearchForms(state.book, state.chapter, state.verse);
      const phrase = tokenizeFundacao(state.verseText).slice(0, 4).join(' ');
      let cursor = 0;
      const worker = async () => {
        while (cursor < books.length && !state.cancel && !destroyed) {
          const book = books[cursor]; cursor += 1;
          for (const query of [forms[0], forms[forms.length - 1], phrase].filter(Boolean)) {
            const res = await searchPdfText(book.path, query, { maxResults: 20 }).catch(() => null);
            ((res && res.hits) || []).forEach((hit) => addHit(book, hit));
          }
          batchScanned += 1;
          state.scanned += 1;
          if (state.scanned % 10 === 0 && !destroyed) render();
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      // Só avança o que foi varrido de verdade: parar no meio não pula
      // os PDFs que ficaram, e o próximo Buscar continua deles.
      state.scanOffset += batchScanned;
      state.searched = true;
    } catch (err) {
      state.scanOffset += batchScanned;
      state.error = 'A varredura parou com erro. O que já foi encontrado ficou na tela; toque em Buscar para continuar de onde parou.';
    } finally {
      state.scanning = false;
      if (!destroyed) render();
    }
  }

  // Indexador: só prepara o texto dos PDFs, em lotes, com parar ao fim
  // do PDF atual e continuar do próximo não indexado. Não procura
  // versículo nenhum e não mexe nos resultados do Buscador.
  async function runIndex(resumeCount = 0) {
    if (state.indexing) return;
    const wanted = Math.max(1, Math.trunc(Number(resumeCount) || state.indexBatch));
    state.indexing = true; state.indexCancel = false; state.indexStatus = '';
    render();
    let done = 0; let failed = 0; let found = 0;
    try {
      const page = await queryLibraryBooks({
        tab: 'all', format: 'pdf', sortBy: 'title', limit: wanted, offset: state.indexOffset
      }).catch(() => null);
      const books = (page && page.items) || [];
      found = books.length;
      if (page && Number(page.total)) state.pdfTotal = Number(page.total);
      if (!page) {
        state.indexRemaining = wanted;
        state.indexStatus = 'Não foi possível ler a lista de PDFs agora. Toque em Continuar para tentar de novo.';
      } else if (!books.length) {
        state.indexRemaining = 0;
        state.indexLastBatch = 'fim da lista de PDFs';
        state.indexStatus = 'Não há próximo PDF para indexar nesta lista.';
      }
      for (const book of books) {
        if (destroyed || state.indexCancel) break;
        const res = await indexPdfBookForSearchWithControls(book.path, {
          bookTitle: book.title || book.fileName || 'PDF', useOcrFallback: false
        }).catch(() => null);
        if (!res) failed += 1;
        state.indexOffset += 1;
        state.indexDoneSession += 1;
        done += 1;
        state.indexRemaining = books.length - done;
        state.indexStatus = `Indexando… ${formatIntBr(done)} de ${formatIntBr(books.length)} neste lote.`;
        if (!destroyed) render();
      }
      if (books.length) {
        state.indexLastBatch = `${formatIntBr(done)} de ${formatIntBr(books.length)} PDFs`
          + (state.indexCancel && state.indexRemaining
            ? ` · parou a pedido, faltam ${formatIntBr(state.indexRemaining)}`
            : ' · lote concluído')
          + (failed ? ` · ${formatIntBr(failed)} ${failed === 1 ? 'não indexado' : 'não indexados'}` : '');
        state.indexStatus = state.indexCancel && state.indexRemaining
          ? 'Parado. Toque em Continuar para retomar do próximo PDF, sem refazer os prontos.'
          : (failed
            ? 'Lote terminado. Os PDFs que falharam ficaram para uma próxima passada.'
            : 'Lote concluído. A busca nos PDFs indexados já alcança esses livros.');
      }
    } catch (err) {
      state.indexRemaining = Math.max(0, found - done);
      state.indexStatus = 'A indexação parou com erro. O que já foi indexado ficou guardado; toque em Continuar.';
    } finally {
      state.indexing = false;
      await refreshCounts().catch(() => null);
      if (!destroyed) render();
    }
  }

  function highlight(snippet) {
    let html = escapeHtml(snippet.slice(0, 420));
    for (const form of referenceSearchForms(state.book, state.chapter, state.verse).slice(0, 6)) {
      const safe = escapeHtml(form).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      html = html.replace(new RegExp(safe, 'gi'), (m) => `<mark>${m}</mark>`);
    }
    return html;
  }

  function buscadorHtml(totalBooks, cachedBooks) {
    const allGroups = [...state.groups.values()].filter((g) => g.hits.length);
    const counts = { todos: 0, 'Citação literal': 0, 'Referência explícita': 0, 'Discussão provável': 0 };
    allGroups.forEach((g) => g.hits.forEach((h) => {
      counts.todos += 1;
      if (counts[h.tipo] !== undefined) counts[h.tipo] += 1;
    }));
    let groups = allGroups;
    if (state.filterType !== 'todos') {
      groups = groups.map((g) => ({ ...g, hits: g.hits.filter((h) => h.tipo === state.filterType) }))
        .filter((g) => g.hits.length);
    }
    if (state.filterText.trim()) {
      const q = state.filterText.trim().toLowerCase();
      groups = groups.filter((g) => `${g.title} ${g.author} ${g.year} ${g.language}`.toLowerCase().includes(q));
    }
    const totalHits = groups.reduce((n, g) => n + g.hits.length, 0);
    const display = state.verseText
      ? cmp.display(state.book, state.chapter, state.verse, state.verseText) : null;
    const pdfMode = state.searchMode === 'pdfs';
    const searchStatus = state.scanning
      ? `Varrendo PDFs indexados… ${formatIntBr(state.scanned)}${state.scanTotal ? ` de ${formatIntBr(state.scanTotal)}` : ''} varridos nesta sessão.`
      : state.busy
        ? 'Consultando livros enriquecidos e o catálogo…'
        : pdfMode && state.scanned
          ? `${formatIntBr(state.scanned)}${state.scanTotal ? ` de ${formatIntBr(state.scanTotal)}` : ''} PDFs varridos nesta sessão. Buscar de novo varre os próximos 200.`
          : '';
    return `
      ${opts.docked ? '' : controlsHtml(false)}
      <p class="fd-conc-ref">${escapeHtml(formatReference(state.book, state.chapter, state.verse))}</p>
      ${display
        ? `<p class="fd-conc-verse">“${escapeHtml(display.text)}”</p>
           <p class="fd-muted">${escapeHtml(display.label)}</p>`
        : '<p class="fd-muted">Texto do versículo não lido agora; a busca usa a referência.</p>'}
      <div class="fd-conc-seg" role="group" aria-label="Onde buscar">
        <button type="button" class="${pdfMode ? '' : 'is-active'}" data-fdb-mode="rapida" aria-pressed="${pdfMode ? 'false' : 'true'}">Consulta rápida</button>
        <button type="button" class="${pdfMode ? 'is-active' : ''}" data-fdb-mode="pdfs" aria-pressed="${pdfMode ? 'true' : 'false'}">PDFs indexados</button>
      </div>
      <p class="fd-muted">${pdfMode
        ? `Varre o texto dos PDFs já indexados (${formatIntBr(cachedBooks)}${state.pdfTotal ? ` de ${formatIntBr(state.pdfTotal)}` : ''} PDFs), 200 por lote, com parar e continuar. Livro não indexado não entra — o Indexador, ao lado, prepara mais livros.`
        : 'Procura em livros enriquecidos e no catálogo. Rápido, sem varrer PDF.'}</p>
      <div class="fd-row" style="margin-top:10px;">
        ${state.scanning
          ? '<button type="button" class="fd-btn" data-fdb-cancel="1">Parar varredura</button>'
          : `<button type="button" class="fd-btn" data-fdb-run="1" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Consultando…' : 'Buscar'}</button>`}
        <button type="button" class="fd-conc-link" data-fdb-cmp="1" aria-expanded="${state.cmpOpen ? 'true' : 'false'}">Versão de comparação</button>
      </div>
      ${state.cmpOpen ? cmp.pickerHtml() : ''}
      ${searchStatus ? `<p class="fd-conc-status">${escapeHtml(searchStatus)}</p>` : ''}
      ${state.scanning ? `<div class="fd-track"><div class="fd-fill" style="width:${state.scanTotal ? Math.min(100, Math.round(state.scanned / state.scanTotal * 100)) : 0}%"></div></div>` : ''}
      ${state.error ? `<p class="fd-muted">${escapeHtml(state.error)}</p>` : ''}
      <hr class="fd-conc-divider">
      ${state.enriched.length ? `<details class="fd-group"><summary><span>Livros enriquecidos que citam</span><span>${state.enriched.length}</span></summary>
        <div class="fd-group-body">${state.enriched.map((it) => `<article class="fd-card">
          <div class="fd-ref">${escapeHtml(it.title || 'Livro')}</div>
          <p class="fd-snip">${escapeHtml(String(it.snippet || it.summary || '').replace(/<[^>]*>/g, ' ').slice(0, 340))}</p>
          </article>`).join('')}</div></details>` : ''}
      ${groups.length || state.searched ? `
        <button type="button" class="fd-conc-link" data-fdb-filters="1" aria-expanded="${state.filtersOpen ? 'true' : 'false'}">Filtrar resultados</button>
        ${state.filtersOpen ? `<div class="fd-conc-filters">
          <div class="fd-row">
            ${['todos', 'Citação literal', 'Referência explícita', 'Discussão provável']
              .map((t) => `<button type="button" class="fd-chip${state.filterType === t ? ' is-active' : ''}" data-fdb-type="${escapeHtml(t)}">${t === 'todos' ? 'Todos' : t}${counts[t] ? ` (${formatIntBr(counts[t])})` : ''}</button>`).join('')}
          </div>
          <p class="fd-muted">Citação literal: o texto do versículo no livro. Referência explícita: a referência citada. Discussão provável: trata do assunto sem citar.</p>
          <div class="fd-row"><input class="fd-input" style="max-width:280px;" data-fdb-filter="1" value="${escapeHtml(state.filterText)}" placeholder="Autor, ano, idioma…"></div>
        </div>` : ''}` : ''}
      ${groups.length ? `<p class="fd-muted">${formatIntBr(totalHits)} ${totalHits === 1 ? 'ocorrência' : 'ocorrências'} em ${formatIntBr(groups.length)} ${groups.length === 1 ? 'livro' : 'livros'}, agrupadas por livro. Toque num resultado para abrir o livro na página.</p>
        ${groups.slice(0, state.visibleGroups).map((g) => `<details class="fd-group">
          <summary><span>${escapeHtml(g.title)}</span><span>${g.hits.length}</span></summary>
          <div class="fd-group-body">
            <p class="fd-muted">${escapeHtml([g.author, g.year, g.language].filter(Boolean).join(' · '))}</p>
            ${g.hits.map((h) => `<button type="button" class="fd-edge" data-fdb-open="${escapeHtml(g.path)}" data-fdb-page="${h.page}">
              <span class="rel">${escapeHtml(h.tipo)}</span>
              <span>${h.page ? `<strong>p. ${h.page}</strong> — ` : ''}<span class="fd-snip">${highlight(h.snippet)}</span> </span></button>`).join('')}
          </div></details>`).join('')}
        ${state.visibleGroups < groups.length ? buildAutoLoadSentinelHtml({ id: 'fd-bib-sentinel' })
          : `<p class="fd-muted fd-end">Fim da lista — ${formatIntBr(groups.length)} de ${formatIntBr(groups.length)} ${groups.length === 1 ? 'livro' : 'livros'}.</p>`}`
        : `<p class="fd-muted">${state.searched
          ? 'Nenhuma ocorrência encontrada nesta busca. Experimente a outra etapa, acima, ou indexe mais livros no Indexador.'
          : 'Nenhuma ocorrência ainda. A contagem por tipo — citação literal, referência explícita, discussão provável — aparece com os resultados.'}</p>`}
      ${totalBooks ? '' : '<p class="fd-muted">Total da Biblioteca não lido agora.</p>'}`;
  }

  function indexadorHtml(totalBooks, cachedBooks) {
    const denominator = state.pdfTotal || totalBooks;
    const pct = denominator ? Math.min(100, Math.round(cachedBooks / denominator * 100)) : 0;
    return `
      <p class="fd-conc-ref">Indexador</p>
      <p class="fd-muted">O Indexador só prepara o texto dos PDFs para a busca alcançar mais livros. Ele não procura versículo nenhum.</p>
      <div class="fd-conc-stats">
        <div class="fd-conc-stat"><div class="fd-conc-num">${totalBooks ? formatIntBr(totalBooks) : '—'}</div><p class="fd-muted">livros registrados</p></div>
        <div class="fd-conc-stat"><div class="fd-conc-num">${formatIntBr(cachedBooks)}</div><p class="fd-muted">PDFs com texto indexado</p></div>
        <div class="fd-conc-stat"><div class="fd-conc-num">${formatIntBr(state.indexDoneSession)}</div><p class="fd-muted">indexados nesta sessão</p></div>
      </div>
      <div class="fd-conc-bar"><i style="width:${denominator ? Math.max(pct, cachedBooks ? 1 : 0) : 0}%"></i></div>
      <p class="fd-muted">Cobertura do texto: ${formatIntBr(cachedBooks)}${denominator ? ` de ${formatIntBr(denominator)} PDFs` : ''}. Livro não indexado não entra na busca no texto.</p>
      <p class="fd-conc-ref" style="font-size:17px;margin-top:18px;">Indexar em lotes</p>
      <div class="fd-row fd-conc-batch">
        ${[10, 20, 50, 100].map((n) => `<button type="button" class="fd-chip${state.indexBatch === n ? ' is-active' : ''}" data-fdb-batch="${n}" ${state.indexing ? 'disabled' : ''}>${n} PDFs</button>`).join('')}
      </div>
      <div class="fd-row" style="margin-top:10px;">
        <button type="button" class="fd-btn" data-fdb-index="1" ${state.indexing ? 'disabled' : ''}>${state.indexing ? 'Indexando…' : `Indexar próximos ${state.indexBatch} PDFs`}</button>
        <button type="button" class="fd-btn ghost" data-fdb-index-stop="1" ${state.indexing ? '' : 'disabled'}>Parar</button>
        <button type="button" class="fd-btn ghost" data-fdb-index-continue="1" ${!state.indexing && state.indexRemaining ? '' : 'disabled'}>Continuar</button>
      </div>
      ${state.indexStatus ? `<p class="fd-conc-status">${escapeHtml(state.indexStatus)}</p>` : ''}
      <div class="fd-conc-kv"><span>Último lote</span><b>${escapeHtml(state.indexLastBatch)}</b></div>
      <div class="fd-conc-kv"><span>Continua de onde parou</span><b>sim, sem refazer indexados</b></div>`;
  }

  function render() {
    withPreservedScroll(container, () => renderInner());
  }
  function renderInner() {
    const totalBooks = state.summary
      ? Number(state.summary.totalBooks || state.summary.total || state.summary.books || 0) : 0;
    const cachedBooks = state.cache ? Number(state.cache.cachedBooks || 0) : 0;
    const isIndexador = state.panel === 'indexador';
    container.innerHTML = `<div class="fd-wrap"><div class="fd-conc-rail">
      <nav class="fd-conc-nav" aria-label="Concordância da Biblioteca">
        <button type="button" class="${isIndexador ? '' : 'is-active'}" data-fdb-panel="buscador" aria-pressed="${isIndexador ? 'false' : 'true'}">Buscador<small>${state.scanning ? 'varrendo PDFs…' : 'onde o versículo aparece'}</small></button>
        <button type="button" class="${isIndexador ? 'is-active' : ''}" data-fdb-panel="indexador" aria-pressed="${isIndexador ? 'true' : 'false'}">Indexador<small>${state.indexing ? 'indexando…' : 'preparar texto dos PDFs'}</small></button>
      </nav>
      <div>${isIndexador ? indexadorHtml(totalBooks, cachedBooks) : buscadorHtml(totalBooks, cachedBooks)}</div>
    </div></div>`;
    bindControls(container);
    container.querySelectorAll('[data-fdb-panel]').forEach((btn) => btn.addEventListener('click', async () => {
      const next = btn.getAttribute('data-fdb-panel');
      if (next === state.panel) return;
      state.panel = next;
      render();
      if (next === 'indexador') {
        await refreshCounts().catch(() => null);
        if (!destroyed && state.panel === 'indexador') render();
      }
    }));
    container.querySelectorAll('[data-fdb-mode]').forEach((btn) => btn.addEventListener('click', () => {
      state.searchMode = btn.getAttribute('data-fdb-mode') === 'pdfs' ? 'pdfs' : 'rapida';
      state.error = '';
      render();
    }));
    container.querySelector('[data-fdb-run]')?.addEventListener('click', () => {
      if (state.searchMode === 'pdfs') runScan(); else runQuick();
    });
    container.querySelector('[data-fdb-cancel]')?.addEventListener('click', () => { state.cancel = true; });
    container.querySelector('[data-fdb-cmp]')?.addEventListener('click', () => {
      state.cmpOpen = !state.cmpOpen; render();
    });
    container.querySelector('[data-fdb-filters]')?.addEventListener('click', () => {
      state.filtersOpen = !state.filtersOpen; render();
    });
    container.querySelectorAll('[data-fdb-type]').forEach((btn) => btn.addEventListener('click', () => {
      state.filterType = btn.getAttribute('data-fdb-type'); state.visibleGroups = 12; render();
    }));
    container.querySelector('[data-fdb-filter]')?.addEventListener('input', (ev) => {
      state.filterText = ev.target.value;
      const pos = ev.target.selectionStart;
      render();
      const input = container.querySelector('[data-fdb-filter]');
      if (input) { input.focus(); input.setSelectionRange(pos, pos); }
    });
    container.querySelectorAll('[data-fdb-batch]').forEach((btn) => btn.addEventListener('click', () => {
      state.indexBatch = Number(btn.getAttribute('data-fdb-batch')) || 20;
      render();
    }));
    container.querySelector('[data-fdb-index]')?.addEventListener('click', () => runIndex(0));
    container.querySelector('[data-fdb-index-stop]')?.addEventListener('click', () => {
      state.indexCancel = true;
      state.indexStatus = 'Parando ao fim do PDF atual…';
      render();
    });
    container.querySelector('[data-fdb-index-continue]')?.addEventListener('click', () => runIndex(state.indexRemaining));
    container.querySelectorAll('[data-fdb-open]').forEach((btn) => btn.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('app:open-library-book', {
        detail: { bookPath: btn.getAttribute('data-fdb-open'), pageNumber: Number(btn.getAttribute('data-fdb-page')) || 0 }
      }));
    }));
    const sentinel = container.querySelector('#fd-bib-sentinel');
    if (sentinel) bindAutoLoadSentinel(container, '#fd-bib-sentinel', () => { state.visibleGroups += 12; render(); });
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  topControls(opts,
    () => state.panel === 'indexador'
      ? 'Indexador · Biblioteca'
      : `Buscador · ${refLabel(state.book, state.chapter, state.verse)}`,
    controlsHtml, bindControls,
    () => { state.summary = null; loadVerse(); refreshCounts().then(() => { if (!destroyed) render(); }); });
  loadVerse();
  return () => {
    destroyed = true; state.destroyedFlag = true;
    state.cancel = true; state.indexCancel = true;
    cmp.loader.dispose();
  };
}

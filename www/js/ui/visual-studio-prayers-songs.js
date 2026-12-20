/**
 * Estúdio Visual → Orações e Cânticos (Fase 3, lote F3-4,
 * 19/12/2026): catálogo de orações, discursos/sermões e
 * cânticos/hinos do AT e do NT no padrão Festas (cartão com
 * borda esquerda na cor do tipo), leitura do trecho na versão
 * de comparação escolhida e pontes para Bíblia, Mapa e
 * Estrutura Retórica — sem popup, rolagem infinita.
 */
import {
  buildAutoLoadSentinelHtml, bindAutoLoadSentinel, createSentinelTracker
} from '../core/auto-load-more.js';
import { formatReference } from '../core/canon.js';
import {
  PRAYERS_SPEECHES_SONGS, PRAYER_KINDS, getPrayerKind,
  listPrayersSpeechesSongs
} from '../domain/prayers-speeches-songs-catalog.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  createVerseTextLoader
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderStatusBox, renderSourceLicenseFooter,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const SCOPE_KEY = 'oracoes-canticos';
const PAGE_SIZE = 18;
const MAX_PREVIEW_VERSES = 14;
const STYLE_ID = 'vs-prayers-songs-styles';
const KIND_SINGULAR = { oracao: 'Oração', discurso: 'Discurso', cantico: 'Cântico' };

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .ps-grid { display:grid; gap:9px; grid-template-columns:1fr; }
    @media (min-width: 901px) {
      .ps-grid { grid-template-columns:1fr 1fr; align-items:start; }
    }
    .ps-verse { font-size:var(--fs-3); line-height:1.55; margin:0 0 5px; }
    .ps-verse sup { color:var(--text-muted); font-size:var(--fs-1);
      font-weight:700; margin-right:3px; }
    .ps-outline { margin:4px 0 0; padding-left:18px;
      color:var(--text-muted); font-size:var(--fs-2); line-height:1.5; }
  `;
  document.head.appendChild(style);
}

export function renderPrayersSongsTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  ensureStyles();
  const state = {
    kind: 'todos', testament: 'todos', query: '', visible: PAGE_SIZE,
    readingId: '',
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY)
  };
  const preserved = preservedViewState('vs-oracoes-canticos');
  if (preserved.snapshot) Object.assign(state, preserved.snapshot);
  state.comparisonPath = getSelectedComparisonBiblePath(SCOPE_KEY);
  state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
  function savePreserved() {
    preserved.snapshot = {
      kind: state.kind, testament: state.testament, query: state.query,
      visible: state.visible, readingId: state.readingId
    };
  }
  let destroyed = false;
  const sentinels = createSentinelTracker();
  const verseLoader = createVerseTextLoader({
    getPath: () => state.comparisonPath,
    onBatchReady: () => { if (!destroyed) render(); }
  });

  function controlsHtml() {
    return `
      <div class="ev-row" style="margin-bottom:8px;" role="group" aria-label="Tipo">
        ${PRAYER_KINDS.map((k) => `<button type="button"
          class="ev-chip${state.kind === k.id ? ' is-active' : ''}"
          data-ps-kind="${k.id}">${esc(k.label)}</button>`).join('')}
      </div>
      <div class="ev-row" style="margin-bottom:8px;" role="group" aria-label="Testamento">
        ${[['todos', 'AT e NT'], ['AT', 'Antigo Testamento'], ['NT', 'Novo Testamento']]
          .map(([id, label]) => `<button type="button"
            class="ev-chip${state.testament === id ? ' is-active' : ''}"
            data-ps-testament="${id}">${label}</button>`).join('')}
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr));">
        <label class="ev-field"><span>Buscar por personagem, tema, livro ou ocasião</span>
          <input class="ev-input" type="search" data-ps-query value="${esc(state.query)}"
            placeholder="Ex.: Ana, Pentecostes, Jerusalém…" autocomplete="off"></label>
        ${renderComparisonBibleSelectHtml(SCOPE_KEY)}
      </div>`;
  }

  function bindControls(root) {
    if (!root) return;
    root.querySelectorAll('[data-ps-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.kind = btn.getAttribute('data-ps-kind') || 'todos';
        state.visible = PAGE_SIZE;
        render();
      });
    });
    root.querySelectorAll('[data-ps-testament]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.testament = btn.getAttribute('data-ps-testament') || 'todos';
        state.visible = PAGE_SIZE;
        render();
      });
    });
    const query = root.querySelector('[data-ps-query]');
    if (query) {
      query.addEventListener('input', () => {
        state.query = query.value || '';
        state.visible = PAGE_SIZE;
        const inDropdown = !container.contains(query);
        render();
        if (!inDropdown) {
          const inp = container.querySelector('[data-ps-query]');
          if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
        } else if (typeof opts.syncTopControls === 'function') {
          opts.syncTopControls();
        }
      });
    }
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
      verseLoader.clear();
      render();
    });
  }

  function refLabel(entry) {
    const base = formatReference(entry.book, entry.chapter, entry.startVerse);
    return entry.endVerse > entry.startVerse
      ? `${base}–${entry.endVerse}` : base;
  }

  function readingHtml(entry) {
    const total = entry.endVerse - entry.startVerse + 1;
    const shown = Math.min(total, MAX_PREVIEW_VERSES);
    const verses = [];
    let loading = false;
    for (let i = 0; i < shown; i += 1) {
      const verse = entry.startVerse + i;
      const text = verseLoader.textFor(entry.book, entry.chapter, verse);
      if (text === null) loading = true;
      verses.push({ verse, text });
    }
    if (loading && verses.every((v) => !v.text)) {
      return `<p class="ev-muted">Lendo a passagem na versão escolhida (${esc(state.comparisonLabel || 'Bíblia instalada')})…</p>`;
    }
    const body = verses.filter((v) => v.text).map((v) => (
      `<p class="ps-verse"><sup>${v.verse}</sup>${esc(v.text)}</p>`)).join('');
    return `${body || '<p class="ev-muted">Sem texto deste trecho na versão escolhida.</p>'}
      ${total > shown
        ? `<p class="ev-muted">Trecho longo (${total} versículos): mostrando os primeiros ${shown}; abra na Bíblia para ler tudo.</p>`
        : ''}`;
  }

  function entryCard(entry) {
    const kind = getPrayerKind(entry.kind);
    const reading = state.readingId === entry.id;
    return `<article class="ev-card" style="border-left:4px solid ${kind.color};">
      <div class="ev-card-head">
        <span class="ev-cat" style="color:${kind.color};">
          ${esc(KIND_SINGULAR[entry.kind] || entry.kind)} · ${entry.testament}</span>
        <span>
          <button type="button" class="ev-ref-pill"
            data-ps-open="${entry.book}:${entry.chapter}:${entry.startVerse}">${esc(refLabel(entry))}</button></span>
      </div>
      <div class="ev-title">${esc(entry.title)}</div>
      <p class="ev-muted" style="margin:0;">
        Quem fala: <strong>${esc(entry.speaker)}</strong> · Para: ${esc(entry.audience)}
        ${entry.placeName ? `<br>Local: ${esc(entry.placeName)}` : ''}
        <br>Contexto: ${esc(entry.occasion)}</p>
      <details class="ev-about">
        <summary>Estrutura / pontos principais ▾</summary>
        <ul class="ps-outline">${entry.outline.map((point) => `<li>${esc(point)}</li>`).join('')}</ul>
      </details>
      ${reading ? readingHtml(entry) : ''}
      <div class="ev-row">
        <button type="button" class="ev-btn ghost small" data-ps-read="${esc(entry.id)}"
          aria-expanded="${reading ? 'true' : 'false'}">
          ${reading ? 'Fechar leitura' : 'Ler passagem'}</button>
        <button type="button" class="ev-btn ghost small"
          data-ps-open="${entry.book}:${entry.chapter}:${entry.startVerse}">Abrir na Bíblia</button>
        ${entry.placeName
          ? `<button type="button" class="ev-btn ghost small" data-ps-map="${esc(entry.placeName)}">Ver local no Mapa</button>`
          : ''}
        ${opts.onOpenTab
          ? `<button type="button" class="ev-btn ghost small"
              data-ps-rhetoric="${entry.book}:${entry.chapter}:${entry.startVerse}">Estrutura Retórica</button>`
          : ''}
      </div>
    </article>`;
  }

  function render() {
    sentinels.clearAll();
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    const filtered = listPrayersSpeechesSongs({
      kind: state.kind, testament: state.testament, query: state.query
    });
    const shown = filtered.slice(0, state.visible);
    container.innerHTML = `<div class="ev-wrap" style="box-sizing:border-box;">
      ${opts.docked ? '' : `<section class="vs-card">${controlsHtml()}</section>`}
      <p class="ev-intro">Orações, discursos e cânticos da Bíblia com quem fala, ocasião
        e pontos principais — leia o trecho aqui na versão escolhida ou abra na Bíblia.</p>
      <p class="ev-muted">Exibindo <strong>${shown.length}</strong> de ${filtered.length} ${filtered.length === 1 ? 'registro' : 'registros'}
        de ${PRAYERS_SPEECHES_SONGS.length} no catálogo.</p>
      ${filtered.length
        ? `<div class="ps-grid">${shown.map(entryCard).join('')}</div>`
        : renderStatusBox({
          kind: 'empty', title: 'Nenhum registro neste filtro',
          message: 'Troque o tipo/testamento ou limpe a busca para ver o catálogo completo.'
        })}
      ${state.visible < filtered.length
        ? buildAutoLoadSentinelHtml({ id: 'ps-sentinel' })
        : (filtered.length ? renderEndOfList(`Fim da lista — ${filtered.length} ${filtered.length === 1 ? 'registro' : 'registros'}.`) : '')}
      ${renderSourceLicenseFooter([
        { label: 'Catálogo de orações, discursos e cânticos', license: 'curadoria do aplicativo, referências conferíveis na Bíblia' },
        { label: 'Texto da passagem', license: 'versão escolhida por você entre as Bíblias instaladas' }
      ])}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    container.querySelectorAll('[data-ps-read]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-ps-read');
        state.readingId = state.readingId === id ? '' : id;
        render();
      });
    });
    container.querySelectorAll('[data-ps-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = String(btn.getAttribute('data-ps-open') || '')
          .split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof opts.onNavigateVerse === 'function') {
          opts.onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
    container.querySelectorAll('[data-ps-map]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const placeName = btn.getAttribute('data-ps-map') || '';
        if (!placeName) return;
        window.dispatchEvent(new CustomEvent('app:open-maps', {
          detail: { initialPlace: { name: placeName, originalName: placeName, nameEn: placeName } }
        }));
      });
    });
    container.querySelectorAll('[data-ps-rhetoric]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = String(btn.getAttribute('data-ps-rhetoric') || '')
          .split(':').map(Number);
        if (typeof opts.onOpenTab === 'function' && book > 0) {
          opts.onOpenTab('estrutura-retorica', { book, chapter, verse });
        }
      });
    });
    const sentinel = container.querySelector('#ps-sentinel');
    if (sentinel) {
      sentinels.track(bindAutoLoadSentinel(container, '#ps-sentinel', () => {
        state.visible += PAGE_SIZE;
        render();
      }));
    }
    savePreserved();
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => {
        const parts = [getPrayerKind(state.kind).label];
        if (state.testament !== 'todos') parts.push(state.testament);
        if (state.comparisonLabel) parts.push(state.comparisonLabel);
        if (state.query.trim()) parts.push(`"${state.query.trim()}"`);
        return parts.join(' · ');
      },
      hasDot: () => state.kind !== 'todos' || state.testament !== 'todos'
        || Boolean(state.query.trim()),
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot)
    });
  }
  render();
  return () => {
    savePreserved();
    destroyed = true;
    verseLoader.dispose();
    sentinels.clearAll();
  };
}

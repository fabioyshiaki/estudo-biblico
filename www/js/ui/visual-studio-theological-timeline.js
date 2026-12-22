/**
 * Estúdio Visual → Linha Teológica (Fase 3, lote F3-3,
 * 19/12/2026): um tema atravessando o cânone em 7 faixas
 * (Pentateuco → Apocalipse), com ocorrências do Texto
 * Original por código Strong e cruzamento com Tópicos de
 * Nave, Profecias e 613 Mandamentos já instalados.
 *
 * Ocorrências são Fato; agrupar catálogos por termo é Modelo.
 * Versão de comparação escolhível para a prévia dos versículos;
 * sem popup (pílula abre na Bíblia pela regra do painel);
 * grupos nascem fechados; rolagem infinita nas ocorrências.
 */
import {
  buildAutoLoadSentinelHtml, bindAutoLoadSentinel, createSentinelTracker
} from '../core/auto-load-more.js';
import {
  THEOLOGICAL_THEMES, loadTheologicalTimeline
} from '../formats/theological-timeline-service.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  createVerseTextLoader
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderStatusBox, renderSourceLicenseFooter,
  renderPassagePill, bindPassagePills, renderEndOfList,
  captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const SCOPE_KEY = 'linha-teologica';
const PAGE_SIZE = 24;
const STYLE_ID = 'vs-theological-timeline-styles';

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .tt-eras { display:grid; grid-template-columns:repeat(7,minmax(0,1fr));
      gap:6px; }
    @media (max-width: 860px) {
      .tt-eras { display:flex; overflow-x:auto; padding-bottom:4px;
        -webkit-overflow-scrolling:touch; }
      .tt-era { flex:0 0 104px; }
    }
    .tt-era { border:1px solid var(--border); border-radius:var(--radius-card);
      background:var(--bg-app); color:var(--text-main); padding:9px 8px;
      font:inherit; text-align:left; cursor:pointer; min-width:0;
      box-sizing:border-box; display:flex; flex-direction:column; gap:3px; }
    .tt-era.is-active { border-color:var(--accent);
      background:var(--accent-soft); }
    .tt-era:disabled { opacity:.55; cursor:default; }
    .tt-era-name { font-size:var(--fs-1); font-weight:800;
      text-transform:uppercase; letter-spacing:.03em; line-height:1.3;
      color:var(--text-muted); min-height:2.6em; overflow-wrap:break-word; }
    .tt-era-count { font-size:var(--fs-4); font-weight:800; }
    .tt-era:focus-visible, .ev-chip:focus-visible {
      outline:2px solid var(--focus-ring, var(--accent)); outline-offset:2px; }
  `;
  document.head.appendChild(style);
}

export function renderTheologicalTimelineTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  ensureStyles();
  const state = {
    themeId: 'alianca', query: '', activeEra: '', visible: PAGE_SIZE,
    busy: false, error: '', errorDetail: '', result: null,
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY)
  };
  const preserved = preservedViewState('vs-linha-teologica');
  if (preserved.snapshot) Object.assign(state, preserved.snapshot);
  state.busy = false;
  state.comparisonPath = getSelectedComparisonBiblePath(SCOPE_KEY);
  state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
  const restored = Boolean(state.result);
  function savePreserved() {
    preserved.snapshot = {
      themeId: state.themeId, query: state.query,
      activeEra: state.activeEra, visible: state.visible,
      result: state.result
    };
  }
  let destroyed = false;
  let runSeq = 0;
  const sentinels = createSentinelTracker();
  const verseLoader = createVerseTextLoader({
    getPath: () => state.comparisonPath,
    onBatchReady: () => { if (!destroyed) render(); }
  });

  function controlsHtml() {
    return `
      <div class="ev-row" style="margin-bottom:8px;" role="group" aria-label="Temas prontos">
        ${THEOLOGICAL_THEMES.map((t) => `<button type="button"
          class="ev-chip${state.themeId === t.id ? ' is-active' : ''}"
          data-tt-theme="${t.id}">${esc(t.label)}</button>`).join('')}
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr));">
        <label class="ev-field"><span>Tema livre ou código Strong</span>
          <input class="ev-input" type="search" data-tt-query value="${esc(state.query)}"
            placeholder="Ex.: aliança, H1285, G1242…" autocomplete="off"></label>
        ${renderComparisonBibleSelectHtml(SCOPE_KEY)}
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" data-tt-run="1" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Cruzando o tema…' : 'Cruzar tema'}</button>
        <span class="ev-muted">Tema pronto usa os códigos Strong do AT e do NT;
          termo livre busca nos catálogos instalados.</span>
      </div>`;
  }

  function bindControls(root) {
    if (!root) return;
    root.querySelectorAll('[data-tt-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.themeId = btn.getAttribute('data-tt-theme') || '';
        state.query = '';
        runSearch();
      });
    });
    const query = root.querySelector('[data-tt-query]');
    if (query) {
      query.addEventListener('input', () => { state.query = query.value || ''; });
      query.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          state.themeId = '';
          runSearch();
        }
      });
    }
    root.querySelector('[data-tt-run]')?.addEventListener('click', () => {
      if (state.query.trim()) state.themeId = '';
      runSearch();
    });
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
      verseLoader.clear();
      render();
    });
  }

  async function runSearch() {
    if (state.busy) return;
    const seq = ++runSeq;
    state.busy = true;
    state.error = '';
    state.errorDetail = '';
    state.visible = PAGE_SIZE;
    render();
    try {
      const result = await loadTheologicalTimeline({
        themeId: state.themeId, query: state.query
      });
      if (destroyed || seq !== runSeq) return;
      state.result = result;
      if (state.activeEra
        && !result.eras.some((b) => b.era.id === state.activeEra && b.count > 0)) {
        state.activeEra = '';
      }
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.result = null;
      state.error = 'Não foi possível cruzar o tema agora. Confira os módulos instalados e tente de novo.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false;
        render();
      }
    }
  }

  function erasHtml(result) {
    const max = Math.max(1, ...result.eras.map((b) => b.count));
    return `<div class="tt-eras" role="group" aria-label="Faixas canônicas">
      ${result.eras.map((bucket) => `
        <button type="button" class="tt-era${state.activeEra === bucket.era.id ? ' is-active' : ''}"
          data-tt-era="${bucket.era.id}" ${bucket.count ? '' : 'disabled'}
          aria-pressed="${state.activeEra === bucket.era.id ? 'true' : 'false'}"
          title="${esc(bucket.era.label)}">
          <span class="tt-era-name">${esc(bucket.era.label)}</span>
          <span class="tt-era-count">${bucket.count}</span>
          <span class="ev-bar-track"><span class="ev-bar-fill"
            style="display:block;width:${Math.round((bucket.count / max) * 100)}%;"></span></span>
          <span class="ev-muted">${bucket.count === 1 ? 'ocorrência' : 'ocorrências'}</span>
        </button>`).join('')}
    </div>
    <p class="ev-muted">Toque numa faixa para filtrar as passagens daquela época canônica;
      toque de novo para ver todas.</p>`;
  }

  function occurrenceCard(occ) {
    const text = verseLoader.textFor(occ.book, occ.chapter, occ.verse);
    return `<article class="ev-card" data-tt-occ="1">
      <div class="ev-card-head">
        ${renderPassagePill(occ.book, occ.chapter, occ.verse)}
        ${occ.strong ? `<span class="ev-badge">${esc(occ.strong)}</span>` : ''}
      </div>
      <div class="ev-original">${esc(occ.surface || occ.lemma || '')}
        ${occ.translit ? `<span class="ev-muted">(${esc(occ.translit)})</span>` : ''}
        ${occ.lemma && occ.lemma !== occ.surface ? `<span class="ev-muted">· ${esc(occ.lemma)}</span>` : ''}
      </div>
      <div class="ev-verse">${text === null
        ? '<span class="ev-muted">Lendo o texto na versão escolhida…</span>'
        : text
          ? `“${esc(text)}” <span class="ev-muted">(${esc(state.comparisonLabel || 'versão escolhida')})</span>`
          : '<span class="ev-muted">Sem texto deste versículo na versão escolhida.</span>'}</div>
    </article>`;
  }

  function occurrencesHtml(result) {
    const buckets = state.activeEra
      ? result.eras.filter((b) => b.era.id === state.activeEra)
      : result.eras;
    const verses = buckets.flatMap((b) => b.verses);
    if (!verses.length) {
      return renderStatusBox({
        kind: 'empty', title: 'Sem ocorrências no Texto Original',
        message: result.sources.originalAvailable
          ? 'Nenhuma ocorrência deste tema foi encontrada na base do Texto Original. Tente um tema pronto ou um código Strong (ex.: H1285).'
          : 'A base do Texto Original não respondeu neste aparelho. Os catálogos abaixo continuam valendo; confira a base e tente de novo.'
      });
    }
    const shown = verses.slice(0, state.visible);
    return `<div class="ev-grid">${shown.map(occurrenceCard).join('')}</div>
      ${state.visible < verses.length
        ? buildAutoLoadSentinelHtml({ id: 'tt-sentinel' })
        : renderEndOfList(`Fim da lista — ${verses.length} ${verses.length === 1 ? 'versículo' : 'versículos'} nesta seleção.`)}`;
  }

  function groupHtml({ title, summary, bodyHtml }) {
    return `<details class="ev-group">
      <summary><span>${esc(title)}</span>
        <span class="ev-group-summary">${esc(summary)}</span></summary>
      <div class="ev-group-body">${bodyHtml}</div>
    </details>`;
  }

  function catalogGroupsHtml(result) {
    const { nave, prophecies, commandments } = result.sources;
    const missing = (name) => `<p class="ev-muted">${esc(name)} não está instalado ou não respondeu neste aparelho; as outras fontes continuam valendo.</p>`;
    const naveBody = nave === null ? missing('O Índice Tópico de Nave')
      : nave.length
        ? nave.map((topic) => `<div class="ev-card">
            <div class="ev-card-head"><strong>${esc(topic.name)}</strong>
              <span class="ev-badge">${topic.refCount} ${topic.refCount === 1 ? 'referência' : 'referências'}</span></div>
            <div class="ev-row">${topic.refs.map((ref) => renderPassagePill(ref.book, ref.chapter, ref.verse)).join('')}</div>
          </div>`).join('')
        : '<p class="ev-muted">Nenhum tópico de Nave com este termo.</p>';
    const propheciesBody = prophecies === null ? missing('O comentário Profecias Payne')
      : prophecies.length
        ? prophecies.map((item) => `<div class="ev-card">
            <div class="ev-card-head">
              ${item.ref
                ? renderPassagePill(item.ref.book, item.ref.chapter, item.ref.verse, item.refLabel)
                : `<strong>${esc(item.refLabel || 'Profecia')}</strong>`}
              ${item.prophet ? `<span class="ev-badge">${esc(item.prophet)}</span>` : ''}
            </div>
            ${item.desc ? `<p class="ev-muted" style="margin:0;">${esc(item.desc)}</p>` : ''}
          </div>`).join('')
        : '<p class="ev-muted">Nenhuma profecia ligada a este termo.</p>';
    const commandmentsBody = commandments === null ? missing('O módulo dos 613 Mandamentos')
      : commandments.length
        ? commandments.map((item) => `<div class="ev-card">
            <div class="ev-card-head">
              ${item.ref
                ? renderPassagePill(item.ref.book, item.ref.chapter, item.ref.verse, item.refLabel)
                : `<strong>${esc(item.refLabel || 'Mandamento')}</strong>`}
              <span class="ev-badge">nº ${esc(String(item.n ?? ''))}</span>
            </div>
            <p class="ev-muted" style="margin:0;">${esc(item.conceito)}</p>
          </div>`).join('')
        : '<p class="ev-muted">Nenhum dos 613 Mandamentos ligado a este termo.</p>';
    return `<div data-accordion-group style="display:flex;flex-direction:column;gap:9px;">
      ${groupHtml({
        title: 'Tópicos de Nave correspondentes',
        summary: nave === null ? 'módulo ausente' : `${nave.length}`,
        bodyHtml: naveBody
      })}
      ${groupHtml({
        title: 'Profecias e cumprimentos ligados',
        summary: prophecies === null ? 'módulo ausente' : `${prophecies.length}`,
        bodyHtml: propheciesBody
      })}
      ${groupHtml({
        title: '613 Mandamentos relacionados',
        summary: commandments === null ? 'módulo ausente' : `${commandments.length}`,
        bodyHtml: commandmentsBody
      })}
    </div>`;
  }

  function bodyHtml() {
    if (state.busy && !state.result) {
      return renderStatusBox({
        kind: 'loading', title: 'Cruzando o tema no cânone…',
        message: 'Contando ocorrências no Texto Original e procurando o tema em Nave, Profecias e 613 Mandamentos.'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível cruzar o tema',
        message: state.error, copyableDetail: state.errorDetail
      });
    }
    const result = state.result;
    if (!result) {
      return renderStatusBox({
        kind: 'empty', title: 'Um tema do Gênesis ao Apocalipse',
        message: 'Escolha um tema pronto ou digite uma palavra/código Strong para ver onde ele aparece em cada época canônica.'
      });
    }
    const strongs = result.resolved.strongs.length
      ? ` · códigos ${result.resolved.strongs.join(' + ')}` : '';
    return `
      <p class="ev-muted"><strong>${esc(result.resolved.label)}</strong>${esc(strongs)} ·
        <strong>${result.totalOccurrences}</strong>
        ${result.totalOccurrences === 1 ? 'ocorrência' : 'ocorrências'} no Texto Original${result.truncated ? ' (lista longa: contagem parcial nas primeiras 500 por código)' : ''}
        · cruzamento por termo nos catálogos.</p>
      ${erasHtml(result)}
      ${occurrencesHtml(result)}
      ${catalogGroupsHtml(result)}
      ${renderSourceLicenseFooter([
        { label: 'Texto Original (análise dos originais)', license: 'base local do aparelho' },
        { label: 'Tópicos de Nave, Profecias e 613 Mandamentos', license: 'módulos instalados no aparelho' },
        { label: 'Texto de comparação', license: 'versão escolhida por você entre as Bíblias instaladas' }
      ])}`;
  }

  function render() {
    sentinels.clearAll();
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    container.innerHTML = `<div class="ev-wrap" style="box-sizing:border-box;">
      ${opts.docked ? '' : `<section class="vs-card">${controlsHtml()}</section>`}
      <p class="ev-intro">Como um tema atravessa a Bíblia: ocorrências por época canônica,
        do Pentateuco ao Apocalipse, com as passagens para abrir e ler.</p>
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    container.querySelectorAll('[data-tt-era]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const eraId = btn.getAttribute('data-tt-era') || '';
        state.activeEra = state.activeEra === eraId ? '' : eraId;
        state.visible = PAGE_SIZE;
        render();
      });
    });
    bindPassagePills(container, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
    const sentinel = container.querySelector('#tt-sentinel');
    if (sentinel) {
      sentinels.track(bindAutoLoadSentinel(container, '#tt-sentinel', () => {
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
        const theme = THEOLOGICAL_THEMES.find((t) => t.id === state.themeId);
        const parts = [`Tema: ${theme ? theme.label : (state.query.trim() || '—')}`];
        if (state.comparisonLabel) parts.push(state.comparisonLabel);
        return parts.join(' · ');
      },
      hasDot: () => state.themeId !== 'alianca' || Boolean(state.query.trim()),
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => runSearch()
    });
  }
  render();
  if (!restored) runSearch();
  return () => {
    savePreserved();
    destroyed = true;
    runSeq += 1;
    verseLoader.dispose();
    sentinels.clearAll();
  };
}

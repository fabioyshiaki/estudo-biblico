/**
 * Exegese → Variantes e Impacto (Item 6 do plano das 24 ferramentas,
 * 19/12/2026).
 *
 * Variantes do capítulo ranqueadas por impacto exegético objetivo
 * (Gramática, Sentido, Tradução, Peso doutrinário aparente — fórmula
 * declarada), separando a famosa que pouco altera da pequena que
 * muda a frase. Tocar num cartão abre as leituras lado a lado com
 * testemunhas (Fato), o texto na versão de comparação escolhida,
 * manuscritos CNTR e nota HOTTP quando existirem, e grupo fechado
 * com o que dizem os comentários instalados. Aviso obrigatório: a
 * pontuação é régua de organização, nunca medida de importância
 * teológica. Rolagem infinita; sem popup.
 */
import { CANON_BOOKS, formatReference } from '../core/canon.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel } from '../core/auto-load-more.js';
import { store } from '../core/store.js';
import {
  getChapterVariants, getVariantDetail
} from '../formats/variants-impact-service.js';
import { myswordCommentaryAdapter } from '../formats/mysword-commentary.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  readVersePlainText
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const SCOPE_KEY = 'variantes-impacto';
const PAGE_SIZE = 12;
const FILTERS = [
  ['todas', 'Todas'],
  ['traducao', 'Afeta a tradução'],
  ['argumento', 'Afeta o argumento'],
  ['gramatica', 'Gramática']
];
const MARKER_LABELS = {
  gramatica: 'Gramática',
  sentido: 'Sentido',
  traducao: 'Tradução',
  doutrinario: 'Peso aparente'
};

function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const preserved = preservedViewState('variants-impact');

export function mountExegesisVariantsImpactView({
  containerEl,
  book = 45, chapter = 5, verse = 1,
  onNavigateVerse = null,
  onOpenResource = null
} = {}) {
  if (!containerEl) return { destroy() {}, refresh() {}, navigateTo() {} };
  ensureEvidenceUiStyles();
  const state = {
    book: Number(book) || 45,
    chapter: Number(chapter) || 1,
    verse: Number(verse) || 1,
    filter: preserved.filter || 'todas',
    busy: false, error: '', errorDetail: '', result: preserved.result || null,
    selectedId: preserved.selectedId || '', visible: PAGE_SIZE,
    detail: null, detailLoading: false,
    comments: null, commentsLoading: false, commentsError: '',
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY),
    verseTexts: new Map(), verseLoading: new Set()
  };
  let destroyed = false;
  let runSeq = 0;

  async function run() {
    const seq = ++runSeq;
    let renderedFinal = false;
    state.busy = true;
    state.error = '';
    state.errorDetail = '';
    render();
    try {
      const result = await getChapterVariants({
        book: state.book, chapter: state.chapter
      });
      if (destroyed || seq !== runSeq) return;
      state.result = result;
      state.visible = PAGE_SIZE;
      const focus = result.items.find((item) => item.verse === state.verse);
      state.selectedId = focus ? focus.id : '';
      // EE-3: busy desliga antes do detalhe, e o render do
      // loadDetail é o único final (sem flash de duplo render).
      state.busy = false;
      if (focus) {
        loadDetail(focus);
        renderedFinal = true;
      }
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.result = null;
      state.error = 'Não foi possível reunir as variantes deste capítulo agora. Tente de novo.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false;
        if (!renderedFinal) render();
      }
    }
  }

  async function loadDetail(item) {
    state.detail = null;
    state.comments = null;
    state.commentsError = '';
    state.detailLoading = true;
    render();
    const detail = await getVariantDetail(item).catch(() => null);
    if (destroyed || state.selectedId !== item.id) return;
    state.detail = detail;
    state.detailLoading = false;
    render();
  }

  async function loadComments(item) {
    if (state.commentsLoading) return;
    state.commentsLoading = true;
    state.commentsError = '';
    render();
    const withTimeout = (promise) => Promise.race([
      Promise.resolve(promise),
      new Promise((resolve) => { setTimeout(() => resolve(null), 8000); })
    ]);
    try {
      const mods = (store.getCommentaries ? store.getCommentaries() : [])
        .slice(0, 6);
      if (!mods.length) {
        state.comments = [];
        state.commentsError = 'Nenhum comentário instalado no aparelho.';
      } else {
        const results = await Promise.all(mods.map(async (mod) => {
          const entries = await withTimeout(myswordCommentaryAdapter
            .getEntriesForPassage(mod.path, item.book, item.chapter, item.verse)
            .catch(() => []));
          const first = Array.isArray(entries) ? entries[0] : null;
          if (!first) return null;
          return {
            title: mod.abbr || mod.title || 'Comentário',
            text: stripHtml(first.html || first.raw || first.text || '')
              .slice(0, 700)
          };
        }));
        state.comments = results.filter((r) => r && r.text);
      }
    } catch (err) {
      state.comments = [];
      state.commentsError = 'Não foi possível carregar os comentários agora.';
    } finally {
      state.commentsLoading = false;
      if (!destroyed) render();
    }
  }

  function verseTextFor(item) {
    if (!state.comparisonPath) return null;
    const key = `${state.comparisonPath}|${item.book}|${item.chapter}|${item.verse}`;
    if (state.verseTexts.has(key)) return state.verseTexts.get(key);
    if (!state.verseLoading.has(key)) {
      state.verseLoading.add(key);
      readVersePlainText(state.comparisonPath, item.book, item.chapter, item.verse)
        .then((text) => { state.verseTexts.set(key, text || ''); })
        .catch(() => { state.verseTexts.set(key, ''); })
        .finally(() => {
          state.verseLoading.delete(key);
          if (!destroyed) render();
        });
    }
    return null;
  }

  function filteredItems() {
    const items = state.result ? state.result.items : [];
    if (state.filter === 'traducao') {
      return items.filter((i) => i.markers.traducao.value >= 0.7);
    }
    if (state.filter === 'argumento') {
      return items.filter((i) => i.markers.sentido.value >= 0.6
        || i.markers.doutrinario.value >= 0.5);
    }
    if (state.filter === 'gramatica') {
      return items.filter((i) => i.markers.gramatica.value >= 0.8);
    }
    return items;
  }

  function controlsHtml() {
    return `
      <div class="ev-row" style="margin-bottom:8px;">
        <button type="button" class="ev-chip" data-vi-recipe="rm5">Romanos 5 — ἔχομεν × ἔχωμεν (5:1)</button>
        <button type="button" class="ev-chip" data-vi-recipe="jo5">1 João 5 — a fama do v. 7</button>
        <button type="button" class="ev-chip" data-vi-recipe="mc16">Marcos 16 — o final</button>
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr));">
        <label class="ev-field"><span>Livro</span>
          <select class="ev-select" data-vi="book" aria-label="Livro">
            ${CANON_BOOKS.filter((b) => b.id <= 66).map((b) => `<option value="${b.id}"${b.id === state.book ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select></label>
        <label class="ev-field"><span>Capítulo</span>
          <input class="ev-input" type="number" min="1" data-vi="chapter" value="${state.chapter}"></label>
        <div style="grid-column:1/-1;">${renderComparisonBibleSelectHtml(SCOPE_KEY)}</div>
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" data-vi-run="1" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Reunindo…' : 'Ranquear variantes do capítulo'}</button>
      </div>
      <div class="ev-row" style="margin-top:8px;" role="group" aria-label="Filtros de impacto">
        ${FILTERS.map(([id, label]) => `
          <button type="button" class="ev-chip${state.filter === id ? ' is-active' : ''}"
            data-vi-filter="${id}">${esc(label)}</button>`).join('')}
      </div>`;
  }

  function markersHtml(item) {
    return Object.entries(MARKER_LABELS).map(([key, label]) => {
      const marker = item.markers[key];
      const pct = Math.round(marker.value * 100);
      return `<div class="ev-kv"><span>${esc(label)}</span>
        <span>${pct}% · ${esc(marker.reason)}</span></div>
        <div class="ev-bar-track"><div class="ev-bar-fill" style="width:${pct}%;"></div></div>`;
    }).join('');
  }

  function detailHtml(item) {
    const text = verseTextFor(item);
    const detail = state.detail;
    const commentsBody = state.commentsLoading
      ? '<p class="ev-muted">Carregando comentários instalados…</p>'
      : state.commentsError
        ? `<p class="ev-muted">${esc(state.commentsError)}</p>`
        : !state.comments
          ? `<div><button type="button" class="ev-btn ghost small" data-vi-comments="1">Carregar comentários instalados deste versículo</button></div>`
          : state.comments.length
            ? state.comments.map((c) => `
              <article style="display:flex;flex-direction:column;gap:5px;padding:10px 0;border-top:1px solid var(--border);"><div class="ev-title">${esc(c.title)}</div>
              <div class="ev-muted">${esc(c.text)}</div></article>`).join('')
            : '<p class="ev-muted">Nenhum comentário instalado traz texto para este versículo.</p>';
    return `<section class="ev-card" style="border-left-color:var(--accent);">
      <div class="ev-card-head">
        ${renderPassagePill(item.book, item.chapter, item.verse)}
        <span>impacto ${item.score}/100</span>
      </div>
      <div class="ev-title">${esc(item.title)}</div>
      ${item.summary ? `<p class="ev-muted" style="margin:0;">${esc(item.summary)}</p>` : ''}
      ${markersHtml(item)}
      <div class="ev-cat" style="margin-top:6px;">Leituras e testemunhas </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:9px;align-items:start;">
        ${item.readings.length ? item.readings.map((reading) => `
          <article style="display:flex;flex-direction:column;gap:5px;padding:4px 0 4px 12px;border-left:3px solid var(--border);min-width:0;">
            <div class="ev-cat">${esc(reading.witness || 'Testemunha')}</div>
            <div class="ev-original">${esc(reading.text || '(omite o trecho)')}</div>
            ${reading.note ? `<p class="ev-muted" style="margin:0;">${esc(reading.note)}</p>` : ''}
          </article>`).join('')
          : '<p class="ev-muted">A fonte não lista o texto das leituras para esta colação.</p>'}
      </div>
      <div class="ev-verse"><strong>Na versão escolhida${state.comparisonLabel ? ` (${esc(state.comparisonLabel)})` : ''}:</strong>
        ${text === null ? 'carregando…'
          : text ? esc(text)
            : 'esta versão não traz o versículo ou não pôde ser lida — sem alinhamento, não afirmo qual leitura ela segue.'}</div>
      <p class="ev-note">Sem alinhamento palavra a palavra entre a leitura e a versão escolhida, a tela mostra o texto dela sem declarar qual leitura ela segue — confira pelo sentido.</p>
      ${state.detailLoading ? '<p class="ev-muted">Carregando manuscritos CNTR e nota HOTTP…</p>' : ''}
      ${detail ? `
        <div class="ev-cat" style="margin-top:6px;">Manuscritos gregos antigos (CNTR) </div>
        ${detail.cntrReadings.length
          ? (detail.cntrReadings.length > 6
              ? `<p class="ev-muted" style="margin:0;">Mostrando 6 de ${detail.cntrReadings.length} leituras CNTR.</p>` : '')
            + detail.cntrReadings.slice(0, 6).map((r) => `
            <div class="ev-kv"><span>${esc(r.witnesses.join(', ') || 'Testemunhas')}</span>
            <span>${esc(r.text)}</span></div>`).join('')
          : `<p class="ev-muted">${detail.cntrError
            ? 'Módulo CNTRManuscritos não encontrado no aparelho; esta parte fica vazia.'
            : 'Nenhuma leitura CNTR para este versículo.'}</p>`}
        <div class="ev-cat" style="margin-top:6px;">Nota HOTTP (UBS)</div>
        ${detail.hottp.length
          ? detail.hottp.map((h) => `
            <p class="ev-muted" style="margin:0;">${esc(h.observacao || h.sugestao || h.referencia)}</p>`).join('')
          : `<p class="ev-muted">${detail.hottpError
            ? 'Módulo UBSOpenLicense não encontrado no aparelho; sem nota HOTTP aqui.'
            : 'Sem nota HOTTP para este versículo.'}</p>`}` : ''}
      ${typeof onOpenResource === 'function' ? `<div class="ev-row" style="margin-top:8px;">
        <span class="ev-muted">Ferramentas irmãs neste versículo:</span>
        <button type="button" class="ev-btn ghost small" data-vi-cross="variantes-versoes">Variantes e Versões</button>
        <button type="button" class="ev-btn ghost small" data-vi-cross="leitor-manuscrito">Leitor de Manuscrito</button>
      </div>` : ''}
      <div data-accordion-group="variantes-impacto" style="display:flex;flex-direction:column;gap:9px;margin-top:8px;">
        ${renderCollapsibleGroup({
          title: 'O que dizem os comentários instalados',
          summary: formatReference(item.book, item.chapter, item.verse),
          bodyHtml: commentsBody
        })}
      </div>
    </section>`;
  }

  function bodyHtml() {
    if (state.busy && !state.result) {
      return renderStatusBox({
        kind: 'loading', title: 'Reunindo variantes…',
        message: 'Lendo as colações do capítulo e as diferenças de edição instaladas.'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível reunir as variantes',
        message: state.error, copyableDetail: state.errorDetail
      }) + '<div><button type="button" class="ev-btn ghost" data-vi-run="1">Tentar de novo</button></div>';
    }
    const result = state.result;
    if (!result) return '';
    const items = filteredItems();
    const visible = items.slice(0, state.visible);
    return `
      <p class="ev-note"><strong>A pontuação é uma régua de organização para estudo — nunca uma medida de importância teológica.</strong>
      Fórmula declarada: Gramática×30 + Sentido×30 + Tradução×25 + Peso doutrinário aparente×15, cada marcador de 0 a 1 com a razão no cartão.</p>
      ${result.bibcritMissing ? `<p class="ev-note">${esc(result.bibcritMissing)} As diferenças de edição SBLGNT × Nestle 1904 continuam listadas quando existirem.</p>` : ''}
      ${!items.length ? renderStatusBox({
        kind: 'empty', title: 'Nenhuma variante neste filtro',
        message: state.filter === 'todas'
          ? 'As fontes instaladas não registram variante para este capítulo. Troque de capítulo ou confira os módulos BibCrit_PT_ARC e a base do Texto Original.'
          : 'Nenhuma variante do capítulo passa neste filtro. Volte para «Todas» para ver a lista completa.'
      }) : `
      <div style="display:flex;flex-direction:column;gap:9px;">
        ${visible.map((item) => `
          <button type="button" class="ev-card" data-vi-item="${esc(item.id)}"
            style="cursor:pointer;width:100%;font:inherit;border-left-color:var(--accent);${item.id === state.selectedId ? 'outline:2px solid var(--accent);' : ''}"
            aria-pressed="${item.id === state.selectedId}">
            <span class="ev-card-head">
              <span class="ev-cat">${esc(item.refPt)} · ${esc(item.source)}</span>
              <span>${item.score}/100</span>
            </span>
            <span class="ev-title">${esc(item.title)}</span>
            <span class="ev-muted">${Object.entries(MARKER_LABELS)
              .map(([key, label]) => `${label} ${Math.round(item.markers[key].value * 100)}%`)
              .join(' · ')}</span>
            <span class="ev-muted">${item.readings.slice(0, 2)
              .map((r) => `${esc(r.witness)}: ${esc((r.text || '(omite)').slice(0, 90))}`)
              .join(' × ')}</span>
          </button>
          ${item.id === state.selectedId ? detailHtml(item) : ''}`).join('')}
      </div>
      ${state.visible < items.length
        ? buildAutoLoadSentinelHtml({ id: 'vi-sentinel', text: 'Carregando mais variantes…' })
        : renderEndOfList()}`}
      ${renderSourceLicenseFooter([
        { label: 'BibCrit_PT_ARC', license: 'colações em português, módulo instalado' },
        { label: 'SBLGNT × Nestle 1904', license: 'diferenças de edição da base do Texto Original' },
        { label: 'CNTRManuscritos e UBSOpenLicense (HOTTP)', license: 'módulos instalados, quando presentes' }
      ])}`;
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(containerEl);
    containerEl.innerHTML = `<div class="ev-wrap" style="padding:12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${controlsHtml()}
        <p class="ev-intro">Variantes do capítulo ordenadas pelo impacto real na leitura.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Como usar: filtre pelo tipo de impacto e abra uma variante para ver evidência, fórmula do ranking e comentários. A famosa que pouco altera fica separada da pequena que muda a frase.</p></details>
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(containerEl, prevScrollTop);
    bind();
  }

  function bind() {
    containerEl.querySelectorAll('[data-vi]').forEach((field) => {
      field.addEventListener('change', () => {
        const name = field.getAttribute('data-vi');
        state[name] = Math.max(1, Number(field.value) || 1);
      });
      field.addEventListener('input', () => {
        const name = field.getAttribute('data-vi');
        if (name === 'chapter') {
          state.chapter = Math.max(1, Number(field.value) || 1);
        }
      });
    });
    containerEl.querySelectorAll('[data-vi-run]').forEach((btn) => {
      btn.addEventListener('click', run);
    });
    containerEl.querySelectorAll('[data-vi-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipe = btn.getAttribute('data-vi-recipe');
        if (recipe === 'jo5') Object.assign(state, { book: 62, chapter: 5, verse: 7 });
        else if (recipe === 'mc16') Object.assign(state, { book: 41, chapter: 16, verse: 8 });
        else Object.assign(state, { book: 45, chapter: 5, verse: 1 });
        run();
      });
    });
    containerEl.querySelectorAll('[data-vi-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filter = btn.getAttribute('data-vi-filter') || 'todas';
        state.visible = PAGE_SIZE;
        render();
      });
    });
    containerEl.querySelectorAll('[data-vi-item]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-vi-item') || '';
        if (state.selectedId === id) {
          state.selectedId = '';
          render();
          return;
        }
        state.selectedId = id;
        const item = state.result
          && state.result.items.find((i) => i.id === id);
        if (item) loadDetail(item);
        else render();
      });
    });
    containerEl.querySelectorAll('[data-vi-cross]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (typeof onOpenResource !== 'function') return;
        const item = state.result
          && state.result.items.find((i) => i.id === state.selectedId);
        onOpenResource(btn.getAttribute('data-vi-cross'), {
          book: item ? item.book : state.book,
          chapter: item ? item.chapter : state.chapter,
          verse: item ? item.verse : state.verse
        });
      });
    });
    containerEl.querySelector('[data-vi-comments]')?.addEventListener('click', () => {
      const item = state.result
        && state.result.items.find((i) => i.id === state.selectedId);
      if (item) loadComments(item);
    });
    const sentinel = containerEl.querySelector('#vi-sentinel');
    if (sentinel) {
      bindAutoLoadSentinel(containerEl, '#vi-sentinel', () => {
        state.visible += PAGE_SIZE;
        render();
      });
    }
    bindComparisonBibleSelect(containerEl, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
      state.verseTexts.clear();
      render();
    });
    bindPassagePills(containerEl, (ref) => {
      if (typeof onNavigateVerse === 'function') onNavigateVerse(ref);
    });
  }

  render();
  run();
  return {
    destroy() { Object.assign(preserved, { filter: state.filter, result: state.result, selectedId: state.selectedId }); destroyed = true; runSeq += 1; },
    refresh() { render(); },
    getTopbarInfo() { return {}; },
    navigateTo(nextBook, nextChapter, nextVerse = 1) {
      if (destroyed) return;
      state.book = Number(nextBook) || state.book;
      state.chapter = Number(nextChapter) || 1;
      state.verse = Number(nextVerse) || 1;
      run();
    }
  };
}

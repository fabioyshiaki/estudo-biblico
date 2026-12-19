/**
 * Estúdio Visual → Hapax e Exclusivos (N2 do Lote 10, Fase 2,
 * 19/12/2026).
 *
 * Palavras que aparecem uma única vez no testamento (hapax), só
 * neste livro ou só no conjunto de um autor, contadas na base do
 * Texto Original já instalada. Escopo capítulo/livro/autor, versão
 * de comparação escolhível (nunca ARC fixa), rolagem infinita com
 * "Fim da lista", selos Fato/Inferência e consulta sob demanda à
 * Septuaginta e aos dicionários instalados (LSJ e demais), sem
 * popup: referência abre pelo onNavigateVerse (regra do painel).
 */
import { CANON_BOOKS, formatReference, getBookName } from '../core/canon.js';
import { store } from '../core/store.js';
import {
  buildAutoLoadSentinelHtml, bindAutoLoadSentinel, createSentinelTracker
} from '../core/auto-load-more.js';
import {
  analyzeHapax, authorForBook, lookupLxxLemma, LEXICON_AUTHORS
} from '../formats/original-lexicon-analytics.js';
import { lookupExactAcrossDictionaries } from '../formats/dictionary-lookup.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  createVerseTextLoader
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderEvidenceBadge, renderStatusBox, renderSourceLicenseFooter,
  renderPassagePill, bindPassagePills, renderEndOfList,
  captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const SCOPE_KEY = 'hapax-exclusivos';
const PAGE_SIZE = 24;

const SCOPES = [
  ['chapter', 'Capítulo'],
  ['book', 'Livro'],
  ['author', 'Autor']
];
const FILTERS = [
  ['hapax', 'Hapax (1x)'],
  ['book', 'Só neste livro'],
  ['author', 'Só neste autor']
];

function stripHtml(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function renderHapaxTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const initialAuthor = authorForBook(opts.initialBook);
  const state = {
    book: Number(opts.initialBook) || 61,
    chapter: Number(opts.initialChapter) || 1,
    scope: 'chapter',
    filter: 'hapax',
    authorId: initialAuthor ? initialAuthor.id : 'paulo',
    busy: false, error: '', errorDetail: '', result: null,
    visible: PAGE_SIZE,
    verseTexts: new Map(), verseLoading: new Set(),
    enrich: new Map(), // key -> {status, lxx, dict, error}
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY)
  };
  // EE-7a: filtros/resultado sobrevivem a sair e voltar na mesma
  // abertura; passagem nova explícita (atalho cruzado) recarrega.
  const preserved = preservedViewState('vs-hapax-exclusivos');
  const incomingKey = `${Number(opts.initialBook) || 0}:${Number(opts.initialChapter) || 0}`;
  const canRestore = Boolean(preserved.snapshot && preserved.incomingKey === incomingKey);
  if (canRestore) Object.assign(state, preserved.snapshot);
  state.busy = false;
  state.comparisonPath = getSelectedComparisonBiblePath(SCOPE_KEY);
  state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
  const restoredResult = canRestore && Boolean(state.result);
  function savePreserved() {
    preserved.incomingKey = incomingKey;
    preserved.snapshot = {
      book: state.book, chapter: state.chapter, scope: state.scope,
      filter: state.filter, authorId: state.authorId,
      result: state.result, visible: state.visible, enrich: state.enrich
    };
  }
  let destroyed = false;
  const sentinels = createSentinelTracker();
  let dictAbort = null;
  let runSeq = 0;

  function controlsHtml() {
    const author = LEXICON_AUTHORS.find((a) => a.id === state.authorId);
    return `
      <div class="ev-row" style="margin-bottom:8px;" role="group" aria-label="Escopo">
        ${SCOPES.map(([id, label]) => `<button type="button" class="ev-chip${state.scope === id ? ' is-active' : ''}" data-hx-scope="${id}">${label}</button>`).join('')}
        <span class="ev-muted">·</span>
        ${FILTERS.map(([id, label]) => `<button type="button" class="ev-chip${state.filter === id ? ' is-active' : ''}" data-hx-filter="${id}">${label}</button>`).join('')}
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr));">
        <label class="ev-field"><span>Livro</span>
          <select class="ev-select" data-hx="book" aria-label="Livro">
            ${CANON_BOOKS.filter((b) => b.id <= 66).map((b) => `<option value="${b.id}"${b.id === state.book ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select></label>
        <label class="ev-field"><span>Capítulo</span>
          <input class="ev-input" data-hx="chapter" type="number" min="1" max="150"
            value="${state.chapter}" aria-label="Capítulo"></label>
        <label class="ev-field"><span>Conjunto do autor</span>
          <select class="ev-select" data-hx="authorId" aria-label="Conjunto do autor">
            ${LEXICON_AUTHORS.map((a) => `<option value="${a.id}"${a.id === state.authorId ? ' selected' : ''}>${esc(a.label)}</option>`).join('')}
          </select></label>
        ${renderComparisonBibleSelectHtml(SCOPE_KEY)}
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" data-hx-run="1" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Contando…' : 'Contar no Texto Original'}</button>
        <span class="ev-muted">Exemplos: 2 Pedro 1 e Romanos 1 são capítulos ricos em hapax.
          ${author ? `Conjunto escolhido: ${esc(author.note)}.` : ''}</span>
      </div>`;
  }

  function bindControls(root) {
    if (!root) return;
    root.querySelectorAll('[data-hx-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.scope = btn.getAttribute('data-hx-scope');
        runSearch();
      });
    });
    root.querySelectorAll('[data-hx-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filter = btn.getAttribute('data-hx-filter');
        runSearch();
      });
    });
    root.querySelectorAll('[data-hx]').forEach((field) => {
      const name = field.getAttribute('data-hx');
      field.addEventListener('change', () => {
        if (name === 'book') {
          state.book = Number(field.value) || state.book;
          const author = authorForBook(state.book);
          if (author) state.authorId = author.id;
        } else if (name === 'chapter') {
          state.chapter = Math.max(1, Number(field.value) || 1);
        } else {
          state[name] = field.value;
        }
        runSearch();
      });
      field.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); runSearch(); }
      });
    });
    root.querySelector('[data-hx-run]')?.addEventListener('click', runSearch);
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
      const result = await analyzeHapax({
        book: state.book, chapter: state.chapter,
        scope: state.scope, filter: state.filter, authorId: state.authorId
      });
      if (destroyed || seq !== runSeq) return;
      state.result = result;
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.result = null;
      state.error = 'Não foi possível contar as palavras agora. Confira se a base do Texto Original está no aparelho e tente de novo.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false;
        render();
      }
    }
  }

  // UX-5: pedidos de texto coalescidos — 1 redesenho por lote.
  const verseLoader = createVerseTextLoader({
    getPath: () => state.comparisonPath,
    onBatchReady: () => { if (!destroyed) render(); }
  });

  function verseTextFor(item) {
    if (!item) return null;
    return verseLoader.textFor(item.book, item.chapter, item.verse);
  }

  async function enrichItem(item) {
    const prev = state.enrich.get(item.key);
    if (prev && (prev.status === 'loading' || prev.status === 'done')) return;
    state.enrich.set(item.key, { status: 'loading' });
    render();
    const out = { status: 'done', lxx: null, lxxError: '', dict: null, dictError: '' };
    const jobs = [];
    if (item.book >= 40 || /[\u0370-\u03FF\u1F00-\u1FFF]/.test(item.lemma)) {
      jobs.push(lookupLxxLemma({ lemma: item.lemma, book: item.book })
        .then((lxx) => { out.lxx = lxx; })
        .catch((err) => { out.lxxError = String((err && err.message) || err || ''); }));
    }
    jobs.push((async () => {
      let dicts = [];
      try {
        dicts = typeof store.getDictionaries === 'function'
          ? store.getDictionaries() || [] : [];
      } catch (err) { dicts = []; }
      if (!dicts.length) {
        out.dictError = 'Nenhum dicionário instalado no aparelho para consultar.';
        return;
      }
      const term = item.strong || item.lemma;
      if (dictAbort) dictAbort.abort();
      dictAbort = new AbortController();
      const hit = await lookupExactAcrossDictionaries(dicts, term, { signal: dictAbort.signal });
      if (hit && hit.entry) {
        out.dict = {
          moduleLabel: String(hit.module.abbr || hit.module.title
            || hit.module.fileName || 'Dicionário'),
          word: String(hit.entry.word || term),
          text: stripHtml(hit.entry.html || hit.entry.text || '').slice(0, 2400)
        };
      } else {
        out.dictError = `Nenhum dicionário instalado trouxe verbete exato para “${term}”.`;
      }
    })().catch((err) => {
      out.dictError = String((err && err.message) || err || '');
    }));
    await Promise.all(jobs);
    if (destroyed) return;
    state.enrich.set(item.key, out);
    render();
  }

  function enrichHtml(item) {
    const info = state.enrich.get(item.key);
    if (!info) {
      return `<div class="ev-row">
        <button type="button" class="ev-chip" data-hx-enrich="${esc(item.key)}">Ver na LXX / LSJ e dicionários</button>
      </div>`;
    }
    if (info.status === 'loading') {
      return '<div class="ev-muted">Consultando a Septuaginta e os dicionários instalados…</div>';
    }
    const parts = [];
    if (info.lxx) {
      parts.push(info.lxx.total > 0
        ? `<div>${renderEvidenceBadge('Fato')} <strong>Septuaginta:</strong> o lema aparece
            ${info.lxx.total} vez(es) (${esc(info.lxx.scopeLabel)}).
            <span class="ev-row" style="margin-top:4px;">${info.lxx.refs.map((r) => renderPassagePill(r.book, r.chapter, r.verse, r.label)).join('')}</span></div>`
        : `<div>${renderEvidenceBadge('Fato')} <strong>Septuaginta:</strong> o lema não aparece
            (${esc(info.lxx.scopeLabel)}).</div>`);
    } else if (info.lxxError) {
      parts.push(`<div class="ev-muted"><strong>Septuaginta:</strong> ${esc(info.lxxError)}</div>`);
    }
    if (info.dict) {
      parts.push(`<div>${renderEvidenceBadge('Fato')} <strong>${esc(info.dict.moduleLabel)}</strong>
        — verbete “${esc(info.dict.word)}”:
        <pre class="ev-detail" style="margin-top:4px;">${esc(info.dict.text)}</pre></div>`);
    } else if (info.dictError) {
      parts.push(`<div class="ev-muted"><strong>Dicionários:</strong> ${esc(info.dictError)}</div>`);
    }
    return `<details class="ev-group">
      <summary><span>Septuaginta e dicionários</span></summary>
      <div class="ev-group-body">${parts.join('') || '<div class="ev-muted">Sem resultado.</div>'}</div>
    </details>`;
  }

  function itemCard(item) {
    const verseText = verseTextFor(item);
    const badges = [renderEvidenceBadge('Fato')];
    if (item.isAuthorExclusive && state.filter === 'author') {
      badges.push(renderEvidenceBadge('Inferência'));
    }
    return `<article class="ev-card">
      <div class="ev-card-head">
        ${renderPassagePill(item.book, item.chapter, item.verse)}
        <span>${badges.join(' ')}</span>
      </div>
      <div class="ev-original"${item.isRtl ? ' dir="rtl" style="text-align:right;"' : ''}>
        <strong>${esc(item.surface)}</strong>
        <span class="ev-muted">· lema ${esc(item.lemma)}${item.translit ? ` · ${esc(item.translit)}` : ''}${item.strong ? ` · ${esc(item.strong)}` : ''}</span>
      </div>
      <div class="ev-muted">${esc(item.kindLabel)} · neste escopo: ${item.scopeCount} vez(es)
        · livros onde aparece: ${esc(item.bookNames.join(', ') || '—')}
        ${item.morphPt ? `<br>${esc(item.morphPt)}` : ''}${item.gloss ? ` · “${esc(item.gloss)}”` : ''}</div>
      <div class="ev-verse">${verseText === null
        ? '<span class="ev-muted">Lendo o texto na versão escolhida…</span>'
        : verseText
          ? `“${esc(verseText)}” <span class="ev-muted">(${esc(state.comparisonLabel || 'versão escolhida')})</span>`
          : '<span class="ev-muted">Sem texto deste versículo na versão escolhida.</span>'}</div>
      ${enrichHtml(item)}
    </article>`;
  }

  function bodyHtml() {
    if (state.busy) {
      return renderStatusBox({
        kind: 'loading', title: 'Contando as palavras…',
        message: 'Agregando a frequência de cada lema na base do Texto Original e separando hapax e exclusivos do escopo.'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Hapax e Exclusivos',
        message: state.error, copyableDetail: state.errorDetail
      });
    }
    const result = state.result;
    if (!result) {
      return renderStatusBox({
        kind: 'empty', title: 'Palavras que só aparecem aqui',
        message: 'Escolha livro, capítulo e filtro. Hapax é a palavra que aparece uma única vez em todo o testamento na base do Texto Original — o sentido dela costuma depender muito do contexto e dos dicionários.'
      });
    }
    if (!result.available) {
      return renderStatusBox({
        kind: 'error', title: 'Base do Texto Original não encontrada',
        message: 'Esta tela lê a base do Texto Original já instalada no aparelho. Copie o arquivo da base do Texto Original para EstudoBiblico/Download, reabra o aplicativo e tente de novo.',
        copyableDetail: `Arquivo esperado: ${result.expectedPath}`
      });
    }
    const scopeLabel = state.scope === 'chapter'
      ? formatReference(state.book, state.chapter)
      : state.scope === 'book'
        ? getBookName(state.book)
        : result.author.label;
    const summary = `<p class="ev-muted"><strong>${result.counts.hapax}</strong> hapax ·
      <strong>${result.counts.book}</strong> exclusivo(s) de ${esc(getBookName(state.book))} ·
      <strong>${result.counts.author}</strong> exclusivo(s) do conjunto ${esc(result.author.label)}
      — entre ${result.scopeLemmas} lema(s) de ${esc(scopeLabel)}.
      Contagem no ${esc(result.testamentLabel)} da base do Texto Original
      (${result.edition === 'WLC' ? 'texto hebraico' : 'texto grego'}).
      ${state.filter === 'author'
        ? `${renderEvidenceBadge('Inferência')} o conjunto do autor é atribuição tradicional (${esc(result.author.note)}), não dado do texto.`
        : ''}
      Texto exibido na versão escolhida${state.comparisonLabel ? ` (${esc(state.comparisonLabel)})` : ''}.</p>`;
    if (!result.items.length) {
      return `${summary}${renderStatusBox({
        kind: 'empty', title: 'Nenhuma palavra neste filtro',
        message: 'Este escopo não tem palavra que passe pelo filtro escolhido. Troque o filtro ou amplie o escopo para Livro/Autor.'
      })}`;
    }
    const shown = result.items.slice(0, state.visible);
    return `
      ${summary}
      <div class="ev-grid">${shown.map(itemCard).join('')}</div>
      ${state.visible < result.items.length
        ? buildAutoLoadSentinelHtml({ id: 'hx-sentinel' })
        : renderEndOfList(`Fim da lista — ${result.items.length} palavra(s) neste filtro.`)}
      ${renderSourceLicenseFooter([
        { label: 'Texto Original (WLC/SBLGNT, análise Clear-Bible)', license: 'base local do aparelho' },
        { label: 'Septuaginta de Rahlfs (lxx-morph)', license: 'CC BY 4.0, módulo LXXMorfologia quando instalado' },
        { label: 'Verbetes', license: 'dicionários instalados no aparelho (LSJ e demais)' },
        { label: 'Texto de comparação', license: 'versão escolhida por você entre as Bíblias instaladas' }
      ])}`;
  }

  // EE-8: atalho para a irmã Ecos Lexicais levando o livro atual
  // (sem fundir; só com a ponte onOpenTab do EE-5 disponível).
  function crossLinksHtml() {
    if (typeof opts.onOpenTab !== 'function' || !state.book) return '';
    return `<div class="ev-row" style="margin-top:4px;">
        <span class="ev-muted">Ferramenta irmã:</span>
        <button type="button" class="ev-btn ghost small" data-hx-cross-ecos="1">Ver Ecos Lexicais deste livro</button>
      </div>`;
  }

  function render() {
    sentinels.clearAll();
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    container.innerHTML = `<div class="ev-wrap" style="box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">Vocabulário que só aparece aqui:</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Vocabulário que só aparece aqui:
          ${renderEvidenceBadge('Fato')} contagem de ocorrências na base ·
          ${renderEvidenceBadge('Inferência')} conjunto do autor.
          Hapax não significa palavra inventada nem sentido especial — significa pouca evidência de uso.</p></details>
      
      ${bodyHtml()}
      ${crossLinksHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindPassagePills(container, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
    container.querySelector('[data-hx-cross-ecos]')?.addEventListener('click', () => {
      if (typeof opts.onOpenTab === 'function') opts.onOpenTab('ecos-lexicais', { book: state.book });
    });
    container.querySelectorAll('[data-hx-enrich]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-hx-enrich');
        const item = state.result
          && state.result.items.find((i) => i.key === key);
        if (item) enrichItem(item);
      });
    });
    const sentinel = container.querySelector('#hx-sentinel');
    if (sentinel) {
      sentinels.track(bindAutoLoadSentinel(container, '#hx-sentinel', () => {
        state.visible += PAGE_SIZE;
        render();
      }));
    }
    savePreserved();
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => `${getBookName(state.book)} ${state.chapter} · Hapax`,
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => runSearch()
    });
  }
  render();
  if (!restoredResult) runSearch();
  return () => { savePreserved(); destroyed = true; runSeq += 1; verseLoader.dispose(); sentinels.clearAll(); if (dictAbort) dictAbort.abort(); };
}

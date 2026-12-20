/**
 * Estúdio Visual → Radar de Divergência (N7 do Lote 11, Fase 2,
 * 19/12/2026).
 *
 * Capítulo inteiro em 2 a 10 Bíblias instaladas escolhidas pelo
 * Fabio (salvas; padrão = versão de comparação dele + seguintes
 * da lista, nunca uma versão imposta), versículos ordenados do
 * mais divergente ao menos divergente, palavras exclusivas de
 * cada tradução em destaque e gráfico de barras por versículo.
 * Textos = Fato; índice de divergência lexical = Modelo (mede
 * diferença de vocabulário, não erro). Leitura em lotes com
 * progresso e cancelar; rolagem infinita; sem popup — abrir o
 * versículo segue a regra do painel e os atalhos de Exegese
 * abrem a aplicação própria.
 */
import { CANON_BOOKS, formatReference, getBookName } from '../core/canon.js';
import {
  buildAutoLoadSentinelHtml, bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import {
  analyzeChapterDivergence, normalizeCompareWord
} from '../formats/bible-divergence-service.js';
import {
  getComparisonBibleList, getSelectedComparisonBiblePath,
  readChapterPlainVerses
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';

const STORAGE_KEY = 'gobible_radar_bibles_v1';
const PAGE_SIZE = 12;
const MAX_BIBLES = 10;
const LIST_CAP = 60;

const RECIPES = [
  { id: 'rm3', label: 'Rm 3 — justificação', book: 45, chapter: 3 },
  { id: 'gn1', label: 'Gn 1 — criação', book: 1, chapter: 1 },
  { id: 'jo1', label: 'Jo 1 — o Verbo', book: 43, chapter: 1 },
  { id: 'is7', label: 'Is 7 — Emanuel', book: 23, chapter: 7 }
];

function loadSelected(all) {
  const valid = new Set(all.map((b) => b.path));
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]');
    if (Array.isArray(saved)) {
      const picked = saved.filter((p) => valid.has(p)).slice(0, MAX_BIBLES);
      if (picked.length >= 2) return picked;
    }
  } catch (err) { /* sem escolha salva: padrão abaixo */ }
  const comparison = getSelectedComparisonBiblePath('radar-divergencia');
  const ordered = [
    ...all.filter((b) => b.path === comparison),
    ...all.filter((b) => b.path !== comparison)
  ];
  return ordered.slice(0, 5).map((b) => b.path);
}

function saveSelected(paths) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(paths));
  } catch (err) { /* escolha vale na sessão */ }
}

function highlightExclusive(text, exclusiveSet) {
  if (!exclusiveSet.size) return esc(text);
  return String(text).split(/(\s+)/).map((part) => {
    if (!part.trim()) return part;
    const core = normalizeCompareWord(part);
    return core && exclusiveSet.has(core)
      ? `<mark>${esc(part)}</mark>` : esc(part);
  }).join('');
}

export function renderDivergenceTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const all = getComparisonBibleList();
  const state = {
    book: Number(opts.initialBook) || 45,
    chapter: Number(opts.initialChapter) || 3,
    selected: loadSelected(all),
    sort: 'divergencia',
    busy: false, progress: null, error: '', errorDetail: '',
    result: null, stale: false, visible: PAGE_SIZE,
    pickerOpen: false, pickerQuery: ''
  };
  let destroyed = false;
  let runSeq = 0;
  let cancelFlag = false;

  function selectedBibles() {
    const byPath = new Map(all.map((b) => [b.path, b]));
    return state.selected.map((p) => byPath.get(p)).filter(Boolean);
  }

  function pickerListHtml() {
    const query = normalizeCompareWord(state.pickerQuery);
    const ordered = [
      ...all.filter((b) => state.selected.includes(b.path)),
      ...all.filter((b) => !state.selected.includes(b.path))
    ];
    const filtered = query
      ? ordered.filter((b) => normalizeCompareWord(b.label).includes(query)
        || b.label.toLowerCase().includes(state.pickerQuery.toLowerCase()))
      : ordered;
    const shown = filtered.slice(0, LIST_CAP);
    const rows = shown.map((b) => `
      <label class="ev-row" style="align-items:center;gap:8px;padding:4px 0;min-height:44px;box-sizing:border-box;cursor:pointer;">
        <input type="checkbox" style="width:20px;height:20px;flex:none;" data-rd-bible="${esc(b.path)}"
          ${state.selected.includes(b.path) ? 'checked' : ''}>
        <span style="font-size:13px;">${esc(b.label)}</span>
      </label>`).join('');
    const note = filtered.length > shown.length
      ? `<p class="ev-muted">Mostrando ${shown.length} de ${filtered.length} — refine a busca para ver as demais. As selecionadas ficam no topo.</p>`
      : '';
    return rows + note;
  }

  function controlsHtml() {
    const pickerBody = `
      <label class="ev-field"><span>Buscar Bíblia instalada</span>
        <input class="ev-input" data-rd-search="1" type="search"
          value="${esc(state.pickerQuery)}" placeholder="Ex.: NVI, Almeida, português…"
          aria-label="Buscar Bíblia instalada"></label>
      <div data-rd-list="1">${pickerListHtml()}</div>
      <p class="ev-muted" data-rd-picker-note="1">${state.selected.length} ${state.selected.length === 1 ? 'selecionada' : 'selecionadas'} de ${all.length} ${all.length === 1 ? 'instalada' : 'instaladas'}. Mínimo 2, máximo ${MAX_BIBLES} por análise.</p>`;
    return `
      <div class="ev-row" style="margin-bottom:8px;">
        ${RECIPES.map((r) => `<button type="button" class="ev-chip${state.book === r.book && state.chapter === r.chapter ? ' is-active' : ''}" data-rd-recipe="${esc(r.id)}">${esc(r.label)}</button>`).join('')}
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));">
        <label class="ev-field"><span>Livro</span>
          <select class="ev-select" data-rd="book" aria-label="Livro">
            ${CANON_BOOKS.filter((b) => b.id <= 66).map((b) => `<option value="${b.id}"${b.id === state.book ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select></label>
        <label class="ev-field"><span>Capítulo</span>
          <input class="ev-input" data-rd="chapter" type="number" min="1" max="150"
            value="${state.chapter}" aria-label="Capítulo"></label>
      </div>
      <div style="margin-top:10px;" data-accordion-group="radar">
        ${renderCollapsibleGroup({
          title: `Escolher Bíblias do radar (${state.selected.length} ${state.selected.length === 1 ? 'selecionada' : 'selecionadas'})`,
          summary: '2 a 10 versões',
          bodyHtml: pickerBody,
          open: state.pickerOpen
        })}
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" data-rd-run="1" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Lendo as Bíblias…' : 'Analisar capítulo'}</button>
        ${state.busy ? '<button type="button" class="ev-btn ghost" data-rd-cancel="1">Cancelar</button>' : ''}
        <span class="ev-muted" data-rd-stale="1">${state.stale
          ? 'Seleção mudou — toque em Analisar capítulo para refazer o radar.'
          : 'O radar lê só o capítulo, nas versões escolhidas.'}</span>
      </div>
      <div class="ev-row" style="margin-top:8px;" role="group" aria-label="Ordenação">
        <button type="button" class="ev-chip${state.sort === 'divergencia' ? ' is-active' : ''}" data-rd-sort="divergencia">Mais divergentes primeiro</button>
        <button type="button" class="ev-chip${state.sort === 'ordem' ? ' is-active' : ''}" data-rd-sort="ordem">Ordem do capítulo</button>
      </div>`;
  }

  function bindPicker(root) {
    const group = root.querySelector('details.ev-group');
    if (group) {
      group.addEventListener('toggle', () => { state.pickerOpen = group.open; });
    }
    const search = root.querySelector('[data-rd-search]');
    const listEl = root.querySelector('[data-rd-list]');
    let searchTimer = 0;
    if (search && listEl) {
      search.addEventListener('input', () => {
        window.clearTimeout(searchTimer);
        searchTimer = window.setTimeout(() => {
          state.pickerQuery = search.value;
          listEl.innerHTML = pickerListHtml();
          bindCheckboxes(listEl, root);
        }, 180);
      });
    }
    if (listEl) bindCheckboxes(listEl, root);
  }

  function bindCheckboxes(scope, root) {
    scope.querySelectorAll('[data-rd-bible]').forEach((box) => {
      box.addEventListener('change', () => {
        const path = box.getAttribute('data-rd-bible');
        if (box.checked) {
          if (state.selected.length >= MAX_BIBLES) {
            box.checked = false;
            const note = root.querySelector('[data-rd-picker-note]');
            if (note) {
              note.textContent = `Máximo de ${MAX_BIBLES} Bíblias por análise — desmarque uma para trocar.`;
            }
            return;
          }
          if (!state.selected.includes(path)) state.selected.push(path);
        } else {
          state.selected = state.selected.filter((p) => p !== path);
        }
        saveSelected(state.selected);
        state.stale = true;
        const note = root.querySelector('[data-rd-picker-note]');
        if (note) {
          note.textContent = `${state.selected.length} ${state.selected.length === 1 ? 'selecionada' : 'selecionadas'} de ${all.length} ${all.length === 1 ? 'instalada' : 'instaladas'}. Mínimo 2, máximo ${MAX_BIBLES} por análise.`;
        }
        const stale = root.querySelector('[data-rd-stale]');
        if (stale) {
          stale.textContent = 'Seleção mudou — toque em Analisar capítulo para refazer o radar.';
        }
        const summary = root.querySelector('details.ev-group > summary > span');
        if (summary) {
          summary.textContent = `Escolher Bíblias do radar (${state.selected.length} selecionadas)`;
        }
      });
    });
  }

  function bindControls(root) {
    if (!root) return;
    root.querySelectorAll('[data-rd-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipe = RECIPES.find((r) => r.id === btn.getAttribute('data-rd-recipe'));
        if (!recipe) return;
        state.book = recipe.book;
        state.chapter = recipe.chapter;
        runAnalysis();
      });
    });
    root.querySelectorAll('[data-rd]').forEach((field) => {
      const name = field.getAttribute('data-rd');
      field.addEventListener('change', () => {
        state[name] = Math.max(1, Number(field.value) || 1);
        runAnalysis();
      });
      field.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); runAnalysis(); }
      });
    });
    root.querySelector('[data-rd-run]')?.addEventListener('click', runAnalysis);
    root.querySelector('[data-rd-cancel]')?.addEventListener('click', () => {
      cancelFlag = true;
    });
    root.querySelectorAll('[data-rd-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.sort = btn.getAttribute('data-rd-sort');
        state.visible = PAGE_SIZE;
        render();
      });
    });
    bindPicker(root);
  }

  async function runAnalysis() {
    if (state.busy) return;
    if (all.length < 2) {
      state.result = null;
      state.error = '';
      render();
      return;
    }
    if (state.selected.length < 2) {
      state.error = 'Escolha pelo menos 2 Bíblias no grupo "Escolher Bíblias do radar" para comparar.';
      state.errorDetail = '';
      render();
      return;
    }
    const seq = ++runSeq;
    cancelFlag = false;
    state.busy = true;
    state.error = '';
    state.errorDetail = '';
    state.stale = false;
    state.visible = PAGE_SIZE;
    state.progress = { done: 0, total: state.selected.length, label: '' };
    render();
    try {
      const result = await analyzeChapterDivergence({
        bibles: selectedBibles(),
        book: state.book,
        chapter: state.chapter,
        readChapter: readChapterPlainVerses,
        onProgress: (done, total, label) => {
          if (destroyed || seq !== runSeq) return;
          state.progress = { done, total, label };
          renderProgressOnly();
        },
        isCancelled: () => cancelFlag || destroyed || seq !== runSeq
      });
      if (destroyed || seq !== runSeq) return;
      state.result = result.cancelled ? state.result : result;
      if (result.cancelled) state.stale = true;
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.result = null;
      state.error = 'Não foi possível ler o capítulo nas Bíblias escolhidas. Tente de novo; se continuar, copie o detalhe abaixo.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false;
        state.progress = null;
        render();
      }
    }
  }

  function renderProgressOnly() {
    const el = container.querySelector('[data-rd-progress]');
    if (!el || !state.progress) { render(); return; }
    const { done, total, label } = state.progress;
    el.innerHTML = progressHtml(done, total, label);
  }

  function progressHtml(done, total, label) {
    const pct = total ? Math.round((done / total) * 100) : 0;
    return `<div class="ev-status" role="status">
      <div class="ev-status-title">Lendo ${esc(getBookName(state.book))} ${state.chapter} nas Bíblias escolhidas…</div>
      <div class="ev-bar-track"><div class="ev-bar-fill" style="width:${pct}%;"></div></div>
      <div class="ev-status-msg">${done} de ${total} ${total === 1 ? 'Bíblia lida' : 'Bíblias lidas'}${label ? ` — última: ${esc(label)}` : ''}. Você pode cancelar; nada é alterado nos módulos.</div>
    </div>`;
  }

  function sortedVerses() {
    const verses = state.result ? state.result.verses.slice() : [];
    if (state.sort === 'ordem') return verses;
    return verses.sort((a, b) => {
      const sa = a.score === null ? -1 : a.score;
      const sb = b.score === null ? -1 : b.score;
      return sb - sa || a.verse - b.verse;
    });
  }

  function chartHtml() {
    const verses = state.result.verses;
    if (!verses.length) return '';
    const rows = verses.map((v) => {
      const pct = v.score === null ? 0 : Math.round(v.score * 100);
      return `<button type="button" data-rd-jump="${v.verse}"
        style="display:flex;align-items:center;gap:8px;width:100%;min-height:36px;background:transparent;border:0;padding:2px 0;cursor:pointer;color:var(--text-main);font:inherit;text-align:left;"
        title="Ir ao cartão do versículo ${v.verse}">
        <span style="min-width:34px;font-size:12px;font-weight:700;">v. ${v.verse}</span>
        <span class="ev-bar-track" style="flex:1;"><span class="ev-bar-fill" style="display:block;width:${pct}%;"></span></span>
        <span style="min-width:44px;font-size:12px;color:var(--text-muted);">${v.score === null ? 'sem par' : `${pct}%`}</span>
      </button>`;
    }).join('');
    return `<section class="vs-card">
      <div class="vs-card-head"><span class="vs-card-title">Divergência por versículo</span></div>
      <p class="ev-muted">Barra maior = traduções mais diferentes entre si neste versículo. Toque para ir ao cartão.</p>
      ${rows}
    </section>`;
  }

  function verseCard(item) {
    const pct = item.score === null ? null : Math.round(item.score * 100);
    const texts = item.texts.map((t) => `
      <div>
        <div class="ev-cat">${esc(t.label)}</div>
        <div class="ev-verse">${t.text
          ? highlightExclusive(t.text, new Set(t.exclusive))
          : '<span class="ev-muted">Sem este versículo nesta versão.</span>'}</div>
        ${t.exclusive.length
          ? `<div class="ev-muted">Só nesta tradução: ${t.exclusive.map((w) => `<strong>${esc(w)}</strong>`).join(' · ')}</div>`
          : ''}
      </div>`).join('');
    return `<article class="ev-card" id="rd-verse-${item.verse}">
      <div class="ev-card-head">
        ${renderPassagePill(state.book, state.chapter, item.verse)}
        <span>
          <span class="ev-badge">${pct === null ? 'sem par para comparar' : `divergência ${pct}%`}</span>
          <span class="ev-badge">${item.presentCount} ${item.presentCount === 1 ? 'versão' : 'versões'} com o versículo</span></span>
      </div>
      ${texts}
      <div class="ev-row">
        <button type="button" class="ev-btn ghost small" data-rd-exegese="perguntas-traducao" data-rd-verse="${item.verse}">Perguntas de Tradução</button>
        <button type="button" class="ev-btn ghost small" data-rd-exegese="variantes-impacto" data-rd-verse="${item.verse}">Variantes e Impacto</button>
      </div>
    </article>`;
  }

  function bodyHtml() {
    if (all.length < 2) {
      return renderStatusBox({
        kind: 'empty', title: 'Faltam Bíblias para comparar',
        message: `O radar precisa de pelo menos 2 Bíblias instaladas; encontrei ${all.length}. Instale outra versão no aparelho e reabra esta tela.`
      });
    }
    if (state.busy && state.progress) {
      return `<div data-rd-progress="1">${progressHtml(state.progress.done, state.progress.total, state.progress.label)}</div>`;
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível analisar o capítulo',
        message: state.error, copyableDetail: state.errorDetail
      });
    }
    const result = state.result;
    if (!result) {
      return renderStatusBox({
        kind: 'empty', title: 'Onde as traduções mais diferem?',
        message: 'Escolha de 2 a 10 Bíblias instaladas e toque em Analisar capítulo: os versículos onde elas mais divergem sobem para o topo, com as palavras exclusivas de cada uma em destaque.'
      });
    }
    if (!result.verses.length) {
      return renderStatusBox({
        kind: 'empty', title: 'Nenhum versículo lido neste capítulo',
        message: `Nenhuma das Bíblias escolhidas trouxe ${formatReference(state.book, state.chapter)}. Confira livro/capítulo ou troque as versões do radar.`
      });
    }
    const items = sortedVerses();
    const shown = items.slice(0, state.visible);
    const top = items.find((v) => v.score !== null);
    return `
      <p class="ev-muted"><strong>${result.verses.length}</strong> ${result.verses.length === 1 ? 'versículo' : 'versículos'} de
        ${esc(formatReference(state.book, state.chapter))} em
        <strong>${state.selected.length}</strong> ${state.selected.length === 1 ? 'Bíblia escolhida' : 'Bíblias escolhidas'}
        ${top ? `· maior divergência no v. ${top.verse} (${Math.round(top.score * 100)}%)` : ''}.
        O índice compara as palavras de conteúdo e o comprimento de cada tradução.
        Divergir não é errar: método, público e época de cada tradução pesam aqui.</p>
      ${result.missing.length ? `<p class="ev-note">Sem este capítulo (não entraram na conta): ${result.missing.map(esc).join(' · ')}.</p>` : ''}
      ${chartHtml()}
      <div class="ev-grid" style="grid-template-columns:1fr;">${shown.map(verseCard).join('')}</div>
      ${state.visible < items.length
        ? buildAutoLoadSentinelHtml({ id: 'rd-sentinel' })
        : renderEndOfList(`Fim da lista — ${items.length} ${items.length === 1 ? 'versículo' : 'versículos'} do capítulo.`)}
      ${renderSourceLicenseFooter([
        { label: 'Textos', license: 'Bíblias instaladas escolhidas por você, lidas somente leitura' },
        { label: 'Índice', license: 'divergência lexical calculada no aparelho (Jaccard + comprimento)' }
      ])}`;
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    container.innerHTML = `<div class="ev-wrap" style="overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">${esc(getBookName(state.book))} ${state.chapter}: onde as suas Bíblias mais diferem, versículo a versículo.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Só o capítulo escolhido é lido, nas Bíblias que você marcar (de 2 a 10, seleção salva); palavra exclusiva é a que só uma das traduções usa naquele versículo. Versículo sem par em outra versão fica fora da conta e vem declarado, sem fingir divergência.</p></details>
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindPassagePills(container, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
    container.querySelectorAll('[data-rd-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const verse = Number(btn.getAttribute('data-rd-jump')) || 1;
        const items = sortedVerses();
        const idx = items.findIndex((v) => v.verse === verse);
        if (idx >= state.visible) {
          state.visible = idx + 1;
          render();
        }
        const card = container.querySelector(`#rd-verse-${verse}`);
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
    container.querySelectorAll('[data-rd-exegese]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('app:open-exegesis', {
          detail: {
            initialTab: btn.getAttribute('data-rd-exegese'),
            book: state.book,
            chapter: state.chapter,
            verse: Number(btn.getAttribute('data-rd-verse')) || 1
          }
        }));
      });
    });
    const sentinel = container.querySelector('#rd-sentinel');
    if (sentinel) {
      bindAutoLoadSentinel(container, '#rd-sentinel', () => {
        state.visible += PAGE_SIZE;
        render();
      });
    }
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => `${formatReference(state.book, state.chapter)} · Radar (${state.selected.length})`,
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => runAnalysis()
    });
  }
  render();
  runAnalysis();
  return () => { destroyed = true; runSeq += 1; cancelFlag = true; };
}

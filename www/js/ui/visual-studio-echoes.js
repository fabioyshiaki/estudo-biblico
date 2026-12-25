/**
 * Estúdio Visual → Ecos Lexicais (N6 do Lote 10, Fase 2,
 * 19/12/2026).
 *
 * Versículos que compartilham lemas raros com o versículo de
 * origem, ranqueados por escore TF-IDF sobre a base do Texto
 * Original. Lemas exatos e frequências são Fato; escore é Modelo;
 * alusão/dependência literária é Inferência — coincidência
 * lexical sugere eco, não prova. Versão de comparação escolhível,
 * rolagem infinita com "Fim da lista", sem popup.
 */
import { CANON_BOOKS, formatReference, getBookName } from '../core/canon.js';
import {
  buildAutoLoadSentinelHtml, bindAutoLoadSentinel, createSentinelTracker
} from '../core/auto-load-more.js';
import { analyzeLexicalEchoes } from '../formats/lexical-echoes-service.js';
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

const SCOPE_KEY = 'ecos-lexicais';
const PAGE_SIZE = 16;

const FILTERS = [
  ['todos', 'Todos'],
  ['novos', 'Só ecos novos'],
  ['mesmo-livro', 'Mesmo livro'],
  ['outros-livros', 'Outros livros']
];

const RECIPES = [
  { id: 'ap1', label: 'Ap 1:13 — Filho do homem', book: 66, chapter: 1, verse: 13 },
  { id: 'rm8', label: 'Rm 8:32 — não poupou o Filho', book: 45, chapter: 8, verse: 32 },
  { id: 'jo1', label: 'Jo 1:1 — no princípio', book: 43, chapter: 1, verse: 1 },
  { id: 'sl23', label: 'Sl 23:1 — o Senhor é meu pastor', book: 19, chapter: 23, verse: 1 }
];

export function renderEchoesTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const state = {
    book: Number(opts.initialBook) || 66,
    chapter: Number(opts.initialChapter) || 1,
    verse: Number(opts.initialVerse) || 13,
    maxFreq: 300,
    filter: 'todos',
    busy: false, error: '', errorDetail: '', result: null,
    visible: PAGE_SIZE,
    verseTexts: new Map(), verseLoading: new Set(),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY)
  };
  // EE-7a: origem/filtro/resultado preservados ao sair e voltar na
  // mesma abertura; passagem nova explícita recarrega.
  const preserved = preservedViewState('vs-ecos-lexicais');
  const incomingKey = `${Number(opts.initialBook) || 0}:${Number(opts.initialChapter) || 0}:${Number(opts.initialVerse) || 0}`;
  const canRestore = Boolean(preserved.snapshot && preserved.incomingKey === incomingKey);
  if (canRestore) Object.assign(state, preserved.snapshot);
  state.busy = false;
  state.comparisonPath = getSelectedComparisonBiblePath(SCOPE_KEY);
  state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
  const restoredResult = canRestore && Boolean(state.result);
  function savePreserved() {
    preserved.incomingKey = incomingKey;
    preserved.snapshot = {
      book: state.book, chapter: state.chapter, verse: state.verse,
      maxFreq: state.maxFreq, filter: state.filter,
      result: state.result, visible: state.visible
    };
  }
  let destroyed = false;
  const sentinels = createSentinelTracker();
  let runSeq = 0;

  function controlsHtml() {
    return `
      <div class="ev-row" style="margin-bottom:8px;">
        ${RECIPES.map((r) => `<button type="button" class="ev-chip${state.book === r.book && state.chapter === r.chapter && state.verse === r.verse ? ' is-active' : ''}" data-ec-recipe="${esc(r.id)}">${esc(r.label)}</button>`).join('')}
      </div>
      <div class="ev-row" style="margin-bottom:8px;" role="group" aria-label="Filtro">
        ${FILTERS.map(([id, label]) => `<button type="button" class="ev-chip${state.filter === id ? ' is-active' : ''}" data-ec-filter="${id}">${label}</button>`).join('')}
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));">
        <label class="ev-field"><span>Livro</span>
          <select class="ev-select" data-ec="book" aria-label="Livro">
            ${CANON_BOOKS.filter((b) => b.id <= 66).map((b) => `<option value="${b.id}"${b.id === state.book ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select></label>
        <label class="ev-field"><span>Capítulo</span>
          <input class="ev-input" data-ec="chapter" type="number" min="1" max="150"
            value="${state.chapter}" aria-label="Capítulo"></label>
        <label class="ev-field"><span>Versículo</span>
          <input class="ev-input" data-ec="verse" type="number" min="1" max="200"
            value="${state.verse}" aria-label="Versículo"></label>
        <label class="ev-field"><span>Raridade mínima</span>
          <select class="ev-select" data-ec="maxFreq" aria-label="Raridade mínima">
            ${[[100, 'Muito raros (até 100x)'], [300, 'Raros (até 300x)'], [1000, 'Amplo (até 1000x)']]
              .map(([value, label]) => `<option value="${value}"${value === state.maxFreq ? ' selected' : ''}>${label}</option>`).join('')}
          </select></label>
        ${renderComparisonBibleSelectHtml(SCOPE_KEY)}
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" data-ec-run="1" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Procurando ecos…' : 'Procurar ecos'}</button>
        <span class="ev-muted">Origem: <strong>${esc(formatReference(state.book, state.chapter, state.verse))}</strong>.
          Busca no mesmo testamento; eco entre Testamentos passa pela tela AT × LXX × NT.</span>
      </div>`;
  }

  function bindControls(root) {
    if (!root) return;
    root.querySelectorAll('[data-ec-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipe = RECIPES.find((r) => r.id === btn.getAttribute('data-ec-recipe'));
        if (!recipe) return;
        state.book = recipe.book;
        state.chapter = recipe.chapter;
        state.verse = recipe.verse;
        runSearch();
      });
    });
    root.querySelectorAll('[data-ec-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filter = btn.getAttribute('data-ec-filter');
        state.visible = PAGE_SIZE;
        render();
      });
    });
    root.querySelectorAll('[data-ec]').forEach((field) => {
      const name = field.getAttribute('data-ec');
      field.addEventListener('change', () => {
        state[name] = Math.max(1, Number(field.value) || 1);
        runSearch();
      });
      field.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); runSearch(); }
      });
    });
    root.querySelector('[data-ec-run]')?.addEventListener('click', runSearch);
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
      const result = await analyzeLexicalEchoes({
        book: state.book, chapter: state.chapter, verse: state.verse,
        maxFreq: state.maxFreq
      });
      if (destroyed || seq !== runSeq) return;
      state.result = result;
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.result = null;
      state.error = 'Não foi possível procurar ecos agora. Confira se a base do Texto Original está no aparelho e tente de novo.';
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

  function itemCard(item) {
    const verseText = verseTextFor(item);
    return `<article class="ev-card">
      <div class="ev-card-head">
        ${renderPassagePill(item.book, item.chapter, item.verse)}
        <span>
          <span class="ev-badge">escore ${item.score.toFixed(2)}</span>
          ${item.inXrefs
            ? '<span class="ev-badge">Já nas referências cruzadas</span>'
            : '<span class="ev-badge">Eco descoberto</span>'}</span>
      </div>
      <div class="ev-verse">${verseText === null
        ? '<span class="ev-muted">Lendo o texto na versão escolhida…</span>'
        : verseText
          ? `“${esc(verseText)}” <span class="ev-muted">(${esc(state.comparisonLabel || 'versão escolhida')})</span>`
          : '<span class="ev-muted">Sem texto deste versículo na versão escolhida.</span>'}</div>
      <div class="ev-muted">lemas raros compartilhados:
        ${item.shared.map((l) => `<strong>${esc(l.lemma)}</strong>${l.translit ? ` (${esc(l.translit)})` : ''}${l.strong ? ` ${esc(l.strong)}` : ''} — ${l.total} ${l.total === 1 ? 'vez' : 'vezes'} no testamento, em ${l.verseTotal} ${l.verseTotal === 1 ? 'versículo' : 'versículos'}${l.gloss ? ` · “${esc(l.gloss)}”` : ''}`).join('<br>')}
      </div>
    </article>`;
  }

  function filteredItems() {
    const items = state.result ? state.result.items : [];
    if (state.filter === 'novos') return items.filter((i) => !i.inXrefs);
    if (state.filter === 'mesmo-livro') return items.filter((i) => i.sameBook);
    if (state.filter === 'outros-livros') return items.filter((i) => !i.sameBook);
    return items;
  }

  function bodyHtml() {
    if (state.busy) {
      return renderStatusBox({
        kind: 'loading', title: 'Procurando ecos lexicais…',
        message: 'Separando os lemas raros do versículo e pontuando os versículos que compartilham pelo menos dois deles.'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível procurar os ecos',
        message: state.error, copyableDetail: state.errorDetail
      });
    }
    const result = state.result;
    if (!result) {
      return renderStatusBox({
        kind: 'empty', title: 'Alusões escondidas no vocabulário',
        message: 'Versículos que compartilham palavras raras com a origem podem ser eco ou alusão mesmo sem referência explícita. O escore mostra a raridade compartilhada; a decisão é sua, no contexto.'
      });
    }
    if (!result.available) {
      return renderStatusBox({
        kind: 'error', title: 'Base do Texto Original não encontrada',
        message: `A base do Texto Original ainda não está neste aparelho. Ela baixa sozinha da pasta Go Bible do Drive quando houver internet; para forçar: Configurações → Fontes → Módulos do Drive → Procurar atualização de módulos.expectedPath} (ou para EstudoBiblico/Download e reabra o aplicativo) e tente de novo.`,
        copyableDetail: `Arquivo esperado: ${result.expectedPath}`
      });
    }
    const originLine = result.originLemmas.length
      ? `<p class="ev-muted">Lemas raros de ${esc(formatReference(state.book, state.chapter, state.verse))}
          (até ${result.maxFreq} ocorrências no ${esc(result.testamentLabel)}):
          ${result.originLemmas.map((l) => `<strong>${esc(l.lemma)}</strong> (${l.total}x)`).join(' · ')}
          ${result.commonLemmas.length
            ? `<br>Fora da busca por serem comuns: ${result.commonLemmas.map((l) => `${esc(l.lemma)} (${l.total}x)`).join(' · ')}`
            : ''}</p>`
      : '';
    if (result.originLemmas.length < 2) {
      return `${originLine}${renderStatusBox({
        kind: 'empty', title: 'Poucos lemas raros neste versículo',
        message: 'Este versículo tem menos de dois lemas de conteúdo dentro do teto de raridade escolhido. Amplie a raridade para "Amplo (até 1000x)" ou escolha outro versículo.'
      })}`;
    }
    const items = filteredItems();
    const summary = `${originLine}
      <p class="ev-muted"><strong>${items.length}</strong> ${items.length === 1 ? 'candidato' : 'candidatos'} neste filtro
        ${result.truncated ? `(de ${result.totalCandidates}; mostrando os ${result.items.length} de maior escore)` : ''}.
        O escore soma a raridade dos lemas compartilhados; alusão ou dependência literária é leitura sua, no contexto.
        ${result.xrefAvailable ? '' : 'Sem referências cruzadas lidas para este versículo: o rótulo "Eco descoberto" pode incluir pares já conhecidos.'}</p>
      <p class="ev-note">Coincidência lexical sugere eco ou vocabulário comum do tema —
        não prova que um autor leu o outro. Confira contexto, gênero e cronologia antes de chamar de alusão.</p>`;
    if (!items.length) {
      return `${summary}${renderStatusBox({
        kind: 'empty', title: 'Nenhum eco neste filtro',
        message: 'Nenhum versículo do mesmo testamento compartilha dois ou mais lemas raros com a origem neste filtro. Troque o filtro ou amplie a raridade.'
      })}`;
    }
    const shown = items.slice(0, state.visible);
    return `
      ${summary}
      <div class="ev-grid">${shown.map(itemCard).join('')}</div>
      ${state.visible < items.length
        ? buildAutoLoadSentinelHtml({ id: 'ec-sentinel' })
        : renderEndOfList(`Fim da lista — ${items.length} ${items.length === 1 ? 'candidato' : 'candidatos'} neste filtro.`)}
      ${renderSourceLicenseFooter([
        { label: 'Texto Original (WLC/SBLGNT, análise Clear-Bible)', license: 'base local do aparelho' },
        { label: 'Referências cruzadas OpenBible', license: 'CC BY 4.0; marca o que já consta nas referências cruzadas, quando o módulo está instalado' },
        { label: 'Texto de comparação', license: 'versão escolhida por você entre as Bíblias instaladas' }
      ])}`;
  }

  function render() {
    sentinels.clearAll();
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    container.innerHTML = `<div class="ev-wrap" style="box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">Alusões e ecos por raridade lexical em ${esc(getBookName(state.book))}: o escore soma a raridade (IDF) de cada lema compartilhado.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">A busca fica no mesmo testamento do versículo de origem e exige pelo menos dois lemas raros compartilhados; o teto de raridade é o dos controles. O que já consta nas referências cruzadas instaladas vem marcado, para separar o conhecido do descoberto por esta conta.</p></details>
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindPassagePills(container, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
    const sentinel = container.querySelector('#ec-sentinel');
    if (sentinel) {
      sentinels.track(bindAutoLoadSentinel(container, '#ec-sentinel', () => {
        state.visible += PAGE_SIZE;
        render();
      }));
    }
    savePreserved();
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => `${formatReference(state.book, state.chapter, state.verse)} · Ecos`,
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => runSearch()
    });
  }
  render();
  if (!restoredResult) runSearch();
  return () => { savePreserved(); destroyed = true; runSeq += 1; verseLoader.dispose(); sentinels.clearAll(); };
}

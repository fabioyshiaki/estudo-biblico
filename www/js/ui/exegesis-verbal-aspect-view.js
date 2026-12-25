/**
 * Exegese → Tempos e Aspecto (N5 do Lote 10, Fase 2, 19/12/2026).
 *
 * Verbos da perícope/capítulo destacados por categoria de aspecto
 * (cor + abreviação, cor nunca sozinha), perfil proporcional,
 * pontos de ruptura e ficha do verbo tocado com atalho para o
 * Texto Original. Versão de comparação escolhível (nunca ARC
 * fixa), rolagem infinita com "Fim da lista", sem popup.
 * Selos: morfologia = Fato; plano principal × pano de fundo =
 * Inferência.
 */
import { formatReference, getBookName } from '../core/canon.js';
import {
  buildAutoLoadSentinelHtml, bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import { analyzeVerbalAspect } from '../formats/verbal-aspect-service.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  readChapterPlainVerses
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderStatusBox, renderSourceLicenseFooter,
  renderPassagePill, bindPassagePills, renderEndOfList,
  captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const SCOPE_KEY = 'tempos-aspecto';
const PAGE_SIZE = 10;

const RECIPES = [
  { id: 'mc1', label: 'Mc 1:14–20 — narrativa', book: 41, chapter: 1, start: 14, end: 20 },
  { id: 'rm12', label: 'Rm 12:1–21 — indicativo → imperativo', book: 45, chapter: 12, start: 1, end: 21 },
  { id: 'gn1', label: 'Gn 1 — wayyiqtol', book: 1, chapter: 1, start: 0, end: 0 },
  { id: 'jo1', label: 'Jo 1:1–14 — imperfeito/perfeito', book: 43, chapter: 1, start: 1, end: 14 }
];

const preserved = preservedViewState('verbal-aspect');

export function mountExegesisVerbalAspectView({
  containerEl,
  book = 41, chapter = 1, verse = 14,
  onNavigateVerse = null,
  onOpenResource = null
} = {}) {
  if (!containerEl) return { destroy() {}, refresh() {}, navigateTo() {} };
  ensureEvidenceUiStyles();
  // EE-3: voltar ao mesmo capítulo restaura análise, categorias
  // ocultas e verbo selecionado, sem rodar a análise de novo.
  const restorePreserved = Boolean(preserved.result
    && preserved.book === (Number(book) || 41)
    && preserved.chapter === (Number(chapter) || 1));
  const state = {
    book: Number(book) || 41,
    chapter: Number(chapter) || 1,
    verse: Number(verse) || 1,
    startVerse: restorePreserved ? (preserved.startVerse || 0) : 0,
    endVerse: restorePreserved ? (preserved.endVerse || 0) : 0,
    busy: false, error: '', errorDetail: '',
    result: restorePreserved ? preserved.result : null,
    visible: restorePreserved ? (preserved.visible || PAGE_SIZE) : PAGE_SIZE,
    hiddenCategories: new Set(restorePreserved ? (preserved.hiddenCategories || []) : []),
    selectedVerb: restorePreserved ? (preserved.selectedVerb || null) : null,
    chapterTexts: new Map(),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY)
  };
  let destroyed = false;
  let runSeq = 0;
  let firstRender = true;

  function preserve() {
    Object.assign(preserved, {
      targetKey: `${state.book}:${state.chapter}:${state.startVerse}:${state.endVerse}`,
      book: state.book, chapter: state.chapter,
      startVerse: state.startVerse, endVerse: state.endVerse,
      result: state.result, visible: state.visible,
      hiddenCategories: [...state.hiddenCategories],
      selectedVerb: state.selectedVerb,
      scrollTop: captureEvScroll(containerEl)
    });
  }

  async function loadChapterTexts() {
    if (!state.comparisonPath) { state.chapterTexts = new Map(); return; }
    const map = await readChapterPlainVerses(
      state.comparisonPath, state.book, state.chapter
    ).catch(() => new Map());
    if (!destroyed) {
      state.chapterTexts = map;
      render();
    }
  }

  async function runSearch() {
    if (state.busy) return;
    const seq = ++runSeq;
    state.busy = true;
    state.error = '';
    state.errorDetail = '';
    state.visible = PAGE_SIZE;
    state.selectedVerb = null;
    render();
    try {
      const result = await analyzeVerbalAspect({
        book: state.book, chapter: state.chapter,
        startVerse: state.startVerse, endVerse: state.endVerse
      });
      if (destroyed || seq !== runSeq) return;
      state.result = result;
      preserved.targetKey = `${state.book}:${state.chapter}:${state.startVerse}:${state.endVerse}`;
      preserved.book = state.book;
      preserved.chapter = state.chapter;
      loadChapterTexts();
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.result = null;
      state.error = 'Não foi possível analisar os verbos agora. Confira se a base do Texto Original está no aparelho e tente de novo.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false;
        render();
      }
    }
  }

  function controlsHtml() {
    const result = state.result;
    const categoryPills = result && result.profile.length
      ? `<div class="ev-row" style="margin-top:8px;" role="group" aria-label="Categorias verbais">
          ${result.profile.map(({ category, count }) => {
            const active = !state.hiddenCategories.has(category.id);
            return `<button type="button" class="ev-chip${active ? ' is-active' : ''}"
              data-va-cat="${esc(category.id)}" aria-pressed="${active}"
              style="${active ? `background:${category.color};border-color:${category.color};` : ''}">
              ${esc(category.abbr)} · ${esc(category.label)} (${count})</button>`;
          }).join('')}
        </div>`
      : '';
    return `
      <div class="ev-row" style="margin-bottom:8px;">
        ${RECIPES.map((r) => `<button type="button" class="ev-chip${state.book === r.book && state.chapter === r.chapter && state.startVerse === r.start ? ' is-active' : ''}" data-va-recipe="${esc(r.id)}">${esc(r.label)}</button>`).join('')}
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));">
        <label class="ev-field"><span>Versículo inicial (0 = capítulo)</span>
          <input class="ev-input" data-va="startVerse" type="number" min="0" max="200"
            value="${state.startVerse}" aria-label="Versículo inicial"></label>
        <label class="ev-field"><span>Versículo final (0 = até o fim)</span>
          <input class="ev-input" data-va="endVerse" type="number" min="0" max="200"
            value="${state.endVerse}" aria-label="Versículo final"></label>
      </div>
      <div class="ev-grid" style="grid-template-columns:1fr;margin-top:8px;">
        ${renderComparisonBibleSelectHtml(SCOPE_KEY)}
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" data-va-run="1" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Analisando…' : 'Analisar verbos'}</button>
        <span class="ev-muted">Capítulo ativo: <strong>${esc(formatReference(state.book, state.chapter))}</strong>
          (troque pela 2.ª caixa ou por uma receita). Toque numa categoria para ligar/desligar o destaque.</span>
      </div>
      ${categoryPills}`;
  }

  function profileHtml(result) {
    if (!result.profile.length) return '';
    const segments = result.profile.map(({ category, count, pct }) => (
      `<div title="${esc(category.label)}: ${count} (${pct}%)"
        style="flex:${count};background:${category.color};min-width:${count ? 4 : 0}px;height:100%;"></div>`
    )).join('');
    const legend = result.profile.map(({ category, count, pct }) => (
      `<span class="ev-muted"><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${category.color};vertical-align:-1px;"></span>
        ${esc(category.label)}: <strong>${count}</strong> (${pct}%)</span>`
    )).join(' · ');
    return `<section class="vs-card">
      <div class="vs-card-head"><span class="vs-card-title">Perfil do trecho</span></div>
      <div style="display:flex;height:14px;border-radius:999px;overflow:hidden;border:1px solid var(--border);margin:8px 0;">${segments}</div>
      <div>${legend}</div>
      <p class="ev-note" style="margin-top:8px;">
        plano principal × pano de fundo é leitura do aspecto no contexto, não regra automática:
        aoristo nem sempre é "ação pontual" e presente nem sempre é "ação contínua".</p>
    </section>`;
  }

  function transitionsHtml(result) {
    if (!result.transitions.length) return '';
    return `<section class="vs-card">
      <div class="vs-card-head"><span class="vs-card-title">Pontos de ruptura</span></div>
      <div style="display:flex;flex-direction:column;gap:6px;margin-top:8px;">
        ${result.transitions.slice(0, 24).map((t) => `<div class="ev-muted">
          ${renderPassagePill(t.book, t.chapter, t.verse)}
          muda de <strong>${esc(t.from.label)}</strong> para
          <strong style="color:${t.to.color};">${esc(t.to.label)}</strong>
          (${esc(t.verb.surface)} · ${esc(t.verb.lemma)}${t.verb.translit ? ` · ${esc(t.verb.translit)}` : ''})
        </div>`).join('')}
        ${result.transitions.length > 24 ? `<div class="ev-muted">Mostrando os 24 primeiros pontos de ${result.transitions.length}.</div>` : ''}
      </div>
    </section>`;
  }

  function selectedVerbHtml() {
    const verb = state.selectedVerb;
    if (!verb) return '';
    return `<section class="vs-card" style="border-left:4px solid ${verb.category.color};">
      <div class="ev-card-head">
        <span class="ev-title">${esc(verb.surface)} · ${esc(verb.lemma)}</span>
        <span><span class="ev-badge" style="color:${verb.category.color};border-color:${verb.category.color};">${esc(verb.category.abbr)}</span></span>
      </div>
      <div class="ev-muted">${esc(verb.refPt)}${verb.translit ? ` · ${esc(verb.translit)}` : ''}${verb.strong ? ` · ${esc(verb.strong)}` : ''}
        ${verb.morphPt ? `<br>${esc(verb.morphPt)}` : ''}${verb.gloss ? ` · “${esc(verb.gloss)}”` : ''}
        <br><strong>${esc(verb.category.label)}:</strong> ${esc(verb.category.role)}.</div>
      <div class="ev-row" style="margin-top:8px;">
        ${renderPassagePill(verb.book, verb.chapter, verb.verse, `Abrir ${verb.refPt} na Bíblia`)}
        ${typeof onOpenResource === 'function'
          ? '<button type="button" class="ev-chip" data-va-open-original="1">Ver no Texto Original</button>'
          : ''}
      </div>
    </section>`;
  }

  function verseHtml(entry) {
    const text = state.chapterTexts.get(entry.verse);
    const tokensHtml = entry.tokens.map((tok) => {
      if (tok.posKind !== 'verb' || !tok.category
        || state.hiddenCategories.has(tok.category.id)) {
        return `<span>${esc(tok.surface)}</span>`;
      }
      const selected = state.selectedVerb && state.selectedVerb.id === tok.id;
      return `<button type="button" data-va-verb="${esc(tok.id)}"
        title="${esc(tok.category.label)}"
        style="font:inherit;background:${tok.category.color}22;color:inherit;border:1px solid ${tok.category.color};
          border-radius:6px;padding:0 5px;cursor:pointer;${selected ? `outline:2px solid ${tok.category.color};` : ''}">
        ${esc(tok.surface)}<sup style="font-size:12px;font-weight:800;color:${tok.category.color};"> ${esc(tok.category.abbr)}</sup></button>`;
    }).join(' ');
    return `<article class="ev-card">
      <div class="ev-card-head">
        ${renderPassagePill(state.book, state.chapter, entry.verse)}
        <span class="ev-muted">${entry.verbs.length} ${entry.verbs.length === 1 ? 'verbo' : 'verbos'}</span>
      </div>
      <div class="ev-original"${state.result && state.result.isRtl ? ' dir="rtl" style="text-align:right;line-height:2;"' : ' style="line-height:2;"'}>${tokensHtml}</div>
      ${text ? `<div class="ev-verse">“${esc(text)}” <span class="ev-muted">(${esc(state.comparisonLabel || 'versão escolhida')})</span></div>` : ''}
    </article>`;
  }

  function bodyHtml() {
    if (state.busy) {
      return renderStatusBox({
        kind: 'loading', title: 'Analisando os verbos…',
        message: 'Classificando cada verbo do trecho pela morfologia da base do Texto Original.'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível carregar esta tela',
        message: state.error, copyableDetail: state.errorDetail
      });
    }
    const result = state.result;
    if (!result) {
      return renderStatusBox({
        kind: 'empty', title: 'O aspecto dos verbos do trecho',
        message: 'Aoristo, imperfeito, presente, perfeito e imperativo no NT; wayyiqtol, qatal, yiqtol e particípio no AT — com perfil do trecho e pontos de ruptura.'
      });
    }
    if (!result.available) {
      return renderStatusBox({
        kind: 'error', title: 'Base do Texto Original não encontrada',
        message: `A base do Texto Original ainda não está neste aparelho. Ela baixa sozinha da pasta Go Bible do Drive quando houver internet; para forçar: Configurações → Fontes → Módulos do Drive → Procurar atualização de módulos.expectedPath} (ou para EstudoBiblico/Download e reabra o aplicativo) e tente de novo.`,
        copyableDetail: `Arquivo esperado: ${result.expectedPath}`
      });
    }
    if (!result.verses.length || !result.totalVerbs) {
      return renderStatusBox({
        kind: 'empty', title: 'Sem verbos neste trecho',
        message: `Nenhum verbo registrado em ${getBookName(state.book)} ${state.chapter} no intervalo escolhido. Confira o intervalo de versículos.`
      });
    }
    const shown = result.verses.slice(0, state.visible);
    return `
      <p class="ev-muted"><strong>${result.totalVerbs}</strong> ${result.totalVerbs === 1 ? 'verbo' : 'verbos'} em
        ${esc(getBookName(state.book))} ${state.chapter}${state.startVerse ? `:${state.startVerse}${state.endVerse ? `–${state.endVerse}` : ''}` : ''}.
        Toque num verbo destacado para a ficha.</p>
      ${profileHtml(result)}
      ${transitionsHtml(result)}
      ${selectedVerbHtml()}
      <div style="display:flex;flex-direction:column;gap:9px;">${shown.map(verseHtml).join('')}</div>
      ${state.visible < result.verses.length
        ? buildAutoLoadSentinelHtml({ id: 'va-sentinel' })
        : renderEndOfList(`Fim da lista — ${result.verses.length} ${result.verses.length === 1 ? 'versículo' : 'versículos'} no trecho.`)}
      ${renderSourceLicenseFooter([
        { label: 'Texto Original (WLC/SBLGNT, análise Clear-Bible)', license: 'base local do aparelho' },
        { label: 'Texto de comparação', license: 'versão escolhida por você entre as Bíblias instaladas' }
      ])}`;
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = firstRender && restorePreserved && preserved.scrollTop > 0
      ? preserved.scrollTop : captureEvScroll(containerEl);
    firstRender = false;
    containerEl.innerHTML = `<div class="ev-wrap" style="padding:14px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${controlsHtml()}
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(containerEl, prevScrollTop);
    containerEl.querySelectorAll('[data-va-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipe = RECIPES.find((r) => r.id === btn.getAttribute('data-va-recipe'));
        if (!recipe) return;
        state.book = recipe.book;
        state.chapter = recipe.chapter;
        state.startVerse = recipe.start;
        state.endVerse = recipe.end;
        state.hiddenCategories = new Set();
        runSearch();
      });
    });
    containerEl.querySelectorAll('[data-va]').forEach((field) => {
      const name = field.getAttribute('data-va');
      field.addEventListener('change', () => {
        state[name] = Math.max(0, Number(field.value) || 0);
      });
      field.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          state[name] = Math.max(0, Number(field.value) || 0);
          runSearch();
        }
      });
    });
    containerEl.querySelector('[data-va-run]')?.addEventListener('click', runSearch);
    containerEl.querySelectorAll('[data-va-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-va-cat');
        if (state.hiddenCategories.has(id)) state.hiddenCategories.delete(id);
        else state.hiddenCategories.add(id);
        preserve();
        render();
      });
    });
    containerEl.querySelectorAll('[data-va-verb]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-va-verb');
        const verb = state.result
          && state.result.verses.flatMap((v) => v.verbs).find((v) => v.id === id);
        state.selectedVerb = verb || null;
        preserve();
        render();
      });
    });
    containerEl.querySelector('[data-va-open-original]')?.addEventListener('click', () => {
      if (typeof onOpenResource !== 'function') return;
      const verb = state.selectedVerb;
      if (verb) {
        onOpenResource('macula', {
          book: verb.book, chapter: verb.chapter, verse: verb.verse,
          token: {
            strong: verb.strong || '',
            lemma: verb.lemma || '',
            surface: verb.surface || ''
          }
        });
      } else {
        onOpenResource('macula');
      }
    });
    bindComparisonBibleSelect(containerEl, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
      loadChapterTexts();
      render();
    });
    bindPassagePills(containerEl, (ref) => {
      if (typeof onNavigateVerse === 'function') onNavigateVerse(ref);
    });
    const sentinel = containerEl.querySelector('#va-sentinel');
    if (sentinel) {
      bindAutoLoadSentinel(containerEl, '#va-sentinel', () => {
        state.visible += PAGE_SIZE;
        render();
      });
    }
  }

  render();
  if (restorePreserved) loadChapterTexts();
  else runSearch();

  return {
    destroy() { preserve(); destroyed = true; runSeq += 1; },
    refresh() { runSearch(); },
    getTopbarInfo() { return {}; },
    navigateTo(nextBook, nextChapter, nextVerse = 1) {
      if (destroyed) return;
      state.book = Number(nextBook) || state.book;
      state.chapter = Number(nextChapter) || 1;
      state.verse = Number(nextVerse) || 1;
      state.startVerse = 0;
      state.endVerse = 0;
      state.hiddenCategories = new Set();
      runSearch();
    }
  };
}

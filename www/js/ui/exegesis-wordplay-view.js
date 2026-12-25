/**
 * Exegese → Raízes e Jogos (N3 do Lote 10, Fase 2, 19/12/2026).
 *
 * Famílias de raiz/lema e ecos sonoros (paronomásia) do capítulo
 * ativo, sobre a base do Texto Original: mesmo lema repetido e
 * mesma raiz consonantal/radical são Fato/Modelo declarado; eco
 * sonoro entre lemas diferentes é Modelo com escore; efeito
 * retórico intencional é Inferência, nunca conclusão automática.
 * Versão de comparação escolhível mostra onde o jogo se perde na
 * tradução. Grupos nascendo fechados, rolagem infinita com
 * "Fim da lista", sem popup (referência pela regra do painel).
 */
import { formatReference, getBookName } from '../core/canon.js';
import {
  buildAutoLoadSentinelHtml, bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import { analyzeChapterWordplay } from '../formats/original-lexicon-analytics.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  readChapterPlainVerses
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const SCOPE_KEY = 'raizes-jogos';
const PAGE_SIZE = 16;

const FILTERS = [
  ['todas', 'Todas'],
  ['raiz', 'Mesma raiz'],
  ['eco', 'Eco sonoro']
];

const RECIPES = [
  { id: 'is5', label: 'Is 5 — mishpat/mispach (v. 7)', book: 23, chapter: 5 },
  { id: 'fp3', label: 'Fp 3 — katatome/peritome (vv. 2–3)', book: 50, chapter: 3 },
  { id: 'jr1', label: 'Jr 1 — shaqed/shoqed (vv. 11–12)', book: 24, chapter: 1 },
  { id: 'am8', label: 'Am 8 — qayits/qets (vv. 1–2)', book: 30, chapter: 8 }
];

const preserved = preservedViewState('wordplay');

export function mountExegesisWordplayView({
  containerEl,
  book = 23, chapter = 5, verse = 7,
  onNavigateVerse = null
} = {}) {
  if (!containerEl) return { destroy() {}, refresh() {}, navigateTo() {} };
  ensureEvidenceUiStyles();
  // A análise é do capítulo inteiro: o alvo preservado é
  // livro:capítulo (o versículo é só a âncora de entrada).
  const incomingKey = `${Number(book) || 23}:${Number(chapter) || 1}`;
  const restorePreserved = Boolean(preserved.result && preserved.targetKey === incomingKey);
  const state = {
    book: Number(book) || 23,
    chapter: Number(chapter) || 1,
    verse: Number(verse) || 1,
    filter: preserved.filter || 'todas',
    busy: false, error: '', errorDetail: '',
    result: restorePreserved ? preserved.result : null,
    visible: restorePreserved ? (preserved.visible || PAGE_SIZE) : PAGE_SIZE,
    openGroups: new Set(restorePreserved ? (preserved.openGroups || []) : []),
    chapterTexts: new Map(),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY)
  };
  let destroyed = false;
  let runSeq = 0;
  let firstRender = true;

  function preserve() {
    Object.assign(preserved, {
      targetKey: `${state.book}:${state.chapter}`,
      book: state.book, chapter: state.chapter, verse: state.verse,
      filter: state.filter, result: state.result,
      openGroups: [...state.openGroups], visible: state.visible,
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
    state.openGroups = new Set();
    render();
    try {
      const result = await analyzeChapterWordplay(state.book, state.chapter);
      if (destroyed || seq !== runSeq) return;
      state.result = result;
      preserved.targetKey = `${state.book}:${state.chapter}`;
      loadChapterTexts();
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.result = null;
      state.error = 'Não foi possível analisar as raízes e os ecos agora. Confira se a base do Texto Original está no aparelho e tente de novo.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false;
        render();
      }
    }
  }

  function verseLine(verseNum) {
    const text = state.chapterTexts.get(verseNum);
    if (!text) return '';
    return `<div class="ev-verse">“${esc(text)}”
      <span class="ev-muted">(${esc(state.comparisonLabel || 'versão escolhida')})</span></div>`;
  }

  function occurrenceLine(tok) {
    return `<div class="ev-muted">
      ${renderPassagePill(tok.book, tok.chapter, tok.verse)}
      <span class="ev-original"${tok.isRtl ? ' dir="rtl"' : ''}><strong>${esc(tok.surface)}</strong></span>
      · lema ${esc(tok.lemma)}${tok.translit ? ` · ${esc(tok.translit)}` : ''}${tok.strong ? ` · ${esc(tok.strong)}` : ''}${tok.gloss ? ` · “${esc(tok.gloss)}”` : ''}
    </div>`;
  }

  function familyHtml(family) {
    const verses = [...new Set(family.occurrences.map((t) => t.verse))];
    const body = `
      <div class="ev-muted">${family.kind === 'lema'
        ? `mesmo lema repetido no capítulo.`
        : `lemas e formas no texto ·
           agrupamento pela raiz/radical aproximado — confira cada palavra.`}
      </div>
      ${family.occurrences.map(occurrenceLine).join('')}
      ${verses.slice(0, 4).map(verseLine).join('')}
      ${verses.length > 4 ? `<div class="ev-muted">Texto da versão escolhida nos 4 primeiros versículos de ${verses.length}.</div>` : ''}`;
    return renderCollapsibleGroup({
      title: family.title,
      summary: family.subtitle,
      bodyHtml: body,
      open: state.openGroups.has(family.id)
    }).replace('<details class="ev-group fd-group"',
      `<details class="ev-group fd-group" data-wp-details="${esc(family.id)}"`);
  }

  function echoHtml(echo) {
    const pct = Math.round(echo.score * 100);
    const body = `
      <div class="ev-muted">semelhança sonora calculada
        (transliteração e forma normalizada) · escore ${pct}%
        ${echo.count > 1 ? `· ${echo.count} pares de ocorrências vizinhas` : ''}
        <br>jogo de palavras intencional é leitura do
        contexto — o escore sozinho não prova intenção do autor.</div>
      ${occurrenceLine(echo.a)}
      ${occurrenceLine(echo.b)}
      ${[...new Set([echo.a.verse, echo.b.verse])].map(verseLine).join('')}
      <div class="ev-note">Compare com o texto na versão escolhida acima: em geral a
        tradução não consegue manter o eco sonoro do original.</div>`;
    return renderCollapsibleGroup({
      title: `${echo.a.lemma} × ${echo.b.lemma}`,
      summary: `eco sonoro · ${pct}% · ${formatReference(echo.a.book, echo.a.chapter, echo.a.verse)}`,
      bodyHtml: body,
      open: state.openGroups.has(echo.id)
    }).replace('<details class="ev-group fd-group"',
      `<details class="ev-group fd-group" data-wp-details="${esc(echo.id)}"`);
  }

  function controlsHtml() {
    return `
      <div class="ev-row" style="margin-bottom:8px;">
        ${RECIPES.map((r) => `<button type="button" class="ev-chip${state.book === r.book && state.chapter === r.chapter ? ' is-active' : ''}" data-wp-recipe="${esc(r.id)}">${esc(r.label)}</button>`).join('')}
      </div>
      <div class="ev-row" style="margin-bottom:8px;" role="group" aria-label="Filtro">
        ${FILTERS.map(([id, label]) => `<button type="button" class="ev-chip${state.filter === id ? ' is-active' : ''}" data-wp-filter="${id}">${label}</button>`).join('')}
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr));">
        ${renderComparisonBibleSelectHtml(SCOPE_KEY)}
      </div>
      <p class="ev-muted" style="margin-top:8px;">Capítulo ativo:
        <strong>${esc(formatReference(state.book, state.chapter))}</strong>
        (troque pela 2.ª caixa da barra superior ou por uma receita).
        Palavras funcionais (artigo, preposição, conjunção, pronome) ficam fora.</p>`;
  }

  function bodyHtml() {
    if (state.busy) {
      return renderStatusBox({
        kind: 'loading', title: 'Procurando raízes e ecos…',
        message: 'Agrupando os lemas do capítulo por raiz/radical e comparando o som das palavras vizinhas.'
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
        kind: 'empty', title: 'Jogos de palavras do capítulo',
        message: 'Famílias de mesma raiz e ecos sonoros entre palavras vizinhas, com a transliteração e o texto na versão escolhida.'
      });
    }
    if (!result.available) {
      return renderStatusBox({
        kind: 'error', title: 'Base do Texto Original não encontrada',
        message: `A base do Texto Original ainda não está neste aparelho. Ela baixa sozinha da pasta Go Bible do Drive quando houver internet; para forçar: Configurações → Fontes → Módulos do Drive → Procurar atualização de módulos.expectedPath} (ou para EstudoBiblico/Download e reabra o aplicativo) e tente de novo.`,
        copyableDetail: `Arquivo esperado: ${result.expectedPath}`
      });
    }
    const families = state.filter === 'eco' ? [] : result.families;
    const echoes = state.filter === 'raiz' ? [] : result.echoes;
    const total = families.length + echoes.length;
    const summary = `<p class="ev-muted"><strong>${result.families.length}</strong> ${result.families.length === 1 ? 'família' : 'famílias'} de raiz/lema ·
      <strong>${result.echoes.length}</strong> ${result.echoes.length === 1 ? 'eco sonoro candidato' : 'ecos sonoros candidatos'} em
      ${esc(getBookName(state.book))} ${state.chapter} (${result.totalTokens} ${result.totalTokens === 1 ? 'palavra analisada' : 'palavras analisadas'}).
      A raiz é aproximada e o eco tem escore; a intenção retórica é leitura do contexto.</p>`;
    if (!total) {
      return `${summary}${renderStatusBox({
        kind: 'empty', title: 'Nada neste filtro',
        message: 'Nenhuma família ou eco passou pelo filtro neste capítulo. Troque o filtro ou o capítulo.'
      })}`;
    }
    const groups = [
      ...families.map((f) => ({ kind: 'family', item: f })),
      ...echoes.map((e) => ({ kind: 'echo', item: e }))
    ];
    const shown = groups.slice(0, state.visible);
    return `
      ${summary}
      <div data-accordion-group="raizes-jogos" style="display:flex;flex-direction:column;gap:9px;">
        ${shown.map((g) => (g.kind === 'family' ? familyHtml(g.item) : echoHtml(g.item))).join('')}
      </div>
      ${state.visible < groups.length
        ? buildAutoLoadSentinelHtml({ id: 'wp-sentinel' })
        : renderEndOfList(`Fim da lista — ${groups.length} ${groups.length === 1 ? 'grupo' : 'grupos'} neste filtro.`)}
      ${renderSourceLicenseFooter([
        { label: 'Texto Original (WLC/SBLGNT, análise Clear-Bible)', license: 'base local do aparelho' },
        { label: 'Texto de comparação', license: 'versão escolhida por você entre as Bíblias instaladas' }
      ])}`;
  }

  function captureOpenGroups() {
    containerEl.querySelectorAll('[data-wp-details]').forEach((details) => {
      const id = details.getAttribute('data-wp-details');
      if (details.open) state.openGroups.add(id);
      else state.openGroups.delete(id);
    });
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = firstRender && restorePreserved && preserved.scrollTop > 0
      ? preserved.scrollTop : captureEvScroll(containerEl);
    firstRender = false;
    captureOpenGroups();
    containerEl.innerHTML = `<div class="ev-wrap" style="padding:14px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${controlsHtml()}
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(containerEl, prevScrollTop);
    containerEl.querySelectorAll('[data-wp-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipe = RECIPES.find((r) => r.id === btn.getAttribute('data-wp-recipe'));
        if (!recipe) return;
        state.book = recipe.book;
        state.chapter = recipe.chapter;
        state.verse = 1;
        runSearch();
      });
    });
    containerEl.querySelectorAll('[data-wp-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filter = btn.getAttribute('data-wp-filter');
        state.visible = PAGE_SIZE;
        preserve();
        render();
      });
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
    containerEl.querySelectorAll('[data-wp-details]').forEach((details) => {
      details.addEventListener('toggle', () => {
        const id = details.getAttribute('data-wp-details');
        if (details.open) state.openGroups.add(id);
        else state.openGroups.delete(id);
        preserve();
      });
    });
    const sentinel = containerEl.querySelector('#wp-sentinel');
    if (sentinel) {
      bindAutoLoadSentinel(containerEl, '#wp-sentinel', () => {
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
      runSearch();
    }
  };
}

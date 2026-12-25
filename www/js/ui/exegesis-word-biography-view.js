/**
 * Exegese → Biografia da Palavra (Item 9 do plano das 24 ferramentas,
 * 19/12/2026).
 *
 * Percurso de um lema na Bíblia inteira: distribuição canônica por
 * livro (barras de uma cor, tocar filtra), colocações frequentes,
 * como traduções em português renderizam (RenderizacoesPT, nunca
 * rotulado ARC), ocorrências clicáveis com o texto na versão de
 * comparação escolhida, e grupos fechados Septuaginta/Peshitta/
 * Verbetes/Catena/Biblioteca sob demanda. Trava anti-falácia
 * etimológica declarada: nenhum sentido sem ocorrências que o
 * sustentam. Rolagem infinita; sem popup.
 */
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel } from '../core/auto-load-more.js';
import {
  getWordBiography, getWordBiographyGroups, normalizeStrong
} from '../formats/word-biography-service.js';
import { getCatenaPage } from '../formats/catena-service.js';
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
import { formatUbsVerbeteHtml } from './ubs-lexicon-format.js';

const SCOPE_KEY = 'biografia-palavra';
const PAGE_SIZE = 15;

function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const preserved = preservedViewState('word-biography');

export function mountExegesisWordBiographyView({
  containerEl,
  strong = 'H2617', lemma = '',
  book = 19, chapter = 136, verse = 1,
  onNavigateVerse = null
} = {}) {
  if (!containerEl) return { destroy() {}, refresh() {}, navigateTo() {} };
  ensureEvidenceUiStyles();
  const incomingKey = `${normalizeStrong(strong) || 'H2617'}|${String(lemma || '')}`;
  const restorePreserved = Boolean(preserved.result && preserved.targetKey === incomingKey);
  const state = {
    strong: normalizeStrong(strong) || 'H2617',
    lemma: String(lemma || ''),
    book: Number(book) || 19,
    chapter: Number(chapter) || 1,
    verse: Number(verse) || 1,
    busy: false, error: '', errorDetail: '',
    result: restorePreserved ? preserved.result : null,
    bookFilter: restorePreserved ? (preserved.bookFilter || 0) : 0,
    visible: restorePreserved ? (preserved.visible || PAGE_SIZE) : PAGE_SIZE,
    groups: null, groupsLoading: false,
    catena: null, catenaLoading: false, catenaError: '',
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY),
    verseTexts: new Map(), verseLoading: new Set()
  };
  let destroyed = false;
  let runSeq = 0;
  let firstRender = true;

  function preserve() {
    Object.assign(preserved, {
      targetKey: `${state.strong}|${state.lemma}`,
      strong: state.strong, lemma: state.lemma,
      book: state.book, chapter: state.chapter, verse: state.verse,
      result: state.result, bookFilter: state.bookFilter,
      visible: state.visible,
      scrollTop: captureEvScroll(containerEl)
    });
  }

  async function run() {
    const seq = ++runSeq;
    state.busy = true;
    state.error = '';
    state.errorDetail = '';
    state.groups = null;
    state.catena = null;
    state.catenaError = '';
    render();
    try {
      const result = await getWordBiography({
        strong: state.strong, lemma: state.lemma
      });
      if (destroyed || seq !== runSeq) return;
      state.result = result;
      state.bookFilter = 0;
      state.visible = PAGE_SIZE;
      preserved.targetKey = `${state.strong}|${state.lemma}`;
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.result = null;
      state.error = 'Não foi possível montar a biografia desta palavra agora. Tente de novo.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false;
        render();
      }
    }
  }

  async function loadGroups() {
    if (state.groupsLoading || !state.result) return;
    state.groupsLoading = true;
    render();
    const groups = await getWordBiographyGroups({
      strong: state.strong,
      occurrences: state.result.occurrences
    }).catch(() => null);
    if (destroyed) return;
    state.groups = groups;
    state.groupsLoading = false;
    render();
  }

  async function loadCatena() {
    if (state.catenaLoading) return;
    state.catenaLoading = true;
    state.catenaError = '';
    render();
    const page = await Promise.race([
      getCatenaPage(state.book, state.chapter, state.verse, 0)
        .catch(() => null),
      new Promise((resolve) => { setTimeout(() => resolve(null), 8000); })
    ]);
    if (destroyed) return;
    state.catenaLoading = false;
    if (page && Array.isArray(page.items)) {
      state.catena = page.items.map((c) => ({
        title: `${c.autor}${c.ano ? ` (${c.ano})` : ''}${c.obra ? ` — ${c.obra}` : ''}`,
        text: stripHtml(c.textoPt).slice(0, 500)
      }));
    } else {
      state.catena = [];
      state.catenaError = 'A Catena não respondeu (o comentário MySword Catena Patrística pode não estar no aparelho).';
    }
    render();
  }

  function verseTextFor(occ) {
    if (!state.comparisonPath) return null;
    const key = `${state.comparisonPath}|${occ.book}|${occ.chapter}|${occ.verse}`;
    if (state.verseTexts.has(key)) return state.verseTexts.get(key);
    if (!state.verseLoading.has(key)) {
      state.verseLoading.add(key);
      readVersePlainText(state.comparisonPath, occ.book, occ.chapter, occ.verse)
        .then((text) => { state.verseTexts.set(key, text || ''); })
        .catch(() => { state.verseTexts.set(key, ''); })
        .finally(() => {
          state.verseLoading.delete(key);
          if (!destroyed) render();
        });
    }
    return null;
  }

  function filteredOccurrences() {
    const occ = state.result ? state.result.occurrences : [];
    return state.bookFilter
      ? occ.filter((o) => o.book === state.bookFilter)
      : occ;
  }

  function controlsHtml() {
    return `
      <div class="ev-row" style="margin-bottom:8px;">
        <button type="button" class="ev-chip" data-wb-recipe="hesed">ḥesed · H2617 — de Gênesis aos Salmos</button>
        <button type="button" class="ev-chip" data-wb-recipe="agape">ἀγάπη · G26</button>
        <button type="button" class="ev-chip" data-wb-recipe="logos">λόγος · G3056</button>
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr));">
        <label class="ev-field"><span>Strong (H2617, G26…)</span>
          <input class="ev-input" data-wb="strong" value="${esc(state.strong)}"></label>
        <label class="ev-field"><span>Lema (opcional)</span>
          <input class="ev-input" data-wb="lemma" value="${esc(state.lemma)}"></label>
        <div style="grid-column:1/-1;">${renderComparisonBibleSelectHtml(SCOPE_KEY)}</div>
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" data-wb-run="1" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Percorrendo…' : 'Percorrer a Bíblia'}</button>
      </div>`;
  }

  function groupsHtml() {
    const g = state.groups;
    const loadBtn = state.groupsLoading
      ? '<p class="ev-muted">Carregando LXX, Peshitta e verbetes…</p>'
      : !g
        ? '<div><button type="button" class="ev-btn ghost small" data-wb-groups="1">Carregar LXX, Peshitta e verbetes desta palavra</button></div>'
        : '';
    const lxxBody = !g ? loadBtn
      : g.lxx.length
        ? g.lxx.map((row) => `
          <article style="display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--border);">
            <div class="ev-card-head"><span class="ev-cat">Septuaginta</span>
            ${renderPassagePill(row.book, row.chapter, row.verse)}</div>
            <div class="ev-original">${esc(row.text)}</div>
          </article>`).join('')
        : `<p class="ev-muted">${g.lxxError
          ? 'Módulo LXXMorfologia não encontrado no aparelho; esta parte fica vazia.'
          : 'Sem texto da Septuaginta para as primeiras ocorrências amostradas.'}</p>`;
    const peshittaBody = !g ? loadBtn
      : g.peshitta.length
        ? g.peshitta.map((row) => `
          <article style="display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--border);">
            <div class="ev-card-head"><span class="ev-cat">${esc(row.source)}</span>
            ${renderPassagePill(row.book, row.chapter, row.verse)}</div>
            <div class="ev-original">${esc(row.text)}</div>
          </article>`).join('')
        : `<p class="ev-muted">${g.orientalError
          ? 'Módulo VersoesOrientais não encontrado no aparelho; esta parte fica vazia.'
          : 'Sem texto das versões orientais para as primeiras ocorrências amostradas.'}</p>`;
    const lexicosBody = !g ? loadBtn
      : `${g.ubs.length
        ? g.ubs.map((row) => `<article style="display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--border);"><div class="ev-title">${esc(state.strong)} — Dicionário semântico UBS</div>
            ${formatUbsVerbeteHtml(row, esc, { compact: true })}</article>`).join('')
        : `<p class="ev-muted">${g.ubsError
          ? 'Módulo UBSOpenLicense não encontrado no aparelho.'
          : 'Sem verbete no Dicionário semântico UBS para este Strong.'}</p>`}
        <div><button type="button" class="ev-btn ghost small" data-wb-dict="1">Abrir no Dicionário (${esc(state.strong)})</button></div>`;
    const catenaBody = state.catenaLoading
      ? '<p class="ev-muted">Carregando citações da Catena…</p>'
      : state.catenaError
        ? `<p class="ev-muted">${esc(state.catenaError)}</p>`
        : !state.catena
          ? '<div><button type="button" class="ev-btn ghost small" data-wb-catena="1">Carregar citações da Catena do versículo atual</button></div>'
          : state.catena.length
            ? state.catena.map((c) => `
              <article style="display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--border);"><div class="ev-title">${esc(c.title)}</div>
              <div class="ev-muted">${esc(c.text)}</div></article>`).join('')
            : '<p class="ev-muted">Nenhuma citação da Catena para o versículo atual.</p>';
    const bibliotecaBody = `
      <p class="ev-muted">A Concordância da Biblioteca procura onde o versículo aparece nos seus livros.</p>
      <div><button type="button" class="ev-btn ghost small" data-wb-library="1">Abrir Concordância da Biblioteca</button></div>`;
    const defs = [
      ['Septuaginta (LXX)', 'amostra das ocorrências', lxxBody],
      ['Peshitta e versões orientais', 'amostra das ocorrências', peshittaBody],
      ['Verbetes e léxicos', esc(state.strong), lexicosBody],
      ['Catena patrística', 'versículo atual', catenaBody],
      ['Ocorrências na Biblioteca', 'seus livros', bibliotecaBody]
    ];
    return `<div data-accordion-group="biografia-grupos" style="display:flex;flex-direction:column;gap:9px;">
      ${defs.map(([title, summary, body]) => renderCollapsibleGroup({
        title, summary, bodyHtml: body
      })).join('')}
    </div>`;
  }

  function bodyHtml() {
    if (state.busy && !state.result) {
      return renderStatusBox({
        kind: 'loading', title: 'Percorrendo a Bíblia…',
        message: 'Reunindo ocorrências, distribuição e colocações na base do Texto Original.'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível montar a biografia',
        message: state.error, copyableDetail: state.errorDetail
      }) + '<div><button type="button" class="ev-btn ghost" data-wb-run="1">Tentar de novo</button></div>';
    }
    const result = state.result;
    if (!result) return '';
    if (!result.available) {
      return renderStatusBox({
        kind: 'error', title: 'Base do Texto Original não encontrada',
        message: 'A base do Texto Original ainda não está neste aparelho. Ela baixa sozinha da pasta Go Bible do Drive quando houver internet; para forçar: Configurações → Fontes → Módulos do Drive → Procurar atualização de módulos.',
        copyableDetail: 'Arquivo esperado: macula_bible.db'
      });
    }
    if (!result.occurrences.length) {
      return renderStatusBox({
        kind: 'empty', title: 'Nenhuma ocorrência encontrada',
        message: `A base não registra ocorrência para ${state.strong || state.lemma}. Confira o Strong (H para hebraico, G para grego) ou toque numa palavra no Texto Original.`
      });
    }
    const maxCount = Math.max(...result.distribution.map((d) => d.count), 1);
    const occurrences = filteredOccurrences();
    const visible = occurrences.slice(0, state.visible);
    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">${esc(result.lemma || state.lemma)}${result.translit ? ` · ${esc(result.translit)}` : ''} · ${esc(state.strong)}</span>
          <span>${result.occurrences.length} ${result.occurrences.length === 1 ? 'ocorrência' : 'ocorrências'}${result.truncated ? ' (lista cortada em 500)' : ''}</span>
        </div>
        ${result.gloss ? `<p class="ev-muted" style="margin:0;">Glosa da base: ${esc(result.gloss)}</p>` : ''}
        <p class="ev-note">Trava anti-falácia etimológica: nenhum sentido é afirmado sem as ocorrências que o sustentam — cada linha abaixo é clicável.</p>
        <div class="ev-cat">Distribuição canônica — toque num livro para filtrar</div>
        <div style="display:flex;flex-direction:column;gap:4px;">
          <button type="button" class="ev-chip${state.bookFilter === 0 ? ' is-active' : ''}"
            data-wb-book="0" style="align-self:flex-start;">Todos os livros (${result.occurrences.length})</button>
          ${result.distribution.map((d) => `
            <button type="button" data-wb-book="${d.book}" aria-pressed="${state.bookFilter === d.book}"
              style="display:grid;grid-template-columns:130px 1fr 44px;gap:8px;align-items:center;background:none;border:0;font:inherit;color:inherit;cursor:pointer;text-align:left;padding:9px 0;">
              <span${state.bookFilter === d.book ? ' style="color:var(--accent);font-weight:800;"' : ''}>${esc(d.name)}</span>
              <span class="ev-bar-track"><span class="ev-bar-fill" style="display:block;width:${Math.round(d.count / maxCount * 100)}%;${state.bookFilter === d.book ? 'outline:2px solid var(--accent);' : ''}"></span></span>
              <span>${d.count}</span>
            </button>`).join('')}
        </div>
        ${result.collocations.length ? `
          <div class="ev-cat" style="margin-top:8px;">Colocações frequentes </div>
          <p class="ev-muted" style="margin:0;">Vizinhos no mesmo versículo em ${result.collocationSampleVerses} ${result.collocationSampleVerses === 1 ? 'versículo amostrado' : 'versículos amostrados'}:</p>
          <div class="ev-row">
            ${result.collocations.map((c) => `<span class="ev-chip">${esc(c.lemma)}${c.gloss ? ` · ${esc(c.gloss)}` : ''} ×${c.count}</span>`).join('')}
          </div>` : ''}
        <div class="ev-cat" style="margin-top:8px;">Como traduções em português renderizam </div>
        ${result.renderizacoes.length
          ? `${result.renderizacoes.length > 16
              ? `<p class="ev-muted" style="margin:0;">Mostrando as 16 mais frequentes de ${result.renderizacoes.length} formas.</p>` : ''}
            <div class="ev-row">${result.renderizacoes.slice(0, 16).map((r) => `
              <span class="ev-chip">${esc(r.surface)} · ${r.count}</span>`).join('')}</div>
            <p class="ev-muted" style="margin:0;">Contagens somadas entre edições em português agrupadas (não é contagem de ocorrências bíblicas e não é rotulado ARC).</p>`
          : `<p class="ev-muted">${result.renderizacoesError
            ? 'Módulo RenderizacoesPT não encontrado no aparelho; esta parte fica vazia.'
            : 'Sem renderizações registradas para este Strong.'}</p>`}
      </section>
      ${groupsHtml()}
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Ocorrências${state.bookFilter ? ' no livro filtrado' : ''} (${occurrences.length})</span>
          <span class="ev-muted">${state.comparisonLabel ? `texto em ${esc(state.comparisonLabel)}` : 'escolha uma versão'}</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:9px;">
          ${visible.map((occ) => {
            const text = verseTextFor(occ);
            return `<article style="display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--border);">
              <div class="ev-card-head">
                ${renderPassagePill(occ.book, occ.chapter, occ.verse)}
                <span class="ev-original" style="font-size:17px;">${esc(occ.surface || occ.lemma)}</span>
              </div>
              <div class="ev-muted">${esc(occ.lemma)}${occ.translit ? ` · ${esc(occ.translit)}` : ''}${occ.morphPt ? ` · ${esc(occ.morphPt)}` : ''}${occ.glossDisplay ? ` · ${esc(occ.glossDisplay)}` : ''}</div>
              <div class="ev-verse">${text === null ? 'Carregando o texto na versão escolhida…'
                : text ? esc(text)
                  : 'Sem texto deste versículo na versão escolhida.'}</div>
            </article>`;
          }).join('')}
        </div>
        ${state.visible < occurrences.length
          ? buildAutoLoadSentinelHtml({ id: 'wb-sentinel', text: 'Carregando mais ocorrências…' })
          : renderEndOfList()}
      </section>
      ${renderSourceLicenseFooter([
        { label: 'Texto Original (WLC/SBLGNT, análise Clear-Bible)', license: 'base local do aparelho' },
        { label: 'RenderizacoesPT', license: 'traduções em português agrupadas (CC0), módulo instalado' },
        { label: 'LXXMorfologia, VersoesOrientais, UBSOpenLicense, Comentário Catena Patrística (MySword)', license: 'módulos instalados, quando presentes' }
      ])}`;
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = firstRender && restorePreserved && preserved.scrollTop > 0
      ? preserved.scrollTop : captureEvScroll(containerEl);
    firstRender = false;
    containerEl.innerHTML = `<div class="ev-wrap" style="padding:12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${controlsHtml()}
        <p class="ev-intro">Ocorrências, formas e sentidos da palavra ao longo da Bíblia.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Como usar: informe o código Strong ou o lema, filtre as ocorrências por livro e abra os grupos e a Catena quando quiser aprofundar. Fontes: Texto Original e módulos instalados indicados no rodapé.</p></details>
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(containerEl, prevScrollTop);
    bind();
  }

  function bind() {
    containerEl.querySelectorAll('[data-wb]').forEach((field) => {
      field.addEventListener('input', () => {
        state[field.getAttribute('data-wb')] = field.value;
      });
    });
    containerEl.querySelectorAll('[data-wb-run]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.strong = normalizeStrong(state.strong);
        run();
      });
    });
    containerEl.querySelectorAll('[data-wb-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipe = btn.getAttribute('data-wb-recipe');
        if (recipe === 'agape') Object.assign(state, { strong: 'G26', lemma: '', book: 46, chapter: 13, verse: 1 });
        else if (recipe === 'logos') Object.assign(state, { strong: 'G3056', lemma: '', book: 43, chapter: 1, verse: 1 });
        else Object.assign(state, { strong: 'H2617', lemma: '', book: 19, chapter: 136, verse: 1 });
        run();
      });
    });
    containerEl.querySelectorAll('[data-wb-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.bookFilter = Number(btn.getAttribute('data-wb-book')) || 0;
        state.visible = PAGE_SIZE;
        preserve();
        render();
      });
    });
    containerEl.querySelector('[data-wb-groups]')?.addEventListener('click', loadGroups);
    containerEl.querySelector('[data-wb-catena]')?.addEventListener('click', loadCatena);
    containerEl.querySelector('[data-wb-dict]')?.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('app:open-dictionary', {
        detail: { term: state.strong }
      }));
    });
    containerEl.querySelector('[data-wb-library]')?.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
        detail: {
          initialTab: 'concordancia-biblioteca',
          book: state.book, chapter: state.chapter, verse: state.verse
        }
      }));
    });
    const sentinel = containerEl.querySelector('#wb-sentinel');
    if (sentinel) {
      bindAutoLoadSentinel(containerEl, '#wb-sentinel', () => {
        state.visible += PAGE_SIZE;
        preserve();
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
  if (!restorePreserved) run();
  return {
    destroy() { preserve(); destroyed = true; runSeq += 1; },
    refresh() { render(); },
    getTopbarInfo() { return {}; },
    setWord(nextStrong, nextLemma = '') {
      if (destroyed) return;
      state.strong = normalizeStrong(nextStrong) || state.strong;
      state.lemma = String(nextLemma || '');
      run();
    },
    navigateTo(nextBook, nextChapter, nextVerse = 1) {
      if (destroyed) return;
      state.book = Number(nextBook) || state.book;
      state.chapter = Number(nextChapter) || 1;
      state.verse = Number(nextVerse) || 1;
      render();
    }
  };
}

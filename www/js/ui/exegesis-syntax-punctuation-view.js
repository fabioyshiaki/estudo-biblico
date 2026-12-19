/**
 * Exegese → Sintaxe e Pontuação (Item 12 do plano das 24 ferramentas,
 * 19/12/2026).
 *
 * A árvore muda conforme a pontuação/segmentação ou a variante:
 * pílulas escolhem entre as leituras disponíveis (caso clássico
 * curado, variante BibCrit/CNTR ou só a leitura atual), cada uma com
 * origem declarada (Fato), árvore redesenhada (Modelo) e tradução
 * resultante. Comparar lado a lado em tela larga; em retrato,
 * alternância limpa em pílulas. Sem disputa no versículo, aviso
 * honesto — nenhuma disputa é inventada. Versão de comparação
 * escolhível (nunca ARC fixa); sem popup.
 */
import { CANON_BOOKS, formatReference } from '../core/canon.js';
import {
  getSyntaxPunctuation, PUNCTUATION_CASES
} from '../formats/syntax-punctuation-service.js';
import {
  translateSyntaxRolePt, translateSyntaxNodeTypePt,
  getSyntaxDepthColor, SYNTAX_DEPTH_COLORS
} from '../formats/macula-pt-labels.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  readVersePlainText
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderEvidenceBadge, renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const SCOPE_KEY = 'sintaxe-pontuacao';

// Cores das camadas iguais às de Frase e Discurso (mesma paleta
// SYNTAX_DEPTH_COLORS da aplicação original, sem paleta nova).
function depthTagHtml(depth) {
  const pal = getSyntaxDepthColor(depth);
  return `<span style="display:inline-flex;align-items:center;justify-content:center;padding:0 5px;border-radius:4px;background:${pal.color};color:#ffffff;font-size:9.8px;font-weight:800;line-height:1.5;">N${depth + 1}</span>`;
}

function depthLegendHtml() {
  return `<div class="ev-row" style="margin:4px 0 8px;" aria-label="Legenda das camadas">
    ${SYNTAX_DEPTH_COLORS.map((col, idx) => `
      <span style="display:inline-flex;align-items:center;gap:4px;padding:1px 7px;border-radius:999px;border:1px solid ${col.color};background:${col.bg};color:${col.color};font-size:10.8px;font-weight:800;">
        N${idx + 1} · ${esc(col.label)}</span>`).join('')}
  </div>`;
}

function simplifiedTreeHtml(node, depth = 0) {
  if (!node) return '';
  const pal = getSyntaxDepthColor(depth);
  const kids = Array.isArray(node.children) ? node.children : [];
  return `<div style="margin:5px 0 5px ${depth ? 6 : 0}px;padding:6px 8px 6px 10px;border-left:3.5px solid ${pal.color};background:${pal.bg};border-radius:0 8px 8px 0;">
    <div style="display:flex;align-items:center;gap:6px;font-size:13px;line-height:1.45;color:${pal.color};font-weight:700;">
      ${depthTagHtml(depth)}<span>${esc(node.label)}</span></div>
    ${kids.map((kid) => simplifiedTreeHtml(kid, depth + 1)).join('')}
  </div>`;
}

function normalizeWord(word) {
  return String(word || '')
    .normalize('NFD')
    .replace(/[̀-֑ͯ-ֽֿ-ׇ]/g, '')
    .replace(/[.,;·:!?()[\]{}«»"']/g, '')
    .toLowerCase()
    .trim();
}

// Árvore real da base (nós LowFat: k='w' folha, ch filhos, c/r/t
// classe/papel/tipo), com destaque das palavras da leitura variante.
function realTreeHtml(node, highlight, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 14) return '';
  if (node.k === 'w') {
    const pal = getSyntaxDepthColor(depth);
    const surf = String(node.s || '').trim() || '(implícito)';
    const hit = highlight.has(normalizeWord(surf));
    const role = node.r ? translateSyntaxRolePt(node.r) : '';
    return `<span style="display:inline-flex;align-items:baseline;gap:5px;margin:2px 6px 2px 0;padding:3px 8px;border:1px solid var(--border);border-left:2.5px solid ${pal.color};border-radius:6px;background:var(--bg-surface,#ffffff);font-size:13px;${hit ? 'background:var(--accent-soft);border-color:var(--accent);font-weight:800;' : ''}"><strong>${esc(surf)}</strong>${role ? ` <span style="font-size:10.5px;font-weight:800;color:${pal.color};">${esc(role)}</span>` : ''}</span>`;
  }
  const children = Array.isArray(node.ch) ? node.ch : [];
  if (!children.length) return '';
  if (node.k === 'v') {
    return `<div>${children.map((ch) => realTreeHtml(ch, highlight, depth)).join('')}</div>`;
  }
  const label = [node.c ? translateSyntaxRolePt(node.c) : '',
    node.r ? translateSyntaxRolePt(node.r) : '',
    node.t ? translateSyntaxNodeTypePt(node.t) : '']
    .filter((x, i, arr) => x && arr.indexOf(x) === i).join(' • ')
    || (depth === 0 ? 'Período / oração' : 'Sintagma');
  const pal = getSyntaxDepthColor(depth);
  const isClause = String(node.c || '').toLowerCase() === 'cl'
    || String(node.c || '').toLowerCase() === 'clause'
    || String(node.ru || '').toLowerCase().includes('cl');
  return `<div style="margin:5px 0 5px ${depth ? 6 : 0}px;padding:6px 8px 6px 10px;border-left:3.5px solid ${pal.color};background:${pal.bg};border-radius:0 8px 8px 0;${isClause ? 'box-shadow:inset 0 0 0 1px rgba(0,0,0,0.05);' : ''}">
    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11.3px;font-weight:800;text-transform:uppercase;color:${pal.color};margin-bottom:4px;">
      ${depthTagHtml(depth)}<span>${esc(label)}</span></div>
    <div>${children.map((ch) => realTreeHtml(ch, highlight, depth + 1)).join('')}</div>
  </div>`;
}

const preserved = preservedViewState('syntax-punctuation');

export function mountExegesisSyntaxPunctuationView({
  containerEl,
  book = 45, chapter = 9, verse = 5,
  onNavigateVerse = null
} = {}) {
  if (!containerEl) return { destroy() {}, refresh() {}, navigateTo() {} };
  ensureEvidenceUiStyles();
  const incomingKey = `${Number(book) || 45}:${Number(chapter) || 1}:${Number(verse) || 1}`;
  const restorePreserved = Boolean(preserved.result && preserved.targetKey === incomingKey);
  const state = {
    book: Number(book) || 45,
    chapter: Number(chapter) || 1,
    verse: Number(verse) || 1,
    busy: false, error: '', errorDetail: '',
    result: restorePreserved ? preserved.result : null,
    selectedId: restorePreserved ? (preserved.selectedId || '') : '',
    compareId: restorePreserved ? (preserved.compareId || '') : '',
    compareMode: restorePreserved && Boolean(preserved.compareMode),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY),
    verseText: null
  };
  let destroyed = false;
  let runSeq = 0;
  let firstRender = true;

  function preserve() {
    Object.assign(preserved, {
      targetKey: `${state.book}:${state.chapter}:${state.verse}`,
      result: state.result, selectedId: state.selectedId,
      compareId: state.compareId, compareMode: state.compareMode,
      scrollTop: captureEvScroll(containerEl)
    });
  }

  async function loadVerseText() {
    state.verseText = null;
    if (!state.comparisonPath) { state.verseText = ''; return; }
    const text = await readVersePlainText(
      state.comparisonPath, state.book, state.chapter, state.verse
    ).catch(() => '');
    if (destroyed) return;
    state.verseText = text || '';
    render();
  }

  async function run() {
    const seq = ++runSeq;
    state.busy = true;
    state.error = '';
    state.errorDetail = '';
    render();
    try {
      const result = await getSyntaxPunctuation({
        book: state.book, chapter: state.chapter, verse: state.verse
      });
      if (destroyed || seq !== runSeq) return;
      state.result = result;
      const first = result.options.find((o) => o.kind === 'classico')
        || result.options[0];
      state.selectedId = first ? first.id : '';
      const second = result.options.find((o) => o.id !== state.selectedId);
      state.compareId = second ? second.id : '';
      state.compareMode = false;
      preserved.targetKey = `${state.book}:${state.chapter}:${state.verse}`;
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.result = null;
      state.error = 'Não foi possível carregar a sintaxe deste versículo agora. Tente de novo.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false;
        render();
        loadVerseText();
      }
    }
  }

  function controlsHtml() {
    const numField = (name, label, value) => `
      <label class="ev-field"><span>${esc(label)}</span>
        <input class="ev-input" type="number" min="1" data-sp="${name}" value="${value}"></label>`;
    return `
      <div class="ev-row" style="margin-bottom:8px;">
        ${PUNCTUATION_CASES.map((item) => `
          <button type="button" class="ev-chip" data-sp-case="${item.book}:${item.chapter}:${item.verse}">${esc(formatReference(item.book, item.chapter, item.verse))}</button>`).join('')}
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));">
        <label class="ev-field"><span>Livro</span>
          <select class="ev-select" data-sp="book" aria-label="Livro">
            ${CANON_BOOKS.filter((b) => b.id <= 66).map((b) => `<option value="${b.id}"${b.id === state.book ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select></label>
        ${numField('chapter', 'Capítulo', state.chapter)}
        ${numField('verse', 'Versículo', state.verse)}
        ${renderComparisonBibleSelectHtml(SCOPE_KEY)}
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" data-sp-run="1" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Carregando…' : 'Ver sintaxe e pontuação'}</button>
      </div>`;
  }

  function optionCardHtml(option, result) {
    const highlight = new Set(String(option.highlightText || '')
      .split(/\s+/).map(normalizeWord).filter(Boolean));
    const treeHtml = option.tree
      ? simplifiedTreeHtml(option.tree)
      : (result.treeRoot
        ? realTreeHtml(result.treeRoot, highlight)
        : '<p class="ev-muted">A base do Texto Original não traz árvore sintática para este versículo no aparelho.</p>');
    return `<article class="ev-card" style="border-left-color:var(--accent);">
      <div class="ev-card-head">
        <span class="ev-title">${esc(option.label)}</span>
        <span>${renderEvidenceBadge('Modelo')}</span>
      </div>
      <p class="ev-muted" style="margin:0;">${renderEvidenceBadge('Fato')} Origem: ${esc(option.origin)}</p>
      ${depthLegendHtml()}
      <div>${treeHtml}</div>
      ${option.segmentPt ? `<div class="ev-verse"><strong>Tradução resultante:</strong> ${esc(option.segmentPt)}</div>` : ''}
      ${option.kind === 'padrao' ? `
        <div class="ev-verse"><strong>Na versão escolhida${state.comparisonLabel ? ` (${esc(state.comparisonLabel)})` : ''}:</strong>
        ${state.verseText === null ? 'carregando…'
          : state.verseText ? esc(state.verseText)
            : 'esta versão não traz o versículo ou não pôde ser lida — escolha outra versão acima.'}</div>` : ''}
    </article>`;
  }

  function bodyHtml() {
    if (state.busy && !state.result) {
      return renderStatusBox({
        kind: 'loading', title: 'Carregando sintaxe…',
        message: 'Lendo a árvore do Texto Original e as variantes do versículo.'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível carregar',
        message: state.error, copyableDetail: state.errorDetail
      }) + '<div><button type="button" class="ev-btn ghost" data-sp-run="1">Tentar de novo</button></div>';
    }
    const result = state.result;
    if (!result) return '';
    if (!result.available && !result.classic) {
      return renderStatusBox({
        kind: 'empty', title: 'Base do Texto Original não encontrada',
        message: 'Sem a base do Texto Original no aparelho não há árvore para mostrar. Confira a pasta de bancos/módulos e tente de novo; os casos clássicos acima continuam abrindo.'
      });
    }
    const selected = result.options.find((o) => o.id === state.selectedId)
      || result.options[0];
    const compared = result.options.find((o) => o.id === state.compareId);
    const wide = typeof window !== 'undefined' && window.innerWidth >= 840;
    const showCompare = state.compareMode && compared && selected
      && compared.id !== selected.id;

    const variantsBody = `
      ${result.collations.length ? result.collations.map((col) => `
        <article class="ev-card">
          <div class="ev-card-head"><span class="ev-title">${esc(col.title)}</span>${renderEvidenceBadge('Fato')}</div>
          ${col.summaryDisplay ? `<p class="ev-muted" style="margin:0;">${esc(col.summaryDisplay)}</p>` : ''}
          ${(col.witnesses || []).map((w) => `
            <div class="ev-kv"><span>${esc(w.labelPt || w.code)}</span><span>${esc(w.readingText || '—')}</span></div>`).join('')}
        </article>`).join('')
        : `<p class="ev-muted">${result.bibcritMissing
          ? esc(result.bibcritMissing)
          : 'Nenhuma colação do BibCrit para este versículo.'}</p>`}
      ${result.cntrReadings.length ? `
        <p class="ev-muted" style="margin:8px 0 0;"><strong>Manuscritos (CNTR):</strong>
        ${result.cntrReadings.length} leitura(s) distinta(s) neste versículo.</p>
        ${result.cntrReadings.slice(0, 6).map((r) => `
          <div class="ev-kv"><span>${esc(r.witnesses.join(', ') || 'Testemunhas')}</span><span>${esc(r.text)}</span></div>`).join('')}`
        : `<p class="ev-muted">${result.cntrError
          ? 'Módulo CNTRManuscritos não encontrado no aparelho; sem ele, esta parte fica vazia.'
          : 'Nenhuma leitura CNTR para este versículo (o CNTR cobre manuscritos gregos antigos).'}</p>`}
      ${result.editionDiff ? `<p class="ev-muted">Diferença de edição neste versículo (${esc(result.editionDiff.diffKindPt || 'texto')}): SBLGNT «${esc(result.editionDiff.sblgntText)}» × Nestle 1904 «${esc(result.editionDiff.n1904Text)}».</p>` : ''}`;

    return `
      <section class="ev-card">
        <div class="ev-card-head">
          ${renderPassagePill(result.book, result.chapter, result.verse)}
          <span>${renderEvidenceBadge('Fato')}</span>
        </div>
        ${result.classic ? `<div class="ev-title">${esc(result.classic.title)}</div>
          <p class="ev-muted" style="margin:0;">${esc(result.classic.note)}</p>` : ''}
        ${result.originalText ? `<div class="ev-original"${result.isRtl ? ' dir="rtl" style="text-align:right;"' : ''}>${esc(result.originalText)}</div>` : ''}
        ${!result.hasDispute ? `<p class="ev-note">Este versículo não tem pontuação disputada no catálogo de casos clássicos nem variante sintática nas fontes instaladas — por isso só a árvore padrão aparece. Nenhuma disputa foi inventada.</p>` : ''}
        <p class="ev-note">Pontuação em texto antigo é, na regra, decisão editorial moderna: os manuscritos antigos não pontuam como as edições de hoje. Cada opção abaixo declara a origem da sua pontuação.</p>
      </section>
      <div class="ev-row" role="group" aria-label="Pontuações e variantes disponíveis">
        ${result.options.map((option) => `
          <button type="button" class="ev-chip${option.id === state.selectedId ? ' is-active' : ''}"
            data-sp-option="${esc(option.id)}">${esc(option.label)}</button>`).join('')}
        ${result.options.length > 1 ? `
          <button type="button" class="ev-chip${state.compareMode ? ' is-active' : ''}" data-sp-compare="1">
            ${wide ? 'Comparar lado a lado' : 'Comparar duas leituras'}</button>` : ''}
      </div>
      ${showCompare ? `
        <div class="ev-row" role="group" aria-label="Segunda leitura da comparação">
          <span class="ev-muted">Comparar com:</span>
          ${result.options.filter((o) => o.id !== state.selectedId).map((option) => `
            <button type="button" class="ev-chip${option.id === state.compareId ? ' is-active' : ''}"
              data-sp-compare-option="${esc(option.id)}">${esc(option.label)}</button>`).join('')}
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:9px;align-items:start;">
          ${optionCardHtml(selected, result)}
          ${optionCardHtml(compared, result)}
        </div>`
        : (selected ? optionCardHtml(selected, result) : '')}
      <div data-accordion-group="sintaxe-pontuacao" style="display:flex;flex-direction:column;gap:9px;">
        ${renderCollapsibleGroup({
          title: 'Variantes e testemunhas deste versículo',
          summary: `${result.collations.length} colação(ões) · ${result.cntrReadings.length} leitura(s) CNTR`,
          bodyHtml: variantsBody
        })}
        ${renderCollapsibleGroup({
          title: 'Como ler esta tela',
          summary: 'origem, árvore e tradução',
          bodyHtml: `<p class="ev-muted" style="margin:0;">${renderEvidenceBadge('Fato')} é a origem declarada da pontuação ou a leitura registrada numa testemunha. ${renderEvidenceBadge('Modelo')} é a árvore redesenhada a partir dessa segmentação — um desenho de análise, não um dado do manuscrito. ${renderEvidenceBadge('Inferência')} é a consequência interpretativa de cada leitura, que continua sendo juízo do leitor. A tradução resultante do caso clássico mostra o sentido da segmentação; o texto da sua Bíblia é o da versão de comparação escolhida, no cartão da leitura atual.</p>`
        })}
      </div>
      ${renderEndOfList()}
      ${renderSourceLicenseFooter([
        { label: 'Texto Original (WLC/SBLGNT, análise Clear-Bible)', license: 'base local do aparelho' },
        { label: 'BibCrit_PT_ARC e CNTRManuscritos', license: 'módulos instalados, quando presentes' },
        { label: 'Casos clássicos de pontuação', license: 'catálogo curado com origem declarada por opção' }
      ])}`;
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = firstRender && restorePreserved && preserved.scrollTop > 0
      ? preserved.scrollTop : captureEvScroll(containerEl);
    firstRender = false;
    containerEl.innerHTML = `<div class="ev-wrap" style="padding:12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${controlsHtml()}
        <p class="ev-intro">Pontuações e variantes que mudam a leitura e a árvore do versículo.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Como usar: escolha uma opção de pontuação e, se quiser, compare com outra lado a lado.
          ${renderEvidenceBadge('Fato')} origem da pontuação · ${renderEvidenceBadge('Modelo')} árvore redesenhada ·
          ${renderEvidenceBadge('Inferência')} consequência da leitura.</p></details>
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(containerEl, prevScrollTop);
    bind();
  }

  function bind() {
    containerEl.querySelectorAll('[data-sp]').forEach((field) => {
      const update = () => {
        const name = field.getAttribute('data-sp');
        const value = Math.max(1, Number(field.value) || 1);
        state[name] = value;
      };
      field.addEventListener('input', update);
      field.addEventListener('change', update);
    });
    containerEl.querySelectorAll('[data-sp-run]').forEach((btn) => {
      btn.addEventListener('click', run);
    });
    containerEl.querySelectorAll('[data-sp-case]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [b, c, v] = String(btn.getAttribute('data-sp-case') || '')
          .split(':').map(Number);
        if (b > 0) {
          state.book = b; state.chapter = c || 1; state.verse = v || 1;
          run();
        }
      });
    });
    containerEl.querySelectorAll('[data-sp-option]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedId = btn.getAttribute('data-sp-option') || '';
        if (state.compareId === state.selectedId && state.result) {
          const other = state.result.options.find((o) => o.id !== state.selectedId);
          state.compareId = other ? other.id : '';
        }
        preserve();
        render();
      });
    });
    containerEl.querySelector('[data-sp-compare]')?.addEventListener('click', () => {
      state.compareMode = !state.compareMode;
      preserve();
      render();
    });
    containerEl.querySelectorAll('[data-sp-compare-option]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.compareId = btn.getAttribute('data-sp-compare-option') || '';
        preserve();
        render();
      });
    });
    bindComparisonBibleSelect(containerEl, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
      loadVerseText();
      render();
    });
    bindPassagePills(containerEl, (ref) => {
      if (typeof onNavigateVerse === 'function') onNavigateVerse(ref);
    });
  }

  render();
  if (restorePreserved) loadVerseText();
  else run();

  return {
    destroy() { preserve(); destroyed = true; runSeq += 1; },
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

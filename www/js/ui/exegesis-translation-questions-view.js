/**
 * Exegese → Perguntas de Tradução (Item 23 do plano das 24
 * ferramentas, 19/12/2026).
 *
 * Uma pergunta real por vez (unfoldingWord/HOTTP, fonte rotulada),
 * evidência primeiro: formas do Texto Original e como as Bíblias
 * instaladas escolhidas resolveram o versículo, antes da caixa de
 * decisão. Decisão + justificativa salvas em Notas/Estudo com
 * âncora. Sem fonte de perguntas, estado vazio honesto — nenhuma
 * pergunta é inventada. Versão de comparação escolhível e outras
 * instaladas marcáveis, sem ARC imposta. Sem popup.
 */
import { CANON_BOOKS } from '../core/canon.js';
import {
  getTranslationQuestions, saveTranslationDecision
} from '../formats/translation-questions-service.js';
import {
  getComparisonBibleList, getSelectedComparisonBiblePath,
  getComparisonBibleLabel, renderComparisonBibleSelectHtml,
  bindComparisonBibleSelect, readVersePlainText
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const SCOPE_KEY = 'perguntas-traducao';
const KIND_LABELS = {
  pergunta: 'Pergunta',
  nota: 'Nota de tradução',
  observacao: 'Observação de tradução'
};

const preserved = preservedViewState('translation-questions');

export function mountExegesisTranslationQuestionsView({
  containerEl,
  book = 1, chapter = 1, verse = 1,
  onNavigateVerse = null,
  onOpenResource = null
} = {}) {
  if (!containerEl) return { destroy() {}, refresh() {}, navigateTo() {} };
  ensureEvidenceUiStyles();
  // EE-2: só restaura resultado/rascunho se o alvo é o mesmo
  // versículo; voltar à tela não pode apagar a decisão digitada.
  const incomingKey = `${Number(book) || 1}:${Number(chapter) || 1}:${Number(verse) || 1}`;
  const restorePreserved = Boolean(preserved.result && preserved.targetKey === incomingKey);
  const state = {
    book: Number(book) || 1,
    chapter: Number(chapter) || 1,
    verse: Number(verse) || 1,
    busy: false, error: '', errorDetail: '',
    result: restorePreserved ? preserved.result : null,
    index: restorePreserved ? (preserved.index || 0) : 0,
    decision: restorePreserved ? (preserved.decision || '') : '',
    justification: restorePreserved ? (preserved.justification || '') : '',
    saving: false, savedMessage: '', saveError: '',
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY),
    extraPaths: new Set(preserved.extraPaths || []),
    verseTexts: new Map(), verseLoading: new Set()
  };
  let destroyed = false;
  let runSeq = 0;
  let firstRender = true;

  function preserve() {
    Object.assign(preserved, {
      targetKey: `${state.book}:${state.chapter}:${state.verse}`,
      result: state.result, index: state.index,
      decision: state.decision, justification: state.justification,
      extraPaths: [...state.extraPaths],
      scrollTop: captureEvScroll(containerEl)
    });
  }

  async function run() {
    const seq = ++runSeq;
    state.busy = true;
    state.error = '';
    state.errorDetail = '';
    state.savedMessage = '';
    state.saveError = '';
    render();
    try {
      const result = await getTranslationQuestions({
        book: state.book, chapter: state.chapter, verse: state.verse
      });
      if (destroyed || seq !== runSeq) return;
      state.result = result;
      state.index = 0;
      state.decision = '';
      state.justification = '';
      preserved.targetKey = `${state.book}:${state.chapter}:${state.verse}`;
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.result = null;
      state.error = 'Não foi possível carregar as perguntas deste versículo agora. Tente de novo.';
      state.errorDetail = String((err && err.message) || err || '');
    } finally {
      if (!destroyed && seq === runSeq) {
        state.busy = false;
        render();
      }
    }
  }

  function verseTextFor(path) {
    if (!path) return null;
    const key = `${path}|${state.book}|${state.chapter}|${state.verse}`;
    if (state.verseTexts.has(key)) return state.verseTexts.get(key);
    if (!state.verseLoading.has(key)) {
      state.verseLoading.add(key);
      readVersePlainText(path, state.book, state.chapter, state.verse)
        .then((text) => { state.verseTexts.set(key, text || ''); })
        .catch(() => { state.verseTexts.set(key, ''); })
        .finally(() => {
          state.verseLoading.delete(key);
          if (!destroyed) render();
        });
    }
    return null;
  }

  function controlsHtml() {
    return `
      <div class="ev-row" style="margin-bottom:8px;">
        <button type="button" class="ev-chip" data-tq-recipe="gn1">Gênesis 1:1 — oração independente × temporal</button>
        <button type="button" class="ev-chip" data-tq-recipe="rm5">Romanos 5:1</button>
        <button type="button" class="ev-chip" data-tq-recipe="jo1">João 1:1</button>
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr));">
        <label class="ev-field"><span>Livro</span>
          <select class="ev-select" data-tq="book" aria-label="Livro">
            ${CANON_BOOKS.filter((b) => b.id <= 66).map((b) => `<option value="${b.id}"${b.id === state.book ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select></label>
        <label class="ev-field"><span>Capítulo</span>
          <input class="ev-input" type="number" min="1" data-tq="chapter" value="${state.chapter}"></label>
        <label class="ev-field"><span>Versículo</span>
          <input class="ev-input" type="number" min="1" data-tq="verse" value="${state.verse}"></label>
        <div style="grid-column:1/-1;">${renderComparisonBibleSelectHtml(SCOPE_KEY)}</div>
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" data-tq-run="1" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Carregando…' : 'Ver perguntas do versículo'}</button>
      </div>`;
  }

  function evidenceHtml(result) {
    const bibles = getComparisonBibleList();
    const extras = bibles.filter((b) => b.path !== state.comparisonPath);
    const chosenText = verseTextFor(state.comparisonPath);
    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Evidência primeiro</span>
          ${renderPassagePill(result.book, result.chapter, result.verse)}
        </div>
        <div class="ev-cat">Formas no Texto Original </div>
        ${result.tokens.length
          ? `${result.originalText ? `<div class="ev-original"${result.book <= 39 ? ' dir="rtl" style="text-align:right;"' : ''}>${esc(result.originalText)}</div>` : ''}
            <div class="ev-row">${result.tokens.map((t) => `
              <span class="ev-chip">${esc(t.surface)}${t.lemma ? ` · ${esc(t.lemma)}` : ''}${t.morphPt ? ` · ${esc(t.morphPt)}` : ''}${t.gloss ? ` · ${esc(t.gloss)}` : ''}</span>`).join('')}
            </div>`
          : '<p class="ev-muted">A base do Texto Original não traz as formas deste versículo no aparelho.</p>'}
        <div class="ev-cat" style="margin-top:8px;">Como as versões instaladas resolveram </div>
        <div class="ev-verse"><strong>${esc(state.comparisonLabel || 'Versão escolhida')}:</strong>
          ${!state.comparisonPath ? 'instale uma Bíblia no aparelho para comparar aqui.'
            : chosenText === null ? 'carregando…'
              : chosenText ? esc(chosenText)
                : 'esta versão não traz o versículo ou não pôde ser lida.'}</div>
        ${extras.length ? `
          ${extras.length > 12 ? `<p class="ev-muted" style="margin:0;">Mostrando 12 de ${extras.length} outras Bíblias instaladas.</p>` : ''}
          <div class="ev-row" role="group" aria-label="Outras Bíblias instaladas">
            ${extras.slice(0, 12).map((b) => `
              <button type="button" class="ev-chip${state.extraPaths.has(b.path) ? ' is-active' : ''}"
                data-tq-extra="${esc(b.path)}" aria-pressed="${state.extraPaths.has(b.path)}">
                ${esc(b.abbr || b.title || b.path)}</button>`).join('')}
          </div>
          ${[...state.extraPaths].map((path) => {
            const bible = bibles.find((b) => b.path === path);
            const text = verseTextFor(path);
            return `<div class="ev-verse"><strong>${esc((bible && (bible.abbr || bible.title)) || path)}:</strong>
              ${text === null ? 'carregando…' : text ? esc(text) : 'sem texto deste versículo.'}</div>`;
          }).join('')}` : ''}
        ${result.consulta.length ? `
          <div class="ev-cat" style="margin-top:8px;">Consulta unfoldingWord (ULT/UST/ULB)</div>
          ${result.consulta.map((row) => `
            <div class="ev-verse"><strong>${esc(row.texto || 'Consulta')}${row.faixa ? ` · ${esc(row.faixa)}` : ''}:</strong> ${esc(row.conteudo)}</div>`).join('')}
          <p class="ev-muted" style="margin:0;">Texto de consulta, nunca citação padrão.</p>`
          : `<p class="ev-muted">${result.consultaError
            ? 'Módulo ConsultaULTUST não encontrado no aparelho; sem texto de consulta aqui.'
            : 'Sem texto de consulta ULT/UST para este versículo.'}</p>`}
        <div class="ev-row" style="margin-top:8px;">
          <button type="button" class="ev-btn ghost small" data-tq-open="macula">Palavra no Texto Original</button>
          <button type="button" class="ev-btn ghost small" data-tq-open="variantes-impacto">Variantes deste capítulo</button>
          <button type="button" class="ev-btn ghost small" data-tq-open="sintaxe-pontuacao">Sintaxe e pontuação</button>
        </div>
      </section>`;
  }

  function bodyHtml() {
    if (state.busy && !state.result) {
      return renderStatusBox({
        kind: 'loading', title: 'Carregando perguntas…',
        message: 'Lendo notas unfoldingWord, HOTTP e a evidência do versículo.'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível carregar',
        message: state.error, copyableDetail: state.errorDetail
      }) + '<div><button type="button" class="ev-btn ghost" data-tq-run="1">Tentar de novo</button></div>';
    }
    const result = state.result;
    if (!result) return '';
    const questions = result.questions;
    if (!questions.length) {
      return `
        ${evidenceHtml(result)}
        ${renderStatusBox({
          kind: 'empty', title: `Sem pergunta de tradução para ${result.refPt}`,
          message: `Nenhuma fonte instalada traz pergunta ou questão de tradução para este versículo${result.uwNotesTotal ? ` (${result.uwNotesTotal} ${result.uwNotesTotal === 1 ? 'nota unfoldingWord existe' : 'notas unfoldingWord existem'}, mas nenhuma é pergunta/questão de tradução)` : ''}. Nenhuma pergunta é inventada aqui: troque de versículo ou confira os módulos UnfoldingWordNotas e UBSOpenLicense.`
        })}
        ${result.uwError ? `<p class="ev-note">Notas unfoldingWord indisponíveis: confira o módulo UnfoldingWordNotas em EstudoBiblico/Download.</p>` : ''}
        ${result.hottpError ? `<p class="ev-note">HOTTP indisponível: confira o módulo UBSOpenLicense em EstudoBiblico/Download.</p>` : ''}
        ${renderEndOfList()}`;
    }
    const question = questions[Math.min(state.index, questions.length - 1)];
    return `
      ${evidenceHtml(result)}
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">${esc(KIND_LABELS[question.kind] || 'Questão')} ${state.index + 1} de ${questions.length}</span>
        </div>
        <div class="ev-row">
          <button type="button" class="ev-btn ghost small" data-tq-prev="1" ${state.index === 0 ? 'disabled' : ''}>Anterior</button>
          <button type="button" class="ev-btn ghost small" data-tq-next="1" ${state.index >= questions.length - 1 ? 'disabled' : ''}>Próxima</button>
        </div>
        <div class="ev-cat">${esc(question.source)}${question.language ? ` · ${esc(question.language)}` : ''}</div>
        <div class="ev-title">${esc(question.title)}</div>
        <p class="ev-muted" style="margin:0;white-space:pre-wrap;">${esc(question.body)}</p>
        <p class="ev-note">Confira as formas no Texto Original e como as versões instaladas resolveram, acima, antes de decidir.</p>
        <label class="ev-field"><span>Minha decisão</span>
          <input class="ev-input" data-tq-decision="1" value="${esc(state.decision)}"
            placeholder="Ex.: oração independente, ligada ao v. 3"></label>
        <label class="ev-field"><span>Justificativa</span>
          <textarea class="ev-area" data-tq-justification="1" rows="4"
            placeholder="Por que esta decisão, com a evidência acima">${esc(state.justification)}</textarea></label>
        <div class="ev-row">
          <button type="button" class="ev-btn" data-tq-save="1" ${state.saving ? 'disabled' : ''}>
            ${state.saving ? 'Salvando…' : 'Salvar decisão em Notas/Estudo'}</button>
        </div>
        ${state.savedMessage ? `<p class="ev-note">${esc(state.savedMessage)}</p>` : ''}
        ${state.saveError ? renderStatusBox({
          kind: 'error', title: 'Não foi possível salvar',
          message: state.saveError
        }) : ''}
      </section>
      <div data-accordion-group="perguntas-grupos" style="display:flex;flex-direction:column;gap:9px;">
        ${renderCollapsibleGroup({
          title: 'Todas as questões deste versículo',
          summary: `${questions.length} ${questions.length === 1 ? 'item' : 'itens'}`,
          bodyHtml: questions.map((q, i) => `
            <button type="button" data-tq-goto="${i}" aria-pressed="${i === state.index}"
              style="display:flex;flex-direction:column;gap:4px;cursor:pointer;width:100%;font:inherit;text-align:left;background:transparent;border:0;border-top:1px solid var(--border);padding:10px 0;color:var(--text-main);${i === state.index ? 'box-shadow:inset 3px 0 0 var(--accent);padding-left:10px;' : ''}">
              <span class="ev-cat">${i + 1}. ${esc(KIND_LABELS[q.kind] || 'Questão')} · ${esc(q.source)}</span>
              <span class="ev-title">${esc(q.title)}</span>
            </button>`).join('')
        })}
      </div>
      ${renderEndOfList()}
      ${renderSourceLicenseFooter([
        { label: 'UnfoldingWordNotas', license: 'notas unfoldingWord, módulo instalado' },
        { label: 'UBSOpenLicense (HOTTP)', license: 'observações de tradução, módulo instalado' },
        { label: 'ConsultaULTUST', license: 'texto de consulta unfoldingWord (CC BY-SA 4.0)' }
      ])}`;
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = firstRender && restorePreserved && preserved.scrollTop > 0
      ? preserved.scrollTop : captureEvScroll(containerEl);
    firstRender = false;
    containerEl.innerHTML = `<div class="ev-wrap" style="padding:12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${controlsHtml()}
        <p class="ev-intro">Perguntas reais de tradução deste versículo, com a evidência antes da decisão.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Como usar: confira as formas no Texto Original e como as versões instaladas resolveram o versículo, depois registre decisão e justificativa. Fontes: notas unfoldingWord e observações HOTTP dos módulos instalados; nenhuma pergunta é inventada.</p></details>
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(containerEl, prevScrollTop);
    bind();
  }

  function bind() {
    containerEl.querySelectorAll('[data-tq]').forEach((field) => {
      field.addEventListener('change', () => {
        state[field.getAttribute('data-tq')] = Math.max(1, Number(field.value) || 1);
      });
      field.addEventListener('input', () => {
        const name = field.getAttribute('data-tq');
        if (name !== 'book') state[name] = Math.max(1, Number(field.value) || 1);
      });
    });
    containerEl.querySelectorAll('[data-tq-run]').forEach((btn) => {
      btn.addEventListener('click', run);
    });
    containerEl.querySelectorAll('[data-tq-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipe = btn.getAttribute('data-tq-recipe');
        if (recipe === 'rm5') Object.assign(state, { book: 45, chapter: 5, verse: 1 });
        else if (recipe === 'jo1') Object.assign(state, { book: 43, chapter: 1, verse: 1 });
        else Object.assign(state, { book: 1, chapter: 1, verse: 1 });
        run();
      });
    });
    containerEl.querySelector('[data-tq-prev]')?.addEventListener('click', () => {
      state.index = Math.max(0, state.index - 1);
      state.savedMessage = '';
      preserve();
      render();
    });
    containerEl.querySelector('[data-tq-next]')?.addEventListener('click', () => {
      const total = state.result ? state.result.questions.length : 0;
      state.index = Math.min(total - 1, state.index + 1);
      state.savedMessage = '';
      preserve();
      render();
    });
    containerEl.querySelectorAll('[data-tq-goto]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.index = Number(btn.getAttribute('data-tq-goto')) || 0;
        state.savedMessage = '';
        preserve();
        render();
      });
    });
    containerEl.querySelectorAll('[data-tq-extra]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const path = btn.getAttribute('data-tq-extra') || '';
        if (state.extraPaths.has(path)) state.extraPaths.delete(path);
        else state.extraPaths.add(path);
        preserve();
        render();
      });
    });
    containerEl.querySelectorAll('[data-tq-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const resource = btn.getAttribute('data-tq-open') || '';
        if (typeof onOpenResource === 'function') onOpenResource(resource);
        else {
          window.dispatchEvent(new CustomEvent('app:open-exegesis', {
            detail: {
              initialTab: resource,
              book: state.book, chapter: state.chapter, verse: state.verse
            }
          }));
        }
      });
    });
    containerEl.querySelector('[data-tq-decision]')?.addEventListener('input', (ev) => {
      state.decision = ev.target.value;
      preserve();
    });
    containerEl.querySelector('[data-tq-justification]')?.addEventListener('input', (ev) => {
      state.justification = ev.target.value;
      preserve();
    });
    containerEl.querySelector('[data-tq-save]')?.addEventListener('click', async () => {
      const result = state.result;
      if (!result || state.saving) return;
      const question = result.questions[state.index];
      if (!question) return;
      if (!state.decision.trim()) {
        state.saveError = 'Escreva a decisão antes de salvar.';
        render();
        return;
      }
      state.saving = true;
      state.saveError = '';
      state.savedMessage = '';
      render();
      try {
        await saveTranslationDecision({
          book: state.book, chapter: state.chapter, verse: state.verse,
          question,
          decision: state.decision.trim(),
          justification: state.justification.trim()
        });
        state.savedMessage = `Decisão salva em Notas/Estudo como “Decisão de tradução — ${result.refPt}”.`;
      } catch (err) {
        state.saveError = 'A decisão não foi salva. Tente de novo; o texto continua na caixa.';
      } finally {
        state.saving = false;
        if (!destroyed) render();
      }
    });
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
    navigateTo(nextBook, nextChapter, nextVerse = 1) {
      if (destroyed) return;
      state.book = Number(nextBook) || state.book;
      state.chapter = Number(nextChapter) || 1;
      state.verse = Number(nextVerse) || 1;
      run();
    }
  };
}

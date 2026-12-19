/**
 * Estúdio Visual → Consulta e Alinhamentos (ponto 14; lote EE-6).
 *
 * Dois cartões independentes: alinhamento SBLGNT → Almeida 1911
 * (JFA11, só NT, não é a ARC moderna) e consulta unfoldingWord
 * (ULT/UST/ULB, texto de consulta, nunca citação padrão). Um módulo
 * ausente nunca esconde o outro (Promise.allSettled + estado por
 * cartão). Controles de passagem na 2.ª caixa quando acoplado
 * (docked), com versão de comparação escolhível pelo usuário.
 */
import { CANON_BOOKS, formatReference } from '../core/canon.js';
import {
  getAlinhamentosDoVersiculo, getConsultaDoVersiculo
} from '../formats/consulta-ponto14-service.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  readVersePlainText
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc, renderStatusBox
} from './evidence-ui.js';

const SCOPE_KEY = 'consulta';
const LABEL = {
  'ULB-PT': 'ULB pt-BR v6.9 (literal, 2019)',
  'ULT-EN': 'ULT inglês (original — sem pt-BR)',
  'UST-EN': 'UST inglês (original — sem pt-BR)'
};

export function renderConsultaTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const {
    initialBook, initialChapter, initialVerse,
    docked, registerTopControls, syncTopControls, onNavigateVerse
  } = opts;
  const state = {
    book: Number(initialBook) || 43,
    chapter: Number(initialChapter) || 1,
    verse: Number(initialVerse) || 1,
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY),
    comparison: { status: 'idle', text: '' },
    alinh: { status: 'idle', rows: [], error: '' },
    consulta: { status: 'idle', rows: [], error: '' }
  };
  let destroyed = false;
  let runSeq = 0;

  function controlsHtml() {
    const options = CANON_BOOKS
      .map((b) => `<option value="${b.id}"${b.id === state.book ? ' selected' : ''}>${esc(b.name)}</option>`)
      .join('');
    return `
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));">
        <label class="ev-field"><span>Livro</span>
          <select class="ev-select" data-consulta-book aria-label="Livro">${options}</select></label>
        <label class="ev-field"><span>Capítulo</span>
          <input class="ev-input" data-consulta-chapter type="number" min="1"
            value="${state.chapter}" aria-label="Capítulo"></label>
        <label class="ev-field"><span>Versículo</span>
          <input class="ev-input" data-consulta-verse type="number" min="1"
            value="${state.verse}" aria-label="Versículo"></label>
        ${renderComparisonBibleSelectHtml(SCOPE_KEY)}
      </div>
      <div class="ev-row" style="margin-top:10px;">
        <button type="button" class="ev-btn" data-consulta-go="1">Consultar</button>
        <span class="ev-muted">Alinhamento só no Novo Testamento; a consulta cobre o versículo inteiro.</span>
      </div>`;
  }

  function bindControls(root) {
    if (!root) return;
    const readFields = () => {
      state.book = Number(root.querySelector('[data-consulta-book]')?.value) || state.book;
      state.chapter = Math.max(1, Number(root.querySelector('[data-consulta-chapter]')?.value) || 1);
      state.verse = Math.max(1, Number(root.querySelector('[data-consulta-verse]')?.value) || 1);
    };
    root.querySelector('[data-consulta-go]')?.addEventListener('click', () => {
      readFields();
      load();
    });
    root.querySelectorAll('[data-consulta-book],[data-consulta-chapter],[data-consulta-verse]')
      .forEach((field) => {
        field.addEventListener('change', () => { readFields(); load(); });
        field.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') { ev.preventDefault(); readFields(); load(); }
        });
      });
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
      loadComparisonOnly();
    });
  }

  function sourceCardHtml(title, note, source, rowsHtml) {
    let inner = '';
    if (source.status === 'loading' || source.status === 'idle') {
      inner = renderStatusBox({
        kind: 'loading', title: 'Consultando…',
        message: 'Lendo o módulo instalado no aparelho.'
      });
    } else if (source.status === 'error') {
      inner = renderStatusBox({
        kind: 'error', title: 'Fonte indisponível neste aparelho',
        message: source.error
          || 'Não foi possível ler este módulo agora. O outro cartão continua valendo.',
        copyableDetail: source.errorDetail || ''
      });
    } else {
      inner = rowsHtml;
    }
    return `<section class="vs-card"><div class="vs-card-head"><span class="vs-card-title">${esc(title)}</span></div>
      <p>${note}</p>${inner}</section>`;
  }

  function bodyHtml() {
    const alinhRows = state.alinh.rows.length
      ? `<div style="display:flex;flex-wrap:wrap;gap:8px;">${state.alinh.rows.map((r) => `<span title="${esc(r.lemma)} ${esc(r.strong)} ${esc(r.morph)}" style="border:1px solid var(--border);border-radius:999px;padding:4px 10px;">${esc(r.greek)} → <strong>${esc(r.portugues)}</strong></span>`).join('')}</div>`
      : '<p>Sem alinhamento neste versículo (a fonte cobre só o Novo Testamento).</p>';
    const consultaRows = state.consulta.rows.length
      ? state.consulta.rows.map((r) => `<p><strong>${esc(LABEL[r.texto] || r.texto)}${r.faixa && String(r.faixa) !== String(state.verse) ? ` (${esc(r.faixa)})` : ''}:</strong> ${esc(r.conteudo)}</p>`).join('')
      : '<p>Sem texto de consulta neste versículo.</p>';
    let comparisonCard = '';
    if (state.comparisonPath) {
      const ref = formatReference(state.book, state.chapter, state.verse);
      const inner = state.comparison.status === 'loading'
        ? renderStatusBox({ kind: 'loading', title: 'Lendo a versão escolhida…', message: ref })
        : state.comparison.text
          ? `<p>“${esc(state.comparison.text)}”</p>`
          : '<p>Sem texto deste versículo na versão escolhida.</p>';
      comparisonCard = `<section class="vs-card"><div class="vs-card-head"><span class="vs-card-title">${esc(ref)} — ${esc(state.comparisonLabel || 'versão de comparação')}</span></div>${inner}</section>`;
    }
    return `${comparisonCard}
      ${sourceCardHtml(
        'Alinhamento SBLGNT → Almeida 1911 (JFA11)',
        'Edição de 1911 em domínio público, só NT, transfer do espanhol — <strong>não é a ARC moderna</strong>. CC BY 4.0.',
        state.alinh, alinhRows)}
      ${sourceCardHtml(
        'Consulta unfoldingWord (ULT/UST/ULB)',
        'Texto de <strong>consulta</strong> para entender o sentido, nunca citação padrão. CC BY-SA 4.0. Não existe ULT/UST em pt-BR.',
        state.consulta, consultaRows)}`;
  }

  function render() {
    if (destroyed) return;
    container.innerHTML = `${docked ? '' : `<section class="vs-card"><div class="vs-card-head"><span class="vs-card-title">Consulta e Alinhamentos</span></div>${controlsHtml()}</section>`}
      ${bodyHtml()}`;
    if (!docked) bindControls(container);
    if (typeof syncTopControls === 'function') syncTopControls();
  }

  async function loadComparisonOnly() {
    const seq = runSeq;
    if (!state.comparisonPath) {
      state.comparison = { status: 'idle', text: '' };
      render();
      return;
    }
    state.comparison = { status: 'loading', text: '' };
    render();
    const text = await readVersePlainText(
      state.comparisonPath, state.book, state.chapter, state.verse
    ).catch(() => '');
    if (destroyed || seq !== runSeq) return;
    state.comparison = { status: 'ok', text: text || '' };
    render();
  }

  async function load() {
    const seq = ++runSeq;
    state.alinh = { status: 'loading', rows: [], error: '' };
    state.consulta = { status: 'loading', rows: [], error: '' };
    state.comparison = state.comparisonPath
      ? { status: 'loading', text: '' } : { status: 'idle', text: '' };
    render();
    const settle = (key) => (result) => {
      if (destroyed || seq !== runSeq) return;
      if (result.status === 'fulfilled') {
        state[key] = { status: 'ok', rows: Array.isArray(result.value) ? result.value : [], error: '' };
      } else {
        const err = result.reason;
        state[key] = {
          status: 'error', rows: [],
          error: String((err && err.message) || ''),
          errorDetail: String((err && err.message) || err || '')
        };
      }
      render();
    };
    const jobs = [
      getAlinhamentosDoVersiculo(state.book, state.chapter, state.verse)
        .then((rows) => { settle('alinh')({ status: 'fulfilled', value: rows }); return rows; })
        .catch((err) => { settle('alinh')({ status: 'rejected', reason: err }); throw err; }),
      getConsultaDoVersiculo(state.book, state.chapter, state.verse)
        .then((rows) => { settle('consulta')({ status: 'fulfilled', value: rows }); return rows; })
        .catch((err) => { settle('consulta')({ status: 'rejected', reason: err }); throw err; }),
      state.comparisonPath
        ? readVersePlainText(state.comparisonPath, state.book, state.chapter, state.verse)
          .then((text) => {
            if (!destroyed && seq === runSeq) {
              state.comparison = { status: 'ok', text: text || '' };
              render();
            }
            return text;
          })
        : Promise.resolve('')
    ];
    // Degradação independente: um módulo ausente nunca derruba o outro.
    await Promise.allSettled(jobs);
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => formatReference(state.book, state.chapter, state.verse),
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => load()
    });
  }
  // onNavigateVerse fica disponível no contrato; esta tela não navega
  // sozinha — quem troca de passagem é o usuário nos controles.
  void onNavigateVerse;
  load();
  return () => { destroyed = true; runSeq += 1; };
}

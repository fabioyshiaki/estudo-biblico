/**
 * Estúdio Visual → Mapa de Argumento (Item 22 do plano das 24
 * ferramentas, 19/12/2026).
 *
 * Progressão argumentativa do livro em blocos (Tese, Fundamento,
 * Objeção, Resposta, Conclusão, Aplicação) ligados por setas com a
 * relação escrita, zoom estrutural Livro ↔ Seções ↔ Parágrafos,
 * detalhe do bloco com versículos-chave na versão escolhida,
 * conectivos, perguntas retóricas e citações do AT. A edição do
 * Fabio (título, papel, nota por bloco) fica salva e prevalece sobre
 * o cálculo automático; "Restaurar divisão automática" desfaz.
 * Exporta roteiro de ensino para Estudo/Notas. Selos: conectivos/
 * perguntas/citações = Fato; divisão/papel = Modelo; estratégia =
 * Inferência. Rolagem infinita; sem popup.
 */
import { CANON_BOOKS, formatReference } from '../core/canon.js';
import { buildAutoLoadSentinelHtml, bindAutoLoadSentinel, createSentinelTracker } from '../core/auto-load-more.js';
import {
  buildArgumentMap, exportArgumentMapToStudy,
  saveArgumentMapEdit, clearArgumentMapEdits, ARGUMENT_ROLES
} from '../formats/argument-map-service.js';
import {
  getSelectedComparisonBiblePath, getComparisonBibleLabel,
  renderComparisonBibleSelectHtml, bindComparisonBibleSelect,
  createVerseTextLoader
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderEvidenceBadge, renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';
import { preservedViewState } from './preserved-view-state.js';

const SCOPE_KEY = 'mapa-argumento';
const PAGE_SIZE = 15;
const LEVELS = [
  ['livro', 'Visão do Livro'],
  ['secoes', 'Seções'],
  ['paragrafos', 'Parágrafos']
];

export function renderArgumentMapTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const state = {
    book: Number(opts.initialBook) || 45,
    level: 'secoes',
    busy: false, error: '', errorDetail: '', result: null,
    selectedId: '', visible: PAGE_SIZE,
    exportMsg: '',
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY),
    comparisonLabel: getComparisonBibleLabel(SCOPE_KEY),
    verseTexts: new Map(), verseLoading: new Set()
  };
  // EE-7a: livro/nível/bloco selecionado/resultado preservados ao
  // sair e voltar na mesma abertura; livro novo explícito recarrega.
  const preserved = preservedViewState('vs-mapa-argumento');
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
      book: state.book, level: state.level, result: state.result,
      selectedId: state.selectedId, visible: state.visible
    };
  }
  let destroyed = false;
  const sentinels = createSentinelTracker();
  let runSeq = 0;

  async function run() {
    const seq = ++runSeq;
    state.busy = true;
    state.error = '';
    state.errorDetail = '';
    state.exportMsg = '';
    render();
    try {
      const result = await buildArgumentMap({
        book: state.book, level: state.level
      });
      if (destroyed || seq !== runSeq) return;
      state.result = result;
      state.visible = PAGE_SIZE;
      if (!result.blocks.some((b) => b.id === state.selectedId)) {
        state.selectedId = '';
      }
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      state.result = null;
      state.error = 'Não foi possível montar o mapa deste livro agora. Tente de novo.';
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

  function verseTextFor(book, chapter, verse) {
    return verseLoader.textFor(book, chapter, verse);
  }

  function controlsHtml() {
    return `
      <div class="ev-row" style="margin-bottom:8px;">
        <button type="button" class="ev-chip" data-am-recipe="romanos">Romanos — objeções em 3:1 e 6:1</button>
        <button type="button" class="ev-chip" data-am-recipe="galatas">Gálatas</button>
        <button type="button" class="ev-chip" data-am-recipe="hebreus">Hebreus</button>
      </div>
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr));">
        <label class="ev-field"><span>Livro</span>
          <select class="ev-select" data-am="book" aria-label="Livro">
            ${CANON_BOOKS.filter((b) => b.id <= 66).map((b) => `<option value="${b.id}"${b.id === state.book ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select></label>
        ${renderComparisonBibleSelectHtml(SCOPE_KEY, { label: 'Versão dos versículos-chave' })}
      </div>
      <div class="ev-row" style="margin-top:10px;" role="group" aria-label="Nível de zoom estrutural">
        ${LEVELS.map(([id, label]) => `
          <button type="button" class="ev-chip${state.level === id ? ' is-active' : ''}"
            data-am-level="${id}">${esc(label)}</button>`).join('')}
        <button type="button" class="ev-btn" data-am-run="1" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Montando…' : 'Montar mapa'}</button>
      </div>`;
  }

  function blockDetailHtml(block) {
    const role = ARGUMENT_ROLES[block.role] || ARGUMENT_ROLES.fundamento;
    const keyVerses = [0, 1].map((offset) => {
      const verse = block.verseStart + offset;
      if (block.chapterStart === block.chapterEnd && verse > block.verseEnd) {
        return '';
      }
      const text = verseTextFor(block.book, block.chapterStart, verse);
      return `<div class="ev-verse"><strong>${esc(formatReference(block.book, block.chapterStart, verse))}</strong>
        ${text === null ? 'carregando…' : text ? esc(text) : '(sem texto nesta versão)'}</div>`;
    }).join('');
    return `<section class="ev-card" style="border-left-color:${role.color};margin:10px 0 6px;">
      <div class="ev-card-head">
        ${renderPassagePill(block.book, block.chapterStart, block.verseStart, block.label)}
        <span>${renderEvidenceBadge('Modelo')} ${esc(role.label)}${block.edited ? ' (editado por você)' : ''}</span>
      </div>
      <div class="ev-title">${esc(block.title || 'Sem título')}</div>
      <p class="ev-muted" style="margin:0;">Papel automático: ${esc(ARGUMENT_ROLES[block.autoRole].label)} — ${esc(block.roleReason)}.
      ${renderEvidenceBadge('Inferência')} a estratégia do bloco é leitura sua; o mapa só organiza a evidência.</p>
      ${keyVerses}
      <div class="ev-kv"><span>Conectivos principais ${renderEvidenceBadge('Fato')}</span>
        <span>${block.evidence.connectives.length
          ? esc(block.evidence.connectives.slice(0, 5).map((c) => `${c.lemma} (${c.functionLabel})`).join(' · '))
          : 'nenhum detectado na abertura'}</span></div>
      <div class="ev-kv"><span>Perguntas retóricas ${renderEvidenceBadge('Fato')}</span>
        <span>${block.evidence.questions.length
          ? esc(block.evidence.questions.map((q) => q.refPt).join(', '))
          : 'nenhuma detectada na abertura'}</span></div>
      <div class="ev-kv"><span>Citações do AT (refs. cruzadas) ${renderEvidenceBadge('Fato')}</span>
        <span>${block.evidence.atCitations.length
          ? block.evidence.atCitations.map((c) => renderPassagePill(c.book, c.chapter, c.verse)).join(' ')
          : 'nenhuma no versículo de abertura'}</span></div>
      ${block.evidence.uwNotes.length ? `
        <div class="ev-kv"><span>Notas unfoldingWord</span>
          <span>${esc(block.evidence.uwNotes.map((n) => n.titulo || n.recurso).filter(Boolean).join(' · '))}</span></div>` : ''}
      <div class="ev-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));margin-top:6px;">
        <label class="ev-field"><span>Título do bloco (sua edição prevalece)</span>
          <input class="ev-input" data-am-edit-title value="${esc(block.title)}"></label>
        <label class="ev-field"><span>Papel do bloco</span>
          <select class="ev-select" data-am-edit-role aria-label="Papel do bloco">
            ${Object.entries(ARGUMENT_ROLES).map(([id, meta]) => `
              <option value="${id}"${id === block.role ? ' selected' : ''}>${esc(meta.label)}</option>`).join('')}
          </select></label>
      </div>
      <label class="ev-field" style="margin-top:8px;"><span>Minha nota deste bloco</span>
        <textarea class="ev-area" data-am-edit-note placeholder="Anote aqui; fica salvo no aparelho e entra no roteiro exportado.">${esc(block.note)}</textarea></label>
      <div class="ev-row" style="margin-top:8px;">
        <button type="button" class="ev-btn small" data-am-save-edit="1">Salvar edição do bloco</button>
        <button type="button" class="ev-btn ghost small" data-am-export="1">Exportar roteiro para Estudo</button>
        <button type="button" class="ev-btn ghost small" data-am-restore="1">Restaurar divisão automática</button>
      </div>
      ${state.exportMsg ? `<p class="ev-muted" role="status">${esc(state.exportMsg)}</p>` : ''}
    </section>`;
  }

  function bodyHtml() {
    if (state.busy && !state.result) {
      return renderStatusBox({
        kind: 'loading', title: 'Montando o mapa…',
        message: 'Dividindo o livro em blocos e lendo conectivos, perguntas e citações de cada um.'
      });
    }
    if (state.error) {
      return renderStatusBox({
        kind: 'error', title: 'Não foi possível montar o mapa',
        message: state.error, copyableDetail: state.errorDetail
      }) + '<div><button type="button" class="ev-btn ghost" data-am-run="1">Tentar de novo</button></div>';
    }
    const result = state.result;
    if (!result) return '';
    if (!result.available) {
      return renderStatusBox({
        kind: 'empty', title: 'Sem divisão em perícopes no aparelho',
        message: result.missingMessage
      });
    }
    const visibleBlocks = result.blocks.slice(0, state.visible);
    const selected = result.blocks.find((b) => b.id === state.selectedId);
    const counts = {};
    result.blocks.forEach((b) => { counts[b.role] = (counts[b.role] || 0) + 1; });

    return `
      <section class="ev-card">
        <div class="ev-card-head">
          <span class="ev-title">Mapa de Argumento — ${esc(result.bookName)}</span>
          <span>${renderEvidenceBadge('Modelo')}</span>
        </div>
        <p class="ev-muted" style="margin:0;">${result.blocks.length} bloco(s) no nível ${esc(LEVELS.find(([id]) => id === state.level)[1])}:
        ${Object.entries(counts).map(([role, n]) => `${esc(ARGUMENT_ROLES[role].label)} ${n}`).join(' · ')}.
        Toque num bloco para ver a evidência, editar título/papel/nota e exportar o roteiro. Sua edição fica salva e prevalece.</p>
      </section>
      <div style="display:flex;flex-direction:column;gap:0;">
        ${visibleBlocks.map((block, i) => {
          const role = ARGUMENT_ROLES[block.role] || ARGUMENT_ROLES.fundamento;
          const isSelected = block.id === state.selectedId;
          return `
          ${i > 0 ? `<div style="display:flex;align-items:center;gap:8px;padding:2px 0 2px 26px;color:var(--text-muted);font-size:12px;font-weight:700;">
            <span aria-hidden="true">↓</span><span>${esc(block.relation || 'continuação')}</span>
          </div>` : ''}
          <button type="button" class="ev-card" data-am-block="${esc(block.id)}"
            style="border-left-color:${role.color};cursor:pointer;width:100%;font:inherit;${isSelected ? 'outline:2px solid var(--accent);' : ''}"
            aria-pressed="${isSelected}">
            <span class="ev-card-head">
              <span class="ev-cat" style="color:${role.color};">${esc(role.label)}${block.edited ? ' · editado' : ''}</span>
              <span class="ev-muted">${esc(block.label)}</span>
            </span>
            <span class="ev-title">${esc(block.title || 'Sem título')}</span>
            <span class="ev-muted">${block.evidence.questions.length ? `Pergunta em ${esc(block.evidence.questions[0].refPt)} · ` : ''}${block.evidence.atCitations.length ? `${block.evidence.atCitations.length} citação(ões) do AT · ` : ''}${esc(block.roleReason)}</span>
          </button>
          ${isSelected ? blockDetailHtml(block) : ''}`;
        }).join('')}
      </div>
      ${state.visible < result.blocks.length
        ? buildAutoLoadSentinelHtml({ id: 'am-sentinel', text: 'Carregando mais blocos…' })
        : renderEndOfList()}
      <div data-accordion-group="mapa-argumento" style="display:flex;flex-direction:column;gap:9px;">
        ${renderCollapsibleGroup({
          title: 'Como os papéis são classificados',
          summary: 'método transparente',
          bodyHtml: `<p class="ev-muted" style="margin:0;">Pergunta retórica na abertura vira <strong>Objeção</strong> e o bloco seguinte, <strong>Resposta</strong>; abertura com conectivo de conclusão vira <strong>Conclusão</strong>; imperativos na abertura sugerem <strong>Aplicação</strong>; bloco inicial sustentado por γάρ/כִּי sugere <strong>Tese</strong>; o resto é <strong>Fundamento</strong> (desenvolvimento). Tudo isso é ${renderEvidenceBadge('Modelo')} — régua de organização para estudo e ensino, nunca afirmação sobre a intenção do autor (${renderEvidenceBadge('Inferência')}). Conectivos, perguntas e citações listados são ${renderEvidenceBadge('Fato')} das fontes instaladas. Quando a classificação errar, edite o bloco: sua edição prevalece e fica salva.</p>`
        })}
      </div>
      ${renderSourceLicenseFooter([
        { label: 'PericopesPT (BSB/UST/Clássicas PT)', license: 'divisão em blocos, módulo instalado' },
        { label: 'Texto Original + conectivos (Item 18)', license: 'base local do aparelho' },
        { label: 'Referências cruzadas e unfoldingWord', license: 'módulos instalados, quando presentes' }
      ])}`;
  }

  function render() {
    sentinels.clearAll();
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    container.innerHTML = `<div class="ev-wrap" style="padding:12px;box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">Progressão do livro em blocos com a evidência de cada um.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Progressão do livro em blocos com a evidência de cada um.
          ${renderEvidenceBadge('Fato')} conectivos/perguntas/citações · ${renderEvidenceBadge('Modelo')} divisão e papel ·
          ${renderEvidenceBadge('Inferência')} estratégia argumentativa.</p></details>
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindBody(container);
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  function bindControls(root) {
    root.querySelector('[data-am="book"]')?.addEventListener('change', (ev) => {
      state.book = Math.max(1, Number(ev.target.value) || 45);
      state.selectedId = '';
      run();
    });
    root.querySelectorAll('[data-am-level]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.level = btn.getAttribute('data-am-level') || 'secoes';
        run();
      });
    });
    root.querySelector('[data-am-run]')?.addEventListener('click', run);
    root.querySelectorAll('[data-am-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipe = btn.getAttribute('data-am-recipe');
        state.book = recipe === 'galatas' ? 48 : recipe === 'hebreus' ? 58 : 45;
        state.level = 'secoes';
        state.selectedId = '';
        run();
      });
    });
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.comparisonLabel = getComparisonBibleLabel(SCOPE_KEY);
      verseLoader.clear();
      render();
    });
  }

  function bindBody(root) {
    root.querySelectorAll('[data-am-run]').forEach((btn) => {
      btn.addEventListener('click', run);
    });
    root.querySelectorAll('[data-am-block]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-am-block') || '';
        state.selectedId = state.selectedId === id ? '' : id;
        state.exportMsg = '';
        render();
      });
    });
    root.querySelector('[data-am-save-edit]')?.addEventListener('click', () => {
      const block = state.result
        && state.result.blocks.find((b) => b.id === state.selectedId);
      if (!block) return;
      const title = root.querySelector('[data-am-edit-title]')?.value || '';
      const role = root.querySelector('[data-am-edit-role]')?.value || block.role;
      const note = root.querySelector('[data-am-edit-note]')?.value || '';
      saveArgumentMapEdit(state.book, block.id, { title, role, note });
      block.title = title;
      block.role = role;
      block.note = note;
      block.edited = true;
      state.exportMsg = 'Edição salva neste aparelho; ela prevalece sobre o cálculo automático.';
      render();
    });
    root.querySelector('[data-am-restore]')?.addEventListener('click', () => {
      clearArgumentMapEdits(state.book);
      state.selectedId = '';
      run();
    });
    root.querySelector('[data-am-export]')?.addEventListener('click', async () => {
      if (!state.result) return;
      try {
        const saved = await exportArgumentMapToStudy(
          state.book, state.result.blocks
        );
        state.exportMsg = `Roteiro exportado para Notas/Estudo: «${saved.title}». Abra em Estudo → Notas para editar e ensinar.`;
      } catch (err) {
        state.exportMsg = 'Não foi possível exportar agora. Tente de novo.';
      }
      render();
    });
    const sentinel = root.querySelector('#am-sentinel');
    if (sentinel) {
      sentinels.track(bindAutoLoadSentinel(container, '#am-sentinel', () => {
        state.visible += PAGE_SIZE;
        render();
      }));
    }
    bindPassagePills(root, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => 'Mapa de Argumento',
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => run()
    });
  }
  render();
  if (!restoredResult) run();
  return () => { savePreserved(); destroyed = true; runSeq += 1; verseLoader.dispose(); sentinels.clearAll(); };
}

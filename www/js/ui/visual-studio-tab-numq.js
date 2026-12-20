/**
 * Aba embutida "Números & Perguntas" do Estúdio Visual como plugin próprio (lote A24b).
 * Corpos idênticos aos que viviam dentro de visual-studio-modal.js;
 * o estado compartilhado do modal entra pelo objeto `host`
 * (getters/setters sobre as mesmas variáveis — nenhuma chave, valor
 * salvo ou comportamento muda).
 * Contrato: mount() monta no #vs-body; buildControlsHtml/bindControls
 * são os controles da 2ª caixa; run() (re)executa a análise;
 * cleanup() cancela a execução em andamento; registerTopControls/
 * syncTopControls delegam à ponte da barra superior do modal.
 * Entrada: host do modal. Saída: objeto da aba. Erro: tratado dentro
 * das próprias funções, em pt-BR, como antes da extração.
 */
import { getBookName } from '../core/canon.js';
import { analyzeBiblicalNumbers, analyzeRhetoricalQuestions } from '../formats/numbers-questions-analytics.js';
import { buildNumberDetailPanelHtml, buildNumbersGridHtml, buildNumbersSummaryCardsHtml, buildQuestionsCategoriesHtml, buildQuestionsDistributionHtml, buildQuestionsListHtml, buildQuestionsSummaryCardsHtml } from './visual-studio-numq.js';
import { escapeHtml } from './visual-studio-renderers.js';

export function createNumqTab(host) {
  function buildNumqControlsHtml() {
    const bible = host.getSelectedBible();
    if (!bible) return '<div class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div></div>';
    const bibleSel = host.bibles.length > 1
      ? `<label style="display:flex;flex-direction:column;gap:4px;"><span style="font-size:12px;font-weight:700;color:var(--text-muted);">Bíblia analisada</span><select class="vs-select" id="vs-numq-sel-bible" style="width:100%;">${host.bibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === bible.path ? 'selected' : ''}>${escapeHtml(host.getPreferredBibleLabel(b))}</option>`).join('')}</select></label>`
      : '';
    const scopePicker = host.numqScopeType === 'book'
      ? `<select class="vs-select" id="vs-numq-sel-book">${host.availableBooks.map((b) => `<option value="${b}" ${b === host.numqBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}</select>`
      : `<select class="vs-select" id="vs-numq-sel-group">${host.buildGroupOptgroupsHtml(host.numqGroup)}</select>`;
    const optionsRow = host.numqSubMode === 'numbers'
      ? `
        <div class="vs-seg-row">
          <label class="vs-toggle-label">
            <input type="checkbox" id="vs-numq-chk-ordinals" ${host.numqIncludeOrdinals ? 'checked' : ''} />
            <span>Incluir ordinais (1º, 2º, terceiro...)</span>
          </label>
          <label class="vs-toggle-label">
            <input type="checkbox" id="vs-numq-chk-fractions" ${host.numqIncludeFractions ? 'checked' : ''} />
            <span>Incluir dobro, metade e frações</span>
          </label>
        </div>`
      : '';
    return `
      <section class="vs-card">
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${host.numqSubMode === 'numbers' ? ' is-active' : ''}" data-numq-sub="numbers">Números Bíblicos</button>
          <button type="button" class="vs-chip-btn${host.numqSubMode === 'questions' ? ' is-active' : ''}" data-numq-sub="questions">Radar de Perguntas</button>
        </div>
        ${bibleSel}
        <div class="vs-controls-grid">
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${host.numqScopeType === 'group' ? ' is-active' : ''}" data-numq-scope-type="group">Conjunto</button>
            <button type="button" class="vs-chip-btn${host.numqScopeType === 'book' ? ' is-active' : ''}" data-numq-scope-type="book">Livro</button>
          </div>
          ${scopePicker}
        </div>
        ${optionsRow}
      </section>`;
  }

  function buildNumqResultsHtml() {
    if (!host.getSelectedBible()) {
      return '<section class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div></section>';
    }
    if (host.numqRunning) {
      const pct = Math.max(2, Math.min(100, Number(host.numqProgress.percent) || 0));
      return `<section class="vs-progress-box"><div style="font-weight:700;">Processando…</div><div style="font-size:13px;color:var(--text-muted);">${host.numqProgress.done} de ${host.numqProgress.total} ${host.numqProgress.total === 1 ? 'capítulo' : 'capítulos'} (${pct}%)</div><div class="vs-progress-track"><div class="vs-progress-fill" style="width:${pct}%;"></div></div><button type="button" class="vs-chip-btn" id="vs-numq-btn-cancel">Cancelar</button></section>`;
    }
    if (host.numqError) return `<section class="vs-card"><div style="color:#c62828;font-weight:700;">${escapeHtml(host.numqError)}</div></section>`;
    if (host.numqSubMode === 'questions') {
      if (!host.currentQuestionsData) return '';
      const distHtml = buildQuestionsDistributionHtml(host.currentQuestionsData);
      return `${buildQuestionsSummaryCardsHtml(host.currentQuestionsData)}<section class="vs-card"><div class="vs-card-title">Tipos de Perguntas</div>${buildQuestionsCategoriesHtml(host.currentQuestionsData, { activeCategory: host.numqActiveQCat })}${distHtml ? `<div style="margin-top:6px;">${distHtml}</div>` : ''}</section><section class="vs-card"><div class="vs-card-title">Perguntas Encontradas</div>${buildQuestionsListHtml(host.currentQuestionsData, { activeCategory: host.numqActiveQCat })}</section>`;
    }
    if (!host.currentNumbersData) return '';
    const activeNumId = host.numqSelectedNumberId || host.currentNumbersData.topNumberId || '';
    const selNumObj = (host.currentNumbersData.numbers || []).find((n) => n.id === activeNumId) || null;
    return `${buildNumbersSummaryCardsHtml(host.currentNumbersData)}<section class="vs-card"><div class="vs-card-title">Numerais Encontrados no Escopo</div>${buildNumbersGridHtml(host.currentNumbersData, { selectedId: selNumObj ? selNumObj.id : '' })}</section>${selNumObj ? buildNumberDetailPanelHtml(selNumObj, host.currentNumbersData) : ''}`;
  }

  function renderNumqResultsOnly() {
    if (host.destroyed || host.activeHubTab !== 'numq') return;
    const slot = host.bodyEl && host.bodyEl.querySelector('#vs-numq-results-slot');
    if (!slot) { host.renderBody(); return; }
    slot.innerHTML = buildNumqResultsHtml();
    bindNumqResultsEvents(slot);
    host.syncHeaderSubtitle();
    host.applyPendingScrollIfAny();
  }

  function bindNumqControlsEvents(scopeRoot = host.bodyEl) {
    if (!scopeRoot) return;
    scopeRoot.querySelector('#vs-numq-sel-bible')?.addEventListener('change', async (ev) => {
      host.selectedBiblePath = ev.target.value || '';
      host.persistStudioState();
      await host.ensureBookAndChapterOptions();
      if (!host.destroyed) { host.refreshActiveControlsUi(); runNumqAnalysis(); }
    });
    scopeRoot.querySelectorAll('[data-numq-sub]').forEach((btn) => btn.addEventListener('click', () => {
      const s = btn.getAttribute('data-numq-sub') || 'numbers';
      if (s === host.numqSubMode) return;
      host.cancelActiveNumqRun();
      host.numqSubMode = s;
      host.numqError = '';
      host.persistStudioState();
      host.refreshActiveControlsUi();
      renderNumqResultsOnly();
      if ((s === 'numbers' && !host.currentNumbersData) || (s === 'questions' && !host.currentQuestionsData)) runNumqAnalysis();
    }));
    scopeRoot.querySelectorAll('[data-numq-scope-type]').forEach((btn) => btn.addEventListener('click', () => {
      const t = btn.getAttribute('data-numq-scope-type') || 'group';
      if (t === host.numqScopeType) return;
      host.numqScopeType = t;
      host.persistStudioState();
      host.refreshActiveControlsUi();
      runNumqAnalysis();
    }));
    scopeRoot.querySelector('#vs-numq-sel-book')?.addEventListener('change', (ev) => {
      host.numqBook = Number(ev.target.value) || 1;
      host.numqSelectedNumberId = '';
      host.numqActiveQCat = 'all';
      host.persistStudioState();
      host.syncUnifiedTopbar();
      runNumqAnalysis();
    });
    scopeRoot.querySelector('#vs-numq-sel-group')?.addEventListener('change', (ev) => {
      host.numqGroup = ev.target.value || 'gospels';
      host.numqSelectedNumberId = '';
      host.numqActiveQCat = 'all';
      host.persistStudioState();
      host.syncUnifiedTopbar();
      runNumqAnalysis();
    });
    scopeRoot.querySelector('#vs-numq-chk-ordinals')?.addEventListener('change', (ev) => {
      host.numqIncludeOrdinals = Boolean(ev.target.checked);
      host.numqSelectedNumberId = '';
      host.persistStudioState();
      runNumqAnalysis();
    });
    scopeRoot.querySelector('#vs-numq-chk-fractions')?.addEventListener('change', (ev) => {
      host.numqIncludeFractions = Boolean(ev.target.checked);
      host.numqSelectedNumberId = '';
      host.persistStudioState();
      runNumqAnalysis();
    });
  }

  function bindNumqResultsEvents(container) {
    if (!container) return;
    container.onclick = (ev) => {
      if (ev.target.closest('#vs-numq-btn-cancel')) {
        host.cancelActiveNumqRun();
        host.numqError = 'Análise interrompida.';
        renderNumqResultsOnly();
        return;
      }
      const numBtn = ev.target.closest('[data-numq-number]');
      if (numBtn) {
        host.numqSelectedNumberId = numBtn.getAttribute('data-numq-number') || '';
        renderNumqResultsOnly();
        return;
      }
      if (ev.target.closest('#vs-num-close-detail')) {
        host.numqSelectedNumberId = '__none__';
        renderNumqResultsOnly();
        return;
      }
      const qCatBtn = ev.target.closest('[data-q-cat]');
      if (qCatBtn) {
        const c = qCatBtn.getAttribute('data-q-cat') || 'all';
        host.numqActiveQCat = host.numqActiveQCat === c ? 'all' : c;
        renderNumqResultsOnly();
        return;
      }
      const jumpBtn = ev.target.closest('[data-numq-jump]');
      if (jumpBtn) {
        const [book, chapter, verse] = (jumpBtn.getAttribute('data-numq-jump') || '').split(':').map(Number);
        host.navigateFromPlugin({ book, chapter, verse });
      }
    };
  }

  async function runNumqAnalysis() {
    const bible = host.getSelectedBible();
    if (!bible || host.destroyed) return;
    host.cancelActiveNumqRun();
    const seq = ++host.numqRunSeq;
    host.numqAbortController = new AbortController();
    host.numqRunning = true; host.numqError = ''; host.numqProgress = { done: 0, total: 1, percent: 0, scopeLabel: '' };
    renderNumqResultsOnly();
    const scope = host.numqScopeType === 'book' ? { type: 'book', book: host.numqBook } : { type: 'group', groupId: host.numqGroup };
    try {
      if (host.numqSubMode === 'questions') {
        const data = await analyzeRhetoricalQuestions({
          bible, scope, signal: host.numqAbortController.signal,
          onProgress: (p) => { if (!host.destroyed && seq === host.numqRunSeq) { host.numqProgress = p; renderNumqResultsOnly(); } }
        });
        if (host.destroyed || seq !== host.numqRunSeq) return;
        host.numqRunning = false; host.numqAbortController = null; host.currentQuestionsData = data; host.numqActiveQCat = 'all'; renderNumqResultsOnly();
      } else {
        const data = await analyzeBiblicalNumbers({
          bible,
          scope,
          includeOrdinals: host.numqIncludeOrdinals,
          includeFractions: host.numqIncludeFractions,
          signal: host.numqAbortController.signal,
          onProgress: (p) => { if (!host.destroyed && seq === host.numqRunSeq) { host.numqProgress = p; renderNumqResultsOnly(); } }
        });
        if (host.destroyed || seq !== host.numqRunSeq) return;
        host.numqRunning = false; host.numqAbortController = null; host.currentNumbersData = data;
        if (!host.numqSelectedNumberId || host.numqSelectedNumberId === '__none__') host.numqSelectedNumberId = data.topNumberId || '';
        renderNumqResultsOnly();
      }
    } catch (err) {
      if (host.destroyed || seq !== host.numqRunSeq) return;
      host.numqRunning = false; host.numqAbortController = null;
      if (err && err.message === 'Análise cancelada.') return;
      host.numqError = err && err.message ? err.message : 'Erro ao processar análise.';
      renderNumqResultsOnly();
    }
  }

  function mount() {
      host.bodyEl.innerHTML = `${host.docked ? '' : buildNumqControlsHtml()}<div id="vs-numq-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildNumqResultsHtml()}</div>`;
      if (!host.docked) bindNumqControlsEvents(host.bodyEl);
      bindNumqResultsEvents(host.bodyEl.querySelector('#vs-numq-results-slot'));
      return;
        
  }

  return {
    buildNumqControlsHtml,
    buildNumqResultsHtml,
    renderNumqResultsOnly,
    bindNumqControlsEvents,
    bindNumqResultsEvents,
    runNumqAnalysis,
    mount,
    cleanup: () => host.cancelActiveNumqRun(),
    registerTopControls: (provider) => host.createPluginTopControlsBridge('numq').registerTopControls(provider),
    syncTopControls: (opts) => host.createPluginTopControlsBridge('numq').syncTopControls(opts)
  };
}

/**
 * Aba embutida "Comparar" do Estúdio Visual como plugin próprio (lote A24b).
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
import { COMPARE_PRESETS, compareBibleScopes } from '../formats/compare-analytics.js';
import { buildCompareDistinctiveHtml, buildCompareSharedHtml, buildCompareSummaryCardsHtml } from './visual-studio-compare.js';
import { escapeHtml } from './visual-studio-renderers.js';

export function createCompareTab(host) {
  function buildCompareSideSelectorHtml(side) {
    const isA = side === 'A';
    const curType = isA ? host.cmpScopeAType : host.cmpScopeBType;
    const curBook = isA ? host.cmpBookA : host.cmpBookB;
    const curGroup = isA ? host.cmpGroupA : host.cmpGroupB;
    const selHtml = curType === 'group'
      ? `<select class="vs-select" id="vs-cmp-sel-${side}-group">${host.buildGroupOptgroupsHtml(curGroup)}</select>`
      : `<select class="vs-select" id="vs-cmp-sel-${side}-book">${host.availableBooks.map((b) => `<option value="${b}" ${b === curBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}</select>`;
    return `
      <div class="vs-cmp-side-box ${isA ? 'vs-cmp-side-box--a' : 'vs-cmp-side-box--b'}">
        <div class="vs-card-head">
          <span class="vs-cmp-side-label">Lado ${side}</span>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${curType === 'book' ? ' is-active' : ''}" data-cmp-side-type="${side}:book">Livro</button>
            <button type="button" class="vs-chip-btn${curType === 'group' ? ' is-active' : ''}" data-cmp-side-type="${side}:group">Conjunto</button>
          </div>
        </div>
        ${selHtml}
      </div>`;
  }

  function buildCompareControlsHtml() {
    const bible = host.getSelectedBible();
    if (!bible) return '<div class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div></div>';
    const bibleSel = host.bibles.length > 1
      ? `<label style="display:flex;flex-direction:column;gap:4px;"><span style="font-size:12px;font-weight:700;color:var(--text-muted);">Bíblia analisada</span><select class="vs-select" id="vs-cmp-sel-bible" style="width:100%;">${host.bibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === bible.path ? 'selected' : ''}>${escapeHtml(host.getPreferredBibleLabel(b))}${b.hasStrongs ? ' (Strong)' : ''}</option>`).join('')}</select></label>`
      : '';
    return `
      <section class="vs-card">
        <div style="font-size:12px;font-weight:700;color:var(--text-muted);">Vocabulário característico de cada lado (TF-IDF)</div>
        ${bibleSel}
        <div class="vs-seg-row">${COMPARE_PRESETS.map((p) => `<button type="button" class="vs-chip-btn${host.cmpActivePresetId === p.id ? ' is-active' : ''}" data-cmp-preset="${escapeHtml(p.id)}">${escapeHtml(p.label)}</button>`).join('')}</div>
        <div class="vs-cmp-sides-grid">${buildCompareSideSelectorHtml('A')}${buildCompareSideSelectorHtml('B')}</div>
        <div class="vs-seg-row" style="justify-content:space-between;">
          <div class="vs-seg-row">
            <label class="vs-toggle-label"><input type="checkbox" id="vs-cmp-chk-stopwords" ${host.filterStopwords ? 'checked' : ''} ${host.analysisMode === 'strong' ? 'disabled' : ''} /><span>Filtrar vazias</span></label>
            <label class="vs-toggle-label"><input type="checkbox" id="vs-cmp-chk-thematic" ${host.thematicFocus ? 'checked' : ''} ${!host.filterStopwords || host.analysisMode === 'strong' ? 'disabled' : ''} /><span>Foco temático</span></label>
            <button type="button" class="vs-chip-btn${host.analysisMode === 'strong' ? ' is-active' : ''}" id="vs-cmp-btn-strong">${host.analysisMode === 'strong' ? '&#10003; Strong' : 'Strong'}</button>
          </div>
          <button type="button" class="vs-chip-btn is-active" id="vs-cmp-btn-run">Comparar</button>
        </div>
      </section>`;
  }

  function buildCompareResultsHtml() {
    if (!host.getSelectedBible()) {
      return '<section class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div></section>';
    }
    if (host.cmpRunning) {
      const pct = Math.max(2, Math.min(100, Number(host.cmpProgress.percent) || 0));
      return `<section class="vs-progress-box"><div style="font-size:14.5px;font-weight:700;">Comparando o lado ${escapeHtml(host.cmpProgress.phase || 'A')}…</div><div style="font-size:13px;color:var(--text-muted);">${pct}%</div><div class="vs-progress-track"><div class="vs-progress-fill" style="width:${pct}%;"></div></div><button type="button" class="vs-chip-btn" id="vs-cmp-btn-cancel">Cancelar</button></section>`;
    }
    if (host.cmpError) return `<section class="vs-card"><div style="color:#c62828;font-weight:700;">${escapeHtml(host.cmpError)}</div></section>`;
    if (!host.currentCompareData) return '';
    return `
      ${buildCompareSummaryCardsHtml(host.currentCompareData)}
      ${buildCompareDistinctiveHtml(host.currentCompareData)}
      <section class="vs-card"><div class="vs-card-head"><span class="vs-card-title">Vocabulário Compartilhado</span><span style="font-size:12px;color:var(--text-muted);">até 32 palavras mais fortes nos dois lados</span></div>${buildCompareSharedHtml(host.currentCompareData)}</section>`;
  }

  function renderCompareResultsOnly() {
    if (host.destroyed || host.activeHubTab !== 'compare') return;
    const slot = host.bodyEl && host.bodyEl.querySelector('#vs-cmp-results-slot');
    if (!slot) { host.renderBody(); return; }
    slot.innerHTML = buildCompareResultsHtml();
    bindCompareResultsEvents(slot);
    host.syncHeaderSubtitle();
    host.applyPendingScrollIfAny();
  }

  function bindCompareControlsEvents(scopeRoot = host.bodyEl) {
    if (!scopeRoot) return;
    scopeRoot.querySelector('#vs-cmp-sel-bible')?.addEventListener('change', async (ev) => {
      host.selectedBiblePath = ev.target.value || '';
      host.persistStudioState();
      await host.ensureBookAndChapterOptions();
      if (!host.destroyed) { host.refreshActiveControlsUi(); runCompareAnalysis(); }
    });
    scopeRoot.querySelectorAll('[data-cmp-preset]').forEach((btn) => btn.addEventListener('click', () => {
      const p = COMPARE_PRESETS.find((x) => x.id === btn.getAttribute('data-cmp-preset'));
      if (!p) return;
      host.cmpActivePresetId = p.id;
      host.cmpScopeAType = p.scopeA.type === 'group' ? 'group' : 'book';
      if (p.scopeA.book) host.cmpBookA = p.scopeA.book;
      if (p.scopeA.groupId) host.cmpGroupA = p.scopeA.groupId;
      host.cmpScopeBType = p.scopeB.type === 'group' ? 'group' : 'book';
      if (p.scopeB.book) host.cmpBookB = p.scopeB.book;
      if (p.scopeB.groupId) host.cmpGroupB = p.scopeB.groupId;
      host.persistStudioState();
      if (host.docked) host.closeTopMenus();
      else host.renderBody();
      runCompareAnalysis();
    }));
    scopeRoot.querySelectorAll('[data-cmp-side-type]').forEach((btn) => btn.addEventListener('click', () => {
      const [side, nextType] = (btn.getAttribute('data-cmp-side-type') || '').split(':');
      if (side === 'A') host.cmpScopeAType = nextType; else host.cmpScopeBType = nextType;
      host.cmpActivePresetId = '';
      host.persistStudioState();
      host.refreshActiveControlsUi();
    }));
    // Trocar livro/grupo limpa o preset: reconstruir a caixa aberta
    // para o chip do preset apagar na hora, sem fechar e abrir.
    scopeRoot.querySelector('#vs-cmp-sel-A-book')?.addEventListener('change', (ev) => { host.cmpBookA = Number(ev.target.value) || 1; host.cmpActivePresetId = ''; host.persistStudioState(); host.refreshActiveControlsUi(); });
    scopeRoot.querySelector('#vs-cmp-sel-A-group')?.addEventListener('change', (ev) => { host.cmpGroupA = ev.target.value || 'gospels'; host.cmpActivePresetId = ''; host.persistStudioState(); host.refreshActiveControlsUi(); });
    scopeRoot.querySelector('#vs-cmp-sel-B-book')?.addEventListener('change', (ev) => { host.cmpBookB = Number(ev.target.value) || 1; host.cmpActivePresetId = ''; host.persistStudioState(); host.refreshActiveControlsUi(); });
    scopeRoot.querySelector('#vs-cmp-sel-B-group')?.addEventListener('change', (ev) => { host.cmpGroupB = ev.target.value || 'synoptics'; host.cmpActivePresetId = ''; host.persistStudioState(); host.refreshActiveControlsUi(); });
    scopeRoot.querySelector('#vs-cmp-chk-stopwords')?.addEventListener('change', (ev) => { host.filterStopwords = Boolean(ev.target.checked); host.persistStudioState(); host.refreshActiveControlsUi(); runCompareAnalysis(); });
    scopeRoot.querySelector('#vs-cmp-chk-thematic')?.addEventListener('change', (ev) => { host.thematicFocus = Boolean(ev.target.checked); host.persistStudioState(); host.refreshActiveControlsUi(); runCompareAnalysis(); });
    scopeRoot.querySelector('#vs-cmp-btn-strong')?.addEventListener('click', () => { host.analysisMode = host.analysisMode === 'strong' ? 'words' : 'strong'; host.persistStudioState(); host.refreshActiveControlsUi(); runCompareAnalysis(); });
    scopeRoot.querySelector('#vs-cmp-btn-run')?.addEventListener('click', () => {
      if (host.docked) host.closeTopMenus();
      runCompareAnalysis();
    });
  }

  function bindCompareResultsEvents(container) {
    if (!container) return;
    container.onclick = (ev) => {
      if (ev.target.closest('#vs-cmp-btn-cancel')) {
        host.cancelActiveCompareRun();
        host.cmpError = 'Comparação interrompida.';
        renderCompareResultsOnly();
        return;
      }
      const jumpBtn = ev.target.closest('[data-cmp-jump]');
      if (jumpBtn) {
        const [book, chapter, verse] = (jumpBtn.getAttribute('data-cmp-jump') || '').split(':').map(Number);
        host.navigateFromPlugin({ book, chapter, verse });
        return;
      }
      const dictBtn = ev.target.closest('[data-cmp-dict]');
      if (dictBtn) {
        const term = dictBtn.getAttribute('data-cmp-dict') || '';
        const isStrong = Boolean(host.currentCompareData && host.currentCompareData.mode === 'strong');
        host.lookupFromPlugin(term, { moduleHint: isStrong ? 'strong' : '' });
      }
    };
  }

  async function runCompareAnalysis() {
    const bible = host.getSelectedBible();
    if (!bible || host.destroyed) return;
    host.cancelActiveCompareRun();
    const seq = ++host.cmpRunSeq;
    host.cmpAbortController = new AbortController();
    host.cmpRunning = true; host.cmpError = ''; host.cmpProgress = { phase: 'A', scopeLabel: '', percent: 0 };
    renderCompareResultsOnly();
    try {
      const data = await compareBibleScopes({
        bible,
        scopeA: host.cmpScopeAType === 'group' ? { type: 'group', groupId: host.cmpGroupA } : { type: 'book', book: host.cmpBookA },
        scopeB: host.cmpScopeBType === 'group' ? { type: 'group', groupId: host.cmpGroupB } : { type: 'book', book: host.cmpBookB },
        mode: host.analysisMode, filterStopwords: host.filterStopwords, thematicFocus: host.thematicFocus, signal: host.cmpAbortController.signal,
        onProgress: (prog) => { if (!host.destroyed && seq === host.cmpRunSeq) { host.cmpProgress = prog; renderCompareResultsOnly(); } }
      });
      if (host.destroyed || seq !== host.cmpRunSeq) return;
      host.cmpRunning = false; host.cmpAbortController = null; host.currentCompareData = data; renderCompareResultsOnly();
    } catch (err) {
      if (host.destroyed || seq !== host.cmpRunSeq) return;
      host.cmpRunning = false; host.cmpAbortController = null;
      if (err && err.message === 'Análise cancelada.') return;
      host.cmpError = err && err.message ? err.message : 'Erro ao comparar.';
      renderCompareResultsOnly();
    }
  }

  function mount() {
      host.bodyEl.innerHTML = `${host.docked ? '' : buildCompareControlsHtml()}<div id="vs-cmp-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildCompareResultsHtml()}</div>`;
      if (!host.docked) bindCompareControlsEvents(host.bodyEl);
      bindCompareResultsEvents(host.bodyEl.querySelector('#vs-cmp-results-slot'));
      return;
        
  }

  return {
    buildCompareSideSelectorHtml,
    buildCompareControlsHtml,
    buildCompareResultsHtml,
    renderCompareResultsOnly,
    bindCompareControlsEvents,
    bindCompareResultsEvents,
    runCompareAnalysis,
    mount,
    cleanup: () => host.cancelActiveCompareRun(),
    registerTopControls: (provider) => host.createPluginTopControlsBridge('compare').registerTopControls(provider),
    syncTopControls: (opts) => host.createPluginTopControlsBridge('compare').syncTopControls(opts)
  };
}

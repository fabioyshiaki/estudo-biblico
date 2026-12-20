/**
 * Aba embutida "Conexões" do Estúdio Visual como plugin próprio (lote A24b).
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
import { normalizeWordKey } from '../formats/analytics-service.js';
import { COOCCURRENCE_PRESETS, STRONG_PRESETS, analyzeStrongTranslations, analyzeWordCooccurrence } from '../formats/cooccurrence-analytics.js';
import { buildCoocDetailPanelHtml, buildCoocNetworkSvgHtml, buildCoocSummaryCardsHtml, buildStrongDetailPanelHtml, buildStrongSummaryCardsHtml, buildStrongTranslationsHtml } from './visual-studio-cooccurrence.js';
import { escapeHtml } from './visual-studio-renderers.js';

export function createCoocTab(host) {
  function buildCoocControlsHtml() {
    const bible = host.getSelectedBible();
    if (!bible) return '<div class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div></div>';
    const bibleSel = host.bibles.length > 1
      ? `<label style="display:flex;flex-direction:column;gap:4px;"><span style="font-size:12px;font-weight:700;color:var(--text-muted);">Bíblia analisada</span><select class="vs-select" id="vs-cooc-sel-bible" style="width:100%;">${host.bibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === bible.path ? 'selected' : ''}>${escapeHtml(host.getPreferredBibleLabel(b))}${b.hasStrongs ? ' (Strong)' : ''}</option>`).join('')}</select></label>`
      : '';
    const isStrongSub = host.coocSubMode === 'strong';
    const curScopeType = isStrongSub ? host.strongScopeType : host.coocScopeType;
    const curBook = isStrongSub ? host.strongBook : host.coocBook;
    const curGroup = isStrongSub ? host.strongGroup : host.coocGroup;
    const scopePicker = curScopeType === 'book'
      ? `<select class="vs-select" id="vs-cooc-sel-book">${host.availableBooks.map((b) => `<option value="${b}" ${b === curBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}</select>`
      : `<select class="vs-select" id="vs-cooc-sel-group">${host.buildGroupOptgroupsHtml(curGroup)}</select>`;

    return `
      <section class="vs-card">
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${!isStrongSub ? ' is-active' : ''}" data-cooc-sub="network">Rede Semântica</button>
          <button type="button" class="vs-chip-btn${isStrongSub ? ' is-active' : ''}" data-cooc-sub="strong">Traduções Strong</button>
        </div>
        ${bibleSel}
        ${isStrongSub ? `
          <div class="vs-cooc-input-row">
            <input type="text" class="vs-cooc-input" id="vs-strong-input" value="${escapeHtml(host.strongCode)}" placeholder="Ex.: H7307, G26, G4102…" autocomplete="off" aria-label="Código Strong" />
            <button type="button" class="vs-chip-btn is-active" id="vs-cooc-btn-run">Analisar</button>
          </div>
          <div class="vs-seg-row">${STRONG_PRESETS.map((p) => `<button type="button" class="vs-chip-btn${host.strongCode.toUpperCase() === p.code ? ' is-active' : ''}" data-strong-preset="${escapeHtml(p.code)}">${escapeHtml(p.label)}</button>`).join('')}</div>
        ` : `
          <div class="vs-cooc-input-row">
            <input type="text" class="vs-cooc-input" id="vs-cooc-input" value="${escapeHtml(host.coocTerm)}" placeholder="Palavra ou grupo (ex.: graça, fé ou fé + obras)…" autocomplete="off" aria-label="Palavra ou grupo de palavras" />
            <select class="vs-select" id="vs-cooc-sel-radius" aria-label="Distância dos versículos vizinhos">
              <option value="0" ${host.coocWindowRadius === 0 ? 'selected' : ''}>Mesmo versículo</option>
              <option value="1" ${host.coocWindowRadius === 1 ? 'selected' : ''}>Até 1 versículo ao redor</option>
              <option value="2" ${host.coocWindowRadius === 2 ? 'selected' : ''}>Até 2 versículos ao redor</option>
              <option value="3" ${host.coocWindowRadius === 3 ? 'selected' : ''}>Até 3 versículos ao redor</option>
              <option value="5" ${host.coocWindowRadius === 5 ? 'selected' : ''}>Até 5 versículos ao redor</option>
            </select>
            <button type="button" class="vs-chip-btn is-active" id="vs-cooc-btn-run">Mapear</button>
          </div>
          <div class="vs-seg-row">${COOCCURRENCE_PRESETS.map((t) => `<button type="button" class="vs-chip-btn${normalizeWordKey(host.coocTerm) === normalizeWordKey(t) ? ' is-active' : ''}" data-cooc-preset="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join('')}</div>
        `}
        <div class="vs-controls-grid">
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${curScopeType === 'group' ? ' is-active' : ''}" data-cooc-scope-type="group">Conjunto</button>
            <button type="button" class="vs-chip-btn${curScopeType === 'book' ? ' is-active' : ''}" data-cooc-scope-type="book">Livro</button>
          </div>
          ${scopePicker}
        </div>
      </section>`;
  }

  function buildCoocResultsHtml() {
    if (!host.getSelectedBible()) {
      return '<section class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div></section>';
    }
    if (host.coocRunning) {
      const pct = Math.max(2, Math.min(100, Number(host.coocProgress.percent) || 0));
      return `<section class="vs-progress-box"><div style="font-weight:700;">Processando…</div><div style="font-size:13px;color:var(--text-muted);">${host.coocProgress.done} de ${host.coocProgress.total} ${host.coocProgress.total === 1 ? 'capítulo' : 'capítulos'} (${pct}%)</div><div class="vs-progress-track"><div class="vs-progress-fill" style="width:${pct}%;"></div></div><button type="button" class="vs-chip-btn" id="vs-cooc-btn-cancel">Cancelar</button></section>`;
    }
    if (host.coocError) return `<section class="vs-card"><div style="color:#c62828;font-weight:700;">${escapeHtml(host.coocError)}</div></section>`;
    if (host.coocSubMode === 'strong') {
      if (!host.currentStrongData) return '';
      const selTr = host.strongSelectedKey ? (host.currentStrongData.translations || []).find((t) => t.key === host.strongSelectedKey) || null : null;
      return `${buildStrongSummaryCardsHtml(host.currentStrongData)}<section class="vs-card"><div class="vs-card-head"><span class="vs-card-title">Traduções de ${escapeHtml(host.currentStrongData.strongCode)}</span><span style="font-size:12px;color:var(--text-muted);">até 30 formas mais frequentes; toque para ver versículos</span></div>${buildStrongTranslationsHtml(host.currentStrongData, { selectedKey: host.strongSelectedKey })}</section>${selTr ? buildStrongDetailPanelHtml(selTr, host.currentStrongData) : ''}`;
    }
    if (!host.currentCoocData) return '';
    const selN = host.coocSelectedNodeKey ? (host.currentCoocData.neighbors || []).find((n) => n.key === host.coocSelectedNodeKey) || null : null;
    return `${buildCoocSummaryCardsHtml(host.currentCoocData)}<section class="vs-card"><div class="vs-card-head"><span class="vs-card-title">Palavras que Andam Juntas</span><span style="font-size:12px;color:var(--text-muted);">até 24 conexões mais fortes</span></div>${buildCoocNetworkSvgHtml(host.currentCoocData, { selectedKey: host.coocSelectedNodeKey })}</section>${selN ? buildCoocDetailPanelHtml(selN, host.currentCoocData) : ''}`;
  }

  function renderCoocResultsOnly() {
    if (host.destroyed || host.activeHubTab !== 'cooc') return;
    const slot = host.bodyEl && host.bodyEl.querySelector('#vs-cooc-results-slot');
    if (!slot) { host.renderBody(); return; }
    slot.innerHTML = buildCoocResultsHtml();
    bindCoocResultsEvents(slot);
    host.syncHeaderSubtitle();
    host.applyPendingScrollIfAny();
  }

  function bindCoocControlsEvents(scopeRoot = host.bodyEl) {
    if (!scopeRoot) return;
    scopeRoot.querySelector('#vs-cooc-sel-bible')?.addEventListener('change', async (ev) => {
      host.selectedBiblePath = ev.target.value || '';
      host.persistStudioState();
      await host.ensureBookAndChapterOptions();
      if (!host.destroyed) { host.refreshActiveControlsUi(); runCoocOrStrongAnalysis(); }
    });
    scopeRoot.querySelectorAll('[data-cooc-sub]').forEach((btn) => btn.addEventListener('click', () => {
      const s = btn.getAttribute('data-cooc-sub') || 'network';
      if (s === host.coocSubMode) return;
      host.cancelActiveCoocRun();
      host.coocSubMode = s;
      host.coocError = '';
      host.persistStudioState();
      host.refreshActiveControlsUi();
      renderCoocResultsOnly();
      if ((s === 'network' && !host.currentCoocData) || (s === 'strong' && !host.currentStrongData)) runCoocOrStrongAnalysis();
    }));
    const coocInput = scopeRoot.querySelector('#vs-cooc-input');
    coocInput?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        host.coocTerm = coocInput.value.trim();
        host.coocSelectedNodeKey = '';
        host.persistStudioState();
        if (host.docked) host.closeTopMenus();
        runCoocOrStrongAnalysis();
      }
    });
    const strongInput = scopeRoot.querySelector('#vs-strong-input');
    strongInput?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        host.strongCode = strongInput.value.trim().toUpperCase();
        host.strongSelectedKey = '';
        host.persistStudioState();
        if (host.docked) host.closeTopMenus();
        runCoocOrStrongAnalysis();
      }
    });
    scopeRoot.querySelector('#vs-cooc-sel-radius')?.addEventListener('change', (ev) => {
      host.coocWindowRadius = Number(ev.target.value) || 0;
      host.coocSelectedNodeKey = '';
      host.persistStudioState();
      runCoocOrStrongAnalysis();
    });
    scopeRoot.querySelectorAll('[data-cooc-preset]').forEach((btn) => btn.addEventListener('click', () => {
      host.coocTerm = btn.getAttribute('data-cooc-preset') || 'graça';
      host.coocSelectedNodeKey = '';
      host.persistStudioState();
      if (host.docked) host.closeTopMenus();
      else host.renderBody();
      runCoocOrStrongAnalysis();
    }));
    scopeRoot.querySelectorAll('[data-strong-preset]').forEach((btn) => btn.addEventListener('click', () => {
      host.strongCode = btn.getAttribute('data-strong-preset') || 'G5485';
      host.strongSelectedKey = '';
      host.persistStudioState();
      if (host.docked) host.closeTopMenus();
      else host.renderBody();
      runCoocOrStrongAnalysis();
    }));
    scopeRoot.querySelectorAll('[data-cooc-scope-type]').forEach((btn) => btn.addEventListener('click', () => {
      const t = btn.getAttribute('data-cooc-scope-type') || 'group';
      if (host.coocSubMode === 'strong') host.strongScopeType = t; else host.coocScopeType = t;
      host.persistStudioState();
      host.refreshActiveControlsUi();
    }));
    scopeRoot.querySelector('#vs-cooc-sel-book')?.addEventListener('change', (ev) => {
      const b = Number(ev.target.value) || 1;
      if (host.coocSubMode === 'strong') host.strongBook = b; else host.coocBook = b;
      host.persistStudioState();
      host.syncUnifiedTopbar();
      runCoocOrStrongAnalysis();
    });
    scopeRoot.querySelector('#vs-cooc-sel-group')?.addEventListener('change', (ev) => {
      const g = ev.target.value || 'nt';
      if (host.coocSubMode === 'strong') host.strongGroup = g; else host.coocGroup = g;
      host.persistStudioState();
      host.syncUnifiedTopbar();
      runCoocOrStrongAnalysis();
    });
    scopeRoot.querySelector('#vs-cooc-btn-run')?.addEventListener('click', () => {
      if (host.coocSubMode === 'strong') { if (strongInput) host.strongCode = strongInput.value.trim().toUpperCase(); host.strongSelectedKey = ''; }
      else { if (coocInput) host.coocTerm = coocInput.value.trim(); host.coocSelectedNodeKey = ''; }
      host.persistStudioState();
      if (host.docked) host.closeTopMenus();
      runCoocOrStrongAnalysis();
    });
  }

  function bindCoocResultsEvents(container) {
    if (!container) return;
    container.onclick = (ev) => {
      if (ev.target.closest('#vs-cooc-btn-cancel')) {
        host.cancelActiveCoocRun();
        host.coocError = 'Análise interrompida.';
        renderCoocResultsOnly();
        return;
      }
      const nodeEl = ev.target.closest('[data-cooc-node]');
      if (nodeEl) {
        const k = nodeEl.getAttribute('data-cooc-node') || '';
        host.coocSelectedNodeKey = host.coocSelectedNodeKey === k ? '' : k;
        renderCoocResultsOnly();
        return;
      }
      if (ev.target.closest('#vs-cooc-close-detail')) {
        host.coocSelectedNodeKey = '';
        renderCoocResultsOnly();
        return;
      }
      const recenterBtn = ev.target.closest('[data-cooc-recenter]');
      if (recenterBtn) {
        host.coocTerm = recenterBtn.getAttribute('data-cooc-recenter') || '';
        host.coocSelectedNodeKey = '';
        host.persistStudioState();
        host.refreshActiveControlsUi();
        runCoocOrStrongAnalysis();
        return;
      }
      const strongBtn = ev.target.closest('[data-strong-word]');
      if (strongBtn) {
        const k = strongBtn.getAttribute('data-strong-word') || '';
        host.strongSelectedKey = host.strongSelectedKey === k ? '' : k;
        renderCoocResultsOnly();
        return;
      }
      if (ev.target.closest('#vs-strong-close-detail')) {
        host.strongSelectedKey = '';
        renderCoocResultsOnly();
        return;
      }
      const dictBtn = ev.target.closest('[data-cooc-dict]');
      if (dictBtn) {
        const term = dictBtn.getAttribute('data-cooc-dict') || '';
        const isStrongHint = dictBtn.getAttribute('data-cooc-dict-strong') === '1';
        host.lookupFromPlugin(term, { moduleHint: isStrongHint ? 'strong' : '' });
        return;
      }
      const jumpBtn = ev.target.closest('[data-cooc-jump]');
      if (jumpBtn) {
        const [book, chapter, verse] = (jumpBtn.getAttribute('data-cooc-jump') || '').split(':').map(Number);
        host.navigateFromPlugin({ book, chapter, verse });
      }
    };
  }

  async function runCoocOrStrongAnalysis() {
    const bible = host.getSelectedBible();
    if (!bible || host.destroyed) return;
    host.cancelActiveCoocRun();
    const seq = ++host.coocRunSeq;
    host.coocAbortController = new AbortController();
    host.coocRunning = true; host.coocError = ''; host.coocProgress = { done: 0, total: 1, percent: 0, scopeLabel: '' };
    renderCoocResultsOnly();
    try {
      if (host.coocSubMode === 'strong') {
        const data = await analyzeStrongTranslations({
          bible, strongCode: host.strongCode,
          scope: host.strongScopeType === 'book' ? { type: 'book', book: host.strongBook } : { type: 'group', groupId: host.strongGroup },
          signal: host.coocAbortController.signal,
          onProgress: (p) => { if (!host.destroyed && seq === host.coocRunSeq) { host.coocProgress = p; renderCoocResultsOnly(); } }
        });
        if (host.destroyed || seq !== host.coocRunSeq) return;
        host.coocRunning = false; host.coocAbortController = null; host.currentStrongData = data; renderCoocResultsOnly();
      } else {
        const data = await analyzeWordCooccurrence({
          bible, term: host.coocTerm,
          scope: host.coocScopeType === 'book' ? { type: 'book', book: host.coocBook } : { type: 'group', groupId: host.coocGroup },
          windowRadius: host.coocWindowRadius, filterStopwords: true, thematicFocus: true, maxNeighbors: 24,
          signal: host.coocAbortController.signal,
          onProgress: (p) => { if (!host.destroyed && seq === host.coocRunSeq) { host.coocProgress = p; renderCoocResultsOnly(); } }
        });
        if (host.destroyed || seq !== host.coocRunSeq) return;
        host.coocRunning = false; host.coocAbortController = null; host.currentCoocData = data; renderCoocResultsOnly();
      }
    } catch (err) {
      if (host.destroyed || seq !== host.coocRunSeq) return;
      host.coocRunning = false; host.coocAbortController = null;
      if (err && err.message === 'Análise cancelada.') return;
      host.coocError = err && err.message ? err.message : 'Erro ao processar conexões.';
      renderCoocResultsOnly();
    }
  }

  function mount() {
      host.bodyEl.innerHTML = `${host.docked ? '' : buildCoocControlsHtml()}<div id="vs-cooc-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildCoocResultsHtml()}</div>`;
      if (!host.docked) bindCoocControlsEvents(host.bodyEl);
      bindCoocResultsEvents(host.bodyEl.querySelector('#vs-cooc-results-slot'));
      return;
        
  }

  return {
    buildCoocControlsHtml,
    buildCoocResultsHtml,
    renderCoocResultsOnly,
    bindCoocControlsEvents,
    bindCoocResultsEvents,
    runCoocOrStrongAnalysis,
    mount,
    cleanup: () => host.cancelActiveCoocRun(),
    registerTopControls: (provider) => host.createPluginTopControlsBridge('cooc').registerTopControls(provider),
    syncTopControls: (opts) => host.createPluginTopControlsBridge('cooc').syncTopControls(opts)
  };
}

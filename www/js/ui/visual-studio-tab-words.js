/**
 * Aba embutida "Palavras & Nuvem" do Estúdio Visual como plugin próprio (lote A24b).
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
import { EVENTS, eventBus } from '../core/events.js';
import { CANON_BOOK_GROUPS, analyzeBibleTextScope, getBookShortAbbr, normalizeWordKey } from '../formats/analytics-service.js';
import { normalizeCloudPalette, normalizeCloudScale } from './visual-studio-cloud-styles.js';
import { buildBarChartHtml, buildKpiSummaryHtml, buildWordCloudHtml, buildWordDetailPanelHtml, buildWordsTableHtml, escapeHtml } from './visual-studio-renderers.js';

export function createWordsTab(host) {
  function buildGroupOptgroupsHtml(selectedId) {
    const byCategory = new Map();
    for (const g of CANON_BOOK_GROUPS) {
      if (!byCategory.has(g.category)) byCategory.set(g.category, []);
      byCategory.get(g.category).push(g);
    }
    return Array.from(byCategory.entries()).map(([cat, list]) => `
      <optgroup label="${escapeHtml(cat)}">
        ${list.map((g) => `<option value="${escapeHtml(g.id)}" ${g.id === selectedId ? 'selected' : ''}>${escapeHtml(g.label)}</option>`).join('')}
      </optgroup>
    `).join('');
  }

  function buildScopeControlsHtml() {
    const bible = host.getSelectedBible();
    if (!bible) return '<div class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div></div>';

    let scopeInputHtml = '';
    if (host.scopeType === 'chapter') {
      scopeInputHtml = `
        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-sel-book">${host.availableBooks.map((b) => `<option value="${b}" ${b === host.selectedBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}</select>
          <select class="vs-select vs-select--compact" id="vs-sel-chapter">${host.availableChapters.map((c) => `<option value="${c}" ${c === host.selectedChapter ? 'selected' : ''}>Capítulo ${c}</option>`).join('')}</select>
        </div>`;
    } else if (host.scopeType === 'book') {
      scopeInputHtml = `<div class="vs-controls-grid"><select class="vs-select" id="vs-sel-book">${host.availableBooks.map((b) => `<option value="${b}" ${b === host.selectedBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}</select></div>`;
    } else if (host.scopeType === 'group') {
      scopeInputHtml = `<div class="vs-controls-grid"><select class="vs-select" id="vs-sel-group">${buildGroupOptgroupsHtml(host.selectedGroupId)}</select></div>`;
    } else if (host.scopeType === 'custom') {
      const otBooks = host.availableBooks.filter((b) => b <= 39);
      const ntBooks = host.availableBooks.filter((b) => b >= 40);
      scopeInputHtml = `
        <div class="vs-custom-books-box">
          <div class="vs-seg-row" style="justify-content:space-between;">
            <span style="font-size:13px;font-weight:700;">Livros selecionados: ${host.customBooks.size}</span>
            <div class="vs-seg-row">
              <button type="button" class="vs-chip-btn" data-vs-preset="gospels">Evangelhos</button>
              <button type="button" class="vs-chip-btn" data-vs-preset="pauline">Paulinas</button>
              <button type="button" class="vs-chip-btn" data-vs-preset="clear">Limpar</button>
              <button type="button" class="vs-chip-btn is-active" id="vs-btn-run-custom" ${host.customBooks.size ? '' : 'disabled'}>Analisar (${host.customBooks.size})</button>
            </div>
          </div>
          ${otBooks.length ? `<div class="vs-custom-group-title">Antigo Testamento</div><div class="vs-book-pills-grid">${otBooks.map((b) => `<button type="button" class="vs-book-pill${host.customBooks.has(b) ? ' is-picked' : ''}" data-vs-pick-book="${b}">${escapeHtml(getBookShortAbbr(b))}</button>`).join('')}</div>` : ''}
          ${ntBooks.length ? `<div class="vs-custom-group-title">Novo Testamento</div><div class="vs-book-pills-grid">${ntBooks.map((b) => `<button type="button" class="vs-book-pill${host.customBooks.has(b) ? ' is-picked' : ''}" data-vs-pick-book="${b}">${escapeHtml(getBookShortAbbr(b))}</button>`).join('')}</div>` : ''}
        </div>`;
    }

    const bibleSelectHtml = host.bibles.length > 1
      ? `<label style="display:flex;flex-direction:column;gap:4px;"><span style="font-size:12px;font-weight:700;color:var(--text-muted);">Bíblia analisada</span><select class="vs-select" id="vs-sel-bible" style="width:100%;">${host.bibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === bible.path ? 'selected' : ''}>${escapeHtml(host.getPreferredBibleLabel(b))}${b.hasStrongs ? ' (Strong)' : ''}</option>`).join('')}</select></label>`
      : '';

    const excludedHtml = host.customExcluded.length
      ? `<div class="vs-excluded-bar"><span>Ocultadas:</span>${host.customExcluded.map((k) => `<button type="button" class="vs-excluded-pill" data-vs-restore-word="${escapeHtml(k)}">&times; ${escapeHtml(k)}</button>`).join('')}<button type="button" class="vs-chip-btn" id="vs-btn-restore-all">Restaurar todas</button></div>`
      : '';

    return `
      <section class="vs-card">
        <div class="vs-card-head"><span class="vs-card-title">Escopo da Análise</span></div>
        ${bibleSelectHtml}
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${host.scopeType === 'chapter' ? ' is-active' : ''}" data-vs-scope="chapter">Capítulo</button>
          <button type="button" class="vs-chip-btn${host.scopeType === 'book' ? ' is-active' : ''}" data-vs-scope="book">Livro</button>
          <button type="button" class="vs-chip-btn${host.scopeType === 'group' ? ' is-active' : ''}" data-vs-scope="group">Conjunto de livros</button>
          <button type="button" class="vs-chip-btn${host.scopeType === 'custom' ? ' is-active' : ''}" data-vs-scope="custom">Seleção livre</button>
        </div>
        ${scopeInputHtml}
        <div class="vs-seg-row" style="gap:10px;align-items:center;">
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;cursor:pointer;min-height:36px;">
            <input type="checkbox" class="cfg-switch" id="vs-chk-stopwords" ${host.filterStopwords ? 'checked' : ''} ${host.analysisMode === 'strong' ? 'disabled' : ''} />
            <span>Filtrar palavras vazias</span>
          </label>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;cursor:pointer;min-height:36px;${!host.filterStopwords || host.analysisMode === 'strong' ? 'opacity:0.55;' : ''}">
            <input type="checkbox" class="cfg-switch" id="vs-chk-thematic" ${host.thematicFocus ? 'checked' : ''} ${!host.filterStopwords || host.analysisMode === 'strong' ? 'disabled' : ''} />
            <span>Foco temático</span>
          </label>
          <button type="button" class="vs-chip-btn${host.analysisMode === 'strong' ? ' is-active' : ''}" id="vs-btn-toggle-strong">${host.analysisMode === 'strong' ? 'Modo Strong (ativo)' : 'Modo Strong'}</button>
          <select class="vs-select vs-select--compact" id="vs-sel-limit"><option value="40" ${host.maxWords === 40 ? 'selected' : ''}>Top 40</option><option value="75" ${host.maxWords === 75 ? 'selected' : ''}>Top 75</option><option value="120" ${host.maxWords === 120 ? 'selected' : ''}>Top 120</option></select>
        </div>
        ${excludedHtml}
      </section>`;
  }

  function buildResultsSectionHtml() {
    if (!host.getSelectedBible()) {
      return '<section class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div><p style="margin:0;color:var(--text-muted);">Adicione uma Bíblia em Configurações → Fontes para analisar o texto.</p></section>';
    }
    if (host.isRunning) {
      const pct = Math.max(2, Math.min(100, Number(host.progressInfo.percent) || 0));
      return `<section class="vs-progress-box"><div style="font-size:14.5px;font-weight:700;">Analisando ${escapeHtml(host.progressInfo.scopeLabel || 'passagem')}…</div><div style="font-size:13px;color:var(--text-muted);">${host.progressInfo.done} de ${host.progressInfo.total} ${host.progressInfo.total === 1 ? 'capítulo' : 'capítulos'} (${pct}%)</div><div class="vs-progress-track"><div class="vs-progress-fill" style="width:${pct}%;"></div></div><button type="button" class="vs-chip-btn" id="vs-btn-cancel-run">Cancelar</button></section>`;
    }
    if (host.lastError) return `<section class="vs-card"><div style="font-size:14px;font-weight:700;color:#c62828;">${escapeHtml(host.lastError)}</div></section>`;
    if (!host.currentAnalysis) return '';

    if (!host.currentAnalysis.words.length && host.currentAnalysis.mode === 'strong') {
      return `${buildKpiSummaryHtml(host.currentAnalysis)}<section class="vs-card"><div class="vs-card-title">Sem códigos Strong nesta tradução</div><p style="margin:0;color:var(--text-muted);">Escolha uma tradução com Strong nos controles acima ou desative o Modo Strong.</p></section>`;
    }

    const selectedWordObj = host.selectedWordKey ? host.currentAnalysis.words.find((w) => w.key === host.selectedWordKey) || null : null;
    const vizHtml = host.viewMode === 'bars'
      ? buildBarChartHtml(host.currentAnalysis, { selectedKey: host.selectedWordKey, visibleLimit: Math.min(host.maxWords, 60) })
      : (host.viewMode === 'table'
          ? buildWordsTableHtml(host.currentAnalysis, { selectedKey: host.selectedWordKey, visibleLimit: host.maxWords })
          : buildWordCloudHtml(host.currentAnalysis, {
              selectedKey: host.selectedWordKey,
              layoutMode: host.cloudLayout,
              showCounts: host.showCloudCounts,
              visibleLimit: host.maxWords,
              colorPalette: host.cloudPalette,
              sizeScale: host.cloudScale
            }));

    const cloudExtraHtml = host.viewMode === 'cloud'
      ? `
        <div class="vs-seg-row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div style="display:inline-flex;align-items:center;gap:7px;flex-wrap:wrap;">
            <span style="font-size:12px;color:var(--text-muted);font-weight:700;">Ordem:</span>
            <div class="cfg-segmented">
              <button type="button" class="cfg-seg-btn${host.cloudLayout === 'center' ? ' is-active' : ''}" data-vs-layout="center">Centro</button>
              <button type="button" class="cfg-seg-btn${host.cloudLayout === 'rank' ? ' is-active' : ''}" data-vs-layout="rank">Frequência</button>
              <button type="button" class="cfg-seg-btn${host.cloudLayout === 'alpha' ? ' is-active' : ''}" data-vs-layout="alpha">A–Z</button>
            </div>
          </div>
          <div style="display:inline-flex;align-items:center;gap:10px;">
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;cursor:pointer;">
              <span>Números</span>
              <input type="checkbox" class="cfg-switch" id="vs-chk-counts" ${host.showCloudCounts ? 'checked' : ''} />
            </label>
            <button type="button" class="vs-chip-btn" id="vs-btn-copy-top20" title="Copiar as 20 palavras mais frequentes">Copiar Top 20</button>
          </div>
        </div>
      `
      : `
        <div class="vs-seg-row" style="justify-content:flex-end;">
          <button type="button" class="vs-chip-btn" id="vs-btn-copy-top20" title="Copiar as 20 palavras mais frequentes">Copiar Top 20</button>
        </div>
      `;

    const shownCount = Math.min(
      host.currentAnalysis.words.length,
      host.viewMode === 'bars' ? Math.min(host.maxWords, 60) : host.maxWords
    );
    const uniqueCount = Number(host.currentAnalysis.uniqueCount) || host.currentAnalysis.words.length;
    return `
      ${buildKpiSummaryHtml(host.currentAnalysis)}
      <section class="vs-card" id="vs-viz-card">
        <div class="vs-card-head">
          <span class="vs-card-title">${host.viewMode === 'cloud' ? 'Nuvem de Palavras' : (host.viewMode === 'bars' ? 'Gráfico de Frequência' : 'Tabela de Frequência')} <span style="font-size:12.5px;font-weight:600;color:var(--text-muted);">(${shownCount} ${shownCount === 1 ? 'palavra' : 'palavras'} mais frequentes de ${uniqueCount.toLocaleString('pt-BR')})</span></span>
          <div class="cfg-segmented">
            <button type="button" class="cfg-seg-btn${host.viewMode === 'cloud' ? ' is-active' : ''}" data-vs-view="cloud">Nuvem</button>
            <button type="button" class="cfg-seg-btn${host.viewMode === 'bars' ? ' is-active' : ''}" data-vs-view="bars">Barras</button>
            <button type="button" class="cfg-seg-btn${host.viewMode === 'table' ? ' is-active' : ''}" data-vs-view="table">Tabela</button>
          </div>
        </div>
        ${cloudExtraHtml}
        <div id="vs-viz-stage">${vizHtml}</div>
      </section>
      <div id="vs-detail-slot">${selectedWordObj ? buildWordDetailPanelHtml(selectedWordObj, host.currentAnalysis) : ''}</div>`;
  }

  function renderResultsOnly() {
    if (host.destroyed || host.activeHubTab !== 'words') return;
    const slot = host.bodyEl && host.bodyEl.querySelector('#vs-results-slot');
    if (!slot) { host.renderBody(); return; }
    slot.innerHTML = buildResultsSectionHtml();
    bindResultsEvents(slot);
    host.syncHeaderSubtitle();
    host.applyPendingScrollIfAny();
  }

  function bindControlsEvents(scopeRoot = host.bodyEl) {
    if (!scopeRoot) return;
    scopeRoot.querySelector('#vs-sel-bible')?.addEventListener('change', async (ev) => {
      host.selectedBiblePath = ev.target.value || '';
      host.selectedWordKey = '';
      host.persistStudioState();
      await host.ensureBookAndChapterOptions();
      if (!host.destroyed) { host.refreshActiveControlsUi(); runAnalysis(); }
    });
    scopeRoot.querySelectorAll('[data-vs-scope]').forEach((btn) => btn.addEventListener('click', async () => {
      const s = btn.getAttribute('data-vs-scope') || 'book';
      if (s === host.scopeType) return;
      host.scopeType = s;
      host.selectedWordKey = '';
      host.persistStudioState();
      await host.ensureBookAndChapterOptions();
      if (!host.destroyed) {
        host.refreshActiveControlsUi();
        if (host.scopeType !== 'custom' || host.customBooks.size > 0) runAnalysis();
      }
    }));
    scopeRoot.querySelector('#vs-sel-book')?.addEventListener('change', async (ev) => {
      host.selectedBook = Number(ev.target.value) || 1;
      host.selectedWordKey = '';
      host.persistStudioState();
      if (host.scopeType === 'chapter') {
        host.availableChapters = await host.loadAvailableChaptersForBook(host.getSelectedBible(), host.selectedBook);
        if (!host.destroyed) {
          host.selectedChapter = host.availableChapters[0] || 1;
          host.refreshActiveControlsUi();
        }
      } else {
        host.syncUnifiedTopbar();
      }
      runAnalysis();
    });
    scopeRoot.querySelector('#vs-sel-chapter')?.addEventListener('change', (ev) => {
      host.selectedChapter = Number(ev.target.value) || 1;
      host.selectedWordKey = '';
      host.persistStudioState();
      host.syncUnifiedTopbar();
      runAnalysis();
    });
    scopeRoot.querySelector('#vs-sel-group')?.addEventListener('change', (ev) => {
      host.selectedGroupId = ev.target.value || 'gospels';
      host.selectedWordKey = '';
      host.persistStudioState();
      host.syncUnifiedTopbar();
      runAnalysis();
    });
    scopeRoot.querySelectorAll('[data-vs-pick-book]').forEach((btn) => btn.addEventListener('click', () => {
      const b = Number(btn.getAttribute('data-vs-pick-book')) || 0;
      if (host.customBooks.has(b)) host.customBooks.delete(b); else host.customBooks.add(b);
      host.refreshActiveControlsUi();
    }));
    scopeRoot.querySelectorAll('[data-vs-preset]').forEach((btn) => btn.addEventListener('click', () => {
      const p = btn.getAttribute('data-vs-preset');
      const availSet = new Set(host.availableBooks);
      if (p === 'clear') host.customBooks = new Set();
      else if (p === 'gospels') host.customBooks = new Set([40, 41, 42, 43].filter((b) => availSet.has(b)));
      else if (p === 'pauline') host.customBooks = new Set(Array.from({ length: 13 }, (_, i) => 45 + i).filter((b) => availSet.has(b)));
      host.refreshActiveControlsUi();
    }));
    scopeRoot.querySelector('#vs-btn-run-custom')?.addEventListener('click', () => {
      if (!host.customBooks.size) { eventBus.emit(EVENTS.TOAST, 'Selecione pelo menos um livro.'); return; }
      host.selectedWordKey = '';
      if (host.docked) host.closeTopMenus();
      runAnalysis();
    });
    scopeRoot.querySelector('#vs-chk-stopwords')?.addEventListener('change', (ev) => {
      host.filterStopwords = Boolean(ev.target.checked);
      host.selectedWordKey = '';
      host.persistStudioState();
      host.refreshActiveControlsUi();
      runAnalysis();
    });
    scopeRoot.querySelector('#vs-chk-thematic')?.addEventListener('change', (ev) => {
      host.thematicFocus = Boolean(ev.target.checked);
      host.selectedWordKey = '';
      host.persistStudioState();
      host.refreshActiveControlsUi();
      runAnalysis();
    });
    scopeRoot.querySelector('#vs-btn-toggle-strong')?.addEventListener('click', () => {
      host.analysisMode = host.analysisMode === 'strong' ? 'words' : 'strong';
      host.selectedWordKey = '';
      host.persistStudioState();
      host.refreshActiveControlsUi();
      runAnalysis();
    });
    scopeRoot.querySelector('#vs-sel-limit')?.addEventListener('change', (ev) => {
      host.maxWords = Number(ev.target.value) || 75;
      host.persistStudioState();
      if (host.currentAnalysis && host.currentAnalysis.words.length >= host.maxWords) renderResultsOnly();
      else runAnalysis();
    });
    scopeRoot.querySelectorAll('[data-vs-restore-word]').forEach((btn) => btn.addEventListener('click', () => {
      host.customExcluded = host.customExcluded.filter((x) => x !== btn.getAttribute('data-vs-restore-word'));
      host.refreshActiveControlsUi();
      runAnalysis();
    }));
    scopeRoot.querySelector('#vs-btn-restore-all')?.addEventListener('click', () => {
      host.customExcluded = [];
      host.refreshActiveControlsUi();
      runAnalysis();
    });
  }

  function applyCloudPalette(next) {
    const safe = normalizeCloudPalette(next);
    if (safe === host.cloudPalette) return;
    host.cloudPalette = safe;
    host.persistStudioState();
    renderResultsOnly();
  }

  function applyCloudScale(next) {
    const safe = normalizeCloudScale(next);
    if (safe === host.cloudScale) return;
    host.cloudScale = safe;
    host.persistStudioState();
    renderResultsOnly();
  }

  function bindResultsEvents(container) {
    container?.querySelector('#vs-btn-cancel-run')?.addEventListener('click', () => { host.cancelActiveWordsRun(); host.lastError = 'Análise interrompida.'; renderResultsOnly(); });
    container?.querySelectorAll('[data-vs-view]').forEach((btn) => btn.addEventListener('click', () => { const v = btn.getAttribute('data-vs-view') || 'cloud'; if (v !== host.viewMode) { host.viewMode = v; host.persistStudioState(); renderResultsOnly(); } }));
    container?.querySelectorAll('[data-vs-layout]').forEach((btn) => btn.addEventListener('click', () => { const l = btn.getAttribute('data-vs-layout') || 'center'; if (l !== host.cloudLayout) { host.cloudLayout = l; host.persistStudioState(); renderResultsOnly(); } }));
    container?.querySelector('#vs-chk-counts')?.addEventListener('change', (ev) => { host.showCloudCounts = Boolean(ev.target.checked); host.persistStudioState(); renderResultsOnly(); });
    container?.querySelector('#vs-btn-copy-top20')?.addEventListener('click', async () => {
      const words = Array.isArray(host.currentAnalysis?.words) ? host.currentAnalysis.words.slice(0, 20) : [];
      if (!words.length) return;
      const scopeTxt = host.currentAnalysis?.scopeLabel || 'Escopo atual';
      const lines = [
        `Top ${words.length} palavras — ${scopeTxt}`,
        ...words.map((w, idx) => `${idx + 1}. ${w.display || w.word || ''} — ${Number(w.count || 0).toLocaleString('pt-BR')}× (${Number(w.verseCount || 0).toLocaleString('pt-BR')} vers.)`)
      ];
      try {
        await navigator.clipboard.writeText(lines.join('\n'));
        eventBus.emit(EVENTS.TOAST, `Top ${words.length} palavras copiadas.`);
      } catch (_) {
        eventBus.emit(EVENTS.TOAST, 'Não foi possível copiar para a área de transferência.');
      }
    });
    container?.querySelector('#vs-viz-stage')?.addEventListener('click', (ev) => {
      const target = ev.target.closest('[data-vs-word]');
      if (!target) return;
      const k = target.getAttribute('data-vs-word') || '';
      host.selectedWordKey = host.selectedWordKey === k ? '' : k; renderResultsOnly();
    });
    container?.querySelector('#vs-btn-close-detail')?.addEventListener('click', () => { host.selectedWordKey = ''; renderResultsOnly(); });
    container?.querySelector('#vs-btn-hide-word')?.addEventListener('click', (ev) => {
      const norm = normalizeWordKey(ev.currentTarget.getAttribute('data-hide-word') || '');
      if (norm && !host.customExcluded.includes(norm)) host.customExcluded = [...host.customExcluded, norm];
      host.selectedWordKey = '';
      host.refreshActiveControlsUi();
      runAnalysis();
    });
    container?.querySelector('#vs-btn-lookup-dict')?.addEventListener('click', (ev) => {
      const term = ev.currentTarget.getAttribute('data-lookup-term') || '';
      const isStrong = Boolean(host.currentAnalysis && host.currentAnalysis.mode === 'strong');
      host.lookupFromPlugin(term, { moduleHint: isStrong ? 'strong' : '' });
    });
    container?.querySelectorAll('[data-vs-jump]').forEach((btn) => btn.addEventListener('click', () => {
      const [book, chapter, verse] = (btn.getAttribute('data-vs-jump') || '').split(':').map(Number);
      host.navigateFromPlugin({ book, chapter, verse });
    }));
  }

  async function runAnalysis() {
    const bible = host.getSelectedBible();
    if (!bible || host.destroyed) return;
    if (host.scopeType === 'custom' && host.customBooks.size === 0) { host.lastError = 'Selecione ao menos um livro.'; host.currentAnalysis = null; renderResultsOnly(); return; }
    host.cancelActiveWordsRun();
    const seq = ++host.runSeq;
    host.abortController = new AbortController();
    host.isRunning = true; host.lastError = ''; host.progressInfo = { done: 0, total: 1, percent: 0, scopeLabel: '' };
    renderResultsOnly();
    try {
      const result = await analyzeBibleTextScope({
        bible,
        scope: { type: host.scopeType, book: host.selectedBook, chapter: host.selectedChapter, groupId: host.selectedGroupId, books: Array.from(host.customBooks) },
        mode: host.analysisMode, filterStopwords: host.filterStopwords, thematicFocus: host.thematicFocus, minLength: 2, maxWords: Math.max(host.maxWords, 120),
        customExcluded: host.customExcluded, signal: host.abortController.signal,
        onProgress: (prog) => { if (!host.destroyed && seq === host.runSeq) { host.progressInfo = prog; renderResultsOnly(); } }
      });
      if (host.destroyed || seq !== host.runSeq) return;
      host.isRunning = false; host.abortController = null; host.currentAnalysis = result;
      if (host.selectedWordKey && !result.words.some((w) => w.key === host.selectedWordKey)) host.selectedWordKey = '';
      renderResultsOnly();
    } catch (err) {
      if (host.destroyed || seq !== host.runSeq) return;
      host.isRunning = false; host.abortController = null;
      if (err && err.message === 'Análise cancelada.') return;
      host.lastError = err && err.message ? err.message : 'Erro ao analisar o texto.';
      renderResultsOnly();
    }
  }

  function mount() {
    host.bodyEl.innerHTML = `${host.docked ? '' : buildScopeControlsHtml()}<div id="vs-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildResultsSectionHtml()}</div>`;
    if (!host.docked) bindControlsEvents(host.bodyEl);
    bindResultsEvents(host.bodyEl.querySelector('#vs-results-slot'));

    
  }

  return {
    buildGroupOptgroupsHtml,
    buildScopeControlsHtml,
    buildResultsSectionHtml,
    renderResultsOnly,
    bindControlsEvents,
    applyCloudPalette,
    applyCloudScale,
    bindResultsEvents,
    runAnalysis,
    mount,
    cleanup: () => host.cancelActiveWordsRun(),
    registerTopControls: (provider) => host.createPluginTopControlsBridge('words').registerTopControls(provider),
    syncTopControls: (opts) => host.createPluginTopControlsBridge('words').syncTopControls(opts)
  };
}

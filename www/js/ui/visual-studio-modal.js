import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import { getBookName } from '../core/canon.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import {
  CANON_BOOK_GROUPS,
  analyzeBibleTextScope,
  getBookShortAbbr,
  normalizeWordKey
} from '../formats/analytics-service.js';
import { buildCrossRefArcsData } from '../formats/xref-analytics.js';
import {
  escapeHtml,
  ensureVisualStudioStyles,
  buildKpiSummaryHtml,
  buildWordCloudHtml,
  buildBarChartHtml,
  buildWordsTableHtml,
  buildWordDetailPanelHtml,
  buildRoadmapTabHtml
} from './visual-studio-renderers.js';
import {
  CANON_CHAPTER_COUNTS,
  ensureVisualArcsStyles,
  buildArcsSummaryCardsHtml,
  buildArcsDiagramSvgHtml,
  buildTopConnectionsListHtml
} from './visual-studio-arcs.js';

let activeModalClose = null;

function getPreferredBibleLabel(bible) {
  if (!bible) return 'Sem Bíblia';
  const sortBy = store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
  return sortBy === 'title'
    ? (bible.title || bible.abbr || bible.fileName || 'Bíblia')
    : (bible.abbr || bible.title || bible.fileName || 'Bíblia');
}

async function loadAvailableBooksForBible(bible) {
  if (!bible) return [];
  const cached = store.getCachedBooks(bible.path);
  if (Array.isArray(cached) && cached.length) return cached;
  const adapter = getAdapterForModule(bible);
  if (!adapter) return [];
  try {
    const books = await adapter.getAvailableBooks(bible.path);
    if (Array.isArray(books) && books.length) {
      store.setCachedBooks(bible.path, books);
    }
    return Array.isArray(books) ? books : [];
  } catch (err) {
    return [];
  }
}

async function loadAvailableChaptersForBook(bible, bookId) {
  if (!bible || !bookId) return [1];
  const cached = store.getCachedChapters(bible.path, bookId);
  if (Array.isArray(cached) && cached.length) return cached;
  const adapter = getAdapterForModule(bible);
  if (!adapter) return [1];
  try {
    const chapters = await adapter.getChaptersForBook(bible.path, bookId);
    if (Array.isArray(chapters) && chapters.length) {
      store.setCachedChapters(bible.path, bookId, chapters);
    }
    return Array.isArray(chapters) && chapters.length ? chapters : [1];
  } catch (err) {
    return [1];
  }
}

export function closeVisualStudioModal() {
  if (typeof activeModalClose === 'function') {
    const fn = activeModalClose;
    activeModalClose = null;
    fn();
  }
}

export function openVisualStudioModal({
  initialTab = 'words',
  initialScopeType = 'book',
  initialBook = 0,
  initialChapter = 0,
  initialGroupId = 'gospels',
  onNavigateVerse = null,
  onLookupDictionary = null
} = {}) {
  closeVisualStudioModal();
  ensureVisualStudioStyles();
  ensureVisualArcsStyles();

  const curState = store.getState();
  const bibles = store.getBibles();
  const defaultBible = store.getActiveBible() || bibles[0] || null;

  let activeHubTab = ['words', 'arcs', 'roadmap'].includes(initialTab) ? initialTab : 'words';
  let selectedBiblePath = defaultBible ? defaultBible.path : '';
  let scopeType = ['chapter', 'book', 'group', 'custom'].includes(initialScopeType)
    ? initialScopeType
    : 'book';
  let selectedBook = Number(initialBook) || Number(curState.book) || 1;
  let selectedChapter = Number(initialChapter) || Number(curState.chapter) || 1;
  let selectedGroupId = initialGroupId || 'gospels';
  let customBooks = new Set([selectedBook]);

  let availableBooks = [];
  let availableChapters = [selectedChapter];

  // Estado da aba Palavras & Nuvem
  let analysisMode = 'words'; // 'words' | 'strong'
  let filterStopwords = true;
  let thematicFocus = true;
  let maxWords = 75;
  let customExcluded = [];
  let viewMode = 'cloud'; // 'cloud' | 'bars' | 'table'
  let cloudLayout = 'center'; // 'center' | 'rank' | 'alpha'
  let showCloudCounts = true;
  let selectedWordKey = '';

  let isRunning = false;
  let progressInfo = { done: 0, total: 1, percent: 0, scopeLabel: '' };
  let lastError = '';
  let currentAnalysis = null;
  let abortController = null;
  let runSeq = 0;

  // Estado da aba Arcos de Referências Cruzadas
  let arcsFocusBook = Number(initialBook) || Number(curState.book) || 0; // 0 = Toda a Bíblia
  let arcsFocusChapter = 0; // 0 = Livro inteiro
  let arcsFilterMode = 'all'; // 'all' | 'cross' | 'ot' | 'nt'
  let arcsColorMode = 'spectrum'; // 'spectrum' | 'testament'
  let arcsMaxLimit = 300;

  let arcsRunning = false;
  let arcsProgress = { done: 0, total: 66, percent: 0 };
  let arcsError = '';
  let currentArcsData = null;
  let arcsAbortController = null;
  let arcsRunSeq = 0;

  let destroyed = false;

  const overlay = document.createElement('div');
  overlay.id = 'visual-studio-overlay';
  overlay.className = 'vs-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Estúdio Visual Bíblico');
  overlay.setAttribute('data-bref-skip', '1');

  overlay.innerHTML = `
    <header class="vs-header">
      <div class="vs-header-left">
        <button type="button" class="vs-back-btn" id="vs-btn-close" aria-label="Fechar Estúdio Visual">&lsaquo;</button>
        <div class="vs-title-wrap">
          <div class="vs-title">Estúdio Visual</div>
          <div class="vs-subtitle" id="vs-header-subtitle">Análise lexical e infográficos bíblicos</div>
        </div>
      </div>
      <button type="button" class="vs-chip-btn" id="vs-btn-reanalyze" title="Recalcular análise">&#8635; Atualizar</button>
    </header>

    <nav class="vs-hub-tabs" id="vs-hub-tabs" aria-label="Módulos do Estúdio Visual">
      <button type="button" class="vs-hub-tab is-active" data-vs-tab="words">&#9729;&#65039; Palavras &amp; Nuvem</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="arcs">&#127752; Arcos</button>
      <button type="button" class="vs-hub-tab is-soon" data-vs-tab="roadmap">&#129513; Próximos Módulos</button>
    </nav>

    <main class="vs-body" id="vs-body"></main>
  `;

  document.body.appendChild(overlay);

  const subtitleEl = overlay.querySelector('#vs-header-subtitle');
  const bodyEl = overlay.querySelector('#vs-body');
  const reanalyzeBtn = overlay.querySelector('#vs-btn-reanalyze');

  function getSelectedBible() {
    if (!bibles.length) return null;
    return bibles.find((b) => b.path === selectedBiblePath) || bibles[0];
  }

  function cancelActiveWordsRun() {
    if (abortController) {
      try {
        abortController.abort();
      } catch (err) {
        // Ignora
      }
      abortController = null;
    }
    isRunning = false;
  }

  function cancelActiveArcsRun() {
    if (arcsAbortController) {
      try {
        arcsAbortController.abort();
      } catch (err) {
        // Ignora
      }
      arcsAbortController = null;
    }
    arcsRunning = false;
  }

  function closeModal() {
    if (destroyed) return;
    destroyed = true;
    cancelActiveWordsRun();
    cancelActiveArcsRun();
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
    if (activeModalClose === closeModal) {
      activeModalClose = null;
    }
  }

  function onKeyDown(ev) {
    if (ev.key === 'Escape') {
      closeModal();
    }
  }

  activeModalClose = closeModal;
  window.addEventListener('keydown', onKeyDown);

  overlay.querySelector('#vs-btn-close')?.addEventListener('click', closeModal);
  reanalyzeBtn?.addEventListener('click', () => {
    if (activeHubTab === 'words') {
      runAnalysis();
    } else if (activeHubTab === 'arcs') {
      runArcsAnalysis();
    }
  });

  overlay.querySelector('#vs-hub-tabs')?.addEventListener('click', (ev) => {
    const tabBtn = ev.target.closest('[data-vs-tab]');
    if (!tabBtn) return;
    const nextTab = tabBtn.getAttribute('data-vs-tab') || 'words';
    if (nextTab === activeHubTab) return;
    activeHubTab = nextTab;
    syncHubTabs();
    renderBody();
    if (activeHubTab === 'arcs' && !currentArcsData && !arcsRunning) {
      runArcsAnalysis();
    }
  });

  function syncHubTabs() {
    overlay.querySelectorAll('[data-vs-tab]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-vs-tab') === activeHubTab);
    });
    if (reanalyzeBtn) {
      reanalyzeBtn.style.display = activeHubTab === 'roadmap' ? 'none' : '';
    }
  }

  function syncHeaderSubtitle() {
    if (!subtitleEl) return;
    if (activeHubTab === 'arcs') {
      const scopeDesc = arcsFocusBook > 0
        ? (arcsFocusChapter > 0
            ? `${getBookName(arcsFocusBook)} ${arcsFocusChapter}`
            : getBookName(arcsFocusBook))
        : 'Toda a Bíblia (66 livros)';
      subtitleEl.textContent = `Referências Cruzadas • ${scopeDesc}`;
      return;
    }

    const bible = getSelectedBible();
    if (!bible) {
      subtitleEl.textContent = 'Nenhuma Bíblia configurada';
      return;
    }
    const bLbl = getPreferredBibleLabel(bible);
    if (currentAnalysis && activeHubTab === 'words') {
      subtitleEl.textContent = `${bLbl} • ${currentAnalysis.scopeLabel}`;
    } else {
      subtitleEl.textContent = `${bLbl} • Infográficos e estatísticas`;
    }
  }

  async function ensureBookAndChapterOptions() {
    const bible = getSelectedBible();
    if (!bible) {
      availableBooks = [];
      availableChapters = [1];
      return;
    }
    availableBooks = await loadAvailableBooksForBible(bible);
    if (destroyed) return;

    if (availableBooks.length && !availableBooks.includes(selectedBook)) {
      selectedBook = availableBooks[0];
    }

    const availSet = new Set(availableBooks);
    const validCustom = Array.from(customBooks).filter((b) => availSet.has(b));
    customBooks = new Set(validCustom.length ? validCustom : (availableBooks.length ? [selectedBook] : []));

    if (scopeType === 'chapter') {
      availableChapters = await loadAvailableChaptersForBook(bible, selectedBook);
      if (destroyed) return;
      if (!availableChapters.includes(selectedChapter)) {
        selectedChapter = availableChapters[0] || 1;
      }
    }
  }

  function buildScopeControlsHtml() {
    const bible = getSelectedBible();
    if (!bible) {
      return `
        <div class="vs-card">
          <div class="vs-card-title">Nenhuma Bíblia disponível</div>
          <p style="margin:0;font-size:13px;color:var(--text-muted);">
            Adicione ao menos uma Bíblia MySword em Configurações &rarr; Fontes para gerar nuvens de palavras e gráficos.
          </p>
        </div>
      `;
    }

    let scopeInputHtml = '';
    if (scopeType === 'chapter') {
      scopeInputHtml = `
        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-sel-book" aria-label="Escolher livro">
            ${availableBooks.map((b) => `<option value="${b}" ${b === selectedBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}
          </select>
          <select class="vs-select vs-select--compact" id="vs-sel-chapter" aria-label="Escolher capítulo">
            ${availableChapters.map((c) => `<option value="${c}" ${c === selectedChapter ? 'selected' : ''}>Capítulo ${c}</option>`).join('')}
          </select>
        </div>
      `;
    } else if (scopeType === 'book') {
      scopeInputHtml = `
        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-sel-book" aria-label="Escolher livro">
            ${availableBooks.map((b) => `<option value="${b}" ${b === selectedBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}
          </select>
        </div>
      `;
    } else if (scopeType === 'group') {
      const byCategory = new Map();
      for (const g of CANON_BOOK_GROUPS) {
        if (!byCategory.has(g.category)) byCategory.set(g.category, []);
        byCategory.get(g.category).push(g);
      }
      const optgroupsHtml = Array.from(byCategory.entries()).map(([cat, list]) => `
        <optgroup label="${escapeHtml(cat)}">
          ${list.map((g) => `<option value="${escapeHtml(g.id)}" ${g.id === selectedGroupId ? 'selected' : ''}>${escapeHtml(g.label)}</option>`).join('')}
        </optgroup>
      `).join('');

      scopeInputHtml = `
        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-sel-group" aria-label="Escolher conjunto de livros">
            ${optgroupsHtml}
          </select>
        </div>
      `;
    } else if (scopeType === 'custom') {
      const otBooks = availableBooks.filter((b) => b <= 39);
      const ntBooks = availableBooks.filter((b) => b >= 40);
      scopeInputHtml = `
        <div class="vs-custom-books-box">
          <div class="vs-seg-row" style="justify-content:space-between;">
            <span style="font-size:12px;font-weight:700;">Livros selecionados: ${customBooks.size}</span>
            <div class="vs-seg-row">
              <button type="button" class="vs-chip-btn" data-vs-preset="gospels" style="padding:3px 8px;font-size:11px;">Evangelhos</button>
              <button type="button" class="vs-chip-btn" data-vs-preset="pauline" style="padding:3px 8px;font-size:11px;">Paulinas</button>
              <button type="button" class="vs-chip-btn" data-vs-preset="clear" style="padding:3px 8px;font-size:11px;">Limpar</button>
              <button type="button" class="vs-chip-btn is-active" id="vs-btn-run-custom" ${customBooks.size ? '' : 'disabled'} style="padding:4px 10px;font-size:11.5px;">Analisar (${customBooks.size})</button>
            </div>
          </div>
          ${otBooks.length ? `
            <div class="vs-custom-group-title">Antigo Testamento</div>
            <div class="vs-book-pills-grid">
              ${otBooks.map((b) => `<button type="button" class="vs-book-pill${customBooks.has(b) ? ' is-picked' : ''}" data-vs-pick-book="${b}" title="${escapeHtml(getBookName(b))}">${escapeHtml(getBookShortAbbr(b))}</button>`).join('')}
            </div>
          ` : ''}
          ${ntBooks.length ? `
            <div class="vs-custom-group-title">Novo Testamento</div>
            <div class="vs-book-pills-grid">
              ${ntBooks.map((b) => `<button type="button" class="vs-book-pill${customBooks.has(b) ? ' is-picked' : ''}" data-vs-pick-book="${b}" title="${escapeHtml(getBookName(b))}">${escapeHtml(getBookShortAbbr(b))}</button>`).join('')}
            </div>
          ` : ''}
        </div>
      `;
    }

    const bibleSelectHtml = bibles.length > 1
      ? `
        <select class="vs-select vs-select--compact" id="vs-sel-bible" aria-label="Escolher Bíblia para análise" style="max-width:220px;">
          ${bibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === bible.path ? 'selected' : ''}>${escapeHtml(getPreferredBibleLabel(b))}${b.hasStrongs ? ' (Strong)' : ''}</option>`).join('')}
        </select>
      `
      : '';

    const excludedHtml = customExcluded.length
      ? `
        <div class="vs-excluded-bar">
          <span>Ocultadas:</span>
          ${customExcluded.map((k) => `<button type="button" class="vs-excluded-pill" data-vs-restore-word="${escapeHtml(k)}" title="Clique para restaurar">&times; ${escapeHtml(k)}</button>`).join('')}
          <button type="button" class="vs-chip-btn" id="vs-btn-restore-all" style="padding:3px 8px;font-size:11px;">Restaurar todas</button>
        </div>
      `
      : '';

    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Escopo da Análise</span>
          ${bibleSelectHtml}
        </div>

        <div class="vs-seg-row" role="tablist" aria-label="Tipo de escopo">
          <button type="button" class="vs-chip-btn${scopeType === 'chapter' ? ' is-active' : ''}" data-vs-scope="chapter">Capítulo</button>
          <button type="button" class="vs-chip-btn${scopeType === 'book' ? ' is-active' : ''}" data-vs-scope="book">Livro</button>
          <button type="button" class="vs-chip-btn${scopeType === 'group' ? ' is-active' : ''}" data-vs-scope="group">Conjunto de livros</button>
          <button type="button" class="vs-chip-btn${scopeType === 'custom' ? ' is-active' : ''}" data-vs-scope="custom">Seleção livre</button>
        </div>

        ${scopeInputHtml}

        <div class="vs-seg-row">
          <label class="vs-toggle-label">
            <input type="checkbox" id="vs-chk-stopwords" ${filterStopwords ? 'checked' : ''} ${analysisMode === 'strong' ? 'disabled' : ''} />
            <span>Filtrar palavras vazias</span>
          </label>
          <label class="vs-toggle-label" style="${!filterStopwords || analysisMode === 'strong' ? 'opacity:0.55;' : ''}">
            <input type="checkbox" id="vs-chk-thematic" ${thematicFocus ? 'checked' : ''} ${!filterStopwords || analysisMode === 'strong' ? 'disabled' : ''} />
            <span>Foco temático</span>
          </label>
          <button type="button" class="vs-chip-btn${analysisMode === 'strong' ? ' is-active' : ''}" id="vs-btn-toggle-strong" title="Agrupa flexões pelo código Strong original (requer Bíblia com Strong)">
            ${analysisMode === 'strong' ? '&#10003; Modo Strong' : 'Modo Strong'}
          </button>
          <select class="vs-select vs-select--compact" id="vs-sel-limit" aria-label="Quantidade de termos">
            <option value="40" ${maxWords === 40 ? 'selected' : ''}>Top 40</option>
            <option value="75" ${maxWords === 75 ? 'selected' : ''}>Top 75</option>
            <option value="120" ${maxWords === 120 ? 'selected' : ''}>Top 120</option>
          </select>
        </div>

        ${excludedHtml}
      </section>
    `;
  }

  function buildResultsSectionHtml() {
    if (!getSelectedBible()) return '';

    if (isRunning) {
      const pct = Math.max(2, Math.min(100, Number(progressInfo.percent) || 0));
      return `
        <section class="vs-progress-box">
          <div style="font-size:14px;font-weight:700;">Analisando ${escapeHtml(progressInfo.scopeLabel || 'passagem')}...</div>
          <div style="font-size:12px;color:var(--text-muted);">${progressInfo.done} de ${progressInfo.total} capítulo(s) lido(s) (${pct}%)</div>
          <div class="vs-progress-track">
            <div class="vs-progress-fill" style="width:${pct}%;"></div>
          </div>
          <button type="button" class="vs-chip-btn" id="vs-btn-cancel-run">Cancelar</button>
        </section>
      `;
    }

    if (lastError) {
      return `
        <section class="vs-card">
          <div style="font-size:13.5px;font-weight:700;color:var(--text-red-letter, #c62828);">Não foi possível concluir a análise</div>
          <div style="font-size:12.5px;color:var(--text-muted);">${escapeHtml(lastError)}</div>
        </section>
      `;
    }

    if (!currentAnalysis) {
      return '';
    }

    if (!currentAnalysis.words.length && currentAnalysis.mode === 'strong') {
      return `
        ${buildKpiSummaryHtml(currentAnalysis)}
        <section class="vs-card">
          <div class="vs-card-title">Sem códigos Strong nesta tradução</div>
          <p style="margin:0;font-size:13px;line-height:1.45;color:var(--text-muted);">
            A Bíblia <strong>${escapeHtml(currentAnalysis.bibleLabel)}</strong> não possui marcações Strong embutidas neste escopo. Escolha uma tradução com Strong no seletor acima ou desative o <strong>Modo Strong</strong> para contar as palavras do texto.
          </p>
        </section>
      `;
    }

    const selectedWordObj = selectedWordKey
      ? currentAnalysis.words.find((w) => w.key === selectedWordKey) || null
      : null;

    let vizHtml = '';
    if (viewMode === 'bars') {
      vizHtml = buildBarChartHtml(currentAnalysis, { selectedKey: selectedWordKey, visibleLimit: Math.min(maxWords, 60) });
    } else if (viewMode === 'table') {
      vizHtml = buildWordsTableHtml(currentAnalysis, { selectedKey: selectedWordKey, visibleLimit: maxWords });
    } else {
      vizHtml = buildWordCloudHtml(currentAnalysis, {
        selectedKey: selectedWordKey,
        layoutMode: cloudLayout,
        showCounts: showCloudCounts,
        visibleLimit: maxWords
      });
    }

    const cloudExtraControlsHtml = viewMode === 'cloud'
      ? `
        <div class="vs-seg-row" style="justify-content:space-between;">
          <div class="vs-seg-row">
            <span style="font-size:11.5px;color:var(--text-muted);font-weight:700;">Ordem:</span>
            <button type="button" class="vs-chip-btn${cloudLayout === 'center' ? ' is-active' : ''}" data-vs-layout="center" style="padding:4px 9px;font-size:11.5px;">Centro</button>
            <button type="button" class="vs-chip-btn${cloudLayout === 'rank' ? ' is-active' : ''}" data-vs-layout="rank" style="padding:4px 9px;font-size:11.5px;">Frequência</button>
            <button type="button" class="vs-chip-btn${cloudLayout === 'alpha' ? ' is-active' : ''}" data-vs-layout="alpha" style="padding:4px 9px;font-size:11.5px;">A–Z</button>
          </div>
          <label class="vs-toggle-label" style="padding:4px 8px;font-size:11.5px;">
            <input type="checkbox" id="vs-chk-counts" ${showCloudCounts ? 'checked' : ''} />
            <span>Números</span>
          </label>
        </div>
      `
      : '';

    return `
      ${buildKpiSummaryHtml(currentAnalysis)}

      <section class="vs-card" id="vs-viz-card">
        <div class="vs-card-head">
          <span class="vs-card-title">
            ${viewMode === 'cloud' ? 'Nuvem de Palavras' : (viewMode === 'bars' ? 'Gráfico de Frequência' : 'Tabela Completa')}
            <span style="font-weight:500;color:var(--text-muted);font-size:12px;"> • toque numa palavra para inspecionar</span>
          </span>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${viewMode === 'cloud' ? ' is-active' : ''}" data-vs-view="cloud">&#9729;&#65039; Nuvem</button>
            <button type="button" class="vs-chip-btn${viewMode === 'bars' ? ' is-active' : ''}" data-vs-view="bars">&#128202; Barras</button>
            <button type="button" class="vs-chip-btn${viewMode === 'table' ? ' is-active' : ''}" data-vs-view="table">&#128203; Tabela</button>
          </div>
        </div>
        ${cloudExtraControlsHtml}
        <div id="vs-viz-stage">${vizHtml}</div>
      </section>

      <div id="vs-detail-slot">
        ${selectedWordObj ? buildWordDetailPanelHtml(selectedWordObj, currentAnalysis) : ''}
      </div>
    `;
  }

  // ==================== ABA ARCOS DE REFERÊNCIAS CRUZADAS ====================

  function buildArcsControlsHtml() {
    const bookOptions = [];
    bookOptions.push(`<option value="0" ${arcsFocusBook === 0 ? 'selected' : ''}>Toda a Bíblia (66 livros)</option>`);
    for (let b = 1; b <= 66; b++) {
      bookOptions.push(`<option value="${b}" ${arcsFocusBook === b ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`);
    }

    const maxChap = arcsFocusBook > 0 ? (CANON_CHAPTER_COUNTS[arcsFocusBook] || 1) : 0;
    const chapterSelectHtml = arcsFocusBook > 0
      ? `
        <select class="vs-select vs-select--compact" id="vs-arc-sel-chapter" aria-label="Filtrar por capítulo">
          <option value="0" ${arcsFocusChapter === 0 ? 'selected' : ''}>Livro inteiro (${maxChap} caps.)</option>
          ${Array.from({ length: maxChap }, (_, idx) => {
            const c = idx + 1;
            return `<option value="${c}" ${arcsFocusChapter === c ? 'selected' : ''}>Capítulo ${c}</option>`;
          }).join('')}
        </select>
      `
      : '';

    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Diagrama de Arcos — Referências Cruzadas</span>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${arcsColorMode === 'spectrum' ? ' is-active' : ''}" data-arc-color="spectrum" style="padding:4px 9px;font-size:11.5px;">Espectro</button>
            <button type="button" class="vs-chip-btn${arcsColorMode === 'testament' ? ' is-active' : ''}" data-arc-color="testament" style="padding:4px 9px;font-size:11.5px;">AT / NT</button>
          </div>
        </div>

        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-arc-sel-book" aria-label="Escolher foco dos arcos">
            ${bookOptions.join('')}
          </select>
          ${chapterSelectHtml}
          <select class="vs-select vs-select--compact" id="vs-arc-sel-limit" aria-label="Quantidade de arcos">
            <option value="150" ${arcsMaxLimit === 150 ? 'selected' : ''}>150 arcos</option>
            <option value="300" ${arcsMaxLimit === 300 ? 'selected' : ''}>300 arcos</option>
            <option value="500" ${arcsMaxLimit === 500 ? 'selected' : ''}>500 arcos</option>
          </select>
        </div>

        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${arcsFilterMode === 'all' ? ' is-active' : ''}" data-arc-filter="all">Todas</button>
          <button type="button" class="vs-chip-btn${arcsFilterMode === 'cross' ? ' is-active' : ''}" data-arc-filter="cross">Apenas AT ↔ NT</button>
          <button type="button" class="vs-chip-btn${arcsFilterMode === 'ot' ? ' is-active' : ''}" data-arc-filter="ot">Só AT</button>
          <button type="button" class="vs-chip-btn${arcsFilterMode === 'nt' ? ' is-active' : ''}" data-arc-filter="nt">Só NT</button>
        </div>
      </section>
    `;
  }

  function buildArcsResultsHtml() {
    if (arcsRunning) {
      const pct = Math.max(2, Math.min(100, Number(arcsProgress.percent) || 0));
      return `
        <section class="vs-progress-box">
          <div style="font-size:14px;font-weight:700;">Mapeando referências cruzadas...</div>
          <div style="font-size:12px;color:var(--text-muted);">${arcsProgress.done} de ${arcsProgress.total} livro(s) processado(s) (${pct}%)</div>
          <div class="vs-progress-track">
            <div class="vs-progress-fill" style="width:${pct}%;"></div>
          </div>
          <button type="button" class="vs-chip-btn" id="vs-arc-btn-cancel">Cancelar</button>
        </section>
      `;
    }

    if (arcsError) {
      return `
        <section class="vs-card">
          <div style="font-size:13.5px;font-weight:700;color:var(--text-red-letter, #c62828);">Não foi possível gerar os arcos</div>
          <div style="font-size:12.5px;color:var(--text-muted);">${escapeHtml(arcsError)}</div>
        </section>
      `;
    }

    if (!currentArcsData) {
      return '';
    }

    return `
      ${buildArcsSummaryCardsHtml(currentArcsData)}

      <section class="vs-card">
        ${buildArcsDiagramSvgHtml(currentArcsData, {
          focusBook: arcsFocusBook,
          colorMode: arcsColorMode
        })}
      </section>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Conexões Mais Fortes (por relevância)</span>
          <span style="font-size:11.5px;color:var(--text-muted);">toque na referência para abrir no leitor</span>
        </div>
        ${buildTopConnectionsListHtml(currentArcsData.topConnections)}
      </section>
    `;
  }

  function renderArcsResultsOnly() {
    const slot = bodyEl && bodyEl.querySelector('#vs-arcs-results-slot');
    if (!slot) {
      renderBody();
      return;
    }
    slot.innerHTML = buildArcsResultsHtml();
    bindArcsResultsEvents(slot);
    syncHeaderSubtitle();
  }

  function bindArcsControlsEvents() {
    if (!bodyEl) return;

    bodyEl.querySelector('#vs-arc-sel-book')?.addEventListener('change', (ev) => {
      arcsFocusBook = Number(ev.target.value) || 0;
      arcsFocusChapter = 0;
      renderBody();
      runArcsAnalysis();
    });

    bodyEl.querySelector('#vs-arc-sel-chapter')?.addEventListener('change', (ev) => {
      arcsFocusChapter = Number(ev.target.value) || 0;
      runArcsAnalysis();
    });

    bodyEl.querySelector('#vs-arc-sel-limit')?.addEventListener('change', (ev) => {
      arcsMaxLimit = Number(ev.target.value) || 300;
      runArcsAnalysis();
    });

    bodyEl.querySelectorAll('[data-arc-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextFilter = btn.getAttribute('data-arc-filter') || 'all';
        if (nextFilter === arcsFilterMode) return;
        arcsFilterMode = nextFilter;
        renderBody();
        runArcsAnalysis();
      });
    });

    bodyEl.querySelectorAll('[data-arc-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextColor = btn.getAttribute('data-arc-color') || 'spectrum';
        if (nextColor === arcsColorMode) return;
        arcsColorMode = nextColor;
        renderBody();
      });
    });
  }

  function bindArcsResultsEvents(container) {
    if (!container) return;

    container.querySelector('#vs-arc-btn-cancel')?.addEventListener('click', () => {
      cancelActiveArcsRun();
      arcsError = 'Mapeamento interrompido pelo usuário.';
      renderArcsResultsOnly();
    });

    container.querySelectorAll('[data-arc-book]').forEach((rect) => {
      rect.addEventListener('click', () => {
        const clickedBook = Number(rect.getAttribute('data-arc-book')) || 0;
        if (!clickedBook) return;
        arcsFocusBook = arcsFocusBook === clickedBook ? 0 : clickedBook;
        arcsFocusChapter = 0;
        renderBody();
        runArcsAnalysis();
      });
    });

    container.querySelectorAll('[data-arc-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.getAttribute('data-arc-jump') || '';
        const [book, chapter, verse] = raw.split(':').map(Number);
        if (book > 0 && chapter > 0) {
          closeModal();
          if (typeof onNavigateVerse === 'function') {
            onNavigateVerse({ book, chapter, verse: verse || 1 });
          }
        }
      });
    });
  }

  async function runArcsAnalysis() {
    if (destroyed) return;
    cancelActiveArcsRun();

    const seq = ++arcsRunSeq;
    arcsAbortController = new AbortController();
    arcsRunning = true;
    arcsError = '';
    arcsProgress = { done: 0, total: arcsFocusBook > 0 ? 1 : 66, percent: 0 };
    renderArcsResultsOnly();

    try {
      const data = await buildCrossRefArcsData({
        focusBook: arcsFocusBook,
        focusChapter: arcsFocusChapter,
        filterMode: arcsFilterMode,
        maxArcs: arcsMaxLimit,
        topListLimit: 45,
        signal: arcsAbortController.signal,
        onProgress: (prog) => {
          if (destroyed || seq !== arcsRunSeq) return;
          arcsProgress = prog;
          renderArcsResultsOnly();
        }
      });

      if (destroyed || seq !== arcsRunSeq) return;
      arcsRunning = false;
      arcsAbortController = null;
      currentArcsData = data;
      renderArcsResultsOnly();
    } catch (err) {
      if (destroyed || seq !== arcsRunSeq) return;
      arcsRunning = false;
      arcsAbortController = null;
      if (err && err.message === 'Análise cancelada.') return;
      arcsError = err && err.message ? err.message : 'Erro ao carregar referências cruzadas.';
      renderArcsResultsOnly();
    }
  }

  // ==================== RENDERIZAÇÃO GERAL DO HUB ====================

  function renderResultsOnly() {
    const slot = bodyEl && bodyEl.querySelector('#vs-results-slot');
    if (!slot) {
      renderBody();
      return;
    }
    slot.innerHTML = buildResultsSectionHtml();
    bindResultsEvents(slot);
    syncHeaderSubtitle();
  }

  function renderBody() {
    if (!bodyEl || destroyed) return;
    syncHeaderSubtitle();

    if (activeHubTab === 'roadmap') {
      bodyEl.innerHTML = buildRoadmapTabHtml();
      return;
    }

    if (activeHubTab === 'arcs') {
      bodyEl.innerHTML = `
        ${buildArcsControlsHtml()}
        <div id="vs-arcs-results-slot" style="display:flex;flex-direction:column;gap:12px;">
          ${buildArcsResultsHtml()}
        </div>
      `;
      bindArcsControlsEvents();
      const arcsSlot = bodyEl.querySelector('#vs-arcs-results-slot');
      if (arcsSlot) bindArcsResultsEvents(arcsSlot);
      return;
    }

    bodyEl.innerHTML = `
      ${buildScopeControlsHtml()}
      <div id="vs-results-slot" style="display:flex;flex-direction:column;gap:12px;">
        ${buildResultsSectionHtml()}
      </div>
    `;

    bindControlsEvents();
    const resSlot = bodyEl.querySelector('#vs-results-slot');
    if (resSlot) bindResultsEvents(resSlot);
  }

  function bindControlsEvents() {
    if (!bodyEl) return;

    bodyEl.querySelector('#vs-sel-bible')?.addEventListener('change', async (ev) => {
      selectedBiblePath = ev.target.value || '';
      selectedWordKey = '';
      await ensureBookAndChapterOptions();
      if (destroyed) return;
      renderBody();
      runAnalysis();
    });

    bodyEl.querySelectorAll('[data-vs-scope]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextScope = btn.getAttribute('data-vs-scope') || 'book';
        if (nextScope === scopeType) return;
        scopeType = nextScope;
        selectedWordKey = '';
        await ensureBookAndChapterOptions();
        if (destroyed) return;
        renderBody();
        if (scopeType !== 'custom' || customBooks.size > 0) {
          runAnalysis();
        }
      });
    });

    bodyEl.querySelector('#vs-sel-book')?.addEventListener('change', async (ev) => {
      selectedBook = Number(ev.target.value) || 1;
      selectedWordKey = '';
      if (scopeType === 'chapter') {
        availableChapters = await loadAvailableChaptersForBook(getSelectedBible(), selectedBook);
        if (destroyed) return;
        selectedChapter = availableChapters[0] || 1;
        renderBody();
      }
      runAnalysis();
    });

    bodyEl.querySelector('#vs-sel-chapter')?.addEventListener('change', (ev) => {
      selectedChapter = Number(ev.target.value) || 1;
      selectedWordKey = '';
      runAnalysis();
    });

    bodyEl.querySelector('#vs-sel-group')?.addEventListener('change', (ev) => {
      selectedGroupId = ev.target.value || 'gospels';
      selectedWordKey = '';
      runAnalysis();
    });

    bodyEl.querySelectorAll('[data-vs-pick-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const b = Number(btn.getAttribute('data-vs-pick-book')) || 0;
        if (!b) return;
        if (customBooks.has(b)) customBooks.delete(b);
        else customBooks.add(b);
        renderBody();
      });
    });

    bodyEl.querySelectorAll('[data-vs-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.getAttribute('data-vs-preset');
        const availSet = new Set(availableBooks);
        if (preset === 'clear') {
          customBooks = new Set();
        } else if (preset === 'gospels') {
          customBooks = new Set([40, 41, 42, 43].filter((b) => availSet.has(b)));
        } else if (preset === 'pauline') {
          const list = [];
          for (let b = 45; b <= 57; b++) {
            if (availSet.has(b)) list.push(b);
          }
          customBooks = new Set(list);
        }
        renderBody();
      });
    });

    bodyEl.querySelector('#vs-btn-run-custom')?.addEventListener('click', () => {
      if (!customBooks.size) {
        eventBus.emit(EVENTS.TOAST, 'Selecione pelo menos um livro para analisar.');
        return;
      }
      selectedWordKey = '';
      runAnalysis();
    });

    bodyEl.querySelector('#vs-chk-stopwords')?.addEventListener('change', (ev) => {
      filterStopwords = Boolean(ev.target.checked);
      selectedWordKey = '';
      renderBody();
      runAnalysis();
    });

    bodyEl.querySelector('#vs-chk-thematic')?.addEventListener('change', (ev) => {
      thematicFocus = Boolean(ev.target.checked);
      selectedWordKey = '';
      renderBody();
      runAnalysis();
    });

    bodyEl.querySelector('#vs-btn-toggle-strong')?.addEventListener('click', () => {
      analysisMode = analysisMode === 'strong' ? 'words' : 'strong';
      selectedWordKey = '';
      renderBody();
      runAnalysis();
    });

    bodyEl.querySelector('#vs-sel-limit')?.addEventListener('change', (ev) => {
      maxWords = Number(ev.target.value) || 75;
      if (currentAnalysis && currentAnalysis.words.length >= maxWords) {
        renderResultsOnly();
      } else {
        runAnalysis();
      }
    });

    bodyEl.querySelectorAll('[data-vs-restore-word]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const k = btn.getAttribute('data-vs-restore-word') || '';
        customExcluded = customExcluded.filter((x) => x !== k);
        renderBody();
        runAnalysis();
      });
    });

    bodyEl.querySelector('#vs-btn-restore-all')?.addEventListener('click', () => {
      customExcluded = [];
      renderBody();
      runAnalysis();
    });
  }

  function bindResultsEvents(container) {
    if (!container) return;

    container.querySelector('#vs-btn-cancel-run')?.addEventListener('click', () => {
      cancelActiveWordsRun();
      lastError = 'Análise interrompida pelo usuário.';
      renderResultsOnly();
    });

    container.querySelectorAll('[data-vs-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextView = btn.getAttribute('data-vs-view') || 'cloud';
        if (nextView === viewMode) return;
        viewMode = nextView;
        renderResultsOnly();
      });
    });

    container.querySelectorAll('[data-vs-layout]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextLayout = btn.getAttribute('data-vs-layout') || 'center';
        if (nextLayout === cloudLayout) return;
        cloudLayout = nextLayout;
        renderResultsOnly();
      });
    });

    container.querySelector('#vs-chk-counts')?.addEventListener('change', (ev) => {
      showCloudCounts = Boolean(ev.target.checked);
      renderResultsOnly();
    });

    container.querySelector('#vs-viz-stage')?.addEventListener('click', (ev) => {
      const target = ev.target.closest('[data-vs-word]');
      if (!target) return;
      const key = target.getAttribute('data-vs-word') || '';
      if (!key) return;
      selectedWordKey = selectedWordKey === key ? '' : key;
      renderResultsOnly();

      if (selectedWordKey) {
        window.requestAnimationFrame(() => {
          const card = overlay.querySelector('#vs-word-detail-card');
          if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
    });

    container.querySelector('#vs-btn-close-detail')?.addEventListener('click', () => {
      selectedWordKey = '';
      renderResultsOnly();
    });

    container.querySelector('#vs-btn-hide-word')?.addEventListener('click', (ev) => {
      const rawKey = ev.currentTarget.getAttribute('data-hide-word') || '';
      const normKey = normalizeWordKey(rawKey);
      if (!normKey) return;
      if (!customExcluded.includes(normKey)) {
        customExcluded = [...customExcluded, normKey];
      }
      selectedWordKey = '';
      renderBody();
      runAnalysis();
    });

    container.querySelector('#vs-btn-lookup-dict')?.addEventListener('click', (ev) => {
      const term = ev.currentTarget.getAttribute('data-lookup-term') || '';
      if (!term) return;
      const isStrong = Boolean(currentAnalysis && currentAnalysis.mode === 'strong');
      closeModal();
      if (typeof onLookupDictionary === 'function') {
        onLookupDictionary(term, { moduleHint: isStrong ? 'strong' : '' });
      }
    });

    container.querySelectorAll('[data-vs-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.getAttribute('data-vs-jump') || '';
        const [book, chapter, verse] = raw.split(':').map(Number);
        if (book > 0 && chapter > 0) {
          closeModal();
          if (typeof onNavigateVerse === 'function') {
            onNavigateVerse({ book, chapter, verse: verse || 1 });
          }
        }
      });
    });
  }

  async function runAnalysis() {
    const bible = getSelectedBible();
    if (!bible || destroyed) return;

    if (scopeType === 'custom' && customBooks.size === 0) {
      lastError = 'Selecione ao menos um livro na seleção livre.';
      currentAnalysis = null;
      renderResultsOnly();
      return;
    }

    cancelActiveWordsRun();
    const seq = ++runSeq;
    abortController = new AbortController();
    isRunning = true;
    lastError = '';
    progressInfo = { done: 0, total: 1, percent: 0, scopeLabel: '' };
    renderResultsOnly();

    const scopePayload = {
      type: scopeType,
      book: selectedBook,
      chapter: selectedChapter,
      groupId: selectedGroupId,
      books: Array.from(customBooks)
    };

    try {
      const result = await analyzeBibleTextScope({
        bible,
        scope: scopePayload,
        mode: analysisMode,
        filterStopwords,
        thematicFocus,
        minLength: 2,
        maxWords: Math.max(maxWords, 120),
        customExcluded,
        signal: abortController.signal,
        onProgress: (prog) => {
          if (destroyed || seq !== runSeq) return;
          progressInfo = prog;
          renderResultsOnly();
        }
      });

      if (destroyed || seq !== runSeq) return;
      isRunning = false;
      abortController = null;
      currentAnalysis = result;
      if (selectedWordKey && !result.words.some((w) => w.key === selectedWordKey)) {
        selectedWordKey = '';
      }
      renderResultsOnly();
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      isRunning = false;
      abortController = null;
      if (err && err.message === 'Análise cancelada.') return;
      lastError = err && err.message ? err.message : 'Erro inesperado ao analisar o texto.';
      renderResultsOnly();
    }
  }

  // Inicialização
  syncHubTabs();
  renderBody();

  if (activeHubTab === 'arcs') {
    runArcsAnalysis();
  }

  ensureBookAndChapterOptions()
    .then(() => {
      if (destroyed) return;
      renderBody();
      if (activeHubTab === 'words' && getSelectedBible()) {
        runAnalysis();
      }
    })
    .catch(() => {});
}

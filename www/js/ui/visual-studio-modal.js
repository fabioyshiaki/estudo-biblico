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
  COMPARE_PRESETS,
  compareBibleScopes
} from '../formats/compare-analytics.js';
import { buildCanonXrayData } from '../formats/canon-xray-analytics.js';
import {
  COOCCURRENCE_PRESETS,
  STRONG_PRESETS,
  analyzeWordCooccurrence,
  analyzeStrongTranslations
} from '../formats/cooccurrence-analytics.js';
import {
  analyzeBiblicalNumbers,
  analyzeRhetoricalQuestions
} from '../formats/numbers-questions-analytics.js';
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
import {
  ensureVisualCompareStyles,
  buildCompareSummaryCardsHtml,
  buildCompareDistinctiveHtml,
  buildCompareSharedHtml
} from './visual-studio-compare.js';
import {
  ensureVisualXrayStyles,
  buildXraySummaryCardsHtml,
  buildXrayGenreBarHtml,
  buildXrayShelfHtml,
  buildXrayBookDetailHtml
} from './visual-studio-xray.js';
import {
  ensureVisualCooccurrenceStyles,
  buildCoocSummaryCardsHtml,
  buildCoocNetworkSvgHtml,
  buildCoocDetailPanelHtml,
  buildStrongSummaryCardsHtml,
  buildStrongTranslationsHtml,
  buildStrongDetailPanelHtml
} from './visual-studio-cooccurrence.js';
import {
  ensureVisualNumqStyles,
  buildNumbersSummaryCardsHtml,
  buildNumbersGridHtml,
  buildNumberDetailPanelHtml,
  buildQuestionsSummaryCardsHtml,
  buildQuestionsCategoriesHtml,
  buildQuestionsDistributionHtml,
  buildQuestionsListHtml
} from './visual-studio-numq.js';
import { renderConverterTab } from './visual-studio-converter.js';
import { renderFeastsTab } from './visual-studio-feasts.js';
import { renderSentimentTab } from './visual-studio-sentiment.js';
import { renderCompassTab } from './visual-studio-compass.js';
import { renderHarmonyTab } from './visual-studio-harmony.js';
import { renderBriefingTab } from './visual-studio-briefing.js';
import { renderTrailsTab } from './visual-studio-trails.js';
import { renderEnigmasTab } from './visual-studio-enigmas.js';
import { renderEvolutionTab } from './visual-studio-evolution.js';
import { renderParablesTab } from './visual-studio-parables.js';
import { renderMiraclesTab } from './visual-studio-miracles.js';
import { renderNamesTab } from './visual-studio-names.js';
import { renderPropheciesTab } from './visual-studio-prophecies.js';
import { renderKingsTab } from './visual-studio-kings.js';
import { renderPaulTab } from './visual-studio-paul.js';
import { renderDiscipleshipTab } from './visual-studio-discipleship.js';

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
    if (Array.isArray(books) && books.length) store.setCachedBooks(bible.path, books);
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
    if (Array.isArray(chapters) && chapters.length) store.setCachedChapters(bible.path, bookId, chapters);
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
  ensureVisualCompareStyles();
  ensureVisualXrayStyles();
  ensureVisualCooccurrenceStyles();
  ensureVisualNumqStyles();

  const curState = store.getState();
  const bibles = store.getBibles();
  const defaultBible = store.getActiveBible() || bibles[0] || null;

  const VALID_TABS = [
    'words', 'arcs', 'compare', 'xray', 'cooc', 'numq', 'sentiment',
    'briefing', 'harmony', 'parables', 'miracles', 'names', 'prophecies',
    'kings', 'paul', 'discipleship', 'compass', 'trails', 'enigmas',
    'evolution', 'feasts', 'converter', 'roadmap'
  ];
  let activeHubTab = VALID_TABS.includes(initialTab) ? initialTab : 'words';
  let selectedBiblePath = defaultBible ? defaultBible.path : '';
  let scopeType = ['chapter', 'book', 'group', 'custom'].includes(initialScopeType) ? initialScopeType : 'book';
  let selectedBook = Number(initialBook) || Number(curState.book) || 1;
  let selectedChapter = Number(initialChapter) || Number(curState.chapter) || 1;
  let selectedGroupId = initialGroupId || 'gospels';
  let customBooks = new Set([selectedBook]);

  let availableBooks = [];
  let availableChapters = [selectedChapter];

  // Estado Palavras & Nuvem
  let analysisMode = 'words';
  let filterStopwords = true;
  let thematicFocus = true;
  let maxWords = 75;
  let customExcluded = [];
  let viewMode = 'cloud';
  let cloudLayout = 'center';
  let showCloudCounts = true;
  let selectedWordKey = '';
  let isRunning = false;
  let progressInfo = { done: 0, total: 1, percent: 0, scopeLabel: '' };
  let lastError = '';
  let currentAnalysis = null;
  let abortController = null;
  let runSeq = 0;

  // Estado Arcos
  let arcsFocusBook = Number(initialBook) || Number(curState.book) || 0;
  let arcsFocusChapter = 0;
  let arcsFilterMode = 'all';
  let arcsColorMode = 'spectrum';
  let arcsMaxLimit = 300;
  let arcsRunning = false;
  let arcsProgress = { done: 0, total: 66, percent: 0 };
  let arcsError = '';
  let currentArcsData = null;
  let arcsAbortController = null;
  let arcsRunSeq = 0;

  // Estado Comparador
  let cmpScopeAType = 'book';
  let cmpBookA = 43;
  let cmpGroupA = 'gospels';
  let cmpScopeBType = 'group';
  let cmpBookB = 59;
  let cmpGroupB = 'synoptics';
  let cmpActivePresetId = 'john_vs_synoptics';
  let cmpRunning = false;
  let cmpProgress = { phase: 'A', scopeLabel: '', percent: 0 };
  let cmpError = '';
  let currentCompareData = null;
  let cmpAbortController = null;
  let cmpRunSeq = 0;

  // Estado Biblioteca
  let xraySortBy = 'canon';
  let xrayTestament = 'all';
  let xrayGenre = 'all';
  let xraySizeMetric = 'verses';
  let xraySelectedBook = Number(initialBook) || Number(curState.book) || 0;
  let xrayLoading = false;
  let xrayError = '';
  let currentXrayData = null;
  let xrayRunSeq = 0;

  // Estado Conexões
  let coocSubMode = 'network';
  let coocTerm = 'graça';
  let coocWindowRadius = 2;
  let coocScopeType = 'group';
  let coocBook = selectedBook;
  let coocGroup = 'nt';
  let coocSelectedNodeKey = '';
  let strongCode = 'G5485';
  let strongScopeType = 'group';
  let strongBook = selectedBook;
  let strongGroup = 'all';
  let strongSelectedKey = '';
  let coocRunning = false;
  let coocProgress = { done: 0, total: 1, percent: 0, scopeLabel: '' };
  let coocError = '';
  let currentCoocData = null;
  let currentStrongData = null;
  let coocAbortController = null;
  let coocRunSeq = 0;

  // Estado Números & Perguntas
  let numqSubMode = 'numbers';
  let numqScopeType = 'group';
  let numqBook = selectedBook;
  let numqGroup = 'gospels';
  let numqSelectedNumberId = '';
  let numqActiveQCat = 'all';
  let numqRunning = false;
  let numqProgress = { done: 0, total: 1, percent: 0, scopeLabel: '' };
  let numqError = '';
  let currentNumbersData = null;
  let currentQuestionsData = null;
  let numqAbortController = null;
  let numqRunSeq = 0;

  let activePluginCleanup = null;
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
      <button type="button" class="vs-hub-tab" data-vs-tab="compare">&#9878;&#65039; Comparar</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="xray">&#128218; Biblioteca</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="cooc">&#128376;&#65039; Conexões</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="numq">&#128290; Números &amp; Perguntas</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="sentiment">&#128200; Sismógrafo</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="briefing">&#128203; Briefing</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="harmony">&#128214; Harmonia</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="parables">&#127806; Parábolas</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="miracles">&#10024; Milagres</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="names">&#128081; Nomes</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="prophecies">&#128220; Profecias</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="kings">&#9812; Reis</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="paul">&#9973; Paulo</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="discipleship">&#128737;&#65039; Discipulado</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="compass">&#129517; Bússola</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="trails">&#128506;&#65039; Trilhas</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="enigmas">&#10067; Enigmas</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="evolution">&#127793; Evolução</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="feasts">&#128197; Festas</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="converter">&#128207; Medidas</button>
      <button type="button" class="vs-hub-tab is-soon" data-vs-tab="roadmap">&#129513; Próximos</button>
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

  function runPluginCleanup() {
    if (typeof activePluginCleanup === 'function') {
      try { activePluginCleanup(); } catch (err) { /* noop */ }
      activePluginCleanup = null;
    }
  }

  function cancelActiveWordsRun() {
    if (abortController) { try { abortController.abort(); } catch (err) { /* noop */ } abortController = null; }
    isRunning = false;
  }
  function cancelActiveArcsRun() {
    if (arcsAbortController) { try { arcsAbortController.abort(); } catch (err) { /* noop */ } arcsAbortController = null; }
    arcsRunning = false;
  }
  function cancelActiveCompareRun() {
    if (cmpAbortController) { try { cmpAbortController.abort(); } catch (err) { /* noop */ } cmpAbortController = null; }
    cmpRunning = false;
  }
  function cancelActiveCoocRun() {
    if (coocAbortController) { try { coocAbortController.abort(); } catch (err) { /* noop */ } coocAbortController = null; }
    coocRunning = false;
  }
  function cancelActiveNumqRun() {
    if (numqAbortController) { try { numqAbortController.abort(); } catch (err) { /* noop */ } numqAbortController = null; }
    numqRunning = false;
  }

  function navigateFromPlugin(pos) {
    if (!pos || !pos.book || !pos.chapter) return;
    closeModal();
    if (typeof onNavigateVerse === 'function') {
      onNavigateVerse({ book: pos.book, chapter: pos.chapter, verse: pos.verse || 1 });
    }
  }

  function lookupFromPlugin(term, opts = {}) {
    if (!term) return;
    closeModal();
    if (typeof onLookupDictionary === 'function') {
      onLookupDictionary(term, opts);
    }
  }

  async function jumpToWordsForBook(b) {
    if (!b) return;
    activeHubTab = 'words';
    scopeType = 'book';
    selectedBook = b;
    selectedWordKey = '';
    syncHubTabs();
    await ensureBookAndChapterOptions();
    if (!destroyed) { renderBody(); runAnalysis(); }
  }

  function jumpToArcsForBook(b) {
    if (!b) return;
    activeHubTab = 'arcs';
    arcsFocusBook = b;
    arcsFocusChapter = 0;
    syncHubTabs();
    renderBody();
    runArcsAnalysis();
  }

  function closeModal() {
    if (destroyed) return;
    destroyed = true;
    runPluginCleanup();
    cancelActiveWordsRun();
    cancelActiveArcsRun();
    cancelActiveCompareRun();
    cancelActiveCoocRun();
    cancelActiveNumqRun();
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
    if (activeModalClose === closeModal) activeModalClose = null;
  }

  function onKeyDown(ev) {
    if (ev.key === 'Escape') closeModal();
  }

  activeModalClose = closeModal;
  window.addEventListener('keydown', onKeyDown);

  overlay.querySelector('#vs-btn-close')?.addEventListener('click', closeModal);
  reanalyzeBtn?.addEventListener('click', () => {
    if (activeHubTab === 'words') runAnalysis();
    else if (activeHubTab === 'arcs') runArcsAnalysis();
    else if (activeHubTab === 'compare') runCompareAnalysis();
    else if (activeHubTab === 'xray') runXrayAnalysis();
    else if (activeHubTab === 'cooc') runCoocOrStrongAnalysis();
    else if (activeHubTab === 'numq') runNumqAnalysis();
    else if (activeHubTab === 'sentiment' || activeHubTab === 'briefing') renderBody();
  });

  overlay.querySelector('#vs-hub-tabs')?.addEventListener('click', (ev) => {
    const tabBtn = ev.target.closest('[data-vs-tab]');
    if (!tabBtn) return;
    const nextTab = tabBtn.getAttribute('data-vs-tab') || 'words';
    if (nextTab === activeHubTab) return;
    activeHubTab = nextTab;
    syncHubTabs();
    renderBody();
    if (activeHubTab === 'arcs' && !currentArcsData && !arcsRunning) runArcsAnalysis();
    else if (activeHubTab === 'compare' && !currentCompareData && !cmpRunning && getSelectedBible()) runCompareAnalysis();
    else if (activeHubTab === 'xray' && !currentXrayData && !xrayLoading) runXrayAnalysis();
    else if (activeHubTab === 'cooc' && !coocRunning && getSelectedBible()) {
      if (coocSubMode === 'network' && !currentCoocData) runCoocOrStrongAnalysis();
      else if (coocSubMode === 'strong' && !currentStrongData) runCoocOrStrongAnalysis();
    } else if (activeHubTab === 'numq' && !numqRunning && getSelectedBible()) {
      if (numqSubMode === 'numbers' && !currentNumbersData) runNumqAnalysis();
      else if (numqSubMode === 'questions' && !currentQuestionsData) runNumqAnalysis();
    }
  });

  function syncHubTabs() {
    overlay.querySelectorAll('[data-vs-tab]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-vs-tab') === activeHubTab);
    });
    if (reanalyzeBtn) {
      const staticTabs = [
        'roadmap', 'feasts', 'converter', 'compass', 'harmony', 'trails',
        'enigmas', 'evolution', 'parables', 'miracles', 'names',
        'prophecies', 'kings', 'paul', 'discipleship'
      ];
      reanalyzeBtn.style.display = staticTabs.includes(activeHubTab) ? 'none' : '';
    }
  }

  function syncHeaderSubtitle() {
    if (!subtitleEl) return;
    const staticTitles = {
      feasts: 'Calendário Agrícola, Festas de Lv 23 e Sacrifícios',
      converter: 'Conversor de Pesos, Medidas, Moedas e Vigílias',
      compass: 'Bússola de Tensões Teológicas',
      harmony: 'Harmonia Sinótica Visual (4 Evangelhos)',
      briefing: 'Briefing de 60 Segundos — Panorama do Livro',
      trails: 'Trilhas Guiadas de Leitura Temática',
      enigmas: 'Passagens Enigmáticas & Questões em Aberto',
      evolution: 'Rastreador de Evolução Conceitual (Teologia Bíblica)',
      parables: 'Mapa das Parábolas de Jesus',
      miracles: 'Matriz dos Milagres de Jesus',
      names: 'Nomes e Títulos de Deus e de Cristo',
      prophecies: 'Profecias Messiânicas & Cumprimentos (AT → NT)',
      kings: 'Reis de Israel e Judá & Profetas Contemporâneos',
      paul: 'Viagens Missionárias do Apóstolo Paulo',
      discipleship: 'Quadros de Discipulado e Ética do NT'
    };
    if (staticTitles[activeHubTab]) {
      subtitleEl.textContent = staticTitles[activeHubTab];
      return;
    }
    if (activeHubTab === 'arcs') {
      const scopeDesc = arcsFocusBook > 0
        ? (arcsFocusChapter > 0 ? `${getBookName(arcsFocusBook)} ${arcsFocusChapter}` : getBookName(arcsFocusBook))
        : 'Toda a Bíblia (66 livros)';
      subtitleEl.textContent = `Referências Cruzadas • ${scopeDesc}`;
      return;
    }
    if (activeHubTab === 'xray') {
      const testDesc = xrayTestament === 'all' ? '66 livros' : (xrayTestament === 'AT' ? 'Antigo Testamento' : 'Novo Testamento');
      subtitleEl.textContent = `Raio-X Canônico • ${testDesc}`;
      return;
    }

    const bible = getSelectedBible();
    if (!bible) { subtitleEl.textContent = 'Nenhuma Bíblia configurada'; return; }
    const bLbl = getPreferredBibleLabel(bible);

    if (activeHubTab === 'sentiment') { subtitleEl.textContent = `${bLbl} • Sismógrafo Emocional e Narrativo`; return; }
    if (activeHubTab === 'numq') {
      subtitleEl.textContent = numqSubMode === 'questions' ? `${bLbl} • Radar de Perguntas Retóricas` : `${bLbl} • Dashboard de Números Bíblicos`;
      return;
    }
    if (activeHubTab === 'cooc') {
      subtitleEl.textContent = coocSubMode === 'strong' ? `${bLbl} • Traduções Strong (${strongCode})` : `${bLbl} • Rede Semântica ("${coocTerm}")`;
      return;
    }
    if (activeHubTab === 'compare') {
      subtitleEl.textContent = currentCompareData
        ? `${bLbl} • ${currentCompareData.sideA.scopeLabel} × ${currentCompareData.sideB.scopeLabel}`
        : `${bLbl} • Comparador Lexical`;
      return;
    }
    subtitleEl.textContent = currentAnalysis && activeHubTab === 'words'
      ? `${bLbl} • ${currentAnalysis.scopeLabel}`
      : `${bLbl} • Infográficos e estatísticas`;
  }

  async function ensureBookAndChapterOptions() {
    const bible = getSelectedBible();
    if (!bible) { availableBooks = []; availableChapters = [1]; return; }
    availableBooks = await loadAvailableBooksForBible(bible);
    if (destroyed) return;
    if (availableBooks.length && !availableBooks.includes(selectedBook)) selectedBook = availableBooks[0];

    const availSet = new Set(availableBooks);
    const validCustom = Array.from(customBooks).filter((b) => availSet.has(b));
    customBooks = new Set(validCustom.length ? validCustom : (availableBooks.length ? [selectedBook] : []));

    if (availableBooks.length) {
      if (!availSet.has(cmpBookA)) cmpBookA = availableBooks[0];
      if (!availSet.has(cmpBookB)) cmpBookB = availableBooks[availableBooks.length - 1];
      if (!availSet.has(coocBook)) coocBook = availableBooks[0];
      if (!availSet.has(strongBook)) strongBook = availableBooks[0];
      if (!availSet.has(numqBook)) numqBook = availableBooks[0];
    }

    if (scopeType === 'chapter') {
      availableChapters = await loadAvailableChaptersForBook(bible, selectedBook);
      if (destroyed) return;
      if (!availableChapters.includes(selectedChapter)) selectedChapter = availableChapters[0] || 1;
    }
  }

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

  // ==================== PALAVRAS & NUVEM ====================

  function buildScopeControlsHtml() {
    const bible = getSelectedBible();
    if (!bible) return '<div class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div></div>';

    let scopeInputHtml = '';
    if (scopeType === 'chapter') {
      scopeInputHtml = `
        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-sel-book">${availableBooks.map((b) => `<option value="${b}" ${b === selectedBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}</select>
          <select class="vs-select vs-select--compact" id="vs-sel-chapter">${availableChapters.map((c) => `<option value="${c}" ${c === selectedChapter ? 'selected' : ''}>Capítulo ${c}</option>`).join('')}</select>
        </div>`;
    } else if (scopeType === 'book') {
      scopeInputHtml = `<div class="vs-controls-grid"><select class="vs-select" id="vs-sel-book">${availableBooks.map((b) => `<option value="${b}" ${b === selectedBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}</select></div>`;
    } else if (scopeType === 'group') {
      scopeInputHtml = `<div class="vs-controls-grid"><select class="vs-select" id="vs-sel-group">${buildGroupOptgroupsHtml(selectedGroupId)}</select></div>`;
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
          ${otBooks.length ? `<div class="vs-custom-group-title">Antigo Testamento</div><div class="vs-book-pills-grid">${otBooks.map((b) => `<button type="button" class="vs-book-pill${customBooks.has(b) ? ' is-picked' : ''}" data-vs-pick-book="${b}">${escapeHtml(getBookShortAbbr(b))}</button>`).join('')}</div>` : ''}
          ${ntBooks.length ? `<div class="vs-custom-group-title">Novo Testamento</div><div class="vs-book-pills-grid">${ntBooks.map((b) => `<button type="button" class="vs-book-pill${customBooks.has(b) ? ' is-picked' : ''}" data-vs-pick-book="${b}">${escapeHtml(getBookShortAbbr(b))}</button>`).join('')}</div>` : ''}
        </div>`;
    }

    const bibleSelectHtml = bibles.length > 1
      ? `<select class="vs-select vs-select--compact" id="vs-sel-bible" style="max-width:220px;">${bibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === bible.path ? 'selected' : ''}>${escapeHtml(getPreferredBibleLabel(b))}${b.hasStrongs ? ' (Strong)' : ''}</option>`).join('')}</select>`
      : '';

    const excludedHtml = customExcluded.length
      ? `<div class="vs-excluded-bar"><span>Ocultadas:</span>${customExcluded.map((k) => `<button type="button" class="vs-excluded-pill" data-vs-restore-word="${escapeHtml(k)}">&times; ${escapeHtml(k)}</button>`).join('')}<button type="button" class="vs-chip-btn" id="vs-btn-restore-all" style="padding:3px 8px;font-size:11px;">Restaurar todas</button></div>`
      : '';

    return `
      <section class="vs-card">
        <div class="vs-card-head"><span class="vs-card-title">Escopo da Análise</span>${bibleSelectHtml}</div>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${scopeType === 'chapter' ? ' is-active' : ''}" data-vs-scope="chapter">Capítulo</button>
          <button type="button" class="vs-chip-btn${scopeType === 'book' ? ' is-active' : ''}" data-vs-scope="book">Livro</button>
          <button type="button" class="vs-chip-btn${scopeType === 'group' ? ' is-active' : ''}" data-vs-scope="group">Conjunto de livros</button>
          <button type="button" class="vs-chip-btn${scopeType === 'custom' ? ' is-active' : ''}" data-vs-scope="custom">Seleção livre</button>
        </div>
        ${scopeInputHtml}
        <div class="vs-seg-row">
          <label class="vs-toggle-label"><input type="checkbox" id="vs-chk-stopwords" ${filterStopwords ? 'checked' : ''} ${analysisMode === 'strong' ? 'disabled' : ''} /><span>Filtrar palavras vazias</span></label>
          <label class="vs-toggle-label" style="${!filterStopwords || analysisMode === 'strong' ? 'opacity:0.55;' : ''}"><input type="checkbox" id="vs-chk-thematic" ${thematicFocus ? 'checked' : ''} ${!filterStopwords || analysisMode === 'strong' ? 'disabled' : ''} /><span>Foco temático</span></label>
          <button type="button" class="vs-chip-btn${analysisMode === 'strong' ? ' is-active' : ''}" id="vs-btn-toggle-strong">${analysisMode === 'strong' ? '&#10003; Modo Strong' : 'Modo Strong'}</button>
          <select class="vs-select vs-select--compact" id="vs-sel-limit"><option value="40" ${maxWords === 40 ? 'selected' : ''}>Top 40</option><option value="75" ${maxWords === 75 ? 'selected' : ''}>Top 75</option><option value="120" ${maxWords === 120 ? 'selected' : ''}>Top 120</option></select>
        </div>
        ${excludedHtml}
      </section>`;
  }

  function buildResultsSectionHtml() {
    if (!getSelectedBible()) return '';
    if (isRunning) {
      const pct = Math.max(2, Math.min(100, Number(progressInfo.percent) || 0));
      return `<section class="vs-progress-box"><div style="font-size:14px;font-weight:700;">Analisando ${escapeHtml(progressInfo.scopeLabel || 'passagem')}...</div><div style="font-size:12px;color:var(--text-muted);">${progressInfo.done} de ${progressInfo.total} capítulo(s) (${pct}%)</div><div class="vs-progress-track"><div class="vs-progress-fill" style="width:${pct}%;"></div></div><button type="button" class="vs-chip-btn" id="vs-btn-cancel-run">Cancelar</button></section>`;
    }
    if (lastError) return `<section class="vs-card"><div style="font-size:13.5px;font-weight:700;color:#c62828;">${escapeHtml(lastError)}</div></section>`;
    if (!currentAnalysis) return '';

    if (!currentAnalysis.words.length && currentAnalysis.mode === 'strong') {
      return `${buildKpiSummaryHtml(currentAnalysis)}<section class="vs-card"><div class="vs-card-title">Sem códigos Strong nesta tradução</div><p style="margin:0;font-size:13px;color:var(--text-muted);">Escolha uma tradução com Strong no seletor acima ou desative o Modo Strong.</p></section>`;
    }

    const selectedWordObj = selectedWordKey ? currentAnalysis.words.find((w) => w.key === selectedWordKey) || null : null;
    const vizHtml = viewMode === 'bars'
      ? buildBarChartHtml(currentAnalysis, { selectedKey: selectedWordKey, visibleLimit: Math.min(maxWords, 60) })
      : (viewMode === 'table'
          ? buildWordsTableHtml(currentAnalysis, { selectedKey: selectedWordKey, visibleLimit: maxWords })
          : buildWordCloudHtml(currentAnalysis, { selectedKey: selectedWordKey, layoutMode: cloudLayout, showCounts: showCloudCounts, visibleLimit: maxWords }));

    const cloudExtraHtml = viewMode === 'cloud'
      ? `<div class="vs-seg-row" style="justify-content:space-between;"><div class="vs-seg-row"><span style="font-size:11.5px;color:var(--text-muted);font-weight:700;">Ordem:</span><button type="button" class="vs-chip-btn${cloudLayout === 'center' ? ' is-active' : ''}" data-vs-layout="center" style="padding:4px 9px;font-size:11.5px;">Centro</button><button type="button" class="vs-chip-btn${cloudLayout === 'rank' ? ' is-active' : ''}" data-vs-layout="rank" style="padding:4px 9px;font-size:11.5px;">Frequência</button><button type="button" class="vs-chip-btn${cloudLayout === 'alpha' ? ' is-active' : ''}" data-vs-layout="alpha" style="padding:4px 9px;font-size:11.5px;">A–Z</button></div><label class="vs-toggle-label" style="padding:4px 8px;font-size:11.5px;"><input type="checkbox" id="vs-chk-counts" ${showCloudCounts ? 'checked' : ''} /><span>Números</span></label></div>`
      : '';

    return `
      ${buildKpiSummaryHtml(currentAnalysis)}
      <section class="vs-card" id="vs-viz-card">
        <div class="vs-card-head">
          <span class="vs-card-title">${viewMode === 'cloud' ? 'Nuvem de Palavras' : (viewMode === 'bars' ? 'Gráfico de Frequência' : 'Tabela Completa')}</span>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${viewMode === 'cloud' ? ' is-active' : ''}" data-vs-view="cloud">&#9729;&#65039; Nuvem</button>
            <button type="button" class="vs-chip-btn${viewMode === 'bars' ? ' is-active' : ''}" data-vs-view="bars">&#128202; Barras</button>
            <button type="button" class="vs-chip-btn${viewMode === 'table' ? ' is-active' : ''}" data-vs-view="table">&#128203; Tabela</button>
          </div>
        </div>
        ${cloudExtraHtml}
        <div id="vs-viz-stage">${vizHtml}</div>
      </section>
      <div id="vs-detail-slot">${selectedWordObj ? buildWordDetailPanelHtml(selectedWordObj, currentAnalysis) : ''}</div>`;
  }

  // ==================== ARCOS ====================

  function buildArcsControlsHtml() {
    const bookOptions = [`<option value="0" ${arcsFocusBook === 0 ? 'selected' : ''}>Toda a Bíblia (66 livros)</option>`];
    for (let b = 1; b <= 66; b++) bookOptions.push(`<option value="${b}" ${arcsFocusBook === b ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`);
    const maxChap = arcsFocusBook > 0 ? (CANON_CHAPTER_COUNTS[arcsFocusBook] || 1) : 0;
    const chapterSelectHtml = arcsFocusBook > 0
      ? `<select class="vs-select vs-select--compact" id="vs-arc-sel-chapter"><option value="0" ${arcsFocusChapter === 0 ? 'selected' : ''}>Livro inteiro (${maxChap} caps.)</option>${Array.from({ length: maxChap }, (_, idx) => `<option value="${idx + 1}" ${arcsFocusChapter === idx + 1 ? 'selected' : ''}>Capítulo ${idx + 1}</option>`).join('')}</select>`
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
          <select class="vs-select" id="vs-arc-sel-book">${bookOptions.join('')}</select>
          ${chapterSelectHtml}
          <select class="vs-select vs-select--compact" id="vs-arc-sel-limit"><option value="150" ${arcsMaxLimit === 150 ? 'selected' : ''}>150 arcos</option><option value="300" ${arcsMaxLimit === 300 ? 'selected' : ''}>300 arcos</option><option value="500" ${arcsMaxLimit === 500 ? 'selected' : ''}>500 arcos</option></select>
        </div>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${arcsFilterMode === 'all' ? ' is-active' : ''}" data-arc-filter="all">Todas</button>
          <button type="button" class="vs-chip-btn${arcsFilterMode === 'cross' ? ' is-active' : ''}" data-arc-filter="cross">Apenas AT ↔ NT</button>
          <button type="button" class="vs-chip-btn${arcsFilterMode === 'ot' ? ' is-active' : ''}" data-arc-filter="ot">Só AT</button>
          <button type="button" class="vs-chip-btn${arcsFilterMode === 'nt' ? ' is-active' : ''}" data-arc-filter="nt">Só NT</button>
        </div>
      </section>`;
  }

  function buildArcsResultsHtml() {
    if (arcsRunning) {
      const pct = Math.max(2, Math.min(100, Number(arcsProgress.percent) || 0));
      return `<section class="vs-progress-box"><div style="font-size:14px;font-weight:700;">Mapeando referências cruzadas...</div><div style="font-size:12px;color:var(--text-muted);">${arcsProgress.done} de ${arcsProgress.total} livro(s) (${pct}%)</div><div class="vs-progress-track"><div class="vs-progress-fill" style="width:${pct}%;"></div></div><button type="button" class="vs-chip-btn" id="vs-arc-btn-cancel">Cancelar</button></section>`;
    }
    if (arcsError) return `<section class="vs-card"><div style="font-size:13.5px;font-weight:700;color:#c62828;">${escapeHtml(arcsError)}</div></section>`;
    if (!currentArcsData) return '';
    return `
      ${buildArcsSummaryCardsHtml(currentArcsData)}
      <section class="vs-card">${buildArcsDiagramSvgHtml(currentArcsData, { focusBook: arcsFocusBook, colorMode: arcsColorMode })}</section>
      <section class="vs-card"><div class="vs-card-head"><span class="vs-card-title">Conexões Mais Fortes</span></div>${buildTopConnectionsListHtml(currentArcsData.topConnections)}</section>`;
  }

  function renderArcsResultsOnly() {
    const slot = bodyEl && bodyEl.querySelector('#vs-arcs-results-slot');
    if (!slot) { renderBody(); return; }
    slot.innerHTML = buildArcsResultsHtml();
    bindArcsResultsEvents(slot);
    syncHeaderSubtitle();
  }

  function bindArcsControlsEvents() {
    bodyEl?.querySelector('#vs-arc-sel-book')?.addEventListener('change', (ev) => { arcsFocusBook = Number(ev.target.value) || 0; arcsFocusChapter = 0; renderBody(); runArcsAnalysis(); });
    bodyEl?.querySelector('#vs-arc-sel-chapter')?.addEventListener('change', (ev) => { arcsFocusChapter = Number(ev.target.value) || 0; runArcsAnalysis(); });
    bodyEl?.querySelector('#vs-arc-sel-limit')?.addEventListener('change', (ev) => { arcsMaxLimit = Number(ev.target.value) || 300; runArcsAnalysis(); });
    bodyEl?.querySelectorAll('[data-arc-filter]').forEach((btn) => btn.addEventListener('click', () => {
      const f = btn.getAttribute('data-arc-filter') || 'all';
      if (f === arcsFilterMode) return;
      arcsFilterMode = f; renderBody(); runArcsAnalysis();
    }));
    bodyEl?.querySelectorAll('[data-arc-color]').forEach((btn) => btn.addEventListener('click', () => {
      const c = btn.getAttribute('data-arc-color') || 'spectrum';
      if (c === arcsColorMode) return;
      arcsColorMode = c; renderBody();
    }));
  }

  function bindArcsResultsEvents(container) {
    container?.querySelector('#vs-arc-btn-cancel')?.addEventListener('click', () => { cancelActiveArcsRun(); arcsError = 'Mapeamento interrompido.'; renderArcsResultsOnly(); });
    container?.querySelectorAll('[data-arc-book]').forEach((rect) => rect.addEventListener('click', () => {
      const b = Number(rect.getAttribute('data-arc-book')) || 0;
      if (!b) return;
      arcsFocusBook = arcsFocusBook === b ? 0 : b; arcsFocusChapter = 0; renderBody(); runArcsAnalysis();
    }));
    container?.querySelectorAll('[data-arc-jump]').forEach((btn) => btn.addEventListener('click', () => {
      const [book, chapter, verse] = (btn.getAttribute('data-arc-jump') || '').split(':').map(Number);
      navigateFromPlugin({ book, chapter, verse });
    }));
  }

  async function runArcsAnalysis() {
    if (destroyed) return;
    cancelActiveArcsRun();
    const seq = ++arcsRunSeq;
    arcsAbortController = new AbortController();
    arcsRunning = true; arcsError = '';
    arcsProgress = { done: 0, total: arcsFocusBook > 0 ? 1 : 66, percent: 0 };
    renderArcsResultsOnly();
    try {
      const data = await buildCrossRefArcsData({
        focusBook: arcsFocusBook, focusChapter: arcsFocusChapter, filterMode: arcsFilterMode,
        maxArcs: arcsMaxLimit, topListLimit: 45, signal: arcsAbortController.signal,
        onProgress: (prog) => { if (!destroyed && seq === arcsRunSeq) { arcsProgress = prog; renderArcsResultsOnly(); } }
      });
      if (destroyed || seq !== arcsRunSeq) return;
      arcsRunning = false; arcsAbortController = null; currentArcsData = data; renderArcsResultsOnly();
    } catch (err) {
      if (destroyed || seq !== arcsRunSeq) return;
      arcsRunning = false; arcsAbortController = null;
      if (err && err.message === 'Análise cancelada.') return;
      arcsError = err && err.message ? err.message : 'Erro ao carregar referências cruzadas.';
      renderArcsResultsOnly();
    }
  }

  // ==================== COMPARADOR ====================

  function buildCompareSideSelectorHtml(side) {
    const isA = side === 'A';
    const curType = isA ? cmpScopeAType : cmpScopeBType;
    const curBook = isA ? cmpBookA : cmpBookB;
    const curGroup = isA ? cmpGroupA : cmpGroupB;
    const selHtml = curType === 'group'
      ? `<select class="vs-select" id="vs-cmp-sel-${side}-group">${buildGroupOptgroupsHtml(curGroup)}</select>`
      : `<select class="vs-select" id="vs-cmp-sel-${side}-book">${availableBooks.map((b) => `<option value="${b}" ${b === curBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}</select>`;
    return `
      <div class="vs-cmp-side-box ${isA ? 'vs-cmp-side-box--a' : 'vs-cmp-side-box--b'}">
        <div class="vs-card-head">
          <span class="vs-cmp-side-label">Lado ${side}</span>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${curType === 'book' ? ' is-active' : ''}" data-cmp-side-type="${side}:book" style="padding:3px 9px;font-size:11.5px;">Livro</button>
            <button type="button" class="vs-chip-btn${curType === 'group' ? ' is-active' : ''}" data-cmp-side-type="${side}:group" style="padding:3px 9px;font-size:11.5px;">Conjunto</button>
          </div>
        </div>
        ${selHtml}
      </div>`;
  }

  function buildCompareControlsHtml() {
    const bible = getSelectedBible();
    if (!bible) return '<div class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div></div>';
    const bibleSel = bibles.length > 1
      ? `<select class="vs-select vs-select--compact" id="vs-cmp-sel-bible" style="max-width:220px;">${bibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === bible.path ? 'selected' : ''}>${escapeHtml(getPreferredBibleLabel(b))}${b.hasStrongs ? ' (Strong)' : ''}</option>`).join('')}</select>`
      : '';
    return `
      <section class="vs-card">
        <div class="vs-card-head"><span class="vs-card-title">Comparador Lexical (Assinatura TF-IDF)</span>${bibleSel}</div>
        <div class="vs-seg-row">${COMPARE_PRESETS.map((p) => `<button type="button" class="vs-chip-btn${cmpActivePresetId === p.id ? ' is-active' : ''}" data-cmp-preset="${escapeHtml(p.id)}" style="padding:4px 10px;font-size:11.8px;">${escapeHtml(p.label)}</button>`).join('')}</div>
        <div class="vs-cmp-sides-grid">${buildCompareSideSelectorHtml('A')}${buildCompareSideSelectorHtml('B')}</div>
        <div class="vs-seg-row" style="justify-content:space-between;">
          <div class="vs-seg-row">
            <label class="vs-toggle-label"><input type="checkbox" id="vs-cmp-chk-stopwords" ${filterStopwords ? 'checked' : ''} ${analysisMode === 'strong' ? 'disabled' : ''} /><span>Filtrar vazias</span></label>
            <label class="vs-toggle-label"><input type="checkbox" id="vs-cmp-chk-thematic" ${thematicFocus ? 'checked' : ''} ${!filterStopwords || analysisMode === 'strong' ? 'disabled' : ''} /><span>Foco temático</span></label>
            <button type="button" class="vs-chip-btn${analysisMode === 'strong' ? ' is-active' : ''}" id="vs-cmp-btn-strong">${analysisMode === 'strong' ? '&#10003; Strong' : 'Strong'}</button>
          </div>
          <button type="button" class="vs-chip-btn is-active" id="vs-cmp-btn-run">&#9878;&#65039; Comparar</button>
        </div>
      </section>`;
  }

  function buildCompareResultsHtml() {
    if (!getSelectedBible()) return '';
    if (cmpRunning) {
      const pct = Math.max(2, Math.min(100, Number(cmpProgress.percent) || 0));
      return `<section class="vs-progress-box"><div style="font-size:14px;font-weight:700;">Comparando Lado ${escapeHtml(cmpProgress.phase || 'A')}...</div><div style="font-size:12px;color:var(--text-muted);">${pct}%</div><div class="vs-progress-track"><div class="vs-progress-fill" style="width:${pct}%;"></div></div><button type="button" class="vs-chip-btn" id="vs-cmp-btn-cancel">Cancelar</button></section>`;
    }
    if (cmpError) return `<section class="vs-card"><div style="color:#c62828;font-weight:700;">${escapeHtml(cmpError)}</div></section>`;
    if (!currentCompareData) return '';
    return `
      ${buildCompareSummaryCardsHtml(currentCompareData)}
      ${buildCompareDistinctiveHtml(currentCompareData)}
      <section class="vs-card"><div class="vs-card-head"><span class="vs-card-title">Vocabulário Compartilhado (Ponte)</span></div>${buildCompareSharedHtml(currentCompareData)}</section>`;
  }

  function renderCompareResultsOnly() {
    const slot = bodyEl && bodyEl.querySelector('#vs-cmp-results-slot');
    if (!slot) { renderBody(); return; }
    slot.innerHTML = buildCompareResultsHtml();
    bindCompareResultsEvents(slot);
    syncHeaderSubtitle();
  }

  function bindCompareControlsEvents() {
    bodyEl?.querySelector('#vs-cmp-sel-bible')?.addEventListener('change', async (ev) => { selectedBiblePath = ev.target.value || ''; await ensureBookAndChapterOptions(); if (!destroyed) { renderBody(); runCompareAnalysis(); } });
    bodyEl?.querySelectorAll('[data-cmp-preset]').forEach((btn) => btn.addEventListener('click', () => {
      const p = COMPARE_PRESETS.find((x) => x.id === btn.getAttribute('data-cmp-preset'));
      if (!p) return;
      cmpActivePresetId = p.id;
      cmpScopeAType = p.scopeA.type === 'group' ? 'group' : 'book';
      if (p.scopeA.book) cmpBookA = p.scopeA.book;
      if (p.scopeA.groupId) cmpGroupA = p.scopeA.groupId;
      cmpScopeBType = p.scopeB.type === 'group' ? 'group' : 'book';
      if (p.scopeB.book) cmpBookB = p.scopeB.book;
      if (p.scopeB.groupId) cmpGroupB = p.scopeB.groupId;
      renderBody(); runCompareAnalysis();
    }));
    bodyEl?.querySelectorAll('[data-cmp-side-type]').forEach((btn) => btn.addEventListener('click', () => {
      const [side, nextType] = (btn.getAttribute('data-cmp-side-type') || '').split(':');
      if (side === 'A') cmpScopeAType = nextType; else cmpScopeBType = nextType;
      cmpActivePresetId = ''; renderBody();
    }));
    bodyEl?.querySelector('#vs-cmp-sel-A-book')?.addEventListener('change', (ev) => { cmpBookA = Number(ev.target.value) || 1; cmpActivePresetId = ''; });
    bodyEl?.querySelector('#vs-cmp-sel-A-group')?.addEventListener('change', (ev) => { cmpGroupA = ev.target.value || 'gospels'; cmpActivePresetId = ''; });
    bodyEl?.querySelector('#vs-cmp-sel-B-book')?.addEventListener('change', (ev) => { cmpBookB = Number(ev.target.value) || 1; cmpActivePresetId = ''; });
    bodyEl?.querySelector('#vs-cmp-sel-B-group')?.addEventListener('change', (ev) => { cmpGroupB = ev.target.value || 'synoptics'; cmpActivePresetId = ''; });
    bodyEl?.querySelector('#vs-cmp-chk-stopwords')?.addEventListener('change', (ev) => { filterStopwords = Boolean(ev.target.checked); renderBody(); runCompareAnalysis(); });
    bodyEl?.querySelector('#vs-cmp-chk-thematic')?.addEventListener('change', (ev) => { thematicFocus = Boolean(ev.target.checked); renderBody(); runCompareAnalysis(); });
    bodyEl?.querySelector('#vs-cmp-btn-strong')?.addEventListener('click', () => { analysisMode = analysisMode === 'strong' ? 'words' : 'strong'; renderBody(); runCompareAnalysis(); });
    bodyEl?.querySelector('#vs-cmp-btn-run')?.addEventListener('click', () => runCompareAnalysis());
  }

  function bindCompareResultsEvents(container) {
    container?.querySelector('#vs-cmp-btn-cancel')?.addEventListener('click', () => { cancelActiveCompareRun(); cmpError = 'Comparação interrompida.'; renderCompareResultsOnly(); });
    container?.querySelectorAll('[data-cmp-jump]').forEach((btn) => btn.addEventListener('click', () => {
      const [book, chapter, verse] = (btn.getAttribute('data-cmp-jump') || '').split(':').map(Number);
      navigateFromPlugin({ book, chapter, verse });
    }));
    container?.querySelectorAll('[data-cmp-dict]').forEach((btn) => btn.addEventListener('click', () => {
      const term = btn.getAttribute('data-cmp-dict') || '';
      const isStrong = Boolean(currentCompareData && currentCompareData.mode === 'strong');
      lookupFromPlugin(term, { moduleHint: isStrong ? 'strong' : '' });
    }));
  }

  async function runCompareAnalysis() {
    const bible = getSelectedBible();
    if (!bible || destroyed) return;
    cancelActiveCompareRun();
    const seq = ++cmpRunSeq;
    cmpAbortController = new AbortController();
    cmpRunning = true; cmpError = ''; cmpProgress = { phase: 'A', scopeLabel: '', percent: 0 };
    renderCompareResultsOnly();
    try {
      const data = await compareBibleScopes({
        bible,
        scopeA: cmpScopeAType === 'group' ? { type: 'group', groupId: cmpGroupA } : { type: 'book', book: cmpBookA },
        scopeB: cmpScopeBType === 'group' ? { type: 'group', groupId: cmpGroupB } : { type: 'book', book: cmpBookB },
        mode: analysisMode, filterStopwords, thematicFocus, signal: cmpAbortController.signal,
        onProgress: (prog) => { if (!destroyed && seq === cmpRunSeq) { cmpProgress = prog; renderCompareResultsOnly(); } }
      });
      if (destroyed || seq !== cmpRunSeq) return;
      cmpRunning = false; cmpAbortController = null; currentCompareData = data; renderCompareResultsOnly();
    } catch (err) {
      if (destroyed || seq !== cmpRunSeq) return;
      cmpRunning = false; cmpAbortController = null;
      if (err && err.message === 'Análise cancelada.') return;
      cmpError = err && err.message ? err.message : 'Erro ao comparar.';
      renderCompareResultsOnly();
    }
  }

  // ==================== BIBLIOTECA ====================

  function buildXrayControlsHtml() {
    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Bíblia como Biblioteca (66 Livros)</span>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${xraySizeMetric === 'verses' ? ' is-active' : ''}" data-xray-metric="verses" style="padding:4px 9px;font-size:11.5px;">Versículos</button>
            <button type="button" class="vs-chip-btn${xraySizeMetric === 'places' ? ' is-active' : ''}" data-xray-metric="places" style="padding:4px 9px;font-size:11.5px;">Locais</button>
          </div>
        </div>
        <div class="vs-controls-grid">
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${xrayTestament === 'all' ? ' is-active' : ''}" data-xray-testament="all">Todos</button>
            <button type="button" class="vs-chip-btn${xrayTestament === 'AT' ? ' is-active' : ''}" data-xray-testament="AT">AT (39)</button>
            <button type="button" class="vs-chip-btn${xrayTestament === 'NT' ? ' is-active' : ''}" data-xray-testament="NT">NT (27)</button>
          </div>
          <select class="vs-select vs-select--compact" id="vs-xray-sel-sort">
            <option value="canon" ${xraySortBy === 'canon' ? 'selected' : ''}>Ordem Canônica</option>
            <option value="verses" ${xraySortBy === 'verses' ? 'selected' : ''}>Mais Versículos</option>
            <option value="chapters" ${xraySortBy === 'chapters' ? 'selected' : ''}>Mais Capítulos</option>
            <option value="places" ${xraySortBy === 'places' ? 'selected' : ''}>Mais Locais</option>
            <option value="genre" ${xraySortBy === 'genre' ? 'selected' : ''}>Por Gênero</option>
          </select>
        </div>
      </section>`;
  }

  function buildXrayResultsHtml() {
    if (xrayLoading) return '<section class="vs-progress-box"><div style="font-weight:700;">Montando Raio-X Canônico...</div></section>';
    if (xrayError) return `<section class="vs-card"><div style="color:#c62828;font-weight:700;">${escapeHtml(xrayError)}</div></section>`;
    if (!currentXrayData) return '';
    const selObj = xraySelectedBook ? (currentXrayData.allBooks || []).find((b) => b.book === xraySelectedBook) || null : null;
    return `
      ${buildXraySummaryCardsHtml(currentXrayData)}
      <section class="vs-card"><div class="vs-card-title">Distribuição por Gênero Literário</div>${buildXrayGenreBarHtml(currentXrayData, { activeGenre: xrayGenre })}</section>
      <section class="vs-card"><div class="vs-card-title">Estante Proporcional (${currentXrayData.books.length})</div>${buildXrayShelfHtml(currentXrayData, { selectedBook: xraySelectedBook, sizeMetric: xraySizeMetric })}</section>
      <div id="vs-xray-detail-slot">${selObj ? buildXrayBookDetailHtml(selObj) : ''}</div>`;
  }

  function renderXrayResultsOnly() {
    const slot = bodyEl && bodyEl.querySelector('#vs-xray-results-slot');
    if (!slot) { renderBody(); return; }
    slot.innerHTML = buildXrayResultsHtml();
    bindXrayResultsEvents(slot);
    syncHeaderSubtitle();
  }

  function bindXrayControlsEvents() {
    bodyEl?.querySelectorAll('[data-xray-testament]').forEach((btn) => btn.addEventListener('click', () => {
      const t = btn.getAttribute('data-xray-testament') || 'all';
      if (t === xrayTestament) return;
      xrayTestament = t; renderBody(); runXrayAnalysis();
    }));
    bodyEl?.querySelector('#vs-xray-sel-sort')?.addEventListener('change', (ev) => { xraySortBy = ev.target.value || 'canon'; runXrayAnalysis(); });
    bodyEl?.querySelectorAll('[data-xray-metric]').forEach((btn) => btn.addEventListener('click', () => {
      const m = btn.getAttribute('data-xray-metric') || 'verses';
      if (m === xraySizeMetric) return;
      xraySizeMetric = m; renderBody();
    }));
  }

  function bindXrayResultsEvents(container) {
    container?.querySelectorAll('[data-xray-genre]').forEach((el) => el.addEventListener('click', () => {
      const g = el.getAttribute('data-xray-genre') || 'all';
      xrayGenre = xrayGenre === g ? 'all' : g; runXrayAnalysis();
    }));
    container?.querySelectorAll('[data-xray-book]').forEach((btn) => btn.addEventListener('click', () => {
      const b = Number(btn.getAttribute('data-xray-book')) || 0;
      xraySelectedBook = xraySelectedBook === b ? 0 : b; renderXrayResultsOnly();
    }));
    container?.querySelector('#vs-xray-close-detail')?.addEventListener('click', () => { xraySelectedBook = 0; renderXrayResultsOnly(); });
    container?.querySelectorAll('[data-xray-open-book]').forEach((btn) => btn.addEventListener('click', () => navigateFromPlugin({ book: Number(btn.getAttribute('data-xray-open-book')), chapter: 1, verse: 1 })));
    container?.querySelectorAll('[data-xray-open-words]').forEach((btn) => btn.addEventListener('click', () => jumpToWordsForBook(Number(btn.getAttribute('data-xray-open-words')))));
    container?.querySelectorAll('[data-xray-open-arcs]').forEach((btn) => btn.addEventListener('click', () => jumpToArcsForBook(Number(btn.getAttribute('data-xray-open-arcs')))));
  }

  async function runXrayAnalysis() {
    if (destroyed) return;
    const seq = ++xrayRunSeq;
    xrayLoading = true; xrayError = ''; renderXrayResultsOnly();
    try {
      const data = await buildCanonXrayData({ sortBy: xraySortBy, filterTestament: xrayTestament, filterGenre: xrayGenre });
      if (destroyed || seq !== xrayRunSeq) return;
      xrayLoading = false; currentXrayData = data; renderXrayResultsOnly();
    } catch (err) {
      if (destroyed || seq !== xrayRunSeq) return;
      xrayLoading = false; xrayError = err && err.message ? err.message : 'Erro ao montar Biblioteca.'; renderXrayResultsOnly();
    }
  }

  // ==================== CONEXÕES ====================

  function buildCoocControlsHtml() {
    const bible = getSelectedBible();
    if (!bible) return '<div class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div></div>';
    const bibleSel = bibles.length > 1
      ? `<select class="vs-select vs-select--compact" id="vs-cooc-sel-bible" style="max-width:220px;">${bibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === bible.path ? 'selected' : ''}>${escapeHtml(getPreferredBibleLabel(b))}${b.hasStrongs ? ' (Strong)' : ''}</option>`).join('')}</select>`
      : '';
    const isStrongSub = coocSubMode === 'strong';
    const curScopeType = isStrongSub ? strongScopeType : coocScopeType;
    const curBook = isStrongSub ? strongBook : coocBook;
    const curGroup = isStrongSub ? strongGroup : coocGroup;
    const scopePicker = curScopeType === 'book'
      ? `<select class="vs-select" id="vs-cooc-sel-book">${availableBooks.map((b) => `<option value="${b}" ${b === curBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}</select>`
      : `<select class="vs-select" id="vs-cooc-sel-group">${buildGroupOptgroupsHtml(curGroup)}</select>`;

    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${!isStrongSub ? ' is-active' : ''}" data-cooc-sub="network">&#128376;&#65039; Rede Semântica</button>
            <button type="button" class="vs-chip-btn${isStrongSub ? ' is-active' : ''}" data-cooc-sub="strong">&#128292; Traduções Strong</button>
          </div>
          ${bibleSel}
        </div>
        ${isStrongSub ? `
          <div class="vs-cooc-input-row">
            <input type="text" class="vs-cooc-input" id="vs-strong-input" value="${escapeHtml(strongCode)}" placeholder="Ex.: H7307, G26, G4102..." autocomplete="off" />
            <button type="button" class="vs-chip-btn is-active" id="vs-cooc-btn-run">Analisar</button>
          </div>
          <div class="vs-seg-row">${STRONG_PRESETS.map((p) => `<button type="button" class="vs-chip-btn${strongCode.toUpperCase() === p.code ? ' is-active' : ''}" data-strong-preset="${escapeHtml(p.code)}" style="padding:3px 9px;font-size:11.5px;">${escapeHtml(p.label)}</button>`).join('')}</div>
        ` : `
          <div class="vs-cooc-input-row">
            <input type="text" class="vs-cooc-input" id="vs-cooc-input" value="${escapeHtml(coocTerm)}" placeholder="Palavra central..." autocomplete="off" />
            <select class="vs-select vs-select--compact" id="vs-cooc-sel-radius">
              <option value="0" ${coocWindowRadius === 0 ? 'selected' : ''}>Mesmo vers.</option>
              <option value="1" ${coocWindowRadius === 1 ? 'selected' : ''}>Raio ±1</option>
              <option value="2" ${coocWindowRadius === 2 ? 'selected' : ''}>Raio ±2</option>
              <option value="3" ${coocWindowRadius === 3 ? 'selected' : ''}>Raio ±3</option>
              <option value="5" ${coocWindowRadius === 5 ? 'selected' : ''}>Raio ±5</option>
            </select>
            <button type="button" class="vs-chip-btn is-active" id="vs-cooc-btn-run">Mapear</button>
          </div>
          <div class="vs-seg-row">${COOCCURRENCE_PRESETS.map((t) => `<button type="button" class="vs-chip-btn${normalizeWordKey(coocTerm) === normalizeWordKey(t) ? ' is-active' : ''}" data-cooc-preset="${escapeHtml(t)}" style="padding:3px 9px;font-size:11.5px;">${escapeHtml(t)}</button>`).join('')}</div>
        `}
        <div class="vs-controls-grid">
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${curScopeType === 'group' ? ' is-active' : ''}" data-cooc-scope-type="group" style="padding:4px 9px;font-size:11.5px;">Conjunto</button>
            <button type="button" class="vs-chip-btn${curScopeType === 'book' ? ' is-active' : ''}" data-cooc-scope-type="book" style="padding:4px 9px;font-size:11.5px;">Livro</button>
          </div>
          ${scopePicker}
        </div>
      </section>`;
  }

  function buildCoocResultsHtml() {
    if (!getSelectedBible()) return '';
    if (coocRunning) {
      const pct = Math.max(2, Math.min(100, Number(coocProgress.percent) || 0));
      return `<section class="vs-progress-box"><div style="font-weight:700;">Processando...</div><div style="font-size:12px;color:var(--text-muted);">${coocProgress.done} de ${coocProgress.total} caps. (${pct}%)</div><div class="vs-progress-track"><div class="vs-progress-fill" style="width:${pct}%;"></div></div><button type="button" class="vs-chip-btn" id="vs-cooc-btn-cancel">Cancelar</button></section>`;
    }
    if (coocError) return `<section class="vs-card"><div style="color:#c62828;font-weight:700;">${escapeHtml(coocError)}</div></section>`;
    if (coocSubMode === 'strong') {
      if (!currentStrongData) return '';
      const selTr = strongSelectedKey ? (currentStrongData.translations || []).find((t) => t.key === strongSelectedKey) || null : null;
      return `${buildStrongSummaryCardsHtml(currentStrongData)}<section class="vs-card"><div class="vs-card-title">Traduções de ${escapeHtml(currentStrongData.strongCode)}</div>${buildStrongTranslationsHtml(currentStrongData, { selectedKey: strongSelectedKey })}</section>${selTr ? buildStrongDetailPanelHtml(selTr, currentStrongData) : ''}`;
    }
    if (!currentCoocData) return '';
    const selN = coocSelectedNodeKey ? (currentCoocData.neighbors || []).find((n) => n.key === coocSelectedNodeKey) || null : null;
    return `${buildCoocSummaryCardsHtml(currentCoocData)}<section class="vs-card"><div class="vs-card-title">Teia de Coocorrência Semântica</div>${buildCoocNetworkSvgHtml(currentCoocData, { selectedKey: coocSelectedNodeKey })}</section>${selN ? buildCoocDetailPanelHtml(selN, currentCoocData) : ''}`;
  }

  function renderCoocResultsOnly() {
    const slot = bodyEl && bodyEl.querySelector('#vs-cooc-results-slot');
    if (!slot) { renderBody(); return; }
    slot.innerHTML = buildCoocResultsHtml();
    bindCoocResultsEvents(slot);
    syncHeaderSubtitle();
  }

  function bindCoocControlsEvents() {
    bodyEl?.querySelector('#vs-cooc-sel-bible')?.addEventListener('change', async (ev) => { selectedBiblePath = ev.target.value || ''; await ensureBookAndChapterOptions(); if (!destroyed) { renderBody(); runCoocOrStrongAnalysis(); } });
    bodyEl?.querySelectorAll('[data-cooc-sub]').forEach((btn) => btn.addEventListener('click', () => {
      const s = btn.getAttribute('data-cooc-sub') || 'network';
      if (s === coocSubMode) return;
      cancelActiveCoocRun(); coocSubMode = s; coocError = ''; renderBody();
      if ((s === 'network' && !currentCoocData) || (s === 'strong' && !currentStrongData)) runCoocOrStrongAnalysis();
    }));
    const coocInput = bodyEl?.querySelector('#vs-cooc-input');
    coocInput?.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { coocTerm = coocInput.value.trim(); coocSelectedNodeKey = ''; runCoocOrStrongAnalysis(); } });
    const strongInput = bodyEl?.querySelector('#vs-strong-input');
    strongInput?.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { strongCode = strongInput.value.trim().toUpperCase(); strongSelectedKey = ''; runCoocOrStrongAnalysis(); } });
    bodyEl?.querySelector('#vs-cooc-sel-radius')?.addEventListener('change', (ev) => { coocWindowRadius = Number(ev.target.value) || 0; coocSelectedNodeKey = ''; runCoocOrStrongAnalysis(); });
    bodyEl?.querySelectorAll('[data-cooc-preset]').forEach((btn) => btn.addEventListener('click', () => { coocTerm = btn.getAttribute('data-cooc-preset') || 'graça'; coocSelectedNodeKey = ''; renderBody(); runCoocOrStrongAnalysis(); }));
    bodyEl?.querySelectorAll('[data-strong-preset]').forEach((btn) => btn.addEventListener('click', () => { strongCode = btn.getAttribute('data-strong-preset') || 'G5485'; strongSelectedKey = ''; renderBody(); runCoocOrStrongAnalysis(); }));
    bodyEl?.querySelectorAll('[data-cooc-scope-type]').forEach((btn) => btn.addEventListener('click', () => {
      const t = btn.getAttribute('data-cooc-scope-type') || 'group';
      if (coocSubMode === 'strong') strongScopeType = t; else coocScopeType = t;
      renderBody();
    }));
    bodyEl?.querySelector('#vs-cooc-sel-book')?.addEventListener('change', (ev) => { const b = Number(ev.target.value) || 1; if (coocSubMode === 'strong') strongBook = b; else coocBook = b; runCoocOrStrongAnalysis(); });
    bodyEl?.querySelector('#vs-cooc-sel-group')?.addEventListener('change', (ev) => { const g = ev.target.value || 'nt'; if (coocSubMode === 'strong') strongGroup = g; else coocGroup = g; runCoocOrStrongAnalysis(); });
    bodyEl?.querySelector('#vs-cooc-btn-run')?.addEventListener('click', () => {
      if (coocSubMode === 'strong') { if (strongInput) strongCode = strongInput.value.trim().toUpperCase(); strongSelectedKey = ''; }
      else { if (coocInput) coocTerm = coocInput.value.trim(); coocSelectedNodeKey = ''; }
      runCoocOrStrongAnalysis();
    });
  }

  function bindCoocResultsEvents(container) {
    container?.querySelector('#vs-cooc-btn-cancel')?.addEventListener('click', () => { cancelActiveCoocRun(); coocError = 'Análise interrompida.'; renderCoocResultsOnly(); });
    container?.querySelectorAll('[data-cooc-node]').forEach((el) => el.addEventListener('click', () => { const k = el.getAttribute('data-cooc-node') || ''; coocSelectedNodeKey = coocSelectedNodeKey === k ? '' : k; renderCoocResultsOnly(); }));
    container?.querySelector('#vs-cooc-close-detail')?.addEventListener('click', () => { coocSelectedNodeKey = ''; renderCoocResultsOnly(); });
    container?.querySelectorAll('[data-cooc-recenter]').forEach((btn) => btn.addEventListener('click', () => { coocTerm = btn.getAttribute('data-cooc-recenter') || ''; coocSelectedNodeKey = ''; renderBody(); runCoocOrStrongAnalysis(); }));
    container?.querySelectorAll('[data-strong-word]').forEach((btn) => btn.addEventListener('click', () => { const k = btn.getAttribute('data-strong-word') || ''; strongSelectedKey = strongSelectedKey === k ? '' : k; renderCoocResultsOnly(); }));
    container?.querySelector('#vs-strong-close-detail')?.addEventListener('click', () => { strongSelectedKey = ''; renderCoocResultsOnly(); });
    container?.querySelectorAll('[data-cooc-dict]').forEach((btn) => btn.addEventListener('click', () => {
      const term = btn.getAttribute('data-cooc-dict') || '';
      const isStrongHint = btn.getAttribute('data-cooc-dict-strong') === '1';
      lookupFromPlugin(term, { moduleHint: isStrongHint ? 'strong' : '' });
    }));
    container?.querySelectorAll('[data-cooc-jump]').forEach((btn) => btn.addEventListener('click', () => {
      const [book, chapter, verse] = (btn.getAttribute('data-cooc-jump') || '').split(':').map(Number);
      navigateFromPlugin({ book, chapter, verse });
    }));
  }

  async function runCoocOrStrongAnalysis() {
    const bible = getSelectedBible();
    if (!bible || destroyed) return;
    cancelActiveCoocRun();
    const seq = ++coocRunSeq;
    coocAbortController = new AbortController();
    coocRunning = true; coocError = ''; coocProgress = { done: 0, total: 1, percent: 0, scopeLabel: '' };
    renderCoocResultsOnly();
    try {
      if (coocSubMode === 'strong') {
        const data = await analyzeStrongTranslations({
          bible, strongCode,
          scope: strongScopeType === 'book' ? { type: 'book', book: strongBook } : { type: 'group', groupId: strongGroup },
          signal: coocAbortController.signal,
          onProgress: (p) => { if (!destroyed && seq === coocRunSeq) { coocProgress = p; renderCoocResultsOnly(); } }
        });
        if (destroyed || seq !== coocRunSeq) return;
        coocRunning = false; coocAbortController = null; currentStrongData = data; renderCoocResultsOnly();
      } else {
        const data = await analyzeWordCooccurrence({
          bible, term: coocTerm,
          scope: coocScopeType === 'book' ? { type: 'book', book: coocBook } : { type: 'group', groupId: coocGroup },
          windowRadius: coocWindowRadius, filterStopwords: true, thematicFocus: true, maxNeighbors: 18,
          signal: coocAbortController.signal,
          onProgress: (p) => { if (!destroyed && seq === coocRunSeq) { coocProgress = p; renderCoocResultsOnly(); } }
        });
        if (destroyed || seq !== coocRunSeq) return;
        coocRunning = false; coocAbortController = null; currentCoocData = data; renderCoocResultsOnly();
      }
    } catch (err) {
      if (destroyed || seq !== coocRunSeq) return;
      coocRunning = false; coocAbortController = null;
      if (err && err.message === 'Análise cancelada.') return;
      coocError = err && err.message ? err.message : 'Erro ao processar conexões.';
      renderCoocResultsOnly();
    }
  }

  // ==================== NÚMEROS & PERGUNTAS ====================

  function buildNumqControlsHtml() {
    const bible = getSelectedBible();
    if (!bible) return '<div class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div></div>';
    const bibleSel = bibles.length > 1
      ? `<select class="vs-select vs-select--compact" id="vs-numq-sel-bible" style="max-width:220px;">${bibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === bible.path ? 'selected' : ''}>${escapeHtml(getPreferredBibleLabel(b))}</option>`).join('')}</select>`
      : '';
    const scopePicker = numqScopeType === 'book'
      ? `<select class="vs-select" id="vs-numq-sel-book">${availableBooks.map((b) => `<option value="${b}" ${b === numqBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}</select>`
      : `<select class="vs-select" id="vs-numq-sel-group">${buildGroupOptgroupsHtml(numqGroup)}</select>`;
    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${numqSubMode === 'numbers' ? ' is-active' : ''}" data-numq-sub="numbers">&#128290; Números Bíblicos</button>
            <button type="button" class="vs-chip-btn${numqSubMode === 'questions' ? ' is-active' : ''}" data-numq-sub="questions">&#10067; Radar de Perguntas</button>
          </div>
          ${bibleSel}
        </div>
        <div class="vs-controls-grid">
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${numqScopeType === 'group' ? ' is-active' : ''}" data-numq-scope-type="group" style="padding:4px 9px;font-size:11.5px;">Conjunto</button>
            <button type="button" class="vs-chip-btn${numqScopeType === 'book' ? ' is-active' : ''}" data-numq-scope-type="book" style="padding:4px 9px;font-size:11.5px;">Livro</button>
          </div>
          ${scopePicker}
        </div>
      </section>`;
  }

  function buildNumqResultsHtml() {
    if (!getSelectedBible()) return '';
    if (numqRunning) {
      const pct = Math.max(2, Math.min(100, Number(numqProgress.percent) || 0));
      return `<section class="vs-progress-box"><div style="font-weight:700;">Processando...</div><div style="font-size:12px;color:var(--text-muted);">${numqProgress.done} de ${numqProgress.total} caps. (${pct}%)</div><div class="vs-progress-track"><div class="vs-progress-fill" style="width:${pct}%;"></div></div><button type="button" class="vs-chip-btn" id="vs-numq-btn-cancel">Cancelar</button></section>`;
    }
    if (numqError) return `<section class="vs-card"><div style="color:#c62828;font-weight:700;">${escapeHtml(numqError)}</div></section>`;
    if (numqSubMode === 'questions') {
      if (!currentQuestionsData) return '';
      const distHtml = buildQuestionsDistributionHtml(currentQuestionsData);
      return `${buildQuestionsSummaryCardsHtml(currentQuestionsData)}<section class="vs-card"><div class="vs-card-title">Tipos de Perguntas</div>${buildQuestionsCategoriesHtml(currentQuestionsData, { activeCategory: numqActiveQCat })}${distHtml ? `<div style="margin-top:6px;">${distHtml}</div>` : ''}</section><section class="vs-card"><div class="vs-card-title">Perguntas Encontradas</div>${buildQuestionsListHtml(currentQuestionsData, { activeCategory: numqActiveQCat })}</section>`;
    }
    if (!currentNumbersData) return '';
    const activeNumId = numqSelectedNumberId || currentNumbersData.topNumberId || '7';
    const selNumObj = (currentNumbersData.numbers || []).find((n) => n.id === activeNumId) || null;
    return `${buildNumbersSummaryCardsHtml(currentNumbersData)}<section class="vs-card"><div class="vs-card-title">Frequência dos 8 Números Simbólicos</div>${buildNumbersGridHtml(currentNumbersData, { selectedId: selNumObj ? selNumObj.id : '' })}</section>${selNumObj ? buildNumberDetailPanelHtml(selNumObj, currentNumbersData) : ''}`;
  }

  function renderNumqResultsOnly() {
    const slot = bodyEl && bodyEl.querySelector('#vs-numq-results-slot');
    if (!slot) { renderBody(); return; }
    slot.innerHTML = buildNumqResultsHtml();
    bindNumqResultsEvents(slot);
    syncHeaderSubtitle();
  }

  function bindNumqControlsEvents() {
    bodyEl?.querySelector('#vs-numq-sel-bible')?.addEventListener('change', async (ev) => { selectedBiblePath = ev.target.value || ''; await ensureBookAndChapterOptions(); if (!destroyed) { renderBody(); runNumqAnalysis(); } });
    bodyEl?.querySelectorAll('[data-numq-sub]').forEach((btn) => btn.addEventListener('click', () => {
      const s = btn.getAttribute('data-numq-sub') || 'numbers';
      if (s === numqSubMode) return;
      cancelActiveNumqRun(); numqSubMode = s; numqError = ''; renderBody();
      if ((s === 'numbers' && !currentNumbersData) || (s === 'questions' && !currentQuestionsData)) runNumqAnalysis();
    }));
    bodyEl?.querySelectorAll('[data-numq-scope-type]').forEach((btn) => btn.addEventListener('click', () => {
      const t = btn.getAttribute('data-numq-scope-type') || 'group';
      if (t === numqScopeType) return;
      numqScopeType = t; renderBody(); runNumqAnalysis();
    }));
    bodyEl?.querySelector('#vs-numq-sel-book')?.addEventListener('change', (ev) => { numqBook = Number(ev.target.value) || 1; numqSelectedNumberId = ''; numqActiveQCat = 'all'; runNumqAnalysis(); });
    bodyEl?.querySelector('#vs-numq-sel-group')?.addEventListener('change', (ev) => { numqGroup = ev.target.value || 'gospels'; numqSelectedNumberId = ''; numqActiveQCat = 'all'; runNumqAnalysis(); });
  }

  function bindNumqResultsEvents(container) {
    container?.querySelector('#vs-numq-btn-cancel')?.addEventListener('click', () => { cancelActiveNumqRun(); numqError = 'Análise interrompida.'; renderNumqResultsOnly(); });
    container?.querySelectorAll('[data-numq-number]').forEach((btn) => btn.addEventListener('click', () => { numqSelectedNumberId = btn.getAttribute('data-numq-number') || ''; renderNumqResultsOnly(); }));
    container?.querySelector('#vs-num-close-detail')?.addEventListener('click', () => { numqSelectedNumberId = '__none__'; renderNumqResultsOnly(); });
    container?.querySelectorAll('[data-q-cat]').forEach((btn) => btn.addEventListener('click', () => { const c = btn.getAttribute('data-q-cat') || 'all'; numqActiveQCat = numqActiveQCat === c ? 'all' : c; renderNumqResultsOnly(); }));
    container?.querySelectorAll('[data-numq-jump]').forEach((btn) => btn.addEventListener('click', () => {
      const [book, chapter, verse] = (btn.getAttribute('data-numq-jump') || '').split(':').map(Number);
      navigateFromPlugin({ book, chapter, verse });
    }));
  }

  async function runNumqAnalysis() {
    const bible = getSelectedBible();
    if (!bible || destroyed) return;
    cancelActiveNumqRun();
    const seq = ++numqRunSeq;
    numqAbortController = new AbortController();
    numqRunning = true; numqError = ''; numqProgress = { done: 0, total: 1, percent: 0, scopeLabel: '' };
    renderNumqResultsOnly();
    const scope = numqScopeType === 'book' ? { type: 'book', book: numqBook } : { type: 'group', groupId: numqGroup };
    try {
      if (numqSubMode === 'questions') {
        const data = await analyzeRhetoricalQuestions({
          bible, scope, signal: numqAbortController.signal,
          onProgress: (p) => { if (!destroyed && seq === numqRunSeq) { numqProgress = p; renderNumqResultsOnly(); } }
        });
        if (destroyed || seq !== numqRunSeq) return;
        numqRunning = false; numqAbortController = null; currentQuestionsData = data; numqActiveQCat = 'all'; renderNumqResultsOnly();
      } else {
        const data = await analyzeBiblicalNumbers({
          bible, scope, signal: numqAbortController.signal,
          onProgress: (p) => { if (!destroyed && seq === numqRunSeq) { numqProgress = p; renderNumqResultsOnly(); } }
        });
        if (destroyed || seq !== numqRunSeq) return;
        numqRunning = false; numqAbortController = null; currentNumbersData = data;
        if (!numqSelectedNumberId || numqSelectedNumberId === '__none__') numqSelectedNumberId = data.topNumberId || '7';
        renderNumqResultsOnly();
      }
    } catch (err) {
      if (destroyed || seq !== numqRunSeq) return;
      numqRunning = false; numqAbortController = null;
      if (err && err.message === 'Análise cancelada.') return;
      numqError = err && err.message ? err.message : 'Erro ao processar análise.';
      renderNumqResultsOnly();
    }
  }

  // ==================== RENDERIZAÇÃO GERAL DO HUB ====================

  function renderResultsOnly() {
    const slot = bodyEl && bodyEl.querySelector('#vs-results-slot');
    if (!slot) { renderBody(); return; }
    slot.innerHTML = buildResultsSectionHtml();
    bindResultsEvents(slot);
    syncHeaderSubtitle();
  }

  function renderBody() {
    if (!bodyEl || destroyed) return;
    runPluginCleanup();
    syncHeaderSubtitle();

    if (activeHubTab === 'roadmap') { bodyEl.innerHTML = buildRoadmapTabHtml(); return; }
    if (activeHubTab === 'feasts') { renderFeastsTab(bodyEl, { onNavigateVerse: navigateFromPlugin }); return; }
    if (activeHubTab === 'converter') { renderConverterTab(bodyEl, { onNavigateVerse: navigateFromPlugin }); return; }
    if (activeHubTab === 'compass') { renderCompassTab(bodyEl, { onNavigateVerse: navigateFromPlugin }); return; }
    if (activeHubTab === 'harmony') { renderHarmonyTab(bodyEl, { onNavigateVerse: navigateFromPlugin }); return; }
    if (activeHubTab === 'parables') { renderParablesTab(bodyEl, { onNavigateVerse: navigateFromPlugin }); return; }
    if (activeHubTab === 'miracles') { renderMiraclesTab(bodyEl, { onNavigateVerse: navigateFromPlugin }); return; }
    if (activeHubTab === 'prophecies') { renderPropheciesTab(bodyEl, { onNavigateVerse: navigateFromPlugin }); return; }
    if (activeHubTab === 'kings') { renderKingsTab(bodyEl, { onNavigateVerse: navigateFromPlugin }); return; }
    if (activeHubTab === 'paul') { renderPaulTab(bodyEl, { onNavigateVerse: navigateFromPlugin }); return; }
    if (activeHubTab === 'discipleship') { renderDiscipleshipTab(bodyEl, { onNavigateVerse: navigateFromPlugin }); return; }
    if (activeHubTab === 'names') {
      renderNamesTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        onLookupDictionary: lookupFromPlugin
      });
      return;
    }
    if (activeHubTab === 'trails') { renderTrailsTab(bodyEl, { onNavigateVerse: navigateFromPlugin }); return; }
    if (activeHubTab === 'enigmas') { renderEnigmasTab(bodyEl, { onNavigateVerse: navigateFromPlugin }); return; }
    if (activeHubTab === 'evolution') { renderEvolutionTab(bodyEl, { onNavigateVerse: navigateFromPlugin }); return; }
    if (activeHubTab === 'briefing') {
      activePluginCleanup = renderBriefingTab(bodyEl, {
        selectedBiblePath,
        initialBook: selectedBook,
        onNavigateVerse: navigateFromPlugin,
        onOpenWordsForBook: jumpToWordsForBook,
        onOpenArcsForBook: jumpToArcsForBook
      });
      return;
    }
    if (activeHubTab === 'sentiment') {
      activePluginCleanup = renderSentimentTab(bodyEl, {
        selectedBiblePath,
        initialBook: selectedBook,
        onBibleChange: (p) => { selectedBiblePath = p; },
        onNavigateVerse: navigateFromPlugin
      });
      return;
    }

    if (activeHubTab === 'arcs') {
      bodyEl.innerHTML = `${buildArcsControlsHtml()}<div id="vs-arcs-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildArcsResultsHtml()}</div>`;
      bindArcsControlsEvents(); bindArcsResultsEvents(bodyEl.querySelector('#vs-arcs-results-slot')); return;
    }
    if (activeHubTab === 'compare') {
      bodyEl.innerHTML = `${buildCompareControlsHtml()}<div id="vs-cmp-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildCompareResultsHtml()}</div>`;
      bindCompareControlsEvents(); bindCompareResultsEvents(bodyEl.querySelector('#vs-cmp-results-slot')); return;
    }
    if (activeHubTab === 'xray') {
      bodyEl.innerHTML = `${buildXrayControlsHtml()}<div id="vs-xray-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildXrayResultsHtml()}</div>`;
      bindXrayControlsEvents(); bindXrayResultsEvents(bodyEl.querySelector('#vs-xray-results-slot')); return;
    }
    if (activeHubTab === 'cooc') {
      bodyEl.innerHTML = `${buildCoocControlsHtml()}<div id="vs-cooc-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildCoocResultsHtml()}</div>`;
      bindCoocControlsEvents(); bindCoocResultsEvents(bodyEl.querySelector('#vs-cooc-results-slot')); return;
    }
    if (activeHubTab === 'numq') {
      bodyEl.innerHTML = `${buildNumqControlsHtml()}<div id="vs-numq-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildNumqResultsHtml()}</div>`;
      bindNumqControlsEvents(); bindNumqResultsEvents(bodyEl.querySelector('#vs-numq-results-slot')); return;
    }

    bodyEl.innerHTML = `${buildScopeControlsHtml()}<div id="vs-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildResultsSectionHtml()}</div>`;
    bindControlsEvents(); bindResultsEvents(bodyEl.querySelector('#vs-results-slot'));
  }

  function bindControlsEvents() {
    bodyEl?.querySelector('#vs-sel-bible')?.addEventListener('change', async (ev) => { selectedBiblePath = ev.target.value || ''; selectedWordKey = ''; await ensureBookAndChapterOptions(); if (!destroyed) { renderBody(); runAnalysis(); } });
    bodyEl?.querySelectorAll('[data-vs-scope]').forEach((btn) => btn.addEventListener('click', async () => {
      const s = btn.getAttribute('data-vs-scope') || 'book';
      if (s === scopeType) return;
      scopeType = s; selectedWordKey = ''; await ensureBookAndChapterOptions();
      if (!destroyed) { renderBody(); if (scopeType !== 'custom' || customBooks.size > 0) runAnalysis(); }
    }));
    bodyEl?.querySelector('#vs-sel-book')?.addEventListener('change', async (ev) => {
      selectedBook = Number(ev.target.value) || 1; selectedWordKey = '';
      if (scopeType === 'chapter') { availableChapters = await loadAvailableChaptersForBook(getSelectedBible(), selectedBook); if (!destroyed) { selectedChapter = availableChapters[0] || 1; renderBody(); } }
      runAnalysis();
    });
    bodyEl?.querySelector('#vs-sel-chapter')?.addEventListener('change', (ev) => { selectedChapter = Number(ev.target.value) || 1; selectedWordKey = ''; runAnalysis(); });
    bodyEl?.querySelector('#vs-sel-group')?.addEventListener('change', (ev) => { selectedGroupId = ev.target.value || 'gospels'; selectedWordKey = ''; runAnalysis(); });
    bodyEl?.querySelectorAll('[data-vs-pick-book]').forEach((btn) => btn.addEventListener('click', () => { const b = Number(btn.getAttribute('data-vs-pick-book')) || 0; if (customBooks.has(b)) customBooks.delete(b); else customBooks.add(b); renderBody(); }));
    bodyEl?.querySelectorAll('[data-vs-preset]').forEach((btn) => btn.addEventListener('click', () => {
      const p = btn.getAttribute('data-vs-preset'); const availSet = new Set(availableBooks);
      if (p === 'clear') customBooks = new Set();
      else if (p === 'gospels') customBooks = new Set([40, 41, 42, 43].filter((b) => availSet.has(b)));
      else if (p === 'pauline') customBooks = new Set(Array.from({ length: 13 }, (_, i) => 45 + i).filter((b) => availSet.has(b)));
      renderBody();
    }));
    bodyEl?.querySelector('#vs-btn-run-custom')?.addEventListener('click', () => { if (!customBooks.size) { eventBus.emit(EVENTS.TOAST, 'Selecione pelo menos um livro.'); return; } selectedWordKey = ''; runAnalysis(); });
    bodyEl?.querySelector('#vs-chk-stopwords')?.addEventListener('change', (ev) => { filterStopwords = Boolean(ev.target.checked); selectedWordKey = ''; renderBody(); runAnalysis(); });
    bodyEl?.querySelector('#vs-chk-thematic')?.addEventListener('change', (ev) => { thematicFocus = Boolean(ev.target.checked); selectedWordKey = ''; renderBody(); runAnalysis(); });
    bodyEl?.querySelector('#vs-btn-toggle-strong')?.addEventListener('click', () => { analysisMode = analysisMode === 'strong' ? 'words' : 'strong'; selectedWordKey = ''; renderBody(); runAnalysis(); });
    bodyEl?.querySelector('#vs-sel-limit')?.addEventListener('change', (ev) => { maxWords = Number(ev.target.value) || 75; if (currentAnalysis && currentAnalysis.words.length >= maxWords) renderResultsOnly(); else runAnalysis(); });
    bodyEl?.querySelectorAll('[data-vs-restore-word]').forEach((btn) => btn.addEventListener('click', () => { customExcluded = customExcluded.filter((x) => x !== btn.getAttribute('data-vs-restore-word')); renderBody(); runAnalysis(); }));
    bodyEl?.querySelector('#vs-btn-restore-all')?.addEventListener('click', () => { customExcluded = []; renderBody(); runAnalysis(); });
  }

  function bindResultsEvents(container) {
    container?.querySelector('#vs-btn-cancel-run')?.addEventListener('click', () => { cancelActiveWordsRun(); lastError = 'Análise interrompida.'; renderResultsOnly(); });
    container?.querySelectorAll('[data-vs-view]').forEach((btn) => btn.addEventListener('click', () => { const v = btn.getAttribute('data-vs-view') || 'cloud'; if (v !== viewMode) { viewMode = v; renderResultsOnly(); } }));
    container?.querySelectorAll('[data-vs-layout]').forEach((btn) => btn.addEventListener('click', () => { const l = btn.getAttribute('data-vs-layout') || 'center'; if (l !== cloudLayout) { cloudLayout = l; renderResultsOnly(); } }));
    container?.querySelector('#vs-chk-counts')?.addEventListener('change', (ev) => { showCloudCounts = Boolean(ev.target.checked); renderResultsOnly(); });
    container?.querySelector('#vs-viz-stage')?.addEventListener('click', (ev) => {
      const target = ev.target.closest('[data-vs-word]');
      if (!target) return;
      const k = target.getAttribute('data-vs-word') || '';
      selectedWordKey = selectedWordKey === k ? '' : k; renderResultsOnly();
    });
    container?.querySelector('#vs-btn-close-detail')?.addEventListener('click', () => { selectedWordKey = ''; renderResultsOnly(); });
    container?.querySelector('#vs-btn-hide-word')?.addEventListener('click', (ev) => {
      const norm = normalizeWordKey(ev.currentTarget.getAttribute('data-hide-word') || '');
      if (norm && !customExcluded.includes(norm)) customExcluded = [...customExcluded, norm];
      selectedWordKey = ''; renderBody(); runAnalysis();
    });
    container?.querySelector('#vs-btn-lookup-dict')?.addEventListener('click', (ev) => {
      const term = ev.currentTarget.getAttribute('data-lookup-term') || '';
      const isStrong = Boolean(currentAnalysis && currentAnalysis.mode === 'strong');
      lookupFromPlugin(term, { moduleHint: isStrong ? 'strong' : '' });
    });
    container?.querySelectorAll('[data-vs-jump]').forEach((btn) => btn.addEventListener('click', () => {
      const [book, chapter, verse] = (btn.getAttribute('data-vs-jump') || '').split(':').map(Number);
      navigateFromPlugin({ book, chapter, verse });
    }));
  }

  async function runAnalysis() {
    const bible = getSelectedBible();
    if (!bible || destroyed) return;
    if (scopeType === 'custom' && customBooks.size === 0) { lastError = 'Selecione ao menos um livro.'; currentAnalysis = null; renderResultsOnly(); return; }
    cancelActiveWordsRun();
    const seq = ++runSeq;
    abortController = new AbortController();
    isRunning = true; lastError = ''; progressInfo = { done: 0, total: 1, percent: 0, scopeLabel: '' };
    renderResultsOnly();
    try {
      const result = await analyzeBibleTextScope({
        bible,
        scope: { type: scopeType, book: selectedBook, chapter: selectedChapter, groupId: selectedGroupId, books: Array.from(customBooks) },
        mode: analysisMode, filterStopwords, thematicFocus, minLength: 2, maxWords: Math.max(maxWords, 120),
        customExcluded, signal: abortController.signal,
        onProgress: (prog) => { if (!destroyed && seq === runSeq) { progressInfo = prog; renderResultsOnly(); } }
      });
      if (destroyed || seq !== runSeq) return;
      isRunning = false; abortController = null; currentAnalysis = result;
      if (selectedWordKey && !result.words.some((w) => w.key === selectedWordKey)) selectedWordKey = '';
      renderResultsOnly();
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      isRunning = false; abortController = null;
      if (err && err.message === 'Análise cancelada.') return;
      lastError = err && err.message ? err.message : 'Erro ao analisar o texto.';
      renderResultsOnly();
    }
  }

  // Inicialização
  syncHubTabs();
  renderBody();

  if (activeHubTab === 'arcs') runArcsAnalysis();
  else if (activeHubTab === 'xray') runXrayAnalysis();

  ensureBookAndChapterOptions().then(() => {
    if (destroyed) return;
    const pluginTabs = [
      'feasts', 'converter', 'sentiment', 'compass', 'harmony', 'briefing',
      'trails', 'enigmas', 'evolution', 'parables', 'miracles', 'names',
      'prophecies', 'kings', 'paul', 'discipleship'
    ];
    if (!pluginTabs.includes(activeHubTab)) renderBody();
    if (activeHubTab === 'words' && getSelectedBible()) runAnalysis();
    else if (activeHubTab === 'compare' && getSelectedBible()) runCompareAnalysis();
    else if (activeHubTab === 'cooc' && getSelectedBible()) runCoocOrStrongAnalysis();
    else if (activeHubTab === 'numq' && getSelectedBible()) runNumqAnalysis();
  }).catch(() => {});
}

import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import { getBookName } from '../core/canon.js';
import { registerMenuCloser } from './menu-coordinator.js';
import {
  getWorkspaceState,
  patchWorkspaceState
} from '../core/workspace-state.js';
import {
  setWorkspaceTopbarConfig,
  clearWorkspaceTopbarOwner
} from '../core/workspace-topbar-bridge.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import {
  CANON_BOOK_GROUPS,
  analyzeBibleTextScope,
  formatSacredDisplayWord,
  getBookShortAbbr,
  normalizeWordKey
} from '../formats/analytics-service.js';
import {
  COMPARE_PRESETS,
  compareBibleScopes
} from '../formats/compare-analytics.js';
import { buildCanonXrayData } from '../formats/canon-xray-analytics.js';
import { ensureLiteraryDivisionsLoaded } from '../formats/canon-literary-divisions.js';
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
  buildWordDetailPanelHtml
} from './visual-studio-renderers.js';
import {
  normalizeCloudPalette,
  normalizeCloudScale,
  buildCloudStyleControlsHtml,
  bindCloudStyleControls
} from './visual-studio-cloud-styles.js';
import {
  ensureVisualArcsStyles,
  renderArcsTab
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
import { renderMaculaTab } from './visual-studio-macula.js';
import { renderConverterTab } from './visual-studio-converter.js';
import { renderFeastsTab } from './visual-studio-feasts.js';
import { renderHarmonyTab } from './visual-studio-harmony.js';
import { renderParablesTab } from './visual-studio-parables.js';
import { renderMiraclesTab } from './visual-studio-miracles.js';
import { renderPropheciesTab } from './visual-studio-prophecies.js';
import { renderTranslationsTab } from './visual-studio-translations.js';
import { renderAtlasTab } from './visual-studio-atlas.js';
import {
  renderInlinePassageBox,
  parseInlinePassageRefs
} from './inline-passage-preview.js';
import {
  openFeatureHelpPopup,
  closeFeatureHelpPopup
} from './feature-help-popover.js';
import {
  getVisualStudioToolMeta,
  ensureVisualStudioTopbarStyles,
  closeVisualStudioDropdown,
  openVisualStudioToolsDropdown,
  openVisualStudioControlsDropdown,
  updateVisualStudioControlsSlot
} from './visual-studio-topbar.js';
import { renderUiIcon } from './ui-icons.js';
import {
  VS_TABS, VS_TAB_IDS, VS_PLUGIN_TAB_IDS, VS_STATIC_CURATED_TAB_IDS
} from './visual-studio-registry.js';
import { renderSemanticExplorer } from './visual-studio-semantic.js';
import { renderSacrificesTab } from './sacrifices-panel-view.js';
import { renderMandamentosTab } from './visual-studio-ponto5.js';
import { renderMarMortoTab } from './visual-studio-mar-morto.js';
import { renderConsultaTab } from './visual-studio-consulta.js';
import { renderSankeyTab } from './visual-studio-sankey.js';
import {
  renderGrafoTab, renderConcordanciaBibliotecaTab, renderSentidoCitacaoTab
} from './visual-studio-fundacao.js';
import { renderSyntaxSearchTab } from './visual-studio-syntax-search.js';
import { renderRhetoricTab } from './visual-studio-rhetoric.js';
import { renderArgumentMapTab } from './visual-studio-argument-map.js';
import { renderTempleTab } from './visual-studio-temple.js';
import { renderHapaxTab } from './visual-studio-hapax.js';
import { renderEchoesTab } from './visual-studio-echoes.js';
import { renderDivergenceTab } from './visual-studio-divergence.js';
import { renderCommentaryCompareTab } from './commentary-compare-view.js';
import { renderDictionaryHubTab } from './dictionary-hub-search-view.js';
import { renderStudyHeatmapTab } from './visual-studio-study-heatmap.js';
import { renderReadingPlansTab } from './visual-studio-reading-plans.js';
import { renderPeoplePlacesTab } from './people-places-map-view.js';
import { renderParallelChronologyTab } from './visual-studio-parallel-chronology.js';
import { renderRealiaTab } from './visual-studio-realia.js';
import { renderHouseTab } from './visual-studio-house.js';
import { renderMoneyTab } from './visual-studio-money.js';
import { renderDemographyTab } from './visual-studio-demography.js';
import { renderAgricultureTab } from './visual-studio-agriculture.js';
import { renderCommentaryGenealogyTab } from './visual-studio-commentary-genealogy.js';
import { renderPeopleNetworkTab } from './visual-studio-people-network.js';
import { renderCatenaNetworkTab } from './visual-studio-catena-network.js';
import {
  renderEpigrafiaTab, renderMoedasFotosTab, renderEstradasTab,
  renderChristianPureTab, renderLexicosUbsTab
} from './visual-studio-fontes-novas.js';
import { createWordsTab } from './visual-studio-tab-words.js';
import { createCompareTab } from './visual-studio-tab-compare.js';
import { createXrayTab } from './visual-studio-tab-xray.js';
import {
  registerOverflowAreaProvider,
  unregisterOverflowAreaProvider
} from './shell-menus.js';

let activeModalClose = null;

// Conjuntos derivados do registro único (visual-studio-registry.js,
// lote A24a). 'sacrifices' é staticCurated só para esconder o Atualizar
// do cabeçalho não acoplado (remontaria a aba e perderia os filtros);
// acoplado, o Atualizar da 2ª caixa continua pelo onRefresh do plugin.
const STATIC_CURATED_TABS = VS_STATIC_CURATED_TAB_IDS;
const PLUGIN_TABS = VS_PLUGIN_TAB_IDS;

function getPreferredBibleLabel(bible) {
  if (!bible) return 'Sem Bíblia';
  const sortBy = store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
  return sortBy === 'title'
    ? (bible.title || bible.abbr || bible.fileName || 'Bíblia')
    : (bible.abbr || bible.title || bible.fileName || 'Bíblia');
}

function getCanonGroupLabel(groupId) {
  const g = CANON_BOOK_GROUPS.find((x) => x.id === groupId);
  return g ? g.label : 'Conjunto';
}

function getResolvedToolMeta(tabId) {
  const base = getVisualStudioToolMeta(tabId) || { id: tabId, label: 'Estúdio Visual', hint: '' };
  if (tabId === 'xray') {
    return {
      ...base,
      label: 'Literário',
      hint: base.hint || 'Arquitetura literária e extensão proporcional dos 66 livros'
    };
  }
  return base;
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
  initialTab = '',
  initialScopeType = '',
  initialBook = 0,
  initialChapter = 0,
  initialVerse = 0,
  initialGroupId = '',
  // Seção inicial da aba Sacrifícios: 'types' | 'consult' | 'calculator' |
  // 'history' | 'context' | 'verse' (vazio = última seção usada).
  initialSacrificesSection = '',
  // Modo inicial da tela unida Sentido e Citação: 'sentido' | 'citacao'.
  initialFundacaoMode = '',
  // Abertura direta em Pessoas e Lugares (N24): { mode, personId, placeName }.
  initialPeoplePlaces = null,
  docked = false,
  restoreMemory = false,
  onNavigateVerse = null,
  onLookupDictionary = null,
  onAskAiWithGrounding = null,
  onOpenDownloadInbox = null
} = {}) {
  closeVisualStudioModal();
  ensureVisualStudioStyles();
  ensureVisualStudioTopbarStyles();
  ensureVisualArcsStyles();
  ensureVisualCompareStyles();
  ensureVisualXrayStyles();
  ensureVisualCooccurrenceStyles();
  ensureVisualNumqStyles();

  const curState = store.getState();
  const bibles = store.getBibles();
  const defaultBible = store.getActiveBible() || bibles[0] || null;

  const VALID_TABS = VS_TAB_IDS;

  const savedMem = restoreMemory ? getWorkspaceState('visual_studio') : null;
  const savedSub = (savedMem && savedMem.sub && typeof savedMem.sub === 'object') ? savedMem.sub : {};

  // Busca por Sentido e Citação Disfarçada viraram uma tela só
  // (Sentido e Citação, 19/12/2026): rota/estado antigo abre nela,
  // já no modo correspondente.
  const legacyFundacaoMode = initialTab === 'citacao-disfarcada' ? 'citacao'
    : initialTab === 'busca-sentido' ? 'sentido'
      : (savedMem && savedMem.tab === 'citacao-disfarcada' ? 'citacao'
        : savedMem && savedMem.tab === 'busca-sentido' ? 'sentido' : '');
  const fundacaoMode = ['sentido', 'citacao'].includes(initialFundacaoMode)
    ? initialFundacaoMode : legacyFundacaoMode;
  const normalizeTab = (tab) => (tab === 'busca-sentido' || tab === 'citacao-disfarcada'
    ? 'sentido-citacao' : tab);
  const resolvedTab = VALID_TABS.includes(normalizeTab(initialTab))
    ? normalizeTab(initialTab)
    : (savedMem && VALID_TABS.includes(normalizeTab(savedMem.tab)) ? normalizeTab(savedMem.tab) : 'words');

  const resolvedScope = ['chapter', 'book', 'group', 'custom'].includes(initialScopeType)
    ? initialScopeType
    : (savedMem && ['chapter', 'book', 'group', 'custom'].includes(savedMem.scopeType) ? savedMem.scopeType : 'book');

  let activeHubTab = resolvedTab;
  let activeTopMenu = ''; // '' | 'tools' | 'controls'
  let selectedBiblePath = (savedSub.selectedBiblePath && bibles.some((b) => b.path === savedSub.selectedBiblePath))
    ? savedSub.selectedBiblePath
    : (defaultBible ? defaultBible.path : '');
  let scopeType = resolvedScope;
  let selectedBook = Number(initialBook) || (savedMem && Number(savedMem.book)) || Number(curState.book) || 1;
  let selectedChapter = Number(initialChapter) || (savedMem && Number(savedMem.chapter)) || Number(curState.chapter) || 1;
  let selectedGroupId = initialGroupId || (savedMem && savedMem.groupId) || 'gospels';
  // Passagem da aba Sacrifícios (seção Versículo Atual): abertura direta pode
  // trazer livro/capítulo/versículo; sem isso, vale a posição atual do leitor.
  // Trocar de passagem dentro da aba atualiza aqui, sem mexer no escopo das
  // outras ferramentas.
  let sacrificesBook = Number(initialBook) || Number(curState.book) || selectedBook;
  let sacrificesChapter = Number(initialChapter) || Number(curState.chapter) || selectedChapter;
  let sacrificesVerse = Number(initialVerse) || Number(curState.verse) || 1;
  let pendingSacrificesSection = initialSacrificesSection || '';
  let customBooks = new Set([selectedBook]);
  let pendingRestoreScroll = (savedMem && !initialTab) ? (Number(savedMem.scrollTop) || 0) : 0;

  let availableBooks = [];
  let availableChapters = [selectedChapter];

  // Estado Palavras & Nuvem
  let analysisMode = savedSub.analysisMode === 'strong' ? 'strong' : 'words';
  let filterStopwords = savedSub.filterStopwords !== undefined ? Boolean(savedSub.filterStopwords) : true;
  let thematicFocus = savedSub.thematicFocus !== undefined ? Boolean(savedSub.thematicFocus) : true;
  let maxWords = Number(savedSub.maxWords) || 75;
  let customExcluded = [];
  let viewMode = ['cloud', 'bars', 'table'].includes(savedSub.viewMode) ? savedSub.viewMode : 'cloud';
  let cloudLayout = ['center', 'rank', 'alpha'].includes(savedSub.cloudLayout) ? savedSub.cloudLayout : 'center';
  let showCloudCounts = savedSub.showCloudCounts !== undefined ? Boolean(savedSub.showCloudCounts) : true;
  let cloudPalette = normalizeCloudPalette(savedSub.cloudPalette);
  let cloudScale = normalizeCloudScale(savedSub.cloudScale);
  let selectedWordKey = '';
  let isRunning = false;
  let progressInfo = { done: 0, total: 1, percent: 0, scopeLabel: '' };
  let lastError = '';
  let currentAnalysis = null;
  let abortController = null;
  let runSeq = 0;

  // Estado Referências Cruzadas (persistência própria em visual-studio-arcs.js)
  let arcsFocusBook = Number(initialBook) || 0;
  let arcsFocusChapter = Number(initialChapter) || 0;

  // Estado Comparador
  let cmpScopeAType = savedSub.cmpScopeAType || 'book';
  let cmpBookA = Number(savedSub.cmpBookA) || 43;
  let cmpGroupA = savedSub.cmpGroupA || 'gospels';
  let cmpScopeBType = savedSub.cmpScopeBType || 'group';
  let cmpBookB = Number(savedSub.cmpBookB) || 59;
  let cmpGroupB = savedSub.cmpGroupB || 'synoptics';
  let cmpActivePresetId = savedSub.cmpActivePresetId !== undefined ? savedSub.cmpActivePresetId : 'john_vs_synoptics';
  let cmpRunning = false;
  let cmpProgress = { phase: 'A', scopeLabel: '', percent: 0 };
  let cmpError = '';
  let currentCompareData = null;
  let cmpAbortController = null;
  let cmpRunSeq = 0;

  // Estado Literário (Raio-X Canônico)
  let xraySortBy = savedSub.xraySortBy || 'canon';
  let xrayTestament = savedSub.xrayTestament || 'all';
  let xrayGenre = savedSub.xrayGenre || 'all';
  let xraySizeMetric = ['chars', 'verses', 'places'].includes(savedSub.xraySizeMetric)
    ? savedSub.xraySizeMetric
    : 'chars';
  let xraySelectedBook = Number(initialBook) || Number(savedSub.xraySelectedBook) || Number(curState.book) || 0;
  let xrayActiveSectionKey = '';
  let xrayLoading = false;
  let xrayError = '';
  let currentXrayData = null;
  let xrayRunSeq = 0;

  // Estado Conexões
  let coocSubMode = savedSub.coocSubMode === 'strong' ? 'strong' : 'network';
  let coocTerm = savedSub.coocTerm || 'graça, fé, amor';
  let coocWindowRadius = savedSub.coocWindowRadius !== undefined ? Number(savedSub.coocWindowRadius) : 2;
  let coocScopeType = savedSub.coocScopeType || 'group';
  let coocBook = Number(savedSub.coocBook) || selectedBook;
  let coocGroup = savedSub.coocGroup || 'nt';
  let coocSelectedNodeKey = '';
  let strongCode = savedSub.strongCode || 'G5485';
  let strongScopeType = savedSub.strongScopeType || 'group';
  let strongBook = Number(savedSub.strongBook) || selectedBook;
  let strongGroup = savedSub.strongGroup || 'all';
  let strongSelectedKey = '';
  let coocRunning = false;
  let coocProgress = { done: 0, total: 1, percent: 0, scopeLabel: '' };
  let coocError = '';
  let currentCoocData = null;
  let currentStrongData = null;
  let coocAbortController = null;
  let coocRunSeq = 0;

  // Estado Números & Perguntas
  let numqSubMode = savedSub.numqSubMode === 'questions' ? 'questions' : 'numbers';
  let numqScopeType = savedSub.numqScopeType || 'group';
  let numqBook = Number(savedSub.numqBook) || selectedBook;
  let numqGroup = savedSub.numqGroup || 'gospels';
  let numqIncludeOrdinals = savedSub.numqIncludeOrdinals !== undefined ? Boolean(savedSub.numqIncludeOrdinals) : true;
  let numqIncludeFractions = savedSub.numqIncludeFractions !== undefined ? Boolean(savedSub.numqIncludeFractions) : true;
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
  let activePluginControls = null;
  let destroyed = false;

  const overlay = document.createElement('div');
  overlay.id = 'visual-studio-overlay';
  overlay.className = docked ? 'vs-overlay ws-docked-overlay' : 'vs-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', docked ? 'false' : 'true');
  overlay.setAttribute('aria-label', 'Estúdio Visual Bíblico');
  overlay.setAttribute('data-bref-skip', '1');

  const tabHint = 'Toque novamente quando selecionada para ver a explicação';

  overlay.innerHTML = `
    <header class="vs-header${docked ? ' hidden' : ''}">
      <div class="vs-header-left">
        <button type="button" class="vs-back-btn" id="vs-btn-close" aria-label="Fechar Estúdio Visual">${renderUiIcon('chevronLeft', { size: 18 })}</button>
        <div class="vs-title-wrap">
          <div class="vs-title">Estúdio Visual</div>
          <div class="vs-subtitle" id="vs-header-subtitle">Análise lexical e infográficos bíblicos</div>
        </div>
      </div>
      <button type="button" class="vs-chip-btn" id="vs-btn-reanalyze" title="Recalcular análise" style="display:inline-flex;align-items:center;gap:5px;">
        ${renderUiIcon('refresh', { size: 14 })}
        <span>Atualizar</span>
      </button>
    </header>

    <nav class="vs-hub-tabs${docked ? ' hidden' : ''}" id="vs-hub-tabs" aria-label="Módulos do Estúdio Visual">
      ${VS_TABS.map((t) => `<button type="button" class="vs-hub-tab${t.id === 'words' ? ' is-active' : ''}" data-vs-tab="${t.id}" title="${tabHint}">${escapeHtml(t.label)}</button>`).join('')}
    </nav>

    <main class="vs-body" id="vs-body"></main>
    <div id="vs-menu-host" data-bref-skip="1" data-ai-no-translate="1"></div>
  `;

  document.body.appendChild(overlay);
  const subtitleEl = overlay.querySelector('#vs-header-subtitle');
  const bodyEl = overlay.querySelector('#vs-body');
  const reanalyzeBtn = overlay.querySelector('#vs-btn-reanalyze');
  const menuHostEl = overlay.querySelector('#vs-menu-host');

  // Host das abas embutidas extraídas (lote A24b): getters/setters
  // sobre as mesmas variáveis do modal e ajudantes por referência.
  // As abas (words/compare/xray/cooc/numq) vivem em plugins próprios
  // com o mesmo contrato das demais; estado e comportamento intactos.
  const embeddedHost = {
    get activeHubTab() { return activeHubTab; }, set activeHubTab(v) { activeHubTab = v; },
    get activeTopMenu() { return activeTopMenu; }, set activeTopMenu(v) { activeTopMenu = v; },
    get selectedBiblePath() { return selectedBiblePath; }, set selectedBiblePath(v) { selectedBiblePath = v; },
    get scopeType() { return scopeType; }, set scopeType(v) { scopeType = v; },
    get selectedBook() { return selectedBook; }, set selectedBook(v) { selectedBook = v; },
    get selectedChapter() { return selectedChapter; }, set selectedChapter(v) { selectedChapter = v; },
    get selectedGroupId() { return selectedGroupId; }, set selectedGroupId(v) { selectedGroupId = v; },
    get sacrificesBook() { return sacrificesBook; }, set sacrificesBook(v) { sacrificesBook = v; },
    get sacrificesChapter() { return sacrificesChapter; }, set sacrificesChapter(v) { sacrificesChapter = v; },
    get sacrificesVerse() { return sacrificesVerse; }, set sacrificesVerse(v) { sacrificesVerse = v; },
    get pendingSacrificesSection() { return pendingSacrificesSection; }, set pendingSacrificesSection(v) { pendingSacrificesSection = v; },
    get customBooks() { return customBooks; }, set customBooks(v) { customBooks = v; },
    get pendingRestoreScroll() { return pendingRestoreScroll; }, set pendingRestoreScroll(v) { pendingRestoreScroll = v; },
    get availableBooks() { return availableBooks; }, set availableBooks(v) { availableBooks = v; },
    get availableChapters() { return availableChapters; }, set availableChapters(v) { availableChapters = v; },
    get analysisMode() { return analysisMode; }, set analysisMode(v) { analysisMode = v; },
    get filterStopwords() { return filterStopwords; }, set filterStopwords(v) { filterStopwords = v; },
    get thematicFocus() { return thematicFocus; }, set thematicFocus(v) { thematicFocus = v; },
    get maxWords() { return maxWords; }, set maxWords(v) { maxWords = v; },
    get customExcluded() { return customExcluded; }, set customExcluded(v) { customExcluded = v; },
    get viewMode() { return viewMode; }, set viewMode(v) { viewMode = v; },
    get cloudLayout() { return cloudLayout; }, set cloudLayout(v) { cloudLayout = v; },
    get showCloudCounts() { return showCloudCounts; }, set showCloudCounts(v) { showCloudCounts = v; },
    get cloudPalette() { return cloudPalette; }, set cloudPalette(v) { cloudPalette = v; },
    get cloudScale() { return cloudScale; }, set cloudScale(v) { cloudScale = v; },
    get selectedWordKey() { return selectedWordKey; }, set selectedWordKey(v) { selectedWordKey = v; },
    get isRunning() { return isRunning; }, set isRunning(v) { isRunning = v; },
    get progressInfo() { return progressInfo; }, set progressInfo(v) { progressInfo = v; },
    get lastError() { return lastError; }, set lastError(v) { lastError = v; },
    get currentAnalysis() { return currentAnalysis; }, set currentAnalysis(v) { currentAnalysis = v; },
    get abortController() { return abortController; }, set abortController(v) { abortController = v; },
    get runSeq() { return runSeq; }, set runSeq(v) { runSeq = v; },
    get arcsFocusBook() { return arcsFocusBook; }, set arcsFocusBook(v) { arcsFocusBook = v; },
    get arcsFocusChapter() { return arcsFocusChapter; }, set arcsFocusChapter(v) { arcsFocusChapter = v; },
    get cmpScopeAType() { return cmpScopeAType; }, set cmpScopeAType(v) { cmpScopeAType = v; },
    get cmpBookA() { return cmpBookA; }, set cmpBookA(v) { cmpBookA = v; },
    get cmpGroupA() { return cmpGroupA; }, set cmpGroupA(v) { cmpGroupA = v; },
    get cmpScopeBType() { return cmpScopeBType; }, set cmpScopeBType(v) { cmpScopeBType = v; },
    get cmpBookB() { return cmpBookB; }, set cmpBookB(v) { cmpBookB = v; },
    get cmpGroupB() { return cmpGroupB; }, set cmpGroupB(v) { cmpGroupB = v; },
    get cmpActivePresetId() { return cmpActivePresetId; }, set cmpActivePresetId(v) { cmpActivePresetId = v; },
    get cmpRunning() { return cmpRunning; }, set cmpRunning(v) { cmpRunning = v; },
    get cmpProgress() { return cmpProgress; }, set cmpProgress(v) { cmpProgress = v; },
    get cmpError() { return cmpError; }, set cmpError(v) { cmpError = v; },
    get currentCompareData() { return currentCompareData; }, set currentCompareData(v) { currentCompareData = v; },
    get cmpAbortController() { return cmpAbortController; }, set cmpAbortController(v) { cmpAbortController = v; },
    get cmpRunSeq() { return cmpRunSeq; }, set cmpRunSeq(v) { cmpRunSeq = v; },
    get xraySortBy() { return xraySortBy; }, set xraySortBy(v) { xraySortBy = v; },
    get xrayTestament() { return xrayTestament; }, set xrayTestament(v) { xrayTestament = v; },
    get xrayGenre() { return xrayGenre; }, set xrayGenre(v) { xrayGenre = v; },
    get xraySizeMetric() { return xraySizeMetric; }, set xraySizeMetric(v) { xraySizeMetric = v; },
    get xraySelectedBook() { return xraySelectedBook; }, set xraySelectedBook(v) { xraySelectedBook = v; },
    get xrayActiveSectionKey() { return xrayActiveSectionKey; }, set xrayActiveSectionKey(v) { xrayActiveSectionKey = v; },
    get xrayLoading() { return xrayLoading; }, set xrayLoading(v) { xrayLoading = v; },
    get xrayError() { return xrayError; }, set xrayError(v) { xrayError = v; },
    get currentXrayData() { return currentXrayData; }, set currentXrayData(v) { currentXrayData = v; },
    get xrayRunSeq() { return xrayRunSeq; }, set xrayRunSeq(v) { xrayRunSeq = v; },
    get coocSubMode() { return coocSubMode; }, set coocSubMode(v) { coocSubMode = v; },
    get coocTerm() { return coocTerm; }, set coocTerm(v) { coocTerm = v; },
    get coocWindowRadius() { return coocWindowRadius; }, set coocWindowRadius(v) { coocWindowRadius = v; },
    get coocScopeType() { return coocScopeType; }, set coocScopeType(v) { coocScopeType = v; },
    get coocBook() { return coocBook; }, set coocBook(v) { coocBook = v; },
    get coocGroup() { return coocGroup; }, set coocGroup(v) { coocGroup = v; },
    get coocSelectedNodeKey() { return coocSelectedNodeKey; }, set coocSelectedNodeKey(v) { coocSelectedNodeKey = v; },
    get strongCode() { return strongCode; }, set strongCode(v) { strongCode = v; },
    get strongScopeType() { return strongScopeType; }, set strongScopeType(v) { strongScopeType = v; },
    get strongBook() { return strongBook; }, set strongBook(v) { strongBook = v; },
    get strongGroup() { return strongGroup; }, set strongGroup(v) { strongGroup = v; },
    get strongSelectedKey() { return strongSelectedKey; }, set strongSelectedKey(v) { strongSelectedKey = v; },
    get coocRunning() { return coocRunning; }, set coocRunning(v) { coocRunning = v; },
    get coocProgress() { return coocProgress; }, set coocProgress(v) { coocProgress = v; },
    get coocError() { return coocError; }, set coocError(v) { coocError = v; },
    get currentCoocData() { return currentCoocData; }, set currentCoocData(v) { currentCoocData = v; },
    get currentStrongData() { return currentStrongData; }, set currentStrongData(v) { currentStrongData = v; },
    get coocAbortController() { return coocAbortController; }, set coocAbortController(v) { coocAbortController = v; },
    get coocRunSeq() { return coocRunSeq; }, set coocRunSeq(v) { coocRunSeq = v; },
    get numqSubMode() { return numqSubMode; }, set numqSubMode(v) { numqSubMode = v; },
    get numqScopeType() { return numqScopeType; }, set numqScopeType(v) { numqScopeType = v; },
    get numqBook() { return numqBook; }, set numqBook(v) { numqBook = v; },
    get numqGroup() { return numqGroup; }, set numqGroup(v) { numqGroup = v; },
    get numqIncludeOrdinals() { return numqIncludeOrdinals; }, set numqIncludeOrdinals(v) { numqIncludeOrdinals = v; },
    get numqIncludeFractions() { return numqIncludeFractions; }, set numqIncludeFractions(v) { numqIncludeFractions = v; },
    get numqSelectedNumberId() { return numqSelectedNumberId; }, set numqSelectedNumberId(v) { numqSelectedNumberId = v; },
    get numqActiveQCat() { return numqActiveQCat; }, set numqActiveQCat(v) { numqActiveQCat = v; },
    get numqRunning() { return numqRunning; }, set numqRunning(v) { numqRunning = v; },
    get numqProgress() { return numqProgress; }, set numqProgress(v) { numqProgress = v; },
    get numqError() { return numqError; }, set numqError(v) { numqError = v; },
    get currentNumbersData() { return currentNumbersData; }, set currentNumbersData(v) { currentNumbersData = v; },
    get currentQuestionsData() { return currentQuestionsData; }, set currentQuestionsData(v) { currentQuestionsData = v; },
    get numqAbortController() { return numqAbortController; }, set numqAbortController(v) { numqAbortController = v; },
    get numqRunSeq() { return numqRunSeq; }, set numqRunSeq(v) { numqRunSeq = v; },
    get activePluginCleanup() { return activePluginCleanup; }, set activePluginCleanup(v) { activePluginCleanup = v; },
    get activePluginControls() { return activePluginControls; }, set activePluginControls(v) { activePluginControls = v; },
    get destroyed() { return destroyed; }, set destroyed(v) { destroyed = v; },
    get ovCloudStyleExpanded() { return ovCloudStyleExpanded; }, set ovCloudStyleExpanded(v) { ovCloudStyleExpanded = v; },
    get curState() { return curState; },
    get bibles() { return bibles; },
    get defaultBible() { return defaultBible; },
    get VALID_TABS() { return VALID_TABS; },
    get savedMem() { return savedMem; },
    get savedSub() { return savedSub; },
    get legacyFundacaoMode() { return legacyFundacaoMode; },
    get fundacaoMode() { return fundacaoMode; },
    get normalizeTab() { return normalizeTab; },
    get resolvedTab() { return resolvedTab; },
    get resolvedScope() { return resolvedScope; },
    get overlay() { return overlay; },
    get tabHint() { return tabHint; },
    get subtitleEl() { return subtitleEl; },
    get bodyEl() { return bodyEl; },
    get reanalyzeBtn() { return reanalyzeBtn; },
    get menuHostEl() { return menuHostEl; },
    get initialTab() { return initialTab; },
    get initialScopeType() { return initialScopeType; },
    get initialBook() { return initialBook; },
    get initialChapter() { return initialChapter; },
    get initialVerse() { return initialVerse; },
    get initialGroupId() { return initialGroupId; },
    get initialSacrificesSection() { return initialSacrificesSection; },
    get initialFundacaoMode() { return initialFundacaoMode; },
    get initialPeoplePlaces() { return initialPeoplePlaces; },
    get docked() { return docked; },
    get restoreMemory() { return restoreMemory; },
    get onNavigateVerse() { return onNavigateVerse; },
    get onLookupDictionary() { return onLookupDictionary; },
    get onAskAiWithGrounding() { return onAskAiWithGrounding; },
    get onOpenDownloadInbox() { return onOpenDownloadInbox; },
    persistStudioState,
    applyPendingScrollIfAny,
    getSelectedBible,
    runPluginCleanup,
    cancelActiveWordsRun,
    cancelActiveCompareRun,
    cancelActiveCoocRun,
    cancelActiveNumqRun,
    cancelActiveXrayRun,
    cancelAllEmbeddedRuns,
    closeTopMenus,
    createPluginTopControlsBridge,
    reanalyzeActiveTab,
    getSecondaryBoxLabel,
    hasSecondaryDot,
    buildPassagePluginControlsHtml,
    buildArcsControlsHtml,
    buildCuratedPluginControlsHtml,
    buildControlsHtmlForActiveTab,
    bindControlsForActiveTab,
    refreshActiveControlsUi,
    toggleToolsDropdown,
    toggleControlsDropdown,
    syncUnifiedTopbar,
    switchHubTab,
    lookupFromPlugin,
    jumpToWordsForBook,
    jumpToArcsForBook,
    closeModal,
    onKeyDown,
    syncHubTabs,
    syncHeaderSubtitle,
    ensureBookAndChapterOptions,
    renderBody,
    renderBodyInner,
    getPreferredBibleLabel,
    getCanonGroupLabel,
    getResolvedToolMeta,
    loadAvailableBooksForBible,
    loadAvailableChaptersForBook,
    navigateFromPlugin,
    buildGroupOptgroupsHtml: (...args) => wordsTab.buildGroupOptgroupsHtml(...args),
  };

  const wordsTab = createWordsTab(embeddedHost);
  const { buildGroupOptgroupsHtml, buildScopeControlsHtml, buildResultsSectionHtml, renderResultsOnly, bindControlsEvents, applyCloudPalette, applyCloudScale, bindResultsEvents, runAnalysis } = wordsTab;
  const compareTab = createCompareTab(embeddedHost);
  const { buildCompareSideSelectorHtml, buildCompareControlsHtml, buildCompareResultsHtml, renderCompareResultsOnly, bindCompareControlsEvents, bindCompareResultsEvents, runCompareAnalysis } = compareTab;
  const xrayTab = createXrayTab(embeddedHost);
  const { buildXrayControlsHtml, buildXrayResultsHtml, renderXrayResultsOnly, bindXrayControlsEvents, bindXrayResultsEvents, runXrayAnalysis } = xrayTab;

  function persistStudioState(extra = {}) {
    patchWorkspaceState('visual_studio', {
      tab: activeHubTab,
      scopeType,
      book: selectedBook,
      chapter: selectedChapter,
      groupId: selectedGroupId,
      scrollTop: bodyEl ? Math.round(bodyEl.scrollTop) : 0,
      sub: {
        selectedBiblePath,
        analysisMode,
        filterStopwords,
        thematicFocus,
        maxWords,
        viewMode,
        cloudLayout,
        showCloudCounts,
        cloudPalette,
        cloudScale,
        arcsFocusBook,
        cmpScopeAType,
        cmpBookA,
        cmpGroupA,
        cmpScopeBType,
        cmpBookB,
        cmpGroupB,
        cmpActivePresetId,
        xraySortBy,
        xrayTestament,
        xrayGenre,
        xraySizeMetric,
        xraySelectedBook,
        coocSubMode,
        coocTerm,
        coocWindowRadius,
        coocScopeType,
        coocBook,
        coocGroup,
        strongCode,
        strongScopeType,
        strongBook,
        strongGroup,
        numqSubMode,
        numqScopeType,
        numqBook,
        numqGroup,
        numqIncludeOrdinals,
        numqIncludeFractions
      },
      ...extra
    });
  }

  bodyEl?.addEventListener('scroll', () => {
    if (!destroyed) persistStudioState();
  }, { passive: true });

  function applyPendingScrollIfAny() {
    if (!pendingRestoreScroll || !bodyEl) return;
    const y = pendingRestoreScroll;
    pendingRestoreScroll = 0;
    window.requestAnimationFrame(() => {
      if (bodyEl) bodyEl.scrollTop = y;
    });
  }

  function getSelectedBible() {
    if (!bibles.length) return null;
    return bibles.find((b) => b.path === selectedBiblePath) || bibles[0];
  }

  function runPluginCleanup() {
    activePluginControls = null;
    if (typeof activePluginCleanup === 'function') {
      try { activePluginCleanup(); } catch (err) { /* noop */ }
      activePluginCleanup = null;
    }
  }

  // Cancelar invalida também a sequência: resultado/progresso que
  // chegar depois do cancelamento nunca redesenha outra aba.
  function cancelActiveWordsRun() {
    runSeq += 1;
    if (abortController) { try { abortController.abort(); } catch (err) { /* noop */ } abortController = null; }
    isRunning = false;
  }
  function cancelActiveCompareRun() {
    cmpRunSeq += 1;
    if (cmpAbortController) { try { cmpAbortController.abort(); } catch (err) { /* noop */ } cmpAbortController = null; }
    cmpRunning = false;
  }
  function cancelActiveCoocRun() {
    coocRunSeq += 1;
    if (coocAbortController) { try { coocAbortController.abort(); } catch (err) { /* noop */ } coocAbortController = null; }
    coocRunning = false;
  }
  function cancelActiveNumqRun() {
    numqRunSeq += 1;
    if (numqAbortController) { try { numqAbortController.abort(); } catch (err) { /* noop */ } numqAbortController = null; }
    numqRunning = false;
  }
  function cancelActiveXrayRun() {
    xrayRunSeq += 1;
    xrayLoading = false;
  }
  function cancelAllEmbeddedRuns() {
    cancelActiveWordsRun();
    cancelActiveCompareRun();
    cancelActiveCoocRun();
    cancelActiveNumqRun();
    cancelActiveXrayRun();
  }

  function closeTopMenus() {
    activeTopMenu = '';
    closeVisualStudioDropdown(menuHostEl);
    syncUnifiedTopbar();
  }

  registerMenuCloser('visual-studio', closeTopMenus, () => menuHostEl, { pruneWhenDisconnected: true });

  function createPluginTopControlsBridge(tabId) {
    return {
      docked: Boolean(docked),
      registerTopControls: (provider) => {
        if (destroyed || activeHubTab !== tabId) return;
        activePluginControls = provider || null;
        syncUnifiedTopbar();
        if (docked && activeTopMenu === 'controls') {
          refreshActiveControlsUi();
        }
      },
      syncTopControls: ({ rebuildDropdown = false } = {}) => {
        if (destroyed || activeHubTab !== tabId) return;
        syncUnifiedTopbar();
        // Lote A13b: com o dropdown da Caixa 2 aberto, sincronizar
        // NÃO reconstrói o dropdown por padrão — reconstruir
        // destruía o foco/teclado de quem digitava nos controles
        // das 23 telas. Quem realmente precisa reconstruir pede
        // { rebuildDropdown: true } explicitamente.
        if (docked && activeTopMenu === 'controls' && rebuildDropdown) {
          refreshActiveControlsUi();
        }
      },
      closeTopControls: () => {
        if (activeTopMenu === 'controls') closeTopMenus();
      }
    };
  }

  function reanalyzeActiveTab() {
    if (activePluginControls && typeof activePluginControls.onRefresh === 'function') {
      activePluginControls.onRefresh();
      return;
    }
    if (activeHubTab === 'words') runAnalysis();
    else if (activeHubTab === 'compare') runCompareAnalysis();
    else if (activeHubTab === 'xray') runXrayAnalysis();
    else if (activeHubTab === 'cooc') runCoocOrStrongAnalysis();
    else if (activeHubTab === 'numq') runNumqAnalysis();
    else renderBody();
  }

  function getSecondaryBoxLabel() {
    if (activePluginControls && typeof activePluginControls.getLabel === 'function') {
      const customLbl = String(activePluginControls.getLabel() || '').trim();
      if (customLbl) return customLbl;
    }
    if (activeHubTab === 'words') {
      const modeTag = analysisMode === 'strong' ? 'Strong' : (viewMode === 'bars' ? 'Barras' : (viewMode === 'table' ? 'Tabela' : 'Nuvem'));
      if (scopeType === 'chapter') return `${getBookShortAbbr(selectedBook)} ${selectedChapter} • ${modeTag}`;
      if (scopeType === 'book') return `${getBookName(selectedBook)} • ${modeTag}`;
      if (scopeType === 'group') return `${getCanonGroupLabel(selectedGroupId)} • ${modeTag}`;
      return `Seleção (${customBooks.size}) • ${modeTag}`;
    }
    // Rótulo é só leitura: montar aba aqui dentro (como era) destruía
    // e vazava a aba a cada sincronização da barra superior. A
    // montagem vive em renderBodyInner(); depois de montada, o
    // getLabel do plugin (acima) assume o rótulo real.
    if (activeHubTab === 'busca-construcao') return 'Busca e filtros';
    if (activeHubTab === 'realia-capitulo') return 'Capítulo';

    if (activeHubTab === 'compare') {
      if (currentCompareData) {
        return `${currentCompareData.sideA.scopeLabel} × ${currentCompareData.sideB.scopeLabel}`;
      }
      const lblA = cmpScopeAType === 'group' ? getCanonGroupLabel(cmpGroupA) : getBookShortAbbr(cmpBookA);
      const lblB = cmpScopeBType === 'group' ? getCanonGroupLabel(cmpGroupB) : getBookShortAbbr(cmpBookB);
      return `${lblA} × ${lblB}`;
    }
    if (activeHubTab === 'xray') {
      const testLbl = xrayTestament === 'all' ? '66 livros' : xrayTestament;
      const metricLbl = xraySizeMetric === 'chars' ? 'Caracteres' : (xraySizeMetric === 'places' ? 'Locais' : 'Versículos');
      return `${testLbl} • ${metricLbl}`;
    }
    if (activeHubTab === 'cooc') {
      if (coocSubMode === 'strong') return `Strong: ${strongCode || '—'}`;
      return `Rede: ${formatSacredDisplayWord(coocTerm) || 'Palavra'}`;
    }
    if (activeHubTab === 'numq') {
      const subLbl = numqSubMode === 'questions' ? 'Perguntas' : 'Números';
      const scLbl = numqScopeType === 'book' ? getBookName(numqBook) : getCanonGroupLabel(numqGroup);
      return `${subLbl} • ${scLbl}`;
    }
    if (activeHubTab === 'translations' || activeHubTab === 'atlas') {
      return `${getBookName(selectedBook)} ${selectedChapter}`;
    }
    if (activeHubTab === 'arcs') {
      return arcsFocusBook > 0 ? `Foco: ${getBookName(arcsFocusBook)}` : 'Escopo: Toda a Bíblia';
    }
    return 'Controles e Ajuda';
  }

  function hasSecondaryDot() {
    if (activePluginControls && typeof activePluginControls.hasDot === 'function') {
      return Boolean(activePluginControls.hasDot());
    }
    if (activeHubTab === 'words') return analysisMode === 'strong' || customExcluded.length > 0;
    if (activeHubTab === 'xray') return xrayTestament !== 'all' || xrayGenre !== 'all' || xraySortBy !== 'canon' || xraySizeMetric !== 'chars';
    if (activeHubTab === 'cooc') return coocSubMode === 'strong';
    if (activeHubTab === 'numq') return numqSubMode === 'questions';
    if (activeHubTab === 'arcs') return arcsFocusBook > 0;
    return false;
  }

  function buildPassagePluginControlsHtml(kindLabel) {
    const bible = getSelectedBible();
    const booksList = availableBooks.length ? availableBooks : Array.from({ length: 66 }, (_, i) => i + 1);
    const bibleSel = bibles.length > 1 && bible
      ? `
        <div style="display:flex;flex-direction:column;gap:4px;">
          <span style="font-size:11.5px;font-weight:700;color:var(--text-muted);text-transform:uppercase;">Bíblia base</span>
          <select class="vs-select" id="vs-plg-sel-bible">
            ${bibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === bible.path ? 'selected' : ''}>${escapeHtml(getPreferredBibleLabel(b))}</option>`).join('')}
          </select>
        </div>`
      : '';

    return `
      <section class="vs-card">
        <div class="vs-card-title">${escapeHtml(kindLabel)} — Passagem inicial</div>
        ${bibleSel}
        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-plg-sel-book">
            ${booksList.map((b) => `<option value="${b}" ${b === selectedBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}
          </select>
          <select class="vs-select vs-select--compact" id="vs-plg-sel-chap">
            ${availableChapters.map((c) => `<option value="${c}" ${c === selectedChapter ? 'selected' : ''}>Capítulo ${c}</option>`).join('')}
          </select>
        </div>
        <div class="vs-seg-row" style="justify-content:flex-end;">
          <button type="button" class="vs-chip-btn is-active" id="vs-plg-apply">Aplicar passagem</button>
        </div>
      </section>`;
  }

  function buildArcsControlsHtml() {
    const booksList = availableBooks.length ? availableBooks : Array.from({ length: 66 }, (_, i) => i + 1);
    return `
      <section class="vs-card">
        <div class="vs-card-title">Escopo das Referências Cruzadas</div>
        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-arcs-sel-book">
            <option value="0" ${arcsFocusBook === 0 ? 'selected' : ''}>Toda a Bíblia (66 livros)</option>
            ${booksList.map((b) => `<option value="${b}" ${b === arcsFocusBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}
          </select>
        </div>
        <div class="vs-seg-row" style="justify-content:flex-end;">
          ${arcsFocusBook > 0 ? '<button type="button" class="vs-chip-btn" id="vs-arcs-clear">Toda a Bíblia</button>' : ''}
          <button type="button" class="vs-chip-btn is-active" id="vs-arcs-apply">Aplicar</button>
        </div>
      </section>`;
  }

  function buildCuratedPluginControlsHtml(meta) {
    return `
      <section class="vs-card">
        <div class="vs-card-title">${escapeHtml(meta.label)}</div>
        <p style="margin:0;font-size:13px;line-height:1.45;color:var(--text-muted);">
          ${escapeHtml(meta.hint)}. Use os atalhos abaixo para navegar pelos controles desta ferramenta ou consultar a explicação detalhada.
        </p>
        <div class="vs-seg-row" style="margin-top:4px;">
          <button type="button" class="vs-chip-btn is-active" id="vs-cur-top">Ir para filtros / topo</button>
          <button type="button" class="vs-chip-btn" id="vs-cur-reload">Recarregar painel</button>
        </div>
      </section>`;
  }

  function buildControlsHtmlForActiveTab() {
    if (activePluginControls && typeof activePluginControls.buildHtml === 'function') {
      return activePluginControls.buildHtml();
    }
    if (activeHubTab === 'words') return buildScopeControlsHtml();
    if (activeHubTab === 'compare') return buildCompareControlsHtml();
    if (activeHubTab === 'xray') return buildXrayControlsHtml();
    if (activeHubTab === 'cooc') return buildCoocControlsHtml();
    if (activeHubTab === 'numq') return buildNumqControlsHtml();
    if (activeHubTab === 'translations') return buildPassagePluginControlsHtml('Comparador de Traduções');
    if (activeHubTab === 'atlas') return buildPassagePluginControlsHtml('Atlas Estatístico');
    if (activeHubTab === 'arcs') return buildArcsControlsHtml();
    return buildCuratedPluginControlsHtml(getResolvedToolMeta(activeHubTab));
  }

  function bindControlsForActiveTab(scopeRoot) {
    if (!scopeRoot) return;
    if (activePluginControls && typeof activePluginControls.bind === 'function') {
      activePluginControls.bind(scopeRoot);
      return;
    }
    if (activeHubTab === 'words') { bindControlsEvents(scopeRoot); return; }
    if (activeHubTab === 'compare') { bindCompareControlsEvents(scopeRoot); return; }
    if (activeHubTab === 'xray') { bindXrayControlsEvents(scopeRoot); return; }
    if (activeHubTab === 'cooc') { bindCoocControlsEvents(scopeRoot); return; }
    if (activeHubTab === 'numq') { bindNumqControlsEvents(scopeRoot); return; }

    if (activeHubTab === 'translations' || activeHubTab === 'atlas') {
      scopeRoot.querySelector('#vs-plg-sel-bible')?.addEventListener('change', async (ev) => {
        selectedBiblePath = ev.target.value || '';
        persistStudioState();
        await ensureBookAndChapterOptions();
        if (!destroyed) refreshActiveControlsUi();
      });
      scopeRoot.querySelector('#vs-plg-sel-book')?.addEventListener('change', async (ev) => {
        selectedBook = Number(ev.target.value) || 1;
        availableChapters = await loadAvailableChaptersForBook(getSelectedBible(), selectedBook);
        if (destroyed) return;
        selectedChapter = availableChapters[0] || 1;
        persistStudioState();
        refreshActiveControlsUi();
      });
      scopeRoot.querySelector('#vs-plg-sel-chap')?.addEventListener('change', (ev) => {
        selectedChapter = Number(ev.target.value) || 1;
        persistStudioState();
        syncUnifiedTopbar();
      });
      scopeRoot.querySelector('#vs-plg-apply')?.addEventListener('click', () => {
        closeTopMenus();
        renderBody();
      });
      return;
    }

    if (activeHubTab === 'arcs') {
      const selEl = scopeRoot.querySelector('#vs-arcs-sel-book');
      selEl?.addEventListener('change', () => {
        arcsFocusBook = Number(selEl.value) || 0;
        arcsFocusChapter = 0;
        persistStudioState();
        syncUnifiedTopbar();
      });
      scopeRoot.querySelector('#vs-arcs-clear')?.addEventListener('click', () => {
        arcsFocusBook = 0;
        arcsFocusChapter = 0;
        persistStudioState();
        closeTopMenus();
        renderBody();
      });
      scopeRoot.querySelector('#vs-arcs-apply')?.addEventListener('click', () => {
        if (selEl) arcsFocusBook = Number(selEl.value) || 0;
        arcsFocusChapter = 0;
        persistStudioState();
        closeTopMenus();
        renderBody();
      });
      return;
    }

    scopeRoot.querySelector('#vs-cur-top')?.addEventListener('click', () => {
      closeTopMenus();
      if (bodyEl) bodyEl.scrollTo({ top: 0, behavior: 'smooth' });
    });
    scopeRoot.querySelector('#vs-cur-reload')?.addEventListener('click', () => {
      closeTopMenus();
      renderBody();
    });
  }

  function refreshActiveControlsUi() {
    syncUnifiedTopbar();
    if (docked) {
      if (activeTopMenu === 'controls') {
        updateVisualStudioControlsSlot(
          menuHostEl,
          buildControlsHtmlForActiveTab(),
          (slotEl) => bindControlsForActiveTab(slotEl)
        );
      }
      return;
    }
    renderBody();
  }

  function toggleToolsDropdown() {
    if (activeTopMenu === 'tools') {
      closeTopMenus();
      return;
    }
    closeTopMenus();
    activeTopMenu = 'tools';
    syncUnifiedTopbar();
    openVisualStudioToolsDropdown({
      hostEl: menuHostEl,
      activeTab: activeHubTab,
      onSelectTool: (nextTab) => {
        switchHubTab(nextTab);
      },
      onClose: () => {
        activeTopMenu = '';
        syncUnifiedTopbar();
      }
    });
  }

  function toggleControlsDropdown() {
    if (activeTopMenu === 'controls') {
      closeTopMenus();
      return;
    }
    closeTopMenus();
    activeTopMenu = 'controls';
    syncUnifiedTopbar();
    const meta = getResolvedToolMeta(activeHubTab);
    const hasCustomRefresh = Boolean(activePluginControls && typeof activePluginControls.onRefresh === 'function');
    openVisualStudioControlsDropdown({
      hostEl: menuHostEl,
      toolLabel: meta.label,
      controlsHtml: buildControlsHtmlForActiveTab(),
      showRefresh: hasCustomRefresh || !STATIC_CURATED_TABS.has(activeHubTab),
      onBindControls: (slotEl) => bindControlsForActiveTab(slotEl),
      onRefresh: () => reanalyzeActiveTab(),
      onOpenHelp: () => openFeatureHelpPopup(`vs_${activeHubTab}`),
      onClose: () => {
        activeTopMenu = '';
        syncUnifiedTopbar();
      }
    });
  }

  function syncUnifiedTopbar() {
    if (!docked || destroyed) return;
    const toolMeta = getResolvedToolMeta(activeHubTab);
    setWorkspaceTopbarConfig('visual_studio', {
      primaryLabel: toolMeta.label,
      primaryTitle: 'Escolher ferramenta do Estúdio Visual',
      primaryHasCaret: true,
      primaryActive: activeTopMenu === 'tools',
      onPrimaryClick: toggleToolsDropdown,
      showPrevNext: false,
      secondaryLabel: getSecondaryBoxLabel(),
      secondaryTitle: `Controles de ${toolMeta.label}`,
      secondaryActive: activeTopMenu === 'controls',
      secondaryHasDot: hasSecondaryDot(),
      onSecondaryClick: toggleControlsDropdown,
      extraButtons: []
    });
  }

  function switchHubTab(nextTab) {
    if (!VALID_TABS.includes(nextTab)) return;
    if (nextTab === activeHubTab) {
      if (!docked) openFeatureHelpPopup(`vs_${nextTab}`);
      return;
    }
    // Trocar de aba cancela as análises embutidas em andamento: sem
    // isso o resultado tardio chamava renderBody() e destruía a aba nova.
    cancelAllEmbeddedRuns();
    activeHubTab = nextTab;
    pendingRestoreScroll = 0;
    if (bodyEl) bodyEl.scrollTop = 0;
    persistStudioState({ scrollTop: 0 });
    syncHubTabs();
    renderBody();
    if (activeHubTab === 'translations' || activeHubTab === 'atlas') {
      loadAvailableChaptersForBook(getSelectedBible(), selectedBook).then((chs) => {
        if (destroyed) return;
        availableChapters = chs;
        if (!availableChapters.includes(selectedChapter)) selectedChapter = availableChapters[0] || 1;
      }).catch(() => {});
    }
    if (activeHubTab === 'words' && !currentAnalysis && !isRunning && getSelectedBible()) runAnalysis();
    else if (activeHubTab === 'compare' && !currentCompareData && !cmpRunning && getSelectedBible()) runCompareAnalysis();
    else if (activeHubTab === 'xray' && !currentXrayData && !xrayLoading) runXrayAnalysis();
    else if (activeHubTab === 'cooc' && !coocRunning && getSelectedBible()) {
      if (coocSubMode === 'network' && !currentCoocData) runCoocOrStrongAnalysis();
      else if (coocSubMode === 'strong' && !currentStrongData) runCoocOrStrongAnalysis();
    } else if (activeHubTab === 'numq' && !numqRunning && getSelectedBible()) {
      if (numqSubMode === 'numbers' && !currentNumbersData) runNumqAnalysis();
      else if (numqSubMode === 'questions' && !currentQuestionsData) runNumqAnalysis();
    }
  }

function navigateFromPlugin(pos) {
    if (!pos || !pos.book || !pos.chapter) return;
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
    closeTopMenus();
    cancelAllEmbeddedRuns();
    activeHubTab = 'words';
    scopeType = 'book';
    selectedBook = b;
    selectedWordKey = '';
    persistStudioState({ scrollTop: 0 });
    syncHubTabs();
    await ensureBookAndChapterOptions();
    if (!destroyed) { renderBody(); runAnalysis(); }
  }

  function jumpToArcsForBook(b) {
    if (!b) return;
    closeTopMenus();
    cancelAllEmbeddedRuns();
    activeHubTab = 'arcs';
    arcsFocusBook = b;
    arcsFocusChapter = 0;
    persistStudioState({ scrollTop: 0 });
    syncHubTabs();
    renderBody();
  }

  let ovCloudStyleExpanded = true;
  const visualStudioOverflowProvider = (hostEl, { rerender } = {}) => {
    if (!hostEl || destroyed || activeHubTab !== 'words' || viewMode !== 'cloud') return;
    hostEl.innerHTML = `
      <section class="ms-ov-group">
        <button type="button" class="ms-ov-group-head" id="vs-ov-toggle-cloud-style">
          <span>Nuvem de Palavras — Cores e Tamanhos</span>
          <span class="ms-ov-group-chevron">${ovCloudStyleExpanded ? '▾' : '▸'}</span>
        </button>
        ${ovCloudStyleExpanded ? `
          <div class="ms-ov-group-body">
            ${buildCloudStyleControlsHtml({ paletteId: cloudPalette, scaleId: cloudScale, inDropdown: true })}
          </div>
        ` : ''}
      </section>
    `;

    hostEl.querySelector('#vs-ov-toggle-cloud-style')?.addEventListener('click', () => {
      ovCloudStyleExpanded = !ovCloudStyleExpanded;
      if (typeof rerender === 'function') rerender();
    });

    bindCloudStyleControls(hostEl, {
      onSelectPalette: (next) => {
        applyCloudPalette(next);
        if (typeof rerender === 'function') rerender();
      },
      onSelectScale: (next) => {
        applyCloudScale(next);
        if (typeof rerender === 'function') rerender();
      }
    });
  };
  registerOverflowAreaProvider('visual_studio', visualStudioOverflowProvider);

  function closeModal() {
    if (destroyed) return;
    closeFeatureHelpPopup();
    closeVisualStudioDropdown(menuHostEl);
    unregisterOverflowAreaProvider('visual_studio', visualStudioOverflowProvider);
    persistStudioState();
    destroyed = true;
    if (docked) clearWorkspaceTopbarOwner('visual_studio');
    runPluginCleanup();
    cancelActiveWordsRun();
    cancelActiveCompareRun();
    cancelActiveCoocRun();
    cancelActiveNumqRun();
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
    if (activeModalClose === closeModal) activeModalClose = null;
  }

  function onKeyDown(ev) {
    if (ev.key !== 'Escape') return;
    if (activeTopMenu) {
      closeTopMenus();
      return;
    }
    if (!docked) closeModal();
  }

  activeModalClose = closeModal;
  window.addEventListener('keydown', onKeyDown);

  overlay.querySelector('#vs-btn-close')?.addEventListener('click', closeModal);
  reanalyzeBtn?.addEventListener('click', reanalyzeActiveTab);

  overlay.querySelector('#vs-hub-tabs')?.addEventListener('click', (ev) => {
    const tabBtn = ev.target.closest('[data-vs-tab]');
    if (!tabBtn) return;
    const nextTab = tabBtn.getAttribute('data-vs-tab') || 'words';
    switchHubTab(nextTab);
  });

  function syncHubTabs() {
    overlay.querySelectorAll('[data-vs-tab]').forEach((btn) => {
      const isAct = btn.getAttribute('data-vs-tab') === activeHubTab;
      btn.classList.toggle('is-active', isAct);
      if (isAct && !docked && typeof btn.scrollIntoView === 'function') {
        window.requestAnimationFrame(() => {
          btn.scrollIntoView({ behavior: 'auto', inline: 'center', block: 'nearest' });
        });
      }
    });
    if (reanalyzeBtn) {
      reanalyzeBtn.style.display = STATIC_CURATED_TABS.has(activeHubTab) ? 'none' : 'inline-flex';
    }
    syncUnifiedTopbar();
  }

  function syncHeaderSubtitle() {
    syncUnifiedTopbar();
    if (!subtitleEl) return;
    const staticTitles = {
      macula: 'Análise Linguística — Texto Original (Originais, Sintaxe, Falantes e Condicionais)',
      translations: 'Comparador de Traduções Versículo a Versículo',
      atlas: 'Atlas Estatístico & Calculadora de Distâncias Bíblicas',
      arcs: 'Referências Cruzadas — Escopo Bilateral & 3 Gráficos',
      feasts: 'Calendário Agrícola e Datas Festivas Bíblicas',
      converter: 'Conversor de Pesos, Medidas, Área, Moedas e Vigílias',
      harmony: 'Harmonia Sinótica & Fluxo Paralelo dos Evangelhos',
      parables: 'Mapa Completo das Parábolas de Jesus',
      miracles: 'Matriz dos Milagres (AT & NT)',
      prophecies: 'Explorador Completo de Profecias — Modos C e B',
      semantic: 'Índice Tópico de Nave — passagens por tema',
      sacrifices: 'Sistema Sacrificial Bíblico — tipos, ritos, calculadora e relatos',
      mandamentos: 'Os 613 Mandamentos — conceitos em português, texto da ARC',
      marmorto: 'Manuscritos do Mar Morto — rolos inteiros, variantes alinhadas à ARC e glosa pt-BR',
      consulta: 'Consulta e Alinhamentos — JFA11 alinhada ao SBLGNT e ULT/UST de consulta (ARC é o padrão)',
      sankey: 'Sankey de Seções — como 20 traduções dividem cada livro em perícopes',
      grafo: 'Grafo de Conhecimento — ligações do versículo com evidência e selo',
      'concordancia-biblioteca': 'Concordância da Biblioteca — onde o versículo aparece nos seus livros',
      'sentido-citacao': 'Sentido e Citação — ideia ou trecho sem referência, com a prova',
      'busca-construcao': 'Busca por Construção — ação, objeto, voz e agente no Texto Original',
      'estrutura-retorica': 'Estrutura Retórica — quiasmo, paralelismo, inclusio e fórmulas com escore',
      'mapa-argumento': 'Mapa de Argumento — progressão do livro em blocos editáveis e roteiro de ensino',
      'rede-catena': 'Rede da Catena — autores, séculos e passagens associadas',
      'rede-pessoas': 'Rede de Pessoas — vizinhança, caminho entre duas e homônimos',
      'genealogia-comentarios': 'Genealogia dos Comentários — linhagens de reutilização no versículo',
      'agricultura-calendario': 'Agricultura e Calendário — roda do ano, chuvas e culturas',
      'demografia-estimada': 'Demografia Estimada — população em faixa, residentes × multidões',
      'dinheiro-poder-compra': 'Dinheiro e Poder de Compra — faixas da época, foto real de moeda',
      'casa-cotidiano': 'Casa e Cotidiano — plantas clicáveis e objetos com foto real CC0',
      'templo-camadas': 'Templo em Camadas — Salomão, Herodes e plataforma na mesma escala',
      'hapax-exclusivos': 'Hapax e Exclusivos — vocabulário que só aparece aqui, contado no Texto Original',
      'ecos-lexicais': 'Ecos Lexicais — alusões e ecos por raridade de vocabulário, com escore',
      'radar-divergencia': 'Radar de Divergência — onde as suas Bíblias mais diferem no capítulo',
      'comentarios-paralelos': 'Comentários Paralelos — 2 ou 3 comentários lado a lado no versículo',
      'todos-dicionarios': 'Todos os Dicionários — um termo em todos os dicionários instalados',
      'mapa-estudos': 'Mapa dos Meus Estudos — onde suas notas, marcações, estudos e pranchas já estão',
      'planos-leitura': 'Planos de Leitura — planos flexíveis, sem cobrança, com leitura do dia para abrir e ouvir',
      'pessoas-lugares': 'Pessoas e Lugares — onde cada pessoa passou e quem passou por cada lugar',
      'cronologia-paralela': 'Cronologia Paralela — Reis de Israel × Judá × Profetas × Impérios na mesma régua',
      'realia-capitulo': 'Realia do Capítulo — plantas, animais, pedras e objetos do capítulo (UBS × Texto Original)',
      epigrafia: 'Epigrafia Antiga — inscrições do IIP (CC BY-NC) e do EDH (CC BY-SA), licença por item',
      'moedas-fotos': 'Moedas e Museus — ODbL e museus CC0',
      estradas: 'Estradas e Lugares Antigos — Itiner-e com certeza por segmento e lugares do Pleiades',
      'christian-pure': 'Christian Pure — conjuntos com rótulo de modelo/inferência e licença sempre visíveis',
      'lexicos-ubs': 'Léxicos da Natureza (UBS) — fauna, flora e realia com passagens'
    };
    if (staticTitles[activeHubTab]) {
      subtitleEl.textContent = staticTitles[activeHubTab];
      return;
    }
    if (activeHubTab === 'xray') {
      const testDesc = xrayTestament === 'all' ? '66 livros' : (xrayTestament === 'AT' ? 'Antigo Testamento' : 'Novo Testamento');
      subtitleEl.textContent = `Literário & Divisões dos Livros • ${testDesc}`;
      return;
    }

    const bible = getSelectedBible();
    if (!bible) { subtitleEl.textContent = 'Nenhuma Bíblia configurada'; return; }
    const bLbl = getPreferredBibleLabel(bible);

    if (activeHubTab === 'numq') {
      subtitleEl.textContent = numqSubMode === 'questions' ? `${bLbl} • Radar de Perguntas Retóricas` : `${bLbl} • Números Bíblicos Dinâmicos`;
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

    if (scopeType === 'chapter' || activeHubTab === 'translations' || activeHubTab === 'atlas') {
      availableChapters = await loadAvailableChaptersForBook(bible, selectedBook);
      if (destroyed) return;
      if (!availableChapters.includes(selectedChapter)) selectedChapter = availableChapters[0] || 1;
    }
  }

  // ==================== PALAVRAS & NUVEM ====================

  // ==================== COMPARADOR ====================

// ==================== LITERÁRIO (RAIO-X CANÔNICO) ====================

  // ==================== CONEXÕES ====================

  function buildCoocControlsHtml() {
    const bible = getSelectedBible();
    if (!bible) return '<div class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div></div>';
    const bibleSel = bibles.length > 1
      ? `<select class="vs-select vs-select--compact" id="vs-cooc-sel-bible" style="max-width:240px;">${bibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === bible.path ? 'selected' : ''}>${escapeHtml(getPreferredBibleLabel(b))}${b.hasStrongs ? ' (Strong)' : ''}</option>`).join('')}</select>`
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
            <button type="button" class="vs-chip-btn${!isStrongSub ? ' is-active' : ''}" data-cooc-sub="network">Rede Semântica</button>
            <button type="button" class="vs-chip-btn${isStrongSub ? ' is-active' : ''}" data-cooc-sub="strong">Traduções Strong</button>
          </div>
          ${bibleSel}
        </div>
        ${isStrongSub ? `
          <div class="vs-cooc-input-row">
            <input type="text" class="vs-cooc-input" id="vs-strong-input" value="${escapeHtml(strongCode)}" placeholder="Ex.: H7307, G26, G4102..." autocomplete="off" />
            <button type="button" class="vs-chip-btn is-active" id="vs-cooc-btn-run">Analisar</button>
          </div>
          <div class="vs-seg-row">${STRONG_PRESETS.map((p) => `<button type="button" class="vs-chip-btn${strongCode.toUpperCase() === p.code ? ' is-active' : ''}" data-strong-preset="${escapeHtml(p.code)}">${escapeHtml(p.label)}</button>`).join('')}</div>
        ` : `
          <div class="vs-cooc-input-row">
            <input type="text" class="vs-cooc-input" id="vs-cooc-input" value="${escapeHtml(coocTerm)}" placeholder="Palavra ou grupo (ex: graça, fé ou fé + obras)..." autocomplete="off" />
            <select class="vs-select vs-select--compact" id="vs-cooc-sel-radius">
              <option value="0" ${coocWindowRadius === 0 ? 'selected' : ''}>Mesmo vers.</option>
              <option value="1" ${coocWindowRadius === 1 ? 'selected' : ''}>Raio ±1</option>
              <option value="2" ${coocWindowRadius === 2 ? 'selected' : ''}>Raio ±2</option>
              <option value="3" ${coocWindowRadius === 3 ? 'selected' : ''}>Raio ±3</option>
              <option value="5" ${coocWindowRadius === 5 ? 'selected' : ''}>Raio ±5</option>
            </select>
            <button type="button" class="vs-chip-btn is-active" id="vs-cooc-btn-run">Mapear</button>
          </div>
          <div class="vs-seg-row">${COOCCURRENCE_PRESETS.map((t) => `<button type="button" class="vs-chip-btn${normalizeWordKey(coocTerm) === normalizeWordKey(t) ? ' is-active' : ''}" data-cooc-preset="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join('')}</div>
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
    if (!getSelectedBible()) {
      return '<section class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div></section>';
    }
    if (coocRunning) {
      const pct = Math.max(2, Math.min(100, Number(coocProgress.percent) || 0));
      return `<section class="vs-progress-box"><div style="font-weight:700;">Processando...</div><div style="font-size:13px;color:var(--text-muted);">${coocProgress.done} de ${coocProgress.total} caps. (${pct}%)</div><div class="vs-progress-track"><div class="vs-progress-fill" style="width:${pct}%;"></div></div><button type="button" class="vs-chip-btn" id="vs-cooc-btn-cancel">Cancelar</button></section>`;
    }
    if (coocError) return `<section class="vs-card"><div style="color:#c62828;font-weight:700;">${escapeHtml(coocError)}</div></section>`;
    if (coocSubMode === 'strong') {
      if (!currentStrongData) return '';
      const selTr = strongSelectedKey ? (currentStrongData.translations || []).find((t) => t.key === strongSelectedKey) || null : null;
      return `${buildStrongSummaryCardsHtml(currentStrongData)}<section class="vs-card"><div class="vs-card-title">Traduções de ${escapeHtml(currentStrongData.strongCode)}</div>${buildStrongTranslationsHtml(currentStrongData, { selectedKey: strongSelectedKey })}</section>${selTr ? buildStrongDetailPanelHtml(selTr, currentStrongData) : ''}`;
    }
    if (!currentCoocData) return '';
    const selN = coocSelectedNodeKey ? (currentCoocData.neighbors || []).find((n) => n.key === coocSelectedNodeKey) || null : null;
    return `${buildCoocSummaryCardsHtml(currentCoocData)}<section class="vs-card"><div class="vs-card-title">Coocorrência Semântica</div>${buildCoocNetworkSvgHtml(currentCoocData, { selectedKey: coocSelectedNodeKey })}</section>${selN ? buildCoocDetailPanelHtml(selN, currentCoocData) : ''}`;
  }

  function renderCoocResultsOnly() {
    if (destroyed || activeHubTab !== 'cooc') return;
    const slot = bodyEl && bodyEl.querySelector('#vs-cooc-results-slot');
    if (!slot) { renderBody(); return; }
    slot.innerHTML = buildCoocResultsHtml();
    bindCoocResultsEvents(slot);
    syncHeaderSubtitle();
    applyPendingScrollIfAny();
  }

  function bindCoocControlsEvents(scopeRoot = bodyEl) {
    if (!scopeRoot) return;
    scopeRoot.querySelector('#vs-cooc-sel-bible')?.addEventListener('change', async (ev) => {
      selectedBiblePath = ev.target.value || '';
      persistStudioState();
      await ensureBookAndChapterOptions();
      if (!destroyed) { refreshActiveControlsUi(); runCoocOrStrongAnalysis(); }
    });
    scopeRoot.querySelectorAll('[data-cooc-sub]').forEach((btn) => btn.addEventListener('click', () => {
      const s = btn.getAttribute('data-cooc-sub') || 'network';
      if (s === coocSubMode) return;
      cancelActiveCoocRun();
      coocSubMode = s;
      coocError = '';
      persistStudioState();
      refreshActiveControlsUi();
      renderCoocResultsOnly();
      if ((s === 'network' && !currentCoocData) || (s === 'strong' && !currentStrongData)) runCoocOrStrongAnalysis();
    }));
    const coocInput = scopeRoot.querySelector('#vs-cooc-input');
    coocInput?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        coocTerm = coocInput.value.trim();
        coocSelectedNodeKey = '';
        persistStudioState();
        if (docked) closeTopMenus();
        runCoocOrStrongAnalysis();
      }
    });
    const strongInput = scopeRoot.querySelector('#vs-strong-input');
    strongInput?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        strongCode = strongInput.value.trim().toUpperCase();
        strongSelectedKey = '';
        persistStudioState();
        if (docked) closeTopMenus();
        runCoocOrStrongAnalysis();
      }
    });
    scopeRoot.querySelector('#vs-cooc-sel-radius')?.addEventListener('change', (ev) => {
      coocWindowRadius = Number(ev.target.value) || 0;
      coocSelectedNodeKey = '';
      persistStudioState();
      runCoocOrStrongAnalysis();
    });
    scopeRoot.querySelectorAll('[data-cooc-preset]').forEach((btn) => btn.addEventListener('click', () => {
      coocTerm = btn.getAttribute('data-cooc-preset') || 'graça';
      coocSelectedNodeKey = '';
      persistStudioState();
      if (docked) closeTopMenus();
      else renderBody();
      runCoocOrStrongAnalysis();
    }));
    scopeRoot.querySelectorAll('[data-strong-preset]').forEach((btn) => btn.addEventListener('click', () => {
      strongCode = btn.getAttribute('data-strong-preset') || 'G5485';
      strongSelectedKey = '';
      persistStudioState();
      if (docked) closeTopMenus();
      else renderBody();
      runCoocOrStrongAnalysis();
    }));
    scopeRoot.querySelectorAll('[data-cooc-scope-type]').forEach((btn) => btn.addEventListener('click', () => {
      const t = btn.getAttribute('data-cooc-scope-type') || 'group';
      if (coocSubMode === 'strong') strongScopeType = t; else coocScopeType = t;
      persistStudioState();
      refreshActiveControlsUi();
    }));
    scopeRoot.querySelector('#vs-cooc-sel-book')?.addEventListener('change', (ev) => {
      const b = Number(ev.target.value) || 1;
      if (coocSubMode === 'strong') strongBook = b; else coocBook = b;
      persistStudioState();
      syncUnifiedTopbar();
      runCoocOrStrongAnalysis();
    });
    scopeRoot.querySelector('#vs-cooc-sel-group')?.addEventListener('change', (ev) => {
      const g = ev.target.value || 'nt';
      if (coocSubMode === 'strong') strongGroup = g; else coocGroup = g;
      persistStudioState();
      syncUnifiedTopbar();
      runCoocOrStrongAnalysis();
    });
    scopeRoot.querySelector('#vs-cooc-btn-run')?.addEventListener('click', () => {
      if (coocSubMode === 'strong') { if (strongInput) strongCode = strongInput.value.trim().toUpperCase(); strongSelectedKey = ''; }
      else { if (coocInput) coocTerm = coocInput.value.trim(); coocSelectedNodeKey = ''; }
      persistStudioState();
      if (docked) closeTopMenus();
      runCoocOrStrongAnalysis();
    });
  }

  function bindCoocResultsEvents(container) {
    if (!container) return;
    container.onclick = (ev) => {
      if (ev.target.closest('#vs-cooc-btn-cancel')) {
        cancelActiveCoocRun();
        coocError = 'Análise interrompida.';
        renderCoocResultsOnly();
        return;
      }
      const nodeEl = ev.target.closest('[data-cooc-node]');
      if (nodeEl) {
        const k = nodeEl.getAttribute('data-cooc-node') || '';
        coocSelectedNodeKey = coocSelectedNodeKey === k ? '' : k;
        renderCoocResultsOnly();
        return;
      }
      if (ev.target.closest('#vs-cooc-close-detail')) {
        coocSelectedNodeKey = '';
        renderCoocResultsOnly();
        return;
      }
      const recenterBtn = ev.target.closest('[data-cooc-recenter]');
      if (recenterBtn) {
        coocTerm = recenterBtn.getAttribute('data-cooc-recenter') || '';
        coocSelectedNodeKey = '';
        persistStudioState();
        refreshActiveControlsUi();
        runCoocOrStrongAnalysis();
        return;
      }
      const strongBtn = ev.target.closest('[data-strong-word]');
      if (strongBtn) {
        const k = strongBtn.getAttribute('data-strong-word') || '';
        strongSelectedKey = strongSelectedKey === k ? '' : k;
        renderCoocResultsOnly();
        return;
      }
      if (ev.target.closest('#vs-strong-close-detail')) {
        strongSelectedKey = '';
        renderCoocResultsOnly();
        return;
      }
      const dictBtn = ev.target.closest('[data-cooc-dict]');
      if (dictBtn) {
        const term = dictBtn.getAttribute('data-cooc-dict') || '';
        const isStrongHint = dictBtn.getAttribute('data-cooc-dict-strong') === '1';
        lookupFromPlugin(term, { moduleHint: isStrongHint ? 'strong' : '' });
        return;
      }
      const jumpBtn = ev.target.closest('[data-cooc-jump]');
      if (jumpBtn) {
        const [book, chapter, verse] = (jumpBtn.getAttribute('data-cooc-jump') || '').split(':').map(Number);
        navigateFromPlugin({ book, chapter, verse });
      }
    };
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
          windowRadius: coocWindowRadius, filterStopwords: true, thematicFocus: true, maxNeighbors: 24,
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
      ? `<select class="vs-select vs-select--compact" id="vs-numq-sel-bible" style="max-width:240px;">${bibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === bible.path ? 'selected' : ''}>${escapeHtml(getPreferredBibleLabel(b))}</option>`).join('')}</select>`
      : '';
    const scopePicker = numqScopeType === 'book'
      ? `<select class="vs-select" id="vs-numq-sel-book">${availableBooks.map((b) => `<option value="${b}" ${b === numqBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}</select>`
      : `<select class="vs-select" id="vs-numq-sel-group">${buildGroupOptgroupsHtml(numqGroup)}</select>`;
    const optionsRow = numqSubMode === 'numbers'
      ? `
        <div class="vs-seg-row">
          <label class="vs-toggle-label">
            <input type="checkbox" id="vs-numq-chk-ordinals" ${numqIncludeOrdinals ? 'checked' : ''} />
            <span>Incluir ordinais (1º, 2º, terceiro...)</span>
          </label>
          <label class="vs-toggle-label">
            <input type="checkbox" id="vs-numq-chk-fractions" ${numqIncludeFractions ? 'checked' : ''} />
            <span>Incluir dobro, metade e frações</span>
          </label>
        </div>`
      : '';
    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${numqSubMode === 'numbers' ? ' is-active' : ''}" data-numq-sub="numbers">Números Bíblicos</button>
            <button type="button" class="vs-chip-btn${numqSubMode === 'questions' ? ' is-active' : ''}" data-numq-sub="questions">Radar de Perguntas</button>
          </div>
          ${bibleSel}
        </div>
        <div class="vs-controls-grid">
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${numqScopeType === 'group' ? ' is-active' : ''}" data-numq-scope-type="group">Conjunto</button>
            <button type="button" class="vs-chip-btn${numqScopeType === 'book' ? ' is-active' : ''}" data-numq-scope-type="book">Livro</button>
          </div>
          ${scopePicker}
        </div>
        ${optionsRow}
      </section>`;
  }

  function buildNumqResultsHtml() {
    if (!getSelectedBible()) {
      return '<section class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div></section>';
    }
    if (numqRunning) {
      const pct = Math.max(2, Math.min(100, Number(numqProgress.percent) || 0));
      return `<section class="vs-progress-box"><div style="font-weight:700;">Processando...</div><div style="font-size:13px;color:var(--text-muted);">${numqProgress.done} de ${numqProgress.total} caps. (${pct}%)</div><div class="vs-progress-track"><div class="vs-progress-fill" style="width:${pct}%;"></div></div><button type="button" class="vs-chip-btn" id="vs-numq-btn-cancel">Cancelar</button></section>`;
    }
    if (numqError) return `<section class="vs-card"><div style="color:#c62828;font-weight:700;">${escapeHtml(numqError)}</div></section>`;
    if (numqSubMode === 'questions') {
      if (!currentQuestionsData) return '';
      const distHtml = buildQuestionsDistributionHtml(currentQuestionsData);
      return `${buildQuestionsSummaryCardsHtml(currentQuestionsData)}<section class="vs-card"><div class="vs-card-title">Tipos de Perguntas</div>${buildQuestionsCategoriesHtml(currentQuestionsData, { activeCategory: numqActiveQCat })}${distHtml ? `<div style="margin-top:6px;">${distHtml}</div>` : ''}</section><section class="vs-card"><div class="vs-card-title">Perguntas Encontradas</div>${buildQuestionsListHtml(currentQuestionsData, { activeCategory: numqActiveQCat })}</section>`;
    }
    if (!currentNumbersData) return '';
    const activeNumId = numqSelectedNumberId || currentNumbersData.topNumberId || '';
    const selNumObj = (currentNumbersData.numbers || []).find((n) => n.id === activeNumId) || null;
    return `${buildNumbersSummaryCardsHtml(currentNumbersData)}<section class="vs-card"><div class="vs-card-title">Numerais Encontrados no Escopo</div>${buildNumbersGridHtml(currentNumbersData, { selectedId: selNumObj ? selNumObj.id : '' })}</section>${selNumObj ? buildNumberDetailPanelHtml(selNumObj, currentNumbersData) : ''}`;
  }

  function renderNumqResultsOnly() {
    if (destroyed || activeHubTab !== 'numq') return;
    const slot = bodyEl && bodyEl.querySelector('#vs-numq-results-slot');
    if (!slot) { renderBody(); return; }
    slot.innerHTML = buildNumqResultsHtml();
    bindNumqResultsEvents(slot);
    syncHeaderSubtitle();
    applyPendingScrollIfAny();
  }

  function bindNumqControlsEvents(scopeRoot = bodyEl) {
    if (!scopeRoot) return;
    scopeRoot.querySelector('#vs-numq-sel-bible')?.addEventListener('change', async (ev) => {
      selectedBiblePath = ev.target.value || '';
      persistStudioState();
      await ensureBookAndChapterOptions();
      if (!destroyed) { refreshActiveControlsUi(); runNumqAnalysis(); }
    });
    scopeRoot.querySelectorAll('[data-numq-sub]').forEach((btn) => btn.addEventListener('click', () => {
      const s = btn.getAttribute('data-numq-sub') || 'numbers';
      if (s === numqSubMode) return;
      cancelActiveNumqRun();
      numqSubMode = s;
      numqError = '';
      persistStudioState();
      refreshActiveControlsUi();
      renderNumqResultsOnly();
      if ((s === 'numbers' && !currentNumbersData) || (s === 'questions' && !currentQuestionsData)) runNumqAnalysis();
    }));
    scopeRoot.querySelectorAll('[data-numq-scope-type]').forEach((btn) => btn.addEventListener('click', () => {
      const t = btn.getAttribute('data-numq-scope-type') || 'group';
      if (t === numqScopeType) return;
      numqScopeType = t;
      persistStudioState();
      refreshActiveControlsUi();
      runNumqAnalysis();
    }));
    scopeRoot.querySelector('#vs-numq-sel-book')?.addEventListener('change', (ev) => {
      numqBook = Number(ev.target.value) || 1;
      numqSelectedNumberId = '';
      numqActiveQCat = 'all';
      persistStudioState();
      syncUnifiedTopbar();
      runNumqAnalysis();
    });
    scopeRoot.querySelector('#vs-numq-sel-group')?.addEventListener('change', (ev) => {
      numqGroup = ev.target.value || 'gospels';
      numqSelectedNumberId = '';
      numqActiveQCat = 'all';
      persistStudioState();
      syncUnifiedTopbar();
      runNumqAnalysis();
    });
    scopeRoot.querySelector('#vs-numq-chk-ordinals')?.addEventListener('change', (ev) => {
      numqIncludeOrdinals = Boolean(ev.target.checked);
      numqSelectedNumberId = '';
      persistStudioState();
      runNumqAnalysis();
    });
    scopeRoot.querySelector('#vs-numq-chk-fractions')?.addEventListener('change', (ev) => {
      numqIncludeFractions = Boolean(ev.target.checked);
      numqSelectedNumberId = '';
      persistStudioState();
      runNumqAnalysis();
    });
  }

  function bindNumqResultsEvents(container) {
    if (!container) return;
    container.onclick = (ev) => {
      if (ev.target.closest('#vs-numq-btn-cancel')) {
        cancelActiveNumqRun();
        numqError = 'Análise interrompida.';
        renderNumqResultsOnly();
        return;
      }
      const numBtn = ev.target.closest('[data-numq-number]');
      if (numBtn) {
        numqSelectedNumberId = numBtn.getAttribute('data-numq-number') || '';
        renderNumqResultsOnly();
        return;
      }
      if (ev.target.closest('#vs-num-close-detail')) {
        numqSelectedNumberId = '__none__';
        renderNumqResultsOnly();
        return;
      }
      const qCatBtn = ev.target.closest('[data-q-cat]');
      if (qCatBtn) {
        const c = qCatBtn.getAttribute('data-q-cat') || 'all';
        numqActiveQCat = numqActiveQCat === c ? 'all' : c;
        renderNumqResultsOnly();
        return;
      }
      const jumpBtn = ev.target.closest('[data-numq-jump]');
      if (jumpBtn) {
        const [book, chapter, verse] = (jumpBtn.getAttribute('data-numq-jump') || '').split(':').map(Number);
        navigateFromPlugin({ book, chapter, verse });
      }
    };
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
          bible,
          scope,
          includeOrdinals: numqIncludeOrdinals,
          includeFractions: numqIncludeFractions,
          signal: numqAbortController.signal,
          onProgress: (p) => { if (!destroyed && seq === numqRunSeq) { numqProgress = p; renderNumqResultsOnly(); } }
        });
        if (destroyed || seq !== numqRunSeq) return;
        numqRunning = false; numqAbortController = null; currentNumbersData = data;
        if (!numqSelectedNumberId || numqSelectedNumberId === '__none__') numqSelectedNumberId = data.topNumberId || '';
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

  function renderBody() {
    if (!bodyEl || destroyed) return;
    runPluginCleanup();
    syncHeaderSubtitle();
    try {
      renderBodyInner();
    } catch (err) {
      // Erro ao montar a aba nunca deixa a tela anterior sob o título novo
      // (defeito Medidas, 18/12/2026): aviso em pt-BR na própria tela.
      console.error('[Estúdio Visual] erro ao montar aba', activeHubTab, err);
      activePluginCleanup = null;
      bodyEl.innerHTML = `
        <section class="vs-card">
          <div class="vs-card-head"><span class="vs-card-title">Não foi possível abrir esta aplicação</span></div>
          <p style="color:var(--text-muted);margin:0;">Algo falhou ao montar a tela. Toque em Tentar de novo; se continuar, feche e abra o aplicativo e confira a Verificação de abertura.</p>
          <div><button type="button" class="vs-chip-btn" id="vs-render-retry">Tentar de novo</button></div>
        </section>`;
      bodyEl.querySelector('#vs-render-retry')?.addEventListener('click', () => renderBody());
    }
  }

  function renderBodyInner() {
    // Despacho por tabela (lote A24a): uma entrada por aba do
    // registro único; corpos idênticos aos ifs anteriores.
    const mountFundacao = () => {
      const renderFundacao = {
        grafo: renderGrafoTab,
        'concordancia-biblioteca': renderConcordanciaBibliotecaTab,
        'sentido-citacao': renderSentidoCitacaoTab
      }[activeHubTab];
      activePluginCleanup = renderFundacao(bodyEl, {
        initialBook, initialChapter, initialVerse, initialMode: fundacaoMode,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge(activeHubTab)
      }) || null;
      applyPendingScrollIfAny();
      return;
        };
    const TAB_MOUNTS = {
      'semantic': () => {
      // Livro/capítulo vêm da memória do Estúdio Visual; o versículo só
      // pode vir do leitor se for do mesmo livro/capítulo — misturar as
      // fontes criava referência inexistente (Malaquias 1:18, 18/12/2026).
      const naveVerse = (selectedBook === Number(curState.book)
        && selectedChapter === Number(curState.chapter))
        ? (Number(curState.verse) || 1) : 1;
      activePluginCleanup = renderSemanticExplorer(bodyEl, {
        book: selectedBook,
        chapter: selectedChapter,
        verse: naveVerse,
        ...createPluginTopControlsBridge('semantic')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'macula': () => {
      activePluginCleanup = renderMaculaTab(bodyEl, {
        initialBook: selectedBook,
        onNavigateVerse: navigateFromPlugin,
        onLookupDictionary: lookupFromPlugin,
        ...createPluginTopControlsBridge('macula')
      });
      applyPendingScrollIfAny();
      return;
          },
      'arcs': () => {
      activePluginCleanup = renderArcsTab(bodyEl, {
        initialBook: arcsFocusBook,
        initialChapter: arcsFocusChapter,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('arcs')
      });
      applyPendingScrollIfAny();
      return;
          },
      'translations': () => {
      activePluginCleanup = renderTranslationsTab(bodyEl, {
        selectedBiblePath,
        initialBook: selectedBook,
        initialChapter: selectedChapter,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('translations')
      });
      applyPendingScrollIfAny();
      return;
          },
      'atlas': () => {
      activePluginCleanup = renderAtlasTab(bodyEl, {
        selectedBiblePath,
        initialBook: selectedBook,
        initialChapter: selectedChapter,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('atlas')
      });
      applyPendingScrollIfAny();
      return;
          },
      'prophecies': () => {
      activePluginCleanup = renderPropheciesTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('prophecies')
      });
      applyPendingScrollIfAny();
      return;
          },
      'feasts': () => {
      activePluginCleanup = renderFeastsTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('feasts')
      });
      applyPendingScrollIfAny();
      return;
          },
      'converter': () => {
      activePluginCleanup = renderConverterTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('converter')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'harmony': () => {
      activePluginCleanup = renderHarmonyTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('harmony')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'parables': () => {
      activePluginCleanup = renderParablesTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('parables')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'miracles': () => {
      activePluginCleanup = renderMiraclesTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('miracles')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'sacrifices': () => {
      const initialSection = pendingSacrificesSection;
      pendingSacrificesSection = '';
      activePluginCleanup = renderSacrificesTab(bodyEl, {
        book: sacrificesBook,
        chapter: sacrificesChapter,
        verse: sacrificesVerse,
        initialSection,
        restoreMemory: true,
        onNavigateVerse: navigateFromPlugin,
        onLookupDictionary: lookupFromPlugin,
        onAskAiWithGrounding,
        onOpenDownloadInbox,
        onPassageChange: ({ book, chapter, verse }) => {
          sacrificesBook = book;
          sacrificesChapter = chapter;
          sacrificesVerse = verse;
        },
        ...createPluginTopControlsBridge('sacrifices')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'mandamentos': () => {
      activePluginCleanup = renderMandamentosTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('mandamentos')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'marmorto': () => {
      activePluginCleanup = renderMarMortoTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('marmorto')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'consulta': () => {
      activePluginCleanup = renderConsultaTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        ...createPluginTopControlsBridge('consulta')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'sankey': () => {
      activePluginCleanup = renderSankeyTab(bodyEl, {
        initialBook,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('sankey')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'epigrafia': () => {
      activePluginCleanup = renderEpigrafiaTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('epigrafia')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'moedas-fotos': () => {
      activePluginCleanup = renderMoedasFotosTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('moedas-fotos')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'estradas': () => {
      activePluginCleanup = renderEstradasTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('estradas')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'christian-pure': () => {
      activePluginCleanup = renderChristianPureTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('christian-pure')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'lexicos-ubs': () => {
      activePluginCleanup = renderLexicosUbsTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('lexicos-ubs')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'grafo': mountFundacao,
      'concordancia-biblioteca': mountFundacao,
      'sentido-citacao': mountFundacao,
      'estrutura-retorica': () => {
      activePluginCleanup = renderRhetoricTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('estrutura-retorica')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'mapa-argumento': () => {
      activePluginCleanup = renderArgumentMapTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('mapa-argumento')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'rede-catena': () => {
      activePluginCleanup = renderCatenaNetworkTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('rede-catena')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'rede-pessoas': () => {
      activePluginCleanup = renderPeopleNetworkTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('rede-pessoas')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'genealogia-comentarios': () => {
      activePluginCleanup = renderCommentaryGenealogyTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('genealogia-comentarios')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'agricultura-calendario': () => {
      activePluginCleanup = renderAgricultureTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('agricultura-calendario')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'demografia-estimada': () => {
      activePluginCleanup = renderDemographyTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('demografia-estimada')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'dinheiro-poder-compra': () => {
      activePluginCleanup = renderMoneyTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('dinheiro-poder-compra')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'casa-cotidiano': () => {
      activePluginCleanup = renderHouseTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('casa-cotidiano')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'templo-camadas': () => {
      activePluginCleanup = renderTempleTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('templo-camadas')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'hapax-exclusivos': () => {
      activePluginCleanup = renderHapaxTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('hapax-exclusivos')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'ecos-lexicais': () => {
      activePluginCleanup = renderEchoesTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('ecos-lexicais')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'radar-divergencia': () => {
      activePluginCleanup = renderDivergenceTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('radar-divergencia')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'comentarios-paralelos': () => {
      activePluginCleanup = renderCommentaryCompareTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('comentarios-paralelos')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'todos-dicionarios': () => {
      activePluginCleanup = renderDictionaryHubTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('todos-dicionarios')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'mapa-estudos': () => {
      activePluginCleanup = renderStudyHeatmapTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('mapa-estudos')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'planos-leitura': () => {
      activePluginCleanup = renderReadingPlansTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('planos-leitura')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'pessoas-lugares': () => {
      const pp = (initialPeoplePlaces && typeof initialPeoplePlaces === 'object')
        ? initialPeoplePlaces : {};
      activePluginCleanup = renderPeoplePlacesTab(bodyEl, {
        initialMode: pp.mode === 'lugar' ? 'lugar' : 'pessoa',
        initialPersonId: Number(pp.personId) || 0,
        initialPlaceName: typeof pp.placeName === 'string' ? pp.placeName : '',
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('pessoas-lugares')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'cronologia-paralela': () => {
      activePluginCleanup = renderParallelChronologyTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('cronologia-paralela')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'busca-construcao': () => {
      activePluginCleanup = renderSyntaxSearchTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('busca-construcao')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'realia-capitulo': () => {
      activePluginCleanup = renderRealiaTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('realia-capitulo')
      }) || null;
      applyPendingScrollIfAny();
      return;
          },
      'compare': () => compareTab.mount(),
      'xray': () => xrayTab.mount(),
      'cooc': () => {
      bodyEl.innerHTML = `${docked ? '' : buildCoocControlsHtml()}<div id="vs-cooc-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildCoocResultsHtml()}</div>`;
      if (!docked) bindCoocControlsEvents(bodyEl);
      bindCoocResultsEvents(bodyEl.querySelector('#vs-cooc-results-slot'));
      return;
          },
      'numq': () => {
      bodyEl.innerHTML = `${docked ? '' : buildNumqControlsHtml()}<div id="vs-numq-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildNumqResultsHtml()}</div>`;
      if (!docked) bindNumqControlsEvents(bodyEl);
      bindNumqResultsEvents(bodyEl.querySelector('#vs-numq-results-slot'));
      return;
          },
      'words': () => wordsTab.mount(),    };
    (TAB_MOUNTS[activeHubTab] || TAB_MOUNTS.words)();
  }

  // Inicialização
  persistStudioState();
  syncHubTabs();
  renderBody();

  if (activeHubTab === 'xray') runXrayAnalysis();

  ensureBookAndChapterOptions().then(() => {
    if (destroyed) return;
    if (!PLUGIN_TABS.has(activeHubTab)) {
      if (docked) refreshActiveControlsUi();
      else renderBody();
    } else if (docked && activeTopMenu === 'controls') {
      refreshActiveControlsUi();
    }
    if (activeHubTab === 'words' && getSelectedBible()) runAnalysis();
    else if (activeHubTab === 'compare' && getSelectedBible()) runCompareAnalysis();
    else if (activeHubTab === 'cooc' && getSelectedBible()) runCoocOrStrongAnalysis();
    else if (activeHubTab === 'numq' && getSelectedBible()) runNumqAnalysis();
  }).catch(() => {});
}

// FIM visual-studio-modal.js

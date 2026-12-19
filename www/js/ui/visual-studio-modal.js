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
import {
  registerOverflowAreaProvider,
  unregisterOverflowAreaProvider
} from './shell-menus.js';

let activeModalClose = null;

// 'sacrifices' entra aqui só para esconder o Atualizar do cabeçalho não
// acoplado (remontaria a aba e perderia os filtros); acoplado, o Atualizar
// da 2ª caixa continua aparecendo pelo onRefresh do plugin (recarrega a base).
const STATIC_CURATED_TABS = new Set([
  'feasts', 'converter', 'harmony', 'parables', 'miracles', 'prophecies', 'semantic',
  'sacrifices', 'mandamentos', 'marmorto', 'consulta', 'sankey',
  'epigrafia', 'moedas-fotos', 'estradas', 'christian-pure', 'lexicos-ubs',
  'grafo', 'concordancia-biblioteca', 'sentido-citacao', 'busca-construcao', 'estrutura-retorica', 'mapa-argumento', 'rede-catena', 'rede-pessoas', 'genealogia-comentarios', 'agricultura-calendario', 'demografia-estimada', 'dinheiro-poder-compra', 'casa-cotidiano', 'templo-camadas', 'hapax-exclusivos', 'ecos-lexicais', 'radar-divergencia', 'comentarios-paralelos', 'todos-dicionarios', 'mapa-estudos', 'planos-leitura', 'pessoas-lugares', 'cronologia-paralela', 'realia-capitulo'
]);

const PLUGIN_TABS = new Set([
  'macula', 'arcs', 'translations', 'atlas', 'feasts', 'converter', 'semantic',
  'harmony', 'parables', 'miracles', 'prophecies', 'sacrifices',
  'mandamentos', 'marmorto', 'consulta', 'sankey',
  'epigrafia', 'moedas-fotos', 'estradas', 'christian-pure', 'lexicos-ubs',
  'grafo', 'concordancia-biblioteca', 'sentido-citacao', 'busca-construcao', 'estrutura-retorica', 'mapa-argumento', 'rede-catena', 'rede-pessoas', 'genealogia-comentarios', 'agricultura-calendario', 'demografia-estimada', 'dinheiro-poder-compra', 'casa-cotidiano', 'templo-camadas', 'hapax-exclusivos', 'ecos-lexicais', 'radar-divergencia', 'comentarios-paralelos', 'todos-dicionarios', 'mapa-estudos', 'planos-leitura', 'pessoas-lugares', 'cronologia-paralela', 'realia-capitulo'
]);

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

  const VALID_TABS = [
    'words', 'macula', 'translations', 'atlas', 'arcs', 'compare', 'xray', 'cooc', 'numq',
    'harmony', 'parables', 'miracles', 'prophecies', 'feasts', 'converter', 'semantic',
    'sacrifices', 'mandamentos', 'marmorto', 'consulta', 'sankey',
    'epigrafia', 'moedas-fotos', 'estradas', 'christian-pure', 'lexicos-ubs',
    'grafo', 'concordancia-biblioteca', 'sentido-citacao', 'busca-construcao', 'estrutura-retorica', 'mapa-argumento', 'rede-catena', 'rede-pessoas', 'genealogia-comentarios', 'agricultura-calendario', 'demografia-estimada', 'dinheiro-poder-compra', 'casa-cotidiano', 'templo-camadas', 'hapax-exclusivos', 'ecos-lexicais', 'radar-divergencia', 'comentarios-paralelos', 'todos-dicionarios', 'mapa-estudos', 'planos-leitura', 'pessoas-lugares', 'cronologia-paralela', 'realia-capitulo'
  ];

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
      <button type="button" class="vs-hub-tab is-active" data-vs-tab="words" title="${tabHint}">Palavras &amp; Nuvem</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="macula" title="${tabHint}">Texto Original (AT/NT)</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="translations" title="${tabHint}">Traduções</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="atlas" title="${tabHint}">Atlas</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="arcs" title="${tabHint}">Referências</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="compare" title="${tabHint}">Comparar</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="xray" title="${tabHint}">Literário</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="cooc" title="${tabHint}">Conexões</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="numq" title="${tabHint}">Números &amp; Perguntas</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="harmony" title="${tabHint}">Harmonia</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="parables" title="${tabHint}">Parábolas</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="miracles" title="${tabHint}">Milagres</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="prophecies" title="${tabHint}">Profecias</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="feasts" title="${tabHint}">Festas</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="converter" title="${tabHint}">Medidas</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="semantic" title="${tabHint}">Tópicos de Nave</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="sacrifices" title="${tabHint}">Sacrifícios</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="mandamentos" title="${tabHint}">613 Mandamentos</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="marmorto" title="${tabHint}">Mar Morto</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="consulta" title="${tabHint}">Consulta e Alinhamentos</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="sankey" title="${tabHint}">Sankey de Seções</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="epigrafia" title="${tabHint}">Epigrafia Antiga</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="moedas-fotos" title="${tabHint}">Moedas e Museus</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="estradas" title="${tabHint}">Estradas e Lugares Antigos</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="christian-pure" title="${tabHint}">Christian Pure</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="lexicos-ubs" title="${tabHint}">Léxicos da Natureza (UBS)</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="grafo" title="${tabHint}">Grafo de Conhecimento</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="concordancia-biblioteca" title="${tabHint}">Concordância da Biblioteca</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="sentido-citacao" title="${tabHint}">Sentido e Citação</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="busca-construcao" title="${tabHint}">Busca por Construção</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="estrutura-retorica" title="${tabHint}">Estrutura Retórica</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="mapa-argumento" title="${tabHint}">Mapa de Argumento</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="rede-catena" title="${tabHint}">Rede da Catena</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="rede-pessoas" title="${tabHint}">Rede de Pessoas</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="genealogia-comentarios" title="${tabHint}">Genealogia dos Comentários</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="agricultura-calendario" title="${tabHint}">Agricultura e Calendário</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="demografia-estimada" title="${tabHint}">Demografia Estimada</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="dinheiro-poder-compra" title="${tabHint}">Dinheiro e Poder de Compra</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="casa-cotidiano" title="${tabHint}">Casa e Cotidiano</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="templo-camadas" title="${tabHint}">Templo em Camadas</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="hapax-exclusivos" title="${tabHint}">Hapax e Exclusivos</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="ecos-lexicais" title="${tabHint}">Ecos Lexicais</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="radar-divergencia" title="${tabHint}">Radar de Divergência</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="comentarios-paralelos" title="${tabHint}">Comentários Paralelos</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="todos-dicionarios" title="${tabHint}">Todos os Dicionários</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="mapa-estudos" title="${tabHint}">Mapa dos Meus Estudos</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="planos-leitura" title="${tabHint}">Planos de Leitura</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="pessoas-lugares" title="${tabHint}">Pessoas e Lugares</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="cronologia-paralela" title="${tabHint}">Cronologia Paralela</button>
      <button type="button" class="vs-hub-tab" data-vs-tab="realia-capitulo" title="${tabHint}">Realia do Capítulo</button>
    </nav>

    <main class="vs-body" id="vs-body"></main>
    <div id="vs-menu-host" data-bref-skip="1" data-ai-no-translate="1"></div>
  `;

  document.body.appendChild(overlay);
  const subtitleEl = overlay.querySelector('#vs-header-subtitle');
  const bodyEl = overlay.querySelector('#vs-body');
  const reanalyzeBtn = overlay.querySelector('#vs-btn-reanalyze');
  const menuHostEl = overlay.querySelector('#vs-menu-host');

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
            <span style="font-size:13px;font-weight:700;">Livros selecionados: ${customBooks.size}</span>
            <div class="vs-seg-row">
              <button type="button" class="vs-chip-btn" data-vs-preset="gospels">Evangelhos</button>
              <button type="button" class="vs-chip-btn" data-vs-preset="pauline">Paulinas</button>
              <button type="button" class="vs-chip-btn" data-vs-preset="clear">Limpar</button>
              <button type="button" class="vs-chip-btn is-active" id="vs-btn-run-custom" ${customBooks.size ? '' : 'disabled'}>Analisar (${customBooks.size})</button>
            </div>
          </div>
          ${otBooks.length ? `<div class="vs-custom-group-title">Antigo Testamento</div><div class="vs-book-pills-grid">${otBooks.map((b) => `<button type="button" class="vs-book-pill${customBooks.has(b) ? ' is-picked' : ''}" data-vs-pick-book="${b}">${escapeHtml(getBookShortAbbr(b))}</button>`).join('')}</div>` : ''}
          ${ntBooks.length ? `<div class="vs-custom-group-title">Novo Testamento</div><div class="vs-book-pills-grid">${ntBooks.map((b) => `<button type="button" class="vs-book-pill${customBooks.has(b) ? ' is-picked' : ''}" data-vs-pick-book="${b}">${escapeHtml(getBookShortAbbr(b))}</button>`).join('')}</div>` : ''}
        </div>`;
    }

    const bibleSelectHtml = bibles.length > 1
      ? `<select class="vs-select vs-select--compact" id="vs-sel-bible" style="max-width:240px;">${bibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === bible.path ? 'selected' : ''}>${escapeHtml(getPreferredBibleLabel(b))}${b.hasStrongs ? ' (Strong)' : ''}</option>`).join('')}</select>`
      : '';

    const excludedHtml = customExcluded.length
      ? `<div class="vs-excluded-bar"><span>Ocultadas:</span>${customExcluded.map((k) => `<button type="button" class="vs-excluded-pill" data-vs-restore-word="${escapeHtml(k)}">&times; ${escapeHtml(k)}</button>`).join('')}<button type="button" class="vs-chip-btn" id="vs-btn-restore-all">Restaurar todas</button></div>`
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
        <div class="vs-seg-row" style="gap:10px;align-items:center;">
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.2px;font-weight:600;cursor:pointer;">
            <input type="checkbox" class="cfg-switch" id="vs-chk-stopwords" ${filterStopwords ? 'checked' : ''} ${analysisMode === 'strong' ? 'disabled' : ''} />
            <span>Filtrar palavras vazias</span>
          </label>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.2px;font-weight:600;cursor:pointer;${!filterStopwords || analysisMode === 'strong' ? 'opacity:0.55;' : ''}">
            <input type="checkbox" class="cfg-switch" id="vs-chk-thematic" ${thematicFocus ? 'checked' : ''} ${!filterStopwords || analysisMode === 'strong' ? 'disabled' : ''} />
            <span>Foco temático</span>
          </label>
          <button type="button" class="vs-chip-btn${analysisMode === 'strong' ? ' is-active' : ''}" id="vs-btn-toggle-strong">${analysisMode === 'strong' ? 'Modo Strong (ativo)' : 'Modo Strong'}</button>
          <select class="vs-select vs-select--compact" id="vs-sel-limit"><option value="40" ${maxWords === 40 ? 'selected' : ''}>Top 40</option><option value="75" ${maxWords === 75 ? 'selected' : ''}>Top 75</option><option value="120" ${maxWords === 120 ? 'selected' : ''}>Top 120</option></select>
        </div>
        ${excludedHtml}
      </section>`;
  }

  function buildResultsSectionHtml() {
    if (!getSelectedBible()) {
      return '<section class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div><p style="margin:0;color:var(--text-muted);">Adicione uma Bíblia em Configurações → Fontes para analisar o texto.</p></section>';
    }
    if (isRunning) {
      const pct = Math.max(2, Math.min(100, Number(progressInfo.percent) || 0));
      return `<section class="vs-progress-box"><div style="font-size:14.5px;font-weight:700;">Analisando ${escapeHtml(progressInfo.scopeLabel || 'passagem')}...</div><div style="font-size:13px;color:var(--text-muted);">${progressInfo.done} de ${progressInfo.total} capítulo(s) (${pct}%)</div><div class="vs-progress-track"><div class="vs-progress-fill" style="width:${pct}%;"></div></div><button type="button" class="vs-chip-btn" id="vs-btn-cancel-run">Cancelar</button></section>`;
    }
    if (lastError) return `<section class="vs-card"><div style="font-size:14px;font-weight:700;color:#c62828;">${escapeHtml(lastError)}</div></section>`;
    if (!currentAnalysis) return '';

    if (!currentAnalysis.words.length && currentAnalysis.mode === 'strong') {
      return `${buildKpiSummaryHtml(currentAnalysis)}<section class="vs-card"><div class="vs-card-title">Sem códigos Strong nesta tradução</div><p style="margin:0;color:var(--text-muted);">Escolha uma tradução com Strong nos controles acima ou desative o Modo Strong.</p></section>`;
    }

    const selectedWordObj = selectedWordKey ? currentAnalysis.words.find((w) => w.key === selectedWordKey) || null : null;
    const vizHtml = viewMode === 'bars'
      ? buildBarChartHtml(currentAnalysis, { selectedKey: selectedWordKey, visibleLimit: Math.min(maxWords, 60) })
      : (viewMode === 'table'
          ? buildWordsTableHtml(currentAnalysis, { selectedKey: selectedWordKey, visibleLimit: maxWords })
          : buildWordCloudHtml(currentAnalysis, {
              selectedKey: selectedWordKey,
              layoutMode: cloudLayout,
              showCounts: showCloudCounts,
              visibleLimit: maxWords,
              colorPalette: cloudPalette,
              sizeScale: cloudScale
            }));

    const cloudExtraHtml = viewMode === 'cloud'
      ? `
        <div class="vs-seg-row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div style="display:inline-flex;align-items:center;gap:7px;flex-wrap:wrap;">
            <span style="font-size:12px;color:var(--text-muted);font-weight:700;">Ordem:</span>
            <div class="cfg-segmented">
              <button type="button" class="cfg-seg-btn${cloudLayout === 'center' ? ' is-active' : ''}" data-vs-layout="center">Centro</button>
              <button type="button" class="cfg-seg-btn${cloudLayout === 'rank' ? ' is-active' : ''}" data-vs-layout="rank">Frequência</button>
              <button type="button" class="cfg-seg-btn${cloudLayout === 'alpha' ? ' is-active' : ''}" data-vs-layout="alpha">A–Z</button>
            </div>
          </div>
          <div style="display:inline-flex;align-items:center;gap:10px;">
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;cursor:pointer;">
              <span>Números</span>
              <input type="checkbox" class="cfg-switch" id="vs-chk-counts" ${showCloudCounts ? 'checked' : ''} />
            </label>
            <button type="button" class="vs-chip-btn" id="vs-btn-copy-top20" style="padding:4px 9px;font-size:11.6px;" title="Copiar as 20 palavras mais frequentes">Copiar Top 20</button>
          </div>
        </div>
      `
      : `
        <div class="vs-seg-row" style="justify-content:flex-end;">
          <button type="button" class="vs-chip-btn" id="vs-btn-copy-top20" style="padding:4px 9px;font-size:11.6px;" title="Copiar as 20 palavras mais frequentes">Copiar Top 20</button>
        </div>
      `;

    return `
      ${buildKpiSummaryHtml(currentAnalysis)}
      <section class="vs-card" id="vs-viz-card">
        <div class="vs-card-head">
          <span class="vs-card-title">${viewMode === 'cloud' ? 'Nuvem de Palavras' : (viewMode === 'bars' ? 'Gráfico de Frequência' : 'Tabela Completa')}</span>
          <div class="cfg-segmented">
            <button type="button" class="cfg-seg-btn${viewMode === 'cloud' ? ' is-active' : ''}" data-vs-view="cloud">Nuvem</button>
            <button type="button" class="cfg-seg-btn${viewMode === 'bars' ? ' is-active' : ''}" data-vs-view="bars">Barras</button>
            <button type="button" class="cfg-seg-btn${viewMode === 'table' ? ' is-active' : ''}" data-vs-view="table">Tabela</button>
          </div>
        </div>
        ${cloudExtraHtml}
        <div id="vs-viz-stage">${vizHtml}</div>
      </section>
      <div id="vs-detail-slot">${selectedWordObj ? buildWordDetailPanelHtml(selectedWordObj, currentAnalysis) : ''}</div>`;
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
            <button type="button" class="vs-chip-btn${curType === 'book' ? ' is-active' : ''}" data-cmp-side-type="${side}:book">Livro</button>
            <button type="button" class="vs-chip-btn${curType === 'group' ? ' is-active' : ''}" data-cmp-side-type="${side}:group">Conjunto</button>
          </div>
        </div>
        ${selHtml}
      </div>`;
  }

  function buildCompareControlsHtml() {
    const bible = getSelectedBible();
    if (!bible) return '<div class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div></div>';
    const bibleSel = bibles.length > 1
      ? `<select class="vs-select vs-select--compact" id="vs-cmp-sel-bible" style="max-width:240px;">${bibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === bible.path ? 'selected' : ''}>${escapeHtml(getPreferredBibleLabel(b))}${b.hasStrongs ? ' (Strong)' : ''}</option>`).join('')}</select>`
      : '';
    return `
      <section class="vs-card">
        <div class="vs-card-head"><span class="vs-card-title">Comparador Lexical (Assinatura TF-IDF)</span>${bibleSel}</div>
        <div class="vs-seg-row">${COMPARE_PRESETS.map((p) => `<button type="button" class="vs-chip-btn${cmpActivePresetId === p.id ? ' is-active' : ''}" data-cmp-preset="${escapeHtml(p.id)}">${escapeHtml(p.label)}</button>`).join('')}</div>
        <div class="vs-cmp-sides-grid">${buildCompareSideSelectorHtml('A')}${buildCompareSideSelectorHtml('B')}</div>
        <div class="vs-seg-row" style="justify-content:space-between;">
          <div class="vs-seg-row">
            <label class="vs-toggle-label"><input type="checkbox" id="vs-cmp-chk-stopwords" ${filterStopwords ? 'checked' : ''} ${analysisMode === 'strong' ? 'disabled' : ''} /><span>Filtrar vazias</span></label>
            <label class="vs-toggle-label"><input type="checkbox" id="vs-cmp-chk-thematic" ${thematicFocus ? 'checked' : ''} ${!filterStopwords || analysisMode === 'strong' ? 'disabled' : ''} /><span>Foco temático</span></label>
            <button type="button" class="vs-chip-btn${analysisMode === 'strong' ? ' is-active' : ''}" id="vs-cmp-btn-strong">${analysisMode === 'strong' ? '&#10003; Strong' : 'Strong'}</button>
          </div>
          <button type="button" class="vs-chip-btn is-active" id="vs-cmp-btn-run">Comparar</button>
        </div>
      </section>`;
  }

  function buildCompareResultsHtml() {
    if (!getSelectedBible()) {
      return '<section class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div></section>';
    }
    if (cmpRunning) {
      const pct = Math.max(2, Math.min(100, Number(cmpProgress.percent) || 0));
      return `<section class="vs-progress-box"><div style="font-size:14.5px;font-weight:700;">Comparando Lado ${escapeHtml(cmpProgress.phase || 'A')}...</div><div style="font-size:13px;color:var(--text-muted);">${pct}%</div><div class="vs-progress-track"><div class="vs-progress-fill" style="width:${pct}%;"></div></div><button type="button" class="vs-chip-btn" id="vs-cmp-btn-cancel">Cancelar</button></section>`;
    }
    if (cmpError) return `<section class="vs-card"><div style="color:#c62828;font-weight:700;">${escapeHtml(cmpError)}</div></section>`;
    if (!currentCompareData) return '';
    return `
      ${buildCompareSummaryCardsHtml(currentCompareData)}
      ${buildCompareDistinctiveHtml(currentCompareData)}
      <section class="vs-card"><div class="vs-card-head"><span class="vs-card-title">Vocabulário Compartilhado (Ponte)</span></div>${buildCompareSharedHtml(currentCompareData)}</section>`;
  }

  function renderCompareResultsOnly() {
    if (destroyed || activeHubTab !== 'compare') return;
    const slot = bodyEl && bodyEl.querySelector('#vs-cmp-results-slot');
    if (!slot) { renderBody(); return; }
    slot.innerHTML = buildCompareResultsHtml();
    bindCompareResultsEvents(slot);
    syncHeaderSubtitle();
    applyPendingScrollIfAny();
  }

  function bindCompareControlsEvents(scopeRoot = bodyEl) {
    if (!scopeRoot) return;
    scopeRoot.querySelector('#vs-cmp-sel-bible')?.addEventListener('change', async (ev) => {
      selectedBiblePath = ev.target.value || '';
      persistStudioState();
      await ensureBookAndChapterOptions();
      if (!destroyed) { refreshActiveControlsUi(); runCompareAnalysis(); }
    });
    scopeRoot.querySelectorAll('[data-cmp-preset]').forEach((btn) => btn.addEventListener('click', () => {
      const p = COMPARE_PRESETS.find((x) => x.id === btn.getAttribute('data-cmp-preset'));
      if (!p) return;
      cmpActivePresetId = p.id;
      cmpScopeAType = p.scopeA.type === 'group' ? 'group' : 'book';
      if (p.scopeA.book) cmpBookA = p.scopeA.book;
      if (p.scopeA.groupId) cmpGroupA = p.scopeA.groupId;
      cmpScopeBType = p.scopeB.type === 'group' ? 'group' : 'book';
      if (p.scopeB.book) cmpBookB = p.scopeB.book;
      if (p.scopeB.groupId) cmpGroupB = p.scopeB.groupId;
      persistStudioState();
      if (docked) closeTopMenus();
      else renderBody();
      runCompareAnalysis();
    }));
    scopeRoot.querySelectorAll('[data-cmp-side-type]').forEach((btn) => btn.addEventListener('click', () => {
      const [side, nextType] = (btn.getAttribute('data-cmp-side-type') || '').split(':');
      if (side === 'A') cmpScopeAType = nextType; else cmpScopeBType = nextType;
      cmpActivePresetId = '';
      persistStudioState();
      refreshActiveControlsUi();
    }));
    scopeRoot.querySelector('#vs-cmp-sel-A-book')?.addEventListener('change', (ev) => { cmpBookA = Number(ev.target.value) || 1; cmpActivePresetId = ''; persistStudioState(); syncUnifiedTopbar(); });
    scopeRoot.querySelector('#vs-cmp-sel-A-group')?.addEventListener('change', (ev) => { cmpGroupA = ev.target.value || 'gospels'; cmpActivePresetId = ''; persistStudioState(); syncUnifiedTopbar(); });
    scopeRoot.querySelector('#vs-cmp-sel-B-book')?.addEventListener('change', (ev) => { cmpBookB = Number(ev.target.value) || 1; cmpActivePresetId = ''; persistStudioState(); syncUnifiedTopbar(); });
    scopeRoot.querySelector('#vs-cmp-sel-B-group')?.addEventListener('change', (ev) => { cmpGroupB = ev.target.value || 'synoptics'; cmpActivePresetId = ''; persistStudioState(); syncUnifiedTopbar(); });
    scopeRoot.querySelector('#vs-cmp-chk-stopwords')?.addEventListener('change', (ev) => { filterStopwords = Boolean(ev.target.checked); persistStudioState(); refreshActiveControlsUi(); runCompareAnalysis(); });
    scopeRoot.querySelector('#vs-cmp-chk-thematic')?.addEventListener('change', (ev) => { thematicFocus = Boolean(ev.target.checked); persistStudioState(); refreshActiveControlsUi(); runCompareAnalysis(); });
    scopeRoot.querySelector('#vs-cmp-btn-strong')?.addEventListener('click', () => { analysisMode = analysisMode === 'strong' ? 'words' : 'strong'; persistStudioState(); refreshActiveControlsUi(); runCompareAnalysis(); });
    scopeRoot.querySelector('#vs-cmp-btn-run')?.addEventListener('click', () => {
      if (docked) closeTopMenus();
      runCompareAnalysis();
    });
  }

  function bindCompareResultsEvents(container) {
    if (!container) return;
    container.onclick = (ev) => {
      if (ev.target.closest('#vs-cmp-btn-cancel')) {
        cancelActiveCompareRun();
        cmpError = 'Comparação interrompida.';
        renderCompareResultsOnly();
        return;
      }
      const jumpBtn = ev.target.closest('[data-cmp-jump]');
      if (jumpBtn) {
        const [book, chapter, verse] = (jumpBtn.getAttribute('data-cmp-jump') || '').split(':').map(Number);
        navigateFromPlugin({ book, chapter, verse });
        return;
      }
      const dictBtn = ev.target.closest('[data-cmp-dict]');
      if (dictBtn) {
        const term = dictBtn.getAttribute('data-cmp-dict') || '';
        const isStrong = Boolean(currentCompareData && currentCompareData.mode === 'strong');
        lookupFromPlugin(term, { moduleHint: isStrong ? 'strong' : '' });
      }
    };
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
// ==================== LITERÁRIO (RAIO-X CANÔNICO) ====================

  function buildXrayControlsHtml() {
    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Literário &amp; Divisões dos Livros (66 Livros)</span>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${xraySizeMetric === 'chars' ? ' is-active' : ''}" data-xray-metric="chars">Caracteres</button>
            <button type="button" class="vs-chip-btn${xraySizeMetric === 'verses' ? ' is-active' : ''}" data-xray-metric="verses">Versículos</button>
            <button type="button" class="vs-chip-btn${xraySizeMetric === 'places' ? ' is-active' : ''}" data-xray-metric="places">Locais</button>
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
            <option value="chars" ${xraySortBy === 'chars' ? 'selected' : ''}>Mais Caracteres</option>
            <option value="verses" ${xraySortBy === 'verses' ? 'selected' : ''}>Mais Versículos</option>
            <option value="chapters" ${xraySortBy === 'chapters' ? 'selected' : ''}>Mais Capítulos</option>
            <option value="places" ${xraySortBy === 'places' ? 'selected' : ''}>Mais Locais</option>
            <option value="genre" ${xraySortBy === 'genre' ? 'selected' : ''}>Por Gênero</option>
          </select>
        </div>
      </section>`;
  }

  function buildXrayResultsHtml() {
    if (xrayLoading) return '<section class="vs-progress-box"><div style="font-weight:700;">Montando estante literária...</div></section>';
    if (xrayError) return `<section class="vs-card"><div style="color:#c62828;font-weight:700;">${escapeHtml(xrayError)}</div></section>`;
    if (!currentXrayData) return '';
    const selObj = xraySelectedBook ? (currentXrayData.allBooks || []).find((b) => b.book === xraySelectedBook) || null : null;
    const metricHint = xraySizeMetric === 'chars' ? 'por caracteres' : (xraySizeMetric === 'places' ? 'por locais' : 'por versículos');
    return `
      ${buildXraySummaryCardsHtml(currentXrayData)}
      <section class="vs-card"><div class="vs-card-title">Distribuição por Gênero Literário</div>${buildXrayGenreBarHtml(currentXrayData, { activeGenre: xrayGenre, sizeMetric: xraySizeMetric })}</section>
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Estante Proporcional (${currentXrayData.books.length})</span>
          <span style="font-size:12.5px;color:var(--text-muted);">${metricHint}</span>
        </div>
        ${buildXrayShelfHtml(currentXrayData, { selectedBook: xraySelectedBook, sizeMetric: xraySizeMetric })}
      </section>
      <div id="vs-xray-detail-slot">${selObj ? buildXrayBookDetailHtml(selObj) : ''}</div>`;
  }

  function renderXrayResultsOnly() {
    if (destroyed || activeHubTab !== 'xray') return;
    const slot = bodyEl && bodyEl.querySelector('#vs-xray-results-slot');
    if (!slot) { renderBody(); return; }
    slot.innerHTML = buildXrayResultsHtml();
    bindXrayResultsEvents(slot);
    syncHeaderSubtitle();
    applyPendingScrollIfAny();
  }

  function bindXrayControlsEvents(scopeRoot = bodyEl) {
    if (!scopeRoot) return;
    scopeRoot.querySelectorAll('[data-xray-testament]').forEach((btn) => btn.addEventListener('click', () => {
      const t = btn.getAttribute('data-xray-testament') || 'all';
      if (t === xrayTestament) return;
      xrayTestament = t;
      xrayActiveSectionKey = '';
      persistStudioState();
      refreshActiveControlsUi();
      runXrayAnalysis();
    }));
    scopeRoot.querySelector('#vs-xray-sel-sort')?.addEventListener('change', (ev) => {
      xraySortBy = ev.target.value || 'canon';
      persistStudioState();
      syncUnifiedTopbar();
      runXrayAnalysis();
    });
    scopeRoot.querySelectorAll('[data-xray-metric]').forEach((btn) => btn.addEventListener('click', () => {
      const m = btn.getAttribute('data-xray-metric') || 'chars';
      if (m === xraySizeMetric) return;
      xraySizeMetric = m;
      persistStudioState();
      refreshActiveControlsUi();
      renderXrayResultsOnly();
    }));
  }

  function bindXrayResultsEvents(container) {
    if (!container) return;
    container.onclick = (ev) => {
      const genreEl = ev.target.closest('[data-xray-genre]');
      if (genreEl) {
        const g = genreEl.getAttribute('data-xray-genre') || 'all';
        xrayGenre = xrayGenre === g ? 'all' : g;
        xrayActiveSectionKey = '';
        persistStudioState();
        runXrayAnalysis();
        return;
      }
      const bookBtn = ev.target.closest('[data-xray-book]');
      if (bookBtn) {
        const b = Number(bookBtn.getAttribute('data-xray-book')) || 0;
        xraySelectedBook = xraySelectedBook === b ? 0 : b;
        xrayActiveSectionKey = '';
        persistStudioState();
        renderXrayResultsOnly();
        return;
      }
      if (ev.target.closest('#vs-xray-close-detail')) {
        xraySelectedBook = 0;
        xrayActiveSectionKey = '';
        persistStudioState();
        renderXrayResultsOnly();
        return;
      }
      const openBookBtn = ev.target.closest('[data-xray-open-book]');
      if (openBookBtn) {
        navigateFromPlugin({ book: Number(openBookBtn.getAttribute('data-xray-open-book')), chapter: 1, verse: 1 });
        return;
      }
      const jumpBtn = ev.target.closest('[data-xray-jump]');
      if (jumpBtn) {
        const host = container.querySelector('#vs-xray-inline-host');
        const key = jumpBtn.getAttribute('data-xray-key') || '';
        const refText = jumpBtn.getAttribute('data-xray-ref') || '';
        const title = jumpBtn.getAttribute('data-xray-title') || refText;
        const subtitle = jumpBtn.getAttribute('data-xray-sub') || '';
        const [book, chapter, verse] = (jumpBtn.getAttribute('data-xray-jump') || '').split(':').map(Number);

        if (!host) {
          navigateFromPlugin({ book, chapter, verse });
          return;
        }

        if (xrayActiveSectionKey && xrayActiveSectionKey === key) {
          xrayActiveSectionKey = '';
          host.innerHTML = '';
          container.querySelectorAll('[data-xray-key]').forEach((b) => b.classList.remove('is-active'));
          return;
        }

        xrayActiveSectionKey = key;
        container.querySelectorAll('[data-xray-key]').forEach((b) => {
          b.classList.toggle('is-active', b.getAttribute('data-xray-key') === xrayActiveSectionKey);
        });

        const parsed = parseInlinePassageRefs(refText);
        const refsPayload = parsed.length
          ? refText
          : (book > 0 ? [{ book, chapter: chapter || 1, verse: verse || 1, label: refText }] : []);

        renderInlinePassageBox(host, {
          title,
          subtitle,
          refs: refsPayload,
          preferredBiblePath: selectedBiblePath,
          onNavigateVerse: navigateFromPlugin,
          onClose: () => {
            xrayActiveSectionKey = '';
            container.querySelectorAll('[data-xray-key]').forEach((b) => b.classList.remove('is-active'));
          }
        });

        window.requestAnimationFrame(() => {
          host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
        return;
      }
      const openWordsBtn = ev.target.closest('[data-xray-open-words]');
      if (openWordsBtn) {
        jumpToWordsForBook(Number(openWordsBtn.getAttribute('data-xray-open-words')));
        return;
      }
      const openArcsBtn = ev.target.closest('[data-xray-open-arcs]');
      if (openArcsBtn) {
        jumpToArcsForBook(Number(openArcsBtn.getAttribute('data-xray-open-arcs')));
      }
    };
  }

  async function runXrayAnalysis() {
    if (destroyed) return;
    const seq = ++xrayRunSeq;
    xrayLoading = true; xrayError = ''; renderXrayResultsOnly();
    try {
      await ensureLiteraryDivisionsLoaded();
      const data = await buildCanonXrayData({ sortBy: xraySortBy, filterTestament: xrayTestament, filterGenre: xrayGenre });
      if (destroyed || seq !== xrayRunSeq) return;
      xrayLoading = false; currentXrayData = data; renderXrayResultsOnly();
    } catch (err) {
      if (destroyed || seq !== xrayRunSeq) return;
      xrayLoading = false; xrayError = err && err.message ? err.message : 'Erro ao montar estante literária.'; renderXrayResultsOnly();
    }
  }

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

  function renderResultsOnly() {
    if (destroyed || activeHubTab !== 'words') return;
    const slot = bodyEl && bodyEl.querySelector('#vs-results-slot');
    if (!slot) { renderBody(); return; }
    slot.innerHTML = buildResultsSectionHtml();
    bindResultsEvents(slot);
    syncHeaderSubtitle();
    applyPendingScrollIfAny();
  }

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

    if (activeHubTab === 'semantic') {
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
    }
    if (activeHubTab === 'macula') {
      activePluginCleanup = renderMaculaTab(bodyEl, {
        initialBook: selectedBook,
        onNavigateVerse: navigateFromPlugin,
        onLookupDictionary: lookupFromPlugin,
        ...createPluginTopControlsBridge('macula')
      });
      applyPendingScrollIfAny();
      return;
    }
    if (activeHubTab === 'arcs') {
      activePluginCleanup = renderArcsTab(bodyEl, {
        initialBook: arcsFocusBook,
        initialChapter: arcsFocusChapter,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('arcs')
      });
      applyPendingScrollIfAny();
      return;
    }
    if (activeHubTab === 'translations') {
      activePluginCleanup = renderTranslationsTab(bodyEl, {
        selectedBiblePath,
        initialBook: selectedBook,
        initialChapter: selectedChapter,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('translations')
      });
      applyPendingScrollIfAny();
      return;
    }
    if (activeHubTab === 'atlas') {
      activePluginCleanup = renderAtlasTab(bodyEl, {
        selectedBiblePath,
        initialBook: selectedBook,
        initialChapter: selectedChapter,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('atlas')
      });
      applyPendingScrollIfAny();
      return;
    }
    if (activeHubTab === 'prophecies') {
      activePluginCleanup = renderPropheciesTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('prophecies')
      });
      applyPendingScrollIfAny();
      return;
    }
    if (activeHubTab === 'feasts') {
      activePluginCleanup = renderFeastsTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('feasts')
      });
      applyPendingScrollIfAny();
      return;
    }
    if (activeHubTab === 'converter') {
      activePluginCleanup = renderConverterTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('converter')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }
    if (activeHubTab === 'harmony') {
      activePluginCleanup = renderHarmonyTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('harmony')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }
    if (activeHubTab === 'parables') {
      activePluginCleanup = renderParablesTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('parables')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }
    if (activeHubTab === 'miracles') {
      activePluginCleanup = renderMiraclesTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('miracles')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }
    if (activeHubTab === 'sacrifices') {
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
    }

    if (activeHubTab === 'mandamentos') {
      activePluginCleanup = renderMandamentosTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('mandamentos')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'marmorto') {
      activePluginCleanup = renderMarMortoTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('marmorto')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'consulta') {
      activePluginCleanup = renderConsultaTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        ...createPluginTopControlsBridge('consulta')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'sankey') {
      activePluginCleanup = renderSankeyTab(bodyEl, {
        initialBook,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('sankey')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'epigrafia') {
      activePluginCleanup = renderEpigrafiaTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('epigrafia')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'moedas-fotos') {
      activePluginCleanup = renderMoedasFotosTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('moedas-fotos')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'estradas') {
      activePluginCleanup = renderEstradasTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('estradas')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'christian-pure') {
      activePluginCleanup = renderChristianPureTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('christian-pure')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'lexicos-ubs') {
      activePluginCleanup = renderLexicosUbsTab(bodyEl, {
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('lexicos-ubs')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'grafo' || activeHubTab === 'concordancia-biblioteca'
      || activeHubTab === 'sentido-citacao') {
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
    }

    if (activeHubTab === 'estrutura-retorica') {
      activePluginCleanup = renderRhetoricTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('estrutura-retorica')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'mapa-argumento') {
      activePluginCleanup = renderArgumentMapTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('mapa-argumento')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'rede-catena') {
      activePluginCleanup = renderCatenaNetworkTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('rede-catena')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'rede-pessoas') {
      activePluginCleanup = renderPeopleNetworkTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('rede-pessoas')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'genealogia-comentarios') {
      activePluginCleanup = renderCommentaryGenealogyTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('genealogia-comentarios')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'agricultura-calendario') {
      activePluginCleanup = renderAgricultureTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('agricultura-calendario')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'demografia-estimada') {
      activePluginCleanup = renderDemographyTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('demografia-estimada')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'dinheiro-poder-compra') {
      activePluginCleanup = renderMoneyTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('dinheiro-poder-compra')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'casa-cotidiano') {
      activePluginCleanup = renderHouseTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('casa-cotidiano')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'templo-camadas') {
      activePluginCleanup = renderTempleTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('templo-camadas')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'hapax-exclusivos') {
      activePluginCleanup = renderHapaxTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('hapax-exclusivos')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'ecos-lexicais') {
      activePluginCleanup = renderEchoesTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('ecos-lexicais')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'radar-divergencia') {
      activePluginCleanup = renderDivergenceTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('radar-divergencia')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'comentarios-paralelos') {
      activePluginCleanup = renderCommentaryCompareTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('comentarios-paralelos')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'todos-dicionarios') {
      activePluginCleanup = renderDictionaryHubTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('todos-dicionarios')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'mapa-estudos') {
      activePluginCleanup = renderStudyHeatmapTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('mapa-estudos')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'planos-leitura') {
      activePluginCleanup = renderReadingPlansTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('planos-leitura')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'pessoas-lugares') {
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
    }

    if (activeHubTab === 'cronologia-paralela') {
      activePluginCleanup = renderParallelChronologyTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('cronologia-paralela')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }

    if (activeHubTab === 'busca-construcao') {
      activePluginCleanup = renderSyntaxSearchTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('busca-construcao')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }
    if (activeHubTab === 'realia-capitulo') {
      activePluginCleanup = renderRealiaTab(bodyEl, {
        initialBook, initialChapter, initialVerse,
        onNavigateVerse: navigateFromPlugin,
        ...createPluginTopControlsBridge('realia-capitulo')
      }) || null;
      applyPendingScrollIfAny();
      return;
    }
    if (activeHubTab === 'compare') {
      bodyEl.innerHTML = `${docked ? '' : buildCompareControlsHtml()}<div id="vs-cmp-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildCompareResultsHtml()}</div>`;
      if (!docked) bindCompareControlsEvents(bodyEl);
      bindCompareResultsEvents(bodyEl.querySelector('#vs-cmp-results-slot'));
      return;
    }
    if (activeHubTab === 'xray') {
      bodyEl.innerHTML = `${docked ? '' : buildXrayControlsHtml()}<div id="vs-xray-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildXrayResultsHtml()}</div>`;
      if (!docked) bindXrayControlsEvents(bodyEl);
      bindXrayResultsEvents(bodyEl.querySelector('#vs-xray-results-slot'));
      return;
    }
    if (activeHubTab === 'cooc') {
      bodyEl.innerHTML = `${docked ? '' : buildCoocControlsHtml()}<div id="vs-cooc-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildCoocResultsHtml()}</div>`;
      if (!docked) bindCoocControlsEvents(bodyEl);
      bindCoocResultsEvents(bodyEl.querySelector('#vs-cooc-results-slot'));
      return;
    }
    if (activeHubTab === 'numq') {
      bodyEl.innerHTML = `${docked ? '' : buildNumqControlsHtml()}<div id="vs-numq-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildNumqResultsHtml()}</div>`;
      if (!docked) bindNumqControlsEvents(bodyEl);
      bindNumqResultsEvents(bodyEl.querySelector('#vs-numq-results-slot'));
      return;
    }

    bodyEl.innerHTML = `${docked ? '' : buildScopeControlsHtml()}<div id="vs-results-slot" style="display:flex;flex-direction:column;gap:12px;">${buildResultsSectionHtml()}</div>`;
    if (!docked) bindControlsEvents(bodyEl);
    bindResultsEvents(bodyEl.querySelector('#vs-results-slot'));
  }

  function bindControlsEvents(scopeRoot = bodyEl) {
    if (!scopeRoot) return;
    scopeRoot.querySelector('#vs-sel-bible')?.addEventListener('change', async (ev) => {
      selectedBiblePath = ev.target.value || '';
      selectedWordKey = '';
      persistStudioState();
      await ensureBookAndChapterOptions();
      if (!destroyed) { refreshActiveControlsUi(); runAnalysis(); }
    });
    scopeRoot.querySelectorAll('[data-vs-scope]').forEach((btn) => btn.addEventListener('click', async () => {
      const s = btn.getAttribute('data-vs-scope') || 'book';
      if (s === scopeType) return;
      scopeType = s;
      selectedWordKey = '';
      persistStudioState();
      await ensureBookAndChapterOptions();
      if (!destroyed) {
        refreshActiveControlsUi();
        if (scopeType !== 'custom' || customBooks.size > 0) runAnalysis();
      }
    }));
    scopeRoot.querySelector('#vs-sel-book')?.addEventListener('change', async (ev) => {
      selectedBook = Number(ev.target.value) || 1;
      selectedWordKey = '';
      persistStudioState();
      if (scopeType === 'chapter') {
        availableChapters = await loadAvailableChaptersForBook(getSelectedBible(), selectedBook);
        if (!destroyed) {
          selectedChapter = availableChapters[0] || 1;
          refreshActiveControlsUi();
        }
      } else {
        syncUnifiedTopbar();
      }
      runAnalysis();
    });
    scopeRoot.querySelector('#vs-sel-chapter')?.addEventListener('change', (ev) => {
      selectedChapter = Number(ev.target.value) || 1;
      selectedWordKey = '';
      persistStudioState();
      syncUnifiedTopbar();
      runAnalysis();
    });
    scopeRoot.querySelector('#vs-sel-group')?.addEventListener('change', (ev) => {
      selectedGroupId = ev.target.value || 'gospels';
      selectedWordKey = '';
      persistStudioState();
      syncUnifiedTopbar();
      runAnalysis();
    });
    scopeRoot.querySelectorAll('[data-vs-pick-book]').forEach((btn) => btn.addEventListener('click', () => {
      const b = Number(btn.getAttribute('data-vs-pick-book')) || 0;
      if (customBooks.has(b)) customBooks.delete(b); else customBooks.add(b);
      refreshActiveControlsUi();
    }));
    scopeRoot.querySelectorAll('[data-vs-preset]').forEach((btn) => btn.addEventListener('click', () => {
      const p = btn.getAttribute('data-vs-preset');
      const availSet = new Set(availableBooks);
      if (p === 'clear') customBooks = new Set();
      else if (p === 'gospels') customBooks = new Set([40, 41, 42, 43].filter((b) => availSet.has(b)));
      else if (p === 'pauline') customBooks = new Set(Array.from({ length: 13 }, (_, i) => 45 + i).filter((b) => availSet.has(b)));
      refreshActiveControlsUi();
    }));
    scopeRoot.querySelector('#vs-btn-run-custom')?.addEventListener('click', () => {
      if (!customBooks.size) { eventBus.emit(EVENTS.TOAST, 'Selecione pelo menos um livro.'); return; }
      selectedWordKey = '';
      if (docked) closeTopMenus();
      runAnalysis();
    });
    scopeRoot.querySelector('#vs-chk-stopwords')?.addEventListener('change', (ev) => {
      filterStopwords = Boolean(ev.target.checked);
      selectedWordKey = '';
      persistStudioState();
      refreshActiveControlsUi();
      runAnalysis();
    });
    scopeRoot.querySelector('#vs-chk-thematic')?.addEventListener('change', (ev) => {
      thematicFocus = Boolean(ev.target.checked);
      selectedWordKey = '';
      persistStudioState();
      refreshActiveControlsUi();
      runAnalysis();
    });
    scopeRoot.querySelector('#vs-btn-toggle-strong')?.addEventListener('click', () => {
      analysisMode = analysisMode === 'strong' ? 'words' : 'strong';
      selectedWordKey = '';
      persistStudioState();
      refreshActiveControlsUi();
      runAnalysis();
    });
    scopeRoot.querySelector('#vs-sel-limit')?.addEventListener('change', (ev) => {
      maxWords = Number(ev.target.value) || 75;
      persistStudioState();
      if (currentAnalysis && currentAnalysis.words.length >= maxWords) renderResultsOnly();
      else runAnalysis();
    });
    scopeRoot.querySelectorAll('[data-vs-restore-word]').forEach((btn) => btn.addEventListener('click', () => {
      customExcluded = customExcluded.filter((x) => x !== btn.getAttribute('data-vs-restore-word'));
      refreshActiveControlsUi();
      runAnalysis();
    }));
    scopeRoot.querySelector('#vs-btn-restore-all')?.addEventListener('click', () => {
      customExcluded = [];
      refreshActiveControlsUi();
      runAnalysis();
    });
  }

  function applyCloudPalette(next) {
    const safe = normalizeCloudPalette(next);
    if (safe === cloudPalette) return;
    cloudPalette = safe;
    persistStudioState();
    renderResultsOnly();
  }

  function applyCloudScale(next) {
    const safe = normalizeCloudScale(next);
    if (safe === cloudScale) return;
    cloudScale = safe;
    persistStudioState();
    renderResultsOnly();
  }

  function bindResultsEvents(container) {
    container?.querySelector('#vs-btn-cancel-run')?.addEventListener('click', () => { cancelActiveWordsRun(); lastError = 'Análise interrompida.'; renderResultsOnly(); });
    container?.querySelectorAll('[data-vs-view]').forEach((btn) => btn.addEventListener('click', () => { const v = btn.getAttribute('data-vs-view') || 'cloud'; if (v !== viewMode) { viewMode = v; persistStudioState(); renderResultsOnly(); } }));
    container?.querySelectorAll('[data-vs-layout]').forEach((btn) => btn.addEventListener('click', () => { const l = btn.getAttribute('data-vs-layout') || 'center'; if (l !== cloudLayout) { cloudLayout = l; persistStudioState(); renderResultsOnly(); } }));
    container?.querySelector('#vs-chk-counts')?.addEventListener('change', (ev) => { showCloudCounts = Boolean(ev.target.checked); persistStudioState(); renderResultsOnly(); });
    container?.querySelector('#vs-btn-copy-top20')?.addEventListener('click', async () => {
      const words = Array.isArray(currentAnalysis?.words) ? currentAnalysis.words.slice(0, 20) : [];
      if (!words.length) return;
      const scopeTxt = currentAnalysis?.scopeLabel || 'Escopo atual';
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
      selectedWordKey = selectedWordKey === k ? '' : k; renderResultsOnly();
    });
    container?.querySelector('#vs-btn-close-detail')?.addEventListener('click', () => { selectedWordKey = ''; renderResultsOnly(); });
    container?.querySelector('#vs-btn-hide-word')?.addEventListener('click', (ev) => {
      const norm = normalizeWordKey(ev.currentTarget.getAttribute('data-hide-word') || '');
      if (norm && !customExcluded.includes(norm)) customExcluded = [...customExcluded, norm];
      selectedWordKey = '';
      refreshActiveControlsUi();
      runAnalysis();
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

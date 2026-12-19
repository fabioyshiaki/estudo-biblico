import { nativeBridge } from '../bridge/native-bridge.js';
import { initEpubPdfQueueAutoResume } from '../ui/tools-epub-pdf-queue.js';
import { initLibraryAiAutopilot } from '../ai/library-ai-autopilot.js';
import {
  store,
  READER_FONTS,
  LINE_SPACING_MAP,
  DEFAULT_VERSE_BADGE_FILTERS,
  DEFAULT_ORIGINAL_BADGE_FILTERS
} from './store.js';
import { eventBus, EVENTS } from './events.js';
import { getBookName, getBookAbbr, formatReference, isDeuterocanonicalBook } from './canon.js';
import { appLogger, registerDiagnosticProvider } from './logger.js';
import { escapeHtml, normalizeAsciiFold as normalizeAscii } from './html-utils.js';
import { attachHorizontalSwipeNavigation } from './swipe-gestures.js';
import {
  initGlobalBibleRefs,
  updateBibleBackButton
} from './bible-refs.js';
import {
  getActiveWorkspace,
  setActiveWorkspace,
  getWorkspaceState,
  patchWorkspaceState,
  getWorkspaceScroll,
  setWorkspaceScroll,
  updateLastBibleRef,
  shouldCommentaryFollowBible,
  markCommentarySynced,
  flushWorkspaceState,
  setWorkspacePersistenceSuspended,
  reloadWorkspaceStateFromStorage
} from './workspace-state.js';
import {
  initWorkspaceTopbarBridge,
  ensureWorkspaceTopbarDefault,
  clearWorkspaceTopbarOwner
} from './workspace-topbar-bridge.js';
import {
  initAppTabsAndResources,
  syncWorkspaceTab,
  refreshWorkspaceTabSubtitle,
  registerModalRootPanelTab,
  registerMaculaPanelTab,
  registerQuickAiPanelTab,
  snapshotOpenTabIds,
  pruneTabsToSnapshot,
  openBibleFromApp,
  openCommentaryFromApp,
  openDictionaryFromApp
} from './app-tabs-bridge.js';
import { onExegesisAnnotationsChanged } from '../formats/exegesis-annotations-store.js';
import { clearCompanionCache } from '../formats/companion-dicts.js';
import { clearMediaIndexCache } from '../formats/media-cache.js';
import { clearDictionaryLookupCache } from '../formats/dictionary-lookup.js';
import { clearBibleSearchCache } from '../formats/bible-search.js';
import { clearUnifiedDictSearchCache } from '../formats/dictionary-search.js';
import { clearCommentarySearchCache } from '../formats/commentary-search.js';
import { clearMapServiceCache, isTocTitle, loadMapMarkersForChapter, isMapReaderAvailable, listAllVisualModules } from '../formats/map-service.js';
import { isOfflineCacheSupported, getOfflineCacheStats } from '../formats/offline-cache.js';
import { clearAnalyticsCache } from '../formats/analytics-service.js';
import { clearMaculaCache } from '../formats/macula-service.js';
import { clearSacrificesCache } from '../formats/sacrifices-service.js';
import { clearDeuterocanonCache, scanInstalledCatholicBibles } from '../formats/deuterocanon-service.js';
import { clearEpigraphsCache } from '../formats/epigraphs-service.js';
import { isWikipediaModule } from '../formats/wikipedia-service.js';
import { getLibraryStatsSnapshot, syncLibraryCatalogChanges, updateLibraryPrefs } from '../formats/library-service.js';
import {
  ensureBiblePlacesLoaded,
  findPlaceByName,
  getBiblePlacesStats
} from '../formats/map-gazetteer.js';
import {
  ensureAllGeoLayersLoaded,
  getGeoLayersStats
} from '../formats/geo-layers-service.js';
import {
  clearAerialOfflineCache,
  ensureAerialPhotosLoaded,
  getAerialPhotosStats
} from '../formats/aerial-photos-service.js';
import {
  clearPeopleCache,
  setPeopleDbPath,
  resolvePeopleDbPath,
  searchPeople,
  getPeopleDatasetInfo
} from '../formats/people-service.js';
import {
  clearEventsCache,
  getEventsDatasetInfo,
  getEventsForPlace
} from '../formats/events-service.js';
import {
  clearXrefCache,
  getXrefDatasetInfo
} from '../formats/xref-service.js';
import {
  clearFsLookupCache,
  discoverInternalDictionaryModules,
  getFileNameFromPath
} from '../formats/fs-internal-lookup.js';
import {
  myswordCommentaryAdapter,
  clearCommentaryLookupCache
} from '../formats/mysword-commentary.js';
import {
  initReaderView,
  renderReader,
  stepChapter,
  loadBooksForBible,
  loadChaptersForBible
} from '../ui/reader-view.js';
import {
  initCommentaryView,
  renderCommentaryView,
  stepCommentarySection,
  getCommentaryViewState
} from '../ui/commentary-view.js';
import {
  initDictionaryView,
  syncDictionaryModules,
  setActiveDictionaryModule,
  loadFirstOrCurrentEntry,
  openDictionaryEntry,
  stepDictionaryEntry,
  renderDictionaryView,
  getDictionaryViewState,
  openActiveDictionaryTerms
} from '../ui/dictionary-view.js';
import {
  openLibraryModal,
  closeLibraryModal,
  ensureLibraryStyles
} from '../ui/library-modal.js';
import {
  openUnifiedSearchModal,
  closeUnifiedSearchModal,
  clearBibleSearchSession
} from '../ui/bible-search-modal.js';
import {
  openMapViewerModal,
  closeMapViewerModal
} from '../ui/map-viewer-modal.js';
import {
  openPhotoViewerModal,
  closePhotoViewerModal
} from '../ui/photo-viewer-modal.js';
import {
  openVisualStudioModal,
  closeVisualStudioModal
} from '../ui/visual-studio-modal.js';
import {
  openSacrificesWorkspaceModal,
  closeSacrificesWorkspaceModal,
  ensureSacrificesPanelStyles
} from '../ui/sacrifices-panel-view.js';
import {
  openExegesisModal,
  closeExegesisModal,
  ensureExegesisStyles
} from '../ui/exegesis-modal.js';
import {
  registerGeminiAppBridge,
  refreshMaculaBridgeStatus
} from '../ai/gemini-app-bridge.js';
import {
  openGeminiStudioModal,
  closeGeminiStudioModal
} from '../ui/gemini-studio-modal.js';
import {
  openHarpaModal,
  closeHarpaModal
} from '../ui/harpa-crista-view.js';
import {
  openToolsWorkspaceModal,
  closeToolsWorkspaceModal,
  ensureToolsWorkspaceStyles
} from '../ui/tools-workspace-modal.js';
import {
  openAiQuickAssistant,
  closeAiQuickAssistant,
  initAiQuickAssistantBar
} from '../ui/ai-quick-assistant.js';
import { initTtsPlayerBar } from '../ui/tts-player-bar.js';
import {
  openPeopleTreeModal,
  closePeopleTreeModal,
  ensurePeopleStyles
} from '../ui/people-tree-modal.js';
import {
  openEventsTimelineModal,
  closeEventsTimelineModal,
  ensureEventsStyles
} from '../ui/events-timeline-modal.js';
import { ensureXrefStyles } from '../ui/xref-modal.js';
import {
  openWordActionPopover,
  closeWordActionPopover,
  ensureWordActionStyles
} from '../ui/word-action-popover.js';
import {
  closeVerseActionsMenu,
  ensureVerseActionsMenuStyles
} from '../ui/verse-actions-menu.js';
import {
  initSelectionActionBar,
  hideSelectionActionBar
} from '../ui/selection-action-bar.js';
import {
  openMaculaVersePanel,
  closeMaculaVersePanel,
  ensureMaculaPanelStyles
} from '../ui/macula-verse-panel.js';
import { openShebanqFreqModal } from '../ui/shebanq-freq-modal.js';
import {
  openLocationPickerModal,
  openFootnoteModal,
  openModalShell,
  closeModal,
  setModalAiQuickHandler,
  registerBibleNavigationLoader
} from '../ui/nav-modal.js';
import { openSettingsModal } from '../ui/sources-modal.js';
import {
  setupDownloadInboxAutoSync,
  runDownloadInboxCheck
} from '../ui/inbox-organizer-modal.js';
import {
  recordRecentModule,
  closeShellPopover,
  openViewsDropdown,
  openModuleDropdown,
  openOverflowDropdown,
  applyGlobalTypographyPrefs
} from '../ui/shell-menus.js';
import {
  renderUiIcon,
  WORKSPACE_META
} from '../ui/ui-icons.js';
import {
  initThemedSelectPopover,
  closeThemedSelectPopover
} from '../ui/themed-select-popover.js';
import {
  buildPersonDictionaryCandidates,
  resolveWordContextLinks,
  sendSelectedTextToNote,
  sendSelectedTextToStudy
} from '../ui/selection-notes-helper.js';
import { initGlobalSplitScreen, isInSplitPane, isSplitSyncLocked, broadcastSplitPassage } from '../ui/global-split-screen.js';
import { runStartupPreflight, hideSplash } from './preflight.js';
import { scheduleAppUpdateCheck } from './app-update.js';

appLogger.installGlobalHandlers();

// Lote A19: registro dos provedores de diagnóstico do logger e do
// carregador de livros/capítulos do nav-modal (quebra dos ciclos
// logger <-> serviços e nav-modal <-> reader-view). As verificações
// abaixo são as mesmas que o logger executava importando os serviços.
registerBibleNavigationLoader({ loadBooksForBible, loadChaptersForBible });
registerDiagnosticProvider('aerial', async () => {
  const hasExports = typeof clearAerialOfflineCache === 'function' &&
    typeof ensureAerialPhotosLoaded === 'function' &&
    typeof getAerialPhotosStats === 'function';
  if (hasExports) await ensureAerialPhotosLoaded();
  const st = hasExports ? getAerialPhotosStats() : null;
  const ok = Boolean(hasExports && st && st.loaded && st.totalPlates > 0);
  return {
    id: 'aerial',
    label: 'Fotos Aéreas 1925',
    ok,
    detail: ok ? `${st.totalPlates} pranchas carregadas` : 'Catálogo ou exportação indisponível'
  };
});
registerDiagnosticProvider('offline_cache', async () => {
  const supported = isOfflineCacheSupported();
  const stats = supported ? await getOfflineCacheStats() : null;
  const ok = Boolean(supported && stats && stats.supported);
  return {
    id: 'offline_cache',
    label: 'Armazenamento Offline (IndexedDB)',
    ok,
    detail: ok ? `${stats.count} item(ns) • ${stats.formattedTotal}` : 'Indisponível'
  };
});
registerDiagnosticProvider('geo', async () => {
  await Promise.all([ensureBiblePlacesLoaded(), ensureAllGeoLayersLoaded()]);
  const pSt = getBiblePlacesStats();
  const gSt = getGeoLayersStats();
  const ok = Boolean(pSt && pSt.totalPlaces > 0 && gSt && gSt.journeysCount > 0);
  return {
    id: 'geo',
    label: 'Atlas (Locais e Camadas GeoJSON)',
    ok,
    detail: ok ? `${pSt.totalPlaces} locais • ${gSt.journeysCount} rotas • ${gSt.waterBodiesCount} água` : 'Base incompleta'
  };
});
registerDiagnosticProvider('maps', async () => {
  const hasFilter = typeof isTocTitle === 'function' && typeof loadMapMarkersForChapter === 'function';
  let visualCount = 0;
  if (isMapReaderAvailable()) {
    const listed = await listAllVisualModules({ forceRefresh: false });
    visualCount = Array.isArray(listed && listed.modules) ? listed.modules.length : 0;
  }
  return {
    id: 'maps',
    label: 'Serviço de Mapas e Sobreposições',
    ok: hasFilter,
    detail: hasFilter ? `${visualCount} módulo(s) visual(is)` : 'Serviço incompleto'
  };
});
registerDiagnosticProvider('study_bases', async () => {
  const pInfo = getPeopleDatasetInfo();
  const eInfo = getEventsDatasetInfo();
  const xInfo = getXrefDatasetInfo();
  const ok = Boolean(
    (pInfo && pInfo.count > 0) &&
    (eInfo && eInfo.loaded) &&
    (xInfo && xInfo.loaded)
  );
  return {
    id: 'study_bases',
    label: 'Pessoas, Eventos e Referências',
    ok,
    detail: ok ? `${pInfo.count} pessoas • ${eInfo.count} eventos • ${xInfo.totalLinks} refs` : 'Carregando ou indisponível'
  };
});
initGlobalSplitScreen();

const EXEGESIS_WS_FLAG_KEY = 'estudo_biblico_ws_exegesis_active_v1';
const EXEGESIS_LOCAL_MEM_KEY = 'estudo_biblico_exegesis_mem_v3';

const READER_MARGIN_MAP = Object.freeze({
  narrow: '10px',
  medium: '20px',
  wide: '42px'
});

const READER_WORKSPACES = new Set(['bible', 'commentary', 'dictionary']);
const MODAL_ROOT_WORKSPACES = new Set(['maps', 'photos', 'search']);

let currentWorkspace = 'bible';
let toastTimer = null;
let pendingScrollVerse = null;
let suppressModeAutoLoad = false;
let suppressModuleAutoLoad = false;
let suppressLocationAutoLoad = false;
let suppressSourcesUpdated = false;
let isSyncingInternalDicts = false;
let maculaDbSnapshot = null;
const jumpHistory = [];
function getExegesisActiveSubArea() {
  // Cópias de Bíblia/Comentário/Dicionário/Biblioteca removidas da Exegese
  // (17/12/2026): estado salvo antigo cai no Texto Original.
  // Todas as 22 aplicações do Estudo (lote A17a, 19/12/2026): antes
  // só 8 eram reconhecidas e as demais caíam no Texto Original no
  // subtítulo da aba. Espelha a lista de exegesis-modal.js.
  const valid = new Set([
    'macula', 'fontes-originais', 'renderizacoes',
    'frase-discurso', 'construcoes-gramaticais', 'conectivos',
    'sintaxe-pontuacao', 'variantes-impacto', 'historia-leitura',
    'leitor-manuscrito', 'biografia-palavra', 'perguntas-traducao',
    'variantes-versoes', 'referencias', 'notes', 'study',
    'lousa-caneta', 'raizes-jogos', 'tempos-aspecto', 'at-lxx-nt',
    'perfil-traducao', 'dossie-passagem'
  ]);
  try {
    const wsMem = getWorkspaceState('exegesis');
    if (wsMem && valid.has(wsMem.activeResource)) return wsMem.activeResource;
    const raw = window.localStorage.getItem(EXEGESIS_LOCAL_MEM_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && valid.has(parsed.activeResource)) return parsed.activeResource;
    }
  } catch (err) {
    // fallback abaixo
  }
  return 'macula';
}

function getWorkspaceTabSubtitle(ws) {
  const st = store.getState();
  if (ws === 'bible') {
    const mod = store.getActiveBible();
    const lbl = getPreferredModuleLabel(mod, 'Bíblia', 'bible');
    return `${lbl} • ${formatCompactRef(st.book || 1, st.chapter || 1, st.verse || 1)}`;
  }
  if (ws === 'commentary') {
    const mod = store.getActiveCommentary();
    const lbl = getPreferredModuleLabel(mod, 'Comentário', 'commentary');
    return `${lbl} • ${formatCompactRef(st.book || 1, st.chapter || 1, st.verse || 1)}`;
  }
  if (ws === 'dictionary') {
    const mod = store.getActiveDictionary();
    const lbl = getPreferredModuleLabel(mod, 'Dicionário', 'dictionary');
    const term = getActiveDictionaryTerm();
    return term ? `${lbl} • ${term}` : lbl;
  }
  if (ws === 'exegesis') {
    const sub = getExegesisActiveSubArea();
    const subNames = {
      macula: 'Texto Original',
      'fontes-originais': 'Fontes Originais',
      renderizacoes: 'Renderizações',
      'frase-discurso': 'Frase e Discurso',
      'construcoes-gramaticais': 'Construções Gramaticais',
      conectivos: 'Conectivos',
      'sintaxe-pontuacao': 'Sintaxe e Pontuação',
      'variantes-impacto': 'Variantes e Impacto',
      'historia-leitura': 'História da Leitura',
      'leitor-manuscrito': 'Leitor de Manuscrito',
      'biografia-palavra': 'Biografia da Palavra',
      'perguntas-traducao': 'Perguntas de Tradução',
      'variantes-versoes': 'Variantes e Versões',
      referencias: 'Referências',
      notes: 'Notas',
      study: 'Editor de Texto',
      'lousa-caneta': 'Lousa Caneta',
      'raizes-jogos': 'Raízes e Jogos',
      'tempos-aspecto': 'Tempos e Aspecto',
      'at-lxx-nt': 'AT × LXX × NT',
      'perfil-traducao': 'Perfil da Tradução',
      'dossie-passagem': 'Dossiê da Passagem'
    };
    return subNames[sub] || 'Estudo';
  }
  const meta = WORKSPACE_META[ws];
  return (meta && meta.label) || '';
}

function markActiveWorkspace(ws) {
  if (currentWorkspace && currentWorkspace !== ws) {
    clearWorkspaceTopbarOwner(currentWorkspace);
  }
  currentWorkspace = ws;
  setActiveWorkspace(ws);
  // A bandeira do Estudo é compartilhada (localStorage): o 2.º painel
  // não pode gravar/apagar a bandeira do painel principal.
  if (isInSplitPane()) {
    syncWorkspaceTab(ws, { activate: true, subtitle: getWorkspaceTabSubtitle(ws) });
    return;
  }
  try {
    if (ws === 'exegesis') {
      window.localStorage.setItem(EXEGESIS_WS_FLAG_KEY, '1');
    } else {
      window.localStorage.removeItem(EXEGESIS_WS_FLAG_KEY);
    }
  } catch (err) {
    // Ignora caso localStorage esteja indisponível
  }
  syncWorkspaceTab(ws, { activate: true, subtitle: getWorkspaceTabSubtitle(ws) });
}

function openWorkspaceById(ws) {
  const target = String(ws || 'bible').trim().toLowerCase();
  if (READER_WORKSPACES.has(target)) {
    enterReaderWorkspace(target, { resetScroll: false });
    return;
  }
  if (target === 'library') openLibraryDialog({ restoreMemory: true });
  else if (target === 'exegesis') openExegesisDialog({ restoreMemory: true });
  else if (target === 'maps') openMapsDialog(null, null, { restoreMemory: true });
  else if (target === 'photos') openPhotosDialog({ restoreMemory: true });
  else if (target === 'timeline') openEventsDialog({ restoreMemory: true });
  else if (target === 'people') openPeopleDialog({ restoreMemory: true });
  else if (target === 'visual_studio') openVisualStudioDialog({ restoreMemory: true });
  else if (target === 'sacrifices') openSacrificesDialog({ restoreMemory: true });
  else if (target === 'gemini_ai') openGeminiAiDialog({ restoreMemory: true });
  else if (target === 'tools') openToolsDialog({ restoreMemory: true });
  else if (target === 'search') openUnifiedSearchDialog({ restoreMemory: true });
  else if (target === 'harpa') openHarpaDialog({ restoreMemory: true });
  else enterReaderWorkspace('bible', { resetScroll: false });
}

function closeWorkspaceById(ws, { keepTab = false } = {}) {
  const target = String(ws || '').trim().toLowerCase();
  if (target === 'library') {
    closeLibraryModal({ destroy: !keepTab });
    return;
  }
  if (target === 'exegesis') closeExegesisModal();
  else if (target === 'maps') closeMapViewerModal();
  else if (target === 'photos') closePhotoViewerModal();
  else if (target === 'timeline') closeEventsTimelineModal();
  else if (target === 'people') closePeopleTreeModal();
  else if (target === 'visual_studio') closeVisualStudioModal();
  else if (target === 'sacrifices') closeSacrificesWorkspaceModal();
  else if (target === 'gemini_ai') closeGeminiStudioModal();
  else if (target === 'tools') closeToolsWorkspaceModal();
  else if (target === 'search') closeUnifiedSearchModal();
  else if (target === 'harpa') closeHarpaModal();
  else if (READER_WORKSPACES.has(target)) saveCurrentReaderScroll();
}

function closeTransientUi() {
  closeThemedSelectPopover();
  closeShellPopover();
  closeWordActionPopover();
  closeVerseActionsMenu();
  hideSelectionActionBar();
}

function formatCompactRef(bookId, chapter, verse = 1) {
  const b = Number(bookId) || 1;
  const abbr = getBookAbbr(b);
  const c = Number(chapter) || 1;
  const v = Number(verse) || 1;
  return `${abbr} ${c}:${v}`;
}

function getPreferredModuleLabel(mod, fallback = '', area = '') {
  if (!mod) return fallback;
  if (isWikipediaModule(mod)) {
    return mod.abbr || mod.title || 'Wikipédia';
  }
  const originFile = mod.sourceFileName || mod.fileName || getFileNameFromPath(mod.path);
  if (mod.isInternalDictionary) {
    return mod.abbr || mod.title || originFile || fallback;
  }
  const targetArea = area || mod.resourceKind || store.getActiveMode() || 'bible';
  const sortBy = store.getAreaModuleDisplay(targetArea);
  return sortBy === 'title'
    ? (mod.title || mod.abbr || originFile || fallback)
    : (mod.abbr || mod.title || originFile || fallback);
}

function getActiveDictionaryTerm(meta = null) {
  const dState = getDictionaryViewState() || {};
  const fromMeta = meta && typeof meta.entryWord === 'string' ? meta.entryWord.trim() : '';
  const fromEntry = dState.currentEntry && typeof dState.currentEntry.word === 'string'
    ? dState.currentEntry.word.trim()
    : '';
  const fromFilter = typeof dState.filterTerm === 'string' ? dState.filterTerm.trim() : '';
  const fromQuery = typeof dState.query === 'string' ? dState.query.trim() : '';
  return fromMeta || fromEntry || fromFilter || fromQuery || '';
}

function applyVisualPrefs(prefs) {
  const root = document.documentElement;
  const themeId = prefs.theme || 'paper';
  root.setAttribute('data-theme', themeId);
  // Polaridade do tema (lote A15a, 19/12/2026): data-theme-mode diz
  // se o tema é escuro, sépia ou claro, para as folhas de estilo não
  // precisarem enumerar dark/midnight/oled (nem sepia/parchment) em
  // cada regra. Espelha isDark de READER_THEMES (store.js); tema
  // desconhecido cai em claro, como já acontecia com os tokens.
  root.setAttribute('data-theme-mode',
    (themeId === 'dark' || themeId === 'midnight' || themeId === 'oled') ? 'dark'
      : (themeId === 'sepia' || themeId === 'parchment') ? 'sepia'
        : 'light');

  const fontEntry = READER_FONTS.find((f) => f.id === prefs.fontFamily) || READER_FONTS[0];
  const lineHeightVal = (prefs.lineSpacing && LINE_SPACING_MAP[prefs.lineSpacing])
    ? LINE_SPACING_MAP[prefs.lineSpacing]
    : (Number(prefs.lineHeight) || 1.72);
  const marginX = READER_MARGIN_MAP[prefs.readerMargin] || READER_MARGIN_MAP.medium;
  const verseGap = Number.isFinite(Number(prefs.verseGap)) ? Math.max(0, Math.min(28, Number(prefs.verseGap))) : 6;
  const titleFontSize = Number.isFinite(Number(prefs.titleFontSize)) ? Number(prefs.titleFontSize) : 26;
  const epigraphFontSize = Number.isFinite(Number(prefs.epigraphFontSize)) ? Number(prefs.epigraphFontSize) : 18;

  root.style.setProperty('--reader-font-size', `${Number(prefs.fontSize) || 19}px`);
  root.style.setProperty('--reader-title-size', `${titleFontSize}px`);
  root.style.setProperty('--reader-epigraph-size', `${epigraphFontSize}px`);
  const tagFontSize = Number.isFinite(Number(prefs.tagFontSize)) ? Math.max(8, Math.min(16, Number(prefs.tagFontSize))) : 11;
  root.style.setProperty('--etiqueta-fonte', `${tagFontSize}px`);
  root.style.setProperty('--reader-line-height', String(lineHeightVal));
  root.style.setProperty('--reader-font-family', fontEntry.css);
  root.style.setProperty('--reader-align', prefs.justifyText ? 'justify' : 'left');
  root.style.setProperty('--reader-title-align', prefs.titleAlign === 'center' ? 'center' : 'left');
  root.style.setProperty('--reader-margin-x', marginX);
  root.style.setProperty('--reader-verse-gap', `${verseGap}px`);

  applyGlobalTypographyPrefs(prefs);

  root.classList.toggle('hide-book-intro', prefs.showBookIntro === false);
  root.classList.toggle('hide-verse-badges', prefs.showVerseBadges === false);
  root.classList.toggle('hide-original-badges', prefs.showOriginalBadges === false);
  root.classList.toggle('hide-user-notes', prefs.showUserNotes === false);
  root.classList.toggle('hide-jesus-words', prefs.showJesusWords === false);

  root.classList.toggle('hide-lex-ln', prefs.showLexLn === false);
  root.classList.toggle('hide-lex-bdb', prefs.showLexBdb === false);
  root.classList.toggle('hide-lex-twot', prefs.showLexTwot === false);
  root.classList.toggle('hide-lex-gk', prefs.showLexGk === false);
  root.classList.toggle('hide-lex-freq', prefs.showLexFreq === false);

  const badgeFilters = prefs.verseBadgeFilters || {};
  for (const key of Object.keys(DEFAULT_VERSE_BADGE_FILTERS)) {
    root.classList.toggle(`hide-badge-${key}`, badgeFilters[key] === false);
  }

  const origFilters = prefs.originalBadgeFilters || {};
  for (const key of Object.keys(DEFAULT_ORIGINAL_BADGE_FILTERS)) {
    root.classList.toggle(`hide-orig-function-${key}`, origFilters[key] === false);
  }
}

function showToast(message) {
  const box = document.getElementById('toast-box');
  if (!box || !message) return;
  box.textContent = String(message);
  box.classList.add('visible');
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    box.classList.remove('visible');
  }, 3200);
}

function saveCurrentReaderScroll() {
  if (!READER_WORKSPACES.has(currentWorkspace)) return;
  const scrollBox = document.getElementById('reader-scroll');
  if (!scrollBox) return;
  setWorkspaceScroll(currentWorkspace, scrollBox.scrollTop);
}

function closeAllDockedWorkspaces({ keep = '' } = {}) {
  closeAiQuickAssistant();
  closeMaculaVersePanel();
  closeVerseActionsMenu();
  hideSelectionActionBar();
  if (keep !== 'library') closeLibraryModal();
  if (keep !== 'exegesis') closeExegesisModal();
  if (keep !== 'maps') closeMapViewerModal();
  if (keep !== 'photos') closePhotoViewerModal();
  if (keep !== 'timeline') closeEventsTimelineModal();
  if (keep !== 'people') closePeopleTreeModal();
  if (keep !== 'visual_studio') closeVisualStudioModal();
  if (keep !== 'sacrifices') closeSacrificesWorkspaceModal();
  if (keep !== 'gemini_ai') closeGeminiStudioModal();
  if (keep !== 'tools') closeToolsWorkspaceModal();
  if (keep !== 'search') closeUnifiedSearchModal();
  if (keep !== 'harpa') closeHarpaModal();

  if (!keep) {
    clearWorkspaceTopbarOwner();
  }

  if (!keep || !MODAL_ROOT_WORKSPACES.has(keep)) {
    const root = document.getElementById('modal-root');
    if (root) root.classList.remove('is-ws-docked');
  }
}

function getCurrentSelectionContext() {
  const st = store.getState();
  const ws = currentWorkspace || store.getActiveMode() || 'bible';

  if (ws === 'commentary') {
    const cmt = store.getActiveCommentary();
    return {
      book: st.book || 1,
      chapter: st.chapter || 1,
      verse: st.verse || 1,
      refLabel: formatReference(st.book || 1, st.chapter || 1, st.verse || 1),
      sourceLabel: getPreferredModuleLabel(cmt, 'Comentário', 'commentary')
    };
  }

  if (ws === 'dictionary') {
    const dict = store.getActiveDictionary();
    const term = getActiveDictionaryTerm();
    return {
      book: st.book || 1,
      chapter: st.chapter || 1,
      verse: st.verse || 1,
      refLabel: term || 'Dicionário',
      sourceLabel: getPreferredModuleLabel(dict, 'Dicionário', 'dictionary')
    };
  }

  const bible = store.getActiveBible();
  const meta = WORKSPACE_META[ws];
  return {
    book: st.book || 1,
    chapter: st.chapter || 1,
    verse: st.verse || 1,
    refLabel: ws === 'bible'
      ? formatReference(st.book || 1, st.chapter || 1, st.verse || 1)
      : ((meta && meta.label) || 'Go Bible'),
    sourceLabel: ws === 'bible'
      ? getPreferredModuleLabel(bible, 'Bíblia', 'bible')
      : ''
  };
}

function openSettingsSafe(opts = {}) {
  closeTransientUi();
  closeAiQuickAssistant();
  if (MODAL_ROOT_WORKSPACES.has(currentWorkspace)) {
    closeAllDockedWorkspaces();
    markActiveWorkspace(store.getActiveMode());
    syncModeChrome();
  } else {
    document.getElementById('modal-root')?.classList.remove('is-ws-docked');
  }
  openSettingsModal(opts);
  registerModalRootPanelTab({
    id: 'panel:settings',
    title: 'Configurações',
    subtitle: 'Fontes, IA e Dados',
    icon: 'settings',
    onReopen: () => openSettingsSafe(opts)
  });
}

function openDownloadInboxDialog() {
  closeTransientUi();
  runDownloadInboxCheck({
    manual: true,
    onSourcesUpdated: handleInboxSourcesUpdated,
    onPeopleUpdated: handleInboxPeopleUpdated,
    onMaculaUpdated: handleInboxMaculaUpdated
  }).catch(() => {});
}

function openMaculaPanelDialog({
  book = 0,
  chapter = 0,
  verse = 0,
  initialTab = 'interlinear'
} = {}) {
  closeTransientUi();
  const st = store.getState();
  const targetBook = Number(book) || st.book || 1;
  const targetChapter = Number(chapter) || st.chapter || 1;
  const targetVerse = Number(verse) || st.verse || 1;

  openMaculaVersePanel({
    book: targetBook,
    chapter: targetChapter,
    verse: targetVerse,
    initialTab,
    onLookupDictionary: (term, opts) => openTermInDictionary(term, {
      ...(opts || {}),
      originVerse: targetVerse
    }),
    onNavigateVerse: (parsed) => {
      if (!parsed || !parsed.book) return;
      openBibleFromApp(parsed);
    },
    onAskAiWithGrounding: (prompt) => {
      openGeminiAiDialog({
        initialPrompt: prompt,
        autoSend: true,
        restoreMemory: false
      });
    },
    onOpenInboxSetup: () => openDownloadInboxDialog()
  });

  registerMaculaPanelTab({
    book: targetBook,
    chapter: targetChapter,
    verse: targetVerse,
    onReopen: () => openMaculaPanelDialog({
      book: targetBook,
      chapter: targetChapter,
      verse: targetVerse,
      initialTab
    })
  });
}

function openQuickAiDialog({ initialTab = '' } = {}) {
  closeTransientUi();
  openAiQuickAssistant({
    workspaceHint: currentWorkspace,
    initialTab,
    onOpenFullAi: () => {
      closeModal();
      openGeminiAiDialog({ restoreMemory: true });
    },
    onOpenSettings: (opts) => openSettingsSafe(opts || { initialTab: 'gemini' }),
    onToast: showToast
  });
  registerQuickAiPanelTab({
    onReopen: () => openQuickAiDialog({ initialTab })
  });
}

function syncJumpBackButton() {
  const top = jumpHistory.length ? jumpHistory[jumpHistory.length - 1] : null;
  updateBibleBackButton({
    visible: Boolean(top),
    label: top ? top.label : '',
    onBack: () => {
      goBackFromBibleJump();
    },
    onDismiss: () => {
      jumpHistory.length = 0;
    }
  });
}

function pushCurrentBibleJumpOrigin(originVerse = 0) {
  const curState = store.getState();
  const curBible = store.getActiveBible();
  const scrollBox = document.getElementById('reader-scroll');
  const verseNum = Number(originVerse) || curState.verse || 0;

  jumpHistory.push({
    mode: 'bible',
    modulePath: curBible ? curBible.path : '',
    book: curState.book,
    chapter: curState.chapter,
    verse: verseNum,
    scrollTop: scrollBox ? scrollBox.scrollTop : 0,
    label: verseNum
      ? formatReference(curState.book, curState.chapter, verseNum)
      : formatReference(curState.book, curState.chapter)
  });

  if (jumpHistory.length > 25) {
    jumpHistory.shift();
  }
}

function highlightAndScrollToVerse(verseNum, smooth = true) {
  const container = document.getElementById('reader-content');
  if (!container) return false;
  const targetEl = container.querySelector(`.verse-item[data-verse="${Number(verseNum)}"]`);
  if (!targetEl) return false;

  container.querySelectorAll('.verse-item.is-selected, .verse-item.is-jump-target').forEach((el) => {
    el.classList.remove('is-selected', 'is-jump-target');
  });

  targetEl.classList.add('is-selected', 'is-jump-target');
  targetEl.scrollIntoView({
    behavior: smooth ? 'smooth' : 'auto',
    block: 'center'
  });
  return true;
}

function updateCommentaryChrome(meta = {}) {
  const st = store.getState();
  const active = meta.activeModule !== undefined ? meta.activeModule : store.getActiveCommentary();
  const book = meta.book || st.book || 1;
  const chapter = meta.chapter || st.chapter || 1;
  const verse = meta.verse || st.verse || 1;
  const refShort = meta.refShort || formatCompactRef(book, chapter, verse);

  const cmtLabel = document.getElementById('label-active-cmt');
  const refLabel = document.getElementById('label-active-cmt-ref');
  const topPrevSec = document.getElementById('btn-top-prev-cmt-sec');
  const topNextSec = document.getElementById('btn-top-next-cmt-sec');

  if (cmtLabel) {
    cmtLabel.textContent = getPreferredModuleLabel(active, 'Sem Comentário', 'commentary');
  }
  if (refLabel) {
    refLabel.textContent = refShort;
  }
  if (topPrevSec) topPrevSec.disabled = !active;
  if (topNextSec) topNextSec.disabled = !active;
  refreshWorkspaceTabSubtitle('commentary');
}

function updateDictionaryChrome(meta = {}) {
  const active = meta.activeModule || store.getActiveDictionary();
  const isWiki = isWikipediaModule(active);
  const dictLabel = document.getElementById('label-active-dict');
  const entryLabel = document.getElementById('label-active-entry');
  const topPrevEntry = document.getElementById('btn-top-prev-entry');
  const topNextEntry = document.getElementById('btn-top-next-entry');

  if (dictLabel) {
    dictLabel.textContent = getPreferredModuleLabel(active, 'Sem Dicionário', 'dictionary');
  }
  if (entryLabel) {
    // Caixa superior = palavra aberta; "Termos" só sem verbete aberto.
    // Chamadas só com {activeModule} não apagam o verbete atual.
    const openWord = String(meta.entryWord || '').trim()
      || String((meta.currentEntry && meta.currentEntry.word) || '').trim()
      || String(((getDictionaryViewState() || {}).currentEntry || {}).word || '').trim();
    entryLabel.textContent = openWord || (isWiki ? 'Pesquisar' : (active ? 'Termos' : '—'));
  }
  if (topPrevEntry) topPrevEntry.disabled = !active;
  if (topNextEntry) topNextEntry.disabled = !active;
  refreshWorkspaceTabSubtitle('dictionary');
}

function syncModeChrome() {
  const ws = currentWorkspace || store.getActiveMode() || 'bible';
  const isBible = ws === 'bible';
  const isCmt = ws === 'commentary';
  const isDict = ws === 'dictionary';
  const isDockedWs = !READER_WORKSPACES.has(ws);

  closeTransientUi();

  document.getElementById('strip-bible')?.classList.toggle('hidden', !isBible);
  document.getElementById('strip-commentary')?.classList.toggle('hidden', !isCmt);
  document.getElementById('strip-dict')?.classList.toggle('hidden', !isDict);
  document.getElementById('strip-workspace')?.classList.toggle('hidden', !isDockedWs);

  const meta = WORKSPACE_META[ws] || WORKSPACE_META.bible;
  const badge = document.getElementById('main-mode-badge');
  if (badge) {
    badge.className = 'ms-res-badge';
    badge.innerHTML = renderUiIcon(meta.icon, { size: 17 });
  }

  if (isDockedWs) {
    ensureWorkspaceTopbarDefault(ws, meta.label);
  } else if (isDict) {
    clearWorkspaceTopbarOwner();
    updateDictionaryChrome(getDictionaryViewState());
  } else if (isCmt) {
    clearWorkspaceTopbarOwner();
    updateCommentaryChrome(getCommentaryViewState());
  } else {
    clearWorkspaceTopbarOwner();
  }
}

async function enterReaderWorkspace(targetMode, { resetScroll = false } = {}) {
  const next = READER_WORKSPACES.has(targetMode) ? targetMode : 'bible';
  saveCurrentReaderScroll();
  closeAllDockedWorkspaces();

  markActiveWorkspace(next);

  if (next === 'dictionary') {
    // Abertura no recurso escolhido pelo usuário (padrão: Aulete se
    // instalado) — nunca na Wikipédia por defeito de carga parcial.
    const openingDict = store.applyDictionaryOpeningDefault();
    const dState = getDictionaryViewState() || {};
    if (openingDict && dState.activeModulePath !== openingDict.path) {
      await setActiveDictionaryModule(openingDict.path, {
        keepTerm: true,
        render: false
      });
    }
  }

  if (store.getActiveMode() !== next) {
    suppressModeAutoLoad = true;
    store.setActiveMode(next);
    suppressModeAutoLoad = false;
  }

  syncModeChrome();
  await renderActiveMode({ resetScroll });
}

async function syncDictionariesFromStore(baseModules = null) {
  if (isSyncingInternalDicts) return;
  isSyncingInternalDicts = true;

  try {
    const internalDicts = await discoverInternalDictionaryModules(baseModules).catch(() => []);

    if (internalDicts.length && typeof store.setModulesOnly === 'function') {
      const currentDicts = store.getDictionaries().filter((m) => !isWikipediaModule(m));
      const currentDictPaths = new Set(currentDicts.map((m) => m.path));
      const missingInternal = internalDicts.filter((m) => m && m.path && !currentDictPaths.has(m.path));

      if (missingInternal.length) {
        const baseList = Array.isArray(baseModules)
          ? baseModules.filter((m) => m && !m.isInternalDictionary && !isWikipediaModule(m))
          : [
              ...store.getBibles(),
              ...store.getCommentaries(),
              ...currentDicts.filter((m) => m && !m.isInternalDictionary)
            ];

        const externalDictPaths = new Set(
          baseList
            .filter((m) => m && m.resourceKind === 'dictionary')
            .map((m) => m.path)
        );
        const toInject = internalDicts.filter((m) => m && m.path && !externalDictPaths.has(m.path));

        if (toInject.length) {
          suppressSourcesUpdated = true;
          try {
            store.setModulesOnly([...baseList, ...toInject]);
          } finally {
            suppressSourcesUpdated = false;
          }
        }
      }
    }

    const allDicts = store.getDictionaries();
    syncDictionaryModules(allDicts);
    const activeDict = store.getActiveDictionary();
    const dState = getDictionaryViewState();
    if (activeDict && dState.activeModulePath !== activeDict.path) {
      setActiveDictionaryModule(activeDict.path, { keepTerm: false, render: false });
    }
    updateDictionaryChrome({ activeModule: activeDict });
  } finally {
    isSyncingInternalDicts = false;
  }
}

async function openEventsForPlaceTarget({ placeName = '', lat = null, lng = null } = {}) {
  const cleanName = String(placeName || '').trim();
  const curState = store.getState();

  try {
    await ensureBiblePlacesLoaded();
    const matched = cleanName ? findPlaceByName(cleanName) : null;
    const placeObj = matched || {
      name: cleanName || 'Local',
      lat: Number.isFinite(Number(lat)) ? Number(lat) : null,
      lng: Number.isFinite(Number(lng)) ? Number(lng) : null
    };

    const evRes = await getEventsForPlace(placeObj, { limit: 60 }).catch(() => ({ events: [], total: 0 }));
    const evList = Array.isArray(evRes && evRes.events) ? evRes.events : [];

    if (evList.length) {
      if (cleanName) {
        showToast(`${evList.length} ${evList.length === 1 ? 'evento ligado' : 'eventos ligados'} a ${placeObj.name || cleanName}`);
      }
      openEventsDialog({
        book: curState.book,
        chapter: curState.chapter,
        verse: curState.verse || 0,
        eventsList: evList,
        initialEventId: evList.length === 1 ? evList[0].id : 0
      });
      return;
    }
  } catch (err) {
    appLogger.warn('PLACE_EVENTS', `Falha ao buscar eventos para "${cleanName}"`, err);
  }

  if (cleanName) {
    showToast(`Nenhum evento específico encontrado para "${cleanName}"; abrindo linha do tempo.`);
  }
  openEventsDialog({ initialMode: 'timeline', restoreMemory: true });
}

function openLibraryDialog({ restoreMemory = true, initialBook = null } = {}) {
  saveCurrentReaderScroll();
  closeTransientUi();
  closeAllDockedWorkspaces({ keep: 'library' });

  markActiveWorkspace('library');
  syncModeChrome();

  openLibraryModal({
    docked: true,
    restoreMemory,
    initialBook,
    onNavigateBible: (parsed) => {
      if (!parsed || !parsed.book) return;
      openBibleFromApp(parsed);
    },
    onToast: showToast
  });
}

function openExegesisDialog({
  initialTab = '',
  restoreMemory = false,
  book = 0,
  chapter = 0,
  verse = 0,
  xrefsPayload = null,
  transient = false
} = {}) {
  saveCurrentReaderScroll();
  closeTransientUi();
  closeAllDockedWorkspaces({ keep: 'exegesis' });

  markActiveWorkspace('exegesis');
  syncModeChrome();

  const shouldRestore = restoreMemory || !initialTab;

  openExegesisModal({
    initialTab,
    docked: true,
    restoreMemory: shouldRestore,
    book,
    chapter,
    verse,
    xrefsPayload,
    transient
  });
}
function openMapsDialog(
  markerInfo = null,
  initialPlace = null,
  { initialDrawer = '', initialRouteId = '', restoreMemory = false } = {}
) {
  saveCurrentReaderScroll();
  closeTransientUi();
  closeAllDockedWorkspaces({ keep: 'maps' });

  markActiveWorkspace('maps');
  syncModeChrome();

  const curState = store.getState();
  const targetBook = (markerInfo && Number(markerInfo.book)) || curState.book || 0;
  const targetChapter = (markerInfo && Number(markerInfo.chapter)) || curState.chapter || 0;
  const targetVerse = (markerInfo && Number(markerInfo.verse)) || curState.verse || 0;
  const shouldRestore = restoreMemory || (!markerInfo && !initialPlace && !initialDrawer && !initialRouteId);

  openMapViewerModal({
    markerInfo,
    initialPlace,
    initialDrawer,
    initialRouteId,
    docked: true,
    restoreMemory: shouldRestore,
    onMapsDirectoryChanged: () => {
      if (store.getActiveMode() === 'bible') {
        renderReader({ resetScroll: false });
      }
    },
    onOpenPhotos: (payload) => {
      openPhotosDialog({ ...(payload || {}), restoreMemory: false });
    },
    onOpenPerson: ({ personId = 0 } = {}) => {
      if (!personId) return;
      openPeopleDialog({
        book: targetBook,
        chapter: targetChapter,
        verse: targetVerse,
        initialPersonId: personId,
        initialMode: 'family'
      });
    },
    onOpenEvent: ({ eventId = 0 } = {}) => {
      if (!eventId) return;
      openEventsDialog({
        book: targetBook,
        chapter: targetChapter,
        verse: targetVerse,
        initialEventId: eventId
      });
    },
    onOpenPlaceEvents: (payload) => {
      openEventsForPlaceTarget(payload);
    },
    onNavigateBible: (parsed) => {
      if (!parsed || !parsed.book) return;
      openBibleFromApp(parsed);
    }
  });
}

function openPhotosDialog({
  markerInfo = null,
  initialPlace = null,
  initialQuery = '',
  initialTab = '',
  initialPlateId = '',
  restoreMemory = false
} = {}) {
  saveCurrentReaderScroll();
  closeTransientUi();
  closeAllDockedWorkspaces({ keep: 'photos' });

  markActiveWorkspace('photos');
  syncModeChrome();

  const shouldRestore = restoreMemory || (!markerInfo && !initialPlace && !initialQuery && !initialTab && !initialPlateId);

  openPhotoViewerModal({
    markerInfo,
    initialPlace,
    initialQuery,
    initialTab,
    initialPlateId,
    docked: true,
    restoreMemory: shouldRestore,
    onDirectoryChanged: () => {
      if (store.getActiveMode() === 'bible') {
        renderReader({ resetScroll: false });
      }
    },
    onBackToMap: () => {
      openMapsDialog(markerInfo, initialPlace, { restoreMemory: !markerInfo && !initialPlace });
    },
    onOpenMapPlace: (payload) => {
      if (!payload) {
        openMapsDialog(null, null, { restoreMemory: true });
        return;
      }
      openPersonPlaceTarget({
        name: payload.name || '',
        lat: payload.lat ?? null,
        lon: payload.lng ?? payload.lon ?? null
      });
    },
    onOpenMapRoute: (routeId) => {
      openMapsDialog(null, null, {
        initialDrawer: 'routes',
        initialRouteId: routeId || ''
      });
    },
    onOpenBibleRef: (parsed) => {
      if (!parsed || !parsed.book) return;
      openBibleFromApp(parsed);
    },
    onOpenEvents: (payload) => {
      openEventsForPlaceTarget(payload);
    }
  });
}

async function openPersonPlaceTarget({
  name = '',
  originalName = '',
  lat = null,
  lon = null,
  personName = '',
  relationKind = 'Local'
} = {}) {
  const cleanName = String(name || '').trim();
  const cleanOrig = String(originalName || '').trim();
  if (!cleanName && !cleanOrig) return;

  const hasDirectCoords =
    lat !== null && lon !== null &&
    Number.isFinite(Number(lat)) && Number.isFinite(Number(lon));

  try {
    await ensureBiblePlacesLoaded();
    const gazetteerPlace =
      (cleanName ? findPlaceByName(cleanName) : null) ||
      (cleanOrig ? findPlaceByName(cleanOrig) : null);

    if (gazetteerPlace) {
      const gazHasCoords =
        Number.isFinite(Number(gazetteerPlace.lat)) &&
        Number.isFinite(Number(gazetteerPlace.lng ?? gazetteerPlace.lon));
      const targetPlace = !gazHasCoords && hasDirectCoords
        ? { ...gazetteerPlace, lat: Number(lat), lng: Number(lon), lon: Number(lon) }
        : gazetteerPlace;

      if (personName) {
        showToast(`${relationKind} de ${personName}: ${targetPlace.name || cleanName || cleanOrig}`);
      }
      openMapsDialog(null, targetPlace);
      return;
    }
  } catch (err) {
    appLogger.warn('PEOPLE_PLACE', `Falha ao localizar "${cleanName || cleanOrig}" no gazetteer`, err);
  }

  if (hasDirectCoords) {
    const directPlace = {
      name: cleanName || cleanOrig,
      originalName: cleanOrig || cleanName,
      nameEn: cleanOrig || cleanName,
      enName: cleanOrig || cleanName,
      lat: Number(lat),
      lng: Number(lon),
      lon: Number(lon)
    };
    if (personName) {
      showToast(`${relationKind} de ${personName}: ${directPlace.name}`);
    }
    openMapsDialog(null, directPlace);
    return;
  }

  showToast(`Local "${cleanName || cleanOrig}" sem coordenada exata; abrindo atlas de mapas.`);
  openMapsDialog(null, null, { restoreMemory: true });
}

function handleTapUnlinkedWord({
  book = 0,
  chapter = 0,
  verse = 0,
  wordInfo = null,
  verseText = '',
  bibleLabel = ''
} = {}) {
  if (!wordInfo || !wordInfo.word) return;
  closeShellPopover();
  closeVerseActionsMenu();

  openWordActionPopover({
    wordInfo,
    book,
    chapter,
    verse,
    verseText,
    bibleLabel,
    onLookupDictionary: (term, opts) => {
      openDictionaryFromApp((opts && opts.cleanTerm) || term, {});
    },
    onSearchAllDictionaries: (term) => {
      openUnifiedSearchDialog({
        kind: 'dictionary',
        initialQuery: term,
        autoRun: true,
        searchAll: true
      });
    },
    onSearchBible: (term) => {
      openUnifiedSearchDialog({
        kind: 'bible',
        initialQuery: term,
        autoRun: true
      });
    },
    onSearchCommentaries: (term) => {
      openUnifiedSearchDialog({
        kind: 'commentary',
        initialQuery: term,
        autoRun: true
      });
    },
    onLookupStrong: (code) => {
      openDictionaryFromApp(code, { moduleHint: 'strong' });
    },
    onLookupMorph: (code) => {
      openDictionaryFromApp(code, { moduleHint: 'morph' });
    },
    onCopySuccess: (msg) => {
      showToast(msg);
    },
    resolveContextLinks: (info) => resolveWordContextLinks(info),
    onOpenPerson: (person) => {
      if (!person || !person.id) return;
      openPeopleDialog({
        book,
        chapter,
        verse,
        initialPersonId: person.id,
        initialMode: 'family'
      });
    },
    onOpenPlace: (place) => {
      if (!place) return;
      openMapsDialog(null, place);
    }
  });
}

function openShebanqFreqDialog(payload = {}) {
  closeTransientUi();
  const originVerse = Number(payload && payload.originVerse) || store.getState().verse || 0;

  openShebanqFreqModal({
    ...(payload || {}),
    originVerse,
    onOpenDictionaryEntry: ({ modulePath = '', word = '' } = {}) => {
      if (!word) return;
      openDictionaryFromApp(word, { modulePath });
    },
    onSearchBible: (query) => {
      if (!query) return;
      openUnifiedSearchDialog({
        kind: 'bible',
        initialQuery: query,
        autoRun: true
      });
    }
  });

  registerModalRootPanelTab({
    id: 'panel:shebanq',
    title: 'Frequência no Original',
    subtitle: String((payload && (payload.lemma || payload.surface)) || ''),
    icon: 'search',
    onReopen: () => openShebanqFreqDialog(payload)
  });
}

function openPeopleDialog({
  book = 0,
  chapter = 0,
  verse = 0,
  peopleList = [],
  initialPersonId = 0,
  initialMode = '',
  initialGroupIndex = -1,
  restoreMemory = false
} = {}) {
  saveCurrentReaderScroll();
  closeTransientUi();
  closeAllDockedWorkspaces({ keep: 'people' });

  markActiveWorkspace('people');
  syncModeChrome();

  const parsedGroupIdx =
    initialGroupIndex !== undefined && initialGroupIndex !== null && initialGroupIndex !== ''
      ? Number(initialGroupIndex)
      : -1;
  const hasExplicit = Boolean(
    Number(initialPersonId) > 0 ||
    (Array.isArray(peopleList) && peopleList.length > 0) ||
    (Number.isInteger(parsedGroupIdx) && parsedGroupIdx >= 0) ||
    Boolean(initialMode)
  );
  const shouldRestore = restoreMemory || !hasExplicit;

  openPeopleTreeModal({
    book,
    chapter,
    verse,
    peopleList,
    initialPersonId,
    initialMode,
    initialGroupIndex,
    docked: true,
    restoreMemory: shouldRestore,
    onNavigateBible: (parsed) => {
      openBibleFromApp(parsed);
    },
    onLookupDictionary: (term, opts) => {
      const cands = buildPersonDictionaryCandidates(
        term,
        (opts && opts.fallbackTerms) || [],
        (opts && opts.originalName) || ''
      );
      openDictionaryFromApp(cands[0] || term, { moduleHint: 'person' });
    },
    onOpenPlace: (payload) => {
      openPersonPlaceTarget(payload);
    },
    onOpenSources: () => openSettingsSafe({
      initialTab: 'sources',
      initialKind: 'people'
    })
  });
}

async function openEventPersonTarget({ name = '', originalName = '', originVerse = 0 } = {}) {
  const cleanName = String(name || '').trim();
  const cleanOrig = String(originalName || '').trim();
  const primaryQuery = cleanOrig || cleanName;
  if (!primaryQuery) return;

  try {
    let hits = await searchPeople(primaryQuery, 20);
    if ((!hits || !hits.length) && cleanName && cleanName !== primaryQuery) {
      hits = await searchPeople(cleanName, 20);
    }

    if (Array.isArray(hits) && hits.length) {
      const normName = normalizeAscii(cleanName);
      const normOrig = normalizeAscii(cleanOrig);
      const best =
        hits.find((p) => normOrig && normalizeAscii(p.originalName) === normOrig) ||
        hits.find((p) => normName && normalizeAscii(p.name) === normName) ||
        hits.find((p) => Array.isArray(p.alsoCalled) && p.alsoCalled.some(
          (al) => (normName && normalizeAscii(al.name) === normName) ||
            (normOrig && normalizeAscii(al.originalName) === normOrig)
        )) ||
        hits[0];

      if (best && best.id > 0) {
        const curState = store.getState();
        openPeopleDialog({
          book: curState.book,
          chapter: curState.chapter,
          verse: originVerse || curState.verse || 0,
          initialPersonId: best.id,
          initialMode: 'family'
        });
        return;
      }
    }
  } catch (err) {
    appLogger.warn('EVENTS_PERSON', `Falha ao localizar "${primaryQuery}" na genealogia`, err);
  }

  openDictionaryFromApp(cleanName || cleanOrig, { moduleHint: 'person' });
}

async function openEventPlaceTarget({ name = '', originalName = '' } = {}) {
  const cleanName = String(name || '').trim();
  const cleanOrig = String(originalName || '').trim();
  if (!cleanName && !cleanOrig) return;

  try {
    await ensureBiblePlacesLoaded();
    const place =
      (cleanName ? findPlaceByName(cleanName) : null) ||
      (cleanOrig ? findPlaceByName(cleanOrig) : null);

    if (place) {
      openMapsDialog(null, place);
      return;
    }
  } catch (err) {
    appLogger.warn('EVENTS_PLACE', `Falha ao localizar "${cleanName || cleanOrig}" no mapa`, err);
  }

  showToast(`Local "${cleanName || cleanOrig}" sem coordenada exata; abrindo atlas de mapas.`);
  openMapsDialog(null, null, { restoreMemory: true });
}

function openEventsDialog({
  book = 0,
  chapter = 0,
  verse = 0,
  eventsList = [],
  initialEventId = 0,
  initialMode = '',
  restoreMemory = false
} = {}) {
  saveCurrentReaderScroll();
  closeTransientUi();
  closeAllDockedWorkspaces({ keep: 'timeline' });

  markActiveWorkspace('timeline');
  syncModeChrome();

  const hasExplicit = Boolean(Number(initialEventId) > 0 || (Array.isArray(eventsList) && eventsList.length > 0));
  const shouldRestore = restoreMemory || !hasExplicit;

  openEventsTimelineModal({
    book,
    chapter,
    verse,
    eventsList,
    initialEventId,
    initialMode,
    docked: true,
    restoreMemory: shouldRestore,
    onNavigateBible: (parsed) => {
      openBibleFromApp(parsed);
    },
    onOpenPerson: (payload) => {
      openEventPersonTarget(payload);
    },
    onOpenPlace: (payload) => {
      openEventPlaceTarget(payload);
    }
  });
}

function openVisualStudioDialog({
  initialTab = '',
  initialScopeType = '',
  initialBook = 0,
  initialChapter = 0,
  initialVerse = 0,
  initialSacrificesSection = '',
  initialFundacaoMode = '',
  initialPeoplePlaces = null,
  initialGroupId = '',
  restoreMemory = false
} = {}) {
  saveCurrentReaderScroll();
  closeTransientUi();
  closeAllDockedWorkspaces({ keep: 'visual_studio' });

  markActiveWorkspace('visual_studio');
  syncModeChrome();

  const hasExplicit = Boolean(initialTab || initialScopeType || Number(initialBook) > 0 || Number(initialChapter) > 0 || Number(initialVerse) > 0);
  const shouldRestore = restoreMemory || !hasExplicit;

  openVisualStudioModal({
    initialTab,
    initialScopeType,
    initialBook: Number(initialBook) || 0,
    initialChapter: Number(initialChapter) || 0,
    initialVerse: Number(initialVerse) || 0,
    initialSacrificesSection,
    initialFundacaoMode,
    initialPeoplePlaces,
    initialGroupId,
    docked: true,
    restoreMemory: shouldRestore,
    onNavigateVerse: ({ book, chapter, verse }) => {
      if (!book || !chapter) return;
      openBibleFromApp({ book, chapter, verse: verse || 1 });
    },
    onLookupDictionary: (term, opts) => {
      openDictionaryFromApp(term, opts || {});
    },
    onAskAiWithGrounding: (prompt) => {
      openGeminiAiDialog({ initialPrompt: prompt, autoSend: true, restoreMemory: false });
    },
    onOpenDownloadInbox: () => openDownloadInboxDialog()
  });
}

// Sacrifícios mora no Estúdio Visual (decisão do Fabio em 16/12/2026):
// todas as entradas antigas (etiqueta, evento, restauração, estado salvo)
// abrem a aba Sacrifícios de lá, com a passagem preservada.
function openSacrificesDialog({
  book = 0,
  chapter = 0,
  verse = 0,
  initialTab = '',
  restoreMemory = false
} = {}) {
  const st = store.getState();
  openVisualStudioDialog({
    initialTab: 'sacrifices',
    initialBook: Number(book) || st.book || 0,
    initialChapter: Number(chapter) || st.chapter || 0,
    initialVerse: Number(verse) || st.verse || 0,
    initialSacrificesSection: initialTab || '',
    restoreMemory: false
  });
}

function openHarpaDialog({ restoreMemory = true } = {}) {
  saveCurrentReaderScroll();
  closeTransientUi();
  closeAllDockedWorkspaces({ keep: 'harpa' });
  markActiveWorkspace('harpa');
  syncModeChrome();
  openHarpaModal({ restoreMemory });
}

function openGeminiAiDialog({
  initialPrompt = '',
  initialMode = '',
  autoSend = false,
  restoreMemory = true
} = {}) {
  saveCurrentReaderScroll();
  closeTransientUi();
  closeAllDockedWorkspaces({ keep: 'gemini_ai' });

  markActiveWorkspace('gemini_ai');
  syncModeChrome();

  openGeminiStudioModal({
    initialPrompt,
    initialMode,
    autoSend: Boolean(autoSend),
    docked: true,
    restoreMemory,
    onNavigateVerse: ({ book, chapter, verse }) => {
      if (!book || !chapter) return;
      openBibleFromApp({ book, chapter, verse: verse || 1 });
    },
    onOpenSettings: (opts) => openSettingsSafe(opts || { initialTab: 'gemini' }),
    onToast: showToast
  });
}

function openToolsDialog({
  initialTab = '',
  initialFilePath = '',
  initialMeta = null,
  restoreMemory = true
} = {}) {
  saveCurrentReaderScroll();
  closeTransientUi();
  closeAllDockedWorkspaces({ keep: 'tools' });

  markActiveWorkspace('tools');
  syncModeChrome();

  const hasExplicit = Boolean(initialTab || initialFilePath);
  const shouldRestore = restoreMemory && !hasExplicit;

  openToolsWorkspaceModal({
    initialTab,
    initialFilePath,
    initialMeta,
    restoreMemory: shouldRestore,
    onToast: showToast
  });
}

// Referências é aplicação da Exegese (Fabio, 18/12/2026): tocar na
// etiqueta do versículo (ou no item do menu ⋮) vai direto para lá,
// com a lista completa em ranking/conexões — sem tela intermediária
// "Abrir painel completo", sem popup e sem aba de painel solta.
function openXrefsDialog({
  book = 0,
  chapter = 0,
  verse = 0,
  xrefsList = null,
  originText = '',
  originBibleLabel = ''
} = {}) {
  const st = store.getState();
  const targetBook = Number(book) || st.book || 1;
  const targetChapter = Number(chapter) || st.chapter || 1;
  const targetVerse = Number(verse) || st.verse || 1;

  openExegesisDialog({
    initialTab: 'referencias',
    restoreMemory: true,
    book: targetBook,
    chapter: targetChapter,
    verse: targetVerse,
    xrefsPayload: {
      book: targetBook,
      chapter: targetChapter,
      verse: targetVerse,
      xrefsList,
      originText,
      originBibleLabel
    }
  });
}

function openCommentaryPickerFrom(anchorEl = null) {
  const st = store.getState();
  const targetAnchor = anchorEl || document.getElementById('btn-cmt-picker');
  openModuleDropdown({
    kind: 'commentary',
    anchorEl: targetAnchor,
    passage: {
      book: st.book || 1,
      chapter: st.chapter || 1,
      verse: st.verse || 1
    },
    onSelect: (path) => {
      recordRecentModule('commentary', path);
      store.setActiveCommentary(path);
    },
    onOpenSources: () => openSettingsSafe({ initialTab: 'sources', initialKind: 'commentary' })
  });
}

async function openCommentaryFromSearch({
  modulePath = '',
  book = 1,
  chapter = 1,
  verse = 1,
  fromVerse = 0,
  toVerse = 0,
  scopeKind = 'verse'
} = {}) {
  saveCurrentReaderScroll();
  closeAllDockedWorkspaces();

  if (store.getActiveMode() === 'bible') {
    pushCurrentBibleJumpOrigin(store.getState().verse || 0);
  }

  const isIntro = scopeKind === 'bookIntro' || Number(chapter) <= 0;
  const safeBook = Number(book) > 0 ? Number(book) : 1;
  const safeChapter = isIntro ? 1 : (Number(chapter) > 0 ? Number(chapter) : 1);
  const safeVerse = isIntro ? 1 : (Number(verse) > 0 ? Number(verse) : (Number(fromVerse) > 0 ? Number(fromVerse) : 1));

  markActiveWorkspace('commentary');
  if (store.getActiveMode() !== 'commentary') {
    suppressModeAutoLoad = true;
    store.setActiveMode('commentary');
    suppressModeAutoLoad = false;
  }

  if (modulePath) {
    recordRecentModule('commentary', modulePath);
    store.setActiveCommentary(modulePath, { silent: true });
  }

  suppressLocationAutoLoad = true;
  store.setLocation(safeBook, safeChapter, safeVerse);
  suppressLocationAutoLoad = false;

  markCommentarySynced(safeBook, safeChapter, safeVerse);
  setWorkspaceScroll('commentary', 0);

  syncModeChrome();
  await renderCommentaryView({
    resetScroll: true,
    showIntro: isIntro,
    explicitSection: isIntro
      ? null
      : {
          book: safeBook,
          chapter: safeChapter,
          fromVerse: Number(fromVerse) || 0,
          toVerse: Number(toVerse) || 0
        }
  });
  syncJumpBackButton();
}

async function openDictionaryFromSearch({ modulePath = '', word = '', moduleHint = '' } = {}) {
  if (!word) return;
  saveCurrentReaderScroll();
  closeAllDockedWorkspaces();

  if (store.getActiveMode() === 'bible') {
    pushCurrentBibleJumpOrigin(store.getState().verse || 0);
  }

  markActiveWorkspace('dictionary');
  if (store.getActiveMode() !== 'dictionary') {
    suppressModeAutoLoad = true;
    store.setActiveMode('dictionary');
    suppressModeAutoLoad = false;
  }

  if (modulePath) {
    recordRecentModule('dictionary', modulePath);
    store.setActiveDictionary(modulePath, { silent: true });
  }

  syncModeChrome();
  await openDictionaryEntry(word, {
    modulePath: modulePath || '',
    moduleHint: moduleHint || '',
    pushHistory: true,
    fallbackAll: !modulePath,
    directWord: true
  });
  patchWorkspaceState('dictionary', {
    lastWord: word,
    lastModulePath: modulePath || (store.getActiveDictionary()?.path || '')
  });
  setWorkspaceScroll('dictionary', 0);
  syncJumpBackButton();
}

function openUnifiedSearchDialog({
  kind = '',
  initialQuery = '',
  autoRun = false,
  searchAll = false,
  restoreMemory = false
} = {}) {
  saveCurrentReaderScroll();
  closeTransientUi();
  closeAllDockedWorkspaces({ keep: 'search' });

  markActiveWorkspace('search');
  syncModeChrome();

  const shouldRestore = restoreMemory || (!initialQuery && !autoRun);

  openUnifiedSearchModal({
    initialKind: kind,
    initialQuery,
    autoRun,
    searchAll,
    docked: true,
    restoreMemory: shouldRestore,
    onNavigateVerse: ({ modulePath, book, chapter, verse }) => {
      navigateToBibleReference(
        { book, chapter, verse, preferredModulePath: modulePath || '' },
        { recordHistory: true }
      );
    },
    onNavigateCommentary: (payload) => {
      openCommentaryFromSearch(payload);
    },
    onNavigateDictionary: (payload) => {
      openDictionaryFromSearch(payload);
    },
    onOpenSources: (targetKind) => openSettingsSafe({
      initialTab: 'sources',
      initialKind: targetKind || store.getActiveMode()
    }),
    onOpenLogs: () => openSettingsSafe({ initialTab: 'system' })
  });
}

function handleOpenCompanionGroup({ group, refLabel }) {
  if (!group || !group.module || !Array.isArray(group.entries) || !group.entries.length) {
    return;
  }

  if (group.entries.length === 1) {
    openDictionaryFromApp(group.entries[0], { modulePath: group.module.path });
    return;
  }

  closeTransientUi();
  const modal = openModalShell({ title: `${group.label} — ${refLabel}` });
  if (!modal || !modal.body) return;

  modal.body.innerHTML =
    '<div class="cmp-modal-list">' +
      group.entries.map((entry, idx) => (
        `<button type="button" class="cmp-modal-item" data-cmp-entry-idx="${idx}">` +
          `<span>${escapeHtml(entry)}</span>` +
          '<span class="cmp-modal-arrow">&rsaquo;</span>' +
        '</button>'
      )).join('') +
    '</div>';

  modal.body.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-cmp-entry-idx]');
    if (!btn) return;
    const idx = Number(btn.getAttribute('data-cmp-entry-idx'));
    const chosen = group.entries[idx];
    if (!chosen) return;
    closeModal();
    openDictionaryFromApp(chosen, { modulePath: group.module.path });
  });
}

async function findBibleContainingBook(bookId, preferredModulePath = '') {
  const active = store.getActiveBible();
  const allList = store.getBibles();

  if (preferredModulePath) {
    const preferred = allList.find((m) => m.path === preferredModulePath);
    if (preferred) {
      try {
        const prefBooks = await loadBooksForBible(preferred);
        if (prefBooks.includes(bookId)) {
          return {
            bible: preferred,
            books: prefBooks,
            switched: !active || active.path !== preferred.path
          };
        }
      } catch (err) {
        // Segue para fallback na Bíblia ativa
      }
    }
  }

  if (active) {
    const activeBooks = await loadBooksForBible(active);
    if (activeBooks.includes(bookId)) {
      return { bible: active, books: activeBooks, switched: false };
    }
  }

  // Referência deuterocanônica (ex.: Susana/Bel, Tobias pela catena):
  // a Bíblia protestante ativa não a contém mais via suplementar, então
  // procura direto nas católicas instaladas que têm o livro de verdade.
  if (isDeuterocanonicalBook(bookId)) {
    const catholic = await scanInstalledCatholicBibles().catch(() => []);
    for (const hit of catholic) {
      if (!(hit.dcBooks || []).includes(bookId)) continue;
      const mod = allList.find((m) => m.path === hit.path);
      if (!mod) continue;
      const books = await loadBooksForBible(mod).catch(() => []);
      if (books.includes(bookId)) {
        return { bible: mod, books, switched: !active || active.path !== mod.path };
      }
    }
  }

  const allBibles = allList.filter((m) => !active || m.path !== active.path);
  const isOT = bookId <= 39;

  const prioritized = allBibles.slice().sort((a, b) => {
    const aSkip = isOT ? /^nt\b/i.test(a.abbr || '') : /^at\b/i.test(a.abbr || '');
    const bSkip = isOT ? /^nt\b/i.test(b.abbr || '') : /^at\b/i.test(b.abbr || '');
    return Number(aSkip) - Number(bSkip);
  });

  const maxChecks = Math.min(prioritized.length, 25);
  for (let i = 0; i < maxChecks; i++) {
    const mod = prioritized[i];
    try {
      const books = await loadBooksForBible(mod);
      if (books.includes(bookId)) {
        return { bible: mod, books, switched: true };
      }
    } catch (err) {
      // Continua procurando
    }
  }

  return null;
}

async function navigateToBibleReference({ book, chapter, verse, preferredModulePath = '' }, options = {}) {
  const originWorkspace = currentWorkspace;
  saveCurrentReaderScroll();
  closeTransientUi();
  closeAllDockedWorkspaces();
  closeModal();

  const bibles = store.getBibles();
  if (!bibles.length) {
    showToast('Adicione uma Bíblia (.bbl.mybible) em Configurações → Fontes.');
    return;
  }

  const targetMatch = await findBibleContainingBook(book, preferredModulePath);
  if (!targetMatch) {
    showToast(`Nenhuma Bíblia instalada contém ${getBookName(book)}.`);
    return;
  }

  const targetBible = targetMatch.bible;
  const chapters = await loadChaptersForBible(targetBible, book);
  if (!chapters.length) {
    showToast(`Não foi possível abrir ${getBookName(book)} em ${getPreferredModuleLabel(targetBible, 'Bíblia', 'bible')}.`);
    return;
  }

  const targetChapter = chapters.includes(chapter) ? chapter : chapters[0];
  const targetVerse = Number(verse) || 1;

  if (options.recordHistory !== false) {
    const activeMode = store.getActiveMode();
    if (originWorkspace === 'library') {
      jumpHistory.push({ mode: 'library', label: 'Biblioteca' });
      if (jumpHistory.length > 25) jumpHistory.shift();
    } else if (activeMode === 'dictionary') {
      const dState = getDictionaryViewState();
      const word = dState.currentEntry ? dState.currentEntry.word : '';
      jumpHistory.push({
        mode: 'dictionary',
        modulePath: dState.activeModulePath || '',
        word,
        label: word ? `Dic: ${word}` : 'Dicionário'
      });
      if (jumpHistory.length > 25) jumpHistory.shift();
    } else if (activeMode === 'commentary') {
      const cState = getCommentaryViewState();
      const cMod = cState.activeModule;
      jumpHistory.push({
        mode: 'commentary',
        modulePath: cMod ? cMod.path : '',
        book: cState.book,
        chapter: cState.chapter,
        verse: cState.verse || 1,
        label: `Com: ${formatCompactRef(cState.book, cState.chapter, cState.verse || 1)}`
      });
      if (jumpHistory.length > 25) jumpHistory.shift();
    } else {
      const curState = store.getState();
      const verseEl = options.sourceEl && options.sourceEl.closest
        ? options.sourceEl.closest('.verse-item')
        : null;
      const originVerse = (Number(options.originVerse) || 0) || (verseEl ? Number(verseEl.dataset.verse) || 0 : 0);
      const sameTarget =
        !targetMatch.switched &&
        curState.book === book &&
        curState.chapter === targetChapter &&
        originVerse === targetVerse;

      if (!sameTarget) {
        pushCurrentBibleJumpOrigin(originVerse);
      }
    }
  }

  const curState = store.getState();
  const isAlreadyBible = store.getActiveMode() === 'bible';
  const sameModule = !targetMatch.switched;
  const sameChapter = curState.book === book && curState.chapter === targetChapter;

  markActiveWorkspace('bible');

  if (targetMatch.switched) {
    recordRecentModule('bible', targetBible.path);
    showToast(
      `Abrindo ${formatReference(book, targetChapter, targetVerse)} em ${getPreferredModuleLabel(targetBible, 'Bíblia', 'bible')}`
    );
  }

  if (isAlreadyBible && sameModule && sameChapter) {
    store.setActiveVerse(targetVerse, { silent: true });
    updateLastBibleRef(book, targetChapter, targetVerse);
    syncModeChrome();
    if (!highlightAndScrollToVerse(targetVerse, true)) {
      await renderReader({ resetScroll: false, scrollToVerse: targetVerse });
      highlightAndScrollToVerse(targetVerse, false);
    }
    refreshWorkspaceTabSubtitle('bible');
    syncJumpBackButton();
    return;
  }

  if (!isAlreadyBible) {
    suppressModeAutoLoad = true;
    store.setActiveMode('bible');
    suppressModeAutoLoad = false;
  }

  if (targetMatch.switched) {
    suppressModuleAutoLoad = true;
    store.setActiveModule(targetBible.path);
    suppressModuleAutoLoad = false;
  }

  if (!sameChapter || curState.verse !== targetVerse) {
    suppressLocationAutoLoad = true;
    store.setLocation(book, targetChapter, targetVerse);
    suppressLocationAutoLoad = false;
  }

  updateLastBibleRef(book, targetChapter, targetVerse);
  setWorkspaceScroll('bible', 0);

  syncModeChrome();
  pendingScrollVerse = null;
  await renderReader({ resetScroll: false, scrollToVerse: targetVerse });
  highlightAndScrollToVerse(targetVerse, false);
  refreshWorkspaceTabSubtitle('bible');
  syncJumpBackButton();
}
async function goBackFromBibleJump() {
  if (!jumpHistory.length) {
    syncJumpBackButton();
    return;
  }

  const prev = jumpHistory.pop();
  syncJumpBackButton();
  if (!prev) return;

  if (prev.mode === 'library') {
    openLibraryDialog({ restoreMemory: true });
    return;
  }

  saveCurrentReaderScroll();
  closeAllDockedWorkspaces();

  if (prev.mode === 'dictionary') {
    markActiveWorkspace('dictionary');
    suppressModeAutoLoad = true;
    store.setActiveMode('dictionary');
    suppressModeAutoLoad = false;
    syncModeChrome();

    if (prev.word && prev.modulePath) {
      await openDictionaryEntry(prev.word, {
        modulePath: prev.modulePath,
        pushHistory: false,
        fallbackAll: false,
        directWord: true
      });
    } else {
      await loadFirstOrCurrentEntry();
    }
    return;
  }

  if (prev.mode === 'commentary') {
    markActiveWorkspace('commentary');
    suppressModeAutoLoad = true;
    store.setActiveMode('commentary');
    suppressModeAutoLoad = false;

    if (prev.modulePath) {
      store.setActiveCommentary(prev.modulePath, { silent: true });
    }
    if (prev.book && prev.chapter) {
      suppressLocationAutoLoad = true;
      store.setLocation(prev.book, prev.chapter, prev.verse || 1);
      suppressLocationAutoLoad = false;
      markCommentarySynced(prev.book, prev.chapter, prev.verse || 1);
    }

    syncModeChrome();
    await renderCommentaryView({ resetScroll: true });
    return;
  }

  const curState = store.getState();
  const curBible = store.getActiveBible();
  const needModule = Boolean(prev.modulePath && (!curBible || curBible.path !== prev.modulePath));
  const needLoc = curState.book !== prev.book || curState.chapter !== prev.chapter;
  const alreadyBible = store.getActiveMode() === 'bible';

  markActiveWorkspace('bible');

  if (alreadyBible && !needModule && !needLoc) {
    syncModeChrome();
    const scrollBox = document.getElementById('reader-scroll');
    if (prev.verse && highlightAndScrollToVerse(prev.verse, true)) {
      store.setActiveVerse(prev.verse, { silent: true });
      updateLastBibleRef(prev.book, prev.chapter, prev.verse);
      return;
    }
    if (scrollBox && typeof prev.scrollTop === 'number') {
      scrollBox.scrollTo({ top: prev.scrollTop, behavior: 'smooth' });
    }
    return;
  }

  if (!alreadyBible) {
    suppressModeAutoLoad = true;
    store.setActiveMode('bible');
    suppressModeAutoLoad = false;
  }
  if (needModule) {
    suppressModuleAutoLoad = true;
    store.setActiveModule(prev.modulePath);
    suppressModuleAutoLoad = false;
  }
  if (needLoc) {
    suppressLocationAutoLoad = true;
    store.setLocation(prev.book, prev.chapter, prev.verse || 1);
    suppressLocationAutoLoad = false;
  }

  updateLastBibleRef(prev.book, prev.chapter, prev.verse || 1);
  syncModeChrome();
  await renderReader({
    resetScroll: false,
    restoreScrollTop: typeof prev.scrollTop === 'number' ? prev.scrollTop : null,
    scrollToVerse: prev.verse || null
  });
}

async function openTermInDictionary(
  term,
  { searchAll = false, moduleHint = '', sourceModulePath = '', fallbackTerms = [] } = {}
) {
  const dicts = store.getDictionaries();
  if (!dicts.length && !sourceModulePath) {
    showToast('Adicione um dicionário (.dct.mybible) em Configurações → Fontes.');
    openSettingsSafe({ initialTab: 'sources', initialKind: 'dictionary' });
    return;
  }

  if (searchAll) {
    openUnifiedSearchDialog({
      kind: 'dictionary',
      initialQuery: term,
      autoRun: true,
      searchAll: true
    });
    return;
  }

  const chosenTerm = String(term || (Array.isArray(fallbackTerms) && fallbackTerms[0]) || '').trim();
  if (!chosenTerm) return;
  openDictionaryFromApp(chosenTerm, {
    modulePath: sourceModulePath || '',
    moduleHint
  });
}

async function renderActiveMode({ resetScroll = false } = {}) {
  syncModeChrome();
  const mode = store.getActiveMode();
  const scrollBox = document.getElementById('reader-scroll');

  if (mode === 'dictionary') {
    const dState = getDictionaryViewState() || {};
    const savedDict = getWorkspaceState('dictionary');
    if (!dState.currentEntry && savedDict && savedDict.lastWord) {
      const opened = await openDictionaryEntry(savedDict.lastWord, {
        modulePath: (store.getActiveDictionary() || {}).path || savedDict.lastModulePath || '',
        pushHistory: false,
        fallbackAll: true,
        silentNotFound: true
      });
      if (!opened) {
        await loadFirstOrCurrentEntry();
      }
    } else {
      await loadFirstOrCurrentEntry();
    }

    if (!resetScroll && scrollBox) {
      const savedTop = getWorkspaceScroll('dictionary');
      if (savedTop > 0) {
        window.requestAnimationFrame(() => {
          scrollBox.scrollTop = savedTop;
        });
      }
    }
    return;
  }

  if (mode === 'commentary') {
    const st = store.getState();
    const shouldFollow = resetScroll || shouldCommentaryFollowBible(st.book, st.chapter, st.verse);
    await renderCommentaryView({ resetScroll: shouldFollow });

    if (shouldFollow) {
      markCommentarySynced(st.book, st.chapter, st.verse);
      setWorkspaceScroll('commentary', 0);
    } else if (scrollBox) {
      const savedTop = getWorkspaceScroll('commentary');
      if (savedTop > 0) {
        window.requestAnimationFrame(() => {
          scrollBox.scrollTop = savedTop;
        });
      }
    }
    return;
  }

  const verseTarget = pendingScrollVerse;
  pendingScrollVerse = null;
  const savedBibleTop = !resetScroll && !verseTarget ? getWorkspaceScroll('bible') : null;

  await renderReader({
    resetScroll,
    restoreScrollTop: savedBibleTop,
    scrollToVerse: verseTarget
  });

  const st = store.getState();
  updateLastBibleRef(st.book, st.chapter, st.verse);
  refreshWorkspaceTabSubtitle('bible');
}

async function syncPeopleDbFromNative(hasPermission) {
  if (!hasPermission || typeof nativeBridge.getPeopleDb !== 'function') return;
  try {
    const res = await nativeBridge.getPeopleDb();
    if (res && res.exists && res.path) {
      setPeopleDbPath(res.path);
    } else if (nativeBridge.isNative() && res && !res.exists) {
      setPeopleDbPath('');
    }
  } catch (err) {
    // Mantém estado local
  }
}

async function syncMaculaDbFromNative(hasPermission) {
  if (!hasPermission || typeof nativeBridge.getMaculaDb !== 'function') return;
  try {
    const res = await nativeBridge.getMaculaDb();
    if (res && typeof res === 'object') {
      maculaDbSnapshot = res;
    }
    await refreshMaculaBridgeStatus(true).catch(() => {});
  } catch (err) {
    // Mantém snapshot anterior
  }
}

function handleInboxSourcesUpdated(res) {
  clearSacrificesCache();
  clearDeuterocanonCache();
  clearEpigraphsCache();
  if (res && Array.isArray(res.sources) && Array.isArray(res.modules)) {
    suppressSourcesUpdated = true;
    try {
      store.setSourcesAndModules(res.sources, res.modules);
    } finally {
      suppressSourcesUpdated = false;
    }
    return;
  }
  syncPermissionAndData().catch(() => {});
}

async function handleInboxPeopleUpdated() {
  clearPeopleCache();
  await syncPeopleDbFromNative(true);
}

async function handleInboxMaculaUpdated() {
  clearMaculaCache();
  clearSacrificesCache();
  await syncMaculaDbFromNative(true);
  appLogger.info('ORIGINAL', 'Base do Texto Original atualizada pela organização de EstudoBiblico/Download.');
  if (currentWorkspace === 'bible' && store.getActiveMode() === 'bible') {
    renderReader({ resetScroll: false });
  }
}

async function syncPermissionAndData() {
  const perm = await nativeBridge.checkStoragePermission();
  const granted = Boolean(perm && perm.granted);
  store.setPermission(granted);

  const [srcRes, modRes] = await Promise.all([
    nativeBridge.listSources(),
    nativeBridge.listModules(),
    syncPeopleDbFromNative(granted),
    syncMaculaDbFromNative(granted)
  ]);

  const rawSources = (srcRes && srcRes.sources) || [];
  const rawModules = (modRes && modRes.modules) || [];

  suppressSourcesUpdated = true;
  try {
    store.setSourcesAndModules(rawSources, rawModules);
  } finally {
    suppressSourcesUpdated = false;
  }

  await syncDictionariesFromStore(rawModules);
}

let startupVerifyInFlight = null;
let lastStartupVerifyAt = 0;

function verifyAllFilesOnStartup({ force = false } = {}) {
  if (!store.getState().hasStoragePermission) return Promise.resolve();
  const now = Date.now();
  if (!force && lastStartupVerifyAt > 0 && (now - lastStartupVerifyAt) < 15000) {
    return startupVerifyInFlight || Promise.resolve();
  }
  if (startupVerifyInFlight) return startupVerifyInFlight;

  startupVerifyInFlight = (async () => {
    try {
      const [srcRes] = await Promise.all([
        typeof nativeBridge.syncChangedSources === 'function'
          ? nativeBridge.syncChangedSources().catch(() => null)
          : Promise.resolve(null),
        syncLibraryCatalogChanges({ silent: true }).catch(() => null)
      ]);
      if (srcRes && srcRes.changed && Array.isArray(srcRes.sources) && Array.isArray(srcRes.modules)) {
        store.setSourcesAndModules(srcRes.sources, srcRes.modules);
      }
      lastStartupVerifyAt = Date.now();
    } catch (err) {
      appLogger.warn('SYNC_FILES', 'Falha na verificação automática de alterações nos arquivos.', err);
    } finally {
      startupVerifyInFlight = null;
    }
  })();

  return startupVerifyInFlight;
}

function bindShellEvents() {
  document.getElementById('btn-main-menu')?.addEventListener('click', (ev) => {
    closeWordActionPopover();
    closeVerseActionsMenu();
    hideSelectionActionBar();
    openViewsDropdown({
      anchorEl: ev.currentTarget,
      activeWorkspace: currentWorkspace,
      onSelectMode: (mode) => {
        enterReaderWorkspace(mode, { resetScroll: false });
      },
      onOpenLibrary: () => openLibraryDialog({ restoreMemory: true }),
      onOpenExegesis: () => openExegesisDialog({ restoreMemory: true }),
      onOpenMaps: () => openMapsDialog(null, null, { restoreMemory: true }),
      onOpenTimeline: () => openEventsDialog({ restoreMemory: true }),
      onOpenPeople: () => openPeopleDialog({ restoreMemory: true }),
      onOpenVisualStudio: () => openVisualStudioDialog({ restoreMemory: true }),
      onOpenGeminiAi: () => openGeminiAiDialog({ restoreMemory: true }),
      onOpenTools: () => openToolsDialog({ restoreMemory: true }),
      onOpenHarpa: () => openHarpaDialog({ restoreMemory: true }),
      onOpenUnifiedSearch: () => openUnifiedSearchDialog({ restoreMemory: true }),
      onOpenSettings: () => openSettingsSafe({
        initialTab: 'sources',
        initialKind: store.getActiveMode()
      })
    });
  });

  document.getElementById('btn-ai-quick-top')?.addEventListener('click', () => {
    openQuickAiDialog();
  });

  window.addEventListener('app:toast', (ev) => {
    const msg = ev && ev.detail ? String(ev.detail.message || '') : '';
    if (msg) showToast(msg);
  });

  window.addEventListener('app:open-ai-quick-assistant', () => {
    openQuickAiDialog();
  });

  window.addEventListener('app:open-download-inbox', (ev) => {
    if (ev && ev.detail && typeof ev.detail === 'object') {
      ev.detail.handled = true;
    }
    openDownloadInboxDialog();
  });

  window.addEventListener('app:open-exegesis', (ev) => {
    const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : {};
    openExegesisDialog({
      initialTab: typeof detail.initialTab === 'string' ? detail.initialTab : '',
      book: Number(detail.book) || 0,
      chapter: Number(detail.chapter) || 0,
      verse: Number(detail.verse) || 0,
      restoreMemory: false
    });
  });

  window.addEventListener('app:open-visual-studio', (ev) => {
    const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : {};
    openVisualStudioDialog({
      initialTab: typeof detail.initialTab === 'string' ? detail.initialTab : '',
      initialBook: Number(detail.initialBook) || 0,
      initialChapter: Number(detail.initialChapter) || 0,
      initialVerse: Number(detail.initialVerse) || 0,
      initialSacrificesSection: typeof detail.initialSacrificesSection === 'string' ? detail.initialSacrificesSection : '',
      initialFundacaoMode: typeof detail.initialFundacaoMode === 'string' ? detail.initialFundacaoMode : '',
      initialPeoplePlaces: (detail.initialPeoplePlaces
        && typeof detail.initialPeoplePlaces === 'object')
        ? detail.initialPeoplePlaces : null,
      restoreMemory: false
    });
  });

  // Pessoas e Lugares (N24) → "Abrir no Mapa Principal": leva o lugar
  // ao Mapas e Atlas em tela cheia (motor completo de mapas).
  window.addEventListener('app:open-maps', (ev) => {
    const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : {};
    const place = (detail.initialPlace && typeof detail.initialPlace === 'object')
      ? detail.initialPlace : null;
    openMapsDialog(null, place, {
      initialDrawer: typeof detail.initialDrawer === 'string' ? detail.initialDrawer : '',
      restoreMemory: !place && !detail.initialDrawer
    });
  });

  window.addEventListener('app:open-library-book', (ev) => {
    const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : {};
    openLibraryDialog({
      restoreMemory: false,
      initialBook: detail.bookPath
        ? { path: detail.bookPath, title: detail.bookTitle || '',
            currentPage: Number(detail.pageNumber) || 0 }
        : null
    });
  });

  window.addEventListener('app:open-sacrifices-workspace', (ev) => {
    const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : {};
    openSacrificesDialog({
      book: Number(detail.book) || 0,
      chapter: Number(detail.chapter) || 0,
      verse: Number(detail.verse) || 0,
      initialTab: typeof detail.initialTab === 'string' ? detail.initialTab : '',
      restoreMemory: false
    });
  });

  window.addEventListener('app:open-tools-workspace', (ev) => {
    const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : {};
    openToolsDialog({
      initialTab: typeof detail.initialTab === 'string' ? detail.initialTab : '',
      initialFilePath: typeof detail.initialFilePath === 'string' ? detail.initialFilePath : '',
      initialMeta: detail.initialMeta && typeof detail.initialMeta === 'object' ? detail.initialMeta : null,
      restoreMemory: detail.restoreMemory !== false
    });
  });

  window.addEventListener('app:open-gemini-with-prompt', (ev) => {
    const prompt = ev && ev.detail && typeof ev.detail.prompt === 'string'
      ? ev.detail.prompt.trim()
      : '';
    if (!prompt) return;
    openGeminiAiDialog({
      initialPrompt: prompt,
      autoSend: true,
      restoreMemory: false
    });
  });

  document.getElementById('btn-overflow-menu')?.addEventListener('click', () => {
    closeWordActionPopover();
    closeVerseActionsMenu();
    hideSelectionActionBar();
    openOverflowDropdown({
      activeWorkspace: currentWorkspace,
      subArea: currentWorkspace === 'exegesis' ? getExegesisActiveSubArea() : ''
    });
  });

  // Barra superior — modo Bíblia
  document.getElementById('btn-top-prev-chapter')?.addEventListener('click', () => {
    stepChapter(-1);
  });

  document.getElementById('btn-top-next-chapter')?.addEventListener('click', () => {
    stepChapter(1);
  });

  document.getElementById('btn-nav-picker')?.addEventListener('click', () => {
    closeTransientUi();
    openLocationPickerModal();
  });

  document.getElementById('btn-bible-picker')?.addEventListener('click', (ev) => {
    closeWordActionPopover();
    closeVerseActionsMenu();
    hideSelectionActionBar();
    openModuleDropdown({
      kind: 'bible',
      anchorEl: ev.currentTarget,
      onSelect: (path) => {
        recordRecentModule('bible', path);
        store.setActiveModule(path);
      },
      onOpenSources: () => openSettingsSafe({ initialTab: 'sources', initialKind: 'bible' })
    });
  });

  // Barra superior — modo Comentários
  document.getElementById('btn-top-prev-cmt-sec')?.addEventListener('click', () => {
    stepCommentarySection(-1);
  });

  document.getElementById('btn-top-next-cmt-sec')?.addEventListener('click', () => {
    stepCommentarySection(1);
  });

  document.getElementById('btn-cmt-nav-picker')?.addEventListener('click', () => {
    closeTransientUi();
    openLocationPickerModal({
      mode: 'commentary',
      onSelectCommentarySection: (sec) => {
        if (!sec) return;
        const cmtMod = store.getActiveCommentary();
        openCommentaryFromSearch({
          modulePath: cmtMod ? cmtMod.path : '',
          book: sec.book,
          chapter: sec.chapter,
          verse: sec.fromVerse > 0 ? sec.fromVerse : 1,
          fromVerse: sec.fromVerse || 0,
          toVerse: sec.toVerse || 0,
          scopeKind: sec.scopeKind || 'verse'
        });
      }
    });
  });

  document.getElementById('btn-cmt-picker')?.addEventListener('click', (ev) => {
    openCommentaryPickerFrom(ev.currentTarget);
  });

  // Barra superior — modo Dicionário
  document.getElementById('btn-dict-picker')?.addEventListener('click', (ev) => {
    const dState = getDictionaryViewState() || {};
    const activeTerm = getActiveDictionaryTerm();
    openModuleDropdown({
      kind: 'dictionary',
      anchorEl: ev.currentTarget,
      filterTerm: activeTerm,
      searchOptions: dState.searchOptions || null,
      onSelect: (modulePath, { matchedWord = '', keepFilterTerm = false } = {}) => {
        recordRecentModule('dictionary', modulePath);
        store.setActiveDictionary(modulePath, { silent: true, explicit: true });
        if (matchedWord) {
          setActiveDictionaryModule(modulePath, {
            matchedWord,
            keepFilterTerm,
            pushHistory: true,
            render: store.getActiveMode() === 'dictionary'
          });
        } else {
          setActiveDictionaryModule(modulePath, {
            keepTerm: false,
            clearFilter: !keepFilterTerm,
            render: store.getActiveMode() === 'dictionary'
          });
        }
      },
      onOpenSources: () => openSettingsSafe({ initialTab: 'sources', initialKind: 'dictionary' })
    });
  });

  document.getElementById('btn-top-prev-entry')?.addEventListener('click', () => {
    stepDictionaryEntry(-1);
  });

  document.getElementById('btn-top-next-entry')?.addEventListener('click', () => {
    stepDictionaryEntry(1);
  });

  document.getElementById('btn-dict-terms-top')?.addEventListener('click', () => {
    closeShellPopover();
    openActiveDictionaryTerms();
  });

  const scrollBox = document.getElementById('reader-scroll');
  scrollBox?.addEventListener('scroll', () => {
    if (READER_WORKSPACES.has(currentWorkspace)) {
      setWorkspaceScroll(currentWorkspace, scrollBox.scrollTop);
    }
  }, { passive: true });

  // Gestos horizontais (deslizar direita -> esquerda avança; esquerda -> direita volta)
  // na Bíblia, Comentários e Dicionário da tela principal
  if (scrollBox) {
    attachHorizontalSwipeNavigation(scrollBox, {
      shouldIgnore: () => !READER_WORKSPACES.has(currentWorkspace),
      onNext: () => {
        const mode = store.getActiveMode();
        if (mode === 'bible') stepChapter(1);
        else if (mode === 'commentary') stepCommentarySection(1);
        else if (mode === 'dictionary') stepDictionaryEntry(1);
      },
      onPrev: () => {
        const mode = store.getActiveMode();
        if (mode === 'bible') stepChapter(-1);
        else if (mode === 'commentary') stepCommentarySection(-1);
        else if (mode === 'dictionary') stepDictionaryEntry(-1);
      }
    });
  }
}

function bindStateEvents() {
  eventBus.on(EVENTS.TOAST, showToast);

  // Atualiza automaticamente os selos de notas na Bíblia principal ao criar/editar/apagar na Exegese
  onExegesisAnnotationsChanged((detail) => {
    if (!detail || detail.kind !== 'notes') return;
    if (currentWorkspace === 'bible' && store.getActiveMode() === 'bible') {
      const scrollBox = document.getElementById('reader-scroll');
      const keepTop = scrollBox ? scrollBox.scrollTop : null;
      renderReader({ resetScroll: false, restoreScrollTop: keepTop });
    }
  });

  // A12: preferência só visual (CSS) não re-renderiza Bíblia/
  // Comentário/Dicionário via SQLite; só o que muda conteúdo ou
  // estrutura re-renderiza. Compara com as prefs anteriores.
  const VISUAL_ONLY_PREF_KEYS = new Set([
    'theme', 'fontSize', 'fontFamily', 'lineSpacing', 'lineHeight',
    'justifyText', 'readerMargin', 'verseGap', 'titleFontSize',
    'epigraphFontSize', 'tagFontSize', 'titleAlign',
    'showBookIntro', 'showVerseBadges', 'showOriginalBadges',
    'showUserNotes', 'showJesusWords', 'showLexLn', 'showLexBdb',
    'showLexTwot', 'showLexGk', 'showLexFreq',
    'verseBadgeFilters', 'originalBadgeFilters'
  ]);
  let lastPrefsSnapshot = null;
  eventBus.on(EVENTS.PREFS_CHANGED, (prefs) => {
    const changedKeys = lastPrefsSnapshot
      ? Object.keys(prefs || {}).filter((key) =>
          JSON.stringify(prefs[key]) !== JSON.stringify(lastPrefsSnapshot[key]))
      : null;
    lastPrefsSnapshot = JSON.parse(JSON.stringify(prefs || {}));
    const visualOnly = changedKeys !== null
      && changedKeys.every((key) => VISUAL_ONLY_PREF_KEYS.has(key));
    applyVisualPrefs(prefs);
    // Rodada 4 (fonte): o EPUB da Biblioteca segue o mesmo tamanho
    // de leitura do aplicativo inteiro, sem preferência separada.
    if (Number(prefs.fontSize)) updateLibraryPrefs({ epubFontSize: prefs.fontSize });
    syncDictionaryModules(store.getDictionaries());
    updateDictionaryChrome(getDictionaryViewState());
    updateCommentaryChrome(getCommentaryViewState());
    if (visualOnly) return;

    const scrollBox = document.getElementById('reader-scroll');
    const keepTop = scrollBox ? scrollBox.scrollTop : null;
    const mode = store.getActiveMode();
    if (mode === 'dictionary') {
      renderDictionaryView({ resetScroll: false });
    } else if (mode === 'commentary') {
      renderCommentaryView({ resetScroll: false, force: false });
    } else {
      renderReader({ resetScroll: false, restoreScrollTop: keepTop });
    }
  });

  let lastSourcesShape = '';
  eventBus.on(EVENTS.SOURCES_UPDATED, async (detail) => {
    if (suppressSourcesUpdated) return;

    // A12: favoritar/desfavoritar muda só a bandeira do módulo;
    // não invalida os 18 caches de conteúdo nem relê o capítulo.
    const modulesNow = (detail && Array.isArray(detail.modules))
      ? detail.modules : store.getState().modules;
    const shapeNow = (modulesNow || [])
      .map((m) => `${(m && m.path) || ''}:${(m && m.lastModified) || 0}`)
      .join('|');
    const favoriteOnlyChange = lastSourcesShape !== ''
      && shapeNow === lastSourcesShape;
    lastSourcesShape = shapeNow;
    if (favoriteOnlyChange) {
      await syncDictionariesFromStore();
      return;
    }

    clearCompanionCache();
    clearMediaIndexCache();
    clearDictionaryLookupCache();
    clearBibleSearchCache();
    clearUnifiedDictSearchCache();
    clearCommentarySearchCache();
    clearMapServiceCache();
    clearAnalyticsCache();
    clearMaculaCache();
    clearSacrificesCache();
    clearDeuterocanonCache();
    clearEpigraphsCache();
    clearPeopleCache();
    clearEventsCache();
    clearXrefCache();
    clearFsLookupCache();
    clearBibleSearchSession();
    myswordCommentaryAdapter.clearCache();
    clearCommentaryLookupCache();
    await syncDictionariesFromStore();

    const mode = store.getActiveMode();
    if (mode === 'dictionary') {
      const dState = getDictionaryViewState();
      if (dState.currentEntry) {
        renderDictionaryView({ resetScroll: false });
      } else {
        loadFirstOrCurrentEntry();
      }
    } else if (mode === 'commentary') {
      renderCommentaryView({ resetScroll: false, force: false });
    } else {
      renderReader({ resetScroll: false });
    }
  });

  eventBus.on(EVENTS.MODULE_CHANGED, (bibleMod) => {
    setWorkspaceScroll('bible', 0);
    if (bibleMod && bibleMod.path) {
      recordRecentModule('bible', bibleMod.path);
    }
    if (suppressModuleAutoLoad) return;
    if (store.getActiveMode() === 'bible') {
      renderReader({ resetScroll: true });
    }
  });

  eventBus.on(EVENTS.COMMENTARY_CHANGED, (cmtMod) => {
    setWorkspaceScroll('commentary', 0);
    if (cmtMod && cmtMod.path) {
      recordRecentModule('commentary', cmtMod.path);
    }
    if (store.getActiveMode() === 'commentary') {
      renderCommentaryView({ resetScroll: true });
    }
  });

  eventBus.on(EVENTS.DICT_CHANGED, (dictMod) => {
    if (!dictMod) return;
    recordRecentModule('dictionary', dictMod.path);
    patchWorkspaceState('dictionary', { lastModulePath: dictMod.path });
    setActiveDictionaryModule(dictMod.path, {
      keepTerm: true,
      render: store.getActiveMode() === 'dictionary'
    });
  });

  eventBus.on(EVENTS.MODE_CHANGED, (nextMode) => {
    if (suppressModeAutoLoad) {
      syncModeChrome();
      return;
    }
    if (READER_WORKSPACES.has(nextMode)) {
      closeAllDockedWorkspaces();
      markActiveWorkspace(nextMode);
    }
    syncModeChrome();
    renderActiveMode({ resetScroll: false });
  });

  eventBus.on(EVENTS.LOCATION_CHANGED, (loc) => {
    const b = (loc && loc.book) || store.getState().book;
    const c = (loc && loc.chapter) || store.getState().chapter;
    const v = (loc && loc.verse) || store.getState().verse || 1;

    if (store.getActiveMode() === 'bible') {
      setWorkspaceScroll('bible', 0);
      updateLastBibleRef(b, c, v);
      refreshWorkspaceTabSubtitle('bible');
    } else if (store.getActiveMode() === 'commentary') {
      setWorkspaceScroll('commentary', 0);
      markCommentarySynced(b, c, v);
      refreshWorkspaceTabSubtitle('commentary');
    }

    if (suppressLocationAutoLoad) return;

    const mode = store.getActiveMode();
    if (mode === 'bible') {
      const verseTarget = pendingScrollVerse || (v > 1 ? v : null);
      pendingScrollVerse = null;
      renderReader({ resetScroll: !verseTarget, scrollToVerse: verseTarget });
    } else if (mode === 'commentary') {
      renderCommentaryView({ resetScroll: true });
    }
  });

  eventBus.on(EVENTS.VERSE_CHANGED, (loc) => {
    const b = (loc && loc.book) || store.getState().book;
    const c = (loc && loc.chapter) || store.getState().chapter;
    const v = (loc && loc.verse) || store.getState().verse || 1;

    if (store.getActiveMode() === 'bible') {
      updateLastBibleRef(b, c, v);
      refreshWorkspaceTabSubtitle('bible');
    }
    if (store.getActiveMode() === 'commentary') {
      markCommentarySynced(b, c, v);
      setWorkspaceScroll('commentary', 0);
      renderCommentaryView({ resetScroll: true });
    }
  });

  // N27 — Cadeado de sincronização da tela dividida: mudança de
  // passagem neste lado vai ao outro (anti-loop no módulo da divisão);
  // passagem recebida atualiza a tela ativa sem trocar de aplicação.
  const broadcastPassageIfLocked = (loc) => {
    if (loc && loc.source === 'split-sync') return;
    if (!isSplitSyncLocked()) return;
    broadcastSplitPassage({
      book: (loc && loc.book) || store.getState().book,
      chapter: (loc && loc.chapter) || store.getState().chapter,
      verse: (loc && loc.verse) || store.getState().verse || 1
    });
  };
  eventBus.on(EVENTS.LOCATION_CHANGED, broadcastPassageIfLocked);
  eventBus.on(EVENTS.VERSE_CHANGED, broadcastPassageIfLocked);
  window.addEventListener('app:split-sync-lock-changed', (ev) => {
    // Ligou o cadeado: o outro lado entra já na passagem deste lado.
    if (ev && ev.detail && ev.detail.syncLocked) broadcastPassageIfLocked(null);
  });
  window.addEventListener('app:split-sync-passage', (ev) => {
    const d = (ev && ev.detail) || {};
    const book = Number(d.book) || 0;
    const chapter = Number(d.chapter) || 0;
    const verse = Number(d.verse) > 0 ? Number(d.verse) : 1;
    if (!book || !chapter) return;
    const cur = store.getState();
    const sameChapter = cur.book === book && cur.chapter === chapter;
    if (sameChapter && cur.verse === verse) return;
    if (sameChapter) {
      // Mesmo capítulo: só o versículo muda — sem redesenhar o
      // capítulo inteiro via SQLite a cada versículo sincronizado.
      store.setActiveVerse(verse, { source: 'split-sync' });
      if (store.getActiveMode() === 'bible'
        && !['exegesis', 'visual_studio'].includes(currentWorkspace)) {
        highlightAndScrollToVerse(verse, true);
      }
      return;
    }
    // Capítulo novo: Bíblia/Comentário redesenham pelo ouvinte acima.
    // Exegese/Estúdio Visual guardam passagem própria: reabrem a mesma
    // aplicação (memória restaurada) só quando o capítulo muda, para
    // não destruir rolagem/estado a cada versículo. Mapas e demais
    // áreas só atualizam a passagem guardada, sem trocar de tela.
    store.setLocation(book, chapter, verse, { source: 'split-sync' });
    if (currentWorkspace === 'exegesis') {
      openExegesisDialog({ book, chapter, verse, restoreMemory: true });
    } else if (currentWorkspace === 'visual_studio') {
      openVisualStudioDialog({
        initialBook: book, initialChapter: chapter, initialVerse: verse,
        restoreMemory: true
      });
    }
  });

  // N29 — Audiolivro contínuo: destaque do versículo lido e avanço
  // automático ao próximo capítulo/livro (para em Apocalipse 22, que
  // é onde stepChapter já não avança).
  window.addEventListener('app:tts-chunk-active', (ev) => {
    const anchor = ev && ev.detail ? ev.detail.anchor : null;
    document.querySelectorAll('.verse-item.is-tts-reading')
      .forEach((el) => el.classList.remove('is-tts-reading'));
    if (!anchor || !anchor.verse) return;
    const el = document.querySelector(
      `.verse-item[data-verse="${Number(anchor.verse)}"]`);
    if (!el) return;
    el.classList.add('is-tts-reading');
    const rect = el.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });
  window.addEventListener('app:tts-advance-chapter', async () => {
    if (store.getActiveMode() !== 'bible') return;
    const before = store.getState();
    const beforeKey = `${before.book}:${before.chapter}`;
    await stepChapter(1);
    const after = store.getState();
    if (`${after.book}:${after.chapter}` === beforeKey) {
      showToast('Fim da leitura contínua (último capítulo).');
      return;
    }
    // Aguarda a renderização real do capítulo novo (a promessa do
    // renderReader), não a presença de versículo do capítulo
    // anterior ainda na tela.
    await renderReader({ resetScroll: true });
    window.dispatchEvent(new CustomEvent('app:tts-chapter-ready'));
  });

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'hidden') {
      saveCurrentReaderScroll();
      flushWorkspaceState();
      return;
    }
    if (document.visibilityState !== 'visible') return;
    const prev = store.getState().hasStoragePermission;
    const res = await nativeBridge.checkStoragePermission();
    const next = Boolean(res && res.granted);
    if (next !== prev) {
      store.setPermission(next);
      if (next) {
        clearMaculaCache();
        clearSacrificesCache();
        await Promise.all([
          syncPeopleDbFromNative(true),
          syncMaculaDbFromNative(true)
        ]);
        if (typeof nativeBridge.syncCommentaryIndex === 'function') {
          nativeBridge.syncCommentaryIndex().catch(() => {});
        }
        if (typeof nativeBridge.syncDictionaryIndex === 'function') {
          nativeBridge.syncDictionaryIndex().catch(() => {});
        }
        runDownloadInboxCheck({
          manual: false,
          onSourcesUpdated: handleInboxSourcesUpdated,
          onPeopleUpdated: handleInboxPeopleUpdated,
          onMaculaUpdated: handleInboxMaculaUpdated
        }).catch(() => {});
      }
      if (READER_WORKSPACES.has(currentWorkspace)) {
        renderActiveMode({ resetScroll: false });
      }
      if (next) {
        verifyAllFilesOnStartup({ force: true }).catch(() => {});
      }
    } else if (next) {
      verifyAllFilesOnStartup({ force: false }).catch(() => {});
    }
  });
}

async function restoreInitialWorkspace() {
  let savedWs = getActiveWorkspace();
  try {
    if (savedWs !== 'exegesis' && window.localStorage.getItem(EXEGESIS_WS_FLAG_KEY) === '1') {
      savedWs = 'exegesis';
    }
  } catch (err) {
    // Ignora
  }

  if (READER_WORKSPACES.has(savedWs)) {
    markActiveWorkspace(savedWs);
    if (store.getActiveMode() !== savedWs) {
      suppressModeAutoLoad = true;
      store.setActiveMode(savedWs);
      suppressModeAutoLoad = false;
    }
    await renderActiveMode({ resetScroll: false });
    return;
  }

  const DOCKED_WORKSPACES = new Set([
    'library', 'exegesis', 'maps', 'photos', 'timeline', 'people',
    'visual_studio', 'sacrifices', 'gemini_ai', 'tools', 'search', 'harpa'
  ]);
  if (!DOCKED_WORKSPACES.has(savedWs)) {
    await renderActiveMode({ resetScroll: false });
  }

  if (savedWs === 'library') openLibraryDialog({ restoreMemory: true });
  else if (savedWs === 'exegesis') openExegesisDialog({ restoreMemory: true });
  else if (savedWs === 'maps') openMapsDialog(null, null, { restoreMemory: true });
  else if (savedWs === 'photos') openPhotosDialog({ restoreMemory: true });
  else if (savedWs === 'timeline') openEventsDialog({ restoreMemory: true });
  else if (savedWs === 'people') openPeopleDialog({ restoreMemory: true });
  else if (savedWs === 'visual_studio') openVisualStudioDialog({ restoreMemory: true });
  else if (savedWs === 'sacrifices') openSacrificesDialog({ restoreMemory: true });
  else if (savedWs === 'gemini_ai') openGeminiAiDialog({ restoreMemory: true });
  else if (savedWs === 'tools') openToolsDialog({ restoreMemory: true });
  else if (savedWs === 'search') openUnifiedSearchDialog({ restoreMemory: true });
  else if (savedWs === 'harpa') openHarpaDialog({ restoreMemory: true });
  else {
    markActiveWorkspace(store.getActiveMode());
    syncModeChrome();
  }
}

async function bootstrap() {
  applyVisualPrefs(store.getPrefs());
  initWorkspaceTopbarBridge();

  initAppTabsAndResources({
    getCurrentWorkspace: () => currentWorkspace,
    getWorkspaceSubtitle: (ws) => getWorkspaceTabSubtitle(ws),
    openWorkspace: (ws) => openWorkspaceById(ws),
    closeWorkspace: (ws, opts) => closeWorkspaceById(ws, opts),
    navigateFullBible: (target) => navigateToBibleReference(target, { recordHistory: true }),
    navigateFullCommentary: (target) => openCommentaryFromSearch(target),
    navigateFullDictionary: (target) => openDictionaryFromSearch(target),
    navigateFullLibrary: (target) => openLibraryDialog({
      restoreMemory: false,
      initialBook: target && target.bookPath
        ? { path: target.bookPath, title: target.bookTitle || '',
            currentPage: target.pageNumber || 0, currentChapter: target.chapterIndex || 0 }
        : null
    }),
    onBeforeOpenResource: () => closeTransientUi(),
    showToast
  });

  initTtsPlayerBar();

  ensureLibraryStyles();
  ensurePeopleStyles();
  ensureEventsStyles();
  ensureXrefStyles();
  ensureWordActionStyles();
  ensureVerseActionsMenuStyles();
  ensureExegesisStyles();
  ensureMaculaPanelStyles();
  ensureSacrificesPanelStyles();
  ensureToolsWorkspaceStyles();
  ensureAllGeoLayersLoaded().catch(() => {});
  ensureAerialPhotosLoaded().catch(() => {});

  setModalAiQuickHandler(() => {
    openQuickAiDialog();
  });

  initAiQuickAssistantBar({
    getWorkspaceHint: () => currentWorkspace,
    onOpenFullAi: () => {
      closeModal();
      openGeminiAiDialog({ restoreMemory: true });
    },
    onOpenSettings: (opts) => openSettingsSafe(opts || { initialTab: 'gemini' }),
    onToast: showToast
  });

  registerGeminiAppBridge({
    navigateToBible: (parsed) => openBibleFromApp(parsed),
    openLibrary: (opts) => openLibraryDialog(opts || {}),
    openExegesis: (opts) => openExegesisDialog(opts || {}),
    openMaps: (markerInfo, initialPlace, opts) => openMapsDialog(markerInfo, initialPlace, opts || {}),
    openPhotos: (opts) => openPhotosDialog(opts || {}),
    openPeople: (opts) => openPeopleDialog(opts || {}),
    openEvents: (opts) => openEventsDialog(opts || {}),
    openVisualStudio: (opts) => openVisualStudioDialog(opts || {}),
    openSacrifices: (opts) => openSacrificesDialog(opts || {}),
    openTools: (opts) => openToolsDialog(opts || {}),
    openXrefs: (opts) => openXrefsDialog(opts || {}),
    openDictionaryTerm: (term, opts) => openDictionaryFromApp(term, opts || {}),
    openCommentary: (opts) => openCommentaryFromApp(opts || {}),
    openMaculaPanel: (opts) => openMaculaPanelDialog(opts || {}),
    openDownloadInbox: () => openDownloadInboxDialog(),
    showToast
  });

  appLogger.setContextProvider(() => {
    const st = store.getState();
    const bible = store.getActiveBible();
    const cmt = store.getActiveCommentary();
    const dict = store.getActiveDictionary();
    const dState = getDictionaryViewState();
    const peoplePath = resolvePeopleDbPath();
    const peopleInfo = getPeopleDatasetInfo();
    const eventsInfo = getEventsDatasetInfo();
    const xrefInfo = getXrefDatasetInfo();
    const placesInfo = getBiblePlacesStats();
    const geoInfo = getGeoLayersStats();
    const aerialInfo = getAerialPhotosStats();
    const libraryInfo = getLibraryStatsSnapshot();

    const placesLabel = placesInfo.loaded
      ? `OpenBible v3 + Theographic (${placesInfo.totalPlaces} locais em ${placesInfo.chapterCount} caps.)`
      : `Catálogo base (${placesInfo.totalPlaces} locais)`;
    const geoLabel = geoInfo.paulLoaded
      ? `${geoInfo.journeysCount} rotas, ${geoInfo.epochsCount || 0} épocas, ${geoInfo.roadsCount} estradas`
      : 'Não carregado';
    const aerialLabel = aerialInfo.loaded
      ? `Dalman 1925 (${aerialInfo.totalPlates} pranchas)`
      : 'Não carregado';
    const peopleLabel = peopleInfo.source === 'theographic'
      ? `Theographic (${peopleInfo.count} pessoas)`
      : (peoplePath ? getFileNameFromPath(peoplePath) : 'Não configurado');
    const eventsLabel = eventsInfo.loaded
      ? `Theographic (${eventsInfo.count} eventos)`
      : 'Não carregado';
    const xrefLabel = xrefInfo.loaded
      ? `OpenBible.info (${xrefInfo.totalLinks} refs)`
      : 'Não carregado';
    const libraryLabel = libraryInfo.loaded
      ? `${libraryInfo.totalBooks} livro(s)`
      : 'Não aberta nesta sessão';
    const maculaLabel = maculaDbSnapshot && maculaDbSnapshot.valid
      ? `${getFileNameFromPath(maculaDbSnapshot.path)} (${maculaDbSnapshot.tokensCount || 0} tokens)`
      : 'Aguardando macula_bible.db';

    return {
      'Ambiente nativo': nativeBridge.isNative() ? 'Android (Capacitor)' : 'Navegador Web',
      'Permissão arquivos': st.hasStoragePermission ? 'Concedida' : 'Negada',
      'Tela ativa': currentWorkspace,
      'Modo leitor': store.getActiveMode(),
      'Módulos carregados': `${store.getBibles().length} Bíblia(s), ${store.getCommentaries().length} Comentário(s), ${store.getDictionaries().length} Dicionário(s)`,
      'Base do Texto Original': maculaLabel,
      'Biblioteca': libraryLabel,
      'Base de locais': placesLabel,
      'Camadas GeoJSON': geoLabel,
      'Fotos aéreas 1925': aerialLabel,
      'Base de pessoas': peopleLabel,
      'Eventos bíblicos': eventsLabel,
      'Referências cruzadas': xrefLabel,
      'Bíblia ativa': bible ? `${getPreferredModuleLabel(bible, '', 'bible')} • ${formatReference(st.book, st.chapter, st.verse || 1)}` : 'Nenhuma',
      'Comentário ativo': cmt ? getPreferredModuleLabel(cmt, '', 'commentary') : 'Nenhum',
      'Dicionário ativo': dict ? `${getPreferredModuleLabel(dict, '', 'dictionary')} • ${dState.currentEntry ? dState.currentEntry.word : 'nenhum'}` : 'Nenhum'
    };
  });

  // Qualquer passagem bíblica tocada em qualquer lugar do app abre a Bíblia
  // pela regra do painel (sem popup): nela mesma ou no outro lado da divisão
  initGlobalBibleRefs({
    onNavigate: (parsed) => {
      openBibleFromApp(parsed);
    },
    onInvalidRef: (raw) => {
      showToast(`Referência não reconhecida: ${raw}`);
    }
  });

  // Listas suspensas (<select>) tematizadas em todo o aplicativo (evita popup preto do Android)
  initThemedSelectPopover();

  initReaderView({
    onOpenSources: (kind) => openSettingsSafe({ initialTab: 'sources', initialKind: kind || 'bible' }),
    onOpenFootnote: (ref, text) => openFootnoteModal(ref, text),
    onRequestPermission: async () => {
      await nativeBridge.requestStoragePermission();
      showToast('Conceda o acesso nas configurações do Android e retorne ao app.');
    },
    onLookupDictionary: (term, opts) => openTermInDictionary(term, opts),
    onSearchBible: (term) => openUnifiedSearchDialog({
      kind: 'bible',
      initialQuery: term,
      autoRun: true
    }),
    onOpenShebanqFreq: (payload) => openShebanqFreqDialog(payload),
    onOpenCompanionGroup: (payload) => handleOpenCompanionGroup(payload),
    onOpenVerseMap: (markerInfo) => openMapsDialog(markerInfo),
    onOpenVersePeople: (payload) => openPeopleDialog(payload),
    onOpenVerseEvents: (payload) => openEventsDialog(payload),
    onOpenVerseXrefs: (payload) => openXrefsDialog(payload),
    onOpenCommentary: (payload) => openCommentaryFromApp(payload),
    onTapUnlinkedWord: (payload) => handleTapUnlinkedWord(payload),
    onBibleChromeUpdated: () => refreshWorkspaceTabSubtitle('bible'),
    onOpenAiWithPrompt: (prompt) => openGeminiAiDialog({
      initialPrompt: prompt,
      autoSend: true,
      restoreMemory: false
    }),
    onOpenDownloadInbox: () => openDownloadInboxDialog()
  });

  initCommentaryView({
    onOpenSources: () => openSettingsSafe({ initialTab: 'sources', initialKind: 'commentary' }),
    onOpenLogs: () => openSettingsSafe({ initialTab: 'system' }),
    onOpenFootnote: (ref, text) => openFootnoteModal(ref, text),
    onToast: showToast,
    onNavigateBible: (parsed) => {
      openBibleFromApp(parsed);
    },
    onLookupDictionary: (term, opts) => openTermInDictionary(term, opts),
    onOpenCommentaryPicker: () => openCommentaryPickerFrom(),
    onStateMetaChange: (meta) => {
      if (meta && meta.book && meta.chapter) {
        markCommentarySynced(meta.book, meta.chapter, meta.verse || 1);
      }
      updateCommentaryChrome(meta);
    }
  });

  initDictionaryView({
    onOpenSources: () => openSettingsSafe({ initialTab: 'sources', initialKind: 'dictionary' }),
    onOpenLogs: () => openSettingsSafe({ initialTab: 'system' }),
    onOpenFootnote: (ref, text) => openFootnoteModal(ref, text),
    onToast: showToast,
    onStateMetaChange: (meta) => {
      if (meta && meta.activeModule && meta.activeModule.path) {
        recordRecentModule('dictionary', meta.activeModule.path);
        store.setActiveDictionary(meta.activeModule.path, { silent: true });
      }
      if (meta && (meta.entryWord || (meta.activeModule && meta.activeModule.path))) {
        patchWorkspaceState('dictionary', {
          ...(meta.entryWord ? { lastWord: meta.entryWord } : {}),
          ...(meta.activeModule && meta.activeModule.path ? { lastModulePath: meta.activeModule.path } : {})
        });
      }
      updateDictionaryChrome(meta);
    },
    onNavigateBible: (parsed) => {
      openBibleFromApp(parsed);
    }
  });

  initSelectionActionBar({
    onSearchBible: (text) => openUnifiedSearchDialog({
      kind: 'bible',
      initialQuery: text,
      autoRun: true
    }),
    onSearchDictionary: (text) => openDictionaryFromApp(text),
    onSearchCommentary: (text) => openUnifiedSearchDialog({
      kind: 'commentary',
      initialQuery: text,
      autoRun: true
    }),
    onSearchUnified: (text) => openUnifiedSearchDialog({
      kind: '',
      initialQuery: text,
      autoRun: true
    }),
    onSendToNote: (text) => {
      sendSelectedTextToNote(text, {
        ctx: getCurrentSelectionContext(),
        onNotesChanged: () => {
          if (currentWorkspace === 'bible') renderReader({ resetScroll: false });
        },
        showToast
      }).catch((err) => {
        showToast(err && err.message ? err.message : 'Erro ao enviar trecho para nota.');
      });
    },
    onSendToStudy: (text) => {
      sendSelectedTextToStudy(text, {
        ctx: getCurrentSelectionContext(),
        showToast
      });
    },
    onSendToAi: (text) => openGeminiAiDialog({
      initialPrompt: text,
      autoSend: false,
      restoreMemory: false
    }),
    onToast: showToast
  });

  bindShellEvents();
  bindStateEvents();

  await syncPermissionAndData();
  await restoreInitialWorkspace();

  // Pré-voo Go Bible (18/12/2026): a imagem de abertura FICA até as 67
  // verificações concluírem (correção do Fabio no mesmo dia — nada de
  // entrar antes nem de pílula sobre o aplicativo). Se ele sair para
  // outro aplicativo no meio, o serviço dedicado mantém a verificação
  // rodando em segundo plano e, ao voltar, a imagem continua até concluir
  // (ver preflight.js). Por isso o bootstrap aguarda o pré-voo.
  let preflightStateRestored = false;
  const capturePreflightState = () => {
    // A partir daqui a verificação navega por todas as áreas: a
    // memória de áreas não grava nada até a restauração (lote A2).
    setWorkspacePersistenceSuspended(true);
    const memSnapshot = new Map();
    try {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key && /workspace|_mem_|visual_studio|exegesis/.test(key)) {
          memSnapshot.set(key, window.localStorage.getItem(key));
        }
      }
    } catch (err) { /* sem snapshot: restaura só a área/passagem */ }
    const location = store.getState();
    return {
      workspace: currentWorkspace,
      location: {
        book: location.book,
        chapter: location.chapter,
        verse: location.verse
      },
      memSnapshot
    };
  };
  const restorePreflightState = async (state) => {
    if (!state) return;
    try {
      for (const [key, value] of state.memSnapshot || []) {
        if (value === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, value);
      }
    } catch (err) { /* mantém o estado atual */ }
    // `mem` em memória está sujo com as telas de teste: recarrega do
    // snapshot restaurado antes de retomar a gravação, senão o próximo
    // flush sobrescreve a restauração.
    reloadWorkspaceStateFromStorage();
    setWorkspacePersistenceSuspended(false);
    preflightStateRestored = true;
    // O pré-voo navega por todas as áreas: a passagem do usuário é
    // restaurada ao pausar e ao fim, mesmo se alguma tela a tiver mexido.
    const nowLocation = store.getState();
    if (Number(nowLocation.book) !== Number(state.location.book)
      || Number(nowLocation.chapter) !== Number(state.location.chapter)
      || Number(nowLocation.verse) !== Number(state.location.verse)) {
      store.setLocation(state.location.book, state.location.chapter, state.location.verse);
    }
    openWorkspaceById(state.workspace);
  };

  // Tarefas de fundo rodam só no lado principal; no segundo lado elas
  // duplicariam trabalho (inbox, filas, verificação de arquivos). Começam
  // depois do pré-voo, sem competir com a verificação de abertura.
  let backgroundTasksStarted = false;
  const startBackgroundTasks = () => {
    if (backgroundTasksStarted || isInSplitPane()) return;
    backgroundTasksStarted = true;
    setupDownloadInboxAutoSync({
      onSourcesUpdated: handleInboxSourcesUpdated,
      onPeopleUpdated: handleInboxPeopleUpdated,
      onMaculaUpdated: handleInboxMaculaUpdated
    });
    initEpubPdfQueueAutoResume();
    initLibraryAiAutopilot();
    verifyAllFilesOnStartup({ force: true }).catch(() => {});
    // Atualização pelo GitHub: fora do pré-voo e sem travar o uso (rede
    // nunca bloqueia a abertura nem vira erro dela).
    scheduleAppUpdateCheck();
  };

  const initialPreflightState = capturePreflightState();
  // Abertura limpa: fotografa as abas antes do pré-voo (só a área
  // restaurada) para podar depois as que a verificação criar ao
  // visitar todas as áreas — era isso que abria o aplicativo com
  // 13 abas. A aba atual e tarefas fixas são preservadas na poda.
  const tabsBeforePreflight = snapshotOpenTabIds();
  const preflightPromise = runStartupPreflight({
    openWorkspace: (id) => openWorkspaceById(id),
    openExegesis: (tab) => openExegesisDialog({ initialTab: tab, transient: true }),
    openVisualStudio: (tab) => openVisualStudioDialog({ initialTab: tab }),
    openTools: (tab) => openToolsDialog({ initialTab: tab, restoreMemory: false }),
    openSettings: (tab) => openSettingsSafe({ initialTab: tab }),
    closeSettings: () => closeModal(),
    isSplitPane: () => isInSplitPane(),
    captureState: capturePreflightState,
    restoreState: restorePreflightState,
    restore: () => restorePreflightState(initialPreflightState)
  });
  // Aguarda atrás da imagem de abertura. Falha inesperada do pré-voo nunca
  // prende o Fabio na imagem: esconde a splash e segue para o aplicativo.
  try {
    await preflightPromise;
  } catch (err) {
    appLogger.warn('PREFLIGHT', 'verificação de abertura', err);
    hideSplash();
  } finally {
    if (!preflightStateRestored) {
      // Pré-voo falhou antes de restaurar: descarta a memória suja das
      // telas de teste e retoma a gravação a partir do disco.
      reloadWorkspaceStateFromStorage();
      setWorkspacePersistenceSuspended(false);
    }
    // Poda as abas criadas pela verificação (a restauração já
    // reabriu a área inicial, que fica como aba atual).
    pruneTabsToSnapshot(tabsBeforePreflight);
    startBackgroundTasks();
  }

  // Fonte configurada no outro lado da tela dividida aparece neste:
  // o store anuncia a mudança e aqui relê fontes/módulos do nativo.
  try {
    const splitSync = new BroadcastChannel('estudo_biblico_split_sync_v1');
    let splitSyncTimer = 0;
    splitSync.onmessage = (ev) => {
      const data = ev && ev.data;
      if (!data || data.type !== 'sources-changed') return;
      if (data.from === (isInSplitPane() ? 'pane' : 'main')) return;
      window.clearTimeout(splitSyncTimer);
      splitSyncTimer = window.setTimeout(() => {
        syncPermissionAndData().catch(() => {});
      }, 250);
    };
  } catch (err) { /* sem BroadcastChannel: vale ao reabrir */ }

  window.__APP_MAIN_LOADED__ = true;
}

bootstrap().catch((err) => {
  hideSplash();
  appLogger.error('BOOTSTRAP', err && err.message ? err.message : 'Erro ao iniciar aplicativo.', err);
  showToast(err && err.message ? err.message : 'Erro ao iniciar aplicativo.');
  console.error('[app] Falha no bootstrap:', err);
});

// FIM app.js

import { nativeBridge } from '../bridge/native-bridge.js';
import { initEpubPdfQueueAutoResume } from '../ui/tools-epub-pdf-queue.js';
import { initLibraryAiAutopilot } from '../ai/library-ai-autopilot.js';
import { store } from './store.js';

import { formatReference } from './canon.js';
import {
  appLogger,
  registerDiagnosticProvider
} from './logger.js';


import { initGlobalBibleRefs } from './bible-refs.js';
import { initA11yNames } from './a11y-names.js';
import { initMarkupAreas } from '../ui/markup-areas.js';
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
  setWorkspacePersistenceSuspended,
  reloadWorkspaceStateFromStorage
} from './workspace-state.js';
import {
  initWorkspaceTopbarBridge,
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







import {
  isTocTitle,
  loadMapMarkersForChapter,
  isMapReaderAvailable,
  listAllVisualModules
} from '../formats/map-service.js';
import {
  isOfflineCacheSupported,
  getOfflineCacheStats
} from '../formats/offline-cache.js';






import { getLibraryStatsSnapshot } from '../formats/library-service.js';
import {
  ensureBiblePlacesLoaded,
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
  resolvePeopleDbPath,
  getPeopleDatasetInfo
} from '../formats/people-service.js';
import { getEventsDatasetInfo } from '../formats/events-service.js';
import { getXrefDatasetInfo } from '../formats/xref-service.js';
import { getFileNameFromPath } from '../formats/fs-internal-lookup.js';

import {
  initReaderView,
  renderReader,
  loadBooksForBible,
  loadChaptersForBible
} from '../ui/reader-view.js';
import {
  initCommentaryView,
  renderCommentaryView
} from '../ui/commentary-view.js';
import {
  initDictionaryView,
  setActiveDictionaryModule,
  loadFirstOrCurrentEntry,
  openDictionaryEntry,
  getDictionaryViewState
} from '../ui/dictionary-view.js';







import { registerGeminiAppBridge } from '../ai/gemini-app-bridge.js';



import {
  openAiQuickAssistant,
  closeAiQuickAssistant,
  initAiQuickAssistantBar
} from '../ui/ai-quick-assistant.js';
import { initTtsPlayerBar } from '../ui/tts-player-bar.js';


import { ensureXrefStyles } from '../ui/xref-modal.js';
import {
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
  ensureMaculaPanelStyles
} from '../ui/macula-verse-panel.js';

import {
  openFootnoteModal,
  closeModal,
  setModalAiQuickHandler,
  registerBibleNavigationLoader
} from '../ui/nav-modal.js';
import { openSettingsModal } from '../ui/sources-modal.js';
import {
  setupDownloadInboxAutoSync,
  runDownloadInboxCheck,
  triggerDownloadInboxCheck
} from '../ui/inbox-organizer-modal.js';
import {
  recordRecentModule,
  closeShellPopover
} from '../ui/shell-menus.js';
import { WORKSPACE_META } from '../ui/ui-icons.js';
import {
  initThemedSelectPopover,
  closeThemedSelectPopover
} from '../ui/themed-select-popover.js';
import {
  sendSelectedTextToNote,
  sendSelectedTextToStudy
} from '../ui/selection-notes-helper.js';
import {
  initGlobalSplitScreen,
  isInSplitPane
} from '../ui/global-split-screen.js';
import {
  runStartupPreflight,
  hideSplash
} from './preflight.js';
import { scheduleAppUpdateCheck } from './app-update.js';
import { scheduleDriveModuleUpdateCheck } from '../formats/drive-module-updates.js';
import { installUsageLearningHooks } from '../formats/mj-drive-box.js';
import { scheduleDeviceSync } from '../formats/device-sync-service.js';
import { scheduleErrorReportSync } from '../formats/drive-error-report.js';
import { initMjPrint } from '../formats/mj-print.js';
import { initPhoneMode } from './phone-mode.js';
import { createAppNavigation } from './app-navigation.js';
import { createAppChrome } from './app-chrome.js';
import { createAppSourcesSync } from './app-sources-sync.js';
import {
  createAppWorkspaces,
  READER_WORKSPACES,
  MODAL_ROOT_WORKSPACES
} from './app-workspaces.js';
import { createAppCrossLinks } from './app-cross-links.js';
import { createAppShellBindings } from './app-shell-bindings.js';

initPhoneMode();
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
    detail: hasFilter ? `${visualCount} ${Number(visualCount)===1?'módulo':'módulos'} visual(is)` : 'Serviço incompleto'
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
// Marcações (caneta) nas quatro áreas + Estudo: controlador único global.
initMarkupAreas();

const EXEGESIS_WS_FLAG_KEY = 'estudo_biblico_ws_exegesis_active_v1';


// Estado mutável compartilhado com os módulos do lote A23c
// (app-workspaces/app-cross-links/app-shell-bindings leem e escrevem
// aqui pelo contexto; nomes e valores iniciais são os de sempre).
const appState = {
  currentWorkspace: 'bible',
  pendingScrollVerse: null,
  suppressModeAutoLoad: false,
  suppressModuleAutoLoad: false,
  suppressLocationAutoLoad: false,
  suppressSourcesUpdated: false,
  maculaDbSnapshot: null
};
const jumpHistory = [];

// Lote A23b: navegação, chrome e sincronização de fontes em módulos
// próprios; o estado mutável compartilhado entra por função.
const {
  getWorkspaceTabSubtitle,
  formatCompactRef,
  getPreferredModuleLabel,
  getActiveDictionaryTerm,
  syncJumpBackButton,
  pushCurrentBibleJumpOrigin,
  highlightAndScrollToVerse
} = createAppNavigation({
  jumpHistory,
  onGoBack: () => goBackFromBibleJump()
});
const {
  applyVisualPrefs,
  showToast,
  updateCommentaryChrome,
  updateDictionaryChrome,
  syncModeChrome: syncModeChromeRaw,
  paintReaderAreaLoading
} = createAppChrome({
  getCurrentWorkspace: () => appState.currentWorkspace,
  closeTransientUi: () => closeTransientUi(),
  formatCompactRef,
  getPreferredModuleLabel
});

// Coerência área × modo × barra (Fabio, 20/12/2026 20:49–20:50:
// busca mandou para a Bíblia e o conteúdo era do Dicionário, com a
// barra mostrando Mt 1:1 e a versão da Bíblia sobre o verbete).
// Se a área marcada e o modo do leitor divergirem entre Bíblia/
// Comentários/Dicionário, o modo (que pintou o conteúdo) vence e a
// área marcada é corrigida antes de sincronizar a barra — rolagem,
// gestos e menus passam a apontar para a tela que está na frente.
function syncModeChrome() {
  const ws = appState.currentWorkspace;
  const mode = store.getActiveMode();
  if (READER_WORKSPACES.has(ws) && READER_WORKSPACES.has(mode) && ws !== mode) {
    markActiveWorkspace(mode);
  }
  syncModeChromeRaw();
}
const {
  syncDictionariesFromStore,
  handleInboxSourcesUpdated,
  handleInboxPeopleUpdated,
  handleInboxMaculaUpdated,
  syncPermissionAndData,
  syncPeopleDbFromNative,
  syncMaculaDbFromNative,
  verifyAllFilesOnStartup
} = createAppSourcesSync({
  setSuppressSourcesUpdated: (v) => { appState.suppressSourcesUpdated = v; },
  setMaculaDbSnapshot: (v) => { appState.maculaDbSnapshot = v; },
  getCurrentWorkspace: () => appState.currentWorkspace,
  updateDictionaryChrome
});

// Lote A23c: áreas pesadas sob demanda, ligações entre áreas e
// ligações da casca. O contexto leva estado e ajudantes; as funções
// de cada módulo chamam as dos outros por aqui (ligação tardia).
const appCtx = {
  state: appState,
  jumpHistory,
  markActiveWorkspace: (ws) => markActiveWorkspace(ws),
  closeTransientUi: () => closeTransientUi(),
  saveCurrentReaderScroll: () => saveCurrentReaderScroll(),
  enterReaderWorkspace: (m, o) => enterReaderWorkspace(m, o),
  renderActiveMode: (o) => renderActiveMode(o),
  openSettingsSafe: (o) => openSettingsSafe(o),
  openDownloadInboxDialog: () => openDownloadInboxDialog(),
  openMaculaPanelDialog: (o) => openMaculaPanelDialog(o),
  openQuickAiDialog: (o) => openQuickAiDialog(o),
  getCurrentSelectionContext: () => getCurrentSelectionContext(),
  applyVisualPrefs,
  showToast,
  syncModeChrome,
  paintReaderAreaLoading,
  updateCommentaryChrome,
  updateDictionaryChrome,
  getWorkspaceTabSubtitle,
  formatCompactRef,
  getPreferredModuleLabel,
  getActiveDictionaryTerm,
  syncJumpBackButton,
  pushCurrentBibleJumpOrigin,
  highlightAndScrollToVerse,
  syncDictionariesFromStore,
  syncPermissionAndData,
  syncPeopleDbFromNative,
  syncMaculaDbFromNative,
  verifyAllFilesOnStartup,
  handleInboxSourcesUpdated,
  handleInboxPeopleUpdated,
  handleInboxMaculaUpdated,
  openWorkspaceById: (ws) => openWorkspaceById(ws),
  closeWorkspaceById: (ws, o) => closeWorkspaceById(ws, o),
  closeAllDockedWorkspaces: (o) => closeAllDockedWorkspaces(o),
  openLibraryDialog: (o) => openLibraryDialog(o),
  openExegesisDialog: (o) => openExegesisDialog(o),
  openMapsDialog: (a, b, o) => openMapsDialog(a, b, o),
  openPhotosDialog: (o) => openPhotosDialog(o),
  openPeopleDialog: (o) => openPeopleDialog(o),
  openEventsDialog: (o) => openEventsDialog(o),
  openVisualStudioDialog: (o) => openVisualStudioDialog(o),
  openSacrificesDialog: (o) => openSacrificesDialog(o),
  openHarpaDialog: (o) => openHarpaDialog(o),
  openGeminiAiDialog: (o) => openGeminiAiDialog(o),
  openToolsDialog: (o) => openToolsDialog(o),
  openXrefsDialog: (o) => openXrefsDialog(o),
  openUnifiedSearchDialog: (o) => openUnifiedSearchDialog(o),
  cancelPendingWorkspaceOpens: () => cancelPendingWorkspaceOpens(),
  clearBibleSearchSessionIfLoaded: () => clearBibleSearchSessionIfLoaded(),
  openEventsForPlaceTarget: (o) => openEventsForPlaceTarget(o),
  openPersonPlaceTarget: (o) => openPersonPlaceTarget(o),
  handleTapUnlinkedWord: (o) => handleTapUnlinkedWord(o),
  openShebanqFreqDialog: (o) => openShebanqFreqDialog(o),
  openEventPersonTarget: (o) => openEventPersonTarget(o),
  openEventPlaceTarget: (o) => openEventPlaceTarget(o),
  handleOpenCompanionGroup: (o) => handleOpenCompanionGroup(o),
  findBibleContainingBook: (a, b) => findBibleContainingBook(a, b),
  navigateToBibleReference: (a, o) => navigateToBibleReference(a, o),
  goBackFromBibleJump: () => goBackFromBibleJump(),
  openTermInDictionary: (a, o) => openTermInDictionary(a, o),
  openCommentaryPickerFrom: (a) => openCommentaryPickerFrom(a),
  openCommentaryFromSearch: (o) => openCommentaryFromSearch(o),
  openDictionaryFromSearch: (o) => openDictionaryFromSearch(o)
};
const {
  cancelPendingWorkspaceOpens,
  clearBibleSearchSessionIfLoaded,
  openWorkspaceById,
  closeWorkspaceById,
  closeAllDockedWorkspaces,
  openLibraryDialog,
  openExegesisDialog,
  openMapsDialog,
  openPhotosDialog,
  openPeopleDialog,
  openEventsDialog,
  openVisualStudioDialog,
  openSacrificesDialog,
  openHarpaDialog,
  openGeminiAiDialog,
  openToolsDialog,
  openXrefsDialog,
  openUnifiedSearchDialog
} = createAppWorkspaces(appCtx);
const {
  openEventsForPlaceTarget,
  openPersonPlaceTarget,
  handleTapUnlinkedWord,
  openShebanqFreqDialog,
  openEventPersonTarget,
  openEventPlaceTarget,
  handleOpenCompanionGroup,
  findBibleContainingBook,
  navigateToBibleReference,
  goBackFromBibleJump,
  openTermInDictionary,
  openCommentaryPickerFrom,
  openCommentaryFromSearch,
  openDictionaryFromSearch
} = createAppCrossLinks(appCtx);
const { bindShellEvents, bindStateEvents } = createAppShellBindings(appCtx);
function markActiveWorkspace(ws) {
  if (appState.currentWorkspace && appState.currentWorkspace !== ws) {
    clearWorkspaceTopbarOwner(appState.currentWorkspace);
  }
  appState.currentWorkspace = ws;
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

function closeTransientUi() {
  closeThemedSelectPopover();
  closeShellPopover();
  closeWordActionPopover();
  closeVerseActionsMenu();
  hideSelectionActionBar();
}

function saveCurrentReaderScroll() {
  if (!READER_WORKSPACES.has(appState.currentWorkspace)) return;
  const scrollBox = document.getElementById('reader-scroll');
  if (!scrollBox) return;
  setWorkspaceScroll(appState.currentWorkspace, scrollBox.scrollTop);
}

function getCurrentSelectionContext() {
  const st = store.getState();
  const ws = appState.currentWorkspace || store.getActiveMode() || 'bible';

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
  if (MODAL_ROOT_WORKSPACES.has(appState.currentWorkspace)) {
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
    workspaceHint: appState.currentWorkspace,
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

async function enterReaderWorkspace(targetMode, { resetScroll = false } = {}) {
  cancelPendingWorkspaceOpens();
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
    appState.suppressModeAutoLoad = true;
    store.setActiveMode(next);
    appState.suppressModeAutoLoad = false;
  }

  syncModeChrome();
  await renderActiveMode({ resetScroll });
}

async function renderActiveMode({ resetScroll = false } = {}) {
  syncModeChrome();
  const mode = store.getActiveMode();
  // Barra já é da área de destino: se o conteúdo pintado ainda é de
  // outra área de leitura, sai na hora (estado de abertura), nunca
  // verbete sob barra da Bíblia nem versículo sob barra do Dicionário.
  paintReaderAreaLoading(mode);
  const scrollBox = document.getElementById('reader-scroll');

  if (mode === 'dictionary') {
    const dState = getDictionaryViewState() || {};
    const savedDict = getWorkspaceState('dictionary');
    if (!dState.currentEntry && savedDict && savedDict.lastWord) {
      // Restauração fiel (20/12/2026): reabrir o verbete no módulo em
      // que ele estava, não no dicionário ativo/padrão — senão, após
      // o Android encerrar o processo em segundo plano, o mesmo nome
      // podia abrir em outro dicionário.
      const opened = await openDictionaryEntry(savedDict.lastWord, {
        modulePath: savedDict.lastModulePath || (store.getActiveDictionary() || {}).path || '',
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
        // Imagens do verbete assentam depois e mudam a altura:
        // reaplicar uma vez, só se ele ainda não rolou por conta.
        window.setTimeout(() => {
          if (Math.abs(scrollBox.scrollTop - savedTop) > 4
            && scrollBox.scrollTop < savedTop) {
            scrollBox.scrollTop = savedTop;
          }
        }, 600);
      }
    }
    syncModeChrome();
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
    syncModeChrome();
    return;
  }

  const verseTarget = appState.pendingScrollVerse;
  appState.pendingScrollVerse = null;
  const savedBibleTop = !resetScroll && !verseTarget ? getWorkspaceScroll('bible') : null;

  await renderReader({
    resetScroll,
    restoreScrollTop: savedBibleTop,
    scrollToVerse: verseTarget
  });

  const st = store.getState();
  updateLastBibleRef(st.book, st.chapter, st.verse);
  refreshWorkspaceTabSubtitle('bible');
  syncModeChrome();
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
      appState.suppressModeAutoLoad = true;
      store.setActiveMode(savedWs);
      appState.suppressModeAutoLoad = false;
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

  if (savedWs === 'library') await openLibraryDialog({ restoreMemory: true });
  else if (savedWs === 'exegesis') await openExegesisDialog({ restoreMemory: true });
  else if (savedWs === 'maps') await openMapsDialog(null, null, { restoreMemory: true });
  else if (savedWs === 'photos') await openPhotosDialog({ restoreMemory: true });
  else if (savedWs === 'timeline') await openEventsDialog({ restoreMemory: true });
  else if (savedWs === 'people') await openPeopleDialog({ restoreMemory: true });
  else if (savedWs === 'visual_studio') await openVisualStudioDialog({ restoreMemory: true });
  else if (savedWs === 'sacrifices') await openSacrificesDialog({ restoreMemory: true });
  else if (savedWs === 'gemini_ai') await openGeminiAiDialog({ restoreMemory: true });
  else if (savedWs === 'tools') await openToolsDialog({ restoreMemory: true });
  else if (savedWs === 'search') await openUnifiedSearchDialog({ restoreMemory: true });
  else if (savedWs === 'harpa') await openHarpaDialog({ restoreMemory: true });
  else {
    markActiveWorkspace(store.getActiveMode());
    syncModeChrome();
  }
}

async function bootstrap() {
  applyVisualPrefs(store.getPrefs());
  initA11yNames();
  initWorkspaceTopbarBridge();

  initAppTabsAndResources({
    getCurrentWorkspace: () => appState.currentWorkspace,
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

  ensureXrefStyles();
  ensureWordActionStyles();
  ensureVerseActionsMenuStyles();
  ensureMaculaPanelStyles();
  ensureAllGeoLayersLoaded().catch(() => {});
  ensureAerialPhotosLoaded().catch(() => {});

  setModalAiQuickHandler(() => {
    openQuickAiDialog();
  });

  initAiQuickAssistantBar({
    getWorkspaceHint: () => appState.currentWorkspace,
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

  // Contexto leve de cada erro (Fabio, 25/12/2026): onde ele estava
  // quando falhou, sem coletar estatística de todos os serviços.
  appLogger.setLightContextProvider(() => {
    const st = store.getState();
    const bible = store.getActiveBible();
    const cmt = store.getActiveCommentary();
    const dict = store.getActiveDictionary();
    return {
      telaAtiva: appState.currentWorkspace,
      modoLeitor: store.getActiveMode(),
      passagem: formatReference(st.book, st.chapter, st.verse || 1),
      bibliaAtiva: bible ? getPreferredModuleLabel(bible, '', 'bible') : '',
      comentarioAtivo: cmt ? getPreferredModuleLabel(cmt, '', 'commentary') : '',
      dicionarioAtivo: dict ? getPreferredModuleLabel(dict, '', 'dictionary') : ''
    };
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
      ? `${libraryInfo.totalBooks} ${Number(libraryInfo.totalBooks)===1?'livro':'livros'}`
      : 'Não aberta nesta sessão';
    const maculaLabel = appState.maculaDbSnapshot && appState.maculaDbSnapshot.valid
      ? `${getFileNameFromPath(appState.maculaDbSnapshot.path)} (${appState.maculaDbSnapshot.tokensCount || 0} tokens)`
      : 'Aguardando macula_bible.db';

    return {
      'Ambiente nativo': nativeBridge.isNative() ? 'Android (Capacitor)' : 'Navegador Web',
      'Permissão arquivos': st.hasStoragePermission ? 'Concedida' : 'Negada',
      'Tela ativa': appState.currentWorkspace,
      'Modo leitor': store.getActiveMode(),
      'Módulos carregados': `${store.getBibles().length} ${Number(store.getBibles().length)===1?'Bíblia':'Bíblias'}, ${store.getCommentaries().length} ${Number(store.getCommentaries().length)===1?'Comentário':'Comentários'}, ${store.getDictionaries().length} ${Number(store.getDictionaries().length)===1?'Dicionário':'Dicionários'}`,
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
        // Gravar já (não agendar): se o Android encerrar o processo
        // em segundo plano, o verbete/módulo restaurado é este.
        patchWorkspaceState('dictionary', {
          ...(meta.entryWord ? { lastWord: meta.entryWord } : {}),
          ...(meta.activeModule && meta.activeModule.path ? { lastModulePath: meta.activeModule.path } : {})
        }, { immediate: true });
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
          if (appState.currentWorkspace === 'bible') renderReader({ resetScroll: false });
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

  // Pré-voo Go Bible (18/12/2026): sem tocar em nada, a imagem de
  // abertura FICA até as verificações concluírem (correção do Fabio no
  // mesmo dia — nada de entrar antes nem de pílula sobre o aplicativo).
  // Se ele sair para outro aplicativo no meio, o serviço dedicado mantém
  // a verificação rodando em segundo plano e, ao voltar, a imagem
  // continua até concluir (ver preflight.js). Por isso o bootstrap
  // aguarda o pré-voo. Exceção escolhida por ele em 22/12/2026 às 19:25:
  // o botãozinho "Início rápido" sobre a imagem — tocando, ele entra e a
  // parte sem tela da verificação continua em segundo plano; os ganchos
  // abaixo liberam memória de áreas, abas e tarefas de fundo sem que o
  // fim da verificação sobrescreva o que ele fizer depois de entrar.
  let preflightStateRestored = false;
  let preflightQuickEntered = false;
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
      workspace: appState.currentWorkspace,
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
    // Módulos do Drive: mesma disciplina (fora do pré-voo, silêncio
    // sem novidade); baixou, registra pelo organizador de Download.
    scheduleDriveModuleUpdateCheck({
      onDownloaded: () => { triggerDownloadInboxCheck(); }
    });
    // Caixa da MJ: contagem agregada de uso (só aberturas, sem
    // conteúdo, com interruptor em Fontes) para sugestões da MJ.
    installUsageLearningHooks();
    // Print para a MJ (Fabio, 25/12/2026): nenhum botão visível em
    // tela nenhuma; só tirar um print com o Go Bible na tela (ou
    // compartilhar uma imagem para ele) abre a caixinha de envio.
    initMjPrint();
    // Sincronização tablet x celular (notas, Editor, marcações):
    // mesma disciplina — depois do pré-voo, silêncio sem conexão.
    scheduleDeviceSync();
    // Documento de erros no Drive (Fabio, 25/12/2026): erro novo ou
    // mudança sobe sozinho para Módulos criados/Erros do aplicativo,
    // para a MJ ler e corrigir sem ele mandar log. Silêncio na tela.
    scheduleErrorReportSync();
  };

  // Fechamento do bootstrap uma vez só: no caminho normal roda depois do
  // pré-voo; pelo início rápido roda ao entrar, para o aplicativo ser
  // considerado carregado (erro posterior não vira erro fatal de abertura)
  // e a sincronização com o outro lado da divisão já valer.
  let bootstrapFinished = false;
  const finishBootstrapOnce = () => {
    if (bootstrapFinished) return;
    bootstrapFinished = true;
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
    restore: () => restorePreflightState(initialPreflightState),
    // Início rápido: ele entrou. Memória de áreas volta a gravar sem
    // sobrescrever a navegação dele com o snapshot de antes da
    // verificação; abas de teste só são podadas se os testes de tela já
    // tinham começado (antes disso, aba aberta é dele). Tarefas de fundo
    // só depois das pré-cargas, para não disputar com a verificação.
    onQuickStartEnter: ({ navStarted = false, preloadDone = false } = {}) => {
      preflightQuickEntered = true;
      preflightStateRestored = true;
      setWorkspacePersistenceSuspended(false);
      if (navStarted) pruneTabsToSnapshot(tabsBeforePreflight);
      finishBootstrapOnce();
      if (preloadDone) startBackgroundTasks();
    },
    onQuickStartBackgroundReady: () => {
      finishBootstrapOnce();
      startBackgroundTasks();
    }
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
      // telas de teste e retoma a gravação a partir do disco. Pelo
      // início rápido ele já entrou e a memória é dele: não recarregar
      // (preflightStateRestored já vem marcado nesse caminho).
      reloadWorkspaceStateFromStorage();
      setWorkspacePersistenceSuspended(false);
    }
    if (!preflightQuickEntered) {
      // Poda as abas criadas pela verificação (a restauração já
      // reabriu a área inicial, que fica como aba atual). Pelo início
      // rápido a poda já foi feita ao entrar, se cabia: podar de novo
      // aqui apagaria aba que ele abriu usando o aplicativo.
      pruneTabsToSnapshot(tabsBeforePreflight);
    }
    startBackgroundTasks();
    finishBootstrapOnce();
  }
}

bootstrap().catch((err) => {
  hideSplash();
  appLogger.error('BOOTSTRAP', err && err.message ? err.message : 'Erro ao iniciar aplicativo.', err);
  showToast(err && err.message ? err.message : 'Erro ao iniciar aplicativo.');
  console.error('[app] Falha no bootstrap:', err);
});

// FIM app.js

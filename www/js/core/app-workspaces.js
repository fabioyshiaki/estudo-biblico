/**
 * Áreas de trabalho pesadas com carregamento sob demanda (lote A23c):
 * Estúdio Visual, Estudo, Biblioteca, Mapas, Fotos, Pessoas, Linha do
 * Tempo, IA, Ferramentas, Harpa, Busca e Sacrifícios só são lidos e
 * interpretados na primeira abertura (import() dinâmico local, sem
 * rede). Na abertura do aplicativo o pré-voo navega por todas atrás
 * da imagem e aguarda cada carga, então nada atrasa a entrada nem
 * quebra a verificação; depois, abrir de novo é imediato (cache).
 * Ordem preservada: o módulo carrega ANTES de salvar rolagem, fechar
 * áreas ou marcar a área ativa — estado e rolagem ficam como antes.
 * Troca rápida de área cancela a abertura antiga (sequência), e
 * falha de carga vira aviso em pt-BR sem trocar de área.
 * Entrada: contexto do app.js (estado e ajudantes). Saída: abridores
 * assíncronos (promessa resolvida com a tela montada) e fechadores
 * que só agem em módulo já carregado.
 */
import { store } from './store.js';
import { appLogger } from './logger.js';
import { clearWorkspaceTopbarOwner } from './workspace-topbar-bridge.js';
import { closeAiQuickAssistant } from '../ui/ai-quick-assistant.js';
import { closeMaculaVersePanel } from '../ui/macula-verse-panel.js';
import { closeVerseActionsMenu } from '../ui/verse-actions-menu.js';
import { hideSelectionActionBar } from '../ui/selection-action-bar.js';
import { openBibleFromApp, captureActiveTabSnapshot } from './app-tabs-bridge.js';
import { renderReader } from '../ui/reader-view.js';

import { buildPersonDictionaryCandidates } from '../ui/selection-notes-helper.js';
import { openDictionaryFromApp } from './app-tabs-bridge.js';

export const READER_WORKSPACES = new Set(['bible', 'commentary', 'dictionary']);
export const MODAL_ROOT_WORKSPACES = new Set(['maps', 'photos', 'search']);

const WORKSPACE_LOADERS = {
  library: () => import('../ui/library-modal.js'),
  exegesis: () => import('../ui/exegesis-modal.js'),
  maps: () => import('../ui/map-viewer-modal.js'),
  photos: () => import('../ui/photo-viewer-modal.js'),
  visual_studio: () => import('../ui/visual-studio-modal.js'),
  sacrifices: () => import('../ui/sacrifices-panel-view.js'),
  gemini_ai: () => import('../ui/gemini-studio-modal.js'),
  harpa: () => import('../ui/harpa-crista-view.js'),
  tools: () => import('../ui/tools-workspace-modal.js'),
  people: () => import('../ui/people-tree-modal.js'),
  timeline: () => import('../ui/events-timeline-modal.js'),
  search: () => import('../ui/bible-search-modal.js')
};
const WORKSPACE_CLOSE_FN = {
  library: 'closeLibraryModal',
  exegesis: 'closeExegesisModal',
  maps: 'closeMapViewerModal',
  photos: 'closePhotoViewerModal',
  visual_studio: 'closeVisualStudioModal',
  sacrifices: 'closeSacrificesWorkspaceModal',
  gemini_ai: 'closeGeminiStudioModal',
  harpa: 'closeHarpaModal',
  tools: 'closeToolsWorkspaceModal',
  people: 'closePeopleTreeModal',
  timeline: 'closeEventsTimelineModal',
  search: 'closeUnifiedSearchModal'
};
const loadedWorkspaces = new Map();
const loadingWorkspaces = new Map();

export function createAppWorkspaces(ctx) {
  let openSeq = 0;

  async function loadWorkspace(name) {
    if (loadedWorkspaces.has(name)) return loadedWorkspaces.get(name);
    if (!loadingWorkspaces.has(name)) {
      loadingWorkspaces.set(name, WORKSPACE_LOADERS[name]()
        .then((mod) => { loadedWorkspaces.set(name, mod); return mod; })
        .catch((err) => {
          loadingWorkspaces.delete(name);
          appLogger.warn('WORKSPACE', `Falha ao carregar a área ${name}.`, err);
          ctx.showToast('Não foi possível abrir esta área agora. Tente de novo.');
          return null;
        }));
    }
    return loadingWorkspaces.get(name);
  }

  function closeLoadedWorkspace(name, opts) {
    const mod = loadedWorkspaces.get(name);
    const fn = mod && mod[WORKSPACE_CLOSE_FN[name]];
    if (typeof fn === 'function') fn(opts);
  }

  function cancelPendingWorkspaceOpens() { openSeq++; }

  function clearBibleSearchSessionIfLoaded() {
    const mod = loadedWorkspaces.get('search');
    if (mod && typeof mod.clearBibleSearchSession === 'function') {
      mod.clearBibleSearchSession();
    }
  }

  function openWorkspaceById(ws) {
    const target = String(ws || 'bible').trim().toLowerCase();
    if (READER_WORKSPACES.has(target)) {
      return ctx.enterReaderWorkspace(target, { resetScroll: false });
    }
    if (target === 'library') return openLibraryDialog({ restoreMemory: true });
    else if (target === 'exegesis') return openExegesisDialog({ restoreMemory: true });
    else if (target === 'maps') return openMapsDialog(null, null, { restoreMemory: true });
    else if (target === 'photos') return openPhotosDialog({ restoreMemory: true });
    else if (target === 'timeline') return openEventsDialog({ restoreMemory: true });
    else if (target === 'people') return openPeopleDialog({ restoreMemory: true });
    else if (target === 'visual_studio') return openVisualStudioDialog({ restoreMemory: true });
    else if (target === 'sacrifices') return openSacrificesDialog({ restoreMemory: true });
    else if (target === 'gemini_ai') return openGeminiAiDialog({ restoreMemory: true });
    else if (target === 'tools') return openToolsDialog({ restoreMemory: true });
    else if (target === 'search') return openUnifiedSearchDialog({ restoreMemory: true });
    else if (target === 'harpa') return openHarpaDialog({ restoreMemory: true });
    else return ctx.enterReaderWorkspace('bible', { resetScroll: false });
  }

  function closeWorkspaceById(ws, { keepTab = false } = {}) {
    const target = String(ws || '').trim().toLowerCase();
    if (target === 'library') {
      closeLoadedWorkspace('library', { destroy: !keepTab });
      return;
    }
    if (target === 'exegesis') closeLoadedWorkspace('exegesis');
    else if (target === 'maps') closeLoadedWorkspace('maps');
    else if (target === 'photos') closeLoadedWorkspace('photos');
    else if (target === 'timeline') closeLoadedWorkspace('timeline');
    else if (target === 'people') closeLoadedWorkspace('people');
    else if (target === 'visual_studio') closeLoadedWorkspace('visual_studio');
    else if (target === 'sacrifices') closeLoadedWorkspace('sacrifices');
    else if (target === 'gemini_ai') closeLoadedWorkspace('gemini_ai');
    else if (target === 'tools') closeLoadedWorkspace('tools');
    else if (target === 'search') closeLoadedWorkspace('search');
    else if (target === 'harpa') closeLoadedWorkspace('harpa');
    else if (READER_WORKSPACES.has(target)) ctx.saveCurrentReaderScroll();
  }


  function closeAllDockedWorkspaces({ keep = '' } = {}) {
    // Miniatura da aba que está saindo: captura ANTES de fechar e
    // destruir a área acoplada. Capturar depois (na marcação da
    // área nova) achava o overlay já removido e Estudo, Linha do
    // Tempo e Personagens ficavam sem imagem nas Abas abertas
    // (relato de Fabio, 19/12/2026 21:19).
    captureActiveTabSnapshot();
    closeAiQuickAssistant();
    closeMaculaVersePanel();
    closeVerseActionsMenu();
    hideSelectionActionBar();
    if (keep !== 'library') closeLoadedWorkspace('library');
    if (keep !== 'exegesis') closeLoadedWorkspace('exegesis');
    if (keep !== 'maps') closeLoadedWorkspace('maps');
    if (keep !== 'photos') closeLoadedWorkspace('photos');
    if (keep !== 'timeline') closeLoadedWorkspace('timeline');
    if (keep !== 'people') closeLoadedWorkspace('people');
    if (keep !== 'visual_studio') closeLoadedWorkspace('visual_studio');
    if (keep !== 'sacrifices') closeLoadedWorkspace('sacrifices');
    if (keep !== 'gemini_ai') closeLoadedWorkspace('gemini_ai');
    if (keep !== 'tools') closeLoadedWorkspace('tools');
    if (keep !== 'search') closeLoadedWorkspace('search');
    if (keep !== 'harpa') closeLoadedWorkspace('harpa');

    if (!keep) {
      clearWorkspaceTopbarOwner();
    }

    if (!keep || !MODAL_ROOT_WORKSPACES.has(keep)) {
      const root = document.getElementById('modal-root');
      if (root) root.classList.remove('is-ws-docked');
    }
  }


  async function openLibraryDialog({ restoreMemory = true, initialBook = null } = {}) {
    const seq = ++openSeq;
    const mod = await loadWorkspace('library');
    if (!mod || seq !== openSeq) return;
    ctx.saveCurrentReaderScroll();
    ctx.closeTransientUi();
    closeAllDockedWorkspaces({ keep: 'library' });

    ctx.markActiveWorkspace('library');
    ctx.syncModeChrome();

    mod.openLibraryModal({
      docked: true,
      restoreMemory,
      initialBook,
      onNavigateBible: (parsed) => {
        if (!parsed || !parsed.book) return;
        openBibleFromApp(parsed);
      },
      onToast: ctx.showToast
    });
  }


  async function openExegesisDialog({
    initialTab = '',
    restoreMemory = false,
    book = 0,
    chapter = 0,
    verse = 0,
    xrefsPayload = null,
    transient = false
  } = {}) {
    const seq = ++openSeq;
    const mod = await loadWorkspace('exegesis');
    if (!mod || seq !== openSeq) return;
    ctx.saveCurrentReaderScroll();
    ctx.closeTransientUi();
    closeAllDockedWorkspaces({ keep: 'exegesis' });

    ctx.markActiveWorkspace('exegesis');
    ctx.syncModeChrome();

    const shouldRestore = restoreMemory || !initialTab;

    mod.openExegesisModal({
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

  async function openMapsDialog(
    markerInfo = null,
    initialPlace = null,
    { initialDrawer = '', initialRouteId = '', restoreMemory = false } = {}
  ) {
    const seq = ++openSeq;
    const mod = await loadWorkspace('maps');
    if (!mod || seq !== openSeq) return;
    ctx.saveCurrentReaderScroll();
    ctx.closeTransientUi();
    closeAllDockedWorkspaces({ keep: 'maps' });

    ctx.markActiveWorkspace('maps');
    ctx.syncModeChrome();

    const curState = store.getState();
    const targetBook = (markerInfo && Number(markerInfo.book)) || curState.book || 0;
    const targetChapter = (markerInfo && Number(markerInfo.chapter)) || curState.chapter || 0;
    const targetVerse = (markerInfo && Number(markerInfo.verse)) || curState.verse || 0;
    const shouldRestore = restoreMemory || (!markerInfo && !initialPlace && !initialDrawer && !initialRouteId);

    mod.openMapViewerModal({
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
        ctx.openEventsForPlaceTarget(payload);
      },
      onNavigateBible: (parsed) => {
        if (!parsed || !parsed.book) return;
        openBibleFromApp(parsed);
      }
    });
  }


  async function openPhotosDialog({
    markerInfo = null,
    initialPlace = null,
    initialQuery = '',
    initialTab = '',
    initialPlateId = '',
    restoreMemory = false
  } = {}) {
    const seq = ++openSeq;
    const mod = await loadWorkspace('photos');
    if (!mod || seq !== openSeq) return;
    ctx.saveCurrentReaderScroll();
    ctx.closeTransientUi();
    closeAllDockedWorkspaces({ keep: 'photos' });

    ctx.markActiveWorkspace('photos');
    ctx.syncModeChrome();

    const shouldRestore = restoreMemory || (!markerInfo && !initialPlace && !initialQuery && !initialTab && !initialPlateId);

    mod.openPhotoViewerModal({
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
        ctx.openPersonPlaceTarget({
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
        ctx.openEventsForPlaceTarget(payload);
      }
    });
  }


  async function openPeopleDialog({
    book = 0,
    chapter = 0,
    verse = 0,
    peopleList = [],
    initialPersonId = 0,
    initialMode = '',
    initialGroupIndex = -1,
    restoreMemory = false
  } = {}) {
    const seq = ++openSeq;
    const mod = await loadWorkspace('people');
    if (!mod || seq !== openSeq) return;
    ctx.saveCurrentReaderScroll();
    ctx.closeTransientUi();
    closeAllDockedWorkspaces({ keep: 'people' });

    ctx.markActiveWorkspace('people');
    ctx.syncModeChrome();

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

    mod.openPeopleTreeModal({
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
        ctx.openPersonPlaceTarget(payload);
      },
      onOpenSources: () => ctx.openSettingsSafe({
        initialTab: 'sources',
        initialKind: 'people'
      })
    });
  }


  async function openEventsDialog({
    book = 0,
    chapter = 0,
    verse = 0,
    eventsList = [],
    initialEventId = 0,
    initialMode = '',
    restoreMemory = false
  } = {}) {
    const seq = ++openSeq;
    const mod = await loadWorkspace('timeline');
    if (!mod || seq !== openSeq) return;
    ctx.saveCurrentReaderScroll();
    ctx.closeTransientUi();
    closeAllDockedWorkspaces({ keep: 'timeline' });

    ctx.markActiveWorkspace('timeline');
    ctx.syncModeChrome();

    const hasExplicit = Boolean(Number(initialEventId) > 0 || (Array.isArray(eventsList) && eventsList.length > 0));
    const shouldRestore = restoreMemory || !hasExplicit;

    mod.openEventsTimelineModal({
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
        ctx.openEventPersonTarget(payload);
      },
      onOpenPlace: (payload) => {
        ctx.openEventPlaceTarget(payload);
      }
    });
  }


  async function openVisualStudioDialog({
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
    const seq = ++openSeq;
    const mod = await loadWorkspace('visual_studio');
    if (!mod || seq !== openSeq) return;
    ctx.saveCurrentReaderScroll();
    ctx.closeTransientUi();
    closeAllDockedWorkspaces({ keep: 'visual_studio' });

    ctx.markActiveWorkspace('visual_studio');
    ctx.syncModeChrome();

    const hasExplicit = Boolean(initialTab || initialScopeType || Number(initialBook) > 0 || Number(initialChapter) > 0 || Number(initialVerse) > 0);
    const shouldRestore = restoreMemory || !hasExplicit;

    mod.openVisualStudioModal({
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
      onOpenDownloadInbox: () => ctx.openDownloadInboxDialog()
    });
  }

  // Sacrifícios mora no Estúdio Visual (decisão do Fabio em 16/12/2026):
  // todas as entradas antigas (etiqueta, evento, restauração, estado salvo)
  // abrem a aba Sacrifícios de lá, com a passagem preservada.

  async function openHarpaDialog({ restoreMemory = true } = {}) {
    const seq = ++openSeq;
    const mod = await loadWorkspace('harpa');
    if (!mod || seq !== openSeq) return;
    ctx.saveCurrentReaderScroll();
    ctx.closeTransientUi();
    closeAllDockedWorkspaces({ keep: 'harpa' });
    ctx.markActiveWorkspace('harpa');
    ctx.syncModeChrome();
    mod.openHarpaModal({ restoreMemory });
  }


  async function openGeminiAiDialog({
    initialPrompt = '',
    initialMode = '',
    autoSend = false,
    restoreMemory = true
  } = {}) {
    const seq = ++openSeq;
    const mod = await loadWorkspace('gemini_ai');
    if (!mod || seq !== openSeq) return;
    ctx.saveCurrentReaderScroll();
    ctx.closeTransientUi();
    closeAllDockedWorkspaces({ keep: 'gemini_ai' });

    ctx.markActiveWorkspace('gemini_ai');
    ctx.syncModeChrome();

    mod.openGeminiStudioModal({
      initialPrompt,
      initialMode,
      autoSend: Boolean(autoSend),
      docked: true,
      restoreMemory,
      onNavigateVerse: ({ book, chapter, verse }) => {
        if (!book || !chapter) return;
        openBibleFromApp({ book, chapter, verse: verse || 1 });
      },
      onOpenSettings: (opts) => ctx.openSettingsSafe(opts || { initialTab: 'gemini' }),
      onToast: ctx.showToast
    });
  }


  async function openToolsDialog({
    initialTab = '',
    initialFilePath = '',
    initialMeta = null,
    restoreMemory = true
  } = {}) {
    const seq = ++openSeq;
    const mod = await loadWorkspace('tools');
    if (!mod || seq !== openSeq) return;
    ctx.saveCurrentReaderScroll();
    ctx.closeTransientUi();
    closeAllDockedWorkspaces({ keep: 'tools' });

    ctx.markActiveWorkspace('tools');
    ctx.syncModeChrome();

    const hasExplicit = Boolean(initialTab || initialFilePath);
    const shouldRestore = restoreMemory && !hasExplicit;

    mod.openToolsWorkspaceModal({
      initialTab,
      initialFilePath,
      initialMeta,
      restoreMemory: shouldRestore,
      onToast: ctx.showToast
    });
  }

  // Referências é aplicação da Exegese (Fabio, 18/12/2026): tocar na
  // etiqueta do versículo (ou no item do menu ⋮) vai direto para lá,
  // com a lista completa em ranking/conexões — sem tela intermediária
  // "Abrir painel completo", sem popup e sem aba de painel solta.

  async function openUnifiedSearchDialog({
    kind = '',
    initialQuery = '',
    autoRun = false,
    searchAll = false,
    restoreMemory = false
  } = {}) {
    const seq = ++openSeq;
    const mod = await loadWorkspace('search');
    if (!mod || seq !== openSeq) return;
    ctx.saveCurrentReaderScroll();
    ctx.closeTransientUi();
    closeAllDockedWorkspaces({ keep: 'search' });

    ctx.markActiveWorkspace('search');
    ctx.syncModeChrome();

    const shouldRestore = restoreMemory || (!initialQuery && !autoRun);

    mod.openUnifiedSearchModal({
      initialKind: kind,
      initialQuery,
      autoRun,
      searchAll,
      docked: true,
      restoreMemory: shouldRestore,
      onNavigateVerse: ({ modulePath, book, chapter, verse }) => {
        ctx.navigateToBibleReference(
          { book, chapter, verse, preferredModulePath: modulePath || '' },
          { recordHistory: true }
        );
      },
      onNavigateCommentary: (payload) => {
        ctx.openCommentaryFromSearch(payload);
      },
      onNavigateDictionary: (payload) => {
        ctx.openDictionaryFromSearch(payload);
      },
      onOpenSources: (targetKind) => ctx.openSettingsSafe({
        initialTab: 'sources',
        initialKind: targetKind || store.getActiveMode()
      }),
      onOpenLogs: () => ctx.openSettingsSafe({ initialTab: 'system' })
    });
  }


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


  return {
    loadWorkspace,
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
  };
}

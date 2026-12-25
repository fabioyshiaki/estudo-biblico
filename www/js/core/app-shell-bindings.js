/**
 * Ligações da casca (lote A23c): botões da barra superior, eventos
 * globais de abertura (app:open-*), gestos/menus e reações de estado
 * (preferências, fontes, localização, divisão de tela, TTS e
 * visibilidade). Corpos idênticos; estado e abridores entram pelo
 * contexto do app.js.
 */
import { nativeBridge } from '../bridge/native-bridge.js';
import { clearAnalyticsCache } from '../formats/analytics-service.js';
import { clearBibleSearchCache } from '../formats/bible-search.js';
import { clearCommentarySearchCache } from '../formats/commentary-search.js';
import { clearCompanionCache } from '../formats/companion-dicts.js';
import { clearDeuterocanonCache } from '../formats/deuterocanon-service.js';
import { clearDictionaryLookupCache } from '../formats/dictionary-lookup.js';
import { clearDictionaryTermsIndex } from '../formats/dictionary-terms-index.js';
import { clearUnifiedDictSearchCache } from '../formats/dictionary-search.js';
import { clearEpigraphsCache } from '../formats/epigraphs-service.js';
import { clearEventsCache } from '../formats/events-service.js';
import { onExegesisAnnotationsChanged } from '../formats/exegesis-annotations-store.js';
import { clearFsLookupCache } from '../formats/fs-internal-lookup.js';
import { updateLibraryPrefs } from '../formats/library-service.js';
import { clearBhsaCache } from '../formats/bhsa-service.js';
import { clearBibCritCache } from '../formats/bibcrit-service.js';
import { clearCatenaNetworkCache } from '../formats/catena-network-service.js';
import { clearCenterBlcN1904Cache } from '../formats/centerblc-n1904-service.js';
import { clearChJensenCache } from '../formats/chjensen-service.js';
import { clearCooccurrenceCache } from '../formats/cooccurrence-analytics.js';
import { clearDataPackagesMemoryCache } from '../formats/data-packages-service.js';
import { clearEbAppCache } from '../formats/ebapp.js';
import { clearExternalDbsCache } from '../formats/external-dbs-service.js';
import { clearFontesNovasCache } from '../formats/fontes-novas-service.js';
import { clearFundacaoSemanticaCache } from '../formats/fundacao-service.js';
import { clearHarpaServiceCaches } from '../formats/harpa-service.js';
import { clearHebrewLexiconCache } from '../formats/hebrew-lexicon-service.js';
import { clearLibraryReaderCaches, invalidateLibraryCache } from '../formats/library-service.js';
import { clearMarMortoCache } from '../formats/mar-morto-service.js';
import { clearNumbersQuestionsCache } from '../formats/numbers-questions-analytics.js';
import { clearOpenTextCache } from '../formats/opentext-service.js';
import { clearOriginalLexiconAnalyticsCache } from '../formats/original-lexicon-analytics.js';
import { clearOtLxxNtCache } from '../formats/ot-lxx-nt-service.js';
import { clearPericopesPtCache } from '../formats/pericopes-pt-service.js';
import { clearPeshittaCache } from '../formats/peshitta-service.js';
import { clearRetoricaApocalipseCache } from '../formats/retorica-apocalipse-service.js';
import { clearSankeySecoesCache } from '../formats/sankey-secoes-service.js';
import { clearSplitPdfAnalysisCache } from '../formats/pdf/library-split-pdf-offline.js';
import { clearStepBibleCache } from '../formats/stepbible-service.js';
import { clearWikipediaCache } from '../formats/wikipedia-service.js';
import { clearXrefAnalyticsCache } from '../formats/xref-analytics.js';

import { clearMaculaCache } from '../formats/macula-service.js';
import { clearMapServiceCache } from '../formats/map-service.js';
import { clearMediaIndexCache } from '../formats/media-cache.js';
import { myswordCommentaryAdapter, clearCommentaryLookupCache } from '../formats/mysword-commentary.js';
import { clearPeopleCache } from '../formats/people-service.js';
import { clearSacrificesCache } from '../formats/sacrifices-service.js';
import { clearXrefCache } from '../formats/xref-service.js';
import { renderCommentaryView, stepCommentarySection, getCommentaryViewState } from '../ui/commentary-view.js';
import { syncDictionaryModules, setActiveDictionaryModule, loadFirstOrCurrentEntry, stepDictionaryEntry, renderDictionaryView, getDictionaryViewState, openActiveDictionaryTerms } from '../ui/dictionary-view.js';
import { isSplitSyncLocked, broadcastSplitPassage } from '../ui/global-split-screen.js';
import { runDownloadInboxCheck } from '../ui/inbox-organizer-modal.js';
import { openLocationPickerModal } from '../ui/nav-modal.js';
import { renderReader, stepChapter } from '../ui/reader-view.js';
import { hideSelectionActionBar } from '../ui/selection-action-bar.js';
import { recordRecentModule, closeShellPopover, openViewsDropdown, openModuleDropdown, openOverflowDropdown } from '../ui/shell-menus.js';
import { closeVerseActionsMenu } from '../ui/verse-actions-menu.js';
import { closeWordActionPopover } from '../ui/word-action-popover.js';
import { getExegesisActiveSubArea } from './app-navigation.js';
import { refreshWorkspaceTabSubtitle } from './app-tabs-bridge.js';
import { READER_WORKSPACES } from './app-workspaces.js';
import { eventBus, EVENTS } from './events.js';
import { appLogger } from './logger.js';
import { store } from './store.js';
import { attachHorizontalSwipeNavigation } from './swipe-gestures.js';
import { patchWorkspaceState, setWorkspaceScroll, updateLastBibleRef, markCommentarySynced, flushWorkspaceState } from './workspace-state.js';

export function createAppShellBindings(ctx) {
  // Limpeza única dos caches pesados de conteúdo (busca, mídia,
  // mapas, Texto Original, referências etc.): tudo regenerável e
  // recarregado sob demanda. Usada ao trocar as fontes, ao sair de
  // foco e sob pressão de memória do Android (onTrimMemory nativo
  // chama window.__gbTrimMemory) — uma lista só, para os três
  // caminhos nunca divergirem.
  function clearHeavyContentCaches() {
    clearCompanionCache();
    clearMediaIndexCache();
    clearDictionaryLookupCache();
    clearDictionaryTermsIndex();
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
    ctx.clearBibleSearchSessionIfLoaded();
    myswordCommentaryAdapter.clearCache();
    clearCommentaryLookupCache();
    // Caches mais pesados que faltavam na limpeza (auditoria 21/12):
    // módulos .ebapp parseados, pacotes de dados, capas/facetas da
    // Biblioteca, índices de fontes e análises — tudo regenerável.
    clearEbAppCache();
    clearDataPackagesMemoryCache();
    invalidateLibraryCache({ keepCovers: false });
    clearLibraryReaderCaches();
    clearExternalDbsCache();
    clearBhsaCache();
    clearBibCritCache();
    clearCatenaNetworkCache();
    clearCenterBlcN1904Cache();
    clearChJensenCache();
    clearCooccurrenceCache();
    clearFontesNovasCache();
    clearFundacaoSemanticaCache();
    clearHarpaServiceCaches();
    clearHebrewLexiconCache();
    clearMarMortoCache();
    clearNumbersQuestionsCache();
    clearOpenTextCache();
    clearOriginalLexiconAnalyticsCache();
    clearOtLxxNtCache();
    clearPericopesPtCache();
    clearPeshittaCache();
    clearRetoricaApocalipseCache();
    clearSankeySecoesCache();
    clearSplitPdfAnalysisCache();
    clearStepBibleCache();
    clearWikipediaCache();
    clearXrefAnalyticsCache();
  }

  // Imagens decodificadas (páginas de PDF, capas, mapas, verbetes
  // ilustrados) continuam residentes na WebView mesmo com os caches
  // de conteúdo limpos — é parte grande da pegada em segundo plano.
  // Liberar = trocar o src por um pixel transparente guardando o
  // original no próprio elemento; o bitmap decodificado é solto e
  // a imagem volta ao retornar o foco. Largura/altura exibidas são
  // fixadas durante a liberação para a rolagem não pular. Ícone e
  // miniatura pequena (< 256 KB decodificados) não valem o troca-
  // troca. Canvas nunca é tocado (mapa/lousa perderiam o desenho).
  const RELEASED_IMG_PLACEHOLDER =
    'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';

  function releaseDecodedImages({ onlyOffscreen = false } = {}) {
    let count = 0;
    let estBytes = 0;
    const vh = window.innerHeight || 0;
    document.querySelectorAll('img[src]').forEach((img) => {
      try {
        // A imagem de abertura NUNCA é liberada (Fabio, 25/12/2026:
        // tela branca com só Início rápido e barra durante a
        // verificação). Ela é grande, então caía nesta limpeza ao
        // esconder/trim no meio do pré-voo e voltava como pixel
        // transparente sobre a tela de teste em branco. É uma imagem
        // só, sai junto com a camada ao fim da verificação.
        if (img.closest && img.closest('#gb-splash')) return;
        if (img.dataset.gbReleasedSrc) return;
        const src = img.getAttribute('src') || '';
        if (!src || src === RELEASED_IMG_PLACEHOLDER) return;
        const bytes = (img.naturalWidth || 0) * (img.naturalHeight || 0) * 4;
        if (bytes < 256 * 1024) return;
        if (onlyOffscreen) {
          const rect = img.getBoundingClientRect();
          if (rect.bottom > -vh * 0.5 && rect.top < vh * 1.5) return;
        }
        const width = img.offsetWidth;
        const height = img.offsetHeight;
        img.dataset.gbReleasedSrc = src;
        const srcset = img.getAttribute('srcset');
        if (srcset) img.dataset.gbReleasedSrcset = srcset;
        if (width > 0 && !img.style.width) {
          img.style.width = `${width}px`;
          img.dataset.gbReleasedW = '1';
        }
        if (height > 0 && !img.style.height) {
          img.style.height = `${height}px`;
          img.dataset.gbReleasedH = '1';
        }
        if (srcset) img.removeAttribute('srcset');
        img.src = RELEASED_IMG_PLACEHOLDER;
        count += 1;
        estBytes += bytes;
      } catch (err) { /* imagem solta nunca quebra a limpeza */ }
    });
    return { count, estBytes };
  }

  function restoreReleasedImages() {
    document.querySelectorAll('img[data-gb-released-src]').forEach((img) => {
      try {
        const src = img.dataset.gbReleasedSrc;
        const current = img.getAttribute('src') || '';
        // Se o leitor já trocou o src por conta própria enquanto
        // liberada, o dele vence; só desfazemos a nossa troca.
        if (current === RELEASED_IMG_PLACEHOLDER || !current) {
          if (img.dataset.gbReleasedSrcset) {
            img.setAttribute('srcset', img.dataset.gbReleasedSrcset);
          }
          img.src = src;
        }
        delete img.dataset.gbReleasedSrc;
        delete img.dataset.gbReleasedSrcset;
        if (img.dataset.gbReleasedW) {
          img.style.width = '';
          delete img.dataset.gbReleasedW;
        }
        if (img.dataset.gbReleasedH) {
          img.style.height = '';
          delete img.dataset.gbReleasedH;
        }
      } catch (err) { /* idem */ }
    });
    forwardToSplitPane('__gbRestoreReleasedImages');
  }

  // O segundo lado da tela dividida é outro documento: repassar o
  // aviso para ele limpar/restaurar os caches e imagens dele.
  function forwardToSplitPane(hookName, args = []) {
    try {
      if (window.top !== window) return;
      const frame = document.querySelector('iframe[name="eb-split-pane"]');
      if (frame && frame.contentWindow
          && typeof frame.contentWindow[hookName] === 'function') {
        frame.contentWindow[hookName](...args);
      }
    } catch (err) { /* sem divisão ou lado ainda carregando */ }
  }

  function jsHeapMb() {
    try {
      const mem = performance && performance.memory;
      if (mem && mem.usedJSHeapSize) {
        return Math.round(mem.usedJSHeapSize / (1024 * 1024));
      }
    } catch (err) { /* sem medição do Chromium */ }
    return null;
  }

  // Pressão de memória avisada pelo Android (MainActivity.
  // onTrimMemory -> aqui). Antes, o aviso só limpava o cache da
  // WebView e o disco; os caches pesados do JavaScript e as
  // imagens decodificadas ficavam residentes e o processo parado
  // era o primeiro a ser encerrado. Agora o aviso faz a mesma
  // limpeza do sair de foco e registra a medição no log do
  // aplicativo (heap JS antes/depois, imagens liberadas e os
  // números nativos: heap Java usado, limite normal e limite
  // ampliado do aparelho) — é essa medição, colhida no tablet,
  // que decide se o largeHeap pode sair sem risco para o
  // Organizador; não tirar no escuro.
  function handleTrimMemory(level, nativeInfo) {
    const lvl = Number(level) || 0;
    const heapBefore = jsHeapMb();
    // Sem exceção para tarefa em segundo plano (revisão de
    // 25/12/2026, Fabio: outros aplicativos não fecham assim).
    // Antes, com verificação/tarefa rodando, o nível 20 mantinha
    // os caches pesados residentes justamente no processo parado
    // — o alvo preferido do Android. Cache é regenerável e a
    // tarefa recarrega o que precisar; processo morto refaz tudo.
    clearHeavyContentCaches();
    const released = releaseDecodedImages({
      onlyOffscreen: document.visibilityState === 'visible'
    });
    const heapAfter = jsHeapMb();
    const info = nativeInfo && typeof nativeInfo === 'object' ? nativeInfo : {};
    const parts = [];
    if (heapBefore !== null && heapAfter !== null) {
      parts.push(`heap JS ${heapBefore} MB -> ${heapAfter} MB`);
    }
    parts.push(`${released.count} imagens liberadas`
      + ` (~${Math.round(released.estBytes / (1024 * 1024))} MB decodificados)`);
    if (info.heapUsedMb != null) {
      parts.push(`heap Java ${info.heapUsedMb} MB`
        + ` (limite normal ${info.memoryClassMb} MB,`
        + ` ampliado ${info.largeMemoryClassMb} MB)`);
    }
    if (info.availMemMb != null) {
      parts.push(`RAM livre ${info.availMemMb} MB de ${info.totalMemMb} MB`
        + (info.lowMemory ? ' (sistema em memória baixa)' : ''));
    }
    appLogger.info('MEMORIA',
      `Pressão de memória do Android (nível ${lvl}): ${parts.join('; ')}`);
    forwardToSplitPane('__gbTrimMemory', [lvl, nativeInfo]);
  }

  function bindShellEvents() {
    window.__gbTrimMemory = handleTrimMemory;
    // Pré-voo chama ao terminar fora de foco: as pré-cargas acabaram
    // de encher os caches e o aplicativo vai ficar parado — soltar
    // tudo regenerável reduz a chance de o Android encerrar o
    // processo em segundo plano (Fabio, 25/12/2026; ângulo skynet).
    window.__gbClearHeavyCaches = () => {
      clearHeavyContentCaches();
      releaseDecodedImages({ onlyOffscreen: false });
      forwardToSplitPane('__gbClearHeavyCaches');
    };
    window.__gbRestoreReleasedImages = restoreReleasedImages;
    document.getElementById('btn-main-menu')?.addEventListener('click', (ev) => {
      closeWordActionPopover();
      closeVerseActionsMenu();
      hideSelectionActionBar();
      openViewsDropdown({
        anchorEl: ev.currentTarget,
        activeWorkspace: ctx.state.currentWorkspace,
        onSelectMode: (mode) => {
          ctx.enterReaderWorkspace(mode, { resetScroll: false });
        },
        onOpenLibrary: () => ctx.openLibraryDialog({ restoreMemory: true }),
        onOpenExegesis: () => ctx.openExegesisDialog({ restoreMemory: true }),
        onOpenMaps: () => ctx.openMapsDialog(null, null, { restoreMemory: true }),
        onOpenTimeline: () => ctx.openEventsDialog({ restoreMemory: true }),
        onOpenPeople: () => ctx.openPeopleDialog({ restoreMemory: true }),
        onOpenVisualStudio: () => ctx.openVisualStudioDialog({ restoreMemory: true }),
        onOpenGeminiAi: () => ctx.openGeminiAiDialog({ restoreMemory: true }),
        onOpenTools: () => ctx.openToolsDialog({ restoreMemory: true }),
        onOpenHarpa: () => ctx.openHarpaDialog({ restoreMemory: true }),
        onOpenUnifiedSearch: () => ctx.openUnifiedSearchDialog({ restoreMemory: true }),
        onOpenSettings: () => ctx.openSettingsSafe({
          initialTab: 'sources',
          initialKind: store.getActiveMode()
        })
      });
    });

    document.getElementById('btn-ai-quick-top')?.addEventListener('click', () => {
      ctx.openQuickAiDialog();
    });

    window.addEventListener('app:toast', (ev) => {
      const msg = ev && ev.detail ? String(ev.detail.message || '') : '';
      if (msg) ctx.showToast(msg);
    });

    window.addEventListener('app:open-ai-quick-assistant', () => {
      ctx.openQuickAiDialog();
    });

    window.addEventListener('app:open-download-inbox', (ev) => {
      if (ev && ev.detail && typeof ev.detail === 'object') {
        ev.detail.handled = true;
      }
      ctx.openDownloadInboxDialog();
    });

    window.addEventListener('app:open-exegesis', (ev) => {
      const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : {};
      ctx.openExegesisDialog({
        initialTab: typeof detail.initialTab === 'string' ? detail.initialTab : '',
        book: Number(detail.book) || 0,
        chapter: Number(detail.chapter) || 0,
        verse: Number(detail.verse) || 0,
        restoreMemory: false
      });
    });

    window.addEventListener('app:open-visual-studio', (ev) => {
      const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : {};
      ctx.openVisualStudioDialog({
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
      ctx.openMapsDialog(null, place, {
        initialDrawer: typeof detail.initialDrawer === 'string' ? detail.initialDrawer : '',
        restoreMemory: !place && !detail.initialDrawer
      });
    });

    window.addEventListener('app:open-library-book', (ev) => {
      const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : {};
      ctx.openLibraryDialog({
        restoreMemory: false,
        initialBook: detail.bookPath
          ? { path: detail.bookPath, title: detail.bookTitle || '',
              currentPage: Number(detail.pageNumber) || 0 }
          : null
      });
    });

    window.addEventListener('app:open-sacrifices-workspace', (ev) => {
      const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : {};
      ctx.openSacrificesDialog({
        book: Number(detail.book) || 0,
        chapter: Number(detail.chapter) || 0,
        verse: Number(detail.verse) || 0,
        initialTab: typeof detail.initialTab === 'string' ? detail.initialTab : '',
        restoreMemory: false
      });
    });

    window.addEventListener('app:open-tools-workspace', (ev) => {
      const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : {};
      ctx.openToolsDialog({
        initialTab: typeof detail.initialTab === 'string' ? detail.initialTab : '',
        initialFilePath: typeof detail.initialFilePath === 'string' ? detail.initialFilePath : '',
        restoreMemory: detail.restoreMemory !== false
      });
    });

    window.addEventListener('app:open-gemini-with-prompt', (ev) => {
      const prompt = ev && ev.detail && typeof ev.detail.prompt === 'string'
        ? ev.detail.prompt.trim()
        : '';
      if (!prompt) return;
      ctx.openGeminiAiDialog({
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
        activeWorkspace: ctx.state.currentWorkspace,
        subArea: ctx.state.currentWorkspace === 'exegesis' ? getExegesisActiveSubArea() : ''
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
      ctx.closeTransientUi();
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
        onOpenSources: () => ctx.openSettingsSafe({ initialTab: 'sources', initialKind: 'bible' })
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
      ctx.closeTransientUi();
      openLocationPickerModal({
        mode: 'commentary',
        onSelectCommentarySection: (sec) => {
          if (!sec) return;
          const cmtMod = store.getActiveCommentary();
          ctx.openCommentaryFromSearch({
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
      ctx.openCommentaryPickerFrom(ev.currentTarget);
    });

    // Barra superior — modo Dicionário
    document.getElementById('btn-dict-picker')?.addEventListener('click', (ev) => {
      const dState = getDictionaryViewState() || {};
      const activeTerm = ctx.getActiveDictionaryTerm();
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
        onOpenSources: () => ctx.openSettingsSafe({ initialTab: 'sources', initialKind: 'dictionary' })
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
      if (READER_WORKSPACES.has(ctx.state.currentWorkspace)) {
        setWorkspaceScroll(ctx.state.currentWorkspace, scrollBox.scrollTop);
      }
    }, { passive: true });

    // Gestos horizontais (deslizar direita -> esquerda avança; esquerda -> direita volta)
    // na Bíblia, Comentários e Dicionário da tela principal
    if (scrollBox) {
      attachHorizontalSwipeNavigation(scrollBox, {
        shouldIgnore: () => !READER_WORKSPACES.has(ctx.state.currentWorkspace),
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
    eventBus.on(EVENTS.TOAST, ctx.showToast);

    // Atualiza automaticamente os selos de notas na Bíblia principal ao criar/editar/apagar na Exegese
    onExegesisAnnotationsChanged((detail) => {
      if (!detail || detail.kind !== 'notes') return;
      if (ctx.state.currentWorkspace === 'bible' && store.getActiveMode() === 'bible') {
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
      ctx.applyVisualPrefs(prefs);
      // Rodada 4 (fonte): o EPUB da Biblioteca segue o mesmo tamanho
      // de leitura do aplicativo inteiro, sem preferência separada.
      if (Number(prefs.fontSize)) updateLibraryPrefs({ epubFontSize: prefs.fontSize });
      syncDictionaryModules(store.getDictionaries());
      ctx.updateDictionaryChrome(getDictionaryViewState());
      ctx.updateCommentaryChrome(getCommentaryViewState());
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
      if (ctx.state.suppressSourcesUpdated) return;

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
        await ctx.syncDictionariesFromStore();
        return;
      }

      clearHeavyContentCaches();
      await ctx.syncDictionariesFromStore();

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
      if (ctx.state.suppressModuleAutoLoad) return;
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
      if (ctx.state.suppressModeAutoLoad) {
        ctx.syncModeChrome();
        return;
      }
      if (READER_WORKSPACES.has(nextMode)) {
        ctx.closeAllDockedWorkspaces();
        ctx.markActiveWorkspace(nextMode);
      }
      ctx.syncModeChrome();
      ctx.renderActiveMode({ resetScroll: false });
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

      if (ctx.state.suppressLocationAutoLoad) return;

      const mode = store.getActiveMode();
      if (mode === 'bible') {
        const verseTarget = ctx.state.pendingScrollVerse || (v > 1 ? v : null);
        ctx.state.pendingScrollVerse = null;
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
          && !['exegesis', 'visual_studio'].includes(ctx.state.currentWorkspace)) {
          ctx.highlightAndScrollToVerse(verse, true);
        }
        return;
      }
      // Capítulo novo: Bíblia/Comentário redesenham pelo ouvinte acima.
      // Exegese/Estúdio Visual guardam passagem própria: reabrem a mesma
      // aplicação (memória restaurada) só quando o capítulo muda, para
      // não destruir rolagem/estado a cada versículo. Mapas e demais
      // áreas só atualizam a passagem guardada, sem trocar de tela.
      store.setLocation(book, chapter, verse, { source: 'split-sync' });
      if (ctx.state.currentWorkspace === 'exegesis') {
        ctx.openExegesisDialog({ book, chapter, verse, restoreMemory: true });
      } else if (ctx.state.currentWorkspace === 'visual_studio') {
        ctx.openVisualStudioDialog({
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
        ctx.showToast('Fim da leitura contínua (último capítulo).');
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
        ctx.saveCurrentReaderScroll();
        flushWorkspaceState();
        // Segundo plano (20/12/2026): o Android encerrou o processo
        // parado por pressão de memória, sem erro no log, enquanto o
        // Fabio usava outros aplicativos. Ao sair de foco, liberar os
        // caches pesados de conteúdo (busca, mídia, mapas, Texto
        // Original, referências etc.) reduz a pegada e a chance de o
        // sistema matar o aplicativo; tudo recarrega sob demanda ao
        // voltar, e a tela/verbete/rolagem já ficaram gravados acima.
        // Mesmo com verificação/tarefa em segundo plano, limpar
        // (25/12/2026): manter o pesado residente no processo
        // parado é o que faz o Android encerrá-lo; a tarefa
        // recarrega sob demanda e o serviço em primeiro plano
        // protege a importância enquanto ela roda.
        clearHeavyContentCaches();
        // Imagens decodificadas saem sempre ao esconder (a
        // verificação de abertura não depende delas) e voltam ao
        // retornar o foco, antes de qualquer outra reação.
        releaseDecodedImages({ onlyOffscreen: false });
        // O segundo lado da tela dividida é um segundo aplicativo
        // inteiro (outro documento, caches e imagens próprios).
        // Ele recebe o próprio visibilitychange, mas se a divisão
        // foi aberta/fechada no meio ou o evento não chegou, o peso
        // dele ficava residente em segundo plano. Repassar a mesma
        // limpeza como garantia (idempotente); a restauração das
        // imagens já era repassada ao voltar.
        forwardToSplitPane('__gbClearHeavyCaches');
        return;
      }
      if (document.visibilityState !== 'visible') return;
      restoreReleasedImages();
      const prev = store.getState().hasStoragePermission;
      const res = await nativeBridge.checkStoragePermission();
      const next = Boolean(res && res.granted);
      if (next !== prev) {
        store.setPermission(next);
        if (next) {
          clearMaculaCache();
          clearSacrificesCache();
          await Promise.all([
            ctx.syncPeopleDbFromNative(true),
            ctx.syncMaculaDbFromNative(true)
          ]);
          if (typeof nativeBridge.syncCommentaryIndex === 'function') {
            nativeBridge.syncCommentaryIndex().catch(() => {});
          }
          if (typeof nativeBridge.syncDictionaryIndex === 'function') {
            nativeBridge.syncDictionaryIndex().catch(() => {});
          }
          runDownloadInboxCheck({
            manual: false,
            onSourcesUpdated: ctx.handleInboxSourcesUpdated,
            onPeopleUpdated: ctx.handleInboxPeopleUpdated,
            onMaculaUpdated: ctx.handleInboxMaculaUpdated
          }).catch(() => {});
        }
        if (READER_WORKSPACES.has(ctx.state.currentWorkspace)) {
          ctx.renderActiveMode({ resetScroll: false });
        }
        if (next) {
          ctx.verifyAllFilesOnStartup({ force: true }).catch(() => {});
        }
      } else if (next) {
        ctx.verifyAllFilesOnStartup({ force: false }).catch(() => {});
      }
    });
  }


  return { bindShellEvents, bindStateEvents };
}

/**
 * Ligações entre áreas (lote A23c): lugar/pessoa/evento abrindo a
 * área certa, palavra não ligada, grupo companheiro, busca da Bíblia
 * que contém o livro, navegação para referência e retorno do salto,
 * termo no Dicionário e abertura de Comentário/Dicionário vindos da
 * busca. Corpos idênticos; estado e abridores entram pelo contexto
 * do app.js. Erro: aviso em pt-BR e área atual preservada, como antes.
 */
import { scanInstalledCatholicBibles } from '../formats/deuterocanon-service.js';
import { getEventsForPlace } from '../formats/events-service.js';
import { ensureBiblePlacesLoaded, findPlaceByName } from '../formats/map-gazetteer.js';
import { searchPeople } from '../formats/people-service.js';
import { renderCommentaryView, getCommentaryViewState } from '../ui/commentary-view.js';
import { loadFirstOrCurrentEntry, openDictionaryEntry, getDictionaryViewState } from '../ui/dictionary-view.js';
import { openModalShell, closeModal } from '../ui/nav-modal.js';
import { renderReader, loadBooksForBible, loadChaptersForBible } from '../ui/reader-view.js';
import { resolveWordContextLinks } from '../ui/selection-notes-helper.js';
import { openShebanqFreqModal } from '../ui/shebanq-freq-modal.js';
import { recordRecentModule, closeShellPopover, openModuleDropdown } from '../ui/shell-menus.js';
import { closeVerseActionsMenu } from '../ui/verse-actions-menu.js';
import { openWordActionPopover } from '../ui/word-action-popover.js';
import { refreshWorkspaceTabSubtitle, registerModalRootPanelTab, openDictionaryFromApp } from './app-tabs-bridge.js';
import { getBookName, formatReference, isDeuterocanonicalBook } from './canon.js';
import { escapeHtml, normalizeAsciiFold as normalizeAscii } from './html-utils.js';
import { appLogger } from './logger.js';
import { store } from './store.js';
import { patchWorkspaceState, setWorkspaceScroll, updateLastBibleRef, markCommentarySynced } from './workspace-state.js';

export function createAppCrossLinks(ctx) {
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
          ctx.showToast(`${evList.length} ${evList.length === 1 ? 'evento ligado' : 'eventos ligados'} a ${placeObj.name || cleanName}`);
        }
        ctx.openEventsDialog({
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
      ctx.showToast(`Nenhum evento específico encontrado para "${cleanName}"; abrindo linha do tempo.`);
    }
    ctx.openEventsDialog({ initialMode: 'timeline', restoreMemory: true });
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
          ctx.showToast(`${relationKind} de ${personName}: ${targetPlace.name || cleanName || cleanOrig}`);
        }
        ctx.openMapsDialog(null, targetPlace);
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
        ctx.showToast(`${relationKind} de ${personName}: ${directPlace.name}`);
      }
      ctx.openMapsDialog(null, directPlace);
      return;
    }

    ctx.showToast(`Local "${cleanName || cleanOrig}" sem coordenada exata; abrindo atlas de mapas.`);
    ctx.openMapsDialog(null, null, { restoreMemory: true });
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
        ctx.openUnifiedSearchDialog({
          kind: 'dictionary',
          initialQuery: term,
          autoRun: true,
          searchAll: true
        });
      },
      onSearchBible: (term) => {
        ctx.openUnifiedSearchDialog({
          kind: 'bible',
          initialQuery: term,
          autoRun: true
        });
      },
      onSearchCommentaries: (term) => {
        ctx.openUnifiedSearchDialog({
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
        ctx.showToast(msg);
      },
      resolveContextLinks: (info) => resolveWordContextLinks(info),
      onOpenPerson: (person) => {
        if (!person || !person.id) return;
        ctx.openPeopleDialog({
          book,
          chapter,
          verse,
          initialPersonId: person.id,
          initialMode: 'family'
        });
      },
      onOpenPlace: (place) => {
        if (!place) return;
        ctx.openMapsDialog(null, place);
      }
    });
  }


  function openShebanqFreqDialog(payload = {}) {
    ctx.closeTransientUi();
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
        ctx.openUnifiedSearchDialog({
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
          ctx.openPeopleDialog({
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
        ctx.openMapsDialog(null, place);
        return;
      }
    } catch (err) {
      appLogger.warn('EVENTS_PLACE', `Falha ao localizar "${cleanName || cleanOrig}" no mapa`, err);
    }

    ctx.showToast(`Local "${cleanName || cleanOrig}" sem coordenada exata; abrindo atlas de mapas.`);
    ctx.openMapsDialog(null, null, { restoreMemory: true });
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
      onOpenSources: () => ctx.openSettingsSafe({ initialTab: 'sources', initialKind: 'commentary' })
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
    ctx.saveCurrentReaderScroll();
    ctx.closeAllDockedWorkspaces();

    if (store.getActiveMode() === 'bible') {
      ctx.pushCurrentBibleJumpOrigin(store.getState().verse || 0);
    }

    const isIntro = scopeKind === 'bookIntro' || Number(chapter) <= 0;
    const safeBook = Number(book) > 0 ? Number(book) : 1;
    const safeChapter = isIntro ? 1 : (Number(chapter) > 0 ? Number(chapter) : 1);
    const safeVerse = isIntro ? 1 : (Number(verse) > 0 ? Number(verse) : (Number(fromVerse) > 0 ? Number(fromVerse) : 1));

    ctx.markActiveWorkspace('commentary');
    if (store.getActiveMode() !== 'commentary') {
      ctx.state.suppressModeAutoLoad = true;
      store.setActiveMode('commentary');
      ctx.state.suppressModeAutoLoad = false;
    }

    if (modulePath) {
      recordRecentModule('commentary', modulePath);
      store.setActiveCommentary(modulePath, { silent: true });
    }

    ctx.state.suppressLocationAutoLoad = true;
    store.setLocation(safeBook, safeChapter, safeVerse);
    ctx.state.suppressLocationAutoLoad = false;

    markCommentarySynced(safeBook, safeChapter, safeVerse);
    setWorkspaceScroll('commentary', 0);

    ctx.syncModeChrome();
    ctx.paintReaderAreaLoading('commentary');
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
    ctx.syncModeChrome();
    ctx.syncJumpBackButton();
  }


  async function openDictionaryFromSearch({ modulePath = '', word = '', moduleHint = '' } = {}) {
    if (!word) return;
    ctx.saveCurrentReaderScroll();
    ctx.closeAllDockedWorkspaces();

    if (store.getActiveMode() === 'bible') {
      ctx.pushCurrentBibleJumpOrigin(store.getState().verse || 0);
    }

    ctx.markActiveWorkspace('dictionary');
    if (store.getActiveMode() !== 'dictionary') {
      ctx.state.suppressModeAutoLoad = true;
      store.setActiveMode('dictionary');
      ctx.state.suppressModeAutoLoad = false;
    }

    if (modulePath) {
      recordRecentModule('dictionary', modulePath);
      store.setActiveDictionary(modulePath, { silent: true });
    }

    ctx.syncModeChrome();
    ctx.paintReaderAreaLoading('dictionary');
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
    // Barra acompanha o verbete aberto (dicionário e palavra), nunca
    // a referência/versão da Bíblia (Fabio, 20/12/2026 20:49).
    ctx.syncModeChrome();
    ctx.syncJumpBackButton();
  }


  function handleOpenCompanionGroup({ group, refLabel }) {
    if (!group || !group.module || !Array.isArray(group.entries) || !group.entries.length) {
      return;
    }

    if (group.entries.length === 1) {
      openDictionaryFromApp(group.entries[0], { modulePath: group.module.path });
      return;
    }

    ctx.closeTransientUi();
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
    const originWorkspace = ctx.state.currentWorkspace;
    const originMode = store.getActiveMode();
    ctx.saveCurrentReaderScroll();
    ctx.closeTransientUi();
    ctx.closeAllDockedWorkspaces();
    closeModal();

    // A tela de destino nasce Bíblia já aqui — área, modo e as duas
    // caixas da barra superior — antes de qualquer espera. Antes, a
    // área de origem (ex.: Estúdio Visual, Mapa dos Meus Estudos)
    // fechava e a procura da Bíblia que contém o livro demorava (ou
    // falhava): por baixo aparecia o modo antigo do leitor (ex.:
    // Dicionário no último verbete) com a barra ainda dizendo a área
    // de origem e as caixas sem responder, porque apontavam para a
    // tela já fechada (relato de Fabio, 19/12/2026 21:30).
    ctx.markActiveWorkspace('bible');
    if (store.getActiveMode() !== 'bible') {
      ctx.state.suppressModeAutoLoad = true;
      store.setActiveMode('bible');
      ctx.state.suppressModeAutoLoad = false;
    }
    ctx.syncModeChrome();
    // E o conteúdo antigo sai da frente já aqui: barra da Bíblia
    // (referência e versão) nunca sobre verbete/comentário enquanto
    // a procura da Bíblia que contém o livro espera (Fabio,
    // 20/12/2026 20:50: busca mandou para a Bíblia e mostrou o
    // conteúdo do Dicionário).
    ctx.paintReaderAreaLoading('bible');

    const failCoherently = async (message) => {
      ctx.showToast(message);
      // Mesmo sem abrir o destino, a tela fica Bíblia coerente
      // (passagem atual, caixas funcionando), nunca o modo antigo
      // com barra de outra área.
      try { await renderReader({ resetScroll: false }); } catch (err) { /* aviso já dado */ }
      ctx.syncModeChrome();
      ctx.syncJumpBackButton();
    };

    const bibles = store.getBibles();
    if (!bibles.length) {
      await failCoherently('Adicione uma Bíblia (.bbl.mybible) em Configurações → Fontes.');
      return;
    }

    const targetMatch = await findBibleContainingBook(book, preferredModulePath);
    if (!targetMatch) {
      await failCoherently(`Nenhuma Bíblia instalada contém ${getBookName(book)}.`);
      return;
    }

    const targetBible = targetMatch.bible;
    const chapters = await loadChaptersForBible(targetBible, book);
    if (!chapters.length) {
      await failCoherently(`Não foi possível abrir ${getBookName(book)} em ${ctx.getPreferredModuleLabel(targetBible, 'Bíblia', 'bible')}.`);
      return;
    }

    const targetChapter = chapters.includes(chapter) ? chapter : chapters[0];
    const targetVerse = Number(verse) || 1;

    if (options.recordHistory !== false) {
      const activeMode = originMode;
      if (originWorkspace === 'library') {
        ctx.jumpHistory.push({ mode: 'library', label: 'Biblioteca' });
        if (ctx.jumpHistory.length > 25) ctx.jumpHistory.shift();
      } else if (activeMode === 'dictionary') {
        const dState = getDictionaryViewState();
        const word = dState.currentEntry ? dState.currentEntry.word : '';
        ctx.jumpHistory.push({
          mode: 'dictionary',
          modulePath: dState.activeModulePath || '',
          word,
          label: word ? `Dic: ${word}` : 'Dicionário'
        });
        if (ctx.jumpHistory.length > 25) ctx.jumpHistory.shift();
      } else if (activeMode === 'commentary') {
        const cState = getCommentaryViewState();
        const cMod = cState.activeModule;
        ctx.jumpHistory.push({
          mode: 'commentary',
          modulePath: cMod ? cMod.path : '',
          book: cState.book,
          chapter: cState.chapter,
          verse: cState.verse || 1,
          label: `Com: ${ctx.formatCompactRef(cState.book, cState.chapter, cState.verse || 1)}`
        });
        if (ctx.jumpHistory.length > 25) ctx.jumpHistory.shift();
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
          ctx.pushCurrentBibleJumpOrigin(originVerse);
        }
      }
    }

    const curState = store.getState();
    const isAlreadyBible = originMode === 'bible';
    const sameModule = !targetMatch.switched;
    const sameChapter = curState.book === book && curState.chapter === targetChapter;

    ctx.markActiveWorkspace('bible');

    if (targetMatch.switched) {
      recordRecentModule('bible', targetBible.path);
      ctx.showToast(
        `Abrindo ${formatReference(book, targetChapter, targetVerse)} em ${ctx.getPreferredModuleLabel(targetBible, 'Bíblia', 'bible')}`
      );
    }

    if (isAlreadyBible && sameModule && sameChapter) {
      store.setActiveVerse(targetVerse, { silent: true });
      updateLastBibleRef(book, targetChapter, targetVerse);
      ctx.syncModeChrome();
      if (!ctx.highlightAndScrollToVerse(targetVerse, true)) {
        await renderReader({ resetScroll: false, scrollToVerse: targetVerse });
        ctx.highlightAndScrollToVerse(targetVerse, false);
      }
      refreshWorkspaceTabSubtitle('bible');
      ctx.syncJumpBackButton();
      return;
    }

    if (!isAlreadyBible) {
      ctx.state.suppressModeAutoLoad = true;
      store.setActiveMode('bible');
      ctx.state.suppressModeAutoLoad = false;
    }

    if (targetMatch.switched) {
      ctx.state.suppressModuleAutoLoad = true;
      store.setActiveModule(targetBible.path);
      ctx.state.suppressModuleAutoLoad = false;
    }

    if (!sameChapter || curState.verse !== targetVerse) {
      ctx.state.suppressLocationAutoLoad = true;
      store.setLocation(book, targetChapter, targetVerse);
      ctx.state.suppressLocationAutoLoad = false;
    }

    updateLastBibleRef(book, targetChapter, targetVerse);
    setWorkspaceScroll('bible', 0);

    ctx.syncModeChrome();
    ctx.state.pendingScrollVerse = null;
    await renderReader({ resetScroll: false, scrollToVerse: targetVerse });
    ctx.highlightAndScrollToVerse(targetVerse, false);
    refreshWorkspaceTabSubtitle('bible');
    ctx.syncModeChrome();
    ctx.syncJumpBackButton();
  }

  async function goBackFromBibleJump() {
    if (!ctx.jumpHistory.length) {
      ctx.syncJumpBackButton();
      return;
    }

    const prev = ctx.jumpHistory.pop();
    ctx.syncJumpBackButton();
    if (!prev) return;

    if (prev.mode === 'library') {
      ctx.openLibraryDialog({ restoreMemory: true });
      return;
    }

    ctx.saveCurrentReaderScroll();
    ctx.closeAllDockedWorkspaces();

    if (prev.mode === 'dictionary') {
      ctx.markActiveWorkspace('dictionary');
      ctx.state.suppressModeAutoLoad = true;
      store.setActiveMode('dictionary');
      ctx.state.suppressModeAutoLoad = false;
      ctx.syncModeChrome();
      ctx.paintReaderAreaLoading('dictionary');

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
      ctx.syncModeChrome();
      return;
    }

    if (prev.mode === 'commentary') {
      ctx.markActiveWorkspace('commentary');
      ctx.state.suppressModeAutoLoad = true;
      store.setActiveMode('commentary');
      ctx.state.suppressModeAutoLoad = false;

      if (prev.modulePath) {
        store.setActiveCommentary(prev.modulePath, { silent: true });
      }
      if (prev.book && prev.chapter) {
        ctx.state.suppressLocationAutoLoad = true;
        store.setLocation(prev.book, prev.chapter, prev.verse || 1);
        ctx.state.suppressLocationAutoLoad = false;
        markCommentarySynced(prev.book, prev.chapter, prev.verse || 1);
      }

      ctx.syncModeChrome();
      ctx.paintReaderAreaLoading('commentary');
      await renderCommentaryView({ resetScroll: true });
      ctx.syncModeChrome();
      return;
    }

    const curState = store.getState();
    const curBible = store.getActiveBible();
    const needModule = Boolean(prev.modulePath && (!curBible || curBible.path !== prev.modulePath));
    const needLoc = curState.book !== prev.book || curState.chapter !== prev.chapter;
    const alreadyBible = store.getActiveMode() === 'bible';

    ctx.markActiveWorkspace('bible');

    if (alreadyBible && !needModule && !needLoc) {
      ctx.syncModeChrome();
      const scrollBox = document.getElementById('reader-scroll');
      if (prev.verse && ctx.highlightAndScrollToVerse(prev.verse, true)) {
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
      ctx.state.suppressModeAutoLoad = true;
      store.setActiveMode('bible');
      ctx.state.suppressModeAutoLoad = false;
    }
    if (needModule) {
      ctx.state.suppressModuleAutoLoad = true;
      store.setActiveModule(prev.modulePath);
      ctx.state.suppressModuleAutoLoad = false;
    }
    if (needLoc) {
      ctx.state.suppressLocationAutoLoad = true;
      store.setLocation(prev.book, prev.chapter, prev.verse || 1);
      ctx.state.suppressLocationAutoLoad = false;
    }

    updateLastBibleRef(prev.book, prev.chapter, prev.verse || 1);
    ctx.syncModeChrome();
    ctx.paintReaderAreaLoading('bible');
    await renderReader({
      resetScroll: false,
      restoreScrollTop: typeof prev.scrollTop === 'number' ? prev.scrollTop : null,
      scrollToVerse: prev.verse || null
    });
    ctx.syncModeChrome();
  }


  async function openTermInDictionary(
    term,
    { searchAll = false, moduleHint = '', sourceModulePath = '', fallbackTerms = [] } = {}
  ) {
    const dicts = store.getDictionaries();
    if (!dicts.length && !sourceModulePath) {
      ctx.showToast('Adicione um dicionário (.dct.mybible) em Configurações → Fontes.');
      ctx.openSettingsSafe({ initialTab: 'sources', initialKind: 'dictionary' });
      return;
    }

    if (searchAll) {
      ctx.openUnifiedSearchDialog({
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


  return {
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
  };
}

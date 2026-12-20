import { closeModal } from './nav-modal.js';
import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import { appLogger } from '../core/logger.js';
import {
  buildAutoLoadSentinelHtml,
  bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import {
  getWorkspaceState,
  patchWorkspaceState
} from '../core/workspace-state.js';
import {
  setWorkspaceTopbarConfig,
  clearWorkspaceTopbarOwner
} from '../core/workspace-topbar-bridge.js';
import {
  searchBibleModule,
  searchAcrossBibles
} from '../formats/bible-search.js';
import {
  searchCommentaryModule,
  searchAcrossCommentaries
} from '../formats/commentary-search.js';
import {
  searchDictionaryModule,
  searchAcrossDictionariesUnified
} from '../formats/dictionary-search.js';
import {
  ALL_MODULES_VALUE,
  FAV_MODULES_VALUE,
  SEARCH_KIND_META,
  normalizeSearchKind,
  escapeHtml,
  getDefaultOptionsForKind,
  normalizeOptionsForKind,
  loadUnifiedSearchOptions,
  saveUnifiedSearchOptions,
  loadUnifiedHistory,
  pushUnifiedHistory,
  clearUnifiedHistory,
  getModulesForKind,
  getActiveModuleForKind,
  getPreferredLabelForModule,
  syncScopeBooks,
  getHeaderTitleForSearch,
  getActiveFilterSummaryTags,
  buildKindTabsHtml,
  buildUnifiedFiltersHtml
} from './unified-search-config.js';
import {
  getUnifiedSearchKindMeta,
  ensureUnifiedSearchTopbarStyles,
  closeUnifiedSearchDropdown,
  openUnifiedSearchKindDropdown,
  openUnifiedSearchFiltersDropdown,
  updateUnifiedSearchFiltersSlot
} from './unified-search-topbar.js';
import { renderUiIcon } from './ui-icons.js';
import { registerMenuCloser } from './menu-coordinator.js';

const RENDER_CHUNK = 80;

let activeSearchModalClose = null;

function createEmptySession() {
  return {
    query: '',
    targetVal: '',
    results: null,
    groupMode: 'book', // 'book' | 'module'
    selectedGroupVal: '',
    refineQuery: '',
    compactView: false,
    filtersCollapsed: false,
    scrollTop: 0
  };
}

let sessionByKind = {
  bible: createEmptySession(),
  commentary: createEmptySession(),
  dictionary: createEmptySession()
};

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

async function copyTextSafe(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) {
    // Segue para fallback abaixo
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'readonly');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return Boolean(ok);
  } catch (err) {
    return false;
  }
}

export function clearBibleSearchSession() {
  sessionByKind = {
    bible: createEmptySession(),
    commentary: createEmptySession(),
    dictionary: createEmptySession()
  };
}

export function closeUnifiedSearchModal() {
  if (typeof activeSearchModalClose === 'function') {
    const fn = activeSearchModalClose;
    activeSearchModalClose = null;
    fn();
  }
}

export function attachBibleSearchToLookupFab({ onSearchBible } = {}) {
  if (typeof document === 'undefined' || typeof onSearchBible !== 'function') return;
  const fab = document.getElementById('lookup-fab');
  if (!fab || fab.querySelector('#lookup-fab-search-bible')) return;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'lookup-fab-search-bible';
  btn.className = 'lookup-fab-btn';
  btn.textContent = 'Na Bíblia';

  const dictOneBtn = fab.querySelector('#lookup-fab-one');
  if (dictOneBtn && dictOneBtn.parentNode === fab) {
    fab.insertBefore(btn, dictOneBtn);
  } else {
    fab.appendChild(btn);
  }

  btn.addEventListener('click', () => {
    const termEl = fab.querySelector('#lookup-fab-term');
    const term = termEl ? (termEl.textContent || '').trim() : '';
    if (!term) return;
    window.getSelection?.()?.removeAllRanges?.();
    fab.classList.add('hidden');
    onSearchBible(term);
  });
}

export function openUnifiedSearchModal({
  initialKind = '',
  initialQuery = '',
  autoRun = false,
  searchAll = false,
  docked = false,
  restoreMemory = false,
  onNavigateVerse = null,
  onNavigateCommentary = null,
  onNavigateDictionary = null,
  onOpenSources = null,
  onOpenLogs = null
} = {}) {
  closeUnifiedSearchModal();
  closeModal();
  ensureUnifiedSearchTopbarStyles();

  const root = document.getElementById('modal-root');
  if (!root) return;

  const curAppState = store.getState();
  const cleanInitial = String(initialQuery || '').trim();
  const savedMem = (restoreMemory && !cleanInitial && !autoRun) ? getWorkspaceState('search') : null;

  let activeKind = initialKind
    ? normalizeSearchKind(initialKind)
    : (savedMem && savedMem.kind ? normalizeSearchKind(savedMem.kind) : normalizeSearchKind(store.getActiveMode()));

  function resolveTargetValForKind(kind, preferredVal = '', forceAll = false) {
    const mods = getModulesForKind(kind);
    const activeMod = getActiveModuleForKind(kind) || mods[0] || null;
    if (forceAll) return ALL_MODULES_VALUE;
    if (preferredVal === ALL_MODULES_VALUE || preferredVal === FAV_MODULES_VALUE) {
      return preferredVal;
    }
    if (preferredVal && mods.some((m) => m.path === preferredVal)) {
      return preferredVal;
    }
    return activeMod ? activeMod.path : ALL_MODULES_VALUE;
  }

  function loadKindState(kind, { overrideQuery = '', forceAll = false, carryQuery = '', persistedMem = null } = {}) {
    const k = normalizeSearchKind(kind);
    const sess = sessionByKind[k] || createEmptySession();
    const mods = getModulesForKind(k);

    const canReuse =
      !overrideQuery &&
      Boolean(sess.results) &&
      (
        sess.targetVal === ALL_MODULES_VALUE ||
        sess.targetVal === FAV_MODULES_VALUE ||
        mods.some((m) => m.path === sess.targetVal)
      );

    const useDisk = !canReuse && !overrideQuery && Boolean(persistedMem && persistedMem.kind === k);
    const loadedOpts = syncScopeBooks(loadUnifiedSearchOptions(k), curAppState.book);
    const nextQuery = overrideQuery || (canReuse ? sess.query : (useDisk ? (persistedMem.query || '') : (carryQuery || sess.query || '')));
    const prefTarget = canReuse ? sess.targetVal : (useDisk ? (persistedMem.targetVal || '') : '');
    const nextTargetVal = resolveTargetValForKind(
      k,
      prefTarget,
      forceAll || Boolean(useDisk && persistedMem.searchAll)
    );

    return {
      queryText: nextQuery,
      targetVal: nextTargetVal,
      opts: loadedOpts,
      filtersCollapsed: canReuse ? Boolean(sess.filtersCollapsed) : (useDisk ? Boolean(persistedMem.filtersCollapsed) : false),
      searchResult: canReuse && sess.results ? { ...sess.results, kind: k } : null,
      groupMode: canReuse
        ? (sess.groupMode || (k === 'dictionary' ? 'module' : 'book'))
        : (useDisk && persistedMem.groupMode ? persistedMem.groupMode : (k === 'dictionary' ? 'module' : 'book')),
      selectedGroupVal: canReuse ? (sess.selectedGroupVal || '') : (useDisk ? (persistedMem.selectedGroupVal || '') : ''),
      refineQuery: canReuse ? (sess.refineQuery || '') : (useDisk ? (persistedMem.refineQuery || '') : ''),
      compactView: canReuse ? Boolean(sess.compactView) : (useDisk ? Boolean(persistedMem.compactView) : false),
      scrollTop: canReuse ? (Number(sess.scrollTop) || 0) : (useDisk ? (Number(persistedMem.scrollTop) || 0) : 0),
      canReuse,
      shouldAutoRestoreRun: Boolean(useDisk && nextQuery.trim())
    };
  }

  const initialLoaded = loadKindState(activeKind, {
    overrideQuery: cleanInitial,
    forceAll: Boolean(searchAll),
    persistedMem: savedMem
  });

  let queryText = initialLoaded.queryText;
  let targetVal = initialLoaded.targetVal;
  let opts = initialLoaded.opts;
  let filtersCollapsed = initialLoaded.filtersCollapsed;
  let auxDrawerMode = ''; // '' | 'refine' | 'menu'
  let activeTopMenu = ''; // '' | 'kind' | 'filters'
  let historyOpen = false;
  let searchResult = initialLoaded.searchResult;
  let groupMode = initialLoaded.groupMode;
  let selectedGroupVal = initialLoaded.selectedGroupVal;
  let refineQuery = initialLoaded.refineQuery;
  let compactView = initialLoaded.compactView;
  let pendingRestoreScroll = initialLoaded.scrollTop || 0;
  let selectionMode = false;
  const checkedKeys = new Set();
  let focusedIdx = searchResult && searchResult.items && searchResult.items.length ? 0 : -1;
  let renderedCount = 0;
  let isSearching = false;
  let statusText = '';
  let errorText = '';
  let activeController = null;
  let closed = false;

  function abortOngoing() {
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
  }

  function getTopMenuHost() {
    return document.getElementById('us-menu-host');
  }

  function closeTopMenus() {
    activeTopMenu = '';
    closeUnifiedSearchDropdown(getTopMenuHost());
    syncUnifiedTopbar();
  }

  registerMenuCloser('search', () => {
    if (historyOpen) {
      historyOpen = false;
      renderHistoryDropdown();
    }
    if (activeTopMenu) closeTopMenus();
  }, () => {
    const host = getTopMenuHost();
    if (host && host.querySelector('[class*="-menu-panel"], .us-top-panel')) return host;
    return document.getElementById('ms-history-dropdown');
  }, { pruneWhenDisconnected: true });

  let keyHandler = null;
  let outsideClickHandler = null;

  function cleanupAndClose() {
    if (closed) return;
    closed = true;
    abortOngoing();
    closeUnifiedSearchDropdown(getTopMenuHost());
    if (docked) clearWorkspaceTopbarOwner('search');
    persistSessionSnapshot();
    if (keyHandler) {
      window.removeEventListener('keydown', keyHandler);
      keyHandler = null;
    }
    if (outsideClickHandler) {
      document.removeEventListener('pointerdown', outsideClickHandler);
      outsideClickHandler = null;
    }
    root.classList.remove('is-ws-docked');
    if (activeSearchModalClose === cleanupAndClose) {
      activeSearchModalClose = null;
    }
    closeModal();
  }

  activeSearchModalClose = cleanupAndClose;

  keyHandler = (ev) => {
    if (ev.key === 'Escape') {
      if (activeTopMenu) {
        closeTopMenus();
      } else if (historyOpen) {
        historyOpen = false;
        renderHistoryDropdown();
      } else if (auxDrawerMode) {
        auxDrawerMode = '';
        renderAuxDrawer();
      } else if (selectionMode) {
        selectionMode = false;
        checkedKeys.clear();
        renderResults({ resetList: true });
      } else if (!docked) {
        cleanupAndClose();
      }
    }
  };
  window.addEventListener('keydown', keyHandler);

  outsideClickHandler = (ev) => {
    if (!historyOpen) return;
    const wrap = document.getElementById('ms-input-wrap');
    if (wrap && !wrap.contains(ev.target)) {
      historyOpen = false;
      renderHistoryDropdown();
    }
  };
  document.addEventListener('pointerdown', outsideClickHandler);

  function isAlive() {
    return !closed && Boolean(document.getElementById('ms-search-backdrop'));
  }

  function getKindModules() {
    return getModulesForKind(activeKind);
  }

  function getKindActiveModule() {
    const mods = getKindModules();
    return getActiveModuleForKind(activeKind) || mods[0] || null;
  }

  function getSelectedModuleObj() {
    if (targetVal === ALL_MODULES_VALUE || targetVal === FAV_MODULES_VALUE) return null;
    const mods = getKindModules();
    return mods.find((m) => m.path === targetVal) || getKindActiveModule();
  }

  function isMultiModuleTarget() {
    return targetVal === ALL_MODULES_VALUE || targetVal === FAV_MODULES_VALUE;
  }

  function buildCurrentFiltersHtml() {
    return buildUnifiedFiltersHtml({
      kind: activeKind,
      modules: getKindModules(),
      targetVal,
      opts
    });
  }

  function getSecondaryBoxLabel() {
    const meta = SEARCH_KIND_META[activeKind];
    const tags = getActiveFilterSummaryTags(activeKind, opts);
    let targetShort = '';
    if (targetVal === ALL_MODULES_VALUE) {
      targetShort = activeKind === 'bible'
        ? 'Todas Bíblias'
        : (activeKind === 'commentary' ? 'Todos Com.' : 'Todos Dic.');
    } else if (targetVal === FAV_MODULES_VALUE) {
      targetShort = 'Favoritos ★';
    } else {
      targetShort = getPreferredLabelForModule(getSelectedModuleObj(), meta.singular);
    }
    const prefix = tags.length > 0 ? `Filtros (${tags.length})` : 'Filtros';
    return targetShort ? `${prefix} • ${targetShort}` : prefix;
  }

  function clearCurrentResults() {
    searchResult = null;
    selectedGroupVal = '';
    refineQuery = '';
    focusedIdx = -1;
    selectionMode = false;
    checkedKeys.clear();
    sessionByKind[activeKind] = createEmptySession();
    persistSessionSnapshot();
    auxDrawerMode = '';
    renderAuxDrawer();
    renderGroupBar();
    renderResults({ resetList: true });
    syncUnifiedTopbar();
  }

  function resetCurrentFilters() {
    opts = syncScopeBooks(getDefaultOptionsForKind(activeKind), curAppState.book);
    saveUnifiedSearchOptions(activeKind, opts);
    auxDrawerMode = '';
    renderFiltersPanel();
    renderAuxDrawer();
    if (!searchResult) renderResults({ resetList: true });
  }

  function openKindDropdown() {
    closeTopMenus();
    activeTopMenu = 'kind';
    syncUnifiedTopbar();

    openUnifiedSearchKindDropdown({
      hostEl: getTopMenuHost(),
      activeKind,
      counts: {
        bible: getModulesForKind('bible').length,
        commentary: getModulesForKind('commentary').length,
        dictionary: getModulesForKind('dictionary').length
      },
      onSelectKind: (nextKind) => {
        switchKind(nextKind);
      },
      onClose: () => {
        activeTopMenu = '';
        syncUnifiedTopbar();
      }
    });
  }

  function toggleKindDropdown() {
    if (activeTopMenu === 'kind') closeTopMenus();
    else openKindDropdown();
  }

  function openFiltersDropdown() {
    closeTopMenus();
    activeTopMenu = 'filters';
    syncUnifiedTopbar();

    openUnifiedSearchFiltersDropdown({
      hostEl: getTopMenuHost(),
      activeKind,
      filtersHtml: buildCurrentFiltersHtml(),
      hasQuery: Boolean(String(queryText || '').trim()),
      hasResults: Boolean(searchResult),
      onBindFilters: (slotEl) => bindFilterEvents(slotEl),
      onRunSearch: () => runSearch(),
      onResetFilters: () => resetCurrentFilters(),
      onClearResults: () => clearCurrentResults(),
      onOpenSources: () => {
        const currentKind = activeKind;
        cleanupAndClose();
        if (typeof onOpenSources === 'function') onOpenSources(currentKind);
      },
      onOpenLogs: () => {
        cleanupAndClose();
        if (typeof onOpenLogs === 'function') onOpenLogs();
      },
      onClose: () => {
        activeTopMenu = '';
        syncUnifiedTopbar();
      }
    });
  }

  function toggleFiltersDropdown() {
    if (activeTopMenu === 'filters') closeTopMenus();
    else openFiltersDropdown();
  }

  function syncUnifiedTopbar() {
    if (!docked || closed) return;
    const kindMeta = getUnifiedSearchKindMeta(activeKind);
    const tags = getActiveFilterSummaryTags(activeKind, opts);

    setWorkspaceTopbarConfig('search', {
      primaryLabel: kindMeta.label,
      primaryTitle: 'Escolher onde pesquisar (Bíblia, Comentário ou Dicionário)',
      primaryHasCaret: true,
      primaryActive: activeTopMenu === 'kind',
      onPrimaryClick: toggleKindDropdown,
      showPrevNext: false,
      secondaryLabel: getSecondaryBoxLabel(),
      secondaryTitle: `Filtros de pesquisa em ${kindMeta.label}`,
      secondaryActive: activeTopMenu === 'filters',
      secondaryHasDot: tags.length > 0 || isMultiModuleTarget(),
      onSecondaryClick: toggleFiltersDropdown,
      extraButtons: []
    });
  }

  function persistSessionSnapshot() {
    const scrollEl = document.getElementById('ms-results-scroll');
    const curScroll = scrollEl ? Math.round(scrollEl.scrollTop) : pendingRestoreScroll;
    sessionByKind[activeKind] = {
      query: queryText,
      targetVal,
      results: searchResult,
      groupMode,
      selectedGroupVal,
      refineQuery,
      compactView,
      filtersCollapsed,
      scrollTop: curScroll
    };
    patchWorkspaceState('search', {
      kind: activeKind,
      query: queryText,
      searchAll: targetVal === ALL_MODULES_VALUE,
      targetVal,
      groupMode,
      selectedGroupVal,
      refineQuery,
      compactView,
      filtersCollapsed,
      scrollTop: curScroll
    });
  }

  function getItemKey(item) {
    const p = item.module ? item.module.path : '';
    if (activeKind === 'dictionary') {
      return `${p}::W::${item.word || item.refLabel || ''}`;
    }
    if (activeKind === 'commentary') {
      return `${p}::C::${item.book}:${item.chapter}:${item.fromVerse || 0}:${item.toVerse || 0}`;
    }
    return `${p}::B::${item.book}:${item.chapter}:${item.verse}`;
  }

  function getFilteredItems() {
    if (!searchResult || !Array.isArray(searchResult.items)) return [];
    let list = searchResult.items;

    if (selectedGroupVal) {
      if (groupMode === 'module' || activeKind === 'dictionary') {
        list = list.filter((it) => it.module && it.module.path === selectedGroupVal);
      } else {
        const wantedBook = Number(selectedGroupVal) || 0;
        if (wantedBook > 0) {
          list = list.filter((it) => it.book === wantedBook);
        }
      }
    }

    const cleanRef = normalizeAscii(refineQuery).trim();
    if (cleanRef) {
      const terms = cleanRef.split(/\s+/).filter(Boolean);
      list = list.filter((it) => {
        const modName = it.module ? getPreferredLabelForModule(it.module, '') : '';
        const hay = normalizeAscii(`${it.refLabel || ''} ${it.altWords || ''} ${modName} ${it.plainText || ''}`);
        return terms.every((t) => hay.includes(t));
      });
    }

    return list;
  }

  async function copySelectedOrVisibleItems() {
    const filtered = getFilteredItems();
    if (!filtered.length) return;

    const selectedList = checkedKeys.size > 0
      ? filtered.filter((it) => checkedKeys.has(getItemKey(it)))
      : filtered.slice(0, 120);

    const meta = SEARCH_KIND_META[activeKind];
    const showMod = isMultiModuleTarget();

    const text = selectedList.map((it) => {
      const modTag = showMod && it.module ? ` (${getPreferredLabelForModule(it.module, meta.singular)})` : '';
      const blockTag = activeKind === 'commentary' && it.badge ? ` [${it.badge}]` : '';
      const bodyTxt = it.plainText ? ` — ${it.plainText}` : '';
      return `${it.refLabel}${blockTag}${modTag}${bodyTxt}`;
    }).join('\n');

    const ok = await copyTextSafe(text);
    eventBus.emit(
      EVENTS.TOAST,
      ok
        ? `${selectedList.length} item(ns) copiado(s).`
        : 'Não foi possível copiar os resultados.'
    );
  }

  function openSelectedOrFocusedItem() {
    const filtered = getFilteredItems();
    if (!filtered.length) return;

    let chosen = null;
    if (checkedKeys.size > 0) {
      chosen = filtered.find((it) => checkedKeys.has(getItemKey(it))) || null;
    }
    if (!chosen && focusedIdx >= 0 && focusedIdx < filtered.length) {
      chosen = filtered[focusedIdx];
    }
    if (!chosen) chosen = filtered[0];
    openItem(chosen);
  }

  function renderHistoryDropdown() {
    const drop = document.getElementById('ms-history-dropdown');
    if (!drop) return;

    const isEmptyTerm = !String(queryText || '').trim();
    if (!historyOpen || !isEmptyTerm) {
      drop.classList.add('hidden');
      drop.innerHTML = '';
      return;
    }

    const hist = loadUnifiedHistory(activeKind);
    if (!hist.length) {
      drop.classList.add('hidden');
      drop.innerHTML = '';
      return;
    }

    drop.classList.remove('hidden');
    drop.innerHTML = `
      <div class="ms-history-head">
        <span class="ms-history-title">Pesquisas recentes (${hist.length})</span>
        <button type="button" class="ms-history-clear-btn" id="ms-hist-clear">Limpar</button>
      </div>
      <div class="ms-history-list">
        ${hist.map((term) => `
          <button type="button" class="ms-history-item" data-ms-hist="${escapeHtml(term)}">
            <span class="ms-history-ic">${renderUiIcon('history', { size: 15 })}</span>
            <span class="ms-history-term">${escapeHtml(term)}</span>
          </button>
        `).join('')}
      </div>
    `;

    drop.querySelectorAll('[data-ms-hist]').forEach((btn) => {
      btn.addEventListener('click', () => {
        queryText = btn.getAttribute('data-ms-hist') || '';
        historyOpen = false;
        syncQueryBarUi();
        renderHistoryDropdown();
        runSearch();
      });
    });

    drop.querySelector('#ms-hist-clear')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      clearUnifiedHistory(activeKind);
      historyOpen = false;
      renderHistoryDropdown();
    });
  }

  function switchKind(nextKind) {
    const targetKind = normalizeSearchKind(nextKind);
    if (targetKind === activeKind) return;

    const qInput = document.getElementById('ms-query-input');
    if (qInput) queryText = qInput.value || '';

    abortOngoing();
    closeTopMenus();
    isSearching = false;
    errorText = '';
    statusText = '';
    auxDrawerMode = '';
    selectionMode = false;
    checkedKeys.clear();
    persistSessionSnapshot();

    const carriedQuery = queryText.trim();
    activeKind = targetKind;

    const loaded = loadKindState(activeKind, { carryQuery: carriedQuery });
    queryText = loaded.queryText;
    targetVal = loaded.targetVal;
    opts = loaded.opts;
    filtersCollapsed = loaded.filtersCollapsed;
    searchResult = loaded.searchResult;
    groupMode = loaded.groupMode;
    selectedGroupVal = loaded.selectedGroupVal;
    refineQuery = loaded.refineQuery;
    compactView = loaded.compactView;
    pendingRestoreScroll = loaded.scrollTop || 0;
    focusedIdx = searchResult && searchResult.items && searchResult.items.length ? 0 : -1;

    historyOpen = !queryText.trim() && document.activeElement === qInput;

    persistSessionSnapshot();
    syncQueryBarUi();
    renderHistoryDropdown();
    renderKindTabs();
    renderFiltersPanel();
    renderActiveSummaryBar();
    renderAuxDrawer();
    renderGroupBar();
    renderResults({ resetList: true });
    syncUnifiedTopbar();

    const scrollEl = document.getElementById('ms-results-scroll');
    if (scrollEl) scrollEl.scrollTop = pendingRestoreScroll;
    pendingRestoreScroll = 0;
  }

  function syncQueryBarUi() {
    const meta = SEARCH_KIND_META[activeKind];
    const titleEl = document.getElementById('ms-header-title');
    const qInput = document.getElementById('ms-query-input');
    const clearX = document.getElementById('ms-btn-clear-q');

    if (titleEl) {
      titleEl.textContent = getHeaderTitleForSearch(
        activeKind,
        targetVal,
        getKindModules(),
        getKindActiveModule()
      );
    }
    if (qInput) {
      qInput.value = queryText;
      qInput.placeholder = meta.placeholder;
    }
    if (clearX) {
      clearX.classList.toggle('hidden', !queryText.length);
    }
  }

  function renderKindTabs() {
    const tabsEl = document.getElementById('ms-kind-tabs');
    if (!tabsEl || docked) return;
    tabsEl.innerHTML = buildKindTabsHtml(activeKind);
    tabsEl.querySelectorAll('[data-ms-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextKind = btn.getAttribute('data-ms-kind');
        if (nextKind) switchKind(nextKind);
      });
    });
  }

  function renderActiveSummaryBar() {
    const bar = document.getElementById('ms-active-summary-bar');
    const countDot = document.getElementById('ms-filter-count-dot');
    const tags = getActiveFilterSummaryTags(activeKind, opts);

    if (countDot) {
      countDot.textContent = String(tags.length);
      countDot.classList.toggle('hidden', tags.length === 0);
    }

    if (!bar) return;

    // Sem caixa extra abaixo da caixa de pesquisa no modo acoplado (Bíblia, Comentário e Dicionário)
    const shouldShowBar = !docked && filtersCollapsed && tags.length > 0;
    if (!shouldShowBar) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      return;
    }

    bar.classList.remove('hidden');
    bar.innerHTML = tags.map((tag) => (
      `<button type="button" class="ms-summary-pill" data-ms-expand-filters="1">${escapeHtml(tag)}</button>`
    )).join('');

    bar.querySelectorAll('[data-ms-expand-filters]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filtersCollapsed = false;
        persistSessionSnapshot();
        renderFiltersPanel();
        renderActiveSummaryBar();
      });
    });
  }

  function renderFiltersPanel() {
    const panel = document.getElementById('ms-filters-panel');
    const collapseBtn = document.getElementById('ms-btn-collapse');
    const titleEl = document.getElementById('ms-header-title');

    const mods = getKindModules();
    if (titleEl) {
      titleEl.textContent = getHeaderTitleForSearch(activeKind, targetVal, mods, getKindActiveModule());
    }

    if (docked) {
      if (panel) {
        panel.classList.add('hidden');
        panel.innerHTML = '';
      }
      if (activeTopMenu === 'filters') {
        updateUnifiedSearchFiltersSlot(
          getTopMenuHost(),
          buildCurrentFiltersHtml(),
          (slotEl) => bindFilterEvents(slotEl)
        );
      }
      renderActiveSummaryBar();
      syncUnifiedTopbar();
      return;
    }

    if (collapseBtn) {
      collapseBtn.classList.toggle('is-active', !filtersCollapsed);
      collapseBtn.setAttribute('aria-expanded', String(!filtersCollapsed));
    }
    if (!panel) return;

    panel.classList.toggle('hidden', filtersCollapsed);
    panel.innerHTML = buildCurrentFiltersHtml();

    bindFilterEvents(panel);
    renderActiveSummaryBar();
  }

  function renderAuxDrawer() {
    const drawer = document.getElementById('ms-aux-drawer');
    const menuBtn = document.getElementById('ms-btn-menu');
    const refineActBtn = document.getElementById('ms-act-refine');

    if (menuBtn) menuBtn.classList.toggle('is-active', auxDrawerMode === 'menu');
    if (refineActBtn) refineActBtn.classList.toggle('is-active', auxDrawerMode === 'refine' || Boolean(refineQuery));
    if (!drawer) return;

    if (!auxDrawerMode) {
      drawer.classList.add('hidden');
      drawer.innerHTML = '';
      return;
    }

    drawer.classList.remove('hidden');

    if (auxDrawerMode === 'refine') {
      drawer.innerHTML = `
        <div class="ms-aux-row">
          <input
            type="search"
            class="ms-line-input"
            id="ms-refine-input"
            value="${escapeHtml(refineQuery)}"
            placeholder="Filtrar dentro dos resultados exibidos..."
            autocomplete="off"
            style="flex:1 1 220px;"
          />
          <button type="button" class="ms-aux-chip" id="ms-refine-clear">Limpar</button>
          <button type="button" class="ms-aux-chip" id="ms-refine-close">Fechar</button>
        </div>
      `;
      const refInput = drawer.querySelector('#ms-refine-input');
      refInput?.addEventListener('input', () => {
        refineQuery = refInput.value || '';
        focusedIdx = 0;
        persistSessionSnapshot();
        renderResults({ resetList: true });
      });
      drawer.querySelector('#ms-refine-clear')?.addEventListener('click', () => {
        refineQuery = '';
        if (refInput) refInput.value = '';
        focusedIdx = 0;
        persistSessionSnapshot();
        renderResults({ resetList: true });
      });
      drawer.querySelector('#ms-refine-close')?.addEventListener('click', () => {
        auxDrawerMode = '';
        renderAuxDrawer();
      });
      refInput?.focus();
      return;
    }

    if (auxDrawerMode === 'menu') {
      drawer.innerHTML = `
        <div class="ms-aux-row">
          <button type="button" class="ms-aux-chip" id="ms-menu-reset">Restaurar filtros</button>
          <button type="button" class="ms-aux-chip" id="ms-menu-clear-res">Limpar resultados</button>
          <button type="button" class="ms-aux-chip" id="ms-menu-sources">Fontes (${escapeHtml(SEARCH_KIND_META[activeKind].plural)})</button>
          <button type="button" class="ms-aux-chip" id="ms-menu-logs">Logs de diagnóstico</button>
        </div>
      `;
      drawer.querySelector('#ms-menu-reset')?.addEventListener('click', () => {
        resetCurrentFilters();
      });
      drawer.querySelector('#ms-menu-clear-res')?.addEventListener('click', () => {
        clearCurrentResults();
      });
      drawer.querySelector('#ms-menu-sources')?.addEventListener('click', () => {
        const currentKind = activeKind;
        cleanupAndClose();
        if (typeof onOpenSources === 'function') onOpenSources(currentKind);
      });
      drawer.querySelector('#ms-menu-logs')?.addEventListener('click', () => {
        cleanupAndClose();
        if (typeof onOpenLogs === 'function') onOpenLogs();
      });
    }
  }

  function renderGroupBar() {
    const bar = document.getElementById('ms-book-bar');
    if (!bar) return;

    if (isSearching || !searchResult || !Array.isArray(searchResult.items) || !searchResult.items.length) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      return;
    }

    const byBook = Array.isArray(searchResult.byBook) ? searchResult.byBook : [];
    const byModule = Array.isArray(searchResult.byModule) ? searchResult.byModule : [];

    const hasBooks = activeKind !== 'dictionary' && byBook.length > 1;
    const hasModules = byModule.length > 1;

    if (!hasBooks && !hasModules) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      return;
    }

    if (activeKind === 'dictionary') {
      groupMode = 'module';
    } else if (groupMode === 'module' && !hasModules) {
      groupMode = 'book';
    } else if (groupMode === 'book' && !hasBooks) {
      groupMode = 'module';
    }

    const toggleModeChip = (hasBooks && hasModules)
      ? `<button type="button" class="ms-book-chip" id="ms-toggle-group-mode">${groupMode === 'book' ? 'Agrupar por módulo' : 'Agrupar por livro'}</button>`
      : '';

    const chipsHtml = groupMode === 'module'
      ? byModule.map((m) => {
          const lbl = getPreferredLabelForModule(m.module, 'Módulo');
          return `<button type="button" class="ms-book-chip${selectedGroupVal === m.path ? ' is-active' : ''}" data-ms-grp="${escapeHtml(m.path)}">${escapeHtml(lbl)} (${m.count})</button>`;
        }).join('')
      : byBook.map((b) => {
          const val = String(b.book);
          return `<button type="button" class="ms-book-chip${selectedGroupVal === val ? ' is-active' : ''}" data-ms-grp="${val}">${escapeHtml(b.name)} (${b.count})</button>`;
        }).join('');

    bar.classList.remove('hidden');
    bar.innerHTML =
      toggleModeChip +
      `<button type="button" class="ms-book-chip${selectedGroupVal === '' ? ' is-active' : ''}" data-ms-grp="">Todos (${searchResult.items.length})</button>` +
      chipsHtml;

    bar.querySelector('#ms-toggle-group-mode')?.addEventListener('click', () => {
      groupMode = groupMode === 'book' ? 'module' : 'book';
      selectedGroupVal = '';
      focusedIdx = 0;
      persistSessionSnapshot();
      renderGroupBar();
      renderResults({ resetList: true });
    });

    bar.querySelectorAll('[data-ms-grp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextVal = btn.getAttribute('data-ms-grp') || '';
        if (nextVal === selectedGroupVal) return;
        selectedGroupVal = nextVal;
        focusedIdx = 0;
        persistSessionSnapshot();
        renderGroupBar();
        renderResults({ resetList: true });
        const scrollEl = document.getElementById('ms-results-scroll');
        if (scrollEl) scrollEl.scrollTop = 0;
      });
    });
  }

  function syncSelectionBar() {
    const bar = document.getElementById('ms-selection-bar');
    if (!bar) return;

    if (isSearching) {
      bar.classList.remove('hidden');
      bar.innerHTML = `
        <div class="ms-sel-group">
          <span class="ms-status-note">Pesquisa em andamento...</span>
        </div>
        <div class="ms-sel-group">
          <button type="button" class="ms-res-act-btn" id="ms-sel-stop">Parar pesquisa</button>
        </div>
      `;
      bar.querySelector('#ms-sel-stop')?.addEventListener('click', () => {
        abortOngoing();
        isSearching = false;
        statusText = 'Pesquisa cancelada.';
        renderGroupBar();
        renderResults({ resetList: true });
      });
      return;
    }

    const filtered = getFilteredItems();
    if (!selectionMode || !filtered.length) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      return;
    }

    const allSelected = filtered.every((it) => checkedKeys.has(getItemKey(it)));
    const selCount = checkedKeys.size;

    bar.classList.remove('hidden');
    bar.innerHTML = `
      <div class="ms-sel-group">
        <button type="button" class="ms-res-act-btn" id="ms-sel-all">${allSelected ? 'Desmarcar' : 'Todos'}</button>
        <button type="button" class="ms-res-act-btn" id="ms-sel-copy">${selCount > 0 ? `Copiar (${selCount})` : 'Copiar'}</button>
        <button type="button" class="ms-res-act-btn is-active" id="ms-sel-open">${selCount > 0 ? `Abrir (${selCount})` : 'Abrir'}</button>
      </div>
      <div class="ms-sel-group">
        <button type="button" class="ms-res-act-btn" id="ms-sel-prev"${focusedIdx <= 0 ? ' disabled' : ''}>&lsaquo; Ant.</button>
        <button type="button" class="ms-res-act-btn" id="ms-sel-next"${focusedIdx >= filtered.length - 1 ? ' disabled' : ''}>Próx. &rsaquo;</button>
        <button type="button" class="ms-res-act-btn" id="ms-sel-exit">Concluir</button>
      </div>
    `;

    bar.querySelector('#ms-sel-all')?.addEventListener('click', () => {
      if (allSelected) {
        checkedKeys.clear();
      } else {
        for (const it of filtered) checkedKeys.add(getItemKey(it));
      }
      renderResults({ resetList: true });
    });

    bar.querySelector('#ms-sel-copy')?.addEventListener('click', () => {
      copySelectedOrVisibleItems();
    });

    bar.querySelector('#ms-sel-open')?.addEventListener('click', () => {
      openSelectedOrFocusedItem();
    });

    bar.querySelector('#ms-sel-prev')?.addEventListener('click', () => moveFocus(-1));
    bar.querySelector('#ms-sel-next')?.addEventListener('click', () => moveFocus(1));

    bar.querySelector('#ms-sel-exit')?.addEventListener('click', () => {
      selectionMode = false;
      checkedKeys.clear();
      renderResults({ resetList: true });
    });
  }

  function buildRowHtml(item, idx) {
    const key = getItemKey(item);
    const isChecked = checkedKeys.has(key);
    const isFocused = idx === focusedIdx;
    const showModBadge = isMultiModuleTarget() && Boolean(item.module);
    const meta = SEARCH_KIND_META[activeKind];

    const modBadge = showModBadge
      ? `<span class="bsearch-badge">${escapeHtml(getPreferredLabelForModule(item.module, meta.singular))}</span>`
      : '';

    const extraBadges = (Array.isArray(item.matchedBadges) ? item.matchedBadges : []).map((b) => {
      const isStrong = /^[GH]\d+/i.test(b);
      let cls = 'bsearch-badge';
      if (isStrong) cls += ' bsearch-badge--strong';
      else if (activeKind === 'commentary') cls += ' bsearch-badge--cmt';
      else if (activeKind === 'dictionary') cls += ' bsearch-badge--dict';
      return `<span class="${cls}">${escapeHtml(b)}</span>`;
    }).join('');

    const checkHtml = selectionMode
      ? `<input type="checkbox" class="ms-row-check" data-ms-check-idx="${idx}" ${isChecked ? 'checked' : ''} tabindex="-1" aria-label="Selecionar ${escapeHtml(item.refLabel)}" />`
      : '';

    const altSubHtml = activeKind === 'dictionary' && item.altWords
      ? `<div class="ms-row-sub">Sinônimos: ${escapeHtml(item.altWords)}</div>`
      : '';

    const dirAttr = item.isRtl ? ' dir="rtl"' : '';
    const rowCls = [
      'ms-result-row',
      isFocused ? 'is-focused' : '',
      selectionMode && isChecked ? 'is-checked' : ''
    ].filter(Boolean).join(' ');

    return (
      `<div class="${rowCls}" role="button" tabindex="0" data-ms-row-idx="${idx}">` +
        checkHtml +
        '<div class="ms-row-content">' +
          '<div class="ms-row-head">' +
            `<span class="ms-row-ref">${escapeHtml(item.refLabel)}</span>` +
            `<span class="ms-row-badges">${extraBadges}${modBadge}</span>` +
          '</div>' +
          altSubHtml +
          (item.snippetHtml ? `<div class="ms-row-text"${dirAttr}>${item.snippetHtml}</div>` : '') +
        '</div>' +
      '</div>'
    );
  }

  function bindResultsToolbarEvents(container) {
    container.querySelector('#ms-act-refine')?.addEventListener('click', () => {
      auxDrawerMode = auxDrawerMode === 'refine' ? '' : 'refine';
      renderAuxDrawer();
    });

    container.querySelector('#ms-act-compact')?.addEventListener('click', (ev) => {
      compactView = !compactView;
      persistSessionSnapshot();
      document.getElementById('ms-results-list')?.classList.toggle('is-compact', compactView);
      ev.currentTarget.classList.toggle('is-active', compactView);
    });

    container.querySelector('#ms-act-copy')?.addEventListener('click', () => {
      copySelectedOrVisibleItems();
    });

    container.querySelector('#ms-act-select')?.addEventListener('click', () => {
      selectionMode = !selectionMode;
      if (!selectionMode) checkedKeys.clear();
      renderResults({ resetList: true });
    });
  }

  function renderResults({ resetList = true } = {}) {
    const container = document.getElementById('ms-results-container');
    if (!container) return;

    const mods = getKindModules();
    const meta = SEARCH_KIND_META[activeKind];

    if (!mods.length) {
      container.innerHTML = `
        <div class="ms-status-card">
          <div class="ms-status-note"><strong>${escapeHtml(meta.emptyTitle)}.</strong> ${escapeHtml(meta.emptyDesc)}</div>
          <button type="button" class="primary-btn" id="ms-go-sources">Configurar Fontes</button>
        </div>
      `;
      container.querySelector('#ms-go-sources')?.addEventListener('click', () => {
        const currentKind = activeKind;
        cleanupAndClose();
        if (typeof onOpenSources === 'function') onOpenSources(currentKind);
      });
      syncSelectionBar();
      return;
    }

    if (isSearching) {
      container.innerHTML = `
        <div class="ms-status-card">
          <div class="ms-status-note" id="ms-progress-text">${escapeHtml(statusText || 'Pesquisando...')}</div>
          <button type="button" class="secondary-btn" id="ms-card-stop">Parar pesquisa</button>
        </div>
      `;
      container.querySelector('#ms-card-stop')?.addEventListener('click', () => {
        abortOngoing();
        isSearching = false;
        statusText = 'Pesquisa cancelada.';
        renderGroupBar();
        renderResults({ resetList: true });
      });
      syncSelectionBar();
      return;
    }

    if (errorText) {
      // Rodada 2, proposta 5 (Fabio aprovou em 19/12/2026): primeira
      // frase em português dizendo o que houve e o que fazer; erro
      // técnico atrás de "Detalhe técnico" e guardado no registro.
      const isTableError = /Tabela .* não encontrada no módulo/i.test(errorText);
      const human = isTableError
        ? 'Não consegui buscar nesta fonte. O módulo selecionado não tem o texto pesquisável. Troque a fonte nos filtros ou instale o módulo de novo.'
        : 'Não consegui concluir a busca. Confira os filtros e tente de novo; se continuar, abra os logs.';
      container.innerHTML = `
        <div class="ms-status-card">
          <div class="ms-status-note"><strong>${escapeHtml(human)}</strong></div>
          <details><summary style="cursor:pointer;font-weight:700;">Detalhe técnico</summary>
            <div class="ms-status-note">${escapeHtml(errorText)} (código guardado para o registro)</div>
          </details>
          <button type="button" class="secondary-btn" id="ms-err-logs">Abrir Logs</button>
        </div>
      `;
      container.querySelector('#ms-err-logs')?.addEventListener('click', () => {
        cleanupAndClose();
        if (typeof onOpenLogs === 'function') onOpenLogs();
      });
      syncSelectionBar();
      return;
    }

    if (!searchResult) {
      // Rodada 2, proposta 5: busca vazia sugere exemplos tocáveis.
      // Rodada 4: a tela inicial da busca explica os modos em linhas
      // tocáveis, em vez de deixar a tela quase toda vazia.
      const examples = [
        ['graça', 'Palavra', 'Acha a palavra no texto'],
        ['"no princípio"', 'Frase exata', 'Aspas: as palavras juntas, nesta ordem'],
        ['amor -mundo', 'Excluir palavra', 'O sinal de menos tira resultados com essa palavra'],
        ['H430', 'Strong', 'H para hebraico, G para grego, com o número'],
      ];
      container.innerHTML = `
        <div class="ms-status-card">
          <div class="ms-status-note"><strong>Como buscar</strong> — toque num exemplo para pesquisar:</div>
          <div style="display:flex;flex-direction:column;width:100%;">
            ${examples.map(([ex, rotulo, ajuda]) => `
              <button type="button" data-ms-example="${escapeHtml(ex)}"
                style="display:flex;align-items:center;gap:12px;min-height:56px;padding:8px 4px;background:none;border:none;border-top:1px solid var(--border);color:var(--text-main);text-align:left;cursor:pointer;">
                <span style="flex:1;min-width:0;">
                  <span style="display:block;font-weight:700;">${escapeHtml(rotulo)}</span>
                  <span style="display:block;color:var(--text-muted);font-size:13px;">${escapeHtml(ajuda)}</span>
                </span>
                <span style="border:1px solid var(--border);border-radius:999px;padding:6px 12px;font-weight:600;white-space:nowrap;">${escapeHtml(ex)}</span>
              </button>`).join('')}
          </div>
          <div class="ms-status-note" style="margin-top:10px;">A fonte e os filtros ficam na 2.ª caixa do topo.</div>
        </div>
      `;
      container.querySelectorAll('[data-ms-example]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const q = btn.getAttribute('data-ms-example') || '';
          const input = document.getElementById('ms-query-input');
          if (input) input.value = q;
          queryText = q;
          runSearch();
        });
      });
      syncSelectionBar();
      return;
    }

    const filtered = getFilteredItems();

    if (!filtered.length) {
      container.innerHTML = `
        <div class="ms-status-card">
          <div class="ms-status-note">${escapeHtml(statusText || `Nenhum resultado encontrado para "${queryText}".`)}</div>
          ${refineQuery ? '<button type="button" class="secondary-btn" id="ms-clear-refine-empty">Limpar filtro interno</button>' : ''}
        </div>
      `;
      container.querySelector('#ms-clear-refine-empty')?.addEventListener('click', () => {
        refineQuery = '';
        auxDrawerMode = '';
        persistSessionSnapshot();
        renderAuxDrawer();
        renderResults({ resetList: true });
      });
      syncSelectionBar();
      return;
    }

    if (focusedIdx < 0 || focusedIdx >= filtered.length) {
      focusedIdx = 0;
    }

    if (resetList) {
      renderedCount = Math.min(RENDER_CHUNK, filtered.length);
      const batch = filtered.slice(0, renderedCount);
      const occ = filtered.reduce((acc, it) => acc + (it.hitCount || 1), 0);

      const extraNotes = [];
      if (activeKind === 'dictionary') {
        const dictCount = new Set(filtered.map((it) => it.module && it.module.path).filter(Boolean)).size;
        if (dictCount > 1) extraNotes.push(`${dictCount} dicionários`);
      } else {
        const bookCount = new Set(filtered.map((it) => it.book).filter(Boolean)).size;
        if (bookCount > 0) extraNotes.push(`${bookCount} ${bookCount === 1 ? 'livro' : 'livros'}`);
        if (activeKind === 'bible' && searchResult.intervalType === 'chapter') {
          extraNotes.push(`${searchResult.chapterCount || 0} cap.`);
        }
      }
      if (searchResult.autoStrong) extraNotes.push('Strong detectado');
      if (searchResult.truncated) extraNotes.push(`limite ${opts.limit} atingido`);
      const suffix = extraNotes.length ? ` • ${extraNotes.join(' • ')}` : '';

      container.innerHTML = `
        <div class="ms-results-toolbar">
          <div class="ms-status-note">
            <strong>${filtered.length}</strong> ${escapeHtml(filtered.length === 1 ? meta.unitSingular : meta.unitPlural)} • ${occ} ${occ === 1 ? 'ocorrência' : 'ocorrências'}${escapeHtml(suffix)}
          </div>
          <div class="ms-results-actions">
            <button type="button" class="ms-res-act-btn${auxDrawerMode === 'refine' || Boolean(refineQuery) ? ' is-active' : ''}" id="ms-act-refine">Filtrar</button>
            <button type="button" class="ms-res-act-btn${compactView ? ' is-active' : ''}" id="ms-act-compact">Compacto</button>
            <button type="button" class="ms-res-act-btn" id="ms-act-copy">Copiar</button>
            <button type="button" class="ms-res-act-btn${selectionMode ? ' is-active' : ''}" id="ms-act-select">Selecionar</button>
          </div>
        </div>
        <div class="ms-results-list${compactView ? ' is-compact' : ''}" id="ms-results-list">
          ${batch.map((it, idx) => buildRowHtml(it, idx)).join('')}
        </div>
        <div class="ms-more-wrap" id="ms-more-wrap"></div>
      `;

      bindResultsToolbarEvents(container);
      bindResultsListEvents();
      updateMoreButton(filtered);

      if (pendingRestoreScroll > 0) {
        const targetY = pendingRestoreScroll;
        pendingRestoreScroll = 0;
        window.requestAnimationFrame(() => {
          const scrollEl = document.getElementById('ms-results-scroll');
          if (scrollEl) scrollEl.scrollTop = targetY;
        });
      }
    } else {
      const listEl = document.getElementById('ms-results-list');
      if (!listEl) return;
      const nextEnd = Math.min(renderedCount + RENDER_CHUNK, filtered.length);
      if (nextEnd <= renderedCount) return;

      const nextBatch = filtered.slice(renderedCount, nextEnd);
      const chunkHtml = nextBatch.map((it, i) => buildRowHtml(it, renderedCount + i)).join('');
      renderedCount = nextEnd;
      listEl.insertAdjacentHTML('beforeend', chunkHtml);
      updateMoreButton(filtered);
    }

    syncSelectionBar();
  }

  function updateMoreButton(filtered) {
    const wrap = document.getElementById('ms-more-wrap');
    if (!wrap) return;
    if (renderedCount < filtered.length) {
      const rem = filtered.length - renderedCount;
      wrap.innerHTML = buildAutoLoadSentinelHtml({
        id: 'ms-btn-more',
        text: `Carregando mais (${rem} ${Number(rem)===1?'restante':'restantes'})...`
      });
      const scrollEl = document.getElementById('ms-results-scroll');
      bindAutoLoadSentinel(wrap, '#ms-btn-more', () => {
        renderResults({ resetList: false });
      }, { root: scrollEl || undefined });
    } else {
      wrap.innerHTML = '';
    }
  }

  function openItem(item) {
    if (!item) return;
    // O destino é o tipo do resultado clicado, não a aba atual da
    // busca: resultado de Dicionário abre no Dicionário (barra com
    // dicionário e verbete), resultado da Bíblia abre na Bíblia —
    // nunca conteúdo de uma área sob a barra da outra (Fabio,
    // 20/12/2026 20:50).
    const kind = (searchResult && searchResult.kind) || activeKind;
    const modPath = item.module ? item.module.path : (getKindActiveModule() ? getKindActiveModule().path : '');
    const currentQuery = queryText;
    const currentOpts = { ...opts };

    cleanupAndClose();

    if (kind === 'dictionary') {
      if (typeof onNavigateDictionary === 'function') {
        onNavigateDictionary({
          modulePath: modPath,
          word: item.word || item.refLabel || '',
          query: currentQuery,
          searchOptions: currentOpts
        });
      }
      return;
    }

    if (kind === 'commentary') {
      if (typeof onNavigateCommentary === 'function') {
        onNavigateCommentary({
          modulePath: modPath,
          book: item.book,
          chapter: item.chapter,
          verse: item.verse || (item.fromVerse > 0 ? item.fromVerse : 1),
          fromVerse: item.fromVerse || 0,
          toVerse: item.toVerse || 0,
          scopeKind: item.scopeKind || 'verse'
        });
      } else if (typeof onNavigateVerse === 'function') {
        onNavigateVerse({
          modulePath: '',
          book: item.book,
          chapter: item.chapter > 0 ? item.chapter : 1,
          verse: item.verse || 1
        });
      }
      return;
    }

    if (typeof onNavigateVerse === 'function') {
      onNavigateVerse({
        modulePath: modPath,
        book: item.book,
        chapter: item.chapter,
        verse: item.verse
      });
    }
  }

  function moveFocus(delta) {
    const filtered = getFilteredItems();
    if (!filtered.length) return;

    const next = Math.max(0, Math.min(filtered.length - 1, focusedIdx + delta));
    if (next === focusedIdx) return;
    focusedIdx = next;

    while (renderedCount <= focusedIdx && renderedCount < filtered.length) {
      renderResults({ resetList: false });
    }

    const listEl = document.getElementById('ms-results-list');
    if (listEl) {
      listEl.querySelectorAll('.ms-result-row.is-focused').forEach((el) => el.classList.remove('is-focused'));
      const rowEl = listEl.querySelector(`.ms-result-row[data-ms-row-idx="${focusedIdx}"]`);
      if (rowEl) {
        rowEl.classList.add('is-focused');
        rowEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
    syncSelectionBar();
  }

  function bindResultsListEvents() {
    const listEl = document.getElementById('ms-results-list');
    if (!listEl) return;

    listEl.addEventListener('click', (ev) => {
      const row = ev.target.closest('[data-ms-row-idx]');
      if (!row) return;
      const idx = Number(row.getAttribute('data-ms-row-idx'));
      const filtered = getFilteredItems();
      const item = filtered[idx];
      if (!item) return;

      focusedIdx = idx;

      if (selectionMode) {
        const key = getItemKey(item);
        if (checkedKeys.has(key)) checkedKeys.delete(key);
        else checkedKeys.add(key);

        const isChecked = checkedKeys.has(key);
        row.classList.toggle('is-checked', isChecked);
        const chk = row.querySelector('.ms-row-check');
        if (chk) chk.checked = isChecked;

        listEl.querySelectorAll('.ms-result-row.is-focused').forEach((el) => el.classList.remove('is-focused'));
        row.classList.add('is-focused');
        syncSelectionBar();
        return;
      }

      openItem(item);
    });
  }

  function updateOpts(partial, { reRenderPanel = false } = {}) {
    const next = normalizeOptionsForKind(activeKind, { ...opts, ...partial });
    opts = syncScopeBooks(next, curAppState.book);
    saveUnifiedSearchOptions(activeKind, opts);
    if (reRenderPanel) {
      renderFiltersPanel();
    } else {
      renderActiveSummaryBar();
      syncUnifiedTopbar();
    }
  }

  function bindFilterEvents(panel) {
    if (!panel) return;

    panel.querySelector('#ms-sel-module')?.addEventListener('change', (ev) => {
      targetVal = ev.target.value;
      const titleEl = document.getElementById('ms-header-title');
      if (titleEl) {
        titleEl.textContent = getHeaderTitleForSearch(activeKind, targetVal, getKindModules(), getKindActiveModule());
      }
      persistSessionSnapshot();
      syncUnifiedTopbar();
    });

    panel.querySelector('#ms-sel-scope')?.addEventListener('change', (ev) => {
      updateOpts({ scope: ev.target.value }, { reRenderPanel: true });
    });

    panel.querySelector('#ms-sel-from')?.addEventListener('change', (ev) => {
      const nextFrom = Number(ev.target.value) || 1;
      const nextTo = Math.max(nextFrom, opts.toBook || 66);
      updateOpts({ scope: 'custom', fromBook: nextFrom, toBook: nextTo }, { reRenderPanel: true });
    });

    panel.querySelector('#ms-sel-to')?.addEventListener('change', (ev) => {
      const nextTo = Number(ev.target.value) || 66;
      const nextFrom = Math.min(opts.fromBook || 1, nextTo);
      updateOpts({ scope: 'custom', fromBook: nextFrom, toBook: nextTo }, { reRenderPanel: true });
    });

    panel.querySelector('#ms-sel-target')?.addEventListener('change', (ev) => {
      updateOpts({ targetField: ev.target.value }, { reRenderPanel: activeKind === 'dictionary' });
    });

    panel.querySelector('#ms-input-limit')?.addEventListener('change', (ev) => {
      const meta = SEARCH_KIND_META[activeKind];
      const val = Math.trunc(Number(ev.target.value));
      const clamped = Number.isFinite(val) && val >= 1 ? Math.min(val, meta.maxLimit) : meta.maxLimit;
      updateOpts({ limit: clamped }, { reRenderPanel: false });
      ev.target.value = String(opts.limit);
      if (!searchResult && !isSearching) {
        renderResults({ resetList: true });
      }
    });

    panel.querySelector('#ms-sel-type')?.addEventListener('change', (ev) => {
      updateOpts({ searchType: ev.target.value }, { reRenderPanel: false });
    });

    panel.querySelector('#ms-sel-interval')?.addEventListener('change', (ev) => {
      updateOpts({ intervalType: ev.target.value }, { reRenderPanel: false });
    });

    panel.querySelector('#ms-sel-block')?.addEventListener('change', (ev) => {
      updateOpts({ blockFilter: ev.target.value }, { reRenderPanel: false });
    });

    panel.querySelector('#ms-chk-regex')?.addEventListener('change', (ev) => {
      updateOpts({ useRegex: Boolean(ev.target.checked) }, { reRenderPanel: false });
    });

    panel.querySelector('#ms-chk-accent')?.addEventListener('change', (ev) => {
      updateOpts({ accentSensitive: Boolean(ev.target.checked) }, { reRenderPanel: false });
    });

    panel.querySelector('#ms-chk-case')?.addEventListener('change', (ev) => {
      updateOpts({ caseSensitive: Boolean(ev.target.checked) }, { reRenderPanel: false });
    });

    panel.querySelector('#ms-chk-alt')?.addEventListener('change', (ev) => {
      updateOpts({ searchAltWords: Boolean(ev.target.checked) }, { reRenderPanel: false });
    });
  }

  function renderShell() {
    const meta = SEARCH_KIND_META[activeKind];

    root.innerHTML = `
      <div class="ms-search-backdrop" id="ms-search-backdrop" role="dialog" aria-modal="${docked ? 'false' : 'true'}" aria-label="Busca Global" data-bref-skip="1">
        <header class="ms-search-header${docked ? ' hidden' : ''}">
          <div class="ms-header-left">
            <button type="button" class="ms-header-btn" id="ms-btn-close" aria-label="Fechar pesquisa" title="Voltar">
              ${renderUiIcon('chevronLeft', { size: 18 })}
            </button>
            <h1 class="ms-header-title" id="ms-header-title">${escapeHtml(getHeaderTitleForSearch(activeKind, targetVal, getKindModules(), getKindActiveModule()))}</h1>
          </div>
          <div class="ms-header-actions">
            <button type="button" class="ms-header-btn" id="ms-btn-menu" aria-label="Mais opções" title="Opções da pesquisa">
              ${renderUiIcon('more', { size: 16 })}
            </button>
          </div>
        </header>

        <div class="ms-kind-tabs${docked ? ' hidden' : ''}" id="ms-kind-tabs" role="tablist" aria-label="Escolher onde pesquisar"></div>

        <form class="ms-query-bar" id="ms-query-form">
          <div class="ms-input-wrap" id="ms-input-wrap">
            <input
              type="search"
              class="ms-line-input"
              id="ms-query-input"
              value="${escapeHtml(queryText)}"
              placeholder="${escapeHtml(meta.placeholder)}"
              autocomplete="off"
              autocorrect="off"
              spellcheck="false"
            />
            <button type="button" class="ms-clear-x${queryText.length ? '' : ' hidden'}" id="ms-btn-clear-q" aria-label="Limpar texto">&times;</button>
            <div class="ms-history-dropdown hidden" id="ms-history-dropdown" role="listbox" aria-label="Histórico de pesquisas"></div>
          </div>
          <div class="ms-query-actions">
            <button type="button" class="ms-filter-toggle-btn${!filtersCollapsed ? ' is-active' : ''}${docked ? ' hidden' : ''}" id="ms-btn-collapse" aria-label="Mostrar ou ocultar filtros">
              ${renderUiIcon('settings', { size: 15 })}
              <span>Filtros</span>
              <span class="ms-filter-count-dot hidden" id="ms-filter-count-dot">0</span>
            </button>
            <button type="submit" class="ms-run-btn" id="ms-btn-run" aria-label="Executar pesquisa">
              ${renderUiIcon('search', { size: 16 })}
              <span>Pesquisar</span>
            </button>
          </div>
        </form>

        <div class="ms-active-summary-bar hidden" id="ms-active-summary-bar"></div>
        <section class="ms-filters-panel${(docked || filtersCollapsed) ? ' hidden' : ''}" id="ms-filters-panel"></section>
        <section class="ms-aux-drawer hidden" id="ms-aux-drawer"></section>
        <div class="ms-book-bar hidden" id="ms-book-bar"></div>

        <main class="ms-results-scroll" id="ms-results-scroll">
          <div id="ms-results-container"></div>
        </main>

        <footer class="ms-selection-bar hidden" id="ms-selection-bar"></footer>
        <div id="us-menu-host" data-bref-skip="1" data-ai-no-translate="1"></div>
      </div>
    `;

    root.classList.add('is-open');
    root.classList.toggle('is-ws-docked', Boolean(docked));
    root.setAttribute('aria-hidden', 'false');
    bindShellEvents();
  }

  function bindShellEvents() {
    document.getElementById('ms-btn-close')?.addEventListener('click', cleanupAndClose);

    document.getElementById('ms-btn-menu')?.addEventListener('click', () => {
      auxDrawerMode = auxDrawerMode === 'menu' ? '' : 'menu';
      renderAuxDrawer();
    });

    document.getElementById('ms-btn-collapse')?.addEventListener('click', () => {
      filtersCollapsed = !filtersCollapsed;
      persistSessionSnapshot();
      renderFiltersPanel();
    });

    const qInput = document.getElementById('ms-query-input');
    const clearX = document.getElementById('ms-btn-clear-q');

    const openHistoryIfEmpty = () => {
      if (!String(queryText || '').trim()) {
        historyOpen = true;
        renderHistoryDropdown();
      }
    };

    qInput?.addEventListener('focus', openHistoryIfEmpty);
    qInput?.addEventListener('click', openHistoryIfEmpty);

    qInput?.addEventListener('input', () => {
      queryText = qInput.value || '';
      clearX?.classList.toggle('hidden', !queryText.length);
      historyOpen = !queryText.trim();
      renderHistoryDropdown();
      persistSessionSnapshot();
    });

    clearX?.addEventListener('click', () => {
      queryText = '';
      if (qInput) {
        qInput.value = '';
        qInput.focus();
      }
      clearX.classList.add('hidden');
      historyOpen = true;
      renderHistoryDropdown();
      persistSessionSnapshot();
    });

    document.getElementById('ms-query-form')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (qInput) queryText = qInput.value || '';
      historyOpen = false;
      renderHistoryDropdown();
      auxDrawerMode = '';
      renderAuxDrawer();
      closeTopMenus();
      runSearch();
    });

    const scrollEl = document.getElementById('ms-results-scroll');
    scrollEl?.addEventListener('scroll', () => {
      if (!isSearching && searchResult) {
        persistSessionSnapshot();
        const filtered = getFilteredItems();
        if (renderedCount < filtered.length) {
          const rem = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
          if (rem < 260) {
            renderResults({ resetList: false });
          }
        }
      }
    }, { passive: true });
  }

  async function runSearch({ preserveFiltersAndScroll = false } = {}) {
    const clean = String(queryText || '').trim();
    if (!clean) {
      historyOpen = true;
      renderHistoryDropdown();
      eventBus.emit(EVENTS.TOAST, 'Digite uma palavra, frase ou código Strong.');
      return;
    }

    const searchKind = activeKind;
    const mods = getKindModules();
    const meta = SEARCH_KIND_META[searchKind];
    if (!mods.length) {
      renderResults({ resetList: true });
      return;
    }

    const limInput = document.getElementById('ms-input-limit');
    if (limInput) {
      const v = Math.trunc(Number(limInput.value));
      if (Number.isFinite(v) && v >= 1) {
        opts = syncScopeBooks(
          normalizeOptionsForKind(activeKind, { ...opts, limit: Math.min(v, meta.maxLimit) }),
          curAppState.book
        );
        saveUnifiedSearchOptions(activeKind, opts);
      }
    }

    abortOngoing();
    const controller = new AbortController();
    activeController = controller;

    if (!preserveFiltersAndScroll) {
      selectedGroupVal = '';
      refineQuery = '';
      pendingRestoreScroll = 0;
    }
    historyOpen = false;
    renderHistoryDropdown();
    selectionMode = false;
    checkedKeys.clear();
    focusedIdx = -1;
    errorText = '';
    isSearching = true;
    pushUnifiedHistory(searchKind, clean);

    const isAll = targetVal === ALL_MODULES_VALUE;
    const isFav = targetVal === FAV_MODULES_VALUE;
    const chosenMod = getSelectedModuleObj();
    const chosenLabel = getPreferredLabelForModule(chosenMod, meta.singular);
    const activeMod = getKindActiveModule();

    if (isFav && !mods.some((m) => m.isFavorite)) {
      isSearching = false;
      searchResult = { kind: searchKind, items: [], totalOccurrences: 0, byBook: [], byModule: [], truncated: false, searchedCount: 0 };
      statusText = `Nenhum módulo marcado como favorito em ${meta.plural}. Marque estrelas no seletor.`;
      renderGroupBar();
      renderResults({ resetList: true });
      return;
    }

    statusText = isAll
      ? `Pesquisando "${clean}" em ${meta.allLabel.toLowerCase()}...`
      : isFav
        ? `Pesquisando "${clean}" nos favoritos de ${meta.plural}...`
        : `Pesquisando "${clean}" em ${chosenLabel}...`;

    renderGroupBar();
    renderResults({ resetList: true });

    const setProgress = (msg) => {
      if (!isAlive()) {
        controller.abort();
        return;
      }
      const p = document.getElementById('ms-progress-text');
      if (p) p.textContent = msg;
    };

    try {
      let res;

      if (searchKind === 'bible') {
        if (isAll || isFav) {
          res = await searchAcrossBibles(mods, clean, { ...opts, favoritesOnly: isFav }, {
            activePath: activeMod ? activeMod.path : '',
            currentBook: curAppState.book,
            currentChapter: curAppState.chapter,
            perBibleMax: Math.min(80, opts.limit),
            maxTotal: Math.min(opts.limit, 2500),
            concurrency: 4,
            signal: controller.signal,
            onProgress: (done, total, found) => {
              setProgress(`Pesquisando "${clean}" (${done}/${total} Bíblias • ${found} ${Number(found)===1?'versículo':'versículos'})...`);
            }
          });
        } else {
          res = await searchBibleModule(chosenMod, clean, opts, {
            currentBook: curAppState.book,
            currentChapter: curAppState.chapter,
            maxResults: opts.limit,
            signal: controller.signal,
            onProgress: (done, total, found) => {
              const pct = Math.round((done / Math.max(1, total)) * 100);
              setProgress(`Pesquisando "${clean}" em ${chosenLabel} (${pct}% • ${found} ${Number(found)===1?'versículo':'versículos'})...`);
            }
          });
        }
      } else if (searchKind === 'commentary') {
        if (isAll || isFav) {
          res = await searchAcrossCommentaries(mods, clean, { ...opts, favoritesOnly: isFav }, {
            activePath: activeMod ? activeMod.path : '',
            currentBook: curAppState.book,
            currentChapter: curAppState.chapter,
            perCmtMax: Math.min(60, opts.limit),
            maxTotal: Math.min(opts.limit, 2000),
            concurrency: 4,
            signal: controller.signal,
            onProgress: (done, total, found) => {
              setProgress(`Pesquisando "${clean}" (${done}/${total} Comentários • ${found} ${Number(found)===1?'bloco':'blocos'})...`);
            }
          });
        } else {
          res = await searchCommentaryModule(chosenMod, clean, opts, {
            currentBook: curAppState.book,
            currentChapter: curAppState.chapter,
            maxResults: opts.limit,
            signal: controller.signal,
            onProgress: (done, total, found) => {
              setProgress(`Pesquisando "${clean}" em ${chosenLabel} (${done}/${total} • ${found} ${Number(found)===1?'bloco':'blocos'})...`);
            }
          });
        }
      } else {
        if (isAll || isFav) {
          res = await searchAcrossDictionariesUnified(mods, clean, { ...opts, favoritesOnly: isFav }, {
            activePath: activeMod ? activeMod.path : '',
            perDictMax: Math.min(15, opts.limit),
            maxTotal: Math.min(opts.limit, 1500),
            concurrency: 4,
            signal: controller.signal,
            onProgress: (done, total, found) => {
              setProgress(`Pesquisando "${clean}" (${done}/${total} Dicionários • ${found} ${Number(found)===1?'verbete':'verbetes'})...`);
            }
          });
        } else {
          res = await searchDictionaryModule(chosenMod, clean, opts, {
            maxResults: opts.limit,
            signal: controller.signal,
            onProgress: (pages, found) => {
              setProgress(`Pesquisando "${clean}" em ${chosenLabel} (lote ${pages} • ${found} ${Number(found)===1?'verbete':'verbetes'})...`);
            }
          });
        }
      }

      // Trocou de tipo (Bíblia/Comentário/Dicionário) com a pesquisa
      // em andamento: o resultado antigo não pousa na aba nova, senão
      // o clique abriria verbete como se fosse versículo (ou o
      // contrário), com conteúdo e barra de áreas diferentes.
      if (controller.signal.aborted || !isAlive() || activeKind !== searchKind) return;

      isSearching = false;
      searchResult = { ...res, kind: searchKind };
      focusedIdx = res.items.length ? 0 : -1;
      statusText = res.items.length
        ? ''
        : `Nenhum resultado encontrado para "${clean}" com os filtros selecionados.`;

      if (!preserveFiltersAndScroll && res.items.length > 0) {
        filtersCollapsed = true;
      }

      persistSessionSnapshot();
      renderFiltersPanel();
      renderGroupBar();
      renderResults({ resetList: true });

      if (!preserveFiltersAndScroll) {
        const scrollEl = document.getElementById('ms-results-scroll');
        if (scrollEl) scrollEl.scrollTop = 0;
      }
    } catch (err) {
      if (controller.signal.aborted || !isAlive()) return;
      const msg = err && err.message ? err.message : 'Erro ao executar pesquisa.';
      appLogger.error('UNIFIED_SEARCH', `Erro ao pesquisar "${clean}" em ${activeKind}: ${msg}`, {
        kind: activeKind,
        targetVal,
        options: opts,
        error: err
      });
      isSearching = false;
      searchResult = null;
      errorText = msg;
      renderGroupBar();
      renderResults({ resetList: true });
    }
  }

  renderShell();
  renderKindTabs();
  renderFiltersPanel();
  renderAuxDrawer();
  renderGroupBar();
  renderResults({ resetList: true });
  syncUnifiedTopbar();
  persistSessionSnapshot();

  if (autoRun && queryText.trim()) {
    runSearch();
  } else if (initialLoaded.shouldAutoRestoreRun) {
    runSearch({ preserveFiltersAndScroll: true });
  } else if (!initialLoaded.canReuse && !docked) {
    window.requestAnimationFrame(() => {
      document.getElementById('ms-query-input')?.focus();
    });
  }
}

// Alias mantido para compatibilidade direta com importações existentes
export const openBibleSearchModal = openUnifiedSearchModal;

// FIM bible-search-modal.js

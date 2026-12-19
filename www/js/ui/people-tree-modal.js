import { getBookName, formatReference } from '../core/canon.js';
import { appLogger } from '../core/logger.js';
import { registerMenuCloser } from './menu-coordinator.js';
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
  ensureTheographicPeopleLoaded,
  getPeopleForVerse,
  getPersonFamilyContext,
  searchPeople,
  getAllDatedPeople,
  getAllPeopleGroups,
  getPeopleGroupCategories,
  getGroupDetailContext,
  isPeopleDbLoaded,
  getPeopleDatasetInfo
} from '../formats/people-service.js';
import { listEvents } from '../formats/events-service.js';
import { getSpeakerQuotationsForPerson } from '../formats/macula-service.js';
import {
  ensurePeopleTopbarMenuStyles,
  closePeopleDropdown,
  openPeoplePrimaryDropdown,
  openPeopleTreeSearchDropdown,
  openPeopleGroupsSelectorDropdown,
  openPeopleTimelineFilterDropdown,
  syncPeopleTimelineDropdownUi
} from './people-tree-topbar.js';
import { SHORT_BOOK_ABBR, INITIAL_VERSES_LIMIT, INITIAL_GROUP_MEMBERS_LIMIT, MAX_HUMAN_LIFESPAN, VALID_PEOPLE_MODES, TIMELINE_ERA_SHORT, escapeHtml, normalizeAscii, formatCompactRef, formatGenderLabel, getGenderAccent, formatYearOnly, getValidAgeYears, getPersonDisplayName, getTimelinePersonLabel, hasBothValidLifeYears, personHasAnyTimelineDate, getPersonLifeSpanYears, arePeopleContemporaries, formatPersonSubtitle, buildPlaceButtonHtml } from './people-formatters.js';
import { createPeopleFamilyView } from './people-family-view.js';

 // Matusalém (Gênesis 5:27)
let activeOverlay = null;
let activeCleanup = null;

export function ensurePeopleStyles() {
  if (typeof document === 'undefined') return;
  if (!document.getElementById('people-tree-stylesheet')) {
    const link = document.createElement('link');
    link.id = 'people-tree-stylesheet';
    link.rel = 'stylesheet';
    link.href = 'css/people-tree.css';
    document.head.appendChild(link);
  }
  ensurePeopleTopbarMenuStyles();
}

export function closePeopleTreeModal() {
  if (typeof activeCleanup === 'function') {
    try {
      activeCleanup();
    } catch (err) {
      // Ignora erro na limpeza
    }
    activeCleanup = null;
  }
  if (activeOverlay) {
    activeOverlay.remove();
    activeOverlay = null;
  }
}

export async function openPeopleTreeModal({
  book = 0,
  chapter = 0,
  verse = 0,
  peopleList = [],
  initialPersonId = 0,
  initialMode = '',
  initialGroupIndex = -1,
  docked = false,
  restoreMemory = false,
  onNavigateBible = () => {},
  onLookupDictionary = () => {},
  onOpenPlace = () => {},
  onOpenSources = () => {}
} = {}) {
  ensurePeopleStyles();
  closePeopleTreeModal();

  const versePeople = Array.isArray(peopleList) ? peopleList.slice() : [];
  const verseRefLabel = book > 0 && chapter > 0
    ? formatReference(book, chapter, verse > 0 ? verse : 0)
    : '';

  const parsedGroupIdx =
    initialGroupIndex !== undefined && initialGroupIndex !== null && initialGroupIndex !== ''
      ? Number(initialGroupIndex)
      : -1;
  const hasExplicitGroup = Number.isInteger(parsedGroupIdx) && parsedGroupIdx >= 0;
  const hasExplicitMode = VALID_PEOPLE_MODES.has(initialMode);
  const hasExplicitTarget = Boolean(
    Number(initialPersonId) > 0 ||
    versePeople.length > 0 ||
    hasExplicitGroup ||
    hasExplicitMode
  );

  const savedMem = (restoreMemory && !hasExplicitTarget) ? getWorkspaceState('people') : null;

  const startPersonId = hasExplicitTarget
    ? (Number(initialPersonId) || (versePeople[0] ? Number(versePeople[0].id) : 0))
    : (savedMem ? Number(savedMem.personId) || 0 : 0);

  const savedGroupIdx = savedMem && Number.isInteger(Number(savedMem.groupIndex))
    ? Number(savedMem.groupIndex)
    : -1;
  const startGroupIdx = hasExplicitTarget
    ? (hasExplicitGroup ? parsedGroupIdx : -1)
    : savedGroupIdx;

  let resolvedInitialMode = 'search';
  if (savedMem && VALID_PEOPLE_MODES.has(savedMem.mode)) {
    resolvedInitialMode = savedMem.mode === 'family' && startPersonId <= 0
      ? 'search'
      : savedMem.mode;
  } else if (hasExplicitMode) {
    resolvedInitialMode = initialMode === 'family' && startPersonId <= 0
      ? 'search'
      : initialMode;
  } else if (startGroupIdx >= 0) {
    resolvedInitialMode = 'groups';
  } else if (startPersonId > 0) {
    resolvedInitialMode = 'family';
  }

  let pendingRestoreScroll = savedMem ? (Number(savedMem.scrollTop) || 0) : 0;

  const state = {
    viewMode: resolvedInitialMode,
    activePersonId: startPersonId,
    familyContext: null,
    speakerContext: null,
    speakerBookFilter: 0,
    speakerShowLimit: 60,
    detailTab: 'family',
    showAllAlsoCalled: false,
    history: [],
    searchQuery: savedMem && typeof savedMem.searchQuery === 'string' ? savedMem.searchQuery : '',
    searchSort: savedMem && typeof savedMem.searchSort === 'string' ? savedMem.searchSort : 'mentions',
    selectedGroupIdx: savedMem && Number.isFinite(Number(savedMem.selectedGroupIdx))
      ? Number(savedMem.selectedGroupIdx)
      : -1,
    filterGender: savedMem && typeof savedMem.filterGender === 'string' ? savedMem.filterGender : '',
    filterProper: savedMem && typeof savedMem.filterProper === 'string' ? savedMem.filterProper : 'all',
    searchResults: [],
    searchBuilt: false,
    timelineEra: savedMem && typeof savedMem.timelineEra === 'string' ? savedMem.timelineEra : 'all',
    timelineCompleteness: savedMem && savedMem.timelineCompleteness === 'both' ? 'both' : 'all',
    timelineSort: savedMem && typeof savedMem.timelineSort === 'string' ? savedMem.timelineSort : 'chronological',
    timelineOnlyContemp: false,
    timelineQuery: savedMem && typeof savedMem.timelineQuery === 'string' ? savedMem.timelineQuery : '',
    timelineBuilt: false,
    timelinePeopleCache: null,
    timelineStats: {
      totalInEra: 0,
      totalBothInEra: 0,
      summaryText: ''
    },
    selectedBookFilter: 0,
    showAllVerses: false,
    // Estado da aba Grupos
    activeGroupIndex: startGroupIdx,
    groupDetailContext: null,
    groupRelatedEvents: [],
    groupCategoryFilter: savedMem && typeof savedMem.groupCategory === 'string' ? savedMem.groupCategory : 'all',
    groupSearchQuery: savedMem && typeof savedMem.groupQuery === 'string' ? savedMem.groupQuery : '',
    groupSort: savedMem && typeof savedMem.groupSort === 'string' ? savedMem.groupSort : 'members',
    hideEmptyGroups: Boolean(savedMem && savedMem.hideEmptyGroups),
    groupBookFilter: 0,
    showAllGroupMembers: false,
    showAllGroupVerses: false,
    activeTopMenu: '', // '' | 'view' | 'secondary'
    loadSeq: 0
  };

  // Host das vistas extraídas de Pessoas (lote A25e): getters/setters
  // sobre as mesmas variáveis e ajudantes por referência; família,
  // grupos, busca e linha do tempo em módulos próprios.
  const peopleHost = {
    get resolvedInitialMode() { return resolvedInitialMode; }, set resolvedInitialMode(v) { resolvedInitialMode = v; },
    get pendingRestoreScroll() { return pendingRestoreScroll; }, set pendingRestoreScroll(v) { pendingRestoreScroll = v; },
    get searchDebounce() { return searchDebounce; }, set searchDebounce(v) { searchDebounce = v; },
    get versePeople() { return versePeople; },
    get verseRefLabel() { return verseRefLabel; },
    get parsedGroupIdx() { return parsedGroupIdx; },
    get hasExplicitGroup() { return hasExplicitGroup; },
    get hasExplicitMode() { return hasExplicitMode; },
    get hasExplicitTarget() { return hasExplicitTarget; },
    get savedMem() { return savedMem; },
    get startPersonId() { return startPersonId; },
    get savedGroupIdx() { return savedGroupIdx; },
    get startGroupIdx() { return startGroupIdx; },
    get state() { return state; },
    get overlay() { return overlay; },
    get titleEl() { return titleEl; },
    get subEl() { return subEl; },
    get verseBarEl() { return verseBarEl; },
    get bodyEl() { return bodyEl; },
    get backFabEl() { return backFabEl; },
    get menuHostEl() { return menuHostEl; },
    get onKeyDown() { return onKeyDown; },
    get book() { return book; },
    get chapter() { return chapter; },
    get verse() { return verse; },
    get peopleList() { return peopleList; },
    get initialPersonId() { return initialPersonId; },
    get initialMode() { return initialMode; },
    get initialGroupIndex() { return initialGroupIndex; },
    get docked() { return docked; },
    get restoreMemory() { return restoreMemory; },
    get onNavigateBible() { return onNavigateBible; },
    get onLookupDictionary() { return onLookupDictionary; },
    get onOpenPlace() { return onOpenPlace; },
    get onOpenSources() { return onOpenSources; },
    persistPeopleState,
    hasAnySearchFilter,
    hasTimelineFilter,
    hasGroupIndexFilter,
    closeTopMenus,
    getPrimaryBoxLabel,
    getSecondaryBoxLabel,
    getSecondaryBoxTitle,
    hasSecondaryBoxDot,
    switchPeopleViewMode,
    togglePrimaryViewDropdown,
    toggleSecondaryDropdown,
    syncUnifiedTopbar,
    applyPendingScrollIfAny,
    syncModeButtons,
    renderVerseBar,
    updateHeader,
    openGroupDetail,
    renderGroupDetailView,
    renderGroupsIndexView,
    getTimelineFocusPerson,
    getTimelineBounds,
    formatTimelineYearAxisLabel,
    updateTimelineChart,
    renderTimelineView,
    syncSearchFilterControls,
    runSearchAndRender,
    renderSearchView,
    bindPersonAndVerseClicks,
    renderCurrentView,
    selectPerson,
    get activeOverlay() { return activeOverlay; }, set activeOverlay(v) { activeOverlay = v; },
    get activeCleanup() { return activeCleanup; }, set activeCleanup(v) { activeCleanup = v; },
    get ensurePeopleStyles() { return ensurePeopleStyles; },
    get closePeopleTreeModal() { return closePeopleTreeModal; },
    get openPeopleTreeModal() { return openPeopleTreeModal; },
    buildPersonCardHtml: (...args) => buildPersonCardHtml(...args),
    buildBookDistSectionHtml: (...args) => buildBookDistSectionHtml(...args),
    buildLineageTreeHtml: (...args) => buildLineageTreeHtml(...args),
    renderFamilyView: (...args) => renderFamilyView(...args),
  };
  const peopleFamilyView = createPeopleFamilyView(peopleHost);
  const { buildPersonCardHtml, buildBookDistSectionHtml, buildLineageTreeHtml, renderFamilyView } = peopleFamilyView;

  function persistPeopleState(extra = {}) {
    patchWorkspaceState('people', {
      mode: state.viewMode,
      personId: state.activePersonId,
      groupIndex: state.activeGroupIndex,
      groupCategory: state.groupCategoryFilter,
      groupQuery: state.groupSearchQuery,
      groupSort: state.groupSort,
      hideEmptyGroups: state.hideEmptyGroups,
      searchQuery: state.searchQuery,
      searchSort: state.searchSort,
      selectedGroupIdx: state.selectedGroupIdx,
      filterGender: state.filterGender,
      filterProper: state.filterProper,
      timelineEra: state.timelineEra,
      timelineCompleteness: state.timelineCompleteness,
      timelineSort: state.timelineSort,
      timelineQuery: state.timelineQuery,
      ...extra
    });
  }

  const overlay = document.createElement('div');
  overlay.className = docked ? 'pt-overlay ws-docked-overlay' : 'pt-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', docked ? 'false' : 'true');
  overlay.setAttribute('data-bref-skip', '1');

  overlay.innerHTML = `
    <div class="pt-modal">
      <header class="pt-header${docked ? ' hidden' : ''}">
        <button type="button" class="pt-icon-btn" id="pt-btn-close" aria-label="Fechar" title="Fechar">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
          </svg>
        </button>
        <div class="pt-title-wrap">
          <span class="pt-title" id="pt-header-title">Personagens</span>
          <span class="pt-subtitle" id="pt-header-sub">${escapeHtml(verseRefLabel || 'Personagens, genealogia e grupos bíblicos')}</span>
        </div>
        <div class="pt-mode-switch" role="tablist" aria-label="Modo de visualização">
          <button type="button" class="pt-mode-btn${state.viewMode === 'family' ? ' is-active' : ''}" data-pt-mode="family">Árvore</button>
          <button type="button" class="pt-mode-btn${state.viewMode === 'groups' ? ' is-active' : ''}" data-pt-mode="groups">Grupos</button>
          <button type="button" class="pt-mode-btn${state.viewMode === 'timeline' ? ' is-active' : ''}" data-pt-mode="timeline">Tempo</button>
          <button type="button" class="pt-mode-btn${state.viewMode === 'search' ? ' is-active' : ''}" data-pt-mode="search">Buscar</button>
          <button type="button" class="pt-mode-btn" id="pt-btn-rede-pessoas" title="Rede de Pessoas no Estúdio Visual">Rede</button>
        </div>
      </header>

      <div class="pt-verse-bar${versePeople.length ? '' : ' hidden'}" id="pt-verse-bar"></div>
      <div class="pt-body" id="pt-body">
        <div class="pt-empty-card"><p>Carregando personagens e genealogia...</p></div>
      </div>

      <button type="button" class="pt-back-fab" id="pt-back-fab" title="Voltar" aria-label="Voltar">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/>
        </svg>
      </button>
    </div>
    <div id="pt-menu-host" data-bref-skip="1" data-ai-no-translate="1"></div>
  `;

  document.body.appendChild(overlay);
  activeOverlay = overlay;

  const titleEl = overlay.querySelector('#pt-header-title');
  const subEl = overlay.querySelector('#pt-header-sub');
  const verseBarEl = overlay.querySelector('#pt-verse-bar');
  const bodyEl = overlay.querySelector('#pt-body');
  const backFabEl = overlay.querySelector('#pt-back-fab');
  const menuHostEl = overlay.querySelector('#pt-menu-host');

  let searchDebounce = null;

  function hasAnySearchFilter() {
    return Boolean(
      state.searchQuery.trim() ||
      state.selectedGroupIdx >= 0 ||
      state.filterGender ||
      state.filterProper !== 'all' ||
      state.searchSort !== 'mentions'
    );
  }

  function hasTimelineFilter() {
    return Boolean(
      state.timelineQuery.trim() ||
      state.timelineEra !== 'all' ||
      state.timelineCompleteness === 'both' ||
      state.timelineSort !== 'chronological' ||
      state.timelineOnlyContemp
    );
  }

  function hasGroupIndexFilter() {
    return Boolean(
      state.groupCategoryFilter !== 'all' ||
      state.groupSearchQuery.trim() ||
      state.groupSort !== 'members' ||
      state.hideEmptyGroups
    );
  }

  function closeTopMenus() {
    state.activeTopMenu = '';
    closePeopleDropdown(menuHostEl);
    syncUnifiedTopbar();
  }

  registerMenuCloser('people', closeTopMenus, () => menuHostEl, { pruneWhenDisconnected: true });

  function getPrimaryBoxLabel() {
    if (state.viewMode === 'family') return 'Árvore';
    if (state.viewMode === 'groups') return 'Grupos';
    if (state.viewMode === 'timeline') return 'Tempo';
    return 'Personagens';
  }

  function getSecondaryBoxLabel() {
    if (state.viewMode === 'groups') {
      if (state.activeGroupIndex >= 0) {
        const gCtx = state.groupDetailContext && state.groupDetailContext.group;
        if (gCtx && gCtx.name) return gCtx.name;
        const found = getAllPeopleGroups().find((g) => Number(g.index) === Number(state.activeGroupIndex));
        if (found) return found.name;
      }
      if (state.groupCategoryFilter !== 'all') {
        const cat = getPeopleGroupCategories().find((c) => c.id === state.groupCategoryFilter);
        if (cat) return `Grupos • ${cat.shortLabel}`;
      }
      return 'Escolher grupo';
    }

    if (state.viewMode === 'timeline') {
      const q = state.timelineQuery.trim();
      if (q) return `Filtro: "${q}"`;
      const bits = [];
      const eraLbl = TIMELINE_ERA_SHORT[state.timelineEra] || 'Todas';
      bits.push(eraLbl === 'Todas' ? 'Todas as épocas' : eraLbl);
      if (state.timelineOnlyContemp) bits.push('Contemporâneos');
      else if (state.timelineCompleteness === 'both') bits.push('Nasc. e morte');
      if (state.timelineSort === 'lifespan') bits.push('Maior idade');
      else if (state.timelineSort === 'mentions') bits.push('Mais citados');
      else if (state.timelineSort === 'name') bits.push('A–Z');
      return bits.join(' • ');
    }

    const q = state.searchQuery.trim();
    if (q) return `Buscar: "${q}"`;
    const bits = ['Buscar'];
    if (state.filterGender === 'M') bits.push('Homens');
    else if (state.filterGender === 'F') bits.push('Mulheres');
    if (state.searchSort === 'name') bits.push('A–Z');
    else if (state.searchSort === 'chronological') bits.push('Época');
    return bits.join(' • ');
  }

  function getSecondaryBoxTitle() {
    if (state.viewMode === 'groups') return 'Escolher, filtrar ou ordenar grupos bíblicos';
    if (state.viewMode === 'timeline') return 'Filtrar e ordenar linha do tempo de personagens';
    return 'Buscar, filtrar ou ordenar personagens';
  }

  function hasSecondaryBoxDot() {
    if (state.viewMode === 'groups') return state.activeGroupIndex >= 0 || hasGroupIndexFilter();
    if (state.viewMode === 'timeline') return hasTimelineFilter();
    return Boolean(state.searchQuery.trim() || state.filterGender || state.searchSort !== 'mentions');
  }

  function switchPeopleViewMode(nextMode) {
    closeTopMenus();
    if (!VALID_PEOPLE_MODES.has(nextMode)) return;
    if (state.viewMode === nextMode) {
      if (nextMode === 'groups' && state.activeGroupIndex >= 0) {
        state.activeGroupIndex = -1;
        state.groupDetailContext = null;
        state.groupRelatedEvents = [];
        persistPeopleState({ scrollTop: 0 });
        syncModeButtons();
        updateHeader();
        renderCurrentView();
      }
      return;
    }
    state.viewMode = nextMode;
    persistPeopleState({ scrollTop: 0 });
    syncModeButtons();
    updateHeader();
    renderCurrentView();
  }

  function togglePrimaryViewDropdown() {
    if (state.activeTopMenu === 'view') {
      closeTopMenus();
      return;
    }
    closeTopMenus();
    state.activeTopMenu = 'view';
    syncUnifiedTopbar();

    const focusPerson = state.familyContext && state.familyContext.person;
    const allGroups = getAllPeopleGroups();
    const treeHint = focusPerson ? getPersonDisplayName(focusPerson) : 'Genealogia';
    const grpHint = (state.activeGroupIndex >= 0 && state.groupDetailContext && state.groupDetailContext.group)
      ? state.groupDetailContext.group.name
      : `${allGroups.length.toLocaleString('pt-BR')} grupos`;
    const timeHint = TIMELINE_ERA_SHORT[state.timelineEra] || 'Cronologia';

    openPeoplePrimaryDropdown({
      hostEl: menuHostEl,
      activeMode: state.viewMode,
      treeHint,
      groupHint: grpHint,
      timeHint,
      onSelectMode: (nextMode) => switchPeopleViewMode(nextMode),
      onClose: () => {
        state.activeTopMenu = '';
        syncUnifiedTopbar();
      }
    });
  }

  function toggleSecondaryDropdown() {
    if (state.activeTopMenu === 'secondary') {
      closeTopMenus();
      return;
    }
    closeTopMenus();
    state.activeTopMenu = 'secondary';
    syncUnifiedTopbar();

    if (state.viewMode === 'groups') {
      const refreshGroupsIfIndex = () => {
        syncUnifiedTopbar();
        if (state.viewMode === 'groups' && state.activeGroupIndex < 0) {
          renderGroupsIndexView();
        }
      };
      openPeopleGroupsSelectorDropdown({
        hostEl: menuHostEl,
        groups: getAllPeopleGroups(),
        categories: getPeopleGroupCategories(),
        activeGroupIndex: state.activeGroupIndex,
        activeCategory: state.groupCategoryFilter,
        groupQuery: state.groupSearchQuery,
        groupSort: state.groupSort,
        hideEmptyGroups: state.hideEmptyGroups,
        onSelectGroup: (chosenIdx) => {
          if (chosenIdx >= 0) {
            openGroupDetail(chosenIdx);
          } else {
            state.activeGroupIndex = -1;
            state.groupDetailContext = null;
            state.groupRelatedEvents = [];
            state.groupBookFilter = 0;
            persistPeopleState({ scrollTop: 0 });
            syncModeButtons();
            updateHeader();
            renderGroupsIndexView();
          }
        },
        onChangeCategory: (cat) => {
          state.groupCategoryFilter = cat || 'all';
          persistPeopleState({ scrollTop: 0 });
          refreshGroupsIfIndex();
        },
        onChangeQuery: (q) => {
          state.groupSearchQuery = q || '';
          persistPeopleState({ scrollTop: 0 });
          refreshGroupsIfIndex();
        },
        onChangeSort: (s) => {
          state.groupSort = s || 'members';
          persistPeopleState({ scrollTop: 0 });
          refreshGroupsIfIndex();
        },
        onToggleHideEmpty: (val) => {
          state.hideEmptyGroups = Boolean(val);
          persistPeopleState({ scrollTop: 0 });
          refreshGroupsIfIndex();
        },
        onClose: () => {
          state.activeTopMenu = '';
          syncUnifiedTopbar();
        }
      });
      return;
    }

    if (state.viewMode === 'timeline') {
      const focusP = getTimelineFocusPerson();
      openPeopleTimelineFilterDropdown({
        hostEl: menuHostEl,
        timelineQuery: state.timelineQuery,
        timelineEra: state.timelineEra,
        timelineCompleteness: state.timelineCompleteness,
        timelineSort: state.timelineSort,
        timelineOnlyContemp: state.timelineOnlyContemp,
        focusPersonName: focusP ? getPersonDisplayName(focusP) : '',
        canFilterContemp: Boolean(focusP && personHasAnyTimelineDate(focusP)),
        totalInEra: state.timelineStats.totalInEra,
        totalBothInEra: state.timelineStats.totalBothInEra,
        summaryText: state.timelineStats.summaryText,
        onChangeQuery: (q) => {
          state.timelineQuery = q;
          const inlineInp = bodyEl && bodyEl.querySelector('#pt-tl-search-input');
          if (inlineInp && inlineInp.value !== q) inlineInp.value = q;
          persistPeopleState({ scrollTop: 0 });
          updateTimelineChart({ scrollToFocus: false });
        },
        onSelectEra: (era) => {
          state.timelineEra = era || 'all';
          persistPeopleState({ scrollTop: 0 });
          updateTimelineChart({ scrollToFocus: false });
          if (bodyEl) bodyEl.scrollTop = 0;
        },
        onSelectCompleteness: (comp) => {
          state.timelineCompleteness = comp === 'both' ? 'both' : 'all';
          persistPeopleState({ scrollTop: 0 });
          updateTimelineChart({ scrollToFocus: false });
          if (bodyEl) bodyEl.scrollTop = 0;
        },
        onSelectSort: (sortKey) => {
          state.timelineSort = sortKey || 'chronological';
          persistPeopleState({ scrollTop: 0 });
          updateTimelineChart({ scrollToFocus: false });
          if (bodyEl) bodyEl.scrollTop = 0;
        },
        onToggleContemp: () => {
          state.timelineOnlyContemp = !state.timelineOnlyContemp;
          updateTimelineChart({ scrollToFocus: false });
          if (bodyEl) bodyEl.scrollTop = 0;
        },
        onClear: () => {
          state.timelineQuery = '';
          state.timelineEra = 'all';
          state.timelineCompleteness = 'all';
          state.timelineSort = 'chronological';
          state.timelineOnlyContemp = false;
          const inlineInp = bodyEl && bodyEl.querySelector('#pt-tl-search-input');
          if (inlineInp) inlineInp.value = '';
          persistPeopleState({ scrollTop: 0 });
          updateTimelineChart({ scrollToFocus: false });
          if (bodyEl) bodyEl.scrollTop = 0;
        },
        onClose: () => {
          state.activeTopMenu = '';
          syncUnifiedTopbar();
        }
      });
      return;
    }

    // Árvore / Buscar
    const syncInlineSearchIfVisible = () => {
      if (state.viewMode === 'search' && state.searchBuilt && bodyEl) {
        const mainInp = bodyEl.querySelector('#pt-search-input');
        if (mainInp && mainInp.value !== state.searchQuery) mainInp.value = state.searchQuery;
        runSearchAndRender();
      }
    };

    openPeopleTreeSearchDropdown({
      hostEl: menuHostEl,
      searchQuery: state.searchQuery,
      filterGender: state.filterGender,
      sortBy: state.searchSort,
      activePersonId: state.activePersonId,
      buildPersonCardHtml,
      runQuery: ({ query, gender, sortBy }) => searchPeople(query, {
        limit: 60,
        groupIndex: -1,
        gender,
        properFilter: 'all',
        sortBy
      }),
      onChangeQuery: (q) => {
        state.searchQuery = q;
        persistPeopleState({ scrollTop: 0 });
        syncUnifiedTopbar();
        syncInlineSearchIfVisible();
      },
      onChangeGender: (g) => {
        state.filterGender = g;
        persistPeopleState({ scrollTop: 0 });
        syncUnifiedTopbar();
        syncInlineSearchIfVisible();
      },
      onChangeSort: (s) => {
        state.searchSort = s || 'mentions';
        persistPeopleState({ scrollTop: 0 });
        syncUnifiedTopbar();
        syncInlineSearchIfVisible();
      },
      onClear: () => {
        state.searchQuery = '';
        state.filterGender = '';
        state.searchSort = 'mentions';
        persistPeopleState({ scrollTop: 0 });
        syncUnifiedTopbar();
        syncInlineSearchIfVisible();
      },
      onSelectPerson: (pid) => {
        selectPerson(pid, { pushHistory: true, switchToFamily: true });
      },
      onOpenFullSearch: () => {
        switchPeopleViewMode('search');
      },
      onClose: () => {
        state.activeTopMenu = '';
        syncUnifiedTopbar();
      }
    });
  }

  function syncUnifiedTopbar() {
    if (!docked || activeOverlay !== overlay) return;
    setWorkspaceTopbarConfig('people', {
      primaryLabel: getPrimaryBoxLabel(),
      primaryTitle: 'Escolher entre Árvore, Grupos e Tempo',
      primaryHasCaret: true,
      primaryActive: state.activeTopMenu === 'view',
      onPrimaryClick: togglePrimaryViewDropdown,
      showPrevNext: false,
      secondaryLabel: getSecondaryBoxLabel(),
      secondaryTitle: getSecondaryBoxTitle(),
      secondaryActive: state.activeTopMenu === 'secondary' || (state.viewMode === 'search'),
      secondaryHasDot: hasSecondaryBoxDot(),
      onSecondaryClick: toggleSecondaryDropdown,
      extraButtons: []
    });
  }

  function applyPendingScrollIfAny() {
    if (!bodyEl || pendingRestoreScroll <= 0) return false;
    const targetTop = pendingRestoreScroll;
    pendingRestoreScroll = 0;
    window.requestAnimationFrame(() => {
      bodyEl.scrollTop = targetTop;
    });
    return true;
  }

  bodyEl?.addEventListener('scroll', () => {
    persistPeopleState({ scrollTop: Math.round(bodyEl.scrollTop) });
  }, { passive: true });

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      if (state.activeTopMenu) {
        closeTopMenus();
        return;
      }
      if (docked) {
        if (state.viewMode === 'groups' && state.activeGroupIndex >= 0) {
          state.activeGroupIndex = -1;
          state.groupDetailContext = null;
          state.groupRelatedEvents = [];
          state.groupBookFilter = 0;
          persistPeopleState({ scrollTop: 0 });
          syncModeButtons();
          updateHeader();
          renderCurrentView();
        } else if (state.history.length > 0) {
          const prevId = state.history.pop();
          selectPerson(prevId, { pushHistory: false, switchToFamily: true });
        }
        return;
      }
      closePeopleTreeModal();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  activeCleanup = () => {
    persistPeopleState({
      scrollTop: bodyEl ? Math.round(bodyEl.scrollTop) : 0
    });
    closePeopleDropdown(menuHostEl);
    if (docked) clearWorkspaceTopbarOwner('people');
    window.removeEventListener('keydown', onKeyDown);
    if (searchDebounce) {
      window.clearTimeout(searchDebounce);
      searchDebounce = null;
    }
  };

  overlay.querySelector('#pt-btn-close')?.addEventListener('click', () => {
    closePeopleTreeModal();
  });

  backFabEl?.addEventListener('click', () => {
    if (state.viewMode === 'groups' && state.activeGroupIndex >= 0) {
      state.activeGroupIndex = -1;
      state.groupDetailContext = null;
      state.groupRelatedEvents = [];
      state.groupBookFilter = 0;
      persistPeopleState({ scrollTop: 0 });
      syncModeButtons();
      updateHeader();
      renderCurrentView();
      return;
    }
    if (state.history.length > 0) {
      const prevId = state.history.pop();
      selectPerson(prevId, { pushHistory: false, switchToFamily: true });
    } else if (state.viewMode !== 'family' && state.activePersonId > 0) {
      state.viewMode = 'family';
      persistPeopleState({ scrollTop: 0 });
      syncModeButtons();
      updateHeader();
      renderCurrentView();
    } else if (!docked) {
      closePeopleTreeModal();
    }
  });

  overlay.querySelector('#pt-btn-rede-pessoas')?.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
      detail: { initialTab: 'rede-pessoas' }
    }));
  });

  overlay.querySelectorAll('[data-pt-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.getAttribute('data-pt-mode');
      if (nextMode) switchPeopleViewMode(nextMode);
    });
  });

  function syncModeButtons() {
    overlay.querySelectorAll('[data-pt-mode]').forEach((btn) => {
      const mode = btn.getAttribute('data-pt-mode');
      btn.classList.toggle('is-active', mode === state.viewMode);
      if (mode === 'family' && !state.activePersonId) {
        btn.style.opacity = '0.55';
      } else {
        btn.style.opacity = '';
      }
    });
    if (backFabEl) {
      const hasGroupBack = state.viewMode === 'groups' && state.activeGroupIndex >= 0;
      const showBack = !docked || hasGroupBack || state.history.length > 0;
      backFabEl.classList.toggle('hidden', !showBack);

      if (hasGroupBack) backFabEl.title = 'Lista de grupos';
      else if (state.history.length > 0) backFabEl.title = 'Personagem anterior';
      else if (state.viewMode !== 'family' && state.activePersonId > 0) backFabEl.title = 'Voltar à ficha';
      else backFabEl.title = 'Fechar';
    }
    syncUnifiedTopbar();
  }

  function renderVerseBar() {
    if (!verseBarEl) return;
    if (!versePeople.length) {
      verseBarEl.classList.add('hidden');
      verseBarEl.innerHTML = '';
      return;
    }

    verseBarEl.classList.remove('hidden');
    verseBarEl.innerHTML = versePeople.map((p) => {
      const isAct = Number(p.id) === Number(state.activePersonId);
      const hint = p.surname || p.disambiguation || (!p.isProperName ? 'anônimo' : '');
      const extraTag = hint
        ? `<span style="opacity:0.72;font-size:11px;">(${escapeHtml(hint)})</span>`
        : '';
      return (
        `<button type="button" class="pt-verse-pill${isAct ? ' is-active' : ''}" data-pt-verse-person="${p.id}">` +
          `<span>${escapeHtml(p.name)}</span>` +
          extraTag +
        '</button>'
      );
    }).join('');
  }

  verseBarEl?.addEventListener('click', (ev) => {
    const pill = ev.target.closest('[data-pt-verse-person]');
    if (!pill) return;
    const pid = Number(pill.getAttribute('data-pt-verse-person'));
    if (pid > 0) {
      selectPerson(pid, { pushHistory: true, switchToFamily: true });
    }
  });

  function updateHeader() {
    const person = state.familyContext && state.familyContext.person;
    if (state.viewMode === 'family' && person) {
      if (titleEl) titleEl.textContent = getPersonDisplayName(person);
      if (subEl) {
        const bits = [];
        if (verseRefLabel) bits.push(verseRefLabel);
        if (person.disambiguation) bits.push(person.disambiguation);
        if (person.isDivine) bits.push('Eterno');
        else if (person.isNonMortal) bits.push('Ser espiritual');
        else if (person.lifespanLabel) bits.push(person.lifespanLabel);
        if (person.verseCount > 0) {
          bits.push(`${person.verseCount} ${person.verseCount === 1 ? 'menção' : 'menções'}`);
        }
        subEl.textContent = bits.join(' • ') || 'Árvore genealógica';
      }
    } else if (state.viewMode === 'groups') {
      const gCtx = state.groupDetailContext;
      if (state.activeGroupIndex >= 0 && gCtx && gCtx.group) {
        if (titleEl) titleEl.textContent = gCtx.group.name;
        if (subEl) {
          const bits = [
            gCtx.group.categoryLabel || 'Grupo bíblico',
            `${gCtx.members.length} ${gCtx.members.length === 1 ? 'membro' : 'membros'}`
          ];
          if (gCtx.totalVerseCount > 0) {
            bits.push(`${gCtx.totalVerseCount} ${gCtx.totalVerseCount === 1 ? 'passagem' : 'passagens'}`);
          }
          subEl.textContent = bits.join(' • ');
        }
      } else {
        const allGroups = getAllPeopleGroups();
        if (titleEl) titleEl.textContent = 'Grupos Bíblicos';
        if (subEl) subEl.textContent = `${allGroups.length} agrupamentos (tribos, apóstolos, profetas, sacerdotes, povos...)`;
      }
    } else if (state.viewMode === 'timeline') {
      if (titleEl) titleEl.textContent = 'Linha do Tempo de Personagens';
      if (subEl) subEl.textContent = 'Faixas de vida por período bíblico (toque para abrir a ficha)';
    } else {
      if (titleEl) titleEl.textContent = 'Personagens';
      if (subEl) {
        const info = getPeopleDatasetInfo();
        const grpCount = info.groupCount || getAllPeopleGroups().length;
        subEl.textContent = verseRefLabel
          ? `${verseRefLabel} • ${info.count || 0} personagens • ${grpCount} grupos`
          : `${info.count || 0} personagens • ${grpCount} grupos`;
      }
    }
    syncUnifiedTopbar();
  }

  async function openGroupDetail(groupIndex) {
    const gIdx = Number(groupIndex);
    if (!Number.isFinite(gIdx) || gIdx < 0) return;

    closeTopMenus();
    const seq = ++state.loadSeq;
    state.viewMode = 'groups';
    state.activeGroupIndex = gIdx;
    state.groupBookFilter = 0;
    state.showAllGroupMembers = false;
    state.showAllGroupVerses = false;
    state.groupRelatedEvents = [];
    persistPeopleState({ scrollTop: 0 });
    syncModeButtons();

    const ctx = await getGroupDetailContext(gIdx);
    if (seq !== state.loadSeq || activeOverlay !== overlay) return;

    state.groupDetailContext = ctx;
    updateHeader();
    renderGroupDetailView({ preserveScroll: false });

    if (ctx && ctx.group) {
      const qTerm = String(ctx.group.originalName || ctx.group.name || '').trim();
      const shortQuery = qTerm.replace(/^(?:the\s+)?(?:tribe\s+of|twelve|12|sons\s+of)\s+/i, '').trim();
      if (shortQuery.length >= 3) {
        listEvents({ query: shortQuery, limit: 12 })
          .then((evs) => {
            if (seq !== state.loadSeq || activeOverlay !== overlay || state.activeGroupIndex !== gIdx) return;
            state.groupRelatedEvents = Array.isArray(evs) ? evs : [];
            if (state.viewMode === 'groups' && state.groupRelatedEvents.length) {
              renderGroupDetailView({ preserveScroll: true });
            }
          })
          .catch(() => {});
      }
    }
  }

  function renderGroupDetailView({ preserveScroll = false } = {}) {
    if (!bodyEl) return;
    state.searchBuilt = false;
    state.timelineBuilt = false;

    const prevScrollTop = preserveScroll ? bodyEl.scrollTop : 0;
    const ctx = state.groupDetailContext;
    if (!ctx || !ctx.group) {
      renderGroupsIndexView();
      return;
    }

    const g = ctx.group;
    const members = Array.isArray(ctx.members) ? ctx.members : [];
    const shownMembers = state.showAllGroupMembers
      ? members
      : members.slice(0, INITIAL_GROUP_MEMBERS_LIMIT);
    const remainingMembers = Math.max(0, members.length - shownMembers.length);

    const bookDistHtml = buildBookDistSectionHtml(ctx.bookCounts, ctx.totalVerseCount, state.groupBookFilter, {
      clearBtnId: 'pt-clear-grp-book-filter',
      rowAttr: 'data-pt-grp-book-filter'
    });

    const allVerses = Array.isArray(ctx.verses) ? ctx.verses : [];
    const firstVerse = allVerses.length ? allVerses[0] : null;
    const filteredVerses = state.groupBookFilter > 0
      ? allVerses.filter(([b]) => Number(b) === Number(state.groupBookFilter))
      : allVerses;
    const visibleVerses = state.showAllGroupVerses
      ? filteredVerses
      : filteredVerses.slice(0, INITIAL_VERSES_LIMIT);
    const remainingVerses = Math.max(0, filteredVerses.length - visibleVerses.length);
    const activeFilterBookName = state.groupBookFilter > 0 ? (getBookName(state.groupBookFilter) || '') : '';

    const versesTitle = activeFilterBookName
      ? `Passagens em ${activeFilterBookName} (${filteredVerses.length.toLocaleString('pt-BR')})`
      : `Passagens relacionadas (${ctx.totalVerseCount > allVerses.length ? `${allVerses.length.toLocaleString('pt-BR')} principais de ${Number(ctx.totalVerseCount).toLocaleString('pt-BR')}` : allVerses.length.toLocaleString('pt-BR')})`;

    const versesHtml = allVerses.length
      ? `
        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">${escapeHtml(versesTitle)}</span>
            ${activeFilterBookName ? '<button type="button" class="pt-mini-btn" id="pt-clear-grp-book-filter-2">Mostrar todos</button>' : ''}
          </div>
          <div class="pt-verses-wrap">
            ${visibleVerses.length
              ? visibleVerses.map(([b, c, v]) => `
                  <button
                    type="button"
                    class="pt-verse-chip"
                    data-pt-nav-book="${b}"
                    data-pt-nav-chap="${c}"
                    data-pt-nav-verse="${v}"
                    title="${escapeHtml(formatReference(b, c, v))}"
                  >${escapeHtml(formatCompactRef(b, c, v))}</button>
                `).join('')
              : '<span class="pt-section-sub">As passagens deste livro estão além da amostra principal.</span>'}
            ${remainingVerses > 0
              ? buildAutoLoadSentinelHtml({ id: 'pt-btn-more-grp-verses', text: `Carregando mais passagens (${remainingVerses.toLocaleString('pt-BR')} restantes)...` })
              : ''}
          </div>
        </section>
      `
      : '';

    const relEvents = Array.isArray(state.groupRelatedEvents) ? state.groupRelatedEvents : [];
    const eventsHtml = relEvents.length
      ? `
        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">Eventos relacionados (${relEvents.length.toLocaleString('pt-BR')})</span>
          </div>
          <div class="pt-group-events-list">
            ${relEvents.map((ev) => {
              const metaBits = [ev.yearLabel, ev.eraShortLabel, ev.firstRangeLabel].filter(Boolean).join(' • ');
              return `
                <div class="pt-group-event-row" style="--ev-era-color:${escapeHtml(ev.eraColor || '#2561a0')};">
                  <div class="pt-group-event-left">
                    <div>
                      <div class="pt-group-event-title">${escapeHtml(ev.title)}</div>
                      ${metaBits ? `<div class="pt-group-event-meta">${escapeHtml(metaBits)}</div>` : ''}
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      `
      : '';

    bodyEl.innerHTML = `
      <div class="pt-family-wrap">
        <section class="pt-section-card pt-focus-card" style="--pt-gender-accent:${escapeHtml(g.categoryColor || '#2f6f9f')};">
          <div class="pt-focus-header">
            <div class="pt-focus-title-group">
              <h2 class="pt-focus-name">${escapeHtml(g.name)}</h2>
            </div>
          </div>

          <div class="pt-quick-bar">
            <div class="pt-quick-group">
              <button type="button" class="pt-quick-btn" id="pt-grp-back-list">&larr; Todos os grupos</button>
            </div>
            ${firstVerse ? `
              <div class="pt-quick-group">
                <button
                  type="button"
                  class="pt-quick-btn pt-quick-btn--primary"
                  data-pt-nav-book="${firstVerse[0]}"
                  data-pt-nav-chap="${firstVerse[1]}"
                  data-pt-nav-verse="${firstVerse[2]}"
                >Abrir ${escapeHtml(formatCompactRef(firstVerse[0], firstVerse[1], firstVerse[2]))}</button>
              </div>
            ` : ''}
          </div>

          <div class="pt-badges-row">
            <span class="pt-meta-badge pt-meta-badge--proper">${escapeHtml(g.categoryLabel || 'Grupo bíblico')}</span>
            <span class="pt-meta-badge pt-meta-badge--mentions">${members.length.toLocaleString('pt-BR')} ${members.length === 1 ? 'membro' : 'membros'}</span>
            ${ctx.totalVerseCount > 0 ? `<span class="pt-meta-badge">${Number(ctx.totalVerseCount).toLocaleString('pt-BR')} ${ctx.totalVerseCount === 1 ? 'passagem' : 'passagens'}</span>` : ''}
          </div>

          ${g.description ? `<p class="pt-group-detail-desc">${escapeHtml(g.description)}</p>` : ''}
        </section>

        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">Membros (${members.length.toLocaleString('pt-BR')})</span>
            <span class="pt-section-sub">Toque em um membro para abrir a árvore</span>
          </div>
          <div class="${shownMembers.length > 1 ? 'pt-rel-grid' : 'pt-rel-list'}">
            ${shownMembers.length
              ? shownMembers.map((m) => buildPersonCardHtml(m)).join('')
              : '<span class="pt-section-sub">Nenhum membro vinculado diretamente na base.</span>'}
          </div>
          ${remainingMembers > 0
            ? buildAutoLoadSentinelHtml({ id: 'pt-btn-more-grp-members', text: `Carregando mais membros (${remainingMembers.toLocaleString('pt-BR')} restantes)...` })
            : ''}
        </section>

        ${bookDistHtml}
        ${versesHtml}
        ${eventsHtml}

        <div class="pt-source-foot">
          Fonte: ${escapeHtml(ctx.sourceAttribution || 'Theographic Bible Metadata (CC BY-SA 4.0)')}
        </div>
      </div>
    `;

    if (preserveScroll) {
      bodyEl.scrollTop = prevScrollTop;
    } else if (!applyPendingScrollIfAny()) {
      bodyEl.scrollTop = 0;
    }

    bodyEl.querySelector('#pt-grp-back-list')?.addEventListener('click', () => {
      state.activeGroupIndex = -1;
      state.groupDetailContext = null;
      state.groupRelatedEvents = [];
      state.groupBookFilter = 0;
      persistPeopleState({ scrollTop: 0 });
      syncModeButtons();
      updateHeader();
      renderGroupsIndexView();
    });

    bindAutoLoadSentinel(bodyEl, '#pt-btn-more-grp-members', () => {
      state.showAllGroupMembers = true;
      renderGroupDetailView({ preserveScroll: true });
    }, { root: bodyEl });

    bindAutoLoadSentinel(bodyEl, '#pt-btn-more-grp-verses', () => {
      state.showAllGroupVerses = true;
      renderGroupDetailView({ preserveScroll: true });
    }, { root: bodyEl });

    bodyEl.querySelectorAll('[data-pt-grp-book-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bId = Number(btn.getAttribute('data-pt-grp-book-filter')) || 0;
        state.groupBookFilter = state.groupBookFilter === bId ? 0 : bId;
        state.showAllGroupVerses = false;
        renderGroupDetailView({ preserveScroll: true });
      });
    });

    const clearGrpBook = () => {
      state.groupBookFilter = 0;
      state.showAllGroupVerses = false;
      renderGroupDetailView({ preserveScroll: true });
    };
    bodyEl.querySelector('#pt-clear-grp-book-filter')?.addEventListener('click', clearGrpBook);
    bodyEl.querySelector('#pt-clear-grp-book-filter-2')?.addEventListener('click', clearGrpBook);

    bindPersonAndVerseClicks(bodyEl);
  }

  function renderGroupsIndexView() {
    if (!bodyEl) return;
    state.searchBuilt = false;
    state.timelineBuilt = false;

    const allGroups = getAllPeopleGroups();
    const categories = getPeopleGroupCategories();

    const filterGroups = () => {
      const q = normalizeAscii(state.groupSearchQuery);
      const list = allGroups.filter((g) => {
        if (state.groupCategoryFilter !== 'all' && g.category !== state.groupCategoryFilter) return false;
        if (state.hideEmptyGroups && !(Number(g.memberCount) > 0)) return false;
        if (!q) return true;
        return normalizeAscii(`${g.name} ${g.originalName} ${g.categoryLabel || ''} ${g.description || ''}`).includes(q);
      });
      list.sort((a, b) => {
        if (state.groupSort === 'verses') {
          return ((Number(b.totalVerseCount) || 0) - (Number(a.totalVerseCount) || 0)) ||
            ((Number(b.memberCount) || 0) - (Number(a.memberCount) || 0)) ||
            a.name.localeCompare(b.name, 'pt');
        }
        if (state.groupSort === 'name') {
          return a.name.localeCompare(b.name, 'pt');
        }
        return ((Number(b.memberCount) || 0) - (Number(a.memberCount) || 0)) ||
          ((Number(b.totalVerseCount) || 0) - (Number(a.totalVerseCount) || 0)) ||
          a.name.localeCompare(b.name, 'pt');
      });
      return list;
    };

    const buildCardsHtml = (list) => {
      if (!list.length) {
        return `
          <div class="pt-empty-card" style="grid-column:1 / -1;">
            <p>Nenhum grupo encontrado para este filtro.</p>
            ${hasGroupIndexFilter() ? '<div style="margin-top:10px;"><button type="button" class="pt-mini-btn" id="pt-grp-empty-clear">Limpar filtros</button></div>' : ''}
          </div>
        `;
      }
      return list.map((g) => {
        const count = Number(g.memberCount) || 0;
        const vCount = Number(g.totalVerseCount) || 0;
        return `
          <button type="button" class="pt-group-card${count === 0 ? ' is-empty' : ''}" data-pt-open-group="${g.index}" style="--pt-cat-color:${escapeHtml(g.categoryColor || '#64748b')};">
            <div class="pt-group-card-top">
              <span class="pt-group-card-title">${escapeHtml(g.name)}</span>
              <span class="pt-person-arrow">&rsaquo;</span>
            </div>
            <div class="pt-group-card-meta">
              <span>${escapeHtml(g.categoryLabel || 'Grupo')}</span>
              <span>•</span>
              <span><strong>${count.toLocaleString('pt-BR')}</strong> ${count === 1 ? 'membro' : 'membros'}</span>
              ${vCount > 0 ? `<span>• ${vCount.toLocaleString('pt-BR')} pass.</span>` : ''}
            </div>
            ${g.description ? `<div class="pt-group-card-desc">${escapeHtml(g.description)}</div>` : ''}
          </button>
        `;
      }).join('');
    };

    const catStripHtml = [
      `<button type="button" class="pt-strip-btn${state.groupCategoryFilter === 'all' ? ' is-active' : ''}" data-pt-gcat="all" style="--pt-cat-color:var(--accent);">Todos (${allGroups.length.toLocaleString('pt-BR')})</button>`,
      ...categories.map((c) => (
        `<button type="button" class="pt-strip-btn${state.groupCategoryFilter === c.id ? ' is-active' : ''}" data-pt-gcat="${escapeHtml(c.id)}" style="--pt-cat-color:${escapeHtml(c.color || '#64748b')};">${escapeHtml(c.shortLabel)} (${(Number(c.count) || 0).toLocaleString('pt-BR')})</button>`
      ))
    ].join('');

    const filtered = filterGroups();
    const emptyCount = allGroups.filter((g) => !(Number(g.memberCount) > 0)).length;

    bodyEl.innerHTML = `
      <div class="pt-groups-wrap">
        <div class="pt-groups-top-controls${docked ? ' hidden' : ''}">
          <div class="pt-search-box">
            <input
              type="search"
              class="pt-search-input"
              id="pt-group-search-input"
              placeholder="Buscar tribo, apóstolos, profetas, sacerdotes, reis, povos..."
              value="${escapeHtml(state.groupSearchQuery)}"
              autocomplete="off"
            />
          </div>
        </div>

        <div class="pt-inline-strip-wrap">
          <div class="pt-inline-strip" id="pt-group-cat-bar" role="tablist" aria-label="Categorias de grupos bíblicos">
            ${catStripHtml}
          </div>
          <div class="pt-inline-meta-row">
            <span class="pt-search-meta" id="pt-group-meta">${filtered.length.toLocaleString('pt-BR')} ${filtered.length === 1 ? 'grupo' : 'grupos'}</span>
            ${emptyCount > 0 ? `
              <button type="button" class="pt-strip-toggle${state.hideEmptyGroups ? ' is-active' : ''}" id="pt-grp-toggle-empty">
                ${state.hideEmptyGroups ? 'Mostrando só com membros' : `Ocultar vazios (${emptyCount.toLocaleString('pt-BR')})`}
              </button>
            ` : ''}
          </div>
        </div>

        <div class="pt-group-list-grid" id="pt-group-list-grid">
          ${buildCardsHtml(filtered)}
        </div>
      </div>
    `;

    if (!applyPendingScrollIfAny()) {
      bodyEl.scrollTop = 0;
    }

    const searchInp = bodyEl.querySelector('#pt-group-search-input');
    const gridEl = bodyEl.querySelector('#pt-group-list-grid');
    const metaEl = bodyEl.querySelector('#pt-group-meta');

    searchInp?.addEventListener('input', () => {
      state.groupSearchQuery = searchInp.value || '';
      persistPeopleState({ scrollTop: 0 });
      syncUnifiedTopbar();
      const next = filterGroups();
      if (metaEl) metaEl.textContent = `${next.length.toLocaleString('pt-BR')} ${next.length === 1 ? 'grupo' : 'grupos'}`;
      if (gridEl) gridEl.innerHTML = buildCardsHtml(next);
    });

    bodyEl.querySelector('#pt-group-cat-bar')?.addEventListener('click', (ev) => {
      const chip = ev.target.closest('[data-pt-gcat]');
      if (!chip) return;
      state.groupCategoryFilter = chip.getAttribute('data-pt-gcat') || 'all';
      persistPeopleState({ scrollTop: 0 });
      syncUnifiedTopbar();
      renderGroupsIndexView();
    });

    bodyEl.querySelector('#pt-grp-toggle-empty')?.addEventListener('click', () => {
      state.hideEmptyGroups = !state.hideEmptyGroups;
      persistPeopleState({ scrollTop: 0 });
      syncUnifiedTopbar();
      renderGroupsIndexView();
    });

    gridEl?.addEventListener('click', (ev) => {
      if (ev.target.closest('#pt-grp-empty-clear')) {
        state.groupCategoryFilter = 'all';
        state.groupSearchQuery = '';
        state.groupSort = 'members';
        state.hideEmptyGroups = false;
        persistPeopleState({ scrollTop: 0 });
        syncUnifiedTopbar();
        renderGroupsIndexView();
        return;
      }
      const card = ev.target.closest('[data-pt-open-group]');
      if (!card) return;
      const gIdx = Number(card.getAttribute('data-pt-open-group'));
      if (Number.isFinite(gIdx) && gIdx >= 0) {
        openGroupDetail(gIdx);
      }
    });
  }

  function getTimelineFocusPerson() {
    if (state.activePersonId > 0 && Array.isArray(state.timelinePeopleCache)) {
      const found = state.timelinePeopleCache.find((p) => Number(p.id) === Number(state.activePersonId));
      if (found) return found;
    }
    const ctxP = state.familyContext && state.familyContext.person;
    if (ctxP && Number(ctxP.id) === Number(state.activePersonId)) return ctxP;
    return null;
  }

  function getTimelineBounds(eraFilter) {
    if (eraFilter === 'patriarchs') return { start: -4004, end: -1800, label: 'Patriarcas (4004–1800 a.C.)' };
    if (eraFilter === 'exodus_judges') return { start: -1800, end: -1050, label: 'Êxodo e Juízes (1800–1050 a.C.)' };
    if (eraFilter === 'monarchy') return { start: -1050, end: -586, label: 'Reis e Profetas (1050–586 a.C.)' };
    if (eraFilter === 'exile') return { start: -586, end: -5, label: 'Exílio e Retorno (586–5 a.C.)' };
    if (eraFilter === 'nt') return { start: -100, end: 100, label: 'Novo Testamento (100 a.C.–100 d.C.)' };
    return { start: -4004, end: 100, label: 'Toda a cronologia (4004 a.C.–100 d.C.)' };
  }

  function formatTimelineYearAxisLabel(year) {
    const y = Math.round(year);
    if (y === 0) return '1 a.C.';
    return y < 0 ? `${Math.abs(y)} a.C.` : `${y} d.C.`;
  }

  function updateTimelineChart({ scrollToFocus = false } = {}) {
    if (!bodyEl || !Array.isArray(state.timelinePeopleCache)) return;

    const allDated = state.timelinePeopleCache;
    const bounds = getTimelineBounds(state.timelineEra);
    const span = Math.max(1, bounds.end - bounds.start);
    const qNorm = normalizeAscii(state.timelineQuery);
    const qTokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];
    const focusPerson = getTimelineFocusPerson();
    const canContemp = Boolean(focusPerson && personHasAnyTimelineDate(focusPerson));
    if (!canContemp && state.timelineOnlyContemp) {
      state.timelineOnlyContemp = false;
    }

    const nameFreq = new Map();
    for (const p of allDated) {
      if (!p || p.isNonMortal || p.isDivine) continue;
      const key = normalizeAscii(p.name);
      if (key) nameFreq.set(key, (nameFreq.get(key) || 0) + 1);
    }
    const dupNormNames = new Set();
    for (const [k, count] of nameFreq.entries()) {
      if (count > 1) dupNormNames.add(k);
    }

    const eraAndQueryFiltered = allDated.filter((p) => {
      if (!p || p.isNonMortal || p.isDivine) return false;
      const b = p.birthYear !== null ? p.birthYear : p.deathYear;
      const d = p.deathYear !== null ? p.deathYear : p.birthYear;
      if (b === null && d === null) return false;
      const pStart = Math.min(b ?? d, d ?? b);
      const pEnd = Math.max(b ?? d, d ?? b);
      if (!(pEnd >= bounds.start && pStart <= bounds.end)) return false;

      if (qTokens.length) {
        const hay = normalizeAscii(
          `${p.name} ${p.originalName || ''} ${p.surname || ''} ${p.disambiguation || ''} ${p.lifespanLabel || ''}`
        );
        for (const tok of qTokens) {
          if (!hay.includes(tok)) return false;
        }
      }
      return true;
    });

    const totalInEra = eraAndQueryFiltered.length;
    const totalBothInEra = eraAndQueryFiltered.filter(hasBothValidLifeYears).length;

    let filtered = state.timelineCompleteness === 'both'
      ? eraAndQueryFiltered.filter(hasBothValidLifeYears)
      : eraAndQueryFiltered;

    const contempCount = canContemp
      ? filtered.filter((p) => Number(p.id) !== Number(focusPerson.id) && arePeopleContemporaries(focusPerson, p)).length
      : 0;

    if (state.timelineOnlyContemp && canContemp) {
      filtered = filtered.filter((p) => Number(p.id) === Number(focusPerson.id) || arePeopleContemporaries(focusPerson, p));
    }

    filtered = filtered.slice();
    filtered.sort((a, b) => {
      if (state.timelineSort === 'lifespan') {
        const aAge = getValidAgeYears(a) || -1;
        const bAge = getValidAgeYears(b) || -1;
        if (bAge !== aAge) return bAge - aAge;
        return (b.verseCount - a.verseCount) || a.name.localeCompare(b.name, 'pt');
      }
      if (state.timelineSort === 'mentions') {
        if (b.verseCount !== a.verseCount) return b.verseCount - a.verseCount;
        return a.name.localeCompare(b.name, 'pt');
      }
      if (state.timelineSort === 'name') {
        return a.name.localeCompare(b.name, 'pt');
      }
      const aStart = a.birthYear !== null ? a.birthYear : a.deathYear;
      const bStart = b.birthYear !== null ? b.birthYear : b.deathYear;
      if (aStart !== bStart) return aStart - bStart;
      return (b.verseCount - a.verseCount) || a.name.localeCompare(b.name, 'pt');
    });

    const summaryText = `${bounds.label} • ${filtered.length.toLocaleString('pt-BR')} ${filtered.length === 1 ? 'personagem' : 'personagens'}`;
    state.timelineStats = { totalInEra, totalBothInEra, summaryText };

    const ticks = [0, 0.25, 0.5, 0.75, 1].map((frac) => ({
      pct: frac * 100,
      label: formatTimelineYearAxisLabel(bounds.start + span * frac)
    }));

    // Linha vertical de referência para o nascimento do personagem em foco
    let focusGuidePct = null;
    if (canContemp) {
      const fSpan = getPersonLifeSpanYears(focusPerson);
      if (fSpan && fSpan.start >= bounds.start && fSpan.start <= bounds.end) {
        focusGuidePct = Math.max(0, Math.min(100, ((fSpan.start - bounds.start) / span) * 100));
      }
    }

    const rowsHtml = filtered.map((p) => {
      const hasBirth = p.birthYear !== null && Number.isFinite(Number(p.birthYear));
      const hasDeath = p.deathYear !== null && Number.isFinite(Number(p.deathYear));
      const validAge = getValidAgeYears(p);
      const useDeath = hasDeath && (!hasBirth || validAge !== null);

      const rawStart = hasBirth ? Number(p.birthYear) : Number(p.deathYear);
      const rawEnd = useDeath ? Number(p.deathYear) : rawStart;
      const pStart = Math.min(rawStart, rawEnd);
      const pEnd = Math.max(rawStart, rawEnd);

      const leftPct = Math.max(0, Math.min(100, ((pStart - bounds.start) / span) * 100));
      const rightPct = Math.max(0, Math.min(100, ((pEnd - bounds.start) / span) * 100));
      const isPoint = !hasBirth || !useDeath || pStart === pEnd;
      const widthPct = isPoint ? 0 : Math.max(1.5, rightPct - leftPct);

      const barClasses = [
        'pt-tl-bar',
        p.gender === 'F' ? 'pt-tl-bar--female' : '',
        isPoint ? 'pt-tl-bar--point' : ''
      ].filter(Boolean).join(' ');

      const barStyle = isPoint
        ? `left:${leftPct.toFixed(2)}%;`
        : `left:${leftPct.toFixed(2)}%;width:${widthPct.toFixed(2)}%;`;

      const isFocus = Number(p.id) === Number(state.activePersonId);
      const spanTag = validAge ? `${validAge.toLocaleString('pt-BR')}a` : '';
      const displayLabel = getTimelinePersonLabel(p, dupNormNames);

      return `
        <button type="button" class="pt-tl-row${isFocus ? ' is-focus' : ''}" data-pt-open-id="${p.id}" title="${escapeHtml(`${displayLabel} (${p.lifespanLabel || ''})`)}">
          <div class="pt-tl-person-col">
            <span class="pt-tl-name">${escapeHtml(displayLabel)}</span>
            <span class="pt-tl-years">${escapeHtml(p.lifespanLabel || '—')}</span>
          </div>
          <div class="pt-tl-track">
            ${focusGuidePct !== null ? `<span class="pt-tl-focus-guide" style="left:${focusGuidePct.toFixed(2)}%;" aria-hidden="true"></span>` : ''}
            <span class="${barClasses}" style="${barStyle}"></span>
            ${spanTag ? `<span class="pt-tl-span-tag">${escapeHtml(spanTag)}</span>` : ''}
          </div>
        </button>
      `;
    }).join('');

    bodyEl.querySelectorAll('[data-pt-tl-era]').forEach((chip) => {
      chip.classList.toggle('is-active', (chip.getAttribute('data-pt-tl-era') || 'all') === state.timelineEra);
    });
    bodyEl.querySelectorAll('[data-pt-tl-comp]').forEach((chip) => {
      const mode = chip.getAttribute('data-pt-tl-comp') || 'all';
      chip.classList.toggle('is-active', mode === state.timelineCompleteness);
      if (mode === 'all') {
        chip.textContent = `Todos com data (${totalInEra.toLocaleString('pt-BR')})`;
      } else if (mode === 'both') {
        chip.textContent = `Nascimento e morte (${totalBothInEra.toLocaleString('pt-BR')})`;
      }
    });

    const summaryEl = bodyEl.querySelector('#pt-tl-summary');
    if (summaryEl) {
      summaryEl.textContent = summaryText;
    }

    const focusBannerHost = bodyEl.querySelector('#pt-tl-focus-banner-host');
    if (focusBannerHost) {
      if (canContemp) {
        const fName = getPersonDisplayName(focusPerson);
        const fLife = focusPerson.lifespanLabel || '';
        focusBannerHost.innerHTML = `
          <div class="pt-tl-focus-banner">
            <div class="pt-tl-focus-banner-info">
              <strong>${escapeHtml(fName)}</strong>
              ${fLife ? `<span class="pt-tl-focus-banner-meta">${escapeHtml(fLife)}</span>` : ''}
              <span class="pt-tl-focus-banner-meta">• ${contempCount.toLocaleString('pt-BR')} contemporâneo${contempCount === 1 ? '' : 's'}</span>
            </div>
            <div class="pt-tl-focus-banner-actions">
              <button type="button" class="pt-strip-toggle${state.timelineOnlyContemp ? ' is-active' : ''}" id="pt-tl-banner-contemp">
                ${state.timelineOnlyContemp ? 'Só contemporâneos' : 'Ver contemporâneos'}
              </button>
              <button type="button" class="pt-strip-toggle" data-pt-open-id="${focusPerson.id}">Abrir ficha</button>
            </div>
          </div>
        `;
        focusBannerHost.querySelector('#pt-tl-banner-contemp')?.addEventListener('click', () => {
          state.timelineOnlyContemp = !state.timelineOnlyContemp;
          updateTimelineChart({ scrollToFocus: false });
          bodyEl.scrollTop = 0;
        });
        bindPersonAndVerseClicks(focusBannerHost);
      } else {
        focusBannerHost.innerHTML = '';
      }
    }

    if (state.activeTopMenu === 'secondary' && state.viewMode === 'timeline') {
      syncPeopleTimelineDropdownUi(menuHostEl, {
        timelineEra: state.timelineEra,
        timelineCompleteness: state.timelineCompleteness,
        timelineSort: state.timelineSort,
        timelineOnlyContemp: state.timelineOnlyContemp,
        totalInEra,
        totalBothInEra,
        summaryText,
        hasFilter: hasTimelineFilter()
      });
    }
    syncUnifiedTopbar();

    const chartEl = bodyEl.querySelector('#pt-tl-chart');
    if (chartEl) {
      const emptyHtml = `
        <div class="pt-empty-card">
          <p>Nenhum personagem com data neste recorte.</p>
          ${hasTimelineFilter() ? '<div style="margin-top:10px;"><button type="button" class="pt-mini-btn" id="pt-tl-empty-clear">Limpar filtros</button></div>' : ''}
        </div>
      `;
      chartEl.innerHTML = `
        <div class="pt-tl-scale-axis">
          ${ticks.map((t) => `<span class="pt-tl-scale-tick" style="left:${t.pct.toFixed(1)}%;">${escapeHtml(t.label)}</span>`).join('')}
        </div>
        ${rowsHtml || emptyHtml}
      `;
      chartEl.querySelector('#pt-tl-empty-clear')?.addEventListener('click', () => {
        state.timelineQuery = '';
        state.timelineEra = 'all';
        state.timelineCompleteness = 'all';
        state.timelineSort = 'chronological';
        state.timelineOnlyContemp = false;
        const inlineInp = bodyEl && bodyEl.querySelector('#pt-tl-search-input');
        if (inlineInp) inlineInp.value = '';
        persistPeopleState({ scrollTop: 0 });
        updateTimelineChart({ scrollToFocus: false });
      });
      bindPersonAndVerseClicks(chartEl);
    }

    if (scrollToFocus) {
      if (!applyPendingScrollIfAny()) {
        const focusRow = bodyEl.querySelector('.pt-tl-row.is-focus');
        if (focusRow) {
          window.requestAnimationFrame(() => {
            focusRow.scrollIntoView({ behavior: 'auto', block: 'center' });
          });
        } else {
          bodyEl.scrollTop = 0;
        }
      }
    }
  }

  async function renderTimelineView() {
    if (!bodyEl) return;
    state.searchBuilt = false;

    const seq = ++state.loadSeq;
    if (!Array.isArray(state.timelinePeopleCache)) {
      const loaded = await getAllDatedPeople();
      if (seq !== state.loadSeq || activeOverlay !== overlay) return;
      state.timelinePeopleCache = Array.isArray(loaded) ? loaded : [];
    }

    if (!state.timelineBuilt) {
      bodyEl.innerHTML = `
        <div class="pt-timeline-wrap">
          <div class="pt-tl-toolbar${docked ? ' hidden' : ''}">
            <div style="width:100%;">
              <input
                type="search"
                class="pt-search-input"
                id="pt-tl-search-input"
                placeholder="Filtrar personagem ou ano na linha do tempo (ex.: Davi, Isaías, Paulo, 600 a.C.)..."
                value="${escapeHtml(state.timelineQuery)}"
                autocomplete="off"
              />
            </div>

            <div style="width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <div class="pt-tl-filter-group">
                <button type="button" class="pt-tl-chip${state.timelineCompleteness === 'all' ? ' is-active' : ''}" data-pt-tl-comp="all">Todos com data</button>
                <button type="button" class="pt-tl-chip${state.timelineCompleteness === 'both' ? ' is-active' : ''}" data-pt-tl-comp="both">Nascimento e morte</button>
              </div>
            </div>
          </div>

          <div class="pt-inline-strip-wrap">
            <div class="pt-inline-strip" role="tablist" aria-label="Períodos bíblicos">
              <button type="button" class="pt-strip-btn${state.timelineEra === 'all' ? ' is-active' : ''}" data-pt-tl-era="all">Todas</button>
              <button type="button" class="pt-strip-btn${state.timelineEra === 'patriarchs' ? ' is-active' : ''}" data-pt-tl-era="patriarchs">Patriarcas</button>
              <button type="button" class="pt-strip-btn${state.timelineEra === 'exodus_judges' ? ' is-active' : ''}" data-pt-tl-era="exodus_judges">Êxodo/Juízes</button>
              <button type="button" class="pt-strip-btn${state.timelineEra === 'monarchy' ? ' is-active' : ''}" data-pt-tl-era="monarchy">Reis</button>
              <button type="button" class="pt-strip-btn${state.timelineEra === 'exile' ? ' is-active' : ''}" data-pt-tl-era="exile">Exílio</button>
              <button type="button" class="pt-strip-btn${state.timelineEra === 'nt' ? ' is-active' : ''}" data-pt-tl-era="nt">NT</button>
            </div>
            <div class="pt-inline-meta-row">
              <span class="pt-tl-summary" id="pt-tl-summary"></span>
            </div>
          </div>

          <div id="pt-tl-focus-banner-host"></div>
          <div class="pt-tl-chart" id="pt-tl-chart"></div>
        </div>
      `;

      state.timelineBuilt = true;

      const tlSearchInp = bodyEl.querySelector('#pt-tl-search-input');
      tlSearchInp?.addEventListener('input', () => {
        state.timelineQuery = tlSearchInp.value || '';
        persistPeopleState({ scrollTop: 0 });
        updateTimelineChart({ scrollToFocus: false });
      });

      bodyEl.querySelectorAll('[data-pt-tl-era]').forEach((chip) => {
        chip.addEventListener('click', () => {
          state.timelineEra = chip.getAttribute('data-pt-tl-era') || 'all';
          persistPeopleState({ scrollTop: 0 });
          updateTimelineChart({ scrollToFocus: false });
          bodyEl.scrollTop = 0;
        });
      });

      bodyEl.querySelectorAll('[data-pt-tl-comp]').forEach((chip) => {
        chip.addEventListener('click', () => {
          state.timelineCompleteness = chip.getAttribute('data-pt-tl-comp') === 'both' ? 'both' : 'all';
          persistPeopleState({ scrollTop: 0 });
          updateTimelineChart({ scrollToFocus: false });
          bodyEl.scrollTop = 0;
        });
      });
    }

    updateTimelineChart({ scrollToFocus: true });
  }

  function syncSearchFilterControls() {
    if (!bodyEl) return;
    bodyEl.querySelectorAll('[data-pt-fgender]').forEach((btn) => {
      btn.classList.toggle('is-active', (btn.getAttribute('data-pt-fgender') || '') === state.filterGender);
    });
    bodyEl.querySelectorAll('[data-pt-fproper]').forEach((btn) => {
      btn.classList.toggle('is-active', (btn.getAttribute('data-pt-fproper') || 'all') === state.filterProper);
    });
    bodyEl.querySelectorAll('[data-pt-fsort]').forEach((btn) => {
      btn.classList.toggle('is-active', (btn.getAttribute('data-pt-fsort') || 'mentions') === state.searchSort);
    });
    const clearBtn = bodyEl.querySelector('#pt-clear-filters');
    if (clearBtn) {
      clearBtn.style.display = hasAnySearchFilter() ? '' : 'none';
    }
    syncUnifiedTopbar();
  }

  async function runSearchAndRender() {
    const listBox = bodyEl && bodyEl.querySelector('#pt-search-results');
    const metaBox = bodyEl && bodyEl.querySelector('#pt-search-meta');
    if (!listBox) return;

    const seq = ++state.loadSeq;
    const rows = await searchPeople(state.searchQuery, {
      limit: 90,
      groupIndex: state.selectedGroupIdx,
      gender: state.filterGender,
      properFilter: state.filterProper,
      sortBy: state.searchSort
    });
    if (seq !== state.loadSeq || activeOverlay !== overlay) return;

    state.searchResults = rows;
    syncSearchFilterControls();

    if (metaBox) {
      if (!rows.length) {
        metaBox.textContent = 'Nenhum resultado para os filtros atuais.';
      } else {
        const suffix = rows.length >= 90 ? ' (exibindo os 90 primeiros)' : '';
        metaBox.textContent = `${rows.length.toLocaleString('pt-BR')} ${rows.length === 1 ? 'personagem encontrado' : 'personagens encontrados'}${suffix}`;
      }
    }

    if (!rows.length) {
      listBox.innerHTML = '<div class="pt-empty-card"><p>Nenhum personagem encontrado com esse filtro.</p></div>';
      return;
    }

    // Rodada 3, proposta 5: homônimo ganha o dado que o distingue.
    const nameCounts = new Map();
    rows.forEach((p) => {
      const key = normalizeAscii(getPersonDisplayName(p));
      nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
    });
    listBox.innerHTML = rows.map((p) => {
      const isHomonym = nameCounts.get(normalizeAscii(getPersonDisplayName(p))) > 1;
      const groupName = Array.isArray(p.groups) && p.groups[0] ? p.groups[0].name : '';
      const subText = formatPersonSubtitle(p);
      const homonymParts = [groupName, p.birthPlace?.name]
        .filter((x) => x && !subText.includes(x));
      if (!homonymParts.length && p.lifespanLabel && !subText.includes(p.lifespanLabel)) {
        homonymParts.push(p.lifespanLabel);
      }
      const homonymNote = isHomonym && !p.disambiguation ? homonymParts.join(' · ') : '';
      return buildPersonCardHtml(p, {
        isFocus: Number(p.id) === Number(state.activePersonId),
        homonymNote
      });
    }).join('');
    bindPersonAndVerseClicks(listBox);
    applyPendingScrollIfAny();
  }

  function renderSearchView() {
    if (!bodyEl) return;
    state.timelineBuilt = false;

    if (!state.searchBuilt) {
      const allGroups = getAllPeopleGroups();
      const groupOptionsHtml = allGroups.map((g) => {
        const countTag = g.memberCount > 0 ? ` (${Number(g.memberCount).toLocaleString('pt-BR')})` : '';
        return `<option value="${g.index}"${state.selectedGroupIdx === g.index ? ' selected' : ''}>${escapeHtml(g.name)}${escapeHtml(countTag)}</option>`;
      }).join('');

      bodyEl.innerHTML = `
        <div class="pt-search-wrap">
          <div class="ds-surface-group">
            <div class="pt-search-box">
              <input
                type="search"
                class="pt-search-input"
                id="pt-search-input"
                placeholder="Nome, epíteto, apelido, local ou grupo (ex.: Davi, Batista, Belém)..."
                value="${escapeHtml(state.searchQuery)}"
                autocomplete="off"
              />
            </div>

            <div class="pt-group-filter-row">
              ${allGroups.length ? `
                <select class="pt-group-select" id="pt-group-select" aria-label="Filtrar por grupo bíblico">
                  <option value="-1">Todos os grupos (${allGroups.length.toLocaleString('pt-BR')})</option>
                  ${groupOptionsHtml}
                </select>
              ` : ''}
              <button type="button" class="pt-mini-clear-btn" id="pt-clear-filters" style="${hasAnySearchFilter() ? '' : 'display:none;'}">Limpar filtros</button>
            </div>

            <div class="pt-filter-chips-bar pt-filter-groups" id="pt-filter-chips-bar">
              <div class="pt-filter-group"><span class="pt-filter-group-label">Quem</span>
              <button type="button" class="pt-filter-chip${state.filterGender === '' ? ' is-active' : ''}" data-pt-fgender="">Todos</button>
              <button type="button" class="pt-filter-chip${state.filterGender === 'M' ? ' is-active' : ''}" data-pt-fgender="M">Homens</button>
              <button type="button" class="pt-filter-chip${state.filterGender === 'F' ? ' is-active' : ''}" data-pt-fgender="F">Mulheres</button></div>
              <div class="pt-filter-group"><span class="pt-filter-group-label">Tipo</span>
              <button type="button" class="pt-filter-chip${state.filterProper === 'all' ? ' is-active' : ''}" data-pt-fproper="all">Qualquer tipo</button>
              <button type="button" class="pt-filter-chip${state.filterProper === 'proper' ? ' is-active' : ''}" data-pt-fproper="proper">Nomes próprios</button>
              <button type="button" class="pt-filter-chip${state.filterProper === 'anonymous' ? ' is-active' : ''}" data-pt-fproper="anonymous">Anônimos</button></div>
              <div class="pt-filter-group"><span class="pt-filter-group-label">Ordenar por</span>
              <button type="button" class="pt-filter-chip${state.searchSort === 'mentions' ? ' is-active' : ''}" data-pt-fsort="mentions">Menções</button>
              <button type="button" class="pt-filter-chip${state.searchSort === 'name' ? ' is-active' : ''}" data-pt-fsort="name">A–Z</button>
              <button type="button" class="pt-filter-chip${state.searchSort === 'chronological' ? ' is-active' : ''}" data-pt-fsort="chronological">Época</button></div>
            </div>
          </div>

          <div class="pt-search-meta" id="pt-search-meta"></div>
          <div class="pt-rel-grid" id="pt-search-results"></div>
        </div>
      `;

      state.searchBuilt = true;
      if (pendingRestoreScroll <= 0) {
        bodyEl.scrollTop = 0;
      }

      const input = bodyEl.querySelector('#pt-search-input');
      const groupSelect = bodyEl.querySelector('#pt-group-select');

      input?.addEventListener('input', () => {
        state.searchQuery = input.value || '';
        persistPeopleState({ scrollTop: 0 });
        syncUnifiedTopbar();
        if (searchDebounce) window.clearTimeout(searchDebounce);
        searchDebounce = window.setTimeout(() => {
          runSearchAndRender();
        }, 150);
      });

      groupSelect?.addEventListener('change', () => {
        const val = Number(groupSelect.value);
        state.selectedGroupIdx = Number.isFinite(val) ? val : -1;
        persistPeopleState({ scrollTop: 0 });
        runSearchAndRender();
      });

      bodyEl.querySelector('#pt-filter-chips-bar')?.addEventListener('click', (ev) => {
        const gBtn = ev.target.closest('[data-pt-fgender]');
        if (gBtn) {
          state.filterGender = gBtn.getAttribute('data-pt-fgender') || '';
          persistPeopleState({ scrollTop: 0 });
          runSearchAndRender();
          return;
        }
        const pBtn = ev.target.closest('[data-pt-fproper]');
        if (pBtn) {
          state.filterProper = pBtn.getAttribute('data-pt-fproper') || 'all';
          persistPeopleState({ scrollTop: 0 });
          runSearchAndRender();
          return;
        }
        const sBtn = ev.target.closest('[data-pt-fsort]');
        if (sBtn) {
          state.searchSort = sBtn.getAttribute('data-pt-fsort') || 'mentions';
          persistPeopleState({ scrollTop: 0 });
          runSearchAndRender();
        }
      });

      bodyEl.querySelector('#pt-clear-filters')?.addEventListener('click', () => {
        state.searchQuery = '';
        state.selectedGroupIdx = -1;
        state.filterGender = '';
        state.filterProper = 'all';
        state.searchSort = 'mentions';
        if (input) input.value = '';
        if (groupSelect) groupSelect.value = '-1';
        persistPeopleState({ scrollTop: 0 });
        runSearchAndRender();
      });
    }

    runSearchAndRender();
  }

  function bindPersonAndVerseClicks(scopeEl) {
    if (!scopeEl) return;

    scopeEl.querySelectorAll('[data-pt-open-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = Number(btn.getAttribute('data-pt-open-id'));
        if (pid > 0) {
          selectPerson(pid, { pushHistory: true, switchToFamily: true });
        }
      });
    });

    scopeEl.querySelectorAll('[data-pt-nav-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const b = Number(btn.getAttribute('data-pt-nav-book')) || 0;
        const c = Number(btn.getAttribute('data-pt-nav-chap')) || 1;
        const v = Number(btn.getAttribute('data-pt-nav-verse')) || 1;
        if (b > 0) {
          onNavigateBible({ book: b, chapter: c, verse: v });
        }
      });
    });
  }

  function renderCurrentView() {
    if (!isPeopleDbLoaded()) {
      state.searchBuilt = false;
      state.timelineBuilt = false;
      bodyEl.innerHTML = `
        <div class="pt-empty-card">
          <h3>Módulo de Pessoas não instalado</h3>
          <p>Falta o módulo de Pessoas e Genealogia no tablet. Baixe o arquivo PessoasTheographic.ebapp na conversa, mova o arquivo para EstudoBiblico/Download e abra o aplicativo: ele procura só nessa pasta, organiza para EstudoBiblico/Modulos/Aplicacoes/ e registra sozinho. Depois volte a esta tela.</p>
          <div style="margin-top:12px;">
            <button type="button" class="primary-btn" id="pt-open-sources">Configurar fontes</button>
          </div>
        </div>
      `;
      bodyEl.querySelector('#pt-open-sources')?.addEventListener('click', () => {
        closePeopleTreeModal();
        onOpenSources();
      });
      syncUnifiedTopbar();
      return;
    }

    if (state.viewMode === 'groups') {
      if (state.activeGroupIndex >= 0 && state.groupDetailContext) {
        renderGroupDetailView({ preserveScroll: false });
      } else if (state.activeGroupIndex >= 0) {
        openGroupDetail(state.activeGroupIndex);
      } else {
        renderGroupsIndexView();
      }
    } else if (state.viewMode === 'timeline') {
      renderTimelineView();
    } else if (state.viewMode === 'search') {
      renderSearchView();
    } else {
      renderFamilyView({ preserveScroll: false });
    }
  }

  async function selectPerson(personId, { pushHistory = false, switchToFamily = true } = {}) {
    const pid = Number(personId) || 0;
    if (pid <= 0) return;

    closeTopMenus();
    if (pushHistory && state.activePersonId > 0 && state.activePersonId !== pid) {
      state.history.push(state.activePersonId);
      if (state.history.length > 25) state.history.shift();
    }

    const seq = ++state.loadSeq;
    try {
      const ctx = await getPersonFamilyContext(pid);
      if (seq !== state.loadSeq || activeOverlay !== overlay) return;

      state.activePersonId = pid;
      state.familyContext = ctx;
      state.speakerContext = null;
      state.speakerBookFilter = 0;
      state.speakerShowLimit = 60;
      state.detailTab = 'family';
      state.showAllAlsoCalled = false;
      state.selectedBookFilter = 0;
      state.showAllVerses = false;
      if (switchToFamily) {
        state.viewMode = 'family';
      }

      persistPeopleState({ scrollTop: pendingRestoreScroll > 0 ? pendingRestoreScroll : 0 });
      syncModeButtons();
      renderVerseBar();
      updateHeader();
      renderCurrentView();

      if (ctx && ctx.person) {
        getSpeakerQuotationsForPerson(ctx.person, { homonyms: ctx.homonyms || [] })
          .then((spkCtx) => {
            if (seq !== state.loadSeq || activeOverlay !== overlay) return;
            if (spkCtx && spkCtx.totalQuotes > 0) {
              state.speakerContext = spkCtx;
              if (state.viewMode === 'family') {
                renderFamilyView({ preserveScroll: true });
              }
            }
          })
          .catch(() => {});
      }
    } catch (err) {
      appLogger.error('PEOPLE_TREE', `Erro ao carregar personagem #${pid}`, err);
    }
  }

  renderVerseBar();
  syncModeButtons();

  await ensureTheographicPeopleLoaded();
  if (activeOverlay !== overlay) return;

  if (!isPeopleDbLoaded() && book > 0 && chapter > 0 && verse > 0) {
    const fallbackPeople = await getPeopleForVerse(book, chapter, verse).catch(() => []);
    if (activeOverlay !== overlay) return;
    if (fallbackPeople && fallbackPeople.length) {
      versePeople.splice(0, versePeople.length, ...fallbackPeople);
      renderVerseBar();
    }
  }

  if (state.viewMode === 'groups' && state.activeGroupIndex >= 0) {
    await openGroupDetail(state.activeGroupIndex);
  } else if (state.activePersonId > 0) {
    await selectPerson(state.activePersonId, {
      pushHistory: false,
      switchToFamily: state.viewMode === 'family'
    });
  } else if (state.viewMode === 'groups' || state.viewMode === 'timeline') {
    persistPeopleState();
    syncModeButtons();
    updateHeader();
    renderCurrentView();
  } else {
    state.viewMode = 'search';
    persistPeopleState();
    syncModeButtons();
    updateHeader();
    renderCurrentView();
  }
}

// FIM people-tree-modal.js

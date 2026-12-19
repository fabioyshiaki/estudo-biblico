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
import { createPeopleGroupsView } from './people-groups-view.js';
import { createPeopleSearchView } from './people-search-view.js';
import { createPeopleTimelineView } from './people-timeline-view.js';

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
    openGroupDetail: (...args) => openGroupDetail(...args),
    renderGroupDetailView: (...args) => renderGroupDetailView(...args),
    renderGroupsIndexView: (...args) => renderGroupsIndexView(...args),
    getTimelineFocusPerson: (...args) => getTimelineFocusPerson(...args),
    getTimelineBounds: (...args) => getTimelineBounds(...args),
    formatTimelineYearAxisLabel: (...args) => formatTimelineYearAxisLabel(...args),
    updateTimelineChart: (...args) => updateTimelineChart(...args),
    renderTimelineView: (...args) => renderTimelineView(...args),
    syncSearchFilterControls: (...args) => syncSearchFilterControls(...args),
    runSearchAndRender: (...args) => runSearchAndRender(...args),
    renderSearchView: (...args) => renderSearchView(...args),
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

  const peopleGroupsView = createPeopleGroupsView(peopleHost);
  const { openGroupDetail, renderGroupDetailView, renderGroupsIndexView } = peopleGroupsView;
  const peopleSearchView = createPeopleSearchView(peopleHost);
  const { syncSearchFilterControls, runSearchAndRender, renderSearchView } = peopleSearchView;
  const peopleTimelineView = createPeopleTimelineView(peopleHost);
  const { getTimelineFocusPerson, getTimelineBounds, formatTimelineYearAxisLabel, updateTimelineChart, renderTimelineView } = peopleTimelineView;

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
      if (bodyEl && bodyEl.isConnected) bodyEl.scrollTop = targetTop;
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
  if (bodyEl && !bodyEl.innerHTML.trim()) {
    bodyEl.innerHTML = '<div class="pt-empty" style="padding:18px;">Carregando personagens bíblicos…</div>';
  }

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

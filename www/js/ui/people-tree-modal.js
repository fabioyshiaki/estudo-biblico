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

const SHORT_BOOK_ABBR = [
  '',
  'Gn', 'Êx', 'Lv', 'Nm', 'Dt', 'Js', 'Jz', 'Rt', '1Sm', '2Sm',
  '1Rs', '2Rs', '1Cr', '2Cr', 'Ed', 'Ne', 'Et', 'Jó', 'Sl', 'Pv',
  'Ec', 'Ct', 'Is', 'Jr', 'Lm', 'Ez', 'Dn', 'Os', 'Jl', 'Am',
  'Ob', 'Jn', 'Mq', 'Na', 'Hc', 'Sf', 'Ag', 'Zc', 'Ml',
  'Mt', 'Mc', 'Lc', 'Jo', 'At', 'Rm', '1Co', '2Co', 'Gl', 'Ef',
  'Fp', 'Cl', '1Ts', '2Ts', '1Tm', '2Tm', 'Tt', 'Fm', 'Hb', 'Tg',
  '1Pe', '2Pe', '1Jo', '2Jo', '3Jo', 'Jd', 'Ap'
];

const INITIAL_VERSES_LIMIT = 24;
const INITIAL_GROUP_MEMBERS_LIMIT = 30;
const MAX_HUMAN_LIFESPAN = 969; // Matusalém (Gênesis 5:27)
const VALID_PEOPLE_MODES = new Set(['family', 'groups', 'timeline', 'search']);

const TIMELINE_ERA_SHORT = {
  all: 'Todas',
  patriarchs: 'Patriarcas',
  exodus_judges: 'Êxodo/Juízes',
  monarchy: 'Reis',
  exile: 'Exílio',
  nt: 'NT'
};

let activeOverlay = null;
let activeCleanup = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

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

function formatCompactRef(book, chapter, verse) {
  const abbr = SHORT_BOOK_ABBR[book] || getBookName(book) || String(book);
  return `${abbr} ${chapter}:${verse}`;
}

function formatGenderLabel(gender) {
  if (gender === 'M') return 'Masculino';
  if (gender === 'F') return 'Feminino';
  return '';
}

function getGenderAccent(gender) {
  if (gender === 'F') return '#b04a78';
  if (gender === 'M') return '#2f6f9f';
  return '#6e7b8b';
}

function formatYearOnly(yearNum) {
  if (yearNum === null || yearNum === undefined || !Number.isFinite(Number(yearNum))) return '';
  const y = Math.trunc(Number(yearNum));
  if (y === 0) return '1 a.C.';
  return y < 0 ? `${Math.abs(y)} a.C.` : `${y} d.C.`;
}

function getValidAgeYears(p) {
  if (!p || p.isNonMortal || p.isDivine) return null;
  const age = Number(p.ageYears);
  if (!Number.isFinite(age) || age <= 0 || age > MAX_HUMAN_LIFESPAN) return null;
  return Math.trunc(age);
}

function getPersonDisplayName(p) {
  if (!p) return '';
  if (p.surname && !p.name.toLowerCase().includes(p.surname.toLowerCase())) {
    return `${p.name} ${p.surname}`;
  }
  return p.name;
}

function getTimelinePersonLabel(p, duplicateNormNames) {
  const base = getPersonDisplayName(p);
  if (!p) return base;
  const normName = normalizeAscii(p.name);
  if (duplicateNormNames && duplicateNormNames.has(normName) && p.disambiguation) {
    const lowBase = base.toLowerCase();
    const lowDis = p.disambiguation.toLowerCase();
    if (!lowBase.includes(lowDis)) {
      return `${base} (${p.disambiguation})`;
    }
  }
  return base;
}

function hasBothValidLifeYears(p) {
  if (!p || p.isNonMortal || p.isDivine) return false;
  const hasBirth = p.birthYear !== null && p.birthYear !== undefined && Number.isFinite(Number(p.birthYear));
  const hasDeath = p.deathYear !== null && p.deathYear !== undefined && Number.isFinite(Number(p.deathYear));
  return Boolean(hasBirth && hasDeath && getValidAgeYears(p) !== null);
}

function personHasAnyTimelineDate(p) {
  if (!p || p.isNonMortal || p.isDivine) return false;
  const hasBirth = p.birthYear !== null && p.birthYear !== undefined && Number.isFinite(Number(p.birthYear));
  const hasDeath = p.deathYear !== null && p.deathYear !== undefined && Number.isFinite(Number(p.deathYear));
  return hasBirth || hasDeath;
}

function getPersonLifeSpanYears(p) {
  if (!personHasAnyTimelineDate(p)) return null;
  const hasBirth = p.birthYear !== null && p.birthYear !== undefined && Number.isFinite(Number(p.birthYear));
  const hasDeath = p.deathYear !== null && p.deathYear !== undefined && Number.isFinite(Number(p.deathYear));
  const validAge = getValidAgeYears(p);
  const useDeath = hasDeath && (!hasBirth || validAge !== null);
  const s = hasBirth ? Number(p.birthYear) : Number(p.deathYear);
  const e = useDeath ? Number(p.deathYear) : s;
  return {
    start: Math.min(s, e),
    end: Math.max(s, e)
  };
}

function arePeopleContemporaries(a, b) {
  const sa = getPersonLifeSpanYears(a);
  const sb = getPersonLifeSpanYears(b);
  if (!sa || !sb) return false;
  // Considera contemporâneos se as faixas de vida se sobrepõem (com margem de 10 anos quando só há 1 data)
  const padA = sa.start === sa.end ? 15 : 0;
  const padB = sb.start === sb.end ? 15 : 0;
  return (sa.start - padA) <= (sb.end + padB) && (sb.start - padB) <= (sa.end + padA);
}

function formatPersonSubtitle(p) {
  const parts = [];
  const normName = normalizeAscii(p.name);
  const normSurname = normalizeAscii(p.surname);
  const normDis = normalizeAscii(p.disambiguation);
  if (p.disambiguation && normDis !== normName && normDis !== normSurname) {
    parts.push(p.disambiguation);
  }
  if (p.isDivine) {
    parts.push('Eterno');
  } else if (p.isNonMortal) {
    parts.push('Ser espiritual');
  } else if (p.lifespanLabel) {
    parts.push(p.lifespanLabel);
  }
  if (p.verseCount > 0) {
    parts.push(`${Number(p.verseCount).toLocaleString('pt-BR')} ${p.verseCount === 1 ? 'menção' : 'menções'}`);
  }
  if (!p.isProperName) {
    parts.push('anônimo');
  }
  return parts.join(' • ');
}

function buildPlaceButtonHtml(place, kindLabel) {
  if (!place || !place.name) return '';
  const hasCoords = place.lat !== null && place.lon !== null &&
    Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lon));

  return `
    <button
      type="button"
      class="pt-place-chip"
      data-pt-place-name="${escapeHtml(place.name)}"
      data-pt-place-orig="${escapeHtml(place.originalName || place.name)}"
      data-pt-place-lat="${hasCoords ? Number(place.lat) : ''}"
      data-pt-place-lon="${hasCoords ? Number(place.lon) : ''}"
      data-pt-place-kind="${escapeHtml(kindLabel || 'Local')}"
      title="Ver ${escapeHtml(place.name)} no mapa"
    >${escapeHtml(place.name)}</button>
  `;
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

  function buildPersonCardHtml(p, { isFocus = false, roleTag = '', homonymNote = '' } = {}) {
    const sub = formatPersonSubtitle(p);
    const displayTitle = getPersonDisplayName(p);
    const genderCls = p.gender === 'M'
      ? ' pt-person-card--male'
      : (p.gender === 'F' ? ' pt-person-card--female' : '');

    return `
      <button type="button" class="pt-person-card${genderCls}${isFocus ? ' pt-person-card--focus' : ''}" data-pt-open-id="${p.id}">
        <div class="pt-person-info">
          <div class="pt-person-name-row">
            ${roleTag ? `<span class="pt-person-role-tag">${escapeHtml(roleTag)}</span>` : ''}
            <span class="pt-person-name">${escapeHtml(displayTitle)}</span>
          </div>
          ${sub ? `<span class="pt-person-sub">${escapeHtml(sub)}</span>` : ''}
          ${homonymNote ? `<span class="pt-person-homonym">${escapeHtml(homonymNote)}</span>` : ''}
        </div>
        <span class="pt-person-arrow">&rsaquo;</span>
      </button>
    `;
  }

  function buildBookDistSectionHtml(bookCounts, totalRef, activeBookFilter, {
    clearBtnId = 'pt-clear-book-filter',
    rowAttr = 'data-pt-book-filter'
  } = {}) {
    if (!Array.isArray(bookCounts) || bookCounts.length <= 1) return '';
    const shownSum = bookCounts.reduce((acc, item) => acc + (Number(item.count) || 0), 0);
    const totalMentionsRef = Math.max(Number(totalRef) || 0, shownSum, 1);
    const maxBookCount = Math.max(...bookCounts.map((b) => Number(b.count) || 0), 1);

    return `
      <section class="pt-section-card">
        <div class="pt-section-head">
          <span class="pt-section-label">Onde mais aparece (${bookCounts.length.toLocaleString('pt-BR')} livros)</span>
          ${activeBookFilter > 0
            ? `<button type="button" class="pt-mini-btn" id="${escapeHtml(clearBtnId)}">Todos os livros</button>`
            : '<span class="pt-section-sub">Toque em um livro para filtrar as passagens</span>'}
        </div>
        <div class="pt-book-dist-list">
          ${bookCounts.map((bc) => {
            const cnt = Number(bc.count) || 0;
            const barPct = Math.max(4, Math.min(100, Math.round((cnt / maxBookCount) * 100)));
            const rawShare = (cnt / totalMentionsRef) * 100;
            const shareLabel = rawShare > 0 && rawShare < 1 ? '<1%' : `${Math.round(rawShare)}%`;
            const isAct = Number(activeBookFilter) === Number(bc.book);
            const tip = `${bc.bookName}: ${cnt.toLocaleString('pt-BR')} de ${totalMentionsRef.toLocaleString('pt-BR')} passagens (${shareLabel})`;
            return `
              <button type="button" class="pt-book-dist-row${isAct ? ' is-active' : ''}" ${rowAttr}="${bc.book}" title="${escapeHtml(tip)}">
                <span class="pt-book-dist-name">${escapeHtml(bc.bookName)}</span>
                <span class="pt-book-dist-bar-wrap">
                  <span class="pt-book-dist-bar" style="width:${barPct}%;"></span>
                </span>
                <span class="pt-book-dist-count">
                  <span>${cnt.toLocaleString('pt-BR')}</span>
                  <span class="pt-book-dist-pct">(${escapeHtml(shareLabel)})</span>
                </span>
              </button>
            `;
          }).join('')}
        </div>
      </section>
    `;
  }

  function buildLineageTreeHtml(ctx) {
    const p = ctx.person;
    const parentEntries = [];
    const seenParents = new Set();

    for (const f of (ctx.fathers || [])) {
      if (seenParents.has(f.id)) continue;
      seenParents.add(f.id);
      parentEntries.push({ person: f, role: 'Pai' });
    }
    for (const m of (ctx.mothers || [])) {
      if (seenParents.has(m.id)) continue;
      seenParents.add(m.id);
      parentEntries.push({ person: m, role: 'Mãe' });
    }
    for (const par of (ctx.parents || [])) {
      if (seenParents.has(par.id)) continue;
      seenParents.add(par.id);
      parentEntries.push({ person: par, role: par.gender === 'F' ? 'Mãe' : (par.gender === 'M' ? 'Pai' : 'Pai/Mãe') });
    }

    const spouses = ctx.spouses || [];
    const children = ctx.children || [];
    const hasCoreTree = parentEntries.length > 0 || spouses.length > 0 || children.length > 0;
    if (!hasCoreTree) return '';

    const accent = getGenderAccent(p.gender);
    const tiers = [];

    if (parentEntries.length) {
      const gridCls = parentEntries.length > 1 ? 'pt-rel-grid' : 'pt-rel-list';
      tiers.push(`
        <div class="pt-tree-tier">
          <span class="pt-tree-tier-label">Pais e Mães (${parentEntries.length.toLocaleString('pt-BR')})</span>
          <div class="${gridCls}">
            ${parentEntries.map((e) => buildPersonCardHtml(e.person, { roleTag: e.role })).join('')}
          </div>
        </div>
      `);
      tiers.push('<div class="pt-tree-connector" aria-hidden="true"></div>');
    }

    const focusSpanText = p.isDivine
      ? 'Eterno'
      : (p.isNonMortal ? 'Ser espiritual' : (p.lifespanLabel || ''));
    const normFocusDis = normalizeAscii(p.disambiguation);
    const cleanDis = (p.disambiguation && normFocusDis !== normalizeAscii(p.name)) ? p.disambiguation : '';
    const focusMeta = [cleanDis, focusSpanText].filter(Boolean).join(' • ');

    if (spouses.length) {
      tiers.push(`
        <div class="pt-tree-tier">
          <span class="pt-tree-tier-label">Em foco e Cônjuge${spouses.length > 1 ? 's' : ''} (${spouses.length.toLocaleString('pt-BR')})</span>
          <div class="pt-tree-center-row">
            <div class="pt-tree-focus-node" style="--pt-gender-accent:${escapeHtml(accent)};">
              <span class="pt-person-name">${escapeHtml(getPersonDisplayName(p))}</span>
              ${focusMeta ? `<span class="pt-person-sub">${escapeHtml(focusMeta)}</span>` : ''}
            </div>
            <span class="pt-spouse-link" aria-hidden="true">&amp;</span>
            <div class="pt-tree-spouses-col">
              ${spouses.map((sp) => buildPersonCardHtml(sp, { roleTag: 'Cônjuge' })).join('')}
            </div>
          </div>
        </div>
      `);
    } else {
      tiers.push(`
        <div class="pt-tree-focus-pill" style="--pt-gender-accent:${escapeHtml(accent)};">
          <span class="pt-tree-focus-pill-name">${escapeHtml(getPersonDisplayName(p))}</span>
          ${focusMeta ? `<span class="pt-tree-focus-pill-meta">${escapeHtml(focusMeta)}</span>` : ''}
        </div>
      `);
    }

    if (children.length) {
      const gridCls = children.length > 1 ? 'pt-rel-grid' : 'pt-rel-list';
      tiers.push('<div class="pt-tree-connector" aria-hidden="true"></div>');
      tiers.push(`
        <div class="pt-tree-tier">
          <span class="pt-tree-tier-label">Filhos e Filhas (${children.length.toLocaleString('pt-BR')})</span>
          <div class="${gridCls}">
            ${children.map((ch) => buildPersonCardHtml(ch, {
              roleTag: ch.gender === 'F' ? 'Filha' : (ch.gender === 'M' ? 'Filho' : '')
            })).join('')}
          </div>
        </div>
      `);
    }

    return `<div class="pt-lineage-tree">${tiers.join('')}</div>`;
  }

  function renderFamilyView({ preserveScroll = false } = {}) {
    if (!bodyEl) return;
    state.searchBuilt = false;
    state.timelineBuilt = false;

    const prevScrollTop = preserveScroll ? bodyEl.scrollTop : 0;
    const ctx = state.familyContext;

    if (!ctx || !ctx.person) {
      bodyEl.innerHTML = `
        <div class="pt-empty-card">
          <h3>Selecione um personagem</h3>
          <p>Use a caixa <strong>Buscar</strong> no topo ou <strong>Grupos</strong> para explorar personagens, tribos, apóstolos e profetas.</p>
          <div style="margin-top:10px;">
            <button type="button" class="primary-btn" id="pt-empty-open-search">Buscar personagem</button>
          </div>
        </div>
      `;
      bodyEl.querySelector('#pt-empty-open-search')?.addEventListener('click', () => {
        if (docked) toggleSecondaryDropdown();
        else switchPeopleViewMode('search');
      });
      return;
    }

    const p = ctx.person;
    const isDivine = Boolean(p.isDivine);
    const isNonMortal = Boolean(p.isNonMortal || p.isDivine);
    const accent = getGenderAccent(p.gender);
    const genderLabel = formatGenderLabel(p.gender);
    const birthYearStr = isNonMortal ? '' : formatYearOnly(p.birthYear);
    const deathYearStr = isNonMortal ? '' : formatYearOnly(p.deathYear);
    const validAge = getValidAgeYears(p);
    const hasTimelineDate = personHasAnyTimelineDate(p);

    const alsoArr = Array.isArray(p.alsoCalled) ? p.alsoCalled : [];
    const alsoLimit = 6;
    const alsoVisible = state.showAllAlsoCalled ? alsoArr : alsoArr.slice(0, alsoLimit);
    const alsoRest = Math.max(0, alsoArr.length - alsoVisible.length);
    const alsoCalledHtml = alsoArr.length
      ? `<div class="pt-also-called"><strong>Também chamado(a) de:</strong> ${escapeHtml(alsoVisible.map((a) => a.name).join(', '))}${alsoRest > 0 ? `<button type="button" class="pt-also-toggle" id="pt-also-toggle">+${alsoRest}</button>` : (alsoArr.length > alsoLimit ? '<button type="button" class="pt-also-toggle" id="pt-also-toggle">menos</button>' : '')}</div>`
      : '';

    const badges = [];
    if (genderLabel) {
      const gCls = p.gender === 'F' ? ' pt-meta-badge--female' : ' pt-meta-badge--male';
      badges.push(`<span class="pt-meta-badge${gCls}">${escapeHtml(genderLabel)}</span>`);
    }
    if (!p.isProperName) {
      badges.push('<span class="pt-meta-badge pt-meta-badge--anon" title="Personagem anônimo ou identificação descritiva na base">Anônimo / título</span>');
    }

    if (isDivine) {
      badges.push('<span class="pt-meta-badge pt-meta-badge--eternal">Eterno</span>');
    } else if (isNonMortal) {
      badges.push('<span class="pt-meta-badge pt-meta-badge--eternal">Ser espiritual</span>');
    } else if (validAge) {
      badges.push(`<span class="pt-meta-badge pt-meta-badge--age">~${validAge.toLocaleString('pt-BR')} ${validAge === 1 ? 'ano' : 'anos'}</span>`);
    }

    if (p.verseCount > 0) {
      badges.push(`<button type="button" class="pt-meta-badge pt-meta-badge--mentions pt-meta-badge--btn" data-pt-detail-tab="passages">${Number(p.verseCount).toLocaleString('pt-BR')} ${p.verseCount === 1 ? 'menção' : 'menções'}</button>`);
    }

    const spkCtx = state.speakerContext;
    if (spkCtx && spkCtx.totalQuotes > 0) {
      badges.push(`<button type="button" class="pt-meta-badge pt-meta-badge--mentions pt-meta-badge--btn" data-pt-detail-tab="speeches" style="background:var(--accent-soft, rgba(39,76,119,0.12));color:var(--accent, #274c77);">${Number(spkCtx.totalQuotes).toLocaleString('pt-BR')} ${spkCtx.totalQuotes === 1 ? 'fala' : 'falas'}</button>`);
    }

    const hasBirthPlace = Boolean(!isNonMortal && p.birthPlace && p.birthPlace.name);
    const hasDeathPlace = Boolean(!isNonMortal && p.deathPlace && p.deathPlace.name);
    const hasAnyBioData = !isNonMortal && Boolean(birthYearStr || deathYearStr || hasBirthPlace || hasDeathPlace);

    const bioGridHtml = hasAnyBioData
      ? `
        <div class="pt-bio-grid">
          <div class="pt-bio-cell">
            <span class="pt-bio-label">Nascimento</span>
            <div class="pt-bio-val">
              ${birthYearStr ? `<span>${escapeHtml(birthYearStr)}</span>` : '<span class="pt-bio-indet">Indeterminado</span>'}
              ${hasBirthPlace ? buildPlaceButtonHtml(p.birthPlace, 'Nascimento') : ''}
            </div>
          </div>
          <div class="pt-bio-cell">
            <span class="pt-bio-label">Morte</span>
            <div class="pt-bio-val">
              ${deathYearStr ? `<span>${escapeHtml(deathYearStr)}</span>` : '<span class="pt-bio-indet">Indeterminado</span>'}
              ${hasDeathPlace ? buildPlaceButtonHtml(p.deathPlace, 'Morte') : ''}
            </div>
          </div>
        </div>
      `
      : '';

    const placesJourneyHtml = !isNonMortal
      ? `<div class="pt-bio-grid" style="margin-top:8px;">
          <button type="button" class="pt-meta-badge pt-meta-badge--mentions pt-meta-badge--btn"
            id="pt-btn-people-places"
            title="Abrir Pessoas e Lugares com a jornada de ${escapeHtml(p.name)}">
            Lugares onde passou</button>
        </div>`
      : '';

    const groupsHtml = Array.isArray(p.groups) && p.groups.length
      ? `
        <div class="pt-groups-block">
          <span class="pt-bio-label">Grupos bíblicos (${p.groups.length.toLocaleString('pt-BR')})</span>
          <div class="pt-verses-wrap">
            ${p.groups.map((g) => `
              <button type="button" class="pt-group-chip" data-pt-open-group="${g.index}" title="Abrir ficha do grupo ${escapeHtml(g.name)}">
                <span>${escapeHtml(g.name)}</span>
                ${g.memberCount > 0 ? `<span class="pt-group-count">(${Number(g.memberCount).toLocaleString('pt-BR')})</span>` : ''}
              </button>
            `).join('')}
          </div>
        </div>
      `
      : '';

    const lineageTreeHtml = buildLineageTreeHtml(ctx);

    const siblings = ctx.siblings || [];
    const siblingsHtml = siblings.length
      ? `
        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">Irmãos e Irmãs (${siblings.length.toLocaleString('pt-BR')})</span>
          </div>
          <div class="${siblings.length > 1 ? 'pt-rel-grid' : 'pt-rel-list'}">
            ${siblings.map((sb) => buildPersonCardHtml(sb, {
              roleTag: sb.gender === 'F' ? 'Irmã' : (sb.gender === 'M' ? 'Irmão' : '')
            })).join('')}
          </div>
        </section>
      `
      : '';

    const homonyms = ctx.homonyms || [];
    const homonymsHtml = homonyms.length
      ? `
        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">Outros com o nome "${escapeHtml(p.name)}" (${homonyms.length.toLocaleString('pt-BR')})</span>
          </div>
          <div class="pt-homonyms-wrap">
            ${homonyms.slice(0, 14).map((h) => {
              const normHDis = normalizeAscii(h.disambiguation);
              const cleanHDis = (h.disambiguation && normHDis !== normalizeAscii(h.name)) ? h.disambiguation : '';
              const hSub = cleanHDis || h.surname || h.lifespanLabel || (h.verseCount > 0 ? `${Number(h.verseCount).toLocaleString('pt-BR')} menções` : `#${h.id}`);
              return `
                <button type="button" class="pt-homonym-pill" data-pt-open-id="${h.id}">
                  <span>${escapeHtml(h.name)}</span>
                  ${hSub ? `<span class="pt-homonym-sub">• ${escapeHtml(hSub)}</span>` : ''}
                </button>
              `;
            }).join('')}
          </div>
        </section>
      `
      : '';

    const bookCounts = Array.isArray(p.bookCounts) ? p.bookCounts : [];
    const bookDistHtml = buildBookDistSectionHtml(bookCounts, p.verseCount, state.selectedBookFilter, {
      clearBtnId: 'pt-clear-book-filter',
      rowAttr: 'data-pt-book-filter'
    });

    const allVerses = Array.isArray(p.verses) ? p.verses : [];
    const firstVerse = allVerses.length ? allVerses[0] : null;
    const filteredVerses = state.selectedBookFilter > 0
      ? allVerses.filter(([b]) => Number(b) === Number(state.selectedBookFilter))
      : allVerses;
    const visibleVerses = state.showAllVerses
      ? filteredVerses
      : filteredVerses.slice(0, INITIAL_VERSES_LIMIT);
    const remainingVerses = Math.max(0, filteredVerses.length - visibleVerses.length);

    const activeFilterBookName = state.selectedBookFilter > 0
      ? (getBookName(state.selectedBookFilter) || '')
      : '';

    const versesTitle = activeFilterBookName
      ? `Passagens em ${activeFilterBookName} (${filteredVerses.length.toLocaleString('pt-BR')})`
      : `Passagens (${p.verseCount > allVerses.length ? `${allVerses.length.toLocaleString('pt-BR')} principais de ${Number(p.verseCount).toLocaleString('pt-BR')}` : allVerses.length.toLocaleString('pt-BR')})`;

    const versesHtml = allVerses.length
      ? `
        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">${escapeHtml(versesTitle)}</span>
            ${activeFilterBookName ? '<button type="button" class="pt-mini-btn" id="pt-clear-book-filter-2">Mostrar todos</button>' : ''}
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
              : '<span class="pt-section-sub">As menções deste livro estão além da amostra inicial de versículos.</span>'}
            ${remainingVerses > 0
              ? buildAutoLoadSentinelHtml({ id: 'pt-btn-more-verses', text: `Carregando mais passagens (${remainingVerses.toLocaleString('pt-BR')} restantes)...` })
              : ''}
          </div>
        </section>
      `
      : '';

    const normDis = normalizeAscii(p.disambiguation);
    const showDisambigPill = Boolean(
      p.disambiguation &&
      normDis !== normalizeAscii(p.name) &&
      (!p.surname || normDis !== normalizeAscii(p.surname))
    );

    const quickBarHtml = `
      <div class="pt-quick-bar">
        <div class="pt-quick-group">
          ${state.history.length > 0 ? '<button type="button" class="pt-quick-btn" id="pt-btn-prev-hist">&larr; Anterior</button>' : ''}
          ${hasTimelineDate ? '<button type="button" class="pt-quick-btn" id="pt-btn-open-timeline">Ver no Tempo</button>' : ''}
          <button type="button" class="pt-quick-btn" id="pt-btn-lookup-dict" title="Buscar ${escapeHtml(p.name)} nos dicionários disponíveis">Dicionário</button>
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
    `;

    const familyCount =
      (ctx.parents ? ctx.parents.length : 0) +
      (ctx.spouses ? ctx.spouses.length : 0) +
      (ctx.children ? ctx.children.length : 0) +
      (siblings.length) +
      (homonyms.length);
    const hasFamilyContent = Boolean(familyCount > 0);
    const hasSpeechesContent = Boolean(spkCtx && spkCtx.totalQuotes > 0);
    const hasPassagesContent = Boolean(bookCounts.length > 0 || allVerses.length > 0);

    const detailTabs = [];
    if (hasFamilyContent) {
      detailTabs.push({ id: 'family', label: 'Família', count: familyCount });
    }
    if (hasSpeechesContent) {
      detailTabs.push({ id: 'speeches', label: 'Falas', count: spkCtx.totalQuotes });
    }
    if (hasPassagesContent) {
      detailTabs.push({ id: 'passages', label: 'Passagens', count: p.verseCount || allVerses.length });
    }

    let activeDetailTab = state.detailTab || 'family';
    if (detailTabs.length && !detailTabs.some((t) => t.id === activeDetailTab)) {
      activeDetailTab = detailTabs[0].id;
      state.detailTab = activeDetailTab;
    }

    const detailTabsHtml = detailTabs.length > 1
      ? `
        <div class="pt-detail-tabs" role="tablist" aria-label="Seções do personagem">
          ${detailTabs.map((t) => `
            <button
              type="button"
              role="tab"
              aria-selected="${activeDetailTab === t.id ? 'true' : 'false'}"
              class="pt-detail-tab${activeDetailTab === t.id ? ' is-active' : ''}"
              data-pt-detail-tab="${t.id}"
            >
              <span>${escapeHtml(t.label)}</span>
              ${t.count > 0 ? `<span class="pt-detail-tab-count">${Number(t.count).toLocaleString('pt-BR')}</span>` : ''}
            </button>
          `).join('')}
        </div>
      `
      : '';

    const speechesTabHtml = (() => {
      if (!hasSpeechesContent) return '';
      const filteredSpk = state.speakerBookFilter > 0
        ? spkCtx.speeches.filter((s) => Number(s.book) === Number(state.speakerBookFilter))
        : spkCtx.speeches;
      const spkLimit = Math.max(60, Number(state.speakerShowLimit) || 60);
      const visibleSpk = filteredSpk.slice(0, spkLimit);
      const remainingSpk = Math.max(0, filteredSpk.length - visibleSpk.length);
      return `
        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">Falas na Bíblia (${Number(spkCtx.totalQuotes).toLocaleString('pt-BR')}${spkCtx.booksCount > 0 ? ` em ${spkCtx.booksCount} livro(s)` : ''})</span>
            ${spkCtx.primaryKindLabelPt ? `<span class="pt-meta-badge" style="background:var(--bg-app);color:var(--text-muted);">${escapeHtml(spkCtx.primaryKindLabelPt)}</span>` : ''}
          </div>
          ${spkCtx.bookCounts && spkCtx.bookCounts.length > 1 ? `
            <div class="pt-spk-filter-row">
              <button type="button" class="pt-mini-btn" data-pt-spk-book="0" style="${state.speakerBookFilter === 0 ? 'font-weight:700;border-color:var(--accent);color:var(--accent);' : ''}">Todos (${Number(spkCtx.totalQuotes).toLocaleString('pt-BR')})</button>
              ${spkCtx.bookCounts.slice(0, 14).map((bc) => `
                <button type="button" class="pt-mini-btn" data-pt-spk-book="${bc.book}" style="${state.speakerBookFilter === bc.book ? 'font-weight:700;border-color:var(--accent);color:var(--accent);' : ''}">
                  ${escapeHtml(bc.bookName)} (${Number(bc.count).toLocaleString('pt-BR')})
                </button>
              `).join('')}
            </div>
          ` : ''}
          <div class="pt-verses-wrap">
            ${visibleSpk.map((s) => {
              const cs = s.chapterStart || 1;
              const vs = s.verseStart || 1;
              const ce = s.chapterEnd || cs;
              const ve = s.verseEnd || vs;
              const baseCompact = formatCompactRef(s.book, cs, vs);
              const chipLabel = ce !== cs
                ? `${baseCompact}–${ce}:${ve}`
                : (ve > vs ? `${baseCompact}–${ve}` : baseCompact);
              const tip = `${s.speakerLabelPt || p.name}${s.deliveryType ? ` • ${s.deliveryType}` : ''} • ${s.refText}`;
              return `
                <button
                  type="button"
                  class="pt-verse-chip"
                  data-pt-nav-book="${s.book}"
                  data-pt-nav-chap="${cs}"
                  data-pt-nav-verse="${vs}"
                  title="${escapeHtml(tip)}"
                >${escapeHtml(chipLabel)}</button>
              `;
            }).join('')}
            ${remainingSpk > 0
              ? buildAutoLoadSentinelHtml({ id: 'pt-btn-more-speeches', text: `Carregando mais falas (${remainingSpk.toLocaleString('pt-BR')} restantes)...` })
              : ''}
          </div>
        </section>
      `;
    })();

    const activePanelHtml = activeDetailTab === 'speeches'
      ? speechesTabHtml
      : (activeDetailTab === 'passages'
        ? `${bookDistHtml}${versesHtml}`
        : `${lineageTreeHtml}${siblingsHtml}${homonymsHtml}`);

    bodyEl.innerHTML = `
      <div class="pt-family-wrap">
        <section class="pt-section-card pt-focus-card" style="--pt-gender-accent:${escapeHtml(accent)};">
          <div class="pt-focus-header">
            <div class="pt-focus-title-group">
              <h2 class="pt-focus-name">${escapeHtml(p.name)}</h2>
              ${p.surname ? `<span class="pt-focus-epithet">${escapeHtml(p.surname)}</span>` : ''}
              ${showDisambigPill ? `<span class="pt-focus-disambig">${escapeHtml(p.disambiguation)}</span>` : ''}
            </div>
          </div>

          ${quickBarHtml}
          ${alsoCalledHtml}
          ${badges.length ? `<div class="pt-badges-row">${badges.join('')}</div>` : ''}
          ${bioGridHtml}
          ${placesJourneyHtml}
          ${groupsHtml}
        </section>

        ${detailTabsHtml}
        ${activePanelHtml}

        <div class="pt-source-foot">
          Fonte: ${escapeHtml(ctx.sourceAttribution || 'Theographic Bible Metadata (CC BY-SA 4.0)')}${hasSpeechesContent ? ' • Banco de Falantes (Texto Original)' : ''}
        </div>
      </div>
    `;

    bodyEl.querySelector('#pt-btn-people-places')?.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
        detail: {
          initialTab: 'pessoas-lugares',
          initialPeoplePlaces: { mode: 'pessoa', personId: p.id }
        }
      }));
    });

    bodyEl.querySelector('#pt-also-toggle')?.addEventListener('click', () => {
      state.showAllAlsoCalled = !state.showAllAlsoCalled;
      renderFamilyView({ preserveScroll: true });
    });

    bodyEl.querySelectorAll('[data-pt-detail-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = String(btn.getAttribute('data-pt-detail-tab') || '').trim();
        if (!nextTab || nextTab === state.detailTab) return;
        state.detailTab = nextTab;
        renderFamilyView({ preserveScroll: true });
      });
    });

    bodyEl.querySelectorAll('[data-pt-spk-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.speakerBookFilter = Number(btn.getAttribute('data-pt-spk-book')) || 0;
        state.speakerShowLimit = 60;
        renderFamilyView({ preserveScroll: true });
      });
    });

    if (preserveScroll) {
      bodyEl.scrollTop = prevScrollTop;
    } else if (!applyPendingScrollIfAny()) {
      bodyEl.scrollTop = 0;
    }

    bodyEl.querySelector('#pt-btn-prev-hist')?.addEventListener('click', () => {
      if (state.history.length > 0) {
        const prevId = state.history.pop();
        selectPerson(prevId, { pushHistory: false, switchToFamily: true });
      }
    });

    bodyEl.querySelector('#pt-btn-open-timeline')?.addEventListener('click', () => {
      state.timelineEra = 'all';
      state.timelineQuery = '';
      state.timelineOnlyContemp = false;
      switchPeopleViewMode('timeline');
    });

    bodyEl.querySelector('#pt-btn-lookup-dict')?.addEventListener('click', () => {
      const fallbacks = [];
      if (p.surname) {
        fallbacks.push(`${p.name} ${p.surname}`);
      }
      if (p.disambiguation && !/^#\d+$/.test(p.disambiguation) && p.disambiguation.length <= 28) {
        fallbacks.push(`${p.name} ${p.disambiguation}`);
      }
      if (Array.isArray(p.alsoCalled)) {
        for (const al of p.alsoCalled) {
          if (al && al.name) fallbacks.push(al.name);
          if (al && al.originalName && al.originalName !== al.name) fallbacks.push(al.originalName);
        }
      }
      if (p.originalName && p.originalName.toLowerCase() !== p.name.toLowerCase()) {
        fallbacks.push(p.originalName);
      }

      closePeopleTreeModal();
      onLookupDictionary(p.name, {
        fallbackTerms: fallbacks,
        originalName: p.originalName || '',
        originVerse: Number(verse) || 0
      });
    });

    bodyEl.querySelectorAll('[data-pt-place-name]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const placeName = btn.getAttribute('data-pt-place-name') || '';
        const placeOrig = btn.getAttribute('data-pt-place-orig') || placeName;
        const rawLat = btn.getAttribute('data-pt-place-lat');
        const rawLon = btn.getAttribute('data-pt-place-lon');
        const lat = rawLat !== '' && rawLat !== null && Number.isFinite(Number(rawLat)) ? Number(rawLat) : null;
        const lon = rawLon !== '' && rawLon !== null && Number.isFinite(Number(rawLon)) ? Number(rawLon) : null;
        const kindLabel = btn.getAttribute('data-pt-place-kind') || 'Local';

        closePeopleTreeModal();
        onOpenPlace({
          name: placeName,
          originalName: placeOrig,
          lat,
          lon,
          personName: p.name,
          relationKind: kindLabel
        });
      });
    });

    bodyEl.querySelectorAll('[data-pt-open-group]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gIdx = Number(btn.getAttribute('data-pt-open-group'));
        if (!Number.isFinite(gIdx) || gIdx < 0) return;
        openGroupDetail(gIdx);
      });
    });

    bodyEl.querySelectorAll('[data-pt-book-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bId = Number(btn.getAttribute('data-pt-book-filter')) || 0;
        state.selectedBookFilter = state.selectedBookFilter === bId ? 0 : bId;
        state.showAllVerses = false;
        renderFamilyView({ preserveScroll: true });
      });
    });

    const clearBookFilter = () => {
      state.selectedBookFilter = 0;
      state.showAllVerses = false;
      renderFamilyView({ preserveScroll: true });
    };
    bodyEl.querySelector('#pt-clear-book-filter')?.addEventListener('click', clearBookFilter);
    bodyEl.querySelector('#pt-clear-book-filter-2')?.addEventListener('click', clearBookFilter);

    bindAutoLoadSentinel(bodyEl, '#pt-btn-more-speeches', () => {
      state.speakerShowLimit = (Number(state.speakerShowLimit) || 60) + 80;
      renderFamilyView({ preserveScroll: true });
    }, { root: bodyEl });

    bindAutoLoadSentinel(bodyEl, '#pt-btn-more-verses', () => {
      state.showAllVerses = true;
      renderFamilyView({ preserveScroll: true });
    }, { root: bodyEl });

    bindPersonAndVerseClicks(bodyEl);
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

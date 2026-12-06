import { getBookName, formatReference } from '../core/canon.js';
import { appLogger } from '../core/logger.js';
import {
  getWorkspaceState,
  patchWorkspaceState
} from '../core/workspace-state.js';
import {
  setWorkspaceTopbarConfig,
  clearWorkspaceTopbarOwner,
  getWorkspaceTopbarAnchorTop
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

function ensurePeopleTopbarMenuStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('pt-topbar-menu-styles')) return;

  const st = document.createElement('style');
  st.id = 'pt-topbar-menu-styles';
  st.textContent = `
    .pt-header.hidden {
      display: none !important;
    }
    .pt-menu-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1535;
      background: rgba(12, 16, 22, 0.34);
    }
    .pt-menu-panel {
      position: fixed;
      top: 60px;
      z-index: 1540;
      width: min(304px, calc(100vw - 20px));
      max-height: min(80vh, 580px);
      overflow-y: auto;
      border-radius: var(--v3-radius-card, 10px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.34);
      padding: 6px 0;
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .pt-menu-panel--search {
      width: min(356px, calc(100vw - 16px));
      display: flex;
      flex-direction: column;
      overflow: hidden;
      padding: 0;
    }
    .pt-menu-sec {
      padding: 8px 14px 4px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted, #5a616a);
    }
    .pt-menu-sep {
      height: 1px;
      background: var(--border, rgba(31, 35, 40, 0.12));
      margin: 5px 0;
    }
    .pt-menu-item {
      width: 100%;
      min-height: 42px;
      padding: 8px 14px;
      border: 0;
      background: transparent;
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13.8px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .pt-menu-item:hover {
      background: var(--bg-app, #f5f1e8);
    }
    .pt-menu-item.is-active {
      color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }
    .pt-menu-badge {
      font-size: 12px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
      max-width: 136px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .pt-menu-item.is-active .pt-menu-badge {
      color: var(--accent, #274c77);
    }
    .pt-menu-search-head {
      padding: 10px 12px 8px;
      display: flex;
      flex-direction: column;
      gap: 7px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
    .pt-menu-search-head .pt-search-input {
      min-height: 36px;
      font-size: 13.8px;
    }
    .pt-menu-search-head .pt-group-select {
      min-height: 34px;
      font-size: 12.8px;
    }
    .pt-menu-search-results {
      flex: 1 1 auto;
      min-height: 120px;
      max-height: min(46vh, 320px);
      overflow-y: auto;
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      -webkit-overflow-scrolling: touch;
    }
    .pt-menu-search-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 12px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
  `;
  document.head.appendChild(st);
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

function formatPersonSubtitle(p) {
  const parts = [];
  if (p.disambiguation && (!p.surname || p.disambiguation.toLowerCase() !== p.surname.toLowerCase())) {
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
    parts.push(`${p.verseCount} ${p.verseCount === 1 ? 'menção' : 'menções'}`);
  }
  if (!p.isProperName) {
    parts.push('anônimo');
  }
  if (!parts.length && p.originalName && p.originalName.toLowerCase() !== p.name.toLowerCase()) {
    parts.push(p.originalName);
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
    >&#128205; ${escapeHtml(place.name)}</button>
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
    history: [],
    searchQuery: savedMem && typeof savedMem.searchQuery === 'string' ? savedMem.searchQuery : '',
    selectedGroupIdx: savedMem && Number.isFinite(Number(savedMem.selectedGroupIdx))
      ? Number(savedMem.selectedGroupIdx)
      : -1,
    filterGender: savedMem && typeof savedMem.filterGender === 'string' ? savedMem.filterGender : '',
    filterProper: savedMem && typeof savedMem.filterProper === 'string' ? savedMem.filterProper : 'all',
    searchResults: [],
    searchBuilt: false,
    timelineEra: savedMem && typeof savedMem.timelineEra === 'string' ? savedMem.timelineEra : 'all',
    timelineCompleteness: savedMem && savedMem.timelineCompleteness === 'both' ? 'both' : 'all',
    timelineQuery: savedMem && typeof savedMem.timelineQuery === 'string' ? savedMem.timelineQuery : '',
    timelineBuilt: false,
    timelinePeopleCache: null,
    selectedBookFilter: 0,
    showAllVerses: false,
    // Estado da aba Grupos
    activeGroupIndex: startGroupIdx,
    groupDetailContext: null,
    groupRelatedEvents: [],
    groupCategoryFilter: savedMem && typeof savedMem.groupCategory === 'string' ? savedMem.groupCategory : 'all',
    groupSearchQuery: savedMem && typeof savedMem.groupQuery === 'string' ? savedMem.groupQuery : '',
    groupBookFilter: 0,
    showAllGroupMembers: false,
    showAllGroupVerses: false,
    activeTopMenu: '', // '' | 'view' | 'search'
    loadSeq: 0
  };

  function persistPeopleState(extra = {}) {
    patchWorkspaceState('people', {
      mode: state.viewMode,
      personId: state.activePersonId,
      groupIndex: state.activeGroupIndex,
      groupCategory: state.groupCategoryFilter,
      groupQuery: state.groupSearchQuery,
      searchQuery: state.searchQuery,
      selectedGroupIdx: state.selectedGroupIdx,
      filterGender: state.filterGender,
      filterProper: state.filterProper,
      timelineEra: state.timelineEra,
      timelineCompleteness: state.timelineCompleteness,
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
  let popupSearchDebounce = null;
  let popupSearchSeq = 0;

  function hasAnySearchFilter() {
    return Boolean(
      state.searchQuery.trim() ||
      state.selectedGroupIdx >= 0 ||
      state.filterGender ||
      state.filterProper !== 'all'
    );
  }

  function closeTopMenus() {
    if (popupSearchDebounce) {
      window.clearTimeout(popupSearchDebounce);
      popupSearchDebounce = null;
    }
    state.activeTopMenu = '';
    if (menuHostEl) menuHostEl.innerHTML = '';
    syncUnifiedTopbar();
  }

  function getBox1PositionStyle() {
    const topPx = getWorkspaceTopbarAnchorTop();
    const rect = document.getElementById('ws-top-box1')?.getBoundingClientRect();
    const leftPx = rect
      ? Math.max(8, Math.min(window.innerWidth - 280, Math.round(rect.left)))
      : 10;
    return `top:${topPx}px;left:${leftPx}px;`;
  }

  function getBox2PositionStyle() {
    const topPx = getWorkspaceTopbarAnchorTop();
    const rect = document.getElementById('btn-ws-top-secondary')?.getBoundingClientRect();
    if (rect && window.innerWidth > 540) {
      const leftPx = Math.max(8, Math.min(window.innerWidth - 368, Math.round(rect.left)));
      return `top:${topPx}px;left:${leftPx}px;`;
    }
    return `top:${topPx}px;right:8px;`;
  }

  function getPrimaryBoxLabel() {
    if (state.viewMode === 'family') return 'Árvore';
    if (state.viewMode === 'groups') return 'Grupos';
    if (state.viewMode === 'timeline') return 'Tempo';
    return 'Personagens';
  }

  function getSecondaryBoxLabel() {
    const q = state.searchQuery.trim();
    if (q) return `Buscar: "${q}"`;
    if (state.selectedGroupIdx >= 0) {
      const grp = getAllPeopleGroups().find((g) => g.index === state.selectedGroupIdx);
      if (grp) return `Buscar • ${grp.name}`;
    }
    if (state.filterGender === 'M') return 'Buscar • Homens';
    if (state.filterGender === 'F') return 'Buscar • Mulheres';
    if (state.filterProper === 'proper') return 'Buscar • Próprios';
    if (state.filterProper === 'anonymous') return 'Buscar • Anônimos';
    return 'Buscar';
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

  // Dropdown da Caixa 1: Árvore, Grupos e Tempo
  function openPrimaryViewDropdown() {
    if (!menuHostEl) return;
    state.activeTopMenu = 'view';
    syncUnifiedTopbar();

    const focusPerson = state.familyContext && state.familyContext.person;
    const allGroups = getAllPeopleGroups();
    const eraLabels = {
      all: 'Todas',
      patriarchs: 'Patriarcas',
      exodus_judges: 'Êxodo/Juízes',
      monarchy: 'Reis',
      exile: 'Exílio',
      nt: 'NT'
    };

    const treeHint = focusPerson ? getPersonDisplayName(focusPerson) : 'Genealogia';
    const grpHint = (state.activeGroupIndex >= 0 && state.groupDetailContext && state.groupDetailContext.group)
      ? state.groupDetailContext.group.name
      : `${allGroups.length} grupos`;
    const timeHint = eraLabels[state.timelineEra] || 'Cronologia';

    menuHostEl.innerHTML = `
      <div class="pt-menu-backdrop" id="pt-menu-bg"></div>
      <div class="pt-menu-panel" style="${getBox1PositionStyle()}">
        <div class="pt-menu-sec">Personagens</div>
        <button type="button" class="pt-menu-item${state.viewMode === 'family' ? ' is-active' : ''}" data-pt-pick-view="family">
          <span>Árvore</span>
          <span class="pt-menu-badge">${escapeHtml(treeHint)}</span>
        </button>
        <button type="button" class="pt-menu-item${state.viewMode === 'groups' ? ' is-active' : ''}" data-pt-pick-view="groups">
          <span>Grupos</span>
          <span class="pt-menu-badge">${escapeHtml(grpHint)}</span>
        </button>
        <button type="button" class="pt-menu-item${state.viewMode === 'timeline' ? ' is-active' : ''}" data-pt-pick-view="timeline">
          <span>Tempo</span>
          <span class="pt-menu-badge">${escapeHtml(timeHint)}</span>
        </button>
      </div>
    `;

    menuHostEl.querySelector('#pt-menu-bg')?.addEventListener('click', closeTopMenus);
    menuHostEl.querySelectorAll('[data-pt-pick-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchPeopleViewMode(btn.getAttribute('data-pt-pick-view') || 'family');
      });
    });
  }

  function togglePrimaryViewDropdown() {
    if (state.activeTopMenu === 'view') closeTopMenus();
    else openPrimaryViewDropdown();
  }

  // Dropdown da Caixa 2: Buscar (pesquisa + filtros + resultados clicáveis dentro da caixa)
  function openSearchDropdown() {
    if (!menuHostEl) return;
    state.activeTopMenu = 'search';
    syncUnifiedTopbar();

    const allGroups = getAllPeopleGroups();
    const groupOptionsHtml = allGroups.map((g) => {
      const countTag = g.memberCount > 0 ? ` (${g.memberCount})` : '';
      return `<option value="${g.index}"${state.selectedGroupIdx === g.index ? ' selected' : ''}>${escapeHtml(g.name)}${escapeHtml(countTag)}</option>`;
    }).join('');

    menuHostEl.innerHTML = `
      <div class="pt-menu-backdrop" id="pt-menu-bg"></div>
      <div class="pt-menu-panel pt-menu-panel--search" style="${getBox2PositionStyle()}">
        <div class="pt-menu-search-head">
          <input
            type="search"
            class="pt-search-input"
            id="pt-pop-search-inp"
            placeholder="Nome, epíteto, apelido, local ou grupo..."
            value="${escapeHtml(state.searchQuery)}"
            autocomplete="off"
          />

          <div class="pt-group-filter-row" style="margin:0;">
            ${allGroups.length ? `
              <select class="pt-group-select" id="pt-pop-group-sel" aria-label="Filtrar por grupo bíblico">
                <option value="-1">Todos os grupos (${allGroups.length})</option>
                ${groupOptionsHtml}
              </select>
            ` : ''}
            <button type="button" class="pt-mini-clear-btn" id="pt-pop-clear" style="${hasAnySearchFilter() ? '' : 'display:none;'}">Limpar</button>
          </div>

          <div class="pt-filter-chips-bar" id="pt-pop-chips" style="margin:0;">
            <button type="button" class="pt-filter-chip${state.filterGender === '' ? ' is-active' : ''}" data-pt-pop-g="">Todos</button>
            <button type="button" class="pt-filter-chip${state.filterGender === 'M' ? ' is-active' : ''}" data-pt-pop-g="M">Homens</button>
            <button type="button" class="pt-filter-chip${state.filterGender === 'F' ? ' is-active' : ''}" data-pt-pop-g="F">Mulheres</button>
            <span class="pt-filter-sep" aria-hidden="true"></span>
            <button type="button" class="pt-filter-chip${state.filterProper === 'all' ? ' is-active' : ''}" data-pt-pop-p="all">Todos</button>
            <button type="button" class="pt-filter-chip${state.filterProper === 'proper' ? ' is-active' : ''}" data-pt-pop-p="proper">Próprios</button>
            <button type="button" class="pt-filter-chip${state.filterProper === 'anonymous' ? ' is-active' : ''}" data-pt-pop-p="anonymous">Anônimos</button>
          </div>
        </div>

        <div class="pt-menu-search-results" id="pt-pop-results">
          <div style="padding:10px;font-size:13px;color:var(--text-muted);">Carregando personagens...</div>
        </div>

        <div class="pt-menu-search-foot">
          <span class="pt-search-meta" id="pt-pop-meta" style="margin:0;"></span>
          <button type="button" class="pt-mini-btn" id="pt-pop-open-full">Abrir em tela cheia</button>
        </div>
      </div>
    `;

    const popInp = menuHostEl.querySelector('#pt-pop-search-inp');
    const popGrp = menuHostEl.querySelector('#pt-pop-group-sel');
    const popClear = menuHostEl.querySelector('#pt-pop-clear');
    const popResults = menuHostEl.querySelector('#pt-pop-results');
    const popMeta = menuHostEl.querySelector('#pt-pop-meta');

    const syncInlineSearchViewIfVisible = () => {
      if (state.viewMode === 'search' && state.searchBuilt && bodyEl) {
        const mainInp = bodyEl.querySelector('#pt-search-input');
        const mainGrp = bodyEl.querySelector('#pt-group-select');
        if (mainInp && mainInp.value !== state.searchQuery) mainInp.value = state.searchQuery;
        if (mainGrp) mainGrp.value = String(state.selectedGroupIdx);
        runSearchAndRender();
      }
    };

    const syncPopChips = () => {
      menuHostEl.querySelectorAll('[data-pt-pop-g]').forEach((b) => {
        b.classList.toggle('is-active', (b.getAttribute('data-pt-pop-g') || '') === state.filterGender);
      });
      menuHostEl.querySelectorAll('[data-pt-pop-p]').forEach((b) => {
        b.classList.toggle('is-active', (b.getAttribute('data-pt-pop-p') || 'all') === state.filterProper);
      });
      if (popClear) popClear.style.display = hasAnySearchFilter() ? '' : 'none';
      syncUnifiedTopbar();
    };

    const runPopupSearch = async () => {
      if (!popResults || state.activeTopMenu !== 'search') return;
      const mySeq = ++popupSearchSeq;
      const rows = await searchPeople(state.searchQuery, {
        limit: 45,
        groupIndex: state.selectedGroupIdx,
        gender: state.filterGender,
        properFilter: state.filterProper
      });
      if (mySeq !== popupSearchSeq || state.activeTopMenu !== 'search' || activeOverlay !== overlay) return;

      syncPopChips();
      if (popMeta) {
        popMeta.textContent = rows.length
          ? `${rows.length}${rows.length >= 45 ? '+' : ''} encontrado(s)`
          : 'Nenhum encontrado';
      }

      if (!rows.length) {
        popResults.innerHTML = '<div style="padding:12px;font-size:13px;color:var(--text-muted);text-align:center;">Nenhum personagem encontrado com este filtro.</div>';
        return;
      }

      popResults.innerHTML = rows.map((p) => buildPersonCardHtml(p, {
        isFocus: Number(p.id) === Number(state.activePersonId)
      })).join('');
    };

    menuHostEl.querySelector('#pt-menu-bg')?.addEventListener('click', closeTopMenus);

    popInp?.addEventListener('input', () => {
      state.searchQuery = popInp.value || '';
      persistPeopleState({ scrollTop: 0 });
      syncPopChips();
      if (popupSearchDebounce) window.clearTimeout(popupSearchDebounce);
      popupSearchDebounce = window.setTimeout(() => {
        runPopupSearch();
        syncInlineSearchViewIfVisible();
      }, 150);
    });

    popGrp?.addEventListener('change', () => {
      const val = Number(popGrp.value);
      state.selectedGroupIdx = Number.isFinite(val) ? val : -1;
      persistPeopleState({ scrollTop: 0 });
      runPopupSearch();
      syncInlineSearchViewIfVisible();
    });

    menuHostEl.querySelector('#pt-pop-chips')?.addEventListener('click', (ev) => {
      const gBtn = ev.target.closest('[data-pt-pop-g]');
      if (gBtn) {
        state.filterGender = gBtn.getAttribute('data-pt-pop-g') || '';
        persistPeopleState({ scrollTop: 0 });
        runPopupSearch();
        syncInlineSearchViewIfVisible();
        return;
      }
      const pBtn = ev.target.closest('[data-pt-pop-p]');
      if (pBtn) {
        state.filterProper = pBtn.getAttribute('data-pt-pop-p') || 'all';
        persistPeopleState({ scrollTop: 0 });
        runPopupSearch();
        syncInlineSearchViewIfVisible();
      }
    });

    popClear?.addEventListener('click', () => {
      state.searchQuery = '';
      state.selectedGroupIdx = -1;
      state.filterGender = '';
      state.filterProper = 'all';
      if (popInp) popInp.value = '';
      if (popGrp) popGrp.value = '-1';
      persistPeopleState({ scrollTop: 0 });
      runPopupSearch();
      syncInlineSearchViewIfVisible();
    });

    popResults?.addEventListener('click', (ev) => {
      const card = ev.target.closest('[data-pt-open-id]');
      if (!card) return;
      const pid = Number(card.getAttribute('data-pt-open-id'));
      if (pid > 0) {
        closeTopMenus();
        selectPerson(pid, { pushHistory: true, switchToFamily: true });
      }
    });

    menuHostEl.querySelector('#pt-pop-open-full')?.addEventListener('click', () => {
      switchPeopleViewMode('search');
    });

    runPopupSearch();
    window.requestAnimationFrame(() => popInp?.focus());
  }

  function toggleSearchDropdown() {
    if (state.activeTopMenu === 'search') closeTopMenus();
    else openSearchDropdown();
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
      secondaryTitle: 'Buscar personagens e filtrar por grupo, gênero ou tipo',
      secondaryActive: state.activeTopMenu === 'search' || state.viewMode === 'search',
      secondaryHasDot: hasAnySearchFilter(),
      onSecondaryClick: toggleSearchDropdown,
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
    if (docked) clearWorkspaceTopbarOwner('people');
    window.removeEventListener('keydown', onKeyDown);
    if (searchDebounce) {
      window.clearTimeout(searchDebounce);
      searchDebounce = null;
    }
    if (popupSearchDebounce) {
      window.clearTimeout(popupSearchDebounce);
      popupSearchDebounce = null;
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

  function buildPersonCardHtml(p, { isFocus = false, roleTag = '' } = {}) {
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
          <span class="pt-section-label">Onde mais aparece (${bookCounts.length} livros)</span>
          ${activeBookFilter > 0
            ? `<button type="button" class="pt-mini-btn" id="${escapeHtml(clearBtnId)}">Todos os livros</button>`
            : '<span class="pt-section-sub">Proporção entre livros e % do total</span>'}
        </div>
        <div class="pt-book-dist-list">
          ${bookCounts.map((bc) => {
            const cnt = Number(bc.count) || 0;
            const barPct = Math.max(4, Math.min(100, Math.round((cnt / maxBookCount) * 100)));
            const rawShare = (cnt / totalMentionsRef) * 100;
            const shareLabel = rawShare > 0 && rawShare < 1 ? '<1%' : `${Math.round(rawShare)}%`;
            const isAct = Number(activeBookFilter) === Number(bc.book);
            const tip = `${bc.bookName}: ${cnt} de ${totalMentionsRef} passagens (${shareLabel})`;
            return `
              <button type="button" class="pt-book-dist-row${isAct ? ' is-active' : ''}" ${rowAttr}="${bc.book}" title="${escapeHtml(tip)}">
                <span class="pt-book-dist-name">${escapeHtml(bc.bookName)}</span>
                <span class="pt-book-dist-bar-wrap">
                  <span class="pt-book-dist-bar" style="width:${barPct}%;"></span>
                </span>
                <span class="pt-book-dist-count">
                  <span>${cnt}</span>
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
          <span class="pt-tree-tier-label">Pais e Mães (${parentEntries.length})</span>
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
    const focusMeta = [p.disambiguation, focusSpanText].filter(Boolean).join(' • ');

    tiers.push(`
      <div class="pt-tree-tier">
        <span class="pt-tree-tier-label">${spouses.length ? `Em foco e Cônjuge${spouses.length > 1 ? 's' : ''} (${spouses.length})` : 'Personagem em foco'}</span>
        <div class="pt-tree-center-row">
          <div class="pt-tree-focus-node" style="--pt-gender-accent:${escapeHtml(accent)};">
            <span class="pt-person-name">${escapeHtml(getPersonDisplayName(p))}</span>
            ${focusMeta ? `<span class="pt-person-sub">${escapeHtml(focusMeta)}</span>` : ''}
          </div>
          ${spouses.length ? `
            <span class="pt-spouse-link" aria-hidden="true">&amp;</span>
            <div class="pt-tree-spouses-col">
              ${spouses.map((sp) => buildPersonCardHtml(sp, { roleTag: 'Cônjuge' })).join('')}
            </div>
          ` : ''}
        </div>
      </div>
    `);

    if (children.length) {
      const gridCls = children.length > 1 ? 'pt-rel-grid' : 'pt-rel-list';
      tiers.push('<div class="pt-tree-connector" aria-hidden="true"></div>');
      tiers.push(`
        <div class="pt-tree-tier">
          <span class="pt-tree-tier-label">Filhos e Filhas (${children.length})</span>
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
        if (docked) openSearchDropdown();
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

    const alsoCalledHtml = Array.isArray(p.alsoCalled) && p.alsoCalled.length
      ? `<div class="pt-also-called"><strong>Também chamado(a) de:</strong> ${escapeHtml(p.alsoCalled.map((a) => a.name).join(', '))}</div>`
      : '';

    const badges = [];
    if (genderLabel) {
      const gCls = p.gender === 'F' ? ' pt-meta-badge--female' : ' pt-meta-badge--male';
      badges.push(`<span class="pt-meta-badge${gCls}">${escapeHtml(genderLabel)}</span>`);
    }
    if (p.isProperName) {
      badges.push('<span class="pt-meta-badge pt-meta-badge--proper">Nome próprio</span>');
    } else {
      badges.push('<span class="pt-meta-badge pt-meta-badge--anon" title="Personagem anônimo ou identificação descritiva na base">Personagem anônimo / título</span>');
    }

    if (isDivine) {
      badges.push('<span class="pt-meta-badge pt-meta-badge--eternal">Eterno</span>');
    } else if (isNonMortal) {
      badges.push('<span class="pt-meta-badge pt-meta-badge--eternal">Ser espiritual</span>');
    } else if (validAge) {
      badges.push(`<span class="pt-meta-badge pt-meta-badge--age">~${validAge} ${validAge === 1 ? 'ano' : 'anos'} de vida</span>`);
    } else {
      badges.push('<span class="pt-meta-badge pt-meta-badge--unknown">Idade indeterminada</span>');
    }

    if (p.verseCount > 0) {
      badges.push(`<span class="pt-meta-badge pt-meta-badge--mentions">${p.verseCount} ${p.verseCount === 1 ? 'menção' : 'menções'} na Bíblia</span>`);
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

    const groupsHtml = Array.isArray(p.groups) && p.groups.length
      ? `
        <div class="pt-groups-block">
          <span class="pt-bio-label">Grupos bíblicos (${p.groups.length})</span>
          <div class="pt-verses-wrap">
            ${p.groups.map((g) => `
              <button type="button" class="pt-group-chip" data-pt-open-group="${g.index}" title="Abrir ficha do grupo ${escapeHtml(g.name)}">
                <span>${escapeHtml(g.categoryIcon || '👥')} ${escapeHtml(g.name)}</span>
                ${g.memberCount > 0 ? `<span class="pt-group-count">(${g.memberCount})</span>` : ''}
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
            <span class="pt-section-label">Irmãos e Irmãs (${siblings.length})</span>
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
            <span class="pt-section-label">Outros com o nome "${escapeHtml(p.name)}" (${homonyms.length})</span>
          </div>
          <div class="pt-homonyms-wrap">
            ${homonyms.slice(0, 14).map((h) => {
              const hSub = h.disambiguation || h.surname || h.lifespanLabel || (h.verseCount > 0 ? `${h.verseCount} menções` : `#${h.id}`);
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
      ? `Passagens em ${activeFilterBookName} (${filteredVerses.length})`
      : `Passagens (${p.verseCount > allVerses.length ? `${allVerses.length} principais de ${p.verseCount}` : allVerses.length})`;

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
              ? `<button type="button" class="pt-mini-btn" id="pt-btn-more-verses">Mostrar mais (+${remainingVerses})</button>`
              : ''}
          </div>
        </section>
      `
      : '';

    const showDisambigPill = Boolean(
      p.disambiguation && (!p.surname || p.disambiguation.toLowerCase() !== p.surname.toLowerCase())
    );

    bodyEl.innerHTML = `
      <div class="pt-family-wrap">
        <section class="pt-section-card pt-focus-card" style="--pt-gender-accent:${escapeHtml(accent)};">
          <div class="pt-focus-header">
            <div class="pt-focus-title-group">
              <h2 class="pt-focus-name">${escapeHtml(p.name)}</h2>
              ${p.surname ? `<span class="pt-focus-epithet">${escapeHtml(p.surname)}</span>` : ''}
              ${showDisambigPill ? `<span class="pt-focus-disambig">${escapeHtml(p.disambiguation)}</span>` : ''}
              ${p.originalName && p.originalName.toLowerCase() !== p.name.toLowerCase()
                ? `<span class="pt-focus-orig">(${escapeHtml(p.originalName)})</span>`
                : ''}
            </div>
            <div class="pt-focus-actions">
              <button type="button" class="pt-dict-btn" id="pt-btn-lookup-dict" title="Buscar ${escapeHtml(p.name)} nos dicionários disponíveis">
                <span>Dicionário</span>
              </button>
            </div>
          </div>

          ${alsoCalledHtml}
          ${badges.length ? `<div class="pt-badges-row">${badges.join('')}</div>` : ''}
          ${bioGridHtml}
          ${groupsHtml}
        </section>

        ${lineageTreeHtml}
        ${siblingsHtml}
        ${homonymsHtml}
        ${bookDistHtml}
        ${versesHtml}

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

    bodyEl.querySelector('#pt-btn-more-verses')?.addEventListener('click', () => {
      state.showAllVerses = true;
      renderFamilyView({ preserveScroll: true });
    });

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
    const filteredVerses = state.groupBookFilter > 0
      ? allVerses.filter(([b]) => Number(b) === Number(state.groupBookFilter))
      : allVerses;
    const visibleVerses = state.showAllGroupVerses
      ? filteredVerses
      : filteredVerses.slice(0, INITIAL_VERSES_LIMIT);
    const remainingVerses = Math.max(0, filteredVerses.length - visibleVerses.length);
    const activeFilterBookName = state.groupBookFilter > 0 ? (getBookName(state.groupBookFilter) || '') : '';

    const versesTitle = activeFilterBookName
      ? `Passagens em ${activeFilterBookName} (${filteredVerses.length})`
      : `Passagens relacionadas (${ctx.totalVerseCount > allVerses.length ? `${allVerses.length} principais de ${ctx.totalVerseCount}` : allVerses.length})`;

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
              ? `<button type="button" class="pt-mini-btn" id="pt-btn-more-grp-verses">Mostrar mais (+${remainingVerses})</button>`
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
            <span class="pt-section-label">Eventos relacionados (${relEvents.length})</span>
          </div>
          <div class="pt-group-events-list">
            ${relEvents.map((ev) => {
              const metaBits = [ev.yearLabel, ev.eraShortLabel, ev.firstRangeLabel].filter(Boolean).join(' • ');
              return `
                <div class="pt-group-event-row">
                  <div class="pt-group-event-left">
                    <span class="pt-group-event-dot" style="background:${escapeHtml(ev.eraColor || '#2561a0')};"></span>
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
        <section class="pt-section-card pt-focus-card">
          <div class="pt-focus-header">
            <div class="pt-focus-title-group">
              <h2 class="pt-focus-name">${escapeHtml(g.categoryIcon || '👥')} ${escapeHtml(g.name)}</h2>
              ${g.originalName && g.originalName.toLowerCase() !== g.name.toLowerCase()
                ? `<span class="pt-focus-orig">(${escapeHtml(g.originalName)})</span>`
                : ''}
            </div>
            <button type="button" class="pt-mini-btn" id="pt-grp-back-list">&lsaquo; Todos os grupos</button>
          </div>

          <div class="pt-badges-row">
            <span class="pt-meta-badge pt-meta-badge--proper">${escapeHtml(g.categoryLabel || 'Grupo bíblico')}</span>
            <span class="pt-meta-badge pt-meta-badge--mentions">${members.length} ${members.length === 1 ? 'membro' : 'membros'}</span>
            ${ctx.totalVerseCount > 0 ? `<span class="pt-meta-badge">${ctx.totalVerseCount} ${ctx.totalVerseCount === 1 ? 'passagem' : 'passagens'}</span>` : ''}
          </div>

          ${g.description ? `<p class="pt-group-detail-desc">${escapeHtml(g.description)}</p>` : ''}
        </section>

        <section class="pt-section-card">
          <div class="pt-section-head">
            <span class="pt-section-label">Membros (${members.length})</span>
            <span class="pt-section-sub">Toque em um membro para abrir a árvore</span>
          </div>
          <div class="${shownMembers.length > 1 ? 'pt-rel-grid' : 'pt-rel-list'}">
            ${shownMembers.length
              ? shownMembers.map((m) => buildPersonCardHtml(m)).join('')
              : '<span class="pt-section-sub">Nenhum membro vinculado diretamente na base.</span>'}
          </div>
          ${remainingMembers > 0
            ? `<div style="margin-top:8px;"><button type="button" class="pt-mini-btn" id="pt-btn-more-grp-members">Mostrar todos os membros (+${remainingMembers})</button></div>`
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

    bodyEl.querySelector('#pt-btn-more-grp-members')?.addEventListener('click', () => {
      state.showAllGroupMembers = true;
      renderGroupDetailView({ preserveScroll: true });
    });

    bodyEl.querySelector('#pt-btn-more-grp-verses')?.addEventListener('click', () => {
      state.showAllGroupVerses = true;
      renderGroupDetailView({ preserveScroll: true });
    });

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
      return allGroups.filter((g) => {
        if (state.groupCategoryFilter !== 'all' && g.category !== state.groupCategoryFilter) return false;
        if (!q) return true;
        return normalizeAscii(`${g.name} ${g.originalName} ${g.categoryLabel || ''} ${g.description || ''}`).includes(q);
      });
    };

    const buildCardsHtml = (list) => (
      list.length
        ? list.map((g) => `
            <button type="button" class="pt-group-card" data-pt-open-group="${g.index}">
              <div class="pt-group-card-top">
                <span class="pt-group-card-title">${escapeHtml(g.categoryIcon || '👥')} ${escapeHtml(g.name)}</span>
                <span class="pt-person-arrow">&rsaquo;</span>
              </div>
              <div class="pt-group-card-meta">
                <span>${escapeHtml(g.categoryLabel || 'Grupo')}</span>
                <span>•</span>
                <span><strong>${g.memberCount}</strong> ${g.memberCount === 1 ? 'membro' : 'membros'}</span>
                ${g.totalVerseCount > 0 ? `<span>• ${g.totalVerseCount} pass.</span>` : ''}
              </div>
              ${g.description ? `<div class="pt-group-card-desc">${escapeHtml(g.description)}</div>` : ''}
            </button>
          `).join('')
        : '<div class="pt-empty-card"><p>Nenhum grupo encontrado para este filtro.</p></div>'
    );

    const catChipsHtml = [
      `<button type="button" class="pt-filter-chip${state.groupCategoryFilter === 'all' ? ' is-active' : ''}" data-pt-gcat="all">Todos (${allGroups.length})</button>`,
      ...categories.map((c) => (
        `<button type="button" class="pt-filter-chip${state.groupCategoryFilter === c.id ? ' is-active' : ''}" data-pt-gcat="${escapeHtml(c.id)}">${escapeHtml(c.icon)} ${escapeHtml(c.shortLabel)} (${c.count})</button>`
      ))
    ].join('');

    const filtered = filterGroups();

    bodyEl.innerHTML = `
      <div class="pt-groups-wrap">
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
        <div class="pt-group-cat-bar" id="pt-group-cat-bar">
          ${catChipsHtml}
        </div>
        <div class="pt-search-meta" id="pt-group-meta">${filtered.length} ${filtered.length === 1 ? 'grupo' : 'grupos'}</div>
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
      const next = filterGroups();
      if (metaEl) metaEl.textContent = `${next.length} ${next.length === 1 ? 'grupo' : 'grupos'}`;
      if (gridEl) gridEl.innerHTML = buildCardsHtml(next);
    });

    bodyEl.querySelector('#pt-group-cat-bar')?.addEventListener('click', (ev) => {
      const chip = ev.target.closest('[data-pt-gcat]');
      if (!chip) return;
      state.groupCategoryFilter = chip.getAttribute('data-pt-gcat') || 'all';
      persistPeopleState({ scrollTop: 0 });
      renderGroupsIndexView();
    });

    gridEl?.addEventListener('click', (ev) => {
      const card = ev.target.closest('[data-pt-open-group]');
      if (!card) return;
      const gIdx = Number(card.getAttribute('data-pt-open-group'));
      if (Number.isFinite(gIdx) && gIdx >= 0) {
        openGroupDetail(gIdx);
      }
    });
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

    const filtered = state.timelineCompleteness === 'both'
      ? eraAndQueryFiltered.filter(hasBothValidLifeYears)
      : eraAndQueryFiltered;

    filtered.sort((a, b) => {
      const aStart = a.birthYear !== null ? a.birthYear : a.deathYear;
      const bStart = b.birthYear !== null ? b.birthYear : b.deathYear;
      if (aStart !== bStart) return aStart - bStart;
      return (b.verseCount - a.verseCount) || a.name.localeCompare(b.name, 'pt');
    });

    const ticks = [0, 0.25, 0.5, 0.75, 1].map((frac) => ({
      pct: frac * 100,
      label: formatTimelineYearAxisLabel(bounds.start + span * frac)
    }));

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
      const spanTag = validAge ? `${validAge}a` : '';
      const displayLabel = getTimelinePersonLabel(p, dupNormNames);

      return `
        <button type="button" class="pt-tl-row${isFocus ? ' is-focus' : ''}" data-pt-open-id="${p.id}" title="${escapeHtml(`${displayLabel} (${p.lifespanLabel || ''})`)}">
          <div class="pt-tl-person-col">
            <span class="pt-tl-name">${escapeHtml(displayLabel)}</span>
            <span class="pt-tl-years">${escapeHtml(p.lifespanLabel || '—')}</span>
          </div>
          <div class="pt-tl-track">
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
        chip.textContent = `Todos com data (${totalInEra})`;
      } else if (mode === 'both') {
        chip.textContent = `Nascimento e morte (${totalBothInEra})`;
      }
    });

    const summaryEl = bodyEl.querySelector('#pt-tl-summary');
    if (summaryEl) {
      summaryEl.textContent = `${bounds.label} • ${filtered.length} ${filtered.length === 1 ? 'personagem' : 'personagens'}`;
    }

    const chartEl = bodyEl.querySelector('#pt-tl-chart');
    if (chartEl) {
      chartEl.innerHTML = `
        <div class="pt-tl-scale-axis">
          ${ticks.map((t) => `<span class="pt-tl-scale-tick" style="left:${t.pct.toFixed(1)}%;">${escapeHtml(t.label)}</span>`).join('')}
        </div>
        ${rowsHtml || '<div class="pt-empty-card"><p>Nenhum personagem com data neste recorte.</p></div>'}
      `;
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
          <div class="pt-tl-toolbar">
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

            <div class="pt-tl-filter-group">
              <button type="button" class="pt-tl-chip${state.timelineEra === 'all' ? ' is-active' : ''}" data-pt-tl-era="all">Todas</button>
              <button type="button" class="pt-tl-chip${state.timelineEra === 'patriarchs' ? ' is-active' : ''}" data-pt-tl-era="patriarchs">Patriarcas</button>
              <button type="button" class="pt-tl-chip${state.timelineEra === 'exodus_judges' ? ' is-active' : ''}" data-pt-tl-era="exodus_judges">Êxodo/Juízes</button>
              <button type="button" class="pt-tl-chip${state.timelineEra === 'monarchy' ? ' is-active' : ''}" data-pt-tl-era="monarchy">Reis</button>
              <button type="button" class="pt-tl-chip${state.timelineEra === 'exile' ? ' is-active' : ''}" data-pt-tl-era="exile">Exílio</button>
              <button type="button" class="pt-tl-chip${state.timelineEra === 'nt' ? ' is-active' : ''}" data-pt-tl-era="nt">NT</button>
            </div>

            <div style="width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <div class="pt-tl-filter-group">
                <button type="button" class="pt-tl-chip${state.timelineCompleteness === 'all' ? ' is-active' : ''}" data-pt-tl-comp="all">Todos com data</button>
                <button type="button" class="pt-tl-chip${state.timelineCompleteness === 'both' ? ' is-active' : ''}" data-pt-tl-comp="both">Nascimento e morte</button>
              </div>
              <span class="pt-tl-summary" id="pt-tl-summary"></span>
            </div>
          </div>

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
      properFilter: state.filterProper
    });
    if (seq !== state.loadSeq || activeOverlay !== overlay) return;

    state.searchResults = rows;
    syncSearchFilterControls();

    if (metaBox) {
      if (!rows.length) {
        metaBox.textContent = 'Nenhum resultado para os filtros atuais.';
      } else {
        const suffix = rows.length >= 90 ? ' (exibindo os 90 mais citados)' : '';
        metaBox.textContent = `${rows.length} ${rows.length === 1 ? 'personagem encontrado' : 'personagens encontrados'}${suffix}`;
      }
    }

    if (!rows.length) {
      listBox.innerHTML = '<div class="pt-empty-card"><p>Nenhum personagem encontrado com esse filtro.</p></div>';
      return;
    }

    listBox.innerHTML = rows.map((p) => buildPersonCardHtml(p, {
      isFocus: Number(p.id) === Number(state.activePersonId)
    })).join('');
    bindPersonAndVerseClicks(listBox);
    applyPendingScrollIfAny();
  }

  function renderSearchView() {
    if (!bodyEl) return;
    state.timelineBuilt = false;

    if (!state.searchBuilt) {
      const allGroups = getAllPeopleGroups();
      const groupOptionsHtml = allGroups.map((g) => {
        const countTag = g.memberCount > 0 ? ` (${g.memberCount})` : '';
        return `<option value="${g.index}"${state.selectedGroupIdx === g.index ? ' selected' : ''}>${escapeHtml(g.name)}${escapeHtml(countTag)}</option>`;
      }).join('');

      bodyEl.innerHTML = `
        <div class="pt-search-wrap">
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
                <option value="-1">Todos os grupos (${allGroups.length})</option>
                ${groupOptionsHtml}
              </select>
            ` : ''}
            <button type="button" class="pt-mini-clear-btn" id="pt-clear-filters" style="${hasAnySearchFilter() ? '' : 'display:none;'}">Limpar filtros</button>
          </div>

          <div class="pt-filter-chips-bar" id="pt-filter-chips-bar">
            <button type="button" class="pt-filter-chip${state.filterGender === '' ? ' is-active' : ''}" data-pt-fgender="">Todos</button>
            <button type="button" class="pt-filter-chip${state.filterGender === 'M' ? ' is-active' : ''}" data-pt-fgender="M">Homens</button>
            <button type="button" class="pt-filter-chip${state.filterGender === 'F' ? ' is-active' : ''}" data-pt-fgender="F">Mulheres</button>
            <span class="pt-filter-sep" aria-hidden="true"></span>
            <button type="button" class="pt-filter-chip${state.filterProper === 'all' ? ' is-active' : ''}" data-pt-fproper="all">Qualquer tipo</button>
            <button type="button" class="pt-filter-chip${state.filterProper === 'proper' ? ' is-active' : ''}" data-pt-fproper="proper">Nomes próprios</button>
            <button type="button" class="pt-filter-chip${state.filterProper === 'anonymous' ? ' is-active' : ''}" data-pt-fproper="anonymous">Anônimos</button>
          </div>

          <div class="pt-search-meta" id="pt-search-meta"></div>
          <div class="pt-rel-list" id="pt-search-results"></div>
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
        }
      });

      bodyEl.querySelector('#pt-clear-filters')?.addEventListener('click', () => {
        state.searchQuery = '';
        state.selectedGroupIdx = -1;
        state.filterGender = '';
        state.filterProper = 'all';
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
          closePeopleTreeModal();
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
          <h3>Base de personagens e genealogia não encontrada</h3>
          <p>A base offline do Theographic não está disponível neste build.</p>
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

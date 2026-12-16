import { appLogger } from '../core/logger.js';
import { eventBus, EVENTS } from '../core/events.js';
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
  isLibraryReaderAvailable,
  getLibraryPrefs,
  updateLibraryPrefs,
  buildGroupTree,
  splitGroupBreadcrumbs,
  formatLibraryPubYear,
  getLibrarySummary,
  getCachedLibrarySummary,
  getLibraryFacets,
  queryLibraryBooks,
  updateLibraryBookMeta,
  removeLibraryBooksBatch,
  getBookCoverDataUrl,
  invalidateBookCoverCache,
  clearLibraryNativeImageCache
} from '../formats/library-service.js';
import {
  openLibraryAiOrganizerModal,
  closeLibraryAiOrganizerModal
} from './library-ai-organizer.js';
import {
  openLibraryCoverBatchModal,
  openSingleBookCoverPickerModal,
  closeLibraryCoverManagerModal
} from './library-cover-manager.js';
import {
  openLocalBackupDialog,
  openFoldersAndAddDialog,
  openCreateGroupDialog,
  openManageGroupDialog,
  openEditBookDialog
} from './library-dialogs.js';
import { mountLibraryReader } from './library-reader-view.js';
import {
  registerOrActivateTab,
  updateTabMeta
} from './app-tabs-manager.js';
import { renderUiIcon } from './ui-icons.js';
import { getPdfReviewedBadge } from '../formats/library-pdf-ocr-service.js';

const PAGE_SIZE = 80;
const UI_REV = 6;
const LIBRARY_TAB_ID = 'ws:library';

const ICON_FILTER_SVG =
  '<svg class="ui-ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
  'stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<polygon points="3 5 21 5 14 13 14 19 10 21 10 13 3 5"></polygon></svg>';

const ICON_OPEN_BOOK_SVG =
  '<svg class="ui-ic" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
  'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H11v17H4.5A2.5 2.5 0 0 0 2 22z"></path>' +
  '<path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H13v17h6.5A2.5 2.5 0 0 1 22 22z"></path></svg>';

const ICON_TAG_SVG =
  '<svg class="ui-ic" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
  'stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path>' +
  '<line x1="7" y1="7" x2="7.01" y2="7"></line></svg>';

function renderPinSvg(active) {
  return (
    '<svg class="ui-ic" width="14" height="14" viewBox="0 0 24 24" ' +
    `fill="${active ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.85" ` +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 17v5"></path>' +
    '<path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"></path>' +
    '</svg>'
  );
}

function renderStarSvg(active) {
  return (
    '<svg class="ui-ic" width="15" height="15" viewBox="0 0 24 24" ' +
    `fill="${active ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" ` +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<polygon points="12 2.6 14.9 8.5 21.4 9.4 16.7 14 17.8 20.5 12 17.4 6.2 20.5 7.3 14 2.6 9.4 9.1 8.5 12 2.6"></polygon>' +
    '</svg>'
  );
}

let activeOverlay = null;
let activeCleanup = null;
let activeController = null;

// Sufixos dos PDFs gerados pelo app (mesma lista do nativo,
// LibraryCatalogDb.GENERATED_SUFFIXES): reserva para reconhecer um livro
// manipulado localmente mesmo sem vínculo corrected_from gravado.
const GENERATED_CORRECTED_SUFFIXES = [
  ' (páginas separadas)',
  ' (paginas separadas)',
  ' (texto vertical corrigido)',
  ' (corrigido e separado)',
  ' (corrigido por ia)'
];

function hasGeneratedCorrectedSuffix(fileName) {
  const low = String(fileName || '').trim().toLowerCase();
  if (!low.endsWith('.pdf')) return false;
  const base = low.slice(0, -4).trim().replace(/\s+\d+$/, '').trim();
  return GENERATED_CORRECTED_SUFFIXES.some((suf) => base.endsWith(suf));
}

// Livro manipulado/corrigido localmente: flag do catálogo (coluna já
// selecionada na consulta da estante, sem custo quadrático) ou sufixo
// gerado no nome do arquivo.
function isLocallyCorrectedBook(book) {
  if (!book) return false;
  if (book.isCorrectedVersion) return true;
  if (String(book.correctedFromPath || '').trim()) return true;
  return hasGeneratedCorrectedSuffix(book.fileName);
}

// Só tem "reverter" quem está vinculado a um original conhecido.
function hasLinkedOriginal(book) {
  return Boolean(book && String(book.correctedFromPath || '').trim());
}

function correctedBadgeHtml(book) {
  if (!isLocallyCorrectedBook(book)) return '';
  const reviewed = getPdfReviewedBadge(book.path)
    ? ' <span class="lib-corrected-badge" title="Revisor dos corrigidos: aprovado página por página, sem defeitos">Revisado</span>'
    : '';
  return '<span class="lib-corrected-badge" title="Versão corrigida localmente pelo aplicativo">Corrigido</span>' + reviewed;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function shortFolderLabel(path) {
  const clean = String(path || '').trim();
  if (!clean) return '';
  const stripped = clean
    .replace(/^\/storage\/[^/]+\//i, '')
    .replace(/^\/sdcard\//i, '');
  return stripped || clean;
}

function formatTitleFilterLabel(rawVal) {
  const tf = String(rawVal || '').trim();
  if (!tf) return '';
  if (tf.startsWith('INITIAL:')) {
    const code = tf.slice('INITIAL:'.length).trim();
    return code === '#' ? 'Título: 0–9 / Símbolos' : `Título: Letra ${code}`;
  }
  return `Título: ${tf}`;
}

function serializeOpenBookSnapshot(book) {
  if (!book || !book.path) return null;
  return {
    id: Number(book.id) || 0,
    path: String(book.path || ''),
    title: String(book.title || ''),
    fileName: String(book.fileName || ''),
    format: String(book.format || ''),
    author: String(book.author || ''),
    bookGenre: String(book.bookGenre || ''),
    subject: String(book.subject || ''),
    publisher: String(book.publisher || ''),
    pubYear: Number(book.pubYear) || 0,
    categoryPath: String(book.categoryPath || ''),
    coverPath: String(book.coverPath || ''),
    currentPage: Number(book.currentPage) || 0,
    totalPages: Number(book.totalPages) || 0,
    currentChapter: Number(book.currentChapter) || 0,
    progressPct: Number(book.progressPct) || 0,
    isFavorite: Boolean(book.isFavorite),
    isPinned: Boolean(book.isPinned)
  };
}

export function ensureLibraryStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('library-stylesheet')) return;
  const link = document.createElement('link');
  link.id = 'library-stylesheet';
  link.rel = 'stylesheet';
  link.href = 'css/library.css';
  document.head.appendChild(link);
}

export function closeLibraryModal({ destroy = false } = {}) {
  closeLibraryAiOrganizerModal();
  closeLibraryCoverManagerModal({ removeFromTabs: false });

  if (!destroy && activeController && activeController.docked && activeOverlay && activeOverlay.isConnected) {
    activeController.suspend();
    return;
  }

  activeController = null;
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

export function destroyLibraryModal() {
  closeLibraryModal({ destroy: true });
}

export async function openLibraryModal({
  docked = false,
  restoreMemory = false,
  onNavigateBible = null,
  onToast = () => {}
} = {}) {
  ensureLibraryStyles();

  if (docked && activeController && activeController.docked && activeOverlay && activeOverlay.isConnected) {
    activeController.resume({ onNavigateBible, onToast });
    return;
  }

  closeLibraryModal({ destroy: true });

  let currentOnNavigateBible = onNavigateBible;
  let currentOnToast = typeof onToast === 'function' ? onToast : () => {};
  const emitToast = (msg) => {
    try {
      if (typeof currentOnToast === 'function') currentOnToast(msg);
    } catch (err) { /* noop */ }
  };

  const savedMem = restoreMemory ? getWorkspaceState('library') : null;
  const savedRev = savedMem ? (Number(savedMem.uiRev) || 0) : 0;
  const hasRecentRev = savedRev >= 2;
  const hasV5Rev = savedRev >= 5;
  const libPrefs = getLibraryPrefs();

  const resolveViewMode = () => {
    const candidate = hasRecentRev ? savedMem.viewMode : libPrefs.viewMode;
    if (candidate === 'shelf' || candidate === 'grid' || candidate === 'list') {
      return hasRecentRev ? candidate : 'shelf';
    }
    return 'shelf';
  };

  const resolveShowAllSubgroups = () => {
    if (hasRecentRev && typeof savedMem.showAllSubgroups === 'boolean') {
      return savedMem.showAllSubgroups;
    }
    if (typeof libPrefs.showAllSubgroups === 'boolean') {
      return libPrefs.showAllSubgroups;
    }
    return false;
  };

  const resolveInitialNavSection = () => {
    if (hasV5Rev && typeof savedMem.navSection === 'string') {
      const valid = ['personal', 'titles', 'authors', 'genres', 'subjects', 'publishers', 'years', 'folders', 'ratings'];
      if (valid.includes(savedMem.navSection)) return savedMem.navSection;
    }
    return 'personal';
  };

  const resolveInitialYear = () => {
    if (!hasV5Rev) return 0;
    const raw = Math.trunc(Number(savedMem.year) || 0);
    return raw === -1 ? -1 : Math.max(0, raw);
  };

  const savedOpenBook = (restoreMemory && savedMem && savedMem.openBook && savedMem.openBook.path)
    ? { ...savedMem.openBook }
    : null;
  const savedLoadedCount = (hasRecentRev && Number(savedMem.loadedCount) > PAGE_SIZE)
    ? Math.min(600, Math.ceil(Number(savedMem.loadedCount) / PAGE_SIZE) * PAGE_SIZE)
    : PAGE_SIZE;

  const state = {
    tab: (hasRecentRev && typeof savedMem.tab === 'string' && savedMem.tab) ? savedMem.tab : 'all',
    categoryPath: (hasRecentRev && typeof savedMem.categoryPath === 'string') ? savedMem.categoryPath : '',
    titleFilter: (hasV5Rev && typeof savedMem.titleFilter === 'string') ? savedMem.titleFilter : '',
    author: (hasV5Rev && typeof savedMem.author === 'string') ? savedMem.author : '',
    bookGenre: (hasV5Rev && typeof savedMem.bookGenre === 'string') ? savedMem.bookGenre : '',
    subject: (hasV5Rev && typeof savedMem.subject === 'string') ? savedMem.subject : '',
    publisher: (hasV5Rev && typeof savedMem.publisher === 'string') ? savedMem.publisher : '',
    year: resolveInitialYear(),
    folderPath: (hasRecentRev && typeof savedMem.folderPath === 'string') ? savedMem.folderPath : '',
    rating: (hasRecentRev && Number(savedMem.rating) > 0) ? Number(savedMem.rating) : 0,
    includeSubgroups: (hasRecentRev && typeof savedMem.includeSubgroups === 'boolean')
      ? savedMem.includeSubgroups
      : (libPrefs.includeSubgroups !== false),
    showAllSubgroups: resolveShowAllSubgroups(),
    expandedNavGroups: new Set(
      hasV5Rev && Array.isArray(savedMem.expandedNavGroups) ? savedMem.expandedNavGroups : []
    ),
    collapsedNavGroups: new Set(
      hasV5Rev && Array.isArray(savedMem.collapsedNavGroups) ? savedMem.collapsedNavGroups : []
    ),
    format: (hasRecentRev && typeof savedMem.format === 'string' && savedMem.format)
      ? savedMem.format
      : (libPrefs.formatFilter || 'all'),
    sortBy: (hasRecentRev && typeof savedMem.sortBy === 'string' && savedMem.sortBy)
      ? savedMem.sortBy
      : (libPrefs.sortBy || 'shelf'),
    viewMode: resolveViewMode(),
    query: (hasRecentRev && typeof savedMem.query === 'string') ? savedMem.query : '',
    searchOpen: Boolean(!docked && hasRecentRev && savedMem.query),
    activeMenu: '',
    navSection: resolveInitialNavSection(),
    navRightFilter: '',
    navLeftScrollTop: (hasV5Rev && Number(savedMem.navLeftScrollTop) > 0)
      ? Number(savedMem.navLeftScrollTop)
      : 0,
    navRightScrollBySection: (
      hasV5Rev &&
      savedMem.navRightScrollBySection &&
      typeof savedMem.navRightScrollBySection === 'object'
    )
      ? { ...savedMem.navRightScrollBySection }
      : {},
    facetItems: [],
    facetLoading: false,
    facetSeq: 0,
    summary: getCachedLibrarySummary() || null,
    books: [],
    totalBooksMatched: 0,
    offset: 0,
    loadingBooks: false,
    loadError: '',
    querySeq: 0,
    activeReaderBook: null,
    activeReaderHandle: null,
    selectionMode: false,
    selectedBookIds: new Set(),
    removingBatch: false,
    pendingRestoreScroll: hasRecentRev ? (Number(savedMem.scrollTop) || 0) : 0,
    pendingRestoreCount: savedLoadedCount,
    pendingOpenBook: savedOpenBook
  };

  function expandAncestorsForPath(catPath) {
    if (!catPath) return;
    const crumbs = splitGroupBreadcrumbs(catPath);
    for (let i = 0; i < crumbs.length - 1; i++) {
      state.expandedNavGroups.add(crumbs[i].path);
      state.collapsedNavGroups.delete(crumbs[i].path);
    }
  }

  expandAncestorsForPath(state.categoryPath);

  const overlay = document.createElement('div');
  overlay.className = docked ? 'lib-overlay ws-docked-overlay' : 'lib-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', docked ? 'false' : 'true');
  overlay.setAttribute('aria-label', 'Biblioteca');

  overlay.innerHTML = `
    <div class="lib-shell">
      <div class="lib-shell" id="lib-organizer-view" data-bref-skip="1" data-ai-no-translate="1">
        <div class="lib-topbar${docked ? ' hidden' : ''}" id="lib-topbar">
          <button type="button" class="lib-nav-trigger" id="lib-nav-trigger" title="Selecionar Pessoal, título, autor, gênero, assunto, editora, ano ou favoritos">
            <span class="lib-nav-trigger-label" id="lib-nav-trigger-label">Todos os livros</span>
            <span class="lib-nav-trigger-caret">&#9662;</span>
          </button>

          <div class="lib-topbar-actions">
            <button type="button" class="lib-resume-btn hidden" id="lib-resume-btn" title="Continuar leitura" aria-label="Continuar leitura">
              ${ICON_OPEN_BOOK_SVG}
              <span class="lib-resume-label">Continuar leitura</span>
            </button>
            <button type="button" class="lib-icon-btn" id="lib-btn-search-toggle" title="Buscar livros" aria-label="Buscar livros">
              ${renderUiIcon('search', { size: 18 })}
            </button>
            <button type="button" class="lib-icon-btn" id="lib-btn-filter-menu" title="Filtros, visualização e ordenação" aria-label="Filtros e visualização">
              ${ICON_FILTER_SVG}
              <span class="lib-filter-dot hidden" id="lib-filter-dot"></span>
            </button>
          </div>
        </div>

        <div class="lib-search-bar${state.searchOpen ? '' : ' hidden'}" id="lib-search-bar">
          <input
            type="search"
            class="lib-search-input"
            id="lib-search-input"
            placeholder="Buscar por título, autor, gênero, assunto, editora, ano ou Pessoal..."
            value="${escapeHtml(state.query)}"
            autocomplete="off"
          />
          <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-search-close" title="Fechar busca" aria-label="Fechar busca">
            ${renderUiIcon('close', { size: 15 })}
          </button>
        </div>

        <div class="lib-active-filter-bar hidden" id="lib-active-filter-bar"></div>

        <div class="lib-shelf-scroll" id="lib-shelf-scroll">
          <div class="lib-empty-card"><p>Carregando biblioteca...</p></div>
        </div>

      </div>

      <div class="lib-shell hidden" id="lib-reader-view"></div>
    </div>
    <div id="lib-menu-host" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div id="lib-dialog-host" data-bref-skip="1" data-ai-no-translate="1"></div>
  `;

  document.body.appendChild(overlay);
  activeOverlay = overlay;

  const organizerViewEl = overlay.querySelector('#lib-organizer-view');
  const readerViewEl = overlay.querySelector('#lib-reader-view');
  const topbarEl = overlay.querySelector('#lib-topbar');
  const navTriggerEl = overlay.querySelector('#lib-nav-trigger');
  const navTriggerLabelEl = overlay.querySelector('#lib-nav-trigger-label');
  const searchToggleBtn = overlay.querySelector('#lib-btn-search-toggle');
  const filterMenuBtn = overlay.querySelector('#lib-btn-filter-menu');
  const filterDotEl = overlay.querySelector('#lib-filter-dot');
  const searchBarEl = overlay.querySelector('#lib-search-bar');
  const searchInpEl = overlay.querySelector('#lib-search-input');
  const activeFilterBarEl = overlay.querySelector('#lib-active-filter-bar');
  const shelfScrollEl = overlay.querySelector('#lib-shelf-scroll');
  const resumeBtnEl = overlay.querySelector('#lib-resume-btn');
  const menuHostEl = overlay.querySelector('#lib-menu-host');
  const dialogHostEl = overlay.querySelector('#lib-dialog-host');

  let searchDebounce = null;
  let navTitleDebounce = null;
  let coverObserver = null;
  let infiniteObserver = null;
  let destroyed = false;
  let suspended = false;
  let restoringScroll = false;
  let savedShelfScrollTop = state.pendingRestoreScroll;
  // Retorno único de quem abriu o leitor para conferir (Organizador):
  // disparado uma só vez ao fechar o leitor, por qualquer caminho.
  let pendingReaderClosedCallback = null;
  let savedReaderScrollTop = 0;

  function persistState(extra = {}) {
    const liveScroll = (!suspended && shelfScrollEl)
      ? Math.max(0, Math.round(shelfScrollEl.scrollTop))
      : savedShelfScrollTop;
    const scrollVal = extra.scrollTop !== undefined ? extra.scrollTop : liveScroll;
    const openBookVal = extra.openBook !== undefined
      ? extra.openBook
      : serializeOpenBookSnapshot(state.activeReaderBook);

    patchWorkspaceState('library', {
      uiRev: UI_REV,
      tab: state.tab,
      categoryPath: state.categoryPath,
      titleFilter: state.titleFilter,
      author: state.author,
      bookGenre: state.bookGenre,
      subject: state.subject,
      publisher: state.publisher,
      year: state.year,
      series: '',
      genre: '',
      folderPath: state.folderPath,
      rating: state.rating,
      includeSubgroups: state.includeSubgroups,
      showAllSubgroups: state.showAllSubgroups,
      expandedNavGroups: Array.from(state.expandedNavGroups),
      collapsedNavGroups: Array.from(state.collapsedNavGroups),
      format: state.format,
      sortBy: state.sortBy,
      viewMode: state.viewMode,
      query: state.query,
      navSection: state.navSection,
      navLeftScrollTop: state.navLeftScrollTop,
      navRightScrollBySection: { ...state.navRightScrollBySection },
      loadedCount: Math.max(PAGE_SIZE, state.books.length || state.pendingRestoreCount || PAGE_SIZE),
      scrollTop: scrollVal,
      openBook: openBookVal,
      ...extra
    });
  }

  function clearPrimaryScope() {
    state.tab = 'all';
    state.categoryPath = '';
    state.titleFilter = '';
    state.author = '';
    state.bookGenre = '';
    state.subject = '';
    state.publisher = '';
    state.year = 0;
    state.folderPath = '';
    state.rating = 0;
  }

  function getTriggerLabel() {
    if (state.categoryPath) return state.categoryPath;
    if (state.titleFilter) return formatTitleFilterLabel(state.titleFilter);
    if (state.bookGenre) return `Gênero: ${state.bookGenre}`;
    if (state.subject) return `Assunto: ${state.subject}`;
    if (state.publisher) return `Editora: ${state.publisher}`;
    if (state.author) return state.author;
    if (state.year === -1) return 'Ano: Sem data';
    if (state.year > 0) return `Ano: ${state.year}`;
    if (state.folderPath) return shortFolderLabel(state.folderPath);
    if (state.rating > 0) return `${state.rating} ${state.rating === 1 ? 'estrela' : 'estrelas'}`;
    if (state.tab === 'favorites') return 'Favoritos ★';
    if (state.tab === 'reading') return 'Lendo agora';
    if (state.tab === 'pinned') return 'Fixados no topo';
    if (state.tab === 'uncategorized') return 'Sem Pessoal';
    return 'Todos os livros';
  }

  function getTabSubtitle() {
    if (state.activeReaderBook) {
      return state.activeReaderBook.title || state.activeReaderBook.fileName || 'Leitor';
    }
    return getTriggerLabel();
  }

  function syncLibraryTabEntry({ activate = false } = {}) {
    if (!docked || destroyed) return;
    registerOrActivateTab({
      id: LIBRARY_TAB_ID,
      kind: 'workspace',
      title: 'Biblioteca',
      subtitle: getTabSubtitle(),
      icon: 'library',
      activate,
      onActivate: () => {
        window.dispatchEvent(new CustomEvent('app:activate-workspace-tab', { detail: { workspace: 'library' } }));
        if (suspended) resumeLibrary();
      },
      onClose: ({ keepTab = false } = {}) => {
        if (keepTab) suspendLibrary();
        else closeLibraryModal({ destroy: true });
      },
      getPreviewEl: () => overlay,
      getSubtitle: getTabSubtitle
    });
  }

  function getFilterBoxLabel() {
    const viewMap = { shelf: 'Estante', grid: 'Grade', list: 'Lista' };
    const viewLbl = viewMap[state.viewMode] || 'Estante';
    if (state.query.trim()) {
      return `Busca: "${state.query.trim()}" • ${viewLbl}`;
    }
    const tags = [];
    if (state.format !== 'all') tags.push(state.format.toUpperCase());
    if (state.tab === 'reading') tags.push('Lendo');
    else if (state.tab === 'pinned') tags.push('Fixados');
    else if (state.tab === 'uncategorized') tags.push('Sem Pessoal');
    const extra = tags.length ? ` (${tags.join(', ')})` : '';
    return `Filtros${extra} • ${viewLbl}`;
  }

  function hasActiveSecondaryFilter() {
    return (
      Boolean(state.query.trim()) ||
      state.format !== 'all' ||
      state.sortBy !== 'shelf' ||
      state.tab === 'reading' ||
      state.tab === 'pinned' ||
      state.tab === 'uncategorized'
    );
  }

  function hasAnyFilterChip() {
    return Boolean(
      state.categoryPath ||
      state.titleFilter ||
      state.author ||
      state.bookGenre ||
      state.subject ||
      state.publisher ||
      state.year !== 0 ||
      state.folderPath ||
      state.rating > 0 ||
      state.tab !== 'all' ||
      state.format !== 'all' ||
      state.query.trim()
    );
  }

  function disconnectCoverObserver() {
    if (coverObserver) {
      try { coverObserver.disconnect(); } catch (err) {}
      coverObserver = null;
    }
  }

  function disconnectInfiniteObserver() {
    if (infiniteObserver) {
      try { infiniteObserver.disconnect(); } catch (err) {}
      infiniteObserver = null;
    }
  }

  function captureNavScrollPositions() {
    if (!menuHostEl) return;
    const leftEl = menuHostEl.querySelector('#lib-dd-left-col');
    const rightEl = menuHostEl.querySelector('#lib-dd-right-list');
    if (leftEl) {
      state.navLeftScrollTop = Math.max(0, Math.round(leftEl.scrollTop));
    }
    if (rightEl && state.navSection && !state.facetLoading && !state.navRightFilter.trim()) {
      state.navRightScrollBySection[state.navSection] = Math.max(0, Math.round(rightEl.scrollTop));
    }
  }

  function closeMenus() {
    if (state.activeMenu === 'nav') {
      captureNavScrollPositions();
      persistState();
    }
    if (navTitleDebounce) {
      window.clearTimeout(navTitleDebounce);
      navTitleDebounce = null;
    }
    state.activeMenu = '';
    navTriggerEl?.classList.remove('is-open');
    filterMenuBtn?.classList.remove('is-active');
    if (menuHostEl) menuHostEl.innerHTML = '';
    syncTopChrome();
  }

  function closeDialog() {
    if (dialogHostEl) dialogHostEl.innerHTML = '';
  }

  function toggleSearchBar() {
    closeMenus();
    state.searchOpen = !state.searchOpen;
    searchBarEl?.classList.toggle('hidden', !state.searchOpen);
    syncTopChrome();
    if (state.searchOpen && searchInpEl) {
      searchInpEl.focus();
    } else if (!state.searchOpen && state.query) {
      state.query = '';
      if (searchInpEl) searchInpEl.value = '';
      savedShelfScrollTop = 0;
      persistState({ scrollTop: 0, loadedCount: PAGE_SIZE });
      loadBooks({ append: false, resetScroll: true });
    }
  }

  function closeActiveReader({ persistClosed = true } = {}) {
    const readerClosedCallback = pendingReaderClosedCallback;
    pendingReaderClosedCallback = null;
    if (state.activeReaderHandle) {
      try { state.activeReaderHandle.destroy(); } catch (err) {}
      state.activeReaderHandle = null;
    }
    state.activeReaderBook = null;
    savedReaderScrollTop = 0;
    if (readerViewEl) {
      readerViewEl.innerHTML = '';
      readerViewEl.classList.add('hidden');
    }
    if (organizerViewEl) {
      organizerViewEl.classList.remove('hidden');
    }
    if (persistClosed) {
      persistState({ openBook: null });
    }
    syncTopChrome();
    if (typeof readerClosedCallback === 'function') {
      try { readerClosedCallback(); } catch (err) { /* noop */ }
    }
  }

  function maybeTriggerInfiniteLoad() {
    if (destroyed || suspended || state.loadingBooks || state.activeReaderBook || !shelfScrollEl) return;
    if (state.books.length >= state.totalBooksMatched) return;
    const distBottom = shelfScrollEl.scrollHeight - (shelfScrollEl.scrollTop + shelfScrollEl.clientHeight);
    if (distBottom < 560) {
      loadBooks({ append: true, resetScroll: false });
    }
  }

  function refreshSingleCoverInShelfDom(bookId, newCoverPath) {
    const idx = state.books.findIndex((b) => b && b.id === bookId);
    if (idx < 0) return;
    const book = state.books[idx];
    book.coverPath = String(newCoverPath || '');
    invalidateBookCoverCache(book.path);

    if (!shelfScrollEl) return;
    const coverBtn = shelfScrollEl.querySelector(`[data-cover-book-idx="${idx}"]`);
    if (!coverBtn) return;

    coverBtn.dataset.coverRequested = '0';
    const existingImg = coverBtn.querySelector('.lib-book-cover-img');
    if (existingImg) {
      const ph = document.createElement('div');
      ph.className = 'lib-book-cover-placeholder';
      ph.innerHTML =
        `<span class="lib-cover-ph-title">${escapeHtml(book.title)}</span>` +
        `<span class="lib-cover-ph-fmt">${escapeHtml(book.format || '')}</span>`;
      existingImg.replaceWith(ph);
    }
    hydrateCoverTarget(coverBtn);
  }

  function openCoversManagerFromMenu(initialAction = 'overview') {
    if (!state.books.length) {
      emitToast('Nenhum livro carregado na página principal atual.');
      return;
    }
    openLibraryCoverBatchModal({
      books: state.books,
      scopeLabel: getTriggerLabel(),
      initialAction,
      onCoverUpdated: (book, nextCoverPath) => {
        if (book && book.id) {
          refreshSingleCoverInShelfDom(book.id, nextCoverPath);
        }
      },
      onToast: emitToast
    });
  }

  function suspendLibrary() {
    if (destroyed || suspended) return;
    closeMenus();
    if (shelfScrollEl && !state.activeReaderBook) {
      savedShelfScrollTop = Math.max(0, Math.round(shelfScrollEl.scrollTop));
    }
    const rdStage = readerViewEl ? readerViewEl.querySelector('#lib-rd-stage') : null;
    if (rdStage && state.activeReaderBook) {
      savedReaderScrollTop = Math.max(0, Math.round(rdStage.scrollTop));
    }
    persistState({
      scrollTop: savedShelfScrollTop,
      openBook: serializeOpenBookSnapshot(state.activeReaderBook)
    });
    suspended = true;
    overlay.classList.add('hidden');
    overlay.setAttribute('data-lib-suspended', '1');
    if (docked) clearWorkspaceTopbarOwner('library');
  }

  function resumeLibrary({ onNavigateBible: nextNav = null, onToast: nextToast = null } = {}) {
    if (destroyed) return;
    if (typeof nextNav === 'function') currentOnNavigateBible = nextNav;
    if (typeof nextToast === 'function') currentOnToast = nextToast;

    suspended = false;
    restoringScroll = true;
    overlay.classList.remove('hidden');
    overlay.removeAttribute('data-lib-suspended');
    syncLibraryTabEntry({ activate: true });
    syncTopChrome();

    if (state.activeReaderBook) {
      const rdStage = readerViewEl ? readerViewEl.querySelector('#lib-rd-stage') : null;
      if (rdStage && savedReaderScrollTop > 0) {
        rdStage.scrollTop = savedReaderScrollTop;
        window.requestAnimationFrame(() => {
          if (!destroyed && !suspended && rdStage.isConnected) {
            rdStage.scrollTop = savedReaderScrollTop;
          }
          restoringScroll = false;
        });
      } else {
        restoringScroll = false;
      }
    } else if (shelfScrollEl) {
      const targetTop = savedShelfScrollTop > 0 ? savedShelfScrollTop : state.pendingRestoreScroll;
      state.pendingRestoreScroll = 0;
      if (targetTop > 0) {
        shelfScrollEl.scrollTop = targetTop;
        window.requestAnimationFrame(() => {
          if (!destroyed && !suspended && shelfScrollEl.isConnected) {
            shelfScrollEl.scrollTop = targetTop;
          }
          restoringScroll = false;
          attachLazyCovers(shelfScrollEl, { resetObserver: false });
          attachInfiniteSentinel();
        });
      } else {
        restoringScroll = false;
        attachLazyCovers(shelfScrollEl, { resetObserver: false });
        attachInfiniteSentinel();
      }
    } else {
      restoringScroll = false;
    }

    const cachedSummary = getCachedLibrarySummary();
    if (!cachedSummary && !state.loadingBooks) {
      refreshAll({ keepScroll: true, forceSummary: false });
    } else if (cachedSummary && state.summary !== cachedSummary) {
      state.summary = cachedSummary;
      syncTopChrome();
    }
  }

  activeController = {
    docked: Boolean(docked),
    suspend: suspendLibrary,
    resume: resumeLibrary
  };

  const onLibraryMenuAction = async (ev) => {
    if (destroyed || suspended) return;
    const action = ev && ev.detail && ev.detail.action ? String(ev.detail.action) : '';
    if (!action) return;
    closeMenus();
    closeDialog();

    if (action === 'ai_organizer') {
      openLibraryAiOrganizerModal({
        initialPersonal: state.categoryPath || '',
        onChanged: () => {
          refreshAll({ keepScroll: true, forceSummary: true });
        },
        onOpenBook: (book, options) => openBookInReader(book, options),
        onToast: emitToast
      });
    } else if (action === 'backup') {
      openLocalBackupModal();
    } else if (action === 'add_book') {
      openFoldersAndAddModal();
    } else if (action === 'select_remove_books') {
      if (state.activeReaderBook) {
        closeActiveReader({ persistClosed: true });
      }
      state.selectionMode = !state.selectionMode;
      state.selectedBookIds.clear();
      renderShelfContent({ preserveScrollTop: shelfScrollEl ? shelfScrollEl.scrollTop : 0 });
      if (state.selectionMode) {
        emitToast('Toque nos livros para selecionar e remover da Biblioteca (arquivos preservados no tablet).');
      }
    } else if (action === 'covers_overview') {
      openCoversManagerFromMenu('overview');
    } else if (action === 'covers_detect') {
      openCoversManagerFromMenu('detect');
    } else if (action === 'covers_extract_pdf') {
      openCoversManagerFromMenu('extract_pdf');
    } else if (action === 'covers_download_internet') {
      openCoversManagerFromMenu('download_internet');
    } else if (action === 'covers_clear_cache') {
      await clearLibraryNativeImageCache();
      emitToast('Cache de capas limpo. Recarregando em alta qualidade...');
      renderShelfContent({ preserveScrollTop: shelfScrollEl ? shelfScrollEl.scrollTop : 0 });
    }
  };
  window.addEventListener('app:library-menu-action', onLibraryMenuAction);

  // Reverter/excluir já atualiza esta estante; o evento serve para as
  // outras telas (ex.: Biblioteca da Exegese) sem duplicar a atualização.
  let suppressNextLibraryUpdatedRefresh = false;
  const unsubLibraryUpdated = eventBus.on(EVENTS.LIBRARY_UPDATED, () => {
    if (suppressNextLibraryUpdatedRefresh) {
      suppressNextLibraryUpdatedRefresh = false;
      return;
    }
    if (destroyed || suspended || state.loadingBooks) return;
    refreshAll({ keepScroll: true, forceSummary: true });
  });

  const onKeyDown = (ev) => {
    if (destroyed || suspended) return;
    if (ev.key === 'Escape') {
      if (dialogHostEl && dialogHostEl.children.length > 0) {
        closeDialog();
        return;
      }
      if (state.activeMenu) {
        closeMenus();
        return;
      }
      if (state.selectionMode) {
        state.selectionMode = false;
        state.selectedBookIds.clear();
        renderShelfContent({ preserveScrollTop: shelfScrollEl ? shelfScrollEl.scrollTop : 0 });
        return;
      }
      if (state.activeReaderBook) {
        // Conferência vinda do Organizador: este Escape fecha só o leitor
        // (e o Organizador reaparece); não pode seguir para o ouvinte dele.
        if (pendingReaderClosedCallback) ev.stopImmediatePropagation();
        closeActiveReader({ persistClosed: true });
        refreshAll({ keepScroll: true, forceSummary: false });
      }
    }
  };
  window.addEventListener('keydown', onKeyDown);

  activeCleanup = () => {
    destroyed = true;
    persistState({
      scrollTop: (!suspended && shelfScrollEl) ? Math.max(0, Math.round(shelfScrollEl.scrollTop)) : savedShelfScrollTop,
      openBook: serializeOpenBookSnapshot(state.activeReaderBook)
    });
    closeLibraryAiOrganizerModal();
    closeLibraryCoverManagerModal({ removeFromTabs: false });
    closeMenus();
    closeActiveReader({ persistClosed: false });
    disconnectCoverObserver();
    disconnectInfiniteObserver();
    if (docked) clearWorkspaceTopbarOwner('library');
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('app:library-menu-action', onLibraryMenuAction);
    if (typeof unsubLibraryUpdated === 'function') unsubLibraryUpdated();
    if (searchDebounce) {
      window.clearTimeout(searchDebounce);
      searchDebounce = null;
    }
    if (navTitleDebounce) {
      window.clearTimeout(navTitleDebounce);
      navTitleDebounce = null;
    }
  };

  shelfScrollEl?.addEventListener('scroll', () => {
    if (destroyed || suspended || restoringScroll) return;
    savedShelfScrollTop = Math.max(0, Math.round(shelfScrollEl.scrollTop));
    persistState({ scrollTop: savedShelfScrollTop });
    maybeTriggerInfiniteLoad();
  }, { passive: true });

  function syncUnifiedTopbar() {
    if (!docked || destroyed || suspended) return;

    updateTabMeta(LIBRARY_TAB_ID, { subtitle: getTabSubtitle() });

    if (state.activeReaderBook) {
      const titleLbl = state.activeReaderBook.title || state.activeReaderBook.fileName || 'Leitor';
      setWorkspaceTopbarConfig('library', {
        primaryLabel: titleLbl,
        primaryTitle: titleLbl,
        primaryHasCaret: false,
        showPrevNext: false,
        secondaryLabel: '',
        extraButtons: []
      });
      return;
    }

    setWorkspaceTopbarConfig('library', {
      primaryLabel: getTriggerLabel(),
      primaryTitle: 'Selecionar Pessoal, título, autor, gênero, assunto, editora, ano ou favoritos',
      primaryHasCaret: true,
      primaryActive: state.activeMenu === 'nav',
      onPrimaryClick: toggleNavDropdown,
      showPrevNext: false,
      secondaryLabel: getFilterBoxLabel(),
      secondaryTitle: 'Buscar, filtrar, visualização e ordenação',
      secondaryActive: state.activeMenu === 'filter',
      secondaryHasDot: hasActiveSecondaryFilter(),
      onSecondaryClick: toggleFilterPopover,
      extraButtons: (() => {
        const lastBook = (state.summary && state.summary.lastBook) || null;
        if (!lastBook) return [];
        const resumeTitle = `Continuar leitura: ${lastBook.title || lastBook.fileName || ''}`;
        return [{
          id: 'lib-top-resume',
          title: resumeTitle,
          iconHtml: ICON_OPEN_BOOK_SVG,
          onClick: () => openBookInReader(lastBook)
        }];
      })()
    });
  }

  function syncTopChrome() {
    if (navTriggerLabelEl) {
      navTriggerLabelEl.textContent = getTriggerLabel();
    }
    searchToggleBtn?.classList.toggle('is-active', state.searchOpen);
    filterDotEl?.classList.toggle('hidden', !hasActiveSecondaryFilter());
    syncUnifiedTopbar();

    if (activeFilterBarEl) {
      const showBar = hasAnyFilterChip();
      activeFilterBarEl.classList.toggle('hidden', !showBar);
      if (showBar) {
        const pills = [];
        if (state.categoryPath) pills.push(`Pessoal: ${state.categoryPath}`);
        if (state.titleFilter) pills.push(formatTitleFilterLabel(state.titleFilter));
        if (state.author) pills.push(`Autor: ${state.author}`);
        if (state.bookGenre) pills.push(`Gênero: ${state.bookGenre}`);
        if (state.subject) pills.push(`Assunto: ${state.subject}`);
        if (state.publisher) pills.push(`Editora: ${state.publisher}`);
        if (state.year === -1) pills.push('Ano: Sem data');
        else if (state.year > 0) pills.push(`Ano: ${state.year}`);
        if (state.folderPath) pills.push(`Pasta: ${shortFolderLabel(state.folderPath)}`);
        if (state.rating > 0) pills.push(`${state.rating}★`);
        if (state.tab === 'favorites') pills.push('Favoritos ★');
        else if (state.tab === 'reading') pills.push('Lendo');
        else if (state.tab === 'pinned') pills.push('Fixados');
        else if (state.tab === 'uncategorized') pills.push('Sem Pessoal');
        if (state.format !== 'all') pills.push(state.format.toUpperCase());
        if (state.query.trim()) pills.push(`"${state.query.trim()}"`);

        activeFilterBarEl.innerHTML = `
          <div class="lib-active-filter-tags">
            ${pills.map((p) => `<span class="lib-active-pill">${escapeHtml(p)}</span>`).join('')}
            <span style="color:var(--text-muted);">${state.totalBooksMatched} ${state.totalBooksMatched === 1 ? 'livro' : 'livros'}</span>
          </div>
          <button type="button" class="lib-btn lib-btn--sm" id="lib-clear-all-filters">Limpar</button>
        `;
        activeFilterBarEl.querySelector('#lib-clear-all-filters')?.addEventListener('click', () => {
          clearPrimaryScope();
          state.format = 'all';
          state.query = '';
          if (searchInpEl) searchInpEl.value = '';
          savedShelfScrollTop = 0;
          persistState({ scrollTop: 0, loadedCount: PAGE_SIZE });
          loadBooks({ append: false, resetScroll: true });
        });
      }
    }

    const lastBook = (state.summary && state.summary.lastBook) || null;
    if (resumeBtnEl) {
      resumeBtnEl.classList.toggle('hidden', !lastBook);
      if (lastBook) {
        const resumeTitle = `Continuar leitura: ${lastBook.title || lastBook.fileName || ''}`;
        resumeBtnEl.title = resumeTitle;
        resumeBtnEl.setAttribute('aria-label', resumeTitle);
      }
    }
  }

  function openLocalBackupModal() {
    openLocalBackupDialog({
      dialogHostEl,
      getSummary: () => state.summary,
      setSummary: (nextSummary) => { state.summary = nextSummary; },
      isDestroyed: () => destroyed,
      onClose: closeDialog,
      onRestored: async () => {
        clearPrimaryScope();
        state.expandedNavGroups.clear();
        state.collapsedNavGroups.clear();
        savedShelfScrollTop = 0;
        await refreshAll({ keepScroll: false, forceSummary: true });
      },
      onToast: emitToast
    });
  }

  function openFoldersAndAddModal() {
    openFoldersAndAddDialog({
      dialogHostEl,
      getSummary: () => state.summary,
      setSummary: (nextSummary) => { state.summary = nextSummary; },
      initialCategoryPath: state.categoryPath || '',
      isDestroyed: () => destroyed,
      onClose: closeDialog,
      onCatalogChanged: async () => {
        await refreshAll({ keepScroll: true, forceSummary: true });
      },
      onCatalogCleared: async () => {
        clearPrimaryScope();
        state.expandedNavGroups.clear();
        state.collapsedNavGroups.clear();
        savedShelfScrollTop = 0;
        await refreshAll({ keepScroll: false, forceSummary: true });
      },
      onToast: emitToast
    });
  }

  function openCreateGroupModal(parentPrefix = '') {
    openCreateGroupDialog({
      dialogHostEl,
      parentPrefix,
      onClose: closeDialog,
      onGroupCreated: async (createdPath) => {
        clearPrimaryScope();
        state.categoryPath = createdPath;
        expandAncestorsForPath(createdPath);
        savedShelfScrollTop = 0;
        persistState({ scrollTop: 0, loadedCount: PAGE_SIZE });
        await refreshAll({ keepScroll: false, forceSummary: true });
      },
      onToast: emitToast
    });
  }

  function openManageGroupModal(groupPath) {
    openManageGroupDialog({
      dialogHostEl,
      groupPath,
      onClose: closeDialog,
      onRequestCreateSubgroup: (gp) => openCreateGroupModal(gp),
      onGroupRenamed: async (oldPath, newPath) => {
        if (state.categoryPath === oldPath || state.categoryPath.startsWith(`${oldPath}/`)) {
          state.categoryPath = newPath + state.categoryPath.slice(oldPath.length);
          expandAncestorsForPath(state.categoryPath);
        }
        await refreshAll({ keepScroll: true, forceSummary: true });
      },
      onGroupDeleted: async (delPath) => {
        if (state.categoryPath === delPath || state.categoryPath.startsWith(`${delPath}/`)) {
          state.categoryPath = '';
        }
        savedShelfScrollTop = 0;
        await refreshAll({ keepScroll: false, forceSummary: true });
      },
      onToast: emitToast
    });
  }

  function openEditBookModal(book, onSavedCallback = null) {
    const allPersonal = (state.summary && Array.isArray(state.summary.groups)) ? state.summary.groups : [];
    openEditBookDialog({
      dialogHostEl,
      book,
      allPersonalGroups: allPersonal,
      onClose: closeDialog,
      onSaved: async (patch) => {
        if (typeof onSavedCallback === 'function') {
          onSavedCallback(patch);
        }
        if (state.activeReaderBook && state.activeReaderBook.id === book.id) {
          state.activeReaderBook = { ...state.activeReaderBook, ...patch };
          persistState();
          syncTopChrome();
        } else {
          await refreshAll({ keepScroll: true, forceSummary: true });
        }
      },
      onRemoved: async (removedBook) => {
        if (state.activeReaderBook && state.activeReaderBook.id === removedBook.id) {
          closeActiveReader({ persistClosed: true });
        }
        await refreshAll({ keepScroll: true, forceSummary: true });
      },
      onToast: emitToast
    });
  }

  // ==========================================================================
  // REVERTER PARA O ORIGINAL / EXCLUIR PERMANENTEMENTE
  // Diálogo na camada lib-dialog (z-index 1520, acima do menu 1410 e da
  // Biblioteca 1220/110): o clique sempre tem efeito visível imediato
  // (carregando -> confirmação ou erro em pt-BR, nunca silêncio).
  // ==========================================================================

  function getLibraryReaderPlugin() {
    if (typeof window === 'undefined') return null;
    const cap = window.Capacitor;
    if (!cap || !cap.Plugins || !cap.Plugins.LibraryReader) return null;
    return cap.Plugins.LibraryReader;
  }

  async function callBookAction(method, payload) {
    const plugin = getLibraryReaderPlugin();
    if (!plugin || typeof plugin[method] !== 'function') {
      throw new Error(
        'Esta ação precisa do aplicativo Android atualizado (método nativo indisponível nesta versão). ' +
        'Nada foi apagado.'
      );
    }
    return plugin[method](payload);
  }

  function bookActionLossWarningsHtml(infoBook, subjectLabel) {
    const warnings = [];
    const bookmarks = Number(infoBook && infoBook.bookmarkCount) || 0;
    const toc = Number(infoBook && infoBook.tocCount) || 0;
    const progress = Math.round(Number(infoBook && infoBook.progressPct) || 0);
    if (bookmarks > 0) {
      warnings.push(
        `${bookmarks.toLocaleString('pt-BR')} marcação(ões) feita(s) ${subjectLabel} ` +
        'será(ão) removida(s) junto.'
      );
    }
    if (toc > 0) {
      warnings.push(`O sumário registrado ${subjectLabel} também será removido.`);
    }
    if (progress > 0) {
      warnings.push(`O progresso de leitura ${subjectLabel} (${progress}%) será perdido.`);
    }
    return warnings;
  }

  function renderBookActionDialogShell(title, bodyHtml, actionsHtml) {
    if (!dialogHostEl) return;
    dialogHostEl.innerHTML = `
      <div class="lib-dialog-backdrop" id="lib-ba-backdrop">
        <div class="lib-dialog-sheet lib-book-action-sheet" role="alertdialog" aria-modal="true" aria-label="${escapeHtml(title)}">
          <div class="lib-dialog-head">
            <h3 class="lib-dialog-title">${escapeHtml(title)}</h3>
            <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-ba-close" title="Fechar" aria-label="Fechar">
              ${renderUiIcon('close', { size: 15 })}
            </button>
          </div>
          <div class="lib-dialog-body">
            ${bodyHtml}
            <div class="lib-book-action-error hidden" id="lib-ba-error" role="alert"></div>
          </div>
          <div class="lib-book-action-actions">
            ${actionsHtml}
          </div>
        </div>
      </div>
    `;
    dialogHostEl.querySelector('#lib-ba-backdrop')?.addEventListener('click', (ev) => {
      if (ev.target && ev.target.id === 'lib-ba-backdrop') closeDialog();
    });
    dialogHostEl.querySelector('#lib-ba-close')?.addEventListener('click', closeDialog);
    dialogHostEl.querySelector('#lib-ba-cancel')?.addEventListener('click', closeDialog);
  }

  let bookActionDialogSeq = 0;

  async function openBookActionDialog(book, action) {
    if (!book || !book.id || !dialogHostEl) return;
    closeMenus();
    const dialogSeq = ++bookActionDialogSeq;
    const dialogStillOpen = () =>
      dialogSeq === bookActionDialogSeq &&
      Boolean(dialogHostEl.querySelector('#lib-ba-backdrop'));
    const isRevert = action === 'revert';
    const dialogTitle = isRevert ? 'Reverter para o original' : 'Excluir permanentemente';
    const bookTitle = String(book.title || book.fileName || 'Livro sem título');

    // Efeito visível imediato do clique, antes da consulta nativa.
    renderBookActionDialogShell(
      dialogTitle,
      `<p class="lib-book-action-text">Verificando “${escapeHtml(bookTitle)}” e seus vínculos…</p>`,
      '<button type="button" class="lib-btn" id="lib-ba-cancel">Cancelar</button>'
    );

    let info;
    try {
      info = await callBookAction('getBookActionInfo', { id: Number(book.id) });
      if (destroyed || !dialogStillOpen()) return;
      if (!info || !info.ok) {
        throw new Error((info && info.message) || 'Não foi possível verificar este livro. Nada foi apagado.');
      }
    } catch (err) {
      if (destroyed || !dialogStillOpen()) return;
      const message = (err && err.message) || 'Não foi possível verificar este livro. Nada foi apagado.';
      renderBookActionDialogShell(
        dialogTitle,
        `<p class="lib-book-action-text">${escapeHtml(message)}</p>`,
        '<button type="button" class="lib-btn lib-btn--primary" id="lib-ba-cancel">Fechar</button>'
      );
      emitToast(message);
      return;
    }

    const infoBook = info.book || {};
    const original = info.original || null;
    const correctedVersions = Array.isArray(info.correctedVersions) ? info.correctedVersions : [];
    const siblingCount = Number(info.siblingCorrectedCount) || 0;
    const warnings = [];

    let bodyHtml = '';
    let actionsHtml = '<button type="button" class="lib-btn" id="lib-ba-cancel">Cancelar</button>';

    if (isRevert) {
      warnings.push(...bookActionLossWarningsHtml(infoBook, 'nesta versão corrigida'));
      if (!original) {
        warnings.push(
          'O original desta versão corrigida não foi encontrado no catálogo: ' +
          'ao reverter, a corrigida é apagada e nenhum livro volta para a estante.'
        );
      } else if (!original.fileExists) {
        warnings.push(
          'O arquivo do original não foi encontrado no tablet. O registro dele volta para a ' +
          'estante, mas ele pode não abrir até o arquivo ser restaurado.'
        );
      }
      if (siblingCount > 0) {
        warnings.push(
          `Existe(m) outra(s) ${siblingCount.toLocaleString('pt-BR')} versão(ões) corrigida(s) deste ` +
          'original: ele continua oculto enquanto alguma corrigida existir.'
        );
      }
      bodyHtml = `
        <p class="lib-book-action-text">
          A versão corrigida de <strong>“${escapeHtml(bookTitle)}”</strong> será apagada
          (arquivo gerado e registro) e o original voltará a aparecer na Biblioteca.
          O arquivo do original <strong>não</strong> é tocado, e as marcações e o progresso
          do original são preservados.
        </p>
        <div class="lib-fs-path">${escapeHtml(infoBook.path || book.path || '')}</div>
        ${original ? `
          <p class="lib-book-action-text">Original que volta para a estante:
            <strong>“${escapeHtml(original.title || original.fileName || '')}”</strong></p>
          <div class="lib-fs-path">${escapeHtml(original.path || '')}</div>
        ` : ''}
      `;
      actionsHtml += `
        <button type="button" class="lib-btn lib-btn--danger" id="lib-ba-confirm" data-mode="">
          Apagar corrigida e voltar ao original
        </button>
      `;
    } else {
      warnings.push(...bookActionLossWarningsHtml(infoBook, 'neste livro'));
      if (!infoBook.fileExists) {
        warnings.push(
          'O arquivo já não foi encontrado no tablet: serão limpos o registro e os dados ' +
          'vinculados (sumário, marcações, progresso e cache).'
        );
      }
      const correctedListHtml = correctedVersions.length ? `
        <p class="lib-book-action-text">
          Este livro tem ${correctedVersions.length.toLocaleString('pt-BR')}
          versão(ões) corrigida(s) vinculada(s):
        </p>
        ${correctedVersions.map((version) => `
          <div class="lib-book-action-linked">
            <strong>“${escapeHtml(version.title || version.fileName || '')}”</strong>
            <div class="lib-fs-path">${escapeHtml(version.path || '')}</div>
            ${(Number(version.bookmarkCount) || 0) > 0
              ? `<span>Tem ${(Number(version.bookmarkCount)).toLocaleString('pt-BR')} marcação(ões) própria(s), removida(s) se ela também for excluída.</span>`
              : ''}
          </div>
        `).join('')}
        <p class="lib-book-action-text">Escolha o que acontece com a(s) corrigida(s):</p>
      ` : '';
      bodyHtml = `
        <p class="lib-book-action-text">
          <strong>“${escapeHtml(bookTitle)}”</strong> será excluído
          <strong>permanentemente</strong>: o arquivo no tablet e o registro na Biblioteca,
          junto com sumário, marcações, progresso e cache. Não há desfazer.
          A exclusão é só deste livro, nunca em lote.
        </p>
        <div class="lib-fs-path">${escapeHtml(infoBook.path || book.path || '')}</div>
        ${original ? `
          <p class="lib-book-action-text">
            Este livro é a versão corrigida de
            <strong>“${escapeHtml(original.title || original.fileName || '')}”</strong>:
            o original <strong>não</strong> será apagado e voltará a aparecer na Biblioteca.
          </p>
        ` : ''}
        ${correctedListHtml}
        <p class="lib-book-action-note">
          O caminho fica registrado como excluído para uma nova varredura não trazer o livro
          de volta; se você copiar o arquivo de novo para o mesmo lugar, restaure as exclusões
          na tela de pastas para ele reaparecer.
        </p>
      `;
      if (correctedVersions.length) {
        actionsHtml += `
          <button type="button" class="lib-btn lib-btn--danger" id="lib-ba-confirm-keep" data-mode="keepCorrected">
            Excluir só este livro e manter a corrigida
          </button>
          <button type="button" class="lib-btn lib-btn--danger-solid" id="lib-ba-confirm" data-mode="withCorrected">
            Excluir este livro e a corrigida
          </button>
        `;
      } else {
        actionsHtml += `
          <button type="button" class="lib-btn lib-btn--danger-solid" id="lib-ba-confirm" data-mode="">
            Excluir permanentemente
          </button>
        `;
      }
    }

    if (warnings.length) {
      bodyHtml += `
        <ul class="lib-book-action-warnings">
          ${warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join('')}
        </ul>
      `;
    }

    renderBookActionDialogShell(dialogTitle, bodyHtml, actionsHtml);

    const runAction = async (buttonEl) => {
      const mode = buttonEl ? String(buttonEl.getAttribute('data-mode') || '') : '';
      const buttons = Array.from(dialogHostEl.querySelectorAll('.lib-book-action-actions .lib-btn, #lib-ba-close'));
      buttons.forEach((btn) => { btn.disabled = true; });
      if (buttonEl) {
        buttonEl.textContent = isRevert ? 'Revertendo…' : 'Excluindo…';
      }
      try {
        const res = isRevert
          ? await callBookAction('revertCorrectedBook', { id: Number(book.id) })
          : await callBookAction('deleteBookPermanently', { id: Number(book.id), mode });
        if (!res || !res.ok) {
          throw new Error(
            (res && res.message) ||
            (isRevert
              ? 'Não foi possível reverter este livro. Nada foi apagado.'
              : 'Não foi possível excluir este livro. Nada foi apagado.')
          );
        }
        if (destroyed) return;
        closeDialog();
        const deletedIds = Array.isArray(res.deletedIds) ? res.deletedIds.map(Number) : [Number(book.id)];
        const deletedPaths = Array.isArray(res.deletedPaths) ? res.deletedPaths : [];
        deletedPaths.forEach((deletedPath) => invalidateBookCoverCache(deletedPath));
        invalidateBookCoverCache(book.path);
        deletedIds.forEach((deletedId) => state.selectedBookIds.delete(deletedId));
        if (state.activeReaderBook && deletedIds.includes(Number(state.activeReaderBook.id))) {
          closeActiveReader({ persistClosed: true });
        }
        emitToast(res.message || (isRevert ? 'Versão corrigida removida.' : 'Livro excluído permanentemente.'));
        suppressNextLibraryUpdatedRefresh = true;
        eventBus.emit(EVENTS.LIBRARY_UPDATED, {
          reason: isRevert ? 'revertCorrectedBook' : 'deleteBookPermanently',
          id: Number(book.id)
        });
        await refreshAll({ keepScroll: true, forceSummary: true });
      } catch (err) {
        if (destroyed) return;
        const message = (err && err.message) ||
          (isRevert ? 'Erro ao reverter este livro.' : 'Erro ao excluir este livro.');
        const errorEl = dialogHostEl.querySelector('#lib-ba-error');
        if (errorEl) {
          errorEl.textContent = message;
          errorEl.classList.remove('hidden');
        }
        buttons.forEach((btn) => { btn.disabled = false; });
        if (buttonEl) {
          buttonEl.textContent = isRevert
            ? 'Apagar corrigida e voltar ao original'
            : (mode === 'keepCorrected'
              ? 'Excluir só este livro e manter a corrigida'
              : (mode === 'withCorrected'
                ? 'Excluir este livro e a corrigida'
                : 'Excluir permanentemente'));
        }
        emitToast(message);
      }
    };

    dialogHostEl.querySelector('#lib-ba-confirm')?.addEventListener('click', (ev) => {
      runAction(ev.currentTarget);
    });
    dialogHostEl.querySelector('#lib-ba-confirm-keep')?.addEventListener('click', (ev) => {
      runAction(ev.currentTarget);
    });
  }

// === FIM DA PARTE 1 DE 2 — COLE A PARTE 2 DE 2 IMEDIATAMENTE ABAIXO ===
function openBookQuickMenu(book, anchorEl) {
    if (!book || !menuHostEl) return;
    closeMenus();
    state.activeMenu = 'book_more';

    const rect = anchorEl ? anchorEl.getBoundingClientRect() : null;
    const vw = window.innerWidth || 360;
    const vh = window.innerHeight || 640;
    const menuW = Math.min(256, vw - 16);
    const leftPx = rect
      ? Math.max(8, Math.min(vw - menuW - 8, Math.round(rect.right - menuW)))
      : Math.max(8, Math.round((vw - menuW) / 2));
    const menuHeightEstimate = 344 + (hasLinkedOriginal(book) ? 42 : 0);
    let topPx = rect ? Math.round(rect.bottom + 4) : 120;
    if (topPx + menuHeightEstimate > vh - 12) {
      topPx = Math.max(56, Math.round((rect ? rect.top : vh / 2) - menuHeightEstimate));
    }

    menuHostEl.innerHTML = `
      <div class="lib-menu-backdrop" id="lib-menu-backdrop"></div>
      <div class="lib-popover-panel" style="top:${topPx}px;left:${leftPx}px;width:${menuW}px;padding:6px 0;">
        <div class="lib-pop-section" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(book.title || book.fileName)}</div>
        <button type="button" class="lib-pop-item" id="lib-bm-cover">
          <span>Trocar de capa</span>
          <span>&#9656;</span>
        </button>
        <button type="button" class="lib-pop-item" id="lib-bm-edit">
          <span>Organizar / Editar livro</span>
          <span>${renderUiIcon('settings', { size: 15 })}</span>
        </button>
        <button type="button" class="lib-pop-item" id="lib-bm-mysword">
          <span>Enviar para Criador MySword</span>
          <span>${renderUiIcon('bible', { size: 15 })}</span>
        </button>
        <button type="button" class="lib-pop-item" id="lib-bm-multi-rem">
          <span>Selecionar vários para remover</span>
          <span>${renderUiIcon('notebook', { size: 15 })}</span>
        </button>
        <div class="lib-pop-sep"></div>
        <button type="button" class="lib-pop-item" id="lib-bm-pin">
          <span>${book.isPinned ? 'Desafixar do topo' : 'Fixar no topo'}</span>
          <span>${renderPinSvg(Boolean(book.isPinned))}</span>
        </button>
        <button type="button" class="lib-pop-item" id="lib-bm-fav">
          <span>${book.isFavorite ? 'Remover dos favoritos' : 'Marcar como favorito'}</span>
          <span>${renderStarSvg(Boolean(book.isFavorite))}</span>
        </button>
        <div class="lib-pop-sep"></div>
        ${hasLinkedOriginal(book) ? `
        <button type="button" class="lib-pop-item" id="lib-bm-revert">
          <span>Reverter para o original</span>
          <span>&#8630;</span>
        </button>
        ` : ''}
        <button type="button" class="lib-pop-item lib-pop-item--danger" id="lib-bm-delete-permanent">
          <span>Excluir permanentemente…</span>
          <span>&#10005;</span>
        </button>
      </div>
    `;

    menuHostEl.querySelector('#lib-menu-backdrop')?.addEventListener('click', closeMenus);

    menuHostEl.querySelector('#lib-bm-cover')?.addEventListener('click', () => {
      closeMenus();
      openSingleBookCoverPickerModal({
        book,
        onCoverUpdated: (b, nextCoverPath) => {
          if (b && b.id) refreshSingleCoverInShelfDom(b.id, nextCoverPath);
        },
        onToast: emitToast
      });
    });

    menuHostEl.querySelector('#lib-bm-edit')?.addEventListener('click', () => {
      closeMenus();
      openEditBookModal(book);
    });

    menuHostEl.querySelector('#lib-bm-mysword')?.addEventListener('click', () => {
      closeMenus();
      if (!book.path) {
        emitToast('Caminho do arquivo deste livro não está disponível.');
        return;
      }
      window.dispatchEvent(new CustomEvent('app:open-tools-workspace', {
        detail: {
          initialTab: 'mysword',
          initialFilePath: String(book.path || ''),
          initialMeta: {
            title: String(book.title || '').trim(),
            author: String(book.author || '').trim(),
            publisher: String(book.publisher || '').trim(),
            pubYear: book.pubYear || '',
            format: String(book.format || '').trim(),
            fileName: String(book.fileName || '').trim(),
            categoryPath: String(book.categoryPath || '').trim()
          },
          restoreMemory: false
        }
      }));
    });

    menuHostEl.querySelector('#lib-bm-multi-rem')?.addEventListener('click', () => {
      closeMenus();
      state.selectionMode = true;
      state.selectedBookIds.clear();
      if (book && book.id) state.selectedBookIds.add(Number(book.id));
      renderShelfContent({ preserveScrollTop: shelfScrollEl ? shelfScrollEl.scrollTop : 0 });
    });

    menuHostEl.querySelector('#lib-bm-pin')?.addEventListener('click', async () => {
      closeMenus();
      try {
        const nextPin = !book.isPinned;
        await updateLibraryBookMeta(book.id, { isPinned: nextPin });
        if (destroyed) return;
        book.isPinned = nextPin;
        emitToast(nextPin ? 'Fixado no topo da estante.' : 'Desafixado do topo.');
        await refreshAll({ keepScroll: true, forceSummary: true });
      } catch (err) {
        emitToast((err && err.message) || 'Erro ao fixar livro.');
      }
    });

    menuHostEl.querySelector('#lib-bm-fav')?.addEventListener('click', async () => {
      closeMenus();
      try {
        const nextFav = !book.isFavorite;
        await updateLibraryBookMeta(book.id, { isFavorite: nextFav });
        if (destroyed) return;
        book.isFavorite = nextFav;
        emitToast(nextFav ? 'Adicionado aos favoritos ★' : 'Removido dos favoritos.');
        await refreshAll({ keepScroll: true, forceSummary: true });
      } catch (err) {
        emitToast((err && err.message) || 'Erro ao atualizar favorito.');
      }
    });

    menuHostEl.querySelector('#lib-bm-revert')?.addEventListener('click', () => {
      openBookActionDialog(book, 'revert');
    });

    menuHostEl.querySelector('#lib-bm-delete-permanent')?.addEventListener('click', () => {
      openBookActionDialog(book, 'delete');
    });
  }

  // ==========================================================================
  // MENU SUSPENSO EM DUAS COLUNAS (CAIXA 1)
  // ==========================================================================

  function getMenuAnchorTop() {
    if (docked) return getWorkspaceTopbarAnchorTop();
    const rect = topbarEl ? topbarEl.getBoundingClientRect() : null;
    return Math.max(54, Math.round(rect ? rect.bottom + 4 : 108));
  }

  function isGroupExpanded(groupPath) {
    if (state.showAllSubgroups) {
      return !state.collapsedNavGroups.has(groupPath);
    }
    return state.expandedNavGroups.has(groupPath);
  }

  function toggleGroupExpansion(groupPath) {
    if (!groupPath) return;
    if (state.showAllSubgroups) {
      if (state.collapsedNavGroups.has(groupPath)) state.collapsedNavGroups.delete(groupPath);
      else state.collapsedNavGroups.add(groupPath);
    } else {
      if (state.expandedNavGroups.has(groupPath)) state.expandedNavGroups.delete(groupPath);
      else state.expandedNavGroups.add(groupPath);
    }
    persistState();
  }

  async function loadFacetsForNavSection(sectionId, {
    query = '',
    onlyList = false,
    preserveScrollTop = null
  } = {}) {
    const seq = ++state.facetSeq;
    state.facetLoading = true;
    const savedSectionScroll = typeof preserveScrollTop === 'number'
      ? preserveScrollTop
      : (query ? 0 : (Number(state.navRightScrollBySection[sectionId]) || 0));

    if (onlyList) updateNavRightListOnly({ preserveScrollTop: 0 });
    else renderNavDropdown({ preserveScrollTop: 0, preserveLeftScrollTop: state.navLeftScrollTop });

    try {
      const items = await getLibraryFacets(sectionId, { query });
      if (destroyed || state.activeMenu !== 'nav' || state.navSection !== sectionId || seq !== state.facetSeq) return;
      state.facetItems = items;
    } catch (err) {
      if (destroyed || seq !== state.facetSeq) return;
      state.facetItems = [];
    } finally {
      if (!destroyed && state.activeMenu === 'nav' && state.navSection === sectionId && seq === state.facetSeq) {
        state.facetLoading = false;
        if (onlyList) {
          updateNavRightListOnly({ preserveScrollTop: savedSectionScroll });
        } else {
          renderNavDropdown({
            preserveScrollTop: savedSectionScroll,
            preserveLeftScrollTop: state.navLeftScrollTop
          });
        }
      }
    }
  }

  async function selectNavSection(sectionId, { preserveScroll = true } = {}) {
    if (navTitleDebounce) {
      window.clearTimeout(navTitleDebounce);
      navTitleDebounce = null;
    }
    captureNavScrollPositions();
    state.navSection = sectionId;
    state.navRightFilter = '';
    persistState();

    const savedRightScroll = preserveScroll
      ? (Number(state.navRightScrollBySection[sectionId]) || 0)
      : 0;

    if (sectionId === 'personal') {
      state.facetLoading = false;
      state.facetItems = [];
      renderNavDropdown({
        preserveScrollTop: savedRightScroll,
        preserveLeftScrollTop: state.navLeftScrollTop
      });
      return;
    }

    await loadFacetsForNavSection(sectionId, {
      query: '',
      onlyList: false,
      preserveScrollTop: savedRightScroll
    });
  }

  function buildPersonalTreeRowsHtml(personalList, filterNorm) {
    if (!personalList.length) {
      return `
        <div style="padding:16px 14px;font-size:13px;color:var(--text-muted);line-height:1.5;">
          Nenhuma classificação Pessoal cadastrada ainda.<br/><br/>
          Use <strong>+ Novo</strong> acima para criar seus grupos/subgrupos pessoais (a IA nunca altera esta classificação).
        </div>
      `;
    }

    if (filterNorm) {
      const filtered = personalList.filter((g) => normalizeText(g.path).includes(filterNorm));
      if (!filtered.length) {
        return '<div style="padding:14px;font-size:13px;color:var(--text-muted);">Nenhum grupo ou subgrupo Pessoal encontrado para esse filtro.</div>';
      }
      return filtered.map((g) => {
        const isAct = state.categoryPath === g.path;
        return `
          <div class="lib-dd-right-row${isAct ? ' is-active' : ''}">
            <button type="button" class="lib-dd-right-btn" data-dd-group="${escapeHtml(g.path)}">
              <span class="lib-dd-right-label">${escapeHtml(g.path)}</span>
              <span class="lib-dd-right-count">${g.totalCount}</span>
            </button>
            <button type="button" class="lib-dd-right-manage" data-dd-manage-group="${escapeHtml(g.path)}" title="Gerenciar classificação Pessoal" aria-label="Gerenciar classificação Pessoal">
              ${renderUiIcon('more', { size: 15 })}
            </button>
          </div>
        `;
      }).join('');
    }

    const { roots } = buildGroupTree(personalList);
    const parts = [];

    const renderNode = (node, depth) => {
      const hasKids = Array.isArray(node.children) && node.children.length > 0;
      const expanded = hasKids && isGroupExpanded(node.path);
      const isAct = state.categoryPath === node.path;
      const isChild = depth > 0;
      const padLeft = 12 + (depth * 18);
      const rowClasses = [
        'lib-dd-right-row',
        isChild ? 'lib-dd-right-row--child' : '',
        isAct ? 'is-active' : ''
      ].filter(Boolean).join(' ');

      if (hasKids && state.showAllSubgroups) {
        const caretMargin = Math.max(4, padLeft - 6);
        parts.push(`
          <div class="${rowClasses}">
            <button
              type="button"
              class="lib-dd-caret"
              data-dd-expand-group="${escapeHtml(node.path)}"
              style="border:0;background:transparent;cursor:pointer;width:26px;height:38px;margin-left:${caretMargin}px;padding:0;flex-shrink:0;"
              title="${expanded ? 'Ocultar subgrupos' : 'Mostrar subgrupos'}"
              aria-label="${expanded ? 'Ocultar subgrupos' : 'Mostrar subgrupos'}"
            >${expanded ? '&#9662;' : '&#9656;'}</button>
            <button
              type="button"
              class="lib-dd-right-btn"
              style="padding-left:2px;"
              data-dd-group="${escapeHtml(node.path)}"
              title="${escapeHtml(node.path)}"
            >
              <span class="lib-dd-right-label">${escapeHtml(node.name)}</span>
              <span class="lib-dd-right-count">${node.totalCount}</span>
            </button>
            <button type="button" class="lib-dd-right-manage" data-dd-manage-group="${escapeHtml(node.path)}" title="Gerenciar classificação Pessoal" aria-label="Gerenciar classificação Pessoal">
              ${renderUiIcon('more', { size: 15 })}
            </button>
          </div>
        `);
      } else if (hasKids) {
        parts.push(`
          <div class="${rowClasses}">
            <button
              type="button"
              class="lib-dd-right-btn"
              style="padding-left:${padLeft}px;"
              data-dd-expand-group="${escapeHtml(node.path)}"
              title="Toque para ${expanded ? 'ocultar' : 'ver'} subgrupos de ${escapeHtml(node.name)}"
            >
              <span class="lib-dd-label-wrap">
                <span class="lib-dd-caret" aria-hidden="true">${expanded ? '&#9662;' : '&#9656;'}</span>
                <span class="lib-dd-right-label">${escapeHtml(node.name)}</span>
              </span>
              <span class="lib-dd-right-count">${node.totalCount}</span>
            </button>
            <button type="button" class="lib-dd-right-manage" data-dd-manage-group="${escapeHtml(node.path)}" title="Gerenciar classificação Pessoal" aria-label="Gerenciar classificação Pessoal">
              ${renderUiIcon('more', { size: 15 })}
            </button>
          </div>
        `);
      } else {
        parts.push(`
          <div class="${rowClasses}">
            <button
              type="button"
              class="lib-dd-right-btn"
              style="padding-left:${padLeft}px;"
              data-dd-group="${escapeHtml(node.path)}"
              title="${escapeHtml(node.path)}"
            >
              <span class="lib-dd-label-wrap">
                <span class="lib-dd-caret lib-dd-caret--leaf" aria-hidden="true">&bull;</span>
                <span class="lib-dd-right-label">${escapeHtml(node.name)}</span>
              </span>
              <span class="lib-dd-right-count">${node.totalCount}</span>
            </button>
            <button type="button" class="lib-dd-right-manage" data-dd-manage-group="${escapeHtml(node.path)}" title="Gerenciar classificação Pessoal" aria-label="Gerenciar classificação Pessoal">
              ${renderUiIcon('more', { size: 15 })}
            </button>
          </div>
        `);
      }

      if (hasKids && expanded) {
        if (!state.showAllSubgroups) {
          parts.push(`
            <div class="lib-dd-right-row lib-dd-right-row--viewall${isAct ? ' is-active' : ''}">
              <button
                type="button"
                class="lib-dd-right-btn lib-dd-right-btn--viewall"
                style="padding-left:${padLeft + 20}px;"
                data-dd-group="${escapeHtml(node.path)}"
              >
                <span class="lib-dd-right-label">Ver todos em ${escapeHtml(node.name)}</span>
                <span class="lib-dd-right-count">${node.totalCount}</span>
              </button>
            </div>
          `);
        }

        for (const child of node.children) {
          renderNode(child, depth + 1);
        }
      }
    };

    for (const root of roots) {
      renderNode(root, 0);
    }

    return parts.join('');
  }

  function buildNavRightRowsHtml() {
    const s = state.summary || { groups: [] };
    const filterNorm = normalizeText(state.navRightFilter);
    const personalList = Array.isArray(s.groups) ? s.groups : [];

    if (state.navSection === 'personal') {
      return buildPersonalTreeRowsHtml(personalList, filterNorm);
    }
    if (state.facetLoading) {
      return '<div style="padding:16px 14px;font-size:13px;color:var(--text-muted);">Carregando lista...</div>';
    }

    const filtered = (state.navSection === 'titles' || !filterNorm)
      ? state.facetItems
      : state.facetItems.filter((it) => normalizeText(it.label).includes(filterNorm));

    if (!filtered.length) {
      const aiManaged = ['authors', 'genres', 'subjects', 'publishers', 'years'].includes(state.navSection);
      const emptyHint = aiManaged
        ? 'Nenhum valor preenchido ainda.<br/><br/>Use o <strong>Organizador IA</strong> no menu de três pontos (⋮) da barra superior para preencher títulos, autores, gêneros, assuntos, editoras e anos.'
        : 'Nenhum item encontrado nesta categoria.';
      return `<div style="padding:16px 14px;font-size:13px;color:var(--text-muted);line-height:1.5;">${emptyHint}</div>`;
    }

    return filtered.slice(0, 400).map((it) => {
      const isAct =
        (state.navSection === 'titles' && state.titleFilter === it.value) ||
        (state.navSection === 'authors' && state.author === it.value) ||
        (state.navSection === 'genres' && state.bookGenre === it.value) ||
        (state.navSection === 'subjects' && state.subject === it.value) ||
        (state.navSection === 'publishers' && state.publisher === it.value) ||
        (state.navSection === 'years' && String(state.year) === String(it.value)) ||
        (state.navSection === 'folders' && state.folderPath === it.value) ||
        (state.navSection === 'ratings' && String(state.rating) === String(it.value));

      return `
        <div class="lib-dd-right-row${isAct ? ' is-active' : ''}">
          <button type="button" class="lib-dd-right-btn" data-dd-facet-val="${escapeHtml(it.value)}">
            <span class="lib-dd-right-label">${escapeHtml(it.label)}</span>
            <span class="lib-dd-right-count">${it.count}</span>
          </button>
        </div>
      `;
    }).join('');
  }

  function updateNavRightListOnly({ preserveScrollTop = null } = {}) {
    if (!menuHostEl) return;
    const rightListEl = menuHostEl.querySelector('#lib-dd-right-list');
    if (!rightListEl) return;
    rightListEl.innerHTML = buildNavRightRowsHtml();
    const targetTop = typeof preserveScrollTop === 'number'
      ? preserveScrollTop
      : (state.navRightFilter.trim() ? 0 : (Number(state.navRightScrollBySection[state.navSection]) || 0));
    rightListEl.scrollTop = targetTop;
    if (targetTop > 0) {
      window.requestAnimationFrame(() => {
        if (rightListEl.isConnected) rightListEl.scrollTop = targetTop;
      });
    }
  }

  function renderNavDropdown({ preserveScrollTop = null, preserveLeftScrollTop = null } = {}) {
    if (!menuHostEl) return;
    const topPx = getMenuAnchorTop();
    const s = state.summary || { totalBooks: 0, favCount: 0, groups: [] };
    const personalList = Array.isArray(s.groups) ? s.groups : [];
    const hasAnySubgroup = personalList.some((g) => g && Number(g.depth) > 0);

    const targetLeftScroll = typeof preserveLeftScrollTop === 'number'
      ? preserveLeftScrollTop
      : state.navLeftScrollTop;
    const targetRightScroll = typeof preserveScrollTop === 'number'
      ? preserveScrollTop
      : (state.navRightFilter.trim() ? 0 : (Number(state.navRightScrollBySection[state.navSection]) || 0));

    const fmtNum = (n) => (Number(n) || 0).toLocaleString('pt-BR');
    const leftSections = [
      { id: 'all', label: 'Todos os livros', hasArrow: false, badge: s.totalBooks || 0 },
      { id: 'favorites', label: 'Favoritos', hasArrow: false, badge: s.favCount || 0 },
      { id: 'personal', label: 'Pessoal', hasArrow: true },
      { id: 'titles', label: 'Por título', hasArrow: true },
      { id: 'authors', label: 'Por autor', hasArrow: true },
      { id: 'genres', label: 'Gênero', hasArrow: true },
      { id: 'subjects', label: 'Assunto', hasArrow: true },
      { id: 'publishers', label: 'Editora', hasArrow: true },
      { id: 'years', label: 'Por ano', hasArrow: true },
      { id: 'folders', label: 'Pasta', hasArrow: true },
      { id: 'ratings', label: 'Avaliações', hasArrow: true }
    ];

    const searchPlaceholder = state.navSection === 'personal'
      ? 'Filtrar Pessoal e subgrupos...'
      : (state.navSection === 'titles' ? 'Digite para buscar títulos ou escolha A–Z...' : 'Filtrar lista...');

    const personalSubbarHtml = (state.navSection === 'personal' && hasAnySubgroup)
      ? `
        <div class="lib-dd-subbar">
          <span class="lib-dd-subbar-hint">
            ${state.showAllSubgroups ? 'Todos os subgrupos visíveis' : 'Toque no grupo p/ subgrupos'}
          </span>
          <button
            type="button"
            class="lib-dd-toggle-all${state.showAllSubgroups ? ' is-active' : ''}"
            id="lib-dd-toggle-all-subgroups"
            title="${state.showAllSubgroups ? 'Ocultar todos os subgrupos' : 'Mostrar todos os subgrupos'}"
          >
            ${state.showAllSubgroups ? '&#9662; Subgrupos: Visíveis' : '&#9656; Subgrupos: Ocultos'}
          </button>
        </div>
      `
      : '';

    menuHostEl.innerHTML = `
      <div class="lib-menu-backdrop" id="lib-menu-backdrop"></div>
      <div class="lib-dropdown-panel" style="top:${topPx}px;left:8px;">
        <div class="lib-dd-left" id="lib-dd-left-col">
          ${leftSections.map((sec) => {
            let isAct = false;
            if (sec.id === 'all') {
              isAct = !state.categoryPath && !state.titleFilter && !state.author && !state.bookGenre && !state.subject && !state.publisher && !state.year && !state.folderPath && !state.rating && state.tab === 'all';
            } else if (sec.id === 'favorites') {
              isAct = state.tab === 'favorites';
            } else {
              isAct = state.navSection === sec.id;
            }
            return `
              <button type="button" class="lib-dd-left-item${isAct ? ' is-active' : ''}" data-dd-sec="${sec.id}">
                <span>${sec.label}</span>
                ${sec.hasArrow
                  ? '<span style="font-size:11px;opacity:0.75;">&#9656;</span>'
                  : (sec.badge !== undefined ? `<span class="lib-dd-left-badge">${fmtNum(sec.badge)}</span>` : '')}
              </button>
            `;
          }).join('')}
        </div>

        <div class="lib-dd-right">
          <div class="lib-dd-right-head">
            <input
              type="search"
              class="lib-dd-right-search"
              id="lib-dd-right-search"
              placeholder="${searchPlaceholder}"
              value="${escapeHtml(state.navRightFilter)}"
              autocomplete="off"
            />
            ${state.navSection === 'personal' ? '<button type="button" class="lib-btn lib-btn--sm" id="lib-dd-new-group">+ Novo</button>' : ''}
          </div>
          ${personalSubbarHtml}
          <div class="lib-dd-right-list" id="lib-dd-right-list">
            ${buildNavRightRowsHtml()}
          </div>
        </div>
      </div>
    `;

    const leftColEl = menuHostEl.querySelector('#lib-dd-left-col');
    const rightListEl = menuHostEl.querySelector('#lib-dd-right-list');

    if (leftColEl && targetLeftScroll > 0) leftColEl.scrollTop = targetLeftScroll;
    if (rightListEl && targetRightScroll > 0) rightListEl.scrollTop = targetRightScroll;
    if (targetLeftScroll > 0 || targetRightScroll > 0) {
      window.requestAnimationFrame(() => {
        if (leftColEl && leftColEl.isConnected && targetLeftScroll > 0) leftColEl.scrollTop = targetLeftScroll;
        if (rightListEl && rightListEl.isConnected && targetRightScroll > 0 && !state.facetLoading) rightListEl.scrollTop = targetRightScroll;
      });
    }

    leftColEl?.addEventListener('scroll', () => {
      state.navLeftScrollTop = Math.max(0, Math.round(leftColEl.scrollTop));
    }, { passive: true });

    rightListEl?.addEventListener('scroll', () => {
      if (!state.facetLoading && !state.navRightFilter.trim() && state.navSection) {
        state.navRightScrollBySection[state.navSection] = Math.max(0, Math.round(rightListEl.scrollTop));
      }
    }, { passive: true });

    menuHostEl.querySelector('#lib-menu-backdrop')?.addEventListener('click', closeMenus);

    menuHostEl.querySelectorAll('[data-dd-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const secId = btn.getAttribute('data-dd-sec');
        if (secId === 'all') {
          captureNavScrollPositions();
          clearPrimaryScope();
          savedShelfScrollTop = 0;
          persistState({ scrollTop: 0, loadedCount: PAGE_SIZE });
          closeMenus();
          loadBooks({ append: false, resetScroll: true });
          return;
        }
        if (secId === 'favorites') {
          captureNavScrollPositions();
          clearPrimaryScope();
          state.tab = 'favorites';
          savedShelfScrollTop = 0;
          persistState({ scrollTop: 0, loadedCount: PAGE_SIZE });
          closeMenus();
          loadBooks({ append: false, resetScroll: true });
          return;
        }
        selectNavSection(secId, { preserveScroll: true });
      });
    });

    const rightSearchInp = menuHostEl.querySelector('#lib-dd-right-search');
    rightSearchInp?.addEventListener('input', () => {
      const nextFilter = rightSearchInp.value || '';
      const wasEmpty = !state.navRightFilter.trim();
      if (wasEmpty && nextFilter.trim()) captureNavScrollPositions();
      state.navRightFilter = nextFilter;

      if (state.navSection === 'titles') {
        if (navTitleDebounce) window.clearTimeout(navTitleDebounce);
        navTitleDebounce = window.setTimeout(() => {
          loadFacetsForNavSection('titles', {
            query: state.navRightFilter,
            onlyList: true,
            preserveScrollTop: state.navRightFilter.trim() ? 0 : (Number(state.navRightScrollBySection.titles) || 0)
          });
        }, 200);
      } else {
        const restoreY = nextFilter.trim()
          ? 0
          : (Number(state.navRightScrollBySection[state.navSection]) || 0);
        updateNavRightListOnly({ preserveScrollTop: restoreY });
      }
    });

    menuHostEl.querySelector('#lib-dd-new-group')?.addEventListener('click', () => {
      closeMenus();
      openCreateGroupModal(state.categoryPath || '');
    });

    menuHostEl.querySelector('#lib-dd-toggle-all-subgroups')?.addEventListener('click', () => {
      captureNavScrollPositions();
      state.showAllSubgroups = !state.showAllSubgroups;
      state.expandedNavGroups.clear();
      state.collapsedNavGroups.clear();
      state.navRightScrollBySection.personal = 0;
      updateLibraryPrefs({ showAllSubgroups: state.showAllSubgroups });
      persistState();
      renderNavDropdown({ preserveScrollTop: 0, preserveLeftScrollTop: state.navLeftScrollTop });
    });

    rightListEl?.addEventListener('click', (ev) => {
      const manageBtn = ev.target.closest('[data-dd-manage-group]');
      if (manageBtn) {
        ev.stopPropagation();
        const gp = manageBtn.getAttribute('data-dd-manage-group') || '';
        closeMenus();
        if (gp) openManageGroupModal(gp);
        return;
      }

      const expandBtn = ev.target.closest('[data-dd-expand-group]');
      if (expandBtn) {
        ev.stopPropagation();
        const gp = expandBtn.getAttribute('data-dd-expand-group') || '';
        const prevScroll = rightListEl ? rightListEl.scrollTop : 0;
        toggleGroupExpansion(gp);
        state.navRightScrollBySection.personal = Math.max(0, Math.round(prevScroll));
        updateNavRightListOnly({ preserveScrollTop: prevScroll });
        return;
      }

      const groupBtn = ev.target.closest('[data-dd-group]');
      if (groupBtn) {
        captureNavScrollPositions();
        const gp = groupBtn.getAttribute('data-dd-group') || '';
        clearPrimaryScope();
        state.categoryPath = gp;
        expandAncestorsForPath(gp);
        savedShelfScrollTop = 0;
        persistState({ scrollTop: 0, loadedCount: PAGE_SIZE });
        closeMenus();
        loadBooks({ append: false, resetScroll: true });
        return;
      }

      const facetBtn = ev.target.closest('[data-dd-facet-val]');
      if (facetBtn) {
        captureNavScrollPositions();
        const val = facetBtn.getAttribute('data-dd-facet-val') || '';
        clearPrimaryScope();
        if (state.navSection === 'titles') state.titleFilter = val;
        else if (state.navSection === 'authors') state.author = val;
        else if (state.navSection === 'genres') state.bookGenre = val;
        else if (state.navSection === 'subjects') state.subject = val;
        else if (state.navSection === 'publishers') state.publisher = val;
        else if (state.navSection === 'years') state.year = Number(val) === -1 ? -1 : (Number(val) || 0);
        else if (state.navSection === 'folders') state.folderPath = val;
        else if (state.navSection === 'ratings') state.rating = Number(val) || 0;
        savedShelfScrollTop = 0;
        persistState({ scrollTop: 0, loadedCount: PAGE_SIZE });
        closeMenus();
        loadBooks({ append: false, resetScroll: true });
      }
    });
  }

  function toggleNavDropdown() {
    if (state.activeMenu === 'nav') {
      closeMenus();
      return;
    }
    closeMenus();
    state.activeMenu = 'nav';
    navTriggerEl?.classList.add('is-open');
    syncTopChrome();
    selectNavSection(state.navSection || 'personal', { preserveScroll: true });
  }

  // ==========================================================================
  // MENU LIMPO DA CAIXA 2: BUSCA + FILTROS + VISUALIZAÇÃO + ORDENAÇÃO
  // ==========================================================================

  function renderFilterPopover() {
    if (!menuHostEl) return;
    const topPx = getMenuAnchorTop();
    const panelW = Math.min(448, (window.innerWidth || 360) - 16);
    const secRect = docked ? document.getElementById('btn-ws-top-secondary')?.getBoundingClientRect() : null;
    const posStyle = secRect && window.innerWidth > 540
      ? `top:${topPx}px;left:${Math.max(8, Math.min(window.innerWidth - panelW - 8, Math.round(secRect.left)))}px;width:${panelW}px;max-height:min(82dvh, 640px);`
      : `top:${topPx}px;right:8px;width:${panelW}px;max-height:min(82dvh, 640px);`;

    const s = state.summary || {};
    const fmtNum = (n) => (Number(n) || 0).toLocaleString('pt-BR');
    const pill = (n) => `<span class="ds-count-pill${Number(n || 0) === 0 ? ' ds-count-pill--zero' : ''}">${fmtNum(n)}</span>`;

    const tabs = [
      { id: 'all', label: 'Todos', count: s.totalBooks || 0 },
      { id: 'favorites', label: 'Favoritos', count: s.favCount || 0 },
      { id: 'pinned', label: 'Fixados', count: s.pinnedCount || 0 },
      { id: 'reading', label: 'Lendo', count: s.readingCount || 0 },
      { id: 'uncategorized', label: 'Sem Pessoal', count: s.uncategorizedCount || 0 }
    ];

    const formats = [
      { id: 'all', label: 'Todos', count: null },
      { id: 'pdf', label: 'PDF', count: s.pdfCount || 0 },
      { id: 'epub', label: 'EPUB', count: s.epubCount || 0 }
    ];

    const views = [
      { id: 'shelf', label: 'Estante (2 col.)' },
      { id: 'grid', label: 'Grade' },
      { id: 'list', label: 'Lista' }
    ];

    const sorts = [
      { id: 'shelf', label: 'Ordem da Estante' },
      { id: 'recent', label: 'Últimos Lidos' },
      { id: 'title', label: 'Título (A–Z)' },
      { id: 'author', label: 'Autor (A–Z)' },
      { id: 'publisher', label: 'Editora (A–Z)' },
      { id: 'year', label: 'Ano de publicação' },
      { id: 'added', label: 'Recentes na pasta' }
    ];

    menuHostEl.innerHTML = `
      <div class="lib-menu-backdrop" id="lib-menu-backdrop"></div>
      <div class="lib-popover-panel" style="${posStyle}">
        <div class="lib-flt-body">
          <div class="ds-surface-group">
            <div class="ds-surface-title">Buscar na Biblioteca</div>
            <div style="display:flex;align-items:center;gap:6px;">
              <input
                type="search"
                class="lib-search-input"
                id="lib-pop-search-input"
                placeholder="Título, autor, gênero, assunto ou editora..."
                value="${escapeHtml(state.query)}"
                autocomplete="off"
                style="min-height:36px;font-size:13.2px;"
              />
              ${state.query.trim() ? '<button type="button" class="lib-btn lib-btn--sm" id="lib-pop-search-clear" title="Limpar busca">&times;</button>' : ''}
            </div>
          </div>

          <div class="ds-surface-group">
            <div class="ds-surface-title">Filtro rápido</div>
            <div class="ds-chips-wrap">
              ${tabs.map((t) => `
                <button type="button" class="lib-chip${state.tab === t.id ? ' is-active' : ''}" data-flt-tab="${t.id}">
                  <span>${t.label}</span>${pill(t.count)}
                </button>
              `).join('')}
            </div>
          </div>

          <div class="ds-grid-2 ds-grid-2--stack-xs">
            <div class="ds-surface-group">
              <div class="ds-surface-title">Formato</div>
              <div class="ds-chips-wrap">
                ${formats.map((f) => `
                  <button type="button" class="lib-chip${state.format === f.id ? ' is-active' : ''}" data-flt-fmt="${f.id}">
                    <span>${f.label}</span>${f.count !== null ? pill(f.count) : ''}
                  </button>
                `).join('')}
              </div>
            </div>

            <div class="ds-surface-group">
              <div class="ds-surface-title">Visualização</div>
              <div class="ds-chips-wrap">
                ${views.map((v) => `
                  <button type="button" class="lib-chip${state.viewMode === v.id ? ' is-active' : ''}" data-flt-view="${v.id}">
                    <span>${v.label}</span>
                  </button>
                `).join('')}
              </div>
            </div>
          </div>

          <div class="ds-surface-group">
            <div class="ds-surface-title">Ordenar por</div>
            <div class="ds-sort-grid">
              ${sorts.map((so) => `
                <button type="button" class="ds-sort-btn${state.sortBy === so.id ? ' is-active' : ''}" data-flt-sort="${so.id}">
                  <span>${so.label}</span>
                </button>
              `).join('')}
            </div>
          </div>

          <label class="ds-toggle-card">
            <span>Incluir subgrupos ao selecionar Pessoal</span>
            <input type="checkbox" id="lib-flt-inc-sub" ${state.includeSubgroups ? 'checked' : ''} />
          </label>

          ${state.categoryPath ? `
            <button type="button" class="ds-toggle-card" id="lib-more-manage-cur-group" style="width:100%;">
              <span>Gerenciar "${escapeHtml(state.categoryPath)}"</span>
              <span>${renderUiIcon('settings', { size: 16 })}</span>
            </button>
          ` : ''}
        </div>
      </div>
    `;

    menuHostEl.querySelector('#lib-menu-backdrop')?.addEventListener('click', closeMenus);

    const popSearchInp = menuHostEl.querySelector('#lib-pop-search-input');
    popSearchInp?.addEventListener('input', () => {
      state.query = popSearchInp.value || '';
      if (searchInpEl) searchInpEl.value = state.query;
      savedShelfScrollTop = 0;
      persistState({ scrollTop: 0, loadedCount: PAGE_SIZE });
      if (searchDebounce) window.clearTimeout(searchDebounce);
      searchDebounce = window.setTimeout(() => {
        loadBooks({ append: false, resetScroll: true });
      }, 180);
    });
    popSearchInp?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        if (searchDebounce) { window.clearTimeout(searchDebounce); searchDebounce = null; }
        state.query = popSearchInp.value || '';
        if (searchInpEl) searchInpEl.value = state.query;
        savedShelfScrollTop = 0;
        persistState({ scrollTop: 0, loadedCount: PAGE_SIZE });
        closeMenus();
        loadBooks({ append: false, resetScroll: true });
      }
    });

    menuHostEl.querySelector('#lib-pop-search-clear')?.addEventListener('click', () => {
      state.query = '';
      if (searchInpEl) searchInpEl.value = '';
      savedShelfScrollTop = 0;
      persistState({ scrollTop: 0, loadedCount: PAGE_SIZE });
      renderFilterPopover();
      loadBooks({ append: false, resetScroll: true });
    });

    menuHostEl.querySelectorAll('[data-flt-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.getAttribute('data-flt-tab') || 'all';
        state.tab = nextTab;
        if (nextTab === 'uncategorized') state.categoryPath = '';
        savedShelfScrollTop = 0;
        persistState({ scrollTop: 0, loadedCount: PAGE_SIZE });
        renderFilterPopover();
        loadBooks({ append: false, resetScroll: true });
      });
    });

    menuHostEl.querySelectorAll('[data-flt-fmt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.format = btn.getAttribute('data-flt-fmt') || 'all';
        updateLibraryPrefs({ formatFilter: state.format });
        savedShelfScrollTop = 0;
        persistState({ scrollTop: 0, loadedCount: PAGE_SIZE });
        renderFilterPopover();
        loadBooks({ append: false, resetScroll: true });
      });
    });

    menuHostEl.querySelectorAll('[data-flt-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.getAttribute('data-flt-view') || 'shelf';
        state.viewMode = nextMode;
        updateLibraryPrefs({ viewMode: nextMode });
        persistState();
        renderFilterPopover();
        renderShelfContent({ preserveScrollTop: shelfScrollEl ? shelfScrollEl.scrollTop : 0 });
      });
    });

    menuHostEl.querySelectorAll('[data-flt-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.sortBy = btn.getAttribute('data-flt-sort') || 'shelf';
        updateLibraryPrefs({ sortBy: state.sortBy });
        savedShelfScrollTop = 0;
        persistState({ scrollTop: 0, loadedCount: PAGE_SIZE });
        closeMenus();
        loadBooks({ append: false, resetScroll: true });
      });
    });

    menuHostEl.querySelector('#lib-flt-inc-sub')?.addEventListener('change', (ev) => {
      state.includeSubgroups = Boolean(ev.target.checked);
      updateLibraryPrefs({ includeSubgroups: state.includeSubgroups });
      savedShelfScrollTop = 0;
      persistState({ scrollTop: 0, loadedCount: PAGE_SIZE });
      loadBooks({ append: false, resetScroll: true });
    });

    menuHostEl.querySelector('#lib-more-manage-cur-group')?.addEventListener('click', () => {
      const gp = state.categoryPath;
      closeMenus();
      if (gp) openManageGroupModal(gp);
    });
  }

  function toggleFilterPopover() {
    if (state.activeMenu === 'filter') {
      closeMenus();
      return;
    }
    closeMenus();
    state.activeMenu = 'filter';
    filterMenuBtn?.classList.add('is-active');
    syncTopChrome();
    renderFilterPopover();
  }

  // ==========================================================================
  // RENDERIZAÇÃO DA ESTANTE
  // ==========================================================================

  function hydrateCoverTarget(el) {
    if (!el || el.dataset.coverRequested === '1') return;
    el.dataset.coverRequested = '1';
    const idx = Number(el.getAttribute('data-cover-book-idx'));
    const book = state.books[idx];
    if (!book) return;

    const reqWidth = state.viewMode === 'list' ? 280 : 440;
    getBookCoverDataUrl(book, { maxWidth: reqWidth }).then((coverUrl) => {
      if (destroyed || !coverUrl || !el.isConnected) return;
      const img = document.createElement('img');
      img.className = 'lib-book-cover-img';
      img.decoding = 'async';
      img.loading = 'eager';
      img.alt = book.title || book.fileName || 'Capa';
      img.src = coverUrl;

      const swap = () => {
        if (destroyed || !el.isConnected) return;
        const ph = el.querySelector('.lib-book-cover-placeholder');
        if (ph) ph.replaceWith(img);
        else {
          const oldImg = el.querySelector('.lib-book-cover-img');
          if (oldImg) oldImg.replaceWith(img);
          else el.prepend(img);
        }
      };

      if (typeof img.decode === 'function') img.decode().then(swap, swap);
      else swap();
    });
  }

  function attachLazyCovers(rootScope = shelfScrollEl, { resetObserver = true } = {}) {
    if (!rootScope) return;
    if (resetObserver) disconnectCoverObserver();

    const targets = Array.from(rootScope.querySelectorAll('[data-cover-book-idx]'))
      .filter((el) => el.dataset.coverRequested !== '1');
    if (!targets.length) return;

    if (typeof IntersectionObserver !== 'undefined') {
      if (!coverObserver) {
        coverObserver = new IntersectionObserver((entries) => {
          if (destroyed || suspended) return;
          for (const entry of entries) {
            if (entry.isIntersecting) {
              hydrateCoverTarget(entry.target);
              coverObserver?.unobserve(entry.target);
            }
          }
        }, { root: shelfScrollEl, rootMargin: '420px 0px' });
      }
      for (const el of targets) coverObserver.observe(el);
    } else {
      for (const el of targets.slice(0, 40)) hydrateCoverTarget(el);
    }
  }

  function attachInfiniteSentinel() {
    disconnectInfiniteObserver();
    if (!shelfScrollEl) return;

    const sentinel = shelfScrollEl.querySelector('#lib-infinite-sentinel');
    if (!sentinel) return;

    const remaining = Math.max(0, state.totalBooksMatched - state.books.length);
    if (remaining <= 0) {
      sentinel.style.display = 'none';
      return;
    }

    sentinel.style.display = 'block';
    sentinel.textContent = state.loadingBooks ? 'Carregando mais livros...' : '';

    if (typeof IntersectionObserver !== 'undefined') {
      infiniteObserver = new IntersectionObserver((entries) => {
        if (destroyed || suspended) return;
        for (const entry of entries) {
          if (entry.isIntersecting && !state.loadingBooks && state.books.length < state.totalBooksMatched) {
            loadBooks({ append: true, resetScroll: false });
          }
        }
      }, { root: shelfScrollEl, rootMargin: '480px 0px' });
      infiniteObserver.observe(sentinel);
    }
  }

  function buildQuickActionsHtml(b, idx) {
    return `
      <span class="lib-quick-actions">
        <button
          type="button"
          class="lib-quick-btn lib-quick-btn--pin${b.isPinned ? ' is-active' : ''}"
          data-toggle-pin-idx="${idx}"
          title="${b.isPinned ? 'Desafixar do topo' : 'Fixar no topo'}"
          aria-label="${b.isPinned ? 'Desafixar do topo' : 'Fixar no topo'}"
        >${renderPinSvg(Boolean(b.isPinned))}</button>
        <button
          type="button"
          class="lib-quick-btn lib-quick-btn--star${b.isFavorite ? ' is-active' : ''}"
          data-toggle-star-idx="${idx}"
          title="${b.isFavorite ? 'Remover dos favoritos' : 'Marcar como favorito'}"
          aria-label="${b.isFavorite ? 'Remover dos favoritos' : 'Marcar como favorito'}"
        >${renderStarSvg(Boolean(b.isFavorite))}</button>
      </span>
    `;
  }

  function buildSelectionBarHtml() {
    if (!state.selectionMode) return '';
    const count = state.selectedBookIds.size;
    return `
      <div class="lib-sel-bar" id="lib-sel-bar">
        <div class="lib-sel-bar-info">
          <span class="lib-sel-bar-title" id="lib-sel-count">${count.toLocaleString('pt-BR')} livro(s) selecionado(s)</span>
          <span class="lib-sel-bar-sub">Remove apenas da Biblioteca — os arquivos no tablet são preservados.</span>
        </div>
        <div class="lib-sel-bar-actions">
          <button type="button" class="lib-btn lib-btn--sm" id="lib-sel-all-vis" ${state.removingBatch ? 'disabled' : ''}>Selecionar visíveis</button>
          <button type="button" class="lib-btn lib-btn--sm" id="lib-sel-clear" ${count === 0 || state.removingBatch ? 'disabled' : ''}>Desmarcar</button>
          <button type="button" class="lib-btn lib-btn--danger lib-btn--sm" id="lib-sel-remove" ${count === 0 || state.removingBatch ? 'disabled' : ''}>
            ${state.removingBatch ? 'Removendo...' : `Remover da Biblioteca (${count.toLocaleString('pt-BR')})`}
          </button>
          <button type="button" class="lib-btn lib-btn--primary lib-btn--sm" id="lib-sel-done" ${state.removingBatch ? 'disabled' : ''}>Concluir</button>
        </div>
      </div>
    `;
  }

  function syncSelectionBarDom() {
    if (!shelfScrollEl || !state.selectionMode) return;
    const count = state.selectedBookIds.size;
    const cntEl = shelfScrollEl.querySelector('#lib-sel-count');
    const clearBtn = shelfScrollEl.querySelector('#lib-sel-clear');
    const remBtn = shelfScrollEl.querySelector('#lib-sel-remove');
    if (cntEl) cntEl.textContent = `${count.toLocaleString('pt-BR')} livro(s) selecionado(s)`;
    if (clearBtn) clearBtn.disabled = count === 0 || state.removingBatch;
    if (remBtn) {
      remBtn.disabled = count === 0 || state.removingBatch;
      remBtn.textContent = state.removingBatch
        ? 'Removendo...'
        : `Remover da Biblioteca (${count.toLocaleString('pt-BR')})`;
    }
  }

  function buildGridTileHtml(b, idx) {
    const selMode = state.selectionMode;
    const isSel = selMode && state.selectedBookIds.has(Number(b.id));
    return `
      <article class="lib-cover-tile${selMode ? ' is-selectable' : ''}${isSel ? ' is-selected' : ''}" data-book-card-id="${b.id}" data-book-card-idx="${idx}">
        ${selMode ? `<span class="lib-sel-check" aria-hidden="true">${isSel ? '&#10003;' : ''}</span>` : ''}
        <button type="button" class="lib-cover-tile-btn" data-open-book-idx="${idx}" data-cover-book-idx="${idx}" title="${selMode ? 'Selecionar' : 'Abrir'} ${escapeHtml(b.title)}">
          <div class="lib-book-cover-placeholder">
            <span class="lib-cover-ph-title">${escapeHtml(b.title)}</span>
            <span class="lib-cover-ph-fmt">${escapeHtml(b.format || '')}</span>
          </div>
          ${correctedBadgeHtml(b)}
        </button>
        <div class="lib-cover-tile-meta">
          <span class="lib-cover-tile-title" data-open-book-idx="${idx}">${escapeHtml(b.title)}</span>
          <div class="lib-cover-tile-bar">
            ${buildQuickActionsHtml(b, idx)}
            <button type="button" class="lib-shelf-more" data-edit-book-idx="${idx}" title="Opções do livro" aria-label="Opções do livro" style="width:24px;height:24px;margin:0;">
              ${renderUiIcon('more', { size: 14 })}
            </button>
          </div>
        </div>
      </article>
    `;
  }

  function buildShelfCardHtml(b, idx) {
    const selMode = state.selectionMode;
    const isSel = selMode && state.selectedBookIds.has(Number(b.id));
    const pct = Math.max(0, Math.min(100, Math.round(Number(b.progressPct) || 0)));
    const personalText = b.categoryPath || '';
    const yearTxt = formatLibraryPubYear(b.pubYear);
    const subMetaParts = [];
    if (b.bookGenre) subMetaParts.push(b.bookGenre);
    if (b.publisher) subMetaParts.push(b.publisher);
    if (yearTxt) subMetaParts.push(yearTxt);
    const subMetaLine = subMetaParts.join(' • ');

    return `
      <article class="lib-shelf-card${selMode ? ' is-selectable' : ''}${isSel ? ' is-selected' : ''}" data-book-card-id="${b.id}" data-book-card-idx="${idx}">
        ${selMode ? `<span class="lib-sel-check" aria-hidden="true">${isSel ? '&#10003;' : ''}</span>` : ''}
        <button type="button" class="lib-shelf-cover-btn" data-open-book-idx="${idx}" data-cover-book-idx="${idx}" title="${selMode ? 'Selecionar' : 'Abrir'} ${escapeHtml(b.title)}">
          <div class="lib-book-cover-placeholder">
            <span class="lib-cover-ph-title">${escapeHtml(b.title)}</span>
            <span class="lib-cover-ph-fmt">${escapeHtml(b.format || '')}</span>
          </div>
          ${correctedBadgeHtml(b)}
        </button>

        <div class="lib-shelf-info" data-open-book-idx="${idx}">
          <div class="lib-shelf-top">
            <div class="lib-shelf-head">
              <div class="lib-shelf-title">${escapeHtml(b.title)}</div>
              <button type="button" class="lib-shelf-more" data-edit-book-idx="${idx}" title="Opções do livro" aria-label="Opções do livro">
                ${renderUiIcon('more', { size: 16 })}
              </button>
            </div>
            ${b.author ? `<div class="lib-shelf-author">${escapeHtml(b.author)}</div>` : ''}
            ${subMetaLine ? `<div class="lib-shelf-submeta">${escapeHtml(subMetaLine)}</div>` : ''}
            ${personalText ? `
              <div class="lib-shelf-genre" title="Classificação Pessoal">
                <span class="lib-genre-ic">${ICON_TAG_SVG}</span>
                <span>${escapeHtml(personalText)}</span>
              </div>
            ` : ''}
          </div>

          <div class="lib-shelf-footer-row">
            ${buildQuickActionsHtml(b, idx)}
            <div class="lib-shelf-progress-bar">
              <div class="lib-shelf-progress-fill" style="width:${pct}%;"></div>
            </div>
            <span class="lib-shelf-progress-pct">${pct}%</span>
          </div>
        </div>
      </article>
    `;
  }

  function appendBooksToShelfDom(startIdx) {
    if (!shelfScrollEl) return false;
    const listContainer = shelfScrollEl.querySelector('#lib-books-container');
    if (!listContainer) return false;

    const slice = state.books.slice(startIdx);
    if (!slice.length) {
      attachInfiniteSentinel();
      return true;
    }

    const tpl = document.createElement('template');
    tpl.innerHTML = slice.map((b, relIdx) => {
      const absIdx = startIdx + relIdx;
      return state.viewMode === 'grid'
        ? buildGridTileHtml(b, absIdx)
        : buildShelfCardHtml(b, absIdx);
    }).join('');

    listContainer.appendChild(tpl.content);
    attachLazyCovers(listContainer, { resetObserver: false });
    attachInfiniteSentinel();
    syncTopChrome();
    return true;
  }

  function renderShelfContent({ preserveScrollTop = null } = {}) {
    if (!shelfScrollEl) return;
    syncTopChrome();

    if (!isLibraryReaderAvailable()) {
      disconnectInfiniteObserver();
      shelfScrollEl.innerHTML = `
        <div class="lib-empty-card">
          <h3>Leitor nativo disponível no aplicativo Android</h3>
          <p>A Biblioteca utiliza o motor nativo Android em modo somente leitura quando executada no APK instalado.</p>
        </div>
      `;
      return;
    }

    const s = state.summary;
    if (!state.books.length && s !== null && (s.totalBooks || 0) === 0 && !state.loadingBooks) {
      disconnectInfiniteObserver();
      shelfScrollEl.innerHTML = `
        <div class="lib-empty-card">
          <h3>Sua Biblioteca está pronta</h3>
          <p>Coloque seus arquivos PDF ou EPUB na pasta padrão (EstudoBiblico/Modulos/Biblioteca), adicione outras pastas em Configurações → Fontes ou restaure um backup salvo.</p>
          <div class="lib-toolbar-row" style="justify-content:center;margin-top:4px;">
            <button type="button" class="lib-btn lib-btn--primary" id="lib-empty-scan">Pastas da Biblioteca</button>
            <button type="button" class="lib-btn" id="lib-empty-backup">Restaurar Backup Salvo</button>
          </div>
        </div>
      `;
      shelfScrollEl.querySelector('#lib-empty-scan')?.addEventListener('click', openFoldersAndAddModal);
      shelfScrollEl.querySelector('#lib-empty-backup')?.addEventListener('click', openLocalBackupModal);
      return;
    }

    let booksHtml = '';
    if (!state.books.length) {
      if (state.loadingBooks) {
        booksHtml = '<div class="lib-empty-card"><p>Carregando livros...</p></div>';
      } else if (state.loadError) {
        booksHtml = `
          <div class="lib-empty-card">
            <h3>Não foi possível carregar a Biblioteca</h3>
            <p>${escapeHtml(state.loadError)}</p>
            <div class="lib-toolbar-row" style="justify-content:center;margin-top:4px;">
              <button type="button" class="lib-btn lib-btn--primary" id="lib-load-retry">Tentar de novo</button>
            </div>
          </div>
        `;
      } else if (state.tab === 'favorites') {
        booksHtml = `
          <div class="lib-empty-card">
            <h3>Nenhum favorito marcado ainda</h3>
            <p>Toque no ícone de estrela (★) em qualquer obra da estante ou dentro do leitor para guardá-la nos seus Favoritos.</p>
          </div>
        `;
      } else {
        booksHtml = '<div class="lib-empty-card"><p>Nenhum livro encontrado com os filtros atuais.</p></div>';
      }
    } else if (state.viewMode === 'grid') {
      booksHtml = `<div class="lib-grid" id="lib-books-container">${state.books.map((b, idx) => buildGridTileHtml(b, idx)).join('')}</div>`;
    } else if (state.viewMode === 'list') {
      booksHtml = `<div class="lib-list" id="lib-books-container">${state.books.map((b, idx) => buildShelfCardHtml(b, idx)).join('')}</div>`;
    } else {
      booksHtml = `<div class="lib-shelf-grid" id="lib-books-container">${state.books.map((b, idx) => buildShelfCardHtml(b, idx)).join('')}</div>`;
    }

    const sentinelHtml =
      '<div id="lib-infinite-sentinel" style="height:36px;display:none;text-align:center;font-size:12.5px;color:var(--text-muted);line-height:36px;"></div>';

    shelfScrollEl.innerHTML = `${buildSelectionBarHtml()}${booksHtml}${sentinelHtml}`;

    if (suspended) {
      if (typeof preserveScrollTop === 'number' && preserveScrollTop > 0) savedShelfScrollTop = preserveScrollTop;
      else if (state.pendingRestoreScroll > 0) savedShelfScrollTop = state.pendingRestoreScroll;
    } else if (typeof preserveScrollTop === 'number' && preserveScrollTop > 0) {
      savedShelfScrollTop = preserveScrollTop;
      shelfScrollEl.scrollTop = preserveScrollTop;
      window.requestAnimationFrame(() => {
        if (!destroyed && !suspended && shelfScrollEl && shelfScrollEl.isConnected) shelfScrollEl.scrollTop = preserveScrollTop;
      });
    } else if (preserveScrollTop === 0) {
      savedShelfScrollTop = 0;
      shelfScrollEl.scrollTop = 0;
    } else if (state.pendingRestoreScroll > 0) {
      const targetTop = state.pendingRestoreScroll;
      state.pendingRestoreScroll = 0;
      savedShelfScrollTop = targetTop;
      shelfScrollEl.scrollTop = targetTop;
      window.requestAnimationFrame(() => {
        if (!destroyed && !suspended && shelfScrollEl && shelfScrollEl.isConnected) shelfScrollEl.scrollTop = targetTop;
      });
    }

    attachLazyCovers(shelfScrollEl, { resetObserver: true });
    attachInfiniteSentinel();
  }

  async function loadBooks({ append = false, resetScroll = false, initialLimit = 0 } = {}) {
    if (destroyed) return;
    if (append && state.loadingBooks) return;
    if (append && state.books.length >= state.totalBooksMatched && state.totalBooksMatched > 0) return;

    const seq = ++state.querySeq;
    state.loadingBooks = true;

    const sentinel = shelfScrollEl?.querySelector('#lib-infinite-sentinel');
    if (append && sentinel) {
      sentinel.style.display = 'block';
      sentinel.textContent = 'Carregando mais livros...';
    }

    const prevScroll = (!resetScroll && !suspended && shelfScrollEl)
      ? shelfScrollEl.scrollTop
      : (resetScroll ? 0 : savedShelfScrollTop);
    const prevCount = append ? state.books.length : 0;
    if (!append) state.offset = 0;

    const reqLimit = append ? PAGE_SIZE : Math.max(PAGE_SIZE, Number(initialLimit) || PAGE_SIZE);

    try {
      const res = await queryLibraryBooks({
        tab: state.tab,
        categoryPath: state.tab === 'uncategorized' ? '' : state.categoryPath,
        includeSubgroups: state.includeSubgroups,
        format: state.format,
        query: state.query,
        sortBy: state.sortBy,
        author: state.author,
        bookGenre: state.bookGenre,
        subject: state.subject,
        publisher: state.publisher,
        year: state.year,
        titleFilter: state.titleFilter,
        folderPath: state.folderPath,
        rating: state.rating,
        limit: reqLimit,
        offset: append ? state.books.length : 0
      });
      if (destroyed || seq !== state.querySeq) return;

      const items = Array.isArray(res && res.items) ? res.items : [];
      state.loadError = '';
      state.totalBooksMatched = Number(res && res.total) || (append ? prevCount + items.length : items.length);
      state.books = append ? [...state.books, ...items] : items;
      state.offset = state.books.length;
      persistState();
    } catch (err) {
      if (destroyed || seq !== state.querySeq) return;
      appLogger.error('LIBRARY', 'Falha ao consultar livros da biblioteca', err);
      state.loadError = (err && err.message) || 'Erro ao carregar livros.';
      emitToast(state.loadError);
    } finally {
      if (!destroyed && seq === state.querySeq) {
        state.loadingBooks = false;
        if (append && prevCount > 0 && appendBooksToShelfDom(prevCount)) {
          // Anexado suavemente
        } else {
          const targetScroll = resetScroll ? 0 : (state.pendingRestoreScroll > 0 ? null : prevScroll);
          renderShelfContent({ preserveScrollTop: targetScroll });
        }
      }
    }
  }

  async function refreshAll({ keepScroll = false, forceSummary = false, initialLimit = 0 } = {}) {
    if (destroyed) return;
    try {
      const desiredLimit = initialLimit || (keepScroll ? Math.max(PAGE_SIZE, state.books.length) : PAGE_SIZE);
      const [sum] = await Promise.all([
        getLibrarySummary({ force: forceSummary }),
        loadBooks({ append: false, resetScroll: !keepScroll, initialLimit: desiredLimit })
      ]);
      if (destroyed) return;
      state.summary = sum;
      syncTopChrome();
      if (!state.books.length && (sum.totalBooks || 0) === 0 && !state.loadingBooks) {
        renderShelfContent({ preserveScrollTop: 0 });
      }
    } catch (err) {
      appLogger.error('LIBRARY', 'Erro ao atualizar resumo da biblioteca', err);
      emitToast((err && err.message) || 'Falha ao ler biblioteca.');
    }
  }

  function openBookInReader(book, { onReaderClosed = null } = {}) {
    if (!book || !book.path || !readerViewEl || !organizerViewEl) return false;
    closeMenus();
    closeDialog();
    if (shelfScrollEl && !suspended) {
      savedShelfScrollTop = Math.max(0, Math.round(shelfScrollEl.scrollTop));
    }
    // Troca de livro não dispara o retorno do leitor anterior.
    pendingReaderClosedCallback = null;
    closeActiveReader({ persistClosed: false });
    pendingReaderClosedCallback = typeof onReaderClosed === 'function' ? onReaderClosed : null;

    state.activeReaderBook = { ...book };
    persistState({
      scrollTop: savedShelfScrollTop,
      openBook: serializeOpenBookSnapshot(state.activeReaderBook)
    });
    organizerViewEl.classList.add('hidden');
    readerViewEl.classList.remove('hidden');
    syncTopChrome();

    try {
      state.activeReaderHandle = mountLibraryReader({
      containerEl: readerViewEl,
      book: state.activeReaderBook,
      onClose: () => {
        closeActiveReader({ persistClosed: true });
        if (shelfScrollEl && savedShelfScrollTop > 0) shelfScrollEl.scrollTop = savedShelfScrollTop;
        if (!getCachedLibrarySummary()) refreshAll({ keepScroll: true, forceSummary: false });
        else syncTopChrome();
      },
      onNavigateBible: (parsed) => {
        if (typeof currentOnNavigateBible === 'function') currentOnNavigateBible(parsed);
      },
      onProgressSaved: (info) => {
        if (!info || !info.id) return;
        const found = state.books.find((b) => b.id === info.id);
        if (found) {
          if (info.currentPage !== undefined) found.currentPage = info.currentPage;
          if (info.totalPages !== undefined) found.totalPages = info.totalPages;
          if (info.currentChapter !== undefined) found.currentChapter = info.currentChapter;
          if (info.progressPct !== undefined) found.progressPct = info.progressPct;
        }
        if (state.activeReaderBook && state.activeReaderBook.id === info.id) {
          if (info.currentPage !== undefined) state.activeReaderBook.currentPage = info.currentPage;
          if (info.totalPages !== undefined) state.activeReaderBook.totalPages = info.totalPages;
          if (info.currentChapter !== undefined) state.activeReaderBook.currentChapter = info.currentChapter;
          if (info.progressPct !== undefined) state.activeReaderBook.progressPct = info.progressPct;
          persistState({ openBook: serializeOpenBookSnapshot(state.activeReaderBook) });
        }
      },
      onToggleFavorite: async (b, nextFav) => {
        await updateLibraryBookMeta(b.id, { isFavorite: nextFav });
        const found = state.books.find((x) => x.id === b.id);
        if (found) found.isFavorite = nextFav;
        if (state.activeReaderBook && state.activeReaderBook.id === b.id) {
          state.activeReaderBook.isFavorite = nextFav;
          persistState();
        }
        emitToast(nextFav ? 'Adicionado aos favoritos ★' : 'Removido dos favoritos.');
      },
      onTogglePin: async (b, nextPin) => {
        await updateLibraryBookMeta(b.id, { isPinned: nextPin });
        const found = state.books.find((x) => x.id === b.id);
        if (found) found.isPinned = nextPin;
        if (state.activeReaderBook && state.activeReaderBook.id === b.id) {
          state.activeReaderBook.isPinned = nextPin;
          persistState();
        }
        emitToast(nextPin ? 'Fixado no topo da estante.' : 'Desafixado do topo.');
      },
      onEditBook: (b, onUpdated) => {
        openEditBookModal(b, onUpdated);
      },
        onToast: emitToast
      });
    } catch (err) {
      pendingReaderClosedCallback = null;
      closeActiveReader({ persistClosed: true });
      throw err;
    }
    return true;
  }

  navTriggerEl?.addEventListener('click', toggleNavDropdown);
  filterMenuBtn?.addEventListener('click', toggleFilterPopover);
  searchToggleBtn?.addEventListener('click', toggleSearchBar);

  overlay.querySelector('#lib-search-close')?.addEventListener('click', () => {
    state.searchOpen = false;
    searchBarEl?.classList.add('hidden');
    const hadQuery = Boolean(state.query.trim());
    state.query = '';
    if (searchInpEl) searchInpEl.value = '';
    savedShelfScrollTop = 0;
    persistState({ scrollTop: 0, loadedCount: PAGE_SIZE });
    syncTopChrome();
    if (hadQuery) loadBooks({ append: false, resetScroll: true });
  });

  searchInpEl?.addEventListener('input', () => {
    state.query = searchInpEl.value || '';
    savedShelfScrollTop = 0;
    persistState({ scrollTop: 0, loadedCount: PAGE_SIZE });
    if (searchDebounce) window.clearTimeout(searchDebounce);
    searchDebounce = window.setTimeout(() => {
      loadBooks({ append: false, resetScroll: true });
    }, 180);
  });

  resumeBtnEl?.addEventListener('click', () => {
    const lastBook = state.summary && state.summary.lastBook;
    if (lastBook) openBookInReader(lastBook);
  });

  shelfScrollEl?.addEventListener('click', async (ev) => {
    if (ev.target.closest('#lib-load-retry')) {
      state.loadError = '';
      state.loadingBooks = true;
      renderShelfContent({ preserveScrollTop: 0 });
      await refreshAll({ keepScroll: false, forceSummary: true });
      return;
    }

    if (ev.target.closest('#lib-sel-done')) {
      state.selectionMode = false;
      state.selectedBookIds.clear();
      renderShelfContent({ preserveScrollTop: shelfScrollEl.scrollTop });
      return;
    }

    if (ev.target.closest('#lib-sel-clear')) {
      state.selectedBookIds.clear();
      shelfScrollEl.querySelectorAll('[data-book-card-id]').forEach((card) => {
        card.classList.remove('is-selected');
        const chk = card.querySelector('.lib-sel-check');
        if (chk) chk.innerHTML = '';
      });
      syncSelectionBarDom();
      return;
    }

    if (ev.target.closest('#lib-sel-all-vis')) {
      for (const b of state.books) {
        if (b && b.id) state.selectedBookIds.add(Number(b.id));
      }
      shelfScrollEl.querySelectorAll('[data-book-card-id]').forEach((card) => {
        card.classList.add('is-selected');
        const chk = card.querySelector('.lib-sel-check');
        if (chk) chk.innerHTML = '&#10003;';
      });
      syncSelectionBarDom();
      return;
    }

    if (ev.target.closest('#lib-sel-remove')) {
      const ids = Array.from(state.selectedBookIds);
      if (!ids.length || state.removingBatch) return;
      const ok = window.confirm(
        `Remover ${ids.length.toLocaleString('pt-BR')} livro(s) da Biblioteca?\n\n` +
        'Os arquivos continuarão preservados no seu tablet e não voltarão automaticamente ao reescanear.'
      );
      if (!ok) return;
      state.removingBatch = true;
      syncSelectionBarDom();
      try {
        const res = await removeLibraryBooksBatch(ids);
        if (destroyed) return;
        const removed = Number(res && res.removedCount) || ids.length;
        state.selectedBookIds.clear();
        state.selectionMode = false;
        emitToast(`${removed.toLocaleString('pt-BR')} livro(s) removido(s) da Biblioteca (arquivos preservados no tablet).`);
        await refreshAll({ keepScroll: true, forceSummary: true });
      } catch (err) {
        emitToast((err && err.message) || 'Erro ao remover livros selecionados.');
      } finally {
        state.removingBatch = false;
        syncSelectionBarDom();
      }
      return;
    }

    if (state.selectionMode) {
      const card = ev.target.closest('[data-book-card-id]');
      if (card) {
        ev.preventDefault();
        ev.stopPropagation();
        const bid = Number(card.getAttribute('data-book-card-id')) || 0;
        if (bid > 0) {
          if (state.selectedBookIds.has(bid)) {
            state.selectedBookIds.delete(bid);
            card.classList.remove('is-selected');
            const chk = card.querySelector('.lib-sel-check');
            if (chk) chk.innerHTML = '';
          } else {
            state.selectedBookIds.add(bid);
            card.classList.add('is-selected');
            const chk = card.querySelector('.lib-sel-check');
            if (chk) chk.innerHTML = '&#10003;';
          }
          syncSelectionBarDom();
        }
        return;
      }
    }

    const pinBtn = ev.target.closest('[data-toggle-pin-idx]');
    if (pinBtn) {
      ev.stopPropagation();
      const idx = Number(pinBtn.getAttribute('data-toggle-pin-idx'));
      const b = state.books[idx];
      if (!b || pinBtn.dataset.busy === '1') return;
      pinBtn.dataset.busy = '1';
      try {
        const nextPin = !b.isPinned;
        await updateLibraryBookMeta(b.id, { isPinned: nextPin });
        if (destroyed) return;
        b.isPinned = nextPin;
        emitToast(nextPin ? 'Fixado no topo da estante.' : 'Desafixado do topo.');
        if (state.sortBy === 'shelf' || state.sortBy === 'added' || state.tab === 'pinned') {
          await refreshAll({ keepScroll: true, forceSummary: true });
        } else {
          pinBtn.classList.toggle('is-active', nextPin);
          pinBtn.innerHTML = renderPinSvg(nextPin);
          pinBtn.title = nextPin ? 'Desafixar do topo' : 'Fixar no topo';
          state.summary = await getLibrarySummary({ force: true });
          syncTopChrome();
        }
      } catch (err) {
        emitToast((err && err.message) || 'Erro ao fixar livro.');
      } finally {
        pinBtn.dataset.busy = '0';
      }
      return;
    }

    const starBtn = ev.target.closest('[data-toggle-star-idx]');
    if (starBtn) {
      ev.stopPropagation();
      const idx = Number(starBtn.getAttribute('data-toggle-star-idx'));
      const b = state.books[idx];
      if (!b || starBtn.dataset.busy === '1') return;
      starBtn.dataset.busy = '1';
      try {
        const nextFav = !b.isFavorite;
        await updateLibraryBookMeta(b.id, { isFavorite: nextFav });
        if (destroyed) return;
        b.isFavorite = nextFav;
        emitToast(nextFav ? 'Adicionado aos favoritos ★' : 'Removido dos favoritos.');
        if (state.tab === 'favorites' && !nextFav) {
          await refreshAll({ keepScroll: true, forceSummary: true });
        } else {
          starBtn.classList.toggle('is-active', nextFav);
          starBtn.innerHTML = renderStarSvg(nextFav);
          starBtn.title = nextFav ? 'Remover dos favoritos' : 'Marcar como favorito';
          state.summary = await getLibrarySummary({ force: true });
          syncTopChrome();
        }
      } catch (err) {
        emitToast((err && err.message) || 'Erro ao atualizar favorito.');
      } finally {
        starBtn.dataset.busy = '0';
      }
      return;
    }

    const editBtn = ev.target.closest('[data-edit-book-idx]');
    if (editBtn) {
      ev.stopPropagation();
      const idx = Number(editBtn.getAttribute('data-edit-book-idx'));
      const b = state.books[idx];
      if (b) openBookQuickMenu(b, editBtn);
      return;
    }

    const openBtn = ev.target.closest('[data-open-book-idx]');
    if (openBtn) {
      const idx = Number(openBtn.getAttribute('data-open-book-idx'));
      const b = state.books[idx];
      if (b) openBookInReader(b);
    }
  });

  syncLibraryTabEntry({ activate: true });
  syncTopChrome();
  const shouldKeepScrollOnOpen = Boolean(restoreMemory && (state.pendingRestoreScroll > 0 || state.pendingRestoreCount > PAGE_SIZE));
  await refreshAll({
    keepScroll: shouldKeepScrollOnOpen,
    forceSummary: false,
    initialLimit: state.pendingRestoreCount
  });

  if (!destroyed && state.pendingOpenBook && state.pendingOpenBook.path) {
    const targetBook = state.books.find((b) => b.path === state.pendingOpenBook.path) || state.pendingOpenBook;
    state.pendingOpenBook = null;
    openBookInReader(targetBook);
  }
}

// FIM library-modal.js

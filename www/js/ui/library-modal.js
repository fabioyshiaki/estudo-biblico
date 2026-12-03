import { appLogger } from '../core/logger.js';
import {
  getWorkspaceState,
  patchWorkspaceState
} from '../core/workspace-state.js';
import {
  isLibraryReaderAvailable,
  getLibraryPrefs,
  updateLibraryPrefs,
  buildGroupTree,
  splitGroupBreadcrumbs,
  getLibraryStorageRoots,
  listLibraryDirectory,
  exportLocalLibraryBackup,
  restoreLocalLibraryBackup,
  scanLibraryFolder,
  addSingleLibraryBook,
  removeLibraryFolder,
  getLibrarySummary,
  getLibraryFacets,
  queryLibraryBooks,
  updateLibraryBookMeta,
  removeLibraryBook,
  createLibraryGroup,
  renameLibraryGroup,
  deleteLibraryGroup,
  clearLibraryCatalog,
  getBookCoverDataUrl
} from '../formats/library-service.js';
import {
  openLibraryAiOrganizerModal,
  closeLibraryAiOrganizerModal
} from './library-ai-organizer.js';
import { mountLibraryReader } from './library-reader-view.js';
import { renderUiIcon } from './ui-icons.js';

const PAGE_SIZE = 60;
const UI_REV = 5;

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

function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTimestamp(ms) {
  const n = Number(ms) || 0;
  if (n <= 0) return '';
  try {
    return new Date(n).toLocaleString('pt-BR');
  } catch (err) {
    return '';
  }
}

function shortFolderLabel(path) {
  const clean = String(path || '').trim();
  if (!clean) return '';
  const stripped = clean
    .replace(/^\/storage\/[^/]+\//i, '')
    .replace(/^\/sdcard\//i, '');
  return stripped || clean;
}

function getParentDirectoryPath(filePath) {
  const clean = String(filePath || '').replace(/\\/g, '/').trim();
  const idx = clean.lastIndexOf('/');
  return idx > 0 ? clean.slice(0, idx) : '';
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

export function ensureLibraryStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('library-stylesheet')) return;
  const link = document.createElement('link');
  link.id = 'library-stylesheet';
  link.rel = 'stylesheet';
  link.href = 'css/library.css';
  document.head.appendChild(link);
}

export function closeLibraryModal() {
  closeLibraryAiOrganizerModal();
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

export async function openLibraryModal({
  docked = false,
  restoreMemory = false,
  onToast = () => {}
} = {}) {
  ensureLibraryStyles();
  closeLibraryModal();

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

  const state = {
    tab: (hasRecentRev && typeof savedMem.tab === 'string' && savedMem.tab) ? savedMem.tab : 'all',
    categoryPath: (hasRecentRev && typeof savedMem.categoryPath === 'string') ? savedMem.categoryPath : '',
    titleFilter: (hasV5Rev && typeof savedMem.titleFilter === 'string') ? savedMem.titleFilter : '',
    author: (hasV5Rev && typeof savedMem.author === 'string') ? savedMem.author : '',
    bookGenre: (hasV5Rev && typeof savedMem.bookGenre === 'string') ? savedMem.bookGenre : '',
    subject: (hasV5Rev && typeof savedMem.subject === 'string') ? savedMem.subject : '',
    publisher: (hasV5Rev && typeof savedMem.publisher === 'string') ? savedMem.publisher : '',
    year: (hasV5Rev && Number(savedMem.year) > 0) ? Number(savedMem.year) : 0,
    folderPath: (hasRecentRev && typeof savedMem.folderPath === 'string') ? savedMem.folderPath : '',
    rating: (hasRecentRev && Number(savedMem.rating) > 0) ? Number(savedMem.rating) : 0,
    includeSubgroups: (hasRecentRev && typeof savedMem.includeSubgroups === 'boolean')
      ? savedMem.includeSubgroups
      : (libPrefs.includeSubgroups !== false),
    showAllSubgroups: resolveShowAllSubgroups(),
    expandedNavGroups: new Set(),
    collapsedNavGroups: new Set(),
    format: (hasRecentRev && typeof savedMem.format === 'string' && savedMem.format)
      ? savedMem.format
      : (libPrefs.formatFilter || 'all'),
    sortBy: (hasRecentRev && typeof savedMem.sortBy === 'string' && savedMem.sortBy)
      ? savedMem.sortBy
      : (libPrefs.sortBy || 'shelf'),
    viewMode: resolveViewMode(),
    query: (hasRecentRev && typeof savedMem.query === 'string') ? savedMem.query : '',
    searchOpen: Boolean(hasRecentRev && savedMem.query),
    activeMenu: '',           // '' | 'nav' | 'filter' | 'more'
    navSection: resolveInitialNavSection(),
    navRightFilter: '',
    facetItems: [],
    facetLoading: false,
    facetSeq: 0,
    summary: null,
    books: [],
    totalBooksMatched: 0,
    offset: 0,
    loadingBooks: false,
    querySeq: 0,
    activeReaderBook: null,
    activeReaderHandle: null,
    pendingRestoreScroll: hasRecentRev ? (Number(savedMem.scrollTop) || 0) : 0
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

  function persistState(extra = {}) {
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
      format: state.format,
      sortBy: state.sortBy,
      viewMode: state.viewMode,
      query: state.query,
      navSection: state.navSection,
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
    if (state.year > 0) return `Ano: ${state.year}`;
    if (state.folderPath) return shortFolderLabel(state.folderPath);
    if (state.rating > 0) return `${state.rating} ${state.rating === 1 ? 'estrela' : 'estrelas'}`;
    if (state.tab === 'favorites') return 'Favoritos ★';
    if (state.tab === 'reading') return 'Lendo agora';
    if (state.tab === 'pinned') return 'Fixados no topo';
    if (state.tab === 'uncategorized') return 'Sem Pessoal';
    return 'Todos os livros';
  }

  function hasActiveSecondaryFilter() {
    return (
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
      state.year > 0 ||
      state.folderPath ||
      state.rating > 0 ||
      state.tab !== 'all' ||
      state.format !== 'all' ||
      state.query.trim()
    );
  }

  const overlay = document.createElement('div');
  overlay.className = docked ? 'lib-overlay ws-docked-overlay' : 'lib-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', docked ? 'false' : 'true');
  overlay.setAttribute('aria-label', 'Biblioteca');

  overlay.innerHTML = `
    <div class="lib-shell">
      <div class="lib-shell" id="lib-organizer-view" data-bref-skip="1" data-ai-no-translate="1">
        <div class="lib-topbar" id="lib-topbar">
          <button type="button" class="lib-nav-trigger" id="lib-nav-trigger" title="Selecionar Pessoal, título, autor, gênero, assunto, editora, ano ou favoritos">
            <span class="lib-nav-trigger-label" id="lib-nav-trigger-label">Todos os livros</span>
            <span class="lib-nav-trigger-caret">&#9662;</span>
          </button>

          <div class="lib-topbar-actions">
            <button type="button" class="lib-icon-btn" id="lib-btn-search-toggle" title="Buscar livros" aria-label="Buscar livros">
              ${renderUiIcon('search', { size: 18 })}
            </button>
            <button type="button" class="lib-icon-btn" id="lib-btn-filter-menu" title="Filtrar e ordenar" aria-label="Filtrar e ordenar">
              ${ICON_FILTER_SVG}
              <span class="lib-filter-dot hidden" id="lib-filter-dot"></span>
            </button>
            <button type="button" class="lib-icon-btn" id="lib-btn-more-menu" title="Mais opções da Biblioteca" aria-label="Mais opções">
              ${renderUiIcon('more', { size: 19 })}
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

        <button type="button" class="lib-fab-resume hidden" id="lib-fab-resume" title="Continuar última leitura" aria-label="Continuar última leitura">
          ${ICON_OPEN_BOOK_SVG}
        </button>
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
  const moreMenuBtn = overlay.querySelector('#lib-btn-more-menu');
  const searchBarEl = overlay.querySelector('#lib-search-bar');
  const searchInpEl = overlay.querySelector('#lib-search-input');
  const activeFilterBarEl = overlay.querySelector('#lib-active-filter-bar');
  const shelfScrollEl = overlay.querySelector('#lib-shelf-scroll');
  const fabResumeEl = overlay.querySelector('#lib-fab-resume');
  const menuHostEl = overlay.querySelector('#lib-menu-host');
  const dialogHostEl = overlay.querySelector('#lib-dialog-host');

  let searchDebounce = null;
  let navTitleDebounce = null;
  let coverObserver = null;
  let destroyed = false;

  function disconnectCoverObserver() {
    if (coverObserver) {
      try { coverObserver.disconnect(); } catch (err) {}
      coverObserver = null;
    }
  }

  function closeMenus() {
    if (navTitleDebounce) {
      window.clearTimeout(navTitleDebounce);
      navTitleDebounce = null;
    }
    state.activeMenu = '';
    navTriggerEl?.classList.remove('is-open');
    filterMenuBtn?.classList.remove('is-active');
    moreMenuBtn?.classList.remove('is-active');
    if (menuHostEl) menuHostEl.innerHTML = '';
  }

  function closeDialog() {
    if (dialogHostEl) dialogHostEl.innerHTML = '';
  }

  function closeActiveReader() {
    if (state.activeReaderHandle) {
      try { state.activeReaderHandle.destroy(); } catch (err) {}
      state.activeReaderHandle = null;
    }
    state.activeReaderBook = null;
    if (readerViewEl) {
      readerViewEl.innerHTML = '';
      readerViewEl.classList.add('hidden');
    }
    if (organizerViewEl) {
      organizerViewEl.classList.remove('hidden');
    }
  }

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      if (dialogHostEl && dialogHostEl.children.length > 0) {
        closeDialog();
        return;
      }
      if (state.activeMenu) {
        closeMenus();
        return;
      }
      if (state.activeReaderBook) {
        closeActiveReader();
        refreshAll({ keepScroll: true });
      }
    }
  };
  window.addEventListener('keydown', onKeyDown);

  activeCleanup = () => {
    destroyed = true;
    closeLibraryAiOrganizerModal();
    closeMenus();
    closeActiveReader();
    disconnectCoverObserver();
    window.removeEventListener('keydown', onKeyDown);
    if (searchDebounce) {
      window.clearTimeout(searchDebounce);
      searchDebounce = null;
    }
    if (navTitleDebounce) {
      window.clearTimeout(navTitleDebounce);
      navTitleDebounce = null;
    }
    persistState({
      scrollTop: shelfScrollEl ? Math.round(shelfScrollEl.scrollTop) : 0
    });
  };

  shelfScrollEl?.addEventListener('scroll', () => {
    persistState({ scrollTop: Math.round(shelfScrollEl.scrollTop) });
  }, { passive: true });

  // ==========================================================================
  // SINCRONIZAÇÃO DA BARRA SUPERIOR, FAIXA DE FILTRO E BOTÃO FLUTUANTE
  // ==========================================================================

  function syncTopChrome() {
    if (navTriggerLabelEl) {
      navTriggerLabelEl.textContent = getTriggerLabel();
    }
    searchToggleBtn?.classList.toggle('is-active', state.searchOpen);
    filterDotEl?.classList.toggle('hidden', !hasActiveSecondaryFilter());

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
        if (state.year > 0) pills.push(`Ano: ${state.year}`);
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
          persistState({ scrollTop: 0 });
          loadBooks({ append: false, resetScroll: true });
        });
      }
    }

    const lastBook = (state.summary && state.summary.lastBook) || null;
    if (fabResumeEl) {
      fabResumeEl.classList.toggle('hidden', !lastBook);
      if (lastBook) {
        fabResumeEl.title = `Continuar: ${lastBook.title || lastBook.fileName}`;
      }
    }
  }

  // ==========================================================================
  // MENU SUSPENSO EM DUAS COLUNAS (TODOS OS LIVROS ▾)
  // ==========================================================================

  function getMenuAnchorTop() {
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
  }

  async function loadFacetsForNavSection(sectionId, { query = '', onlyList = false } = {}) {
    const seq = ++state.facetSeq;
    state.facetLoading = true;
    if (onlyList) updateNavRightListOnly();
    else renderNavDropdown();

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
        if (onlyList) updateNavRightListOnly();
        else renderNavDropdown();
      }
    }
  }

  async function selectNavSection(sectionId) {
    if (navTitleDebounce) {
      window.clearTimeout(navTitleDebounce);
      navTitleDebounce = null;
    }
    state.navSection = sectionId;
    state.navRightFilter = '';
    persistState();

    if (sectionId === 'personal') {
      state.facetLoading = false;
      state.facetItems = [];
      renderNavDropdown();
      return;
    }

    await loadFacetsForNavSection(sectionId, { query: '', onlyList: false });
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
        ? 'Nenhum valor preenchido ainda.<br/><br/>Use o <strong>Organizador IA</strong> no menu <strong>⋮</strong> para preencher títulos, autores, gêneros, assuntos, editoras e anos aos poucos.'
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
    if (typeof preserveScrollTop === 'number') {
      rightListEl.scrollTop = preserveScrollTop;
    }
  }

  function renderNavDropdown({ preserveScrollTop = null } = {}) {
    if (!menuHostEl) return;
    const topPx = getMenuAnchorTop();
    const s = state.summary || { totalBooks: 0, favCount: 0, groups: [] };
    const personalList = Array.isArray(s.groups) ? s.groups : [];
    const hasAnySubgroup = personalList.some((g) => g && Number(g.depth) > 0);

    const leftSections = [
      { id: 'all', label: 'Todos os livros', hasArrow: false, badge: s.totalBooks || 0 },
      { id: 'favorites', label: 'Favoritos ★', hasArrow: false, badge: s.favCount || 0 },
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
        <div class="lib-dd-left">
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
                  : (sec.badge !== undefined ? `<span class="lib-dd-left-badge">${sec.badge}</span>` : '')}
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

    const rightListEl = menuHostEl.querySelector('#lib-dd-right-list');
    if (rightListEl && typeof preserveScrollTop === 'number' && preserveScrollTop > 0) {
      rightListEl.scrollTop = preserveScrollTop;
    }

    menuHostEl.querySelector('#lib-menu-backdrop')?.addEventListener('click', closeMenus);

    menuHostEl.querySelectorAll('[data-dd-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const secId = btn.getAttribute('data-dd-sec');
        if (secId === 'all') {
          clearPrimaryScope();
          persistState({ scrollTop: 0 });
          closeMenus();
          loadBooks({ append: false, resetScroll: true });
          return;
        }
        if (secId === 'favorites') {
          clearPrimaryScope();
          state.tab = 'favorites';
          persistState({ scrollTop: 0 });
          closeMenus();
          loadBooks({ append: false, resetScroll: true });
          return;
        }
        selectNavSection(secId);
      });
    });

    const rightSearchInp = menuHostEl.querySelector('#lib-dd-right-search');
    rightSearchInp?.addEventListener('input', () => {
      state.navRightFilter = rightSearchInp.value || '';
      if (state.navSection === 'titles') {
        if (navTitleDebounce) window.clearTimeout(navTitleDebounce);
        navTitleDebounce = window.setTimeout(() => {
          loadFacetsForNavSection('titles', { query: state.navRightFilter, onlyList: true });
        }, 200);
      } else {
        updateNavRightListOnly({ preserveScrollTop: 0 });
      }
    });

    menuHostEl.querySelector('#lib-dd-new-group')?.addEventListener('click', () => {
      closeMenus();
      openCreateGroupDialog(state.categoryPath || '');
    });

    menuHostEl.querySelector('#lib-dd-toggle-all-subgroups')?.addEventListener('click', () => {
      state.showAllSubgroups = !state.showAllSubgroups;
      state.expandedNavGroups.clear();
      state.collapsedNavGroups.clear();
      updateLibraryPrefs({ showAllSubgroups: state.showAllSubgroups });
      persistState();
      renderNavDropdown({ preserveScrollTop: 0 });
    });

    // Delegação única na lista direita (evita perder foco ao digitar no filtro)
    rightListEl?.addEventListener('click', (ev) => {
      const manageBtn = ev.target.closest('[data-dd-manage-group]');
      if (manageBtn) {
        ev.stopPropagation();
        const gp = manageBtn.getAttribute('data-dd-manage-group') || '';
        closeMenus();
        if (gp) openManageGroupDialog(gp);
        return;
      }

      const expandBtn = ev.target.closest('[data-dd-expand-group]');
      if (expandBtn) {
        ev.stopPropagation();
        const gp = expandBtn.getAttribute('data-dd-expand-group') || '';
        const prevScroll = rightListEl ? rightListEl.scrollTop : 0;
        toggleGroupExpansion(gp);
        updateNavRightListOnly({ preserveScrollTop: prevScroll });
        return;
      }

      const groupBtn = ev.target.closest('[data-dd-group]');
      if (groupBtn) {
        const gp = groupBtn.getAttribute('data-dd-group') || '';
        clearPrimaryScope();
        state.categoryPath = gp;
        expandAncestorsForPath(gp);
        persistState({ scrollTop: 0 });
        closeMenus();
        loadBooks({ append: false, resetScroll: true });
        return;
      }

      const facetBtn = ev.target.closest('[data-dd-facet-val]');
      if (facetBtn) {
        const val = facetBtn.getAttribute('data-dd-facet-val') || '';
        clearPrimaryScope();
        if (state.navSection === 'titles') state.titleFilter = val;
        else if (state.navSection === 'authors') state.author = val;
        else if (state.navSection === 'genres') state.bookGenre = val;
        else if (state.navSection === 'subjects') state.subject = val;
        else if (state.navSection === 'publishers') state.publisher = val;
        else if (state.navSection === 'years') state.year = Number(val) || 0;
        else if (state.navSection === 'folders') state.folderPath = val;
        else if (state.navSection === 'ratings') state.rating = Number(val) || 0;
        persistState({ scrollTop: 0 });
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
    selectNavSection(state.navSection || 'personal');
  }

  // ==========================================================================
  // POPOVER DE FILTRO E ORDENAÇÃO (FUNIL ⧩)
  // ==========================================================================

  function renderFilterPopover() {
    if (!menuHostEl) return;
    const topPx = getMenuAnchorTop();
    const s = state.summary || {};

    const tabs = [
      { id: 'all', label: `Todos (${s.totalBooks || 0})` },
      { id: 'favorites', label: `Favoritos ★ (${s.favCount || 0})` },
      { id: 'pinned', label: `Fixados (${s.pinnedCount || 0})` },
      { id: 'reading', label: `Lendo (${s.readingCount || 0})` },
      { id: 'uncategorized', label: `Sem Pessoal (${s.uncategorizedCount || 0})` }
    ];

    const formats = [
      { id: 'all', label: 'Todos os formatos' },
      { id: 'pdf', label: `PDF (${s.pdfCount || 0})` },
      { id: 'epub', label: `EPUB (${s.epubCount || 0})` }
    ];

    const sorts = [
      { id: 'shelf', label: 'Ordem da Estante (Fixados no topo)' },
      { id: 'recent', label: 'Últimos Lidos' },
      { id: 'title', label: 'Título (A–Z)' },
      { id: 'author', label: 'Autor (A–Z)' },
      { id: 'publisher', label: 'Editora (A–Z)' },
      { id: 'year', label: 'Ano de publicação' },
      { id: 'added', label: 'Adicionados recentemente' }
    ];

    menuHostEl.innerHTML = `
      <div class="lib-menu-backdrop" id="lib-menu-backdrop"></div>
      <div class="lib-popover-panel" style="top:${topPx}px;right:8px;">
        <div class="lib-pop-section">Filtro rápido</div>
        <div class="lib-pop-chips">
          ${tabs.map((t) => `
            <button type="button" class="lib-chip${state.tab === t.id ? ' is-active' : ''}" data-flt-tab="${t.id}">
              ${t.label}
            </button>
          `).join('')}
        </div>

        <div class="lib-pop-sep"></div>
        <div class="lib-pop-section">Formato</div>
        <div class="lib-pop-chips">
          ${formats.map((f) => `
            <button type="button" class="lib-chip${state.format === f.id ? ' is-active' : ''}" data-flt-fmt="${f.id}">
              ${f.label}
            </button>
          `).join('')}
        </div>

        <div class="lib-pop-sep"></div>
        <div class="lib-pop-section">Ordenar por</div>
        ${sorts.map((so) => `
          <button type="button" class="lib-pop-item${state.sortBy === so.id ? ' is-active' : ''}" data-flt-sort="${so.id}">
            <span>${so.label}</span>
            <span>${state.sortBy === so.id ? '&#10003;' : ''}</span>
          </button>
        `).join('')}

        <div class="lib-pop-sep"></div>
        <label style="display:flex;align-items:center;gap:8px;padding:10px 14px;font-size:13.2px;cursor:pointer;">
          <input type="checkbox" id="lib-flt-inc-sub" ${state.includeSubgroups ? 'checked' : ''} />
          <span>Incluir subgrupos ao selecionar Pessoal</span>
        </label>
      </div>
    `;

    menuHostEl.querySelector('#lib-menu-backdrop')?.addEventListener('click', closeMenus);

    menuHostEl.querySelectorAll('[data-flt-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.getAttribute('data-flt-tab') || 'all';
        state.tab = nextTab;
        if (nextTab === 'uncategorized') state.categoryPath = '';
        persistState({ scrollTop: 0 });
        renderFilterPopover();
        loadBooks({ append: false, resetScroll: true });
      });
    });

    menuHostEl.querySelectorAll('[data-flt-fmt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.format = btn.getAttribute('data-flt-fmt') || 'all';
        updateLibraryPrefs({ formatFilter: state.format });
        persistState({ scrollTop: 0 });
        renderFilterPopover();
        loadBooks({ append: false, resetScroll: true });
      });
    });

    menuHostEl.querySelectorAll('[data-flt-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.sortBy = btn.getAttribute('data-flt-sort') || 'shelf';
        updateLibraryPrefs({ sortBy: state.sortBy });
        persistState({ scrollTop: 0 });
        closeMenus();
        loadBooks({ append: false, resetScroll: true });
      });
    });

    menuHostEl.querySelector('#lib-flt-inc-sub')?.addEventListener('change', (ev) => {
      state.includeSubgroups = Boolean(ev.target.checked);
      updateLibraryPrefs({ includeSubgroups: state.includeSubgroups });
      persistState({ scrollTop: 0 });
      loadBooks({ append: false, resetScroll: true });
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
    renderFilterPopover();
  }

  // ==========================================================================
  // MENU SUSPENSO DE OPÇÕES GUARDADAS (⋮)
  // ==========================================================================

  function renderMorePopover() {
    if (!menuHostEl) return;
    const topPx = getMenuAnchorTop();
    const pendingCount = Number((state.summary && state.summary.pendingMetaCount) || 0);

    const views = [
      { id: 'shelf', label: 'Estante (2 colunas)' },
      { id: 'grid', label: 'Grade de capas' },
      { id: 'list', label: 'Lista compacta' }
    ];

    menuHostEl.innerHTML = `
      <div class="lib-menu-backdrop" id="lib-menu-backdrop"></div>
      <div class="lib-popover-panel" style="top:${topPx}px;right:8px;">
        <div class="lib-pop-section">Visualização</div>
        ${views.map((v) => `
          <button type="button" class="lib-pop-item${state.viewMode === v.id ? ' is-active' : ''}" data-more-view="${v.id}">
            <span>${v.label}</span>
            <span>${state.viewMode === v.id ? '&#10003;' : ''}</span>
          </button>
        `).join('')}

        <div class="lib-pop-sep"></div>
        <div class="lib-pop-section">Biblioteca e Organização</div>
        <button type="button" class="lib-pop-item" id="lib-more-ai-organizer">
          <span>Organizador IA${pendingCount > 0 ? ` (${pendingCount})` : ''}</span>
          <span style="color:var(--accent);">${renderUiIcon('geminiAi', { size: 16 })}</span>
        </button>
        <button type="button" class="lib-pop-item" id="lib-more-backup">
          <span>Backup no Celular</span>
          <span>${renderUiIcon('exportDoc', { size: 16 })}</span>
        </button>
        <button type="button" class="lib-pop-item" id="lib-more-folders">
          <span>Pastas / Adicionar Livro</span>
          <span>${renderUiIcon('folder', { size: 16 })}</span>
        </button>
        <button type="button" class="lib-pop-item" id="lib-more-new-group">
          <span>Criar grupo Pessoal</span>
          <span>${renderUiIcon('plus', { size: 16 })}</span>
        </button>
        ${state.categoryPath ? `
          <button type="button" class="lib-pop-item" id="lib-more-manage-cur-group">
            <span>Gerenciar "${escapeHtml(state.categoryPath)}"</span>
            <span>${renderUiIcon('settings', { size: 16 })}</span>
          </button>
        ` : ''}
      </div>
    `;

    menuHostEl.querySelector('#lib-menu-backdrop')?.addEventListener('click', closeMenus);

    menuHostEl.querySelectorAll('[data-more-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.getAttribute('data-more-view') || 'shelf';
        state.viewMode = nextMode;
        updateLibraryPrefs({ viewMode: nextMode });
        persistState();
        closeMenus();
        renderShelfContent({ preserveScrollTop: shelfScrollEl ? shelfScrollEl.scrollTop : 0 });
      });
    });

    menuHostEl.querySelector('#lib-more-ai-organizer')?.addEventListener('click', () => {
      closeMenus();
      openLibraryAiOrganizerModal({
        initialPersonal: state.categoryPath || '',
        onChanged: () => {
          refreshAll({ keepScroll: true, forceSummary: true });
        },
        onOpenBook: (book) => {
          openBookInReader(book);
        },
        onToast
      });
    });

    menuHostEl.querySelector('#lib-more-backup')?.addEventListener('click', () => {
      closeMenus();
      openLocalBackupDialog();
    });

    menuHostEl.querySelector('#lib-more-folders')?.addEventListener('click', () => {
      closeMenus();
      openFoldersAndAddDialog();
    });

    menuHostEl.querySelector('#lib-more-new-group')?.addEventListener('click', () => {
      closeMenus();
      openCreateGroupDialog(state.categoryPath || '');
    });

    menuHostEl.querySelector('#lib-more-manage-cur-group')?.addEventListener('click', () => {
      const gp = state.categoryPath;
      closeMenus();
      if (gp) openManageGroupDialog(gp);
    });
  }

  function toggleMorePopover() {
    if (state.activeMenu === 'more') {
      closeMenus();
      return;
    }
    closeMenus();
    state.activeMenu = 'more';
    moreMenuBtn?.classList.add('is-active');
    renderMorePopover();
  }

  // ==========================================================================
  // RENDERIZAÇÃO DA ESTANTE LIMPA (SOMENTE LIVROS + PIN E ESTRELA RÁPIDOS)
  // ==========================================================================

  function attachLazyCovers() {
    disconnectCoverObserver();
    if (!shelfScrollEl) return;
    const targets = Array.from(shelfScrollEl.querySelectorAll('[data-cover-book-idx]'));
    if (!targets.length) return;

    const hydrateTarget = (el) => {
      if (!el || el.dataset.coverRequested === '1') return;
      el.dataset.coverRequested = '1';
      const idx = Number(el.getAttribute('data-cover-book-idx'));
      const book = state.books[idx];
      if (!book) return;

      const reqWidth = state.viewMode === 'list' ? 140 : 210;
      getBookCoverDataUrl(book, { maxWidth: reqWidth }).then((dataUrl) => {
        if (destroyed || !dataUrl || !el.isConnected) return;
        const img = document.createElement('img');
        img.className = 'lib-book-cover-img';
        img.src = dataUrl;
        img.alt = book.title || book.fileName || 'Capa';
        const ph = el.querySelector('.lib-book-cover-placeholder');
        if (ph) ph.replaceWith(img);
        else el.prepend(img);
      });
    };

    if (typeof IntersectionObserver !== 'undefined') {
      coverObserver = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            hydrateTarget(entry.target);
            coverObserver?.unobserve(entry.target);
          }
        }
      }, { root: shelfScrollEl, rootMargin: '180px 0px' });

      for (const el of targets) coverObserver.observe(el);
    } else {
      for (const el of targets.slice(0, 30)) hydrateTarget(el);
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

  function buildShelfCardHtml(b, idx) {
    const pct = Math.max(0, Math.min(100, Math.round(Number(b.progressPct) || 0)));
    const personalText = b.categoryPath || '';
    const subMetaParts = [];
    if (b.bookGenre) subMetaParts.push(b.bookGenre);
    if (b.publisher) subMetaParts.push(b.publisher);
    if (Number(b.pubYear) > 0) subMetaParts.push(String(b.pubYear));
    const subMetaLine = subMetaParts.join(' • ');

    return `
      <article class="lib-shelf-card">
        <button type="button" class="lib-shelf-cover-btn" data-open-book-idx="${idx}" data-cover-book-idx="${idx}" title="Abrir ${escapeHtml(b.title)}">
          <div class="lib-book-cover-placeholder">
            <span class="lib-cover-ph-title">${escapeHtml(b.title)}</span>
            <span class="lib-cover-ph-fmt">${escapeHtml(b.format || '')}</span>
          </div>
        </button>

        <div class="lib-shelf-info" data-open-book-idx="${idx}">
          <div class="lib-shelf-top">
            <div class="lib-shelf-head">
              <div class="lib-shelf-title">${escapeHtml(b.title)}</div>
              <button type="button" class="lib-shelf-more" data-edit-book-idx="${idx}" title="Organizar livro" aria-label="Organizar livro">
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

  function renderShelfContent({ preserveScrollTop = null } = {}) {
    if (!shelfScrollEl) return;
    syncTopChrome();

    if (!isLibraryReaderAvailable()) {
      shelfScrollEl.innerHTML = `
        <div class="lib-empty-card">
          <h3>Leitor nativo disponível no aplicativo Android</h3>
          <p>A Biblioteca utiliza o motor nativo Android em modo somente leitura quando executada no APK instalado.</p>
        </div>
      `;
      return;
    }

    const s = state.summary || { totalBooks: 0 };
    if ((s.totalBooks || 0) === 0 && !state.loadingBooks) {
      shelfScrollEl.innerHTML = `
        <div class="lib-empty-card">
          <h3>Sua Biblioteca está pronta</h3>
          <p>
            Escaneie qualquer pasta de livros no cartão SD ou memória interna, ou restaure um backup salvo no seu celular.
          </p>
          <div class="lib-toolbar-row" style="justify-content:center;margin-top:4px;">
            <button type="button" class="lib-btn lib-btn--primary" id="lib-empty-scan">Escanear Pasta</button>
            <button type="button" class="lib-btn" id="lib-empty-backup">Restaurar Backup Salvo</button>
          </div>
        </div>
      `;
      shelfScrollEl.querySelector('#lib-empty-scan')?.addEventListener('click', openFoldersAndAddDialog);
      shelfScrollEl.querySelector('#lib-empty-backup')?.addEventListener('click', openLocalBackupDialog);
      return;
    }

    let booksHtml = '';
    if (!state.books.length) {
      if (state.loadingBooks) {
        booksHtml = '<div class="lib-empty-card"><p>Carregando livros...</p></div>';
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
      booksHtml = `
        <div class="lib-grid">
          ${state.books.map((b, idx) => `
            <article class="lib-cover-tile">
              <button type="button" class="lib-cover-tile-btn" data-open-book-idx="${idx}" data-cover-book-idx="${idx}" title="Abrir ${escapeHtml(b.title)}">
                <div class="lib-book-cover-placeholder">
                  <span class="lib-cover-ph-title">${escapeHtml(b.title)}</span>
                  <span class="lib-cover-ph-fmt">${escapeHtml(b.format || '')}</span>
                </div>
              </button>
              <div class="lib-cover-tile-meta">
                <span class="lib-cover-tile-title" data-open-book-idx="${idx}">${escapeHtml(b.title)}</span>
                <div class="lib-cover-tile-bar">
                  ${buildQuickActionsHtml(b, idx)}
                  <button type="button" class="lib-shelf-more" data-edit-book-idx="${idx}" title="Organizar livro" aria-label="Organizar livro" style="width:24px;height:24px;margin:0;">
                    ${renderUiIcon('more', { size: 14 })}
                  </button>
                </div>
              </div>
            </article>
          `).join('')}
        </div>
      `;
    } else if (state.viewMode === 'list') {
      booksHtml = `
        <div class="lib-list">
          ${state.books.map((b, idx) => buildShelfCardHtml(b, idx)).join('')}
        </div>
      `;
    } else {
      booksHtml = `
        <div class="lib-shelf-grid">
          ${state.books.map((b, idx) => buildShelfCardHtml(b, idx)).join('')}
        </div>
      `;
    }

    const remaining = Math.max(0, state.totalBooksMatched - state.books.length);
    const loadMoreHtml = remaining > 0
      ? `
        <div class="lib-load-more-wrap">
          <button type="button" class="lib-btn lib-btn--soft" id="lib-btn-load-more" ${state.loadingBooks ? 'disabled' : ''}>
            ${state.loadingBooks ? 'Carregando...' : `Carregar mais (+${remaining})`}
          </button>
        </div>
      `
      : '';

    shelfScrollEl.innerHTML = `${booksHtml}${loadMoreHtml}`;

    if (typeof preserveScrollTop === 'number') {
      shelfScrollEl.scrollTop = preserveScrollTop;
    } else if (state.pendingRestoreScroll > 0) {
      const targetTop = state.pendingRestoreScroll;
      state.pendingRestoreScroll = 0;
      window.requestAnimationFrame(() => {
        if (shelfScrollEl) shelfScrollEl.scrollTop = targetTop;
      });
    }

    attachLazyCovers();
  }

  // ==========================================================================
  // CARREGAMENTO DE DADOS
  // ==========================================================================

  async function loadBooks({ append = false, resetScroll = false } = {}) {
    if (destroyed) return;
    const seq = ++state.querySeq;
    state.loadingBooks = true;

    const prevScroll = (!resetScroll && shelfScrollEl) ? shelfScrollEl.scrollTop : 0;
    if (!append) {
      state.offset = 0;
    }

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
        limit: PAGE_SIZE,
        offset: append ? state.books.length : 0
      });
      if (destroyed || seq !== state.querySeq) return;

      const items = Array.isArray(res && res.items) ? res.items : [];
      state.totalBooksMatched = Number(res && res.total) || items.length;
      state.books = append ? [...state.books, ...items] : items;
      state.offset = state.books.length;
    } catch (err) {
      if (destroyed || seq !== state.querySeq) return;
      appLogger.error('LIBRARY', 'Falha ao consultar livros da biblioteca', err);
      onToast((err && err.message) || 'Erro ao carregar livros.');
    } finally {
      if (!destroyed && seq === state.querySeq) {
        state.loadingBooks = false;
        renderShelfContent({ preserveScrollTop: resetScroll ? 0 : prevScroll });
      }
    }
  }

  async function refreshAll({ keepScroll = false, forceSummary = true } = {}) {
    if (destroyed) return;
    try {
      state.summary = await getLibrarySummary({ force: forceSummary });
      if (destroyed) return;
      await loadBooks({ append: false, resetScroll: !keepScroll });
    } catch (err) {
      appLogger.error('LIBRARY', 'Erro ao atualizar resumo da biblioteca', err);
      onToast((err && err.message) || 'Falha ao ler biblioteca.');
    }
  }

  // ==========================================================================
  // ABERTURA DO LEITOR INTEGRADO
  // ==========================================================================

  function openBookInReader(book) {
    if (!book || !book.path || !readerViewEl || !organizerViewEl) return;
    closeMenus();
    closeDialog();
    closeActiveReader();

    state.activeReaderBook = { ...book };
    organizerViewEl.classList.add('hidden');
    readerViewEl.classList.remove('hidden');

    state.activeReaderHandle = mountLibraryReader({
      containerEl: readerViewEl,
      book: state.activeReaderBook,
      onClose: () => {
        closeActiveReader();
        refreshAll({ keepScroll: true, forceSummary: true });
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
      },
      onToggleFavorite: async (b, nextFav) => {
        await updateLibraryBookMeta(b.id, { isFavorite: nextFav });
        const found = state.books.find((x) => x.id === b.id);
        if (found) found.isFavorite = nextFav;
        onToast(nextFav ? 'Adicionado aos favoritos ★' : 'Removido dos favoritos.');
      },
      onTogglePin: async (b, nextPin) => {
        await updateLibraryBookMeta(b.id, { isPinned: nextPin });
        const found = state.books.find((x) => x.id === b.id);
        if (found) found.isPinned = nextPin;
        onToast(nextPin ? 'Fixado no topo da estante.' : 'Desafixado do topo.');
      },
      onEditBook: (b, onUpdated) => {
        openEditBookDialog(b, onUpdated);
      },
      onToast
    });
  }

  // ==========================================================================
  // DIÁLOGO: BACKUP E RESTAURAÇÃO LOCAL NO CELULAR (.eblib / .db)
  // ==========================================================================

  async function openLocalBackupDialog() {
    if (!dialogHostEl) return;
    let roots = [];
    let dirData = null;
    let customFileName = '';
    let busy = false;
    let statusMsg = '';

    async function loadDir(targetPath = '') {
      busy = true;
      renderDialog();
      try {
        if (!roots.length) roots = await getLibraryStorageRoots();
        let startPath = targetPath;
        if (!startPath) {
          const lastDir = getParentDirectoryPath(state.summary && state.summary.lastBackupPath);
          startPath = lastDir || (roots[0] && roots[0].path) || '/storage/emulated/0';
        }
        try {
          dirData = await listLibraryDirectory(startPath, 'backup');
        } catch (firstErr) {
          const fallbackRoot = (roots[0] && roots[0].path) || '/storage/emulated/0';
          dirData = await listLibraryDirectory(fallbackRoot, 'backup');
        }
        statusMsg = '';
      } catch (err) {
        statusMsg = (err && err.message) || 'Não foi possível abrir esta pasta.';
      } finally {
        busy = false;
        if (!destroyed && dialogHostEl.children.length) renderDialog();
      }
    }

    async function runExport(targetDirPath = '') {
      busy = true;
      statusMsg = 'Salvando cópia completa da Biblioteca no celular...';
      renderDialog();
      try {
        const res = await exportLocalLibraryBackup({
          dirPath: targetDirPath,
          fileName: customFileName
        });
        if (destroyed) return;
        state.summary = await getLibrarySummary({ force: true });
        customFileName = '';
        statusMsg = `Backup salvo (${formatBytes(res.sizeBytes)}): ${res.path}`;
        onToast(`Backup salvo: ${res.fileName}`);
        const savedDir = getParentDirectoryPath(res.path);
        if (savedDir) {
          dirData = await listLibraryDirectory(savedDir, 'backup').catch(() => dirData);
        }
      } catch (err) {
        statusMsg = `Erro ao salvar: ${(err && err.message) || 'Falha ao gravar backup.'}`;
      } finally {
        busy = false;
        if (!destroyed && dialogHostEl.children.length) renderDialog();
      }
    }

    async function runRestore(filePath) {
      if (!window.confirm('Restaurar este backup? O catálogo atual da Biblioteca será substituído pelos dados salvos neste arquivo (seus arquivos de livros no aparelho não serão apagados).')) {
        return;
      }
      busy = true;
      statusMsg = 'Validando e restaurando backup salvo...';
      renderDialog();
      try {
        const res = await restoreLocalLibraryBackup(filePath);
        if (destroyed) return;
        closeDialog();
        clearPrimaryScope();
        state.expandedNavGroups.clear();
        state.collapsedNavGroups.clear();
        onToast(
          `Backup restaurado: ${res.totalBooks} livros, ${res.groupsCount} grupos Pessoais e ${res.favCount} favorito(s).`
        );
        await refreshAll({ keepScroll: false, forceSummary: true });
      } catch (err) {
        busy = false;
        statusMsg = `Erro ao restaurar: ${(err && err.message) || 'Arquivo de backup inválido.'}`;
        renderDialog();
      }
    }

    function renderDialog() {
      const curPath = (dirData && dirData.currentPath) || '';
      const parentPath = (dirData && dirData.parentPath) || '';
      const dirs = (dirData && dirData.directories) || [];
      const files = (dirData && dirData.files) || [];
      const lastBackupPath = (state.summary && state.summary.lastBackupPath) || '';
      const lastBackupAt = formatTimestamp(state.summary && state.summary.lastBackupAt);

      dialogHostEl.innerHTML = `
        <div class="lib-dialog-backdrop" id="lib-dlg-bg">
          <div class="lib-dialog-sheet">
            <div class="lib-dialog-head">
              <h3 class="lib-dialog-title">Backup da Biblioteca no Celular</h3>
              <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-dlg-close" aria-label="Fechar">
                ${renderUiIcon('close', { size: 15 })}
              </button>
            </div>
            <div class="lib-dialog-body">
              <div class="lib-backup-card">
                <span class="lib-field-label">Salvar organização atual</span>
                <p style="margin:0;font-size:12.8px;line-height:1.45;color:var(--text-muted);">
                  Salva todos os livros catalogados, classificação Pessoal, favoritos ★, fixados, títulos, autores, gêneros, assuntos, editoras, anos, etiquetas do Organizador IA e progresso de leitura em um arquivo <code>.eblib</code> no seu aparelho.
                </p>
                <div class="lib-field">
                  <input
                    type="text"
                    class="lib-search-input"
                    id="lib-bk-filename"
                    value="${escapeHtml(customFileName)}"
                    placeholder="Nome opcional (deixe vazio para usar data e hora)"
                    style="min-height:34px;font-size:13.2px;"
                    ${busy ? 'disabled' : ''}
                  />
                </div>
                <div class="lib-toolbar-row">
                  <button type="button" class="lib-btn lib-btn--primary lib-btn--sm" id="lib-bk-save-default" ${busy ? 'disabled' : ''}>
                    Salvar em Documents/EstudoBiblico/Backups
                  </button>
                  ${curPath ? `
                    <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-bk-save-here" ${busy ? 'disabled' : ''}>
                      Salvar na pasta aberta abaixo
                    </button>
                  ` : ''}
                </div>
                ${lastBackupPath ? `
                  <div style="font-size:11.6px;color:var(--text-muted);word-break:break-all;">
                    Último backup${lastBackupAt ? ` (${escapeHtml(lastBackupAt)})` : ''}: ${escapeHtml(lastBackupPath)}
                  </div>
                ` : ''}
              </div>

              ${statusMsg ? `<div class="lib-fs-path" style="color:var(--accent);font-weight:700;">${escapeHtml(statusMsg)}</div>` : ''}

              <div class="lib-field">
                <span class="lib-field-label">Restaurar backup salvo (.eblib / .db) ou escolher pasta</span>
                <div class="lib-toolbar-row">
                  ${roots.map((r) => `
                    <button type="button" class="lib-btn lib-btn--sm" data-bk-root="${escapeHtml(r.path)}" ${busy ? 'disabled' : ''}>
                      ${escapeHtml(r.name)}
                    </button>
                  `).join('')}
                  ${parentPath && parentPath !== curPath ? `
                    <button type="button" class="lib-btn lib-btn--sm" id="lib-bk-up" ${busy ? 'disabled' : ''}>&uarr; Subir</button>
                  ` : ''}
                </div>
              </div>

              ${curPath ? `<div class="lib-fs-path">${escapeHtml(curPath)}</div>` : ''}

              <div class="lib-fs-list">
                ${dirs.map((d) => `
                  <button type="button" class="lib-fs-item" data-bk-dir="${escapeHtml(d.path)}" ${busy ? 'disabled' : ''}>
                    <span>&#128193; ${escapeHtml(d.name)}</span>
                    <span style="color:var(--text-muted);font-size:12px;">Abrir &rsaquo;</span>
                  </button>
                `).join('')}
                ${files.map((f) => `
                  <div class="lib-fs-item">
                    <div style="min-width:0;flex:1;">
                      <div style="font-weight:700;font-size:13.2px;word-break:break-word;">&#128190; ${escapeHtml(f.name)}</div>
                      <div style="font-size:11.6px;color:var(--text-muted);">${formatBytes(f.sizeBytes)}</div>
                    </div>
                    <button type="button" class="lib-btn lib-btn--primary lib-btn--sm" data-bk-restore="${escapeHtml(f.path)}" ${busy ? 'disabled' : ''}>Restaurar</button>
                  </div>
                `).join('')}
                ${!busy && !dirs.length && !files.length ? '<p style="font-size:13px;color:var(--text-muted);margin:6px 0;">Nenhum arquivo .eblib ou .db nesta pasta.</p>' : ''}
              </div>
            </div>
          </div>
        </div>
      `;

      dialogHostEl.querySelector('#lib-dlg-bg')?.addEventListener('click', (ev) => {
        if (ev.target.id === 'lib-dlg-bg' && !busy) closeDialog();
      });
      dialogHostEl.querySelector('#lib-dlg-close')?.addEventListener('click', () => {
        if (!busy) closeDialog();
      });
      dialogHostEl.querySelector('#lib-bk-filename')?.addEventListener('input', (ev) => {
        customFileName = ev.target.value || '';
      });
      dialogHostEl.querySelector('#lib-bk-save-default')?.addEventListener('click', () => runExport(''));
      dialogHostEl.querySelector('#lib-bk-save-here')?.addEventListener('click', () => {
        if (curPath) runExport(curPath);
      });
      dialogHostEl.querySelectorAll('[data-bk-root]').forEach((btn) => {
        btn.addEventListener('click', () => loadDir(btn.getAttribute('data-bk-root')));
      });
      dialogHostEl.querySelector('#lib-bk-up')?.addEventListener('click', () => {
        if (parentPath) loadDir(parentPath);
      });
      dialogHostEl.querySelectorAll('[data-bk-dir]').forEach((btn) => {
        btn.addEventListener('click', () => loadDir(btn.getAttribute('data-bk-dir')));
      });
      dialogHostEl.querySelectorAll('[data-bk-restore]').forEach((btn) => {
        btn.addEventListener('click', () => runRestore(btn.getAttribute('data-bk-restore')));
      });
    }

    renderDialog();
    await loadDir('');
  }

  // ==========================================================================
  // DIÁLOGO: ESCANEAR PASTAS OU ADICIONAR LIVRO INDIVIDUAL
  // ==========================================================================

  async function openFoldersAndAddDialog() {
    if (!dialogHostEl) return;
    let roots = [];
    let dirData = null;
    let recursive = true;
    let deriveSubgroups = true;
    let defaultCategory = state.categoryPath || '';
    let busy = false;
    let statusMsg = '';

    async function loadDir(targetPath = '') {
      busy = true;
      renderDialog();
      try {
        if (!roots.length) roots = await getLibraryStorageRoots();
        const startPath = targetPath || (roots[0] && roots[0].path) || '/storage/emulated/0';
        dirData = await listLibraryDirectory(startPath, 'books');
        statusMsg = '';
      } catch (err) {
        statusMsg = (err && err.message) || 'Falha ao listar pasta.';
      } finally {
        busy = false;
        if (!destroyed && dialogHostEl.children.length) renderDialog();
      }
    }

    async function runScan(folderPath) {
      busy = true;
      statusMsg = 'Escaneando livros em modo somente leitura...';
      renderDialog();
      try {
        const res = await scanLibraryFolder(folderPath, {
          recursive,
          defaultCategory,
          deriveSubgroups
        });
        if (destroyed) return;
        closeDialog();
        onToast(`Pasta escaneada: +${res.addedBooks} novo(s) livro(s) (${res.skippedExisting} já catalogado(s)).`);
        await refreshAll({ keepScroll: true, forceSummary: true });
      } catch (err) {
        busy = false;
        statusMsg = `Erro: ${(err && err.message) || 'Falha ao escanear pasta.'}`;
        renderDialog();
      }
    }

    function renderDialog() {
      const curPath = (dirData && dirData.currentPath) || '';
      const parentPath = (dirData && dirData.parentPath) || '';
      const dirs = (dirData && dirData.directories) || [];
      const files = (dirData && dirData.files) || [];
      const savedFolders = (state.summary && Array.isArray(state.summary.folders)) ? state.summary.folders : [];

      dialogHostEl.innerHTML = `
        <div class="lib-dialog-backdrop" id="lib-dlg-bg">
          <div class="lib-dialog-sheet">
            <div class="lib-dialog-head">
              <h3 class="lib-dialog-title">Pastas e Livros</h3>
              <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-dlg-close" aria-label="Fechar">
                ${renderUiIcon('close', { size: 15 })}
              </button>
            </div>
            <div class="lib-dialog-body">
              <div class="lib-field">
                <label class="lib-field-label" for="lib-scan-cat">Classificação Pessoal destino opcional (ex.: Teologia/Sistemática)</label>
                <input type="text" class="lib-search-input" id="lib-scan-cat" value="${escapeHtml(defaultCategory)}" placeholder="Deixe vazio para usar o nome das subpastas" ${busy ? 'disabled' : ''} />
              </div>

              <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
                <input type="checkbox" id="lib-scan-rec" ${recursive ? 'checked' : ''} ${busy ? 'disabled' : ''} />
                <span>Incluir subpastas</span>
              </label>
              <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
                <input type="checkbox" id="lib-scan-subgrp" ${deriveSubgroups ? 'checked' : ''} ${busy ? 'disabled' : ''} />
                <span>Criar grupos/subgrupos Pessoais automaticamente pelas subpastas</span>
              </label>

              ${statusMsg ? `<div class="lib-fs-path" style="color:var(--accent);font-weight:700;">${escapeHtml(statusMsg)}</div>` : ''}

              <div class="lib-toolbar-row">
                ${roots.map((r) => `
                  <button type="button" class="lib-btn lib-btn--sm" data-sc-root="${escapeHtml(r.path)}" ${busy ? 'disabled' : ''}>
                    ${escapeHtml(r.name)}
                  </button>
                `).join('')}
                ${parentPath && parentPath !== curPath ? `<button type="button" class="lib-btn lib-btn--sm" id="lib-sc-up" ${busy ? 'disabled' : ''}>&uarr; Subir</button>` : ''}
                ${curPath ? `<button type="button" class="lib-btn lib-btn--primary lib-btn--sm" id="lib-sc-run" ${busy ? 'disabled' : ''}>Escanear esta pasta</button>` : ''}
              </div>

              ${curPath ? `<div class="lib-fs-path">${escapeHtml(curPath)}</div>` : ''}

              <div class="lib-fs-list">
                ${dirs.map((d) => `
                  <button type="button" class="lib-fs-item" data-sc-dir="${escapeHtml(d.path)}" ${busy ? 'disabled' : ''}>
                    <span>&#128193; ${escapeHtml(d.name)}</span>
                    <span style="color:var(--text-muted);font-size:12px;">Abrir &rsaquo;</span>
                  </button>
                `).join('')}
                ${files.map((f) => `
                  <div class="lib-fs-item">
                    <div style="min-width:0;flex:1;">
                      <div style="font-weight:600;font-size:13px;word-break:break-word;">${f.kind === 'epub' ? '&#128215;' : '&#128196;'} ${escapeHtml(f.name)}</div>
                      <div style="font-size:11.5px;color:var(--text-muted);">${formatBytes(f.sizeBytes)}</div>
                    </div>
                    <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" data-sc-add-file="${escapeHtml(f.path)}" ${busy ? 'disabled' : ''}>Adicionar</button>
                  </div>
                `).join('')}
              </div>

              ${savedFolders.length ? `
                <div class="lib-field" style="border-top:1px solid var(--border);padding-top:10px;">
                  <span class="lib-field-label">Pastas registradas (${savedFolders.length})</span>
                  <div style="display:flex;flex-direction:column;gap:6px;">
                    ${savedFolders.map((sf) => `
                      <div class="lib-fs-item">
                        <span style="font-size:12.5px;word-break:break-all;flex:1;">${escapeHtml(sf.path)}</span>
                        <div style="display:inline-flex;gap:4px;">
                          <button type="button" class="lib-btn lib-btn--sm" data-sc-rescan="${escapeHtml(sf.path)}" ${busy ? 'disabled' : ''}>Reescanear</button>
                          <button type="button" class="lib-btn lib-btn--danger lib-btn--sm" data-sc-rem-folder="${escapeHtml(sf.path)}" ${busy ? 'disabled' : ''}>&times;</button>
                        </div>
                      </div>
                    `).join('')}
                  </div>
                </div>
              ` : ''}

              ${(state.summary && state.summary.totalBooks > 0) ? `
                <div style="border-top:1px solid var(--border);padding-top:10px;display:flex;justify-content:flex-end;">
                  <button type="button" class="lib-btn lib-btn--danger lib-btn--sm" id="lib-sc-clear-all" ${busy ? 'disabled' : ''}>Limpar catálogo inteiro</button>
                </div>
              ` : ''}
            </div>
          </div>
        </div>
      `;

      dialogHostEl.querySelector('#lib-dlg-bg')?.addEventListener('click', (ev) => {
        if (ev.target.id === 'lib-dlg-bg' && !busy) closeDialog();
      });
      dialogHostEl.querySelector('#lib-dlg-close')?.addEventListener('click', () => {
        if (!busy) closeDialog();
      });
      dialogHostEl.querySelector('#lib-scan-cat')?.addEventListener('input', (ev) => {
        defaultCategory = ev.target.value || '';
      });
      dialogHostEl.querySelector('#lib-scan-rec')?.addEventListener('change', (ev) => {
        recursive = Boolean(ev.target.checked);
      });
      dialogHostEl.querySelector('#lib-scan-subgrp')?.addEventListener('change', (ev) => {
        deriveSubgroups = Boolean(ev.target.checked);
      });
      dialogHostEl.querySelectorAll('[data-sc-root]').forEach((btn) => {
        btn.addEventListener('click', () => loadDir(btn.getAttribute('data-sc-root')));
      });
      dialogHostEl.querySelector('#lib-sc-up')?.addEventListener('click', () => {
        if (parentPath) loadDir(parentPath);
      });
      dialogHostEl.querySelector('#lib-sc-run')?.addEventListener('click', () => {
        if (curPath) runScan(curPath);
      });
      dialogHostEl.querySelectorAll('[data-sc-dir]').forEach((btn) => {
        btn.addEventListener('click', () => loadDir(btn.getAttribute('data-sc-dir')));
      });
      dialogHostEl.querySelectorAll('[data-sc-add-file]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const fp = btn.getAttribute('data-sc-add-file');
          if (!fp) return;
          try {
            const res = await addSingleLibraryBook(fp, { categoryPath: defaultCategory });
            onToast(`Livro adicionado: ${res.title || ''}`);
            await refreshAll({ keepScroll: true, forceSummary: true });
          } catch (err) {
            onToast((err && err.message) || 'Falha ao adicionar livro.');
          }
        });
      });
      dialogHostEl.querySelectorAll('[data-sc-rescan]').forEach((btn) => {
        btn.addEventListener('click', () => runScan(btn.getAttribute('data-sc-rescan')));
      });
      dialogHostEl.querySelectorAll('[data-sc-rem-folder]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await removeLibraryFolder(btn.getAttribute('data-sc-rem-folder'));
          state.summary = await getLibrarySummary({ force: true });
          renderDialog();
        });
      });
      dialogHostEl.querySelector('#lib-sc-clear-all')?.addEventListener('click', async () => {
        if (!window.confirm('Limpar todo o catálogo da Biblioteca? Seus arquivos no aparelho NÃO serão apagados.')) {
          return;
        }
        await clearLibraryCatalog();
        clearPrimaryScope();
        state.expandedNavGroups.clear();
        state.collapsedNavGroups.clear();
        closeDialog();
        onToast('Catálogo da biblioteca limpo (arquivos originais preservados).');
        await refreshAll({ keepScroll: false, forceSummary: true });
      });
    }

    renderDialog();
    await loadDir('');
  }

  // ==========================================================================
  // DIÁLOGOS: GERENCIAR CLASSIFICAÇÃO PESSOAL E EDITAR LIVRO
  // ==========================================================================

  function openCreateGroupDialog(parentPrefix = '') {
    if (!dialogHostEl) return;
    const prefix = parentPrefix ? `${parentPrefix}/` : '';
    dialogHostEl.innerHTML = `
      <div class="lib-dialog-backdrop" id="lib-dlg-bg">
        <div class="lib-dialog-sheet" style="max-width:440px;">
          <div class="lib-dialog-head">
            <h3 class="lib-dialog-title">${parentPrefix ? 'Novo Subgrupo Pessoal' : 'Novo Grupo Pessoal'}</h3>
            <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-dlg-close" aria-label="Fechar">
              ${renderUiIcon('close', { size: 15 })}
            </button>
          </div>
          <form class="lib-dialog-body" id="lib-new-grp-form">
            <div class="lib-field">
              <label class="lib-field-label" for="lib-new-grp-inp">Caminho Pessoal (use "/" para subgrupos)</label>
              <input
                type="text"
                class="lib-search-input"
                id="lib-new-grp-inp"
                value="${escapeHtml(prefix)}"
                placeholder="Ex.: Lições/Adultos ou Secular/Ed. Vozes"
              />
            </div>
            <div class="lib-toolbar-row" style="justify-content:flex-end;">
              <button type="button" class="lib-btn" id="lib-new-grp-cancel">Cancelar</button>
              <button type="submit" class="lib-btn lib-btn--primary">Criar</button>
            </div>
          </form>
        </div>
      </div>
    `;

    const inp = dialogHostEl.querySelector('#lib-new-grp-inp');
    inp?.focus();

    dialogHostEl.querySelector('#lib-dlg-bg')?.addEventListener('click', (ev) => {
      if (ev.target.id === 'lib-dlg-bg') closeDialog();
    });
    dialogHostEl.querySelector('#lib-dlg-close')?.addEventListener('click', closeDialog);
    dialogHostEl.querySelector('#lib-new-grp-cancel')?.addEventListener('click', closeDialog);

    dialogHostEl.querySelector('#lib-new-grp-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const val = inp ? inp.value.trim() : '';
      if (!val) return;
      const res = await createLibraryGroup(val);
      closeDialog();
      if (res && res.ok) {
        clearPrimaryScope();
        state.categoryPath = res.path;
        expandAncestorsForPath(res.path);
        persistState({ scrollTop: 0 });
        onToast(`Grupo Pessoal "${res.path}" criado.`);
        await refreshAll({ keepScroll: false, forceSummary: true });
      }
    });
  }

  function openManageGroupDialog(groupPath) {
    if (!dialogHostEl || !groupPath) return;
    dialogHostEl.innerHTML = `
      <div class="lib-dialog-backdrop" id="lib-dlg-bg">
        <div class="lib-dialog-sheet" style="max-width:460px;">
          <div class="lib-dialog-head">
            <h3 class="lib-dialog-title">Gerenciar Classificação Pessoal</h3>
            <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-dlg-close" aria-label="Fechar">
              ${renderUiIcon('close', { size: 15 })}
            </button>
          </div>
          <div class="lib-dialog-body">
            <form id="lib-ren-grp-form" style="display:flex;flex-direction:column;gap:8px;">
              <div class="lib-field">
                <label class="lib-field-label" for="lib-ren-grp-inp">Renomear ou mover caminho</label>
                <input type="text" class="lib-search-input" id="lib-ren-grp-inp" value="${escapeHtml(groupPath)}" />
              </div>
              <div class="lib-toolbar-row">
                <button type="submit" class="lib-btn lib-btn--primary">Salvar nome</button>
                <button type="button" class="lib-btn lib-btn--soft" id="lib-grp-add-sub">+ Criar subgrupo dentro</button>
              </div>
            </form>

            <div style="border-top:1px solid var(--border);padding-top:10px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <span style="font-size:12.5px;color:var(--text-muted);">Excluir o grupo mantém os livros em "Sem Pessoal".</span>
              <button type="button" class="lib-btn lib-btn--danger lib-btn--sm" id="lib-grp-del-btn">Excluir grupo</button>
            </div>
          </div>
        </div>
      </div>
    `;

    dialogHostEl.querySelector('#lib-dlg-bg')?.addEventListener('click', (ev) => {
      if (ev.target.id === 'lib-dlg-bg') closeDialog();
    });
    dialogHostEl.querySelector('#lib-dlg-close')?.addEventListener('click', closeDialog);

    dialogHostEl.querySelector('#lib-grp-add-sub')?.addEventListener('click', () => {
      openCreateGroupDialog(groupPath);
    });

    dialogHostEl.querySelector('#lib-ren-grp-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const inp = dialogHostEl.querySelector('#lib-ren-grp-inp');
      const nextPath = inp ? inp.value.trim() : '';
      if (!nextPath || nextPath === groupPath) {
        closeDialog();
        return;
      }
      const res = await renameLibraryGroup(groupPath, nextPath);
      closeDialog();
      if (res && res.ok) {
        if (state.categoryPath === groupPath || state.categoryPath.startsWith(`${groupPath}/`)) {
          state.categoryPath = res.newPath + state.categoryPath.slice(groupPath.length);
          expandAncestorsForPath(state.categoryPath);
        }
        onToast(`Classificação Pessoal atualizada para "${res.newPath}".`);
        await refreshAll({ keepScroll: true, forceSummary: true });
      }
    });

    dialogHostEl.querySelector('#lib-grp-del-btn')?.addEventListener('click', async () => {
      if (!window.confirm(`Excluir o grupo Pessoal "${groupPath}" e seus subgrupos? Os arquivos dos livros não serão apagados.`)) {
        return;
      }
      await deleteLibraryGroup(groupPath);
      if (state.categoryPath === groupPath || state.categoryPath.startsWith(`${groupPath}/`)) {
        state.categoryPath = '';
      }
      closeDialog();
      onToast('Grupo Pessoal removido.');
      await refreshAll({ keepScroll: false, forceSummary: true });
    });
  }

  function openEditBookDialog(book, onSavedCallback = null) {
    if (!dialogHostEl || !book) return;
    const allPersonal = (state.summary && Array.isArray(state.summary.groups)) ? state.summary.groups : [];

    dialogHostEl.innerHTML = `
      <div class="lib-dialog-backdrop" id="lib-dlg-bg">
        <div class="lib-dialog-sheet" style="max-width:520px;">
          <div class="lib-dialog-head">
            <h3 class="lib-dialog-title">Organizar Livro</h3>
            <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-dlg-close" aria-label="Fechar">
              ${renderUiIcon('close', { size: 15 })}
            </button>
          </div>
          <form class="lib-dialog-body" id="lib-edit-book-form">
            <div class="lib-field">
              <label class="lib-field-label" for="lib-eb-title">Título</label>
              <input type="text" class="lib-search-input" id="lib-eb-title" value="${escapeHtml(book.title || '')}" />
            </div>

            <div class="lib-field">
              <label class="lib-field-label" for="lib-eb-author">Autor</label>
              <input type="text" class="lib-search-input" id="lib-eb-author" value="${escapeHtml(book.author || '')}" placeholder="Opcional" />
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <div class="lib-field">
                <label class="lib-field-label" for="lib-eb-genre">Gênero</label>
                <input type="text" class="lib-search-input" id="lib-eb-genre" value="${escapeHtml(book.bookGenre || '')}" placeholder="Ex.: Teologia Sistemática" />
              </div>
              <div class="lib-field">
                <label class="lib-field-label" for="lib-eb-subject">Assunto</label>
                <input type="text" class="lib-search-input" id="lib-eb-subject" value="${escapeHtml(book.subject || '')}" placeholder="Ex.: Cristologia; Graça" />
              </div>
            </div>

            <div style="display:grid;grid-template-columns:1fr 110px;gap:8px;">
              <div class="lib-field">
                <label class="lib-field-label" for="lib-eb-pub">Editora</label>
                <input type="text" class="lib-search-input" id="lib-eb-pub" value="${escapeHtml(book.publisher || '')}" placeholder="Opcional" />
              </div>
              <div class="lib-field">
                <label class="lib-field-label" for="lib-eb-year">Ano</label>
                <input type="number" min="0" max="2100" class="lib-search-input" id="lib-eb-year" value="${Number(book.pubYear) > 0 ? Number(book.pubYear) : ''}" placeholder="Ex.: 2021" />
              </div>
            </div>

            <div class="lib-field">
              <label class="lib-field-label" for="lib-eb-cat">Pessoal (grupos/subgrupos com "/" — intocável pela IA)</label>
              <input
                type="text"
                class="lib-search-input"
                id="lib-eb-cat"
                list="lib-eb-cat-list"
                value="${escapeHtml(book.categoryPath || '')}"
                placeholder="Ex.: Secular/Ed. Vozes ou Lições/Adultos"
              />
              <datalist id="lib-eb-cat-list">
                ${allPersonal.map((g) => `<option value="${escapeHtml(g.path)}"></option>`).join('')}
              </datalist>
            </div>

            <div class="lib-toolbar-row">
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:13.5px;cursor:pointer;">
                <input type="checkbox" id="lib-eb-pin" ${book.isPinned ? 'checked' : ''} />
                <span>Fixar no topo (Pin)</span>
              </label>
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:13.5px;cursor:pointer;">
                <input type="checkbox" id="lib-eb-fav" ${book.isFavorite ? 'checked' : ''} />
                <span>Favorito ★</span>
              </label>
            </div>

            <div class="lib-fs-path">${escapeHtml(book.path || '')}</div>

            <div class="lib-toolbar-row" style="justify-content:space-between;border-top:1px solid var(--border);padding-top:10px;">
              <button type="button" class="lib-btn lib-btn--danger lib-btn--sm" id="lib-eb-remove">Remover do catálogo</button>
              <div style="display:inline-flex;gap:6px;">
                <button type="button" class="lib-btn" id="lib-eb-cancel">Cancelar</button>
                <button type="submit" class="lib-btn lib-btn--primary">Salvar</button>
              </div>
            </div>
          </form>
        </div>
      </div>
    `;

    dialogHostEl.querySelector('#lib-dlg-bg')?.addEventListener('click', (ev) => {
      if (ev.target.id === 'lib-dlg-bg') closeDialog();
    });
    dialogHostEl.querySelector('#lib-dlg-close')?.addEventListener('click', closeDialog);
    dialogHostEl.querySelector('#lib-eb-cancel')?.addEventListener('click', closeDialog);

    dialogHostEl.querySelector('#lib-edit-book-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const title = (dialogHostEl.querySelector('#lib-eb-title')?.value || '').trim();
      const author = (dialogHostEl.querySelector('#lib-eb-author')?.value || '').trim();
      const bookGenre = (dialogHostEl.querySelector('#lib-eb-genre')?.value || '').trim();
      const subject = (dialogHostEl.querySelector('#lib-eb-subject')?.value || '').trim();
      const publisher = (dialogHostEl.querySelector('#lib-eb-pub')?.value || '').trim();
      const pubYear = Number(dialogHostEl.querySelector('#lib-eb-year')?.value) || 0;
      const categoryPath = (dialogHostEl.querySelector('#lib-eb-cat')?.value || '').trim();
      const isFavorite = Boolean(dialogHostEl.querySelector('#lib-eb-fav')?.checked);
      const isPinned = Boolean(dialogHostEl.querySelector('#lib-eb-pin')?.checked);

      const finalTitle = title || book.title;
      const touchedMeta =
        finalTitle !== (book.title || '') ||
        author !== (book.author || '') ||
        bookGenre !== (book.bookGenre || '') ||
        subject !== (book.subject || '') ||
        publisher !== (book.publisher || '') ||
        pubYear !== (Number(book.pubYear) || 0) ||
        categoryPath !== (book.categoryPath || '');

      await updateLibraryBookMeta(book.id, {
        title: finalTitle,
        author,
        bookGenre,
        subject,
        publisher,
        pubYear,
        categoryPath,
        isFavorite,
        isPinned,
        ...(touchedMeta ? { metaSource: 'human', metaAiNote: '' } : {})
      });
      closeDialog();
      if (typeof onSavedCallback === 'function') {
        onSavedCallback({
          title: finalTitle,
          author,
          bookGenre,
          subject,
          publisher,
          pubYear,
          categoryPath,
          isFavorite,
          isPinned,
          ...(touchedMeta ? { metaSource: 'human', metaAiNote: '' } : {})
        });
      }
      onToast('Organização do livro atualizada.');
      if (!state.activeReaderBook) {
        await refreshAll({ keepScroll: true, forceSummary: true });
      }
    });

    dialogHostEl.querySelector('#lib-eb-remove')?.addEventListener('click', async () => {
      if (!window.confirm(`Remover "${book.title}" da Biblioteca? O arquivo original no aparelho NÃO será apagado.`)) {
        return;
      }
      await removeLibraryBook(book.id);
      closeDialog();
      if (state.activeReaderBook && state.activeReaderBook.id === book.id) {
        closeActiveReader();
      }
      onToast('Livro removido do catálogo (arquivo original preservado).');
      await refreshAll({ keepScroll: true, forceSummary: true });
    });
  }

  // ==========================================================================
  // EVENTOS PRINCIPAIS DA ESTANTE (INCLUINDO PIN E ESTRELA RÁPIDOS)
  // ==========================================================================

  navTriggerEl?.addEventListener('click', toggleNavDropdown);
  filterMenuBtn?.addEventListener('click', toggleFilterPopover);
  moreMenuBtn?.addEventListener('click', toggleMorePopover);

  searchToggleBtn?.addEventListener('click', () => {
    closeMenus();
    state.searchOpen = !state.searchOpen;
    searchBarEl?.classList.toggle('hidden', !state.searchOpen);
    syncTopChrome();
    if (state.searchOpen && searchInpEl) {
      searchInpEl.focus();
    } else if (!state.searchOpen && state.query) {
      state.query = '';
      if (searchInpEl) searchInpEl.value = '';
      persistState({ scrollTop: 0 });
      loadBooks({ append: false, resetScroll: true });
    }
  });

  overlay.querySelector('#lib-search-close')?.addEventListener('click', () => {
    state.searchOpen = false;
    searchBarEl?.classList.add('hidden');
    const hadQuery = Boolean(state.query.trim());
    state.query = '';
    if (searchInpEl) searchInpEl.value = '';
    persistState({ scrollTop: 0 });
    syncTopChrome();
    if (hadQuery) {
      loadBooks({ append: false, resetScroll: true });
    }
  });

  searchInpEl?.addEventListener('input', () => {
    state.query = searchInpEl.value || '';
    persistState({ scrollTop: 0 });
    if (searchDebounce) window.clearTimeout(searchDebounce);
    searchDebounce = window.setTimeout(() => {
      loadBooks({ append: false, resetScroll: true });
    }, 180);
  });

  fabResumeEl?.addEventListener('click', () => {
    const lastBook = state.summary && state.summary.lastBook;
    if (lastBook) openBookInReader(lastBook);
  });

  shelfScrollEl?.addEventListener('click', async (ev) => {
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
        onToast(nextPin ? 'Fixado no topo da estante.' : 'Desafixado do topo.');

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
        onToast((err && err.message) || 'Erro ao fixar livro.');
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
        onToast(nextFav ? 'Adicionado aos favoritos ★' : 'Removido dos favoritos.');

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
        onToast((err && err.message) || 'Erro ao atualizar favorito.');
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
      if (b) openEditBookDialog(b);
      return;
    }

    const loadMoreBtn = ev.target.closest('#lib-btn-load-more');
    if (loadMoreBtn) {
      loadBooks({ append: true, resetScroll: false });
      return;
    }

    const openBtn = ev.target.closest('[data-open-book-idx]');
    if (openBtn) {
      const idx = Number(openBtn.getAttribute('data-open-book-idx'));
      const b = state.books[idx];
      if (b) openBookInReader(b);
    }
  });

  await refreshAll({ keepScroll: false, forceSummary: true });
}

// FIM library-modal.js

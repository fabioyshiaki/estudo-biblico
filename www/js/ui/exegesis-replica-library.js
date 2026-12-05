/**
 * Réplica Isolada e Editável da Biblioteca (PDF & EPUB) dentro da Mesa Exegética (v3.1).
 * - Exibe as capas reais dos livros (`getBookCoverDataUrl` + IntersectionObserver) e
 *   mantém a organização original da Biblioteca (menu em 2 colunas com Pessoal/subgrupos,
 *   Por título, Por autor, Gênero, Assunto, Editora, Por ano, Pasta, Avaliações e Favoritos,
 *   além de Estante 2 colunas / Grade de capas / Lista e filtro de formato/ordenação).
 * - Oculta todas as opções de organização interna (Organizador IA, Backup, Pastas/Adicionar,
 *   Editar livro, Criar/Gerenciar grupos e mutações de Pin/Estrela), que permanecem apenas
 *   na Biblioteca padrão.
 * - NUNCA altera filtros, posição de leitura ou metadados na Biblioteca padrão nem nos originais.
 * - Suporta as 4 camadas simultâneas de marcação (HTML/EPUB e PDF), notas multi-âncora e
 *   edição isolada do texto na réplica.
 */

import {
  getLibrarySummary,
  getLibraryFacets,
  queryLibraryBooks,
  buildGroupTree,
  splitGroupBreadcrumbs,
  getBookCoverDataUrl,
  openPdfBook,
  renderPdfBookPage,
  closePdfBook,
  openEpubBook,
  loadEpubChapter
} from '../formats/library-service.js';
import {
  fetchPdfPageLayoutCached,
  renderPdfTextLayer,
  syncPdfTextLayerMetrics
} from './library-reader-pdf-layer.js';
import {
  buildExegesisTargetKey,
  getMarksForTarget,
  getNotesForContext,
  getReplicaTextEdit
} from '../formats/exegesis-annotations-store.js';
import {
  applyExegesisMarksToElement,
  renderPdfExegesisMarks
} from './exegesis-markup-engine.js';
import { openExegesisNoteEditor } from './exegesis-notes-panel.js';
import { openExegesisReplicaTextEditor } from './exegesis-replica-filter.js';
import { renderUiIcon } from './ui-icons.js';

const SHELF_PAGE_SIZE = 40;

const ICON_FILTER_SVG =
  '<svg class="ui-ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
  'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<polygon points="3 5 21 5 14 13 14 19 10 21 10 13 3 5"></polygon></svg>';

const ICON_TAG_SVG =
  '<svg class="ui-ic" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
  'stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path>' +
  '<line x1="7" y1="7" x2="7.01" y2="7"></line></svg>';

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
  return clean.replace(/^\/storage\/[^/]+\//i, '').replace(/^\/sdcard\//i, '') || clean;
}

function formatTitleFilterLabel(rawVal) {
  const tf = String(rawVal || '').trim();
  if (!tf) return '';
  if (tf.startsWith('INITIAL:')) {
    const code = tf.slice('INITIAL:'.length).trim();
    return code === '#' ? 'Título: 0–9' : `Título: ${code}`;
  }
  return `Título: ${tf}`;
}

function htmlToPlainEditable(rawHtml) {
  if (!rawHtml) return '';
  const tpl = document.createElement('template');
  tpl.innerHTML = String(rawHtml);
  tpl.content.querySelectorAll('script, style').forEach((el) => el.remove());
  return String(tpl.content.textContent || '')
    .replace(/\s+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatCustomTextHtml(customText) {
  return escapeHtml(customText).replace(/\n/g, '<br>');
}

function getFileName(path) {
  const clean = String(path || '').trim();
  const parts = clean.split(/[\\/]/);
  return parts[parts.length - 1] || clean;
}

export function mountExegesisLibraryReplica({
  containerEl,
  state,
  onStateChange = () => {},
  onNotesUpdated = () => {},
  onToast = () => {}
} = {}) {
  if (!containerEl) return { refresh() {}, openBookAt() {}, destroy() {} };

  let destroyed = false;
  let seq = 0;

  // Estado local isolado da estante na Exegese
  const shelf = {
    tab: 'all',
    categoryPath: String(state.libraryPersonal || ''),
    titleFilter: '',
    author: '',
    bookGenre: '',
    subject: '',
    publisher: '',
    year: 0,
    folderPath: '',
    rating: 0,
    format: String(state.libraryFormat || 'all'),
    sortBy: 'shelf',
    viewMode: 'shelf', // 'shelf' | 'grid' | 'list'
    query: String(state.libraryQuery || ''),
    searchOpen: Boolean(state.libraryQuery),
    activeMenu: '', // '' | 'nav' | 'filter'
    navSection: 'personal',
    navRightFilter: '',
    expandedGroups: new Set(),
    summary: null,
    facetItems: [],
    facetLoading: false,
    facetSeq: 0,
    books: [],
    total: 0,
    loading: false
  };

  let searchTimer = null;
  let navTitleTimer = null;
  let coverObserver = null;
  let menuHostEl = null;

  // Estado local isolado do leitor na Exegese
  let activeBook = state.libraryBook && state.libraryBook.path ? { ...state.libraryBook } : null;
  let pdfPageCount = 0;
  let pdfZoom = 1.0;
  let pdfOpenedPath = '';
  let pdfShowEditedText = false;
  let lastPdfPlainText = '';
  let epubMeta = null;
  let epubChapterHtml = '';
  let linkedNotes = [];

  function disconnectCoverObserver() {
    if (coverObserver) {
      try { coverObserver.disconnect(); } catch (err) { /* noop */ }
      coverObserver = null;
    }
  }

  function closeMenus() {
    if (navTitleTimer) {
      window.clearTimeout(navTitleTimer);
      navTitleTimer = null;
    }
    shelf.activeMenu = '';
    if (menuHostEl) menuHostEl.innerHTML = '';
    containerEl.querySelector('#exg-lib-nav-trigger')?.classList.remove('is-open');
    containerEl.querySelector('#exg-lib-flt-btn')?.classList.remove('is-active');
  }

  function clearPrimaryScope() {
    shelf.tab = 'all';
    shelf.categoryPath = '';
    shelf.titleFilter = '';
    shelf.author = '';
    shelf.bookGenre = '';
    shelf.subject = '';
    shelf.publisher = '';
    shelf.year = 0;
    shelf.folderPath = '';
    shelf.rating = 0;
  }

  function getTriggerLabel() {
    if (shelf.categoryPath) return shelf.categoryPath;
    if (shelf.titleFilter) return formatTitleFilterLabel(shelf.titleFilter);
    if (shelf.bookGenre) return `Gênero: ${shelf.bookGenre}`;
    if (shelf.subject) return `Assunto: ${shelf.subject}`;
    if (shelf.publisher) return `Editora: ${shelf.publisher}`;
    if (shelf.author) return shelf.author;
    if (shelf.year > 0) return `Ano: ${shelf.year}`;
    if (shelf.folderPath) return shortFolderLabel(shelf.folderPath);
    if (shelf.rating > 0) return `${shelf.rating}★`;
    if (shelf.tab === 'favorites') return 'Favoritos ★';
    if (shelf.tab === 'reading') return 'Lendo agora';
    if (shelf.tab === 'pinned') return 'Fixados';
    if (shelf.tab === 'uncategorized') return 'Sem Pessoal';
    return 'Todos os livros';
  }

  function saveReplicaBookState() {
    state.libraryQuery = shelf.query;
    state.libraryFormat = shelf.format;
    state.libraryPersonal = shelf.categoryPath;
    state.libraryBook = activeBook
      ? {
          id: Number(activeBook.id) || 0,
          path: String(activeBook.path || ''),
          title: String(activeBook.title || activeBook.fileName || ''),
          fileName: String(activeBook.fileName || getFileName(activeBook.path)),
          format: String(activeBook.format || '').toLowerCase(),
          author: String(activeBook.author || ''),
          categoryPath: String(activeBook.categoryPath || ''),
          currentPage: Math.max(1, Number(activeBook.currentPage) || 1),
          currentChapter: Math.max(0, Number(activeBook.currentChapter) || 0)
        }
      : null;
    onStateChange({ libraryBook: state.libraryBook });
  }

  async function releasePdfHandle() {
    if (!pdfOpenedPath) return;
    pdfOpenedPath = '';
    await closePdfBook().catch(() => {});
  }

  // ==========================================================================
  // 1. MENU EM 2 COLUNAS + FILTROS/VISUALIZAÇÃO (SOMENTE LEITURA/NAVEGAÇÃO)
  // ==========================================================================

  function getMenuAnchorTop() {
    const bar = containerEl.querySelector('#exg-lib-topbar');
    const rect = bar ? bar.getBoundingClientRect() : null;
    return Math.max(58, Math.round(rect ? rect.bottom + 4 : 150));
  }

  async function loadFacetsForSection(sectionId, { query = '', onlyList = false } = {}) {
    const fSeq = ++shelf.facetSeq;
    shelf.facetLoading = true;
    if (onlyList) updateNavRightListOnly();
    else renderNavDropdown();

    try {
      const items = await getLibraryFacets(sectionId, { query });
      if (destroyed || shelf.activeMenu !== 'nav' || shelf.navSection !== sectionId || fSeq !== shelf.facetSeq) return;
      shelf.facetItems = items;
    } catch (err) {
      if (destroyed || fSeq !== shelf.facetSeq) return;
      shelf.facetItems = [];
    } finally {
      if (!destroyed && shelf.activeMenu === 'nav' && shelf.navSection === sectionId && fSeq === shelf.facetSeq) {
        shelf.facetLoading = false;
        if (onlyList) updateNavRightListOnly();
        else renderNavDropdown();
      }
    }
  }

  function buildPersonalTreeRowsHtml(personalList, filterNorm) {
    if (!personalList.length) {
      return '<div style="padding:14px;font-size:13px;color:var(--text-muted);">Nenhuma classificação Pessoal cadastrada.</div>';
    }
    if (filterNorm) {
      const filtered = personalList.filter((g) => normalizeText(g.path).includes(filterNorm));
      if (!filtered.length) {
        return '<div style="padding:14px;font-size:13px;color:var(--text-muted);">Nenhum grupo Pessoal encontrado.</div>';
      }
      return filtered.map((g) => `
        <div class="lib-dd-right-row${shelf.categoryPath === g.path ? ' is-active' : ''}">
          <button type="button" class="lib-dd-right-btn" data-exg-dd-group="${escapeHtml(g.path)}">
            <span class="lib-dd-right-label">${escapeHtml(g.path)}</span>
            <span class="lib-dd-right-count">${g.totalCount}</span>
          </button>
        </div>
      `).join('');
    }

    const { roots } = buildGroupTree(personalList);
    const parts = [];

    const renderNode = (node, depth) => {
      const hasKids = Array.isArray(node.children) && node.children.length > 0;
      const expanded = hasKids && shelf.expandedGroups.has(node.path);
      const isAct = shelf.categoryPath === node.path;
      const padLeft = 12 + (depth * 16);

      parts.push(`
        <div class="lib-dd-right-row${depth > 0 ? ' lib-dd-right-row--child' : ''}${isAct ? ' is-active' : ''}">
          <button
            type="button"
            class="lib-dd-right-btn"
            style="padding-left:${padLeft}px;"
            ${hasKids ? `data-exg-dd-expand="${escapeHtml(node.path)}"` : `data-exg-dd-group="${escapeHtml(node.path)}"`}
          >
            <span class="lib-dd-label-wrap">
              <span class="lib-dd-caret${hasKids ? '' : ' lib-dd-caret--leaf'}">${hasKids ? (expanded ? '&#9662;' : '&#9656;') : '&bull;'}</span>
              <span class="lib-dd-right-label">${escapeHtml(node.name)}</span>
            </span>
            <span class="lib-dd-right-count">${node.totalCount}</span>
          </button>
        </div>
      `);

      if (hasKids && expanded) {
        parts.push(`
          <div class="lib-dd-right-row lib-dd-right-row--viewall${isAct ? ' is-active' : ''}">
            <button type="button" class="lib-dd-right-btn lib-dd-right-btn--viewall" style="padding-left:${padLeft + 18}px;" data-exg-dd-group="${escapeHtml(node.path)}">
              <span class="lib-dd-right-label">Ver todos em ${escapeHtml(node.name)}</span>
              <span class="lib-dd-right-count">${node.totalCount}</span>
            </button>
          </div>
        `);
        for (const child of node.children) renderNode(child, depth + 1);
      }
    };

    for (const r of roots) renderNode(r, 0);
    return parts.join('');
  }

  function buildNavRightRowsHtml() {
    const s = shelf.summary || { groups: [] };
    const filterNorm = normalizeText(shelf.navRightFilter);
    if (shelf.navSection === 'personal') {
      return buildPersonalTreeRowsHtml(Array.isArray(s.groups) ? s.groups : [], filterNorm);
    }
    if (shelf.facetLoading) {
      return '<div style="padding:14px;font-size:13px;color:var(--text-muted);">Carregando lista...</div>';
    }
    const filtered = (shelf.navSection === 'titles' || !filterNorm)
      ? shelf.facetItems
      : shelf.facetItems.filter((it) => normalizeText(it.label).includes(filterNorm));
    if (!filtered.length) {
      return '<div style="padding:14px;font-size:13px;color:var(--text-muted);">Nenhum item nesta categoria.</div>';
    }
    return filtered.slice(0, 350).map((it) => {
      const isAct =
        (shelf.navSection === 'titles' && shelf.titleFilter === it.value) ||
        (shelf.navSection === 'authors' && shelf.author === it.value) ||
        (shelf.navSection === 'genres' && shelf.bookGenre === it.value) ||
        (shelf.navSection === 'subjects' && shelf.subject === it.value) ||
        (shelf.navSection === 'publishers' && shelf.publisher === it.value) ||
        (shelf.navSection === 'years' && String(shelf.year) === String(it.value)) ||
        (shelf.navSection === 'folders' && shelf.folderPath === it.value) ||
        (shelf.navSection === 'ratings' && String(shelf.rating) === String(it.value));
      return `
        <div class="lib-dd-right-row${isAct ? ' is-active' : ''}">
          <button type="button" class="lib-dd-right-btn" data-exg-dd-facet="${escapeHtml(it.value)}">
            <span class="lib-dd-right-label">${escapeHtml(it.label)}</span>
            <span class="lib-dd-right-count">${it.count}</span>
          </button>
        </div>
      `;
    }).join('');
  }

  function updateNavRightListOnly() {
    const listEl = menuHostEl ? menuHostEl.querySelector('#exg-lib-dd-right-list') : null;
    if (listEl) listEl.innerHTML = buildNavRightRowsHtml();
  }

  function renderNavDropdown() {
    if (!menuHostEl) return;
    const topPx = getMenuAnchorTop();
    const s = shelf.summary || { totalBooks: 0, favCount: 0 };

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

    menuHostEl.innerHTML = `
      <div class="lib-menu-backdrop" id="exg-lib-menu-bg" style="z-index:1535;"></div>
      <div class="lib-dropdown-panel" style="top:${topPx}px;left:8px;z-index:1540;">
        <div class="lib-dd-left">
          ${leftSections.map((sec) => {
            const isAct = sec.id === 'all'
              ? (!shelf.categoryPath && !shelf.titleFilter && !shelf.author && !shelf.bookGenre && !shelf.subject && !shelf.publisher && !shelf.year && !shelf.folderPath && !shelf.rating && shelf.tab === 'all')
              : (sec.id === 'favorites' ? shelf.tab === 'favorites' : shelf.navSection === sec.id);
            return `
              <button type="button" class="lib-dd-left-item${isAct ? ' is-active' : ''}" data-exg-dd-sec="${sec.id}">
                <span>${sec.label}</span>
                ${sec.hasArrow
                  ? '<span style="font-size:11px;opacity:0.75;">&#9656;</span>'
                  : `<span class="lib-dd-left-badge">${sec.badge}</span>`}
              </button>
            `;
          }).join('')}
        </div>
        <div class="lib-dd-right">
          <div class="lib-dd-right-head">
            <input type="search" class="lib-dd-right-search" id="exg-lib-dd-search" value="${escapeHtml(shelf.navRightFilter)}" placeholder="Filtrar lista..." autocomplete="off" />
          </div>
          <div class="lib-dd-right-list" id="exg-lib-dd-right-list">${buildNavRightRowsHtml()}</div>
        </div>
      </div>
    `;

    menuHostEl.querySelector('#exg-lib-menu-bg')?.addEventListener('click', closeMenus);

    menuHostEl.querySelectorAll('[data-exg-dd-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const secId = btn.getAttribute('data-exg-dd-sec');
        if (secId === 'all') {
          clearPrimaryScope();
          saveReplicaBookState();
          closeMenus();
          loadShelf({ append: false });
          return;
        }
        if (secId === 'favorites') {
          clearPrimaryScope();
          shelf.tab = 'favorites';
          saveReplicaBookState();
          closeMenus();
          loadShelf({ append: false });
          return;
        }
        shelf.navSection = secId;
        shelf.navRightFilter = '';
        if (secId === 'personal') {
          shelf.facetLoading = false;
          renderNavDropdown();
        } else {
          loadFacetsForSection(secId, { query: '', onlyList: false });
        }
      });
    });

    const srch = menuHostEl.querySelector('#exg-lib-dd-search');
    srch?.addEventListener('input', () => {
      shelf.navRightFilter = srch.value || '';
      if (shelf.navSection === 'titles') {
        if (navTitleTimer) window.clearTimeout(navTitleTimer);
        navTitleTimer = window.setTimeout(() => {
          loadFacetsForSection('titles', { query: shelf.navRightFilter, onlyList: true });
        }, 200);
      } else {
        updateNavRightListOnly();
      }
    });

    menuHostEl.querySelector('#exg-lib-dd-right-list')?.addEventListener('click', (ev) => {
      const expBtn = ev.target.closest('[data-exg-dd-expand]');
      if (expBtn) {
        const gp = expBtn.getAttribute('data-exg-dd-expand') || '';
        if (shelf.expandedGroups.has(gp)) shelf.expandedGroups.delete(gp);
        else shelf.expandedGroups.add(gp);
        updateNavRightListOnly();
        return;
      }
      const grpBtn = ev.target.closest('[data-exg-dd-group]');
      if (grpBtn) {
        const gp = grpBtn.getAttribute('data-exg-dd-group') || '';
        clearPrimaryScope();
        shelf.categoryPath = gp;
        const crumbs = splitGroupBreadcrumbs(gp);
        for (let i = 0; i < crumbs.length - 1; i++) shelf.expandedGroups.add(crumbs[i].path);
        saveReplicaBookState();
        closeMenus();
        loadShelf({ append: false });
        return;
      }
      const facBtn = ev.target.closest('[data-exg-dd-facet]');
      if (facBtn) {
        const val = facBtn.getAttribute('data-exg-dd-facet') || '';
        clearPrimaryScope();
        if (shelf.navSection === 'titles') shelf.titleFilter = val;
        else if (shelf.navSection === 'authors') shelf.author = val;
        else if (shelf.navSection === 'genres') shelf.bookGenre = val;
        else if (shelf.navSection === 'subjects') shelf.subject = val;
        else if (shelf.navSection === 'publishers') shelf.publisher = val;
        else if (shelf.navSection === 'years') shelf.year = Number(val) || 0;
        else if (shelf.navSection === 'folders') shelf.folderPath = val;
        else if (shelf.navSection === 'ratings') shelf.rating = Number(val) || 0;
        saveReplicaBookState();
        closeMenus();
        loadShelf({ append: false });
      }
    });
  }

  function renderFilterPopover() {
    if (!menuHostEl) return;
    const topPx = getMenuAnchorTop();
    const views = [
      { id: 'shelf', label: 'Estante (2 colunas com capa)' },
      { id: 'grid', label: 'Grade de capas' },
      { id: 'list', label: 'Lista compacta com capa' }
    ];
    const formats = [
      { id: 'all', label: 'PDF + EPUB' },
      { id: 'pdf', label: 'PDF' },
      { id: 'epub', label: 'EPUB' }
    ];
    const sorts = [
      { id: 'shelf', label: 'Ordem da Estante' },
      { id: 'recent', label: 'Últimos Lidos' },
      { id: 'title', label: 'Título (A–Z)' },
      { id: 'author', label: 'Autor (A–Z)' },
      { id: 'year', label: 'Ano de publicação' }
    ];

    menuHostEl.innerHTML = `
      <div class="lib-menu-backdrop" id="exg-lib-menu-bg" style="z-index:1535;"></div>
      <div class="lib-popover-panel" style="top:${topPx}px;right:8px;z-index:1540;">
        <div class="lib-pop-section">Visualização</div>
        ${views.map((v) => `
          <button type="button" class="lib-pop-item${shelf.viewMode === v.id ? ' is-active' : ''}" data-exg-vmode="${v.id}">
            <span>${v.label}</span>
            <span>${shelf.viewMode === v.id ? '&#10003;' : ''}</span>
          </button>
        `).join('')}

        <div class="lib-pop-sep"></div>
        <div class="lib-pop-section">Formato</div>
        <div class="lib-pop-chips">
          ${formats.map((f) => `
            <button type="button" class="lib-chip${shelf.format === f.id ? ' is-active' : ''}" data-exg-fmt="${f.id}">${f.label}</button>
          `).join('')}
        </div>

        <div class="lib-pop-sep"></div>
        <div class="lib-pop-section">Ordenar por</div>
        ${sorts.map((so) => `
          <button type="button" class="lib-pop-item${shelf.sortBy === so.id ? ' is-active' : ''}" data-exg-sort="${so.id}">
            <span>${so.label}</span>
            <span>${shelf.sortBy === so.id ? '&#10003;' : ''}</span>
          </button>
        `).join('')}
      </div>
    `;

    menuHostEl.querySelector('#exg-lib-menu-bg')?.addEventListener('click', closeMenus);
    menuHostEl.querySelectorAll('[data-exg-vmode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        shelf.viewMode = btn.getAttribute('data-exg-vmode') || 'shelf';
        closeMenus();
        renderShelfListOnly();
      });
    });
    menuHostEl.querySelectorAll('[data-exg-fmt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        shelf.format = btn.getAttribute('data-exg-fmt') || 'all';
        saveReplicaBookState();
        closeMenus();
        loadShelf({ append: false });
      });
    });
    menuHostEl.querySelectorAll('[data-exg-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        shelf.sortBy = btn.getAttribute('data-exg-sort') || 'shelf';
        closeMenus();
        loadShelf({ append: false });
      });
    });
  }

  // ==========================================================================
  // 2. ESTANTE COM CAPAS REAIS (LAZY LOADING VIA getBookCoverDataUrl)
  // ==========================================================================

  function attachLazyCovers() {
    disconnectCoverObserver();
    const scrollEl = containerEl.querySelector('#exg-lib-list');
    if (!scrollEl) return;
    const targets = Array.from(scrollEl.querySelectorAll('[data-exg-cover-idx]'));
    if (!targets.length) return;

    const hydrate = (el) => {
      if (!el || el.dataset.coverReq === '1') return;
      el.dataset.coverReq = '1';
      const b = shelf.books[Number(el.getAttribute('data-exg-cover-idx'))];
      if (!b) return;
      const w = shelf.viewMode === 'list' ? 140 : 210;
      getBookCoverDataUrl(b, { maxWidth: w }).then((dataUrl) => {
        if (destroyed || !dataUrl || !el.isConnected) return;
        const img = document.createElement('img');
        img.className = 'lib-book-cover-img';
        img.src = dataUrl;
        img.alt = b.title || b.fileName || 'Capa';
        const ph = el.querySelector('.lib-book-cover-placeholder');
        if (ph) ph.replaceWith(img);
        else el.prepend(img);
      });
    };

    if (typeof IntersectionObserver !== 'undefined') {
      coverObserver = new IntersectionObserver((entries) => {
        for (const en of entries) {
          if (en.isIntersecting) {
            hydrate(en.target);
            coverObserver?.unobserve(en.target);
          }
        }
      }, { root: scrollEl, rootMargin: '180px 0px' });
      for (const el of targets) coverObserver.observe(el);
    } else {
      for (const el of targets.slice(0, 24)) hydrate(el);
    }
  }

  function buildShelfCardHtml(b, idx) {
    const pct = Math.max(0, Math.min(100, Math.round(Number(b.progressPct) || 0)));
    const subParts = [b.bookGenre, b.publisher, Number(b.pubYear) > 0 ? String(b.pubYear) : ''].filter(Boolean);
    return `
      <article class="lib-shelf-card">
        <button type="button" class="lib-shelf-cover-btn" data-exg-lib-open="${idx}" data-exg-cover-idx="${idx}" title="Abrir ${escapeHtml(b.title)} na Exegese">
          <div class="lib-book-cover-placeholder">
            <span class="lib-cover-ph-title">${escapeHtml(b.title)}</span>
            <span class="lib-cover-ph-fmt">${escapeHtml(b.format || '')}</span>
          </div>
        </button>
        <div class="lib-shelf-info" data-exg-lib-open="${idx}">
          <div class="lib-shelf-top">
            <div class="lib-shelf-title">${escapeHtml(b.title)}</div>
            ${b.author ? `<div class="lib-shelf-author">${escapeHtml(b.author)}</div>` : ''}
            ${subParts.length ? `<div class="lib-shelf-submeta">${escapeHtml(subParts.join(' • '))}</div>` : ''}
            ${b.categoryPath ? `
              <div class="lib-shelf-genre" title="Classificação Pessoal">
                <span class="lib-genre-ic">${ICON_TAG_SVG}</span>
                <span>${escapeHtml(b.categoryPath)}</span>
              </div>
            ` : ''}
          </div>
          <div class="lib-shelf-footer-row">
            <div class="lib-shelf-progress-bar">
              <div class="lib-shelf-progress-fill" style="width:${pct}%;"></div>
            </div>
            <span class="lib-shelf-progress-pct">${pct}%</span>
          </div>
        </div>
      </article>
    `;
  }

  function buildShelfBooksHtml() {
    if (shelf.loading && !shelf.books.length) {
      return '<div class="exg-empty-box">Carregando livros da Biblioteca...</div>';
    }
    if (!shelf.books.length) {
      return '<div class="exg-empty-box">Nenhum livro PDF ou EPUB encontrado com estes filtros.</div>';
    }

    let bodyHtml = '';
    if (shelf.viewMode === 'grid') {
      bodyHtml = `
        <div class="lib-grid">
          ${shelf.books.map((b, idx) => `
            <article class="lib-cover-tile">
              <button type="button" class="lib-cover-tile-btn" data-exg-lib-open="${idx}" data-exg-cover-idx="${idx}" title="Abrir ${escapeHtml(b.title)} na Exegese">
                <div class="lib-book-cover-placeholder">
                  <span class="lib-cover-ph-title">${escapeHtml(b.title)}</span>
                  <span class="lib-cover-ph-fmt">${escapeHtml(b.format || '')}</span>
                </div>
              </button>
              <span class="lib-cover-tile-title" data-exg-lib-open="${idx}">${escapeHtml(b.title)}</span>
            </article>
          `).join('')}
        </div>
      `;
    } else if (shelf.viewMode === 'list') {
      bodyHtml = `<div class="lib-list">${shelf.books.map((b, idx) => buildShelfCardHtml(b, idx)).join('')}</div>`;
    } else {
      bodyHtml = `<div class="lib-shelf-grid">${shelf.books.map((b, idx) => buildShelfCardHtml(b, idx)).join('')}</div>`;
    }

    const rem = Math.max(0, shelf.total - shelf.books.length);
    const moreBtn = rem > 0
      ? `<div class="lib-load-more-wrap">
           <button type="button" class="lib-btn lib-btn--soft" id="exg-lib-more" ${shelf.loading ? 'disabled' : ''}>
             ${shelf.loading ? 'Carregando...' : `Carregar mais (+${rem})`}
           </button>
         </div>`
      : '';

    return `${bodyHtml}${moreBtn}`;
  }

  function renderShelfListOnly() {
    const triggerLbl = containerEl.querySelector('#exg-lib-nav-lbl');
    if (triggerLbl) triggerLbl.textContent = getTriggerLabel();
    const listEl = containerEl.querySelector('#exg-lib-list');
    if (listEl) {
      listEl.innerHTML = buildShelfBooksHtml();
      attachLazyCovers();
    }
  }

  async function loadShelf({ append = false } = {}) {
    if (destroyed) return;
    const mySeq = ++seq;
    shelf.loading = true;
    if (!append) renderShelfListOnly();

    try {
      if (!shelf.summary) {
        shelf.summary = await getLibrarySummary({ force: false }).catch(() => null);
      }
      const res = await queryLibraryBooks({
        tab: shelf.tab,
        categoryPath: shelf.tab === 'uncategorized' ? '' : shelf.categoryPath,
        includeSubgroups: true,
        format: shelf.format,
        query: shelf.query,
        sortBy: shelf.sortBy,
        author: shelf.author,
        bookGenre: shelf.bookGenre,
        subject: shelf.subject,
        publisher: shelf.publisher,
        year: shelf.year,
        titleFilter: shelf.titleFilter,
        folderPath: shelf.folderPath,
        rating: shelf.rating,
        limit: SHELF_PAGE_SIZE,
        offset: append ? shelf.books.length : 0
      });

      if (destroyed || mySeq !== seq || activeBook) return;
      const items = Array.isArray(res && res.items) ? res.items : [];
      shelf.total = Number(res && res.total) || items.length;
      shelf.books = append ? [...shelf.books, ...items] : items;
    } catch (err) {
      if (!destroyed && mySeq === seq && !activeBook) {
        onToast((err && err.message) || 'Erro ao carregar livros da Biblioteca na Exegese.');
      }
    } finally {
      if (!destroyed && mySeq === seq && !activeBook) {
        shelf.loading = false;
        renderShelfListOnly();
      }
    }
  }

  async function renderShelfShell() {
    closeMenus();
    disconnectCoverObserver();
    await releasePdfHandle();
    if (destroyed) return;

    if (!shelf.summary) {
      shelf.summary = await getLibrarySummary({ force: false }).catch(() => null);
    }
    if (destroyed) return;

    containerEl.innerHTML = `
      <div class="lib-topbar" id="exg-lib-topbar">
        <button type="button" class="lib-nav-trigger" id="exg-lib-nav-trigger" title="Selecionar Pessoal, título, autor, gênero, assunto, editora, ano ou favoritos">
          <span class="lib-nav-trigger-label" id="exg-lib-nav-lbl">${escapeHtml(getTriggerLabel())}</span>
          <span class="lib-nav-trigger-caret">&#9662;</span>
        </button>

        <div class="lib-topbar-actions">
          <button type="button" class="lib-icon-btn${shelf.searchOpen ? ' is-active' : ''}" id="exg-lib-srch-btn" title="Buscar livros" aria-label="Buscar livros">
            ${renderUiIcon('search', { size: 17 })}
          </button>
          <button type="button" class="lib-icon-btn" id="exg-lib-flt-btn" title="Visualização, formato e ordenação" aria-label="Filtrar e ordenar">
            ${ICON_FILTER_SVG}
          </button>
        </div>
      </div>

      <div class="lib-search-bar${shelf.searchOpen ? '' : ' hidden'}" id="exg-lib-srch-bar">
        <input type="search" class="lib-search-input" id="exg-lib-srch-inp" value="${escapeHtml(shelf.query)}" placeholder="Buscar por título, autor, gênero, assunto, editora ou Pessoal..." autocomplete="off" />
        <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="exg-lib-srch-close" aria-label="Fechar busca">
          ${renderUiIcon('close', { size: 14 })}
        </button>
      </div>

      <div class="lib-shelf-scroll" id="exg-lib-list" style="padding-bottom:76px;">
        ${buildShelfBooksHtml()}
      </div>
      <div id="exg-lib-menu-host"></div>
    `;

    menuHostEl = containerEl.querySelector('#exg-lib-menu-host');

    containerEl.querySelector('#exg-lib-nav-trigger')?.addEventListener('click', () => {
      if (shelf.activeMenu === 'nav') {
        closeMenus();
        return;
      }
      closeMenus();
      shelf.activeMenu = 'nav';
      containerEl.querySelector('#exg-lib-nav-trigger')?.classList.add('is-open');
      if (shelf.navSection === 'personal') renderNavDropdown();
      else loadFacetsForSection(shelf.navSection, { query: '', onlyList: false });
    });

    containerEl.querySelector('#exg-lib-flt-btn')?.addEventListener('click', () => {
      if (shelf.activeMenu === 'filter') {
        closeMenus();
        return;
      }
      closeMenus();
      shelf.activeMenu = 'filter';
      containerEl.querySelector('#exg-lib-flt-btn')?.classList.add('is-active');
      renderFilterPopover();
    });

    const srchBar = containerEl.querySelector('#exg-lib-srch-bar');
    const srchInp = containerEl.querySelector('#exg-lib-srch-inp');

    containerEl.querySelector('#exg-lib-srch-btn')?.addEventListener('click', () => {
      closeMenus();
      shelf.searchOpen = !shelf.searchOpen;
      srchBar?.classList.toggle('hidden', !shelf.searchOpen);
      containerEl.querySelector('#exg-lib-srch-btn')?.classList.toggle('is-active', shelf.searchOpen);
      if (shelf.searchOpen) srchInp?.focus();
    });

    containerEl.querySelector('#exg-lib-srch-close')?.addEventListener('click', () => {
      shelf.searchOpen = false;
      srchBar?.classList.add('hidden');
      containerEl.querySelector('#exg-lib-srch-btn')?.classList.remove('is-active');
      if (shelf.query) {
        shelf.query = '';
        if (srchInp) srchInp.value = '';
        saveReplicaBookState();
        loadShelf({ append: false });
      }
    });

    srchInp?.addEventListener('input', () => {
      shelf.query = srchInp.value || '';
      saveReplicaBookState();
      if (searchTimer) window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => loadShelf({ append: false }), 200);
    });

    containerEl.querySelector('#exg-lib-list')?.addEventListener('click', (ev) => {
      if (ev.target.closest('#exg-lib-more')) {
        loadShelf({ append: true });
        return;
      }
      const openBtn = ev.target.closest('[data-exg-lib-open]');
      if (!openBtn) return;
      const b = shelf.books[Number(openBtn.getAttribute('data-exg-lib-open'))];
      if (!b) return;
      closeMenus();
      activeBook = {
        ...b,
        currentPage: Math.max(1, Number(b.currentPage) || 1),
        currentChapter: Math.max(0, Number(b.currentChapter) || 0)
      };
      pdfPageCount = 0;
      pdfShowEditedText = false;
      epubMeta = null;
      saveReplicaBookState();
      renderActiveBook();
    });

    await loadShelf({ append: false });
  }

  // ==========================================================================
  // 3. LEITOR ISOLADO DE EPUB E PDF NA EXEGESE (4 CAMADAS + EDIÇÃO ISOLADA)
  // ==========================================================================

  async function renderActiveBook({ preserveScroll = false } = {}) {
    closeMenus();
    disconnectCoverObserver();
    if (destroyed || !activeBook || !activeBook.path) {
      await renderShelfShell();
      return;
    }

    const fmt = String(activeBook.format || '').toLowerCase() ||
      (String(activeBook.path).toLowerCase().endsWith('.epub') ? 'epub' : 'pdf');
    activeBook.format = fmt;

    if (fmt === 'epub') {
      await renderEpubReplica({ preserveScroll });
    } else {
      await renderPdfReplica({ preserveScroll });
    }
  }

  async function renderEpubReplica({ preserveScroll = false } = {}) {
    const mySeq = ++seq;
    const prevScroll = preserveScroll
      ? (containerEl.querySelector('.exg-rep-scroll')?.scrollTop || 0)
      : 0;

    try {
      await releasePdfHandle();
      if (!epubMeta || epubMeta.path !== activeBook.path) {
        const meta = await openEpubBook(activeBook.path);
        if (destroyed || mySeq !== seq) return;
        epubMeta = { ...(meta || {}), path: activeBook.path };
      }

      const totalCh = Math.max(1, Number(epubMeta.chapterCount) || 1);
      const chIdx = Math.max(0, Math.min(totalCh - 1, Math.trunc(Number(activeBook.currentChapter) || 0)));
      activeBook.currentChapter = chIdx;
      saveReplicaBookState();

      const ch = await loadEpubChapter(activeBook.path, chIdx);
      if (destroyed || mySeq !== seq) return;
      epubChapterHtml = String((ch && ch.html) || '');

      const bookTitle = activeBook.title || activeBook.fileName || getFileName(activeBook.path);
      const tk = buildExegesisTargetKey({
        resourceKind: 'library_epub',
        modulePath: activeBook.path,
        chapterIndex: chIdx
      });

      const [marks, customEdit, ctxNotes] = await Promise.all([
        getMarksForTarget(tk),
        getReplicaTextEdit(tk),
        getNotesForContext({
          resourceKind: 'library_epub',
          bookPath: activeBook.path,
          chapterIndex: chIdx
        }).catch(() => [])
      ]);
      if (destroyed || mySeq !== seq) return;
      linkedNotes = Array.isArray(ctxNotes) ? ctxNotes : [];

      const tocItems = Array.isArray(epubMeta.toc) ? epubMeta.toc : [];
      const bodyHtml = customEdit ? formatCustomTextHtml(customEdit.customText) : epubChapterHtml;
      const notesChipsHtml = linkedNotes.length
        ? `<div class="exg-top-notes-bar">${linkedNotes.map((n) => `
            <button type="button" class="exg-note-pill" data-exg-lib-note="${escapeHtml(n.id)}">Nota: ${escapeHtml(n.title)}</button>
          `).join('')}</div>`
        : '';

      containerEl.innerHTML = `
        <div class="exg-rep-toolbar">
          <div class="exg-rep-nav-row">
            <button type="button" class="vs-chip-btn" id="exg-lib-back">&lsaquo; Estante</button>
            <button type="button" class="vs-chip-btn" id="exg-ep-prev" ${chIdx <= 0 ? 'disabled' : ''}>&lsaquo;</button>
            <select class="exg-rep-sel" id="exg-ep-ch-sel" aria-label="Capítulo do EPUB">
              ${Array.from({ length: totalCh }, (_, i) => {
                const tocMatch = tocItems.find((t) => Number(t.chapterIndex) === i);
                const lbl = tocMatch && tocMatch.label ? `${i + 1}. ${tocMatch.label}` : `Cap. ${i + 1} de ${totalCh}`;
                return `<option value="${i}"${i === chIdx ? ' selected' : ''}>${escapeHtml(lbl.slice(0, 48))}</option>`;
              }).join('')}
            </select>
            <button type="button" class="vs-chip-btn" id="exg-ep-next" ${chIdx >= totalCh - 1 ? 'disabled' : ''}>&rsaquo;</button>
          </div>
          <div class="exg-rep-nav-row">
            ${customEdit ? '<span class="exg-replica-edit-badge">Editado</span>' : ''}
            <button type="button" class="vs-chip-btn" id="exg-ep-edit">${customEdit ? 'Editar / Restaurar' : 'Editar texto'}</button>
            <button type="button" class="vs-chip-btn" id="exg-lib-add-note">+ Nota</button>
          </div>
        </div>

        <div class="exg-rep-scroll exg-reader-surface">
          <div class="exg-lib-book-head">
            <strong>${escapeHtml(bookTitle)}</strong>
            <span class="exg-mod-sub">EPUB • Cap. ${chIdx + 1}/${totalCh}${ch && ch.title ? ` — ${escapeHtml(ch.title)}` : ''} (réplica isolada)</span>
          </div>
          ${notesChipsHtml}
          <article class="exg-epub-body exg-markup-root"
            id="exg-ep-body"
            data-exg-target-key="${escapeHtml(tk)}"
            data-exg-kind="library_epub"
            data-exg-mod-path="${escapeHtml(activeBook.path)}"
            data-exg-mod-label="${escapeHtml(bookTitle)}"
            data-exg-ch-idx="${chIdx}">${bodyHtml}</article>
        </div>
      `;

      const bodyEl = containerEl.querySelector('#exg-ep-body');
      if (bodyEl && marks.length) applyExegesisMarksToElement(bodyEl, marks);

      const scrollEl = containerEl.querySelector('.exg-rep-scroll');
      if (preserveScroll && scrollEl) scrollEl.scrollTop = prevScroll;

      containerEl.querySelector('#exg-lib-back')?.addEventListener('click', () => {
        activeBook = null;
        epubMeta = null;
        saveReplicaBookState();
        renderShelfShell();
      });
      containerEl.querySelector('#exg-ep-prev')?.addEventListener('click', () => {
        if (chIdx > 0) { activeBook.currentChapter = chIdx - 1; renderEpubReplica(); }
      });
      containerEl.querySelector('#exg-ep-next')?.addEventListener('click', () => {
        if (chIdx < totalCh - 1) { activeBook.currentChapter = chIdx + 1; renderEpubReplica(); }
      });
      containerEl.querySelector('#exg-ep-ch-sel')?.addEventListener('change', (ev) => {
        activeBook.currentChapter = Math.max(0, Number(ev.target.value) || 0);
        renderEpubReplica();
      });
      containerEl.querySelector('#exg-ep-edit')?.addEventListener('click', () => {
        openExegesisReplicaTextEditor({
          targetKey: tk,
          resourceKind: 'library_epub',
          modulePath: activeBook.path,
          label: `${bookTitle} • Cap. ${chIdx + 1}`,
          originalPlainText: htmlToPlainEditable(epubChapterHtml),
          onSaved: () => renderEpubReplica({ preserveScroll: true }),
          onToast
        });
      });

      bindBookNoteButtons(bookTitle, 0, chIdx);
    } catch (err) {
      if (destroyed || mySeq !== seq) return;
      containerEl.innerHTML = `
        <div class="exg-rep-toolbar"><button type="button" class="vs-chip-btn" id="exg-lib-back">&lsaquo; Estante</button></div>
        <div class="exg-empty-box">Falha ao abrir EPUB na réplica: ${escapeHtml((err && err.message) || err)}</div>
      `;
      containerEl.querySelector('#exg-lib-back')?.addEventListener('click', () => {
        activeBook = null;
        saveReplicaBookState();
        renderShelfShell();
      });
    }
  }

  async function renderPdfReplica({ preserveScroll = false } = {}) {
    const mySeq = ++seq;
    const prevScroll = preserveScroll
      ? (containerEl.querySelector('.exg-rep-scroll')?.scrollTop || 0)
      : 0;

    try {
      if (pdfOpenedPath !== activeBook.path || pdfPageCount <= 0) {
        const info = await openPdfBook(activeBook.path);
        if (destroyed || mySeq !== seq) return;
        pdfOpenedPath = activeBook.path;
        pdfPageCount = Math.max(1, Number(info && info.pageCount) || 1);
      }

      const pageNum = Math.max(1, Math.min(pdfPageCount, Math.trunc(Number(activeBook.currentPage) || 1)));
      activeBook.currentPage = pageNum;
      saveReplicaBookState();

      const bookTitle = activeBook.title || activeBook.fileName || getFileName(activeBook.path);
      const tk = buildExegesisTargetKey({
        resourceKind: 'library_pdf',
        modulePath: activeBook.path,
        pageNumber: pageNum
      });
      const tkEditedText = `${tk}|edited`;

      const [rendered, layout, pdfMarks, editedMarks, customEdit, ctxNotes] = await Promise.all([
        renderPdfBookPage(activeBook.path, pageNum - 1, {
          maxWidth: Math.round(1120 * Math.max(0.8, Math.min(2.0, pdfZoom))),
          quality: 84
        }),
        fetchPdfPageLayoutCached(activeBook.path, pageNum, { useOcrFallback: true }).catch(() => null),
        getMarksForTarget(tk),
        getMarksForTarget(tkEditedText),
        getReplicaTextEdit(tk),
        getNotesForContext({
          resourceKind: 'library_pdf',
          bookPath: activeBook.path,
          pageNumber: pageNum
        }).catch(() => [])
      ]);
      if (destroyed || mySeq !== seq) return;

      lastPdfPlainText = String((layout && layout.text) || '');
      linkedNotes = Array.isArray(ctxNotes) ? ctxNotes : [];
      if (!customEdit) pdfShowEditedText = false;

      const dataUrl = rendered && rendered.dataUrl ? rendered.dataUrl : '';
      const boxes = (layout && Array.isArray(layout.boxes)) ? layout.boxes : [];
      const notesChipsHtml = linkedNotes.length
        ? `<div class="exg-top-notes-bar">${linkedNotes.map((n) => `
            <button type="button" class="exg-note-pill" data-exg-lib-note="${escapeHtml(n.id)}">Nota: ${escapeHtml(n.title)}</button>
          `).join('')}</div>`
        : '';

      const zoomPct = Math.round(pdfZoom * 100);

      containerEl.innerHTML = `
        <div class="exg-rep-toolbar">
          <div class="exg-rep-nav-row">
            <button type="button" class="vs-chip-btn" id="exg-lib-back">&lsaquo; Estante</button>
            <button type="button" class="vs-chip-btn" id="exg-pdf-prev" ${pageNum <= 1 ? 'disabled' : ''}>&lsaquo;</button>
            <input type="number" min="1" max="${pdfPageCount}" class="exg-inp" id="exg-pdf-page-inp" value="${pageNum}" style="width:68px;min-height:34px;height:34px;text-align:center;" aria-label="Página do PDF" />
            <span class="exg-mod-sub">/ ${pdfPageCount}</span>
            <button type="button" class="vs-chip-btn" id="exg-pdf-next" ${pageNum >= pdfPageCount ? 'disabled' : ''}>&rsaquo;</button>
          </div>

          <div class="exg-rep-nav-row">
            ${!pdfShowEditedText ? `
              <button type="button" class="vs-chip-btn" id="exg-pdf-zout" title="Diminuir zoom">-</button>
              <span class="exg-mod-sub">${zoomPct}%</span>
              <button type="button" class="vs-chip-btn" id="exg-pdf-zin" title="Aumentar zoom">+</button>
            ` : ''}
            ${customEdit ? `
              <button type="button" class="vs-chip-btn${pdfShowEditedText ? ' is-active' : ''}" id="exg-pdf-toggle-edit-view">
                ${pdfShowEditedText ? 'Ver imagem PDF' : 'Ver texto editado'}
              </button>
            ` : ''}
            <button type="button" class="vs-chip-btn" id="exg-pdf-edit">${customEdit ? 'Editar / Restaurar' : 'Editar texto'}</button>
            <button type="button" class="vs-chip-btn" id="exg-lib-add-note">+ Nota</button>
          </div>
        </div>

        <div class="exg-rep-scroll exg-reader-surface">
          <div class="exg-lib-book-head">
            <strong>${escapeHtml(bookTitle)}</strong>
            <span class="exg-mod-sub">PDF • Pág. ${pageNum}/${pdfPageCount} (réplica isolada — segure em uma palavra para marcar)</span>
          </div>
          ${notesChipsHtml}
          ${pdfShowEditedText && customEdit ? `
            <article class="exg-epub-body exg-markup-root"
              id="exg-pdf-edited-body"
              data-exg-target-key="${escapeHtml(tkEditedText)}"
              data-exg-kind="library_epub"
              data-exg-mod-path="${escapeHtml(activeBook.path)}"
              data-exg-mod-label="${escapeHtml(bookTitle)}"
              data-exg-page="${pageNum}">${formatCustomTextHtml(customEdit.customText)}</article>
          ` : `
            <div class="exg-pdf-stage">
              <div class="exg-pdf-page-box" style="width:${Math.round(100 * pdfZoom)}%;">
                ${dataUrl ? `<img class="exg-pdf-img" id="exg-pdf-img" src="${dataUrl}" alt="Página ${pageNum}" />` : '<div class="exg-empty-box">Não foi possível renderizar esta página.</div>'}
                <div class="exg-pdf-marks-layer" id="exg-pdf-marks-layer"></div>
                <div class="lib-pdf-text-layer exg-markup-root"
                  id="exg-pdf-text-layer"
                  data-exg-target-key="${escapeHtml(tk)}"
                  data-exg-kind="library_pdf"
                  data-exg-mod-path="${escapeHtml(activeBook.path)}"
                  data-exg-mod-label="${escapeHtml(bookTitle)}"
                  data-exg-page="${pageNum}"></div>
              </div>
            </div>
          `}
        </div>
      `;

      if (pdfShowEditedText && customEdit) {
        const edBody = containerEl.querySelector('#exg-pdf-edited-body');
        if (edBody && editedMarks.length) applyExegesisMarksToElement(edBody, editedMarks);
      } else {
        const marksLayer = containerEl.querySelector('#exg-pdf-marks-layer');
        const textLayer = containerEl.querySelector('#exg-pdf-text-layer');
        const imgEl = containerEl.querySelector('#exg-pdf-img');

        if (marksLayer && pdfMarks.length) renderPdfExegesisMarks(marksLayer, pdfMarks);
        if (textLayer && boxes.length) {
          renderPdfTextLayer(textLayer, boxes);
          if (imgEl) {
            imgEl.addEventListener('load', () => syncPdfTextLayerMetrics(textLayer), { once: true });
          }
        }
      }

      const scrollEl = containerEl.querySelector('.exg-rep-scroll');
      if (preserveScroll && scrollEl) scrollEl.scrollTop = prevScroll;

      containerEl.querySelector('#exg-lib-back')?.addEventListener('click', () => {
        activeBook = null;
        pdfPageCount = 0;
        pdfShowEditedText = false;
        saveReplicaBookState();
        renderShelfShell();
      });
      containerEl.querySelector('#exg-pdf-prev')?.addEventListener('click', () => {
        if (pageNum > 1) { activeBook.currentPage = pageNum - 1; renderPdfReplica(); }
      });
      containerEl.querySelector('#exg-pdf-next')?.addEventListener('click', () => {
        if (pageNum < pdfPageCount) { activeBook.currentPage = pageNum + 1; renderPdfReplica(); }
      });
      containerEl.querySelector('#exg-pdf-page-inp')?.addEventListener('change', (ev) => {
        activeBook.currentPage = Math.max(1, Math.min(pdfPageCount, Math.trunc(Number(ev.target.value) || pageNum)));
        renderPdfReplica();
      });
      containerEl.querySelector('#exg-pdf-zout')?.addEventListener('click', () => {
        pdfZoom = Math.max(0.7, Number((pdfZoom - 0.15).toFixed(2)));
        renderPdfReplica({ preserveScroll: true });
      });
      containerEl.querySelector('#exg-pdf-zin')?.addEventListener('click', () => {
        pdfZoom = Math.min(2.2, Number((pdfZoom + 0.15).toFixed(2)));
        renderPdfReplica({ preserveScroll: true });
      });
      containerEl.querySelector('#exg-pdf-toggle-edit-view')?.addEventListener('click', () => {
        pdfShowEditedText = !pdfShowEditedText;
        renderPdfReplica();
      });
      containerEl.querySelector('#exg-pdf-edit')?.addEventListener('click', () => {
        openExegesisReplicaTextEditor({
          targetKey: tk,
          resourceKind: 'library_pdf',
          modulePath: activeBook.path,
          label: `${bookTitle} • Pág. ${pageNum}`,
          originalPlainText: lastPdfPlainText,
          onSaved: (savedEdit) => {
            pdfShowEditedText = Boolean(savedEdit);
            renderPdfReplica({ preserveScroll: true });
          },
          onToast
        });
      });

      bindBookNoteButtons(bookTitle, pageNum, -1);
    } catch (err) {
      if (destroyed || mySeq !== seq) return;
      containerEl.innerHTML = `
        <div class="exg-rep-toolbar"><button type="button" class="vs-chip-btn" id="exg-lib-back">&lsaquo; Estante</button></div>
        <div class="exg-empty-box">Falha ao abrir PDF na réplica: ${escapeHtml((err && err.message) || err)}</div>
      `;
      containerEl.querySelector('#exg-lib-back')?.addEventListener('click', () => {
        activeBook = null;
        pdfPageCount = 0;
        saveReplicaBookState();
        renderShelfShell();
      });
    }
  }

  function bindBookNoteButtons(bookTitle, pageNumber, chapterIndex) {
    containerEl.querySelector('#exg-lib-add-note')?.addEventListener('click', () => {
      const locLbl = pageNumber > 0 ? ` • pág. ${pageNumber}` : (chapterIndex >= 0 ? ` • cap. ${chapterIndex + 1}` : '');
      openExegesisNoteEditor({
        initialAnchor: {
          type: 'library_book',
          resourceKind: pageNumber > 0 ? 'library_pdf' : 'library_epub',
          bookPath: activeBook.path,
          bookTitle,
          pageNumber,
          chapterIndex,
          label: `${bookTitle.slice(0, 28)}${locLbl}`
        },
        contextHints: { activeResource: 'library', libraryBook: activeBook },
        onSaved: () => { onNotesUpdated(); renderActiveBook({ preserveScroll: true }); },
        onDeleted: () => { onNotesUpdated(); renderActiveBook({ preserveScroll: true }); },
        onToast
      });
    });

    containerEl.querySelectorAll('[data-exg-lib-note]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const note = linkedNotes.find((n) => n.id === btn.getAttribute('data-exg-lib-note'));
        if (note) {
          openExegesisNoteEditor({
            note,
            contextHints: { activeResource: 'library', libraryBook: activeBook },
            onSaved: () => { onNotesUpdated(); renderActiveBook({ preserveScroll: true }); },
            onDeleted: () => { onNotesUpdated(); renderActiveBook({ preserveScroll: true }); },
            onToast
          });
        }
      });
    });
  }

  if (activeBook) renderActiveBook();
  else renderShelfShell();

  return {
    refresh: () => (activeBook ? renderActiveBook({ preserveScroll: true }) : renderShelfShell()),
    openBookAt({ bookPath = '', bookTitle = '', pageNumber = 1, chapterIndex = -1 } = {}) {
      if (!bookPath) {
        activeBook = null;
        saveReplicaBookState();
        renderShelfShell();
        return;
      }
      const isEpub = String(bookPath).toLowerCase().endsWith('.epub');
      activeBook = {
        id: 0,
        path: bookPath,
        title: bookTitle || getFileName(bookPath),
        fileName: getFileName(bookPath),
        format: isEpub ? 'epub' : 'pdf',
        currentPage: Math.max(1, Number(pageNumber) || 1),
        currentChapter: Math.max(0, Number(chapterIndex) || 0)
      };
      pdfPageCount = 0;
      pdfShowEditedText = false;
      epubMeta = null;
      saveReplicaBookState();
      renderActiveBook();
    },
    destroy() {
      destroyed = true;
      closeMenus();
      disconnectCoverObserver();
      if (searchTimer) window.clearTimeout(searchTimer);
      releasePdfHandle();
      containerEl.innerHTML = '';
    }
  };
}

// FIM exegesis-replica-library.js

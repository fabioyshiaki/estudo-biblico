/**
 * Réplica Isolada e Editável da Biblioteca (PDF & EPUB) dentro da Mesa Exegética (v4.0).
 * - Remove toda barra de filtros/navegação de dentro da página da estante.
 * - Unifica na 2ª caixa da barra superior da Exegese todas as funções da 1ª e 2ª caixa
 *   da Biblioteca principal (busca global, menu em 2 colunas de categorias/Pessoal/facetas,
 *   filtro rápido, formato, visualização, ordenação e inclusão de subgrupos).
 * - Mantém isolamento completo em relação à Biblioteca padrão (sem Organizador IA, Backup,
 *   Adicionar/Editar livros ou mutações nos metadados originais).
 * - Suporta as 4 camadas simultâneas de marcação (EPUB e PDF), notas multi-âncora e edição isolada.
 */

import {
  getLibrarySummary,
  getLibraryFacets,
  queryLibraryBooks,
  buildGroupTree,
  splitGroupBreadcrumbs,
  formatLibraryPubYear,
  getBookCoverDataUrl,
  openPdfBook,
  renderPdfBookPage,
  closePdfBook,
  openEpubBook,
  loadEpubChapter
} from '../formats/library-service.js';
import { getWorkspaceTopbarAnchorTop } from '../core/workspace-topbar-bridge.js';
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

const SHELF_PAGE_SIZE = 40;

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

function ensureExegesisLibUnifiedStyles() {
  if (typeof document === 'undefined') return;
  let st = document.getElementById('exg-lib-unified-menu-styles');
  if (!st) {
    st = document.createElement('style');
    st.id = 'exg-lib-unified-menu-styles';
    document.head.appendChild(st);
  }
  st.textContent = `
    .exg-lib-uni-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1535;
      background: rgba(12, 16, 22, 0.36);
    }
    .exg-lib-uni-panel {
      position: fixed;
      top: 58px;
      z-index: 1540;
      width: min(560px, calc(100vw - 16px));
      max-height: min(82dvh, 620px);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border-radius: var(--v3-radius-card, 12px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 18px 44px rgba(0, 0, 0, 0.36);
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .exg-lib-uni-head {
      padding: 10px 12px 8px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      display: flex;
      flex-direction: column;
      gap: 8px;
      flex-shrink: 0;
      background: var(--bg-surface, #fbf9f4);
    }
    .exg-lib-uni-search-row {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .exg-lib-uni-tabs {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px;
    }
    .exg-lib-uni-tab {
      min-height: 34px;
      padding: 4px 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.6px;
      font-weight: 700;
      cursor: pointer;
    }
    .exg-lib-uni-tab.is-active {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    .exg-lib-uni-meta-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 11.8px;
      color: var(--text-muted, #5a616a);
    }
    .exg-lib-uni-nav-body {
      flex: 1 1 auto;
      min-height: 240px;
      max-height: min(56dvh, 430px);
      display: grid;
      grid-template-columns: minmax(134px, 0.88fr) minmax(0, 1.42fr);
      overflow: hidden;
    }
    .exg-lib-uni-nav-body .lib-dd-left,
    .exg-lib-uni-nav-body .lib-dd-right {
      min-height: 0;
      height: 100%;
    }
    .exg-lib-uni-filters-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 4px 0 10px;
      -webkit-overflow-scrolling: touch;
    }
    @media (max-width: 440px) {
      .exg-lib-uni-nav-body {
        grid-template-columns: minmax(118px, 0.85fr) minmax(0, 1.35fr);
      }
    }
  `;
}

export function mountExegesisLibraryReplica({
  containerEl,
  state,
  onStateChange = () => {},
  onNotesUpdated = () => {},
  onToast = () => {}
} = {}) {
  if (!containerEl) {
    return {
      getTopbarInfo: () => ({ secondaryLabel: 'Todos os livros', menuOpen: false, hasActiveFilter: false }),
      toggleTopbarMenu() {},
      closeTopbarMenu() {},
      isMenuOpen: () => false,
      refresh() {},
      openBookAt() {},
      destroy() {}
    };
  }

  ensureExegesisLibUnifiedStyles();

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
    includeSubgroups: true,
    showAllSubgroups: false,
    format: String(state.libraryFormat || 'all'),
    sortBy: 'shelf',
    viewMode: 'shelf', // 'shelf' | 'grid' | 'list'
    query: String(state.libraryQuery || ''),
    menuOpen: false,
    menuTab: 'nav', // 'nav' (1ª caixa) | 'filters' (2ª caixa)
    navSection: 'personal',
    navRightFilter: '',
    expandedGroups: new Set(),
    collapsedGroups: new Set(),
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
  let menuPortalEl = null;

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

  function expandAncestors(catPath) {
    if (!catPath) return;
    const crumbs = splitGroupBreadcrumbs(catPath);
    for (let i = 0; i < crumbs.length - 1; i++) {
      shelf.expandedGroups.add(crumbs[i].path);
      shelf.collapsedGroups.delete(crumbs[i].path);
    }
  }
  expandAncestors(shelf.categoryPath);

  function disconnectCoverObserver() {
    if (coverObserver) {
      try { coverObserver.disconnect(); } catch (err) { /* noop */ }
      coverObserver = null;
    }
  }

  function ensureMenuPortal() {
    if (menuPortalEl && menuPortalEl.isConnected) return menuPortalEl;
    menuPortalEl = document.createElement('div');
    menuPortalEl.id = 'exg-lib-topbar-menu-host';
    menuPortalEl.setAttribute('data-bref-skip', '1');
    menuPortalEl.setAttribute('data-ai-no-translate', '1');
    document.body.appendChild(menuPortalEl);
    return menuPortalEl;
  }

  function removeMenuPortal() {
    if (menuPortalEl) {
      menuPortalEl.remove();
      menuPortalEl = null;
    }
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

  function clearAllFiltersAndSearch() {
    clearPrimaryScope();
    shelf.format = 'all';
    shelf.sortBy = 'shelf';
    shelf.query = '';
    shelf.includeSubgroups = true;
  }

  function hasAnyActiveFilter() {
    return Boolean(
      shelf.categoryPath ||
      shelf.titleFilter ||
      shelf.author ||
      shelf.bookGenre ||
      shelf.subject ||
      shelf.publisher ||
      shelf.year !== 0 ||
      shelf.folderPath ||
      shelf.rating > 0 ||
      shelf.tab !== 'all' ||
      shelf.format !== 'all' ||
      shelf.sortBy !== 'shelf' ||
      shelf.query.trim()
    );
  }

  function getTriggerLabel() {
    if (shelf.categoryPath) return shelf.categoryPath;
    if (shelf.titleFilter) return formatTitleFilterLabel(shelf.titleFilter);
    if (shelf.bookGenre) return `Gênero: ${shelf.bookGenre}`;
    if (shelf.subject) return `Assunto: ${shelf.subject}`;
    if (shelf.publisher) return `Editora: ${shelf.publisher}`;
    if (shelf.author) return shelf.author;
    if (shelf.year === -1) return 'Ano: Sem data';
    if (shelf.year > 0) return `Ano: ${shelf.year}`;
    if (shelf.folderPath) return shortFolderLabel(shelf.folderPath);
    if (shelf.rating > 0) return `${shelf.rating}★`;
    if (shelf.tab === 'favorites') return 'Favoritos ★';
    if (shelf.tab === 'reading') return 'Lendo agora';
    if (shelf.tab === 'pinned') return 'Fixados';
    if (shelf.tab === 'uncategorized') return 'Sem Pessoal';
    return 'Todos os livros';
  }

  function getSecondaryTopbarLabel() {
    if (activeBook && activeBook.path) {
      return activeBook.title || activeBook.fileName || getFileName(activeBook.path);
    }
    const viewMap = { shelf: 'Estante', grid: 'Grade', list: 'Lista' };
    const viewLbl = viewMap[shelf.viewMode] || 'Estante';
    if (shelf.query.trim()) {
      return `Busca: "${shelf.query.trim()}" • ${viewLbl}`;
    }
    const scopeLbl = getTriggerLabel();
    const fmtExtra = shelf.format !== 'all' ? ` (${shelf.format.toUpperCase()})` : '';
    return `${scopeLbl}${fmtExtra} • ${viewLbl}`;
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

  function returnToShelfIfReading() {
    if (!activeBook) return false;
    activeBook = null;
    epubMeta = null;
    pdfPageCount = 0;
    pdfShowEditedText = false;
    return true;
  }

  function closeTopbarMenu() {
    if (navTitleTimer) {
      window.clearTimeout(navTitleTimer);
      navTitleTimer = null;
    }
    const wasOpen = shelf.menuOpen;
    shelf.menuOpen = false;
    removeMenuPortal();
    if (wasOpen && !destroyed) {
      onStateChange({});
    }
  }

  // ==========================================================================
  // 1. PAINEL UNIFICADO DA 2ª CAIXA (FUNÇÕES DA 1ª E 2ª CAIXA DA BIBLIOTECA)
  // ==========================================================================

  function isGroupExpanded(groupPath) {
    if (shelf.showAllSubgroups) {
      return !shelf.collapsedGroups.has(groupPath);
    }
    return shelf.expandedGroups.has(groupPath);
  }

  function toggleGroupExpansion(groupPath) {
    if (!groupPath) return;
    if (shelf.showAllSubgroups) {
      if (shelf.collapsedGroups.has(groupPath)) shelf.collapsedGroups.delete(groupPath);
      else shelf.collapsedGroups.add(groupPath);
    } else {
      if (shelf.expandedGroups.has(groupPath)) shelf.expandedGroups.delete(groupPath);
      else shelf.expandedGroups.add(groupPath);
    }
  }

  async function loadFacetsForSection(sectionId, { query = '', onlyList = false } = {}) {
    const fSeq = ++shelf.facetSeq;
    shelf.facetLoading = true;
    if (onlyList) updateNavRightListOnly();
    else renderUnifiedMenu();

    try {
      const items = await getLibraryFacets(sectionId, { query });
      if (destroyed || !shelf.menuOpen || shelf.menuTab !== 'nav' || shelf.navSection !== sectionId || fSeq !== shelf.facetSeq) return;
      shelf.facetItems = items;
    } catch (err) {
      if (destroyed || fSeq !== shelf.facetSeq) return;
      shelf.facetItems = [];
    } finally {
      if (!destroyed && shelf.menuOpen && shelf.menuTab === 'nav' && shelf.navSection === sectionId && fSeq === shelf.facetSeq) {
        shelf.facetLoading = false;
        if (onlyList) updateNavRightListOnly();
        else renderUnifiedMenu();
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
      const expanded = hasKids && isGroupExpanded(node.path);
      const isAct = shelf.categoryPath === node.path;
      const padLeft = 12 + (depth * 16);
      const rowCls = `lib-dd-right-row${depth > 0 ? ' lib-dd-right-row--child' : ''}${isAct ? ' is-active' : ''}`;

      if (hasKids && shelf.showAllSubgroups) {
        const caretMargin = Math.max(4, padLeft - 6);
        parts.push(`
          <div class="${rowCls}">
            <button
              type="button"
              class="lib-dd-caret"
              data-exg-dd-expand="${escapeHtml(node.path)}"
              style="border:0;background:transparent;cursor:pointer;width:24px;height:36px;margin-left:${caretMargin}px;padding:0;flex-shrink:0;"
            >${expanded ? '&#9662;' : '&#9656;'}</button>
            <button type="button" class="lib-dd-right-btn" style="padding-left:2px;" data-exg-dd-group="${escapeHtml(node.path)}">
              <span class="lib-dd-right-label">${escapeHtml(node.name)}</span>
              <span class="lib-dd-right-count">${node.totalCount}</span>
            </button>
          </div>
        `);
      } else {
        parts.push(`
          <div class="${rowCls}">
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
      }

      if (hasKids && expanded) {
        if (!shelf.showAllSubgroups) {
          parts.push(`
            <div class="lib-dd-right-row lib-dd-right-row--viewall${isAct ? ' is-active' : ''}">
              <button type="button" class="lib-dd-right-btn lib-dd-right-btn--viewall" style="padding-left:${padLeft + 18}px;" data-exg-dd-group="${escapeHtml(node.path)}">
                <span class="lib-dd-right-label">Ver todos em ${escapeHtml(node.name)}</span>
                <span class="lib-dd-right-count">${node.totalCount}</span>
              </button>
            </div>
          `);
        }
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
    return filtered.slice(0, 380).map((it) => {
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
    const listEl = menuPortalEl ? menuPortalEl.querySelector('#exg-lib-dd-right-list') : null;
    if (listEl) listEl.innerHTML = buildNavRightRowsHtml();
  }

  function applyShelfChangeFromMenu({ closeAfter = false, onlyRerenderView = false } = {}) {
    const wasReading = returnToShelfIfReading();
    saveReplicaBookState();
    if (closeAfter) {
      closeTopbarMenu();
    }
    if (wasReading) {
      renderShelfShell();
      return;
    }
    if (onlyRerenderView) {
      renderShelfListOnly();
    } else {
      loadShelf({ append: false });
    }
  }

  function buildNavTabHtml() {
    const s = shelf.summary || { totalBooks: 0, favCount: 0, groups: [] };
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

    const searchPlaceholder = shelf.navSection === 'personal'
      ? 'Filtrar Pessoal e subgrupos...'
      : (shelf.navSection === 'titles' ? 'Buscar títulos ou A–Z...' : 'Filtrar lista...');

    const personalSubbarHtml = (shelf.navSection === 'personal' && hasAnySubgroup)
      ? `
        <div class="lib-dd-subbar">
          <span class="lib-dd-subbar-hint">
            ${shelf.showAllSubgroups ? 'Subgrupos visíveis' : 'Toque no grupo p/ subgrupos'}
          </span>
          <button
            type="button"
            class="lib-dd-toggle-all${shelf.showAllSubgroups ? ' is-active' : ''}"
            id="exg-lib-toggle-all-sub"
          >
            ${shelf.showAllSubgroups ? '&#9662; Subgrupos: Visíveis' : '&#9656; Subgrupos: Ocultos'}
          </button>
        </div>
      `
      : '';

    return `
      <div class="exg-lib-uni-nav-body">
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
            <input
              type="search"
              class="lib-dd-right-search"
              id="exg-lib-dd-search"
              value="${escapeHtml(shelf.navRightFilter)}"
              placeholder="${searchPlaceholder}"
              autocomplete="off"
            />
          </div>
          ${personalSubbarHtml}
          <div class="lib-dd-right-list" id="exg-lib-dd-right-list">${buildNavRightRowsHtml()}</div>
        </div>
      </div>
    `;
  }

  function buildFiltersTabHtml() {
    const s = shelf.summary || {};

    const tabs = [
      { id: 'all', label: `Todos (${s.totalBooks || 0})` },
      { id: 'favorites', label: `Favoritos ★ (${s.favCount || 0})` },
      { id: 'pinned', label: `Fixados (${s.pinnedCount || 0})` },
      { id: 'reading', label: `Lendo (${s.readingCount || 0})` },
      { id: 'uncategorized', label: `Sem Pessoal (${s.uncategorizedCount || 0})` }
    ];

    const formats = [
      { id: 'all', label: 'Todos' },
      { id: 'pdf', label: `PDF (${s.pdfCount || 0})` },
      { id: 'epub', label: `EPUB (${s.epubCount || 0})` }
    ];

    const views = [
      { id: 'shelf', label: 'Estante (2 col.)' },
      { id: 'grid', label: 'Grade' },
      { id: 'list', label: 'Lista' }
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

    return `
      <div class="exg-lib-uni-filters-body">
        <div class="lib-pop-section">Filtro rápido</div>
        <div class="lib-pop-chips">
          ${tabs.map((t) => `
            <button type="button" class="lib-chip${shelf.tab === t.id ? ' is-active' : ''}" data-exg-flt-tab="${t.id}">
              ${t.label}
            </button>
          `).join('')}
        </div>

        <div class="lib-pop-sep"></div>
        <div class="lib-pop-section">Formato</div>
        <div class="lib-pop-chips">
          ${formats.map((f) => `
            <button type="button" class="lib-chip${shelf.format === f.id ? ' is-active' : ''}" data-exg-flt-fmt="${f.id}">
              ${f.label}
            </button>
          `).join('')}
        </div>

        <div class="lib-pop-sep"></div>
        <div class="lib-pop-section">Visualização</div>
        <div class="lib-pop-chips">
          ${views.map((v) => `
            <button type="button" class="lib-chip${shelf.viewMode === v.id ? ' is-active' : ''}" data-exg-flt-view="${v.id}">
              ${v.label}
            </button>
          `).join('')}
        </div>

        <div class="lib-pop-sep"></div>
        <div class="lib-pop-section">Ordenar por</div>
        ${sorts.map((so) => `
          <button type="button" class="lib-pop-item${shelf.sortBy === so.id ? ' is-active' : ''}" data-exg-flt-sort="${so.id}">
            <span>${so.label}</span>
            <span>${shelf.sortBy === so.id ? '&#10003;' : ''}</span>
          </button>
        `).join('')}

        <label style="display:flex;align-items:center;gap:8px;padding:8px 14px;font-size:13px;cursor:pointer;">
          <input type="checkbox" id="exg-lib-flt-inc-sub" ${shelf.includeSubgroups ? 'checked' : ''} />
          <span>Incluir subgrupos ao selecionar Pessoal</span>
        </label>
      </div>
    `;
  }

  function renderUnifiedMenu() {
    if (!shelf.menuOpen || destroyed) return;
    const host = ensureMenuPortal();
    const topPx = getWorkspaceTopbarAnchorTop();
    const secRect = document.getElementById('btn-ws-top-secondary')?.getBoundingClientRect();
    const vw = window.innerWidth || 360;
    const panelW = Math.min(560, vw - 16);
    const leftPx = secRect && vw > 580
      ? Math.max(8, Math.min(vw - panelW - 8, Math.round(secRect.left)))
      : Math.max(8, Math.round((vw - panelW) / 2));

    const hasFilters = hasAnyActiveFilter();

    host.innerHTML = `
      <div class="exg-lib-uni-backdrop" id="exg-lib-uni-bg"></div>
      <div class="exg-lib-uni-panel" style="top:${topPx}px;left:${leftPx}px;width:${panelW}px;">
        <div class="exg-lib-uni-head">
          <div class="exg-lib-uni-search-row">
            <input
              type="search"
              class="lib-search-input"
              id="exg-lib-uni-search"
              value="${escapeHtml(shelf.query)}"
              placeholder="Buscar na Biblioteca (título, autor, gênero, assunto, editora...)"
              autocomplete="off"
              style="min-height:36px;font-size:13.2px;"
            />
            ${shelf.query.trim() ? '<button type="button" class="lib-btn lib-btn--sm" id="exg-lib-uni-search-clear" title="Limpar busca">&times;</button>' : ''}
          </div>

          <div class="exg-lib-uni-tabs">
            <button type="button" class="exg-lib-uni-tab${shelf.menuTab === 'nav' ? ' is-active' : ''}" data-exg-uni-tab="nav">
              Categorias (${escapeHtml(getTriggerLabel())})
            </button>
            <button type="button" class="exg-lib-uni-tab${shelf.menuTab === 'filters' ? ' is-active' : ''}" data-exg-uni-tab="filters">
              Filtros, Ordem e Exibição
            </button>
          </div>

          <div class="exg-lib-uni-meta-row">
            <span>${shelf.total} ${shelf.total === 1 ? 'livro' : 'livros'} na seleção atual</span>
            <div style="display:flex;gap:6px;align-items:center;">
              ${activeBook ? '<button type="button" class="lib-btn lib-btn--sm" id="exg-lib-uni-back-shelf">&lsaquo; Voltar à Estante</button>' : ''}
              ${hasFilters ? '<button type="button" class="lib-btn lib-btn--sm" id="exg-lib-uni-clear-all">Limpar filtros</button>' : ''}
            </div>
          </div>
        </div>

        ${shelf.menuTab === 'nav' ? buildNavTabHtml() : buildFiltersTabHtml()}
      </div>
    `;

    host.querySelector('#exg-lib-uni-bg')?.addEventListener('click', closeTopbarMenu);

    const searchInp = host.querySelector('#exg-lib-uni-search');
    searchInp?.addEventListener('input', () => {
      shelf.query = searchInp.value || '';
      if (searchTimer) window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => {
        applyShelfChangeFromMenu({ closeAfter: false });
      }, 190);
    });
    searchInp?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        if (searchTimer) { window.clearTimeout(searchTimer); searchTimer = null; }
        shelf.query = searchInp.value || '';
        applyShelfChangeFromMenu({ closeAfter: true });
      }
    });

    host.querySelector('#exg-lib-uni-search-clear')?.addEventListener('click', () => {
      shelf.query = '';
      applyShelfChangeFromMenu({ closeAfter: false });
      renderUnifiedMenu();
    });

    host.querySelector('#exg-lib-uni-back-shelf')?.addEventListener('click', () => {
      returnToShelfIfReading();
      saveReplicaBookState();
      closeTopbarMenu();
      renderShelfShell();
    });

    host.querySelector('#exg-lib-uni-clear-all')?.addEventListener('click', () => {
      clearAllFiltersAndSearch();
      applyShelfChangeFromMenu({ closeAfter: false });
      renderUnifiedMenu();
    });

    host.querySelectorAll('[data-exg-uni-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.getAttribute('data-exg-uni-tab') || 'nav';
        if (nextTab === shelf.menuTab) return;
        shelf.menuTab = nextTab;
        if (nextTab === 'nav' && shelf.navSection !== 'personal' && !shelf.facetItems.length) {
          loadFacetsForSection(shelf.navSection, { query: shelf.navRightFilter, onlyList: false });
        } else {
          renderUnifiedMenu();
        }
      });
    });

    if (shelf.menuTab === 'nav') {
      host.querySelectorAll('[data-exg-dd-sec]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const secId = btn.getAttribute('data-exg-dd-sec');
          if (secId === 'all') {
            clearPrimaryScope();
            applyShelfChangeFromMenu({ closeAfter: true });
            return;
          }
          if (secId === 'favorites') {
            clearPrimaryScope();
            shelf.tab = 'favorites';
            applyShelfChangeFromMenu({ closeAfter: true });
            return;
          }
          shelf.navSection = secId;
          shelf.navRightFilter = '';
          if (secId === 'personal') {
            shelf.facetLoading = false;
            renderUnifiedMenu();
          } else {
            loadFacetsForSection(secId, { query: '', onlyList: false });
          }
        });
      });

      host.querySelector('#exg-lib-toggle-all-sub')?.addEventListener('click', () => {
        shelf.showAllSubgroups = !shelf.showAllSubgroups;
        shelf.expandedGroups.clear();
        shelf.collapsedGroups.clear();
        renderUnifiedMenu();
      });

      const rightSearch = host.querySelector('#exg-lib-dd-search');
      rightSearch?.addEventListener('input', () => {
        shelf.navRightFilter = rightSearch.value || '';
        if (shelf.navSection === 'titles') {
          if (navTitleTimer) window.clearTimeout(navTitleTimer);
          navTitleTimer = window.setTimeout(() => {
            loadFacetsForSection('titles', { query: shelf.navRightFilter, onlyList: true });
          }, 200);
        } else {
          updateNavRightListOnly();
        }
      });

      host.querySelector('#exg-lib-dd-right-list')?.addEventListener('click', (ev) => {
        const expBtn = ev.target.closest('[data-exg-dd-expand]');
        if (expBtn) {
          ev.stopPropagation();
          const gp = expBtn.getAttribute('data-exg-dd-expand') || '';
          toggleGroupExpansion(gp);
          updateNavRightListOnly();
          return;
        }
        const grpBtn = ev.target.closest('[data-exg-dd-group]');
        if (grpBtn) {
          const gp = grpBtn.getAttribute('data-exg-dd-group') || '';
          clearPrimaryScope();
          shelf.categoryPath = gp;
          expandAncestors(gp);
          applyShelfChangeFromMenu({ closeAfter: true });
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
          else if (shelf.navSection === 'years') shelf.year = Number(val) === -1 ? -1 : (Number(val) || 0);
          else if (shelf.navSection === 'folders') shelf.folderPath = val;
          else if (shelf.navSection === 'ratings') shelf.rating = Number(val) || 0;
          applyShelfChangeFromMenu({ closeAfter: true });
        }
      });
    } else {
      host.querySelectorAll('[data-exg-flt-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextTab = btn.getAttribute('data-exg-flt-tab') || 'all';
          shelf.tab = nextTab;
          if (nextTab === 'uncategorized') shelf.categoryPath = '';
          applyShelfChangeFromMenu({ closeAfter: false });
          renderUnifiedMenu();
        });
      });

      host.querySelectorAll('[data-exg-flt-fmt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          shelf.format = btn.getAttribute('data-exg-flt-fmt') || 'all';
          applyShelfChangeFromMenu({ closeAfter: false });
          renderUnifiedMenu();
        });
      });

      host.querySelectorAll('[data-exg-flt-view]').forEach((btn) => {
        btn.addEventListener('click', () => {
          shelf.viewMode = btn.getAttribute('data-exg-flt-view') || 'shelf';
          applyShelfChangeFromMenu({ closeAfter: false, onlyRerenderView: true });
          renderUnifiedMenu();
        });
      });

      host.querySelectorAll('[data-exg-flt-sort]').forEach((btn) => {
        btn.addEventListener('click', () => {
          shelf.sortBy = btn.getAttribute('data-exg-flt-sort') || 'shelf';
          applyShelfChangeFromMenu({ closeAfter: true });
        });
      });

      host.querySelector('#exg-lib-flt-inc-sub')?.addEventListener('change', (ev) => {
        shelf.includeSubgroups = Boolean(ev.target.checked);
        applyShelfChangeFromMenu({ closeAfter: false });
      });
    }
  }

  async function toggleTopbarMenu() {
    if (shelf.menuOpen) {
      closeTopbarMenu();
      return;
    }
    shelf.menuOpen = true;
    if (!shelf.summary) {
      shelf.summary = await getLibrarySummary({ force: false }).catch(() => null);
      if (destroyed || !shelf.menuOpen) return;
    }
    if (shelf.menuTab === 'nav' && shelf.navSection !== 'personal') {
      loadFacetsForSection(shelf.navSection, { query: shelf.navRightFilter, onlyList: false });
    } else {
      renderUnifiedMenu();
    }
    onStateChange({});
  }

// ==========================================================================
  // 2. ESTANTE LIMPA (SEM BARRA DE CONTROLES INTERNOS NA PÁGINA)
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
    const yearTxt = formatLibraryPubYear(b.pubYear);
    const subParts = [b.bookGenre, b.publisher, yearTxt].filter(Boolean);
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
      return '<div class="exg-empty-box">Nenhum livro PDF ou EPUB encontrado com os filtros selecionados na 2ª caixa da barra superior.</div>';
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
    const listEl = containerEl.querySelector('#exg-lib-list');
    if (listEl) {
      listEl.innerHTML = buildShelfBooksHtml();
      attachLazyCovers();
    }
    onStateChange({});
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
        includeSubgroups: shelf.includeSubgroups,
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
        if (shelf.menuOpen) renderUnifiedMenu();
      }
    }
  }

  async function renderShelfShell() {
    disconnectCoverObserver();
    await releasePdfHandle();
    if (destroyed) return;

    if (!shelf.summary) {
      shelf.summary = await getLibrarySummary({ force: false }).catch(() => null);
    }
    if (destroyed) return;

    containerEl.innerHTML = `
      <div class="lib-shelf-scroll" id="exg-lib-list" style="flex:1 1 auto;min-height:0;padding-bottom:76px;">
        ${buildShelfBooksHtml()}
      </div>
    `;

    containerEl.querySelector('#exg-lib-list')?.addEventListener('click', (ev) => {
      if (ev.target.closest('#exg-lib-more')) {
        loadShelf({ append: true });
        return;
      }
      const openBtn = ev.target.closest('[data-exg-lib-open]');
      if (!openBtn) return;
      const b = shelf.books[Number(openBtn.getAttribute('data-exg-lib-open'))];
      if (!b) return;
      closeTopbarMenu();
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
    closeTopbarMenu();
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
    getTopbarInfo() {
      return {
        secondaryLabel: getSecondaryTopbarLabel(),
        menuOpen: shelf.menuOpen,
        hasActiveFilter: hasAnyActiveFilter()
      };
    },
    toggleTopbarMenu,
    closeTopbarMenu,
    isMenuOpen() {
      return Boolean(shelf.menuOpen);
    },
    refresh: () => (activeBook ? renderActiveBook({ preserveScroll: true }) : renderShelfShell()),
    openBookAt({ bookPath = '', bookTitle = '', pageNumber = 1, chapterIndex = -1 } = {}) {
      closeTopbarMenu();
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
      closeTopbarMenu();
      disconnectCoverObserver();
      if (searchTimer) window.clearTimeout(searchTimer);
      if (navTitleTimer) window.clearTimeout(navTitleTimer);
      releasePdfHandle();
      containerEl.innerHTML = '';
    }
  };
}

// FIM exegesis-replica-library.js

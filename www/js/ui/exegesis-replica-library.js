/**
 * Réplica da Biblioteca (PDF & EPUB) dentro da Mesa Exegética (v4.1).
 * - Estante limpa controlada pela 2ª caixa da barra superior da Exegese (busca global,
 *   categorias/Pessoal/facetas, filtro rápido, formato, visualização e ordenação).
 * - Ao abrir qualquer livro, monta exatamente o mesmo leitor da Biblioteca principal
 *   (`mountLibraryReader` de `library-reader-view.js`), com rolagem contínua/paginada,
 *   zoom por pinça, gestos, sumário, marcações, busca e TTS idênticos.
 */

import {
  getLibrarySummary,
  getLibraryFacets,
  queryLibraryBooks,
  buildGroupTree,
  splitGroupBreadcrumbs,
  formatLibraryPubYear,
  getBookCoverDataUrl
} from '../formats/library-service.js';
import { getWorkspaceTopbarAnchorTop } from '../core/workspace-topbar-bridge.js';
import { eventBus, EVENTS } from '../core/events.js';
import {
  buildAutoLoadSentinelHtml,
  bindAutoLoadSentinel
} from '../core/auto-load-more.js';
import { mountLibraryReader } from './library-reader-view.js';
// Sem popup (17/12/2026): abertura roteada pela regra do painel
// (app-tabs-bridge.js + global-split-screen.js).
function openBibleResource(detail = {}) {
  window.dispatchEvent(new CustomEvent('app:open-bible', { detail }));
}
function openCommentaryResource(detail = {}) {
  window.dispatchEvent(new CustomEvent('app:open-commentary', { detail }));
}
function openDictionaryResource(detail = {}) {
  window.dispatchEvent(new CustomEvent('app:open-dictionary', { detail }));
}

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
    .exg-lib-reader-host {
      flex: 1 1 auto;
      min-height: 0;
      height: 100%;
      width: 100%;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .exg-lib-reader-host > .lib-reader-shell {
      flex: 1 1 auto;
      min-height: 0;
      height: 100%;
    }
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
    menuTab: 'nav',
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
  let activeBook = state.libraryBook && state.libraryBook.path ? { ...state.libraryBook } : null;
  let activeReaderCtrl = null;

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

  function destroyActiveReader() {
    if (activeReaderCtrl) {
      try { activeReaderCtrl.destroy(); } catch (err) { /* noop */ }
      activeReaderCtrl = null;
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
          totalPages: Math.max(0, Number(activeBook.totalPages) || 0),
          currentPage: Math.max(0, Number(activeBook.currentPage) || 0),
          currentChapter: Math.max(0, Number(activeBook.currentChapter) || 0),
          progressPct: Number(activeBook.progressPct) || 0,
          isFavorite: Boolean(activeBook.isFavorite),
          isPinned: Boolean(activeBook.isPinned)
        }
      : null;
    onStateChange({ libraryBook: state.libraryBook });
  }

  function returnToShelfIfReading() {
    if (!activeBook) return false;
    destroyActiveReader();
    activeBook = null;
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
            <button type="button" class="lib-dd-caret" data-exg-dd-expand="${escapeHtml(node.path)}" style="border:0;background:transparent;cursor:pointer;width:24px;height:36px;margin-left:${caretMargin}px;padding:0;flex-shrink:0;">${expanded ? '&#9662;' : '&#9656;'}</button>
            <button type="button" class="lib-dd-right-btn" style="padding-left:2px;" data-exg-dd-group="${escapeHtml(node.path)}">
              <span class="lib-dd-right-label">${escapeHtml(node.name)}</span>
              <span class="lib-dd-right-count">${node.totalCount}</span>
            </button>
          </div>
        `);
      } else {
        parts.push(`
          <div class="${rowCls}">
            <button type="button" class="lib-dd-right-btn" style="padding-left:${padLeft}px;" ${hasKids ? `data-exg-dd-expand="${escapeHtml(node.path)}"` : `data-exg-dd-group="${escapeHtml(node.path)}"`}>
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
    if (closeAfter) closeTopbarMenu();
    if (wasReading) {
      renderShelfShell();
      return;
    }
    if (onlyRerenderView) renderShelfListOnly();
    else loadShelf({ append: false });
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
          <span class="lib-dd-subbar-hint">${shelf.showAllSubgroups ? 'Subgrupos visíveis' : 'Toque no grupo p/ subgrupos'}</span>
          <button type="button" class="lib-dd-toggle-all${shelf.showAllSubgroups ? ' is-active' : ''}" id="exg-lib-toggle-all-sub">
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
                  : `<span class="lib-dd-left-badge">${(Number(sec.badge) || 0).toLocaleString('pt-BR')}</span>`}
              </button>
            `;
          }).join('')}
        </div>
        <div class="lib-dd-right">
          <div class="lib-dd-right-head">
            <input type="search" class="lib-dd-right-search" id="exg-lib-dd-search" value="${escapeHtml(shelf.navRightFilter)}" placeholder="${searchPlaceholder}" autocomplete="off" />
          </div>
          ${personalSubbarHtml}
          <div class="lib-dd-right-list" id="exg-lib-dd-right-list">${buildNavRightRowsHtml()}</div>
        </div>
      </div>
    `;
  }

  function buildFiltersTabHtml() {
    const s = shelf.summary || {};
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

    return `
      <div class="exg-lib-uni-filters-body lib-flt-body">
        <div class="ds-surface-group">
          <div class="ds-surface-title">Filtro rápido</div>
          <div class="ds-chips-wrap">
            ${tabs.map((t) => `<button type="button" class="lib-chip${shelf.tab === t.id ? ' is-active' : ''}" data-exg-flt-tab="${t.id}"><span>${t.label}</span>${pill(t.count)}</button>`).join('')}
          </div>
        </div>

        <div class="ds-grid-2 ds-grid-2--stack-xs">
          <div class="ds-surface-group">
            <div class="ds-surface-title">Formato</div>
            <div class="ds-chips-wrap">
              ${formats.map((f) => `<button type="button" class="lib-chip${shelf.format === f.id ? ' is-active' : ''}" data-exg-flt-fmt="${f.id}"><span>${f.label}</span>${f.count !== null ? pill(f.count) : ''}</button>`).join('')}
            </div>
          </div>

          <div class="ds-surface-group">
            <div class="ds-surface-title">Visualização</div>
            <div class="ds-chips-wrap">
              ${views.map((v) => `<button type="button" class="lib-chip${shelf.viewMode === v.id ? ' is-active' : ''}" data-exg-flt-view="${v.id}"><span>${v.label}</span></button>`).join('')}
            </div>
          </div>
        </div>

        <div class="ds-surface-group">
          <div class="ds-surface-title">Ordenar por</div>
          <div class="ds-sort-grid">
            ${sorts.map((so) => `
              <button type="button" class="ds-sort-btn${shelf.sortBy === so.id ? ' is-active' : ''}" data-exg-flt-sort="${so.id}">
                <span>${so.label}</span>
              </button>
            `).join('')}
          </div>
        </div>

        <label class="ds-toggle-card">
          <span>Incluir subgrupos ao selecionar Pessoal</span>
          <input type="checkbox" id="exg-lib-flt-inc-sub" ${shelf.includeSubgroups ? 'checked' : ''} />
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
    const totalFmt = (Number(shelf.total) || 0).toLocaleString('pt-BR');

    host.innerHTML = `
      <div class="exg-lib-uni-backdrop" id="exg-lib-uni-bg"></div>
      <div class="exg-lib-uni-panel" style="top:${topPx}px;left:${leftPx}px;width:${panelW}px;">
        <div class="exg-lib-uni-head">
          <div class="exg-lib-uni-search-row">
            <input type="search" class="lib-search-input" id="exg-lib-uni-search" value="${escapeHtml(shelf.query)}" placeholder="Buscar na Biblioteca (título, autor, gênero, assunto ou editora...)" autocomplete="off" style="min-height:36px;font-size:13.2px;" />
            ${shelf.query.trim() ? '<button type="button" class="lib-btn lib-btn--sm" id="exg-lib-uni-search-clear" title="Limpar busca">&times;</button>' : ''}
          </div>
          <div class="ds-seg-tabs">
            <button type="button" class="ds-seg-tab${shelf.menuTab === 'nav' ? ' is-active' : ''}" data-exg-uni-tab="nav">Categorias (${escapeHtml(getTriggerLabel())})</button>
            <button type="button" class="ds-seg-tab${shelf.menuTab === 'filters' ? ' is-active' : ''}" data-exg-uni-tab="filters">Filtros e Ordem</button>
          </div>
          <div class="exg-lib-uni-meta-row">
            <span style="font-variant-numeric:tabular-nums;">${totalFmt} ${shelf.total === 1 ? 'livro' : 'livros'} na seleção atual</span>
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
      searchTimer = window.setTimeout(() => applyShelfChangeFromMenu({ closeAfter: false }), 190);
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
          toggleGroupExpansion(expBtn.getAttribute('data-exg-dd-expand') || '');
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
  // 2. ESTANTE LIMPA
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
      ? buildAutoLoadSentinelHtml({
          id: 'exg-lib-more',
          text: shelf.loading ? 'Carregando mais livros...' : `Carregando mais livros (${rem} restantes)...`
        })
      : '';

    return `${bodyHtml}${moreBtn}`;
  }

  function renderShelfListOnly({ resetScroll = false } = {}) {
    const listEl = containerEl.querySelector('#exg-lib-list');
    if (listEl) {
      const prevScroll = resetScroll ? 0 : listEl.scrollTop;
      listEl.innerHTML = buildShelfBooksHtml();
      listEl.scrollTop = resetScroll ? 0 : prevScroll;
      attachLazyCovers();
      if (!shelf.loading && shelf.books.length < shelf.total) {
        bindAutoLoadSentinel(listEl, '#exg-lib-more', () => {
          if (!destroyed && !shelf.loading && shelf.books.length < shelf.total) {
            loadShelf({ append: true });
          }
        }, { root: listEl });
      }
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
    destroyActiveReader();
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
      activeBook = { ...b };
      saveReplicaBookState();
      renderActiveBook();
    });

    await loadShelf({ append: false });
  }

  // ==========================================================================
  // 3. LEITOR NATIVO IDÊNTICO AO DA BIBLIOTECA DO MENU (`mountLibraryReader`)
  // ==========================================================================

  function renderActiveBook() {
    closeTopbarMenu();
    disconnectCoverObserver();
    destroyActiveReader();
    if (destroyed || !activeBook || !activeBook.path) {
      renderShelfShell();
      return;
    }

    const fmt = String(activeBook.format || '').toLowerCase() ||
      (String(activeBook.path).toLowerCase().endsWith('.epub') ? 'epub' : 'pdf');
    activeBook.format = fmt;

    containerEl.innerHTML = '<div class="exg-lib-reader-host" id="exg-lib-reader-host"></div>';
    const host = containerEl.querySelector('#exg-lib-reader-host');
    if (!host) return;

    activeReaderCtrl = mountLibraryReader({
      containerEl: host,
      book: activeBook,
      onClose: () => {
        activeBook = null;
        saveReplicaBookState();
        renderShelfShell();
      },
      onNavigateBible: (parsed) => {
        if (parsed && parsed.book) {
          openBibleResource({
            book: parsed.book,
            chapter: parsed.chapter || 1,
            verse: parsed.verse || 1,
            onToast
          });
        }
      },
      onProgressSaved: (patch) => {
        if (!activeBook || !patch) return;
        activeBook = { ...activeBook, ...patch };
        saveReplicaBookState();
      },
      onToast
    });
  }

  const unsubLibraryUpdated = eventBus.on(EVENTS.LIBRARY_UPDATED, async () => {
    if (destroyed) return;
    shelf.summary = null;
    if (!activeBook) {
      renderShelfShell();
    } else {
      shelf.summary = await getLibrarySummary({ force: true }).catch(() => null);
      if (!destroyed) onStateChange({});
    }
  });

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
    refresh: () => (activeBook ? renderActiveBook() : renderShelfShell()),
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
        currentPage: Math.max(0, (Number(pageNumber) || 1) - 1),
        currentChapter: Math.max(0, Number(chapterIndex) || 0)
      };
      saveReplicaBookState();
      renderActiveBook();
    },
    destroy() {
      destroyed = true;
      if (typeof unsubLibraryUpdated === 'function') unsubLibraryUpdated();
      closeTopbarMenu();
      disconnectCoverObserver();
      destroyActiveReader();
      if (searchTimer) window.clearTimeout(searchTimer);
      if (navTitleTimer) window.clearTimeout(navTitleTimer);
      containerEl.innerHTML = '';
    }
  };
}

// FIM exegesis-replica-library.js

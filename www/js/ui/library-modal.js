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
  getDirectChildGroups,
  splitGroupBreadcrumbs,
  getLibraryStorageRoots,
  listLibraryDirectory,
  importMoonReaderBackup,
  scanLibraryFolder,
  addSingleLibraryBook,
  removeLibraryFolder,
  getLibrarySummary,
  queryLibraryBooks,
  updateLibraryBookMeta,
  removeLibraryBook,
  createLibraryGroup,
  renameLibraryGroup,
  deleteLibraryGroup,
  clearLibraryCatalog,
  getBookCoverDataUrl
} from '../formats/library-service.js';
import { mountLibraryReader } from './library-reader-view.js';
import { renderUiIcon } from './ui-icons.js';

const PAGE_SIZE = 60;

let activeOverlay = null;
let activeCleanup = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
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
  const libPrefs = getLibraryPrefs();

  const state = {
    tab: (savedMem && typeof savedMem.tab === 'string' && savedMem.tab) ? savedMem.tab : 'all',
    categoryPath: (savedMem && typeof savedMem.categoryPath === 'string') ? savedMem.categoryPath : '',
    includeSubgroups: (savedMem && typeof savedMem.includeSubgroups === 'boolean')
      ? savedMem.includeSubgroups
      : (libPrefs.includeSubgroups !== false),
    format: (savedMem && typeof savedMem.format === 'string' && savedMem.format)
      ? savedMem.format
      : (libPrefs.formatFilter || 'all'),
    sortBy: (savedMem && typeof savedMem.sortBy === 'string' && savedMem.sortBy)
      ? savedMem.sortBy
      : (libPrefs.sortBy || 'shelf'),
    viewMode: (savedMem && (savedMem.viewMode === 'list' || savedMem.viewMode === 'grid'))
      ? savedMem.viewMode
      : (libPrefs.viewMode || 'grid'),
    query: (savedMem && typeof savedMem.query === 'string') ? savedMem.query : '',
    sidebarOpen: typeof window !== 'undefined' ? window.innerWidth >= 680 : true,
    expandedGroups: new Set(),
    summary: null,
    books: [],
    totalBooksMatched: 0,
    offset: 0,
    loadingBooks: false,
    querySeq: 0,
    activeReaderBook: null,
    activeReaderHandle: null,
    pendingRestoreScroll: savedMem ? (Number(savedMem.scrollTop) || 0) : 0
  };

  // Expande automaticamente ancestrais do subgrupo restaurado da memória
  if (state.categoryPath) {
    for (const crumb of splitGroupBreadcrumbs(state.categoryPath)) {
      state.expandedGroups.add(crumb.path);
    }
  }

  function persistState(extra = {}) {
    patchWorkspaceState('library', {
      tab: state.tab,
      categoryPath: state.categoryPath,
      includeSubgroups: state.includeSubgroups,
      format: state.format,
      sortBy: state.sortBy,
      viewMode: state.viewMode,
      query: state.query,
      ...extra
    });
  }

  const overlay = document.createElement('div');
  overlay.className = docked ? 'lib-overlay ws-docked-overlay' : 'lib-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', docked ? 'false' : 'true');
  overlay.setAttribute('aria-label', 'Biblioteca PDF e EPUB');

  overlay.innerHTML = `
    <div class="lib-shell">
      <div class="lib-shell" id="lib-organizer-view" data-bref-skip="1" data-ai-no-translate="1">
        <div class="lib-toolbar">
          <div class="lib-toolbar-row">
            <button type="button" class="lib-btn lib-btn--icon" id="lib-btn-sidebar" title="Mostrar ou ocultar grupos e subgrupos" aria-label="Grupos e subgrupos">
              ${renderUiIcon('folder', { size: 17 })}
            </button>

            <div class="lib-search-wrap">
              <input
                type="search"
                class="lib-search-input"
                id="lib-search-input"
                placeholder="Buscar por título, autor, arquivo ou grupo..."
                value="${escapeHtml(state.query)}"
                autocomplete="off"
              />
            </div>

            <button type="button" class="lib-btn lib-btn--soft" id="lib-btn-import-moon" title="Importar organização do backup Moon+ Reader (.zip)">
              ${renderUiIcon('exportDoc', { size: 16 })}
              <span>Importar Moon+</span>
            </button>

            <button type="button" class="lib-btn" id="lib-btn-add-folder" title="Adicionar pasta ou livro PDF/EPUB">
              ${renderUiIcon('plus', { size: 16 })}
              <span>Pastas</span>
            </button>

            <button type="button" class="lib-btn" id="lib-btn-view-mode" title="Alternar Grade / Lista">
              ${state.viewMode === 'list' ? 'Grade' : 'Lista'}
            </button>
          </div>

          <div class="lib-toolbar-row" style="justify-content:space-between;">
            <div class="lib-tabs-bar" id="lib-tabs-bar"></div>
            <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <select class="lib-select" id="lib-fmt-select" aria-label="Filtrar formato">
                <option value="all"${state.format === 'all' ? ' selected' : ''}>PDF e EPUB</option>
                <option value="pdf"${state.format === 'pdf' ? ' selected' : ''}>Somente PDF</option>
                <option value="epub"${state.format === 'epub' ? ' selected' : ''}>Somente EPUB</option>
              </select>
              <select class="lib-select" id="lib-sort-select" aria-label="Ordenar livros">
                <option value="shelf"${state.sortBy === 'shelf' ? ' selected' : ''}>Ordem da Estante</option>
                <option value="recent"${state.sortBy === 'recent' ? ' selected' : ''}>Últimos Lidos</option>
                <option value="title"${state.sortBy === 'title' ? ' selected' : ''}>Título (A–Z)</option>
                <option value="author"${state.sortBy === 'author' ? ' selected' : ''}>Autor (A–Z)</option>
                <option value="added"${state.sortBy === 'added' ? ' selected' : ''}>Mais Recentes</option>
              </select>
            </div>
          </div>
        </div>

        <div class="lib-workspace">
          <aside class="lib-sidebar${state.sidebarOpen ? '' : ' is-collapsed'}" id="lib-sidebar">
            <div class="lib-sidebar-head">
              <span class="lib-sidebar-title">Grupos e Subgrupos</span>
              <button type="button" class="lib-btn lib-btn--sm" id="lib-btn-new-group">+ Novo</button>
            </div>
            <div class="lib-tree-scroll" id="lib-tree-scroll"></div>
          </aside>

          <main class="lib-main">
            <div class="lib-subbar" id="lib-subbar"></div>
            <div class="lib-shelf-scroll" id="lib-shelf-scroll">
              <div class="lib-empty-card"><p>Carregando biblioteca...</p></div>
            </div>
          </main>
        </div>
      </div>

      <div class="lib-shell hidden" id="lib-reader-view"></div>
    </div>
    <div id="lib-dialog-host" data-bref-skip="1" data-ai-no-translate="1"></div>
  `;

  document.body.appendChild(overlay);
  activeOverlay = overlay;

  const organizerViewEl = overlay.querySelector('#lib-organizer-view');
  const readerViewEl = overlay.querySelector('#lib-reader-view');
  const dialogHostEl = overlay.querySelector('#lib-dialog-host');
  const sidebarEl = overlay.querySelector('#lib-sidebar');
  const treeScrollEl = overlay.querySelector('#lib-tree-scroll');
  const tabsBarEl = overlay.querySelector('#lib-tabs-bar');
  const subbarEl = overlay.querySelector('#lib-subbar');
  const shelfScrollEl = overlay.querySelector('#lib-shelf-scroll');
  const searchInpEl = overlay.querySelector('#lib-search-input');
  const fmtSelectEl = overlay.querySelector('#lib-fmt-select');
  const sortSelectEl = overlay.querySelector('#lib-sort-select');
  const viewModeBtnEl = overlay.querySelector('#lib-btn-view-mode');

  let searchDebounce = null;
  let coverObserver = null;
  let destroyed = false;

  function disconnectCoverObserver() {
    if (coverObserver) {
      try { coverObserver.disconnect(); } catch (err) {}
      coverObserver = null;
    }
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
      if (state.activeReaderBook) {
        closeActiveReader();
        refreshAll({ keepScroll: true });
      }
    }
  };
  window.addEventListener('keydown', onKeyDown);

  activeCleanup = () => {
    destroyed = true;
    closeActiveReader();
    disconnectCoverObserver();
    window.removeEventListener('keydown', onKeyDown);
    if (searchDebounce) {
      window.clearTimeout(searchDebounce);
      searchDebounce = null;
    }
    persistState({
      scrollTop: shelfScrollEl ? Math.round(shelfScrollEl.scrollTop) : 0
    });
  };

  shelfScrollEl?.addEventListener('scroll', () => {
    persistState({ scrollTop: Math.round(shelfScrollEl.scrollTop) });
  }, { passive: true });

  // ==========================================================================
  // RENDERIZAÇÃO DAS ABAS E ÁRVORE DE GRUPOS / SUBGRUPOS
  // ==========================================================================

  function renderTabsBar() {
    if (!tabsBarEl) return;
    const s = state.summary || {};
    const tabs = [
      { id: 'all', label: 'Todos', count: s.totalBooks || 0 },
      { id: 'reading', label: 'Lendo', count: s.readingCount || 0 },
      { id: 'pinned', label: 'Fixados', count: s.pinnedCount || 0 },
      { id: 'favorites', label: 'Favoritos', count: s.favCount || 0 },
      { id: 'uncategorized', label: 'Sem grupo', count: s.uncategorizedCount || 0 }
    ];

    tabsBarEl.innerHTML = tabs.map((t) => `
      <button type="button" class="lib-chip${state.tab === t.id ? ' is-active' : ''}" data-lib-tab="${t.id}">
        <span>${t.label}</span>
        <span class="lib-chip-count">(${t.count})</span>
      </button>
    `).join('');
  }

  function renderGroupTreeSidebar() {
    if (!treeScrollEl) return;
    const s = state.summary || { totalBooks: 0, uncategorizedCount: 0, groups: [] };
    const { roots } = buildGroupTree(s.groups || []);

    const rows = [];

    // Item raiz: Todos os livros
    const isAllSelected = !state.categoryPath && state.tab !== 'uncategorized';
    rows.push(`
      <div class="lib-tree-row${isAllSelected ? ' is-active' : ''}">
        <span class="lib-tree-toggle lib-tree-toggle--empty">&bull;</span>
        <button type="button" class="lib-tree-btn" data-tree-cat="">
          <span class="lib-tree-label">Todos os livros</span>
          <span class="lib-tree-badge">${s.totalBooks || 0}</span>
        </button>
      </div>
    `);

    const renderNode = (node, depth) => {
      const hasKids = node.children && node.children.length > 0;
      const isExpanded = state.expandedGroups.has(node.path);
      const isActive = state.categoryPath === node.path;
      const padLeft = 6 + (depth * 14);

      rows.push(`
        <div class="lib-tree-row${isActive ? ' is-active' : ''}" style="padding-left:${padLeft}px;">
          <button
            type="button"
            class="lib-tree-toggle${hasKids ? '' : ' lib-tree-toggle--empty'}"
            data-tree-toggle="${escapeHtml(node.path)}"
            aria-label="${isExpanded ? 'Recolher subgrupos' : 'Expandir subgrupos'}"
          >${hasKids ? (isExpanded ? '&#9662;' : '&#9656;') : '&bull;'}</button>
          <button type="button" class="lib-tree-btn" data-tree-cat="${escapeHtml(node.path)}" title="${escapeHtml(node.path)}">
            <span class="lib-tree-label">${escapeHtml(node.name)}</span>
            <span class="lib-tree-badge">${node.totalCount}</span>
          </button>
          <button type="button" class="lib-tree-more" data-tree-manage="${escapeHtml(node.path)}" title="Opções do grupo" aria-label="Opções do grupo">
            ${renderUiIcon('more', { size: 15 })}
          </button>
        </div>
      `);

      if (hasKids && isExpanded) {
        for (const child of node.children) {
          renderNode(child, depth + 1);
        }
      }
    };

    for (const root of roots) {
      renderNode(root, 0);
    }

    if ((s.uncategorizedCount || 0) > 0) {
      rows.push(`
        <div class="lib-tree-row${state.tab === 'uncategorized' && !state.categoryPath ? ' is-active' : ''}" style="margin-top:6px;border-top:1px solid var(--border);padding-top:8px;">
          <span class="lib-tree-toggle lib-tree-toggle--empty">&bull;</span>
          <button type="button" class="lib-tree-btn" data-tree-uncat="1">
            <span class="lib-tree-label">Sem grupo</span>
            <span class="lib-tree-badge">${s.uncategorizedCount}</span>
          </button>
        </div>
      `);
    }

    treeScrollEl.innerHTML = rows.join('');
  }

  function renderSubbar() {
    if (!subbarEl) return;
    const crumbs = splitGroupBreadcrumbs(state.categoryPath);
    const hasSubgroups = state.categoryPath
      ? getDirectChildGroups((state.summary && state.summary.groups) || [], state.categoryPath).length > 0
      : false;

    const crumbsHtml = [
      `<button type="button" class="lib-crumb-btn" data-crumb-cat="">Biblioteca</button>`,
      ...crumbs.map((c) => (
        `<span class="lib-crumb-sep">&rsaquo;</span>` +
        `<button type="button" class="lib-crumb-btn" data-crumb-cat="${escapeHtml(c.path)}">${escapeHtml(c.name)}</button>`
      ))
    ].join('');

    subbarEl.innerHTML = `
      <div class="lib-breadcrumbs">${crumbsHtml}</div>
      <div style="display:inline-flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:12.5px;color:var(--text-muted);">
        ${hasSubgroups ? `
          <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;color:var(--text-main);font-weight:600;">
            <input type="checkbox" id="lib-chk-inc-sub" ${state.includeSubgroups ? 'checked' : ''} />
            <span>Incluir subgrupos</span>
          </label>
        ` : ''}
        <span><strong>${state.totalBooksMatched}</strong> ${state.totalBooksMatched === 1 ? 'livro' : 'livros'}</span>
      </div>
    `;

    subbarEl.querySelectorAll('[data-crumb-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextCat = btn.getAttribute('data-crumb-cat') || '';
        state.categoryPath = nextCat;
        if (nextCat && state.tab === 'uncategorized') state.tab = 'all';
        persistState({ scrollTop: 0 });
        renderTabsBar();
        renderGroupTreeSidebar();
        loadBooks({ append: false, resetScroll: true });
      });
    });

    subbarEl.querySelector('#lib-chk-inc-sub')?.addEventListener('change', (ev) => {
      state.includeSubgroups = Boolean(ev.target.checked);
      updateLibraryPrefs({ includeSubgroups: state.includeSubgroups });
      persistState({ scrollTop: 0 });
      loadBooks({ append: false, resetScroll: true });
    });
  }

  // ==========================================================================
  // RENDERIZAÇÃO DA ESTANTE (GRADE / LISTA + CAPAS SOB DEMANDA)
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

      getBookCoverDataUrl(book, { maxWidth: state.viewMode === 'list' ? 140 : 220 }).then((dataUrl) => {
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
      }, { root: shelfScrollEl, rootMargin: '160px 0px' });

      for (const el of targets) coverObserver.observe(el);
    } else {
      for (const el of targets.slice(0, 30)) hydrateTarget(el);
    }
  }

  function renderShelfContent({ preserveScrollTop = null } = {}) {
    if (!shelfScrollEl) return;
    renderSubbar();

    if (!isLibraryReaderAvailable()) {
      shelfScrollEl.innerHTML = `
        <div class="lib-empty-card">
          <h3>Leitor nativo disponível no aplicativo Android</h3>
          <p>A Biblioteca de PDF e EPUB com importação do backup do Moon+ Reader usa o motor nativo Android (PdfRenderer + SQLite somente leitura) quando executada no APK instalado.</p>
        </div>
      `;
      return;
    }

    const s = state.summary || { totalBooks: 0, groups: [] };
    if ((s.totalBooks || 0) === 0 && !state.loadingBooks) {
      shelfScrollEl.innerHTML = `
        <div class="lib-empty-card">
          <h3>Sua Biblioteca está pronta</h3>
          <p>
            Importe toda a organização de <strong>grupos, subgrupos, fixados, favoritos e progresso</strong> direto do arquivo de backup <code>.zip</code> do Moon+ Reader, ou escaneie qualquer pasta de PDFs e EPUBs no cartão SD ou memória interna.
          </p>
          <div class="lib-toolbar-row" style="justify-content:center;margin-top:4px;">
            <button type="button" class="lib-btn lib-btn--primary" id="lib-empty-import">Importar Backup Moon+ (.zip)</button>
            <button type="button" class="lib-btn" id="lib-empty-scan">Escanear Pasta PDF/EPUB</button>
          </div>
        </div>
      `;
      shelfScrollEl.querySelector('#lib-empty-import')?.addEventListener('click', openImportMoonDialog);
      shelfScrollEl.querySelector('#lib-empty-scan')?.addEventListener('click', openFoldersAndAddDialog);
      return;
    }

    // Cartões de subgrupos diretos (úteis principalmente no celular ou quando o painel lateral está recolhido)
    const directSubgroups = (!state.query.trim() && state.tab === 'all')
      ? getDirectChildGroups(s.groups || [], state.categoryPath)
      : [];

    const subgroupsStripHtml = directSubgroups.length
      ? `
        <div class="lib-subgroups-strip">
          ${directSubgroups.map((g) => `
            <button type="button" class="lib-subgroup-card" data-open-subgroup="${escapeHtml(g.path)}">
              ${renderUiIcon('folder', { size: 15 })}
              <span>${escapeHtml(g.name)}</span>
              <span class="lib-tree-badge">(${g.totalCount})</span>
            </button>
          `).join('')}
        </div>
      `
      : '';

    let booksHtml = '';
    if (!state.books.length) {
      booksHtml = state.loadingBooks
        ? '<div class="lib-empty-card"><p>Carregando livros...</p></div>'
        : '<div class="lib-empty-card"><p>Nenhum livro encontrado com os filtros atuais.</p></div>';
    } else if (state.viewMode === 'list') {
      booksHtml = `
        <div class="lib-list">
          ${state.books.map((b, idx) => {
            const pct = Math.round(Number(b.progressPct) || 0);
            const fmtCls = b.format === 'epub' ? ' lib-fmt-badge--epub' : ' lib-fmt-badge--pdf';
            const metaBits = [
              b.author || '',
              pct > 0 ? `${pct}% lido` : '',
              b.format ? b.format.toUpperCase() : ''
            ].filter(Boolean).join(' • ');
            return `
              <div class="lib-list-row">
                <button type="button" class="lib-list-thumb" data-open-book-idx="${idx}" data-cover-book-idx="${idx}" title="Abrir ${escapeHtml(b.title)}">
                  <div class="lib-book-cover-placeholder" style="padding:5px;">
                    <span class="lib-cover-ph-title" style="font-size:9.5px;-webkit-line-clamp:3;">${escapeHtml(b.title)}</span>
                  </div>
                  <span class="lib-fmt-badge${fmtCls}" style="top:3px;left:3px;font-size:8.5px;padding:1px 4px;">${escapeHtml(b.format)}</span>
                </button>
                <div class="lib-list-info" data-open-book-idx="${idx}">
                  <div class="lib-book-title">${b.isPinned ? '&#128204; ' : ''}${b.isFavorite ? '&#9733; ' : ''}${escapeHtml(b.title)}</div>
                  ${metaBits ? `<div class="lib-book-sub">${escapeHtml(metaBits)}</div>` : ''}
                  ${b.categoryPath ? `<div><span class="lib-book-cat-tag">${escapeHtml(b.categoryPath)}</span></div>` : ''}
                </div>
                <div class="lib-list-actions">
                  <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" data-edit-book-idx="${idx}" title="Organizar livro" aria-label="Organizar livro">
                    ${renderUiIcon('more', { size: 15 })}
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    } else {
      booksHtml = `
        <div class="lib-grid">
          ${state.books.map((b, idx) => {
            const pct = Math.round(Number(b.progressPct) || 0);
            const fmtCls = b.format === 'epub' ? ' lib-fmt-badge--epub' : ' lib-fmt-badge--pdf';
            return `
              <article class="lib-book-card">
                <button type="button" class="lib-book-cover-btn" data-open-book-idx="${idx}" data-cover-book-idx="${idx}" title="Abrir ${escapeHtml(b.title)}">
                  <div class="lib-book-cover-placeholder">
                    <span class="lib-cover-ph-title">${escapeHtml(b.title)}</span>
                    ${b.author ? `<span class="lib-cover-ph-author">${escapeHtml(b.author)}</span>` : '<span></span>'}
                  </div>
                  <span class="lib-fmt-badge${fmtCls}">${escapeHtml(b.format)}</span>
                  ${(b.isPinned || b.isFavorite) ? `
                    <span class="lib-pin-badges">
                      ${b.isPinned ? '<span class="lib-mini-pill" title="Fixado no topo">&#128204;</span>' : ''}
                      ${b.isFavorite ? '<span class="lib-mini-pill" title="Favorito">&#9733;</span>' : ''}
                    </span>
                  ` : ''}
                  ${pct > 0 ? `<span class="lib-progress-track"><span class="lib-progress-fill" style="width:${Math.min(100, pct)}%;"></span></span>` : ''}
                </button>
                <div class="lib-book-meta">
                  <div class="lib-book-title-row">
                    <button type="button" class="lib-book-title" data-open-book-idx="${idx}">${escapeHtml(b.title)}</button>
                    <button type="button" class="lib-tree-more" data-edit-book-idx="${idx}" title="Organizar livro" aria-label="Organizar livro">
                      ${renderUiIcon('more', { size: 15 })}
                    </button>
                  </div>
                  ${b.author ? `<div class="lib-book-sub">${escapeHtml(b.author)}</div>` : ''}
                  ${b.categoryPath ? `<div><span class="lib-book-cat-tag" title="${escapeHtml(b.categoryPath)}">${escapeHtml(b.categoryPath)}</span></div>` : ''}
                  ${pct > 0 ? `<div class="lib-book-sub">${pct}% lido</div>` : ''}
                </div>
              </article>
            `;
          }).join('')}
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

    shelfScrollEl.innerHTML = `${subgroupsStripHtml}${booksHtml}${loadMoreHtml}`;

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
      renderTabsBar();
      renderGroupTreeSidebar();
      await loadBooks({ append: false, resetScroll: !keepScroll });
    } catch (err) {
      appLogger.error('LIBRARY', 'Erro ao atualizar resumo da biblioteca', err);
      onToast((err && err.message) || 'Falha ao ler biblioteca.');
    }
  }

  // ==========================================================================
  // ABERTURA DO LEITOR DE PDF / EPUB
  // ==========================================================================

  function openBookInReader(book) {
    if (!book || !book.path || !readerViewEl || !organizerViewEl) return;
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
        onToast(nextFav ? 'Adicionado aos favoritos.' : 'Removido dos favoritos.');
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
  // DIÁLOGO: IMPORTAR BACKUP MOON+ READER (.zip / .mrpro)
  // ==========================================================================

  async function openImportMoonDialog() {
    if (!dialogHostEl) return;
    let roots = [];
    let dirData = null;
    let replaceExisting = false;
    let busy = false;
    let statusMsg = '';

    async function loadDir(targetPath = '') {
      busy = true;
      renderDialog();
      try {
        if (!roots.length) roots = await getLibraryStorageRoots();
        const startPath = targetPath || (roots[0] && roots[0].path) || '/storage/emulated/0';
        dirData = await listLibraryDirectory(startPath, 'backup');
        statusMsg = '';
      } catch (err) {
        statusMsg = (err && err.message) || 'Não foi possível abrir esta pasta.';
      } finally {
        busy = false;
        if (!destroyed && dialogHostEl.children.length) renderDialog();
      }
    }

    async function runImport(zipPath) {
      busy = true;
      statusMsg = 'Importando catálogo, grupos, subgrupos, fixados e progresso (ignorando notas/marcações)...';
      renderDialog();
      try {
        const res = await importMoonReaderBackup(zipPath, { replaceExisting });
        if (destroyed) return;
        closeDialog();
        onToast(
          `Importado: ${res.importedBooks} livros (${res.pdfCount} PDF • ${res.epubCount} EPUB), ` +
          `${res.groupsCount} grupos/subgrupos e ${res.pinnedCount} fixados.`
        );
        state.categoryPath = '';
        state.tab = 'all';
        await refreshAll({ keepScroll: false, forceSummary: true });
      } catch (err) {
        busy = false;
        statusMsg = `Erro: ${(err && err.message) || 'Falha ao importar backup.'}`;
        renderDialog();
      }
    }

    function renderDialog() {
      const curPath = (dirData && dirData.currentPath) || '';
      const parentPath = (dirData && dirData.parentPath) || '';
      const dirs = (dirData && dirData.directories) || [];
      const files = (dirData && dirData.files) || [];

      dialogHostEl.innerHTML = `
        <div class="lib-dialog-backdrop" id="lib-dlg-bg">
          <div class="lib-dialog-sheet">
            <div class="lib-dialog-head">
              <h3 class="lib-dialog-title">Importar Backup do Moon+ Reader (.zip)</h3>
              <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-dlg-close" aria-label="Fechar">
                ${renderUiIcon('close', { size: 15 })}
              </button>
            </div>
            <div class="lib-dialog-body">
              <p style="margin:0;font-size:13.2px;line-height:1.48;color:var(--text-muted);">
                Selecione o arquivo de backup (<code>.zip</code> ou <code>.mrpro</code>). O aplicativo lê em modo <strong>somente leitura</strong> e importa grupos, subgrupos, ordenação, fixados, favoritos e progresso — <strong>sem importar notas nem marcações</strong>.
              </p>

              <label style="display:flex;align-items:center;gap:8px;font-size:13.2px;cursor:pointer;">
                <input type="checkbox" id="lib-imp-replace" ${replaceExisting ? 'checked' : ''} ${busy ? 'disabled' : ''} />
                <span>Substituir o catálogo atual (desmarcado = mesclar/atualizar)</span>
              </label>

              ${statusMsg ? `<div class="lib-fs-path" style="color:var(--accent);font-weight:700;">${escapeHtml(statusMsg)}</div>` : ''}

              <div class="lib-toolbar-row">
                ${roots.map((r) => `
                  <button type="button" class="lib-btn lib-btn--sm" data-imp-root="${escapeHtml(r.path)}" ${busy ? 'disabled' : ''}>
                    ${escapeHtml(r.name)}
                  </button>
                `).join('')}
                ${parentPath && parentPath !== curPath ? `
                  <button type="button" class="lib-btn lib-btn--sm" id="lib-imp-up" ${busy ? 'disabled' : ''}>&uarr; Subir</button>
                ` : ''}
              </div>

              ${curPath ? `<div class="lib-fs-path">${escapeHtml(curPath)}</div>` : ''}

              <div class="lib-fs-list">
                ${dirs.map((d) => `
                  <button type="button" class="lib-fs-item" data-imp-dir="${escapeHtml(d.path)}" ${busy ? 'disabled' : ''}>
                    <span>&#128193; ${escapeHtml(d.name)}</span>
                    <span style="color:var(--text-muted);font-size:12px;">Abrir &rsaquo;</span>
                  </button>
                `).join('')}
                ${files.map((f) => `
                  <div class="lib-fs-item">
                    <div style="min-width:0;flex:1;">
                      <div style="font-weight:700;font-size:13.5px;word-break:break-word;">&#128230; ${escapeHtml(f.name)}</div>
                      <div style="font-size:11.8px;color:var(--text-muted);">${formatBytes(f.sizeBytes)}</div>
                    </div>
                    <button type="button" class="lib-btn lib-btn--primary lib-btn--sm" data-imp-file="${escapeHtml(f.path)}" ${busy ? 'disabled' : ''}>Importar</button>
                  </div>
                `).join('')}
                ${!busy && !dirs.length && !files.length ? '<p style="font-size:13px;color:var(--text-muted);margin:6px 0;">Nenhum arquivo .zip ou .mrpro nesta pasta.</p>' : ''}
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
      dialogHostEl.querySelector('#lib-imp-replace')?.addEventListener('change', (ev) => {
        replaceExisting = Boolean(ev.target.checked);
      });
      dialogHostEl.querySelectorAll('[data-imp-root]').forEach((btn) => {
        btn.addEventListener('click', () => loadDir(btn.getAttribute('data-imp-root')));
      });
      dialogHostEl.querySelector('#lib-imp-up')?.addEventListener('click', () => {
        if (parentPath) loadDir(parentPath);
      });
      dialogHostEl.querySelectorAll('[data-imp-dir]').forEach((btn) => {
        btn.addEventListener('click', () => loadDir(btn.getAttribute('data-imp-dir')));
      });
      dialogHostEl.querySelectorAll('[data-imp-file]').forEach((btn) => {
        btn.addEventListener('click', () => runImport(btn.getAttribute('data-imp-file')));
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
      statusMsg = 'Escaneando PDFs e EPUBs em modo somente leitura...';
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
              <h3 class="lib-dialog-title">Pastas e Livros (PDF &amp; EPUB)</h3>
              <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-dlg-close" aria-label="Fechar">
                ${renderUiIcon('close', { size: 15 })}
              </button>
            </div>
            <div class="lib-dialog-body">
              <div class="lib-field">
                <label class="lib-field-label" for="lib-scan-cat">Grupo destino opcional (ex.: Teologia/Sistemática)</label>
                <input type="text" class="lib-search-input" id="lib-scan-cat" value="${escapeHtml(defaultCategory)}" placeholder="Deixe vazio para usar o nome das subpastas" ${busy ? 'disabled' : ''} />
              </div>

              <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
                <input type="checkbox" id="lib-scan-rec" ${recursive ? 'checked' : ''} ${busy ? 'disabled' : ''} />
                <span>Incluir subpastas</span>
              </label>
              <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
                <input type="checkbox" id="lib-scan-subgrp" ${deriveSubgroups ? 'checked' : ''} ${busy ? 'disabled' : ''} />
                <span>Criar grupos/subgrupos automaticamente pelas subpastas</span>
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
        if (!window.confirm('Limpar todo o catálogo importado da Biblioteca? Seus arquivos PDF e EPUB no aparelho NÃO serão apagados.')) {
          return;
        }
        await clearLibraryCatalog();
        state.categoryPath = '';
        state.tab = 'all';
        closeDialog();
        onToast('Catálogo da biblioteca limpo (arquivos originais preservados).');
        await refreshAll({ keepScroll: false, forceSummary: true });
      });
    }

    renderDialog();
    await loadDir('');
  }

  // ==========================================================================
  // DIÁLOGOS: GERENCIAR GRUPOS/SUBGRUPOS E EDITAR LIVRO
  // ==========================================================================

  function openCreateGroupDialog(parentPrefix = '') {
    if (!dialogHostEl) return;
    const prefix = parentPrefix ? `${parentPrefix}/` : '';
    dialogHostEl.innerHTML = `
      <div class="lib-dialog-backdrop" id="lib-dlg-bg">
        <div class="lib-dialog-sheet" style="max-width:440px;">
          <div class="lib-dialog-head">
            <h3 class="lib-dialog-title">${parentPrefix ? 'Novo Subgrupo' : 'Novo Grupo / Subgrupo'}</h3>
            <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-dlg-close" aria-label="Fechar">
              ${renderUiIcon('close', { size: 15 })}
            </button>
          </div>
          <form class="lib-dialog-body" id="lib-new-grp-form">
            <div class="lib-field">
              <label class="lib-field-label" for="lib-new-grp-inp">Caminho do grupo (use "/" para subgrupos)</label>
              <input
                type="text"
                class="lib-search-input"
                id="lib-new-grp-inp"
                value="${escapeHtml(prefix)}"
                placeholder="Ex.: Lições/Adultos ou Teologia/Sistemática"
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
        for (const c of splitGroupBreadcrumbs(res.path)) state.expandedGroups.add(c.path);
        state.categoryPath = res.path;
        onToast(`Grupo "${res.path}" criado.`);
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
            <h3 class="lib-dialog-title">Gerenciar Grupo</h3>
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
              <span style="font-size:12.5px;color:var(--text-muted);">Excluir o grupo mantém os livros em "Sem grupo".</span>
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
        }
        onToast(`Grupo atualizado para "${res.newPath}".`);
        await refreshAll({ keepScroll: true, forceSummary: true });
      }
    });

    dialogHostEl.querySelector('#lib-grp-del-btn')?.addEventListener('click', async () => {
      if (!window.confirm(`Excluir o grupo "${groupPath}" e seus subgrupos? Os arquivos dos livros não serão apagados.`)) {
        return;
      }
      await deleteLibraryGroup(groupPath);
      if (state.categoryPath === groupPath || state.categoryPath.startsWith(`${groupPath}/`)) {
        state.categoryPath = '';
      }
      closeDialog();
      onToast('Grupo removido.');
      await refreshAll({ keepScroll: false, forceSummary: true });
    });
  }

  function openEditBookDialog(book, onSavedCallback = null) {
    if (!dialogHostEl || !book) return;
    const allGroups = (state.summary && Array.isArray(state.summary.groups)) ? state.summary.groups : [];

    dialogHostEl.innerHTML = `
      <div class="lib-dialog-backdrop" id="lib-dlg-bg">
        <div class="lib-dialog-sheet" style="max-width:500px;">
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

            <div class="lib-field">
              <label class="lib-field-label" for="lib-eb-cat">Grupo / Subgrupo (separe com "/")</label>
              <input
                type="text"
                class="lib-search-input"
                id="lib-eb-cat"
                list="lib-eb-cat-list"
                value="${escapeHtml(book.categoryPath || '')}"
                placeholder="Ex.: Lições/Adultos ou Teologia/Sistemática"
              />
              <datalist id="lib-eb-cat-list">
                ${allGroups.map((g) => `<option value="${escapeHtml(g.path)}"></option>`).join('')}
              </datalist>
            </div>

            <div class="lib-toolbar-row">
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:13.5px;cursor:pointer;">
                <input type="checkbox" id="lib-eb-fav" ${book.isFavorite ? 'checked' : ''} />
                <span>Favorito &#9733;</span>
              </label>
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:13.5px;cursor:pointer;">
                <input type="checkbox" id="lib-eb-pin" ${book.isPinned ? 'checked' : ''} />
                <span>Fixar no topo &#128204;</span>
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
      const categoryPath = (dialogHostEl.querySelector('#lib-eb-cat')?.value || '').trim();
      const isFavorite = Boolean(dialogHostEl.querySelector('#lib-eb-fav')?.checked);
      const isPinned = Boolean(dialogHostEl.querySelector('#lib-eb-pin')?.checked);

      await updateLibraryBookMeta(book.id, {
        title: title || book.title,
        author,
        categoryPath,
        isFavorite,
        isPinned
      });
      closeDialog();
      if (typeof onSavedCallback === 'function') {
        onSavedCallback({ title: title || book.title, author, categoryPath, isFavorite, isPinned });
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
  // EVENTOS DO ORGANIZADOR
  // ==========================================================================

  overlay.querySelector('#lib-btn-sidebar')?.addEventListener('click', () => {
    state.sidebarOpen = !state.sidebarOpen;
    sidebarEl?.classList.toggle('is-collapsed', !state.sidebarOpen);
  });

  overlay.querySelector('#lib-btn-import-moon')?.addEventListener('click', openImportMoonDialog);
  overlay.querySelector('#lib-btn-add-folder')?.addEventListener('click', openFoldersAndAddDialog);
  overlay.querySelector('#lib-btn-new-group')?.addEventListener('click', () => {
    openCreateGroupDialog(state.categoryPath || '');
  });

  viewModeBtnEl?.addEventListener('click', () => {
    state.viewMode = state.viewMode === 'list' ? 'grid' : 'list';
    updateLibraryPrefs({ viewMode: state.viewMode });
    persistState();
    viewModeBtnEl.textContent = state.viewMode === 'list' ? 'Grade' : 'Lista';
    renderShelfContent({ preserveScrollTop: shelfScrollEl ? shelfScrollEl.scrollTop : 0 });
  });

  searchInpEl?.addEventListener('input', () => {
    state.query = searchInpEl.value || '';
    persistState({ scrollTop: 0 });
    if (searchDebounce) window.clearTimeout(searchDebounce);
    searchDebounce = window.setTimeout(() => {
      loadBooks({ append: false, resetScroll: true });
    }, 180);
  });

  fmtSelectEl?.addEventListener('change', () => {
    state.format = fmtSelectEl.value || 'all';
    updateLibraryPrefs({ formatFilter: state.format });
    persistState({ scrollTop: 0 });
    loadBooks({ append: false, resetScroll: true });
  });

  sortSelectEl?.addEventListener('change', () => {
    state.sortBy = sortSelectEl.value || 'shelf';
    updateLibraryPrefs({ sortBy: state.sortBy });
    persistState({ scrollTop: 0 });
    loadBooks({ append: false, resetScroll: true });
  });

  tabsBarEl?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-lib-tab]');
    if (!btn) return;
    const nextTab = btn.getAttribute('data-lib-tab') || 'all';
    if (nextTab === state.tab) return;
    state.tab = nextTab;
    if (nextTab === 'uncategorized') state.categoryPath = '';
    persistState({ scrollTop: 0 });
    renderTabsBar();
    renderGroupTreeSidebar();
    loadBooks({ append: false, resetScroll: true });
  });

  treeScrollEl?.addEventListener('click', (ev) => {
    const toggleBtn = ev.target.closest('[data-tree-toggle]');
    if (toggleBtn) {
      const gp = toggleBtn.getAttribute('data-tree-toggle') || '';
      if (gp) {
        if (state.expandedGroups.has(gp)) state.expandedGroups.delete(gp);
        else state.expandedGroups.add(gp);
        renderGroupTreeSidebar();
      }
      return;
    }

    const manageBtn = ev.target.closest('[data-tree-manage]');
    if (manageBtn) {
      const gp = manageBtn.getAttribute('data-tree-manage') || '';
      if (gp) openManageGroupDialog(gp);
      return;
    }

    const uncatBtn = ev.target.closest('[data-tree-uncat]');
    if (uncatBtn) {
      state.tab = 'uncategorized';
      state.categoryPath = '';
      if (window.innerWidth <= 660) {
        state.sidebarOpen = false;
        sidebarEl?.classList.add('is-collapsed');
      }
      persistState({ scrollTop: 0 });
      renderTabsBar();
      renderGroupTreeSidebar();
      loadBooks({ append: false, resetScroll: true });
      return;
    }

    const catBtn = ev.target.closest('[data-tree-cat]');
    if (catBtn) {
      const gp = catBtn.getAttribute('data-tree-cat') || '';
      state.categoryPath = gp;
      if (state.tab === 'uncategorized') state.tab = 'all';
      if (gp) {
        for (const c of splitGroupBreadcrumbs(gp)) state.expandedGroups.add(c.path);
      }
      if (window.innerWidth <= 660) {
        state.sidebarOpen = false;
        sidebarEl?.classList.add('is-collapsed');
      }
      persistState({ scrollTop: 0 });
      renderTabsBar();
      renderGroupTreeSidebar();
      loadBooks({ append: false, resetScroll: true });
    }
  });

  shelfScrollEl?.addEventListener('click', (ev) => {
    const subBtn = ev.target.closest('[data-open-subgroup]');
    if (subBtn) {
      const gp = subBtn.getAttribute('data-open-subgroup') || '';
      if (gp) {
        state.categoryPath = gp;
        for (const c of splitGroupBreadcrumbs(gp)) state.expandedGroups.add(c.path);
        persistState({ scrollTop: 0 });
        renderGroupTreeSidebar();
        loadBooks({ append: false, resetScroll: true });
      }
      return;
    }

    const editBtn = ev.target.closest('[data-edit-book-idx]');
    if (editBtn) {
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

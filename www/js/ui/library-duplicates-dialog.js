/**
 * Diálogo de verificação e comparação lado a lado de livros duplicados na Biblioteca.
 * - Ordem de verificação:
 *   1) Tamanhos exatamente iguais em bytes (`bySize`)
 *   2) Nomes iguais por título ou nome de arquivo (`byName`)
 * - Exibe capas, metadados, pasta, tamanho e progresso lado a lado para decidir
 *   ocultar exemplares da biblioteca sem apagar os arquivos originais do aparelho.
 * - Inclui aba "Ocultos" para restaurar livros ocultados a qualquer momento.
 */

import {
  findDuplicateLibraryBooks,
  setLibraryBookHidden,
  listHiddenLibraryBooks,
  getBookCoverDataUrl,
  formatLibraryPubYear
} from '../formats/library-service.js';
import { renderUiIcon } from './ui-icons.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num <= 0) return '0 B';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  if (num < 1024 * 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(2)} MB`;
  return `${(num / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatExactBytes(bytes) {
  const num = Math.max(0, Math.trunc(Number(bytes) || 0));
  try {
    return `${num.toLocaleString('pt-BR')} bytes`;
  } catch (err) {
    return `${num} bytes`;
  }
}

function shortFolderLabel(path) {
  const clean = String(path || '').trim();
  if (!clean) return 'Raiz';
  const stripped = clean
    .replace(/^\/storage\/[^/]+\//i, '')
    .replace(/^\/sdcard\//i, '');
  return stripped || clean;
}

function ensureDuplicatesStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('lib-duplicates-dialog-styles')) return;

  const st = document.createElement('style');
  st.id = 'lib-duplicates-dialog-styles';
  st.textContent = `
    .lib-dup-sheet {
      max-width: 820px !important;
      width: min(96vw, 820px) !important;
      max-height: min(90dvh, 780px) !important;
      display: flex;
      flex-direction: column;
    }
    .lib-dup-body {
      display: flex;
      flex-direction: column;
      gap: 10px;
      flex: 1 1 auto;
      min-height: 0;
      overflow: hidden;
    }
    .lib-dup-tabs {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      flex-shrink: 0;
    }
    .lib-dup-summary-note {
      font-size: 12.4px;
      line-height: 1.4;
      color: var(--text-muted, #5a616a);
      flex-shrink: 0;
    }
    .lib-dup-scroll {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding-right: 2px;
      -webkit-overflow-scrolling: touch;
    }
    .lib-dup-group {
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      border-radius: 10px;
      background: var(--bg-surface, #fbf9f4);
      overflow: hidden;
    }
    .lib-dup-group-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 8px 11px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-app, #f5f1e8);
      font-size: 12.6px;
      font-weight: 700;
    }
    .lib-dup-group-sub {
      font-size: 11.6px;
      font-weight: 600;
      color: var(--text-muted, #5a616a);
    }
    .lib-dup-compare-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
      padding: 10px;
    }
    @media (max-width: 440px) {
      .lib-dup-compare-grid {
        gap: 7px;
        padding: 8px;
      }
    }
    .lib-dup-card {
      min-width: 0;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-radius: 9px;
      background: var(--bg-app, #f5f1e8);
      padding: 9px;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .lib-dup-card.is-recommended {
      border-color: rgba(39, 76, 119, 0.42);
      background: var(--bg-surface, #fbf9f4);
    }
    .lib-dup-card-top {
      display: flex;
      gap: 9px;
      align-items: flex-start;
      min-width: 0;
    }
    .lib-dup-cover {
      width: 64px;
      height: 92px;
      flex-shrink: 0;
      border-radius: 6px;
      overflow: hidden;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-surface, #fbf9f4);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .lib-dup-cover img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .lib-dup-cover-ph {
      padding: 4px;
      text-align: center;
      font-size: 10px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
      text-transform: uppercase;
      word-break: break-word;
    }
    .lib-dup-head-info {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .lib-dup-title {
      font-size: 13.4px;
      font-weight: 700;
      line-height: 1.3;
      color: var(--text-main, #1f2328);
      word-break: break-word;
    }
    .lib-dup-fname {
      font-size: 11.4px;
      color: var(--text-muted, #5a616a);
      word-break: break-all;
      line-height: 1.3;
    }
    .lib-dup-badges {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      margin-top: 2px;
    }
    .lib-dup-badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 6px;
      border-radius: 5px;
      font-size: 10.6px;
      font-weight: 700;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.15));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
    }
    .lib-dup-badge--rec {
      border-color: rgba(39, 76, 119, 0.4);
      background: var(--accent-soft, rgba(39, 76, 119, 0.12));
      color: var(--accent, #274c77);
    }
    .lib-dup-badge--warn {
      border-color: rgba(185, 28, 28, 0.4);
      background: rgba(185, 28, 28, 0.1);
      color: #b91c1c;
    }
    .lib-dup-meta-list {
      display: flex;
      flex-direction: column;
      gap: 3px;
      font-size: 11.8px;
      line-height: 1.35;
      color: var(--text-main, #1f2328);
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.1));
      padding-top: 6px;
    }
    .lib-dup-meta-row {
      word-break: break-word;
    }
    .lib-dup-meta-lbl {
      font-weight: 700;
      color: var(--text-muted, #5a616a);
    }
    .lib-dup-card-actions {
      margin-top: auto;
      padding-top: 6px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.1));
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
    }
    .lib-dup-hidden-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .lib-dup-hidden-row {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 10px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-radius: 9px;
      background: var(--bg-surface, #fbf9f4);
    }
    .lib-dup-hidden-row .lib-dup-cover {
      width: 44px;
      height: 62px;
    }
  `;
  document.head.appendChild(st);
}

export async function openDuplicatesLibraryDialog({
  dialogHostEl,
  isDestroyed = () => false,
  onClose = () => {},
  onOpenBook = null,
  onCatalogChanged = async () => {},
  onToast = () => {}
} = {}) {
  if (!dialogHostEl) return;
  ensureDuplicatesStyles();

  let activeTab = 'size'; // 'size' | 'name' | 'hidden'
  let loading = true;
  let errorMsg = '';
  let totalChecked = 0;
  let bySizeGroups = [];
  let byNameGroups = [];
  let hiddenBooks = [];
  let hiddenCount = 0;
  let hiddenLoaded = false;
  let busyBookId = 0;
  let dirty = false;
  let coverObserver = null;
  let closed = false;

  const bookById = new Map();

  function disconnectCovers() {
    if (coverObserver) {
      try { coverObserver.disconnect(); } catch (err) { /* noop */ }
      coverObserver = null;
    }
  }

  function finishClose() {
    if (closed) return;
    closed = true;
    disconnectCovers();
    onClose();
    if (dirty) {
      onCatalogChanged();
    }
  }

  function indexBooksMap() {
    bookById.clear();
    for (const g of bySizeGroups) {
      for (const b of (g.books || [])) bookById.set(Number(b.id), b);
    }
    for (const g of byNameGroups) {
      for (const b of (g.books || [])) bookById.set(Number(b.id), b);
    }
    for (const b of hiddenBooks) {
      bookById.set(Number(b.id), b);
    }
  }

  function hydrateLazyCovers() {
    disconnectCovers();
    const scrollEl = dialogHostEl.querySelector('#lib-dup-scroll');
    if (!scrollEl) return;
    const slots = Array.from(scrollEl.querySelectorAll('[data-dup-cover-id]'));
    if (!slots.length) return;

    const loadSlot = (el) => {
      if (!el || el.dataset.coverReq === '1') return;
      el.dataset.coverReq = '1';
      const bid = Number(el.getAttribute('data-dup-cover-id'));
      const book = bookById.get(bid);
      if (!book) return;

      getBookCoverDataUrl(book, { maxWidth: 160 }).then((dataUrl) => {
        if (closed || isDestroyed() || !dataUrl || !el.isConnected) return;
        el.innerHTML = `<img src="${dataUrl}" loading="lazy" decoding="async" alt="${escapeHtml(book.title || book.fileName || 'Capa')}" />`;
      });
    };

    if (typeof IntersectionObserver !== 'undefined') {
      coverObserver = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            loadSlot(entry.target);
            coverObserver?.unobserve(entry.target);
          }
        }
      }, { root: scrollEl, rootMargin: '180px 0px' });
      for (const el of slots) coverObserver.observe(el);
    } else {
      for (const el of slots.slice(0, 24)) loadSlot(el);
    }
  }

  function buildBookCompareCardHtml(b, idxInGroup, matchType) {
    const pct = Math.max(0, Math.min(100, Math.round(Number(b.progressPct) || 0)));
    const yearTxt = formatLibraryPubYear(b.pubYear);
    const isBusy = busyBookId === Number(b.id);
    const isRec = idxInGroup === 0;

    const badges = [];
    if (isRec) badges.push('<span class="lib-dup-badge lib-dup-badge--rec">Sugestão: manter</span>');
    if (b.format) badges.push(`<span class="lib-dup-badge">${escapeHtml(String(b.format).toUpperCase())}</span>`);
    if (b.isFavorite) badges.push('<span class="lib-dup-badge">Favorito ★</span>');
    if (b.isPinned) badges.push('<span class="lib-dup-badge">Fixado</span>');
    if (b.metaSource === 'human') badges.push('<span class="lib-dup-badge">Humano</span>');
    else if (b.metaSource === 'ai') badges.push('<span class="lib-dup-badge">IA</span>');
    if (b.exists === false) badges.push('<span class="lib-dup-badge lib-dup-badge--warn">Arquivo ausente</span>');

    const progressLine = pct > 0
      ? `${pct}%${b.totalPages > 0 ? ` (pág. ${(Number(b.currentPage) || 0) + 1}/${b.totalPages})` : ''}`
      : 'Não iniciado';

    const sizeDetail = matchType === 'size'
      ? `${formatBytes(b.fileSize)} (${formatExactBytes(b.fileSize)})`
      : (Number(b.fileSize) > 0 ? formatBytes(b.fileSize) : 'Desconhecido');

    const metaRows = [
      ['Tamanho', sizeDetail],
      b.author ? ['Autor', b.author] : null,
      b.bookGenre ? ['Gênero', b.bookGenre] : null,
      b.publisher ? ['Editora', b.publisher] : null,
      yearTxt ? ['Ano', yearTxt] : null,
      b.categoryPath ? ['Pessoal', b.categoryPath] : null,
      ['Leitura', progressLine],
      ['Pasta', shortFolderLabel(b.folderPath || b.path)]
    ].filter(Boolean);

    return `
      <article class="lib-dup-card${isRec ? ' is-recommended' : ''}">
        <div class="lib-dup-card-top">
          <div class="lib-dup-cover" data-dup-cover-id="${b.id}">
            <span class="lib-dup-cover-ph">${escapeHtml((b.format || 'LIVRO').toUpperCase())}</span>
          </div>
          <div class="lib-dup-head-info">
            <div class="lib-dup-title">${escapeHtml(b.title || b.fileName)}</div>
            <div class="lib-dup-fname">${escapeHtml(b.fileName || '')}</div>
            <div class="lib-dup-badges">${badges.join('')}</div>
          </div>
        </div>

        <div class="lib-dup-meta-list">
          ${metaRows.map(([lbl, val]) => (
            `<div class="lib-dup-meta-row"><span class="lib-dup-meta-lbl">${escapeHtml(lbl)}:</span> ${escapeHtml(val)}</div>`
          )).join('')}
        </div>

        <div class="lib-dup-card-actions">
          ${typeof onOpenBook === 'function' ? `
            <button type="button" class="lib-btn lib-btn--sm" data-dup-open-id="${b.id}" ${isBusy || b.exists === false ? 'disabled' : ''}>
              Abrir
            </button>
          ` : '<span></span>'}
          <button type="button" class="lib-btn lib-btn--danger lib-btn--sm" data-dup-hide-id="${b.id}" ${isBusy ? 'disabled' : ''}>
            ${isBusy ? 'Ocultando...' : 'Ocultar da biblioteca'}
          </button>
        </div>
      </article>
    `;
  }

  function buildBodyContentHtml() {
    if (loading) {
      return '<div class="lib-empty-card"><p>Analisando tamanhos exatos e nomes dos livros da biblioteca...</p></div>';
    }
    if (errorMsg) {
      return `<div class="lib-empty-card"><p style="color:#b91c1c;font-weight:600;">${escapeHtml(errorMsg)}</p></div>`;
    }

    if (activeTab === 'hidden') {
      if (!hiddenBooks.length) {
        return '<div class="lib-empty-card"><p>Nenhum livro ocultado na biblioteca.</p></div>';
      }
      return `
        <div class="lib-dup-hidden-list">
          ${hiddenBooks.map((b) => {
            const isBusy = busyBookId === Number(b.id);
            const infoBits = [
              (b.format || '').toUpperCase(),
              Number(b.fileSize) > 0 ? formatBytes(b.fileSize) : '',
              b.author || '',
              shortFolderLabel(b.path)
            ].filter(Boolean).join(' • ');
            return `
              <div class="lib-dup-hidden-row">
                <div class="lib-dup-cover" data-dup-cover-id="${b.id}">
                  <span class="lib-dup-cover-ph">${escapeHtml((b.format || '').toUpperCase())}</span>
                </div>
                <div style="flex:1;min-width:0;">
                  <div class="lib-dup-title">${escapeHtml(b.title || b.fileName)}</div>
                  <div class="lib-dup-fname">${escapeHtml(infoBits)}</div>
                </div>
                <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" data-dup-unhide-id="${b.id}" ${isBusy ? 'disabled' : ''}>
                  ${isBusy ? '...' : 'Restaurar'}
                </button>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    const groups = activeTab === 'size' ? bySizeGroups : byNameGroups;
    if (!groups.length) {
      const msg = activeTab === 'size'
        ? 'Nenhum livro com tamanho exatamente igual foi encontrado.'
        : 'Nenhum livro adicional com nome igual foi encontrado.';
      return `<div class="lib-empty-card"><p>${escapeHtml(msg)}</p></div>`;
    }

    return groups.map((grp, gIdx) => {
      const headLeft = activeTab === 'size'
        ? `Grupo ${gIdx + 1} • Tamanho idêntico: ${formatBytes(grp.fileSize)}`
        : `Grupo ${gIdx + 1} • Nome igual: ${grp.name || 'Sem título'}`;
      const headRight = activeTab === 'size'
        ? `${grp.books.length} livros • ${formatExactBytes(grp.fileSize)}`
        : `${grp.books.length} livros`;

      return `
        <section class="lib-dup-group">
          <div class="lib-dup-group-head">
            <span>${escapeHtml(headLeft)}</span>
            <span class="lib-dup-group-sub">${escapeHtml(headRight)}</span>
          </div>
          <div class="lib-dup-compare-grid">
            ${grp.books.map((b, bIdx) => buildBookCompareCardHtml(b, bIdx, activeTab)).join('')}
          </div>
        </section>
      `;
    }).join('');
  }

  function renderDialog({ preserveScrollTop = null } = {}) {
    if (closed || isDestroyed()) return;
    indexBooksMap();

    const prevScroll = typeof preserveScrollTop === 'number'
      ? preserveScrollTop
      : (dialogHostEl.querySelector('#lib-dup-scroll')?.scrollTop || 0);

    const hintText = activeTab === 'size'
      ? `Etapa 1: livros com tamanho exatamente igual em bytes (${totalChecked} analisados). Ocultar remove apenas da Biblioteca — seus arquivos no aparelho nunca são apagados.`
      : (activeTab === 'name'
          ? 'Etapa 2: livros com mesmo título ou nome de arquivo (com tamanhos ou formatos diferentes).'
          : 'Livros ocultados não aparecem na estante nem voltam ao reescanear pastas. Você pode restaurá-los aqui quando quiser.');

    dialogHostEl.innerHTML = `
      <div class="lib-dialog-backdrop" id="lib-dup-bg">
        <div class="lib-dialog-sheet lib-dup-sheet">
          <div class="lib-dialog-head">
            <h3 class="lib-dialog-title">Verificar Livros Duplicados</h3>
            <div style="display:inline-flex;align-items:center;gap:6px;">
              <button type="button" class="lib-btn lib-btn--sm" id="lib-dup-refresh" title="Reverificar duplicados" ${loading ? 'disabled' : ''}>
                ${renderUiIcon('refresh', { size: 14 })}
                <span>Reverificar</span>
              </button>
              <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-dup-close" aria-label="Fechar">
                ${renderUiIcon('close', { size: 15 })}
              </button>
            </div>
          </div>

          <div class="lib-dialog-body lib-dup-body">
            <div class="lib-dup-tabs">
              <button type="button" class="lib-chip${activeTab === 'size' ? ' is-active' : ''}" data-dup-tab="size">
                1. Tamanhos iguais (${bySizeGroups.length})
              </button>
              <button type="button" class="lib-chip${activeTab === 'name' ? ' is-active' : ''}" data-dup-tab="name">
                2. Nomes iguais (${byNameGroups.length})
              </button>
              <button type="button" class="lib-chip${activeTab === 'hidden' ? ' is-active' : ''}" data-dup-tab="hidden">
                Ocultos (${hiddenCount})
              </button>
            </div>

            <div class="lib-dup-summary-note">${escapeHtml(hintText)}</div>

            <div class="lib-dup-scroll" id="lib-dup-scroll">
              ${buildBodyContentHtml()}
            </div>
          </div>
        </div>
      </div>
    `;

    const scrollEl = dialogHostEl.querySelector('#lib-dup-scroll');
    if (scrollEl && prevScroll > 0) {
      scrollEl.scrollTop = prevScroll;
    }

    dialogHostEl.querySelector('#lib-dup-bg')?.addEventListener('click', (ev) => {
      if (ev.target.id === 'lib-dup-bg') finishClose();
    });
    dialogHostEl.querySelector('#lib-dup-close')?.addEventListener('click', finishClose);
    dialogHostEl.querySelector('#lib-dup-refresh')?.addEventListener('click', () => {
      runScan({ autoPickTab: false });
    });

    dialogHostEl.querySelectorAll('[data-dup-tab]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextTab = btn.getAttribute('data-dup-tab') || 'size';
        if (nextTab === activeTab) return;
        activeTab = nextTab;
        if (activeTab === 'hidden' && !hiddenLoaded) {
          await loadHiddenList();
          return;
        }
        renderDialog({ preserveScrollTop: 0 });
      });
    });

    scrollEl?.addEventListener('click', async (ev) => {
      const openBtn = ev.target.closest('[data-dup-open-id]');
      if (openBtn) {
        const bid = Number(openBtn.getAttribute('data-dup-open-id'));
        const book = bookById.get(bid);
        if (book && typeof onOpenBook === 'function') {
          finishClose();
          onOpenBook(book);
        }
        return;
      }

      const hideBtn = ev.target.closest('[data-dup-hide-id]');
      if (hideBtn) {
        const bid = Number(hideBtn.getAttribute('data-dup-hide-id'));
        if (!bid || busyBookId) return;
        await handleHideBook(bid);
        return;
      }

      const unhideBtn = ev.target.closest('[data-dup-unhide-id]');
      if (unhideBtn) {
        const bid = Number(unhideBtn.getAttribute('data-dup-unhide-id'));
        if (!bid || busyBookId) return;
        await handleUnhideBook(bid);
      }
    });

    hydrateLazyCovers();
  }

  async function handleHideBook(bookId) {
    const book = bookById.get(bookId);
    busyBookId = bookId;
    const curScroll = dialogHostEl.querySelector('#lib-dup-scroll')?.scrollTop || 0;
    renderDialog({ preserveScrollTop: curScroll });

    try {
      await setLibraryBookHidden(bookId, true);
      if (closed || isDestroyed()) return;
      dirty = true;
      hiddenCount += 1;
      hiddenLoaded = false;

      const pruneBook = (groups) => groups
        .map((g) => ({
          ...g,
          books: (g.books || []).filter((x) => Number(x.id) !== bookId)
        }))
        .filter((g) => g.books.length >= 2);

      bySizeGroups = pruneBook(bySizeGroups);
      byNameGroups = pruneBook(byNameGroups);

      onToast(`"${(book && book.title) || 'Livro'}" ocultado da biblioteca (arquivo original preservado).`);
    } catch (err) {
      onToast((err && err.message) || 'Falha ao ocultar livro da biblioteca.');
    } finally {
      busyBookId = 0;
      if (!closed && !isDestroyed()) {
        renderDialog({ preserveScrollTop: curScroll });
      }
    }
  }

  async function handleUnhideBook(bookId) {
    const book = bookById.get(bookId);
    busyBookId = bookId;
    const curScroll = dialogHostEl.querySelector('#lib-dup-scroll')?.scrollTop || 0;
    renderDialog({ preserveScrollTop: curScroll });

    try {
      await setLibraryBookHidden(bookId, false);
      if (closed || isDestroyed()) return;
      dirty = true;
      hiddenBooks = hiddenBooks.filter((x) => Number(x.id) !== bookId);
      hiddenCount = Math.max(0, hiddenCount - 1);
      onToast(`"${(book && book.title) || 'Livro'}" restaurado na biblioteca.`);
    } catch (err) {
      onToast((err && err.message) || 'Falha ao restaurar livro.');
    } finally {
      busyBookId = 0;
      if (!closed && !isDestroyed()) {
        renderDialog({ preserveScrollTop: curScroll });
      }
    }
  }

  async function loadHiddenList() {
    loading = true;
    errorMsg = '';
    renderDialog({ preserveScrollTop: 0 });
    try {
      const res = await listHiddenLibraryBooks();
      if (closed || isDestroyed()) return;
      hiddenBooks = Array.isArray(res && res.items) ? res.items : [];
      hiddenCount = hiddenBooks.length;
      hiddenLoaded = true;
    } catch (err) {
      if (closed || isDestroyed()) return;
      errorMsg = (err && err.message) || 'Não foi possível carregar os livros ocultos.';
    } finally {
      loading = false;
      if (!closed && !isDestroyed()) {
        renderDialog({ preserveScrollTop: 0 });
      }
    }
  }

  async function runScan({ autoPickTab = true } = {}) {
    loading = true;
    errorMsg = '';
    hiddenLoaded = false;
    renderDialog({ preserveScrollTop: 0 });

    try {
      const res = await findDuplicateLibraryBooks();
      if (closed || isDestroyed()) return;
      totalChecked = Number(res && res.totalChecked) || 0;
      hiddenCount = Number(res && res.hiddenCount) || 0;
      bySizeGroups = Array.isArray(res && res.bySize) ? res.bySize : [];
      byNameGroups = Array.isArray(res && res.byName) ? res.byName : [];

      if (autoPickTab) {
        if (bySizeGroups.length > 0) activeTab = 'size';
        else if (byNameGroups.length > 0) activeTab = 'name';
        else activeTab = 'size';
      }
    } catch (err) {
      if (closed || isDestroyed()) return;
      errorMsg = (err && err.message) || 'Falha ao verificar livros duplicados.';
    } finally {
      loading = false;
      if (!closed && !isDestroyed()) {
        renderDialog({ preserveScrollTop: 0 });
      }
    }
  }

  await runScan({ autoPickTab: true });
}

// FIM library-duplicates-dialog.js

/**
 * Leitor interno da Biblioteca (v6 — PDF e EPUB em modo somente leitura).
 * - Botões adjacentes e separados na barra superior para:
 *   1. Capítulos / Sumário (PDF Outline / EPUB TOC / Sumário IA / Manual)
 *   2. Marcações (notas pessoais, cores Estudo/Sermão/Dúvida/Citação e Destaques IA)
 * - Delega os painéis de Sumário e Marcações para `library-reader-panels.js`.
 */

import {
  getLibraryPrefs,
  updateLibraryPrefs,
  saveLibraryReadingProgress,
  openPdfBook,
  renderPdfBookPage,
  prefetchPdfBookPage,
  closePdfBook,
  openEpubBook,
  loadEpubChapter,
  searchInEpubBook
} from '../formats/library-service.js';
import {
  getBookToc,
  ensurePdfNativeTocSynced,
  getBookBookmarks
} from '../formats/library-study-service.js';
import {
  findActiveTocIndex,
  renderReaderTocDrawer,
  renderReaderBookmarksDrawer
} from './library-reader-panels.js';
import { renderUiIcon } from './ui-icons.js';

const ICON_BOOKMARK_SVG =
  '<svg class="ui-ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveEffectivePdfMode(prefMode) {
  if (prefMode === 'original' || prefMode === 'sepia' || prefMode === 'night') {
    return prefMode;
  }
  const appTheme = document.documentElement.getAttribute('data-theme') || 'paper';
  if (appTheme === 'dark') return 'night';
  if (appTheme === 'sepia') return 'sepia';
  return 'original';
}

export function mountLibraryReader({
  containerEl,
  book,
  onClose = () => {},
  onProgressSaved = () => {},
  onToggleFavorite = null,
  onTogglePin = null,
  onEditBook = null,
  onToast = () => {}
} = {}) {
  if (!containerEl || !book || !book.path) {
    return { destroy: () => {} };
  }

  const isPdf = String(book.format || '').toLowerCase() === 'pdf';
  let destroyed = false;
  let loadSeq = 0;
  let prefs = getLibraryPrefs();

  // Estado comum do leitor
  let activeDrawer = ''; // '' | 'toc' | 'bookmarks' | 'search' | 'display'
  let bookState = { ...book };

  // Estado de Sumário e Marcações (v6)
  let dbTocItems = [];
  let bookBookmarks = [];
  const studyPanelState = {
    tocFilter: '',
    tocShowAddForm: false,
    bmFilterKind: 'all',
    bmFilterColor: 'all',
    bmEditing: null,
    bmSelectedColor: 'study'
  };

  // Estado PDF
  let pdfPageCount = Math.max(0, Number(book.totalPages) || 0);
  let pdfPageIndex = Math.max(0, Number(book.currentPage) || 0);

  // Estado EPUB
  let epubMeta = null;
  let epubChapterCount = 0;
  let epubChapterIndex = Math.max(0, Number(book.currentChapter) || 0);
  let epubChapterTitle = '';
  let epubSearchQuery = '';
  let epubSearchBusy = false;
  let epubSearchHits = [];

  containerEl.innerHTML = `
    <div class="lib-reader-shell" id="lib-reader-shell">
      <header class="lib-reader-topbar" data-bref-skip="1" data-ai-no-translate="1">
        <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-back" title="Voltar para a estante" aria-label="Voltar para a estante">
          ${renderUiIcon('chevronLeft', { size: 18 })}
        </button>

        <div class="lib-reader-title-wrap">
          <span class="lib-reader-title" id="lib-rd-title">${escapeHtml(bookState.title || bookState.fileName)}</span>
          <span class="lib-reader-sub" id="lib-rd-sub">Abrindo ${isPdf ? 'PDF' : 'EPUB'}...</span>
        </div>

        <div class="lib-reader-actions">
          <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-toc" title="Capítulos / Sumário" aria-label="Capítulos / Sumário">
            ${renderUiIcon('menu', { size: 17 })}
          </button>
          <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-bookmarks" title="Marcações e Anotações" aria-label="Marcações e Anotações">
            ${ICON_BOOKMARK_SVG}
          </button>
          ${!isPdf ? `
            <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-search" title="Buscar no livro" aria-label="Buscar no livro">
              ${renderUiIcon('search', { size: 17 })}
            </button>
          ` : ''}
          <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-display" title="Ajustes de leitura" aria-label="Ajustes de leitura">
            ${renderUiIcon('settings', { size: 17 })}
          </button>
          <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-fav" title="Favorito" aria-label="Favorito">
            <span id="lib-rd-fav-star">${bookState.isFavorite ? '&#9733;' : '&#9734;'}</span>
          </button>
          ${typeof onEditBook === 'function' ? `
            <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-edit" title="Organizar livro (grupo/título)" aria-label="Organizar livro">
              ${renderUiIcon('more', { size: 17 })}
            </button>
          ` : ''}
        </div>
      </header>

      <div class="lib-reader-stage" id="lib-rd-stage">
        <div class="lib-empty-card"><p>Carregando conteúdo...</p></div>
      </div>

      <div id="lib-rd-drawer-host" data-bref-skip="1" data-ai-no-translate="1"></div>

      <footer class="lib-reader-footer" data-bref-skip="1" data-ai-no-translate="1">
        <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-prev" title="${isPdf ? 'Página anterior' : 'Capítulo anterior'}" aria-label="Anterior">
          ${renderUiIcon('chevronLeft', { size: 18 })}
        </button>

        <input
          type="range"
          class="lib-reader-slider"
          id="lib-rd-slider"
          min="1"
          max="1"
          value="1"
          aria-label="Posição de leitura"
        />

        <button type="button" class="lib-reader-pos-btn" id="lib-rd-pos-btn" title="Ir para página/capítulo">1 / 1</button>

        <button type="button" class="lib-btn lib-btn--icon" id="lib-rd-next" title="${isPdf ? 'Próxima página' : 'Próximo capítulo'}" aria-label="Próximo">
          ${renderUiIcon('chevronRight', { size: 18 })}
        </button>
      </footer>
    </div>
  `;

  const titleEl = containerEl.querySelector('#lib-rd-title');
  const subEl = containerEl.querySelector('#lib-rd-sub');
  const stageEl = containerEl.querySelector('#lib-rd-stage');
  const drawerHostEl = containerEl.querySelector('#lib-rd-drawer-host');
  const sliderEl = containerEl.querySelector('#lib-rd-slider');
  const posBtnEl = containerEl.querySelector('#lib-rd-pos-btn');
  const prevBtnEl = containerEl.querySelector('#lib-rd-prev');
  const nextBtnEl = containerEl.querySelector('#lib-rd-next');
  const favStarEl = containerEl.querySelector('#lib-rd-fav-star');

  function getEffectiveTocItems() {
    if (dbTocItems.length > 0) return dbTocItems;
    if (!isPdf && epubMeta && Array.isArray(epubMeta.toc)) {
      return epubMeta.toc.map((t) => ({
        id: 0,
        title: t.label || '',
        level: Number(t.level) || 0,
        pageNumber: 0,
        chapterIndex: Number(t.chapterIndex) || 0,
        fragment: t.fragment || '',
        source: 'native'
      }));
    }
    return [];
  }

  function getActivePdfChapterTitle() {
    if (!isPdf) return '';
    const items = getEffectiveTocItems();
    const idx = findActiveTocIndex(items, { isPdf: true, currentPage: pdfPageIndex + 1 });
    return idx >= 0 && items[idx] ? String(items[idx].title || '') : '';
  }

  async function refreshStudyData({ syncPdfOutline = false } = {}) {
    if (!bookState.id || destroyed) return;
    try {
      const [tocRes, bmRes] = await Promise.all([
        syncPdfOutline && isPdf
          ? ensurePdfNativeTocSynced(bookState.id, bookState.path).then((items) => ({ items }))
          : getBookToc(bookState.id),
        getBookBookmarks(bookState.id)
      ]);
      if (destroyed) return;
      dbTocItems = Array.isArray(tocRes && tocRes.items) ? tocRes.items : [];
      bookBookmarks = Array.isArray(bmRes && bmRes.items) ? bmRes.items : [];
      syncNavControls();
      if (activeDrawer === 'toc' || activeDrawer === 'bookmarks') {
        renderDrawer();
      }
    } catch (err) {
      // ignora em ambiente sem plugin v6
    }
  }

  function syncNavControls() {
    if (isPdf) {
      const total = Math.max(1, pdfPageCount);
      const cur = Math.min(total, pdfPageIndex + 1);
      const pct = total > 1 ? Math.round((pdfPageIndex / (total - 1)) * 100) : 100;
      const chTitle = getActivePdfChapterTitle();
      if (sliderEl) {
        sliderEl.min = '1';
        sliderEl.max = String(total);
        sliderEl.value = String(cur);
      }
      if (posBtnEl) posBtnEl.textContent = `Pág. ${cur} / ${total}`;
      if (subEl) {
        const chPrefix = chTitle ? `${chTitle} • ` : '';
        subEl.textContent = `${chPrefix}Pág. ${cur}/${total} (${pct}%) • Zoom ${Math.round(prefs.pdfZoom * 100)}%`;
      }
      if (prevBtnEl) prevBtnEl.disabled = pdfPageIndex <= 0;
      if (nextBtnEl) nextBtnEl.disabled = pdfPageIndex >= total - 1;
    } else {
      const total = Math.max(1, epubChapterCount);
      const cur = Math.min(total, epubChapterIndex + 1);
      const pct = total > 1 ? Math.round((epubChapterIndex / (total - 1)) * 100) : 100;
      if (sliderEl) {
        sliderEl.min = '1';
        sliderEl.max = String(total);
        sliderEl.value = String(cur);
      }
      if (posBtnEl) posBtnEl.textContent = `Cap. ${cur} / ${total}`;
      if (subEl) {
        const chLabel = epubChapterTitle ? `${epubChapterTitle} • ` : '';
        subEl.textContent = `${chLabel}Cap. ${cur}/${total} (${pct}%)`;
      }
      if (prevBtnEl) prevBtnEl.disabled = epubChapterIndex <= 0;
      if (nextBtnEl) nextBtnEl.disabled = epubChapterIndex >= total - 1;
    }
  }

  function persistProgress() {
    if (!bookState.id) return;
    if (isPdf) {
      const total = Math.max(1, pdfPageCount);
      const pct = total > 1 ? Number(((pdfPageIndex / (total - 1)) * 100).toFixed(1)) : 100;
      saveLibraryReadingProgress(bookState.id, {
        currentPage: pdfPageIndex,
        totalPages: pdfPageCount,
        currentChapter: -1,
        progressPct: pct
      }).then(() => {
        if (!destroyed) {
          onProgressSaved({
            id: bookState.id,
            currentPage: pdfPageIndex,
            totalPages: pdfPageCount,
            progressPct: pct
          });
        }
      });
    } else {
      const total = Math.max(1, epubChapterCount);
      const pct = total > 1 ? Number(((epubChapterIndex / (total - 1)) * 100).toFixed(1)) : 100;
      saveLibraryReadingProgress(bookState.id, {
        currentPage: -1,
        totalPages: 0,
        currentChapter: epubChapterIndex,
        progressPct: pct
      }).then(() => {
        if (!destroyed) {
          onProgressSaved({
            id: bookState.id,
            currentChapter: epubChapterIndex,
            progressPct: pct
          });
        }
      });
    }
  }

  // ==========================================================================
  // RENDERIZAÇÃO PDF
  // ==========================================================================

  async function renderPdfPageAt(targetIdx) {
    if (destroyed || !stageEl) return;
    const total = Math.max(1, pdfPageCount);
    pdfPageIndex = Math.max(0, Math.min(total - 1, Math.trunc(Number(targetIdx) || 0)));
    syncNavControls();

    const seq = ++loadSeq;
    const baseW = Math.max(360, stageEl.clientWidth || window.innerWidth || 860);
    const renderW = Math.min(2200, Math.max(680, Math.round(baseW * prefs.pdfZoom * 1.45)));
    const effMode = resolveEffectivePdfMode(prefs.pdfVisualMode);

    stageEl.innerHTML = '<div class="lib-empty-card"><p>Renderizando página...</p></div>';

    try {
      const res = await renderPdfBookPage(bookState.path, pdfPageIndex, {
        maxWidth: renderW,
        quality: prefs.pdfQuality || 85
      });
      if (destroyed || seq !== loadSeq) return;
      if (res && Number(res.pageCount) > 0) pdfPageCount = Number(res.pageCount);

      stageEl.innerHTML = `
        <div class="lib-pdf-stage">
          <div class="lib-pdf-page-frame" data-pdf-mode="${effMode}" style="width:${Math.round(prefs.pdfZoom * 100)}%;">
            <img
              class="lib-pdf-page-img"
              src="${res.dataUrl}"
              alt="Página ${pdfPageIndex + 1} de ${pdfPageCount}"
            />
          </div>
        </div>
      `;
      stageEl.scrollTop = 0;
      syncNavControls();
      persistProgress();
      if (activeDrawer === 'toc' || activeDrawer === 'bookmarks') renderDrawer();

      if (pdfPageIndex + 1 < pdfPageCount) {
        prefetchPdfBookPage(bookState.path, pdfPageIndex + 1, { maxWidth: renderW, quality: prefs.pdfQuality || 85 });
      }
      if (pdfPageIndex - 1 >= 0) {
        prefetchPdfBookPage(bookState.path, pdfPageIndex - 1, { maxWidth: renderW, quality: prefs.pdfQuality || 85 });
      }
    } catch (err) {
      if (destroyed || seq !== loadSeq) return;
      stageEl.innerHTML = `
        <div class="lib-empty-card">
          <h3>Não foi possível abrir esta página</h3>
          <p>${escapeHtml((err && err.message) || 'Verifique se o arquivo continua no cartão SD ou memória interna.')}</p>
        </div>
      `;
    }
  }

  async function initPdfReader() {
    try {
      const info = await openPdfBook(bookState.path);
      if (destroyed) return;
      pdfPageCount = Number(info && info.pageCount) || 0;
      if (pdfPageCount <= 0) {
        stageEl.innerHTML = '<div class="lib-empty-card"><h3>PDF vazio ou protegido</h3><p>Este arquivo não possui páginas legíveis.</p></div>';
        return;
      }
      pdfPageIndex = Math.max(0, Math.min(pdfPageCount - 1, pdfPageIndex));
      await renderPdfPageAt(pdfPageIndex);
      refreshStudyData({ syncPdfOutline: true });
    } catch (err) {
      if (destroyed) return;
      stageEl.innerHTML = `
        <div class="lib-empty-card">
          <h3>Arquivo PDF indisponível</h3>
          <p>${escapeHtml((err && err.message) || 'Não foi possível ler o PDF neste caminho.')}</p>
          <p style="font-size:12px;word-break:break-all;">${escapeHtml(bookState.path)}</p>
        </div>
      `;
    }
  }

  // ==========================================================================
  // RENDERIZAÇÃO EPUB
  // ==========================================================================

  function applyEpubVisualPrefs() {
    const art = stageEl && stageEl.querySelector('#lib-epub-article');
    if (!art) return;
    art.style.setProperty('--lib-epub-size', `${prefs.epubFontSize}px`);
    art.style.setProperty('--lib-epub-lh', String(prefs.epubLineHeight));
    art.style.setProperty(
      '--lib-epub-font',
      prefs.epubFontFamily === 'sans' ? 'var(--font-sans, system-ui, sans-serif)' : 'var(--font-serif, Georgia, serif)'
    );
    art.style.setProperty('--lib-epub-align', prefs.epubJustify ? 'justify' : 'left');
  }

  async function renderEpubChapterAt(targetIdx, fragmentId = '') {
    if (destroyed || !stageEl) return;
    const total = Math.max(1, epubChapterCount);
    epubChapterIndex = Math.max(0, Math.min(total - 1, Math.trunc(Number(targetIdx) || 0)));
    syncNavControls();

    const seq = ++loadSeq;
    stageEl.innerHTML = '<div class="lib-empty-card"><p>Carregando capítulo...</p></div>';

    try {
      const ch = await loadEpubChapter(bookState.path, epubChapterIndex);
      if (destroyed || seq !== loadSeq) return;

      epubChapterTitle = (ch && ch.title) || `Capítulo ${epubChapterIndex + 1}`;
      epubChapterCount = Number(ch && ch.chapterCount) || epubChapterCount;

      stageEl.innerHTML = `
        <div class="lib-epub-stage">
          <article class="lib-epub-article" id="lib-epub-article">
            ${(ch && ch.html) || '<p>(Capítulo sem texto visível)</p>'}
          </article>
        </div>
      `;

      applyEpubVisualPrefs();
      syncNavControls();
      persistProgress();

      const artEl = stageEl.querySelector('#lib-epub-article');
      if (artEl) {
        artEl.addEventListener('click', (ev) => {
          const link = ev.target.closest('a[data-epub-chapter]');
          if (!link) return;
          ev.preventDefault();
          const chIdx = Number(link.getAttribute('data-epub-chapter'));
          const frag = link.getAttribute('data-epub-frag') || '';
          if (Number.isFinite(chIdx) && chIdx >= 0) {
            renderEpubChapterAt(chIdx, frag);
          }
        });
      }

      if (fragmentId) {
        window.requestAnimationFrame(() => {
          const target = stageEl.querySelector(`[id="${CSS.escape(fragmentId)}"], [name="${CSS.escape(fragmentId)}"]`);
          if (target && typeof target.scrollIntoView === 'function') {
            target.scrollIntoView({ behavior: 'auto', block: 'start' });
          } else {
            stageEl.scrollTop = 0;
          }
        });
      } else {
        stageEl.scrollTop = 0;
      }

      if (activeDrawer === 'toc' || activeDrawer === 'bookmarks') renderDrawer();
    } catch (err) {
      if (destroyed || seq !== loadSeq) return;
      stageEl.innerHTML = `
        <div class="lib-empty-card">
          <h3>Não foi possível carregar o capítulo</h3>
          <p>${escapeHtml((err && err.message) || 'Erro ao ler conteúdo interno do EPUB.')}</p>
        </div>
      `;
    }
  }

  async function initEpubReader() {
    try {
      const meta = await openEpubBook(bookState.path);
      if (destroyed) return;
      epubMeta = meta;
      epubChapterCount = Number(meta && meta.chapterCount) || 0;
      if (meta && meta.title && titleEl && (!bookState.title || bookState.title === bookState.fileName)) {
        titleEl.textContent = meta.title;
      }
      if (epubChapterCount <= 0) {
        stageEl.innerHTML = '<div class="lib-empty-card"><h3>EPUB sem capítulos</h3><p>Não foi possível localizar capítulos legíveis neste arquivo.</p></div>';
        return;
      }
      epubChapterIndex = Math.max(0, Math.min(epubChapterCount - 1, epubChapterIndex));
      await renderEpubChapterAt(epubChapterIndex);
      refreshStudyData({ syncPdfOutline: false });
    } catch (err) {
      if (destroyed) return;
      stageEl.innerHTML = `
        <div class="lib-empty-card">
          <h3>Arquivo EPUB indisponível</h3>
          <p>${escapeHtml((err && err.message) || 'Não foi possível abrir o arquivo EPUB.')}</p>
          <p style="font-size:12px;word-break:break-all;">${escapeHtml(bookState.path)}</p>
        </div>
      `;
    }
  }

  // ==========================================================================
  // PAINÉIS FLUTUANTES (CAPÍTULOS, MARCAÇÕES, BUSCA EPUB E AJUSTES)
  // ==========================================================================

  function closeDrawer() {
    activeDrawer = '';
    renderDrawer();
  }

  function renderDrawer() {
    if (!drawerHostEl) return;
    if (!activeDrawer) {
      drawerHostEl.innerHTML = '';
      return;
    }

    if (activeDrawer === 'toc') {
      renderReaderTocDrawer({
        hostEl: drawerHostEl,
        book: bookState,
        isPdf,
        tocItems: getEffectiveTocItems(),
        currentPage: pdfPageIndex + 1,
        currentChapter: epubChapterIndex,
        panelState: studyPanelState,
        onJumpPdfPage: (pageIdx) => renderPdfPageAt(pageIdx),
        onJumpEpubChapter: (chIdx, frag) => renderEpubChapterAt(chIdx, frag),
        onSyncPdfOutline: isPdf && bookState.id ? async () => {
          const items = await ensurePdfNativeTocSynced(bookState.id, bookState.path, { forceExtract: true });
          dbTocItems = Array.isArray(items) ? items : [];
          onToast(dbTocItems.length
            ? `Sumário nativo carregado (${dbTocItems.length} itens).`
            : 'Este PDF não possui sumário embutido. Use "+ Cap." ou o Notebook IA.');
          syncNavControls();
          renderDrawer();
        } : null,
        onTocChanged: async () => {
          await refreshStudyData({ syncPdfOutline: false });
        },
        onClose: closeDrawer,
        onToast
      });
      return;
    }

    if (activeDrawer === 'bookmarks') {
      renderReaderBookmarksDrawer({
        hostEl: drawerHostEl,
        book: bookState,
        isPdf,
        bookmarks: bookBookmarks,
        currentPage: pdfPageIndex + 1,
        currentChapter: epubChapterIndex,
        currentChapterLabel: epubChapterTitle,
        panelState: studyPanelState,
        onJumpPdfPage: (pageIdx) => renderPdfPageAt(pageIdx),
        onJumpEpubChapter: (chIdx, frag) => renderEpubChapterAt(chIdx, frag),
        onBookmarksChanged: async () => {
          await refreshStudyData({ syncPdfOutline: false });
        },
        onClose: closeDrawer,
        onToast
      });
      return;
    }

    if (activeDrawer === 'search' && !isPdf) {
      drawerHostEl.innerHTML = `
        <aside class="lib-reader-drawer">
          <div class="lib-reader-drawer-head">
            <strong>Buscar neste EPUB</strong>
            <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-drw-close" aria-label="Fechar busca">
              ${renderUiIcon('close', { size: 15 })}
            </button>
          </div>
          <div class="lib-reader-drawer-body">
            <form id="lib-epub-search-form" style="display:flex;gap:6px;">
              <input
                type="search"
                class="lib-search-input"
                id="lib-epub-search-inp"
                placeholder="Palavra ou trecho..."
                value="${escapeHtml(epubSearchQuery)}"
                style="min-height:36px;"
              />
              <button type="submit" class="lib-btn lib-btn--primary" ${epubSearchBusy ? 'disabled' : ''}>
                ${epubSearchBusy ? '...' : 'Ir'}
              </button>
            </form>
            <div style="display:flex;flex-direction:column;gap:7px;">
              ${epubSearchBusy
                ? '<p style="font-size:13px;color:var(--text-muted);">Pesquisando capítulos...</p>'
                : (epubSearchHits.length
                  ? epubSearchHits.map((h) => `
                      <button type="button" class="lib-search-hit" data-hit-ch="${h.chapterIndex}">
                        <span class="lib-search-hit-ch">${escapeHtml(h.chapterTitle || `Capítulo ${h.chapterIndex + 1}`)}</span>
                        <span class="lib-search-hit-snip">${escapeHtml(h.snippet || '')}</span>
                      </button>
                    `).join('')
                  : (epubSearchQuery ? '<p style="font-size:13px;color:var(--text-muted);">Nenhuma ocorrência encontrada.</p>' : '<p style="font-size:13px;color:var(--text-muted);">Digite pelo menos 2 letras para procurar em todos os capítulos.</p>'))}
            </div>
          </div>
        </aside>
      `;

      drawerHostEl.querySelector('#lib-drw-close')?.addEventListener('click', closeDrawer);
      drawerHostEl.querySelector('#lib-epub-search-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const inp = drawerHostEl.querySelector('#lib-epub-search-inp');
        epubSearchQuery = inp ? inp.value.trim() : '';
        if (epubSearchQuery.length < 2) {
          onToast('Digite pelo menos 2 letras.');
          return;
        }
        epubSearchBusy = true;
        renderDrawer();
        try {
          const res = await searchInEpubBook(bookState.path, epubSearchQuery, { maxResults: 50 });
          if (destroyed) return;
          epubSearchHits = Array.isArray(res && res.hits) ? res.hits : [];
        } catch (err) {
          epubSearchHits = [];
          onToast((err && err.message) || 'Erro na busca interna.');
        } finally {
          epubSearchBusy = false;
          if (!destroyed && activeDrawer === 'search') renderDrawer();
        }
      });

      drawerHostEl.querySelectorAll('[data-hit-ch]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.getAttribute('data-hit-ch'));
          closeDrawer();
          renderEpubChapterAt(idx);
        });
      });
      return;
    }

    // Painel de Ajustes de Leitura (PDF ou EPUB)
    if (isPdf) {
      const modes = [
        { id: 'auto', label: 'Auto (tema)' },
        { id: 'original', label: 'Original' },
        { id: 'sepia', label: 'Sépia' },
        { id: 'night', label: 'Noturno' }
      ];
      drawerHostEl.innerHTML = `
        <aside class="lib-reader-drawer">
          <div class="lib-reader-drawer-head">
            <strong>Ajustes do PDF</strong>
            <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-drw-close" aria-label="Fechar ajustes">
              ${renderUiIcon('close', { size: 15 })}
            </button>
          </div>
          <div class="lib-reader-drawer-body">
            <div class="lib-field">
              <span class="lib-field-label">Zoom (${Math.round(prefs.pdfZoom * 100)}%)</span>
              <div class="lib-toolbar-row">
                <button type="button" class="lib-btn" id="lib-pdf-z-out">-</button>
                <button type="button" class="lib-btn" id="lib-pdf-z-fit">100%</button>
                <button type="button" class="lib-btn" id="lib-pdf-z-in">+</button>
              </div>
            </div>

            <div class="lib-field">
              <span class="lib-field-label">Filtro de cor da página</span>
              <div class="lib-toolbar-row">
                ${modes.map((m) => `
                  <button type="button" class="lib-chip${prefs.pdfVisualMode === m.id ? ' is-active' : ''}" data-pdf-vmode="${m.id}">
                    ${m.label}
                  </button>
                `).join('')}
              </div>
            </div>

            <div class="lib-field">
              <span class="lib-field-label">Ir para página (1 a ${Math.max(1, pdfPageCount)})</span>
              <form id="lib-pdf-jump-form" style="display:flex;gap:6px;">
                <input type="number" min="1" max="${Math.max(1, pdfPageCount)}" value="${pdfPageIndex + 1}" class="lib-search-input" id="lib-pdf-jump-inp" style="min-height:36px;" />
                <button type="submit" class="lib-btn lib-btn--primary">Ir</button>
              </form>
            </div>

            <div class="lib-field">
              <span class="lib-field-label">Ações rápidas</span>
              <div class="lib-toolbar-row">
                <button type="button" class="lib-btn${bookState.isPinned ? ' lib-btn--soft' : ''}" id="lib-rd-pin-btn">
                  ${bookState.isPinned ? 'Desafixar do topo' : 'Fixar no topo'}
                </button>
              </div>
            </div>
          </div>
        </aside>
      `;

      drawerHostEl.querySelector('#lib-drw-close')?.addEventListener('click', closeDrawer);
      const applyZoom = (nextZoom) => {
        prefs = updateLibraryPrefs({ pdfZoom: nextZoom });
        renderDrawer();
        renderPdfPageAt(pdfPageIndex);
      };
      drawerHostEl.querySelector('#lib-pdf-z-out')?.addEventListener('click', () => applyZoom(Number((prefs.pdfZoom - 0.15).toFixed(2))));
      drawerHostEl.querySelector('#lib-pdf-z-fit')?.addEventListener('click', () => applyZoom(1.0));
      drawerHostEl.querySelector('#lib-pdf-z-in')?.addEventListener('click', () => applyZoom(Number((prefs.pdfZoom + 0.15).toFixed(2))));

      drawerHostEl.querySelectorAll('[data-pdf-vmode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          prefs = updateLibraryPrefs({ pdfVisualMode: btn.getAttribute('data-pdf-vmode') || 'auto' });
          const frame = stageEl.querySelector('.lib-pdf-page-frame');
          if (frame) frame.setAttribute('data-pdf-mode', resolveEffectivePdfMode(prefs.pdfVisualMode));
          renderDrawer();
        });
      });

      drawerHostEl.querySelector('#lib-pdf-jump-form')?.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const inp = drawerHostEl.querySelector('#lib-pdf-jump-inp');
        const num = Number(inp ? inp.value : 1);
        if (Number.isFinite(num) && num >= 1) {
          closeDrawer();
          renderPdfPageAt(num - 1);
        }
      });

      drawerHostEl.querySelector('#lib-rd-pin-btn')?.addEventListener('click', async () => {
        if (typeof onTogglePin !== 'function') return;
        const nextPin = !bookState.isPinned;
        await onTogglePin(bookState, nextPin);
        bookState.isPinned = nextPin;
        renderDrawer();
      });
    } else {
      const lhs = [
        { val: 1.5, label: 'Compacto' },
        { val: 1.72, label: 'Confortável' },
        { val: 1.98, label: 'Amplo' }
      ];
      drawerHostEl.innerHTML = `
        <aside class="lib-reader-drawer">
          <div class="lib-reader-drawer-head">
            <strong>Aparência do EPUB</strong>
            <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-drw-close" aria-label="Fechar ajustes">
              ${renderUiIcon('close', { size: 15 })}
            </button>
          </div>
          <div class="lib-reader-drawer-body">
            <div class="lib-field">
              <span class="lib-field-label">Tamanho da fonte (${prefs.epubFontSize}px)</span>
              <div class="lib-toolbar-row">
                <button type="button" class="lib-btn" id="lib-ep-f-dec">A-</button>
                <button type="button" class="lib-btn" id="lib-ep-f-inc">A+</button>
              </div>
            </div>

            <div class="lib-field">
              <span class="lib-field-label">Família tipográfica</span>
              <div class="lib-toolbar-row">
                <button type="button" class="lib-chip${prefs.epubFontFamily === 'serif' ? ' is-active' : ''}" data-ep-font="serif">Serifa</button>
                <button type="button" class="lib-chip${prefs.epubFontFamily === 'sans' ? ' is-active' : ''}" data-ep-font="sans">Sem serifa</button>
              </div>
            </div>

            <div class="lib-field">
              <span class="lib-field-label">Espaçamento entre linhas</span>
              <div class="lib-toolbar-row">
                ${lhs.map((item) => `
                  <button type="button" class="lib-chip${Math.abs(prefs.epubLineHeight - item.val) < 0.09 ? ' is-active' : ''}" data-ep-lh="${item.val}">
                    ${item.label}
                  </button>
                `).join('')}
              </div>
            </div>

            <label style="display:flex;align-items:center;gap:8px;font-size:13.5px;cursor:pointer;">
              <input type="checkbox" id="lib-ep-justify" ${prefs.epubJustify ? 'checked' : ''} />
              <span>Texto justificado</span>
            </label>

            <div class="lib-field" style="margin-top:4px;">
              <span class="lib-field-label">Ações rápidas</span>
              <div class="lib-toolbar-row">
                <button type="button" class="lib-btn${bookState.isPinned ? ' lib-btn--soft' : ''}" id="lib-rd-pin-btn">
                  ${bookState.isPinned ? 'Desafixar do topo' : 'Fixar no topo'}
                </button>
              </div>
            </div>
          </div>
        </aside>
      `;

      drawerHostEl.querySelector('#lib-drw-close')?.addEventListener('click', closeDrawer);
      drawerHostEl.querySelector('#lib-ep-f-dec')?.addEventListener('click', () => {
        prefs = updateLibraryPrefs({ epubFontSize: prefs.epubFontSize - 1 });
        applyEpubVisualPrefs();
        renderDrawer();
      });
      drawerHostEl.querySelector('#lib-ep-f-inc')?.addEventListener('click', () => {
        prefs = updateLibraryPrefs({ epubFontSize: prefs.epubFontSize + 1 });
        applyEpubVisualPrefs();
        renderDrawer();
      });
      drawerHostEl.querySelectorAll('[data-ep-font]').forEach((btn) => {
        btn.addEventListener('click', () => {
          prefs = updateLibraryPrefs({ epubFontFamily: btn.getAttribute('data-ep-font') || 'serif' });
          applyEpubVisualPrefs();
          renderDrawer();
        });
      });
      drawerHostEl.querySelectorAll('[data-ep-lh]').forEach((btn) => {
        btn.addEventListener('click', () => {
          prefs = updateLibraryPrefs({ epubLineHeight: Number(btn.getAttribute('data-ep-lh')) || 1.72 });
          applyEpubVisualPrefs();
          renderDrawer();
        });
      });
      drawerHostEl.querySelector('#lib-ep-justify')?.addEventListener('change', (ev) => {
        prefs = updateLibraryPrefs({ epubJustify: Boolean(ev.target.checked) });
        applyEpubVisualPrefs();
      });
      drawerHostEl.querySelector('#lib-rd-pin-btn')?.addEventListener('click', async () => {
        if (typeof onTogglePin !== 'function') return;
        const nextPin = !bookState.isPinned;
        await onTogglePin(bookState, nextPin);
        bookState.isPinned = nextPin;
        renderDrawer();
      });
    }
  }

  // ==========================================================================
  // EVENTOS DE CONTROLE E TECLADO
  // ==========================================================================

  containerEl.querySelector('#lib-rd-back')?.addEventListener('click', () => {
    destroy();
    onClose();
  });

  containerEl.querySelector('#lib-rd-toc')?.addEventListener('click', () => {
    activeDrawer = activeDrawer === 'toc' ? '' : 'toc';
    renderDrawer();
  });

  containerEl.querySelector('#lib-rd-bookmarks')?.addEventListener('click', () => {
    activeDrawer = activeDrawer === 'bookmarks' ? '' : 'bookmarks';
    renderDrawer();
  });

  containerEl.querySelector('#lib-rd-search')?.addEventListener('click', () => {
    activeDrawer = activeDrawer === 'search' ? '' : 'search';
    renderDrawer();
  });

  containerEl.querySelector('#lib-rd-display')?.addEventListener('click', () => {
    activeDrawer = activeDrawer === 'display' ? '' : 'display';
    renderDrawer();
  });

  containerEl.querySelector('#lib-rd-fav')?.addEventListener('click', async () => {
    if (typeof onToggleFavorite !== 'function') return;
    const nextFav = !bookState.isFavorite;
    await onToggleFavorite(bookState, nextFav);
    bookState.isFavorite = nextFav;
    if (favStarEl) favStarEl.innerHTML = nextFav ? '&#9733;' : '&#9734;';
  });

  containerEl.querySelector('#lib-rd-edit')?.addEventListener('click', () => {
    if (typeof onEditBook === 'function') {
      onEditBook(bookState, (updated) => {
        if (destroyed || !updated) return;
        bookState = { ...bookState, ...updated };
        if (titleEl && bookState.title) titleEl.textContent = bookState.title;
      });
    }
  });

  prevBtnEl?.addEventListener('click', () => {
    if (isPdf) renderPdfPageAt(pdfPageIndex - 1);
    else renderEpubChapterAt(epubChapterIndex - 1);
  });

  nextBtnEl?.addEventListener('click', () => {
    if (isPdf) renderPdfPageAt(pdfPageIndex + 1);
    else renderEpubChapterAt(epubChapterIndex + 1);
  });

  sliderEl?.addEventListener('change', () => {
    const val = Math.max(1, Number(sliderEl.value) || 1);
    if (isPdf) renderPdfPageAt(val - 1);
    else renderEpubChapterAt(val - 1);
  });

  posBtnEl?.addEventListener('click', () => {
    activeDrawer = isPdf ? 'display' : 'toc';
    renderDrawer();
  });

  const onKeyDown = (ev) => {
    if (destroyed) return;
    const tag = (ev.target && ev.target.tagName) ? ev.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (ev.key === 'Escape') {
      if (activeDrawer) {
        closeDrawer();
      } else {
        destroy();
        onClose();
      }
      return;
    }
    if (ev.key === 'ArrowLeft') {
      if (isPdf) renderPdfPageAt(pdfPageIndex - 1);
      else renderEpubChapterAt(epubChapterIndex - 1);
    } else if (ev.key === 'ArrowRight') {
      if (isPdf) renderPdfPageAt(pdfPageIndex + 1);
      else renderEpubChapterAt(epubChapterIndex + 1);
    }
  };
  window.addEventListener('keydown', onKeyDown);

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    window.removeEventListener('keydown', onKeyDown);
    if (isPdf) {
      closePdfBook().catch(() => {});
    }
    if (containerEl) containerEl.innerHTML = '';
  }

  if (isPdf) initPdfReader();
  else initEpubReader();

  return { destroy };
}

// FIM library-reader-view.js

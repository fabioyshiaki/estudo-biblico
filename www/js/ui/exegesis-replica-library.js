/**
 * Réplica Isolada e Editável da Biblioteca (PDF & EPUB) dentro da Mesa Exegética (v3).
 * - NUNCA altera filtros, posição de leitura (`updateReadingProgress`) ou metadados na Biblioteca padrão.
 * - NUNCA escreve nos arquivos .pdf ou .epub originais do usuário.
 * - Suporta marcações simultâneas nas 4 camadas (Realce, Cor da letra, Caixa e Linha abaixo)
 *   tanto em EPUB quanto sobre páginas de PDF (via camada vetorial + texto selecionável),
 *   notas multi-âncora vinculadas ao livro/página/capítulo e edição isolada de texto na réplica.
 */

import {
  getLibrarySummary,
  queryLibraryBooks,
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

const SHELF_PAGE_SIZE = 30;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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

  // Estado local da estante isolada
  let shelfQuery = String(state.libraryQuery || '');
  let shelfFormat = String(state.libraryFormat || 'all'); // 'all' | 'pdf' | 'epub'
  let shelfPersonal = String(state.libraryPersonal || '');
  let personalGroups = [];
  let shelfBooks = [];
  let shelfTotal = 0;
  let shelfLoading = false;
  let searchTimer = null;

  // Estado local do leitor isolado
  let activeBook = state.libraryBook && state.libraryBook.path ? { ...state.libraryBook } : null;
  let pdfPageCount = 0;
  let pdfZoom = 1.0;
  let pdfOpenedPath = '';
  let pdfShowEditedText = false;
  let lastPdfPlainText = '';
  let epubMeta = null;
  let epubChapterHtml = '';
  let linkedNotes = [];

  function saveReplicaBookState() {
    state.libraryQuery = shelfQuery;
    state.libraryFormat = shelfFormat;
    state.libraryPersonal = shelfPersonal;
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
  // 1. ESTANTE ISOLADA DA BIBLIOTECA NA EXEGESE
  // ==========================================================================

  async function loadShelf({ append = false } = {}) {
    if (destroyed) return;
    const mySeq = ++seq;
    shelfLoading = true;

    try {
      if (!personalGroups.length) {
        const sum = await getLibrarySummary({ force: false }).catch(() => null);
        if (sum && Array.isArray(sum.groups)) {
          personalGroups = sum.groups;
        }
      }

      const res = await queryLibraryBooks({
        tab: 'all',
        categoryPath: shelfPersonal,
        includeSubgroups: true,
        format: shelfFormat,
        query: shelfQuery,
        sortBy: 'title',
        metaStatus: 'all',
        limit: SHELF_PAGE_SIZE,
        offset: append ? shelfBooks.length : 0
      });

      if (destroyed || mySeq !== seq || activeBook) return;
      const items = Array.isArray(res && res.items) ? res.items : [];
      shelfTotal = Number(res && res.total) || items.length;
      shelfBooks = append ? [...shelfBooks, ...items] : items;
    } catch (err) {
      if (!destroyed && mySeq === seq && !activeBook) {
        onToast((err && err.message) || 'Erro ao carregar livros da Biblioteca na Exegese.');
      }
    } finally {
      if (!destroyed && mySeq === seq && !activeBook) {
        shelfLoading = false;
        renderShelfListOnly();
      }
    }
  }

  function buildShelfRowsHtml() {
    if (shelfLoading && !shelfBooks.length) {
      return '<div class="exg-empty-box">Carregando livros da Biblioteca...</div>';
    }
    if (!shelfBooks.length) {
      return '<div class="exg-empty-box">Nenhum livro PDF ou EPUB encontrado com estes filtros.</div>';
    }

    const rows = shelfBooks.map((b, idx) => {
      const fmt = String(b.format || '').toUpperCase();
      const metaParts = [
        b.author || '',
        b.bookGenre || '',
        b.subject || '',
        b.categoryPath ? `Pessoal: ${b.categoryPath}` : ''
      ].filter(Boolean);

      return `
        <article class="exg-lib-row">
          <div style="min-width:0;flex:1;">
            <div class="exg-lib-row-head">
              <span class="exg-cap-tag">${escapeHtml(fmt || 'LIVRO')}</span>
              <strong class="exg-lib-row-title">${escapeHtml(b.title || b.fileName)}</strong>
            </div>
            ${metaParts.length ? `<div class="exg-mod-sub">${escapeHtml(metaParts.join(' • '))}</div>` : ''}
          </div>
          <button type="button" class="vs-chip-btn is-active" data-exg-lib-open="${idx}">Abrir aqui</button>
        </article>
      `;
    }).join('');

    const rem = Math.max(0, shelfTotal - shelfBooks.length);
    const moreBtn = rem > 0
      ? `<div style="display:flex;justify-content:center;padding:8px 0;">
           <button type="button" class="vs-chip-btn is-active" id="exg-lib-more" ${shelfLoading ? 'disabled' : ''}>
             ${shelfLoading ? 'Carregando...' : `Carregar mais (+${rem})`}
           </button>
         </div>`
      : '';

    return `${rows}${moreBtn}`;
  }

  function renderShelfListOnly() {
    const listEl = containerEl.querySelector('#exg-lib-list');
    const countEl = containerEl.querySelector('#exg-lib-count');
    if (countEl) countEl.textContent = `${shelfTotal} livro(s)`;
    if (listEl) listEl.innerHTML = buildShelfRowsHtml();
  }

  async function renderShelfShell() {
    await releasePdfHandle();
    if (destroyed) return;

    if (!personalGroups.length) {
      const sum = await getLibrarySummary({ force: false }).catch(() => null);
      if (sum && Array.isArray(sum.groups)) personalGroups = sum.groups;
    }
    if (destroyed) return;

    containerEl.innerHTML = `
      <div class="exg-rep-toolbar">
        <div class="exg-rep-nav-row" style="flex:1 1 220px;">
          <input type="search" class="exg-inp" id="exg-lib-search" value="${escapeHtml(shelfQuery)}" placeholder="Buscar livro por título, autor, assunto ou editora..." style="flex:1;min-width:140px;height:34px;min-height:34px;" autocomplete="off" />
        </div>
        <div class="exg-rep-nav-row">
          <select class="exg-rep-sel" id="exg-lib-fmt" aria-label="Formato">
            <option value="all"${shelfFormat === 'all' ? ' selected' : ''}>PDF + EPUB</option>
            <option value="pdf"${shelfFormat === 'pdf' ? ' selected' : ''}>Somente PDF</option>
            <option value="epub"${shelfFormat === 'epub' ? ' selected' : ''}>Somente EPUB</option>
          </select>
          <select class="exg-rep-sel" id="exg-lib-personal" aria-label="Classificação Pessoal">
            <option value="">Todo Pessoal</option>
            ${personalGroups.map((g) => `<option value="${escapeHtml(g.path)}"${shelfPersonal === g.path ? ' selected' : ''}>${escapeHtml(g.path)} (${g.totalCount})</option>`).join('')}
          </select>
          <span class="exg-rep-ref-tag" id="exg-lib-count">${shelfTotal} livro(s)</span>
        </div>
      </div>

      <div class="exg-rep-scroll" id="exg-lib-list">
        ${buildShelfRowsHtml()}
      </div>
    `;

    containerEl.querySelector('#exg-lib-search')?.addEventListener('input', (ev) => {
      shelfQuery = ev.target.value || '';
      saveReplicaBookState();
      if (searchTimer) window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => loadShelf({ append: false }), 220);
    });

    containerEl.querySelector('#exg-lib-fmt')?.addEventListener('change', (ev) => {
      shelfFormat = ev.target.value || 'all';
      saveReplicaBookState();
      loadShelf({ append: false });
    });

    containerEl.querySelector('#exg-lib-personal')?.addEventListener('change', (ev) => {
      shelfPersonal = ev.target.value || '';
      saveReplicaBookState();
      loadShelf({ append: false });
    });

    containerEl.querySelector('#exg-lib-list')?.addEventListener('click', (ev) => {
      if (ev.target.closest('#exg-lib-more')) {
        loadShelf({ append: true });
        return;
      }
      const openBtn = ev.target.closest('[data-exg-lib-open]');
      if (!openBtn) return;
      const b = shelfBooks[Number(openBtn.getAttribute('data-exg-lib-open'))];
      if (!b) return;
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
  // 2. LEITOR ISOLADO DE EPUB E PDF NA EXEGESE (4 CAMADAS + EDIÇÃO ISOLADA)
  // ==========================================================================

  async function renderActiveBook({ preserveScroll = false } = {}) {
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
      if (bodyEl && marks.length) {
        applyExegesisMarksToElement(bodyEl, marks);
      }

      const scrollEl = containerEl.querySelector('.exg-rep-scroll');
      if (preserveScroll && scrollEl) scrollEl.scrollTop = prevScroll;

      containerEl.querySelector('#exg-lib-back')?.addEventListener('click', () => {
        activeBook = null;
        epubMeta = null;
        saveReplicaBookState();
        renderShelfShell();
      });

      containerEl.querySelector('#exg-ep-prev')?.addEventListener('click', () => {
        if (chIdx > 0) {
          activeBook.currentChapter = chIdx - 1;
          renderEpubReplica();
        }
      });

      containerEl.querySelector('#exg-ep-next')?.addEventListener('click', () => {
        if (chIdx < totalCh - 1) {
          activeBook.currentChapter = chIdx + 1;
          renderEpubReplica();
        }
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
        <div class="exg-rep-toolbar">
          <button type="button" class="vs-chip-btn" id="exg-lib-back">&lsaquo; Estante</button>
        </div>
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
            <span class="exg-mod-sub">PDF • Pág. ${pageNum}/${pdfPageCount} (réplica isolada — 4 camadas de marcação ativas)</span>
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
        if (edBody && editedMarks.length) {
          applyExegesisMarksToElement(edBody, editedMarks);
        }
      } else {
        const marksLayer = containerEl.querySelector('#exg-pdf-marks-layer');
        const textLayer = containerEl.querySelector('#exg-pdf-text-layer');
        const imgEl = containerEl.querySelector('#exg-pdf-img');

        if (marksLayer && pdfMarks.length) {
          renderPdfExegesisMarks(marksLayer, pdfMarks);
        }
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
        if (pageNum > 1) {
          activeBook.currentPage = pageNum - 1;
          renderPdfReplica();
        }
      });

      containerEl.querySelector('#exg-pdf-next')?.addEventListener('click', () => {
        if (pageNum < pdfPageCount) {
          activeBook.currentPage = pageNum + 1;
          renderPdfReplica();
        }
      });

      containerEl.querySelector('#exg-pdf-page-inp')?.addEventListener('change', (ev) => {
        const nextP = Math.max(1, Math.min(pdfPageCount, Math.trunc(Number(ev.target.value) || pageNum)));
        activeBook.currentPage = nextP;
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
        <div class="exg-rep-toolbar">
          <button type="button" class="vs-chip-btn" id="exg-lib-back">&lsaquo; Estante</button>
        </div>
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

  if (activeBook) {
    renderActiveBook();
  } else {
    renderShelfShell();
  }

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
      if (searchTimer) window.clearTimeout(searchTimer);
      releasePdfHandle();
      containerEl.innerHTML = '';
    }
  };
}

// FIM exegesis-replica-library.js

/**
 * Gerenciador de Capas da Biblioteca (v2.0 — Google Imagens Interativo + Troca Individual).
 * - Sem busca automática na Internet: abre o navegador interno no Google Imagens com o
 *   título do livro e, ao tocar em qualquer imagem, pergunta se deseja usá-la como capa.
 * - Exporta `openSingleBookCoverPickerModal` para a opção "Trocar de capa" nos três pontos
 *   de qualquer livro (pegar do próprio livro ou escolher a melhor no Google Imagens).
 * - Mantém identificação off-line de livros sem capa/texto e extração em lote de PDFs.
 */

import {
  analyzeLibraryBookCover,
  extractLibraryPdfCover,
  clearLibraryBookCover,
  getBookCoverDataUrl
} from '../formats/library-service.js';
import {
  registerOrActivateTab,
  removeTab,
  updateTabMeta
} from './app-tabs-manager.js';
import { renderUiIcon } from './ui-icons.js';
import { openGoogleBooksMetadataDialog } from './google-cloud-tools-ui.js';

const TAB_ID = 'tool:library-covers';

let activeCleanup = null;
let activeBackdrop = null;
let activeSingleBackdrop = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getLibraryNativePlugin() {
  if (typeof window === 'undefined') return null;
  const cap = window.Capacitor;
  if (!cap || !cap.Plugins || !cap.Plugins.LibraryReader) return null;
  return cap.Plugins.LibraryReader;
}

/**
 * Abre o navegador interno do Google Imagens com o título do livro.
 * Ao tocar em qualquer imagem, o app pergunta se deseja usá-la como capa.
 */
export async function pickBookCoverFromGoogleImages(book, { maxWidth = 560 } = {}) {
  if (!book) throw new Error('Livro inválido.');
  const title = String(book.title || book.fileName || '').trim();
  const author = String(book.author || '').trim();
  if (!title) throw new Error('O livro não possui título para pesquisar.');

  const plugin = getLibraryNativePlugin();
  if (plugin && typeof plugin.pickCoverFromGoogleImages === 'function') {
    return plugin.pickCoverFromGoogleImages({
      id: Number(book.id) || 0,
      title,
      author,
      maxWidth
    });
  }

  // Fallback fora do Android (navegador desktop)
  const q = encodeURIComponent(`capa livro ${title}${author ? ` ${author}` : ''}`);
  window.open(`https://www.google.com/search?tbm=isch&q=${q}`, '_blank', 'noopener');
  return { ok: false, cancelled: true, webFallback: true };
}

function statusBadgeHtml(status) {
  if (status === 'has_saved_cover') {
    return '<span class="lib-ocr-badge lib-ocr-badge--digital">Capa salva</span>';
  }
  if (status === 'pdf_visual_cover' || status === 'epub_cover') {
    return '<span class="lib-ocr-badge lib-ocr-badge--cached">Capa no arquivo</span>';
  }
  if (status === 'text_only_doc') {
    return '<span class="lib-ocr-badge lib-ocr-badge--needs-ocr">Documento de texto sem capa</span>';
  }
  if (status === 'blank_cover' || status === 'no_cover') {
    return '<span class="lib-ocr-badge lib-ocr-badge--needs-ai">Sem capa</span>';
  }
  if (status === 'missing_file') {
    return '<span class="lib-src-badge lib-src-badge--pending">Arquivo indisponível</span>';
  }
  return '<span class="lib-src-badge lib-src-badge--pending">Não analisado</span>';
}

export function closeSingleBookCoverPickerModal() {
  if (activeSingleBackdrop && activeSingleBackdrop.isConnected) {
    activeSingleBackdrop.remove();
  }
  activeSingleBackdrop = null;
}

/**
 * Diálogo individual "Trocar de capa" acionado nos três pontos (⋮) de qualquer livro.
 * Permite pegar a capa do próprio livro (extração PDF / capa embutida) ou escolher no Google Imagens.
 */
export function openSingleBookCoverPickerModal({
  book,
  onCoverUpdated = () => {},
  onToast = () => {}
} = {}) {
  if (!book) return;
  closeSingleBookCoverPickerModal();

  const isPdf = String(book.format || '').toLowerCase() === 'pdf';
  let busy = false;
  let closed = false;

  const backdrop = document.createElement('div');
  backdrop.className = 'lib-dialog-backdrop';
  backdrop.style.zIndex = '1620';
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Trocar de capa');

  backdrop.innerHTML = `
    <div class="lib-dialog-sheet" style="max-width:440px;">
      <div class="lib-dialog-head">
        <h3 class="lib-dialog-title">Trocar de capa</h3>
        <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-scov-close" aria-label="Fechar">
          ${renderUiIcon('close', { size: 16 })}
        </button>
      </div>

      <div style="padding:14px;display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;align-items:center;gap:12px;">
          <div id="lib-scov-preview" style="width:74px;height:106px;border-radius:8px;overflow:hidden;border:1px solid var(--border);background:var(--bg-app);flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:11px;color:var(--text-muted);">
            ${escapeHtml((book.format || '').toUpperCase())}
          </div>
          <div style="min-width:0;flex:1;">
            <div style="font-size:14.2px;font-weight:700;line-height:1.35;">${escapeHtml(book.title || book.fileName)}</div>
            ${book.author ? `<div style="font-size:12.4px;color:var(--text-muted);margin-top:3px;">${escapeHtml(book.author)}</div>` : ''}
            <div style="font-size:11.6px;color:var(--text-muted);margin-top:4px;">
              ${book.coverPath ? 'Usando capa personalizada salva' : 'Usando capa padrão do arquivo'}
            </div>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:8px;">
          <button type="button" class="lib-btn lib-btn--primary" id="lib-scov-gbooks" style="justify-content:center;min-height:40px;">
            Buscar capa e dados no Google Books (Grátis)
          </button>

          <button type="button" class="lib-btn lib-btn--soft" id="lib-scov-google" style="justify-content:center;min-height:40px;">
            Escolher capa no Google Imagens
          </button>

          ${isPdf ? `
            <button type="button" class="lib-btn lib-btn--soft" id="lib-scov-pdf" style="justify-content:center;min-height:38px;">
              Pegar capa do próprio livro (PDF)
            </button>
          ` : `
            <button type="button" class="lib-btn lib-btn--soft" id="lib-scov-default" style="justify-content:center;min-height:38px;">
              Usar capa embutida do próprio livro (EPUB)
            </button>
          `}

          ${book.coverPath ? `
            <button type="button" class="lib-btn" id="lib-scov-clear" style="justify-content:center;min-height:36px;">
              Restaurar capa padrão do arquivo
            </button>
          ` : ''}
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);
  activeSingleBackdrop = backdrop;

  const previewEl = backdrop.querySelector('#lib-scov-preview');
  const setBusy = (nextBusy) => {
    busy = nextBusy;
    backdrop.querySelectorAll('button').forEach((b) => {
      if (b.id !== 'lib-scov-close') b.disabled = nextBusy;
    });
  };

  function dismiss() {
    closed = true;
    closeSingleBookCoverPickerModal();
  }

  getBookCoverDataUrl(book, { maxWidth: 260 }).then((url) => {
    if (closed || !url || !previewEl || !previewEl.isConnected) return;
    previewEl.innerHTML = `<img src="${url}" alt="" loading="lazy" decoding="async" style="width:100%;height:100%;object-fit:cover;display:block;" />`;
  });

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop && !busy) dismiss();
  });
  backdrop.querySelector('#lib-scov-close')?.addEventListener('click', dismiss);

  backdrop.querySelector('#lib-scov-gbooks')?.addEventListener('click', () => {
    if (busy) return;
    openGoogleBooksMetadataDialog({
      initialTitle: book.title || book.fileName || '',
      initialAuthor: book.author || '',
      onSelectBook: async (item) => {
        if (!item) return;
        const plugin = getLibraryNativePlugin();
        if (item.coverUrl && plugin && typeof plugin.saveBookCoverFromUrl === 'function') {
          try {
            const res = await plugin.saveBookCoverFromUrl({ id: Number(book.id) || 0, url: item.coverUrl });
            if (res && res.ok && res.coverPath) {
              book.coverPath = res.coverPath;
              onCoverUpdated(book, res.coverPath);
              onToast('Capa oficial aplicada via Google Books.');
              dismiss();
              return;
            }
          } catch (err) { /* fallback abaixo */ }
        }
        if (item.coverUrl && previewEl && previewEl.isConnected) {
          previewEl.innerHTML = `<img src="${escapeHtml(item.coverUrl)}" alt="" loading="lazy" decoding="async" style="width:100%;height:100%;object-fit:cover;display:block;" />`;
        }
        const metaSummary = [
          item.title,
          item.authors && item.authors.length ? `Autor: ${item.authors.join(', ')}` : '',
          item.publisher ? `Editora: ${item.publisher}` : '',
          item.publishedDate ? `Ano: ${item.publishedDate.slice(0, 4)}` : '',
          item.isbn ? `ISBN: ${item.isbn}` : ''
        ].filter(Boolean).join(' • ');
        try { await navigator.clipboard.writeText(metaSummary); } catch (err) { /* noop */ }
        onToast(`Dados do Google Books encontrados e copiados: ${item.title}`);
      }
    });
  });

  backdrop.querySelector('#lib-scov-google')?.addEventListener('click', async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await pickBookCoverFromGoogleImages(book, { maxWidth: 560 });
      if (closed) return;
      if (res && res.ok && res.coverPath) {
        book.coverPath = res.coverPath;
        onCoverUpdated(book, res.coverPath);
        onToast('Capa atualizada pelo Google Imagens.');
        dismiss();
      } else if (res && res.webFallback) {
        onToast('Google Imagens aberto no navegador.');
      }
    } catch (err) {
      onToast((err && err.message) || 'Erro ao abrir Google Imagens.');
    } finally {
      if (!closed) setBusy(false);
    }
  });

  backdrop.querySelector('#lib-scov-pdf')?.addEventListener('click', async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await extractLibraryPdfCover(book, { maxWidth: 560 });
      if (closed) return;
      if (res && res.ok && res.coverPath) {
        book.coverPath = res.coverPath;
        onCoverUpdated(book, res.coverPath);
        onToast('Capa extraída do próprio PDF.');
        dismiss();
      } else {
        onToast('Não foi possível extrair a capa deste PDF.');
      }
    } catch (err) {
      onToast((err && err.message) || 'Erro ao extrair capa do PDF.');
    } finally {
      if (!closed) setBusy(false);
    }
  });

  const restoreDefault = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await clearLibraryBookCover(book);
      if (closed) return;
      book.coverPath = '';
      onCoverUpdated(book, '');
      onToast('Capa padrão do próprio livro restaurada.');
      dismiss();
    } catch (err) {
      onToast((err && err.message) || 'Erro ao restaurar capa padrão.');
    } finally {
      if (!closed) setBusy(false);
    }
  };

  backdrop.querySelector('#lib-scov-default')?.addEventListener('click', restoreDefault);
  backdrop.querySelector('#lib-scov-clear')?.addEventListener('click', restoreDefault);
}

export function closeLibraryCoverManagerModal({ removeFromTabs = true } = {}) {
  closeSingleBookCoverPickerModal();
  if (typeof activeCleanup === 'function') {
    try { activeCleanup({ removeFromTabs }); } catch (err) { /* noop */ }
    activeCleanup = null;
  }
  if (activeBackdrop && activeBackdrop.isConnected) {
    activeBackdrop.remove();
  }
  activeBackdrop = null;
}

export function openLibraryCoverBatchModal({
  books = [],
  scopeLabel = 'Página principal',
  initialAction = 'overview', // 'overview' | 'detect' | 'extract_pdf' | 'download_internet'
  onCoverUpdated = () => {},
  onToast = () => {}
} = {}) {
  closeLibraryCoverManagerModal({ removeFromTabs: false });

  const list = (Array.isArray(books) ? books : []).map((b) => ({
    ...b,
    coverStatus: b.coverPath ? 'has_saved_cover' : 'unchecked',
    coverStatusLabel: b.coverPath ? 'Capa salva' : 'Não analisado',
    needsCover: !b.coverPath
  }));

  const state = {
    items: list,
    filter: 'all',
    running: false,
    paused: false,
    stopRequested: false,
    busyBookId: 0,
    done: 0,
    target: 0,
    okCount: 0,
    failCount: 0,
    statusMsg: '',
    currentTitle: ''
  };

  let destroyed = false;

  const backdrop = document.createElement('div');
  backdrop.className = 'lib-dialog-backdrop lib-ai-backdrop';
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Capas da Biblioteca');

  backdrop.innerHTML = `
    <div class="lib-dialog-sheet lib-ai-sheet">
      <div class="lib-dialog-head">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;">
          <span style="color:var(--accent);display:inline-flex;">${renderUiIcon('library', { size: 18 })}</span>
          <h3 class="lib-dialog-title">Capas — ${escapeHtml(scopeLabel)} (${list.length})</h3>
        </div>
        <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-cov-close" aria-label="Fechar">
          ${renderUiIcon('close', { size: 16 })}
        </button>
      </div>

      <div class="lib-ai-body" id="lib-cov-body" style="overflow-y:auto;padding-bottom:18px;">
        <div class="lib-ai-stats-grid" id="lib-cov-stats"></div>
        <section class="lib-ai-panel" id="lib-cov-controls"></section>
        <div class="lib-ai-tabs-row" id="lib-cov-tabs"></div>
        <div class="lib-ai-list" id="lib-cov-list" style="overflow:visible;max-height:none;"></div>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);
  activeBackdrop = backdrop;

  const statsEl = backdrop.querySelector('#lib-cov-stats');
  const controlsEl = backdrop.querySelector('#lib-cov-controls');
  const tabsEl = backdrop.querySelector('#lib-cov-tabs');
  const listEl = backdrop.querySelector('#lib-cov-list');

  function computeCounts() {
    const c = { total: state.items.length, saved: 0, pdfVisual: 0, textOnly: 0, noCover: 0, unchecked: 0 };
    for (const it of state.items) {
      if (it.coverStatus === 'has_saved_cover') c.saved++;
      else if (it.coverStatus === 'pdf_visual_cover' || it.coverStatus === 'epub_cover') c.pdfVisual++;
      else if (it.coverStatus === 'text_only_doc') c.textOnly++;
      else if (it.coverStatus === 'blank_cover' || it.coverStatus === 'no_cover' || it.coverStatus === 'missing_file') c.noCover++;
      else c.unchecked++;
    }
    return c;
  }

  function getFilteredItems() {
    return state.items.filter((it) => {
      if (state.filter === 'no_cover') {
        return it.coverStatus === 'blank_cover' || it.coverStatus === 'no_cover' || it.coverStatus === 'missing_file';
      }
      if (state.filter === 'text_only') return it.coverStatus === 'text_only_doc';
      if (state.filter === 'pdf_visual') return it.coverStatus === 'pdf_visual_cover' || it.coverStatus === 'epub_cover';
      if (state.filter === 'saved') return it.coverStatus === 'has_saved_cover';
      return true;
    });
  }

  async function waitIfPaused() {
    while (state.paused && !state.stopRequested && !destroyed) {
      await new Promise((r) => window.setTimeout(r, 150));
    }
  }

  function renderStats() {
    if (!statsEl) return;
    const c = computeCounts();
    statsEl.innerHTML = `
      <div class="lib-ai-stat-card">
        <span class="lib-ai-stat-label">Livros nesta página</span>
        <strong class="lib-ai-stat-val">${c.total}</strong>
        <span class="lib-ai-stat-sub">Salvas: ${c.saved} • No arquivo: ${c.pdfVisual}</span>
      </div>
      <div class="lib-ai-stat-card">
        <span class="lib-ai-stat-label">Texto sem capa</span>
        <strong class="lib-ai-stat-val">${c.textOnly}</strong>
        <span class="lib-ai-stat-sub">Documentos de texto / apostilas</span>
      </div>
      <div class="lib-ai-stat-card">
        <span class="lib-ai-stat-label">Sem capa / Pendentes</span>
        <strong class="lib-ai-stat-val">${c.noCover} / ${c.unchecked}</strong>
        <span class="lib-ai-stat-sub">Toque em Google Imagens para escolher</span>
      </div>
    `;
  }

  function renderControls() {
    updateTabMeta(TAB_ID, {
      pinned: Boolean(state.running && !state.paused),
      pinnedLabel: '2º plano'
    });
    if (!controlsEl) return;
    const pct = state.target > 0 ? Math.min(100, Math.round((state.done / state.target) * 100)) : 0;

    controlsEl.innerHTML = `
      <div style="font-size:12.3px;color:var(--text-muted);line-height:1.45;">
        Toque em <strong>Google Imagens</strong> em qualquer livro abaixo para abrir o navegador de imagens com o título do livro e escolher a melhor capa manualmente.
      </div>

      <div class="lib-toolbar-row" style="gap:6px;margin-top:6px;">
        ${state.running ? `
          ${state.paused
            ? '<button type="button" class="lib-btn lib-btn--primary lib-btn--sm" id="lib-cov-resume">Retomar</button>'
            : '<button type="button" class="lib-btn lib-btn--sm" id="lib-cov-pause">Pausar</button>'}
          <button type="button" class="lib-btn lib-btn--danger lib-btn--sm" id="lib-cov-stop">Parar</button>
        ` : `
          <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-cov-detect-btn" ${!state.items.length ? 'disabled' : ''}>
            1. Identificar Sem Capa e Texto
          </button>
          <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-cov-extract-batch" ${!state.items.length ? 'disabled' : ''}>
            2. Extrair Capas do PDF (Lote)
          </button>
        `}
      </div>

      ${(state.running || state.statusMsg) ? `
        <div class="lib-ai-progress-box" style="margin-top:8px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.4px;">
            <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(state.statusMsg || '')}</strong>
            ${state.target > 0 ? `<span style="flex-shrink:0;">${state.done}/${state.target} (${pct}%)</span>` : ''}
          </div>
          ${state.target > 0 ? `
            <div class="lib-shelf-progress-bar" style="height:5px;margin-top:6px;">
              <div class="lib-shelf-progress-fill" style="width:${pct}%;"></div>
            </div>
          ` : ''}
          ${state.currentTitle ? `<div style="font-size:12px;color:var(--text-muted);margin-top:4px;">Atual: ${escapeHtml(state.currentTitle)}</div>` : ''}
        </div>
      ` : ''}
    `;

    controlsEl.querySelector('#lib-cov-detect-btn')?.addEventListener('click', runDetectBatch);
    controlsEl.querySelector('#lib-cov-extract-batch')?.addEventListener('click', runExtractPdfBatch);
    controlsEl.querySelector('#lib-cov-pause')?.addEventListener('click', () => { state.paused = true; state.statusMsg = 'Processo pausado.'; renderControls(); });
    controlsEl.querySelector('#lib-cov-resume')?.addEventListener('click', () => { state.paused = false; state.statusMsg = 'Retomando...'; renderControls(); });
    controlsEl.querySelector('#lib-cov-stop')?.addEventListener('click', () => { state.stopRequested = true; state.paused = false; state.statusMsg = 'Interrompendo...'; renderControls(); });
  }

  function renderTabs() {
    if (!tabsEl) return;
    const c = computeCounts();
    const tabs = [
      { id: 'all', label: `Todos (${c.total})` },
      { id: 'text_only', label: `Texto sem capa (${c.textOnly})` },
      { id: 'no_cover', label: `Sem capa (${c.noCover})` },
      { id: 'pdf_visual', label: `No arquivo (${c.pdfVisual})` },
      { id: 'saved', label: `Salvas (${c.saved})` }
    ];

    tabsEl.innerHTML = tabs.map((t) => `
      <button type="button" class="lib-chip${state.filter === t.id ? ' is-active' : ''}" data-cov-tab="${t.id}">
        ${t.label}
      </button>
    `).join('');

    tabsEl.querySelectorAll('[data-cov-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filter = btn.getAttribute('data-cov-tab') || 'all';
        renderTabs();
        renderList();
      });
    });
  }

  function renderList() {
    if (!listEl) return;
    const items = getFilteredItems();
    if (!items.length) {
      listEl.innerHTML = '<div class="lib-empty-card"><p>Nenhum livro nesta aba.</p></div>';
      return;
    }

    listEl.innerHTML = items.map((it, idx) => {
      const isBusy = state.busyBookId === it.id;
      const isPdf = String(it.format || '').toLowerCase() === 'pdf';
      const metaLine = [it.author, it.publisher, (it.format || '').toUpperCase()].filter(Boolean).join(' • ');

      return `
        <div class="lib-ai-row">
          <div style="width:42px;height:60px;border-radius:6px;overflow:hidden;border:1px solid var(--border);background:var(--bg-app);flex-shrink:0;display:flex;align-items:center;justify-content:center;" data-cov-thumb-id="${it.id}">
            <span style="font-size:10px;color:var(--text-muted);">${escapeHtml((it.format || '').toUpperCase())}</span>
          </div>
          <div class="lib-ai-row-main">
            <div class="lib-ai-row-head">
              ${statusBadgeHtml(it.coverStatus)}
              <span class="lib-ai-row-title">${escapeHtml(it.title || it.fileName)}</span>
            </div>
            ${metaLine ? `<div class="lib-ai-row-meta">${escapeHtml(metaLine)}</div>` : ''}
          </div>
          <div class="lib-ai-row-actions">
            ${isPdf ? `
              <button type="button" class="lib-btn lib-btn--sm" data-cov-extract-idx="${idx}" ${state.running || isBusy ? 'disabled' : ''}>
                ${isBusy ? '...' : 'Do PDF'}
              </button>
            ` : ''}
            <button type="button" class="lib-btn lib-btn--sm lib-btn--primary" data-cov-google-idx="${idx}" ${state.running || isBusy ? 'disabled' : ''}>
              ${isBusy ? '...' : 'Google Imagens'}
            </button>
            ${it.coverPath ? `
              <button type="button" class="lib-btn lib-btn--sm" data-cov-clear-idx="${idx}" ${state.running || isBusy ? 'disabled' : ''}>
                Limpar
              </button>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');

    items.slice(0, 60).forEach((it) => {
      const box = listEl.querySelector(`[data-cov-thumb-id="${it.id}"]`);
      if (!box) return;
      getBookCoverDataUrl(it, { maxWidth: 180 }).then((url) => {
        if (destroyed || !url || !box.isConnected) return;
        box.innerHTML = `<img src="${url}" alt="" loading="lazy" decoding="async" style="width:100%;height:100%;object-fit:cover;display:block;" />`;
      });
    });
  }

  function renderAll() {
    renderStats();
    renderControls();
    renderTabs();
    renderList();
  }

  async function runDetectBatch() {
    if (state.running || !state.items.length) return;
    state.running = true;
    state.paused = false;
    state.stopRequested = false;
    state.done = 0;
    state.target = state.items.length;
    state.statusMsg = 'Identificando livros sem capa e documentos de texto...';
    renderControls();

    try {
      for (let i = 0; i < state.items.length; i++) {
        await waitIfPaused();
        if (state.stopRequested || destroyed) break;
        const it = state.items[i];
        state.currentTitle = it.title || it.fileName || '';
        state.statusMsg = `Analisando capa ${i + 1}/${state.items.length}...`;
        renderControls();
        try {
          const res = await analyzeLibraryBookCover(it);
          if (res && res.ok) {
            it.coverStatus = res.status || 'no_cover';
            it.coverStatusLabel = res.label || '';
            it.needsCover = Boolean(res.needsCover);
          }
        } catch (err) { /* noop */ }
        state.done = i + 1;
        if (i % 4 === 0 || i === state.items.length - 1) { renderStats(); renderTabs(); }
      }
      const c = computeCounts();
      state.statusMsg = state.stopRequested
        ? `Análise parada em ${state.done}/${state.target}.`
        : `Concluído: ${c.textOnly} ${Number(c.textOnly)===1?'documento':'documentos'} de texto sem capa, ${c.noCover} sem capa.`;
    } finally {
      state.running = false;
      state.paused = false;
      state.currentTitle = '';
      if (!destroyed) renderAll();
    }
  }

  async function runExtractPdfBatch() {
    if (state.running) return;
    const queue = state.items.filter((it) => String(it.format || '').toLowerCase() === 'pdf');
    if (!queue.length) { onToast('Nenhum PDF na página principal atual.'); return; }

    state.running = true;
    state.paused = false;
    state.stopRequested = false;
    state.done = 0;
    state.target = queue.length;
    state.okCount = 0;
    state.failCount = 0;
    state.statusMsg = 'Extraindo capas em alta qualidade dos PDFs...';
    renderControls();

    try {
      for (let i = 0; i < queue.length; i++) {
        await waitIfPaused();
        if (state.stopRequested || destroyed) break;
        const it = queue[i];
        state.currentTitle = it.title || it.fileName || '';
        state.statusMsg = `Extraindo capa PDF ${i + 1}/${queue.length}...`;
        renderControls();
        try {
          const res = await extractLibraryPdfCover(it, { maxWidth: 560 });
          if (res && res.ok && res.coverPath) {
            it.coverPath = res.coverPath;
            it.coverStatus = 'has_saved_cover';
            it.needsCover = false;
            state.okCount++;
            onCoverUpdated(it, res.coverPath);
          } else {
            state.failCount++;
          }
        } catch (err) {
          state.failCount++;
        }
        state.done = i + 1;
        if (i % 3 === 0 || i === queue.length - 1) renderStats();
      }
      state.statusMsg = `Extração concluída: ${state.okCount} ${Number(state.okCount)===1?'capa':'capas'} salva(s), ${state.failCount} ${Number(state.failCount)===1?'falha':'falhas'}.`;
      onToast(state.statusMsg);
    } finally {
      state.running = false;
      state.paused = false;
      state.currentTitle = '';
      if (!destroyed) renderAll();
    }
  }

  listEl?.addEventListener('click', async (ev) => {
    const items = getFilteredItems();

    const extBtn = ev.target.closest('[data-cov-extract-idx]');
    if (extBtn && !state.running && !state.busyBookId) {
      const it = items[Number(extBtn.getAttribute('data-cov-extract-idx'))];
      if (!it) return;
      state.busyBookId = it.id;
      renderList();
      try {
        const res = await extractLibraryPdfCover(it, { maxWidth: 560 });
        if (res && res.ok && res.coverPath) {
          it.coverPath = res.coverPath;
          it.coverStatus = 'has_saved_cover';
          it.needsCover = false;
          onCoverUpdated(it, res.coverPath);
          onToast(`Capa extraída do PDF: ${it.title}`);
        }
      } catch (err) {
        onToast((err && err.message) || 'Falha ao extrair capa do PDF.');
      } finally {
        state.busyBookId = 0;
        if (!destroyed) renderAll();
      }
      return;
    }

    const googleBtn = ev.target.closest('[data-cov-google-idx]');
    if (googleBtn && !state.running && !state.busyBookId) {
      const it = items[Number(googleBtn.getAttribute('data-cov-google-idx'))];
      if (!it) return;
      state.busyBookId = it.id;
      renderList();
      try {
        const res = await pickBookCoverFromGoogleImages(it, { maxWidth: 560 });
        if (res && res.ok && res.coverPath) {
          it.coverPath = res.coverPath;
          it.coverStatus = 'has_saved_cover';
          it.needsCover = false;
          onCoverUpdated(it, res.coverPath);
          onToast(`Capa atualizada: ${it.title}`);
        }
      } catch (err) {
        onToast((err && err.message) || 'Erro ao abrir Google Imagens.');
      } finally {
        state.busyBookId = 0;
        if (!destroyed) renderAll();
      }
      return;
    }

    const clrBtn = ev.target.closest('[data-cov-clear-idx]');
    if (clrBtn && !state.running && !state.busyBookId) {
      const it = items[Number(clrBtn.getAttribute('data-cov-clear-idx'))];
      if (!it) return;
      state.busyBookId = it.id;
      renderList();
      try {
        await clearLibraryBookCover(it);
        it.coverPath = '';
        it.coverStatus = 'unchecked';
        it.needsCover = true;
        onCoverUpdated(it, '');
        onToast('Capa salva removida.');
      } catch (err) {
        onToast((err && err.message) || 'Erro ao limpar capa.');
      } finally {
        state.busyBookId = 0;
        if (!destroyed) renderAll();
      }
    }
  });

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') closeLibraryCoverManagerModal({ removeFromTabs: true });
  };
  window.addEventListener('keydown', onKeyDown);

  activeCleanup = ({ removeFromTabs = true } = {}) => {
    destroyed = true;
    state.stopRequested = true;
    state.paused = false;
    window.removeEventListener('keydown', onKeyDown);
    if (backdrop.isConnected) backdrop.remove();
    if (removeFromTabs) {
      removeTab(TAB_ID, { invokeOnClose: false, activatePrevious: true });
    }
  };

  const closeOrMinimize = () => {
    if (state.running && !state.paused) {
      backdrop.setAttribute('data-tab-hidden', '1');
      backdrop.style.display = 'none';
      updateTabMeta(TAB_ID, { pinned: true, pinnedLabel: '2º plano' });
      onToast('Capas da Biblioteca fixada nas Abas em segundo plano. Pause a tarefa para liberar a aba.');
      return;
    }
    closeLibraryCoverManagerModal({ removeFromTabs: true });
  };

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) closeOrMinimize();
  });
  backdrop.querySelector('#lib-cov-close')?.addEventListener('click', closeOrMinimize);

  registerOrActivateTab({
    id: TAB_ID,
    kind: 'panel',
    title: 'Capas da Biblioteca',
    subtitle: `${scopeLabel} (${list.length} livros)`,
    icon: 'library',
    activate: true,
    onActivate: () => { if (backdrop && backdrop.isConnected) backdrop.style.display = 'flex'; },
    onClose: ({ keepTab = false } = {}) => {
      if (keepTab && backdrop && backdrop.isConnected) backdrop.style.display = 'none';
      else closeLibraryCoverManagerModal({ removeFromTabs: false });
    },
    getPreviewEl: () => backdrop.querySelector('.lib-dialog-sheet')
  });

  renderAll();

  if (initialAction === 'detect') {
    runDetectBatch();
  } else if (initialAction === 'extract_pdf') {
    runExtractPdfBatch();
  } else if (initialAction === 'download_internet') {
    state.statusMsg = 'Toque em "Google Imagens" no livro desejado para escolher a melhor capa.';
    renderControls();
  }
}

// FIM library-cover-manager.js

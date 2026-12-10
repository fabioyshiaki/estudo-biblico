/**
 * Gerenciador de Capas em Lote da Biblioteca (v1.0).
 * Opera diretamente sobre os livros atualmente carregados/filtrados na página principal
 * da Biblioteca:
 * - Identifica livros sem capa e documentos de texto sem capa (análise visual off-line).
 * - Extrai capas em alta qualidade direto do PDF em lote ou individualmente.
 * - Baixa capas da Internet pelos dados do livro (título, autor, editora) em lote ou individualmente.
 * - Integra-se ao Gerenciador de Abas (`app-tabs-manager.js`) sem duplicar janelas.
 */

import {
  analyzeLibraryBookCover,
  extractLibraryPdfCover,
  downloadLibraryBookCover,
  clearLibraryBookCover,
  getBookCoverDataUrl
} from '../formats/library-service.js';
import {
  registerOrActivateTab,
  removeTab
} from './app-tabs-manager.js';
import { renderUiIcon } from './ui-icons.js';

const TAB_ID = 'tool:library-covers';

let activeCleanup = null;
let activeBackdrop = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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

export function closeLibraryCoverManagerModal({ removeFromTabs = true } = {}) {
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
    filter: 'all',           // 'all' | 'no_cover' | 'text_only' | 'pdf_visual' | 'saved'
    downloadTarget: 'missing_and_text', // 'missing_and_text' | 'text_only' | 'all_page'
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
    const c = {
      total: state.items.length,
      saved: 0,
      pdfVisual: 0,
      textOnly: 0,
      noCover: 0,
      unchecked: 0
    };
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
        <span class="lib-ai-stat-sub">Prontos para baixar ou extrair</span>
      </div>
    `;
  }

  function renderControls() {
    if (!controlsEl) return;
    const pct = state.target > 0 ? Math.min(100, Math.round((state.done / state.target) * 100)) : 0;

    controlsEl.innerHTML = `
      <div style="font-size:12.3px;color:var(--text-muted);line-height:1.45;">
        Os lotes abaixo atuam exclusivamente sobre os <strong>${state.items.length} livros</strong> carregados na página principal atual da Biblioteca (<strong>${escapeHtml(scopeLabel)}</strong>).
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
          <button type="button" class="lib-btn lib-btn--primary lib-btn--sm" id="lib-cov-download-batch" ${!state.items.length ? 'disabled' : ''}>
            3. Baixar da Internet (Lote)
          </button>
          <select class="lib-ai-select" id="lib-cov-dl-target" style="min-height:30px;font-size:12px;">
            <option value="missing_and_text"${state.downloadTarget === 'missing_and_text' ? ' selected' : ''}>Baixar p/ sem capa e texto</option>
            <option value="text_only"${state.downloadTarget === 'text_only' ? ' selected' : ''}>Baixar só p/ documento de texto</option>
            <option value="all_page"${state.downloadTarget === 'all_page' ? ' selected' : ''}>Baixar p/ todos da página</option>
          </select>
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

    controlsEl.querySelector('#lib-cov-dl-target')?.addEventListener('change', (ev) => {
      state.downloadTarget = ev.target.value || 'missing_and_text';
    });
    controlsEl.querySelector('#lib-cov-detect-btn')?.addEventListener('click', runDetectBatch);
    controlsEl.querySelector('#lib-cov-extract-batch')?.addEventListener('click', runExtractPdfBatch);
    controlsEl.querySelector('#lib-cov-download-batch')?.addEventListener('click', runDownloadInternetBatch);
    controlsEl.querySelector('#lib-cov-pause')?.addEventListener('click', () => {
      state.paused = true;
      state.statusMsg = 'Processo pausado.';
      renderControls();
    });
    controlsEl.querySelector('#lib-cov-resume')?.addEventListener('click', () => {
      state.paused = false;
      state.statusMsg = 'Retomando...';
      renderControls();
    });
    controlsEl.querySelector('#lib-cov-stop')?.addEventListener('click', () => {
      state.stopRequested = true;
      state.paused = false;
      state.statusMsg = 'Interrompendo...';
      renderControls();
    });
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
      listEl.innerHTML = '<div class="lib-empty-card"><p>Nenhum livro nesta aba. Execute "Identificar Sem Capa e Texto" para classificar todos os itens da página.</p></div>';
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
                ${isBusy ? '...' : 'Extrair PDF'}
              </button>
            ` : ''}
            <button type="button" class="lib-btn lib-btn--sm lib-btn--soft" data-cov-dl-idx="${idx}" ${state.running || isBusy ? 'disabled' : ''}>
              ${isBusy ? '...' : 'Baixar Internet'}
            </button>
            ${it.coverPath ? `
              <button type="button" class="lib-btn lib-btn--sm" data-cov-clear-idx="${idx}" ${state.running || isBusy ? 'disabled' : ''} title="Remover capa salva e voltar ao padrão do arquivo">
                Limpar
              </button>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');

    // Hidrata miniaturas leves visíveis
    items.slice(0, 60).forEach((it) => {
      const box = listEl.querySelector(`[data-cov-thumb-id="${it.id}"]`);
      if (!box) return;
      getBookCoverDataUrl(it, { maxWidth: 180 }).then((url) => {
        if (destroyed || !url || !box.isConnected) return;
        box.innerHTML = `<img src="${url}" alt="" decoding="async" style="width:100%;height:100%;object-fit:cover;display:block;" />`;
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
    state.okCount = 0;
    state.failCount = 0;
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
            state.okCount++;
          } else {
            state.failCount++;
          }
        } catch (err) {
          state.failCount++;
        }

        state.done = i + 1;
        if (i % 4 === 0 || i === state.items.length - 1) {
          renderStats();
          renderTabs();
        }
      }
      const c = computeCounts();
      state.statusMsg = state.stopRequested
        ? `Análise parada em ${state.done}/${state.target}.`
        : `Concluído: ${c.textOnly} documento(s) de texto sem capa, ${c.noCover} sem capa, ${c.pdfVisual} com capa no PDF.`;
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
    if (!queue.length) {
      onToast('Nenhum PDF na página principal atual.');
      return;
    }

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
      state.statusMsg = state.stopRequested
        ? `Extração parada em ${state.done}/${state.target} (${state.okCount} salva(s)).`
        : `Extração concluída: ${state.okCount} capa(s) salva(s) em alta qualidade, ${state.failCount} falha(s).`;
      onToast(state.statusMsg);
    } finally {
      state.running = false;
      state.paused = false;
      state.currentTitle = '';
      if (!destroyed) renderAll();
    }
  }

  async function runDownloadInternetBatch() {
    if (state.running || !state.items.length) return;

    // Se o usuário pediu para baixar só para sem capa / texto e ainda não analisou, analisa primeiro
    if (state.downloadTarget !== 'all_page' && state.items.some((x) => x.coverStatus === 'unchecked')) {
      await runDetectBatch();
      if (destroyed || state.stopRequested) return;
    }

    const queue = state.items.filter((it) => {
      if (state.downloadTarget === 'all_page') return true;
      if (state.downloadTarget === 'text_only') return it.coverStatus === 'text_only_doc';
      return it.needsCover || it.coverStatus === 'text_only_doc' || it.coverStatus === 'blank_cover' || it.coverStatus === 'no_cover';
    });

    if (!queue.length) {
      onToast('Nenhum livro da página atende ao filtro selecionado para download de capa.');
      return;
    }

    state.running = true;
    state.paused = false;
    state.stopRequested = false;
    state.done = 0;
    state.target = queue.length;
    state.okCount = 0;
    state.failCount = 0;
    state.statusMsg = 'Baixando capas da Internet pelos dados do livro...';
    renderControls();

    try {
      for (let i = 0; i < queue.length; i++) {
        await waitIfPaused();
        if (state.stopRequested || destroyed) break;

        const it = queue[i];
        state.currentTitle = it.title || it.fileName || '';
        state.statusMsg = `Buscando capa ${i + 1}/${queue.length} na Internet...`;
        renderControls();

        try {
          const res = await downloadLibraryBookCover(it, { maxWidth: 560 });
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
        renderStats();
      }
      state.statusMsg = state.stopRequested
        ? `Download parado em ${state.done}/${state.target} (${state.okCount} capa(s) baixada(s)).`
        : `Download concluído: ${state.okCount} capa(s) baixada(s), ${state.failCount} não encontrada(s).`;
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

    const dlBtn = ev.target.closest('[data-cov-dl-idx]');
    if (dlBtn && !state.running && !state.busyBookId) {
      const it = items[Number(dlBtn.getAttribute('data-cov-dl-idx'))];
      if (!it) return;
      state.busyBookId = it.id;
      renderList();
      try {
        const res = await downloadLibraryBookCover(it, { maxWidth: 560 });
        if (res && res.ok && res.coverPath) {
          it.coverPath = res.coverPath;
          it.coverStatus = 'has_saved_cover';
          it.needsCover = false;
          onCoverUpdated(it, res.coverPath);
          onToast(`Capa baixada da Internet: ${it.title}`);
        } else {
          onToast((res && res.message) || 'Capa não encontrada na Internet para este livro.');
        }
      } catch (err) {
        onToast((err && err.message) || 'Erro ao baixar capa da Internet.');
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

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) closeLibraryCoverManagerModal({ removeFromTabs: true });
  });
  backdrop.querySelector('#lib-cov-close')?.addEventListener('click', () => {
    closeLibraryCoverManagerModal({ removeFromTabs: true });
  });

  registerOrActivateTab({
    id: TAB_ID,
    kind: 'panel',
    title: 'Capas da Biblioteca',
    subtitle: `${scopeLabel} (${list.length} livros)`,
    icon: 'library',
    activate: true,
    onActivate: () => {
      if (backdrop && backdrop.isConnected) backdrop.style.display = 'flex';
    },
    onClose: ({ keepTab = false } = {}) => {
      if (keepTab && backdrop && backdrop.isConnected) {
        backdrop.style.display = 'none';
      } else {
        closeLibraryCoverManagerModal({ removeFromTabs: false });
      }
    },
    getPreviewEl: () => backdrop.querySelector('.lib-dialog-sheet')
  });

  renderAll();

  if (initialAction === 'detect') {
    runDetectBatch();
  } else if (initialAction === 'extract_pdf') {
    runExtractPdfBatch();
  } else if (initialAction === 'download_internet') {
    runDownloadInternetBatch();
  }
}

// FIM library-cover-manager.js

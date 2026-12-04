/**
 * Painéis laterais independentes do leitor da Biblioteca (v6):
 * 1. Capítulos / Sumário (`renderReaderTocDrawer`) — PDF e EPUB
 * 2. Marcações (`renderReaderBookmarksDrawer`) — totalmente separado do sumário,
 *    com cores (Estudo, Sermão, Dúvida, Citação), notas pessoais e filtros.
 */

import {
  BOOKMARK_COLORS,
  upsertBookTocEntry,
  deleteBookTocEntry,
  saveBookBookmark,
  deleteBookBookmark
} from '../formats/library-study-service.js';
import { renderUiIcon } from './ui-icons.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getColorMeta(colorId) {
  return BOOKMARK_COLORS.find((c) => c.id === colorId) || BOOKMARK_COLORS[0];
}

function formatSourceLabel(src) {
  if (src === 'ai') return 'IA';
  if (src === 'user') return 'Manual';
  return 'Nativo';
}

export function ensureReaderStudyPanelsStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('lib-reader-study-panels-styles')) return;

  const style = document.createElement('style');
  style.id = 'lib-reader-study-panels-styles';
  style.textContent = `
    .lib-study-form {
      display: flex;
      flex-direction: column;
      gap: 7px;
      padding: 9px 10px;
      border-radius: var(--v3-radius-ctrl, 8px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      margin-bottom: 10px;
    }
    .lib-study-row-between {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
    }
    .lib-study-badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 6px;
      border-radius: var(--v3-radius-tag, 6px);
      font-size: 10.8px;
      font-weight: 700;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-muted, #5d646d);
      flex-shrink: 0;
    }
    .lib-study-toc-row {
      display: flex;
      align-items: stretch;
      gap: 4px;
      margin-bottom: 3px;
    }
    .lib-study-toc-row .lib-toc-item {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      text-align: left;
    }
    .lib-study-toc-title {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
      min-width: 0;
    }
    .lib-bm-card {
      padding: 9px 10px;
      border-radius: var(--v3-radius-ctrl, 8px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      border-left: 4px solid var(--bm-color, #2563eb);
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 5px;
      margin-bottom: 7px;
    }
    .lib-bm-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 6px;
    }
    .lib-bm-jump {
      border: 0;
      background: transparent;
      padding: 0;
      text-align: left;
      color: var(--text-main, #1f2328);
      cursor: pointer;
      flex: 1;
      min-width: 0;
      font-family: inherit;
    }
    .lib-bm-label {
      font-size: 13.4px;
      font-weight: 700;
      line-height: 1.3;
      word-break: break-word;
    }
    .lib-bm-note {
      font-size: 12.4px;
      line-height: 1.42;
      color: var(--text-muted, #5d646d);
      white-space: pre-wrap;
      word-break: break-word;
    }
    .lib-bm-color-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-height: 28px;
      padding: 0 9px;
      border-radius: var(--v3-radius-tag, 6px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .lib-bm-color-btn.is-active {
      border-color: var(--bm-color, #2563eb);
      box-shadow: inset 0 0 0 1px var(--bm-color, #2563eb);
    }
    .lib-bm-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--bm-color, #2563eb);
      flex-shrink: 0;
    }
    .lib-study-textarea {
      width: 100%;
      min-height: 54px;
      padding: 7px 9px;
      border-radius: var(--v3-radius-ctrl, 8px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13px;
      resize: vertical;
      box-sizing: border-box;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Encontra o índice da entrada de sumário ativa para a página/capítulo atual.
 */
export function findActiveTocIndex(tocItems = [], { isPdf = false, currentPage = 1, currentChapter = 0 } = {}) {
  if (!Array.isArray(tocItems) || !tocItems.length) return -1;
  if (!isPdf) {
    let exact = -1;
    for (let i = 0; i < tocItems.length; i++) {
      if (Number(tocItems[i].chapterIndex) === currentChapter) {
        exact = i;
        break;
      }
    }
    return exact;
  }
  let best = -1;
  for (let i = 0; i < tocItems.length; i++) {
    const p = Number(tocItems[i].pageNumber) || 0;
    if (p > 0 && p <= currentPage) {
      best = i;
    }
  }
  return best;
}

// ============================================================================
// 1. PAINEL DE CAPÍTULOS / SUMÁRIO (PDF E EPUB)
// ============================================================================

export function renderReaderTocDrawer({
  hostEl,
  book,
  isPdf,
  tocItems = [],
  currentPage = 1,
  currentChapter = 0,
  panelState = {},
  onJumpPdfPage = () => {},
  onJumpEpubChapter = () => {},
  onSyncPdfOutline = null,
  onTocChanged = async () => {},
  onClose = () => {},
  onToast = () => {}
}) {
  if (!hostEl) return;
  ensureReaderStudyPanelsStyles();

  const filterQ = String(panelState.tocFilter || '');
  const showAddForm = Boolean(panelState.tocShowAddForm);
  const normQ = filterQ.trim().toLowerCase();

  const items = Array.isArray(tocItems) ? tocItems : [];
  const activeIdx = findActiveTocIndex(items, { isPdf, currentPage, currentChapter });

  const filtered = normQ
    ? items.filter((it) => String(it.title || it.label || '').toLowerCase().includes(normQ))
    : items;

  const canEditDb = Boolean(book && book.id);

  hostEl.innerHTML = `
    <aside class="lib-reader-drawer">
      <div class="lib-reader-drawer-head">
        <strong>Capítulos / Sumário (${items.length})</strong>
        <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-drw-close" aria-label="Fechar sumário">
          ${renderUiIcon('close', { size: 15 })}
        </button>
      </div>

      <div class="lib-reader-drawer-body">
        <div style="display:flex;gap:6px;margin-bottom:8px;">
          <input
            type="search"
            class="lib-search-input"
            id="lib-toc-filter-inp"
            placeholder="Filtrar capítulos ou divisões..."
            value="${escapeHtml(filterQ)}"
            style="min-height:34px;flex:1;"
          />
          ${canEditDb ? `
            <button type="button" class="lib-btn lib-btn--sm${showAddForm ? ' lib-btn--primary' : ''}" id="lib-toc-toggle-add" title="Adicionar divisão manual na posição atual">
              + Cap.
            </button>
          ` : ''}
        </div>

        ${showAddForm && canEditDb ? `
          <form class="lib-study-form" id="lib-toc-add-form">
            <div style="font-size:12px;font-weight:700;color:var(--accent);">
              Adicionar ao sumário (${isPdf ? `Pág. ${currentPage}` : `Cap. ${currentChapter + 1}`})
            </div>
            <input
              type="text"
              class="lib-search-input"
              id="lib-toc-new-title"
              placeholder="Ex.: Capítulo 3 — A Nova Aliança"
              style="min-height:34px;"
              required
            />
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              ${isPdf ? `
                <input
                  type="number"
                  min="1"
                  class="lib-search-input"
                  id="lib-toc-new-page"
                  value="${currentPage}"
                  style="width:86px;min-height:32px;"
                  title="Número da página"
                />
              ` : ''}
              <select class="lib-ai-select" id="lib-toc-new-level" style="min-height:32px;flex:1;">
                <option value="0">Parte / Capítulo principal</option>
                <option value="1">Subcapítulo</option>
                <option value="2">Seção</option>
              </select>
              <button type="submit" class="lib-btn lib-btn--primary lib-btn--sm">Salvar</button>
            </div>
          </form>
        ` : ''}

        ${isPdf && !items.length && typeof onSyncPdfOutline === 'function' ? `
          <div class="lib-study-form">
            <div style="font-size:12.5px;color:var(--text-muted);line-height:1.45;">
              Nenhum sumário salvo para este PDF ainda. Você pode ler o sumário embutido do arquivo, adicionar divisões manualmente acima ou enviar o livro ao <strong>Notebook</strong> para extrair o sumário completo pela IA.
            </div>
            <div>
              <button type="button" class="lib-btn lib-btn--soft lib-btn--sm" id="lib-toc-sync-pdf">
                Ler sumário embutido do PDF
              </button>
            </div>
          </div>
        ` : ''}

        <div>
          ${filtered.length
            ? filtered.map((item) => {
                const origIdx = items.indexOf(item);
                const padLeft = 10 + (Math.min(3, Number(item.level) || 0) * 14);
                const isAct = origIdx === activeIdx;
                const posLabel = isPdf
                  ? (Number(item.pageNumber) > 0 ? `p. ${item.pageNumber}` : '')
                  : (Number(item.chapterIndex) >= 0 ? `cap. ${Number(item.chapterIndex) + 1}` : '');
                const srcTag = item.source && item.source !== 'native' ? formatSourceLabel(item.source) : '';
                const hasDbId = Number(item.id) > 0;

                return `
                  <div class="lib-study-toc-row">
                    <button
                      type="button"
                      class="lib-toc-item${isAct ? ' is-active' : ''}"
                      style="padding-left:${padLeft}px;"
                      data-toc-jump-idx="${origIdx}"
                      title="${escapeHtml(item.chapterSummary || item.title || item.label || '')}"
                    >
                      <span class="lib-study-toc-title">${escapeHtml(item.title || item.label || '')}</span>
                      <span style="display:inline-flex;align-items:center;gap:4px;flex-shrink:0;">
                        ${srcTag ? `<span class="lib-study-badge">${escapeHtml(srcTag)}</span>` : ''}
                        ${posLabel ? `<span class="lib-study-badge">${escapeHtml(posLabel)}</span>` : ''}
                      </span>
                    </button>
                    ${hasDbId ? `
                      <button
                        type="button"
                        class="lib-btn lib-btn--icon lib-btn--sm"
                        data-toc-del-id="${item.id}"
                        title="Remover entrada do sumário"
                        aria-label="Remover"
                        style="flex-shrink:0;"
                      >&times;</button>
                    ` : ''}
                  </div>
                `;
              }).join('')
            : `<p style="font-size:13px;color:var(--text-muted);">${normQ ? 'Nenhum capítulo encontrado para esse filtro.' : 'Sem capítulos cadastrados.'}</p>`}
        </div>
      </div>
    </aside>
  `;

  const rerender = () => renderReaderTocDrawer({
    hostEl, book, isPdf, tocItems, currentPage, currentChapter, panelState,
    onJumpPdfPage, onJumpEpubChapter, onSyncPdfOutline, onTocChanged, onClose, onToast
  });

  hostEl.querySelector('#lib-drw-close')?.addEventListener('click', onClose);

  hostEl.querySelector('#lib-toc-filter-inp')?.addEventListener('input', (ev) => {
    panelState.tocFilter = ev.target.value || '';
    rerender();
    const inp = hostEl.querySelector('#lib-toc-filter-inp');
    if (inp) {
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    }
  });

  hostEl.querySelector('#lib-toc-toggle-add')?.addEventListener('click', () => {
    panelState.tocShowAddForm = !panelState.tocShowAddForm;
    rerender();
  });

  hostEl.querySelector('#lib-toc-sync-pdf')?.addEventListener('click', async () => {
    if (typeof onSyncPdfOutline === 'function') {
      await onSyncPdfOutline();
    }
  });

  hostEl.querySelector('#lib-toc-add-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!canEditDb) return;
    const titleVal = (hostEl.querySelector('#lib-toc-new-title')?.value || '').trim();
    const levelVal = Number(hostEl.querySelector('#lib-toc-new-level')?.value) || 0;
    const pageVal = isPdf
      ? Math.max(1, Number(hostEl.querySelector('#lib-toc-new-page')?.value) || currentPage)
      : 0;
    if (!titleVal) return;

    await upsertBookTocEntry(book.id, {
      title: titleVal,
      level: levelVal,
      pageNumber: pageVal,
      chapterIndex: isPdf ? -1 : currentChapter,
      source: 'user'
    });
    panelState.tocShowAddForm = false;
    onToast('Divisão adicionada ao sumário.');
    await onTocChanged();
  });

  hostEl.querySelectorAll('[data-toc-jump-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-toc-jump-idx'));
      const it = items[idx];
      if (!it) return;
      onClose();
      if (isPdf) {
        const pNum = Math.max(1, Number(it.pageNumber) || 1);
        onJumpPdfPage(pNum - 1);
      } else {
        const chIdx = Math.max(0, Number(it.chapterIndex) || 0);
        onJumpEpubChapter(chIdx, it.fragment || '');
      }
    });
  });

  hostEl.querySelectorAll('[data-toc-del-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-toc-del-id'));
      if (!id) return;
      await deleteBookTocEntry(id);
      onToast('Entrada removida do sumário.');
      await onTocChanged();
    });
  });
}

// ============================================================================
// 2. PAINEL DE MARCAÇÕES SEPARADO (NOTAS, CORES E DESTAQUES)
// ============================================================================

export function renderReaderBookmarksDrawer({
  hostEl,
  book,
  isPdf,
  bookmarks = [],
  currentPage = 1,
  currentChapter = 0,
  currentChapterLabel = '',
  panelState = {},
  onJumpPdfPage = () => {},
  onJumpEpubChapter = () => {},
  onBookmarksChanged = async () => {},
  onClose = () => {},
  onToast = () => {}
}) {
  if (!hostEl) return;
  ensureReaderStudyPanelsStyles();

  const filterKind = String(panelState.bmFilterKind || 'all'); // 'all' | 'user' | 'ai_highlight'
  const filterColor = String(panelState.bmFilterColor || 'all'); // 'all' | 'study' | 'sermon' | 'question' | 'quote'
  const editItem = panelState.bmEditing || null;
  const selectedColor = String(panelState.bmSelectedColor || (editItem && editItem.color) || 'study');
  const defaultLabel = editItem
    ? editItem.label
    : (isPdf ? `Página ${currentPage}` : (currentChapterLabel || `Capítulo ${currentChapter + 1}`));
  const defaultNote = editItem ? (editItem.note || '') : '';

  const allList = Array.isArray(bookmarks) ? bookmarks : [];
  const filtered = allList.filter((bm) => {
    if (filterKind !== 'all' && bm.kind !== filterKind) return false;
    if (filterColor !== 'all' && bm.color !== filterColor) return false;
    return true;
  });

  const canSave = Boolean(book && book.id);

  hostEl.innerHTML = `
    <aside class="lib-reader-drawer">
      <div class="lib-reader-drawer-head">
        <strong>Marcações (${allList.length})</strong>
        <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-drw-close" aria-label="Fechar marcações">
          ${renderUiIcon('close', { size: 15 })}
        </button>
      </div>

      <div class="lib-reader-drawer-body">
        ${canSave ? `
          <form class="lib-study-form" id="lib-bm-form">
            <div class="lib-study-row-between">
              <strong style="font-size:12.4px;color:var(--accent);">
                ${editItem ? 'Editar marcação' : `Marcar posição atual (${isPdf ? `Pág. ${currentPage}` : `Cap. ${currentChapter + 1}`})`}
              </strong>
              ${editItem ? '<button type="button" class="lib-btn lib-btn--sm" id="lib-bm-cancel-edit">Cancelar</button>' : ''}
            </div>

            <input
              type="text"
              class="lib-search-input"
              id="lib-bm-label"
              value="${escapeHtml(defaultLabel)}"
              placeholder="Título da marcação..."
              style="min-height:34px;"
              required
            />

            <textarea
              class="lib-study-textarea"
              id="lib-bm-note"
              placeholder="Anotação pessoal sobre este trecho (opcional)..."
            >${escapeHtml(defaultNote)}</textarea>

            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              ${BOOKMARK_COLORS.map((c) => `
                <button
                  type="button"
                  class="lib-bm-color-btn${selectedColor === c.id ? ' is-active' : ''}"
                  style="--bm-color:${c.hex};"
                  data-bm-pick-color="${c.id}"
                >
                  <span class="lib-bm-dot"></span>
                  <span>${c.label}</span>
                </button>
              `).join('')}
            </div>

            <div style="display:flex;justify-content:flex-end;">
              <button type="submit" class="lib-btn lib-btn--primary lib-btn--sm">
                ${editItem ? 'Atualizar marcação' : 'Salvar marcação'}
              </button>
            </div>
          </form>
        ` : ''}

        <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px;">
          <button type="button" class="lib-chip${filterKind === 'all' ? ' is-active' : ''}" data-bm-fkind="all">Todas</button>
          <button type="button" class="lib-chip${filterKind === 'user' ? ' is-active' : ''}" data-bm-fkind="user">Minhas</button>
          <button type="button" class="lib-chip${filterKind === 'ai_highlight' ? ' is-active' : ''}" data-bm-fkind="ai_highlight">Destaques IA</button>
        </div>

        <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:10px;">
          <button type="button" class="lib-chip${filterColor === 'all' ? ' is-active' : ''}" data-bm-fcolor="all">Todas cores</button>
          ${BOOKMARK_COLORS.map((c) => `
            <button type="button" class="lib-chip${filterColor === c.id ? ' is-active' : ''}" data-bm-fcolor="${c.id}">
              ${c.label}
            </button>
          `).join('')}
        </div>

        <div>
          ${filtered.length
            ? filtered.map((bm) => {
                const cm = getColorMeta(bm.color);
                const posLbl = isPdf
                  ? `Pág. ${Math.max(1, Number(bm.pageNumber) || 1)}`
                  : `Cap. ${Math.max(1, (Number(bm.chapterIndex) || 0) + 1)}`;
                return `
                  <div class="lib-bm-card" style="--bm-color:${cm.hex};">
                    <div class="lib-bm-head">
                      <button type="button" class="lib-bm-jump" data-bm-jump-id="${bm.id}">
                        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-bottom:3px;">
                          <span class="lib-study-badge">${escapeHtml(posLbl)}</span>
                          <span class="lib-study-badge">${escapeHtml(cm.label)}</span>
                          ${bm.kind === 'ai_highlight' ? '<span class="lib-study-badge">IA</span>' : ''}
                        </div>
                        <div class="lib-bm-label">${escapeHtml(bm.label)}</div>
                        ${bm.note ? `<div class="lib-bm-note">${escapeHtml(bm.note)}</div>` : ''}
                      </button>
                      <div style="display:inline-flex;gap:4px;flex-shrink:0;">
                        <button type="button" class="lib-btn lib-btn--sm" data-bm-edit-id="${bm.id}" title="Editar marcação">Editar</button>
                        <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" data-bm-del-id="${bm.id}" title="Excluir marcação">&times;</button>
                      </div>
                    </div>
                  </div>
                `;
              }).join('')
            : '<p style="font-size:13px;color:var(--text-muted);">Nenhuma marcação salva neste filtro.</p>'}
        </div>
      </div>
    </aside>
  `;

  const rerender = () => renderReaderBookmarksDrawer({
    hostEl, book, isPdf, bookmarks, currentPage, currentChapter, currentChapterLabel,
    panelState, onJumpPdfPage, onJumpEpubChapter, onBookmarksChanged, onClose, onToast
  });

  hostEl.querySelector('#lib-drw-close')?.addEventListener('click', onClose);

  hostEl.querySelector('#lib-bm-cancel-edit')?.addEventListener('click', () => {
    panelState.bmEditing = null;
    panelState.bmSelectedColor = 'study';
    rerender();
  });

  hostEl.querySelectorAll('[data-bm-pick-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      panelState.bmSelectedColor = btn.getAttribute('data-bm-pick-color') || 'study';
      const curLabel = hostEl.querySelector('#lib-bm-label')?.value;
      const curNote = hostEl.querySelector('#lib-bm-note')?.value;
      rerender();
      const lInp = hostEl.querySelector('#lib-bm-label');
      const nInp = hostEl.querySelector('#lib-bm-note');
      if (lInp && curLabel !== undefined) lInp.value = curLabel;
      if (nInp && curNote !== undefined) nInp.value = curNote;
    });
  });

  hostEl.querySelectorAll('[data-bm-fkind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      panelState.bmFilterKind = btn.getAttribute('data-bm-fkind') || 'all';
      rerender();
    });
  });

  hostEl.querySelectorAll('[data-bm-fcolor]').forEach((btn) => {
    btn.addEventListener('click', () => {
      panelState.bmFilterColor = btn.getAttribute('data-bm-fcolor') || 'all';
      rerender();
    });
  });

  hostEl.querySelector('#lib-bm-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!canSave) return;
    const labelVal = (hostEl.querySelector('#lib-bm-label')?.value || '').trim();
    const noteVal = (hostEl.querySelector('#lib-bm-note')?.value || '').trim();
    const isEditing = Boolean(editItem && editItem.id);

    await saveBookBookmark(book.id, {
      id: isEditing ? editItem.id : 0,
      pageNumber: isEditing ? (Number(editItem.pageNumber) || 0) : (isPdf ? currentPage : 0),
      chapterIndex: isEditing ? Number(editItem.chapterIndex) : (isPdf ? -1 : currentChapter),
      label: labelVal,
      note: noteVal,
      color: selectedColor,
      kind: isEditing ? (editItem.kind || 'user') : 'user'
    });

    panelState.bmEditing = null;
    panelState.bmSelectedColor = 'study';
    onToast(isEditing ? 'Marcação atualizada.' : 'Marcação salva.');
    await onBookmarksChanged();
  });

  hostEl.querySelectorAll('[data-bm-jump-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.getAttribute('data-bm-jump-id'));
      const bm = allList.find((x) => Number(x.id) === id);
      if (!bm) return;
      onClose();
      if (isPdf) {
        onJumpPdfPage(Math.max(0, (Number(bm.pageNumber) || 1) - 1));
      } else {
        onJumpEpubChapter(Math.max(0, Number(bm.chapterIndex) || 0), '');
      }
    });
  });

  hostEl.querySelectorAll('[data-bm-edit-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.getAttribute('data-bm-edit-id'));
      const bm = allList.find((x) => Number(x.id) === id);
      if (!bm) return;
      panelState.bmEditing = bm;
      panelState.bmSelectedColor = bm.color || 'study';
      rerender();
    });
  });

  hostEl.querySelectorAll('[data-bm-del-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-bm-del-id'));
      if (!id) return;
      await deleteBookBookmark(id);
      if (panelState.bmEditing && Number(panelState.bmEditing.id) === id) {
        panelState.bmEditing = null;
      }
      onToast('Marcação removida.');
      await onBookmarksChanged();
    });
  });
}

// FIM library-reader-panels.js

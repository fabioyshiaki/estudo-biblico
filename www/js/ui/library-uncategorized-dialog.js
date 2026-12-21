/**
 * Janela de livros sem classificação Pessoal (pedido do Fabio, 21/12/2026).
 *
 * Ao abrir/voltar à Biblioteca, a tela principal chama esta janela se a
 * consulta visível "Sem Pessoal" tiver pendências. A lista é paginada pela
 * mesma consulta do catálogo (ocultos e originais com versão corrigida
 * registrada ficam fora), com busca, classificação um a um, seleção de
 * vários para aplicar em lote e "Fazer depois". Adiar não grava dispensa:
 * quem chama só segura o aviso nesta abertura; na próxima, ele volta
 * enquanto houver livro sem classificação Pessoal.
 */

import {
  queryLibraryBooks,
  updateLibraryBookMeta
} from '../formats/library-service.js';
import { renderUiIcon } from './ui-icons.js';

const PAGE_SIZE = 80;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatCount(n) {
  return (Number(n) || 0).toLocaleString('pt-BR');
}

function normalizeCategoryPath(raw) {
  return String(raw || '')
    .split('/')
    .map((part) => part.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .join('/');
}

function bookMetaLine(book) {
  const parts = [];
  if (book.author) parts.push(String(book.author));
  const year = Math.trunc(Number(book.pubYear) || 0);
  if (year === -1) parts.push('Sem data');
  else if (year > 0) parts.push(String(year));
  if (book.format) parts.push(String(book.format).toUpperCase());
  if (book.fileName && book.fileName !== book.title) parts.push(String(book.fileName));
  return parts.join(' · ');
}

export function openUncategorizedPersonalDialog({
  dialogHostEl,
  groups = [],
  isDestroyed = () => false,
  isActive = () => true,
  onDeferred = () => {},
  onFinished = () => {},
  onToast = () => {}
} = {}) {
  if (!dialogHostEl) return () => {};

  const knownGroups = new Set(
    (Array.isArray(groups) ? groups : [])
      .map((g) => normalizeCategoryPath(g && g.path))
      .filter(Boolean)
  );

  let closed = false;
  let busy = false;
  let loading = false;
  let changed = false;
  let query = '';
  let books = [];
  let totalPending = 0;
  let totalMatched = 0;
  let loadSeq = 0;
  let searchTimer = null;
  let statusMsg = '';
  let statusIsError = false;
  const selected = new Map(); // id -> livro (sobrevive à busca/paginação)

  dialogHostEl.innerHTML = `
    <div class="lib-dialog-backdrop" id="lib-uncat-bg">
      <div class="lib-dialog-sheet lib-uncat-sheet" role="dialog" aria-modal="true"
           aria-label="Livros sem classificação Pessoal">
        <div class="lib-dialog-head">
          <h3 class="lib-dialog-title">Livros sem classificação Pessoal</h3>
          <button type="button" class="lib-btn lib-btn--icon lib-btn--sm" id="lib-uncat-close"
                  aria-label="Fazer depois" title="Fazer depois">
            ${renderUiIcon('close', { size: 15 })}
          </button>
        </div>
        <div class="lib-dialog-body lib-uncat-body">
          <p class="lib-uncat-intro" id="lib-uncat-count">Conferindo os livros…</p>

          <div class="lib-field">
            <label class="lib-field-label" for="lib-uncat-search">Buscar entre os pendentes</label>
            <input type="search" class="lib-search-input" id="lib-uncat-search"
                   placeholder="Título, autor, editora, ano ou nome do arquivo..."
                   autocomplete="off" />
          </div>

          <div class="lib-uncat-apply">
            <div class="lib-field lib-uncat-category-field">
              <label class="lib-field-label" for="lib-uncat-category">
                Classificação Pessoal (escolha ou crie com "/")
              </label>
              <input type="text" class="lib-search-input" id="lib-uncat-category"
                     list="lib-uncat-category-list" autocomplete="off"
                     placeholder="Ex.: Teologia/Sistemática" />
              <datalist id="lib-uncat-category-list"></datalist>
            </div>
            <select class="lib-search-input lib-uncat-category-select" id="lib-uncat-category-select"
                    aria-label="Escolher classificação Pessoal existente"></select>
          </div>

          <div class="lib-toolbar-row lib-uncat-selection-bar">
            <span id="lib-uncat-selected-count">Nenhum livro selecionado</span>
            <span class="lib-uncat-selection-actions">
              <button type="button" class="lib-btn lib-btn--sm" id="lib-uncat-select-visible">
                Selecionar os mostrados
              </button>
              <button type="button" class="lib-btn lib-btn--sm" id="lib-uncat-clear-selection">
                Limpar seleção
              </button>
              <button type="button" class="lib-btn lib-btn--primary lib-btn--sm"
                      id="lib-uncat-apply-selected" disabled>
                Classificar selecionados
              </button>
            </span>
          </div>

          <div class="lib-uncat-status hidden" id="lib-uncat-status" role="status"></div>
          <div class="lib-uncat-list" id="lib-uncat-list"></div>
        </div>
        <div class="lib-uncat-footer">
          <span>Se deixar para depois, esta janela volta na próxima abertura da Biblioteca.</span>
          <button type="button" class="lib-btn" id="lib-uncat-later">Fazer depois</button>
        </div>
      </div>
    </div>
  `;

  const countEl = dialogHostEl.querySelector('#lib-uncat-count');
  const searchEl = dialogHostEl.querySelector('#lib-uncat-search');
  const categoryEl = dialogHostEl.querySelector('#lib-uncat-category');
  const categorySelectEl = dialogHostEl.querySelector('#lib-uncat-category-select');
  const categoryListEl = dialogHostEl.querySelector('#lib-uncat-category-list');
  const selectedCountEl = dialogHostEl.querySelector('#lib-uncat-selected-count');
  const applySelectedBtn = dialogHostEl.querySelector('#lib-uncat-apply-selected');
  const selectVisibleBtn = dialogHostEl.querySelector('#lib-uncat-select-visible');
  const clearSelectionBtn = dialogHostEl.querySelector('#lib-uncat-clear-selection');
  const statusEl = dialogHostEl.querySelector('#lib-uncat-status');
  const listEl = dialogHostEl.querySelector('#lib-uncat-list');
  const laterBtn = dialogHostEl.querySelector('#lib-uncat-later');
  const closeBtn = dialogHostEl.querySelector('#lib-uncat-close');

  function renderCategoryOptions() {
    const paths = Array.from(knownGroups)
      .sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const current = normalizeCategoryPath(categoryEl.value);
    categoryListEl.innerHTML = paths
      .map((path) => `<option value="${escapeHtml(path)}"></option>`)
      .join('');
    categorySelectEl.innerHTML =
      '<option value="">Classificações existentes…</option>' +
      paths.map((path) =>
        `<option value="${escapeHtml(path)}"${path === current ? ' selected' : ''}>${escapeHtml(path)}</option>`
      ).join('');
  }

  function setStatus(message = '', isError = false) {
    statusMsg = String(message || '');
    statusIsError = Boolean(isError);
    statusEl.textContent = statusMsg;
    statusEl.classList.toggle('hidden', !statusMsg);
    statusEl.classList.toggle('is-error', statusIsError);
  }

  function syncControls() {
    const selectedCount = selected.size;
    selectedCountEl.textContent = selectedCount
      ? `${formatCount(selectedCount)} ${selectedCount === 1 ? 'livro selecionado' : 'livros selecionados'}`
      : 'Nenhum livro selecionado';
    applySelectedBtn.disabled = busy || loading || selectedCount === 0;
    applySelectedBtn.textContent = selectedCount
      ? `Classificar selecionados (${formatCount(selectedCount)})`
      : 'Classificar selecionados';
    selectVisibleBtn.disabled = busy || loading || books.length === 0;
    clearSelectionBtn.disabled = busy || selectedCount === 0;
    laterBtn.disabled = busy;
    closeBtn.disabled = busy;
    searchEl.disabled = busy;
    categoryEl.disabled = busy;
    categorySelectEl.disabled = busy;
  }

  function renderCount() {
    if (loading && !books.length && !totalPending) {
      countEl.textContent = 'Conferindo os livros…';
      return;
    }
    const base = totalPending === 1
      ? 'Falta 1 livro sem classificação Pessoal.'
      : `Faltam ${formatCount(totalPending)} livros sem classificação Pessoal.`;
    countEl.textContent = query.trim()
      ? `${base} A busca mostra ${formatCount(totalMatched)} ${totalMatched === 1 ? 'deles' : 'deles'}.`
      : `${base} Classifique um a um ou selecione vários para aplicar a mesma classificação.`;
  }

  function renderList() {
    renderCount();
    if (!books.length) {
      listEl.innerHTML = loading
        ? '<p class="lib-uncat-empty">Carregando livros pendentes…</p>'
        : (query.trim()
          ? '<p class="lib-uncat-empty">Nenhum livro pendente combina com esta busca.</p>'
          : '<p class="lib-uncat-empty">Nenhum livro pendente.</p>');
      syncControls();
      return;
    }

    listEl.innerHTML = books.map((book) => {
      const id = Number(book.id) || 0;
      const checked = selected.has(id);
      const meta = bookMetaLine(book);
      return `
        <div class="lib-uncat-row${checked ? ' is-selected' : ''}" data-uncat-row="${id}">
          <label class="lib-uncat-check" title="Selecionar para classificar em lote">
            <input type="checkbox" data-uncat-check="${id}" ${checked ? 'checked' : ''}
                   ${busy ? 'disabled' : ''} aria-label="Selecionar ${escapeHtml(book.title || book.fileName || 'livro')}" />
          </label>
          <div class="lib-uncat-book">
            <div class="lib-uncat-book-title">${escapeHtml(book.title || book.fileName || 'Livro sem título')}</div>
            ${meta ? `<div class="lib-uncat-book-meta">${escapeHtml(meta)}</div>` : ''}
          </div>
          <button type="button" class="lib-btn lib-btn--soft lib-btn--sm"
                  data-uncat-apply-one="${id}" ${busy ? 'disabled' : ''}>
            Classificar
          </button>
        </div>
      `;
    }).join('') + (loading
      ? '<p class="lib-uncat-empty">Carregando mais livros…</p>'
      : (books.length < totalMatched
        ? '<p class="lib-uncat-empty">Continue rolando para carregar mais.</p>'
        : ''));
    syncControls();
  }

  async function loadPage({ append = false } = {}) {
    if (closed || busy) return;
    if (append && (loading || books.length >= totalMatched)) return;
    const seq = ++loadSeq;
    loading = true;
    renderList();
    try {
      const res = await queryLibraryBooks({
        tab: 'uncategorized',
        query,
        sortBy: 'title',
        limit: PAGE_SIZE,
        offset: append ? books.length : 0
      });
      if (closed || seq !== loadSeq || isDestroyed()) return;
      const items = Array.isArray(res && res.items) ? res.items : [];
      totalMatched = Number(res && res.total) || items.length;
      if (!query.trim()) totalPending = totalMatched;
      books = append ? [...books, ...items] : items;
      if (!append && !query.trim() && totalPending === 0) {
        finish();
        return;
      }
      setStatus(statusIsError ? statusMsg : '', statusIsError);
    } catch (err) {
      if (closed || seq !== loadSeq || isDestroyed()) return;
      setStatus((err && err.message) || 'Não foi possível carregar os livros pendentes.', true);
    } finally {
      if (!closed && seq === loadSeq) {
        loading = false;
        renderList();
      }
    }
  }

  function cleanup() {
    window.removeEventListener('keydown', onKeyDown, true);
    if (searchTimer) {
      window.clearTimeout(searchTimer);
      searchTimer = null;
    }
  }

  function closeInternal() {
    if (closed) return;
    closed = true;
    cleanup();
    dialogHostEl.innerHTML = '';
  }

  function defer() {
    if (busy || closed) return;
    closeInternal();
    onDeferred({ changed });
  }

  function finish() {
    if (closed) return;
    closeInternal();
    onFinished({ changed });
  }

  async function applyToBooks(targetBooks) {
    if (busy || closed) return;
    const categoryPath = normalizeCategoryPath(categoryEl.value);
    if (!categoryPath) {
      setStatus('Escolha ou escreva a classificação Pessoal antes de classificar.', true);
      categoryEl.focus();
      return;
    }
    const targets = (Array.isArray(targetBooks) ? targetBooks : [])
      .filter((book) => book && Number(book.id) > 0);
    if (!targets.length) return;

    busy = true;
    loadSeq += 1;
    loading = false;
    let done = 0;
    const failed = [];
    setStatus(`Classificando 0 de ${formatCount(targets.length)} em “${categoryPath}”…`);
    renderList();

    for (const book of targets) {
      try {
        // Só a classificação Pessoal: não marcar os metadados como
        // organizados, pois título/autor/gênero podem continuar pendentes.
        await updateLibraryBookMeta(book.id, { categoryPath });
        done += 1;
        changed = true;
        selected.delete(Number(book.id));
        totalPending = Math.max(0, totalPending - 1);
      } catch (err) {
        failed.push(book);
      }
      if (closed || isDestroyed()) return;
      setStatus(
        `Classificando ${formatCount(done + failed.length)} de ${formatCount(targets.length)} em “${categoryPath}”…`
      );
      renderCount();
    }

    busy = false;
    if (done > 0) {
      // A classificação pode ser nova: ela passa a existir no catálogo e
      // entra nas opções desta mesma janela para o próximo lote.
      let acc = '';
      for (const part of categoryPath.split('/')) {
        acc = acc ? `${acc}/${part}` : part;
        knownGroups.add(acc);
      }
      renderCategoryOptions();
      onToast(done === 1
        ? `1 livro classificado em “${categoryPath}”.`
        : `${formatCount(done)} livros classificados em “${categoryPath}”.`);
    }

    if (totalPending === 0 && failed.length === 0) {
      finish();
      return;
    }

    if (failed.length) {
      setStatus(
        `${formatCount(done)} ${done === 1 ? 'livro foi classificado' : 'livros foram classificados'}; ` +
        `${formatCount(failed.length)} ${failed.length === 1 ? 'não foi' : 'não foram'}. ` +
        'Os que falharam continuam selecionados para tentar de novo.',
        true
      );
    } else {
      setStatus('');
    }
    books = [];
    totalMatched = 0;
    await loadPage({ append: false });
  }

  function onKeyDown(ev) {
    if (closed || isDestroyed()) {
      cleanup();
      return;
    }
    if (!isActive()) return;
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
    defer();
  }
  window.addEventListener('keydown', onKeyDown, true);

  dialogHostEl.querySelector('#lib-uncat-bg')?.addEventListener('click', (ev) => {
    if (ev.target.id === 'lib-uncat-bg') defer();
  });
  closeBtn.addEventListener('click', defer);
  laterBtn.addEventListener('click', defer);

  searchEl.addEventListener('input', () => {
    query = searchEl.value || '';
    if (searchTimer) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      books = [];
      totalMatched = 0;
      loadPage({ append: false });
    }, 180);
  });

  categorySelectEl.addEventListener('change', () => {
    if (categorySelectEl.value) categoryEl.value = categorySelectEl.value;
  });
  categoryEl.addEventListener('input', () => {
    const current = normalizeCategoryPath(categoryEl.value);
    categorySelectEl.value = knownGroups.has(current) ? current : '';
  });

  selectVisibleBtn.addEventListener('click', () => {
    for (const book of books) {
      if (book && Number(book.id) > 0) selected.set(Number(book.id), book);
    }
    renderList();
  });
  clearSelectionBtn.addEventListener('click', () => {
    selected.clear();
    renderList();
  });
  applySelectedBtn.addEventListener('click', () => {
    applyToBooks(Array.from(selected.values()));
  });

  listEl.addEventListener('change', (ev) => {
    const check = ev.target.closest('[data-uncat-check]');
    if (!check) return;
    const id = Number(check.getAttribute('data-uncat-check')) || 0;
    const book = books.find((item) => Number(item.id) === id);
    if (!book) return;
    if (check.checked) selected.set(id, book);
    else selected.delete(id);
    renderList();
  });

  listEl.addEventListener('click', (ev) => {
    const applyBtn = ev.target.closest('[data-uncat-apply-one]');
    if (applyBtn) {
      const id = Number(applyBtn.getAttribute('data-uncat-apply-one')) || 0;
      const book = books.find((item) => Number(item.id) === id);
      if (book) applyToBooks([book]);
      return;
    }
    if (ev.target.closest('input, button')) return;
    const row = ev.target.closest('[data-uncat-row]');
    if (!row || busy) return;
    const id = Number(row.getAttribute('data-uncat-row')) || 0;
    const book = books.find((item) => Number(item.id) === id);
    if (!book) return;
    if (selected.has(id)) selected.delete(id);
    else selected.set(id, book);
    renderList();
  });

  listEl.addEventListener('scroll', () => {
    if (loading || busy || books.length >= totalMatched) return;
    const remaining = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight;
    if (remaining < 320) loadPage({ append: true });
  }, { passive: true });

  renderCategoryOptions();
  renderList();
  loadPage({ append: false });

  return () => {
    if (!busy) closeInternal();
  };
}

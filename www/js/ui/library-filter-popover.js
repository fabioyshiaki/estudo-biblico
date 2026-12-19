/**
 * Filtros da Biblioteca (lote A25d): popover de filtros e rótulo da 2ª caixa, extraídos de
 * library-modal.js com corpos idênticos. O estado compartilhado entra
 * pelo objeto `host` (getters/setters sobre as mesmas variáveis).
 * Entrada: host do modal. Saída: funções da camada. Rolagem infinita
 * sem botão "Mostrar mais", como antes.
 */

import { updateLibraryPrefs } from '../formats/library-service.js';
import { renderUiIcon } from './ui-icons.js';

export function createLibraryFilterPopover(host) {
  function getFilterBoxLabel() {
    const viewMap = { shelf: 'Estante', grid: 'Grade', list: 'Lista' };
    const viewLbl = viewMap[host.state.viewMode] || 'Estante';
    if (host.state.query.trim()) {
      return `Busca: "${host.state.query.trim()}" • ${viewLbl}`;
    }
    const tags = [];
    if (host.state.format !== 'all') tags.push(host.state.format.toUpperCase());
    if (host.state.tab === 'reading') tags.push('Lendo');
    else if (host.state.tab === 'pinned') tags.push('Fixados');
    else if (host.state.tab === 'uncategorized') tags.push('Sem Pessoal');
    const extra = tags.length ? ` (${tags.join(', ')})` : '';
    return `Filtros${extra} • ${viewLbl}`;
  }

  function hasActiveSecondaryFilter() {
    return (
      Boolean(host.state.query.trim()) ||
      host.state.format !== 'all' ||
      host.state.sortBy !== 'shelf' ||
      host.state.tab === 'reading' ||
      host.state.tab === 'pinned' ||
      host.state.tab === 'uncategorized'
    );
  }

  function hasAnyFilterChip() {
    return Boolean(
      host.state.categoryPath ||
      host.state.titleFilter ||
      host.state.author ||
      host.state.bookGenre ||
      host.state.subject ||
      host.state.publisher ||
      host.state.year !== 0 ||
      host.state.folderPath ||
      host.state.rating > 0 ||
      host.state.tab !== 'all' ||
      host.state.format !== 'all' ||
      host.state.query.trim()
    );
  }

  function renderFilterPopover() {
    if (!host.menuHostEl) return;
    const topPx = host.getMenuAnchorTop();
    const panelW = Math.min(448, (window.innerWidth || 360) - 16);
    const secRect = host.docked ? document.getElementById('btn-ws-top-secondary')?.getBoundingClientRect() : null;
    const posStyle = secRect && window.innerWidth > 540
      ? `top:${topPx}px;left:${Math.max(8, Math.min(window.innerWidth - panelW - 8, Math.round(secRect.left)))}px;width:${panelW}px;max-height:min(82dvh, 640px);`
      : `top:${topPx}px;right:8px;width:${panelW}px;max-height:min(82dvh, 640px);`;

    const s = host.state.summary || {};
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

    host.menuHostEl.innerHTML = `
      <div class="lib-menu-backdrop" id="lib-menu-backdrop"></div>
      <div class="lib-popover-panel" style="${posStyle}">
        <div class="lib-flt-body">
          <div class="ds-surface-group">
            <div class="ds-surface-title">Buscar na Biblioteca</div>
            <div style="display:flex;align-items:center;gap:6px;">
              <input
                type="search"
                class="lib-search-input"
                id="lib-pop-search-input"
                placeholder="Título, autor, gênero, assunto ou editora..."
                value="${host.escapeHtml(host.state.query)}"
                autocomplete="off"
                style="min-height:36px;font-size:13.2px;"
              />
              ${host.state.query.trim() ? '<button type="button" class="lib-btn lib-btn--sm" id="lib-pop-search-clear" title="Limpar busca">&times;</button>' : ''}
            </div>
          </div>

          <div class="ds-surface-group">
            <div class="ds-surface-title">Filtro rápido</div>
            <div class="ds-chips-wrap">
              ${tabs.map((t) => `
                <button type="button" class="lib-chip${host.state.tab === t.id ? ' is-active' : ''}" data-flt-tab="${t.id}">
                  <span>${t.label}</span>${pill(t.count)}
                </button>
              `).join('')}
            </div>
          </div>

          <div class="ds-grid-2 ds-grid-2--stack-xs">
            <div class="ds-surface-group">
              <div class="ds-surface-title">Formato</div>
              <div class="ds-chips-wrap">
                ${formats.map((f) => `
                  <button type="button" class="lib-chip${host.state.format === f.id ? ' is-active' : ''}" data-flt-fmt="${f.id}">
                    <span>${f.label}</span>${f.count !== null ? pill(f.count) : ''}
                  </button>
                `).join('')}
              </div>
            </div>

            <div class="ds-surface-group">
              <div class="ds-surface-title">Visualização</div>
              <div class="ds-chips-wrap">
                ${views.map((v) => `
                  <button type="button" class="lib-chip${host.state.viewMode === v.id ? ' is-active' : ''}" data-flt-view="${v.id}">
                    <span>${v.label}</span>
                  </button>
                `).join('')}
              </div>
            </div>
          </div>

          <div class="ds-surface-group">
            <div class="ds-surface-title">Ordenar por</div>
            <div class="ds-sort-grid">
              ${sorts.map((so) => `
                <button type="button" class="ds-sort-btn${host.state.sortBy === so.id ? ' is-active' : ''}" data-flt-sort="${so.id}">
                  <span>${so.label}</span>
                </button>
              `).join('')}
            </div>
          </div>

          <label class="ds-toggle-card">
            <span>Incluir subgrupos ao selecionar Pessoal</span>
            <input type="checkbox" id="lib-flt-inc-sub" ${host.state.includeSubgroups ? 'checked' : ''} />
          </label>

          ${host.state.categoryPath ? `
            <button type="button" class="ds-toggle-card" id="lib-more-manage-cur-group" style="width:100%;">
              <span>Gerenciar "${host.escapeHtml(host.state.categoryPath)}"</span>
              <span>${renderUiIcon('settings', { size: 16 })}</span>
            </button>
          ` : ''}
        </div>
      </div>
    `;

    host.menuHostEl.querySelector('#lib-menu-backdrop')?.addEventListener('click', host.closeMenus);

    const popSearchInp = host.menuHostEl.querySelector('#lib-pop-search-input');
    popSearchInp?.addEventListener('input', () => {
      host.state.query = popSearchInp.value || '';
      if (host.searchInpEl) host.searchInpEl.value = host.state.query;
      host.savedShelfScrollTop = 0;
      host.persistState({ scrollTop: 0, loadedCount: host.PAGE_SIZE });
      if (host.searchDebounce) window.clearTimeout(host.searchDebounce);
      host.searchDebounce = window.setTimeout(() => {
        host.loadBooks({ append: false, resetScroll: true });
      }, 180);
    });
    popSearchInp?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        if (host.searchDebounce) { window.clearTimeout(host.searchDebounce); host.searchDebounce = null; }
        host.state.query = popSearchInp.value || '';
        if (host.searchInpEl) host.searchInpEl.value = host.state.query;
        host.savedShelfScrollTop = 0;
        host.persistState({ scrollTop: 0, loadedCount: host.PAGE_SIZE });
        host.closeMenus();
        host.loadBooks({ append: false, resetScroll: true });
      }
    });

    host.menuHostEl.querySelector('#lib-pop-search-clear')?.addEventListener('click', () => {
      host.state.query = '';
      if (host.searchInpEl) host.searchInpEl.value = '';
      host.savedShelfScrollTop = 0;
      host.persistState({ scrollTop: 0, loadedCount: host.PAGE_SIZE });
      renderFilterPopover();
      host.loadBooks({ append: false, resetScroll: true });
    });

    host.menuHostEl.querySelectorAll('[data-flt-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.getAttribute('data-flt-tab') || 'all';
        host.state.tab = nextTab;
        if (nextTab === 'uncategorized') host.state.categoryPath = '';
        host.savedShelfScrollTop = 0;
        host.persistState({ scrollTop: 0, loadedCount: host.PAGE_SIZE });
        renderFilterPopover();
        host.loadBooks({ append: false, resetScroll: true });
      });
    });

    host.menuHostEl.querySelectorAll('[data-flt-fmt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        host.state.format = btn.getAttribute('data-flt-fmt') || 'all';
        updateLibraryPrefs({ formatFilter: host.state.format });
        host.savedShelfScrollTop = 0;
        host.persistState({ scrollTop: 0, loadedCount: host.PAGE_SIZE });
        renderFilterPopover();
        host.loadBooks({ append: false, resetScroll: true });
      });
    });

    host.menuHostEl.querySelectorAll('[data-flt-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.getAttribute('data-flt-view') || 'shelf';
        host.state.viewMode = nextMode;
        updateLibraryPrefs({ viewMode: nextMode });
        host.persistState();
        renderFilterPopover();
        host.renderShelfContent({ preserveScrollTop: host.shelfScrollEl ? host.shelfScrollEl.scrollTop : 0 });
      });
    });

    host.menuHostEl.querySelectorAll('[data-flt-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        host.state.sortBy = btn.getAttribute('data-flt-sort') || 'shelf';
        updateLibraryPrefs({ sortBy: host.state.sortBy });
        host.savedShelfScrollTop = 0;
        host.persistState({ scrollTop: 0, loadedCount: host.PAGE_SIZE });
        host.closeMenus();
        host.loadBooks({ append: false, resetScroll: true });
      });
    });

    host.menuHostEl.querySelector('#lib-flt-inc-sub')?.addEventListener('change', (ev) => {
      host.state.includeSubgroups = Boolean(ev.target.checked);
      updateLibraryPrefs({ includeSubgroups: host.state.includeSubgroups });
      host.savedShelfScrollTop = 0;
      host.persistState({ scrollTop: 0, loadedCount: host.PAGE_SIZE });
      host.loadBooks({ append: false, resetScroll: true });
    });

    host.menuHostEl.querySelector('#lib-more-manage-cur-group')?.addEventListener('click', () => {
      const gp = host.state.categoryPath;
      host.closeMenus();
      if (gp) host.openManageGroupModal(gp);
    });
  }

  function toggleFilterPopover() {
    if (host.state.activeMenu === 'filter') {
      host.closeMenus();
      return;
    }
    host.closeMenus();
    host.state.activeMenu = 'filter';
    host.filterMenuBtn?.classList.add('is-active');
    host.syncTopChrome();
    renderFilterPopover();
  }

  return { getFilterBoxLabel, hasActiveSecondaryFilter, hasAnyFilterChip, renderFilterPopover, toggleFilterPopover };
}

/**
 * Filtros da Biblioteca (lote A25d): popover de filtros e rótulo da 2ª caixa, extraídos de
 * library-modal.js com corpos idênticos. O estado compartilhado entra
 * pelo objeto `host` (getters/setters sobre as mesmas variáveis).
 * Entrada: host do modal. Saída: funções da camada. Rolagem infinita
 * sem botão "Mostrar mais", como antes.
 */

import { updateLibraryPrefs } from '../formats/library-service.js';
import { renderUiIcon } from './ui-icons.js';

let filterLineStylesInjected = false;
function ensureFilterLineStyles() {
  if (filterLineStylesInjected || typeof document === 'undefined') return;
  filterLineStylesInjected = true;
  const st = document.createElement('style');
  st.id = 'lib-flt-line-styles';
  st.textContent = `
    .lib-flt-line { display:flex; justify-content:space-between; align-items:center;
      gap:12px; width:100%; padding:15px 2px; border:0; border-bottom:1px solid var(--border);
      background:transparent; color:var(--text-main); font-size:16px; cursor:pointer;
      min-height:56px; text-align:left; box-sizing:border-box; }
    .lib-flt-line-val { color:var(--text-muted); font-size:14.5px; text-align:right;
      white-space:nowrap; }
    .lib-flt-accbody { padding:12px 2px; border-bottom:1px solid var(--border); }
    .lib-flt-line--plain { cursor:default; }
    html[data-theme] body .lib-flt-accbody .ds-chips-wrap { flex-wrap:wrap !important;
      overflow-x:visible !important; border:0 !important; background:transparent !important;
      padding:0 !important; border-radius:0 !important; gap:8px !important; }
    html[data-theme] body .lib-flt-accbody [data-flt-tab].lib-chip { flex:0 1 auto !important;
      min-height:44px !important; padding:9px 15px !important;
      border:1.5px solid var(--border) !important; }
  `;
  document.head.appendChild(st);
}

export function createLibraryFilterPopover(host) {
  // Exemplo 2 escolhido pelo Fabio (19/12/2026): lista de linhas —
  // quatro linhas com a escolha atual à direita, cada uma abrindo só
  // o próprio grupo, padrão das Configurações. Nascem fechadas.
  let openGroup = '';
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

    const currentTab = tabs.find((t) => t.id === host.state.tab) || tabs[0];
    const currentFormat = formats.find((f) => f.id === host.state.format) || formats[0];
    const currentView = views.find((v) => v.id === host.state.viewMode) || views[0];
    const currentSort = sorts.find((so) => so.id === host.state.sortBy) || sorts[0];
    const line = (group, label, value) => `
      <button type="button" class="lib-flt-line" data-flt-line="${group}" aria-expanded="${openGroup === group}">
        <span>${label}</span>
        <span class="lib-flt-line-val">${host.escapeHtml(value)} ${openGroup === group ? '▴' : '▾'}</span>
      </button>`;
    const accBody = (group, inner) => (openGroup === group
      ? `<div class="lib-flt-accbody">${inner}</div>` : '');

    ensureFilterLineStyles();
    host.menuHostEl.innerHTML = `
      <div class="lib-menu-backdrop" id="lib-menu-backdrop"></div>
      <div class="lib-popover-panel" style="${posStyle}">
        <div class="lib-flt-body">
          <div style="display:flex;align-items:center;gap:6px;">
            <input
              type="search"
              class="lib-search-input"
              id="lib-pop-search-input"
              placeholder="Buscar na biblioteca..."
              value="${host.escapeHtml(host.state.query)}"
              autocomplete="off"
              style="min-height:44px;font-size:15px;border-radius:999px;"
            />
            ${host.state.query.trim() ? '<button type="button" class="lib-btn lib-btn--sm" id="lib-pop-search-clear" title="Limpar busca">&times;</button>' : ''}
          </div>

          ${line('tab', 'Filtro rápido', `${currentTab.label} · ${fmtNum(currentTab.count)}`)}
          ${accBody('tab', `<div class="ds-chips-wrap">
            ${tabs.map((t) => `
              <button type="button" class="lib-chip${host.state.tab === t.id ? ' is-active' : ''}" data-flt-tab="${t.id}">
                <span>${t.label}</span>${pill(t.count)}
              </button>
            `).join('')}
          </div>`)}

          ${line('format', 'Formato', currentFormat.count !== null ? `${currentFormat.label} · ${fmtNum(currentFormat.count)}` : currentFormat.label)}
          ${accBody('format', `<div class="ds-chips-wrap">
            ${formats.map((f) => `
              <button type="button" class="lib-chip${host.state.format === f.id ? ' is-active' : ''}" data-flt-fmt="${f.id}">
                <span>${f.label}</span>${f.count !== null ? pill(f.count) : ''}
              </button>
            `).join('')}
          </div>`)}

          ${line('view', 'Visualização', currentView.label)}
          ${accBody('view', `<div class="ds-chips-wrap">
            ${views.map((v) => `
              <button type="button" class="lib-chip${host.state.viewMode === v.id ? ' is-active' : ''}" data-flt-view="${v.id}">
                <span>${v.label}</span>
              </button>
            `).join('')}
          </div>`)}

          ${line('sort', 'Ordenar por', currentSort.label)}
          ${accBody('sort', `<div class="ds-sort-grid">
            ${sorts.map((so) => `
              <button type="button" class="ds-sort-btn${host.state.sortBy === so.id ? ' is-active' : ''}" data-flt-sort="${so.id}">
                <span>${so.label}</span>${host.state.sortBy === so.id ? '<span>✓</span>' : ''}
              </button>
            `).join('')}
          </div>`)}

          <label class="lib-flt-line lib-flt-line--plain">
            <span>Incluir subgrupos ao selecionar Pessoal</span>
            <input type="checkbox" id="lib-flt-inc-sub" ${host.state.includeSubgroups ? 'checked' : ''} />
          </label>

          ${host.state.categoryPath ? `
            <button type="button" class="lib-flt-line" id="lib-more-manage-cur-group" style="border-bottom:0;">
              <span>Gerenciar "${host.escapeHtml(host.state.categoryPath)}"</span>
              <span class="lib-flt-line-val">${renderUiIcon('settings', { size: 16 })}</span>
            </button>
          ` : ''}
        </div>
      </div>
    `;

    host.menuHostEl.querySelector('#lib-menu-backdrop')?.addEventListener('click', host.closeMenus);

    host.menuHostEl.querySelectorAll('[data-flt-line]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const group = btn.getAttribute('data-flt-line') || '';
        openGroup = openGroup === group ? '' : group;
        renderFilterPopover();
      });
    });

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
        renderFilterPopover();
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
    openGroup = '';
    host.state.activeMenu = 'filter';
    host.filterMenuBtn?.classList.add('is-active');
    host.syncTopChrome();
    renderFilterPopover();
  }

  return { getFilterBoxLabel, hasActiveSecondaryFilter, hasAnyFilterChip, renderFilterPopover, toggleFilterPopover };
}

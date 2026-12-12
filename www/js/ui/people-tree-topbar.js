/**
 * Controlador de Menus Suspensos da Barra Superior Unificada (2 Caixas Exatas)
 * para o módulo de Personagens (`people-tree-modal.js`).
 * - Caixa 1: escolhe entre Árvore, Grupos e Tempo.
 * - Caixa 2 (Árvore): busca + gênero + ordenação + lista rolável de personagens.
 * - Caixa 2 (Grupos): busca + categorias + ordenação + lista clicável direta (sem duplo dropdown).
 * - Caixa 2 (Tempo): busca + grade de períodos + datas/contemporâneos + ordenação + resumo.
 */

import { getWorkspaceTopbarAnchorTop } from '../core/workspace-topbar-bridge.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function ensurePeopleTopbarMenuStyles() {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById('pt-topbar-menu-styles');
  const cssText = `
    .pt-header.hidden,
    .pt-tl-toolbar.hidden,
    .pt-groups-top-controls.hidden {
      display: none !important;
    }
    .pt-menu-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1535;
      background: rgba(12, 16, 22, 0.34);
    }
    .pt-menu-panel {
      position: fixed;
      top: 60px;
      z-index: 1540;
      width: min(304px, calc(100vw - 16px));
      max-height: min(82dvh, 620px);
      overflow-y: auto;
      border-radius: var(--ds-radius-lg, 14px);
      border: 1px solid var(--ds-border, var(--border));
      background: var(--ds-surface, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: var(--ds-shadow-popover, 0 16px 40px rgba(0, 0, 0, 0.34));
      padding: 6px 0;
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .pt-menu-panel--search,
    .pt-menu-panel--groups,
    .pt-menu-panel--timeline {
      width: min(424px, calc(100vw - 16px));
      padding: 0;
    }
    .pt-menu-panel--search {
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .pt-menu-stack {
      padding: 10px 12px 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .pt-menu-sec {
      padding: 8px 14px 4px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted, #5a616a);
    }
    .pt-menu-item {
      width: 100%;
      min-height: 41px;
      padding: 8px 14px;
      border: 0;
      background: transparent;
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13.6px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .pt-menu-item:hover {
      background: var(--ds-surface-hover, var(--bg-app));
    }
    .pt-menu-item.is-active {
      color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }
    .pt-menu-badge {
      font-size: 12px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
      max-width: 146px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex-shrink: 0;
      font-variant-numeric: tabular-nums;
    }
    .pt-menu-item.is-active .pt-menu-badge {
      color: var(--accent, #274c77);
    }
    .pt-menu-search-head {
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 9px;
      border-bottom: 1px solid var(--ds-border, var(--border));
      background: var(--ds-surface, var(--bg-surface));
      flex-shrink: 0;
    }
    .pt-menu-search-head .pt-search-input,
    .pt-menu-panel--groups .pt-search-input,
    .pt-menu-panel--timeline .pt-search-input {
      min-height: 36px;
      font-size: 13.6px;
      width: 100%;
      box-sizing: border-box;
    }
    .pt-menu-search-results {
      display: block !important;
      flex: 1 1 auto;
      min-height: 120px;
      max-height: min(44dvh, 300px);
      overflow-y: auto;
      padding: 8px 10px;
      -webkit-overflow-scrolling: touch;
    }
    .pt-menu-search-results > .pt-person-card {
      margin-bottom: 6px;
    }
    .pt-menu-search-results > .pt-person-card:last-child {
      margin-bottom: 0;
    }
    .pt-menu-search-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 12px;
      border-top: 1px solid var(--ds-border, var(--border));
      background: var(--ds-surface-soft, var(--bg-surface));
      flex-shrink: 0;
    }
    .pt-menu-chip-row {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
    .pt-menu-chip {
      min-height: 30px;
      padding: 4px 9px;
      border-radius: var(--ds-radius-sm, 8px);
      border: 1px solid var(--ds-border, var(--border));
      background: var(--ds-surface, var(--bg-main));
      color: var(--text-main);
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
      transition: background-color 0.13s ease, border-color 0.13s ease, color 0.13s ease;
    }
    .pt-menu-chip:hover {
      background: var(--ds-surface-hover);
    }
    .pt-menu-chip.is-active {
      background: var(--accent-soft);
      border-color: rgba(44, 95, 138, 0.3);
      color: var(--accent);
      font-weight: 700;
    }
    .pt-menu-groups-list {
      display: block !important;
      max-height: min(42dvh, 270px);
      overflow-y: auto;
      border: 1px solid var(--ds-border, var(--border));
      border-radius: var(--ds-radius-sm, 8px);
      background: var(--ds-surface, var(--bg-main));
      -webkit-overflow-scrolling: touch;
    }
    .pt-menu-group-row {
      width: 100%;
      min-height: 39px;
      padding: 7px 11px;
      border: 0;
      border-bottom: 1px solid var(--ds-border, rgba(0, 0, 0, 0.06));
      border-left: 3.5px solid var(--pt-cat-color, transparent);
      background: transparent;
      color: var(--text-main);
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      box-sizing: border-box;
    }
    .pt-menu-group-row:last-child {
      border-bottom: 0;
    }
    .pt-menu-group-row:hover {
      background: var(--ds-surface-hover);
    }
    .pt-menu-group-row.is-active {
      background: var(--accent-soft);
      border-left-color: var(--accent);
      color: var(--accent);
      font-weight: 700;
    }
    .pt-menu-group-row.is-empty {
      opacity: 0.7;
    }
    .pt-menu-group-name {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .pt-menu-tl-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding-top: 2px;
    }
  `;

  if (existing) {
    existing.textContent = cssText;
    return;
  }

  const st = document.createElement('style');
  st.id = 'pt-topbar-menu-styles';
  st.textContent = cssText;
  document.head.appendChild(st);
}

export function closePeopleDropdown(hostEl) {
  if (hostEl) hostEl.innerHTML = '';
}

function getBox1PositionStyle() {
  const topPx = getWorkspaceTopbarAnchorTop();
  const rect = document.getElementById('ws-top-box1')?.getBoundingClientRect();
  const leftPx = rect
    ? Math.max(8, Math.min(window.innerWidth - 280, Math.round(rect.left)))
    : 10;
  return `top:${topPx}px;left:${leftPx}px;`;
}

function getBox2PositionStyle(maxWidth = 424) {
  const topPx = getWorkspaceTopbarAnchorTop();
  const rect = document.getElementById('btn-ws-top-secondary')?.getBoundingClientRect();
  if (rect && window.innerWidth > 540) {
    const leftPx = Math.max(8, Math.min(window.innerWidth - maxWidth - 12, Math.round(rect.left)));
    return `top:${topPx}px;left:${leftPx}px;`;
  }
  return `top:${topPx}px;right:8px;`;
}

/**
 * Dropdown da Caixa 1: Árvore, Grupos e Tempo.
 */
export function openPeoplePrimaryDropdown({
  hostEl,
  activeMode = 'family',
  treeHint = 'Genealogia',
  groupHint = 'Grupos',
  timeHint = 'Cronologia',
  onSelectMode = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensurePeopleTopbarMenuStyles();

  hostEl.innerHTML = `
    <div class="pt-menu-backdrop" id="pt-menu-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="pt-menu-panel" style="${getBox1PositionStyle()}" data-bref-skip="1" data-ai-no-translate="1">
      <div class="pt-menu-sec">Personagens</div>
      <button type="button" class="pt-menu-item${activeMode === 'family' ? ' is-active' : ''}" data-pt-pick-view="family">
        <span>Árvore</span>
        <span class="pt-menu-badge">${escapeHtml(treeHint)}</span>
      </button>
      <button type="button" class="pt-menu-item${activeMode === 'groups' ? ' is-active' : ''}" data-pt-pick-view="groups">
        <span>Grupos</span>
        <span class="pt-menu-badge">${escapeHtml(groupHint)}</span>
      </button>
      <button type="button" class="pt-menu-item${activeMode === 'timeline' ? ' is-active' : ''}" data-pt-pick-view="timeline">
        <span>Tempo</span>
        <span class="pt-menu-badge">${escapeHtml(timeHint)}</span>
      </button>
    </div>
  `;

  hostEl.querySelector('#pt-menu-bg')?.addEventListener('click', () => {
    closePeopleDropdown(hostEl);
    onClose();
  });

  hostEl.querySelectorAll('[data-pt-pick-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-pt-pick-view') || 'family';
      closePeopleDropdown(hostEl);
      onClose();
      onSelectMode(next);
    });
  });
}

/**
 * Dropdown da Caixa 2 em Árvore:
 * busca + filtro de gênero + ordenação + resultados roláveis agrupados em superfícies.
 */
export function openPeopleTreeSearchDropdown({
  hostEl,
  searchQuery = '',
  filterGender = '',
  sortBy = 'mentions',
  activePersonId = 0,
  buildPersonCardHtml = () => '',
  runQuery = async () => [],
  onChangeQuery = () => {},
  onChangeGender = () => {},
  onChangeSort = () => {},
  onClear = () => {},
  onSelectPerson = () => {},
  onOpenFullSearch = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensurePeopleTopbarMenuStyles();

  let curQuery = String(searchQuery || '');
  let curGender = String(filterGender || '');
  let curSort = String(sortBy || 'mentions');
  let debounceTimer = null;
  let seq = 0;

  const hasFilter = () => Boolean(curQuery.trim() || curGender || curSort !== 'mentions');

  hostEl.innerHTML = `
    <div class="pt-menu-backdrop" id="pt-menu-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="pt-menu-panel pt-menu-panel--search" style="${getBox2PositionStyle(424)}" data-bref-skip="1" data-ai-no-translate="1">
      <div class="pt-menu-search-head">
        <div class="ds-surface-group">
          <div class="ds-surface-title">Buscar personagem</div>
          <div style="display:flex;align-items:center;gap:6px;">
            <input
              type="search"
              class="pt-search-input"
              id="pt-pop-search-inp"
              placeholder="Nome, epíteto, apelido ou local..."
              value="${escapeHtml(curQuery)}"
              autocomplete="off"
              style="flex:1;"
            />
            <button type="button" class="pt-mini-clear-btn" id="pt-pop-clear" style="${hasFilter() ? '' : 'display:none;'}">Limpar</button>
          </div>
        </div>

        <div class="ds-grid-2 ds-grid-2--stack-xs">
          <div class="ds-surface-group">
            <div class="ds-surface-title">Gênero</div>
            <div class="pt-menu-chip-row" id="pt-pop-chips">
              <button type="button" class="pt-menu-chip${curGender === '' ? ' is-active' : ''}" data-pt-pop-g="">Todos</button>
              <button type="button" class="pt-menu-chip${curGender === 'M' ? ' is-active' : ''}" data-pt-pop-g="M">Homens</button>
              <button type="button" class="pt-menu-chip${curGender === 'F' ? ' is-active' : ''}" data-pt-pop-g="F">Mulheres</button>
            </div>
          </div>

          <div class="ds-surface-group">
            <div class="ds-surface-title">Ordenar por</div>
            <div class="pt-menu-chip-row" id="pt-pop-sorts">
              <button type="button" class="pt-menu-chip${curSort === 'mentions' ? ' is-active' : ''}" data-pt-pop-sort="mentions">Menções</button>
              <button type="button" class="pt-menu-chip${curSort === 'name' ? ' is-active' : ''}" data-pt-pop-sort="name">A–Z</button>
              <button type="button" class="pt-menu-chip${curSort === 'chronological' ? ' is-active' : ''}" data-pt-pop-sort="chronological">Época</button>
            </div>
          </div>
        </div>
      </div>

      <div class="pt-menu-search-results" id="pt-pop-results">
        <div style="padding:10px;font-size:13px;color:var(--text-muted);">Carregando personagens...</div>
      </div>

      <div class="pt-menu-search-foot">
        <span class="pt-search-meta" id="pt-pop-meta" style="margin:0;"></span>
        <button type="button" class="pt-mini-btn" id="pt-pop-open-full">Abrir em tela cheia</button>
      </div>
    </div>
  `;

  const popInp = hostEl.querySelector('#pt-pop-search-inp');
  const popClear = hostEl.querySelector('#pt-pop-clear');
  const popResults = hostEl.querySelector('#pt-pop-results');
  const popMeta = hostEl.querySelector('#pt-pop-meta');

  const cleanupTimer = () => {
    if (debounceTimer) {
      window.clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  };

  const syncChips = () => {
    hostEl.querySelectorAll('[data-pt-pop-g]').forEach((b) => {
      b.classList.toggle('is-active', (b.getAttribute('data-pt-pop-g') || '') === curGender);
    });
    hostEl.querySelectorAll('[data-pt-pop-sort]').forEach((b) => {
      b.classList.toggle('is-active', (b.getAttribute('data-pt-pop-sort') || 'mentions') === curSort);
    });
    if (popClear) popClear.style.display = hasFilter() ? '' : 'none';
  };

  const refreshResults = async () => {
    const mySeq = ++seq;
    const rows = await runQuery({ query: curQuery, gender: curGender, sortBy: curSort });
    if (mySeq !== seq || !popResults || !popResults.isConnected) return;

    syncChips();
    if (popMeta) {
      popMeta.textContent = rows.length
        ? `${rows.length.toLocaleString('pt-BR')}${rows.length >= 60 ? '+' : ''} encontrado(s)`
        : 'Nenhum encontrado';
    }

    if (!rows.length) {
      popResults.innerHTML = '<div style="padding:12px;font-size:13px;color:var(--text-muted);text-align:center;">Nenhum personagem encontrado com este filtro.</div>';
      return;
    }

    popResults.innerHTML = rows.map((p) => buildPersonCardHtml(p, {
      isFocus: Number(p.id) === Number(activePersonId)
    })).join('');
  };

  hostEl.querySelector('#pt-menu-bg')?.addEventListener('click', () => {
    cleanupTimer();
    closePeopleDropdown(hostEl);
    onClose();
  });

  popInp?.addEventListener('input', () => {
    curQuery = popInp.value || '';
    syncChips();
    onChangeQuery(curQuery);
    cleanupTimer();
    debounceTimer = window.setTimeout(refreshResults, 150);
  });

  hostEl.querySelector('#pt-pop-chips')?.addEventListener('click', (ev) => {
    const gBtn = ev.target.closest('[data-pt-pop-g]');
    if (!gBtn) return;
    curGender = gBtn.getAttribute('data-pt-pop-g') || '';
    onChangeGender(curGender);
    refreshResults();
  });

  hostEl.querySelector('#pt-pop-sorts')?.addEventListener('click', (ev) => {
    const sBtn = ev.target.closest('[data-pt-pop-sort]');
    if (!sBtn) return;
    curSort = sBtn.getAttribute('data-pt-pop-sort') || 'mentions';
    onChangeSort(curSort);
    refreshResults();
  });

  popClear?.addEventListener('click', () => {
    curQuery = '';
    curGender = '';
    curSort = 'mentions';
    if (popInp) popInp.value = '';
    onClear();
    refreshResults();
  });

  popResults?.addEventListener('click', (ev) => {
    const card = ev.target.closest('[data-pt-open-id]');
    if (!card) return;
    const pid = Number(card.getAttribute('data-pt-open-id'));
    if (pid > 0) {
      cleanupTimer();
      closePeopleDropdown(hostEl);
      onClose();
      onSelectPerson(pid);
    }
  });

  hostEl.querySelector('#pt-pop-open-full')?.addEventListener('click', () => {
    cleanupTimer();
    closePeopleDropdown(hostEl);
    onClose();
    onOpenFullSearch();
  });

  refreshResults();
  window.requestAnimationFrame(() => popInp?.focus());
}

/**
 * Dropdown da Caixa 2 em Grupos:
 * busca + categorias + ordenação + ocultar vazios + lista clicável direta (sem <select> aninhado).
 */
export function openPeopleGroupsSelectorDropdown({
  hostEl,
  groups = [],
  categories = [],
  activeGroupIndex = -1,
  activeCategory = 'all',
  groupQuery = '',
  groupSort = 'members',
  hideEmptyGroups = false,
  onSelectGroup = () => {},
  onChangeCategory = () => {},
  onChangeQuery = () => {},
  onChangeSort = () => {},
  onToggleHideEmpty = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensurePeopleTopbarMenuStyles();

  const allGroups = Array.isArray(groups) ? groups : [];
  const allCats = Array.isArray(categories) ? categories : [];
  let curCat = String(activeCategory || 'all');
  let curQ = String(groupQuery || '');
  let curSort = String(groupSort || 'members');
  let curHideEmpty = Boolean(hideEmptyGroups);

  const getFilteredGroups = () => {
    const nq = normalizeAscii(curQ);
    const list = allGroups.filter((g) => {
      if (curCat !== 'all' && g.category !== curCat) return false;
      if (curHideEmpty && !(Number(g.memberCount) > 0)) return false;
      if (!nq) return true;
      return normalizeAscii(`${g.name} ${g.originalName || ''} ${g.categoryLabel || ''} ${g.description || ''}`).includes(nq);
    });
    list.sort((a, b) => {
      if (curSort === 'verses') {
        return ((Number(b.totalVerseCount) || 0) - (Number(a.totalVerseCount) || 0)) ||
          ((Number(b.memberCount) || 0) - (Number(a.memberCount) || 0)) ||
          a.name.localeCompare(b.name, 'pt');
      }
      if (curSort === 'name') {
        return a.name.localeCompare(b.name, 'pt');
      }
      return ((Number(b.memberCount) || 0) - (Number(a.memberCount) || 0)) ||
        ((Number(b.totalVerseCount) || 0) - (Number(a.totalVerseCount) || 0)) ||
        a.name.localeCompare(b.name, 'pt');
    });
    return list;
  };

  hostEl.innerHTML = `
    <div class="pt-menu-backdrop" id="pt-menu-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="pt-menu-panel pt-menu-panel--groups" style="${getBox2PositionStyle(424)}" data-bref-skip="1" data-ai-no-translate="1">
      <div class="pt-menu-stack">
        <div class="ds-surface-group">
          <div class="ds-surface-title">Buscar grupo bíblico</div>
          <input
            type="search"
            class="pt-search-input"
            id="pt-grp-pop-search"
            placeholder="Tribo, apóstolos, linhagem, escribas..."
            value="${escapeHtml(curQ)}"
            autocomplete="off"
          />
        </div>

        ${allCats.length ? `
          <div class="ds-surface-group">
            <div class="ds-surface-title">Categoria</div>
            <div class="pt-menu-chip-row" id="pt-grp-pop-cats">
              <button type="button" class="pt-menu-chip${curCat === 'all' ? ' is-active' : ''}" data-pt-grp-cat="all">Todos (${allGroups.length.toLocaleString('pt-BR')})</button>
              ${allCats.map((c) => `
                <button type="button" class="pt-menu-chip${curCat === c.id ? ' is-active' : ''}" data-pt-grp-cat="${escapeHtml(c.id)}">${escapeHtml(c.shortLabel)} (${(Number(c.count) || 0).toLocaleString('pt-BR')})</button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        <div class="ds-grid-2 ds-grid-2--stack-xs">
          <div class="ds-surface-group">
            <div class="ds-surface-title">Ordenar</div>
            <div class="pt-menu-chip-row" id="pt-grp-pop-sorts">
              <button type="button" class="pt-menu-chip${curSort === 'members' ? ' is-active' : ''}" data-pt-grp-sort="members">Membros</button>
              <button type="button" class="pt-menu-chip${curSort === 'verses' ? ' is-active' : ''}" data-pt-grp-sort="verses">Passagens</button>
              <button type="button" class="pt-menu-chip${curSort === 'name' ? ' is-active' : ''}" data-pt-grp-sort="name">A–Z</button>
            </div>
          </div>

          <div class="ds-surface-group">
            <div class="ds-surface-title">Exibição</div>
            <div class="pt-menu-chip-row">
              <button type="button" class="pt-menu-chip${curHideEmpty ? ' is-active' : ''}" id="pt-grp-pop-hide-empty">Ocultar vazios (0)</button>
            </div>
          </div>
        </div>

        <div class="ds-surface-group">
          <div class="ds-surface-title" id="pt-grp-pop-list-title">Escolher grupo</div>
          <div class="pt-menu-groups-list" id="pt-grp-pop-list"></div>
        </div>
      </div>
    </div>
  `;

  const listEl = hostEl.querySelector('#pt-grp-pop-list');
  const listTitleEl = hostEl.querySelector('#pt-grp-pop-list-title');
  const searchInp = hostEl.querySelector('#pt-grp-pop-search');
  const hideBtn = hostEl.querySelector('#pt-grp-pop-hide-empty');

  const renderList = () => {
    const filtered = getFilteredGroups();
    if (listTitleEl) {
      listTitleEl.textContent = `Escolher grupo (${filtered.length.toLocaleString('pt-BR')})`;
    }

    const allRow = `
      <button type="button" class="pt-menu-group-row${Number(activeGroupIndex) < 0 ? ' is-active' : ''}" data-pt-grp-pick="-1" style="--pt-cat-color:var(--accent);">
        <span class="pt-menu-group-name">Ver todos os grupos</span>
        <span class="ds-count-pill">${filtered.length.toLocaleString('pt-BR')}</span>
      </button>
    `;

    const rowsHtml = filtered.length
      ? filtered.map((g) => {
          const isAct = Number(activeGroupIndex) === Number(g.index);
          const count = Number(g.memberCount) || 0;
          return `
            <button type="button" class="pt-menu-group-row${isAct ? ' is-active' : ''}${count === 0 ? ' is-empty' : ''}" data-pt-grp-pick="${g.index}" style="--pt-cat-color:${escapeHtml(g.categoryColor || '#64748b')};">
              <span class="pt-menu-group-name">${escapeHtml(g.name)}</span>
              <span class="ds-count-pill${count === 0 ? ' ds-count-pill--zero' : ''}">${count.toLocaleString('pt-BR')}</span>
            </button>
          `;
        }).join('')
      : '<div style="padding:12px;font-size:12.6px;color:var(--text-muted);text-align:center;">Nenhum grupo para este filtro.</div>';

    if (listEl) listEl.innerHTML = allRow + rowsHtml;
  };

  renderList();

  hostEl.querySelector('#pt-menu-bg')?.addEventListener('click', () => {
    closePeopleDropdown(hostEl);
    onClose();
  });

  searchInp?.addEventListener('input', () => {
    curQ = searchInp.value || '';
    onChangeQuery(curQ);
    renderList();
  });

  hostEl.querySelector('#pt-grp-pop-cats')?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-pt-grp-cat]');
    if (!btn) return;
    curCat = btn.getAttribute('data-pt-grp-cat') || 'all';
    hostEl.querySelectorAll('[data-pt-grp-cat]').forEach((c) => {
      c.classList.toggle('is-active', (c.getAttribute('data-pt-grp-cat') || 'all') === curCat);
    });
    onChangeCategory(curCat);
    renderList();
  });

  hostEl.querySelector('#pt-grp-pop-sorts')?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-pt-grp-sort]');
    if (!btn) return;
    curSort = btn.getAttribute('data-pt-grp-sort') || 'members';
    hostEl.querySelectorAll('[data-pt-grp-sort]').forEach((c) => {
      c.classList.toggle('is-active', (c.getAttribute('data-pt-grp-sort') || 'members') === curSort);
    });
    onChangeSort(curSort);
    renderList();
  });

  hideBtn?.addEventListener('click', () => {
    curHideEmpty = !curHideEmpty;
    hideBtn.classList.toggle('is-active', curHideEmpty);
    onToggleHideEmpty(curHideEmpty);
    renderList();
  });

  listEl?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-pt-grp-pick]');
    if (!btn) return;
    const chosenIdx = Number(btn.getAttribute('data-pt-grp-pick'));
    closePeopleDropdown(hostEl);
    onClose();
    onSelectGroup(Number.isFinite(chosenIdx) ? chosenIdx : -1);
  });
}

/**
 * Dropdown da Caixa 2 em Tempo:
 * busca + grade de períodos + datas/contemporâneos + ordenação + resumo agrupados em superfícies.
 */
export function openPeopleTimelineFilterDropdown({
  hostEl,
  timelineQuery = '',
  timelineEra = 'all',
  timelineCompleteness = 'all',
  timelineSort = 'chronological',
  timelineOnlyContemp = false,
  focusPersonName = '',
  canFilterContemp = false,
  totalInEra = 0,
  totalBothInEra = 0,
  summaryText = '',
  onChangeQuery = () => {},
  onSelectEra = () => {},
  onSelectCompleteness = () => {},
  onSelectSort = () => {},
  onToggleContemp = () => {},
  onClear = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensurePeopleTopbarMenuStyles();

  const hasFilter = Boolean(
    String(timelineQuery || '').trim() ||
    timelineEra !== 'all' ||
    timelineCompleteness !== 'all' ||
    timelineSort !== 'chronological' ||
    timelineOnlyContemp
  );

  const eraItems = [
    { id: 'all', label: 'Todas as épocas' },
    { id: 'patriarchs', label: 'Patriarcas' },
    { id: 'exodus_judges', label: 'Êxodo e Juízes' },
    { id: 'monarchy', label: 'Reis e Profetas' },
    { id: 'exile', label: 'Exílio e Retorno' },
    { id: 'nt', label: 'Novo Testamento' }
  ];

  const sortItems = [
    { id: 'chronological', label: 'Cronológica' },
    { id: 'lifespan', label: 'Maior idade' },
    { id: 'mentions', label: 'Mais citados' },
    { id: 'name', label: 'A–Z' }
  ];

  hostEl.innerHTML = `
    <div class="pt-menu-backdrop" id="pt-menu-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="pt-menu-panel pt-menu-panel--timeline" style="${getBox2PositionStyle(424)}" data-bref-skip="1" data-ai-no-translate="1">
      <div class="pt-menu-stack">
        <div class="ds-surface-group">
          <div class="ds-surface-title">Filtrar linha do tempo</div>
          <input
            type="search"
            class="pt-search-input"
            id="pt-pop-tl-search"
            placeholder="Personagem ou ano (ex.: Davi, Isaías, 600 a.C.)..."
            value="${escapeHtml(timelineQuery)}"
            autocomplete="off"
          />
        </div>

        <div class="ds-surface-group">
          <div class="ds-surface-title">Período bíblico</div>
          <div class="ds-sort-grid">
            ${eraItems.map((er) => `
              <button type="button" class="ds-sort-btn${timelineEra === er.id ? ' is-active' : ''}" data-pt-pop-tl-era="${er.id}">
                <span>${escapeHtml(er.label)}</span>
              </button>
            `).join('')}
          </div>
        </div>

        <div class="ds-grid-2 ds-grid-2--stack-xs">
          <div class="ds-surface-group">
            <div class="ds-surface-title">Datas registradas</div>
            <div class="pt-menu-chip-row">
              <button type="button" class="pt-menu-chip${timelineCompleteness === 'all' ? ' is-active' : ''}" data-pt-pop-tl-comp="all">Todos (${totalInEra.toLocaleString('pt-BR')})</button>
              <button type="button" class="pt-menu-chip${timelineCompleteness === 'both' ? ' is-active' : ''}" data-pt-pop-tl-comp="both">Nasc. e morte (${totalBothInEra.toLocaleString('pt-BR')})</button>
              ${canFilterContemp ? `
                <button type="button" class="pt-menu-chip${timelineOnlyContemp ? ' is-active' : ''}" id="pt-pop-tl-contemp">Contemporâneos de ${escapeHtml(focusPersonName)}</button>
              ` : ''}
            </div>
          </div>

          <div class="ds-surface-group">
            <div class="ds-surface-title">Ordenação</div>
            <div class="pt-menu-chip-row">
              ${sortItems.map((s) => `
                <button type="button" class="pt-menu-chip${timelineSort === s.id ? ' is-active' : ''}" data-pt-pop-tl-sort="${s.id}">${escapeHtml(s.label)}</button>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="pt-menu-tl-foot">
          <span class="pt-tl-summary" id="pt-pop-tl-summary">${escapeHtml(summaryText)}</span>
          <button type="button" class="pt-mini-clear-btn" id="pt-pop-tl-clear" style="${hasFilter ? '' : 'display:none;'}">Limpar filtros</button>
        </div>
      </div>
    </div>
  `;

  hostEl.querySelector('#pt-menu-bg')?.addEventListener('click', () => {
    closePeopleDropdown(hostEl);
    onClose();
  });

  const inp = hostEl.querySelector('#pt-pop-tl-search');
  inp?.addEventListener('input', () => {
    onChangeQuery(inp.value || '');
  });

  hostEl.querySelectorAll('[data-pt-pop-tl-era]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onSelectEra(btn.getAttribute('data-pt-pop-tl-era') || 'all');
    });
  });

  hostEl.querySelectorAll('[data-pt-pop-tl-comp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onSelectCompleteness(btn.getAttribute('data-pt-pop-tl-comp') === 'both' ? 'both' : 'all');
    });
  });

  hostEl.querySelectorAll('[data-pt-pop-tl-sort]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onSelectSort(btn.getAttribute('data-pt-pop-tl-sort') || 'chronological');
    });
  });

  hostEl.querySelector('#pt-pop-tl-contemp')?.addEventListener('click', () => {
    onToggleContemp();
  });

  hostEl.querySelector('#pt-pop-tl-clear')?.addEventListener('click', () => {
    if (inp) inp.value = '';
    onClear();
  });
}

/**
 * Atualiza contadores, chips ativos e resumo do dropdown de Tempo sem fechar o menu nem perder o foco do teclado.
 */
export function syncPeopleTimelineDropdownUi(hostEl, {
  timelineEra = 'all',
  timelineCompleteness = 'all',
  timelineSort = 'chronological',
  timelineOnlyContemp = false,
  totalInEra = 0,
  totalBothInEra = 0,
  summaryText = '',
  hasFilter = false
} = {}) {
  if (!hostEl) return;
  hostEl.querySelectorAll('[data-pt-pop-tl-era]').forEach((chip) => {
    chip.classList.toggle('is-active', (chip.getAttribute('data-pt-pop-tl-era') || 'all') === timelineEra);
  });
  hostEl.querySelectorAll('[data-pt-pop-tl-comp]').forEach((chip) => {
    const mode = chip.getAttribute('data-pt-pop-tl-comp') || 'all';
    chip.classList.toggle('is-active', mode === timelineCompleteness);
    if (mode === 'all') {
      chip.textContent = `Todos (${totalInEra.toLocaleString('pt-BR')})`;
    } else if (mode === 'both') {
      chip.textContent = `Nasc. e morte (${totalBothInEra.toLocaleString('pt-BR')})`;
    }
  });
  hostEl.querySelectorAll('[data-pt-pop-tl-sort]').forEach((chip) => {
    chip.classList.toggle('is-active', (chip.getAttribute('data-pt-pop-tl-sort') || 'chronological') === timelineSort);
  });
  const contempBtn = hostEl.querySelector('#pt-pop-tl-contemp');
  if (contempBtn) contempBtn.classList.toggle('is-active', Boolean(timelineOnlyContemp));
  const sumEl = hostEl.querySelector('#pt-pop-tl-summary');
  if (sumEl) sumEl.textContent = summaryText;
  const clearEl = hostEl.querySelector('#pt-pop-tl-clear');
  if (clearEl) clearEl.style.display = hasFilter ? '' : 'none';
}

// FIM people-tree-topbar.js

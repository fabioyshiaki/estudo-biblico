/**
 * Controlador de Menus Suspensos da Barra Superior Unificada (2 Caixas Exatas)
 * para o módulo de Personagens (`people-tree-modal.js`).
 * - Caixa 1: escolhe entre Árvore, Grupos e Tempo.
 * - Caixa 2 (Árvore): busca por nome + filtro de gênero + lista de personagens
 *   (sem seletor de grupos e sem filtro de anônimos/próprios).
 * - Caixa 2 (Grupos): apenas o seletor de grupos.
 * - Caixa 2 (Tempo): apenas filtro de personagem/ano + eras + completude + resumo.
 */

import { getWorkspaceTopbarAnchorTop } from '../core/workspace-topbar-bridge.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ensurePeopleTopbarMenuStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('pt-topbar-menu-styles')) return;

  const st = document.createElement('style');
  st.id = 'pt-topbar-menu-styles';
  st.textContent = `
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
      width: min(304px, calc(100vw - 20px));
      max-height: min(80vh, 580px);
      overflow-y: auto;
      border-radius: var(--v3-radius-card, 10px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.34);
      padding: 6px 0;
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .pt-menu-panel--search {
      width: min(356px, calc(100vw - 16px));
      display: flex;
      flex-direction: column;
      overflow: hidden;
      padding: 0;
    }
    .pt-menu-panel--groups {
      width: min(332px, calc(100vw - 16px));
      padding: 10px 12px 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .pt-menu-panel--timeline {
      width: min(356px, calc(100vw - 16px));
      padding: 10px 12px 12px;
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .pt-menu-sec {
      padding: 8px 14px 4px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted, #5a616a);
    }
    .pt-menu-panel--groups .pt-menu-sec,
    .pt-menu-panel--timeline .pt-menu-sec {
      padding: 2px 2px 0;
    }
    .pt-menu-item {
      width: 100%;
      min-height: 42px;
      padding: 8px 14px;
      border: 0;
      background: transparent;
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13.8px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .pt-menu-item:hover {
      background: var(--bg-app, #f5f1e8);
    }
    .pt-menu-item.is-active {
      color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }
    .pt-menu-badge {
      font-size: 12px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
      max-width: 136px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .pt-menu-item.is-active .pt-menu-badge {
      color: var(--accent, #274c77);
    }
    .pt-menu-search-head {
      padding: 10px 12px 8px;
      display: flex;
      flex-direction: column;
      gap: 7px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
    .pt-menu-search-head .pt-search-input,
    .pt-menu-panel--timeline .pt-search-input {
      min-height: 36px;
      font-size: 13.8px;
    }
    .pt-menu-panel--groups .pt-group-select {
      width: 100%;
      min-height: 38px;
      font-size: 13.5px;
    }
    .pt-menu-search-results {
      flex: 1 1 auto;
      min-height: 120px;
      max-height: min(46vh, 320px);
      overflow-y: auto;
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      -webkit-overflow-scrolling: touch;
    }
    .pt-menu-search-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 12px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
    }
    .pt-menu-tl-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding-top: 4px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.1));
    }
  `;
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

function getBox2PositionStyle(maxWidth = 356) {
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
 * busca por nome + gênero (Todos/Homens/Mulheres) + resultados clicáveis.
 * Sem seletor de grupos e sem filtro de anônimos/próprios.
 */
export function openPeopleTreeSearchDropdown({
  hostEl,
  searchQuery = '',
  filterGender = '',
  activePersonId = 0,
  buildPersonCardHtml = () => '',
  runQuery = async () => [],
  onChangeQuery = () => {},
  onChangeGender = () => {},
  onClear = () => {},
  onSelectPerson = () => {},
  onOpenFullSearch = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensurePeopleTopbarMenuStyles();

  let curQuery = String(searchQuery || '');
  let curGender = String(filterGender || '');
  let debounceTimer = null;
  let seq = 0;

  const hasFilter = () => Boolean(curQuery.trim() || curGender);

  hostEl.innerHTML = `
    <div class="pt-menu-backdrop" id="pt-menu-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="pt-menu-panel pt-menu-panel--search" style="${getBox2PositionStyle(356)}" data-bref-skip="1" data-ai-no-translate="1">
      <div class="pt-menu-search-head">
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

        <div class="pt-filter-chips-bar" id="pt-pop-chips" style="margin:0;">
          <button type="button" class="pt-filter-chip${curGender === '' ? ' is-active' : ''}" data-pt-pop-g="">Todos</button>
          <button type="button" class="pt-filter-chip${curGender === 'M' ? ' is-active' : ''}" data-pt-pop-g="M">Homens</button>
          <button type="button" class="pt-filter-chip${curGender === 'F' ? ' is-active' : ''}" data-pt-pop-g="F">Mulheres</button>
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
    if (popClear) popClear.style.display = hasFilter() ? '' : 'none';
  };

  const refreshResults = async () => {
    const mySeq = ++seq;
    const rows = await runQuery({ query: curQuery, gender: curGender });
    if (mySeq !== seq || !popResults || !popResults.isConnected) return;

    syncChips();
    if (popMeta) {
      popMeta.textContent = rows.length
        ? `${rows.length}${rows.length >= 45 ? '+' : ''} encontrado(s)`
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

  popClear?.addEventListener('click', () => {
    curQuery = '';
    curGender = '';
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
 * contém exclusivamente o seletor de grupos.
 */
export function openPeopleGroupsSelectorDropdown({
  hostEl,
  groups = [],
  activeGroupIndex = -1,
  onSelectGroup = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensurePeopleTopbarMenuStyles();

  const list = Array.isArray(groups) ? groups : [];
  const optionsHtml = list.map((g) => {
    const countTag = g.memberCount > 0 ? ` (${g.memberCount})` : '';
    return `<option value="${g.index}"${Number(activeGroupIndex) === Number(g.index) ? ' selected' : ''}>${escapeHtml(g.name)}${escapeHtml(countTag)}</option>`;
  }).join('');

  hostEl.innerHTML = `
    <div class="pt-menu-backdrop" id="pt-menu-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="pt-menu-panel pt-menu-panel--groups" style="${getBox2PositionStyle(332)}" data-bref-skip="1" data-ai-no-translate="1">
      <div class="pt-menu-sec">Escolher grupo bíblico</div>
      <select class="pt-group-select" id="pt-pop-only-group-sel" aria-label="Escolher grupo bíblico">
        <option value="-1"${Number(activeGroupIndex) < 0 ? ' selected' : ''}>Todos os grupos (${list.length})</option>
        ${optionsHtml}
      </select>
    </div>
  `;

  hostEl.querySelector('#pt-menu-bg')?.addEventListener('click', () => {
    closePeopleDropdown(hostEl);
    onClose();
  });

  const sel = hostEl.querySelector('#pt-pop-only-group-sel');
  sel?.addEventListener('change', () => {
    const val = Number(sel.value);
    const chosenIdx = Number.isFinite(val) ? val : -1;
    closePeopleDropdown(hostEl);
    onClose();
    onSelectGroup(chosenIdx);
  });
}

/**
 * Dropdown da Caixa 2 em Tempo:
 * contém exclusivamente o filtro de personagem/ano, eras, completude e resumo.
 */
export function openPeopleTimelineFilterDropdown({
  hostEl,
  timelineQuery = '',
  timelineEra = 'all',
  timelineCompleteness = 'all',
  totalInEra = 0,
  totalBothInEra = 0,
  summaryText = '',
  onChangeQuery = () => {},
  onSelectEra = () => {},
  onSelectCompleteness = () => {},
  onClear = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensurePeopleTopbarMenuStyles();

  const hasFilter = Boolean(
    String(timelineQuery || '').trim() ||
    timelineEra !== 'all' ||
    timelineCompleteness !== 'all'
  );

  hostEl.innerHTML = `
    <div class="pt-menu-backdrop" id="pt-menu-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="pt-menu-panel pt-menu-panel--timeline" style="${getBox2PositionStyle(356)}" data-bref-skip="1" data-ai-no-translate="1">
      <div class="pt-menu-sec">Filtrar linha do tempo</div>
      <input
        type="search"
        class="pt-search-input"
        id="pt-pop-tl-search"
        placeholder="Filtrar personagem ou ano (ex.: Davi, Isaías, 600 a.C.)..."
        value="${escapeHtml(timelineQuery)}"
        autocomplete="off"
      />

      <div class="pt-menu-sec">Período</div>
      <div class="pt-tl-filter-group">
        <button type="button" class="pt-tl-chip${timelineEra === 'all' ? ' is-active' : ''}" data-pt-pop-tl-era="all">Todas</button>
        <button type="button" class="pt-tl-chip${timelineEra === 'patriarchs' ? ' is-active' : ''}" data-pt-pop-tl-era="patriarchs">Patriarcas</button>
        <button type="button" class="pt-tl-chip${timelineEra === 'exodus_judges' ? ' is-active' : ''}" data-pt-pop-tl-era="exodus_judges">Êxodo/Juízes</button>
        <button type="button" class="pt-tl-chip${timelineEra === 'monarchy' ? ' is-active' : ''}" data-pt-pop-tl-era="monarchy">Reis</button>
        <button type="button" class="pt-tl-chip${timelineEra === 'exile' ? ' is-active' : ''}" data-pt-pop-tl-era="exile">Exílio</button>
        <button type="button" class="pt-tl-chip${timelineEra === 'nt' ? ' is-active' : ''}" data-pt-pop-tl-era="nt">NT</button>
      </div>

      <div class="pt-menu-sec">Datas registradas</div>
      <div class="pt-tl-filter-group">
        <button type="button" class="pt-tl-chip${timelineCompleteness === 'all' ? ' is-active' : ''}" data-pt-pop-tl-comp="all">Todos com data (${totalInEra})</button>
        <button type="button" class="pt-tl-chip${timelineCompleteness === 'both' ? ' is-active' : ''}" data-pt-pop-tl-comp="both">Nascimento e morte (${totalBothInEra})</button>
      </div>

      <div class="pt-menu-tl-foot">
        <span class="pt-tl-summary" id="pt-pop-tl-summary">${escapeHtml(summaryText)}</span>
        <button type="button" class="pt-mini-clear-btn" id="pt-pop-tl-clear" style="${hasFilter ? '' : 'display:none;'}">Limpar</button>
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
      chip.textContent = `Todos com data (${totalInEra})`;
    } else if (mode === 'both') {
      chip.textContent = `Nascimento e morte (${totalBothInEra})`;
    }
  });
  const sumEl = hostEl.querySelector('#pt-pop-tl-summary');
  if (sumEl) sumEl.textContent = summaryText;
  const clearEl = hostEl.querySelector('#pt-pop-tl-clear');
  if (clearEl) clearEl.style.display = hasFilter ? '' : 'none';
}

// FIM people-tree-topbar.js

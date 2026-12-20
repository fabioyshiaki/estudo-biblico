/**
 * Menus da 2ª Caixa e do Menu dos Três Pontos para Mapas e Fotos (v1.0).
 * - Mapas: 2ª caixa abre exclusivamente "Mapas" organizado dentro da largura dela (sem
 *   poluir a tela do mapa); todo o restante vai para o menu dos três pontos.
 * - Fotos: 2ª caixa mantém exclusivamente "Fonte de fotos" (Coleções Locais / Aéreas 1917–1925);
 *   todo o restante vai para o menu dos três pontos com opções dinâmicas conforme a fonte ativa.
 */

import { getWorkspaceTopbarAnchorTop } from '../core/workspace-topbar-bridge.js';
import {
  buildAutoLoadSentinelHtml,
  bindAutoLoadSentinel
} from '../core/auto-load-more.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ensureMapPhotosCompactStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('mp-compact-box-styles')) return;

  const st = document.createElement('style');
  st.id = 'mp-compact-box-styles';
  st.textContent = `
    .mp-box-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1535;
      background: rgba(12, 16, 22, 0.28);
    }
    .mp-box-panel {
      position: fixed;
      z-index: 1540;
      max-height: min(76dvh, 540px);
      display: flex;
      flex-direction: column;
      border-radius: var(--v3-radius-card, 10px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 16px 38px rgba(0, 0, 0, 0.3);
      overflow: hidden;
      font-family: var(--font-ui, system-ui, sans-serif);
      box-sizing: border-box;
    }
    .mp-box-head {
      padding: 8px 10px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      display: flex;
      flex-direction: column;
      gap: 6px;
      flex-shrink: 0;
    }
    .mp-box-row {
      display: flex;
      align-items: center;
      gap: 5px;
      width: 100%;
    }
    .mp-box-select,
    .mp-box-input {
      width: 100%;
      min-width: 0;
      min-height: 32px;
      padding: 4px 8px;
      border-radius: 7px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.4px;
      font-weight: 600;
      box-sizing: border-box;
    }
    .mp-box-select {
      padding-right: 26px;
      text-overflow: ellipsis;
      overflow: hidden;
      white-space: nowrap;
    }
    .mp-box-btn {
      min-height: 32px;
      padding: 0 9px;
      border-radius: 7px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .mp-box-btn.is-primary {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    .mp-box-list {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
      -webkit-overflow-scrolling: touch;
      padding: 4px 0;
    }
    .mp-box-sec {
      padding: 6px 11px 3px;
      font-size: 10.6px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted, #5a616a);
    }
    .mp-box-item {
      width: 100%;
      min-height: 36px;
      padding: 6px 11px;
      border: 0;
      background: transparent;
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.8px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      box-sizing: border-box;
    }
    .mp-box-item:active {
      background: var(--bg-app, #f5f1e8);
    }
    .mp-box-item.is-active {
      color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.11));
    }
    .mp-box-item-label {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .mp-box-item-sub {
      font-size: 11px;
      font-weight: 600;
      color: var(--text-muted, #5a616a);
      flex-shrink: 0;
      max-width: 92px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .mp-ov-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding: 6px 12px 10px;
    }
  `;
  document.head.appendChild(st);
}

function computeSecondaryBoxGeometry(minWidth = 220, maxWidth = 340) {
  const vw = window.innerWidth || 360;
  const top = getWorkspaceTopbarAnchorTop();
  const btn = document.getElementById('btn-ws-top-secondary');
  const rect = btn ? btn.getBoundingClientRect() : null;

  if (rect && rect.width > 60) {
    const width = Math.min(vw - 16, Math.max(minWidth, Math.min(maxWidth, Math.round(rect.width))));
    const left = Math.max(8, Math.min(vw - width - 8, Math.round(rect.left)));
    return { top, left, width };
  }
  const width = Math.min(vw - 16, Math.max(minWidth, 270));
  return { top, left: Math.max(8, vw - width - 8), width };
}

// ============================================================================
// 1. MAPAS — DROPDOWN COMPACTO NA LARGURA DA 2ª CAIXA (SOMENTE MAPAS)
// ============================================================================

function buildCompactMapsListHtml({
  activeModulePath = '',
  sectionTitle = '',
  items = [],
  remainingCount = 0,
  isLoading = false,
  isGlobalSearch = false,
  currentOverlayKey = ''
} = {}) {
  if (isLoading) {
    return '<div style="padding:16px 12px;font-size:12.5px;color:var(--text-muted);text-align:center;">Carregando mapas do atlas...</div>';
  }

  const headTitle = sectionTitle || (
    isGlobalSearch
      ? `Busca em todos os atlas (${items.length}${remainingCount > 0 ? '+' : ''})`
      : `Mapas do Atlas (${items.length}${remainingCount > 0 ? '+' : ''})`
  );

  const backToAtlasHtml = isGlobalSearch
    ? `<div style="display:flex;align-items:center;justify-content:space-between;padding:4px 11px 2px;gap:6px;">
         <span class="mp-box-sec" style="padding:0;">${escapeHtml(headTitle)}</span>
         <button type="button" class="mp-box-btn" id="mp-maps-clear-global" style="min-height:24px;padding:0 7px;font-size:11px;">Atlas atual</button>
       </div>`
    : `<div class="mp-box-sec">${escapeHtml(headTitle)}</div>`;

  const rowsHtml = items.length
    ? items.map((it, idx) => {
        const key = `${it.modulePath || activeModulePath}::${it.rowid}`;
        const isAct = Boolean(it.isActive) || Boolean(currentOverlayKey && key === currentOverlayKey);
        return `
          <button type="button" class="mp-box-item${isAct ? ' is-active' : ''}" data-mp-map-idx="${idx}" title="${escapeHtml(it.tooltip || it.cleanTitle)}">
            <span class="mp-box-item-label">${escapeHtml(it.cleanTitle)}</span>
            <span class="mp-box-item-sub">${escapeHtml(isAct ? 'Ativo' : (it.subTag || ''))}</span>
          </button>
        `;
      }).join('')
    : '<div style="padding:14px 12px;font-size:12.4px;color:var(--text-muted);text-align:center;">Nenhum mapa encontrado neste atlas para este filtro.</div>';

  const sentinelHtml = remainingCount > 0
    ? buildAutoLoadSentinelHtml({
        id: 'mp-maps-more',
        text: `Carregando mais mapas (${remainingCount} restantes)...`
      })
    : '';

  return `${backToAtlasHtml}${rowsHtml}${sentinelHtml}`;
}

export function updateCompactMapsBoxList(hostEl, {
  activeModulePath = '',
  sectionTitle = '',
  items = [],
  remainingCount = 0,
  isLoading = false,
  isGlobalSearch = false,
  currentOverlayKey = '',
  preserveScroll = false,
  onLoadMore = () => {},
  onClearGlobalSearch = () => {}
} = {}) {
  if (!hostEl) return false;
  const listEl = hostEl.querySelector('#mp-maps-list');
  if (!listEl) return false;

  const prevScroll = preserveScroll ? listEl.scrollTop : 0;
  listEl.innerHTML = buildCompactMapsListHtml({
    activeModulePath,
    sectionTitle,
    items,
    remainingCount,
    isLoading,
    isGlobalSearch,
    currentOverlayKey
  });
  listEl.scrollTop = preserveScroll ? prevScroll : 0;

  listEl.querySelector('#mp-maps-clear-global')?.addEventListener('click', () => {
    onClearGlobalSearch();
  });

  if (remainingCount > 0 && !isLoading) {
    bindAutoLoadSentinel(listEl, '#mp-maps-more', () => {
      onLoadMore();
    }, { root: listEl });
  }
  return true;
}

export function openCompactMapsBoxDropdown({
  hostEl,
  modules = [],
  activeModulePath = '',
  sectionTitle = '',
  filterText = '',
  items = [],
  remainingCount = 0,
  isLoading = false,
  isGlobalSearch = false,
  hasActiveOverlay = false,
  currentOverlayKey = '',
  onChangeAtlas = () => {},
  onInputFilter = () => {},
  onSearchAllAtlases = () => {},
  onClearGlobalSearch = () => {},
  onSelectMapItem = () => {},
  onClearOverlay = () => {},
  onLoadMore = () => {},
  onOpenFolderConfig = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensureMapPhotosCompactStyles();

  const geo = computeSecondaryBoxGeometry(236, 336);
  const dismiss = () => {
    hostEl.innerHTML = '';
    onClose();
  };

  if (!modules.length) {
    hostEl.innerHTML = `
      <div class="mp-box-backdrop" id="mp-box-bg"></div>
      <div class="mp-box-panel" style="top:${geo.top}px;left:${geo.left}px;width:${geo.width}px;">
        <div class="mp-box-head">
          <div style="font-size:12.6px;color:var(--text-muted);line-height:1.45;">
            Nenhum atlas de mapas próprio encontrado. O mapa continua funcionando; para usar um atlas seu, configure a pasta dele.
          </div>
          <button type="button" class="mp-box-btn is-primary" id="mp-maps-open-folder">Configurar pasta</button>
        </div>
      </div>
    `;
    hostEl.querySelector('#mp-box-bg')?.addEventListener('click', dismiss);
    hostEl.querySelector('#mp-maps-open-folder')?.addEventListener('click', () => {
      dismiss();
      onOpenFolderConfig();
    });
    return;
  }

  hostEl.innerHTML = `
    <div class="mp-box-backdrop" id="mp-box-bg"></div>
    <div class="mp-box-panel" style="top:${geo.top}px;left:${geo.left}px;width:${geo.width}px;">
      <div class="mp-box-head">
        <select class="mp-box-select" id="mp-maps-atlas-sel" aria-label="Escolher atlas">
          ${modules.map((m) => `
            <option value="${escapeHtml(m.path)}"${m.path === activeModulePath ? ' selected' : ''}>
              ${escapeHtml(m.label)}
            </option>
          `).join('')}
        </select>
        <form class="mp-box-row" id="mp-maps-search-form">
          <input
            type="search"
            class="mp-box-input"
            id="mp-maps-filter-inp"
            value="${escapeHtml(filterText)}"
            placeholder="Filtrar neste atlas..."
            autocomplete="off"
          />
          <button type="submit" class="mp-box-btn" title="Buscar em todos os atlas">Todos</button>
          ${hasActiveOverlay ? '<button type="button" class="mp-box-btn" id="mp-maps-clear-ov" title="Remover sobreposição">&times;</button>' : ''}
        </form>
      </div>

      <div class="mp-box-list" id="mp-maps-list"></div>
    </div>
  `;

  updateCompactMapsBoxList(hostEl, {
    activeModulePath,
    sectionTitle,
    items,
    remainingCount,
    isLoading,
    isGlobalSearch,
    currentOverlayKey,
    preserveScroll: false,
    onLoadMore,
    onClearGlobalSearch
  });

  hostEl.querySelector('#mp-box-bg')?.addEventListener('click', dismiss);

  hostEl.querySelector('#mp-maps-atlas-sel')?.addEventListener('change', (ev) => {
    onChangeAtlas(ev.target.value || '');
  });

  const filterInp = hostEl.querySelector('#mp-maps-filter-inp');
  filterInp?.addEventListener('input', () => {
    onInputFilter(filterInp.value || '');
  });

  hostEl.querySelector('#mp-maps-search-form')?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    onSearchAllAtlases(filterInp ? filterInp.value.trim() : '');
  });

  hostEl.querySelector('#mp-maps-clear-ov')?.addEventListener('click', () => {
    dismiss();
    onClearOverlay();
  });

  hostEl.querySelector('#mp-maps-list')?.addEventListener('click', (ev) => {
    const itemBtn = ev.target.closest('[data-mp-map-idx]');
    if (!itemBtn) return;
    const idx = Number(itemBtn.getAttribute('data-mp-map-idx'));
    dismiss();
    onSelectMapItem(idx);
  });
}

// ============================================================================
// 2. MAPAS — MENU DOS TRÊS PONTOS (TODAS AS OPÇÕES QUE SAÍRAM DA 2ª CAIXA)
// ============================================================================

export function renderMapsOverflowSection(hostEl, opts = {}, { close, rerender } = {}) {
  if (!hostEl) return;
  ensureMapPhotosCompactStyles();

  const {
    openDrawer = '',
    routesBadge = 'Rotas e Épocas',
    placesCount = 0,
    folderHint = '',
    layersOpen = false,
    pinScopeMode = 'verse',
    verseScopeLabel = 'Local',
    hasChapterScope = false,
    chapterNumber = 1,
    scopeBook = 1,
    bookOptions = [],
    pinsSectionLabel = 'Locais',
    pinsList = [],
    extraPinsCount = 0,
    hasActiveOverlay = false,
    overlayTitle = '',
    onToggleDrawer = () => {},
    onToggleLayers = () => {},
    onSelectScopeMode = () => {},
    onSelectScopeBook = () => {},
    onSelectPin = () => {},
    onClearOverlay = () => {}
  } = opts;

  hostEl.innerHTML = `
    <section class="ms-ov-group">
      <div class="ms-ov-group-head" style="cursor:default;">
        <span>Mapas &amp; Ferramentas</span>
      </div>
      <div class="ms-ov-group-body">
        <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" data-mov-drawer="routes">
          <span class="ms-ov-label">Rotas e Épocas</span>
          <span class="ms-ov-label-muted">${escapeHtml(routesBadge)}</span>
        </button>
        <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" data-mov-drawer="viagens-guiadas">
          <span class="ms-ov-label">Viagens Guiadas</span>
          <span class="ms-ov-label-muted">${openDrawer === 'viagens-guiadas' ? 'Aberto' : '42 viagens passo a passo'}</span>
        </button>
        <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" data-mov-drawer="places">
          <span class="ms-ov-label">Locais Bíblicos</span>
          <span class="ms-ov-label-muted">${placesCount}</span>
        </button>
        <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" data-mov-drawer="camadas-do-mapa">
          <span class="ms-ov-label">Camadas do Mapa</span>
          <span class="ms-ov-label-muted">${openDrawer === 'camadas-do-mapa' ? 'Aberto' : 'Identificações, água, estradas e épocas'}</span>
        </button>
        <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" id="mov-layers">
          <span class="ms-ov-label">Camadas do Mapa (Base / Água / Pinos)</span>
          <span class="ms-ov-label-muted">${layersOpen ? 'Aberto' : 'Abrir'}</span>
        </button>
        ${hasActiveOverlay ? `
          <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" id="mov-clear-ov">
            <span class="ms-ov-label">Remover sobreposição (${escapeHtml(overlayTitle)})</span>
            <span class="ms-ov-label-muted">&times;</span>
          </button>
        ` : ''}
        <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" data-mov-drawer="viagem-alcance">
          <span class="ms-ov-label">Viagem e Alcance</span>
          <span class="ms-ov-label-muted">${openDrawer === 'viagem-alcance' ? 'Aberto' : 'Dia a dia e isócronas'}</span>
        </button>
        <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" data-mov-drawer="agua-sobrevivencia">
          <span class="ms-ov-label">Água e Sobrevivência</span>
          <span class="ms-ov-label-muted">${openDrawer === 'agua-sobrevivencia' ? 'Aberto' : 'Fontes, túneis e cerco'}</span>
        </button>
        <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" data-mov-drawer="campo-visao">
          <span class="ms-ov-label">Campo de Visão</span>
          <span class="ms-ov-label-muted">${openDrawer === 'campo-visao' ? 'Aberto' : 'Linha de visão'}</span>
        </button>
        <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" data-mov-drawer="pessoas-lugares">
          <span class="ms-ov-label">Pessoas e Lugares</span>
          <span class="ms-ov-label-muted">${openDrawer === 'pessoas-lugares' ? 'Aberto' : 'Onde passaram ↔ quem passou'}</span>
        </button>
        <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" data-mov-drawer="folder">
          <span class="ms-ov-label">Pasta dos módulos de mapa</span>
          <span class="ms-ov-label-muted">${escapeHtml(folderHint || 'Configurar')}</span>
        </button>
      </div>
    </section>

    <section class="ms-ov-group">
      <div class="ms-ov-group-head" style="cursor:default;">
        <span>Camada de Locais</span>
      </div>
      <div class="ms-ov-group-body">
        <div class="mp-ov-chips">
          <button type="button" class="ms-ov-pill${pinScopeMode === 'verse' ? ' is-active' : ''}" data-mov-scope="verse">${escapeHtml(verseScopeLabel)}</button>
          ${hasChapterScope ? `<button type="button" class="ms-ov-pill${pinScopeMode === 'chapter' ? ' is-active' : ''}" data-mov-scope="chapter">Capítulo ${chapterNumber}</button>` : ''}
          <button type="button" class="ms-ov-pill${pinScopeMode === 'book' ? ' is-active' : ''}" data-mov-scope="book">Por Livro</button>
        </div>
        ${pinScopeMode === 'book' && bookOptions.length ? `
          <div style="padding:0 12px 10px;">
            <select class="ms-ov-select" id="mov-book-sel" style="width:100%;">
              ${bookOptions.map((b) => `<option value="${b.book}"${b.book === scopeBook ? ' selected' : ''}>${escapeHtml(b.label)}</option>`).join('')}
            </select>
          </div>
        ` : ''}
        ${pinsList.length ? `
          <div style="padding:2px 12px 4px;font-size:11.4px;font-weight:700;color:var(--text-muted);">${escapeHtml(pinsSectionLabel)}</div>
          <div class="mp-ov-chips">
            ${pinsList.map((p) => `
              <button type="button" class="ms-ov-pill${p.isActive ? ' is-active' : ''}" data-mov-pin="${p.index}">${escapeHtml(p.name)}</button>
            `).join('')}
            ${extraPinsCount > 0 ? `<span style="font-size:11.5px;color:var(--text-muted);align-self:center;">+${extraPinsCount} no mapa</span>` : ''}
          </div>
        ` : ''}
      </div>
    </section>
  `;

  hostEl.querySelectorAll('[data-mov-drawer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-mov-drawer') || '';
      if (typeof close === 'function') close();
      onToggleDrawer(target);
    });
  });

  hostEl.querySelector('#mov-layers')?.addEventListener('click', () => {
    if (typeof close === 'function') close();
    onToggleLayers();
  });

  hostEl.querySelector('#mov-clear-ov')?.addEventListener('click', () => {
    if (typeof close === 'function') close();
    onClearOverlay();
  });

  hostEl.querySelectorAll('[data-mov-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onSelectScopeMode(btn.getAttribute('data-mov-scope') || 'verse');
      if (typeof rerender === 'function') rerender();
    });
  });

  hostEl.querySelector('#mov-book-sel')?.addEventListener('change', (ev) => {
    onSelectScopeBook(Number(ev.target.value) || 1);
    if (typeof rerender === 'function') rerender();
  });

  hostEl.querySelectorAll('[data-mov-pin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-mov-pin'));
      if (typeof close === 'function') close();
      onSelectPin(idx);
    });
  });
}

// ============================================================================
// 3. FOTOS — 2ª CAIXA SOMENTE "FONTE DE FOTOS"
// ============================================================================

export function openPhotoSourceOnlyDropdown({
  hostEl,
  activeTab = 'local',
  localBadge = '',
  aerialBadge = '',
  onSelectSource = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensureMapPhotosCompactStyles();

  const geo = computeSecondaryBoxGeometry(224, 310);
  const dismiss = () => {
    hostEl.innerHTML = '';
    onClose();
  };

  hostEl.innerHTML = `
    <div class="mp-box-backdrop" id="mp-box-bg"></div>
    <div class="mp-box-panel" style="top:${geo.top}px;left:${geo.left}px;width:${geo.width}px;">
      <div class="mp-box-sec">Fonte de Fotos</div>
      <div class="mp-box-list">
        <button type="button" class="mp-box-item${activeTab === 'local' ? ' is-active' : ''}" data-psrc-tab="local">
          <span class="mp-box-item-label">Coleções Locais</span>
          <span class="mp-box-item-sub">${escapeHtml(localBadge)}</span>
        </button>
        <button type="button" class="mp-box-item${activeTab === 'aerial' ? ' is-active' : ''}" data-psrc-tab="aerial">
          <span class="mp-box-item-label">Aéreas 1917–1925</span>
          <span class="mp-box-item-sub">${escapeHtml(aerialBadge)}</span>
        </button>
      </div>
    </div>
  `;

  hostEl.querySelector('#mp-box-bg')?.addEventListener('click', dismiss);
  hostEl.querySelectorAll('[data-psrc-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-psrc-tab') || 'local';
      dismiss();
      onSelectSource(next);
    });
  });
}

// ============================================================================
// 4. FOTOS — MENU DOS TRÊS PONTOS DINÂMICO CONFORME A FONTE ESCOLHIDA
// ============================================================================

export function renderPhotosOverflowSection(hostEl, opts = {}, { close } = {}) {
  if (!hostEl) return;
  ensureMapPhotosCompactStyles();

  const {
    activeTab = 'local',
    openDrawer = '',
    folderHint = '',
    hasCaption = false,
    showCaption = true,
    aerialActions = null,
    multiImages = [],
    relatedSectionLabel = '',
    relatedItems = [],
    onToggleGallery = () => {},
    onToggleCaption = () => {},
    onToggleAerialVariant = () => {},
    onSaveAerialOffline = () => {},
    onRemoveAerialOffline = () => {},
    onOpenAerialInMap = () => {},
    onSelectMultiImage = () => {},
    onSelectRelatedItem = () => {},
    onToggleFolder = () => {}
  } = opts;

  const isAerial = activeTab === 'aerial';

  const rowBtn = (idAttr, label, badge = '') => `
    <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" ${idAttr}>
      <span class="ms-ov-label">${escapeHtml(label)}</span>
      ${badge ? `<span class="ms-ov-label-muted">${escapeHtml(badge)}</span>` : ''}
    </button>
  `;

  let sourceSpecificRows = '';
  if (isAerial) {
    sourceSpecificRows = `
      ${rowBtn('id="pov-gallery"', 'Galeria de Pranchas (1917–1925)', openDrawer === 'gallery' ? 'Aberto' : 'Abrir')}
      ${hasCaption ? rowBtn('id="pov-caption"', showCaption ? 'Ocultar legenda e ficha' : 'Mostrar legenda e ficha', showCaption ? 'Visível' : 'Oculta') : ''}
      ${aerialActions && aerialActions.hasOriginalVariant
        ? rowBtn('id="pov-ae-var"', aerialActions.activeVariant === 'original' ? 'Ver imagem Restaurada' : 'Ver imagem Original (1925)', aerialActions.activeVariant === 'original' ? 'Original' : 'Restaurada')
        : ''}
      ${aerialActions && aerialActions.canSaveOffline
        ? rowBtn('id="pov-ae-save"', 'Salvar prancha para uso off-line', 'Offline')
        : ''}
      ${aerialActions && aerialActions.isCachedOffline
        ? rowBtn('id="pov-ae-rem"', 'Remover prancha do cache off-line', 'Salva')
        : ''}
      ${aerialActions && aerialActions.hasMapCoords
        ? rowBtn('id="pov-ae-map"', 'Abrir local no Mapa Bíblico', 'Mapa')
        : ''}
    `;
  } else {
    sourceSpecificRows = `
      ${rowBtn('id="pov-gallery"', 'Galeria de Coleções Locais', openDrawer === 'gallery' ? 'Aberto' : 'Abrir')}
      ${hasCaption ? rowBtn('id="pov-caption"', showCaption ? 'Ocultar legenda' : 'Mostrar legenda', showCaption ? 'Visível' : 'Oculta') : ''}
      ${rowBtn('id="pov-folder"', 'Pasta dos módulos de fotos', folderHint || 'Configurar')}
    `;
  }

  hostEl.innerHTML = `
    <section class="ms-ov-group">
      <div class="ms-ov-group-head" style="cursor:default;">
        <span>${isAerial ? 'Aéreas 1917–1925' : 'Coleções Locais'}</span>
      </div>
      <div class="ms-ov-group-body">
        ${sourceSpecificRows}
      </div>
    </section>

    ${!isAerial && multiImages.length > 1 ? `
      <section class="ms-ov-group">
        <div class="ms-ov-group-head" style="cursor:default;"><span>Imagens desta entrada (${multiImages.length})</span></div>
        <div class="mp-ov-chips">
          ${multiImages.map((im) => `
            <button type="button" class="ms-ov-pill${im.isActive ? ' is-active' : ''}" data-pov-multi="${im.index}">${escapeHtml(im.label)}</button>
          `).join('')}
        </div>
      </section>
    ` : ''}

    ${relatedItems.length ? `
      <section class="ms-ov-group">
        <div class="ms-ov-group-head" style="cursor:default;"><span>${escapeHtml(relatedSectionLabel || 'Relacionadas')}</span></div>
        <div class="mp-ov-chips">
          ${relatedItems.slice(0, 18).map((it) => `
            <button type="button" class="ms-ov-pill${it.isActive ? ' is-active' : ''}" data-pov-rel="${it.index}">${escapeHtml(it.label)}</button>
          `).join('')}
        </div>
      </section>
    ` : ''}
  `;

  const wrapClose = (fn) => () => {
    if (typeof close === 'function') close();
    fn();
  };

  hostEl.querySelector('#pov-gallery')?.addEventListener('click', wrapClose(onToggleGallery));
  hostEl.querySelector('#pov-caption')?.addEventListener('click', wrapClose(onToggleCaption));
  hostEl.querySelector('#pov-folder')?.addEventListener('click', wrapClose(onToggleFolder));
  hostEl.querySelector('#pov-ae-var')?.addEventListener('click', wrapClose(onToggleAerialVariant));
  hostEl.querySelector('#pov-ae-save')?.addEventListener('click', wrapClose(onSaveAerialOffline));
  hostEl.querySelector('#pov-ae-rem')?.addEventListener('click', wrapClose(onRemoveAerialOffline));
  hostEl.querySelector('#pov-ae-map')?.addEventListener('click', wrapClose(onOpenAerialInMap));

  hostEl.querySelectorAll('[data-pov-multi]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-pov-multi')) || 0;
      if (typeof close === 'function') close();
      onSelectMultiImage(idx);
    });
  });

  hostEl.querySelectorAll('[data-pov-rel]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-pov-rel')) || 0;
      if (typeof close === 'function') close();
      onSelectRelatedItem(idx);
    });
  });
}

// FIM map-photos-overflow.js

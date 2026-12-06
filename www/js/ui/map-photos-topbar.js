/**
 * Controlador de Menus Suspensos da Barra Superior Unificada (2 Caixas Exatas)
 * e estilos compartilhados de Mapas e Fotos.
 * - Caixa 1: escolhe entre a área "Mapas" e a área "Fotos".
 * - Caixa 2 (Mapas): Rotas, Locais, Mapas + seção "Configurações de Mapas" (Pasta e Camadas).
 * - Caixa 2 (Fotos): Coleções Locais, Aéreas 1917–1925 + Opções da Fonte (Galeria, Legenda)
 *   + seção "Configurações de Fotos" (Pasta).
 */

import { getWorkspaceTopbarAnchorTop } from '../core/workspace-topbar-bridge.js';
import { renderUiIcon } from './ui-icons.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ensureMapPhotosMenuStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('map-photos-topbar-menu-styles')) return;

  const style = document.createElement('style');
  style.id = 'map-photos-topbar-menu-styles';
  style.textContent = `
    .map-viewer-header.hidden,
    .pvm-source-bar.hidden {
      display: none !important;
    }
    .mp-menu-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1535;
      background: rgba(12, 16, 22, 0.34);
    }
    .mp-menu-panel {
      position: fixed;
      top: 60px;
      z-index: 1540;
      width: min(312px, calc(100vw - 20px));
      max-height: min(80vh, 560px);
      overflow-y: auto;
      border-radius: var(--v3-radius-card, 10px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.34);
      padding: 6px 0;
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .mp-menu-sec {
      padding: 8px 14px 4px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted, #5a616a);
    }
    .mp-menu-sep {
      height: 1px;
      background: var(--border, rgba(31, 35, 40, 0.12));
      margin: 5px 0;
    }
    .mp-menu-item {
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
    .mp-menu-item:hover {
      background: var(--bg-app, #f5f1e8);
    }
    .mp-menu-item.is-active {
      color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }
    .mp-menu-item-left {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .mp-menu-badge {
      font-size: 12px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
      max-width: 130px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .mp-menu-item.is-active .mp-menu-badge {
      color: var(--accent, #274c77);
    }
  `;
  document.head.appendChild(style);
}

export function ensureRichMapPlaceStyles() {
  ensureMapPhotosMenuStyles();
  if (typeof document === 'undefined') return;
  if (document.getElementById('map-rich-place-styles')) return;

  const style = document.createElement('style');
  style.id = 'map-rich-place-styles';
  style.textContent = `
    .map-hdr-ic {
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .map-info-card {
      max-height: min(64vh, 500px);
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
    }
    .map-layers-popover {
      max-height: calc(100% - 76px);
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
    }
    .map-water-sublist {
      display: flex;
      flex-direction: column;
      gap: 2px;
      margin: 2px 0 4px 10px;
      padding-left: 8px;
      border-left: 2px solid rgba(39, 76, 119, 0.28);
    }
    .map-layer-subopt {
      font-size: 12px !important;
      padding: 5px 8px !important;
      min-height: 28px !important;
    }
    .map-water-dot {
      display: inline-block;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .map-float-right {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .map-float-single.is-active {
      background: var(--accent, #274c77) !important;
      color: var(--accent-text, #ffffff) !important;
      border-color: var(--accent, #274c77) !important;
    }
    .map-drawer .map-drawer-row {
      flex-shrink: 0;
    }
    .map-drawer .map-index-list {
      min-height: 0;
    }
    .map-type-filter-bar {
      display: flex;
      align-items: center;
      flex-wrap: nowrap;
      flex-shrink: 0;
      gap: 6px;
      min-height: 40px;
      overflow-x: auto;
      overflow-y: hidden;
      padding: 4px 2px 4px;
      box-sizing: border-box;
      -webkit-overflow-scrolling: touch;
      scrollbar-width: none;
    }
    .map-type-filter-bar::-webkit-scrollbar {
      display: none;
    }
    .map-type-chip {
      display: inline-flex;
      align-items: center;
      flex-shrink: 0;
      gap: 4px;
      min-height: 30px;
      padding: 5px 11px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
      font-size: 12.5px;
      font-weight: 600;
      line-height: 1.2;
      box-sizing: border-box;
      white-space: nowrap;
      cursor: pointer;
    }
    .map-type-chip.is-active {
      border-color: var(--accent, #274c77);
      background: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    .map-alpha-bar {
      display: flex;
      align-items: center;
      flex-wrap: nowrap;
      flex-shrink: 0;
      gap: 4px;
      min-height: 34px;
      overflow-x: auto;
      overflow-y: hidden;
      padding: 2px 2px 4px;
      box-sizing: border-box;
      -webkit-overflow-scrolling: touch;
      scrollbar-width: none;
    }
    .map-alpha-bar::-webkit-scrollbar {
      display: none;
    }
    .map-alpha-chip {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      min-width: 26px;
      min-height: 26px;
      padding: 2px 7px;
      border-radius: 7px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
      font-size: 11.5px;
      font-weight: 700;
      line-height: 1;
      white-space: nowrap;
      cursor: pointer;
    }
    .map-alpha-chip.is-active {
      border-color: var(--accent, #274c77);
      background: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    .map-scope-select {
      height: 28px;
      max-width: 190px;
      padding: 0 8px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
      font-size: 12px;
      font-weight: 600;
      flex-shrink: 0;
    }
    .map-place-title-row {
      display: flex;
      align-items: baseline;
      gap: 6px;
      flex-wrap: wrap;
      min-width: 0;
    }
    .map-place-en {
      font-size: 12px;
      font-weight: 500;
      color: var(--text-muted, #5d646d);
    }
    .map-place-badges {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 5px;
      margin: 6px 0;
    }
    .map-ft-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 7px;
      font-size: 11.5px;
      font-weight: 600;
      border: 1px solid rgba(39, 76, 119, 0.25);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
      color: var(--accent, #274c77);
    }
    .map-prec-badge {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 7px;
      font-size: 11px;
      font-weight: 600;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-subtle, #ebe5d8);
      color: var(--text-main, #1f2328);
    }
    .map-coord-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      margin-top: 6px;
      padding: 6px 8px;
      border-radius: 8px;
      background: var(--bg-subtle, rgba(0, 0, 0, 0.04));
      font-size: 12px;
      color: var(--text-muted, #5d646d);
    }
    .map-mini-action {
      padding: 3px 8px;
      border-radius: 6px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .map-mini-action:active {
      opacity: 0.78;
    }
    .map-place-section {
      margin-top: 10px;
      padding-top: 8px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.1));
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .map-place-sec-label {
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted, #5d646d);
    }
    .map-aliases-text {
      font-size: 12px;
      line-height: 1.4;
      color: var(--text-main, #1f2328);
    }
    .map-variant-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 7px;
      border-radius: 6px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-subtle, rgba(0, 0, 0, 0.03));
      font-size: 11.5px;
      color: var(--text-main, #1f2328);
    }
    .map-variant-meta {
      font-size: 10px;
      color: var(--text-muted, #5d646d);
    }
    .map-journey-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 9px;
      border-radius: 8px;
      border: 1px solid var(--mj-color, var(--accent, #274c77));
      background: var(--bg-surface, #fbf9f4);
      color: var(--mj-color, var(--accent, #274c77));
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .map-journey-chip:active {
      opacity: 0.8;
    }
    .map-hier-trail {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px;
      font-size: 12px;
    }
    .map-hier-sep {
      color: var(--text-muted, #5d646d);
      font-weight: 700;
    }
    .map-hier-current {
      font-weight: 700;
      color: var(--text-main, #1f2328);
    }
    .map-chips-wrap {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
    .map-place-rel-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 8px;
      border-radius: 7px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #fbf9f4);
      color: var(--accent, #274c77);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .map-place-rel-chip:active {
      transform: scale(0.97);
    }
    .map-ext-link {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 9px;
      border-radius: 7px;
      border: 1px solid rgba(39, 76, 119, 0.25);
      background: var(--accent-soft, rgba(39, 76, 119, 0.08));
      color: var(--accent, #274c77);
      font-size: 11.5px;
      font-weight: 600;
      text-decoration: none;
    }
    .map-linked-list {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .map-linked-event {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      padding: 6px 8px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
      text-align: left;
      cursor: pointer;
    }
    .map-linked-event:active {
      opacity: 0.8;
    }
    .map-linked-ev-left {
      display: flex;
      align-items: flex-start;
      gap: 7px;
      min-width: 0;
      flex: 1;
    }
    .map-linked-ev-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      margin-top: 5px;
      flex-shrink: 0;
    }
    .map-linked-ev-text {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
    }
    .map-linked-ev-title {
      font-size: 12.5px;
      font-weight: 600;
      line-height: 1.3;
    }
    .map-linked-ev-meta {
      font-size: 11px;
      color: var(--text-muted, #5d646d);
    }
    .map-person-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 8px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #fbf9f4);
      color: var(--text-main, #1f2328);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .map-person-chip--born {
      border-color: rgba(31, 122, 90, 0.34);
      background: rgba(31, 122, 90, 0.08);
    }
    .map-person-chip--died {
      border-color: rgba(161, 41, 34, 0.32);
      background: rgba(161, 41, 34, 0.07);
    }
    .map-person-chip-sub {
      font-size: 10.5px;
      font-weight: 400;
      color: var(--text-muted, #5d646d);
    }
    .map-place-loading {
      font-size: 12px;
      color: var(--text-muted, #5d646d);
    }
  `;
  document.head.appendChild(style);
}

export function closeMapPhotosDropdown(hostEl) {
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

function getBox2PositionStyle() {
  const topPx = getWorkspaceTopbarAnchorTop();
  const rect = document.getElementById('btn-ws-top-secondary')?.getBoundingClientRect();
  if (rect && window.innerWidth > 540) {
    const leftPx = Math.max(8, Math.min(window.innerWidth - 324, Math.round(rect.left)));
    return `top:${topPx}px;left:${leftPx}px;`;
  }
  return `top:${topPx}px;right:10px;`;
}

/**
 * Dropdown da Caixa 1: escolhe entre a área "Mapas" e a área "Fotos".
 */
export function openMapPhotosAreaDropdown({
  hostEl,
  activeArea = 'maps',
  mapHint = '',
  photoHint = '',
  onSelectArea = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensureMapPhotosMenuStyles();

  hostEl.innerHTML = `
    <div class="mp-menu-backdrop" id="mp-menu-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="mp-menu-panel" style="${getBox1PositionStyle()}" data-bref-skip="1" data-ai-no-translate="1">
      <div class="mp-menu-sec">Mapas e Fotos</div>
      <button type="button" class="mp-menu-item${activeArea === 'maps' ? ' is-active' : ''}" data-mp-area="maps">
        <span class="mp-menu-item-left">
          ${renderUiIcon('maps', { size: 16 })}
          <span>Mapas</span>
        </span>
        <span class="mp-menu-badge">${escapeHtml(mapHint || (activeArea === 'maps' ? 'Ativo' : ''))}</span>
      </button>
      <button type="button" class="mp-menu-item${activeArea === 'photos' ? ' is-active' : ''}" data-mp-area="photos">
        <span class="mp-menu-item-left">
          ${renderUiIcon('photos', { size: 16 })}
          <span>Fotos</span>
        </span>
        <span class="mp-menu-badge">${escapeHtml(photoHint || (activeArea === 'photos' ? 'Ativo' : ''))}</span>
      </button>
    </div>
  `;

  hostEl.querySelector('#mp-menu-bg')?.addEventListener('click', () => {
    closeMapPhotosDropdown(hostEl);
    onClose();
  });

  hostEl.querySelectorAll('[data-mp-area]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-mp-area') || 'maps';
      closeMapPhotosDropdown(hostEl);
      onClose();
      onSelectArea(next);
    });
  });
}

/**
 * Dropdown da Caixa 2 na área Mapas:
 * - Seção principal: Rotas, Locais e Mapas
 * - Seção de configuração: Pasta dos módulos (+ Camadas e Remover sobreposição)
 */
export function openMapSecondaryDropdown({
  hostEl,
  openDrawer = '',
  routesBadge = '',
  placesCount = 0,
  mapsCount = 0,
  overlayTitle = '',
  folderHint = '',
  layersOpen = false,
  onToggleDrawer = () => {},
  onToggleLayers = () => {},
  onClearOverlay = null,
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensureMapPhotosMenuStyles();

  const drawerBadge = (id, fallback) => (openDrawer === id ? 'Aberto ✓' : fallback);

  hostEl.innerHTML = `
    <div class="mp-menu-backdrop" id="mp-menu-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="mp-menu-panel" style="${getBox2PositionStyle()}" data-bref-skip="1" data-ai-no-translate="1">
      <div class="mp-menu-sec">Ferramentas de Mapas</div>
      <button type="button" class="mp-menu-item${openDrawer === 'routes' ? ' is-active' : ''}" data-mp-drawer="routes">
        <span class="mp-menu-item-left">
          ${renderUiIcon('maps', { size: 16 })}
          <span>Rotas</span>
        </span>
        <span class="mp-menu-badge">${escapeHtml(drawerBadge('routes', routesBadge || 'Rotas e Épocas'))}</span>
      </button>

      <button type="button" class="mp-menu-item${openDrawer === 'places' ? ' is-active' : ''}" data-mp-drawer="places">
        <span class="mp-menu-item-left">
          ${renderUiIcon('search', { size: 16 })}
          <span>Locais</span>
        </span>
        <span class="mp-menu-badge">${escapeHtml(drawerBadge('places', placesCount > 0 ? `${placesCount}` : 'Buscar'))}</span>
      </button>

      <button type="button" class="mp-menu-item${openDrawer === 'maps' ? ' is-active' : ''}" data-mp-drawer="maps">
        <span class="mp-menu-item-left">
          ${renderUiIcon('menu', { size: 16 })}
          <span>Mapas</span>
        </span>
        <span class="mp-menu-badge">${escapeHtml(drawerBadge('maps', overlayTitle || (mapsCount > 0 ? `${mapsCount} atlas` : 'Atlas')))}</span>
      </button>

      <div class="mp-menu-sep"></div>
      <div class="mp-menu-sec">Configurações de Mapas</div>
      <button type="button" class="mp-menu-item${openDrawer === 'folder' ? ' is-active' : ''}" data-mp-drawer="folder">
        <span class="mp-menu-item-left">
          ${renderUiIcon('folder', { size: 16 })}
          <span>Pasta dos módulos</span>
        </span>
        <span class="mp-menu-badge">${escapeHtml(drawerBadge('folder', folderHint || 'Definir'))}</span>
      </button>

      <button type="button" class="mp-menu-item${layersOpen ? ' is-active' : ''}" id="mp-act-layers">
        <span class="mp-menu-item-left">
          ${renderUiIcon('settings', { size: 16 })}
          <span>Camadas do mapa</span>
        </span>
        <span class="mp-menu-badge">${layersOpen ? 'Aberto ✓' : ''}</span>
      </button>

      ${overlayTitle && typeof onClearOverlay === 'function' ? `
        <button type="button" class="mp-menu-item" id="mp-act-clear-ov">
          <span class="mp-menu-item-left">
            ${renderUiIcon('close', { size: 15 })}
            <span>Remover sobreposição</span>
          </span>
        </button>
      ` : ''}
    </div>
  `;

  hostEl.querySelector('#mp-menu-bg')?.addEventListener('click', () => {
    closeMapPhotosDropdown(hostEl);
    onClose();
  });

  hostEl.querySelectorAll('[data-mp-drawer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-mp-drawer') || '';
      closeMapPhotosDropdown(hostEl);
      onClose();
      onToggleDrawer(target);
    });
  });

  hostEl.querySelector('#mp-act-layers')?.addEventListener('click', () => {
    closeMapPhotosDropdown(hostEl);
    onClose();
    onToggleLayers();
  });

  hostEl.querySelector('#mp-act-clear-ov')?.addEventListener('click', () => {
    closeMapPhotosDropdown(hostEl);
    onClose();
    if (typeof onClearOverlay === 'function') onClearOverlay();
  });
}

/**
 * Dropdown da Caixa 2 na área Fotos:
 * - Fontes: Coleções Locais e Aéreas 1917–1925
 * - Opções da fonte ativa: Galeria / Pranchas e Legenda
 * - Configurações de Fotos: Pasta das coleções locais
 */
export function openPhotoSecondaryDropdown({
  hostEl,
  activeTab = 'local',
  openDrawer = '',
  localBadge = '',
  aerialBadge = '',
  folderHint = '',
  hasCaption = false,
  showCaption = true,
  onSelectTab = () => {},
  onToggleGallery = () => {},
  onToggleCaption = () => {},
  onToggleFolder = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensureMapPhotosMenuStyles();

  const galLabel = activeTab === 'aerial'
    ? 'Galeria Aérea, Filtros & Offline'
    : 'Galeria, Coleções e Busca';

  hostEl.innerHTML = `
    <div class="mp-menu-backdrop" id="mp-menu-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="mp-menu-panel" style="${getBox2PositionStyle()}" data-bref-skip="1" data-ai-no-translate="1">
      <div class="mp-menu-sec">Fontes de Fotos</div>
      <button type="button" class="mp-menu-item${activeTab === 'local' ? ' is-active' : ''}" data-mp-photo-tab="local">
        <span class="mp-menu-item-left">
          ${renderUiIcon('photos', { size: 16 })}
          <span>Coleções Locais</span>
        </span>
        <span class="mp-menu-badge">${escapeHtml(localBadge || (activeTab === 'local' ? 'Ativo' : ''))}</span>
      </button>

      <button type="button" class="mp-menu-item${activeTab === 'aerial' ? ' is-active' : ''}" data-mp-photo-tab="aerial">
        <span class="mp-menu-item-left">
          ${renderUiIcon('maps', { size: 16 })}
          <span>Aéreas 1917–1925</span>
        </span>
        <span class="mp-menu-badge">${escapeHtml(aerialBadge || (activeTab === 'aerial' ? 'Ativo' : ''))}</span>
      </button>

      <div class="mp-menu-sep"></div>
      <div class="mp-menu-sec">Opções da Fonte</div>
      <button type="button" class="mp-menu-item${openDrawer === 'gallery' ? ' is-active' : ''}" id="mp-photo-gallery">
        <span class="mp-menu-item-left">
          ${renderUiIcon('menu', { size: 16 })}
          <span>${escapeHtml(galLabel)}</span>
        </span>
        <span class="mp-menu-badge">${openDrawer === 'gallery' ? 'Aberto ✓' : ''}</span>
      </button>

      ${hasCaption ? `
        <button type="button" class="mp-menu-item${showCaption ? ' is-active' : ''}" id="mp-photo-caption">
          <span class="mp-menu-item-left">
            ${renderUiIcon('commentary', { size: 16 })}
            <span>Legenda da foto</span>
          </span>
          <span class="mp-menu-badge">${showCaption ? 'Visível ✓' : 'Oculta'}</span>
        </button>
      ` : ''}

      <div class="mp-menu-sep"></div>
      <div class="mp-menu-sec">Configurações de Fotos</div>
      <button type="button" class="mp-menu-item${openDrawer === 'folder' ? ' is-active' : ''}" id="mp-photo-folder">
        <span class="mp-menu-item-left">
          ${renderUiIcon('folder', { size: 16 })}
          <span>Pasta das coleções locais</span>
        </span>
        <span class="mp-menu-badge">${escapeHtml(openDrawer === 'folder' ? 'Aberto ✓' : (folderHint || 'Definir'))}</span>
      </button>
    </div>
  `;

  hostEl.querySelector('#mp-menu-bg')?.addEventListener('click', () => {
    closeMapPhotosDropdown(hostEl);
    onClose();
  });

  hostEl.querySelectorAll('[data-mp-photo-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-mp-photo-tab') || 'local';
      closeMapPhotosDropdown(hostEl);
      onClose();
      onSelectTab(next);
    });
  });

  hostEl.querySelector('#mp-photo-gallery')?.addEventListener('click', () => {
    closeMapPhotosDropdown(hostEl);
    onClose();
    onToggleGallery();
  });

  hostEl.querySelector('#mp-photo-caption')?.addEventListener('click', () => {
    closeMapPhotosDropdown(hostEl);
    onClose();
    onToggleCaption();
  });

  hostEl.querySelector('#mp-photo-folder')?.addEventListener('click', () => {
    closeMapPhotosDropdown(hostEl);
    onClose();
    onToggleFolder();
  });
}

// FIM map-photos-topbar.js

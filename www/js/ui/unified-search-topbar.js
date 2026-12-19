/**
 * Controlador de Menus Suspensos da Barra Superior Unificada (2 Caixas Exatas)
 * para a Pesquisa Unificada (`bible-search-modal.js`).
 * - Caixa 1: escolhe entre Bíblia, Comentário ou Dicionário.
 * - Caixa 2: exibe os filtros específicos do domínio escolhido + ações da pesquisa
 *   (Restaurar filtros, Limpar resultados, Fontes e Logs).
 */

import { getWorkspaceTopbarAnchorTop } from '../core/workspace-topbar-bridge.js';
import { escapeHtml } from './unified-search-config.js';
import { renderUiIcon } from './ui-icons.js';

export const UNIFIED_SEARCH_KINDS = Object.freeze([
  { id: 'bible', label: 'Bíblia', pluralLabel: 'Bíblias', icon: 'bible' },
  { id: 'commentary', label: 'Comentário', pluralLabel: 'Comentários', icon: 'commentary' },
  { id: 'dictionary', label: 'Dicionário', pluralLabel: 'Dicionários', icon: 'dictionary' }
]);

export function getUnifiedSearchKindMeta(kind) {
  return UNIFIED_SEARCH_KINDS.find((k) => k.id === kind) || UNIFIED_SEARCH_KINDS[0];
}

export function ensureUnifiedSearchTopbarStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('us-topbar-menu-styles')) return;

  const st = document.createElement('style');
  st.id = 'us-topbar-menu-styles';
  st.textContent = `
    #ms-search-backdrop .ms-search-header.hidden,
    #ms-search-backdrop .ms-kind-tabs.hidden,
    #ms-search-backdrop #ms-btn-collapse.hidden,
    #ms-search-backdrop #ms-filters-panel.hidden {
      display: none !important;
    }
    .us-top-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1535;
      background: rgba(12, 16, 22, 0.36);
    }
    .us-top-panel {
      position: fixed;
      top: 60px;
      z-index: 1540;
      width: min(304px, calc(100vw - 20px));
      max-height: min(82dvh, 620px);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border-radius: var(--v3-radius-card, 10px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 16px 42px rgba(0, 0, 0, 0.36);
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .us-top-panel--filters {
      width: min(468px, calc(100vw - 16px));
    }
    .us-top-scroll {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 6px 0;
      -webkit-overflow-scrolling: touch;
    }
    .us-top-panel--filters .us-top-scroll {
      padding: 8px 12px 10px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .us-top-sec {
      padding: 8px 14px 4px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted, #5a616a);
    }
    .us-top-panel--filters .us-top-sec {
      padding: 6px 2px 2px;
    }
    .us-top-sep {
      height: 1px;
      background: var(--border, rgba(31, 35, 40, 0.12));
      margin: 4px 0;
    }
    .us-top-item {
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
    .us-top-item:hover {
      background: var(--bg-app, #f5f1e8);
    }
    .us-top-item.is-active {
      color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }
    .us-top-item-left {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .us-top-badge {
      font-size: 12px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
      max-width: 135px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .us-top-item.is-active .us-top-badge {
      color: var(--accent, #274c77);
    }
    .us-top-actions-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding-top: 2px;
    }
    .us-top-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 12px;
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      background: var(--bg-surface, #fbf9f4);
      flex-shrink: 0;
      flex-wrap: wrap;
    }
    .us-top-foot-group {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
  `;
  document.head.appendChild(st);
}

export function closeUnifiedSearchDropdown(hostEl) {
  if (hostEl) hostEl.innerHTML = '';
}

function getBox1PositionStyle() {
  const topPx = getWorkspaceTopbarAnchorTop();
  const rect = document.getElementById('ws-top-box1')?.getBoundingClientRect();
  const leftPx = rect
    ? Math.max(8, Math.min(window.innerWidth - 312, Math.round(rect.left)))
    : 10;
  return `top:${topPx}px;left:${leftPx}px;`;
}

function getBox2PositionStyle() {
  const topPx = getWorkspaceTopbarAnchorTop();
  const rect = document.getElementById('btn-ws-top-secondary')?.getBoundingClientRect();
  // Mesma largura do CSS (.us-top-panel--filters em ajustes-fabio.css):
  // divergir daqui cortava o painel pela direita (Fabio, 19/12/2026).
  // Em tela dividida o painel vive no iframe do lado, então innerWidth
  // já é a largura do lado.
  const maxPanelW = Math.min(560, window.innerWidth - 16);
  const wantedLeft = rect ? Math.round(rect.left) : 8;
  const leftPx = Math.max(8, Math.min(window.innerWidth - maxPanelW - 8, wantedLeft));
  return `top:${topPx}px;left:${leftPx}px;width:${maxPanelW}px;`;
}

/**
 * Dropdown da Caixa 1: escolhe entre Bíblia, Comentário e Dicionário.
 */
export function openUnifiedSearchKindDropdown({
  hostEl,
  activeKind = 'bible',
  counts = { bible: 0, commentary: 0, dictionary: 0 },
  onSelectKind = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensureUnifiedSearchTopbarStyles();

  hostEl.innerHTML = `
    <div class="us-top-backdrop" id="us-top-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="us-top-panel" style="${getBox1PositionStyle()}" data-bref-skip="1" data-ai-no-translate="1">
      <div class="us-top-sec">Pesquisar em</div>
      <div class="us-top-scroll">
        ${UNIFIED_SEARCH_KINDS.map((k) => {
          const isAct = k.id === activeKind;
          const cnt = Number(counts && counts[k.id]) || 0;
          return `
            <button type="button" class="us-top-item${isAct ? ' is-active' : ''}" data-us-pick-kind="${k.id}">
              <span class="us-top-item-left">
                ${renderUiIcon(k.icon, { size: 16 })}
                <span>${escapeHtml(k.label)}</span>
              </span>
              <span class="us-top-badge">${cnt > 0 ? `${cnt} mód.` : 'Sem mód.'}</span>
            </button>
          `;
        }).join('')}
      </div>
    </div>
  `;

  hostEl.querySelector('#us-top-bg')?.addEventListener('click', () => {
    closeUnifiedSearchDropdown(hostEl);
    onClose();
  });

  hostEl.querySelectorAll('[data-us-pick-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-us-pick-kind') || 'bible';
      closeUnifiedSearchDropdown(hostEl);
      onClose();
      onSelectKind(next);
    });
  });
}

/**
 * Dropdown da Caixa 2: exibe os filtros específicos do domínio ativo + ações da pesquisa.
 */
export function openUnifiedSearchFiltersDropdown({
  hostEl,
  activeKind = 'bible',
  filtersHtml = '',
  hasQuery = false,
  hasResults = false,
  onBindFilters = () => {},
  onRunSearch = () => {},
  onResetFilters = () => {},
  onClearResults = () => {},
  onOpenSources = () => {},
  onOpenLogs = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensureUnifiedSearchTopbarStyles();

  const meta = getUnifiedSearchKindMeta(activeKind);

  hostEl.innerHTML = `
    <div class="us-top-backdrop" id="us-top-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="us-top-panel us-top-panel--filters" style="${getBox2PositionStyle()}" data-bref-skip="1" data-ai-no-translate="1">
      <div class="ms-filt-b-head">
        <span class="ms-filt-b-title">Filtros — ${escapeHtml(meta.label)}</span>
        <button type="button" class="ms-filt-b-close" id="us-act-done">Fechar ✕</button>
      </div>
      <div class="us-top-scroll" id="us-top-scroll">
        <div id="us-top-filters-slot">${filtersHtml}</div>
        <div class="ms-filt-b-textrow">
          <button type="button" id="us-act-sources">fontes (${escapeHtml(meta.pluralLabel)})</button>
          <span aria-hidden="true">·</span>
          <button type="button" id="us-act-logs">logs</button>
          ${hasResults ? '<span aria-hidden="true">·</span><button type="button" id="us-act-clear-res">limpar resultados</button>' : ''}
        </div>
      </div>
      <div class="ms-filt-b-foot">
        <button type="button" class="ms-filt-b-btn ms-filt-b-btn--ghost" id="us-act-reset">Restaurar filtros</button>
        <button type="button" class="ms-filt-b-btn" id="us-act-run">Ver resultados</button>
      </div>
    </div>
  `;

  const closeAll = () => {
    closeUnifiedSearchDropdown(hostEl);
    onClose();
  };

  hostEl.querySelector('#us-top-bg')?.addEventListener('click', closeAll);
  hostEl.querySelector('#us-act-done')?.addEventListener('click', closeAll);

  hostEl.querySelector('#us-act-run')?.addEventListener('click', () => {
    closeAll();
    if (hasQuery) onRunSearch();
  });

  hostEl.querySelector('#us-act-reset')?.addEventListener('click', () => {
    onResetFilters();
  });

  hostEl.querySelector('#us-act-clear-res')?.addEventListener('click', () => {
    closeAll();
    onClearResults();
  });

  hostEl.querySelector('#us-act-sources')?.addEventListener('click', () => {
    closeAll();
    onOpenSources();
  });

  hostEl.querySelector('#us-act-logs')?.addEventListener('click', () => {
    closeAll();
    onOpenLogs();
  });

  const slotEl = hostEl.querySelector('#us-top-filters-slot');
  if (slotEl && typeof onBindFilters === 'function') {
    onBindFilters(slotEl);
  }
}

/**
 * Atualiza somente o miolo de filtros da Caixa 2 enquanto o dropdown permanece aberto
 * (ex.: ao escolher "Personalizado" para revelar livro inicial/final ou trocar campo alvo).
 */
export function updateUnifiedSearchFiltersSlot(hostEl, filtersHtml, onBindFilters = null) {
  if (!hostEl) return false;
  const scrollEl = hostEl.querySelector('#us-top-scroll');
  const slotEl = hostEl.querySelector('#us-top-filters-slot');
  if (!slotEl) return false;
  const prevTop = scrollEl ? scrollEl.scrollTop : 0;
  slotEl.innerHTML = filtersHtml;
  if (scrollEl) scrollEl.scrollTop = prevTop;
  if (typeof onBindFilters === 'function') {
    onBindFilters(slotEl);
  }
  return true;
}

// FIM unified-search-topbar.js

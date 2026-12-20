/**
 * Controlador de Menus Suspensos da Barra Superior Unificada (2 Caixas Exatas)
 * para o Estúdio Visual Bíblico.
 * - Caixa 1: seletor das ferramentas do Estúdio Visual (incl. Texto Original AT/NT).
 * - Caixa 2: painel dinâmico com os controles específicos da ferramenta escolhida
 *   na Caixa 1 (atualizável no lugar sem fechar o menu ao trocar subopções).
 */

import { getWorkspaceTopbarAnchorTop } from '../core/workspace-topbar-bridge.js';
import { renderUiIcon } from './ui-icons.js';
import { VS_TABS, VS_CATEGORIES, getVisualStudioTabMeta } from './visual-studio-registry.js';

// As ferramentas vêm do registro único (visual-studio-registry.js,
// lote A24a); reexportadas aqui com o nome antigo para compatibilidade.
export const VS_TOOLS = VS_TABS;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function getVisualStudioToolMeta(tabId) {
  return getVisualStudioTabMeta(tabId);
}

export function ensureVisualStudioTopbarStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('vs-topbar-menu-styles')) return;

  const st = document.createElement('style');
  st.id = 'vs-topbar-menu-styles';
  st.textContent = `
    #visual-studio-overlay .vs-header.hidden,
    #visual-studio-overlay .vs-hub-tabs.hidden {
      display: none !important;
    }
    .vs-top-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1535;
      background: rgba(12, 16, 22, 0.36);
    }
    .vs-top-panel {
      position: fixed;
      top: 60px;
      z-index: 1540;
      width: min(312px, calc(100vw - 20px));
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
    .vs-top-panel--controls {
      width: min(468px, calc(100vw - 16px));
    }
    .vs-top-panel-scroll {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 6px 0;
      -webkit-overflow-scrolling: touch;
    }
    .vs-top-panel--controls .vs-top-panel-scroll {
      padding: 10px 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .vs-top-panel--controls .vs-card {
      margin: 0;
      border: 0;
      padding: 0;
      background: transparent;
      box-shadow: none;
    }
    .vs-top-sec {
      padding: 8px 14px 4px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted, #5a616a);
    }
    .vs-top-item {
      width: 100%;
      min-height: 41px;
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
    .vs-top-item:hover {
      background: var(--bg-app, #f5f1e8);
    }
    .vs-top-item.is-active {
      color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }
    .vs-top-badge {
      font-size: 11.6px;
      font-weight: 600;
      color: var(--text-muted, #5a616a);
      max-width: 145px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .vs-top-item.is-active .vs-top-badge {
      color: var(--accent, #274c77);
    }
    .vs-top-search {
      padding: 10px 12px 4px;
      flex-shrink: 0;
    }
    .vs-top-search input {
      width: 100%;
      box-sizing: border-box;
      min-height: 38px;
      padding: 8px 11px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 14px;
    }
    .vs-top-search input:focus-visible,
    .vs-top-item:focus-visible {
      outline: var(--focus-ring, 2px solid var(--accent, #274c77));
      outline-offset: var(--focus-offset, 2px);
    }
    .vs-top-empty {
      padding: 14px;
      font-size: 13.5px;
      color: var(--text-muted, #5a616a);
    }
    .vs-top-foot {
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
    .vs-top-foot-group {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
  `;
  document.head.appendChild(st);
}

export function closeVisualStudioDropdown(hostEl) {
  if (!hostEl) return;
  // Lote EE-5: o ouvinte de Escape do menu de ferramentas morre junto
  // com o dropdown, mesmo quando quem fecha é o modal por outro caminho.
  if (hostEl._vsToolsKeydown) {
    document.removeEventListener('keydown', hostEl._vsToolsKeydown, true);
    hostEl._vsToolsKeydown = null;
  }
  hostEl.innerHTML = '';
}

function getBox1PositionStyle() {
  const topPx = getWorkspaceTopbarAnchorTop();
  const rect = document.getElementById('ws-top-box1')?.getBoundingClientRect();
  const leftPx = rect
    ? Math.max(8, Math.min(window.innerWidth - 320, Math.round(rect.left)))
    : 10;
  return `top:${topPx}px;left:${leftPx}px;`;
}

function getBox2PositionStyle() {
  const topPx = getWorkspaceTopbarAnchorTop();
  const rect = document.getElementById('btn-ws-top-secondary')?.getBoundingClientRect();
  const maxPanelW = Math.min(468, window.innerWidth - 16);
  if (rect && window.innerWidth > 540) {
    const leftPx = Math.max(8, Math.min(window.innerWidth - maxPanelW - 8, Math.round(rect.left)));
    return `top:${topPx}px;left:${leftPx}px;`;
  }
  return `top:${topPx}px;right:8px;`;
}

/**
 * Dropdown da Caixa 1: escolhe uma das ferramentas do Estúdio Visual.
 * Lote EE-5: busca sem acento (rótulo + dica), até 2 Recentes
 * (gobible_vs_recentes_v1, gravados pelo modal ao selecionar) e as
 * 5 categorias do registro — mesmo padrão aprovado na 1.ª caixa do
 * Estudo. Sem autofocus: o teclado não sobe sozinho no tablet.
 */
function normalizeSearchText(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function readRecentToolIds() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem('gobible_vs_recentes_v1') || '[]');
    return (Array.isArray(parsed) ? parsed : [])
      .filter((id) => VS_TOOLS.some((t) => t.id === id))
      .slice(0, 2);
  } catch (e) {
    return [];
  }
}

export function openVisualStudioToolsDropdown({
  hostEl,
  activeTab = 'words',
  onSelectTool = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensureVisualStudioTopbarStyles();

  const recents = readRecentToolIds();
  const itemHtml = (t) => {
    const isAct = t.id === activeTab;
    const searchText = normalizeSearchText(`${t.label} ${t.hint || ''}`);
    return `
            <button type="button" class="vs-top-item${isAct ? ' is-active' : ''}" data-vs-pick-tool="${t.id}" data-vs-search="${escapeHtml(searchText)}">
              <span>${escapeHtml(t.label)}</span>
              <span class="vs-top-badge">${escapeHtml(isAct ? 'Ativa ✓' : t.hint)}</span>
            </button>`;
  };
  const groupHtml = (title, tools) => (tools.length ? `
        <div class="vs-top-group" data-vs-group="${escapeHtml(title)}">
          <div class="vs-top-sec">${escapeHtml(title)}</div>
          ${tools.map(itemHtml).join('')}
        </div>` : '');
  const recentTools = recents
    .map((id) => VS_TOOLS.find((t) => t.id === id))
    .filter(Boolean);

  hostEl.innerHTML = `
    <div class="vs-top-backdrop" id="vs-top-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="vs-top-panel" style="${getBox1PositionStyle()}" data-bref-skip="1" data-ai-no-translate="1">
      <div class="vs-top-search"><input type="search" id="vs-top-search" placeholder="Buscar ferramenta…" aria-label="Buscar ferramenta no Estúdio Visual"></div>
      <div class="vs-top-panel-scroll" id="vs-top-tools-list">
        ${groupHtml('Recentes', recentTools)}
        ${VS_CATEGORIES.map((cat) => groupHtml(cat.label, VS_TOOLS.filter((t) => t.category === cat.id))).join('')}
        <div class="vs-top-empty" id="vs-top-empty" hidden>Nenhuma ferramenta com esse nome.</div>
      </div>
    </div>
  `;

  const close = () => {
    document.removeEventListener('keydown', onKeydown, true);
    closeVisualStudioDropdown(hostEl);
    onClose();
  };
  const onKeydown = (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      close();
    }
  };
  hostEl._vsToolsKeydown = onKeydown;
  document.addEventListener('keydown', onKeydown, true);

  hostEl.querySelector('#vs-top-bg')?.addEventListener('click', close);

  const searchEl = hostEl.querySelector('#vs-top-search');
  searchEl?.addEventListener('input', () => {
    const q = normalizeSearchText(searchEl.value.trim());
    let visible = 0;
    hostEl.querySelectorAll('.vs-top-group').forEach((group) => {
      let groupVisible = 0;
      group.querySelectorAll('[data-vs-pick-tool]').forEach((btn) => {
        const show = !q || (btn.getAttribute('data-vs-search') || '').includes(q);
        btn.style.display = show ? '' : 'none';
        if (show) groupVisible += 1;
      });
      group.style.display = groupVisible ? '' : 'none';
      visible += groupVisible;
    });
    const emptyEl = hostEl.querySelector('#vs-top-empty');
    if (emptyEl) emptyEl.hidden = visible > 0;
  });

  hostEl.querySelectorAll('[data-vs-pick-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-vs-pick-tool') || 'words';
      close();
      onSelectTool(next);
    });
  });

  window.requestAnimationFrame(() => {
    const act = hostEl.querySelector('.vs-top-group:not([data-vs-group="Recentes"]) .vs-top-item.is-active')
      || hostEl.querySelector('.vs-top-item.is-active');
    if (act && typeof act.scrollIntoView === 'function') {
      act.scrollIntoView({ behavior: 'auto', block: 'nearest' });
    }
  });
}

/**
 * Dropdown da Caixa 2: exibe os controles dinâmicos da ferramenta ativa.
 */
export function openVisualStudioControlsDropdown({
  hostEl,
  toolLabel = 'Controles',
  controlsHtml = '',
  showRefresh = true,
  onBindControls = () => {},
  onRefresh = () => {},
  onOpenHelp = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensureVisualStudioTopbarStyles();

  hostEl.innerHTML = `
    <div class="vs-top-backdrop" id="vs-top-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="vs-top-panel vs-top-panel--controls" style="${getBox2PositionStyle()}" data-bref-skip="1" data-ai-no-translate="1">
      <div class="vs-top-sec">Controles — ${escapeHtml(toolLabel)}</div>
      <div class="vs-top-panel-scroll" id="vs-top-controls-slot">${controlsHtml}</div>
      <div class="vs-top-foot">
        <div class="vs-top-foot-group">
          ${showRefresh ? `
            <button type="button" class="vs-chip-btn" id="vs-top-act-refresh" style="display:inline-flex;align-items:center;gap:5px;">
              ${renderUiIcon('refresh', { size: 14 })}
              <span>Atualizar</span>
            </button>
          ` : ''}
          <button type="button" class="vs-chip-btn" id="vs-top-act-help">Ajuda (?)</button>
        </div>
        <button type="button" class="vs-chip-btn is-active" id="vs-top-act-done">Fechar</button>
      </div>
    </div>
  `;

  hostEl.querySelector('#vs-top-bg')?.addEventListener('click', () => {
    closeVisualStudioDropdown(hostEl);
    onClose();
  });

  hostEl.querySelector('#vs-top-act-done')?.addEventListener('click', () => {
    closeVisualStudioDropdown(hostEl);
    onClose();
  });

  hostEl.querySelector('#vs-top-act-refresh')?.addEventListener('click', () => {
    closeVisualStudioDropdown(hostEl);
    onClose();
    onRefresh();
  });

  hostEl.querySelector('#vs-top-act-help')?.addEventListener('click', () => {
    closeVisualStudioDropdown(hostEl);
    onClose();
    onOpenHelp();
  });

  const slotEl = hostEl.querySelector('#vs-top-controls-slot');
  if (slotEl) {
    slotEl.__vsControlsHtml = controlsHtml;
    // Tocar numa opção (pílula, botão, seletor) com um campo de
    // texto focado tira o foco do campo antes do clique, como o
    // toque faz no aparelho: sem isso a sincronização entendia
    // "ainda digitando" e a caixa aberta não acompanhava a opção.
    slotEl.addEventListener('pointerdown', (ev) => {
      const active = document.activeElement;
      if (!active || !slotEl.contains(active)) return;
      const editing = active.isContentEditable || active.tagName === 'TEXTAREA'
        || (active.tagName === 'INPUT'
          && TEXT_LIKE_INPUT_TYPES.has(String(active.type || 'text').toLowerCase()));
      if (editing && ev.target !== active && !active.contains(ev.target)) {
        active.blur();
      }
    }, true);
    if (typeof onBindControls === 'function') {
      onBindControls(slotEl);
    }
  }
}

const TEXT_LIKE_INPUT_TYPES = new Set([
  'text', 'search', 'number', 'email', 'tel', 'url', 'password',
  'date', 'time', 'month', 'week', 'datetime-local', 'range'
]);

/**
 * A pessoa está digitando/arrastando um campo da Caixa 2 agora?
 * Nesse caso reconstruir a caixa destruiria o teclado, a composição
 * do texto ou o arraste do controle deslizante — a sincronização
 * espera o próximo toque fora do campo. Botão, pílula, caixa de
 * seleção e seletor não contam: clicar neles tem de refletir na
 * caixa aberta na hora (defeito relatado pelo Fabio em 20/12/2026:
 * "todas caixas ficam assim não importa se clica ou não").
 */
export function isEditingVisualStudioControls(hostEl) {
  if (!hostEl || typeof document === 'undefined') return false;
  const slotEl = hostEl.querySelector('#vs-top-controls-slot');
  const active = document.activeElement;
  if (!slotEl || !active || !slotEl.contains(active)) return false;
  if (active.isContentEditable) return true;
  if (active.tagName === 'TEXTAREA') return true;
  if (active.tagName === 'INPUT') {
    return TEXT_LIKE_INPUT_TYPES.has(String(active.type || 'text').toLowerCase());
  }
  return false;
}

function controlsElementSignature(el) {
  const data = Object.keys(el.dataset || {}).sort()
    .map((key) => `${key}=${el.dataset[key]}`).join('|');
  return [el.tagName, el.id || '', el.getAttribute('type') || '', data].join('::');
}

/**
 * Atualiza o conteúdo interno da Caixa 2 enquanto o dropdown continua aberto
 * (ex.: ao trocar Capítulo/Livro/Conjunto ou alternar submodo sem fechar o menu).
 * Preserva rolagem da caixa e foco/seleção/valor do campo em uso, para a
 * reconstrução não roubar o teclado de quem está nos controles. HTML
 * idêntico ao já exibido não reconstrói (sem piscar a cada render do corpo).
 */
export function updateVisualStudioControlsSlot(hostEl, controlsHtml, onBindControls = null, { force = false } = {}) {
  if (!hostEl) return false;
  const slotEl = hostEl.querySelector('#vs-top-controls-slot');
  if (!slotEl) return false;
  if (!force && slotEl.__vsControlsHtml === controlsHtml) return true;
  const prevScroll = slotEl.scrollTop;
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  let focusState = null;
  if (active && slotEl.contains(active) && active !== slotEl) {
    const signature = controlsElementSignature(active);
    const same = [...slotEl.querySelectorAll('*')]
      .filter((el) => controlsElementSignature(el) === signature);
    focusState = {
      signature,
      index: Math.max(0, same.indexOf(active)),
      value: 'value' in active ? active.value : null,
      checked: 'checked' in active ? active.checked : null,
      selectionStart: typeof active.selectionStart === 'number' ? active.selectionStart : null,
      selectionEnd: typeof active.selectionEnd === 'number' ? active.selectionEnd : null
    };
  }
  slotEl.innerHTML = controlsHtml;
  slotEl.__vsControlsHtml = controlsHtml;
  slotEl.scrollTop = prevScroll;
  if (typeof onBindControls === 'function') {
    onBindControls(slotEl);
  }
  if (focusState) {
    const candidates = [...slotEl.querySelectorAll('*')]
      .filter((el) => controlsElementSignature(el) === focusState.signature);
    const target = candidates[focusState.index] || candidates[0];
    if (target && typeof target.focus === 'function') {
      // Campo em edição: o valor digitado manda sobre o HTML novo
      // (o estado da tela pode ainda não ter absorvido a tecla).
      if (focusState.value !== null && 'value' in target
        && target.value !== focusState.value
        && (target.tagName === 'TEXTAREA'
          || (target.tagName === 'INPUT'
            && TEXT_LIKE_INPUT_TYPES.has(String(target.type || 'text').toLowerCase())))) {
        target.value = focusState.value;
      }
      if (focusState.checked !== null && 'checked' in target) {
        target.checked = focusState.checked;
      }
      target.focus({ preventScroll: true });
      if (focusState.selectionStart !== null
        && typeof target.setSelectionRange === 'function') {
        try {
          target.setSelectionRange(focusState.selectionStart, focusState.selectionEnd);
        } catch (err) { /* foco restaurado já basta */ }
      }
      slotEl.scrollTop = prevScroll;
    }
  }
  return true;
}

// FIM visual-studio-topbar.js

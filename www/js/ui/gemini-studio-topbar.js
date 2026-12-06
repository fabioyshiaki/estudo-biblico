/**
 * Controlador de Menus Suspensos da Barra Superior Unificada (2 Caixas Exatas)
 * para o módulo de IA (`gemini-studio-modal.js`).
 * - Caixa 1: escolhe entre Chat e Notebook.
 * - Caixa 2: exibe os controles conforme a escolha da Caixa 1 + Configurações internas do módulo.
 */

import { getWorkspaceTopbarAnchorTop } from '../core/workspace-topbar-bridge.js';
import { getGeminiConfig, hasGeminiApiKey } from '../ai/gemini-config.js';
import { listSavedAiSessions } from '../ai/gemini-orchestrator.js';
import { escapeHtml } from './visual-studio-renderers.js';
import { renderUiIcon } from './ui-icons.js';

export const MOTOR_BUTTONS = Object.freeze([
  { id: 'auto', label: 'Auto', title: 'Escolhe automaticamente entre Forte, Médio e Simples' },
  { id: 'gemini-4-hydrogen', label: 'Forte', title: 'Gemini 4 Hydrogen (Gratuito • Raciocínio profundo)' },
  { id: 'gemini-3.8-flash', label: 'Médio', title: 'Gemini 3.8 Flash (Gratuito • Equilibrado para ferramentas)' },
  { id: 'gemini-3.5-flash-lite', label: 'Simples', title: 'Gemini 3.5 Flash-Lite (Gratuito • Rápido e cota ampla)' }
]);

export const MODE_BUTTONS = Object.freeze([
  { id: 'research', label: 'Pesquisa' },
  { id: 'socratic', label: 'Socrático' },
  { id: 'documentary', label: 'Documentário' }
]);

export function ensureGeminiTopbarMenuStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('gemini-topbar-menu-styles')) return;

  const st = document.createElement('style');
  st.id = 'gemini-topbar-menu-styles';
  st.textContent = `
    .ai-shell-root {
      display: flex;
      flex-direction: column;
      flex: 1 1 auto;
      min-height: 0;
      overflow: hidden;
    }
    .ai-header.hidden,
    .ai-toolbar.hidden {
      display: none !important;
    }
    .ai-menu-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1535;
      background: rgba(12, 16, 22, 0.34);
    }
    .ai-menu-panel {
      position: fixed;
      top: 60px;
      z-index: 1540;
      width: min(334px, calc(100vw - 16px));
      max-height: min(82dvh, 610px);
      overflow-y: auto;
      border-radius: var(--v3-radius-card, 10px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.34);
      padding: 6px 0;
      font-family: var(--font-ui, system-ui, sans-serif);
      -webkit-overflow-scrolling: touch;
    }
    .ai-menu-sec {
      padding: 8px 14px 4px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted, #5a616a);
    }
    .ai-menu-sep {
      height: 1px;
      background: var(--border, rgba(31, 35, 40, 0.12));
      margin: 5px 0;
    }
    .ai-menu-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding: 4px 14px 10px;
    }
    .ai-menu-item {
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
    .ai-menu-item:hover {
      background: var(--bg-app, #f5f1e8);
    }
    .ai-menu-item.is-active {
      color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }
    .ai-menu-item-left {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .ai-menu-badge {
      font-size: 12px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
      max-width: 130px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .ai-menu-item.is-active .ai-menu-badge {
      color: var(--accent, #274c77);
    }
    .ai-menu-toggle {
      display: flex;
      align-items: center;
      gap: 9px;
      padding: 7px 14px;
      font-size: 13px;
      line-height: 1.35;
      color: var(--text-main, #1f2328);
      cursor: pointer;
    }
    .ai-menu-toggle:hover {
      background: var(--bg-app, #f5f1e8);
    }
  `;
  document.head.appendChild(st);
}

export function closeGeminiDropdown(hostEl) {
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
    const leftPx = Math.max(8, Math.min(window.innerWidth - 344, Math.round(rect.left)));
    return `top:${topPx}px;left:${leftPx}px;`;
  }
  return `top:${topPx}px;right:8px;`;
}

/**
 * Dropdown da Caixa 1: alterna entre Chat e Notebook.
 */
export function openGeminiSectionDropdown({
  hostEl,
  primarySection = 'chat',
  msgCount = 0,
  onSelectSection = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensureGeminiTopbarMenuStyles();

  hostEl.innerHTML = `
    <div class="ai-menu-backdrop" id="ai-menu-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="ai-menu-panel" style="${getBox1PositionStyle()}" data-bref-skip="1" data-ai-no-translate="1">
      <div class="ai-menu-sec">Área da IA</div>
      <button type="button" class="ai-menu-item${primarySection === 'chat' ? ' is-active' : ''}" data-ai-pick-sec="chat">
        <span class="ai-menu-item-left">
          ${renderUiIcon('geminiAi', { size: 16 })}
          <span>Chat</span>
        </span>
        <span class="ai-menu-badge">${msgCount > 0 ? `${msgCount} msg(s)` : 'Pesquisa'}</span>
      </button>
      <button type="button" class="ai-menu-item${primarySection === 'notebook' ? ' is-active' : ''}" data-ai-pick-sec="notebook">
        <span class="ai-menu-item-left">
          ${renderUiIcon('notebook', { size: 16 })}
          <span>Notebook</span>
        </span>
        <span class="ai-menu-badge">Cadernos</span>
      </button>
    </div>
  `;

  hostEl.querySelector('#ai-menu-bg')?.addEventListener('click', () => {
    closeGeminiDropdown(hostEl);
    onClose();
  });

  hostEl.querySelectorAll('[data-ai-pick-sec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-ai-pick-sec') || 'chat';
      closeGeminiDropdown(hostEl);
      onClose();
      onSelectSection(next);
    });
  });
}

/**
 * Dropdown da Caixa 2: controles dinâmicos de Chat ou Notebook + Configurações internas da IA.
 */
export function openGeminiControlsDropdown({
  hostEl,
  primarySection = 'chat',
  activeView = 'chat',
  studyMode = 'research',
  hasMessages = false,
  preserveScrollTop = 0,
  onBackToPrimary = () => {},
  onSelectMotor = () => {},
  onSelectMode = () => {},
  onOpenModeHelp = () => {},
  onNewChat = () => {},
  onToggleHistory = () => {},
  onExportMd = () => {},
  onNotebookTop = () => {},
  onNotebookReload = () => {},
  onToggleConfig = () => {},
  onToggleSettingsView = () => {},
  onOpenAppKeySettings = () => {},
  onClose = () => {}
} = {}) {
  if (!hostEl) return;
  ensureGeminiTopbarMenuStyles();

  const cfg = getGeminiConfig();
  const sessionsCount = listSavedAiSessions().length;
  const isChatPrimary = primarySection === 'chat';
  const keyReady = hasGeminiApiKey();

  const returnBtnHtml = activeView !== primarySection
    ? `
      <button type="button" class="ai-menu-item is-active" id="ai-m-back-primary">
        <span>&lsaquo; Voltar para ${isChatPrimary ? 'o Chat' : 'o Notebook'}</span>
        <span class="ai-menu-badge">Ativo</span>
      </button>
      <div class="ai-menu-sep"></div>
    `
    : '';

  const chatSpecificHtml = `
    <div class="ai-menu-sec">Motor Gratuito</div>
    <div class="ai-menu-chips">
      ${MOTOR_BUTTONS.map((m) => `
        <button type="button" class="vs-chip-btn${cfg.routingMode === m.id ? ' is-active' : ''}" data-ai-m-motor="${m.id}" title="${escapeHtml(m.title)}">
          ${escapeHtml(m.label)}
        </button>
      `).join('')}
    </div>

    <div class="ai-menu-sep"></div>
    <div class="ai-menu-sec">Modo de Estudo</div>
    <div class="ai-menu-chips">
      ${MODE_BUTTONS.map((md) => `
        <button type="button" class="vs-chip-btn${studyMode === md.id ? ' is-active' : ''}" data-ai-m-mode="${md.id}">
          ${escapeHtml(md.label)}
        </button>
      `).join('')}
      <button type="button" class="vs-chip-btn" id="ai-m-mode-help" title="Explicação do modo de estudo selecionado">?</button>
    </div>

    <div class="ai-menu-sep"></div>
    <div class="ai-menu-sec">Sessão do Chat</div>
    <button type="button" class="ai-menu-item" id="ai-m-new">
      <span class="ai-menu-item-left">${renderUiIcon('plus', { size: 15 })}<span>Novo estudo</span></span>
    </button>
    <button type="button" class="ai-menu-item${activeView === 'history' ? ' is-active' : ''}" id="ai-m-history">
      <span class="ai-menu-item-left">${renderUiIcon('history', { size: 15 })}<span>Estudos salvos</span></span>
      <span class="ai-menu-badge">${sessionsCount}</span>
    </button>
    ${hasMessages ? `
      <button type="button" class="ai-menu-item" id="ai-m-export">
        <span class="ai-menu-item-left">${renderUiIcon('exportDoc', { size: 15 })}<span>Exportar estudo (.MD)</span></span>
      </button>
    ` : ''}
  `;

  const notebookSpecificHtml = `
    <div class="ai-menu-sec">Controles do Notebook</div>
    <button type="button" class="ai-menu-item" id="ai-m-nb-top">
      <span class="ai-menu-item-left">${renderUiIcon('notebook', { size: 15 })}<span>Ir ao topo dos cadernos</span></span>
    </button>
    <button type="button" class="ai-menu-item" id="ai-m-nb-reload">
      <span class="ai-menu-item-left">${renderUiIcon('refresh', { size: 15 })}<span>Atualizar cadernos</span></span>
    </button>
    <button type="button" class="ai-menu-item${activeView === 'history' ? ' is-active' : ''}" id="ai-m-history">
      <span class="ai-menu-item-left">${renderUiIcon('history', { size: 15 })}<span>Estudos salvos do Chat</span></span>
      <span class="ai-menu-badge">${sessionsCount}</span>
    </button>

    <div class="ai-menu-sep"></div>
    <div class="ai-menu-sec">Motor Gratuito</div>
    <div class="ai-menu-chips">
      ${MOTOR_BUTTONS.map((m) => `
        <button type="button" class="vs-chip-btn${cfg.routingMode === m.id ? ' is-active' : ''}" data-ai-m-motor="${m.id}" title="${escapeHtml(m.title)}">
          ${escapeHtml(m.label)}
        </button>
      `).join('')}
    </div>
  `;

  hostEl.innerHTML = `
    <div class="ai-menu-backdrop" id="ai-menu-bg" data-bref-skip="1" data-ai-no-translate="1"></div>
    <div class="ai-menu-panel" id="ai-menu-panel-ctrl" style="${getBox2PositionStyle()}" data-bref-skip="1" data-ai-no-translate="1">
      ${returnBtnHtml}
      ${isChatPrimary ? chatSpecificHtml : notebookSpecificHtml}

      <div class="ai-menu-sep"></div>
      <div class="ai-menu-sec">Configurações da IA</div>
      <label class="ai-menu-toggle">
        <input type="checkbox" id="ai-m-cfg-cascade" ${cfg.fallbackCascade ? 'checked' : ''} />
        <span>Cascata automática (limite 429)</span>
      </label>
      <label class="ai-menu-toggle">
        <input type="checkbox" id="ai-m-cfg-web" ${cfg.allowOpenWebLookup ? 'checked' : ''} />
        <span>Pesquisa aberta (Wikipedia)</span>
      </label>
      <label class="ai-menu-toggle">
        <input type="checkbox" id="ai-m-cfg-ui" ${cfg.autoControlUi ? 'checked' : ''} />
        <span>Controlar interface do app</span>
      </label>
      <label class="ai-menu-toggle">
        <input type="checkbox" id="ai-m-cfg-speak" ${cfg.speakResponses ? 'checked' : ''} />
        <span>Ler respostas em voz alta (TTS)</span>
      </label>

      <button type="button" class="ai-menu-item${activeView === 'settings' ? ' is-active' : ''}" id="ai-m-open-settings-view">
        <span class="ai-menu-item-left">${renderUiIcon('settings', { size: 15 })}<span>Consumo Hoje &amp; Configurações</span></span>
        <span class="ai-menu-badge">${activeView === 'settings' ? 'Aberto' : '&rsaquo;'}</span>
      </button>
      <button type="button" class="ai-menu-item" id="ai-m-app-key">
        <span class="ai-menu-item-left">${renderUiIcon('geminiAi', { size: 15 })}<span>Chave da API Gemini</span></span>
        <span class="ai-menu-badge">${keyReady ? 'Ativa ✓' : 'Configurar'}</span>
      </button>
    </div>
  `;

  const panelEl = hostEl.querySelector('#ai-menu-panel-ctrl');
  if (panelEl && preserveScrollTop > 0) {
    panelEl.scrollTop = preserveScrollTop;
  }

  const getScroll = () => (panelEl ? panelEl.scrollTop : 0);

  hostEl.querySelector('#ai-menu-bg')?.addEventListener('click', () => {
    closeGeminiDropdown(hostEl);
    onClose();
  });

  hostEl.querySelector('#ai-m-back-primary')?.addEventListener('click', () => {
    closeGeminiDropdown(hostEl);
    onClose();
    onBackToPrimary();
  });

  hostEl.querySelectorAll('[data-ai-m-motor]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onSelectMotor(btn.getAttribute('data-ai-m-motor') || 'auto', getScroll());
    });
  });

  hostEl.querySelectorAll('[data-ai-m-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onSelectMode(btn.getAttribute('data-ai-m-mode') || 'research', getScroll());
    });
  });

  hostEl.querySelector('#ai-m-mode-help')?.addEventListener('click', () => {
    closeGeminiDropdown(hostEl);
    onClose();
    onOpenModeHelp();
  });

  hostEl.querySelector('#ai-m-new')?.addEventListener('click', () => {
    closeGeminiDropdown(hostEl);
    onClose();
    onNewChat();
  });

  hostEl.querySelector('#ai-m-history')?.addEventListener('click', () => {
    closeGeminiDropdown(hostEl);
    onClose();
    onToggleHistory();
  });

  hostEl.querySelector('#ai-m-export')?.addEventListener('click', () => {
    closeGeminiDropdown(hostEl);
    onClose();
    onExportMd();
  });

  hostEl.querySelector('#ai-m-nb-top')?.addEventListener('click', () => {
    closeGeminiDropdown(hostEl);
    onClose();
    onNotebookTop();
  });

  hostEl.querySelector('#ai-m-nb-reload')?.addEventListener('click', () => {
    closeGeminiDropdown(hostEl);
    onClose();
    onNotebookReload();
  });

  hostEl.querySelector('#ai-m-cfg-cascade')?.addEventListener('change', (ev) => {
    onToggleConfig({ fallbackCascade: Boolean(ev.target.checked) });
  });
  hostEl.querySelector('#ai-m-cfg-web')?.addEventListener('change', (ev) => {
    onToggleConfig({ allowOpenWebLookup: Boolean(ev.target.checked) });
  });
  hostEl.querySelector('#ai-m-cfg-ui')?.addEventListener('change', (ev) => {
    onToggleConfig({ autoControlUi: Boolean(ev.target.checked) });
  });
  hostEl.querySelector('#ai-m-cfg-speak')?.addEventListener('change', (ev) => {
    onToggleConfig({ speakResponses: Boolean(ev.target.checked) });
  });

  hostEl.querySelector('#ai-m-open-settings-view')?.addEventListener('click', () => {
    closeGeminiDropdown(hostEl);
    onClose();
    onToggleSettingsView();
  });

  hostEl.querySelector('#ai-m-app-key')?.addEventListener('click', () => {
    closeGeminiDropdown(hostEl);
    onClose();
    onOpenAppKeySettings();
  });
}

// FIM gemini-studio-topbar.js

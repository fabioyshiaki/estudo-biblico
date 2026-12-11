/**
 * Hub da guia "Ferramentas" (Fase 17).
 * Reúne em um único workspace docked abaixo da #topbar:
 *  - explorer  : Explorador de Arquivos Dual-Pane (Fase 17A — ativo)
 *  - epub_pdf  : Conversor EPUB -> PDF com diagramação de livro físico (Fase 17B — ativo)
 *  - mysword   : Criador de Módulos MySword .bbl/.cmt/.dct/.bok (Fase 17C)
 *  - translate : Tradutor de PDF e EPUB por IA com contexto e remontagem (Fase 17D)
 */

import { eventBus, EVENTS } from '../core/events.js';
import { renderUiIcon } from './ui-icons.js';
import {
  createToolsFileExplorer,
  ensureFileExplorerStyles
} from './tools-file-explorer.js';
import {
  createToolsEpubToPdf,
  ensureEpubToPdfStyles
} from './tools-epub-to-pdf.js';

const TOOLS_MEM_KEY = 'estudo_biblico_tools_ws_mem_v1';
const OVERLAY_ID = 'tools-workspace-overlay';

const TOOL_TABS = Object.freeze([
  {
    id: 'explorer',
    label: 'Explorador',
    shortLabel: 'Arquivos',
    icon: 'folder',
    ready: true
  },
  {
    id: 'epub_pdf',
    label: 'EPUB → PDF',
    shortLabel: 'EPUB → PDF',
    icon: 'exportDoc',
    ready: true
  },
  {
    id: 'mysword',
    label: 'Criador MySword',
    shortLabel: 'MySword',
    icon: 'bible',
    ready: false
  },
  {
    id: 'translate',
    label: 'Tradutor PDF/EPUB',
    shortLabel: 'Tradutor',
    icon: 'geminiAi',
    ready: false
  }
]);

let overlayEl = null;
let explorerInstance = null;
let epubToPdfInstance = null;
let resizeHandler = null;
let activeTab = 'explorer';
let pendingFileByTool = {
  epub_pdf: '',
  mysword: '',
  translate: ''
};
let activeCallbacks = {
  onToast: null
};

// Registro extensível para plugar os motores das Fases 17C e 17D
const externalToolMountRegistry = new Map();
let activeExternalDestroy = null;

export function registerToolTabMount(toolId, mountFn) {
  const key = String(toolId || '').trim();
  if (!key || typeof mountFn !== 'function') return;
  externalToolMountRegistry.set(key, mountFn);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shortFileName(p) {
  const clean = String(p || '').trim();
  if (!clean) return '';
  const parts = clean.split(/[\\/]/);
  return parts[parts.length - 1] || clean;
}

function loadSavedTab() {
  try {
    const raw = window.localStorage.getItem(TOOLS_MEM_KEY);
    if (!raw) return 'explorer';
    const parsed = JSON.parse(raw);
    const id = parsed && typeof parsed.activeTab === 'string' ? parsed.activeTab : '';
    return TOOL_TABS.some((t) => t.id === id) ? id : 'explorer';
  } catch (err) {
    return 'explorer';
  }
}

function saveActiveTab(tabId) {
  try {
    window.localStorage.setItem(TOOLS_MEM_KEY, JSON.stringify({ activeTab: tabId }));
  } catch (err) {
    // Ignora se localStorage estiver indisponível
  }
}

function notifyToast(msg) {
  if (!msg) return;
  if (typeof activeCallbacks.onToast === 'function') {
    activeCallbacks.onToast(msg);
  } else {
    eventBus.emit(EVENTS.TOAST, msg);
  }
}

export function ensureToolsWorkspaceStyles() {
  ensureFileExplorerStyles();
  ensureEpubToPdfStyles();
  if (typeof document === 'undefined') return;
  if (document.getElementById('tools-workspace-styles')) return;

  const st = document.createElement('style');
  st.id = 'tools-workspace-styles';
  st.textContent = `
    #${OVERLAY_ID} {
      position: fixed;
      top: var(--topbar-height, 52px);
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 42;
      display: flex;
      flex-direction: column;
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: var(--font-ui, system-ui, -apple-system, sans-serif);
      overflow: hidden;
    }
    .tws-tabs-bar {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 8px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-surface, #fbf9f4);
      overflow-x: auto;
      scrollbar-width: none;
      flex-shrink: 0;
    }
    .tws-tabs-bar::-webkit-scrollbar {
      display: none;
    }
    .tws-tab-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 34px;
      padding: 5px 11px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      -webkit-tap-highlight-color: transparent;
    }
    .tws-tab-btn.is-active {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: #ffffff;
    }
    .tws-tab-dot {
      font-size: 10px;
      font-weight: 700;
      padding: 1px 5px;
      border-radius: 999px;
      background: rgba(0, 0, 0, 0.1);
      color: inherit;
    }
    .tws-tab-btn.is-active .tws-tab-dot {
      background: rgba(255, 255, 255, 0.22);
    }
    .tws-content-host {
      flex: 1 1 auto;
      min-height: 0;
      position: relative;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .tws-stage-wrap {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 20px 16px;
      display: flex;
      align-items: flex-start;
      justify-content: center;
    }
    .tws-stage-card {
      width: min(560px, 100%);
      border-radius: 14px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-surface, #fbf9f4);
      padding: 18px 20px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.06);
    }
    .tws-stage-head {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .tws-stage-icon {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: var(--accent-soft, rgba(39, 76, 119, 0.12));
      color: var(--accent, #274c77);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .tws-stage-title {
      margin: 0;
      font-size: 16.5px;
      font-weight: 800;
      color: var(--text-main, #1f2328);
    }
    .tws-stage-sub {
      margin: 2px 0 0;
      font-size: 12.2px;
      color: var(--text-muted, #5a616a);
    }
    .tws-stage-desc {
      margin: 0;
      font-size: 13.5px;
      line-height: 1.55;
      color: var(--text-main, #1f2328);
    }
    .tws-stage-list {
      margin: 0;
      padding-left: 18px;
      font-size: 13px;
      line-height: 1.55;
      color: var(--text-muted, #5a616a);
    }
    .tws-stage-file-box {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
      font-size: 12.5px;
      line-height: 1.45;
      word-break: break-all;
    }
    .tws-stage-actions {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      margin-top: 4px;
    }
  `;
  document.head.appendChild(st);
}

function syncOverlayTopOffset() {
  if (!overlayEl) return;
  const topbar = document.getElementById('topbar');
  if (topbar) {
    const rect = topbar.getBoundingClientRect();
    if (rect && rect.bottom > 0) {
      overlayEl.style.top = `${Math.round(rect.bottom)}px`;
      return;
    }
  }
  overlayEl.style.top = '52px';
}

function destroyActiveToolBody() {
  if (explorerInstance) {
    try {
      explorerInstance.destroy();
    } catch (err) {
      // ignora
    }
    explorerInstance = null;
  }
  if (epubToPdfInstance) {
    try {
      epubToPdfInstance.destroy();
    } catch (err) {
      // ignora
    }
    epubToPdfInstance = null;
  }
  if (typeof activeExternalDestroy === 'function') {
    try {
      activeExternalDestroy();
    } catch (err) {
      // ignora
    }
    activeExternalDestroy = null;
  }
}

function renderUpcomingToolCard(hostEl, tabId) {
  const filePath = pendingFileByTool[tabId] || '';
  const metaMap = {
    mysword: {
      phase: 'Fase 17C',
      title: 'Criador de Módulos MySword',
      icon: 'bible',
      desc: 'Ambiente intuitivo para criar módulos .bbl, .cmt, .dct e .bok com salvamento contínuo e validação dupla antes da compilação SQLite.',
      bullets: [
        'Construção manual (copiar e colar) ou importação direta de PDF, EPUB, JSON, CSV e SQLite.',
        'Uso opcional de IA como recurso complementar quando precisar estruturar, revisar ou gerar verbetes.',
        'Salvamento automático passo a passo e verificação dupla da estrutura Details/chaves antes de gerar o .mybible em EstudoBiblico/Modulos/.'
      ]
    },
    translate: {
      phase: 'Fase 17D',
      title: 'Tradutor de PDF e EPUB por IA',
      icon: 'geminiAi',
      desc: 'Traduz livros inteiros em PDF ou EPUB via IA preservando contexto, glossário consistente e remontando tudo em um único arquivo final.',
      bullets: [
        'Divisão inteligente por capítulos/blocos quando o volume excede o limite de tokens da IA.',
        'Memória de contexto e glossário contínuo para manter termos teológicos e nomes próprios uniformes do início ao fim.',
        'Salvamento retomável por bloco e remontagem em EPUB único ou PDF diagramado de livro físico.'
      ]
    }
  };

  const info = metaMap[tabId] || metaMap.mysword;

  hostEl.innerHTML = `
    <div class="tws-stage-wrap">
      <div class="tws-stage-card">
        <div class="tws-stage-head">
          <span class="tws-stage-icon">${renderUiIcon(info.icon, { size: 20 })}</span>
          <div>
            <h2 class="tws-stage-title">${escapeHtml(info.title)}</h2>
            <p class="tws-stage-sub">Próxima etapa planejada • ${escapeHtml(info.phase)}</p>
          </div>
        </div>
        <p class="tws-stage-desc">${escapeHtml(info.desc)}</p>
        <ul class="tws-stage-list">
          ${info.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}
        </ul>
        ${filePath ? `
          <div class="tws-stage-file-box">
            <strong>Arquivo selecionado no Explorador:</strong><br/>
            <span>${escapeHtml(shortFileName(filePath))}</span><br/>
            <span style="opacity:0.78;font-size:11.5px;">${escapeHtml(filePath)}</span>
          </div>
        ` : ''}
        <div class="tws-stage-actions">
          <button type="button" class="primary-btn" id="tws-back-explorer">Voltar ao Explorador de Arquivos</button>
        </div>
      </div>
    </div>
  `;

  hostEl.querySelector('#tws-back-explorer')?.addEventListener('click', () => {
    switchToolTab('explorer');
  });
}

function mountActiveToolTab() {
  if (!overlayEl) return;
  const hostEl = overlayEl.querySelector('#tws-content-host');
  if (!hostEl) return;

  destroyActiveToolBody();
  hostEl.innerHTML = '';

  overlayEl.querySelectorAll('[data-tws-tab]').forEach((btn) => {
    const isAct = btn.getAttribute('data-tws-tab') === activeTab;
    btn.classList.toggle('is-active', isAct);
    btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
  });

  if (activeTab === 'explorer') {
    explorerInstance = createToolsFileExplorer({
      hostEl,
      onToast: notifyToast,
      onOpenToolWithFile: ({ toolId, path }) => {
        if (!toolId) return;
        if (path && Object.prototype.hasOwnProperty.call(pendingFileByTool, toolId)) {
          pendingFileByTool[toolId] = path;
        }
        switchToolTab(toolId);
      }
    });
    return;
  }

  if (activeTab === 'epub_pdf') {
    epubToPdfInstance = createToolsEpubToPdf({
      hostEl,
      initialFilePath: pendingFileByTool.epub_pdf || '',
      onToast: notifyToast,
      onSwitchTab: (nextTab) => switchToolTab(nextTab)
    });
    return;
  }

  const extMount = externalToolMountRegistry.get(activeTab);
  if (typeof extMount === 'function') {
    const handle = extMount({
      hostEl,
      initialFilePath: pendingFileByTool[activeTab] || '',
      onToast: notifyToast,
      onSwitchTab: (nextTab) => switchToolTab(nextTab)
    });
    if (handle && typeof handle.destroy === 'function') {
      activeExternalDestroy = () => handle.destroy();
    } else if (typeof handle === 'function') {
      activeExternalDestroy = handle;
    }
    return;
  }

  renderUpcomingToolCard(hostEl, activeTab);
}

function switchToolTab(nextTabId) {
  const valid = TOOL_TABS.some((t) => t.id === nextTabId) ? nextTabId : 'explorer';
  activeTab = valid;
  saveActiveTab(valid);
  mountActiveToolTab();
}

export function openToolsWorkspaceModal({
  initialTab = '',
  initialFilePath = '',
  restoreMemory = true,
  onToast = null
} = {}) {
  ensureToolsWorkspaceStyles();
  activeCallbacks.onToast = typeof onToast === 'function' ? onToast : null;

  if (initialTab && TOOL_TABS.some((t) => t.id === initialTab)) {
    activeTab = initialTab;
  } else if (restoreMemory) {
    activeTab = loadSavedTab();
  } else {
    activeTab = 'explorer';
  }

  if (initialFilePath && activeTab !== 'explorer' && Object.prototype.hasOwnProperty.call(pendingFileByTool, activeTab)) {
    pendingFileByTool[activeTab] = String(initialFilePath).trim();
  }

  if (overlayEl && overlayEl.isConnected) {
    syncOverlayTopOffset();
    mountActiveToolTab();
    return;
  }

  const existing = document.getElementById(OVERLAY_ID);
  if (existing) existing.remove();

  const wrap = document.createElement('div');
  wrap.id = OVERLAY_ID;
  wrap.setAttribute('data-bref-skip', '1');
  wrap.innerHTML = `
    <nav class="tws-tabs-bar" role="tablist" aria-label="Aplicativos de Ferramentas">
      ${TOOL_TABS.map((tab) => {
        const isReady = tab.ready || externalToolMountRegistry.has(tab.id);
        return `
          <button
            type="button"
            class="tws-tab-btn${tab.id === activeTab ? ' is-active' : ''}"
            data-tws-tab="${tab.id}"
            role="tab"
            aria-selected="${tab.id === activeTab ? 'true' : 'false'}"
          >
            ${renderUiIcon(tab.icon, { size: 15 })}
            <span>${escapeHtml(tab.label)}</span>
            ${!isReady ? '<span class="tws-tab-dot">Em breve</span>' : ''}
          </button>
        `;
      }).join('')}
    </nav>
    <div class="tws-content-host" id="tws-content-host"></div>
  `;

  document.body.appendChild(wrap);
  overlayEl = wrap;
  syncOverlayTopOffset();

  wrap.querySelector('.tws-tabs-bar')?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-tws-tab]');
    if (!btn) return;
    const nextId = btn.getAttribute('data-tws-tab') || 'explorer';
    if (nextId !== activeTab) {
      switchToolTab(nextId);
    }
  });

  resizeHandler = () => syncOverlayTopOffset();
  window.addEventListener('resize', resizeHandler);

  mountActiveToolTab();
}

export function closeToolsWorkspaceModal() {
  destroyActiveToolBody();
  if (resizeHandler) {
    window.removeEventListener('resize', resizeHandler);
    resizeHandler = null;
  }
  if (overlayEl) {
    overlayEl.remove();
    overlayEl = null;
  } else {
    const existing = document.getElementById(OVERLAY_ID);
    if (existing) existing.remove();
  }
}

export function getToolsWorkspaceState() {
  return {
    isOpen: Boolean(overlayEl && overlayEl.isConnected),
    activeTab
  };
}

// FIM tools-workspace-modal.js

/**
 * Hub da guia "Ferramentas" (Barra Superior Unificada em 2 Caixas).
 * - 1ª caixa da barra superior: seleciona entre as 4 aplicações:
 *     • explorer  : Explorador de Arquivos Dual-Pane
 *     • epub_pdf  : Conversor EPUB → PDF (Livro Físico)
 *     • mysword   : Criador de Módulos MySword (.bbl/.cmt/.dct/.bok)
 *     • translate : Tradutor de PDF e EPUB por IA
 * - 2ª caixa da barra superior: controles dinâmicos por aplicação:
 *     • Explorador      → Exibição (Capa grande, 2 ou 4 itens lado a lado em cada painel, ou Lista)
 *     • EPUB → PDF      → Barra de pesquisa e navegador com atalhos marcados para arquivos EPUB
 *     • Criador MySword → Projeto, Conteúdo, Validar e Compilar, Salvar
 *     • Tradutor        → Preparar, Traduzir, Remontar
 */

import { eventBus, EVENTS } from '../core/events.js';
import { nativeBridge } from '../bridge/native-bridge.js';
import {
  setWorkspaceTopbarConfig,
  clearWorkspaceTopbarOwner,
  getWorkspaceTopbarAnchorTop
} from '../core/workspace-topbar-bridge.js';
import { renderUiIcon } from './ui-icons.js';
import { registerMenuCloser } from './menu-coordinator.js';
import {
  createToolsFileExplorer,
  ensureFileExplorerStyles
} from './tools-file-explorer.js';
import {
  createToolsEpubToPdf,
  ensureEpubToPdfStyles
} from './tools-epub-to-pdf.js';
import { enqueueEpubFiles } from './tools-epub-pdf-queue.js';
import {
  createToolsMySwordBuilder,
  ensureMySwordBuilderStyles
} from './tools-mysword-builder.js';
import {
  createToolsDocTranslator,
  ensureDocTranslatorStyles
} from './tools-doc-translator.js';

const TOOLS_MEM_KEY = 'estudo_biblico_tools_ws_mem_v1';
const OVERLAY_ID = 'tools-workspace-overlay';

const EPUB_SEARCH_ROOTS = Object.freeze([
  { label: 'Download', path: '/storage/emulated/0/Download' },
  { label: 'Documentos', path: '/storage/emulated/0/Documents' },
  { label: 'Inbox', path: '/storage/emulated/0/EstudoBiblico/Download' },
  { label: 'Biblioteca', path: '/storage/emulated/0/EstudoBiblico/Modulos/Biblioteca' },
  { label: 'Exportações', path: '/storage/emulated/0/EstudoBiblico/Exportacoes' },
  { label: 'Interno', path: '/storage/emulated/0' }
]);

const TOOL_TABS = Object.freeze([
  {
    id: 'explorer',
    label: 'Explorador',
    shortLabel: 'Explorador',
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
    ready: true
  },
  {
    id: 'translate',
    label: 'Tradutor PDF/EPUB',
    shortLabel: 'Tradutor',
    icon: 'geminiAi',
    ready: true
  }
]);

let overlayEl = null;
let menuHostEl = null;
let explorerInstance = null;
let epubToPdfInstance = null;
let myswordBuilderInstance = null;
let docTranslatorInstance = null;
let resizeHandler = null;
let keydownHandler = null;
let activeTab = 'explorer';
let activeDropdown = ''; // '' | 'primary' | 'secondary'
let pendingFileByTool = {
  epub_pdf: '',
  mysword: '',
  translate: ''
};
let pendingMetaByTool = {
  mysword: null
};
let activeCallbacks = {
  onToast: null
};

const epubSearchState = {
  query: '',
  browsePath: '/storage/emulated/0/Download',
  parentPath: '',
  browseEntries: [],
  indexedEpubs: [],
  indexedReady: false,
  loading: false,
  permissionError: false,
  seq: 0
};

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

function normalizePathSimple(p) {
  const s = String(p || '').trim().replace(/\\+/g, '/');
  if (!s) return '';
  return s.length > 1 ? s.replace(/\/+$/, '') : s;
}

function normalizeSearch(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(n / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

function shortFileName(p) {
  const clean = String(p || '').trim();
  if (!clean) return '';
  const parts = clean.split(/[\\/]/);
  return parts[parts.length - 1] || clean;
}

function shortFolderPath(p) {
  const clean = String(p || '').trim();
  if (!clean) return '';
  return clean.replace(/^\/storage\/emulated\/0\/?/i, 'Interno/') || 'Interno';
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
  ensureMySwordBuilderStyles();
  ensureDocTranslatorStyles();
  if (typeof document === 'undefined') return;
  let st = document.getElementById('tools-workspace-styles');
  if (!st) {
    st = document.createElement('style');
    st.id = 'tools-workspace-styles';
    document.head.appendChild(st);
  }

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
    .tws-content-host {
      flex: 1 1 auto;
      min-height: 0;
      position: relative;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .tws-menu-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1535;
      background: rgba(12, 16, 22, 0.36);
    }
    .tws-menu-panel {
      position: fixed;
      top: 58px;
      z-index: 1540;
      width: min(350px, calc(100vw - 16px));
      max-height: min(82dvh, 580px);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border-radius: var(--v3-radius-card, 11px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.34);
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .tws-menu-scroll {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 6px 0;
      -webkit-overflow-scrolling: touch;
    }
    .tws-menu-sec {
      padding: 8px 14px 4px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted, #5a616a);
    }
    .tws-menu-sep {
      height: 1px;
      background: var(--border, rgba(31, 35, 40, 0.12));
      margin: 5px 0;
    }
    .tws-menu-item {
      width: 100%;
      min-height: 42px;
      padding: 8px 14px;
      border: 0;
      background: transparent;
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13.5px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      box-sizing: border-box;
    }
    .tws-menu-item:hover,
    .tws-menu-item:active {
      background: var(--bg-app, #f5f1e8);
    }
    .tws-menu-item.is-active {
      color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.11));
      font-weight: 700;
    }
    .tws-menu-item:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .tws-menu-left {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      min-width: 0;
    }
    .tws-menu-sub {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--text-muted, #5a616a);
      white-space: nowrap;
      flex-shrink: 0;
    }
    .tws-menu-item.is-active .tws-menu-sub {
      color: var(--accent, #274c77);
    }
    .tws-search-head {
      padding: 10px 12px 8px;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      display: flex;
      flex-direction: column;
      gap: 7px;
      flex-shrink: 0;
    }
    .tws-search-input-row {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .tws-search-input {
      flex: 1 1 auto;
      min-width: 0;
      height: 36px;
      padding: 0 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.2));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 13.2px;
      font-weight: 500;
      outline: none;
      box-sizing: border-box;
    }
    .tws-search-input:focus {
      border-color: var(--accent, #274c77);
      background: var(--bg-surface, #ffffff);
    }
    .tws-chip-strip {
      display: flex;
      gap: 5px;
      flex-wrap: wrap;
    }
    .tws-chip-btn {
      min-height: 27px;
      padding: 3px 9px;
      border-radius: 999px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.16));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 11.4px;
      font-weight: 700;
      cursor: pointer;
      transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
    }
    .tws-chip-btn.is-active {
      background: var(--accent, #274c77) !important;
      border-color: var(--accent, #274c77) !important;
      color: var(--accent-text, #ffffff) !important;
    }
    .tws-epub-row {
      width: 100%;
      padding: 8px 12px;
      border: 0;
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.08));
      background: transparent;
      color: var(--text-main, #1f2328);
      font-family: inherit;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      box-sizing: border-box;
    }
    .tws-epub-row:active {
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }
    .tws-epub-row-main {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .tws-epub-row-name {
      font-size: 12.8px;
      font-weight: 700;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tws-epub-row-sub {
      font-size: 11px;
      color: var(--text-muted, #5a616a);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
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
    }
  `;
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

function closeTopbarMenu() {
  activeDropdown = '';
  if (menuHostEl) menuHostEl.innerHTML = '';
  syncToolsTopbar();
}

registerMenuCloser('tools', closeTopbarMenu, () => menuHostEl);

function getActiveToolMeta() {
  return TOOL_TABS.find((t) => t.id === activeTab) || TOOL_TABS[0];
}

function getSecondaryBoxDescriptor() {
  if (activeTab === 'explorer') {
    const st = explorerInstance && typeof explorerInstance.getTopbarState === 'function'
      ? explorerInstance.getTopbarState()
      : { viewLayout: 'grid2' };
    const map = {
      cover: 'Exibição: Capa grande',
      grid2: 'Exibição: 2 lado a lado',
      grid4: 'Exibição: 4 lado a lado',
      list: 'Exibição: Lista'
    };
    return {
      label: map[st.viewLayout] || 'Exibição: 2 lado a lado',
      title: 'Escolher a exibição do Explorador: capa grande, 2 ou 4 lado a lado, ou lista',
      hasDot: false
    };
  }

  if (activeTab === 'epub_pdf') {
    const st = epubToPdfInstance && typeof epubToPdfInstance.getTopbarState === 'function'
      ? epubToPdfInstance.getTopbarState()
      : { fileName: '' };
    return {
      label: st.fileName ? `Pesquisar: ${st.fileName}` : 'Pesquisar arquivo EPUB',
      title: 'Pesquisar e escolher arquivo EPUB para converter',
      hasDot: Boolean(st.fileName)
    };
  }

  if (activeTab === 'mysword') {
    const st = myswordBuilderInstance && typeof myswordBuilderInstance.getTopbarState === 'function'
      ? myswordBuilderInstance.getTopbarState()
      : { activeStep: 'create', entryCount: 0, dirty: false, running: false, progressPct: 0, hasCompiled: false };
    const stepLabels = {
      create: st.running ? `Criando (${st.progressPct || 0}%)` : 'Criar Módulo',
      test: 'Área de Teste',
      records: `Registros (${st.entryCount || 0})`
    };
    const base = stepLabels[st.activeStep] || 'Criar Módulo';
    return {
      label: st.dirty && !st.running ? `${base} • Salvar` : base,
      title: 'Criar Módulo, Área de Teste, Registros e Salvar',
      hasDot: Boolean(st.running || st.dirty || st.hasCompiled)
    };
  }

  if (activeTab === 'translate') {
    const st = docTranslatorInstance && typeof docTranslatorInstance.getTopbarState === 'function'
      ? docTranslatorInstance.getTopbarState()
      : { activeStep: 'setup', completedChunks: 0, totalChunks: 0, running: false };
    const stepLabels = {
      setup: 'Preparar',
      translate: st.totalChunks > 0 ? `Traduzir (${st.completedChunks}/${st.totalChunks})` : 'Traduzir',
      export: 'Remontar'
    };
    return {
      label: stepLabels[st.activeStep] || 'Preparar',
      title: 'Preparar, Traduzir e Remontar',
      hasDot: Boolean(st.running)
    };
  }

  return { label: '', title: '', hasDot: false };
}

function syncToolsTopbar() {
  if (!overlayEl || !overlayEl.isConnected) return;
  const meta = getActiveToolMeta();
  const sec = getSecondaryBoxDescriptor();

  setWorkspaceTopbarConfig('tools', {
    primaryLabel: meta.label,
    primaryTitle: 'Selecionar aplicação em Ferramentas',
    primaryHasCaret: true,
    primaryActive: activeDropdown === 'primary',
    onPrimaryClick: () => {
      if (activeDropdown === 'primary') closeTopbarMenu();
      else openPrimaryToolsDropdown();
    },
    showPrevNext: false,
    secondaryLabel: sec.label,
    secondaryTitle: sec.title,
    secondaryActive: activeDropdown === 'secondary',
    secondaryHasDot: sec.hasDot,
    onSecondaryClick: () => {
      if (activeDropdown === 'secondary') closeTopbarMenu();
      else openSecondaryToolsDropdown();
    },
    extraButtons: []
  });
}

function openPrimaryToolsDropdown() {
  if (!menuHostEl) return;
  activeDropdown = 'primary';
  syncToolsTopbar();

  const topPx = getWorkspaceTopbarAnchorTop();
  const box1Rect = document.getElementById('ws-top-box1')?.getBoundingClientRect();
  const leftPx = box1Rect
    ? Math.max(8, Math.min(window.innerWidth - 310, Math.round(box1Rect.left)))
    : 10;

  menuHostEl.innerHTML = `
    <div class="tws-menu-backdrop" id="tws-menu-bg"></div>
    <div class="tws-menu-panel" style="top:${topPx}px;left:${leftPx}px;width:min(300px, calc(100vw - 16px));">
      <div class="tws-menu-scroll">
        <div class="tws-menu-sec">Aplicações de Ferramentas</div>
        ${TOOL_TABS.map((tab) => {
          const isAct = tab.id === activeTab;
          return `
            <button type="button" class="tws-menu-item${isAct ? ' is-active' : ''}" data-tws-pick-app="${tab.id}">
              <span class="tws-menu-left">
                ${renderUiIcon(tab.icon, { size: 17 })}
                <span>${escapeHtml(tab.label)}</span>
              </span>
              <span class="tws-menu-sub">${isAct ? '&#10003;' : ''}</span>
            </button>
          `;
        }).join('')}
      </div>
    </div>
  `;

  menuHostEl.querySelector('#tws-menu-bg')?.addEventListener('click', closeTopbarMenu);
  menuHostEl.querySelectorAll('[data-tws-pick-app]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextId = btn.getAttribute('data-tws-pick-app') || 'explorer';
      closeTopbarMenu();
      if (nextId !== activeTab) {
        switchToolTab(nextId);
      }
    });
  });
}

function getSecondaryMenuPosStyle(widthPx = 340) {
  const topPx = getWorkspaceTopbarAnchorTop();
  const secRect = document.getElementById('btn-ws-top-secondary')?.getBoundingClientRect();
  const vw = window.innerWidth || 360;
  const maxW = Math.min(widthPx, vw - 16);
  if (secRect && vw > 520) {
    const leftPx = Math.max(8, Math.min(vw - maxW - 8, Math.round(secRect.left)));
    return `top:${topPx}px;left:${leftPx}px;width:${maxW}px;`;
  }
  return `top:${topPx}px;right:8px;width:${maxW}px;`;
}

function syncEpubShortcutChips() {
  if (!menuHostEl) return;
  const curNorm = normalizePathSimple(epubSearchState.browsePath).toLowerCase();
  const hasQuery = Boolean(epubSearchState.query.trim());
  menuHostEl.querySelectorAll('.tws-chip-btn[data-tws-epub-nav]').forEach((chip) => {
    const chipNorm = normalizePathSimple(chip.getAttribute('data-tws-epub-nav') || '').toLowerCase();
    const isAct = !hasQuery && Boolean(chipNorm) && chipNorm === curNorm;
    chip.classList.toggle('is-active', isAct);
    chip.setAttribute('aria-pressed', isAct ? 'true' : 'false');
  });
}

async function loadEpubSearchFolder(targetPath) {
  const seq = ++epubSearchState.seq;
  epubSearchState.browsePath = normalizePathSimple(targetPath) || '/storage/emulated/0';
  epubSearchState.loading = true;
  epubSearchState.permissionError = false;
  if (activeDropdown === 'secondary' && activeTab === 'epub_pdf') {
    syncEpubShortcutChips();
    renderEpubSearchListOnly();
  }

  try {
    const res = await nativeBridge.fmListDirectory({
      path: epubSearchState.browsePath,
      showHidden: false,
      sortBy: 'name',
      sortDir: 'asc'
    });
    if (seq !== epubSearchState.seq) return;
    epubSearchState.browsePath = normalizePathSimple((res && res.currentPath) || epubSearchState.browsePath);
    epubSearchState.parentPath = (res && res.parentPath) || '';
    const raw = Array.isArray(res && res.entries) ? res.entries : [];
    epubSearchState.browseEntries = raw.filter((e) => e && (e.isDirectory || e.isEpub));
    if (res && res.permissionMissing) {
      epubSearchState.permissionError = true;
    }
  } catch (err) {
    if (seq !== epubSearchState.seq) return;
    const msg = String((err && err.message) || '').toLowerCase();
    if (msg.includes('permiss')) {
      epubSearchState.permissionError = true;
      epubSearchState.browseEntries = [];
    } else if (epubSearchState.browsePath !== '/storage/emulated/0') {
      await loadEpubSearchFolder('/storage/emulated/0');
      return;
    } else {
      epubSearchState.browseEntries = [];
    }
  } finally {
    if (seq === epubSearchState.seq) {
      epubSearchState.loading = false;
      if (activeDropdown === 'secondary' && activeTab === 'epub_pdf') {
        syncEpubShortcutChips();
        renderEpubSearchListOnly();
      }
    }
  }
}

async function ensureEpubQuickIndex() {
  if (epubSearchState.indexedReady) return;
  const collected = [];
  const seen = new Set();
  const dirsToScan = [
    '/storage/emulated/0/Download',
    '/storage/emulated/0/Documents',
    '/storage/emulated/0/EstudoBiblico/Download',
    '/storage/emulated/0/EstudoBiblico/Modulos/Biblioteca',
    '/storage/emulated/0/EstudoBiblico/Exportacoes'
  ];

  const queue = dirsToScan.map((p) => ({ path: p, depth: 0 }));
  let visited = 0;

  while (queue.length > 0 && visited < 40) {
    const cur = queue.shift();
    visited++;
    try {
      const res = await nativeBridge.fmListDirectory({
        path: cur.path,
        showHidden: false,
        sortBy: 'name',
        sortDir: 'asc'
      });
      const list = Array.isArray(res && res.entries) ? res.entries : [];
      for (const item of list) {
        if (!item || !item.path) continue;
        if (item.isEpub && !seen.has(item.path)) {
          seen.add(item.path);
          collected.push(item);
        } else if (item.isDirectory && cur.depth < 1 && !item.name.startsWith('.')) {
          queue.push({ path: item.path, depth: cur.depth + 1 });
        }
      }
    } catch (err) {
      // Ignora pastas inexistentes
    }
  }

  epubSearchState.indexedEpubs = collected;
  epubSearchState.indexedReady = true;
  if (activeDropdown === 'secondary' && activeTab === 'epub_pdf' && epubSearchState.query.trim()) {
    renderEpubSearchListOnly();
  }
}

function renderEpubSearchListOnly() {
  if (!menuHostEl) return;
  syncEpubShortcutChips();

  const listEl = menuHostEl.querySelector('#tws-epub-results');
  const pathLbl = menuHostEl.querySelector('#tws-epub-cur-path');
  if (pathLbl) {
    pathLbl.textContent = epubSearchState.query.trim()
      ? 'Resultados da pesquisa em Download, Documentos e Biblioteca'
      : shortFolderPath(epubSearchState.browsePath);
  }
  if (!listEl) return;

  if (epubSearchState.permissionError) {
    listEl.innerHTML = `
      <div style="padding:14px;text-align:center;display:flex;flex-direction:column;gap:8px;align-items:center;">
        <span style="font-size:12.5px;color:var(--text-muted);">Permissão de acesso aos arquivos necessária para procurar EPUBs.</span>
        <button type="button" class="primary-btn" id="tws-epub-req-perm" style="min-height:34px;font-size:12.5px;">Conceder acesso</button>
      </div>
    `;
    listEl.querySelector('#tws-epub-req-perm')?.addEventListener('click', async () => {
      await nativeBridge.requestStoragePermission().catch(() => {});
      notifyToast('Conceda o acesso aos arquivos e retorne ao aplicativo.');
    });
    return;
  }

  const qNorm = normalizeSearch(epubSearchState.query);
  if (qNorm) {
    const terms = qNorm.split(/\s+/).filter(Boolean);
    const mergedMap = new Map();
    for (const item of epubSearchState.indexedEpubs) {
      mergedMap.set(item.path, item);
    }
    for (const item of epubSearchState.browseEntries) {
      if (item && item.isEpub) mergedMap.set(item.path, item);
    }
    const matches = Array.from(mergedMap.values()).filter((item) => {
      const hay = normalizeSearch(`${item.name || ''} ${item.path || ''}`);
      return terms.every((t) => hay.includes(t));
    });

    if (!matches.length) {
      listEl.innerHTML = `<div style="padding:16px 12px;text-align:center;font-size:12.5px;color:var(--text-muted);">${epubSearchState.indexedReady ? `Nenhum EPUB encontrado para "${escapeHtml(epubSearchState.query.trim())}".` : 'Procurando arquivos EPUB...'}</div>`;
      return;
    }

    listEl.innerHTML = matches.slice(0, 80).map((e) => `
      <button type="button" class="tws-epub-row" data-tws-pick-epub="${escapeHtml(e.path)}">
        <span class="tws-epub-row-main">
          <span class="tws-epub-row-name">${escapeHtml(e.name)}</span>
          <span class="tws-epub-row-sub">${escapeHtml(shortFolderPath(e.path))}</span>
        </span>
        <span class="tws-menu-sub">${formatBytes(e.sizeBytes)}</span>
      </button>
    `).join('');
    return;
  }

  if (epubSearchState.loading) {
    listEl.innerHTML = '<div style="padding:16px 12px;text-align:center;font-size:12.5px;color:var(--text-muted);">Carregando pasta...</div>';
    return;
  }

  const parts = [];
  if (epubSearchState.parentPath) {
    parts.push(`
      <button type="button" class="tws-epub-row" data-tws-epub-nav="${escapeHtml(epubSearchState.parentPath)}">
        <span class="tws-epub-row-main">
          <span class="tws-epub-row-name">&uarr; Pasta anterior</span>
        </span>
        <span class="tws-menu-sub">DIR</span>
      </button>
    `);
  }

  if (!epubSearchState.browseEntries.length) {
    parts.push('<div style="padding:16px 12px;text-align:center;font-size:12.5px;color:var(--text-muted);">Nenhuma pasta ou arquivo .epub encontrado aqui.</div>');
  } else {
    for (const e of epubSearchState.browseEntries) {
      parts.push(`
        <button
          type="button"
          class="tws-epub-row"
          ${e.isDirectory ? `data-tws-epub-nav="${escapeHtml(e.path)}"` : `data-tws-pick-epub="${escapeHtml(e.path)}"`}
        >
          <span class="tws-epub-row-main">
            <span class="tws-epub-row-name">${e.isDirectory ? '' : ''}${escapeHtml(e.name)}</span>
          </span>
          <span class="tws-menu-sub">${e.isDirectory ? 'Pasta' : formatBytes(e.sizeBytes)}</span>
        </button>
      `);
    }
  }

  listEl.innerHTML = parts.join('');
}

function openSecondaryToolsDropdown() {
  if (!menuHostEl) return;
  activeDropdown = 'secondary';
  syncToolsTopbar();

  const posStyle = getSecondaryMenuPosStyle(activeTab === 'epub_pdf' ? 370 : 320);

  if (activeTab === 'explorer') {
    const st = explorerInstance && typeof explorerInstance.getTopbarState === 'function'
      ? explorerInstance.getTopbarState()
      : { viewLayout: 'grid2' };

    const layouts = [
      { id: 'cover', label: 'Capa grande', desc: '4 colunas no retrato' },
      { id: 'grid2', label: '2 itens lado a lado', desc: 'Em cada painel' },
      { id: 'grid4', label: '4 itens lado a lado', desc: 'Em cada painel' },
      { id: 'list', label: 'Lista detalhada', desc: '1 por linha' }
    ];

    menuHostEl.innerHTML = `
      <div class="tws-menu-backdrop" id="tws-menu-bg"></div>
      <div class="tws-menu-panel" style="${posStyle}">
        <div class="tws-menu-scroll">
          <div class="tws-menu-sec">Exibição do Explorador (cada lado)</div>
          ${layouts.map((ly) => {
            const isAct = st.viewLayout === ly.id;
            return `
              <button type="button" class="tws-menu-item${isAct ? ' is-active' : ''}" data-tws-fm-layout="${ly.id}">
                <span>${escapeHtml(ly.label)}</span>
                <span class="tws-menu-sub">${isAct ? '&#10003;' : escapeHtml(ly.desc)}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `;

    menuHostEl.querySelector('#tws-menu-bg')?.addEventListener('click', closeTopbarMenu);
    menuHostEl.querySelectorAll('[data-tws-fm-layout]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextLayout = btn.getAttribute('data-tws-fm-layout') || 'grid2';
        closeTopbarMenu();
        if (explorerInstance && typeof explorerInstance.setViewLayout === 'function') {
          explorerInstance.setViewLayout(nextLayout);
        }
        syncToolsTopbar();
      });
    });
    return;
  }

  if (activeTab === 'epub_pdf') {
    const epubState = epubToPdfInstance && typeof epubToPdfInstance.getTopbarState === 'function'
      ? epubToPdfInstance.getTopbarState()
      : { fileName: '', selectedPath: '' };
    const curNorm = normalizePathSimple(epubSearchState.browsePath).toLowerCase();

    menuHostEl.innerHTML = `
      <div class="tws-menu-backdrop" id="tws-menu-bg"></div>
      <div class="tws-menu-panel" style="${posStyle}">
        <div class="tws-search-head">
          <div class="tws-search-input-row">
            <input
              type="search"
              id="tws-epub-search-input"
              class="tws-search-input"
              placeholder="Pesquisar arquivo EPUB..."
              value="${escapeHtml(epubSearchState.query)}"
              autocomplete="off"
            />
            ${epubState.selectedPath ? '<button type="button" class="tws-chip-btn" id="tws-epub-reinspect" title="Reanalisar atual">&#8635;</button>' : ''}
          </div>
          <div class="tws-chip-strip">
            ${EPUB_SEARCH_ROOTS.map((r) => {
              const isAct = !epubSearchState.query.trim() && normalizePathSimple(r.path).toLowerCase() === curNorm;
              return `<button type="button" class="tws-chip-btn${isAct ? ' is-active' : ''}" data-tws-epub-nav="${escapeHtml(r.path)}" aria-pressed="${isAct ? 'true' : 'false'}">${escapeHtml(r.label)}</button>`;
            }).join('')}
          </div>
          <div id="tws-epub-cur-path" style="font-size:11px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"></div>
        </div>
        <div class="tws-menu-scroll" id="tws-epub-results"></div>
      </div>
    `;

    menuHostEl.querySelector('#tws-menu-bg')?.addEventListener('click', closeTopbarMenu);

    const searchInp = menuHostEl.querySelector('#tws-epub-search-input');
    searchInp?.addEventListener('input', () => {
      epubSearchState.query = searchInp.value || '';
      if (epubSearchState.query.trim() && !epubSearchState.indexedReady) {
        ensureEpubQuickIndex();
      }
      renderEpubSearchListOnly();
    });

    menuHostEl.querySelector('#tws-epub-reinspect')?.addEventListener('click', () => {
      closeTopbarMenu();
      if (epubToPdfInstance && typeof epubToPdfInstance.reinspect === 'function') {
        epubToPdfInstance.reinspect();
      }
    });

    menuHostEl.querySelectorAll('.tws-chip-strip [data-tws-epub-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-tws-epub-nav') || '';
        epubSearchState.query = '';
        if (searchInp) searchInp.value = '';
        if (target) loadEpubSearchFolder(target);
      });
    });

    menuHostEl.querySelector('#tws-epub-results')?.addEventListener('click', (ev) => {
      const navBtn = ev.target.closest('[data-tws-epub-nav]');
      if (navBtn) {
        const target = navBtn.getAttribute('data-tws-epub-nav') || '';
        epubSearchState.query = '';
        if (searchInp) searchInp.value = '';
        if (target) loadEpubSearchFolder(target);
        return;
      }

      const pickBtn = ev.target.closest('[data-tws-pick-epub]');
      if (pickBtn) {
        const fPath = pickBtn.getAttribute('data-tws-pick-epub') || '';
        closeTopbarMenu();
        if (fPath) {
          pendingFileByTool.epub_pdf = fPath;
          if (epubToPdfInstance && typeof epubToPdfInstance.selectFilePath === 'function') {
            epubToPdfInstance.selectFilePath(fPath);
          }
          syncToolsTopbar();
        }
      }
    });

    ensureEpubQuickIndex();
    loadEpubSearchFolder(epubSearchState.browsePath);
    window.requestAnimationFrame(() => searchInp?.focus());
    return;
  }

  if (activeTab === 'mysword') {
    const st = myswordBuilderInstance && typeof myswordBuilderInstance.getTopbarState === 'function'
      ? myswordBuilderInstance.getTopbarState()
      : { activeStep: 'create', entryCount: 0, dirty: false, saving: false, running: false, hasCompiled: false, statusText: 'Pronto' };

    menuHostEl.innerHTML = `
      <div class="tws-menu-backdrop" id="tws-menu-bg"></div>
      <div class="tws-menu-panel" style="${posStyle}">
        <div class="tws-menu-scroll">
          <div class="tws-menu-sec">Criador MySword</div>
          <button type="button" class="tws-menu-item${st.activeStep === 'create' ? ' is-active' : ''}" data-tws-msb-step="create">
            <span>Criar Módulo</span>
            <span class="tws-menu-sub">${st.running ? `${st.progressPct || 0}%` : (st.activeStep === 'create' ? '&#10003;' : '')}</span>
          </button>
          <button type="button" class="tws-menu-item${st.activeStep === 'test' ? ' is-active' : ''}" data-tws-msb-step="test" ${st.running ? 'disabled' : ''}>
            <span>Área de Teste</span>
            <span class="tws-menu-sub">${st.hasCompiled ? 'Pronto' : ''}${st.activeStep === 'test' ? (st.hasCompiled ? ' • &#10003;' : '&#10003;') : ''}</span>
          </button>
          <button type="button" class="tws-menu-item${st.activeStep === 'records' ? ' is-active' : ''}" data-tws-msb-step="records" ${st.running ? 'disabled' : ''}>
            <span>Registros</span>
            <span class="tws-menu-sub">${(Number(st.entryCount) || 0).toLocaleString('pt-BR')} reg.${st.activeStep === 'records' ? ' • &#10003;' : ''}</span>
          </button>
          <div class="tws-menu-sep"></div>
          <button type="button" class="tws-menu-item${st.dirty ? ' is-active' : ''}" id="tws-msb-save-btn" ${st.saving || st.running ? 'disabled' : ''}>
            <span>Salvar rascunho</span>
            <span class="tws-menu-sub">${escapeHtml(st.statusText || 'Pronto')}</span>
          </button>
        </div>
      </div>
    `;

    menuHostEl.querySelector('#tws-menu-bg')?.addEventListener('click', closeTopbarMenu);
    menuHostEl.querySelectorAll('[data-tws-msb-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const step = btn.getAttribute('data-tws-msb-step') || 'create';
        closeTopbarMenu();
        if (myswordBuilderInstance && typeof myswordBuilderInstance.setStep === 'function') {
          myswordBuilderInstance.setStep(step);
        }
        syncToolsTopbar();
      });
    });
    menuHostEl.querySelector('#tws-msb-save-btn')?.addEventListener('click', () => {
      closeTopbarMenu();
      if (myswordBuilderInstance && typeof myswordBuilderInstance.saveNow === 'function') {
        myswordBuilderInstance.saveNow();
      }
      syncToolsTopbar();
    });
    return;
  }

  if (activeTab === 'translate') {
    const st = docTranslatorInstance && typeof docTranslatorInstance.getTopbarState === 'function'
      ? docTranslatorInstance.getTopbarState()
      : { activeStep: 'setup', running: false, completedChunks: 0, totalChunks: 0 };

    const progressBadge = st.totalChunks > 0 ? `${st.completedChunks}/${st.totalChunks}` : '';

    menuHostEl.innerHTML = `
      <div class="tws-menu-backdrop" id="tws-menu-bg"></div>
      <div class="tws-menu-panel" style="${posStyle}">
        <div class="tws-menu-scroll">
          <div class="tws-menu-sec">Tradutor PDF / EPUB</div>
          <button type="button" class="tws-menu-item${st.activeStep === 'setup' ? ' is-active' : ''}" data-tws-dt-step="setup" ${st.running ? 'disabled' : ''}>
            <span>Preparar</span>
            <span class="tws-menu-sub">${st.activeStep === 'setup' ? '&#10003;' : ''}</span>
          </button>
          <button type="button" class="tws-menu-item${st.activeStep === 'translate' ? ' is-active' : ''}" data-tws-dt-step="translate">
            <span>Traduzir</span>
            <span class="tws-menu-sub">${progressBadge ? `${progressBadge}${st.activeStep === 'translate' ? ' • &#10003;' : ''}` : (st.activeStep === 'translate' ? '&#10003;' : '')}</span>
          </button>
          <button type="button" class="tws-menu-item${st.activeStep === 'export' ? ' is-active' : ''}" data-tws-dt-step="export" ${st.running ? 'disabled' : ''}>
            <span>Remontar</span>
            <span class="tws-menu-sub">${st.activeStep === 'export' ? '&#10003;' : ''}</span>
          </button>
        </div>
      </div>
    `;

    menuHostEl.querySelector('#tws-menu-bg')?.addEventListener('click', closeTopbarMenu);
    menuHostEl.querySelectorAll('[data-tws-dt-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const step = btn.getAttribute('data-tws-dt-step') || 'setup';
        closeTopbarMenu();
        if (docTranslatorInstance && typeof docTranslatorInstance.setStep === 'function') {
          docTranslatorInstance.setStep(step);
        }
        syncToolsTopbar();
      });
    });
  }
}

function destroyActiveToolBody() {
  if (explorerInstance) {
    try { explorerInstance.destroy(); } catch (err) { /* noop */ }
    explorerInstance = null;
  }
  if (epubToPdfInstance) {
    try { epubToPdfInstance.destroy(); } catch (err) { /* noop */ }
    epubToPdfInstance = null;
  }
  if (myswordBuilderInstance) {
    try { myswordBuilderInstance.destroy(); } catch (err) { /* noop */ }
    myswordBuilderInstance = null;
  }
  if (docTranslatorInstance) {
    try { docTranslatorInstance.destroy(); } catch (err) { /* noop */ }
    docTranslatorInstance = null;
  }
  if (typeof activeExternalDestroy === 'function') {
    try { activeExternalDestroy(); } catch (err) { /* noop */ }
    activeExternalDestroy = null;
  }
}

function renderFallbackToolCard(hostEl, tabId) {
  hostEl.innerHTML = `
    <div class="tws-stage-wrap">
      <div class="tws-stage-card">
        <h2 style="margin:0;font-size:16px;">Ferramenta indisponível</h2>
        <p style="margin:0;font-size:13px;color:var(--text-muted);">Aba: ${escapeHtml(tabId)}</p>
        <div>
          <button type="button" class="primary-btn" id="tws-back-explorer">Voltar ao Explorador</button>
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

  closeTopbarMenu();
  destroyActiveToolBody();
  hostEl.innerHTML = '';

  if (activeTab === 'explorer') {
    explorerInstance = createToolsFileExplorer({
      hostEl,
      onToast: notifyToast,
      onTopbarStateChange: () => syncToolsTopbar(),
      onOpenToolWithFile: ({ toolId, path, paths }) => {
        if (!toolId) return;
        const list = Array.isArray(paths) && paths.length ? paths : (path ? [path] : []);
        if (toolId === 'epub_pdf' && list.length > 0) {
          const added = enqueueEpubFiles(list);
          pendingFileByTool.epub_pdf = list[0];
          if (added > 0) {
            notifyToast(`${added} ${Number(added)===1?'arquivo':'arquivos'} EPUB adicionado(s) à fila de conversão.`);
          }
        } else if (path && Object.prototype.hasOwnProperty.call(pendingFileByTool, toolId)) {
          pendingFileByTool[toolId] = path;
        }
        switchToolTab(toolId);
      }
    });
    syncToolsTopbar();
    return;
  }

  if (activeTab === 'epub_pdf') {
    epubToPdfInstance = createToolsEpubToPdf({
      hostEl,
      initialFilePath: pendingFileByTool.epub_pdf || '',
      onToast: notifyToast,
      onTopbarStateChange: () => syncToolsTopbar(),
      onSwitchTab: (nextTab) => switchToolTab(nextTab)
    });
    syncToolsTopbar();
    return;
  }

  if (activeTab === 'mysword') {
    const initialMeta = pendingMetaByTool.mysword || null;
    pendingMetaByTool.mysword = null;
    myswordBuilderInstance = createToolsMySwordBuilder({
      hostEl,
      initialFilePath: pendingFileByTool.mysword || '',
      initialMeta,
      onToast: notifyToast,
      onTopbarStateChange: () => syncToolsTopbar(),
      onSwitchTab: (nextTab) => switchToolTab(nextTab)
    });
    syncToolsTopbar();
    return;
  }

  if (activeTab === 'translate') {
    docTranslatorInstance = createToolsDocTranslator({
      hostEl,
      initialFilePath: pendingFileByTool.translate || '',
      onToast: notifyToast,
      onTopbarStateChange: () => syncToolsTopbar(),
      onSwitchTab: (nextTab) => switchToolTab(nextTab)
    });
    syncToolsTopbar();
    return;
  }

  const extMount = externalToolMountRegistry.get(activeTab);
  if (typeof extMount === 'function') {
    const handle = extMount({
      hostEl,
      initialFilePath: pendingFileByTool[activeTab] || '',
      onToast: notifyToast,
      onTopbarStateChange: () => syncToolsTopbar(),
      onSwitchTab: (nextTab) => switchToolTab(nextTab)
    });
    if (handle && typeof handle.destroy === 'function') {
      activeExternalDestroy = () => handle.destroy();
    } else if (typeof handle === 'function') {
      activeExternalDestroy = handle;
    }
    syncToolsTopbar();
    return;
  }

  renderFallbackToolCard(hostEl, activeTab);
  syncToolsTopbar();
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
  initialMeta = null,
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
  if (activeTab === 'mysword') {
    pendingMetaByTool.mysword = initialMeta && typeof initialMeta === 'object' ? { ...initialMeta } : null;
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
    <div class="tws-content-host" id="tws-content-host"></div>
    <div id="tws-menu-host" data-bref-skip="1" data-ai-no-translate="1"></div>
  `;

  document.body.appendChild(wrap);
  overlayEl = wrap;
  menuHostEl = wrap.querySelector('#tws-menu-host');
  syncOverlayTopOffset();

  resizeHandler = () => syncOverlayTopOffset();
  window.addEventListener('resize', resizeHandler);

  keydownHandler = (ev) => {
    if (ev.key === 'Escape' && activeDropdown) {
      closeTopbarMenu();
    }
  };
  window.addEventListener('keydown', keydownHandler);

  mountActiveToolTab();
}

export function closeToolsWorkspaceModal() {
  activeDropdown = '';
  if (menuHostEl) menuHostEl.innerHTML = '';
  destroyActiveToolBody();
  clearWorkspaceTopbarOwner('tools');
  if (resizeHandler) {
    window.removeEventListener('resize', resizeHandler);
    resizeHandler = null;
  }
  if (keydownHandler) {
    window.removeEventListener('keydown', keydownHandler);
    keydownHandler = null;
  }
  if (overlayEl) {
    overlayEl.remove();
    overlayEl = null;
  } else {
    const existing = document.getElementById(OVERLAY_ID);
    if (existing) existing.remove();
  }
  menuHostEl = null;
}

export function getToolsWorkspaceState() {
  return {
    isOpen: Boolean(overlayEl && overlayEl.isConnected),
    activeTab
  };
}

// FIM tools-workspace-modal.js

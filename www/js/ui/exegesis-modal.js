/**
 * Mesa de Trabalho Exegética Remodelada (Exegese v3.2 — Barra Superior Unificada).
 * - Quando encaixada (`docked: true`), oculta o cabeçalho interno duplicado e utiliza as
 *   2 caixas oficiais da barra superior (`workspace-topbar-bridge.js`):
 *   • Caixa 1: seletor dos 4 recursos isolados (Bíblia, Comentário, Dicionário, Biblioteca)
 *   • Caixa 2: controle da mesa (1/2 Painéis, 2º painel e Notas & Marcações)
 *   • Botão compacto (⋮): menu de Catálogo & Etiquetas (Bíblias, Comentários, Dicionários) e Ajuda
 * - Mantém todas as 4 réplicas 100% isoladas das telas padrão e dos arquivos originais,
 *   com seletor tátil próprio (sem caixa Android), 4 camadas simultâneas e Notas Multi-Âncora.
 */

import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import { formatReference } from '../core/canon.js';
import {
  getWorkspaceState,
  patchWorkspaceState
} from '../core/workspace-state.js';
import {
  setWorkspaceTopbarConfig,
  clearWorkspaceTopbarOwner,
  getWorkspaceTopbarAnchorTop
} from '../core/workspace-topbar-bridge.js';
import {
  getExegesisNoteById,
  onExegesisAnnotationsChanged
} from '../formats/exegesis-annotations-store.js';
import { renderExegesisCatalogView } from './exegesis-catalog-view.js';
import { createExegesisMarkupController } from './exegesis-markup-engine.js';
import {
  buildAnchorFromSelection,
  openExegesisNoteEditor,
  mountExegesisNotesPanel
} from './exegesis-notes-panel.js';
import {
  mountExegesisBibleReplica,
  mountExegesisCommentaryReplica,
  mountExegesisDictionaryReplica
} from './exegesis-replica-readers.js';
import { mountExegesisLibraryReplica } from './exegesis-replica-library.js';
import {
  openFeatureHelpPopup,
  closeFeatureHelpPopup
} from './feature-help-popover.js';
import { renderUiIcon } from './ui-icons.js';

const EXEGESIS_LOCAL_MEM_KEY = 'estudo_biblico_exegesis_mem_v3';
const VALID_RESOURCES = new Set(['bible', 'commentary', 'dictionary', 'library']);

const RESOURCE_TABS = Object.freeze([
  { id: 'bible', label: 'Bíblia' },
  { id: 'commentary', label: 'Comentário' },
  { id: 'dictionary', label: 'Dicionário' },
  { id: 'library', label: 'Biblioteca' }
]);

let activeExegesisClose = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getResourceLabel(resourceId) {
  const found = RESOURCE_TABS.find((t) => t.id === resourceId);
  return found ? found.label : 'Bíblia';
}

function readLocalExegesisMem() {
  try {
    const raw = window.localStorage.getItem(EXEGESIS_LOCAL_MEM_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (err) {
    return null;
  }
}

function writeLocalExegesisMem(payload) {
  try {
    window.localStorage.setItem(EXEGESIS_LOCAL_MEM_KEY, JSON.stringify(payload));
  } catch (err) {
    // Ignora se localStorage estiver indisponível
  }
}

function readSavedExegesisState() {
  let wsMem = null;
  try {
    wsMem = getWorkspaceState('exegesis');
  } catch (err) {
    wsMem = null;
  }
  const localMem = readLocalExegesisMem();
  if (wsMem && typeof wsMem === 'object' && Object.keys(wsMem).length > 0) {
    return { ...(localMem || {}), ...wsMem };
  }
  return localMem;
}

function persistExegesisState(payload) {
  writeLocalExegesisMem(payload);
  try {
    patchWorkspaceState('exegesis', payload);
  } catch (err) {
    // Fallback localStorage já gravado acima
  }
}

function ensureExegesisV32LayoutStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('exg-v32-layout-styles')) return;
  const st = document.createElement('style');
  st.id = 'exg-v32-layout-styles';
  st.textContent = `
    #exegesis-overlay .exg-header.hidden {
      display: none !important;
    }
    #exegesis-overlay .exg-header {
      flex-wrap: nowrap !important;
      gap: 6px !important;
      padding: 6px 10px !important;
      min-height: 46px !important;
    }
    #exegesis-overlay .exg-header-left {
      flex: 0 1 auto !important;
      max-width: 150px !important;
    }
    #exegesis-overlay .exg-subtitle {
      max-width: 135px !important;
    }
    #exegesis-overlay .exg-resource-tabs {
      flex: 1 1 auto !important;
      min-width: 0 !important;
      justify-content: center !important;
      gap: 4px !important;
    }
    #exegesis-overlay .exg-resource-tabs .vs-chip-btn {
      padding: 4px 9px !important;
      font-size: 13px !important;
      min-height: 32px !important;
      flex-shrink: 0 !important;
    }
    #exegesis-overlay .exg-header-right {
      flex-wrap: nowrap !important;
      gap: 4px !important;
      flex-shrink: 0 !important;
    }
    #exegesis-overlay .exg-header-right .vs-chip-btn {
      padding: 4px 9px !important;
      font-size: 13px !important;
      min-height: 32px !important;
    }
    #exegesis-overlay .exg-more-btn {
      width: 34px !important;
      min-width: 34px !important;
      padding: 0 !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
    }
    #exegesis-overlay .exg-panes-stage.is-split {
      display: flex !important;
      flex-direction: column !important;
    }
    #exegesis-overlay .exg-panes-stage.is-split > .exg-pane {
      flex: 1 1 50% !important;
      height: 50% !important;
      min-height: 0 !important;
      min-width: 0 !important;
      overflow: hidden !important;
    }
    @media (min-width: 901px) {
      #exegesis-overlay .exg-panes-stage.is-split {
        flex-direction: row !important;
      }
      #exegesis-overlay .exg-panes-stage.is-split > .exg-pane {
        height: 100% !important;
        width: 50% !important;
      }
    }
    .exg-menu-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1535;
      background: rgba(12, 16, 22, 0.34);
    }
    .exg-menu-panel {
      position: fixed;
      top: 60px;
      z-index: 1540;
      width: min(296px, calc(100vw - 20px));
      max-height: min(78vh, 520px);
      overflow-y: auto;
      border-radius: var(--v3-radius-card, 10px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4));
      color: var(--text-main, #1f2328);
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.34);
      padding: 6px 0;
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .exg-menu-sec {
      padding: 8px 14px 4px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted, #5a616a);
    }
    .exg-menu-sep {
      height: 1px;
      background: var(--border, rgba(31, 35, 40, 0.12));
      margin: 5px 0;
    }
    .exg-menu-item {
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
    .exg-menu-item:hover {
      background: var(--bg-app, #f5f1e8);
    }
    .exg-menu-item.is-active {
      color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }
    .exg-menu-badge {
      font-size: 12px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
      max-width: 125px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .exg-menu-item.is-active .exg-menu-badge {
      color: var(--accent, #274c77);
    }
    .exg-menu-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding: 4px 14px 10px;
    }
  `;
  document.head.appendChild(st);
}

export function ensureExegesisStyles() {
  if (typeof document === 'undefined') return;
  if (
    !document.getElementById('exegesis-stylesheet') &&
    !document.querySelector('link[href*="exegesis.css"]')
  ) {
    const link = document.createElement('link');
    link.id = 'exegesis-stylesheet';
    link.rel = 'stylesheet';
    link.href = 'css/exegesis.css';
    document.head.appendChild(link);
  }
  ensureExegesisV32LayoutStyles();
}

export function closeExegesisModal() {
  if (typeof activeExegesisClose === 'function') {
    const fn = activeExegesisClose;
    activeExegesisClose = null;
    fn();
  }
}

export function openExegesisModal({
  initialTab = '',
  docked = false,
  restoreMemory = false
} = {}) {
  closeExegesisModal();
  ensureExegesisStyles();

  const savedMem = restoreMemory ? readSavedExegesisState() : null;
  const globalSt = store.getState();
  const globalBible = store.getActiveBible();
  const globalCmt = store.getActiveCommentary();
  const globalDict = store.getActiveDictionary();

  // Estado 100% isolado da Mesa Exegética (nunca grava de volta no store global)
  const exgState = {
    activeResource: VALID_RESOURCES.has(savedMem && savedMem.activeResource)
      ? savedMem.activeResource
      : 'bible',
    splitEnabled: Boolean(savedMem && savedMem.splitEnabled),
    secondaryResource: VALID_RESOURCES.has(savedMem && savedMem.secondaryResource)
      ? savedMem.secondaryResource
      : 'commentary',
    catalogOpen: false,
    catalogTab: (initialTab === 'bibles' || initialTab === 'commentaries' || initialTab === 'dictionaries')
      ? initialTab
      : ((savedMem && savedMem.catalogTab) || 'bibles'),
    notesOpen: false,
    book: Number(savedMem && savedMem.book) || Number(globalSt.book) || 1,
    chapter: Number(savedMem && savedMem.chapter) || Number(globalSt.chapter) || 1,
    verse: Number(savedMem && savedMem.verse) || Number(globalSt.verse) || 1,
    biblePath: (savedMem && savedMem.biblePath) || (globalBible ? globalBible.path : ''),
    commentaryPath: (savedMem && savedMem.commentaryPath) || (globalCmt ? globalCmt.path : ''),
    dictPath: (savedMem && savedMem.dictPath) || (globalDict ? globalDict.path : ''),
    dictWord: (savedMem && savedMem.dictWord) || '',
    libraryQuery: (savedMem && savedMem.libraryQuery) || '',
    libraryFormat: (savedMem && savedMem.libraryFormat) || 'all',
    libraryPersonal: (savedMem && savedMem.libraryPersonal) || '',
    libraryBook: (savedMem && savedMem.libraryBook) || null
  };

  if (exgState.secondaryResource === exgState.activeResource) {
    exgState.secondaryResource = exgState.activeResource === 'bible' ? 'commentary' : 'bible';
  }

  let destroyed = false;
  let primaryCtrl = null;
  let secondaryCtrl = null;
  let catalogCleanup = null;
  let notesCtrl = null;
  let markupCtrl = null;
  let verseNotesPopup = null;
  let activeDropdown = ''; // '' | 'resource' | 'workspace' | 'more'

  const toast = (msg) => eventBus.emit(EVENTS.TOAST, msg);

  function saveMem() {
    persistExegesisState({
      activeResource: exgState.activeResource,
      splitEnabled: exgState.splitEnabled,
      secondaryResource: exgState.secondaryResource,
      catalogTab: exgState.catalogTab,
      book: exgState.book,
      chapter: exgState.chapter,
      verse: exgState.verse,
      biblePath: exgState.biblePath,
      commentaryPath: exgState.commentaryPath,
      dictPath: exgState.dictPath,
      dictWord: exgState.dictWord,
      libraryQuery: exgState.libraryQuery,
      libraryFormat: exgState.libraryFormat,
      libraryPersonal: exgState.libraryPersonal,
      libraryBook: exgState.libraryBook
    });
  }

  const overlay = document.createElement('div');
  overlay.id = 'exegesis-overlay';
  overlay.className = docked ? 'exg-overlay ws-docked-overlay' : 'exg-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', docked ? 'false' : 'true');
  overlay.setAttribute('aria-label', 'Exegese — Mesa de Estudo Isolada');
  overlay.setAttribute('data-bref-skip', '1');

  overlay.innerHTML = `
    <header class="exg-header${docked ? ' hidden' : ''}" id="exg-header">
      <div class="exg-header-left">
        ${!docked ? `
          <button type="button" class="vs-back-btn" id="exg-btn-close" aria-label="Fechar Exegese">
            ${renderUiIcon('chevronLeft', { size: 18 })}
          </button>
        ` : ''}
        <div class="exg-title-wrap">
          <div class="exg-title">Exegese</div>
          <div class="exg-subtitle" id="exg-hdr-sub">Mesa isolada</div>
        </div>
      </div>

      <div class="exg-resource-tabs" id="exg-res-tabs"></div>

      <div class="exg-header-right">
        <button type="button" class="vs-chip-btn" id="exg-btn-split" title="Alternar entre 1 painel ou 2 painéis simultâneos">2 Painéis</button>
        <button type="button" class="vs-chip-btn" id="exg-btn-notes" title="Abrir Notas Multi-Âncora e Marcações da Exegese">Notas</button>
        <button type="button" class="vs-chip-btn exg-more-btn" id="exg-btn-menu" title="Menu da Exegese (Catálogo, Etiquetas e Opções)" aria-label="Menu da Exegese">
          ${renderUiIcon('more', { size: 18 })}
        </button>
      </div>
    </header>

    <div class="exg-workspace-shell" id="exg-ws-shell">
      <div class="exg-panes-stage" id="exg-panes-stage">
        <section class="exg-pane" id="exg-pane-primary"></section>
        <section class="exg-pane exg-pane--secondary" id="exg-pane-secondary" style="display:none;">
          <div class="exg-sec-bar" id="exg-sec-bar"></div>
          <div class="exg-sec-host" id="exg-sec-host"></div>
        </section>
      </div>

      <aside class="exg-side-drawer" id="exg-notes-drawer" style="display:none;"></aside>
    </div>

    <div class="exg-catalog-layer" id="exg-catalog-layer" style="display:none;">
      <div class="exg-catalog-bar">
        <strong>Catálogo &amp; Etiquetas (Módulos + Transliteração)</strong>
        <button type="button" class="vs-chip-btn is-active" id="exg-cat-layer-close">Voltar à Mesa Exegética</button>
      </div>
      <div id="exg-catalog-host" style="flex:1 1 auto;min-height:0;display:flex;flex-direction:column;overflow:hidden;"></div>
    </div>

    <div id="exg-menu-host" data-bref-skip="1" data-ai-no-translate="1"></div>
  `;

  document.body.appendChild(overlay);

  const headerEl = overlay.querySelector('#exg-header');
  const subEl = overlay.querySelector('#exg-hdr-sub');
  const resTabsEl = overlay.querySelector('#exg-res-tabs');
  const btnSplit = overlay.querySelector('#exg-btn-split');
  const btnNotes = overlay.querySelector('#exg-btn-notes');
  const btnMenu = overlay.querySelector('#exg-btn-menu');
  const panesStageEl = overlay.querySelector('#exg-panes-stage');
  const primaryPaneEl = overlay.querySelector('#exg-pane-primary');
  const secondaryPaneEl = overlay.querySelector('#exg-pane-secondary');
  const secBarEl = overlay.querySelector('#exg-sec-bar');
  const secHostEl = overlay.querySelector('#exg-sec-host');
  const notesDrawerEl = overlay.querySelector('#exg-notes-drawer');
  const catalogLayerEl = overlay.querySelector('#exg-catalog-layer');
  const catalogHostEl = overlay.querySelector('#exg-catalog-host');
  const menuHostEl = overlay.querySelector('#exg-menu-host');

  function getMenuAnchorTop() {
    if (docked) return getWorkspaceTopbarAnchorTop();
    const rect = headerEl ? headerEl.getBoundingClientRect() : null;
    return Math.max(54, Math.round(rect ? rect.bottom + 4 : 104));
  }

  function closeDropdowns() {
    activeDropdown = '';
    btnMenu?.classList.remove('is-active');
    if (menuHostEl) menuHostEl.innerHTML = '';
    syncUnifiedTopbar();
  }

  function getSecondaryBoxLabel() {
    if (exgState.catalogOpen) {
      return 'Voltar à Mesa Exegética';
    }
    const modeLbl = exgState.splitEnabled
      ? `2 Painéis (+${getResourceLabel(exgState.secondaryResource)})`
      : '1 Painel';
    return exgState.notesOpen ? `${modeLbl} • Notas (Ativo)` : `${modeLbl} • Notas`;
  }

  function syncUnifiedTopbar() {
    if (!docked || destroyed) return;

    const primaryLbl = exgState.catalogOpen
      ? 'Catálogo'
      : getResourceLabel(exgState.activeResource);

    setWorkspaceTopbarConfig('exegesis', {
      primaryLabel: primaryLbl,
      primaryTitle: 'Escolher recurso na Mesa Exegética (Bíblia, Comentário, Dicionário ou Biblioteca)',
      primaryHasCaret: true,
      primaryActive: activeDropdown === 'resource',
      onPrimaryClick: toggleResourceDropdown,
      showPrevNext: false,
      secondaryLabel: getSecondaryBoxLabel(),
      secondaryTitle: exgState.catalogOpen
        ? 'Fechar o Catálogo e voltar para a Mesa Exegética'
        : 'Alternar 1/2 Painéis, trocar segundo painel ou abrir Notas & Marcações',
      secondaryActive: activeDropdown === 'workspace' || exgState.catalogOpen,
      secondaryHasDot: !exgState.catalogOpen && (exgState.splitEnabled || exgState.notesOpen),
      onSecondaryClick: () => {
        if (exgState.catalogOpen) {
          closeDropdowns();
          setCatalogOpen(false);
        } else {
          toggleWorkspaceDropdown();
        }
      },
      extraButtons: [
        {
          id: 'ws-exg-btn-more',
          title: 'Menu da Exegese (Catálogo & Etiquetas, Transliteração e Ajuda)',
          active: activeDropdown === 'more' || exgState.catalogOpen,
          iconHtml: renderUiIcon('more', { size: 18 }),
          onClick: toggleMoreMenu
        }
      ]
    });
  }

  function selectPrimaryResource(nextRes) {
    if (!VALID_RESOURCES.has(nextRes)) return;
    closeDropdowns();
    if (exgState.catalogOpen) setCatalogOpen(false);
    if (nextRes === exgState.activeResource) {
      renderTopTabs();
      return;
    }
    exgState.activeResource = nextRes;
    if (exgState.splitEnabled && exgState.secondaryResource === nextRes) {
      exgState.secondaryResource = nextRes === 'bible' ? 'commentary' : 'bible';
    }
    saveMem();
    renderTopTabs();
    mountPrimaryReplica();
    if (exgState.splitEnabled) mountSecondaryReplica();
    if (notesCtrl) notesCtrl.refresh();
  }

  // Dropdown 1 — Caixa 1: Seletor dos 4 recursos isolados
  function openResourceDropdown() {
    if (!menuHostEl) return;
    activeDropdown = 'resource';
    syncUnifiedTopbar();

    const topPx = getMenuAnchorTop();
    const box1Rect = document.getElementById('ws-top-box1')?.getBoundingClientRect();
    const leftPx = box1Rect
      ? Math.max(8, Math.min(window.innerWidth - 260, Math.round(box1Rect.left)))
      : 10;

    const refShort = formatReference(exgState.book, exgState.chapter, exgState.verse);
    const hints = {
      bible: refShort,
      commentary: refShort,
      dictionary: exgState.dictWord || 'Verbetes',
      library: exgState.libraryBook ? (exgState.libraryBook.title || 'Livro aberto') : 'Estante'
    };

    menuHostEl.innerHTML = `
      <div class="exg-menu-backdrop" id="exg-menu-bg"></div>
      <div class="exg-menu-panel" style="top:${topPx}px;left:${leftPx}px;">
        <div class="exg-menu-sec">Recurso da Mesa Exegética</div>
        ${RESOURCE_TABS.map((t) => {
          const isAct = !exgState.catalogOpen && exgState.activeResource === t.id;
          return `
            <button type="button" class="exg-menu-item${isAct ? ' is-active' : ''}" data-exg-pick-res="${t.id}">
              <span>${escapeHtml(t.label)}</span>
              <span class="exg-menu-badge">${escapeHtml(hints[t.id] || '')}</span>
            </button>
          `;
        }).join('')}
      </div>
    `;

    menuHostEl.querySelector('#exg-menu-bg')?.addEventListener('click', closeDropdowns);
    menuHostEl.querySelectorAll('[data-exg-pick-res]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectPrimaryResource(btn.getAttribute('data-exg-pick-res') || 'bible');
      });
    });
  }

  function toggleResourceDropdown() {
    if (activeDropdown === 'resource') closeDropdowns();
    else openResourceDropdown();
  }

  // Dropdown 2 — Caixa 2: Layout (1/2 Painéis), Segundo Painel e Notas & Marcações
  function openWorkspaceDropdown() {
    if (!menuHostEl) return;
    activeDropdown = 'workspace';
    syncUnifiedTopbar();

    const topPx = getMenuAnchorTop();
    const secRect = document.getElementById('btn-ws-top-secondary')?.getBoundingClientRect();
    const leftStyle = secRect && window.innerWidth > 540
      ? `left:${Math.max(8, Math.min(window.innerWidth - 310, Math.round(secRect.left)))}px;`
      : 'right:10px;';

    menuHostEl.innerHTML = `
      <div class="exg-menu-backdrop" id="exg-menu-bg"></div>
      <div class="exg-menu-panel" style="top:${topPx}px;${leftStyle}">
        <div class="exg-menu-sec">Disposição da Mesa</div>
        <button type="button" class="exg-menu-item${!exgState.splitEnabled ? ' is-active' : ''}" id="exg-ws-1pane">
          <span>1 Painel (Tela cheia)</span>
          <span class="exg-menu-badge">${!exgState.splitEnabled ? '&#10003;' : ''}</span>
        </button>
        <button type="button" class="exg-menu-item${exgState.splitEnabled ? ' is-active' : ''}" id="exg-ws-2panes">
          <span>2 Painéis simultâneos</span>
          <span class="exg-menu-badge">${exgState.splitEnabled ? '&#10003;' : ''}</span>
        </button>

        ${exgState.splitEnabled ? `
          <div class="exg-menu-sep"></div>
          <div class="exg-menu-sec">Segundo Painel</div>
          <div class="exg-menu-chips">
            ${RESOURCE_TABS.filter((t) => t.id !== exgState.activeResource).map((t) => `
              <button type="button" class="vs-chip-btn${exgState.secondaryResource === t.id ? ' is-active' : ''}" data-exg-pick-sec="${t.id}">
                ${escapeHtml(t.label)}
              </button>
            `).join('')}
          </div>
        ` : ''}

        <div class="exg-menu-sep"></div>
        <div class="exg-menu-sec">Anotações Isoladas</div>
        <button type="button" class="exg-menu-item${exgState.notesOpen ? ' is-active' : ''}" id="exg-ws-notes">
          <span>Painel Notas &amp; Marcações</span>
          <span class="exg-menu-badge">${exgState.notesOpen ? 'Aberto' : 'Abrir'}</span>
        </button>
      </div>
    `;

    menuHostEl.querySelector('#exg-menu-bg')?.addEventListener('click', closeDropdowns);
    menuHostEl.querySelector('#exg-ws-1pane')?.addEventListener('click', () => {
      closeDropdowns();
      setSplitEnabled(false);
    });
    menuHostEl.querySelector('#exg-ws-2panes')?.addEventListener('click', () => {
      closeDropdowns();
      setSplitEnabled(true);
    });
    menuHostEl.querySelectorAll('[data-exg-pick-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextSec = btn.getAttribute('data-exg-pick-sec') || 'commentary';
        closeDropdowns();
        if (nextSec !== exgState.secondaryResource) {
          exgState.secondaryResource = nextSec;
          saveMem();
          renderTopTabs();
          mountSecondaryReplica();
        }
      });
    });
    menuHostEl.querySelector('#exg-ws-notes')?.addEventListener('click', () => {
      closeDropdowns();
      setNotesOpen(!exgState.notesOpen);
    });
  }

  function toggleWorkspaceDropdown() {
    if (activeDropdown === 'workspace') closeDropdowns();
    else openWorkspaceDropdown();
  }

  // Dropdown 3 — Botão ⋮: Catálogo & Etiquetas + Opções + Ajuda
  function openMoreMenu() {
    if (!menuHostEl) return;
    activeDropdown = 'more';
    btnMenu?.classList.add('is-active');
    syncUnifiedTopbar();

    const topPx = getMenuAnchorTop();
    const bCount = store.getBibles().length;
    const cCount = store.getCommentaries().length;
    const dCount = store.getDictionaries().length;

    menuHostEl.innerHTML = `
      <div class="exg-menu-backdrop" id="exg-menu-bg"></div>
      <div class="exg-menu-panel" style="top:${topPx}px;right:10px;">
        <div class="exg-menu-sec">Catálogo &amp; Etiquetas</div>
        <button type="button" class="exg-menu-item${exgState.catalogOpen && exgState.catalogTab === 'bibles' ? ' is-active' : ''}" data-exg-menu-cat="bibles">
          <span>Bíblias (Transliteração e recursos)</span>
          <span class="exg-menu-badge">${bCount}</span>
        </button>
        <button type="button" class="exg-menu-item${exgState.catalogOpen && exgState.catalogTab === 'commentaries' ? ' is-active' : ''}" data-exg-menu-cat="commentaries">
          <span>Comentários</span>
          <span class="exg-menu-badge">${cCount}</span>
        </button>
        <button type="button" class="exg-menu-item${exgState.catalogOpen && exgState.catalogTab === 'dictionaries' ? ' is-active' : ''}" data-exg-menu-cat="dictionaries">
          <span>Dicionários &amp; Léxicos</span>
          <span class="exg-menu-badge">${dCount}</span>
        </button>

        <div class="exg-menu-sep"></div>
        <div class="exg-menu-sec">Mesa Exegética</div>
        <button type="button" class="exg-menu-item${exgState.splitEnabled ? ' is-active' : ''}" id="exg-menu-split">
          <span>Modo 2 Painéis</span>
          <span class="exg-menu-badge">${exgState.splitEnabled ? '&#10003;' : ''}</span>
        </button>
        <button type="button" class="exg-menu-item${exgState.notesOpen ? ' is-active' : ''}" id="exg-menu-notes">
          <span>Painel Notas &amp; Marcações</span>
          <span class="exg-menu-badge">${exgState.notesOpen ? '&#10003;' : ''}</span>
        </button>

        <div class="exg-menu-sep"></div>
        <div class="exg-menu-sec">Informações</div>
        <button type="button" class="exg-menu-item" id="exg-menu-help">
          <span>Ajuda da Exegese</span>
          <span class="exg-menu-badge">?</span>
        </button>
      </div>
    `;

    menuHostEl.querySelector('#exg-menu-bg')?.addEventListener('click', closeDropdowns);

    menuHostEl.querySelectorAll('[data-exg-menu-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetTab = btn.getAttribute('data-exg-menu-cat') || 'bibles';
        closeDropdowns();
        exgState.catalogTab = targetTab;
        saveMem();
        setCatalogOpen(true);
      });
    });

    menuHostEl.querySelector('#exg-menu-split')?.addEventListener('click', () => {
      closeDropdowns();
      setSplitEnabled(!exgState.splitEnabled);
    });

    menuHostEl.querySelector('#exg-menu-notes')?.addEventListener('click', () => {
      closeDropdowns();
      setNotesOpen(!exgState.notesOpen);
    });

    menuHostEl.querySelector('#exg-menu-help')?.addEventListener('click', () => {
      closeDropdowns();
      openFeatureHelpPopup('exegesis_catalog');
    });
  }

  function toggleMoreMenu() {
    if (activeDropdown === 'more') closeDropdowns();
    else openMoreMenu();
  }

  function updateSubtitle() {
    if (!subEl) return;
    subEl.textContent = formatReference(exgState.book, exgState.chapter, exgState.verse);
  }

  function renderTopTabs() {
    if (resTabsEl && !docked) {
      resTabsEl.innerHTML = RESOURCE_TABS.map((t) => `
        <button type="button" class="vs-chip-btn${exgState.activeResource === t.id && !exgState.catalogOpen ? ' is-active' : ''}" data-exg-res="${t.id}">
          ${escapeHtml(t.label)}
        </button>
      `).join('');

      resTabsEl.querySelectorAll('[data-exg-res]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectPrimaryResource(btn.getAttribute('data-exg-res') || 'bible');
        });
      });
    }

    btnSplit?.classList.toggle('is-active', exgState.splitEnabled);
    btnNotes?.classList.toggle('is-active', exgState.notesOpen);
    btnMenu?.classList.toggle('is-active', activeDropdown === 'more' || exgState.catalogOpen);
    updateSubtitle();
    syncUnifiedTopbar();
  }

  function buildContextSnapshot() {
    const dictMod = store.getDictionaries().find((m) => m.path === exgState.dictPath) || null;
    const cmtMod = store.getCommentaries().find((m) => m.path === exgState.commentaryPath) || null;
    return {
      activeResource: exgState.activeResource,
      book: exgState.book,
      chapter: exgState.chapter,
      verse: exgState.verse,
      modulePath: exgState.activeResource === 'bible'
        ? exgState.biblePath
        : (exgState.activeResource === 'commentary'
            ? exgState.commentaryPath
            : (exgState.activeResource === 'dictionary'
                ? exgState.dictPath
                : (exgState.libraryBook ? exgState.libraryBook.path : ''))),
      commentaryPath: exgState.commentaryPath,
      commentaryLabel: cmtMod ? (cmtMod.abbr || cmtMod.title || '') : '',
      dictPath: exgState.dictPath,
      dictLabel: dictMod ? (dictMod.abbr || dictMod.title || '') : '',
      dictWord: exgState.dictWord,
      libraryBook: exgState.libraryBook
    };
  }

  function closeVerseNotesPopup() {
    if (verseNotesPopup) {
      verseNotesPopup.remove();
      verseNotesPopup = null;
    }
  }

  function openVerseNotesPicker(verseNum, notesList) {
    closeVerseNotesPopup();
    const refLbl = formatReference(exgState.book, exgState.chapter, verseNum);
    const bd = document.createElement('div');
    bd.className = 'exg-note-backdrop';
    bd.setAttribute('data-bref-skip', '1');
    bd.innerHTML = `
      <div class="exg-note-sheet" style="max-width:460px;">
        <div class="exg-note-head">
          <h3 class="exg-note-title">Notas — ${escapeHtml(refLbl)} (${notesList.length})</h3>
          <button type="button" class="vs-chip-btn" id="exg-vnp-close">&times;</button>
        </div>
        <div class="exg-note-body">
          ${notesList.map((n, idx) => `
            <button type="button" class="exg-pk-item" data-vnp-idx="${idx}">
              <strong>${escapeHtml(n.title || 'Nota')}</strong>
              ${n.body ? `<div class="exg-mod-sub">${escapeHtml(n.body.slice(0, 110))}</div>` : ''}
            </button>
          `).join('')}
        </div>
        <div class="exg-note-foot">
          <button type="button" class="vs-chip-btn is-active" id="exg-vnp-new">+ Nova Nota neste versículo</button>
          <button type="button" class="vs-chip-btn" id="exg-vnp-cancel">Fechar</button>
        </div>
      </div>
    `;
    document.body.appendChild(bd);
    verseNotesPopup = bd;

    bd.addEventListener('click', (ev) => {
      if (ev.target === bd) closeVerseNotesPopup();
    });
    bd.querySelector('#exg-vnp-close')?.addEventListener('click', closeVerseNotesPopup);
    bd.querySelector('#exg-vnp-cancel')?.addEventListener('click', closeVerseNotesPopup);
    bd.querySelector('#exg-vnp-new')?.addEventListener('click', () => {
      closeVerseNotesPopup();
      openExegesisNoteEditor({
        initialAnchor: {
          type: 'verse',
          resourceKind: 'bible',
          book: exgState.book,
          chapter: exgState.chapter,
          verse: verseNum,
          label: refLbl
        },
        contextHints: buildContextSnapshot(),
        onSaved: () => refreshAllReplicas(),
        onDeleted: () => refreshAllReplicas(),
        onNavigateAnchor: handleNavigateAnchor,
        onToast: toast
      });
    });
    bd.querySelectorAll('[data-vnp-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const note = notesList[Number(btn.getAttribute('data-vnp-idx'))];
        closeVerseNotesPopup();
        if (note) {
          openExegesisNoteEditor({
            note,
            contextHints: buildContextSnapshot(),
            onSaved: () => refreshAllReplicas(),
            onDeleted: () => refreshAllReplicas(),
            onNavigateAnchor: handleNavigateAnchor,
            onToast: toast
          });
        }
      });
    });
  }

  function refreshAllReplicas() {
    if (destroyed) return;
    if (primaryCtrl && typeof primaryCtrl.refresh === 'function') primaryCtrl.refresh();
    if (secondaryCtrl && typeof secondaryCtrl.refresh === 'function') secondaryCtrl.refresh();
    if (notesCtrl && typeof notesCtrl.refresh === 'function') notesCtrl.refresh();
  }

  function openDictTermInsideExegesis(term) {
    if (!term) return;
    exgState.dictWord = term;
    saveMem();
    if (exgState.splitEnabled && exgState.secondaryResource === 'dictionary' && secondaryCtrl && secondaryCtrl.openTerm) {
      secondaryCtrl.openTerm(term);
      return;
    }
    if (exgState.activeResource === 'dictionary' && primaryCtrl && primaryCtrl.openTerm) {
      primaryCtrl.openTerm(term);
      return;
    }
    if (exgState.splitEnabled) {
      exgState.secondaryResource = 'dictionary';
      saveMem();
      renderTopTabs();
      mountSecondaryReplica();
    } else {
      exgState.activeResource = 'dictionary';
      saveMem();
      renderTopTabs();
      mountPrimaryReplica();
    }
  }

  function syncPassageToCommentaryInsideExegesis(book, chapter, verse) {
    exgState.book = Number(book) || exgState.book;
    exgState.chapter = Number(chapter) || exgState.chapter;
    exgState.verse = Number(verse) || 1;
    saveMem();
    if (exgState.splitEnabled) {
      exgState.secondaryResource = 'commentary';
      saveMem();
      renderTopTabs();
      mountSecondaryReplica();
    } else {
      exgState.activeResource = 'commentary';
      saveMem();
      renderTopTabs();
      mountPrimaryReplica();
    }
  }

  function navigateBibleInsideExegesis(parsed) {
    if (!parsed || !parsed.book) return;
    exgState.book = Number(parsed.book);
    exgState.chapter = Number(parsed.chapter) || 1;
    exgState.verse = Number(parsed.verse) || 1;
    saveMem();
    updateSubtitle();

    if (exgState.activeResource === 'bible' && primaryCtrl && primaryCtrl.navigateTo) {
      primaryCtrl.navigateTo(exgState.book, exgState.chapter, exgState.verse);
    } else if (exgState.splitEnabled && exgState.secondaryResource === 'bible' && secondaryCtrl && secondaryCtrl.navigateTo) {
      secondaryCtrl.navigateTo(exgState.book, exgState.chapter, exgState.verse);
    } else {
      exgState.activeResource = 'bible';
      renderTopTabs();
      mountPrimaryReplica();
    }
    if (exgState.splitEnabled && exgState.secondaryResource === 'commentary' && secondaryCtrl) {
      secondaryCtrl.refresh();
    }
  }

  async function handleNavigateAnchor(anchor) {
    if (!anchor || typeof anchor !== 'object') return;
    if (exgState.catalogOpen) setCatalogOpen(false);

    if (anchor.type === 'note_link' && anchor.linkedNoteId) {
      const targetNote = await getExegesisNoteById(anchor.linkedNoteId).catch(() => null);
      if (targetNote) {
        openExegesisNoteEditor({
          note: targetNote,
          contextHints: buildContextSnapshot(),
          onSaved: () => refreshAllReplicas(),
          onDeleted: () => refreshAllReplicas(),
          onNavigateAnchor: handleNavigateAnchor,
          onToast: toast
        });
      } else {
        toast('Nota vinculada não encontrada.');
      }
      return;
    }

    if (anchor.type === 'dictionary_term' || anchor.type === 'strong') {
      if (anchor.modulePath) exgState.dictPath = anchor.modulePath;
      openDictTermInsideExegesis(anchor.strongCode || anchor.word || '');
      return;
    }

    if (anchor.type === 'commentary') {
      if (anchor.modulePath) exgState.commentaryPath = anchor.modulePath;
      syncPassageToCommentaryInsideExegesis(
        anchor.book || exgState.book,
        anchor.chapter || exgState.chapter,
        anchor.verse || 1
      );
      return;
    }

    if (anchor.type === 'library_book') {
      const openOpts = {
        bookPath: anchor.bookPath || anchor.modulePath || '',
        bookTitle: anchor.bookTitle || anchor.moduleLabel || '',
        pageNumber: anchor.pageNumber || 1,
        chapterIndex: anchor.chapterIndex ?? -1
      };
      if (exgState.activeResource === 'library' && primaryCtrl && primaryCtrl.openBookAt) {
        primaryCtrl.openBookAt(openOpts);
      } else if (exgState.splitEnabled && exgState.secondaryResource === 'library' && secondaryCtrl && secondaryCtrl.openBookAt) {
        secondaryCtrl.openBookAt(openOpts);
      } else {
        exgState.activeResource = 'library';
        exgState.libraryBook = openOpts.bookPath
          ? {
              id: 0,
              path: openOpts.bookPath,
              title: openOpts.bookTitle,
              fileName: openOpts.bookTitle,
              format: openOpts.bookPath.toLowerCase().endsWith('.epub') ? 'epub' : 'pdf',
              currentPage: openOpts.pageNumber,
              currentChapter: Math.max(0, openOpts.chapterIndex)
            }
          : null;
        saveMem();
        renderTopTabs();
        mountPrimaryReplica();
      }
      return;
    }

    if (anchor.book > 0) {
      if (anchor.modulePath && anchor.resourceKind === 'bible') {
        exgState.biblePath = anchor.modulePath;
      }
      navigateBibleInsideExegesis({
        book: anchor.book,
        chapter: anchor.chapter || 1,
        verse: anchor.verse || 1
      });
    }
  }

  function mountResourceInto(hostEl, resourceId, { isSecondary = false } = {}) {
    if (!hostEl) return null;
    hostEl.innerHTML = '';

    const openCatTab = (catTab) => {
      exgState.catalogTab = catTab || 'bibles';
      setCatalogOpen(true);
    };

    if (resourceId === 'bible') {
      return mountExegesisBibleReplica({
        containerEl: hostEl,
        state: exgState,
        onStateChange: () => {
          saveMem();
          updateSubtitle();
          if (!isSecondary && exgState.splitEnabled && exgState.secondaryResource === 'commentary' && secondaryCtrl) {
            secondaryCtrl.refresh();
          }
          if (notesCtrl) notesCtrl.refresh();
        },
        onOpenCatalog: openCatTab,
        onOpenDictTerm: (term) => openDictTermInsideExegesis(term),
        onSyncPassageToCommentary: (b, c, v) => syncPassageToCommentaryInsideExegesis(b, c, v),
        onNotesUpdated: () => { if (notesCtrl) notesCtrl.refresh(); },
        onOpenVerseNotesList: openVerseNotesPicker,
        onToast: toast
      });
    }

    if (resourceId === 'commentary') {
      return mountExegesisCommentaryReplica({
        containerEl: hostEl,
        state: exgState,
        onStateChange: () => { saveMem(); updateSubtitle(); },
        onOpenCatalog: openCatTab,
        onNavigateBibleRef: navigateBibleInsideExegesis,
        onOpenDictTerm: (term) => openDictTermInsideExegesis(term),
        onNotesUpdated: () => { if (notesCtrl) notesCtrl.refresh(); },
        onToast: toast
      });
    }

    if (resourceId === 'dictionary') {
      return mountExegesisDictionaryReplica({
        containerEl: hostEl,
        state: exgState,
        onStateChange: () => { saveMem(); updateSubtitle(); if (notesCtrl) notesCtrl.refresh(); },
        onOpenCatalog: openCatTab,
        onNavigateBibleRef: navigateBibleInsideExegesis,
        onNotesUpdated: () => { if (notesCtrl) notesCtrl.refresh(); },
        onToast: toast
      });
    }

    return mountExegesisLibraryReplica({
      containerEl: hostEl,
      state: exgState,
      onStateChange: () => { saveMem(); updateSubtitle(); if (notesCtrl) notesCtrl.refresh(); },
      onNotesUpdated: () => { if (notesCtrl) notesCtrl.refresh(); },
      onToast: toast
    });
  }

  function mountPrimaryReplica() {
    if (primaryCtrl) {
      try { primaryCtrl.destroy(); } catch (err) { /* noop */ }
      primaryCtrl = null;
    }
    primaryCtrl = mountResourceInto(primaryPaneEl, exgState.activeResource, { isSecondary: false });
  }

  function renderSecondaryBar() {
    if (!secBarEl) return;
    secBarEl.innerHTML = `
      <div class="vs-seg-row">
        ${RESOURCE_TABS.filter((t) => t.id !== exgState.activeResource).map((t) => `
          <button type="button" class="vs-chip-btn${exgState.secondaryResource === t.id ? ' is-active' : ''}" data-exg-sec-res="${t.id}">
            ${escapeHtml(t.label)}
          </button>
        `).join('')}
      </div>
      <button type="button" class="vs-chip-btn" id="exg-sec-close" aria-label="Fechar segundo painel">&times;</button>
    `;

    secBarEl.querySelectorAll('[data-exg-sec-res]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-exg-sec-res') || 'commentary';
        if (next === exgState.secondaryResource) return;
        exgState.secondaryResource = next;
        saveMem();
        renderTopTabs();
        mountSecondaryReplica();
      });
    });

    secBarEl.querySelector('#exg-sec-close')?.addEventListener('click', () => {
      setSplitEnabled(false);
    });
  }

  function mountSecondaryReplica() {
    if (secondaryCtrl) {
      try { secondaryCtrl.destroy(); } catch (err) { /* noop */ }
      secondaryCtrl = null;
    }
    if (!exgState.splitEnabled) {
      if (secondaryPaneEl) secondaryPaneEl.style.display = 'none';
      panesStageEl?.classList.remove('is-split');
      return;
    }
    if (exgState.secondaryResource === exgState.activeResource) {
      exgState.secondaryResource = exgState.activeResource === 'bible' ? 'commentary' : 'bible';
    }
    if (secondaryPaneEl) secondaryPaneEl.style.display = 'flex';
    panesStageEl?.classList.add('is-split');
    renderSecondaryBar();
    secondaryCtrl = mountResourceInto(secHostEl, exgState.secondaryResource, { isSecondary: true });
  }

  function setSplitEnabled(enabled) {
    exgState.splitEnabled = Boolean(enabled);
    if (markupCtrl) markupCtrl.hide();
    saveMem();
    renderTopTabs();
    mountSecondaryReplica();
  }

  function setNotesOpen(open) {
    exgState.notesOpen = Boolean(open);
    if (!notesDrawerEl) return;
    if (exgState.notesOpen) {
      notesDrawerEl.style.display = 'flex';
      if (!notesCtrl) {
        notesCtrl = mountExegesisNotesPanel({
          containerEl: notesDrawerEl,
          getContext: buildContextSnapshot,
          onNavigateAnchor: handleNavigateAnchor,
          onMarksChanged: () => refreshAllReplicas(),
          onNotesChanged: () => refreshAllReplicas(),
          onClose: () => setNotesOpen(false),
          onToast: toast
        });
      } else {
        notesCtrl.refresh();
      }
    } else {
      notesDrawerEl.style.display = 'none';
    }
    renderTopTabs();
  }

  function destroyCatalogView() {
    if (typeof catalogCleanup === 'function') {
      try { catalogCleanup(); } catch (err) { /* noop */ }
      catalogCleanup = null;
    }
    if (catalogHostEl) catalogHostEl.innerHTML = '';
  }

  function setCatalogOpen(open) {
    exgState.catalogOpen = Boolean(open);
    if (!catalogLayerEl) return;
    if (exgState.catalogOpen) {
      if (markupCtrl) markupCtrl.hide();
      catalogLayerEl.style.display = 'flex';
      destroyCatalogView();
      catalogCleanup = renderExegesisCatalogView(catalogHostEl, {
        initialTab: exgState.catalogTab,
        openLabelPrefix: 'Usar na Exegese:',
        onTabChange: (nextTab) => {
          exgState.catalogTab = nextTab;
          saveMem();
        },
        onOpenBible: (biblePath) => {
          if (!biblePath) return;
          exgState.biblePath = biblePath;
          exgState.activeResource = 'bible';
          saveMem();
          setCatalogOpen(false);
          mountPrimaryReplica();
          toast('Bíblia aberta na réplica da Exegese (tela padrão preservada).');
        },
        onOpenCommentary: (cmtPath) => {
          if (!cmtPath) return;
          exgState.commentaryPath = cmtPath;
          exgState.activeResource = 'commentary';
          saveMem();
          setCatalogOpen(false);
          mountPrimaryReplica();
          toast('Comentário aberto na réplica da Exegese (tela padrão preservada).');
        },
        onOpenDictionary: (dictPath) => {
          if (!dictPath) return;
          exgState.dictPath = dictPath;
          exgState.activeResource = 'dictionary';
          saveMem();
          setCatalogOpen(false);
          mountPrimaryReplica();
          toast('Dicionário aberto na réplica da Exegese (tela padrão preservada).');
        }
      });
    } else {
      catalogLayerEl.style.display = 'none';
      destroyCatalogView();
    }
    renderTopTabs();
  }

  // Motor global das 4 camadas simultâneas + seletor tátil próprio restrito ao palco da Exegese
  markupCtrl = createExegesisMarkupController({
    scopeEl: panesStageEl,
    onMarksChanged: () => refreshAllReplicas(),
    onLookupTerm: (term) => openDictTermInsideExegesis(term),
    onCreateNoteFromSelection: (sel) => {
      const anc = buildAnchorFromSelection(sel);
      openExegesisNoteEditor({
        initialAnchor: anc,
        contextHints: buildContextSnapshot(),
        onSaved: () => refreshAllReplicas(),
        onDeleted: () => refreshAllReplicas(),
        onNavigateAnchor: handleNavigateAnchor,
        onToast: toast
      });
    },
    onToast: toast
  });

  const unsubSources = eventBus.on(EVENTS.SOURCES_UPDATED, () => {
    if (destroyed) return;
    if (exgState.catalogOpen) setCatalogOpen(true);
    refreshAllReplicas();
  });

  const unsubAnnotations = onExegesisAnnotationsChanged(() => {
    if (destroyed) return;
    if (notesCtrl && exgState.notesOpen) notesCtrl.refresh();
  });

  const onKeyDown = (ev) => {
    if (ev.key !== 'Escape') return;
    if (activeDropdown) {
      closeDropdowns();
      return;
    }
    if (verseNotesPopup) {
      closeVerseNotesPopup();
      return;
    }
    if (exgState.catalogOpen) {
      setCatalogOpen(false);
      return;
    }
    if (!docked) closeModal();
  };

  function closeModal() {
    if (destroyed) return;
    destroyed = true;
    closeDropdowns();
    closeFeatureHelpPopup();
    closeVerseNotesPopup();
    saveMem();
    if (docked) clearWorkspaceTopbarOwner('exegesis');
    if (markupCtrl) {
      try { markupCtrl.destroy(); } catch (err) { /* noop */ }
      markupCtrl = null;
    }
    if (primaryCtrl) {
      try { primaryCtrl.destroy(); } catch (err) { /* noop */ }
      primaryCtrl = null;
    }
    if (secondaryCtrl) {
      try { secondaryCtrl.destroy(); } catch (err) { /* noop */ }
      secondaryCtrl = null;
    }
    if (notesCtrl) {
      try { notesCtrl.destroy(); } catch (err) { /* noop */ }
      notesCtrl = null;
    }
    destroyCatalogView();
    if (typeof unsubSources === 'function') unsubSources();
    if (typeof unsubAnnotations === 'function') unsubAnnotations();
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
    if (activeExegesisClose === closeModal) activeExegesisClose = null;
  }

  activeExegesisClose = closeModal;
  window.addEventListener('keydown', onKeyDown);

  overlay.querySelector('#exg-btn-close')?.addEventListener('click', closeModal);
  btnSplit?.addEventListener('click', () => {
    closeDropdowns();
    setSplitEnabled(!exgState.splitEnabled);
  });
  btnNotes?.addEventListener('click', () => {
    closeDropdowns();
    setNotesOpen(!exgState.notesOpen);
  });
  btnMenu?.addEventListener('click', () => {
    toggleMoreMenu();
  });
  overlay.querySelector('#exg-cat-layer-close')?.addEventListener('click', () => setCatalogOpen(false));

  renderTopTabs();
  mountPrimaryReplica();
  if (exgState.splitEnabled) mountSecondaryReplica();
}

// FIM exegesis-modal.js

/**
 * Mesa de Trabalho Exegética (Texto Original em três aplicações + Notas + Estudo).
 * - 1ª caixa da barra superior: seleciona entre as aplicações da Exegese (Texto
 *   Original, Frase e Discurso, Variantes e Versões, Notas e Estudo).
 * - Bíblia, Comentário, Dicionário e Biblioteca NÃO têm cópia/réplica aqui (pedido
 *   do Fabio, 17/12/2026): os recursos originais fora da Exegese ficam intactos.
 */

import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import { getBookName, formatReference } from '../core/canon.js';
import {
  getWorkspaceState,
  patchWorkspaceState
} from '../core/workspace-state.js';
import {
  setWorkspaceTopbarConfig,
  clearWorkspaceTopbarOwner,
  getWorkspaceTopbarAnchorTop
} from '../core/workspace-topbar-bridge.js';
import { refreshWorkspaceTabSubtitle } from '../core/app-tabs-bridge.js';
import {
  getExegesisNoteById,
  deleteExegesisNote,
  onExegesisAnnotationsChanged
} from '../formats/exegesis-annotations-store.js';
import {
  getOpenNoteId,
  setOpenNoteId
} from '../formats/verse-user-data.js';
import {
  createExegesisMarkupController,
  renderExegesisMarkupMenuSection,
  getPenMarkupState
} from './exegesis-markup-engine.js';
import {
  openExegesisNoteEditor,
  mountExegesisNotesPanel
} from './exegesis-notes-panel.js';
import { mountMaculaVersePanel } from './macula-verse-panel.js';
import { mountExegesisNotesApp } from './exegesis-notes-app.js';
import { mountExegesisStudyEditor } from './exegesis-study-editor.js';
import { openLocationPickerModal } from './nav-modal.js';
import {
  registerOverflowAreaProvider,
  unregisterOverflowAreaProvider
} from './shell-menus.js';
import { openDictionaryPopup } from './resource-popups.js';

const EXEGESIS_LOCAL_MEM_KEY = 'estudo_biblico_exegesis_mem_v3';
const LOCAL_SIMPLE_NOTES_KEY = 'estudo_biblico_exegesis_simple_notes_v1';
const VALID_RESOURCES = new Set(['macula', 'frase-discurso', 'variantes-versoes', 'notes', 'study']);
// Design 1 (16/12/2026): Texto Original dividido em três aplicações.
const MAC_APP_BY_RESOURCE = { macula: 'palavra', 'frase-discurso': 'frase', 'variantes-versoes': 'variantes' };
const MAC_RESOURCE_BY_APP = { palavra: 'macula', frase: 'frase-discurso', variantes: 'variantes-versoes' };
function isMacAppResource(resId) { return Object.prototype.hasOwnProperty.call(MAC_APP_BY_RESOURCE, resId); }

const SHORT_BOOK_ABBR = [
  '',
  'Gn', 'Êx', 'Lv', 'Nm', 'Dt', 'Js', 'Jz', 'Rt', '1Sm', '2Sm',
  '1Rs', '2Rs', '1Cr', '2Cr', 'Ed', 'Ne', 'Et', 'Jó', 'Sl', 'Pv',
  'Ec', 'Ct', 'Is', 'Jr', 'Lm', 'Ez', 'Dn', 'Os', 'Jl', 'Am',
  'Ob', 'Jn', 'Mq', 'Na', 'Hc', 'Sf', 'Ag', 'Zc', 'Ml',
  'Mt', 'Mc', 'Lc', 'Jo', 'At', 'Rm', '1Co', '2Co', 'Gl', 'Ef',
  'Fp', 'Cl', '1Ts', '2Ts', '1Tm', '2Tm', 'Tt', 'Fm', 'Hb', 'Tg',
  '1Pe', '2Pe', '1Jo', '2Jo', '3Jo', 'Jd', 'Ap',
  'Tb', 'Jt', 'Sb', 'Eclo', 'Br', '1Mc', '2Mc'
];

const RESOURCE_TABS = Object.freeze([
  { id: 'macula', label: 'Texto Original' },
  { id: 'frase-discurso', label: 'Frase e Discurso' },
  { id: 'variantes-versoes', label: 'Variantes e Versões' },
  { id: 'notes', label: 'Notas' },
  { id: 'study', label: 'Estudo' }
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
  return found ? found.label : 'Texto Original';
}

function formatCompactRef(bookId, chapter, verse = 1) {
  const b = Number(bookId) || 1;
  const abbr = SHORT_BOOK_ABBR[b] || getBookName(b).slice(0, 4);
  const c = Number(chapter) || 1;
  const v = Number(verse) || 1;
  return `${abbr} ${c}:${v}`;
}

function purgeNoteFromLocalNotesCache(noteId) {
  const id = String(noteId || '').trim();
  if (!id) return;
  try {
    const raw = window.localStorage.getItem(LOCAL_SIMPLE_NOTES_KEY);
    if (!raw) return;
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return;
    const filtered = list.filter((n) => n && n.id !== id);
    window.localStorage.setItem(LOCAL_SIMPLE_NOTES_KEY, JSON.stringify(filtered));
  } catch (err) { /* noop */ }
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
  } catch (err) { /* noop */ }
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
  } catch (err) { /* noop */ }
}

function ensureExegesisV4LayoutStyles() {
  if (typeof document === 'undefined') return;
  let st = document.getElementById('exg-v4-layout-styles');
  if (!st) {
    st = document.createElement('style');
    st.id = 'exg-v4-layout-styles';
    document.head.appendChild(st);
  }
  st.textContent = `
    #exegesis-overlay .exg-header.hidden {
      display: none !important;
    }
    #exegesis-overlay .exg-reader-surface {
      user-select: text !important;
      -webkit-user-select: text !important;
    }
    #exegesis-overlay .exg-pane {
      width: 100% !important;
      height: 100% !important;
      flex: 1 1 auto !important;
      min-height: 0 !important;
      min-width: 0 !important;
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
      width: min(320px, calc(100vw - 20px));
      max-height: min(82vh, 580px);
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
    .exg-menu-item:hover {
      background: var(--bg-app, #f5f1e8);
    }
    .exg-menu-item.is-active {
      color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
    }
    .exg-menu-badge {
      font-size: 11.8px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
      max-width: 140px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .exg-menu-item.is-active .exg-menu-badge {
      color: var(--accent, #274c77);
    }
    .exg-menu-nav-row {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px 8px;
    }
    .exg-menu-nav-btn {
      flex: 1;
      min-height: 34px;
      padding: 0 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(31, 35, 40, 0.18));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      font-family: inherit;
      font-size: 12.6px;
      font-weight: 700;
      cursor: pointer;
    }
    .exg-menu-nav-btn.is-primary {
      background: var(--accent, #274c77);
      border-color: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
    }
    .exg-vnp-card {
      padding: 10px 12px;
      border-radius: var(--v3-radius-ctrl, 8px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .exg-vnp-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
  `;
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
  ensureExegesisV4LayoutStyles();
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

  const exgState = {
    // Estado salvo de cópia removida (bible/commentary/dictionary/library) cai no Texto Original.
    activeResource: VALID_RESOURCES.has(savedMem && savedMem.activeResource)
      ? savedMem.activeResource
      : 'macula',
    catalogTab: 'bibles', // legado inerte: catálogo das cópias removido
    notesDrawerOpen: false,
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
    libraryBook: (savedMem && savedMem.libraryBook) || null,
    activeNoteId: (savedMem && savedMem.activeNoteId) || '',
    activeStudyId: (savedMem && savedMem.activeStudyId) || ''
  };

  let destroyed = false;
  let primaryCtrl = null;
  const macSharedState = { selectedTokenIdx: 0 };
  let notesDrawerCtrl = null;
  let markupCtrl = null;
  let verseNotesPopup = null;
  let activeDropdown = ''; // '' | 'primary' | 'secondary'
  let overflowMarksExpanded = true;
  let overflowTranslateExpanded = true;

  const toast = (msg) => eventBus.emit(EVENTS.TOAST, msg);

  function saveMem() {
    persistExegesisState({
      activeResource: exgState.activeResource,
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
      libraryBook: exgState.libraryBook,
      activeNoteId: exgState.activeNoteId,
      activeStudyId: exgState.activeStudyId
    });
  }

  const overlay = document.createElement('div');
  overlay.id = 'exegesis-overlay';
  overlay.className = docked ? 'exg-overlay ws-docked-overlay' : 'exg-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', docked ? 'false' : 'true');
  overlay.setAttribute('aria-label', 'Exegese');
  overlay.setAttribute('data-bref-skip', '1');

  overlay.innerHTML = `
    <div class="exg-workspace-shell" id="exg-ws-shell" style="flex:1 1 auto;min-height:0;">
      <div class="exg-panes-stage" id="exg-panes-stage">
        <section class="exg-pane" id="exg-pane-primary"></section>
      </div>
      <aside class="exg-side-drawer" id="exg-notes-drawer" style="display:none;"></aside>
    </div>

    <div id="exg-menu-host" data-bref-skip="1" data-ai-no-translate="1"></div>
  `;

  document.body.appendChild(overlay);

  const panesStageEl = overlay.querySelector('#exg-panes-stage');
  const primaryPaneEl = overlay.querySelector('#exg-pane-primary');
  const notesDrawerEl = overlay.querySelector('#exg-notes-drawer');
  const menuHostEl = overlay.querySelector('#exg-menu-host');

  function getMenuAnchorTop() {
    return docked ? getWorkspaceTopbarAnchorTop() : 56;
  }

  function closeDropdowns() {
    activeDropdown = '';
    if (menuHostEl) menuHostEl.innerHTML = '';
    syncUnifiedTopbar();
  }

  function resolveCurrentBibleMod() {
    const list = store.getBibles();
    return list.find((m) => m.path === exgState.biblePath) || store.getActiveBible() || list[0] || null;
  }

  function resolveCurrentCmtMod() {
    const list = store.getCommentaries();
    return list.find((m) => m.path === exgState.commentaryPath) || store.getActiveCommentary() || list[0] || null;
  }

  function resolveCurrentDictMod() {
    const list = store.getDictionaries();
    return list.find((m) => m.path === exgState.dictPath) || store.getActiveDictionary() || list[0] || null;
  }

  function getPrimaryBoxLabel() {
    const info = (primaryCtrl && typeof primaryCtrl.getTopbarInfo === 'function')
      ? primaryCtrl.getTopbarInfo()
      : {};
    if (isMacAppResource(exgState.activeResource)) {
      return getResourceLabel(exgState.activeResource);
    }
    if (exgState.activeResource === 'notes') {
      return info.noteTitle || 'Notas';
    }
    if (exgState.activeResource === 'study') {
      return info.studyTitle || 'Estudo';
    }
    return getResourceLabel(exgState.activeResource);
  }

  function getSecondaryBoxLabel() {
    const info = (primaryCtrl && typeof primaryCtrl.getTopbarInfo === 'function')
      ? primaryCtrl.getTopbarInfo()
      : {};
    if (isMacAppResource(exgState.activeResource)) {
      return formatCompactRef(exgState.book, exgState.chapter, exgState.verse);
    }
    if (exgState.activeResource === 'notes') {
      const n = Number(info.totalNotes) || 0;
      return n > 0 ? `Notas (${n})` : 'Notas';
    }
    if (exgState.activeResource === 'study') {
      const n = Number(info.totalStudies) || 0;
      return n > 0 ? `Estudos (${n})` : 'Estudos';
    }
    return '';
  }

  function syncUnifiedTopbar() {
    if (!docked || destroyed) return;
    const penSt = getPenMarkupState();
    const resLbl = getResourceLabel(exgState.activeResource);
    const info = (primaryCtrl && typeof primaryCtrl.getTopbarInfo === 'function')
      ? primaryCtrl.getTopbarInfo()
      : {};

    refreshWorkspaceTabSubtitle('exegesis', `${resLbl} • ${getPrimaryBoxLabel()}`);

    setWorkspaceTopbarConfig('exegesis', {
      primaryLabel: getPrimaryBoxLabel(),
      primaryTitle: `Exegese (${resLbl}) — Trocar aplicação ou navegar`,
      primaryHasCaret: true,
      primaryActive: activeDropdown === 'primary',
      onPrimaryClick: togglePrimaryDropdown,
      showPrevNext: false,
      secondaryLabel: getSecondaryBoxLabel(),
      secondaryTitle: isMacAppResource(exgState.activeResource)
        ? 'Escolher Livro, Capítulo e Versículo'
        : `Opções de ${resLbl}`,
      secondaryActive: activeDropdown === 'secondary',
      secondaryHasDot: Boolean(penSt.active),
      onSecondaryClick: handleSecondaryBoxClick,
      extraButtons: []
    });
  }

  function openNativeLocationPicker() {
    openLocationPickerModal({
      mode: 'bible',
      bibleModule: resolveCurrentBibleMod(),
      commentaryModule: resolveCurrentCmtMod(),
      currentLocation: {
        book: exgState.book,
        chapter: exgState.chapter,
        verse: exgState.verse
      },
      onSelectLocation: ({ book, chapter, verse }) => {
        exgState.book = book;
        exgState.chapter = chapter;
        exgState.verse = verse;
        saveMem();
        if (primaryCtrl && typeof primaryCtrl.navigateTo === 'function') {
          primaryCtrl.navigateTo(book, chapter, verse);
        }
        syncUnifiedTopbar();
      },
      onSelectCommentarySection: null
    });
  }

  function openPrimaryDropdown() {
    if (!menuHostEl) return;
    activeDropdown = 'primary';
    syncUnifiedTopbar();

    const topPx = getMenuAnchorTop();
    const box1Rect = document.getElementById('ws-top-box1')?.getBoundingClientRect();
    const leftPx = box1Rect
      ? Math.max(8, Math.min(window.innerWidth - 320, Math.round(box1Rect.left)))
      : 10;

    const refShort = formatCompactRef(exgState.book, exgState.chapter, exgState.verse);
    const hints = {
      macula: refShort,
      'frase-discurso': refShort,
      'variantes-versoes': refShort,
      notes: 'Bloco de Notas',
      study: 'Editor Completo'
    };

    let navSectionHtml = '';
    if (isMacAppResource(exgState.activeResource)) {
      navSectionHtml = `
        <div class="exg-menu-sec">Navegar — ${escapeHtml(getResourceLabel(exgState.activeResource))}</div>
        <div class="exg-menu-nav-row">
          <button type="button" class="exg-menu-nav-btn" id="exg-nav-prev">&lsaquo; Vers. ant.</button>
          <button type="button" class="exg-menu-nav-btn is-primary" id="exg-nav-loc">Livro / Cap. / Vers.</button>
          <button type="button" class="exg-menu-nav-btn" id="exg-nav-next">Próx. vers. &rsaquo;</button>
        </div>
        <div class="exg-menu-sep"></div>
      `;
    } else if (exgState.activeResource === 'notes') {
      navSectionHtml = `
        <div class="exg-menu-sec">Notas</div>
        <div class="exg-menu-nav-row">
          <button type="button" class="exg-menu-nav-btn" id="exg-nav-notes-list">Lista de notas</button>
          <button type="button" class="exg-menu-nav-btn is-primary" id="exg-nav-notes-new">+ Nova Nota</button>
        </div>
        <div class="exg-menu-sep"></div>
      `;
    } else if (exgState.activeResource === 'study') {
      navSectionHtml = `
        <div class="exg-menu-sec">Estudo</div>
        <div class="exg-menu-nav-row">
          <button type="button" class="exg-menu-nav-btn" id="exg-nav-study-list">Meus Estudos</button>
          <button type="button" class="exg-menu-nav-btn is-primary" id="exg-nav-study-new">+ Novo Estudo</button>
        </div>
        <div class="exg-menu-sep"></div>
      `;
    }

    menuHostEl.innerHTML = `
      <div class="exg-menu-backdrop" id="exg-menu-bg"></div>
      <div class="exg-menu-panel" style="top:${topPx}px;left:${leftPx}px;">
        ${navSectionHtml}
        <div class="exg-menu-sec">Aplicações na Exegese</div>
        ${RESOURCE_TABS.map((t) => {
          const isAct = exgState.activeResource === t.id;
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

    menuHostEl.querySelector('#exg-nav-loc')?.addEventListener('click', () => {
      closeDropdowns();
      openNativeLocationPicker();
    });
    menuHostEl.querySelector('#exg-nav-prev')?.addEventListener('click', () => {
      closeDropdowns();
      if (isMacAppResource(exgState.activeResource)) {
        const nextV = Math.max(1, (Number(exgState.verse) || 1) - 1);
        if (nextV !== exgState.verse) {
          exgState.verse = nextV;
          saveMem();
          if (primaryCtrl && typeof primaryCtrl.navigateTo === 'function') {
            primaryCtrl.navigateTo(exgState.book, exgState.chapter, exgState.verse);
          }
          syncUnifiedTopbar();
        }
      }
    });
    menuHostEl.querySelector('#exg-nav-next')?.addEventListener('click', () => {
      closeDropdowns();
      if (isMacAppResource(exgState.activeResource)) {
        exgState.verse = (Number(exgState.verse) || 1) + 1;
        saveMem();
        if (primaryCtrl && typeof primaryCtrl.navigateTo === 'function') {
          primaryCtrl.navigateTo(exgState.book, exgState.chapter, exgState.verse);
        }
        syncUnifiedTopbar();
      }
    });
    menuHostEl.querySelector('#exg-nav-notes-list')?.addEventListener('click', () => {
      closeDropdowns();
      if (primaryCtrl && primaryCtrl.toggleNotesList) primaryCtrl.toggleNotesList();
    });
    menuHostEl.querySelector('#exg-nav-notes-new')?.addEventListener('click', () => {
      closeDropdowns();
      if (primaryCtrl && primaryCtrl.createNewNote) primaryCtrl.createNewNote();
    });
    menuHostEl.querySelector('#exg-nav-study-list')?.addEventListener('click', () => {
      closeDropdowns();
      if (primaryCtrl && primaryCtrl.toggleStudiesList) primaryCtrl.toggleStudiesList();
    });
    menuHostEl.querySelector('#exg-nav-study-new')?.addEventListener('click', () => {
      closeDropdowns();
      if (primaryCtrl && primaryCtrl.createNewStudy) primaryCtrl.createNewStudy('exegetical');
    });

    menuHostEl.querySelectorAll('[data-exg-pick-res]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectPrimaryResource(btn.getAttribute('data-exg-pick-res') || 'macula');
      });
    });
  }

  function togglePrimaryDropdown() {
    if (activeDropdown === 'primary') closeDropdowns();
    else openPrimaryDropdown();
  }

  function handleSecondaryBoxClick() {

    const anchorEl = document.getElementById('btn-ws-top-secondary');

    if (isMacAppResource(exgState.activeResource)) {
      closeDropdowns();
      openNativeLocationPicker();
      return;
    }

    if (exgState.activeResource === 'notes') {
      closeDropdowns();
      if (primaryCtrl && typeof primaryCtrl.toggleNotesList === 'function') {
        primaryCtrl.toggleNotesList();
      }
      return;
    }

    if (exgState.activeResource === 'study') {
      if (activeDropdown === 'secondary') {
        closeDropdowns();
        return;
      }
      activeDropdown = 'secondary';
      syncUnifiedTopbar();
      const topPx = getMenuAnchorTop();
      menuHostEl.innerHTML = `
        <div class="exg-menu-backdrop" id="exg-menu-bg"></div>
        <div class="exg-menu-panel" style="top:${topPx}px;right:10px;">
          <div class="exg-menu-sec">Estudo</div>
          <button type="button" class="exg-menu-item" id="exg-st-list"><span>Lista de Estudos</span></button>
          <button type="button" class="exg-menu-item" id="exg-st-new"><span>+ Novo Estudo</span></button>
          <div class="exg-menu-sep"></div>
          <button type="button" class="exg-menu-item" id="exg-st-pdf"><span>Salvar em PDF / Imprimir</span></button>
        </div>
      `;
      menuHostEl.querySelector('#exg-menu-bg')?.addEventListener('click', closeDropdowns);
      menuHostEl.querySelector('#exg-st-list')?.addEventListener('click', () => {
        closeDropdowns();
        if (primaryCtrl && primaryCtrl.toggleStudiesList) primaryCtrl.toggleStudiesList();
      });
      menuHostEl.querySelector('#exg-st-new')?.addEventListener('click', () => {
        closeDropdowns();
        if (primaryCtrl && primaryCtrl.createNewStudy) primaryCtrl.createNewStudy('exegetical');
      });
      menuHostEl.querySelector('#exg-st-pdf')?.addEventListener('click', () => {
        closeDropdowns();
        if (primaryCtrl && primaryCtrl.printOrPdf) primaryCtrl.printOrPdf();
      });
    }
  }

  const exegesisOverflowProvider = (hostEl, { close, rerender }) => {
    // "Traduzir e IA" mora aqui, no menu ⋮, somente quando o recurso
    // ativo é o Texto Original (decisão do Fabio em 16/12/2026): não
    // é aba na linha de funções. As linhas abrem a gaveta de tradução
    // e as fontes instaladas no próprio painel, sem perder o estado.
    const translateGroupHtml = isMacAppResource(exgState.activeResource) ? `
      <section class="ms-ov-group">
        <button type="button" class="ms-ov-group-head" id="exg-ov-toggle-translate">
          <span>Traduzir e IA</span>
          <span class="ms-ov-group-chevron">${overflowTranslateExpanded ? '▾' : '▸'}</span>
        </button>
        ${overflowTranslateExpanded ? `
          <div class="ms-ov-group-body">
            <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" id="exg-ov-translate-pt">
              <span class="ms-ov-label">Traduzir PT-BR</span>
              <span class="ms-ov-label-muted">Abrir</span>
            </button>
            <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" id="exg-ov-installed-sources">
              <span class="ms-ov-label">Fontes instaladas</span>
              <span class="ms-ov-label-muted">Abrir</span>
            </button>
          </div>
        ` : ''}
      </section>
    ` : '';

    hostEl.innerHTML = `
      ${translateGroupHtml}
      <section class="ms-ov-group">
        <button type="button" class="ms-ov-group-head" id="exg-ov-toggle-marks">
          <span>Marcações (Caneta)</span>
          <span class="ms-ov-group-chevron">${overflowMarksExpanded ? '▾' : '▸'}</span>
        </button>
        ${overflowMarksExpanded ? '<div class="ms-ov-group-body" id="exg-ov-marks-body"></div>' : ''}
      </section>

      <section class="ms-ov-group">
        <div class="ms-ov-group-body">
          <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" id="exg-ov-notes-drawer">
            <span class="ms-ov-label">Painel de Notas Multi-Âncora</span>
            <span class="ms-ov-label-muted">${exgState.notesDrawerOpen ? 'Aberto' : 'Abrir'}</span>
          </button>
        </div>
      </section>
    `;

    hostEl.querySelector('#exg-ov-toggle-translate')?.addEventListener('click', () => {
      overflowTranslateExpanded = !overflowTranslateExpanded;
      rerender();
    });
    hostEl.querySelector('#exg-ov-translate-pt')?.addEventListener('click', () => {
      close();
      if (primaryCtrl && typeof primaryCtrl.openTranslation === 'function') {
        primaryCtrl.openTranslation();
      }
    });
    hostEl.querySelector('#exg-ov-installed-sources')?.addEventListener('click', () => {
      close();
      if (primaryCtrl && typeof primaryCtrl.openInstalledSources === 'function') {
        primaryCtrl.openInstalledSources();
      }
    });
    hostEl.querySelector('#exg-ov-toggle-marks')?.addEventListener('click', () => {
      overflowMarksExpanded = !overflowMarksExpanded;
      rerender();
    });

    if (overflowMarksExpanded) {
      const marksBody = hostEl.querySelector('#exg-ov-marks-body');
      renderExegesisMarkupMenuSection(marksBody, {
        onChanged: () => syncUnifiedTopbar()
      });
    }

    hostEl.querySelector('#exg-ov-notes-drawer')?.addEventListener('click', () => {
      close();
      setNotesDrawerOpen(!exgState.notesDrawerOpen);
    });
  };

  registerOverflowAreaProvider('exegesis', exegesisOverflowProvider);

  function selectPrimaryResource(nextRes) {
    if (!VALID_RESOURCES.has(nextRes)) return;
    closeDropdowns();
    if (nextRes === exgState.activeResource) {
      syncUnifiedTopbar();
      return;
    }
    exgState.activeResource = nextRes;
    saveMem();
    mountPrimaryApp();
    syncUnifiedTopbar();
    if (notesDrawerCtrl) notesDrawerCtrl.refresh();
  }

  function openNoteInNotesArea(noteId = '') {
    closeVerseNotesPopup();
    closeDropdowns();
    const cleanId = String(noteId || '').trim();
    if (cleanId) exgState.activeNoteId = cleanId;
    if (exgState.activeResource !== 'notes') {
      exgState.activeResource = 'notes';
      saveMem();
      mountPrimaryApp();
      syncUnifiedTopbar();
    } else {
      saveMem();
      if (primaryCtrl && typeof primaryCtrl.openNoteById === 'function' && cleanId) {
        primaryCtrl.openNoteById(cleanId);
      } else {
        refreshPrimaryApp();
      }
      syncUnifiedTopbar();
    }
  }

  async function deleteNotePermanently(noteId) {
    const cleanId = String(noteId || '').trim();
    if (!cleanId) return;
    purgeNoteFromLocalNotesCache(cleanId);
    if (getOpenNoteId() === cleanId) setOpenNoteId('');
    if (exgState.activeNoteId === cleanId) exgState.activeNoteId = '';
    await deleteExegesisNote(cleanId).catch(() => {});
    refreshPrimaryApp();
    toast('Nota apagada permanentemente.');
  }

  function closeVerseNotesPopup() {
    if (verseNotesPopup) {
      verseNotesPopup.remove();
      verseNotesPopup = null;
    }
  }

  function openVerseNotesPicker(verseNum, notesList, { customTitle = '' } = {}) {
    closeVerseNotesPopup();
    const list = Array.isArray(notesList) ? notesList.filter(Boolean) : [];
    if (!list.length) return;

    const vNum = Number(verseNum) || 0;
    const refLbl = customTitle || (vNum > 0
      ? formatReference(exgState.book, exgState.chapter, vNum)
      : 'Nota de Exegese');

    const bd = document.createElement('div');
    bd.className = 'exg-note-backdrop';
    bd.setAttribute('data-bref-skip', '1');
    bd.innerHTML = `
      <div class="exg-note-sheet" style="max-width:480px;">
        <div class="exg-note-head">
          <h3 class="exg-note-title">Notas — ${escapeHtml(refLbl)} (${list.length})</h3>
          <button type="button" class="vs-chip-btn" id="exg-vnp-close">&times;</button>
        </div>
        <div class="exg-note-body">
          ${list.map((n, idx) => `
            <div class="exg-vnp-card">
              <div>
                <strong>${escapeHtml(n.title || 'Nota')}</strong>
                ${n.body ? `<div class="exg-mod-sub" style="margin-top:3px;">${escapeHtml(n.body.slice(0, 160))}${n.body.length > 160 ? '…' : ''}</div>` : ''}
              </div>
              <div class="exg-vnp-actions">
                <button type="button" class="vs-chip-btn is-active" data-vnp-go-area="${idx}">Ir para área de Notas</button>
                <button type="button" class="vs-chip-btn" data-vnp-edit="${idx}">Editar aqui</button>
                <button type="button" class="vs-chip-btn exg-btn-danger" data-vnp-del="${idx}">Apagar nota</button>
              </div>
            </div>
          `).join('')}
        </div>
        <div class="exg-note-foot">
          ${vNum > 0 ? '<button type="button" class="vs-chip-btn is-active" id="exg-vnp-new">+ Nova Nota</button>' : '<span></span>'}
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
          verse: vNum,
          label: refLbl
        },
        contextHints: buildContextSnapshot(),
        onSaved: () => refreshPrimaryApp(),
        onDeleted: (delId) => {
          purgeNoteFromLocalNotesCache(delId);
          refreshPrimaryApp();
        },
        onNavigateAnchor: handleNavigateAnchor,
        onToast: toast
      });
    });

    bd.querySelectorAll('[data-vnp-go-area]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const note = list[Number(btn.getAttribute('data-vnp-go-area'))];
        if (note) openNoteInNotesArea(note.id);
      });
    });

    bd.querySelectorAll('[data-vnp-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const note = list[Number(btn.getAttribute('data-vnp-edit'))];
        closeVerseNotesPopup();
        if (note) {
          openExegesisNoteEditor({
            note,
            contextHints: buildContextSnapshot(),
            onSaved: () => refreshPrimaryApp(),
            onDeleted: (delId) => {
              purgeNoteFromLocalNotesCache(delId);
              refreshPrimaryApp();
            },
            onNavigateAnchor: handleNavigateAnchor,
            onToast: toast
          });
        }
      });
    });

    bd.querySelectorAll('[data-vnp-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const note = list[Number(btn.getAttribute('data-vnp-del'))];
        if (!note) return;
        if (!window.confirm(`Apagar permanentemente a nota "${note.title || 'Nota'}"?`)) return;
        closeVerseNotesPopup();
        await deleteNotePermanently(note.id);
      });
    });
  }

  function buildContextSnapshot() {
    const dictMod = resolveCurrentDictMod();
    const cmtMod = resolveCurrentCmtMod();
    return {
      activeResource: exgState.activeResource,
      book: exgState.book,
      chapter: exgState.chapter,
      verse: exgState.verse,
      modulePath: exgState.biblePath,
      commentaryPath: exgState.commentaryPath,
      commentaryLabel: cmtMod ? (cmtMod.abbr || cmtMod.title || '') : '',
      dictPath: exgState.dictPath,
      dictLabel: dictMod ? (dictMod.abbr || dictMod.title || '') : '',
      dictWord: exgState.dictWord,
      libraryBook: exgState.libraryBook
    };
  }

  function refreshPrimaryApp() {
    if (destroyed) return;
    if (primaryCtrl && typeof primaryCtrl.refresh === 'function') primaryCtrl.refresh();
    if (notesDrawerCtrl && exgState.notesDrawerOpen) notesDrawerCtrl.refresh();
  }

  async function handleNavigateAnchor(anchor) {
    if (!anchor || typeof anchor !== 'object') return;

    if (anchor.type === 'note_link' && anchor.linkedNoteId) {
      const targetNote = await getExegesisNoteById(anchor.linkedNoteId).catch(() => null);
      if (targetNote) {
        openVerseNotesPicker(0, [targetNote], { customTitle: targetNote.title || 'Nota vinculada' });
      } else {
        toast('Nota vinculada não encontrada.');
      }
      return;
    }

    // Âncoras das cópias removidas: sem destino morto. Termo abre o Dicionário
    // original em popup; passagem abre no Texto Original; livro orienta à
    // Biblioteca original (a nota e a âncora ficam preservadas).
    if (anchor.type === 'dictionary_term' || anchor.type === 'strong') {
      openDictionaryPopup({ term: anchor.strongCode || anchor.word || '', onToast: toast });
      return;
    }

    if (anchor.type === 'library_book') {
      toast('Este livro abre na Biblioteca (fora da Exegese). A nota continua guardada.');
      return;
    }

    if (anchor.book > 0) {
      exgState.book = Number(anchor.book);
      exgState.chapter = Number(anchor.chapter) || 1;
      exgState.verse = Number(anchor.verse) || 1;
      if (!isMacAppResource(exgState.activeResource)) exgState.activeResource = 'macula';
      saveMem();
      mountPrimaryApp();
      syncUnifiedTopbar();
    }
  }

  function mountPrimaryApp() {
    if (primaryCtrl) {
      try { primaryCtrl.destroy(); } catch (err) { /* noop */ }
      primaryCtrl = null;
    }
    primaryPaneEl.innerHTML = '';

    const resId = exgState.activeResource;

    if (isMacAppResource(resId)) {
      primaryCtrl = mountMaculaVersePanel({
        containerEl: primaryPaneEl,
        book: exgState.book,
        chapter: exgState.chapter,
        verse: exgState.verse,
        initialApp: MAC_APP_BY_RESOURCE[resId],
        initialTab: 'interlinear',
        initialSourceId: 'clear_bible',
        sharedState: macSharedState,
        onSwitchApp: (appId) => {
          const nextRes = MAC_RESOURCE_BY_APP[appId];
          if (nextRes) selectPrimaryResource(nextRes);
        },
        onLookupDictionary: (term, opts) => openDictionaryPopup({
          term,
          moduleHint: (opts && opts.moduleHint) || '',
          onToast: toast
        }),
        onNavigateVerse: (parsed) => {
          if (parsed && parsed.book) {
            exgState.book = Number(parsed.book) || exgState.book;
            exgState.chapter = Number(parsed.chapter) || 1;
            exgState.verse = Number(parsed.verse) || 1;
            saveMem();
            if (primaryCtrl && typeof primaryCtrl.navigateTo === 'function') {
              primaryCtrl.navigateTo(exgState.book, exgState.chapter, exgState.verse);
            }
            syncUnifiedTopbar();
          }
        },
        onAskAiWithGrounding: (prompt) => {
          window.dispatchEvent(new CustomEvent('app:open-gemini-with-prompt', { detail: { prompt } }));
        },
        onOpenInboxSetup: () => {
          window.dispatchEvent(new CustomEvent('app:open-download-inbox', { detail: {} }));
        }
      });
      return;
    }

    if (resId === 'notes') {
      primaryCtrl = mountExegesisNotesApp({
        containerEl: primaryPaneEl,
        state: exgState,
        onStateChange: (patch) => {
          if (patch && patch.activeNoteId !== undefined) exgState.activeNoteId = patch.activeNoteId;
          saveMem();
          syncUnifiedTopbar();
        },
        onNotesUpdated: () => {
          if (notesDrawerCtrl && exgState.notesDrawerOpen) notesDrawerCtrl.refresh();
        },
        onToast: toast
      });
      return;
    }

    if (resId === 'study') {
      primaryCtrl = mountExegesisStudyEditor({
        containerEl: primaryPaneEl,
        state: exgState,
        onStateChange: (patch) => {
          if (patch && patch.activeStudyId) exgState.activeStudyId = patch.activeStudyId;
          saveMem();
          syncUnifiedTopbar();
        },
        onToast: toast
      });
      return;
    }

    // Recurso desconhecido/legado: nunca tela morta.
    exgState.activeResource = 'macula';
    mountPrimaryApp();
  }

  function setNotesDrawerOpen(open) {
    exgState.notesDrawerOpen = Boolean(open);
    if (!notesDrawerEl) return;
    if (exgState.notesDrawerOpen) {
      notesDrawerEl.style.display = 'flex';
      if (!notesDrawerCtrl) {
        notesDrawerCtrl = mountExegesisNotesPanel({
          containerEl: notesDrawerEl,
          getContext: buildContextSnapshot,
          onNavigateAnchor: handleNavigateAnchor,
          onMarksChanged: () => refreshPrimaryApp(),
          onNotesChanged: () => refreshPrimaryApp(),
          onClose: () => setNotesDrawerOpen(false),
          onToast: toast
        });
      } else {
        notesDrawerCtrl.refresh();
      }
    } else {
      notesDrawerEl.style.display = 'none';
    }
    syncUnifiedTopbar();
  }

  markupCtrl = createExegesisMarkupController({
    scopeEl: panesStageEl,
    onMarksChanged: () => refreshPrimaryApp(),
    onToast: toast
  });

  const unsubSources = eventBus.on(EVENTS.SOURCES_UPDATED, () => {
    if (destroyed) return;
    refreshPrimaryApp();
    syncUnifiedTopbar();
  });

  const unsubPrefs = eventBus.on(EVENTS.PREFS_CHANGED, () => {
    if (destroyed) return;
    syncUnifiedTopbar();
  });

  const unsubAnnotations = onExegesisAnnotationsChanged((detail) => {
    if (destroyed) return;
    if (detail && detail.kind === 'notes' && detail.deletedId) {
      purgeNoteFromLocalNotesCache(detail.deletedId);
    }
    if (notesDrawerCtrl && exgState.notesDrawerOpen) notesDrawerCtrl.refresh();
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
    if (!docked) closeModal();
  };

  function closeModal() {
    if (destroyed) return;
    destroyed = true;
    closeDropdowns();
    closeVerseNotesPopup();
    saveMem();
    unregisterOverflowAreaProvider('exegesis', exegesisOverflowProvider);
    if (docked) clearWorkspaceTopbarOwner('exegesis');
    if (markupCtrl) {
      try { markupCtrl.destroy(); } catch (err) { /* noop */ }
      markupCtrl = null;
    }
    if (primaryCtrl) {
      try { primaryCtrl.destroy(); } catch (err) { /* noop */ }
      primaryCtrl = null;
    }
    if (notesDrawerCtrl) {
      try { notesDrawerCtrl.destroy(); } catch (err) { /* noop */ }
      notesDrawerCtrl = null;
    }
    if (typeof unsubSources === 'function') unsubSources();
    if (typeof unsubPrefs === 'function') unsubPrefs();
    if (typeof unsubAnnotations === 'function') unsubAnnotations();
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
    if (activeExegesisClose === closeModal) activeExegesisClose = null;
  }

  activeExegesisClose = closeModal;
  window.addEventListener('keydown', onKeyDown);

  mountPrimaryApp();
  syncUnifiedTopbar();
}

// FIM exegesis-modal.js

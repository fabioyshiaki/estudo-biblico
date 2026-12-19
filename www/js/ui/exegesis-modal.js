/**
 * Mesa de Trabalho Exegética.
 * - 1ª caixa da barra superior: seleciona entre as aplicações da Exegese
 *   (Texto Original, Fontes Originais, Renderizações, Frase e Discurso,
 *   Variantes e Versões, Referências, Notas e Estudo). Fontes Originais
 *   (fontes interlineares no original), Renderizações (como traduções em
 *   português renderizam o lexema) e Referências (ranking/conexões do
 *   versículo) são aplicações próprias desde 18/12/2026 (pedido do
 *   Fabio), fora do Texto Original e sem popup, compartilhando
 *   versículo/palavra com as demais.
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
import { mountXrefPanel } from './xref-modal.js';
import { mountExegesisConstructionsView } from './exegesis-constructions-view.js';
import { mountExegesisConnectivesView } from './exegesis-connectives-view.js';
import { mountExegesisSyntaxPunctuationView } from './exegesis-syntax-punctuation-view.js';
import { mountExegesisVariantsImpactView } from './exegesis-variants-impact-view.js';
import { mountExegesisReadingHistoryView } from './exegesis-reading-history-view.js';
import { mountExegesisManuscriptReaderView } from './exegesis-manuscript-reader-view.js';
import { mountExegesisWordBiographyView } from './exegesis-word-biography-view.js';
import { mountExegesisTranslationQuestionsView } from './exegesis-translation-questions-view.js';
import { mountExegesisNotesApp } from './exegesis-notes-app.js';
import { mountExegesisStudyEditor } from './exegesis-study-editor.js';
import { mountExegesisStylusCanvas } from './exegesis-stylus-canvas.js';
import { mountExegesisWordplayView } from './exegesis-wordplay-view.js';
import { mountExegesisVerbalAspectView } from './exegesis-verbal-aspect-view.js';
import { mountExegesisOtLxxNtView } from './exegesis-ot-lxx-nt-view.js';
import { mountExegesisTranslatorProfileView } from './exegesis-translator-profile-view.js';
import { mountExegesisPassageDossierView } from './exegesis-passage-dossier-view.js';
import { openLocationPickerModal } from './nav-modal.js';
import { registerMenuCloser } from './menu-coordinator.js';
import {
  registerOverflowAreaProvider,
  unregisterOverflowAreaProvider
} from './shell-menus.js';
// Sem popup (17/12/2026): abertura roteada pela regra do painel
// (app-tabs-bridge.js + global-split-screen.js).
function openBibleResource(detail = {}) {
  window.dispatchEvent(new CustomEvent('app:open-bible', { detail }));
}
function openCommentaryResource(detail = {}) {
  window.dispatchEvent(new CustomEvent('app:open-commentary', { detail }));
}
function openDictionaryResource(detail = {}) {
  window.dispatchEvent(new CustomEvent('app:open-dictionary', { detail }));
}

const EXEGESIS_LOCAL_MEM_KEY = 'estudo_biblico_exegesis_mem_v3';
const LOCAL_SIMPLE_NOTES_KEY = 'estudo_biblico_exegesis_simple_notes_v1';
const VALID_RESOURCES = new Set([
  'macula', 'fontes-originais', 'renderizacoes',
  'frase-discurso', 'construcoes-gramaticais', 'conectivos', 'sintaxe-pontuacao', 'variantes-impacto', 'historia-leitura', 'leitor-manuscrito', 'biografia-palavra', 'perguntas-traducao',
  'variantes-versoes', 'referencias', 'notes', 'study', 'lousa-caneta', 'raizes-jogos', 'tempos-aspecto', 'at-lxx-nt', 'perfil-traducao', 'dossie-passagem'
]);
// Design 1 (16/12/2026): Texto Original dividido em aplicações;
// 18/12/2026: Fontes Originais e Renderizações saem de dentro do
// Texto Original e viram aplicações próprias (mesmo painel, mesmo
// estado de versículo/palavra, dado nenhum duplicado).
const MAC_APP_BY_RESOURCE = {
  macula: 'palavra',
  'fontes-originais': 'fontes-originais',
  renderizacoes: 'renderizacoes',
  'frase-discurso': 'frase',
  'variantes-versoes': 'variantes'
};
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
  { id: 'fontes-originais', label: 'Fontes Originais' },
  { id: 'renderizacoes', label: 'Renderizações' },
  { id: 'frase-discurso', label: 'Frase e Discurso' },
  { id: 'construcoes-gramaticais', label: 'Construções Gramaticais' },
  { id: 'conectivos', label: 'Conectivos' },
  { id: 'sintaxe-pontuacao', label: 'Sintaxe e Pontuação' },
  { id: 'variantes-impacto', label: 'Variantes e Impacto' },
  { id: 'historia-leitura', label: 'História da Leitura' },
  { id: 'leitor-manuscrito', label: 'Leitor de Manuscrito' },
  { id: 'biografia-palavra', label: 'Biografia da Palavra' },
  { id: 'perguntas-traducao', label: 'Perguntas de Tradução' },
  { id: 'variantes-versoes', label: 'Variantes e Versões' },
  { id: 'referencias', label: 'Referências' },
  { id: 'notes', label: 'Notas' },
  { id: 'study', label: 'Editor de Texto' },
  { id: 'lousa-caneta', label: 'Lousa Caneta' },
  { id: 'raizes-jogos', label: 'Raízes e Jogos' },
  { id: 'tempos-aspecto', label: 'Tempos e Aspecto' },
  { id: 'at-lxx-nt', label: 'AT × LXX × NT' },
  { id: 'perfil-traducao', label: 'Perfil da Tradução' },
  { id: 'dossie-passagem', label: 'Dossiê da Passagem' }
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
      padding: 10px 14px 4px;
      font-size: 12px;
      font-weight: 700;
      color: var(--text-muted, #5a616a);
    }
    .exg-menu-search { padding: 8px 12px 4px; position: sticky; top: 0;
      background: var(--bg-elevated, var(--bg-surface, #fbf9f4)); z-index: 1; }
    .exg-menu-search input { width: 100%; box-sizing: border-box; min-height: 44px;
      border: 1px solid var(--border, rgba(31,35,40,.18)); border-radius: 999px;
      padding: 8px 14px; font: inherit; font-size: 14px;
      background: var(--bg-app, #f5f1e8); color: var(--text-main, #1f2328); }
    .exg-menu-empty { padding: 14px; color: var(--text-muted, #5a616a); font-size: 13px; }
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
  restoreMemory = false,
  // Abertura direta numa passagem (ex.: etiqueta Referências do
  // leitor): aplicação e versículo pedidos vencem a memória salva.
  book = 0,
  chapter = 0,
  verse = 0,
  xrefsPayload = null,
  // Pré-voo de abertura visita as aplicações só para verificar:
  // não grava memória nenhuma, para não trocar a aplicação/passagem
  // que o Fabio deixou salva.
  transient = false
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
    // Aplicação pedida na abertura (initialTab) vence a salva — antes
    // ela era ignorada e toda abertura caía na memória/Texto Original.
    activeResource: VALID_RESOURCES.has(initialTab)
      ? initialTab
      : (VALID_RESOURCES.has(savedMem && savedMem.activeResource)
        ? savedMem.activeResource
        : 'macula'),
    catalogTab: 'bibles', // legado inerte: catálogo das cópias removido
    notesDrawerOpen: false,
    book: Number(book) || Number(savedMem && savedMem.book) || Number(globalSt.book) || 1,
    chapter: Number(chapter) || Number(savedMem && savedMem.chapter) || Number(globalSt.chapter) || 1,
    verse: Number(verse) || Number(savedMem && savedMem.verse) || Number(globalSt.verse) || 1,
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
  const macSharedState = { selectedTokenIdx: 0, selectedToken: null };
  // Lista de referências trazida pelo leitor (evita reler o módulo);
  // só vale para a passagem dela — trocou o versículo, o painel lê
  // do serviço de referências como sempre.
  const pendingXrefs = (xrefsPayload && Array.isArray(xrefsPayload.xrefsList))
    ? xrefsPayload
    : null;
  let notesDrawerCtrl = null;
  let markupCtrl = null;
  let verseNotesPopup = null;
  let activeDropdown = ''; // '' | 'primary' | 'secondary'
  let overflowMarksExpanded = true;
  let overflowTranslateExpanded = true;

  const toast = (msg) => eventBus.emit(EVENTS.TOAST, msg);

  function saveMem() {
    if (transient) return;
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
  overlay.setAttribute('aria-label', 'Estudo');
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

  // Menu da 2ª caixa (Notas/Estudo) ancorado à própria caixa: borda
  // esquerda alinhada à dela e largura igual à dela, como o menu da
  // 1ª caixa. Antes era right:10px com largura fixa de 320px, então
  // o menu colava na borda da tela, deslocado da caixa que o abre
  // (apontado pelo Fabio em 17/12/2026). Largura mínima só para o
  // conteúdo caber em tela estreita, sem vazar da tela.
  function getSecondaryMenuStyle() {
    const topPx = getMenuAnchorTop();
    const rect = document.getElementById('btn-ws-top-secondary')?.getBoundingClientRect();
    if (!rect) return `top:${topPx}px;right:10px;`;
    const widthPx = Math.round(Math.min(
      Math.max(rect.width, 240),
      Math.max(200, window.innerWidth - 20)
    ));
    const leftPx = Math.max(10, Math.min(
      Math.round(rect.left),
      window.innerWidth - widthPx - 10
    ));
    return `top:${topPx}px;left:${leftPx}px;width:${widthPx}px;`;
  }

  function closeDropdowns() {
    activeDropdown = '';
    if (menuHostEl) menuHostEl.innerHTML = '';
    syncUnifiedTopbar();
  }

  // Menu único no aplicativo inteiro: abrir outro menu fecha este
  // (e abrir este fecha os outros), sem estado fantasma.
  registerMenuCloser('exegesis', closeDropdowns, () => menuHostEl, { pruneWhenDisconnected: true });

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
      return info.studyTitle || 'Editor de Texto';
    }
    return getResourceLabel(exgState.activeResource);
  }

  function getSecondaryBoxLabel() {
    const info = (primaryCtrl && typeof primaryCtrl.getTopbarInfo === 'function')
      ? primaryCtrl.getTopbarInfo()
      : {};
    if (isMacAppResource(exgState.activeResource) || exgState.activeResource === 'referencias'
      || (exgState.activeResource === 'construcoes-gramaticais' || exgState.activeResource === 'conectivos' || exgState.activeResource === 'sintaxe-pontuacao' || exgState.activeResource === 'variantes-impacto' || exgState.activeResource === 'historia-leitura' || exgState.activeResource === 'leitor-manuscrito' || exgState.activeResource === 'biografia-palavra' || exgState.activeResource === 'perguntas-traducao' || exgState.activeResource === 'lousa-caneta' || exgState.activeResource === 'raizes-jogos' || exgState.activeResource === 'tempos-aspecto' || exgState.activeResource === 'at-lxx-nt' || exgState.activeResource === 'perfil-traducao' || exgState.activeResource === 'dossie-passagem')) {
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
      primaryTitle: `Estudo (${resLbl}) — Trocar aplicação`,
      primaryHasCaret: true,
      primaryActive: activeDropdown === 'primary',
      onPrimaryClick: togglePrimaryDropdown,
      showPrevNext: false,
      secondaryLabel: getSecondaryBoxLabel(),
      secondaryTitle: (isMacAppResource(exgState.activeResource) || exgState.activeResource === 'referencias'
        || (exgState.activeResource === 'construcoes-gramaticais' || exgState.activeResource === 'conectivos' || exgState.activeResource === 'sintaxe-pontuacao' || exgState.activeResource === 'variantes-impacto' || exgState.activeResource === 'historia-leitura' || exgState.activeResource === 'leitor-manuscrito' || exgState.activeResource === 'biografia-palavra' || exgState.activeResource === 'perguntas-traducao' || exgState.activeResource === 'lousa-caneta' || exgState.activeResource === 'raizes-jogos' || exgState.activeResource === 'tempos-aspecto' || exgState.activeResource === 'at-lxx-nt' || exgState.activeResource === 'perfil-traducao' || exgState.activeResource === 'dossie-passagem'))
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
      'fontes-originais': refShort,
      renderizacoes: refShort,
      'frase-discurso': refShort,
      'construcoes-gramaticais': refShort,
      conectivos: refShort,
      'sintaxe-pontuacao': refShort,
      'variantes-impacto': refShort,
      'historia-leitura': refShort,
      'leitor-manuscrito': refShort,
      'biografia-palavra': refShort,
      'perguntas-traducao': refShort,
      'variantes-versoes': refShort,
      referencias: refShort,
      notes: 'Bloco de Notas',
      study: 'Editor de Texto',
      'lousa-caneta': 'Caneta Stylus',
      'raizes-jogos': refShort,
      'tempos-aspecto': refShort,
      'at-lxx-nt': refShort,
      'perfil-traducao': refShort,
      'dossie-passagem': refShort
    };

    // O menu da 1ª caixa abre direto na lista de aplicações em todas
    // elas: versículo muda só pela 2ª caixa nas três do Texto Original
    // e as opções de Notas/Estudo também moram na 2ª caixa (pedidos
    // do Fabio em 17/12/2026).
    // Rodada 2, proposta 2 (Fabio aprovou em 19/12/2026): as 22
    // aplicações agrupadas (Recentes, Texto e língua, Análise, Escrita),
    // com busca pelo nome. Nenhuma aplicação some; a caixa do topo é a mesma.
    const GROUPS = [
      ['Texto e língua', ['macula', 'fontes-originais', 'renderizacoes', 'frase-discurso', 'construcoes-gramaticais', 'conectivos', 'sintaxe-pontuacao', 'raizes-jogos', 'tempos-aspecto', 'biografia-palavra']],
      ['Análise', ['variantes-versoes', 'variantes-impacto', 'historia-leitura', 'leitor-manuscrito', 'perguntas-traducao', 'at-lxx-nt', 'perfil-traducao', 'dossie-passagem', 'referencias']],
      ['Escrita', ['notes', 'study', 'lousa-caneta']]
    ];
    let recents = [];
    try { recents = JSON.parse(window.localStorage.getItem('gobible_estudo_recentes_v1') || '[]'); } catch (e) { recents = []; }
    recents = (Array.isArray(recents) ? recents : []).filter((id) => RESOURCE_TABS.some((t) => t.id === id)).slice(0, 2);
    const itemHtml = (t) => `
            <button type="button" class="exg-menu-item${exgState.activeResource === t.id ? ' is-active' : ''}" data-exg-pick-res="${t.id}" data-exg-label="${escapeHtml(t.label.toLowerCase())}">
              <span>${escapeHtml(t.label)}</span>
              <span class="exg-menu-badge">${escapeHtml(hints[t.id] || '')} ›</span>
            </button>`;
    const groupHtml = (title, ids) => `
        <div class="exg-menu-group" data-exg-group="${escapeHtml(title)}">
          <div class="exg-menu-sec">${escapeHtml(title)}</div>
          ${ids.map((id) => RESOURCE_TABS.find((t) => t.id === id)).filter(Boolean).map(itemHtml).join('')}
        </div>`;
    menuHostEl.innerHTML = `
      <div class="exg-menu-backdrop" id="exg-menu-bg"></div>
      <div class="exg-menu-panel" style="top:${topPx}px;left:${leftPx}px;">
        <div class="exg-menu-search"><input type="search" id="exg-menu-search" placeholder="Buscar aplicação…" aria-label="Buscar aplicação no Estudo"></div>
        ${recents.length ? groupHtml('Recentes', recents) : ''}
        ${GROUPS.map(([title, ids]) => groupHtml(title, ids)).join('')}
        <div class="exg-menu-empty" id="exg-menu-empty" hidden>Nenhuma aplicação com esse nome.</div>
      </div>
    `;

    menuHostEl.querySelector('#exg-menu-bg')?.addEventListener('click', closeDropdowns);
    const searchEl = menuHostEl.querySelector('#exg-menu-search');
    searchEl?.addEventListener('input', () => {
      const q = searchEl.value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      let visible = 0;
      menuHostEl.querySelectorAll('.exg-menu-group').forEach((group) => {
        let groupVisible = 0;
        group.querySelectorAll('[data-exg-pick-res]').forEach((btn) => {
          const label = (btn.getAttribute('data-exg-label') || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          const show = !q || label.includes(q);
          btn.style.display = show ? '' : 'none';
          if (show) groupVisible += 1;
        });
        group.style.display = groupVisible ? '' : 'none';
        visible += groupVisible;
      });
      const emptyEl = menuHostEl.querySelector('#exg-menu-empty');
      if (emptyEl) emptyEl.hidden = visible > 0;
    });

    menuHostEl.querySelectorAll('[data-exg-pick-res]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-exg-pick-res') || 'macula';
        try {
          const next = [id, ...recents.filter((r) => r !== id)].slice(0, 2);
          window.localStorage.setItem('gobible_estudo_recentes_v1', JSON.stringify(next));
        } catch (e) { /* recentes são só conveniência */ }
        selectPrimaryResource(id);
      });
    });
  }

  function togglePrimaryDropdown() {
    if (activeDropdown === 'primary') closeDropdowns();
    else openPrimaryDropdown();
  }

  function handleSecondaryBoxClick() {

    const anchorEl = document.getElementById('btn-ws-top-secondary');

    if (isMacAppResource(exgState.activeResource) || exgState.activeResource === 'referencias'
      || (exgState.activeResource === 'construcoes-gramaticais' || exgState.activeResource === 'conectivos' || exgState.activeResource === 'sintaxe-pontuacao' || exgState.activeResource === 'variantes-impacto' || exgState.activeResource === 'historia-leitura' || exgState.activeResource === 'leitor-manuscrito' || exgState.activeResource === 'biografia-palavra' || exgState.activeResource === 'perguntas-traducao' || exgState.activeResource === 'lousa-caneta' || exgState.activeResource === 'raizes-jogos' || exgState.activeResource === 'tempos-aspecto' || exgState.activeResource === 'at-lxx-nt' || exgState.activeResource === 'perfil-traducao' || exgState.activeResource === 'dossie-passagem')) {
      closeDropdowns();
      openNativeLocationPicker();
      return;
    }

    if (exgState.activeResource === 'notes') {
      if (activeDropdown === 'secondary') {
        closeDropdowns();
        return;
      }
      activeDropdown = 'secondary';
      syncUnifiedTopbar();
      menuHostEl.innerHTML = `
        <div class="exg-menu-backdrop" id="exg-menu-bg"></div>
        <div class="exg-menu-panel" style="${getSecondaryMenuStyle()}">
          <div class="exg-menu-sec">Notas</div>
          <button type="button" class="exg-menu-item" id="exg-notes-list"><span>Lista de notas</span></button>
          <button type="button" class="exg-menu-item" id="exg-notes-new"><span>+ Nova Nota</span></button>
        </div>
      `;
      menuHostEl.querySelector('#exg-menu-bg')?.addEventListener('click', closeDropdowns);
      menuHostEl.querySelector('#exg-notes-list')?.addEventListener('click', () => {
        closeDropdowns();
        if (primaryCtrl && primaryCtrl.toggleNotesList) primaryCtrl.toggleNotesList();
      });
      menuHostEl.querySelector('#exg-notes-new')?.addEventListener('click', () => {
        closeDropdowns();
        if (primaryCtrl && primaryCtrl.createNewNote) primaryCtrl.createNewNote();
      });
      return;
    }

    if (exgState.activeResource === 'study') {
      if (activeDropdown === 'secondary') {
        closeDropdowns();
        return;
      }
      activeDropdown = 'secondary';
      syncUnifiedTopbar();
      menuHostEl.innerHTML = `
        <div class="exg-menu-backdrop" id="exg-menu-bg"></div>
        <div class="exg-menu-panel" style="${getSecondaryMenuStyle()}">
          <div class="exg-menu-sec">Estudo</div>
          <button type="button" class="exg-menu-item" id="exg-st-list"><span>Meus Estudos</span></button>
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
        if (primaryCtrl && primaryCtrl.createNewStudy) primaryCtrl.createNewStudy();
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

    // Âncoras das cópias removidas: sem destino morto e sem popup. Termo abre
    // o Dicionário original e livro abre a Biblioteca original, os dois pela
    // regra do painel; passagem abre no Texto Original.
    if (anchor.type === 'dictionary_term' || anchor.type === 'strong') {
      openDictionaryResource({ term: anchor.strongCode || anchor.word || '', onToast: toast });
      return;
    }

    if (anchor.type === 'library_book') {
      window.dispatchEvent(new CustomEvent('app:open-library', {
        detail: {
          bookPath: anchor.bookPath || '',
          bookTitle: anchor.bookTitle || '',
          pageNumber: anchor.pageNumber || 0,
          chapterIndex: anchor.chapterIndex || 0
        }
      }));
      return;
    }

    if (anchor.book > 0) {
      exgState.book = Number(anchor.book);
      exgState.chapter = Number(anchor.chapter) || 1;
      exgState.verse = Number(anchor.verse) || 1;
      saveMem();
      // Lote A18a: a aplicação ativa é preservada ao navegar uma
      // âncora bíblica — sem resetar para o Texto Original. Quem
      // expõe navigateTo recebe a passagem sem remontar (estado e
      // rolagem preservados); aplicação de passagem sem
      // navigateTo remonta nela mesma já na passagem nova;
      // Notas/Editor de Texto só atualizam a passagem guardada,
      // sem destruir o que está aberto.
      if (primaryCtrl && typeof primaryCtrl.navigateTo === 'function') {
        primaryCtrl.navigateTo(exgState.book, exgState.chapter, exgState.verse);
      } else if (exgState.activeResource !== 'notes'
        && exgState.activeResource !== 'study') {
        mountPrimaryApp();
      }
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
        onLookupDictionary: (term, opts) => openDictionaryResource({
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
        },
        onOpenConstructions: (word) => {
          if (word) macSharedState.selectedToken = word;
          exgState.activeResource = 'construcoes-gramaticais';
          saveMem();
          mountPrimaryApp();
          syncUnifiedTopbar();
        },
        onOpenConnectives: () => {
          exgState.activeResource = 'conectivos';
          saveMem();
          mountPrimaryApp();
          syncUnifiedTopbar();
        },
        onOpenSyntaxPunctuation: () => {
          exgState.activeResource = 'sintaxe-pontuacao';
          saveMem();
          mountPrimaryApp();
          syncUnifiedTopbar();
        },
        onOpenWordBiography: (word) => {
          if (word) macSharedState.selectedToken = word;
          exgState.activeResource = 'biografia-palavra';
          saveMem();
          mountPrimaryApp();
          syncUnifiedTopbar();
        },
        onOpenRhetoric: () => {
          window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
            detail: {
              initialTab: 'estrutura-retorica',
              initialBook: exgState.book,
              initialChapter: exgState.chapter,
              initialVerse: exgState.verse
            }
          }));
        }
      });
      return;
    }

    if (resId === 'construcoes-gramaticais') {
      primaryCtrl = mountExegesisConstructionsView({
        containerEl: primaryPaneEl,
        book: exgState.book,
        chapter: exgState.chapter,
        verse: exgState.verse,
        sharedState: macSharedState,
        initialWord: macSharedState.selectedToken,
        // Referência abre na Bíblia pela regra do painel, sem popup,
        // e o versículo compartilhado acompanha.
        onNavigateVerse: (parsed) => {
          if (!parsed || !parsed.book) return;
          exgState.book = Number(parsed.book) || exgState.book;
          exgState.chapter = Number(parsed.chapter) || 1;
          exgState.verse = Number(parsed.verse) || 1;
          saveMem();
          syncUnifiedTopbar();
          openBibleResource(parsed);
        }
      });
      return;
    }

    if (resId === 'conectivos') {
      primaryCtrl = mountExegesisConnectivesView({
        containerEl: primaryPaneEl,
        book: exgState.book,
        chapter: exgState.chapter,
        verse: exgState.verse,
        onNavigateVerse: (parsed) => {
          if (!parsed || !parsed.book) return;
          exgState.book = Number(parsed.book) || exgState.book;
          exgState.chapter = Number(parsed.chapter) || 1;
          exgState.verse = Number(parsed.verse) || 1;
          saveMem();
          syncUnifiedTopbar();
          openBibleResource(parsed);
        }
      });
      return;
    }

    if (resId === 'sintaxe-pontuacao') {
      primaryCtrl = mountExegesisSyntaxPunctuationView({
        containerEl: primaryPaneEl,
        book: exgState.book,
        chapter: exgState.chapter,
        verse: exgState.verse,
        onNavigateVerse: (parsed) => {
          if (!parsed || !parsed.book) return;
          exgState.book = Number(parsed.book) || exgState.book;
          exgState.chapter = Number(parsed.chapter) || 1;
          exgState.verse = Number(parsed.verse) || 1;
          saveMem();
          syncUnifiedTopbar();
          openBibleResource(parsed);
        }
      });
      return;
    }

    if (resId === 'variantes-impacto') {
      primaryCtrl = mountExegesisVariantsImpactView({
        containerEl: primaryPaneEl,
        book: exgState.book,
        chapter: exgState.chapter,
        verse: exgState.verse,
        onNavigateVerse: (parsed) => {
          if (!parsed || !parsed.book) return;
          exgState.book = Number(parsed.book) || exgState.book;
          exgState.chapter = Number(parsed.chapter) || 1;
          exgState.verse = Number(parsed.verse) || 1;
          saveMem();
          syncUnifiedTopbar();
          openBibleResource(parsed);
        }
      });
      return;
    }

    if (resId === 'historia-leitura') {
      primaryCtrl = mountExegesisReadingHistoryView({
        containerEl: primaryPaneEl,
        book: exgState.book,
        chapter: exgState.chapter,
        verse: exgState.verse,
        onNavigateVerse: (parsed) => {
          if (!parsed || !parsed.book) return;
          exgState.book = Number(parsed.book) || exgState.book;
          exgState.chapter = Number(parsed.chapter) || 1;
          exgState.verse = Number(parsed.verse) || 1;
          saveMem();
          syncUnifiedTopbar();
          openBibleResource(parsed);
        },
        onOpenResource: (resource) => {
          if (!VALID_RESOURCES.has(resource)) return;
          exgState.activeResource = resource;
          saveMem();
          mountPrimaryApp();
          syncUnifiedTopbar();
        }
      });
      return;
    }

    if (resId === 'leitor-manuscrito') {
      primaryCtrl = mountExegesisManuscriptReaderView({
        containerEl: primaryPaneEl,
        book: exgState.book,
        chapter: exgState.chapter,
        verse: exgState.verse,
        onNavigateVerse: (parsed) => {
          if (!parsed || !parsed.book) return;
          exgState.book = Number(parsed.book) || exgState.book;
          exgState.chapter = Number(parsed.chapter) || 1;
          exgState.verse = Number(parsed.verse) || 1;
          saveMem();
          syncUnifiedTopbar();
          openBibleResource(parsed);
        }
      });
      return;
    }

    if (resId === 'biografia-palavra') {
      const sharedWord = macSharedState.selectedToken || {};
      primaryCtrl = mountExegesisWordBiographyView({
        containerEl: primaryPaneEl,
        strong: sharedWord.strong || 'H2617',
        lemma: sharedWord.lemma || '',
        book: exgState.book,
        chapter: exgState.chapter,
        verse: exgState.verse,
        onNavigateVerse: (parsed) => {
          if (!parsed || !parsed.book) return;
          exgState.book = Number(parsed.book) || exgState.book;
          exgState.chapter = Number(parsed.chapter) || 1;
          exgState.verse = Number(parsed.verse) || 1;
          saveMem();
          syncUnifiedTopbar();
          openBibleResource(parsed);
        }
      });
      return;
    }

    if (resId === 'perguntas-traducao') {
      primaryCtrl = mountExegesisTranslationQuestionsView({
        containerEl: primaryPaneEl,
        book: exgState.book,
        chapter: exgState.chapter,
        verse: exgState.verse,
        onNavigateVerse: (parsed) => {
          if (!parsed || !parsed.book) return;
          exgState.book = Number(parsed.book) || exgState.book;
          exgState.chapter = Number(parsed.chapter) || 1;
          exgState.verse = Number(parsed.verse) || 1;
          saveMem();
          syncUnifiedTopbar();
          openBibleResource(parsed);
        },
        onOpenResource: (resource) => {
          if (!VALID_RESOURCES.has(resource)) return;
          exgState.activeResource = resource;
          saveMem();
          mountPrimaryApp();
          syncUnifiedTopbar();
        }
      });
      return;
    }

    if (resId === 'raizes-jogos') {
      primaryCtrl = mountExegesisWordplayView({
        containerEl: primaryPaneEl,
        book: exgState.book,
        chapter: exgState.chapter,
        verse: exgState.verse,
        onNavigateVerse: (parsed) => {
          if (!parsed || !parsed.book) return;
          exgState.book = Number(parsed.book) || exgState.book;
          exgState.chapter = Number(parsed.chapter) || 1;
          exgState.verse = Number(parsed.verse) || 1;
          saveMem();
          syncUnifiedTopbar();
          openBibleResource(parsed);
        }
      });
      return;
    }

    if (resId === 'tempos-aspecto') {
      primaryCtrl = mountExegesisVerbalAspectView({
        containerEl: primaryPaneEl,
        book: exgState.book,
        chapter: exgState.chapter,
        verse: exgState.verse,
        onNavigateVerse: (parsed) => {
          if (!parsed || !parsed.book) return;
          exgState.book = Number(parsed.book) || exgState.book;
          exgState.chapter = Number(parsed.chapter) || 1;
          exgState.verse = Number(parsed.verse) || 1;
          saveMem();
          syncUnifiedTopbar();
          openBibleResource(parsed);
        },
        onOpenResource: (resource) => {
          if (!VALID_RESOURCES.has(resource)) return;
          exgState.activeResource = resource;
          saveMem();
          mountPrimaryApp();
          syncUnifiedTopbar();
        }
      });
      return;
    }

    if (resId === 'at-lxx-nt') {
      primaryCtrl = mountExegesisOtLxxNtView({
        containerEl: primaryPaneEl,
        book: exgState.book,
        chapter: exgState.chapter,
        verse: exgState.verse,
        onNavigateVerse: (parsed) => {
          if (!parsed || !parsed.book) return;
          exgState.book = Number(parsed.book) || exgState.book;
          exgState.chapter = Number(parsed.chapter) || 1;
          exgState.verse = Number(parsed.verse) || 1;
          saveMem();
          syncUnifiedTopbar();
          openBibleResource(parsed);
        }
      });
      return;
    }

    if (resId === 'perfil-traducao') {
      const sharedWord = macSharedState.selectedToken || {};
      primaryCtrl = mountExegesisTranslatorProfileView({
        containerEl: primaryPaneEl,
        strong: sharedWord.strong || '',
        lemma: sharedWord.lemma || '',
        book: exgState.book,
        chapter: exgState.chapter,
        verse: exgState.verse,
        onNavigateVerse: (parsed) => {
          if (!parsed || !parsed.book) return;
          exgState.book = Number(parsed.book) || exgState.book;
          exgState.chapter = Number(parsed.chapter) || 1;
          exgState.verse = Number(parsed.verse) || 1;
          saveMem();
          syncUnifiedTopbar();
          openBibleResource(parsed);
        },
        onOpenResource: (resource) => {
          if (!VALID_RESOURCES.has(resource)) return;
          exgState.activeResource = resource;
          saveMem();
          mountPrimaryApp();
          syncUnifiedTopbar();
        }
      });
      return;
    }

    if (resId === 'dossie-passagem') {
      primaryCtrl = mountExegesisPassageDossierView({
        containerEl: primaryPaneEl,
        book: exgState.book,
        chapter: exgState.chapter,
        verse: exgState.verse,
        onNavigateVerse: (parsed) => {
          if (!parsed || !parsed.book) return;
          exgState.book = Number(parsed.book) || exgState.book;
          exgState.chapter = Number(parsed.chapter) || 1;
          exgState.verse = Number(parsed.verse) || 1;
          saveMem();
          syncUnifiedTopbar();
          openBibleResource(parsed);
        },
        onOpenResource: (resource, studyId) => {
          if (!VALID_RESOURCES.has(resource)) return;
          if (studyId) exgState.activeStudyId = studyId;
          exgState.activeResource = resource;
          saveMem();
          mountPrimaryApp();
          syncUnifiedTopbar();
        },
        onToast: toast
      });
      return;
    }

    if (resId === 'referencias') {
      const payloadMatches = pendingXrefs
        && Number(pendingXrefs.book) === exgState.book
        && Number(pendingXrefs.chapter) === exgState.chapter
        && Number(pendingXrefs.verse) === exgState.verse;
      primaryCtrl = mountXrefPanel({
        containerEl: primaryPaneEl,
        book: exgState.book,
        chapter: exgState.chapter,
        verse: exgState.verse,
        xrefsList: payloadMatches ? pendingXrefs.xrefsList : null,
        originText: payloadMatches ? (pendingXrefs.originText || '') : '',
        originBibleLabel: payloadMatches ? (pendingXrefs.originBibleLabel || '') : '',
        // Abrir na Bíblia pela regra do painel, sem popup.
        onNavigateBible: (parsed) => openBibleResource(parsed),
        // Exploração encadeada move o versículo compartilhado.
        onNavigateVerse: (parsed) => {
          if (!parsed || !parsed.book) return;
          exgState.book = Number(parsed.book) || exgState.book;
          exgState.chapter = Number(parsed.chapter) || 1;
          exgState.verse = Number(parsed.verse) || 1;
          saveMem();
          syncUnifiedTopbar();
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

    if (resId === 'lousa-caneta') {
      primaryCtrl = mountExegesisStylusCanvas({
        containerEl: primaryPaneEl,
        book: exgState.book,
        chapter: exgState.chapter,
        verse: exgState.verse,
        activeStudyId: exgState.activeStudyId,
        onOpenResource: (resource, studyId) => {
          if (!VALID_RESOURCES.has(resource)) return;
          if (studyId) exgState.activeStudyId = studyId;
          exgState.activeResource = resource;
          saveMem();
          mountPrimaryApp();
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

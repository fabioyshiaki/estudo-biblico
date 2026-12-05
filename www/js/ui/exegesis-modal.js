/**
 * Mesa de Trabalho Exegética Remodelada (Exegese v3).
 * - Oculta por padrão todas as opções antigas de Catálogo & Etiquetas atrás do botão "Catálogo".
 * - Abriga réplicas independentes e editáveis de Bíblia, Comentário, Dicionário e Biblioteca
 *   (em modo 1 Painel ou 2 Painéis simultâneos) sem NUNCA alterar os leitores padrão do app
 *   nem modificar nenhum arquivo original do usuário.
 * - Integra a barra flutuante de 4 estilos simultâneos (Realce, Cor da letra, Caixa e Linha
 *   abaixo) e o sistema completo de Notas Multi-Âncora com o 8º selo Magenta Editorial.
 */

import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import { formatReference } from '../core/canon.js';
import {
  getWorkspaceState,
  patchWorkspaceState
} from '../core/workspace-state.js';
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

export function ensureExegesisStyles() {
  if (typeof document === 'undefined') return;
  if (
    document.getElementById('exegesis-stylesheet') ||
    document.querySelector('link[href*="exegesis.css"]')
  ) {
    return;
  }
  const link = document.createElement('link');
  link.id = 'exegesis-stylesheet';
  link.rel = 'stylesheet';
  link.href = 'css/exegesis.css';
  document.head.appendChild(link);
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

  // Estado 100% isolado da Mesa Exegética (nunca grava de volta no store global!)
  const exgState = {
    activeResource: VALID_RESOURCES.has(savedMem && savedMem.activeResource)
      ? savedMem.activeResource
      : 'bible',
    splitEnabled: Boolean(savedMem && savedMem.splitEnabled),
    secondaryResource: VALID_RESOURCES.has(savedMem && savedMem.secondaryResource)
      ? savedMem.secondaryResource
      : 'commentary',
    catalogOpen: false, // SEMPRE oculto por padrão conforme solicitado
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
    <header class="exg-header">
      <div class="exg-header-left">
        ${!docked ? `
          <button type="button" class="vs-back-btn" id="exg-btn-close" aria-label="Fechar Exegese">
            ${renderUiIcon('chevronLeft', { size: 18 })}
          </button>
        ` : ''}
        <div class="exg-title-wrap">
          <div class="exg-title">Exegese</div>
          <div class="exg-subtitle" id="exg-hdr-sub">Mesa isolada • 4 recursos</div>
        </div>
      </div>

      <div class="exg-resource-tabs" id="exg-res-tabs"></div>

      <div class="exg-header-right">
        <button type="button" class="vs-chip-btn" id="exg-btn-split" title="Alternar entre 1 painel ou 2 painéis simultâneos">2 Painéis</button>
        <button type="button" class="vs-chip-btn" id="exg-btn-notes" title="Abrir Notas Multi-Âncora e Marcações da Exegese">Notas</button>
        <button type="button" class="vs-chip-btn" id="exg-btn-catalog" title="Mostrar ou ocultar Catálogo de Módulos e Etiquetas (Transliteração, etc.)">Catálogo</button>
        <button type="button" class="vs-chip-btn" id="exg-btn-help" title="Ajuda da Exegese">?</button>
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
  `;

  document.body.appendChild(overlay);

  const subEl = overlay.querySelector('#exg-hdr-sub');
  const resTabsEl = overlay.querySelector('#exg-res-tabs');
  const btnSplit = overlay.querySelector('#exg-btn-split');
  const btnNotes = overlay.querySelector('#exg-btn-notes');
  const btnCatalog = overlay.querySelector('#exg-btn-catalog');
  const panesStageEl = overlay.querySelector('#exg-panes-stage');
  const primaryPaneEl = overlay.querySelector('#exg-pane-primary');
  const secondaryPaneEl = overlay.querySelector('#exg-pane-secondary');
  const secBarEl = overlay.querySelector('#exg-sec-bar');
  const secHostEl = overlay.querySelector('#exg-sec-host');
  const notesDrawerEl = overlay.querySelector('#exg-notes-drawer');
  const catalogLayerEl = overlay.querySelector('#exg-catalog-layer');
  const catalogHostEl = overlay.querySelector('#exg-catalog-host');

  function updateSubtitle() {
    if (!subEl) return;
    const refStr = formatReference(exgState.book, exgState.chapter, exgState.verse);
    const activeLbl = (RESOURCE_TABS.find((t) => t.id === exgState.activeResource) || RESOURCE_TABS[0]).label;
    const secLbl = exgState.splitEnabled
      ? ` + ${(RESOURCE_TABS.find((t) => t.id === exgState.secondaryResource) || RESOURCE_TABS[1]).label}`
      : '';
    subEl.textContent = `${activeLbl}${secLbl} • ${refStr}`;
  }

  function renderTopTabs() {
    if (!resTabsEl) return;
    resTabsEl.innerHTML = RESOURCE_TABS.map((t) => `
      <button type="button" class="vs-chip-btn${exgState.activeResource === t.id && !exgState.catalogOpen ? ' is-active' : ''}" data-exg-res="${t.id}">
        ${escapeHtml(t.label)}
      </button>
    `).join('');

    resTabsEl.querySelectorAll('[data-exg-res]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-exg-res') || 'bible';
        if (exgState.catalogOpen) setCatalogOpen(false);
        if (next === exgState.activeResource) return;
        exgState.activeResource = next;
        if (exgState.splitEnabled && exgState.secondaryResource === next) {
          exgState.secondaryResource = next === 'bible' ? 'commentary' : 'bible';
        }
        saveMem();
        renderTopTabs();
        mountPrimaryReplica();
        if (exgState.splitEnabled) mountSecondaryReplica();
        if (notesCtrl) notesCtrl.refresh();
      });
    });

    btnSplit?.classList.toggle('is-active', exgState.splitEnabled);
    btnNotes?.classList.toggle('is-active', exgState.notesOpen);
    btnCatalog?.classList.toggle('is-active', exgState.catalogOpen);
    updateSubtitle();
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
        updateSubtitle();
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

  // Motor global das 4 camadas simultâneas restrito estritamente ao palco da Exegese
  markupCtrl = createExegesisMarkupController({
    scopeEl: panesStageEl,
    onMarksChanged: () => refreshAllReplicas(),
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
    closeFeatureHelpPopup();
    closeVerseNotesPopup();
    saveMem();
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
  btnSplit?.addEventListener('click', () => setSplitEnabled(!exgState.splitEnabled));
  btnNotes?.addEventListener('click', () => setNotesOpen(!exgState.notesOpen));
  btnCatalog?.addEventListener('click', () => setCatalogOpen(!exgState.catalogOpen));
  overlay.querySelector('#exg-cat-layer-close')?.addEventListener('click', () => setCatalogOpen(false));
  overlay.querySelector('#exg-btn-help')?.addEventListener('click', () => {
    openFeatureHelpPopup('exegesis_catalog');
  });

  renderTopTabs();
  mountPrimaryReplica();
  if (exgState.splitEnabled) mountSecondaryReplica();
}

// FIM exegesis-modal.js

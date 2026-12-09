import { nativeBridge } from '../bridge/native-bridge.js';
import {
  store,
  READER_FONTS,
  LINE_SPACING_MAP,
  DEFAULT_VERSE_BADGE_FILTERS,
  DEFAULT_ORIGINAL_BADGE_FILTERS
} from './store.js';
import { eventBus, EVENTS } from './events.js';
import { getBookName, formatReference } from './canon.js';
import { appLogger } from './logger.js';
import {
  initGlobalBibleRefs,
  updateBibleBackButton
} from './bible-refs.js';
import {
  getActiveWorkspace,
  setActiveWorkspace,
  getWorkspaceState,
  patchWorkspaceState,
  getWorkspaceScroll,
  setWorkspaceScroll,
  updateLastBibleRef,
  shouldCommentaryFollowBible,
  markCommentarySynced,
  flushWorkspaceState
} from './workspace-state.js';
import {
  initWorkspaceTopbarBridge,
  ensureWorkspaceTopbarDefault,
  clearWorkspaceTopbarOwner
} from './workspace-topbar-bridge.js';
import { clearCompanionCache } from '../formats/companion-dicts.js';
import { clearMediaIndexCache } from '../formats/media-cache.js';
import { clearDictionaryLookupCache } from '../formats/dictionary-lookup.js';
import { clearBibleSearchCache } from '../formats/bible-search.js';
import { clearUnifiedDictSearchCache } from '../formats/dictionary-search.js';
import { clearCommentarySearchCache } from '../formats/commentary-search.js';
import { clearMapServiceCache } from '../formats/map-service.js';
import { clearAnalyticsCache } from '../formats/analytics-service.js';
import { clearMaculaCache } from '../formats/macula-service.js';
import { clearSacrificesCache } from '../formats/sacrifices-service.js';
import { getLibraryStatsSnapshot } from '../formats/library-service.js';
import {
  ensureBiblePlacesLoaded,
  findPlaceByName,
  getBiblePlacesStats
} from '../formats/map-gazetteer.js';
import {
  ensureAllGeoLayersLoaded,
  getGeoLayersStats
} from '../formats/geo-layers-service.js';
import {
  ensureAerialPhotosLoaded,
  getAerialPhotosStats
} from '../formats/aerial-photos-service.js';
import {
  clearPeopleCache,
  setPeopleDbPath,
  resolvePeopleDbPath,
  searchPeople,
  getPeopleDatasetInfo
} from '../formats/people-service.js';
import {
  clearEventsCache,
  getEventsDatasetInfo,
  getEventsForPlace
} from '../formats/events-service.js';
import {
  clearXrefCache,
  getXrefDatasetInfo
} from '../formats/xref-service.js';
import {
  clearFsLookupCache,
  discoverInternalDictionaryModules,
  getFileNameFromPath
} from '../formats/fs-internal-lookup.js';
import {
  myswordCommentaryAdapter,
  clearCommentaryLookupCache
} from '../formats/mysword-commentary.js';
import {
  getActiveOpenNote,
  appendVerseToExistingNote,
  createNoteWithVerse,
  listAllExegesisNotes,
  getOpenNoteId,
  listStudies,
  createStudy,
  addVerseToStudy
} from '../formats/verse-user-data.js';
import {
  initReaderView,
  renderReader,
  stepChapter,
  loadBooksForBible,
  loadChaptersForBible
} from '../ui/reader-view.js';
import {
  initCommentaryView,
  renderCommentaryView,
  stepCommentarySection,
  getCommentaryViewState
} from '../ui/commentary-view.js';
import {
  initDictionaryView,
  syncDictionaryModules,
  setActiveDictionaryModule,
  loadFirstOrCurrentEntry,
  openDictionaryEntry,
  stepDictionaryEntry,
  renderDictionaryView,
  getDictionaryViewState,
  openActiveDictionaryTerms
} from '../ui/dictionary-view.js';
import {
  openLibraryModal,
  closeLibraryModal,
  ensureLibraryStyles
} from '../ui/library-modal.js';
import {
  openUnifiedSearchModal,
  closeUnifiedSearchModal,
  clearBibleSearchSession
} from '../ui/bible-search-modal.js';
import {
  openMapViewerModal,
  closeMapViewerModal
} from '../ui/map-viewer-modal.js';
import {
  openPhotoViewerModal,
  closePhotoViewerModal
} from '../ui/photo-viewer-modal.js';
import {
  openVisualStudioModal,
  closeVisualStudioModal
} from '../ui/visual-studio-modal.js';
import {
  openSacrificesWorkspaceModal,
  closeSacrificesWorkspaceModal,
  ensureSacrificesPanelStyles
} from '../ui/sacrifices-panel-view.js';
import {
  openExegesisModal,
  closeExegesisModal,
  ensureExegesisStyles
} from '../ui/exegesis-modal.js';
import {
  registerGeminiAppBridge,
  refreshMaculaBridgeStatus
} from '../ai/gemini-app-bridge.js';
import {
  openGeminiStudioModal,
  closeGeminiStudioModal
} from '../ui/gemini-studio-modal.js';
import {
  openAiQuickAssistant,
  closeAiQuickAssistant,
  initAiQuickAssistantBar
} from '../ui/ai-quick-assistant.js';
import {
  openPeopleTreeModal,
  closePeopleTreeModal,
  ensurePeopleStyles
} from '../ui/people-tree-modal.js';
import {
  openEventsTimelineModal,
  closeEventsTimelineModal,
  ensureEventsStyles
} from '../ui/events-timeline-modal.js';
import {
  openXrefModal,
  ensureXrefStyles
} from '../ui/xref-modal.js';
import {
  openWordActionPopover,
  closeWordActionPopover,
  ensureWordActionStyles
} from '../ui/word-action-popover.js';
import {
  closeVerseActionsMenu,
  ensureVerseActionsMenuStyles
} from '../ui/verse-actions-menu.js';
import {
  initSelectionActionBar,
  hideSelectionActionBar
} from '../ui/selection-action-bar.js';
import {
  openMaculaVersePanel,
  closeMaculaVersePanel,
  ensureMaculaPanelStyles
} from '../ui/macula-verse-panel.js';
import { openShebanqFreqModal } from '../ui/shebanq-freq-modal.js';
import {
  openLocationPickerModal,
  openFootnoteModal,
  openModalShell,
  closeModal,
  setModalAiQuickHandler
} from '../ui/nav-modal.js';
import { openSettingsModal } from '../ui/sources-modal.js';
import {
  setupDownloadInboxAutoSync,
  runDownloadInboxCheck
} from '../ui/inbox-organizer-modal.js';
import {
  recordRecentModule,
  closeShellPopover,
  openViewsDropdown,
  openModuleDropdown,
  openOverflowDropdown
} from '../ui/shell-menus.js';
import {
  renderUiIcon,
  WORKSPACE_META
} from '../ui/ui-icons.js';

appLogger.installGlobalHandlers();

const EXEGESIS_WS_FLAG_KEY = 'estudo_biblico_ws_exegesis_active_v1';

const SHORT_BOOK_ABBR = [
  '',
  'Gn', 'Êx', 'Lv', 'Nm', 'Dt', 'Js', 'Jz', 'Rt', '1Sm', '2Sm',
  '1Rs', '2Rs', '1Cr', '2Cr', 'Ed', 'Ne', 'Et', 'Jó', 'Sl', 'Pv',
  'Ec', 'Ct', 'Is', 'Jr', 'Lm', 'Ez', 'Dn', 'Os', 'Jl', 'Am',
  'Ob', 'Jn', 'Mq', 'Na', 'Hc', 'Sf', 'Ag', 'Zc', 'Ml',
  'Mt', 'Mc', 'Lc', 'Jo', 'At', 'Rm', '1Co', '2Co', 'Gl', 'Ef',
  'Fp', 'Cl', '1Ts', '2Ts', '1Tm', '2Tm', 'Tt', 'Fm', 'Hb', 'Tg',
  '1Pe', '2Pe', '1Jo', '2Jo', '3Jo', 'Jd', 'Ap'
];

const CONTEXT_STOPWORDS = new Set([
  'a', 'o', 'e', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas',
  'um', 'uma', 'uns', 'umas', 'os', 'as', 'ao', 'aos', 'por', 'para', 'com', 'sem',
  'que', 'se', 'ou', 'mas', 'nem', 'como', 'mais', 'muito', 'todo', 'toda', 'todos',
  'este', 'esta', 'esse', 'essa', 'aquele', 'aquela', 'seu', 'sua', 'seus', 'suas',
  'meu', 'minha', 'teu', 'tua', 'ele', 'ela', 'eles', 'elas', 'nos', 'vos',
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'unto', 'into', 'upon',
  'was', 'were', 'are', 'not', 'but', 'his', 'her', 'their', 'him', 'them', 'you',
  'el', 'la', 'los', 'las', 'del', 'con', 'por', 'para', 'una', 'unos', 'unas', 'que',
  'deus', 'god', 'senhor', 'lord', 'espirito', 'spirit', 'santo', 'holy',
  'terra', 'earth', 'land', 'mar', 'sea', 'ceu', 'ceus', 'heaven', 'heavens',
  'luz', 'light', 'dia', 'day', 'noite', 'night', 'agua', 'aguas', 'water', 'waters',
  'homem', 'man', 'mulher', 'woman', 'filho', 'son', 'filha', 'daughter', 'pai', 'mae',
  'casa', 'house', 'cidade', 'city', 'povo', 'people', 'rei', 'king', 'reino', 'kingdom',
  'monte', 'mount', 'vale', 'rio', 'river', 'caminho', 'way', 'porta', 'templo', 'altar',
  'inicio', 'principio', 'beginning', 'criou', 'created', 'disse', 'said', 'era', 'havia'
]);

const READER_MARGIN_MAP = Object.freeze({
  narrow: '10px',
  medium: '20px',
  wide: '42px'
});

const READER_WORKSPACES = new Set(['bible', 'commentary', 'dictionary']);
const MODAL_ROOT_WORKSPACES = new Set(['maps', 'photos', 'search']);

let currentWorkspace = 'bible';
let toastTimer = null;
let pendingScrollVerse = null;
let suppressModeAutoLoad = false;
let suppressModuleAutoLoad = false;
let suppressLocationAutoLoad = false;
let suppressSourcesUpdated = false;
let isSyncingInternalDicts = false;
let maculaDbSnapshot = null;
const jumpHistory = [];

function markActiveWorkspace(ws) {
  if (currentWorkspace && currentWorkspace !== ws) {
    clearWorkspaceTopbarOwner(currentWorkspace);
  }
  currentWorkspace = ws;
  setActiveWorkspace(ws);
  try {
    if (ws === 'exegesis') {
      window.localStorage.setItem(EXEGESIS_WS_FLAG_KEY, '1');
    } else {
      window.localStorage.removeItem(EXEGESIS_WS_FLAG_KEY);
    }
  } catch (err) {
    // Ignora caso localStorage esteja indisponível
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function stripDiacriticsPreserveCase(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatCompactRef(bookId, chapter, verse = 1) {
  const b = Number(bookId) || 1;
  const abbr = SHORT_BOOK_ABBR[b] || getBookName(b).slice(0, 4);
  const c = Number(chapter) || 1;
  const v = Number(verse) || 1;
  return `${abbr} ${c}:${v}`;
}

function getPreferredModuleLabel(mod, fallback = '', area = '') {
  if (!mod) return fallback;
  const originFile = mod.sourceFileName || mod.fileName || getFileNameFromPath(mod.path);
  if (mod.isInternalDictionary) {
    return mod.abbr || mod.title || originFile || fallback;
  }
  const targetArea = area || mod.resourceKind || store.getActiveMode() || 'bible';
  const sortBy = store.getAreaModuleDisplay(targetArea);
  return sortBy === 'title'
    ? (mod.title || mod.abbr || originFile || fallback)
    : (mod.abbr || mod.title || originFile || fallback);
}

function getActiveDictionaryTerm(meta = null) {
  const dState = getDictionaryViewState() || {};
  const fromMeta = meta && typeof meta.entryWord === 'string' ? meta.entryWord.trim() : '';
  const fromEntry = dState.currentEntry && typeof dState.currentEntry.word === 'string'
    ? dState.currentEntry.word.trim()
    : '';
  const fromFilter = typeof dState.filterTerm === 'string' ? dState.filterTerm.trim() : '';
  const fromQuery = typeof dState.query === 'string' ? dState.query.trim() : '';
  return fromMeta || fromEntry || fromFilter || fromQuery || '';
}

function applyVisualPrefs(prefs) {
  const root = document.documentElement;
  root.setAttribute('data-theme', prefs.theme || 'paper');

  const fontEntry = READER_FONTS.find((f) => f.id === prefs.fontFamily) || READER_FONTS[0];
  const lineHeightVal = (prefs.lineSpacing && LINE_SPACING_MAP[prefs.lineSpacing])
    ? LINE_SPACING_MAP[prefs.lineSpacing]
    : (Number(prefs.lineHeight) || 1.72);
  const marginX = READER_MARGIN_MAP[prefs.readerMargin] || READER_MARGIN_MAP.medium;
  const verseGap = Number.isFinite(Number(prefs.verseGap)) ? Math.max(0, Math.min(28, Number(prefs.verseGap))) : 6;

  root.style.setProperty('--reader-font-size', `${Number(prefs.fontSize) || 19}px`);
  root.style.setProperty('--reader-line-height', String(lineHeightVal));
  root.style.setProperty('--reader-font-family', fontEntry.css);
  root.style.setProperty('--reader-align', prefs.justifyText ? 'justify' : 'left');
  root.style.setProperty('--reader-title-align', prefs.titleAlign === 'center' ? 'center' : 'left');
  root.style.setProperty('--reader-margin-x', marginX);
  root.style.setProperty('--reader-verse-gap', `${verseGap}px`);

  root.classList.toggle('hide-book-intro', prefs.showBookIntro === false);
  root.classList.toggle('hide-verse-badges', prefs.showVerseBadges === false);
  root.classList.toggle('hide-original-badges', prefs.showOriginalBadges === false);
  root.classList.toggle('hide-user-notes', prefs.showUserNotes === false);
  root.classList.toggle('hide-jesus-words', prefs.showJesusWords === false);

  root.classList.toggle('hide-lex-ln', prefs.showLexLn === false);
  root.classList.toggle('hide-lex-bdb', prefs.showLexBdb === false);
  root.classList.toggle('hide-lex-twot', prefs.showLexTwot === false);
  root.classList.toggle('hide-lex-gk', prefs.showLexGk === false);
  root.classList.toggle('hide-lex-freq', prefs.showLexFreq === false);

  const badgeFilters = prefs.verseBadgeFilters || {};
  for (const key of Object.keys(DEFAULT_VERSE_BADGE_FILTERS)) {
    root.classList.toggle(`hide-badge-${key}`, badgeFilters[key] === false);
  }

  const origFilters = prefs.originalBadgeFilters || {};
  for (const key of Object.keys(DEFAULT_ORIGINAL_BADGE_FILTERS)) {
    root.classList.toggle(`hide-orig-src-${key}`, origFilters[key] === false);
  }
}

function showToast(message) {
  const box = document.getElementById('toast-box');
  if (!box || !message) return;
  box.textContent = String(message);
  box.classList.add('visible');
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    box.classList.remove('visible');
  }, 3200);
}

function saveCurrentReaderScroll() {
  if (!READER_WORKSPACES.has(currentWorkspace)) return;
  const scrollBox = document.getElementById('reader-scroll');
  if (!scrollBox) return;
  setWorkspaceScroll(currentWorkspace, scrollBox.scrollTop);
}

function closeAllDockedWorkspaces({ keep = '' } = {}) {
  closeAiQuickAssistant();
  closeMaculaVersePanel();
  closeVerseActionsMenu();
  hideSelectionActionBar();
  if (keep !== 'library') closeLibraryModal();
  if (keep !== 'exegesis') closeExegesisModal();
  if (keep !== 'maps') closeMapViewerModal();
  if (keep !== 'photos') closePhotoViewerModal();
  if (keep !== 'timeline') closeEventsTimelineModal();
  if (keep !== 'people') closePeopleTreeModal();
  if (keep !== 'visual_studio') closeVisualStudioModal();
  if (keep !== 'sacrifices') closeSacrificesWorkspaceModal();
  if (keep !== 'gemini_ai') closeGeminiStudioModal();
  if (keep !== 'search') closeUnifiedSearchModal();

  if (!keep) {
    clearWorkspaceTopbarOwner();
  }

  if (!keep || !MODAL_ROOT_WORKSPACES.has(keep)) {
    const root = document.getElementById('modal-root');
    if (root) root.classList.remove('is-ws-docked');
  }
}

function getCurrentSelectionContext() {
  const st = store.getState();
  const ws = currentWorkspace || store.getActiveMode() || 'bible';

  if (ws === 'commentary') {
    const cmt = store.getActiveCommentary();
    return {
      book: st.book || 1,
      chapter: st.chapter || 1,
      verse: st.verse || 1,
      refLabel: formatReference(st.book || 1, st.chapter || 1, st.verse || 1),
      sourceLabel: getPreferredModuleLabel(cmt, 'Comentário', 'commentary')
    };
  }

  if (ws === 'dictionary') {
    const dict = store.getActiveDictionary();
    const term = getActiveDictionaryTerm();
    return {
      book: st.book || 1,
      chapter: st.chapter || 1,
      verse: st.verse || 1,
      refLabel: term || 'Dicionário',
      sourceLabel: getPreferredModuleLabel(dict, 'Dicionário', 'dictionary')
    };
  }

  const bible = store.getActiveBible();
  const meta = WORKSPACE_META[ws];
  return {
    book: st.book || 1,
    chapter: st.chapter || 1,
    verse: st.verse || 1,
    refLabel: ws === 'bible'
      ? formatReference(st.book || 1, st.chapter || 1, st.verse || 1)
      : ((meta && meta.label) || 'Estudo Bíblico'),
    sourceLabel: ws === 'bible'
      ? getPreferredModuleLabel(bible, 'Bíblia', 'bible')
      : ''
  };
}

async function sendSelectedTextToNote(selectedText) {
  const cleanText = String(selectedText || '').trim();
  if (!cleanText) return;

  const ctx = getCurrentSelectionContext();
  const openNote = await getActiveOpenNote().catch(() => null);

  if (openNote) {
    await appendVerseToExistingNote(openNote.id, {
      book: ctx.book,
      chapter: ctx.chapter,
      verse: ctx.verse,
      refLabel: ctx.refLabel,
      bibleLabel: ctx.sourceLabel,
      text: cleanText,
      keepOpen: true
    });
    if (currentWorkspace === 'bible') renderReader({ resetScroll: false });
    showToast(`Adicionado à nota aberta: "${openNote.title}".`);
    return;
  }

  const allNotes = await listAllExegesisNotes().catch(() => []);
  const modal = openModalShell({ title: 'Enviar para Nota' });
  if (!modal || !modal.body) return;

  let showNew = !allNotes.length;
  let newTitle = `Nota — ${ctx.refLabel}`;
  let keepOpen = true;

  function render() {
    const curOpenId = getOpenNoteId();
    modal.body.innerHTML = `
      <div class="vam-form-stack">
        <div class="vam-preview-box" style="max-height:110px;">
          <strong>${escapeHtml(ctx.refLabel)}${ctx.sourceLabel ? ` (${escapeHtml(ctx.sourceLabel)})` : ''}</strong>\n${escapeHtml(cleanText)}
        </div>

        <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:500;cursor:pointer;">
          <input type="checkbox" id="sab-note-open" ${keepOpen ? 'checked' : ''} />
          Manter nota aberta para receber os próximos trechos
        </label>

        <div class="vam-row-inline" style="justify-content:space-between;">
          <strong style="font-size:13.5px;">Suas notas (${allNotes.length})</strong>
          <button type="button" class="vam-mini-btn" id="sab-note-toggle">
            ${showNew ? 'Ver notas existentes' : '+ Criar nova nota'}
          </button>
        </div>

        ${showNew ? `
          <div class="vam-card">
            <input type="text" id="sab-note-title" class="vam-input" value="${escapeHtml(newTitle)}" placeholder="Título da nota" />
            <div class="vam-row-inline" style="justify-content:flex-end;">
              <button type="button" class="secondary-btn" id="sab-note-cancel">Cancelar</button>
              <button type="button" class="primary-btn" id="sab-note-create">Criar e adicionar</button>
            </div>
          </div>
        ` : `
          <div class="vam-form-stack" style="max-height:260px;overflow-y:auto;">
            ${allNotes.map((n) => `
              <button type="button" class="cmp-modal-item" data-sab-note-id="${escapeHtml(n.id)}">
                <span class="cmp-modal-item-text">
                  <span>${escapeHtml(n.title || 'Nota')}${n.id === curOpenId ? ' (Aberta)' : ''}</span>
                  ${n.body ? `<span class="cmp-modal-item-sub">${escapeHtml(n.body.slice(0, 95))}</span>` : ''}
                </span>
                <span class="cmp-modal-arrow">&rsaquo;</span>
              </button>
            `).join('')}
          </div>
        `}
      </div>
    `;

    modal.body.querySelector('#sab-note-open')?.addEventListener('change', (ev) => {
      keepOpen = Boolean(ev.target.checked);
    });
    modal.body.querySelector('#sab-note-toggle')?.addEventListener('click', () => {
      showNew = !showNew;
      render();
    });
    modal.body.querySelector('#sab-note-title')?.addEventListener('input', (ev) => {
      newTitle = ev.target.value || '';
    });
    modal.body.querySelector('#sab-note-cancel')?.addEventListener('click', closeModal);
    modal.body.querySelector('#sab-note-create')?.addEventListener('click', async () => {
      const saved = await createNoteWithVerse({
        title: newTitle,
        book: ctx.book,
        chapter: ctx.chapter,
        verse: ctx.verse,
        refLabel: ctx.refLabel,
        bibleLabel: ctx.sourceLabel,
        text: cleanText,
        keepOpen
      });
      closeModal();
      if (currentWorkspace === 'bible') renderReader({ resetScroll: false });
      showToast(`Adicionado à nota "${saved.title}".`);
    });
    modal.body.querySelectorAll('[data-sab-note-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nid = btn.getAttribute('data-sab-note-id') || '';
        if (!nid) return;
        const saved = await appendVerseToExistingNote(nid, {
          book: ctx.book,
          chapter: ctx.chapter,
          verse: ctx.verse,
          refLabel: ctx.refLabel,
          bibleLabel: ctx.sourceLabel,
          text: cleanText,
          keepOpen
        });
        closeModal();
        if (currentWorkspace === 'bible') renderReader({ resetScroll: false });
        showToast(`Adicionado à nota "${saved.title}".`);
      });
    });
  }

  render();
}

function sendSelectedTextToStudy(selectedText) {
  const cleanText = String(selectedText || '').trim();
  if (!cleanText) return;

  const ctx = getCurrentSelectionContext();
  const modal = openModalShell({ title: 'Enviar para Estudo' });
  if (!modal || !modal.body) return;

  let studies = listStudies();
  let selectedStudyId = studies[0] ? studies[0].id : '';
  let selectedSectionId = (studies[0] && studies[0].sections && studies[0].sections[0])
    ? studies[0].sections[0].id
    : '';
  let creatingNew = !studies.length;

  function render() {
    studies = listStudies();
    const activeStudy = studies.find((s) => s.id === selectedStudyId) || studies[0] || null;
    if (activeStudy) selectedStudyId = activeStudy.id;
    const sections = activeStudy && Array.isArray(activeStudy.sections) ? activeStudy.sections : [];
    if (sections.length && !sections.some((sc) => sc.id === selectedSectionId)) {
      selectedSectionId = sections[0].id;
    }

    modal.body.innerHTML = `
      <div class="vam-form-stack">
        <div class="vam-preview-box" style="max-height:110px;">
          <strong>${escapeHtml(ctx.refLabel)}${ctx.sourceLabel ? ` (${escapeHtml(ctx.sourceLabel)})` : ''}</strong>\n${escapeHtml(cleanText)}
        </div>

        <div class="vam-row-inline" style="justify-content:space-between;">
          <strong style="font-size:13.5px;">Estudos escritos (${studies.length})</strong>
          <button type="button" class="vam-mini-btn" id="sab-std-toggle">
            ${creatingNew ? 'Escolher estudo existente' : '+ Novo estudo'}
          </button>
        </div>

        ${creatingNew ? `
          <div class="vam-card">
            <input type="text" id="sab-std-title" class="vam-input" placeholder="Título do estudo" />
            <div class="vam-row-inline" style="justify-content:flex-end;">
              <button type="button" class="primary-btn" id="sab-std-create">Criar estudo</button>
            </div>
          </div>
        ` : (studies.length ? `
          <div class="vam-form-stack">
            <select class="vam-select" id="sab-std-select">
              ${studies.map((s) => `<option value="${escapeHtml(s.id)}" ${s.id === selectedStudyId ? 'selected' : ''}>${escapeHtml(s.title)}</option>`).join('')}
            </select>
            <select class="vam-select" id="sab-sec-select">
              ${sections.map((sc) => `<option value="${escapeHtml(sc.id)}" ${sc.id === selectedSectionId ? 'selected' : ''}>${escapeHtml(sc.title)}</option>`).join('')}
            </select>
            <div class="vam-row-inline" style="justify-content:flex-end;">
              <button type="button" class="secondary-btn" id="sab-std-cancel">Cancelar</button>
              <button type="button" class="primary-btn" id="sab-std-save">Enviar ao estudo</button>
            </div>
          </div>
        ` : '')}
      </div>
    `;

    modal.body.querySelector('#sab-std-toggle')?.addEventListener('click', () => {
      creatingNew = !creatingNew;
      render();
    });
    modal.body.querySelector('#sab-std-create')?.addEventListener('click', () => {
      const titleVal = modal.body.querySelector('#sab-std-title')?.value || '';
      const created = createStudy({ title: titleVal });
      selectedStudyId = created.id;
      selectedSectionId = created.sections[0] ? created.sections[0].id : '';
      creatingNew = false;
      render();
    });
    modal.body.querySelector('#sab-std-select')?.addEventListener('change', (ev) => {
      selectedStudyId = ev.target.value || '';
      selectedSectionId = '';
      render();
    });
    modal.body.querySelector('#sab-sec-select')?.addEventListener('change', (ev) => {
      selectedSectionId = ev.target.value || '';
    });
    modal.body.querySelector('#sab-std-cancel')?.addEventListener('click', closeModal);
    modal.body.querySelector('#sab-std-save')?.addEventListener('click', () => {
      if (!selectedStudyId) return;
      const res = addVerseToStudy({
        studyId: selectedStudyId,
        sectionId: selectedSectionId,
        book: ctx.book,
        chapter: ctx.chapter,
        verse: ctx.verse,
        refLabel: ctx.refLabel,
        bibleLabel: ctx.sourceLabel,
        text: cleanText
      });
      closeModal();
      showToast(`Enviado para "${res.study.title}" → ${res.section.title}.`);
    });
  }

  render();
}

function openSettingsSafe(opts = {}) {
  closeShellPopover();
  closeWordActionPopover();
  closeVerseActionsMenu();
  hideSelectionActionBar();
  closeAiQuickAssistant();
  if (MODAL_ROOT_WORKSPACES.has(currentWorkspace)) {
    closeAllDockedWorkspaces();
    markActiveWorkspace(store.getActiveMode());
    syncModeChrome();
  } else {
    document.getElementById('modal-root')?.classList.remove('is-ws-docked');
  }
  openSettingsModal(opts);
}

function openDownloadInboxDialog() {
  closeShellPopover();
  closeWordActionPopover();
  closeVerseActionsMenu();
  hideSelectionActionBar();
  runDownloadInboxCheck({
    manual: true,
    onSourcesUpdated: handleInboxSourcesUpdated,
    onPeopleUpdated: handleInboxPeopleUpdated,
    onMaculaUpdated: handleInboxMaculaUpdated
  }).catch(() => {});
}

function openMaculaPanelDialog({
  book = 0,
  chapter = 0,
  verse = 0,
  initialTab = 'interlinear'
} = {}) {
  closeShellPopover();
  closeWordActionPopover();
  closeVerseActionsMenu();
  hideSelectionActionBar();
  const st = store.getState();
  const targetBook = Number(book) || st.book || 1;
  const targetChapter = Number(chapter) || st.chapter || 1;
  const targetVerse = Number(verse) || st.verse || 1;

  openMaculaVersePanel({
    book: targetBook,
    chapter: targetChapter,
    verse: targetVerse,
    initialTab,
    onLookupDictionary: (term, opts) => openTermInDictionary(term, {
      ...(opts || {}),
      originVerse: targetVerse
    }),
    onNavigateVerse: (parsed) => {
      if (!parsed || !parsed.book) return;
      navigateToBibleReference(parsed, {
        recordHistory: true,
        originVerse: targetVerse
      });
    },
    onAskAiWithGrounding: (prompt) => {
      openGeminiAiDialog({
        initialPrompt: prompt,
        autoSend: true,
        restoreMemory: false
      });
    },
    onOpenInboxSetup: () => openDownloadInboxDialog()
  });
}

function openQuickAiDialog({ initialTab = '' } = {}) {
  closeShellPopover();
  closeWordActionPopover();
  closeVerseActionsMenu();
  hideSelectionActionBar();
  openAiQuickAssistant({
    workspaceHint: currentWorkspace,
    initialTab,
    onOpenFullAi: () => {
      closeModal();
      openGeminiAiDialog({ restoreMemory: true });
    },
    onOpenSettings: (opts) => openSettingsSafe(opts || { initialTab: 'gemini' }),
    onToast: showToast
  });
}

function syncJumpBackButton() {
  const top = jumpHistory.length ? jumpHistory[jumpHistory.length - 1] : null;
  updateBibleBackButton({
    visible: Boolean(top),
    label: top ? top.label : '',
    onBack: () => {
      goBackFromBibleJump();
    },
    onDismiss: () => {
      jumpHistory.length = 0;
    }
  });
}

function pushCurrentBibleJumpOrigin(originVerse = 0) {
  const curState = store.getState();
  const curBible = store.getActiveBible();
  const scrollBox = document.getElementById('reader-scroll');
  const verseNum = Number(originVerse) || curState.verse || 0;

  jumpHistory.push({
    mode: 'bible',
    modulePath: curBible ? curBible.path : '',
    book: curState.book,
    chapter: curState.chapter,
    verse: verseNum,
    scrollTop: scrollBox ? scrollBox.scrollTop : 0,
    label: verseNum
      ? formatReference(curState.book, curState.chapter, verseNum)
      : formatReference(curState.book, curState.chapter)
  });

  if (jumpHistory.length > 25) {
    jumpHistory.shift();
  }
}

function highlightAndScrollToVerse(verseNum, smooth = true) {
  const container = document.getElementById('reader-content');
  if (!container) return false;
  const targetEl = container.querySelector(`.verse-item[data-verse="${Number(verseNum)}"]`);
  if (!targetEl) return false;

  container.querySelectorAll('.verse-item.is-selected, .verse-item.is-jump-target').forEach((el) => {
    el.classList.remove('is-selected', 'is-jump-target');
  });

  targetEl.classList.add('is-selected', 'is-jump-target');
  targetEl.scrollIntoView({
    behavior: smooth ? 'smooth' : 'auto',
    block: 'center'
  });
  return true;
}

function updateCommentaryChrome(meta = {}) {
  const st = store.getState();
  const active = meta.activeModule !== undefined ? meta.activeModule : store.getActiveCommentary();
  const book = meta.book || st.book || 1;
  const chapter = meta.chapter || st.chapter || 1;
  const verse = meta.verse || st.verse || 1;
  const refShort = meta.refShort || formatCompactRef(book, chapter, verse);

  const cmtLabel = document.getElementById('label-active-cmt');
  const refLabel = document.getElementById('label-active-cmt-ref');
  const topPrevSec = document.getElementById('btn-top-prev-cmt-sec');
  const topNextSec = document.getElementById('btn-top-next-cmt-sec');

  if (cmtLabel) {
    cmtLabel.textContent = getPreferredModuleLabel(active, 'Sem Comentário', 'commentary');
  }
  if (refLabel) {
    refLabel.textContent = refShort;
  }
  if (topPrevSec) topPrevSec.disabled = !active;
  if (topNextSec) topNextSec.disabled = !active;
}

function updateDictionaryChrome(meta = {}) {
  const active = meta.activeModule || store.getActiveDictionary();
  const dictLabel = document.getElementById('label-active-dict');
  const entryLabel = document.getElementById('label-active-entry');
  const topPrevEntry = document.getElementById('btn-top-prev-entry');
  const topNextEntry = document.getElementById('btn-top-next-entry');

  if (dictLabel) {
    dictLabel.textContent = getPreferredModuleLabel(active, 'Sem Dicionário', 'dictionary');
  }
  if (entryLabel) {
    entryLabel.textContent = meta.entryWord || (active ? 'Termos' : '—');
  }
  if (topPrevEntry) topPrevEntry.disabled = !active;
  if (topNextEntry) topNextEntry.disabled = !active;
}

function syncModeChrome() {
  const ws = currentWorkspace || store.getActiveMode() || 'bible';
  const isBible = ws === 'bible';
  const isCmt = ws === 'commentary';
  const isDict = ws === 'dictionary';
  const isDockedWs = !READER_WORKSPACES.has(ws);

  closeShellPopover();
  closeWordActionPopover();
  closeVerseActionsMenu();
  hideSelectionActionBar();

  document.getElementById('strip-bible')?.classList.toggle('hidden', !isBible);
  document.getElementById('strip-commentary')?.classList.toggle('hidden', !isCmt);
  document.getElementById('strip-dict')?.classList.toggle('hidden', !isDict);
  document.getElementById('strip-workspace')?.classList.toggle('hidden', !isDockedWs);

  const meta = WORKSPACE_META[ws] || WORKSPACE_META.bible;
  const badge = document.getElementById('main-mode-badge');
  if (badge) {
    badge.className = 'ms-res-badge';
    badge.innerHTML = renderUiIcon(meta.icon, { size: 17 });
  }

  if (isDockedWs) {
    ensureWorkspaceTopbarDefault(ws, meta.label);
  } else if (isDict) {
    clearWorkspaceTopbarOwner();
    updateDictionaryChrome(getDictionaryViewState());
  } else if (isCmt) {
    clearWorkspaceTopbarOwner();
    updateCommentaryChrome(getCommentaryViewState());
  } else {
    clearWorkspaceTopbarOwner();
  }
}

async function enterReaderWorkspace(targetMode, { resetScroll = false } = {}) {
  const next = READER_WORKSPACES.has(targetMode) ? targetMode : 'bible';
  saveCurrentReaderScroll();
  closeAllDockedWorkspaces();

  markActiveWorkspace(next);

  if (store.getActiveMode() !== next) {
    suppressModeAutoLoad = true;
    store.setActiveMode(next);
    suppressModeAutoLoad = false;
  }

  syncModeChrome();
  await renderActiveMode({ resetScroll });
}

async function syncDictionariesFromStore(baseModules = null) {
  if (isSyncingInternalDicts) return;
  isSyncingInternalDicts = true;

  try {
    const internalDicts = await discoverInternalDictionaryModules(baseModules).catch(() => []);

    if (internalDicts.length && typeof store.setModulesOnly === 'function') {
      const currentDicts = store.getDictionaries();
      const currentDictPaths = new Set(currentDicts.map((m) => m.path));
      const missingInternal = internalDicts.filter((m) => m && m.path && !currentDictPaths.has(m.path));

      if (missingInternal.length) {
        const baseList = Array.isArray(baseModules)
          ? baseModules.filter((m) => m && !m.isInternalDictionary)
          : [
              ...store.getBibles(),
              ...store.getCommentaries(),
              ...currentDicts.filter((m) => m && !m.isInternalDictionary)
            ];

        const externalDictPaths = new Set(
          baseList
            .filter((m) => m && m.resourceKind === 'dictionary')
            .map((m) => m.path)
        );
        const toInject = internalDicts.filter((m) => m && m.path && !externalDictPaths.has(m.path));

        if (toInject.length) {
          suppressSourcesUpdated = true;
          try {
            store.setModulesOnly([...baseList, ...toInject]);
          } finally {
            suppressSourcesUpdated = false;
          }
        }
      }
    }

    const allDicts = store.getDictionaries();
    syncDictionaryModules(allDicts);
    const activeDict = store.getActiveDictionary();
    const dState = getDictionaryViewState();
    if (activeDict && dState.activeModulePath !== activeDict.path) {
      setActiveDictionaryModule(activeDict.path, { keepTerm: false, render: false });
    }
    updateDictionaryChrome({ activeModule: activeDict });
  } finally {
    isSyncingInternalDicts = false;
  }
}

async function openEventsForPlaceTarget({ placeName = '', lat = null, lng = null } = {}) {
  const cleanName = String(placeName || '').trim();
  const curState = store.getState();

  try {
    await ensureBiblePlacesLoaded();
    const matched = cleanName ? findPlaceByName(cleanName) : null;
    const placeObj = matched || {
      name: cleanName || 'Local',
      lat: Number.isFinite(Number(lat)) ? Number(lat) : null,
      lng: Number.isFinite(Number(lng)) ? Number(lng) : null
    };

    const evRes = await getEventsForPlace(placeObj, { limit: 60 }).catch(() => ({ events: [], total: 0 }));
    const evList = Array.isArray(evRes && evRes.events) ? evRes.events : [];

    if (evList.length) {
      if (cleanName) {
        showToast(`${evList.length} ${evList.length === 1 ? 'evento ligado' : 'eventos ligados'} a ${placeObj.name || cleanName}`);
      }
      openEventsDialog({
        book: curState.book,
        chapter: curState.chapter,
        verse: curState.verse || 0,
        eventsList: evList,
        initialEventId: evList.length === 1 ? evList[0].id : 0
      });
      return;
    }
  } catch (err) {
    appLogger.warn('PLACE_EVENTS', `Falha ao buscar eventos para "${cleanName}"`, err);
  }

  if (cleanName) {
    showToast(`Nenhum evento específico encontrado para "${cleanName}"; abrindo linha do tempo.`);
  }
  openEventsDialog({ initialMode: 'timeline', restoreMemory: true });
}

function openLibraryDialog({ restoreMemory = true } = {}) {
  saveCurrentReaderScroll();
  closeShellPopover();
  closeWordActionPopover();
  closeAllDockedWorkspaces({ keep: 'library' });

  markActiveWorkspace('library');
  syncModeChrome();

  openLibraryModal({
    docked: true,
    restoreMemory,
    onNavigateBible: (parsed) => {
      if (!parsed || !parsed.book) return;
      navigateToBibleReference(parsed, { recordHistory: true });
    },
    onToast: showToast
  });
}

function openExegesisDialog({
  initialTab = '',
  restoreMemory = false
} = {}) {
  saveCurrentReaderScroll();
  closeShellPopover();
  closeWordActionPopover();
  closeAllDockedWorkspaces({ keep: 'exegesis' });

  markActiveWorkspace('exegesis');
  syncModeChrome();

  const shouldRestore = restoreMemory || !initialTab;

  openExegesisModal({
    initialTab,
    docked: true,
    restoreMemory: shouldRestore,
    onOpenBible: async (biblePath) => {
      if (!biblePath) return;
      saveCurrentReaderScroll();
      closeAllDockedWorkspaces();
      recordRecentModule('bible', biblePath);
      markActiveWorkspace('bible');

      const curBible = store.getActiveBible();
      const switched = !curBible || curBible.path !== biblePath;
      const targetMod = store.getBibles().find((m) => m.path === biblePath);

      if (store.getActiveMode() !== 'bible') {
        suppressModeAutoLoad = true;
        store.setActiveMode('bible');
        suppressModeAutoLoad = false;
      }

      if (switched) {
        suppressModuleAutoLoad = true;
        store.setActiveModule(biblePath);
        suppressModuleAutoLoad = false;
        setWorkspaceScroll('bible', 0);
      }

      if (targetMod) {
        try {
          const availBooks = await loadBooksForBible(targetMod);
          const curSt = store.getState();
          if (availBooks.length && !availBooks.includes(curSt.book)) {
            suppressLocationAutoLoad = true;
            store.setLocation(availBooks[0], 1, 1);
            suppressLocationAutoLoad = false;
            updateLastBibleRef(availBooks[0], 1, 1);
            showToast(`${getPreferredModuleLabel(targetMod, 'Bíblia', 'bible')} aberta em ${getBookName(availBooks[0])} 1.`);
          }
        } catch (err) {
          // Segue para renderReader
        }
      }

      syncModeChrome();
      await renderReader({ resetScroll: switched });
    },
    onOpenDictionary: async (dictPath) => {
      if (!dictPath) return;
      saveCurrentReaderScroll();
      closeAllDockedWorkspaces();
      recordRecentModule('dictionary', dictPath);
      markActiveWorkspace('dictionary');

      if (store.getActiveMode() !== 'dictionary') {
        suppressModeAutoLoad = true;
        store.setActiveMode('dictionary');
        suppressModeAutoLoad = false;
      }

      store.setActiveDictionary(dictPath, { silent: true });
      patchWorkspaceState('dictionary', { lastModulePath: dictPath });
      setWorkspaceScroll('dictionary', 0);
      syncModeChrome();

      await setActiveDictionaryModule(dictPath, {
        keepTerm: false,
        clearFilter: true,
        render: true
      });
    }
  });
}

function openMapsDialog(
  markerInfo = null,
  initialPlace = null,
  { initialDrawer = '', initialRouteId = '', restoreMemory = false } = {}
) {
  saveCurrentReaderScroll();
  closeShellPopover();
  closeWordActionPopover();
  closeAllDockedWorkspaces({ keep: 'maps' });

  markActiveWorkspace('maps');
  syncModeChrome();

  const curState = store.getState();
  const targetBook = (markerInfo && Number(markerInfo.book)) || curState.book || 0;
  const targetChapter = (markerInfo && Number(markerInfo.chapter)) || curState.chapter || 0;
  const targetVerse = (markerInfo && Number(markerInfo.verse)) || curState.verse || 0;
  const shouldRestore = restoreMemory || (!markerInfo && !initialPlace && !initialDrawer && !initialRouteId);

  openMapViewerModal({
    markerInfo,
    initialPlace,
    initialDrawer,
    initialRouteId,
    docked: true,
    restoreMemory: shouldRestore,
    onMapsDirectoryChanged: () => {
      if (store.getActiveMode() === 'bible') {
        renderReader({ resetScroll: false });
      }
    },
    onOpenPhotos: (payload) => {
      openPhotosDialog({ ...(payload || {}), restoreMemory: false });
    },
    onOpenPerson: ({ personId = 0 } = {}) => {
      if (!personId) return;
      openPeopleDialog({
        book: targetBook,
        chapter: targetChapter,
        verse: targetVerse,
        initialPersonId: personId,
        initialMode: 'family'
      });
    },
    onOpenEvent: ({ eventId = 0 } = {}) => {
      if (!eventId) return;
      openEventsDialog({
        book: targetBook,
        chapter: targetChapter,
        verse: targetVerse,
        initialEventId: eventId
      });
    },
    onOpenPlaceEvents: (payload) => {
      openEventsForPlaceTarget(payload);
    },
    onNavigateBible: (parsed) => {
      if (!parsed || !parsed.book) return;
      navigateToBibleReference(parsed, {
        recordHistory: true,
        originVerse: targetVerse
      });
    }
  });
}

function openPhotosDialog({
  markerInfo = null,
  initialPlace = null,
  initialQuery = '',
  initialTab = '',
  initialPlateId = '',
  restoreMemory = false
} = {}) {
  saveCurrentReaderScroll();
  closeShellPopover();
  closeWordActionPopover();
  closeAllDockedWorkspaces({ keep: 'photos' });

  markActiveWorkspace('photos');
  syncModeChrome();

  const curState = store.getState();
  const originVerse = (markerInfo && Number(markerInfo.verse)) || curState.verse || 0;
  const shouldRestore = restoreMemory || (!markerInfo && !initialPlace && !initialQuery && !initialTab && !initialPlateId);

  openPhotoViewerModal({
    markerInfo,
    initialPlace,
    initialQuery,
    initialTab,
    initialPlateId,
    docked: true,
    restoreMemory: shouldRestore,
    onDirectoryChanged: () => {
      if (store.getActiveMode() === 'bible') {
        renderReader({ resetScroll: false });
      }
    },
    onBackToMap: () => {
      openMapsDialog(markerInfo, initialPlace, { restoreMemory: !markerInfo && !initialPlace });
    },
    onOpenMapPlace: (payload) => {
      if (!payload) {
        openMapsDialog(null, null, { restoreMemory: true });
        return;
      }
      openPersonPlaceTarget({
        name: payload.name || '',
        lat: payload.lat ?? null,
        lon: payload.lng ?? payload.lon ?? null
      });
    },
    onOpenMapRoute: (routeId) => {
      openMapsDialog(null, null, {
        initialDrawer: 'routes',
        initialRouteId: routeId || ''
      });
    },
    onOpenBibleRef: (parsed) => {
      if (!parsed || !parsed.book) return;
      navigateToBibleReference(parsed, {
        recordHistory: true,
        originVerse
      });
    },
    onOpenEvents: (payload) => {
      openEventsForPlaceTarget(payload);
    }
  });
}

async function openPersonPlaceTarget({
  name = '',
  originalName = '',
  lat = null,
  lon = null,
  personName = '',
  relationKind = 'Local'
} = {}) {
  const cleanName = String(name || '').trim();
  const cleanOrig = String(originalName || '').trim();
  if (!cleanName && !cleanOrig) return;

  const hasDirectCoords =
    lat !== null && lon !== null &&
    Number.isFinite(Number(lat)) && Number.isFinite(Number(lon));

  try {
    await ensureBiblePlacesLoaded();
    const gazetteerPlace =
      (cleanName ? findPlaceByName(cleanName) : null) ||
      (cleanOrig ? findPlaceByName(cleanOrig) : null);

    if (gazetteerPlace) {
      const gazHasCoords =
        Number.isFinite(Number(gazetteerPlace.lat)) &&
        Number.isFinite(Number(gazetteerPlace.lng ?? gazetteerPlace.lon));
      const targetPlace = !gazHasCoords && hasDirectCoords
        ? { ...gazetteerPlace, lat: Number(lat), lng: Number(lon), lon: Number(lon) }
        : gazetteerPlace;

      if (personName) {
        showToast(`${relationKind} de ${personName}: ${targetPlace.name || cleanName || cleanOrig}`);
      }
      openMapsDialog(null, targetPlace);
      return;
    }
  } catch (err) {
    appLogger.warn('PEOPLE_PLACE', `Falha ao localizar "${cleanName || cleanOrig}" no gazetteer`, err);
  }

  if (hasDirectCoords) {
    const directPlace = {
      name: cleanName || cleanOrig,
      originalName: cleanOrig || cleanName,
      nameEn: cleanOrig || cleanName,
      enName: cleanOrig || cleanName,
      lat: Number(lat),
      lng: Number(lon),
      lon: Number(lon)
    };
    if (personName) {
      showToast(`${relationKind} de ${personName}: ${directPlace.name}`);
    }
    openMapsDialog(null, directPlace);
    return;
  }

  showToast(`Local "${cleanName || cleanOrig}" sem coordenada exata; abrindo atlas de mapas.`);
  openMapsDialog(null, null, { restoreMemory: true });
}

function buildPersonDictionaryCandidates(term, fallbackTerms = [], originalName = '') {
  const candidates = [];
  const seen = new Set();

  const pushUnique = (val) => {
    const clean = String(val || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(clean);
  };

  const pushWithRomanVariants = (val) => {
    const clean = String(val || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    pushUnique(clean);

    const romanNoDot = /^(.+?)\s+(I|II|III|IV)$/i.exec(clean);
    if (romanNoDot) {
      pushUnique(`${romanNoDot[1]} ${romanNoDot[2].toUpperCase()}.`);
      pushUnique(romanNoDot[1]);
      return;
    }

    const romanWithDot = /^(.+?)\s+(I|II|III|IV)\.$/i.exec(clean);
    if (romanWithDot) {
      pushUnique(`${romanWithDot[1]} ${romanWithDot[2].toUpperCase()}`);
      pushUnique(romanWithDot[1]);
    }
  };

  pushWithRomanVariants(term);
  if (Array.isArray(fallbackTerms)) {
    for (const ft of fallbackTerms) {
      pushWithRomanVariants(ft);
    }
  }

  const asciiPrimary = stripDiacriticsPreserveCase(term);
  if (asciiPrimary && asciiPrimary.toLowerCase() !== String(term || '').trim().toLowerCase()) {
    pushUnique(asciiPrimary);
  }

  pushWithRomanVariants(originalName);
  return candidates.slice(0, 10);
}

async function openPersonInDictionary(
  term,
  { fallbackTerms = [], originalName = '', originVerse = 0 } = {}
) {
  const dicts = store.getDictionaries();
  if (!dicts.length) {
    showToast('Adicione um dicionário (.dct.mybible) em Configurações → Fontes.');
    openSettingsSafe({ initialTab: 'sources', initialKind: 'dictionary' });
    return;
  }

  const candidates = buildPersonDictionaryCandidates(term, fallbackTerms, originalName);
  if (!candidates.length) return;

  saveCurrentReaderScroll();
  closeAllDockedWorkspaces();

  if (store.getActiveMode() === 'bible') {
    pushCurrentBibleJumpOrigin(originVerse || store.getState().verse || 0);
  }

  markActiveWorkspace('dictionary');
  if (store.getActiveMode() !== 'dictionary') {
    suppressModeAutoLoad = true;
    store.setActiveMode('dictionary');
    suppressModeAutoLoad = false;
  }

  syncModeChrome();

  let opened = null;
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const isLast = i === candidates.length - 1;
    const hit = await openDictionaryEntry(candidate, {
      moduleHint: 'person',
      pushHistory: true,
      fallbackAll: true,
      silentNotFound: !isLast
    });
    if (hit) {
      opened = hit;
      break;
    }
  }

  if (opened && opened.modulePath) {
    recordRecentModule('dictionary', opened.modulePath);
    store.setActiveDictionary(opened.modulePath, { silent: true });
    patchWorkspaceState('dictionary', {
      lastWord: opened.word || candidates[0],
      lastModulePath: opened.modulePath
    });
    setWorkspaceScroll('dictionary', 0);
    updateDictionaryChrome({
      activeModule: store.getDictionaries().find((m) => m.path === opened.modulePath) || null,
      entryWord: opened.word || candidates[0]
    });
  }

  syncJumpBackButton();
}

async function openWordInDictionary(term, { cleanTerm = '', originVerse = 0 } = {}) {
  const dicts = store.getDictionaries();
  if (!dicts.length) {
    showToast('Adicione um dicionário (.dct.mybible) em Configurações → Fontes.');
    openSettingsSafe({ initialTab: 'sources', initialKind: 'dictionary' });
    return;
  }

  const candidates = [];
  const pushCandidate = (val) => {
    const clean = String(val || '').trim();
    if (!clean) return;
    if (!candidates.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      candidates.push(clean);
    }
  };

  pushCandidate(term);
  pushCandidate(cleanTerm);
  if (!candidates.length) return;

  saveCurrentReaderScroll();
  closeAllDockedWorkspaces();

  if (store.getActiveMode() === 'bible') {
    pushCurrentBibleJumpOrigin(originVerse || store.getState().verse || 0);
  }

  markActiveWorkspace('dictionary');
  if (store.getActiveMode() !== 'dictionary') {
    suppressModeAutoLoad = true;
    store.setActiveMode('dictionary');
    suppressModeAutoLoad = false;
  }

  syncModeChrome();

  let opened = null;
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const isLast = i === candidates.length - 1;
    const hit = await openDictionaryEntry(candidate, {
      pushHistory: true,
      fallbackAll: true,
      silentNotFound: !isLast
    });
    if (hit) {
      opened = hit;
      break;
    }
  }

  if (opened && opened.modulePath) {
    recordRecentModule('dictionary', opened.modulePath);
    store.setActiveDictionary(opened.modulePath, { silent: true });
    patchWorkspaceState('dictionary', {
      lastWord: opened.word || candidates[0],
      lastModulePath: opened.modulePath
    });
    setWorkspaceScroll('dictionary', 0);
    updateDictionaryChrome({
      activeModule: store.getDictionaries().find((m) => m.path === opened.modulePath) || null,
      entryWord: opened.word || candidates[0]
    });
  }

  syncJumpBackButton();
}

async function resolveWordContextLinks(wordInfo) {
  if (!wordInfo || !wordInfo.word || wordInfo.isRtl) return null;

  const raw = String(wordInfo.cleanWord || wordInfo.word || '').trim();
  if (raw.length < 2 || !/[A-Za-zÀ-ÿ]/.test(raw)) return null;

  const norm = normalizeAscii(raw);
  if (!norm || norm.length < 2 || CONTEXT_STOPWORDS.has(norm)) return null;

  const result = { person: null, place: null };

  const [peopleHits] = await Promise.all([
    searchPeople(raw, 15).catch(() => []),
    ensureBiblePlacesLoaded().catch(() => false)
  ]);

  if (Array.isArray(peopleHits) && peopleHits.length) {
    const exactPerson = peopleHits.find((p) => {
      if (!p || !p.id) return false;
      const origNorm = normalizeAscii(p.originalName);
      if (origNorm === 'god' || origNorm === 'holy spirit') return false;
      if (normalizeAscii(p.name) === norm || origNorm === norm) return true;
      if (Array.isArray(p.alsoCalled)) {
        return p.alsoCalled.some(
          (al) => normalizeAscii(al.name) === norm || normalizeAscii(al.originalName) === norm
        );
      }
      return false;
    });
    if (exactPerson) {
      result.person = exactPerson;
    }
  }

  try {
    const candidatePlace = findPlaceByName(raw);
    if (candidatePlace && candidatePlace.name) {
      const pNameNorm = normalizeAscii(candidatePlace.name);
      const pOrigNorm = normalizeAscii(candidatePlace.originalName || candidatePlace.nameEn || candidatePlace.enName || '');
      const aliasExact = Array.isArray(candidatePlace.aliases) && candidatePlace.aliases.some(
        (al) => normalizeAscii(al) === norm
      );
      if (pNameNorm === norm || pOrigNorm === norm || aliasExact) {
        result.place = candidatePlace;
      }
    }
  } catch (err) {
    // Ignora falha na busca de localidade
  }

  return (result.person || result.place) ? result : null;
}

function handleTapUnlinkedWord({
  book = 0,
  chapter = 0,
  verse = 0,
  wordInfo = null,
  verseText = '',
  bibleLabel = ''
} = {}) {
  if (!wordInfo || !wordInfo.word) return;
  closeShellPopover();
  closeVerseActionsMenu();

  openWordActionPopover({
    wordInfo,
    book,
    chapter,
    verse,
    verseText,
    bibleLabel,
    onLookupDictionary: (term, opts) => {
      openWordInDictionary(term, {
        cleanTerm: (opts && opts.cleanTerm) || '',
        originVerse: (opts && opts.originVerse) || verse || 0
      });
    },
    onSearchAllDictionaries: (term) => {
      openUnifiedSearchDialog({
        kind: 'dictionary',
        initialQuery: term,
        autoRun: true,
        searchAll: true
      });
    },
    onSearchBible: (term) => {
      openUnifiedSearchDialog({
        kind: 'bible',
        initialQuery: term,
        autoRun: true
      });
    },
    onSearchCommentaries: (term) => {
      openUnifiedSearchDialog({
        kind: 'commentary',
        initialQuery: term,
        autoRun: true
      });
    },
    onLookupStrong: (code) => {
      openTermInDictionary(code, { moduleHint: 'strong', originVerse: verse });
    },
    onLookupMorph: (code) => {
      openTermInDictionary(code, { moduleHint: 'morph', originVerse: verse });
    },
    onCopySuccess: (msg) => {
      showToast(msg);
    },
    resolveContextLinks: (info) => resolveWordContextLinks(info),
    onOpenPerson: (person) => {
      if (!person || !person.id) return;
      openPeopleDialog({
        book,
        chapter,
        verse,
        initialPersonId: person.id,
        initialMode: 'family'
      });
    },
    onOpenPlace: (place) => {
      if (!place) return;
      openMapsDialog(null, place);
    }
  });
}

function openShebanqFreqDialog(payload = {}) {
  closeShellPopover();
  closeWordActionPopover();
  closeVerseActionsMenu();
  const originVerse = Number(payload && payload.originVerse) || store.getState().verse || 0;

  openShebanqFreqModal({
    ...(payload || {}),
    originVerse,
    onOpenDictionaryEntry: ({ modulePath = '', word = '', originVerse: entryOriginVerse = 0 } = {}) => {
      if (!modulePath || !word) return;
      store.setActiveDictionary(modulePath, { silent: true });
      openCompanionEntryInDictionary(modulePath, word, Number(entryOriginVerse) || originVerse);
    },
    onSearchBible: (query) => {
      if (!query) return;
      openUnifiedSearchDialog({
        kind: 'bible',
        initialQuery: query,
        autoRun: true
      });
    }
  });
}

function openPeopleDialog({
  book = 0,
  chapter = 0,
  verse = 0,
  peopleList = [],
  initialPersonId = 0,
  initialMode = '',
  initialGroupIndex = -1,
  restoreMemory = false
} = {}) {
  saveCurrentReaderScroll();
  closeShellPopover();
  closeWordActionPopover();
  closeAllDockedWorkspaces({ keep: 'people' });

  markActiveWorkspace('people');
  syncModeChrome();

  const parsedGroupIdx =
    initialGroupIndex !== undefined && initialGroupIndex !== null && initialGroupIndex !== ''
      ? Number(initialGroupIndex)
      : -1;
  const hasExplicit = Boolean(
    Number(initialPersonId) > 0 ||
    (Array.isArray(peopleList) && peopleList.length > 0) ||
    (Number.isInteger(parsedGroupIdx) && parsedGroupIdx >= 0) ||
    Boolean(initialMode)
  );
  const shouldRestore = restoreMemory || !hasExplicit;

  openPeopleTreeModal({
    book,
    chapter,
    verse,
    peopleList,
    initialPersonId,
    initialMode,
    initialGroupIndex,
    docked: true,
    restoreMemory: shouldRestore,
    onNavigateBible: (parsed) => {
      navigateToBibleReference(parsed, {
        recordHistory: true,
        originVerse: Number(verse) || 0
      });
    },
    onLookupDictionary: (term, opts) => {
      openPersonInDictionary(term, {
        ...(opts || {}),
        originVerse: (opts && opts.originVerse) || verse || 0
      });
    },
    onOpenPlace: (payload) => {
      openPersonPlaceTarget(payload);
    },
    onOpenSources: () => openSettingsSafe({
      initialTab: 'sources',
      initialKind: 'people'
    })
  });
}

async function openEventPersonTarget({ name = '', originalName = '', originVerse = 0 } = {}) {
  const cleanName = String(name || '').trim();
  const cleanOrig = String(originalName || '').trim();
  const primaryQuery = cleanOrig || cleanName;
  if (!primaryQuery) return;

  try {
    let hits = await searchPeople(primaryQuery, 20);
    if ((!hits || !hits.length) && cleanName && cleanName !== primaryQuery) {
      hits = await searchPeople(cleanName, 20);
    }

    if (Array.isArray(hits) && hits.length) {
      const normName = normalizeAscii(cleanName);
      const normOrig = normalizeAscii(cleanOrig);
      const best =
        hits.find((p) => normOrig && normalizeAscii(p.originalName) === normOrig) ||
        hits.find((p) => normName && normalizeAscii(p.name) === normName) ||
        hits.find((p) => Array.isArray(p.alsoCalled) && p.alsoCalled.some(
          (al) => (normName && normalizeAscii(al.name) === normName) ||
            (normOrig && normalizeAscii(al.originalName) === normOrig)
        )) ||
        hits[0];

      if (best && best.id > 0) {
        const curState = store.getState();
        openPeopleDialog({
          book: curState.book,
          chapter: curState.chapter,
          verse: originVerse || curState.verse || 0,
          initialPersonId: best.id,
          initialMode: 'family'
        });
        return;
      }
    }
  } catch (err) {
    appLogger.warn('EVENTS_PERSON', `Falha ao localizar "${primaryQuery}" na genealogia`, err);
  }

  openPersonInDictionary(cleanName || cleanOrig, {
    originalName: cleanOrig,
    originVerse
  });
}

async function openEventPlaceTarget({ name = '', originalName = '' } = {}) {
  const cleanName = String(name || '').trim();
  const cleanOrig = String(originalName || '').trim();
  if (!cleanName && !cleanOrig) return;

  try {
    await ensureBiblePlacesLoaded();
    const place =
      (cleanName ? findPlaceByName(cleanName) : null) ||
      (cleanOrig ? findPlaceByName(cleanOrig) : null);

    if (place) {
      openMapsDialog(null, place);
      return;
    }
  } catch (err) {
    appLogger.warn('EVENTS_PLACE', `Falha ao localizar "${cleanName || cleanOrig}" no mapa`, err);
  }

  showToast(`Local "${cleanName || cleanOrig}" sem coordenada exata; abrindo atlas de mapas.`);
  openMapsDialog(null, null, { restoreMemory: true });
}

function openEventsDialog({
  book = 0,
  chapter = 0,
  verse = 0,
  eventsList = [],
  initialEventId = 0,
  initialMode = '',
  restoreMemory = false
} = {}) {
  saveCurrentReaderScroll();
  closeShellPopover();
  closeWordActionPopover();
  closeAllDockedWorkspaces({ keep: 'timeline' });

  markActiveWorkspace('timeline');
  syncModeChrome();

  const hasExplicit = Boolean(Number(initialEventId) > 0 || (Array.isArray(eventsList) && eventsList.length > 0));
  const shouldRestore = restoreMemory || !hasExplicit;

  openEventsTimelineModal({
    book,
    chapter,
    verse,
    eventsList,
    initialEventId,
    initialMode,
    docked: true,
    restoreMemory: shouldRestore,
    onNavigateBible: (parsed) => {
      navigateToBibleReference(parsed, {
        recordHistory: true,
        originVerse: Number(verse) || 0
      });
    },
    onOpenPerson: (payload) => {
      openEventPersonTarget(payload);
    },
    onOpenPlace: (payload) => {
      openEventPlaceTarget(payload);
    }
  });
}

function openVisualStudioDialog({
  initialTab = '',
  initialScopeType = '',
  initialBook = 0,
  initialChapter = 0,
  initialGroupId = '',
  restoreMemory = false
} = {}) {
  saveCurrentReaderScroll();
  closeShellPopover();
  closeWordActionPopover();
  closeAllDockedWorkspaces({ keep: 'visual_studio' });

  markActiveWorkspace('visual_studio');
  syncModeChrome();

  const st = store.getState();
  const hasExplicit = Boolean(initialTab || initialScopeType || Number(initialBook) > 0 || Number(initialChapter) > 0);
  const shouldRestore = restoreMemory || !hasExplicit;

  openVisualStudioModal({
    initialTab,
    initialScopeType,
    initialBook: Number(initialBook) || 0,
    initialChapter: Number(initialChapter) || 0,
    initialGroupId,
    docked: true,
    restoreMemory: shouldRestore,
    onNavigateVerse: ({ book, chapter, verse }) => {
      if (!book || !chapter) return;
      navigateToBibleReference(
        { book, chapter, verse: verse || 1 },
        { recordHistory: true, originVerse: st.verse || 0 }
      );
    },
    onLookupDictionary: (term, opts) => {
      openTermInDictionary(term, {
        ...(opts || {}),
        originVerse: st.verse || 0
      });
    }
  });
}

function openSacrificesDialog({
  book = 0,
  chapter = 0,
  verse = 0,
  initialTab = '',
  restoreMemory = false
} = {}) {
  saveCurrentReaderScroll();
  closeShellPopover();
  closeWordActionPopover();
  closeAllDockedWorkspaces({ keep: 'sacrifices' });

  markActiveWorkspace('sacrifices');
  syncModeChrome();

  const st = store.getState();
  const targetBook = Number(book) || st.book || 1;
  const targetChapter = Number(chapter) || st.chapter || 1;
  const targetVerse = Number(verse) || st.verse || 1;
  const hasExplicit = Boolean(
    initialTab || Number(book) > 0 || Number(chapter) > 0 || Number(verse) > 0
  );
  const shouldRestore = restoreMemory || !hasExplicit;

  openSacrificesWorkspaceModal({
    book: targetBook,
    chapter: targetChapter,
    verse: targetVerse,
    initialTab,
    docked: true,
    restoreMemory: shouldRestore,
    onNavigateBible: (parsed) => {
      if (!parsed || !parsed.book) return;
      navigateToBibleReference(parsed, {
        recordHistory: true,
        originVerse: st.verse || 0
      });
    },
    onLookupDictionary: (term, opts) => {
      openTermInDictionary(term, {
        ...(opts || {}),
        originVerse: st.verse || 0
      });
    },
    onAskAiWithGrounding: (prompt) => {
      openGeminiAiDialog({
        initialPrompt: prompt,
        autoSend: true,
        restoreMemory: false
      });
    },
    onOpenDownloadInbox: () => openDownloadInboxDialog()
  });
}

function openGeminiAiDialog({
  initialPrompt = '',
  initialMode = '',
  autoSend = false,
  restoreMemory = true
} = {}) {
  saveCurrentReaderScroll();
  closeShellPopover();
  closeWordActionPopover();
  closeAllDockedWorkspaces({ keep: 'gemini_ai' });

  markActiveWorkspace('gemini_ai');
  syncModeChrome();

  const st = store.getState();

  openGeminiStudioModal({
    initialPrompt,
    initialMode,
    autoSend: Boolean(autoSend),
    docked: true,
    restoreMemory,
    onNavigateVerse: ({ book, chapter, verse }) => {
      if (!book || !chapter) return;
      navigateToBibleReference(
        { book, chapter, verse: verse || 1 },
        { recordHistory: true, originVerse: st.verse || 0 }
      );
    },
    onOpenSettings: (opts) => openSettingsSafe(opts || { initialTab: 'gemini' }),
    onToast: showToast
  });
}

function openXrefsDialog({
  book = 0,
  chapter = 0,
  verse = 0,
  xrefsList = null,
  originText = '',
  originBibleLabel = ''
} = {}) {
  closeShellPopover();
  closeWordActionPopover();
  closeVerseActionsMenu();
  const st = store.getState();
  const targetBook = Number(book) || st.book || 1;
  const targetChapter = Number(chapter) || st.chapter || 1;
  const targetVerse = Number(verse) || st.verse || 1;

  openXrefModal({
    book: targetBook,
    chapter: targetChapter,
    verse: targetVerse,
    xrefsList,
    originText,
    originBibleLabel,
    onNavigateBible: (parsed) => {
      navigateToBibleReference(parsed, {
        recordHistory: true,
        originVerse: targetVerse
      });
    }
  });
}

function openCommentaryPickerFrom(anchorEl = null) {
  const st = store.getState();
  const targetAnchor = anchorEl || document.getElementById('btn-cmt-picker');
  openModuleDropdown({
    kind: 'commentary',
    anchorEl: targetAnchor,
    passage: {
      book: st.book || 1,
      chapter: st.chapter || 1,
      verse: st.verse || 1
    },
    onSelect: (path) => {
      recordRecentModule('commentary', path);
      store.setActiveCommentary(path);
    },
    onOpenSources: () => openSettingsSafe({ initialTab: 'sources', initialKind: 'commentary' })
  });
}

async function openCommentaryFromSearch({
  modulePath = '',
  book = 1,
  chapter = 1,
  verse = 1,
  fromVerse = 0,
  toVerse = 0,
  scopeKind = 'verse'
} = {}) {
  saveCurrentReaderScroll();
  closeAllDockedWorkspaces();

  if (store.getActiveMode() === 'bible') {
    pushCurrentBibleJumpOrigin(store.getState().verse || 0);
  }

  const isIntro = scopeKind === 'bookIntro' || Number(chapter) <= 0;
  const safeBook = Number(book) > 0 ? Number(book) : 1;
  const safeChapter = isIntro ? 1 : (Number(chapter) > 0 ? Number(chapter) : 1);
  const safeVerse = isIntro ? 1 : (Number(verse) > 0 ? Number(verse) : (Number(fromVerse) > 0 ? Number(fromVerse) : 1));

  markActiveWorkspace('commentary');
  if (store.getActiveMode() !== 'commentary') {
    suppressModeAutoLoad = true;
    store.setActiveMode('commentary');
    suppressModeAutoLoad = false;
  }

  if (modulePath) {
    recordRecentModule('commentary', modulePath);
    store.setActiveCommentary(modulePath, { silent: true });
  }

  suppressLocationAutoLoad = true;
  store.setLocation(safeBook, safeChapter, safeVerse);
  suppressLocationAutoLoad = false;

  markCommentarySynced(safeBook, safeChapter, safeVerse);
  setWorkspaceScroll('commentary', 0);

  syncModeChrome();
  await renderCommentaryView({
    resetScroll: true,
    showIntro: isIntro,
    explicitSection: isIntro
      ? null
      : {
          book: safeBook,
          chapter: safeChapter,
          fromVerse: Number(fromVerse) || 0,
          toVerse: Number(toVerse) || 0
        }
  });
  syncJumpBackButton();
}

async function openDictionaryFromSearch({ modulePath = '', word = '' } = {}) {
  if (!word) return;
  saveCurrentReaderScroll();
  closeAllDockedWorkspaces();

  if (store.getActiveMode() === 'bible') {
    pushCurrentBibleJumpOrigin(store.getState().verse || 0);
  }

  markActiveWorkspace('dictionary');
  if (store.getActiveMode() !== 'dictionary') {
    suppressModeAutoLoad = true;
    store.setActiveMode('dictionary');
    suppressModeAutoLoad = false;
  }

  if (modulePath) {
    recordRecentModule('dictionary', modulePath);
    store.setActiveDictionary(modulePath, { silent: true });
  }

  syncModeChrome();
  await openDictionaryEntry(word, {
    modulePath: modulePath || '',
    pushHistory: true,
    fallbackAll: !modulePath,
    directWord: true
  });
  patchWorkspaceState('dictionary', {
    lastWord: word,
    lastModulePath: modulePath || (store.getActiveDictionary()?.path || '')
  });
  setWorkspaceScroll('dictionary', 0);
  syncJumpBackButton();
}

function openUnifiedSearchDialog({
  kind = '',
  initialQuery = '',
  autoRun = false,
  searchAll = false,
  restoreMemory = false
} = {}) {
  saveCurrentReaderScroll();
  closeShellPopover();
  closeWordActionPopover();
  closeAllDockedWorkspaces({ keep: 'search' });

  markActiveWorkspace('search');
  syncModeChrome();

  const shouldRestore = restoreMemory || (!initialQuery && !autoRun);

  openUnifiedSearchModal({
    initialKind: kind,
    initialQuery,
    autoRun,
    searchAll,
    docked: true,
    restoreMemory: shouldRestore,
    onNavigateVerse: ({ modulePath, book, chapter, verse }) => {
      navigateToBibleReference(
        { book, chapter, verse, preferredModulePath: modulePath || '' },
        { recordHistory: true }
      );
    },
    onNavigateCommentary: (payload) => {
      openCommentaryFromSearch(payload);
    },
    onNavigateDictionary: (payload) => {
      openDictionaryFromSearch(payload);
    },
    onOpenSources: (targetKind) => openSettingsSafe({
      initialTab: 'sources',
      initialKind: targetKind || store.getActiveMode()
    }),
    onOpenLogs: () => openSettingsSafe({ initialTab: 'system' })
  });
}

async function openCompanionEntryInDictionary(modulePath, entryWord, originVerse = 0) {
  saveCurrentReaderScroll();
  closeAllDockedWorkspaces();

  if (store.getActiveMode() === 'bible') {
    pushCurrentBibleJumpOrigin(originVerse);
  }

  markActiveWorkspace('dictionary');
  if (store.getActiveMode() !== 'dictionary') {
    suppressModeAutoLoad = true;
    store.setActiveMode('dictionary');
    suppressModeAutoLoad = false;
  }

  recordRecentModule('dictionary', modulePath);
  store.setActiveDictionary(modulePath, { silent: true });
  syncModeChrome();
  await openDictionaryEntry(entryWord, {
    modulePath,
    pushHistory: true,
    fallbackAll: false,
    directWord: true
  });
  patchWorkspaceState('dictionary', {
    lastWord: entryWord,
    lastModulePath: modulePath
  });
  setWorkspaceScroll('dictionary', 0);
  syncJumpBackButton();
}

function handleOpenCompanionGroup({ verseObj, group, refLabel }) {
  if (!group || !group.module || !Array.isArray(group.entries) || !group.entries.length) {
    return;
  }

  const originVerse = verseObj ? Number(verseObj.verse) || 0 : 0;

  if (group.entries.length === 1) {
    openCompanionEntryInDictionary(group.module.path, group.entries[0], originVerse);
    return;
  }

  closeShellPopover();
  closeWordActionPopover();
  closeVerseActionsMenu();
  const modal = openModalShell({ title: `${group.label} — ${refLabel}` });
  if (!modal || !modal.body) return;

  modal.body.innerHTML =
    '<div class="cmp-modal-list">' +
      group.entries.map((entry, idx) => (
        `<button type="button" class="cmp-modal-item" data-cmp-entry-idx="${idx}">` +
          `<span>${escapeHtml(entry)}</span>` +
          '<span class="cmp-modal-arrow">&rsaquo;</span>' +
        '</button>'
      )).join('') +
    '</div>';

  modal.body.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-cmp-entry-idx]');
    if (!btn) return;
    const idx = Number(btn.getAttribute('data-cmp-entry-idx'));
    const chosen = group.entries[idx];
    if (!chosen) return;
    closeModal();
    openCompanionEntryInDictionary(group.module.path, chosen, originVerse);
  });
}

async function findBibleContainingBook(bookId, preferredModulePath = '') {
  const active = store.getActiveBible();
  const allList = store.getBibles();

  if (preferredModulePath) {
    const preferred = allList.find((m) => m.path === preferredModulePath);
    if (preferred) {
      try {
        const prefBooks = await loadBooksForBible(preferred);
        if (prefBooks.includes(bookId)) {
          return {
            bible: preferred,
            books: prefBooks,
            switched: !active || active.path !== preferred.path
          };
        }
      } catch (err) {
        // Segue para fallback na Bíblia ativa / demais Bíblias
      }
    }
  }

  if (active) {
    const activeBooks = await loadBooksForBible(active);
    if (activeBooks.includes(bookId)) {
      return { bible: active, books: activeBooks, switched: false };
    }
  }

  const allBibles = allList.filter((m) => !active || m.path !== active.path);
  const isOT = bookId <= 39;

  const prioritized = allBibles.slice().sort((a, b) => {
    const aSkip = isOT ? /^nt\b/i.test(a.abbr || '') : /^at\b/i.test(a.abbr || '');
    const bSkip = isOT ? /^nt\b/i.test(b.abbr || '') : /^at\b/i.test(b.abbr || '');
    return Number(aSkip) - Number(bSkip);
  });

  const maxChecks = Math.min(prioritized.length, 25);
  for (let i = 0; i < maxChecks; i++) {
    const mod = prioritized[i];
    try {
      const books = await loadBooksForBible(mod);
      if (books.includes(bookId)) {
        return { bible: mod, books, switched: true };
      }
    } catch (err) {
      // Continua procurando em outra Bíblia
    }
  }

  return null;
}

async function navigateToBibleReference({ book, chapter, verse, preferredModulePath = '' }, options = {}) {
  const originWorkspace = currentWorkspace;
  saveCurrentReaderScroll();
  closeShellPopover();
  closeWordActionPopover();
  closeAllDockedWorkspaces();
  closeModal();

  const bibles = store.getBibles();
  if (!bibles.length) {
    showToast('Adicione uma Bíblia (.bbl.mybible) em Configurações → Fontes.');
    return;
  }

  const targetMatch = await findBibleContainingBook(book, preferredModulePath);
  if (!targetMatch) {
    showToast(`Nenhuma Bíblia instalada contém ${getBookName(book)}.`);
    return;
  }

  const targetBible = targetMatch.bible;
  const chapters = await loadChaptersForBible(targetBible, book);
  if (!chapters.length) {
    showToast(`Não foi possível abrir ${getBookName(book)} em ${getPreferredModuleLabel(targetBible, 'Bíblia', 'bible')}.`);
    return;
  }

  const targetChapter = chapters.includes(chapter) ? chapter : chapters[0];
  const targetVerse = Number(verse) || 1;

  if (options.recordHistory !== false) {
    const activeMode = store.getActiveMode();
    if (originWorkspace === 'library') {
      jumpHistory.push({
        mode: 'library',
        label: 'Biblioteca'
      });
      if (jumpHistory.length > 25) jumpHistory.shift();
    } else if (activeMode === 'dictionary') {
      const dState = getDictionaryViewState();
      const word = dState.currentEntry ? dState.currentEntry.word : '';
      jumpHistory.push({
        mode: 'dictionary',
        modulePath: dState.activeModulePath || '',
        word,
        label: word ? `Dic: ${word}` : 'Dicionário'
      });
      if (jumpHistory.length > 25) jumpHistory.shift();
    } else if (activeMode === 'commentary') {
      const cState = getCommentaryViewState();
      const cMod = cState.activeModule;
      jumpHistory.push({
        mode: 'commentary',
        modulePath: cMod ? cMod.path : '',
        book: cState.book,
        chapter: cState.chapter,
        verse: cState.verse || 1,
        label: `Com: ${formatCompactRef(cState.book, cState.chapter, cState.verse || 1)}`
      });
      if (jumpHistory.length > 25) jumpHistory.shift();
    } else {
      const curState = store.getState();
      const verseEl = options.sourceEl && options.sourceEl.closest
        ? options.sourceEl.closest('.verse-item')
        : null;
      const originVerse = (Number(options.originVerse) || 0) || (verseEl ? Number(verseEl.dataset.verse) || 0 : 0);
      const sameTarget =
        !targetMatch.switched &&
        curState.book === book &&
        curState.chapter === targetChapter &&
        originVerse === targetVerse;

      if (!sameTarget) {
        pushCurrentBibleJumpOrigin(originVerse);
      }
    }
  }

  const curState = store.getState();
  const isAlreadyBible = store.getActiveMode() === 'bible';
  const sameModule = !targetMatch.switched;
  const sameChapter = curState.book === book && curState.chapter === targetChapter;

  markActiveWorkspace('bible');

  if (targetMatch.switched) {
    recordRecentModule('bible', targetBible.path);
    showToast(
      `Abrindo ${formatReference(book, targetChapter, targetVerse)} em ${getPreferredModuleLabel(targetBible, 'Bíblia', 'bible')}`
    );
  }

  if (isAlreadyBible && sameModule && sameChapter) {
    store.setActiveVerse(targetVerse, { silent: true });
    updateLastBibleRef(book, targetChapter, targetVerse);
    syncModeChrome();
    if (!highlightAndScrollToVerse(targetVerse, true)) {
      await renderReader({ resetScroll: false, scrollToVerse: targetVerse });
      highlightAndScrollToVerse(targetVerse, false);
    }
    syncJumpBackButton();
    return;
  }

  if (!isAlreadyBible) {
    suppressModeAutoLoad = true;
    store.setActiveMode('bible');
    suppressModeAutoLoad = false;
  }

  if (targetMatch.switched) {
    suppressModuleAutoLoad = true;
    store.setActiveModule(targetBible.path);
    suppressModuleAutoLoad = false;
  }

  if (!sameChapter || curState.verse !== targetVerse) {
    suppressLocationAutoLoad = true;
    store.setLocation(book, targetChapter, targetVerse);
    suppressLocationAutoLoad = false;
  }

  updateLastBibleRef(book, targetChapter, targetVerse);
  setWorkspaceScroll('bible', 0);

  syncModeChrome();
  pendingScrollVerse = null;
  await renderReader({ resetScroll: false, scrollToVerse: targetVerse });
  highlightAndScrollToVerse(targetVerse, false);
  syncJumpBackButton();
}

async function goBackFromBibleJump() {
  if (!jumpHistory.length) {
    syncJumpBackButton();
    return;
  }

  const prev = jumpHistory.pop();
  syncJumpBackButton();
  if (!prev) return;

  if (prev.mode === 'library') {
    openLibraryDialog({ restoreMemory: true });
    return;
  }

  saveCurrentReaderScroll();
  closeAllDockedWorkspaces();

  if (prev.mode === 'dictionary') {
    markActiveWorkspace('dictionary');
    suppressModeAutoLoad = true;
    store.setActiveMode('dictionary');
    suppressModeAutoLoad = false;
    syncModeChrome();

    if (prev.word && prev.modulePath) {
      await openDictionaryEntry(prev.word, {
        modulePath: prev.modulePath,
        pushHistory: false,
        fallbackAll: false,
        directWord: true
      });
    } else {
      await loadFirstOrCurrentEntry();
    }
    return;
  }

  if (prev.mode === 'commentary') {
    markActiveWorkspace('commentary');
    suppressModeAutoLoad = true;
    store.setActiveMode('commentary');
    suppressModeAutoLoad = false;

    if (prev.modulePath) {
      store.setActiveCommentary(prev.modulePath, { silent: true });
    }
    if (prev.book && prev.chapter) {
      suppressLocationAutoLoad = true;
      store.setLocation(prev.book, prev.chapter, prev.verse || 1);
      suppressLocationAutoLoad = false;
      markCommentarySynced(prev.book, prev.chapter, prev.verse || 1);
    }

    syncModeChrome();
    await renderCommentaryView({ resetScroll: true });
    return;
  }

  const curState = store.getState();
  const curBible = store.getActiveBible();
  const needModule = Boolean(prev.modulePath && (!curBible || curBible.path !== prev.modulePath));
  const needLoc = curState.book !== prev.book || curState.chapter !== prev.chapter;
  const alreadyBible = store.getActiveMode() === 'bible';

  markActiveWorkspace('bible');

  if (alreadyBible && !needModule && !needLoc) {
    syncModeChrome();
    const scrollBox = document.getElementById('reader-scroll');
    if (prev.verse && highlightAndScrollToVerse(prev.verse, true)) {
      store.setActiveVerse(prev.verse, { silent: true });
      updateLastBibleRef(prev.book, prev.chapter, prev.verse);
      return;
    }
    if (scrollBox && typeof prev.scrollTop === 'number') {
      scrollBox.scrollTo({ top: prev.scrollTop, behavior: 'smooth' });
    }
    return;
  }

  if (!alreadyBible) {
    suppressModeAutoLoad = true;
    store.setActiveMode('bible');
    suppressModeAutoLoad = false;
  }
  if (needModule) {
    suppressModuleAutoLoad = true;
    store.setActiveModule(prev.modulePath);
    suppressModuleAutoLoad = false;
  }
  if (needLoc) {
    suppressLocationAutoLoad = true;
    store.setLocation(prev.book, prev.chapter, prev.verse || 1);
    suppressLocationAutoLoad = false;
  }

  updateLastBibleRef(prev.book, prev.chapter, prev.verse || 1);
  syncModeChrome();
  await renderReader({
    resetScroll: false,
    restoreScrollTop: typeof prev.scrollTop === 'number' ? prev.scrollTop : null,
    scrollToVerse: prev.verse || null
  });
}

async function openTermInDictionary(
  term,
  { searchAll = false, moduleHint = '', sourceModulePath = '', fallbackTerms = [], originVerse = 0 } = {}
) {
  const dicts = store.getDictionaries();
  if (!dicts.length && !sourceModulePath) {
    showToast('Adicione um dicionário (.dct.mybible) em Configurações → Fontes.');
    openSettingsSafe({ initialTab: 'sources', initialKind: 'dictionary' });
    return;
  }

  if (searchAll) {
    openUnifiedSearchDialog({
      kind: 'dictionary',
      initialQuery: term,
      autoRun: true,
      searchAll: true
    });
    return;
  }

  const candidates = [];
  const pushCandidate = (val) => {
    const clean = String(val || '').trim();
    if (!clean) return;
    if (!candidates.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      candidates.push(clean);
    }
  };

  pushCandidate(term);
  if (Array.isArray(fallbackTerms)) {
    for (const ft of fallbackTerms) {
      pushCandidate(ft);
    }
  }
  if (!candidates.length) return;

  saveCurrentReaderScroll();
  closeAllDockedWorkspaces();

  if (store.getActiveMode() === 'bible' && originVerse > 0) {
    pushCurrentBibleJumpOrigin(originVerse);
  }

  markActiveWorkspace('dictionary');
  if (store.getActiveMode() !== 'dictionary') {
    suppressModeAutoLoad = true;
    store.setActiveMode('dictionary');
    suppressModeAutoLoad = false;
  }

  syncModeChrome();

  let opened = null;
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const isLast = i === candidates.length - 1;
    const hit = await openDictionaryEntry(candidate, {
      moduleHint,
      sourceModulePath,
      pushHistory: true,
      fallbackAll: true,
      silentNotFound: !isLast
    });
    if (hit) {
      opened = hit;
      break;
    }
  }

  if (opened && opened.modulePath) {
    recordRecentModule('dictionary', opened.modulePath);
    store.setActiveDictionary(opened.modulePath, { silent: true });
    patchWorkspaceState('dictionary', {
      lastWord: opened.word || candidates[0],
      lastModulePath: opened.modulePath
    });
    setWorkspaceScroll('dictionary', 0);
    updateDictionaryChrome({
      activeModule: store.getDictionaries().find((m) => m.path === opened.modulePath) || null,
      entryWord: opened.word || candidates[0]
    });
  }

  if (originVerse > 0) {
    syncJumpBackButton();
  }
}

async function renderActiveMode({ resetScroll = false } = {}) {
  syncModeChrome();
  const mode = store.getActiveMode();
  const scrollBox = document.getElementById('reader-scroll');

  if (mode === 'dictionary') {
    const dState = getDictionaryViewState() || {};
    const savedDict = getWorkspaceState('dictionary');
    if (!dState.currentEntry && savedDict && savedDict.lastWord) {
      const opened = await openDictionaryEntry(savedDict.lastWord, {
        modulePath: savedDict.lastModulePath || '',
        pushHistory: false,
        fallbackAll: true,
        silentNotFound: true
      });
      if (!opened) {
        await loadFirstOrCurrentEntry();
      }
    } else {
      await loadFirstOrCurrentEntry();
    }

    if (!resetScroll && scrollBox) {
      const savedTop = getWorkspaceScroll('dictionary');
      if (savedTop > 0) {
        window.requestAnimationFrame(() => {
          scrollBox.scrollTop = savedTop;
        });
      }
    }
    return;
  }

  if (mode === 'commentary') {
    const st = store.getState();
    const shouldFollow = resetScroll || shouldCommentaryFollowBible(st.book, st.chapter, st.verse);
    await renderCommentaryView({ resetScroll: shouldFollow });

    if (shouldFollow) {
      markCommentarySynced(st.book, st.chapter, st.verse);
      setWorkspaceScroll('commentary', 0);
    } else if (scrollBox) {
      const savedTop = getWorkspaceScroll('commentary');
      if (savedTop > 0) {
        window.requestAnimationFrame(() => {
          scrollBox.scrollTop = savedTop;
        });
      }
    }
    return;
  }

  const verseTarget = pendingScrollVerse;
  pendingScrollVerse = null;
  const savedBibleTop = !resetScroll && !verseTarget ? getWorkspaceScroll('bible') : null;

  await renderReader({
    resetScroll,
    restoreScrollTop: savedBibleTop,
    scrollToVerse: verseTarget
  });

  const st = store.getState();
  updateLastBibleRef(st.book, st.chapter, st.verse);
}

async function syncPeopleDbFromNative(hasPermission) {
  if (!hasPermission || typeof nativeBridge.getPeopleDb !== 'function') return;
  try {
    const res = await nativeBridge.getPeopleDb();
    if (res && res.exists && res.path) {
      setPeopleDbPath(res.path);
    } else if (nativeBridge.isNative() && res && !res.exists) {
      setPeopleDbPath('');
    }
  } catch (err) {
    // Mantém estado local se a consulta falhar
  }
}

async function syncMaculaDbFromNative(hasPermission) {
  if (!hasPermission || typeof nativeBridge.getMaculaDb !== 'function') return;
  try {
    const res = await nativeBridge.getMaculaDb();
    if (res && typeof res === 'object') {
      maculaDbSnapshot = res;
    }
    await refreshMaculaBridgeStatus(true).catch(() => {});
  } catch (err) {
    // Mantém snapshot anterior se a consulta falhar
  }
}

function handleInboxSourcesUpdated(res) {
  clearSacrificesCache();
  if (res && Array.isArray(res.sources) && Array.isArray(res.modules)) {
    suppressSourcesUpdated = true;
    try {
      store.setSourcesAndModules(res.sources, res.modules);
    } finally {
      suppressSourcesUpdated = false;
    }
    return;
  }
  syncPermissionAndData().catch(() => {});
}

async function handleInboxPeopleUpdated() {
  clearPeopleCache();
  await syncPeopleDbFromNative(true);
}

async function handleInboxMaculaUpdated() {
  clearMaculaCache();
  clearSacrificesCache();
  await syncMaculaDbFromNative(true);
  appLogger.info('ORIGINAL', 'Base do Texto Original atualizada pela organização de EstudoBiblico/Download.');
  if (currentWorkspace === 'bible' && store.getActiveMode() === 'bible') {
    renderReader({ resetScroll: false });
  }
}

async function syncPermissionAndData() {
  const perm = await nativeBridge.checkStoragePermission();
  const granted = Boolean(perm && perm.granted);
  store.setPermission(granted);

  const [srcRes, modRes] = await Promise.all([
    nativeBridge.listSources(),
    nativeBridge.listModules(),
    syncPeopleDbFromNative(granted),
    syncMaculaDbFromNative(granted)
  ]);

  const rawSources = (srcRes && srcRes.sources) || [];
  const rawModules = (modRes && modRes.modules) || [];

  suppressSourcesUpdated = true;
  try {
    store.setSourcesAndModules(rawSources, rawModules);
  } finally {
    suppressSourcesUpdated = false;
  }

  await syncDictionariesFromStore(rawModules);
}

function bindShellEvents() {
  document.getElementById('btn-main-menu')?.addEventListener('click', (ev) => {
    closeWordActionPopover();
    closeVerseActionsMenu();
    hideSelectionActionBar();
    openViewsDropdown({
      anchorEl: ev.currentTarget,
      activeWorkspace: currentWorkspace,
      onSelectMode: (mode) => {
        enterReaderWorkspace(mode, { resetScroll: false });
      },
      onOpenLibrary: () => openLibraryDialog({ restoreMemory: true }),
      onOpenExegesis: () => openExegesisDialog({ restoreMemory: true }),
      onOpenMaps: () => openMapsDialog(null, null, { restoreMemory: true }),
      onOpenTimeline: () => openEventsDialog({ restoreMemory: true }),
      onOpenPeople: () => openPeopleDialog({ restoreMemory: true }),
      onOpenVisualStudio: () => openVisualStudioDialog({ restoreMemory: true }),
      onOpenSacrifices: () => openSacrificesDialog({ restoreMemory: true }),
      onOpenGeminiAi: () => openGeminiAiDialog({ restoreMemory: true }),
      onOpenUnifiedSearch: () => openUnifiedSearchDialog({ restoreMemory: true }),
      onOpenSettings: () => openSettingsSafe({
        initialTab: 'sources',
        initialKind: store.getActiveMode()
      })
    });
  });

  document.getElementById('btn-ai-quick-top')?.addEventListener('click', () => {
    openQuickAiDialog();
  });

  window.addEventListener('app:open-ai-quick-assistant', () => {
    openQuickAiDialog();
  });

  window.addEventListener('app:open-download-inbox', (ev) => {
    if (ev && ev.detail && typeof ev.detail === 'object') {
      ev.detail.handled = true;
    }
    openDownloadInboxDialog();
  });

  window.addEventListener('app:open-sacrifices-workspace', (ev) => {
    const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : {};
    openSacrificesDialog({
      book: Number(detail.book) || 0,
      chapter: Number(detail.chapter) || 0,
      verse: Number(detail.verse) || 0,
      initialTab: typeof detail.initialTab === 'string' ? detail.initialTab : '',
      restoreMemory: false
    });
  });

  window.addEventListener('app:open-gemini-with-prompt', (ev) => {
    const prompt = ev && ev.detail && typeof ev.detail.prompt === 'string'
      ? ev.detail.prompt.trim()
      : '';
    if (!prompt) return;
    openGeminiAiDialog({
      initialPrompt: prompt,
      autoSend: true,
      restoreMemory: false
    });
  });

  document.getElementById('btn-overflow-menu')?.addEventListener('click', () => {
    closeWordActionPopover();
    closeVerseActionsMenu();
    hideSelectionActionBar();
    openOverflowDropdown({
      activeWorkspace: currentWorkspace
    });
  });

  // Barra superior — modo Bíblia
  document.getElementById('btn-top-prev-chapter')?.addEventListener('click', () => {
    stepChapter(-1);
  });

  document.getElementById('btn-top-next-chapter')?.addEventListener('click', () => {
    stepChapter(1);
  });

  document.getElementById('btn-nav-picker')?.addEventListener('click', () => {
    closeShellPopover();
    closeWordActionPopover();
    closeVerseActionsMenu();
    hideSelectionActionBar();
    openLocationPickerModal();
  });

  document.getElementById('btn-bible-picker')?.addEventListener('click', (ev) => {
    closeWordActionPopover();
    closeVerseActionsMenu();
    hideSelectionActionBar();
    openModuleDropdown({
      kind: 'bible',
      anchorEl: ev.currentTarget,
      onSelect: (path) => {
        recordRecentModule('bible', path);
        store.setActiveModule(path);
      },
      onOpenSources: () => openSettingsSafe({ initialTab: 'sources', initialKind: 'bible' })
    });
  });

  // Barra superior — modo Comentários
  document.getElementById('btn-top-prev-cmt-sec')?.addEventListener('click', () => {
    stepCommentarySection(-1);
  });

  document.getElementById('btn-top-next-cmt-sec')?.addEventListener('click', () => {
    stepCommentarySection(1);
  });

  document.getElementById('btn-cmt-nav-picker')?.addEventListener('click', () => {
    closeShellPopover();
    closeVerseActionsMenu();
    hideSelectionActionBar();
    openLocationPickerModal();
  });

  document.getElementById('btn-cmt-picker')?.addEventListener('click', (ev) => {
    openCommentaryPickerFrom(ev.currentTarget);
  });

  // Barra superior — modo Dicionário
  document.getElementById('btn-dict-picker')?.addEventListener('click', (ev) => {
    const dState = getDictionaryViewState() || {};
    const activeTerm = getActiveDictionaryTerm();
    openModuleDropdown({
      kind: 'dictionary',
      anchorEl: ev.currentTarget,
      filterTerm: activeTerm,
      searchOptions: dState.searchOptions || null,
      onSelect: (modulePath, { matchedWord = '', keepFilterTerm = false } = {}) => {
        recordRecentModule('dictionary', modulePath);
        store.setActiveDictionary(modulePath, { silent: true });
        if (matchedWord) {
          setActiveDictionaryModule(modulePath, {
            matchedWord,
            keepFilterTerm,
            pushHistory: true,
            render: store.getActiveMode() === 'dictionary'
          });
        } else {
          setActiveDictionaryModule(modulePath, {
            keepTerm: false,
            clearFilter: !keepFilterTerm,
            render: store.getActiveMode() === 'dictionary'
          });
        }
      },
      onOpenSources: () => openSettingsSafe({ initialTab: 'sources', initialKind: 'dictionary' })
    });
  });

  document.getElementById('btn-top-prev-entry')?.addEventListener('click', () => {
    stepDictionaryEntry(-1);
  });

  document.getElementById('btn-top-next-entry')?.addEventListener('click', () => {
    stepDictionaryEntry(1);
  });

  document.getElementById('btn-dict-terms-top')?.addEventListener('click', () => {
    closeShellPopover();
    openActiveDictionaryTerms();
  });

  // Persistência contínua de rolagem para Bíblia, Comentário e Dicionário
  const scrollBox = document.getElementById('reader-scroll');
  scrollBox?.addEventListener('scroll', () => {
    if (READER_WORKSPACES.has(currentWorkspace)) {
      setWorkspaceScroll(currentWorkspace, scrollBox.scrollTop);
    }
  }, { passive: true });
}

function bindStateEvents() {
  eventBus.on(EVENTS.TOAST, showToast);

  eventBus.on(EVENTS.PREFS_CHANGED, (prefs) => {
    applyVisualPrefs(prefs);
    syncDictionaryModules(store.getDictionaries());
    updateDictionaryChrome(getDictionaryViewState());
    updateCommentaryChrome(getCommentaryViewState());

    const scrollBox = document.getElementById('reader-scroll');
    const keepTop = scrollBox ? scrollBox.scrollTop : null;
    const mode = store.getActiveMode();
    if (mode === 'dictionary') {
      renderDictionaryView({ resetScroll: false });
    } else if (mode === 'commentary') {
      renderCommentaryView({ resetScroll: false, force: false });
    } else {
      renderReader({ resetScroll: false, restoreScrollTop: keepTop });
    }
  });

  eventBus.on(EVENTS.SOURCES_UPDATED, async () => {
    if (suppressSourcesUpdated) return;

    clearCompanionCache();
    clearMediaIndexCache();
    clearDictionaryLookupCache();
    clearBibleSearchCache();
    clearUnifiedDictSearchCache();
    clearCommentarySearchCache();
    clearMapServiceCache();
    clearAnalyticsCache();
    clearMaculaCache();
    clearSacrificesCache();
    clearPeopleCache();
    clearEventsCache();
    clearXrefCache();
    clearFsLookupCache();
    clearBibleSearchSession();
    myswordCommentaryAdapter.clearCache();
    clearCommentaryLookupCache();
    await syncDictionariesFromStore();

    const mode = store.getActiveMode();
    if (mode === 'dictionary') {
      const dState = getDictionaryViewState();
      if (dState.currentEntry) {
        renderDictionaryView({ resetScroll: false });
      } else {
        loadFirstOrCurrentEntry();
      }
    } else if (mode === 'commentary') {
      renderCommentaryView({ resetScroll: false, force: false });
    } else {
      renderReader({ resetScroll: false });
    }
  });

  eventBus.on(EVENTS.MODULE_CHANGED, (bibleMod) => {
    setWorkspaceScroll('bible', 0);
    if (bibleMod && bibleMod.path) {
      recordRecentModule('bible', bibleMod.path);
    }
    if (suppressModuleAutoLoad) return;
    if (store.getActiveMode() === 'bible') {
      renderReader({ resetScroll: true });
    }
  });

  eventBus.on(EVENTS.COMMENTARY_CHANGED, (cmtMod) => {
    setWorkspaceScroll('commentary', 0);
    if (cmtMod && cmtMod.path) {
      recordRecentModule('commentary', cmtMod.path);
    }
    if (store.getActiveMode() === 'commentary') {
      renderCommentaryView({ resetScroll: true });
    }
  });

  eventBus.on(EVENTS.DICT_CHANGED, (dictMod) => {
    if (!dictMod) return;
    recordRecentModule('dictionary', dictMod.path);
    patchWorkspaceState('dictionary', { lastModulePath: dictMod.path });
    setActiveDictionaryModule(dictMod.path, {
      keepTerm: true,
      render: store.getActiveMode() === 'dictionary'
    });
  });

  eventBus.on(EVENTS.MODE_CHANGED, (nextMode) => {
    if (suppressModeAutoLoad) {
      syncModeChrome();
      return;
    }
    if (READER_WORKSPACES.has(nextMode)) {
      closeAllDockedWorkspaces();
      markActiveWorkspace(nextMode);
    }
    syncModeChrome();
    renderActiveMode({ resetScroll: false });
  });

  eventBus.on(EVENTS.LOCATION_CHANGED, (loc) => {
    const b = (loc && loc.book) || store.getState().book;
    const c = (loc && loc.chapter) || store.getState().chapter;
    const v = (loc && loc.verse) || store.getState().verse || 1;

    if (store.getActiveMode() === 'bible') {
      setWorkspaceScroll('bible', 0);
      updateLastBibleRef(b, c, v);
    } else if (store.getActiveMode() === 'commentary') {
      setWorkspaceScroll('commentary', 0);
      markCommentarySynced(b, c, v);
    }

    if (suppressLocationAutoLoad) return;

    const mode = store.getActiveMode();
    if (mode === 'bible') {
      const verseTarget = pendingScrollVerse || (v > 1 ? v : null);
      pendingScrollVerse = null;
      renderReader({ resetScroll: !verseTarget, scrollToVerse: verseTarget });
    } else if (mode === 'commentary') {
      renderCommentaryView({ resetScroll: true });
    }
  });

  eventBus.on(EVENTS.VERSE_CHANGED, (loc) => {
    const b = (loc && loc.book) || store.getState().book;
    const c = (loc && loc.chapter) || store.getState().chapter;
    const v = (loc && loc.verse) || store.getState().verse || 1;

    if (store.getActiveMode() === 'bible') {
      updateLastBibleRef(b, c, v);
    }
    if (store.getActiveMode() === 'commentary') {
      markCommentarySynced(b, c, v);
      setWorkspaceScroll('commentary', 0);
      renderCommentaryView({ resetScroll: true });
    }
  });

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'hidden') {
      saveCurrentReaderScroll();
      flushWorkspaceState();
      return;
    }
    if (document.visibilityState !== 'visible') return;
    const prev = store.getState().hasStoragePermission;
    const res = await nativeBridge.checkStoragePermission();
    const next = Boolean(res && res.granted);
    if (next !== prev) {
      store.setPermission(next);
      if (next) {
        clearMaculaCache();
        clearSacrificesCache();
        await Promise.all([
          syncPeopleDbFromNative(true),
          syncMaculaDbFromNative(true)
        ]);
        if (typeof nativeBridge.syncCommentaryIndex === 'function') {
          nativeBridge.syncCommentaryIndex().catch(() => {});
        }
        if (typeof nativeBridge.syncDictionaryIndex === 'function') {
          nativeBridge.syncDictionaryIndex().catch(() => {});
        }
        runDownloadInboxCheck({
          manual: false,
          onSourcesUpdated: handleInboxSourcesUpdated,
          onPeopleUpdated: handleInboxPeopleUpdated,
          onMaculaUpdated: handleInboxMaculaUpdated
        }).catch(() => {});
      }
      if (READER_WORKSPACES.has(currentWorkspace)) {
        renderActiveMode({ resetScroll: false });
      }
    }
  });
}

async function restoreInitialWorkspace() {
  let savedWs = getActiveWorkspace();
  try {
    if (savedWs !== 'exegesis' && window.localStorage.getItem(EXEGESIS_WS_FLAG_KEY) === '1') {
      savedWs = 'exegesis';
    }
  } catch (err) {
    // Ignora caso localStorage esteja indisponível
  }

  if (READER_WORKSPACES.has(savedWs)) {
    markActiveWorkspace(savedWs);
    if (store.getActiveMode() !== savedWs) {
      suppressModeAutoLoad = true;
      store.setActiveMode(savedWs);
      suppressModeAutoLoad = false;
    }
    await renderActiveMode({ resetScroll: false });
    return;
  }

  await renderActiveMode({ resetScroll: false });

  if (savedWs === 'library') {
    openLibraryDialog({ restoreMemory: true });
  } else if (savedWs === 'exegesis') {
    openExegesisDialog({ restoreMemory: true });
  } else if (savedWs === 'maps') {
    openMapsDialog(null, null, { restoreMemory: true });
  } else if (savedWs === 'photos') {
    openPhotosDialog({ restoreMemory: true });
  } else if (savedWs === 'timeline') {
    openEventsDialog({ restoreMemory: true });
  } else if (savedWs === 'people') {
    openPeopleDialog({ restoreMemory: true });
  } else if (savedWs === 'visual_studio') {
    openVisualStudioDialog({ restoreMemory: true });
  } else if (savedWs === 'sacrifices') {
    openSacrificesDialog({ restoreMemory: true });
  } else if (savedWs === 'gemini_ai') {
    openGeminiAiDialog({ restoreMemory: true });
  } else if (savedWs === 'search') {
    openUnifiedSearchDialog({ restoreMemory: true });
  } else {
    markActiveWorkspace(store.getActiveMode());
    syncModeChrome();
  }
}

async function bootstrap() {
  applyVisualPrefs(store.getPrefs());
  initWorkspaceTopbarBridge();
  ensureLibraryStyles();
  ensurePeopleStyles();
  ensureEventsStyles();
  ensureXrefStyles();
  ensureWordActionStyles();
  ensureVerseActionsMenuStyles();
  ensureExegesisStyles();
  ensureMaculaPanelStyles();
  ensureSacrificesPanelStyles();
  ensureAllGeoLayersLoaded().catch(() => {});
  ensureAerialPhotosLoaded().catch(() => {});

  setModalAiQuickHandler(() => {
    openQuickAiDialog();
  });

  initAiQuickAssistantBar({
    getWorkspaceHint: () => currentWorkspace,
    onOpenFullAi: () => {
      closeModal();
      openGeminiAiDialog({ restoreMemory: true });
    },
    onOpenSettings: (opts) => openSettingsSafe(opts || { initialTab: 'gemini' }),
    onToast: showToast
  });

  registerGeminiAppBridge({
    navigateToBible: (parsed) => navigateToBibleReference(parsed, { recordHistory: true }),
    openLibrary: (opts) => openLibraryDialog(opts || {}),
    openExegesis: (opts) => openExegesisDialog(opts || {}),
    openMaps: (markerInfo, initialPlace, opts) => openMapsDialog(markerInfo, initialPlace, opts || {}),
    openPhotos: (opts) => openPhotosDialog(opts || {}),
    openPeople: (opts) => openPeopleDialog(opts || {}),
    openEvents: (opts) => openEventsDialog(opts || {}),
    openVisualStudio: (opts) => openVisualStudioDialog(opts || {}),
    openSacrifices: (opts) => openSacrificesDialog(opts || {}),
    openXrefs: (opts) => openXrefsDialog(opts || {}),
    openDictionaryTerm: (term, opts) => openTermInDictionary(term, opts || {}),
    openCommentary: (opts) => openCommentaryFromSearch(opts || {}),
    openMaculaPanel: (opts) => openMaculaPanelDialog(opts || {}),
    openDownloadInbox: () => openDownloadInboxDialog(),
    showToast
  });

  appLogger.setContextProvider(() => {
    const st = store.getState();
    const bible = store.getActiveBible();
    const cmt = store.getActiveCommentary();
    const dict = store.getActiveDictionary();
    const dState = getDictionaryViewState();
    const peoplePath = resolvePeopleDbPath();
    const peopleInfo = getPeopleDatasetInfo();
    const eventsInfo = getEventsDatasetInfo();
    const xrefInfo = getXrefDatasetInfo();
    const placesInfo = getBiblePlacesStats();
    const geoInfo = getGeoLayersStats();
    const aerialInfo = getAerialPhotosStats();
    const libraryInfo = getLibraryStatsSnapshot();

    const placesLabel = placesInfo.loaded
      ? `OpenBible v3 + Theographic (${placesInfo.totalPlaces} locais em ${placesInfo.chapterCount} caps. • conf:${placesInfo.withConfidence || 0}, alt:${placesInfo.withCandidates || 0}, sítios:${placesInfo.withModernName || 0})`
      : `Catálogo base (${placesInfo.totalPlaces} locais)`;

    const geoCacheTags = [];
    if (geoInfo.lpfFullCached) geoCacheTags.push('LPF completo');
    if (geoInfo.placesRawCount > 0) geoCacheTags.push('places.json');
    if (geoInfo.openBibleSourcesCount > 0) geoCacheTags.push(`${geoInfo.openBibleSourcesCount} fontes`);

    const geoLabel = geoInfo.paulLoaded
      ? `${geoInfo.journeysCount} rotas, ${geoInfo.epochsCount || 0} épocas, ${geoInfo.refugeCount || 0} cid. refúgio, ${geoInfo.roadsCount} estradas, ${geoInfo.waterBodiesCount || 0} água, ${geoInfo.openBiblePhotoCount || 0} fotos OpenBible, ${geoInfo.lpfTotalFeatures} LPF` +
        (geoCacheTags.length ? ` • offline: ${geoCacheTags.join(', ')}` : '')
      : 'Não carregado';

    const aerialLabel = aerialInfo.loaded
      ? `Dalman 1925 (${aerialInfo.totalPlates} pranchas • rest:${aerialInfo.withRestored || 0}, orig:${aerialInfo.withOriginal || 0}, marc:${aerialInfo.withRegions || 0} [${aerialInfo.totalRegions || 0} áreas])`
      : 'Não carregado';

    const peopleLabel = peopleInfo.source === 'theographic'
      ? `Theographic (${peopleInfo.count} pessoas, ${peopleInfo.groupCount || 0} grupos, ${peopleInfo.placeCount || 0} locais)`
      : (peoplePath ? getFileNameFromPath(peoplePath) : 'Não configurado');
    const eventsLabel = eventsInfo.loaded
      ? `Theographic (${eventsInfo.count} eventos)`
      : 'Não carregado';
    const xrefLabel = xrefInfo.loaded
      ? `OpenBible.info (${xrefInfo.totalLinks} refs em ${xrefInfo.totalVerses} vers.)`
      : 'Não carregado';
    const libraryLabel = libraryInfo.loaded
      ? `${libraryInfo.totalBooks} livro(s) (${libraryInfo.groupsCount} gêneros, ${libraryInfo.organizedCount || 0} organizados)`
      : 'Não aberta nesta sessão';
    const maculaLabel = maculaDbSnapshot && maculaDbSnapshot.valid
      ? `${getFileNameFromPath(maculaDbSnapshot.path)} (${maculaDbSnapshot.tokensCount || 0} tokens • cond:${maculaDbSnapshot.conditionalsCount || 0} • falantes:${maculaDbSnapshot.speakersCount || 0} • árvores:${maculaDbSnapshot.treesCount || 0})`
      : 'Aguardando macula_bible.db em EstudoBiblico/Bancos/MACULA';

    return {
      'Ambiente nativo': nativeBridge.isNative() ? 'Android (Capacitor)' : 'Navegador Web',
      'Permissão arquivos': st.hasStoragePermission ? 'Concedida' : 'Negada',
      'Tela ativa': currentWorkspace,
      'Modo leitor': store.getActiveMode(),
      'Módulos carregados': `${store.getBibles().length} Bíblia(s), ${store.getCommentaries().length} Comentário(s), ${store.getDictionaries().length} Dicionário(s)`,
      'Base do Texto Original': maculaLabel,
      'Biblioteca': libraryLabel,
      'Base de locais': placesLabel,
      'Camadas GeoJSON': geoLabel,
      'Fotos aéreas 1925': aerialLabel,
      'Base de pessoas': peopleLabel,
      'Eventos bíblicos': eventsLabel,
      'Referências cruzadas': xrefLabel,
      'Bíblia ativa': bible ? `${getPreferredModuleLabel(bible, '', 'bible')} (${bible.fileName || ''}) • ${formatReference(st.book, st.chapter, st.verse || 1)}` : 'Nenhuma',
      'Comentário ativo': cmt ? `${getPreferredModuleLabel(cmt, '', 'commentary')} (${cmt.fileName || ''})` : 'Nenhum',
      'Dicionário ativo': dict ? `${getPreferredModuleLabel(dict, '', 'dictionary')} (${dict.fileName || ''}) • verbete: ${dState.currentEntry ? dState.currentEntry.word : 'nenhum'}` : 'Nenhum',
      'Opções busca dic.': JSON.stringify(dState.searchOptions || {})
    };
  });

  initGlobalBibleRefs({
    onNavigate: (parsed, meta) => {
      navigateToBibleReference(parsed, {
        recordHistory: true,
        sourceEl: meta && meta.sourceEl
      });
    },
    onInvalidRef: (raw) => {
      showToast(`Referência não reconhecida: ${raw}`);
    }
  });

  initReaderView({
    onOpenSources: (kind) => openSettingsSafe({ initialTab: 'sources', initialKind: kind || 'bible' }),
    onOpenFootnote: (ref, text) => openFootnoteModal(ref, text),
    onRequestPermission: async () => {
      await nativeBridge.requestStoragePermission();
      showToast('Conceda o acesso nas configurações do Android e retorne ao app.');
    },
    onLookupDictionary: (term, opts) => openTermInDictionary(term, opts),
    onSearchBible: (term) => openUnifiedSearchDialog({
      kind: 'bible',
      initialQuery: term,
      autoRun: true
    }),
    onOpenShebanqFreq: (payload) => openShebanqFreqDialog(payload),
    onOpenCompanionGroup: (payload) => handleOpenCompanionGroup(payload),
    onOpenVerseMap: (markerInfo) => openMapsDialog(markerInfo),
    onOpenVersePeople: (payload) => openPeopleDialog(payload),
    onOpenVerseEvents: (payload) => openEventsDialog(payload),
    onOpenVerseXrefs: (payload) => openXrefsDialog(payload),
    onOpenCommentary: (payload) => openCommentaryFromSearch(payload),
    onTapUnlinkedWord: (payload) => handleTapUnlinkedWord(payload),
    onBibleChromeUpdated: () => {},
    onOpenAiWithPrompt: (prompt) => openGeminiAiDialog({
      initialPrompt: prompt,
      autoSend: true,
      restoreMemory: false
    }),
    onOpenDownloadInbox: () => openDownloadInboxDialog()
  });

  initCommentaryView({
    onOpenSources: () => openSettingsSafe({ initialTab: 'sources', initialKind: 'commentary' }),
    onOpenLogs: () => openSettingsSafe({ initialTab: 'system' }),
    onOpenFootnote: (ref, text) => openFootnoteModal(ref, text),
    onToast: showToast,
    onNavigateBible: (parsed) => {
      navigateToBibleReference(parsed, { recordHistory: true });
    },
    onLookupDictionary: (term, opts) => openTermInDictionary(term, opts),
    onOpenCommentaryPicker: () => openCommentaryPickerFrom(),
    onStateMetaChange: (meta) => {
      if (meta && meta.book && meta.chapter) {
        markCommentarySynced(meta.book, meta.chapter, meta.verse || 1);
      }
      updateCommentaryChrome(meta);
    }
  });

  initDictionaryView({
    onOpenSources: () => openSettingsSafe({ initialTab: 'sources', initialKind: 'dictionary' }),
    onOpenLogs: () => openSettingsSafe({ initialTab: 'system' }),
    onOpenFootnote: (ref, text) => openFootnoteModal(ref, text),
    onToast: showToast,
    onStateMetaChange: (meta) => {
      if (meta && meta.activeModule && meta.activeModule.path) {
        recordRecentModule('dictionary', meta.activeModule.path);
        store.setActiveDictionary(meta.activeModule.path, { silent: true });
      }
      if (meta && (meta.entryWord || (meta.activeModule && meta.activeModule.path))) {
        patchWorkspaceState('dictionary', {
          ...(meta.entryWord ? { lastWord: meta.entryWord } : {}),
          ...(meta.activeModule && meta.activeModule.path ? { lastModulePath: meta.activeModule.path } : {})
        });
      }
      updateDictionaryChrome(meta);
    },
    onNavigateBible: (parsed) => {
      navigateToBibleReference(parsed, { recordHistory: true });
    }
  });

  initSelectionActionBar({
    onSearchBible: (text) => openUnifiedSearchDialog({
      kind: 'bible',
      initialQuery: text,
      autoRun: true
    }),
    onSearchDictionary: (text) => openTermInDictionary(text, { searchAll: false }),
    onSearchCommentary: (text) => openUnifiedSearchDialog({
      kind: 'commentary',
      initialQuery: text,
      autoRun: true
    }),
    onSearchUnified: (text) => openUnifiedSearchDialog({
      kind: '',
      initialQuery: text,
      autoRun: true
    }),
    onSendToNote: (text) => {
      sendSelectedTextToNote(text).catch((err) => {
        showToast(err && err.message ? err.message : 'Erro ao enviar trecho para nota.');
      });
    },
    onSendToStudy: (text) => {
      sendSelectedTextToStudy(text);
    },
    onSendToAi: (text) => openGeminiAiDialog({
      initialPrompt: text,
      autoSend: false,
      restoreMemory: false
    }),
    onToast: showToast
  });

  bindShellEvents();
  bindStateEvents();

  await syncPermissionAndData();
  await restoreInitialWorkspace();

  setupDownloadInboxAutoSync({
    onSourcesUpdated: handleInboxSourcesUpdated,
    onPeopleUpdated: handleInboxPeopleUpdated,
    onMaculaUpdated: handleInboxMaculaUpdated
  });

  window.__APP_MAIN_LOADED__ = true;
}

bootstrap().catch((err) => {
  appLogger.error('BOOTSTRAP', err && err.message ? err.message : 'Erro ao iniciar aplicativo.', err);
  showToast(err && err.message ? err.message : 'Erro ao iniciar aplicativo.');
  console.error('[app] Falha no bootstrap:', err);
});

// FIM app.js

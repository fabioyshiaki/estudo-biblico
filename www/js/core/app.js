import { nativeBridge } from '../bridge/native-bridge.js';
import { store } from './store.js';
import { eventBus, EVENTS } from './events.js';
import { getBookName, formatReference } from './canon.js';
import { appLogger } from './logger.js';
import {
  initGlobalBibleRefs,
  updateBibleBackButton
} from './bible-refs.js';
import { clearCompanionCache } from '../formats/companion-dicts.js';
import { clearMediaIndexCache } from '../formats/media-cache.js';
import { clearDictionaryLookupCache } from '../formats/dictionary-lookup.js';
import { clearBibleSearchCache } from '../formats/bible-search.js';
import { clearUnifiedDictSearchCache } from '../formats/dictionary-search.js';
import { clearCommentarySearchCache } from '../formats/commentary-search.js';
import { clearMapServiceCache } from '../formats/map-service.js';
import {
  ensureBiblePlacesLoaded,
  findPlaceByName,
  getBiblePlacesStats
} from '../formats/map-gazetteer.js';
import {
  clearPeopleCache,
  setPeopleDbPath,
  resolvePeopleDbPath,
  searchPeople,
  getPeopleDatasetInfo
} from '../formats/people-service.js';
import {
  clearEventsCache,
  getEventsDatasetInfo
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
  initSelectionLookupBar,
  getDictionaryViewState,
  openActiveDictionaryTerms
} from '../ui/dictionary-view.js';
import {
  openUnifiedSearchModal,
  clearBibleSearchSession,
  attachBibleSearchToLookupFab
} from '../ui/bible-search-modal.js';
import { openMapViewerModal } from '../ui/map-viewer-modal.js';
import { openPhotoViewerModal } from '../ui/photo-viewer-modal.js';
import {
  openPeopleTreeModal,
  ensurePeopleStyles
} from '../ui/people-tree-modal.js';
import {
  openEventsTimelineModal,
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
import { openShebanqFreqModal } from '../ui/shebanq-freq-modal.js';
import {
  openLocationPickerModal,
  openFootnoteModal,
  openModalShell,
  closeModal
} from '../ui/nav-modal.js';
import { openSettingsModal } from '../ui/sources-modal.js';
import {
  recordRecentModule,
  renderQuickTabs,
  closeShellPopover,
  openViewsDropdown,
  openModuleDropdown,
  openOverflowDropdown
} from '../ui/shell-menus.js';

appLogger.installGlobalHandlers();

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

let toastTimer = null;
let savedBibleScrollTop = 0;
let pendingScrollVerse = null;
let suppressModeAutoLoad = false;
let suppressModuleAutoLoad = false;
let suppressLocationAutoLoad = false;
let suppressSourcesUpdated = false;
let isSyncingInternalDicts = false;
const jumpHistory = [];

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

function getPreferredModuleLabel(mod, fallback = '') {
  if (!mod) return fallback;
  const originFile = mod.sourceFileName || mod.fileName || getFileNameFromPath(mod.path);
  if (mod.isInternalDictionary) {
    return mod.abbr || mod.title || originFile || fallback;
  }
  const sortBy = store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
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
  root.style.setProperty('--reader-font-size', `${Number(prefs.fontSize) || 19}px`);
  root.style.setProperty('--reader-line-height', String(Number(prefs.lineHeight) || 1.72));
  root.style.setProperty(
    '--reader-font-family',
    prefs.fontFamily === 'sans' ? 'var(--font-sans)' : 'var(--font-serif)'
  );
  root.style.setProperty('--reader-align', prefs.justifyText ? 'justify' : 'left');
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

function scrollReaderByPage(direction) {
  const scrollBox = document.getElementById('reader-scroll');
  if (!scrollBox) return;
  const step = Math.max(160, Math.round(scrollBox.clientHeight * 0.78));
  scrollBox.scrollBy({
    top: direction >= 0 ? step : -step,
    behavior: 'smooth'
  });
}

function refreshQuickBibleTabs() {
  const bar = document.getElementById('quick-bibles-bar');
  const active = store.getActiveBible();
  renderQuickTabs(bar, 'bible', store.getBibles(), active ? active.path : '', (path) => {
    recordRecentModule('bible', path);
    store.setActiveModule(path);
  });
}

function refreshQuickCommentaryTabs() {
  const bar = document.getElementById('quick-cmts-bar');
  const active = store.getActiveCommentary();
  renderQuickTabs(bar, 'commentary', store.getCommentaries(), active ? active.path : '', (path) => {
    recordRecentModule('commentary', path);
    store.setActiveCommentary(path);
  });
}

function refreshQuickDictionaryTabs() {
  const bar = document.getElementById('quick-dicts-bar');
  const active = store.getActiveDictionary();
  renderQuickTabs(bar, 'dictionary', store.getDictionaries(), active ? active.path : '', (path) => {
    recordRecentModule('dictionary', path);
    store.setActiveDictionary(path, { silent: true });
    setActiveDictionaryModule(path, {
      keepTerm: true,
      render: store.getActiveMode() === 'dictionary'
    });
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
    cmtLabel.textContent = getPreferredModuleLabel(active, 'Sem Comentário');
  }
  if (refLabel) {
    refLabel.textContent = refShort;
  }
  if (topPrevSec) topPrevSec.disabled = !active;
  if (topNextSec) topNextSec.disabled = !active;

  refreshQuickCommentaryTabs();

  if (store.getActiveMode() === 'commentary') {
    const metaLabel = document.getElementById('chapter-meta');
    const prevBtn = document.getElementById('btn-prev-chapter');
    const nextBtn = document.getElementById('btn-next-chapter');

    if (metaLabel) {
      const modName = getPreferredModuleLabel(active, 'Nenhum comentário');
      metaLabel.textContent = `${modName} • ${formatReference(book, chapter, verse)}`;
    }
    if (prevBtn) prevBtn.disabled = !active;
    if (nextBtn) nextBtn.disabled = !active;
  }
}

function updateDictionaryChrome(meta = {}) {
  const active = meta.activeModule || store.getActiveDictionary();
  const dictLabel = document.getElementById('label-active-dict');
  const entryLabel = document.getElementById('label-active-entry');
  const topPrevEntry = document.getElementById('btn-top-prev-entry');
  const topNextEntry = document.getElementById('btn-top-next-entry');

  if (dictLabel) {
    dictLabel.textContent = getPreferredModuleLabel(active, 'Sem Dicionário');
  }
  if (entryLabel) {
    entryLabel.textContent = meta.entryWord || (active ? 'Termos' : '—');
  }
  if (topPrevEntry) topPrevEntry.disabled = !active;
  if (topNextEntry) topNextEntry.disabled = !active;

  refreshQuickDictionaryTabs();

  if (store.getActiveMode() === 'dictionary') {
    const metaLabel = document.getElementById('chapter-meta');
    const prevBtn = document.getElementById('btn-prev-chapter');
    const nextBtn = document.getElementById('btn-next-chapter');

    if (metaLabel) {
      const modName = getPreferredModuleLabel(active, 'Nenhum dicionário');
      const detail = meta.entryWord || meta.query || '';
      metaLabel.textContent = detail ? `${modName} • ${detail}` : modName;
    }
    if (prevBtn) prevBtn.disabled = !active;
    if (nextBtn) nextBtn.disabled = !active;
  }
}

function syncModeChrome() {
  const mode = store.getActiveMode();
  const isBible = mode === 'bible';
  const isCmt = mode === 'commentary';
  const isDict = mode === 'dictionary';

  closeShellPopover();
  closeWordActionPopover();

  document.getElementById('strip-bible')?.classList.toggle('hidden', !isBible);
  document.getElementById('strip-commentary')?.classList.toggle('hidden', !isCmt);
  document.getElementById('strip-dict')?.classList.toggle('hidden', !isDict);

  const badge = document.getElementById('main-mode-badge');
  if (badge) {
    if (isDict) {
      badge.className = 'ms-res-badge ms-res-badge--dict';
      badge.textContent = 'D';
    } else if (isCmt) {
      badge.className = 'ms-res-badge ms-res-badge--commentary';
      badge.textContent = 'C';
    } else {
      badge.className = 'ms-res-badge ms-res-badge--bible';
      badge.innerHTML = '&#10013;';
    }
  }

  const bibleBtn = document.getElementById('btn-mode-bible');
  const cmtBtn = document.getElementById('btn-mode-commentary');
  const dictBtn = document.getElementById('btn-mode-dictionary');
  const searchDockBtn = document.getElementById('btn-dock-search');
  const indexDockBtn = document.getElementById('btn-dock-index');

  if (bibleBtn) {
    bibleBtn.classList.toggle('is-active', isBible);
    bibleBtn.setAttribute('aria-pressed', String(isBible));
  }
  if (cmtBtn) {
    cmtBtn.classList.toggle('is-active', isCmt);
    cmtBtn.setAttribute('aria-pressed', String(isCmt));
  }
  if (dictBtn) {
    dictBtn.classList.toggle('is-active', isDict);
    dictBtn.setAttribute('aria-pressed', String(isDict));
  }
  if (searchDockBtn) {
    searchDockBtn.title = 'Pesquisa Unificada (Bíblia, Comentário e Dicionário)';
    searchDockBtn.classList.remove('is-active');
  }
  if (indexDockBtn) {
    indexDockBtn.title = isDict ? 'Lista de todos os termos do dicionário' : 'Livros e capítulos';
  }

  if (isDict) {
    updateDictionaryChrome(getDictionaryViewState());
  } else if (isCmt) {
    updateCommentaryChrome(getCommentaryViewState());
  } else {
    refreshQuickBibleTabs();
  }
}

function rememberBibleScrollIfActive() {
  if (store.getActiveMode() === 'bible') {
    const scrollBox = document.getElementById('reader-scroll');
    if (scrollBox) {
      savedBibleScrollTop = scrollBox.scrollTop;
    }
  }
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

function openMapsDialog(markerInfo = null, initialPlace = null) {
  closeShellPopover();
  closeWordActionPopover();
  const curState = store.getState();
  const targetBook = (markerInfo && Number(markerInfo.book)) || curState.book || 0;
  const targetChapter = (markerInfo && Number(markerInfo.chapter)) || curState.chapter || 0;
  const targetVerse = (markerInfo && Number(markerInfo.verse)) || curState.verse || 0;

  openMapViewerModal({
    markerInfo,
    initialPlace,
    onMapsDirectoryChanged: () => {
      if (store.getActiveMode() === 'bible') {
        renderReader({ resetScroll: false });
      }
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
    }
  });
}

function openPhotosDialog({ markerInfo = null, initialPlace = null, initialQuery = '' } = {}) {
  closeShellPopover();
  closeWordActionPopover();
  openPhotoViewerModal({
    markerInfo,
    initialPlace,
    initialQuery,
    onDirectoryChanged: () => {
      if (store.getActiveMode() === 'bible') {
        renderReader({ resetScroll: false });
      }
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
  openMapsDialog();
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

    // Ex.: "Agripa I" <-> "Agripa I." e nome base "Agripa"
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
    openSettingsModal({ initialTab: 'sources', initialKind: 'dictionary' });
    return;
  }

  const candidates = buildPersonDictionaryCandidates(term, fallbackTerms, originalName);
  if (!candidates.length) return;

  rememberBibleScrollIfActive();
  if (store.getActiveMode() === 'bible') {
    pushCurrentBibleJumpOrigin(originVerse || store.getState().verse || 0);
  }

  if (store.getActiveMode() !== 'dictionary') {
    suppressModeAutoLoad = true;
    store.setActiveMode('dictionary');
    suppressModeAutoLoad = false;
  }

  syncModeChrome();

  const activeDict = store.getActiveDictionary();
  let opened = null;

  // 1ª passada: tenta encontrar no dicionário atualmente ativo (se houver mais de um instalado)
  if (activeDict && activeDict.path && dicts.length > 1) {
    for (let i = 0; i < candidates.length; i++) {
      const hit = await openDictionaryEntry(candidates[i], {
        modulePath: activeDict.path,
        pushHistory: true,
        fallbackAll: false,
        silentNotFound: true
      });
      if (hit) {
        opened = hit;
        break;
      }
    }
  }

  // 2ª passada: busca automática em qualquer dicionário instalado
  if (!opened) {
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
  }

  if (opened && opened.modulePath) {
    recordRecentModule('dictionary', opened.modulePath);
    store.setActiveDictionary(opened.modulePath, { silent: true });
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
    openSettingsModal({ initialTab: 'sources', initialKind: 'dictionary' });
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

  rememberBibleScrollIfActive();
  if (store.getActiveMode() === 'bible') {
    pushCurrentBibleJumpOrigin(originVerse || store.getState().verse || 0);
  }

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
  initialMode = 'family'
} = {}) {
  closeShellPopover();
  closeWordActionPopover();
  openPeopleTreeModal({
    book,
    chapter,
    verse,
    peopleList,
    initialPersonId,
    initialMode,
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
    onOpenSources: () => openSettingsModal({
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
  openMapsDialog();
}

function openEventsDialog({
  book = 0,
  chapter = 0,
  verse = 0,
  eventsList = [],
  initialEventId = 0,
  initialMode = ''
} = {}) {
  closeShellPopover();
  closeWordActionPopover();
  openEventsTimelineModal({
    book,
    chapter,
    verse,
    eventsList,
    initialEventId,
    initialMode,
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
    onOpenSources: () => openSettingsModal({ initialTab: 'sources', initialKind: 'commentary' })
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
  rememberBibleScrollIfActive();
  if (store.getActiveMode() === 'bible') {
    pushCurrentBibleJumpOrigin(store.getState().verse || 0);
  }

  const isIntro = scopeKind === 'bookIntro' || Number(chapter) <= 0;
  const safeBook = Number(book) > 0 ? Number(book) : 1;
  const safeChapter = isIntro ? 1 : (Number(chapter) > 0 ? Number(chapter) : 1);
  const safeVerse = isIntro ? 1 : (Number(verse) > 0 ? Number(verse) : (Number(fromVerse) > 0 ? Number(fromVerse) : 1));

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
  rememberBibleScrollIfActive();
  if (store.getActiveMode() === 'bible') {
    pushCurrentBibleJumpOrigin(store.getState().verse || 0);
  }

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
  syncJumpBackButton();
}

function openUnifiedSearchDialog({
  kind = '',
  initialQuery = '',
  autoRun = false,
  searchAll = false
} = {}) {
  closeShellPopover();
  closeWordActionPopover();
  openUnifiedSearchModal({
    initialKind: kind || store.getActiveMode(),
    initialQuery,
    autoRun,
    searchAll,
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
    onOpenSources: (targetKind) => openSettingsModal({
      initialTab: 'sources',
      initialKind: targetKind || store.getActiveMode()
    }),
    onOpenLogs: () => openSettingsModal({ initialTab: 'logs' })
  });
}

async function openCompanionEntryInDictionary(modulePath, entryWord, originVerse = 0) {
  rememberBibleScrollIfActive();
  if (store.getActiveMode() === 'bible') {
    pushCurrentBibleJumpOrigin(originVerse);
  }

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
  syncJumpBackButton();
}

function handleOpenCompanionGroup({ verseObj, group, refLabel }) {
  if (!group || !group

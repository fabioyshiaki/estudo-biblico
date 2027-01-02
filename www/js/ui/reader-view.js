import { store } from '../core/store.js';
import { escapeHtml } from '../core/html-utils.js';
import { eventBus, EVENTS } from '../core/events.js';
import {
  getBookName,
  getBookAbbr,
  formatReference,
  sortBooksCanonicalOrder,
  isDeuterocanonicalBook,
  isDeuterocanonicalChapter,
  isDeuterocanonicalVerse
} from '../core/canon.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import { nativeBridge } from '../bridge/native-bridge.js';
import {
  loadCompanionRefsForChapter,
  buildCompanionBarHtml,
  ensureCompanionStyles
} from '../formats/companion-dicts.js';
import {
  loadMapMarkersForChapter,
  buildVerseMapPinHtml
} from '../formats/map-service.js';
import {
  getChapterPeopleMap,
  hasPeopleDb
} from '../formats/people-service.js';
import { ensurePeopleStyles } from './people-tree-modal.js';
import {
  getChapterEventsMap,
  hasEventsDataset
} from '../formats/events-service.js';
import { ensureEventsStyles } from './events-timeline-modal.js';
import {
  getChapterXrefsMap,
  hasXrefDataset,
  buildVerseXrefBtnHtml
} from '../formats/xref-service.js';
import { ensureXrefStyles } from './xref-modal.js';
import {
  detectMeasuresInChapter,
  ensureBibleMeasuresStyles,
  buildVerseMeasureBtnHtml,
  openVerseMeasuresModal
} from '../formats/bible-measures.js';
import { closeWordActionPopover } from './word-action-popover.js';
import { applyMarkupRoots } from './markup-areas.js';
import {
  ensureBookIntroStyles,
  buildBookIntroCardHtml,
  handleBookIntroClick
} from './book-intro-card.js';

// Cartão de introdução vem do módulo IntroducoesLivros.ebapp: quando ele
// termina de carregar, redesenha o capítulo 1 para o cartão aparecer.
if (typeof window !== 'undefined') {
  window.addEventListener('ebapp:book-intros-loaded', () => {
    try {
      const st = store.getState();
      if (store.getActiveMode() === 'bible' && Number(st.chapter) === 1) {
        renderReader({ resetScroll: false });
      }
    } catch (err) { /* leitura segue sem o cartão */ }
  });
}
import {
  extractFsCodeFromElement,
  normalizeFsCode
} from '../formats/fs-internal-lookup.js';
import {
  ensureOriginalSourceBadgesStyles,
  loadOriginalSourcesChapterSummary,
  buildVerseOriginalSourcePillsHtml,
  openOriginalSourceResourcePicker
} from '../formats/original-sources-badges.js';
import { verseTagIconSvg, verseTagCountHtml } from '../formats/verse-tag-icons.js';
import {
  ensureMaculaPanelStyles,
  openMaculaVersePanel
} from './macula-verse-panel.js';
import {
  getCachedMaculaChapterMarkers,
  getMaculaChapterMarkers,
  prefetchMaculaChapterMarkers
} from '../formats/macula-service.js';
import { openModalShell, closeModal } from './nav-modal.js';
import { openStudyNotesModal } from './study-notes-modal.js';
import {
  getChapterVerseEdits,
  getNotesForBibleChapter
} from '../formats/verse-user-data.js';
import {
  ensureVerseActionsMenuStyles,
  closeVerseActionsMenu,
  openVerseActionsMenu,
  collectVerseTags,
  openUserNoteQuickEditor
} from './verse-actions-menu.js';
import { enrichChapterWithEpigraphs } from '../formats/epigraphs-service.js';
import {
  loadReadingPlans, saveReadingPlans,
  readingPlanEntriesForChapter, setReadingPlanEntriesDone
} from '../formats/reading-plans-service.js';
import {
  getSupplementalBooksForBible,
  getSupplementalChaptersForBook,
  enrichChapterWithDeuterocanon
} from '../formats/deuterocanon-service.js';

const RE_HEBREW_CHARS = /[\u0590-\u05FF\uFB1D-\uFB4F]/;

let callbacks = {
  onOpenSources: () => {},
  onOpenFootnote: () => {},
  onRequestPermission: () => {},
  onLookupDictionary: () => {},
  onSearchBible: () => {},
  onOpenShebanqFreq: () => {},
  onOpenCompanionGroup: () => {},
  onOpenVerseMap: () => {},
  onOpenVersePeople: () => {},
  onOpenVerseEvents: () => {},
  onOpenVerseXrefs: () => {},
  onOpenCommentary: () => {},
  onTapUnlinkedWord: () => {},
  onBibleChromeUpdated: () => {},
  onOpenAiWithPrompt: null,
  onOpenDownloadInbox: null
};

let currentVerses = [];
let currentChapterStudyNotes = [];
let currentCompanionMap = new Map();
let currentMapMarkers = new Map();
let currentPeopleMap = new Map();
let currentEventsMap = new Map();
let currentXrefsMap = new Map();
let currentMeasuresMap = new Map();
let currentUserNotesByVerse = new Map();
let currentOrigSourcesSummary = null;
let currentMaculaMarkers = null;
let currentLoadedChapterKey = '';
let selectedVerseNum = null;
let renderSeq = 0;

function ensureReaderMaculaStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('reader-macula-inline-styles')) return;

  const style = document.createElement('style');
  style.id = 'reader-macula-inline-styles';
  style.textContent = `
    .verse-num.has-macula {
      cursor: pointer;
      text-decoration: underline dotted rgba(39, 76, 119, 0.45);
      text-underline-offset: 2px;
    }
    .verse-item.has-speaker-stripe {
      border-left: 3.5px solid var(--v-spk-col, #2563eb);
      padding-left: 9px;
      border-radius: 4px;
    }
    .verse-speaker-tag {
      display: inline-flex;
      align-items: center;
      font-size: 11px;
      font-weight: 700;
      line-height: 1.35;
      padding: 1px 7px;
      margin-right: 6px;
      border-radius: 999px;
      vertical-align: 1px;
      color: var(--v-spk-col, #2563eb);
      background: color-mix(in srgb, var(--v-spk-col, #2563eb) 11%, transparent);
      border: 1px solid color-mix(in srgb, var(--v-spk-col, #2563eb) 28%, transparent);
    }
  `;
  document.head.appendChild(style);
}

function ensureShebanqActionStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('shb-clickable-styles')) return;

  const style = document.createElement('style');
  style.id = 'shb-clickable-styles';
  style.textContent = `
    .shb-freq,
    .shb-freq.is-clickable {
      cursor: pointer;
      color: var(--accent, #2561a0);
      text-decoration: underline dotted rgba(37, 97, 160, 0.55);
      text-underline-offset: 2px;
      border-radius: 4px;
      padding: 0 3px;
      transition: background 0.12s ease, opacity 0.12s ease;
    }
    .shb-freq:active,
    .shb-freq.is-clickable:active {
      background: rgba(37, 97, 160, 0.14);
      opacity: 0.85;
    }
    [data-theme="dark"] .shb-freq,
    [data-theme="dark"] .shb-freq.is-clickable,
    [data-theme="midnight"] .shb-freq,
    [data-theme="midnight"] .shb-freq.is-clickable,
    [data-theme="oled"] .shb-freq,
    [data-theme="oled"] .shb-freq.is-clickable {
      color: #8cc2ff;
      text-decoration-color: rgba(140, 194, 255, 0.55);
    }
    [data-theme="sepia"] .shb-freq,
    [data-theme="sepia"] .shb-freq.is-clickable,
    [data-theme="parchment"] .shb-freq,
    [data-theme="parchment"] .shb-freq.is-clickable {
      color: #7c4a1d;
      text-decoration-color: rgba(124, 74, 29, 0.52);
    }
    .shb-lemma.is-clickable {
      cursor: pointer;
      border-radius: 4px;
      padding: 0 3px;
      transition: background 0.12s ease, opacity 0.12s ease;
    }
    .shb-lemma.is-clickable:active {
      background: rgba(37, 97, 160, 0.14);
      opacity: 0.85;
    }
  `;
  document.head.appendChild(style);
}

function stripHebrewMarks(str) {
  return String(str || '').replace(/[\u0591-\u05C7]/g, '').trim();
}

function formatCompactRef(bookId, chapter, verse = 0) {
  const b = Number(bookId) || 1;
  const abbr = getBookAbbr(b) || getBookName(b).slice(0, 4);
  const vNum = Number(verse) || 0;
  return vNum > 0 ? `${abbr} ${chapter}:${vNum}` : `${abbr} ${chapter}`;
}

function getPreferredBibleLabel(bible) {
  if (!bible) return 'Sem Bíblia';
  const sortBy = store.getAreaModuleDisplay('bible');
  return sortBy === 'title'
    ? (bible.title || bible.abbr || bible.fileName || 'Sem Bíblia')
    : (bible.abbr || bible.title || bible.fileName || 'Sem Bíblia');
}

function rerenderReaderPreservingScroll() {
  const scrollBox = document.getElementById('reader-scroll');
  renderReader({
    resetScroll: false,
    restoreScrollTop: scrollBox ? scrollBox.scrollTop : null
  });
}

function navigateToVerseRef({ book, chapter, verse = 1 } = {}) {
  closeWordActionPopover();
  closeVerseActionsMenu();
  const curState = store.getState();
  const targetBook = Number(book) || curState.book;
  const targetChap = Number(chapter) || 1;
  const targetVer = Number(verse) || 1;

  if (
    Number(curState.book) === targetBook &&
    Number(curState.chapter) === targetChap
  ) {
    renderReader({ resetScroll: false, scrollToVerse: targetVer });
  } else {
    store.setLocation(targetBook, targetChap, targetVer);
    renderReader({ resetScroll: false, scrollToVerse: targetVer });
  }
}

function openMaculaForVerse(book, chapter, verse, opts = {}) {
  closeWordActionPopover();
  closeVerseActionsMenu();
  const cfg = typeof opts === 'string' ? { initialTab: opts } : (opts || {});
  openMaculaVersePanel({
    book,
    chapter,
    verse,
    initialTab: cfg.initialTab || 'interlinear',
    initialFunction: cfg.initialFunction || '',
    initialSubFunction: cfg.initialSubFunction || '',
    initialSourceId: cfg.initialSourceId || 'clear_bible',
    initialSubTab: cfg.initialSubTab || '',
    initialRecension: cfg.initialRecension || '',
    focusSection: cfg.focusSection || '',
    onLookupDictionary: (term, lookupOpts) => callbacks.onLookupDictionary(term, lookupOpts),
    onNavigateVerse: (parsed) => navigateToVerseRef(parsed),
    onAskAiWithGrounding: (prompt) => {
      if (typeof callbacks.onOpenAiWithPrompt === 'function') {
        callbacks.onOpenAiWithPrompt(prompt);
      } else {
        window.dispatchEvent(new CustomEvent('app:open-gemini-with-prompt', { detail: { prompt } }));
      }
    },
    onOpenInboxSetup: () => {
      if (typeof callbacks.onOpenDownloadInbox === 'function') {
        callbacks.onOpenDownloadInbox();
      } else {
        window.dispatchEvent(new CustomEvent('app:open-download-inbox', { detail: {} }));
      }
    }
  });
}

function buildChapterStudyBarHtml(chapterNotes) {
  if (!Array.isArray(chapterNotes) || !chapterNotes.length) return '';

  const chipsHtml = chapterNotes.map((note) => (
    `<button type="button" class="sn-chip sn-chip--chapter" data-sn-chapter-idx="${Number(note.idx)}">` +
      `${escapeHtml(note.label || 'Recurso')}` +
    '</button>'
  )).join('');

  return (
    '<div class="chapter-study-bar">' +
      '<div class="chapter-study-label">Recursos do Capítulo</div>' +
      `<div class="chapter-study-list">${chipsHtml}</div>` +
    '</div>'
  );
}

function buildVerseStudyTrayHtml(verseNum, trayNotes) {
  if (!Array.isArray(trayNotes) || !trayNotes.length) return '';

  const chipsHtml = trayNotes.map((note) => {
    const catCls = escapeHtml(note.category || 'note');
    return (
      `<button type="button" class="sn-chip sn-chip--${catCls}" ` +
      `data-sn-verse="${Number(verseNum)}" data-sn-idx="${Number(note.idx)}">` +
        `${escapeHtml(note.label || 'Nota')}` +
      '</button>'
    );
  }).join('');

  return `<div class="verse-study-tray">${chipsHtml}</div>`;
}

function extractPlainVerseText(verseObj) {
  if (!verseObj) return '';
  if (typeof verseObj.editedText === 'string' && verseObj.editedText.trim()) {
    return verseObj.editedText.trim();
  }
  const rawHtml = String(verseObj.html || '').trim();
  if (!rawHtml) return '';

  if (rawHtml.includes('mv-stack') && typeof document !== 'undefined') {
    const tpl = document.createElement('template');
    tpl.innerHTML = rawHtml;
    const firstBody = tpl.content.querySelector('.mv-body');
    if (firstBody) {
      const wsWords = Array.from(firstBody.querySelectorAll('.ws-orig'))
        .map((el) => String(el.textContent || '').trim())
        .filter(Boolean);
      if (wsWords.length) {
        return wsWords.join(' ').replace(/\s+([,.;:!?])/g, '$1').trim();
      }
      const clone = firstBody.cloneNode(true);
      clone.querySelectorAll('.v-fn-btn, sup, [data-strong], [data-morph], [data-lemma-lookup]')
        .forEach((el) => el.remove());
      const cleanMv = String(clone.textContent || '')
        .replace(/\s+([,.;:!?])/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleanMv) return cleanMv;
    }
  }

  if (rawHtml.includes('ws-block')) {
    if (typeof document !== 'undefined') {
      const tpl = document.createElement('template');
      tpl.innerHTML = rawHtml;
      const words = Array.from(tpl.content.querySelectorAll('.ws-orig'))
        .map((el) => String(el.textContent || '').trim())
        .filter(Boolean);
      if (words.length) {
        return words.join(' ').replace(/\s+([,.;:!?])/g, '$1').trim();
      }
    }
  } else if (rawHtml.includes('il-block')) {
    return '';
  }

  const stripTagsOnly = (s) => s
    .replace(/<button\b[^>]*class="[^"]*v-fn-btn[^"]*"[^>]*>[\s\S]*?<\/button>/gi, ' ')
    .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(?:p|div|li|span)>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  const withoutLexBadges = rawHtml.replace(
    /<(?:span|a|button)\b[^>]*\bdata-(?:strong|morph|ln|bdb|twot|gk|hgk)\b[^>]*>[\s\S]*?<\/(?:span|a|button)>/gi,
    ' '
  );

  const clean = stripTagsOnly(withoutLexBadges);
  return clean.length >= 6 ? clean : stripTagsOnly(rawHtml);
}

function openVerseLinkOptionsModal({
  title = 'Opções',
  items = [],
  topActionLabel = '',
  onTopAction = null,
  onSelect = null
} = {}) {
  ensureCompanionStyles();
  const modal = openModalShell({ title });
  if (!modal || !modal.body) return;

  const topHtml = topActionLabel && typeof onTopAction === 'function'
    ? (
      '<button type="button" class="cmp-modal-item cmp-modal-item--all" data-vlo-top="1">' +
        `<span class="cmp-modal-item-text"><span>${escapeHtml(topActionLabel)}</span></span>` +
        '<span class="cmp-modal-arrow">&rsaquo;</span>' +
      '</button>'
    )
    : '';

  const itemsHtml = items.map((item, idx) => (
    `<button type="button" class="cmp-modal-item" data-vlo-idx="${idx}">` +
      '<span class="cmp-modal-item-text">' +
        `<span>${escapeHtml(item.label || '')}</span>` +
        (item.sub ? `<span class="cmp-modal-item-sub">${escapeHtml(item.sub)}</span>` : '') +
      '</span>' +
      '<span class="cmp-modal-arrow">&rsaquo;</span>' +
    '</button>'
  )).join('');

  modal.body.innerHTML = `<div class="cmp-modal-list">${topHtml}${itemsHtml}</div>`;

  modal.body.addEventListener('click', (ev) => {
    const topBtn = ev.target.closest('[data-vlo-top]');
    if (topBtn) {
      closeModal();
      if (typeof onTopAction === 'function') onTopAction();
      return;
    }

    const rowBtn = ev.target.closest('[data-vlo-idx]');
    if (!rowBtn) return;
    const idx = Number(rowBtn.getAttribute('data-vlo-idx'));
    const chosen = items[idx];
    if (!chosen) return;
    closeModal();
    if (typeof onSelect === 'function') onSelect(chosen, idx);
  });
}

function buildVersePeopleBtnHtml(verseNum, peopleList) {
  if (!Array.isArray(peopleList) || !peopleList.length) return '';

  const previewNames = peopleList.slice(0, 4).map((p) => p.name).filter(Boolean);
  const extraCount = Math.max(0, peopleList.length - previewNames.length);
  const tooltip = previewNames.length
    ? `Personagens no versículo: ${previewNames.join(', ')}${extraCount > 0 ? ` (+${extraCount})` : ''}`
    : `Personagens no versículo (${peopleList.length})`;

  const safeTitle = escapeHtml(tooltip);
  return (
    `<button type="button" class="verse-people-btn" data-people-verse="${Number(verseNum)}" data-tag-label="Personagens" data-tag-count="${peopleList.length}" title="${safeTitle}" aria-label="${safeTitle}">` +
      verseTagIconSvg('people') +
      verseTagCountHtml(peopleList.length) +
    '</button>'
  );
}

function buildVerseEventsBtnHtml(verseNum, eventsList) {
  if (!Array.isArray(eventsList) || !eventsList.length) return '';

  const previewItems = eventsList
    .slice(0, 3)
    .map((ev) => (ev.yearLabel ? `${ev.title} (${ev.yearLabel})` : ev.title))
    .filter(Boolean);
  const extraCount = Math.max(0, eventsList.length - previewItems.length);
  const tooltip = previewItems.length
    ? `Eventos no versículo: ${previewItems.join(' • ')}${extraCount > 0 ? ` (+${extraCount})` : ''}`
    : `Eventos no versículo (${eventsList.length})`;

  const safeTitle = escapeHtml(tooltip);
  return (
    `<button type="button" class="verse-event-btn" data-event-verse="${Number(verseNum)}" data-tag-label="Eventos" data-tag-count="${eventsList.length}" title="${safeTitle}" aria-label="${safeTitle}">` +
      verseTagIconSvg('events') +
      verseTagCountHtml(eventsList.length) +
    '</button>'
  );
}

function buildVerseUserNoteBtnHtml(verseNum, notesList) {
  if (!Array.isArray(notesList) || !notesList.length) return '';

  const preview = notesList.slice(0, 3).map((n) => n.title).filter(Boolean).join(' • ');
  const tooltip = preview ? `Notas: ${preview}` : `Notas (${notesList.length})`;
  const safeTitle = escapeHtml(tooltip);
  return (
    `<button type="button" class="verse-note-btn" data-user-note-verse="${Number(verseNum)}" data-tag-label="Notas" data-tag-count="${notesList.length}" title="${safeTitle}" aria-label="${safeTitle}">` +
      verseTagIconSvg('notes') +
      verseTagCountHtml(notesList.length) +
    '</button>'
  );
}

function buildVerseMoreBtnHtml(verseNum) {
  return (
    `<button type="button" class="verse-more-btn" data-verse-more="${Number(verseNum)}" title="Opções do versículo" aria-label="Opções do versículo">` +
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        '<circle cx="12" cy="5" r="2"/>' +
        '<circle cx="12" cy="12" r="2"/>' +
        '<circle cx="12" cy="19" r="2"/>' +
      '</svg>' +
    '</button>'
  );
}

function resolveTappedFsCode(targetEl) {
  if (!targetEl || typeof targetEl.closest !== 'function') return '';
  const tagged = targetEl.closest('[data-fs], [data-fl], [data-figure], fl');
  if (tagged) {
    const code = extractFsCodeFromElement(tagged);
    if (code) return code;
  }
  const directCode = extractFsCodeFromElement(targetEl);
  if (directCode) return directCode;

  if (targetEl.childElementCount === 0) {
    const raw = String(targetEl.textContent || '').trim();
    const match = /\b(FS\d+[A-Z0-9]*)\b/i.exec(raw);
    if (match && match[1]) {
      return normalizeFsCode(match[1]);
    }
  }
  return '';
}

// Deuterocanônicos suplementares (auditoria de módulos órfãos, 18/12/2026):
// o serviço existia completo, mas ninguém chamava — o módulo
// DeuterocanonicosPT e as Bíblias católicas instaladas nunca apareciam no
// leitor. A chave de cache leva a preferência para ligar/desligar ou trocar
// a fonte não servir lista velha.
function deuterocanonCacheSuffix() {
  const prefs = store.getPrefs();
  return prefs.showDeuterocanon === false ? '::dc2=off' : `::dc2=${prefs.deuterocanonSource || 'auto'}`;
}

export async function loadBooksForBible(bible) {
  if (!bible) return [];
  const cacheKey = `${bible.path}${deuterocanonCacheSuffix()}`;
  const cached = store.getCachedBooks(cacheKey);
  if (cached) return cached;

  const adapter = getAdapterForModule(bible);
  if (!adapter) return [];
  const rawBooks = await adapter.getAvailableBooks(bible.path);
  const supplemental = await getSupplementalBooksForBible(bible, rawBooks).catch(() => []);
  const sorted = sortBooksCanonicalOrder([...rawBooks, ...supplemental], { integrateDeuterocanon: true });
  store.setCachedBooks(cacheKey, sorted);
  return sorted;
}

export async function loadChaptersForBible(bible, bookId) {
  if (!bible) return [];
  const cacheKey = `${bible.path}${deuterocanonCacheSuffix()}`;
  const cached = store.getCachedChapters(cacheKey, bookId);
  if (cached) return cached;

  const adapter = getAdapterForModule(bible);
  if (!adapter) return [];
  const rawChapters = await adapter.getChaptersForBook(bible.path, bookId);
  const supplemental = await getSupplementalChaptersForBook(bible, bookId, rawChapters).catch(() => []);
  const sorted = Array.from(new Set(
    [...(Array.isArray(rawChapters) ? rawChapters : []), ...supplemental]
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n) && n > 0)
  )).sort((a, b) => a - b);
  store.setCachedChapters(cacheKey, bookId, sorted);
  return sorted;
}

export function initReaderView(opts = {}) {
  callbacks = { ...callbacks, ...opts };
  ensureCompanionStyles();
  ensurePeopleStyles();
  ensureEventsStyles();
  ensureXrefStyles();
  ensureBibleMeasuresStyles();
  ensureBookIntroStyles();
  ensureShebanqActionStyles();
  ensureMaculaPanelStyles();
  ensureOriginalSourceBadgesStyles();
  ensureReaderMaculaStyles();
  ensureVerseActionsMenuStyles();

  const container = document.getElementById('reader-content');
  if (!container) return;

  container.addEventListener('click', (ev) => {
    if (store.getActiveMode() !== 'bible') return;

    // Plano de leitura: marcar o capítulo como lido desativa a marcação
    const planDoneBtn = ev.target.closest('[data-rp-bible-done]');
    const planUndoBtn = ev.target.closest('[data-rp-bible-undo]');
    if (planDoneBtn || planUndoBtn) {
      ev.stopPropagation();
      const curState = store.getState();
      const loaded = loadReadingPlans();
      if (!loaded.error && loaded.plans.length) {
        if (planDoneBtn) {
          const entries = readingPlanEntriesForChapter(
            loaded.plans, curState.book, curState.chapter);
          if (entries.length) {
            const next = setReadingPlanEntriesDone(loaded.plans, entries, true);
            if (saveReadingPlans(next, loaded.activeId, loaded.markInBible)) {
              lastPlanMarkUndo = {
                book: Number(curState.book),
                chapter: Number(curState.chapter),
                entries
              };
            }
          }
        } else if (lastPlanMarkUndo) {
          const next = setReadingPlanEntriesDone(
            loaded.plans, lastPlanMarkUndo.entries, false);
          if (saveReadingPlans(next, loaded.activeId, loaded.markInBible)) {
            lastPlanMarkUndo = null;
          }
        }
      }
      rerenderReaderPreservingScroll();
      return;
    }

    // Botão ⋮ ao final de cada versículo
    const moreBtn = ev.target.closest('.verse-more-btn');
    if (moreBtn) {
      ev.stopPropagation();
      closeWordActionPopover();
      const vNum = Number(moreBtn.dataset.verseMore) || 1;
      const curState = store.getState();
      const activeBible = store.getActiveBible();
      const verseObj = currentVerses.find((v) => v.verse === vNum) || null;
      const bibleLabel = getPreferredBibleLabel(activeBible);
      const chapterVersesList = currentVerses.map((v) => ({
        verse: v.verse,
        plainText: extractPlainVerseText(v)
      }));

      openVerseActionsMenu({
        anchorEl: moreBtn,
        book: curState.book,
        chapter: curState.chapter,
        verse: vNum,
        modulePath: activeBible ? activeBible.path : '',
        bibleLabel,
        verseText: extractPlainVerseText(verseObj),
        chapterVerses: chapterVersesList,
        onVerseEdited: rerenderReaderPreservingScroll,
        onNotesChanged: rerenderReaderPreservingScroll,
        onOpenCommentary: (payload) => {
          if (typeof callbacks.onOpenCommentary === 'function') {
            callbacks.onOpenCommentary(payload);
          }
        },
        onOpenReferences: ({ book: rb, chapter: rc, verse: rv }) => {
          const xrefsList = currentXrefsMap.get(rv) || [];
          const vObj = currentVerses.find((x) => x.verse === rv) || null;
          callbacks.onOpenVerseXrefs({
            book: rb,
            chapter: rc,
            verse: rv,
            xrefsList,
            originText: extractPlainVerseText(vObj),
            originBibleLabel: bibleLabel
          });
        },
        onOpenSources: (kind) => callbacks.onOpenSources(kind),
        verseTags: collectVerseTags(moreBtn.closest('.verse-item'))
      });
      return;
    }

    // Notas criadas pelo usuário (.verse-note-btn)
    const userNoteBtn = ev.target.closest('.verse-note-btn');
    if (userNoteBtn) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      const vNum = Number(userNoteBtn.dataset.userNoteVerse) || 1;
      const notesList = currentUserNotesByVerse.get(vNum) || [];
      if (!notesList.length) return;

      if (notesList.length === 1) {
        openUserNoteQuickEditor(notesList[0], {
          onSaved: rerenderReaderPreservingScroll
        });
      } else {
        const curState = store.getState();
        const refLabel = formatReference(curState.book, curState.chapter, vNum);
        openVerseLinkOptionsModal({
          title: `Notas — ${refLabel}`,
          items: notesList.map((n) => ({
            label: n.title || 'Nota',
            sub: n.body ? n.body.slice(0, 95) : '',
            raw: n
          })),
          onSelect: (chosen) => {
            if (chosen && chosen.raw) {
              openUserNoteQuickEditor(chosen.raw, {
                onSaved: rerenderReaderPreservingScroll
              });
            }
          }
        });
      }
      return;
    }

    // Etiqueta de função no versículo
    const origSrcPill = ev.target.closest('[data-orig-src-pill]');
    if (origSrcPill) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      const vNum = Number(origSrcPill.getAttribute('data-orig-verse')) || 1;
      const functionId = origSrcPill.getAttribute('data-orig-function-id') || 'palavra';
      const curState = store.getState();
      const sourceEntry = currentOrigSourcesSummary
        ? currentOrigSourcesSummary.getFunctionEntryForVerse(vNum, functionId)
        : null;
      if (sourceEntry) {
        openOriginalSourceResourcePicker({
          book: curState.book,
          chapter: curState.chapter,
          verse: vNum,
          sourceEntry,
          onSelectResource: (chosen) => {
            if (!chosen) return;
            if (chosen.destination === 'visual_studio_sacrifices' || chosen.sourceId === 'biblical_sacrifices') {
              window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
                detail: {
                  initialTab: 'sacrifices',
                  initialBook: curState.book,
                  initialChapter: curState.chapter,
                  initialVerse: vNum,
                  initialSacrificesSection: chosen.subTab || 'verse'
                }
              }));
              return;
            }
            openMaculaForVerse(curState.book, curState.chapter, vNum, {
              initialSourceId: chosen.sourceId || 'clear_bible',
              initialTab: chosen.tab || 'interlinear',
              initialFunction: chosen.functionId || '',
              initialSubFunction: chosen.subFunctionId || '',
              initialSubTab: chosen.subTab || '',
              initialRecension: chosen.recension || '',
              focusSection: chosen.focusSection || ''
            });
          }
        });
      } else if (functionId === 'biblical_sacrifices') {
        window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
          detail: { initialTab: 'sacrifices', initialBook: curState.book, initialChapter: curState.chapter, initialVerse: vNum, initialSacrificesSection: 'verse' }
        }));
      } else {
        openMaculaForVerse(curState.book, curState.chapter, vNum, { initialFunction: functionId });
      }
      return;
    }

    // Selos legados do Texto Original
    const maculaPillBtn = ev.target.closest('[data-macula-verse]');
    if (maculaPillBtn) {
      ev.stopPropagation();
      closeVerseActionsMenu();
      const vNum = Number(maculaPillBtn.getAttribute('data-macula-verse')) || 1;
      const tab = maculaPillBtn.getAttribute('data-macula-tab') || 'interlinear';
      const focusSec = maculaPillBtn.getAttribute('data-macula-focus') || '';
      const curState = store.getState();
      openMaculaForVerse(curState.book, curState.chapter, vNum, {
        initialTab: tab,
        focusSection: focusSec
      });
      return;
    }

    // Toque direto no número do versículo quando há fontes do Texto Original disponíveis
    const verseNumEl = ev.target.closest('.verse-num.has-macula');
    if (verseNumEl && currentOrigSourcesSummary && currentOrigSourcesSummary.hasAnySource) {
      const parentVerse = verseNumEl.closest('.verse-item');
      const vNum = Number(parentVerse && parentVerse.dataset.verse) || 0;
      if (vNum > 0) {
        ev.stopPropagation();
        closeVerseActionsMenu();
        const curState = store.getState();
        openMaculaForVerse(curState.book, curState.chapter, vNum, { initialTab: 'interlinear' });
        return;
      }
    }

    const handledIntro = handleBookIntroClick(ev.target, {
      onNavigateChapterVerse: ({ chapter: targetChap, verse: targetVer }) => {
        const curState = store.getState();
        navigateToVerseRef({
          book: curState.book,
          chapter: targetChap,
          verse: targetVer
        });
      }
    });
    if (handledIntro) {
      ev.stopPropagation();
      return;
    }

    // Recursos embutidos da Barra do Capítulo
    const chStudyBtn = ev.target.closest('[data-sn-chapter-idx]');
    if (chStudyBtn) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      const chIdx = Number(chStudyBtn.dataset.snChapterIdx);
      if (currentChapterStudyNotes.length) {
        const curState = store.getState();
        const refLabel = formatReference(curState.book, curState.chapter);
        openStudyNotesModal({
          title: `Recursos — ${refLabel}`,
          notes: currentChapterStudyNotes,
          initialNoteIdx: chIdx,
          onNavigateRef: navigateToVerseRef,
          onLookupDictionary: (term, lookupOpts) => callbacks.onLookupDictionary(term, lookupOpts)
        });
      }
      return;
    }

    // Comentários embutidos da Bandeja do Versículo
    const verseStudyBtn = ev.target.closest('[data-sn-verse]');
    if (verseStudyBtn) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      const vNum = Number(verseStudyBtn.dataset.snVerse);
      const noteIdx = Number(verseStudyBtn.dataset.snIdx);
      const verseObj = currentVerses.find((v) => v.verse === vNum);
      const trayNotes = Array.isArray(verseObj && verseObj.studyNotes)
        ? verseObj.studyNotes.filter((n) => n.placement === 'tray')
        : [];
      if (trayNotes.length) {
        const refLabel = formatReference(verseObj.book, verseObj.chapter, verseObj.verse);
        openStudyNotesModal({
          title: `Comentários — ${refLabel}`,
          notes: trayNotes,
          initialNoteIdx: noteIdx,
          onNavigateRef: navigateToVerseRef,
          onLookupDictionary: (term, lookupOpts) => callbacks.onLookupDictionary(term, lookupOpts)
        });
      }
      return;
    }

    const fnBtn = ev.target.closest('.v-fn-btn');
    if (fnBtn) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      const verseEl = fnBtn.closest('.verse-item');
      const verseNum = Number(verseEl && verseEl.dataset.verse);
      const fnIdx = Number(fnBtn.dataset.fnIdx);
      const verseObj = currentVerses.find((v) => v.verse === verseNum);
      if (verseObj && verseObj.footnotes && verseObj.footnotes[fnIdx]) {
        const ref = formatReference(verseObj.book, verseObj.chapter, verseObj.verse);
        callbacks.onOpenFootnote(ref, verseObj.footnotes[fnIdx]);
      }
      return;
    }

    // 0. Medidas bíblicas
    const measureBtn = ev.target.closest('.verse-measure-btn');
    if (measureBtn) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      const vNum = Number(measureBtn.dataset.measureVerse);
      const hits = currentMeasuresMap.get(vNum) || [];
      if (hits.length) {
        const curState = store.getState();
        const refLabel = formatReference(curState.book, curState.chapter, vNum);
        openVerseMeasuresModal({ refLabel, hits });
      }
      return;
    }

    // 1. Referências: direto para a aplicação Referências da Exegese
    // (ranking por relevância e conexões), sem tela intermediária
    // "Abrir painel completo" (Fabio, 18/12/2026). A lista completa
    // já abre lá, ordenada; nada se perde do caminho antigo.
    const xrefBtn = ev.target.closest('.verse-xref-btn');
    if (xrefBtn) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      const vNum = Number(xrefBtn.dataset.xrefVerse);
      const xrefsList = currentXrefsMap.get(vNum) || [];
      if (xrefsList.length) {
        const curState = store.getState();
        const activeBible = store.getActiveBible();
        const verseObj = currentVerses.find((v) => v.verse === vNum) || null;
        callbacks.onOpenVerseXrefs({
          book: curState.book,
          chapter: curState.chapter,
          verse: vNum,
          xrefsList,
          originText: extractPlainVerseText(verseObj),
          originBibleLabel: getPreferredBibleLabel(activeBible)
        });
      }
      return;
    }

    // 2. Eventos / Linha do Tempo
    const eventBtn = ev.target.closest('.verse-event-btn');
    if (eventBtn) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      const vNum = Number(eventBtn.dataset.eventVerse);
      const eventsList = currentEventsMap.get(vNum) || [];
      if (eventsList.length) {
        const curState = store.getState();
        const refLabel = formatReference(curState.book, curState.chapter, vNum);

        openVerseLinkOptionsModal({
          title: `Eventos — ${refLabel}`,
          items: eventsList.map((item) => ({
            label: item.title,
            sub: [item.yearLabel, item.eraShortLabel || item.eraLabel].filter(Boolean).join(' • '),
            raw: item
          })),
          onSelect: (chosen) => {
            callbacks.onOpenVerseEvents({
              book: curState.book,
              chapter: curState.chapter,
              verse: vNum,
              eventsList,
              initialEventId: chosen.raw.id
            });
          }
        });
      }
      return;
    }

    // 3. Pessoas / Genealogia
    const peopleBtn = ev.target.closest('.verse-people-btn');
    if (peopleBtn) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      const vNum = Number(peopleBtn.dataset.peopleVerse);
      const peopleList = currentPeopleMap.get(vNum) || [];
      if (peopleList.length) {
        const curState = store.getState();
        const refLabel = formatReference(curState.book, curState.chapter, vNum);

        openVerseLinkOptionsModal({
          title: `Pessoas — ${refLabel}`,
          items: peopleList.map((p) => ({
            label: p.name,
            sub: [p.disambiguation, p.lifespanLabel].filter(Boolean).join(' • '),
            raw: p
          })),
          onSelect: (chosen) => {
            callbacks.onOpenVersePeople({
              book: curState.book,
              chapter: curState.chapter,
              verse: vNum,
              peopleList,
              initialPersonId: chosen.raw.id
            });
          }
        });
      }
      return;
    }

    // 4. Localização / Mapa
    const mapPinBtn = ev.target.closest('.v-map-pin-btn');
    if (mapPinBtn) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      const vNum = Number(mapPinBtn.dataset.mapVerse);
      const markerInfo = currentMapMarkers.get(vNum);
      if (markerInfo) {
        const curState = store.getState();
        const refLabel = formatReference(curState.book, curState.chapter, vNum);
        const locs = Array.isArray(markerInfo.locations) ? markerInfo.locations : [];
        const nativeMaps = Array.isArray(markerInfo.nativeMaps) ? markerInfo.nativeMaps : [];

        const optionItems = locs.length
          ? locs.map((loc) => ({
              kind: 'place',
              label: loc.name || 'Local bíblico',
              sub: loc.modernName || loc.info || 'Abrir local no mapa',
              raw: loc
            }))
          : nativeMaps.map((nm) => ({
              kind: 'nativeMap',
              label: nm.title || nm.id || 'Mapa bíblico',
              sub: 'Mapa associado ao versículo',
              raw: nm
            }));

        if (!optionItems.length) {
          callbacks.onOpenVerseMap(markerInfo);
          return;
        }

        openVerseLinkOptionsModal({
          title: `Locais no Mapa — ${refLabel}`,
          topActionLabel: locs.length > 1 ? `Abrir todos os locais no mapa (${locs.length})` : '',
          onTopAction: locs.length > 1 ? () => callbacks.onOpenVerseMap(markerInfo) : null,
          items: optionItems,
          onSelect: (chosen) => {
            if (chosen.kind === 'place') {
              const others = locs.filter((l) => l !== chosen.raw);
              callbacks.onOpenVerseMap({
                ...markerInfo,
                locations: [chosen.raw, ...others]
              });
            } else {
              callbacks.onOpenVerseMap(markerInfo);
            }
          }
        });
      }
      return;
    }

    // 5. Dicionários ilustrados (_br): Animais, Plantas e Objetos
    const cmpBtn = ev.target.closest('.v-companion-btn');
    if (cmpBtn) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      const vNum = Number(cmpBtn.dataset.cmpVerse);
      const cat = cmpBtn.dataset.cmpCat || '';
      const groups = currentCompanionMap.get(vNum) || [];
      const group = groups.find((g) => g.category === cat);
      if (group && Array.isArray(group.entries) && group.entries.length) {
        const curState = store.getState();
        const verseObj = currentVerses.find((v) => v.verse === vNum) || {
          book: curState.book,
          chapter: curState.chapter,
          verse: vNum
        };
        const refLabel = formatReference(verseObj.book, verseObj.chapter, verseObj.verse);

        openVerseLinkOptionsModal({
          title: `${group.label} — ${refLabel}`,
          items: group.entries.map((entry) => ({
            label: entry,
            sub: group.shortLabel || 'Abrir no dicionário',
            raw: entry
          })),
          onSelect: (chosen) => {
            callbacks.onOpenCompanionGroup({
              verseObj,
              group: { ...group, entries: [chosen.raw] },
              refLabel
            });
          }
        });
      }
      return;
    }

    // Códigos de figuras de linguagem FS...
    const fsCode = resolveTappedFsCode(ev.target);
    if (fsCode) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      const activeBible = store.getActiveBible();
      callbacks.onLookupDictionary(fsCode, {
        moduleHint: 'fs',
        sourceModulePath: activeBible ? activeBible.path : ''
      });
      return;
    }

    // Contagem de frequência ETCBC/SHEBANQ
    const freqEl = ev.target.closest('.shb-freq, [data-freq-query]');
    if (freqEl) {
      const freqLabel = String(freqEl.dataset.freqLabel || freqEl.textContent || '').trim();
      if (freqLabel) {
        ev.stopPropagation();
        closeWordActionPopover();
        closeVerseActionsMenu();
        const morphCard = freqEl.closest('.shb-morph');
        const verseEl = freqEl.closest('.verse-item');
        const origEl = morphCard ? morphCard.querySelector('.shb-orig:not(.is-elided)') : null;
        const translitEl = morphCard ? morphCard.querySelector('.shb-translit:not(.is-empty)') : null;
        const glossEl = morphCard ? morphCard.querySelector('.shb-gloss:not(.is-empty)') : null;
        const cardLemmaEl = morphCard ? morphCard.querySelector('.shb-lemma:not(.is-empty)') : null;

        const surface = origEl ? String(origEl.textContent || '').trim() : '';
        const translit = translitEl ? String(translitEl.textContent || '').trim() : '';
        const gloss = glossEl ? String(glossEl.textContent || '').trim() : '';
        const lemma = String(
          (cardLemmaEl && cardLemmaEl.dataset.lemmaLookup) ||
          freqEl.dataset.freqLemma ||
          (morphCard && morphCard.dataset.lemma) ||
          (cardLemmaEl && cardLemmaEl.textContent) ||
          ''
        ).trim();
        const consLex = String(
          (cardLemmaEl && cardLemmaEl.dataset.lemmaCons) ||
          freqEl.dataset.freqQuery ||
          ''
        ).trim();
        const wordId = String((morphCard && morphCard.dataset.wordId) || '').trim();
        const sheCode = String((morphCard && morphCard.dataset.she) || '').trim();
        const originVerse = Number(verseEl && verseEl.dataset.verse) || 0;

        callbacks.onOpenShebanqFreq({
          freqLabel,
          surface,
          translit,
          gloss,
          lemma,
          consLex,
          wordId,
          sheCode,
          originVerse
        });
        return;
      }
    }

    // Lema no rodapé do cartão interlinear
    const lemmaEl = ev.target.closest('[data-lemma-lookup]');
    if (lemmaEl && lemmaEl.dataset.lemmaLookup) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      const primaryLemma = String(lemmaEl.dataset.lemmaLookup || '').trim();
      const consLemma = String(lemmaEl.dataset.lemmaCons || '').trim();
      if (primaryLemma) {
        const fallbackTerms = [];
        if (consLemma && consLemma !== primaryLemma) {
          fallbackTerms.push(consLemma);
        }
        const isHebrew = RE_HEBREW_CHARS.test(primaryLemma);
        if (isHebrew) {
          const stripped = stripHebrewMarks(primaryLemma);
          if (stripped && stripped !== primaryLemma && !fallbackTerms.includes(stripped)) {
            fallbackTerms.push(stripped);
          }
        }
        const verseEl = lemmaEl.closest('.verse-item');
        const originVerse = Number(verseEl && verseEl.dataset.verse) || 0;
        callbacks.onLookupDictionary(primaryLemma, {
          moduleHint: isHebrew ? 'hebr' : '',
          fallbackTerms,
          originVerse
        });
      }
      return;
    }

    const strongEl = ev.target.closest('[data-strong]');
    if (strongEl && strongEl.dataset.strong) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      callbacks.onLookupDictionary(strongEl.dataset.strong, { moduleHint: 'strong' });
      return;
    }

    const morphEl = ev.target.closest('[data-morph]');
    if (morphEl && morphEl.dataset.morph) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      callbacks.onLookupDictionary(morphEl.dataset.morph, { moduleHint: 'morph' });
      return;
    }

    const lnEl = ev.target.closest('[data-ln]');
    if (lnEl && lnEl.dataset.ln) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      const firstDomain = String(lnEl.dataset.ln).split(',')[0].trim();
      if (firstDomain) {
        callbacks.onLookupDictionary(firstDomain, { moduleHint: 'louw' });
      }
      return;
    }

    const bdbEl = ev.target.closest('[data-bdb]');
    if (bdbEl && bdbEl.dataset.bdb) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      callbacks.onLookupDictionary(bdbEl.dataset.bdb, { moduleHint: 'bdb' });
      return;
    }

    const twotEl = ev.target.closest('[data-twot]');
    if (twotEl && twotEl.dataset.twot) {
      ev.stopPropagation();
      closeWordActionPopover();
      closeVerseActionsMenu();
      callbacks.onLookupDictionary(twotEl.dataset.twot, { moduleHint: 'twot' });
      return;
    }

    const gkEl = ev.target.closest('[data-gk], [data-hgk]');
    if (gkEl) {
      const code = gkEl.dataset.gk || gkEl.dataset.hgk || '';
      if (code) {
        ev.stopPropagation();
        closeWordActionPopover();
        closeVerseActionsMenu();
        callbacks.onLookupDictionary(code, { moduleHint: 'gk' });
      }
      return;
    }

    const actionBtn = ev.target.closest('[data-empty-action]');
    if (actionBtn) {
      closeWordActionPopover();
      closeVerseActionsMenu();
      const action = actionBtn.dataset.emptyAction;
      if (action === 'sources') callbacks.onOpenSources();
      if (action === 'permission') callbacks.onRequestPermission();
      return;
    }

    const sel = window.getSelection ? window.getSelection() : null;
    if (sel && !sel.isCollapsed && sel.toString().trim()) {
      return;
    }

    const verseEl = ev.target.closest('.verse-item');
    if (!verseEl) {
      closeWordActionPopover();
      closeVerseActionsMenu();
      return;
    }

    const verseNum = Number(verseEl.dataset.verse);
    const alreadySelected = selectedVerseNum === verseNum && verseEl.classList.contains('is-selected');

    closeWordActionPopover();
    closeVerseActionsMenu();
    selectedVerseNum = alreadySelected ? null : verseNum;

    container.querySelectorAll('.verse-item.is-selected').forEach((el) => {
      el.classList.remove('is-selected');
    });

    const curState = store.getState();
    const refLabel = document.getElementById('label-active-ref');
    const firstVerseNum = currentVerses[0] ? currentVerses[0].verse : 1;

    if (!alreadySelected) {
      verseEl.classList.add('is-selected');
      store.setActiveVerse(verseNum, { silent: true });
      if (refLabel) {
        refLabel.textContent = formatCompactRef(curState.book, curState.chapter, verseNum);
      }
      const verseObj = currentVerses.find((v) => v.verse === verseNum) || null;
      eventBus.emit(EVENTS.VERSE_TAPPED, verseObj);
    } else {
      store.setActiveVerse(firstVerseNum, { silent: true });
      if (refLabel) {
        refLabel.textContent = formatCompactRef(curState.book, curState.chapter, firstVerseNum);
      }
      eventBus.emit(EVENTS.VERSE_TAPPED, null);
    }
  });
}

function updateChrome(bible, bookId, chapter, navLimits = {}, verseFocus = 1) {
  const bibleLabel = document.getElementById('label-active-bible');
  const refLabel = document.getElementById('label-active-ref');
  const metaLabel = document.getElementById('chapter-meta');
  const topPrevBtn = document.getElementById('btn-top-prev-chapter');
  const topNextBtn = document.getElementById('btn-top-next-chapter');
  const prevBtn = document.getElementById('btn-prev-chapter');
  const nextBtn = document.getElementById('btn-next-chapter');

  const activeLabel = getPreferredBibleLabel(bible);

  if (bibleLabel) {
    bibleLabel.textContent = activeLabel;
  }
  if (refLabel) {
    refLabel.textContent = bible ? formatCompactRef(bookId, chapter, verseFocus) : 'Selecionar';
  }
  if (metaLabel && store.getActiveMode() === 'bible') {
    metaLabel.textContent = bible
      ? `${activeLabel} • ${formatReference(bookId, chapter)}`
      : 'Nenhuma fonte configurada';
  }

  const disablePrev = !bible || Boolean(navLimits.isFirst);
  const disableNext = !bible || Boolean(navLimits.isLast);

  if (topPrevBtn) topPrevBtn.disabled = disablePrev;
  if (topNextBtn) topNextBtn.disabled = disableNext;
  if (store.getActiveMode() === 'bible') {
    if (prevBtn) prevBtn.disabled = disablePrev;
    if (nextBtn) nextBtn.disabled = disableNext;
  }

  callbacks.onBibleChromeUpdated({ bible, bookId, chapter });
}

function renderEmptyState({ title, message, primaryLabel, primaryAction, secondaryLabel, secondaryAction }) {
  closeWordActionPopover();
  closeVerseActionsMenu();
  const container = document.getElementById('reader-content');
  if (!container) return;
  container.classList.remove('has-interlinear');
  currentVerses = [];
  currentChapterStudyNotes = [];
  currentCompanionMap = new Map();
  currentMapMarkers = new Map();
  currentPeopleMap = new Map();
  currentEventsMap = new Map();
  currentXrefsMap = new Map();
  currentMeasuresMap = new Map();
  currentUserNotesByVerse = new Map();
  currentOrigSourcesSummary = null;
  currentMaculaMarkers = null;
  selectedVerseNum = null;

  container.innerHTML = `
    <div class="empty-state">
      <h2>${escapeHtml(title)}</h2>
      <p>${escapeHtml(message)}</p>
      <div class="empty-state-actions">
        ${primaryLabel ? `<button type="button" class="primary-btn" data-empty-action="${primaryAction}">${escapeHtml(primaryLabel)}</button>` : ''}
        ${secondaryLabel ? `<button type="button" class="secondary-btn" data-empty-action="${secondaryAction}">${escapeHtml(secondaryLabel)}</button>` : ''}
      </div>
    </div>
  `;
}

// Marcação do plano de leitura (Fabio, 02/01/2027): capítulo que falta
// ler ganha faixa discreta nos versículos e barra no cabeçalho para
// marcar como lido; marcado, a marcação desativa. Ligada à referência,
// aparece em qualquer versão. Desfazer guarda as ocorrências exatas.
let lastPlanMarkUndo = null;
let planMarkCacheRaw = null;
let planMarkCacheLoaded = null;

function readingPlanMarkFor(book, chapter) {
  try {
    // Capítulo redesenha muito: só relê os planos se o salvo mudou.
    const raw = window.localStorage.getItem('gobible_reading_plans_v1');
    if (raw !== planMarkCacheRaw || !planMarkCacheLoaded) {
      planMarkCacheRaw = raw;
      planMarkCacheLoaded = loadReadingPlans();
    }
    const loaded = planMarkCacheLoaded;
    if (loaded.error || !loaded.markInBible || !loaded.plans.length) {
      return { entries: [], loaded };
    }
    return {
      entries: readingPlanEntriesForChapter(loaded.plans, book, chapter),
      loaded
    };
  } catch (err) {
    return { entries: [], loaded: null };
  }
}

function buildReadingPlanBarHtml(book, chapter, entries) {
  const undoHere = lastPlanMarkUndo
    && lastPlanMarkUndo.book === Number(book)
    && lastPlanMarkUndo.chapter === Number(chapter)
    && lastPlanMarkUndo.entries.length;
  if (!entries.length && !undoHere) return '';
  if (!entries.length && undoHere) {
    return `<div class="rp-bible-bar is-done">
      <span>Plano de leitura · ${escapeHtml(getBookName(book))} ${chapter} marcado como lido.</span>
      <button type="button" class="rp-bible-btn" data-rp-bible-undo="1">Desfazer</button>
    </div>`;
  }
  const plansLabel = [...new Set(entries.map((e) => e.planTitle))].join(' · ');
  const daysLabel = [...new Set(entries.map((e) => `Dia ${e.dayN}`))].join(', ');
  return `<div class="rp-bible-bar">
    <span><strong>Plano de leitura</strong> · ${escapeHtml(daysLabel)} · ${escapeHtml(plansLabel)}</span>
    <button type="button" class="rp-bible-btn" data-rp-bible-done="1">Marcar como lido</button>
  </div>`;
}

function buildVerseItemHtml(v, {
  editRec = null,
  hasMacula = false,
  hasOrigSources = false,
  showSpeakers = false,
  showSpeakerNames = false,
  inReadingPlan = false
} = {}) {
  if (editRec) {
    v.editedText = editRec.text;
  } else {
    delete v.editedText;
  }

  const verseBodyHtml = editRec
    ? `${escapeHtml(editRec.text)}<span class="v-edited-badge" title="Texto editado localmente">Editado</span>`
    : v.html;

  const isInterlinear = !editRec && v.html.includes('il-block');
  const isQInterlinear = !editRec && v.html.includes('il-q-flow');
  const hasMultiVersion = !editRec && v.html.includes('mv-stack');
  const hasBlockContent =
    isInterlinear ||
    hasMultiVersion ||
    (!editRec && (
      v.html.includes('v-rtl') ||
      v.html.includes('v-parallel-sep') ||
      v.html.includes('ucrt-')
    ));
  const hasRtlContent =
    !editRec &&
    !isInterlinear &&
    !hasMultiVersion &&
    v.html.includes('v-rtl') &&
    !v.html.includes('v-ltr');

  const vSpeakers = (showSpeakers && hasMacula && currentMaculaMarkers)
    ? currentMaculaMarkers.getSpeakersForVerse(v.verse)
    : [];
  const deepestSpk = vSpeakers.length ? vSpeakers[vSpeakers.length - 1] : null;
  const speakerNames = [];
  if (showSpeakerNames && vSpeakers.length > 0) {
    for (const s of vSpeakers) {
      const lbl = String((s && (s.speakerLabelPt || s.speakerName)) || '').trim();
      if (lbl && !speakerNames.includes(lbl)) speakerNames.push(lbl);
    }
  }
  const speakerNameHtml = speakerNames.length
    ? `<span class="verse-speaker-tag" title="Falante no texto">${escapeHtml(speakerNames.join(' • '))}</span>`
    : '';

  const itemClasses = [
    'verse-item',
    isInterlinear ? 'is-interlinear' : '',
    isQInterlinear ? 'is-q-interlinear' : '',
    hasBlockContent ? 'has-block-content' : '',
    hasRtlContent ? 'has-rtl-content' : '',
    deepestSpk ? 'has-speaker-stripe' : '',
    inReadingPlan ? 'is-reading-plan' : '',
    selectedVerseNum === v.verse ? 'is-selected' : ''
  ].filter(Boolean).join(' ');

  const itemStyle = deepestSpk
    ? ` style="--v-spk-col:${escapeHtml(deepestSpk.speakerColor || '#2563eb')};"`
    : '';

  const companionGroups = currentCompanionMap.get(v.verse) || [];
  const companionHtml = buildCompanionBarHtml(v.verse, companionGroups);
  const verseMeasures = currentMeasuresMap.get(v.verse) || [];
  const measureBtnHtml = buildVerseMeasureBtnHtml(v.verse, verseMeasures);
  const verseXrefs = currentXrefsMap.get(v.verse) || [];
  const xrefBtnHtml = buildVerseXrefBtnHtml(v.verse, verseXrefs);
  const mapMarker = currentMapMarkers.get(v.verse) || null;
  const mapPinHtml = buildVerseMapPinHtml(v.verse, mapMarker);
  const versePeople = currentPeopleMap.get(v.verse) || [];
  const peopleBtnHtml = buildVersePeopleBtnHtml(v.verse, versePeople);
  const verseEvents = currentEventsMap.get(v.verse) || [];
  const eventBtnHtml = buildVerseEventsBtnHtml(v.verse, verseEvents);
  const verseUserNotes = currentUserNotesByVerse.get(v.verse) || [];
  const userNoteBtnHtml = buildVerseUserNoteBtnHtml(v.verse, verseUserNotes);
  const origSourcePillsHtml = hasOrigSources
    ? buildVerseOriginalSourcePillsHtml(currentOrigSourcesSummary, v.verse)
    : '';
  const moreBtnHtml = buildVerseMoreBtnHtml(v.verse);
  const verseHasOrig = Boolean(origSourcePillsHtml);
  const showStudyNotes = store.getPrefs().showFootnotes !== false;
  const verseTrayNotes = showStudyNotes && Array.isArray(v.studyNotes)
    ? v.studyNotes.filter((n) => n.placement === 'tray')
    : [];
  const studyTrayHtml = buildVerseStudyTrayHtml(v.verse, verseTrayNotes);

  const verseNumTitle = verseHasOrig
    ? ' title="Toque no número para abrir o Texto Original"'
    : '';

  const headingsHtml = (Array.isArray(v.headings) && v.headings.length > 0)
    ? v.headings.map((h) => `<h2 class="section-heading">${escapeHtml(h)}</h2>`).join('')
    : '';

  return (
    headingsHtml +
    `<div class="${itemClasses}"${itemStyle} data-book="${v.book}" data-chapter="${v.chapter}" data-verse="${v.verse}">` +
      `<span class="verse-num${verseHasOrig ? ' has-macula' : ''}"${verseNumTitle}>${v.verse}</span>` +
      speakerNameHtml +
      `<span class="verse-text exg-markup-root" data-exg-target-key="bible:${v.book}:${v.chapter}:${v.verse}">${verseBodyHtml}</span>` +
      companionHtml +
      measureBtnHtml +
      xrefBtnHtml +
      mapPinHtml +
      peopleBtnHtml +
      eventBtnHtml +
      userNoteBtnHtml +
      origSourcePillsHtml +
      moreBtnHtml +
      studyTrayHtml +
    '</div>'
  );
}

function buildFullChapterHtml(targetBook, targetChapter, verses, chapterEditsMap, prefs) {
  const hasMacula = Boolean(currentMaculaMarkers && currentMaculaMarkers.available);
  const hasOrigSources = Boolean(currentOrigSourcesSummary && currentOrigSourcesSummary.hasAnySource);
  const showSpeakers = Boolean(prefs.showSpeakers);
  const showSpeakerNames = Boolean(prefs.showSpeakerNames);

  const planMark = readingPlanMarkFor(targetBook, targetChapter);
  const inReadingPlan = planMark.entries.length > 0;

  const parts = [];
  parts.push(`
    <header class="chapter-header">
      <h1 class="chapter-title">${escapeHtml(getBookName(targetBook))} ${targetChapter}</h1>
      ${buildReadingPlanBarHtml(targetBook, targetChapter, planMark.entries)}
    </header>
    ${buildBookIntroCardHtml(targetBook, targetChapter)}
    ${buildChapterStudyBarHtml(currentChapterStudyNotes)}
    <div class="verse-list">
  `);

  for (const v of verses) {
    parts.push(buildVerseItemHtml(v, {
      editRec: chapterEditsMap.get(v.verse) || null,
      hasMacula,
      hasOrigSources,
      showSpeakers,
      showSpeakerNames,
      inReadingPlan
    }));
  }

  parts.push('</div>');
  return parts.join('');
}

export async function renderReader({ resetScroll = true, restoreScrollTop = null, scrollToVerse = null } = {}) {
  if (store.getActiveMode() !== 'bible') return;
  closeWordActionPopover();
  closeVerseActionsMenu();

  const seq = ++renderSeq;
  const state = store.getState();
  const bible = store.getActiveBible();
  const lockedLimits = { isFirst: true, isLast: true, isFirstBook: true, isLastBook: true };

  if (nativeBridge.isNative() && !state.hasStoragePermission) {
    updateChrome(null, state.book, state.chapter, lockedLimits, 0);
    renderEmptyState({
      title: 'Permissão de leitura necessária',
      message: 'Para abrir suas Bíblias MySword diretamente em modo somente leitura (sem copiar arquivos), conceda acesso aos arquivos do dispositivo. O aplicativo nunca vasculha o armazenamento sozinho.',
      primaryLabel: 'Conceder permissão',
      primaryAction: 'permission',
      secondaryLabel: 'Abrir Configurações',
      secondaryAction: 'sources'
    });
    return;
  }

  if (!bible) {
    updateChrome(null, state.book, state.chapter, lockedLimits, 0);
    renderEmptyState({
      title: 'Nenhuma Bíblia adicionada',
      message: 'Você tem controle total sobre onde o aplicativo lê arquivos. Aponte manualmente um arquivo .bbl.mybible específico ou uma pasta com suas Bíblias MySword.',
      primaryLabel: 'Adicionar Bíblia MySword',
      primaryAction: 'sources'
    });
    return;
  }

  const adapter = getAdapterForModule(bible);
  if (!adapter) {
    updateChrome(bible, state.book, state.chapter, lockedLimits, 0);
    renderEmptyState({
      title: 'Formato não suportado',
      message: `Nenhum adaptador registrado para o formato "${bible.formatId}".`,
      primaryLabel: 'Gerenciar fontes',
      primaryAction: 'sources'
    });
    return;
  }

  try {
    // 1. Livros reais deste módulo; deuterocanônico suplementar só entra
    // se a Bíblia ativa for católica (protestante lista só os 66 dela) e
    // a preferência "mostrar deuterocanônicos" estiver ligada.
    const books = await loadBooksForBible(bible);
    if (seq !== renderSeq || store.getActiveMode() !== 'bible') return;

    if (!books.length) {
      updateChrome(bible, state.book, state.chapter, lockedLimits, 0);
      renderEmptyState({
        title: 'Módulo vazio ou ilegível',
        message: `Não foi possível encontrar livros em "${bible.title}". Verifique se o arquivo ainda existe no local autorizado.`,
        primaryLabel: 'Gerenciar fontes',
        primaryAction: 'sources'
      });
      return;
    }

    const genesisBook = books.includes(1) ? 1 : books[0];
    // Deuterocanônico já aberto (leitura explícita, ex.: Susana/Bel pela
    // catena) não é derrubado para Gênesis só porque a Bíblia ativa é
    // protestante e a lista de livros não o mostra (Fabio, 18/12/2026).
    const explicitDeuterocanonOpen =
      isDeuterocanonicalBook(state.book) ||
      isDeuterocanonicalChapter(state.book, state.chapter);
    const hasCurrentBook = books.includes(state.book) || explicitDeuterocanonOpen;
    let targetBook = hasCurrentBook ? state.book : genesisBook;
    let fellBackToGenesis = !hasCurrentBook;

    let chapters = await loadChaptersForBible(bible, targetBook);
    if (seq !== renderSeq || store.getActiveMode() !== 'bible') return;
    if (explicitDeuterocanonOpen && !chapters.includes(state.chapter)) {
      chapters = [...chapters, state.chapter].sort((a, b) => a - b);
    }

    // Se o capítulo atual não existe neste módulo, redireciona para Gênesis 1:1
    // (exceto deuterocanônico já aberto, acima).
    if (!fellBackToGenesis && !chapters.includes(state.chapter)) {
      fellBackToGenesis = true;
      targetBook = genesisBook;
      if (targetBook !== state.book) {
        chapters = await loadChaptersForBible(bible, targetBook);
        if (seq !== renderSeq || store.getActiveMode() !== 'bible') return;
      }
    }

    const targetChapter = fellBackToGenesis
      ? (chapters.includes(1) ? 1 : (chapters[0] || 1))
      : (chapters.includes(state.chapter) ? state.chapter : (chapters[0] || 1));

    if (fellBackToGenesis) {
      store.setLocation(targetBook, targetChapter, 1);
      return;
    }

    if (targetBook !== state.book || targetChapter !== state.chapter) {
      store.setLocation(targetBook, targetChapter, 1);
      return;
    }

    const prefs = store.getPrefs();
    const showStudyNotes = prefs.showFootnotes !== false;
    const chapterQueryOpts = {
      showStrongs: Boolean(prefs.showStrongs),
      showMorph: Boolean(prefs.showMorph),
      showLemma: prefs.showLemma !== false,
      showTranslit: prefs.showTranslit !== false,
      showGloss: prefs.showGloss !== false,
      showLexCodes: prefs.showLexCodes !== false,
      showFootnotes: showStudyNotes
    };

    // 2. Carrega os versículos do capítulo imediatamente para exibição instantânea
    const rawVerses = await adapter.getChapterVerses(bible.path, targetBook, targetChapter, chapterQueryOpts)
      .catch(() => []);
    if (seq !== renderSeq || store.getActiveMode() !== 'bible') return;

    let verses = Array.isArray(rawVerses) ? rawVerses.slice() : [];
    // Capítulo deuterocanônico que a Bíblia ativa não tem (Tobias, Dn 13–14,
    // Et 11–16) e acréscimos de Dn 3 / Et 10 vêm da fonte suplementar.
    if (
      isDeuterocanonicalChapter(targetBook, targetChapter)
      || (targetBook === 27 && targetChapter === 3)
      || (targetBook === 17 && targetChapter === 10)
    ) {
      verses = await enrichChapterWithDeuterocanon(
        bible, targetBook, targetChapter, verses, chapterQueryOpts
      ).catch(() => verses);
      if (seq !== renderSeq || store.getActiveMode() !== 'bible') return;
    }
    const maxV = verses.reduce((acc, v) => Math.max(acc, Number(v && v.verse) || 0), 0);

    // Se estava em um versículo deuterocanônico (ex.: Dn 3:50 ou Et 10:8) que não existe neste módulo,
    // redireciona para Gênesis 1:1
    const requestedVerse = Number(scrollToVerse) || 0;
    const storedVerse = Number(state.verse) || 1;
    if (
      requestedVerse === 0 &&
      storedVerse > maxV &&
      (isDeuterocanonicalBook(targetBook) || isDeuterocanonicalChapter(targetBook, targetChapter) || isDeuterocanonicalVerse(targetBook, targetChapter, storedVerse, 99))
    ) {
      store.setLocation(genesisBook, 1, 1);
      return;
    }

    for (const v of verses) {
      if (isDeuterocanonicalVerse(targetBook, targetChapter, v.verse, maxV)) {
        v.isDeuterocanonical = true;
      }
    }

    const chapterEditsMap = getChapterVerseEdits(bible.path, targetBook, targetChapter);

    const bookIdx = books.indexOf(targetBook);
    const chapIdx = chapters.indexOf(targetChapter);
    const isFirstBook = bookIdx <= 0;
    const isLastBook = bookIdx < 0 || bookIdx >= books.length - 1;
    const isFirst = isFirstBook && chapIdx <= 0;
    const isLast = isLastBook && (chapIdx < 0 || chapIdx >= chapters.length - 1);

    const firstVerseInChap = verses[0] ? verses[0].verse : 1;
    const hasStoredVerse = verses.some((v) => v.verse === storedVerse);
    const activeVerseNum = requestedVerse > 0
      ? requestedVerse
      : (hasStoredVerse ? storedVerse : firstVerseInChap);

    if (activeVerseNum !== state.verse) {
      store.setActiveVerse(activeVerseNum, { silent: true });
    }

    updateChrome(bible, targetBook, targetChapter, { isFirst, isLast, isFirstBook, isLastBook }, activeVerseNum);

    const nextChapterKey = `${targetBook}:${targetChapter}`;
    const sameChapter = currentLoadedChapterKey === nextChapterKey;
    currentLoadedChapterKey = nextChapterKey;

    currentVerses = verses;
    selectedVerseNum = requestedVerse > 0
      ? requestedVerse
      : (activeVerseNum > firstVerseInChap ? activeVerseNum : null);
    currentMeasuresMap = detectMeasuresInChapter(verses, targetBook, targetChapter);

    if (!sameChapter) {
      currentCompanionMap = new Map();
      currentMapMarkers = new Map();
      currentPeopleMap = new Map();
      currentEventsMap = new Map();
      currentXrefsMap = new Map();
      currentUserNotesByVerse = new Map();
      currentOrigSourcesSummary = null;
      // Carrega instantaneamente (0ms) do cache de falantes/Texto Original se já estiver pré-carregado
      const cachedMac = getCachedMaculaChapterMarkers(targetBook, targetChapter);
      currentMaculaMarkers = (cachedMac && cachedMac.available) ? cachedMac : null;
    } else if (!currentMaculaMarkers) {
      const cachedMac = getCachedMaculaChapterMarkers(targetBook, targetChapter);
      if (cachedMac && cachedMac.available) {
        currentMaculaMarkers = cachedMac;
      }
    }

    const chapterStudyNotes = [];
    if (showStudyNotes) {
      for (const v of verses) {
        const list = Array.isArray(v.studyNotes) ? v.studyNotes : [];
        for (const n of list) {
          if (n.placement === 'chapter') {
            chapterStudyNotes.push({
              ...n,
              verse: v.verse,
              idx: chapterStudyNotes.length
            });
          }
        }
      }
    }
    currentChapterStudyNotes = chapterStudyNotes;

    const hasInterlinear = verses.some((v) => v.html.includes('il-block'));
    const container = document.getElementById('reader-content');
    if (container) {
      container.classList.toggle('has-interlinear', hasInterlinear);
      container.innerHTML = buildFullChapterHtml(targetBook, targetChapter, verses, chapterEditsMap, prefs);
      applyMarkupRoots(container);
    }

    const scrollBox = document.getElementById('reader-scroll');
    if (requestedVerse > 0 && container) {
      const targetVerseEl = container.querySelector(`.verse-item[data-verse="${requestedVerse}"]`);
      if (targetVerseEl) {
        selectedVerseNum = requestedVerse;
        targetVerseEl.classList.add('is-selected');
        targetVerseEl.scrollIntoView({ behavior: 'auto', block: 'center' });
      }
    } else if (typeof restoreScrollTop === 'number' && scrollBox) {
      scrollBox.scrollTop = Math.max(0, restoreScrollTop);
    } else if (resetScroll && scrollBox) {
      scrollBox.scrollTo({ top: 0, behavior: 'auto' });
    }

    // 2.5. Se os falantes ainda não estavam em cache, busca-os com prioridade máxima
    // e aplica assim que chegarem (sem ficar preso esperando dicionários/mapas/epígrafes)
    const fastSpeakersPromise = (!currentMaculaMarkers && (prefs.showSpeakers || prefs.showSpeakerNames))
      ? getMaculaChapterMarkers(targetBook, targetChapter)
        .then((fastMac) => {
          if (seq !== renderSeq || store.getActiveMode() !== 'bible') return fastMac;
          if (fastMac && fastMac.available && !currentMaculaMarkers) {
            currentMaculaMarkers = fastMac;
            const live = document.getElementById('reader-content');
            if (live && live.isConnected) {
              const keepTop = scrollBox ? scrollBox.scrollTop : 0;
              live.innerHTML = buildFullChapterHtml(targetBook, targetChapter, verses, chapterEditsMap, store.getPrefs());
              applyMarkupRoots(live);
              if (scrollBox) scrollBox.scrollTop = keepTop;
            }
          }
          return fastMac;
        })
        .catch(() => null)
      : Promise.resolve(currentMaculaMarkers);

    // 3. Carrega recursos auxiliares em paralelo sem bloquear a exibição inicial do texto
    const [companionMap, peopleMap, eventsMap, xrefsMap, origSummary, userNotesInfo, mapMarkers] = await Promise.all([
      loadCompanionRefsForChapter(store.getDictionaries(), targetBook, targetChapter).catch(() => new Map()),
      hasPeopleDb() ? getChapterPeopleMap(targetBook, targetChapter).catch(() => new Map()) : Promise.resolve(new Map()),
      hasEventsDataset() ? getChapterEventsMap(targetBook, targetChapter).catch(() => new Map()) : Promise.resolve(new Map()),
      hasXrefDataset() ? getChapterXrefsMap(targetBook, targetChapter).catch(() => new Map()) : Promise.resolve(new Map()),
      loadOriginalSourcesChapterSummary(targetBook, targetChapter).catch(() => null),
      getNotesForBibleChapter(targetBook, targetChapter).catch(() => ({ bookNotes: [], chapterNotes: [], byVerse: new Map() })),
      loadMapMarkersForChapter(targetBook, targetChapter, verses).catch(() => new Map()),
      enrichChapterWithEpigraphs(bible, targetBook, targetChapter, verses).catch(() => verses),
      fastSpeakersPromise
    ]);
    if (seq !== renderSeq || store.getActiveMode() !== 'bible') return;

    currentCompanionMap = companionMap || new Map();
    currentMapMarkers = mapMarkers || new Map();
    currentPeopleMap = peopleMap || new Map();
    currentEventsMap = eventsMap || new Map();
    currentXrefsMap = xrefsMap || new Map();
    currentUserNotesByVerse = (userNotesInfo && userNotesInfo.byVerse) || new Map();
    currentOrigSourcesSummary = (origSummary && origSummary.hasAnySource) ? origSummary : currentOrigSourcesSummary;
    if (origSummary && origSummary.maculaMarkers && origSummary.maculaMarkers.available) {
      currentMaculaMarkers = origSummary.maculaMarkers;
    }

    const liveContainer = document.getElementById('reader-content');
    if (liveContainer && liveContainer.isConnected) {
      const keepScrollTop = scrollBox ? scrollBox.scrollTop : 0;
      liveContainer.innerHTML = buildFullChapterHtml(targetBook, targetChapter, verses, chapterEditsMap, store.getPrefs());
      applyMarkupRoots(liveContainer);
      if (requestedVerse > 0 && resetScroll) {
        const targetEl = liveContainer.querySelector(`.verse-item[data-verse="${requestedVerse}"]`);
        if (targetEl) targetEl.scrollIntoView({ behavior: 'auto', block: 'center' });
      } else if (scrollBox) {
        scrollBox.scrollTop = keepScrollTop;
      }
    }

    // 4. Prefetch silencioso dos capítulos vizinhos para que a próxima troca exiba falantes em 0ms
    if (chapIdx >= 0 && chapIdx + 1 < chapters.length) {
      prefetchMaculaChapterMarkers(targetBook, chapters[chapIdx + 1]);
    }
    if (chapIdx > 0) {
      prefetchMaculaChapterMarkers(targetBook, chapters[chapIdx - 1]);
    }
  } catch (err) {
    if (seq !== renderSeq || store.getActiveMode() !== 'bible') return;
    updateChrome(bible, state.book, state.chapter, lockedLimits, 0);
    renderEmptyState({
      title: 'Erro ao ler capítulo',
      message: err && err.message ? err.message : String(err),
      primaryLabel: 'Verificar fontes',
      primaryAction: 'sources'
    });
  }
}

export function stepBible(delta) {
  const bibles = store.getBibles();
  if (bibles.length < 2) return;

  const active = store.getActiveBible();
  const idx = active ? bibles.findIndex((m) => m.path === active.path) : -1;
  const nextIdx = idx + Number(delta || 0);
  if (nextIdx < 0 || nextIdx >= bibles.length) return;

  store.setActiveModule(bibles[nextIdx].path);
}

export async function stepBook(delta) {
  const bible = store.getActiveBible();
  if (!bible) return;

  const state = store.getState();
  const books = await loadBooksForBible(bible);
  if (!books.length) return;

  const bookIdx = books.indexOf(state.book);
  if (bookIdx < 0) return;

  const nextIdx = bookIdx + Number(delta || 0);
  if (nextIdx < 0 || nextIdx >= books.length) return;

  const nextBook = books[nextIdx];
  const nextChapters = await loadChaptersForBible(bible, nextBook);
  if (!nextChapters.length) return;

  store.setLocation(nextBook, nextChapters[0]);
}

export async function stepChapter(delta) {
  const bible = store.getActiveBible();
  if (!bible) return;

  const state = store.getState();
  const books = await loadBooksForBible(bible);
  if (!books.length) return;

  const bookIdx = books.indexOf(state.book);
  if (bookIdx < 0) return;

  const chapters = await loadChaptersForBible(bible, state.book);
  const chapIdx = chapters.indexOf(state.chapter);

  if (delta > 0) {
    if (chapIdx >= 0 && chapIdx + 1 < chapters.length) {
      store.setLocation(state.book, chapters[chapIdx + 1]);
      return;
    }
    if (bookIdx + 1 < books.length) {
      const nextBook = books[bookIdx + 1];
      const nextChapters = await loadChaptersForBible(bible, nextBook);
      if (nextChapters.length) {
        store.setLocation(nextBook, nextChapters[0]);
      }
    }
    return;
  }

  if (delta < 0) {
    if (chapIdx > 0) {
      store.setLocation(state.book, chapters[chapIdx - 1]);
      return;
    }
    if (bookIdx > 0) {
      const prevBook = books[bookIdx - 1];
      const prevChapters = await loadChaptersForBible(bible, prevBook);
      if (prevChapters.length) {
        store.setLocation(prevBook, prevChapters[prevChapters.length - 1]);
      }
    }
  }
}

// FIM reader-view.js

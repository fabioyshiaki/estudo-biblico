import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import {
  getBookName,
  getBookAbbr,
  formatReference,
  isDeuterocanonicalChapter,
  isDeuterocanonicalVerse,
  sortBooksCanonicalOrder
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
import {
  ensureBookIntroStyles,
  buildBookIntroCardHtml,
  handleBookIntroClick
} from './book-intro-card.js';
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
import {
  ensureMaculaPanelStyles,
  openMaculaVersePanel
} from './macula-verse-panel.js';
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
  openUserNoteQuickEditor
} from './verse-actions-menu.js';
import {
  getSupplementalBooksForBible,
  getSupplementalChaptersForBook,
  enrichChapterWithDeuterocanon
} from '../formats/deuterocanon-service.js';
import { enrichChapterWithEpigraphs } from '../formats/epigraphs-service.js';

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
let selectedVerseNum = null;
let renderSeq = 0;

function ensureReaderDeuterocanonStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('reader-deuterocanon-styles')) return;

  const style = document.createElement('style');
  style.id = 'reader-deuterocanon-styles';
  style.textContent = `
    :root {
      --dc-color: #8b2f4b;
      --dc-bg: rgba(139, 47, 75, 0.06);
      --dc-border: rgba(139, 47, 75, 0.34);
    }
    [data-theme="dark"],
    [data-theme="midnight"],
    [data-theme="oled"] {
      --dc-color: #f0a3bc;
      --dc-bg: rgba(240, 163, 188, 0.1);
      --dc-border: rgba(240, 163, 188, 0.38);
    }
    .chapter-title.is-deuterocanonical {
      color: var(--dc-color);
    }
    .dc-chapter-banner {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      margin: 4px 0 12px;
      padding: 5px 11px;
      border-radius: 999px;
      border: 1px solid var(--dc-border);
      background: var(--dc-bg);
      color: var(--dc-color);
      font-family: var(--font-ui, system-ui, sans-serif);
      font-size: 12px;
      font-weight: 600;
      line-height: 1.3;
    }
    .dc-chapter-banner-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--dc-color);
      flex-shrink: 0;
    }
    .verse-item.is-deuterocanonical {
      border-left: 3px solid var(--dc-border);
      background: var(--dc-bg);
      padding-left: 10px;
      padding-right: 6px;
      padding-top: 3px;
      padding-bottom: 3px;
      border-radius: 6px;
    }
    .verse-item.is-deuterocanonical .verse-num,
    .verse-item.is-deuterocanonical .verse-text {
      color: var(--dc-color);
    }
    .section-heading.is-deuterocanonical {
      color: var(--dc-color);
    }
    .section-heading.is-supplemental-epigraph {
      opacity: 0.94;
    }
  `;
  document.head.appendChild(style);
}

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

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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
    ? `Pessoas no versículo: ${previewNames.join(', ')}${extraCount > 0 ? ` (+${extraCount})` : ''}`
    : `Pessoas no versículo (${peopleList.length})`;

  const safeTitle = escapeHtml(tooltip);
  const countBadge = peopleList.length > 1
    ? `<span>${peopleList.length}</span>`
    : '';

  return (
    `<button type="button" class="verse-people-btn" data-people-verse="${Number(verseNum)}" title="${safeTitle}" aria-label="${safeTitle}">` +
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="M12 12c2.7 0 4.8-2.1 4.8-4.8S14.7 2.4 12 2.4 7.2 4.5 7.2 7.2 9.3 12 12 12zm0 2.4c-3.2 0-9.6 1.6-9.6 4.8v2.4h19.2v-2.4c0-3.2-6.4-4.8-9.6-4.8z"/>' +
      '</svg>' +
      countBadge +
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
  const countBadge = eventsList.length > 1
    ? `<span>${eventsList.length}</span>`
    : '';

  return (
    `<button type="button" class="verse-event-btn" data-event-verse="${Number(verseNum)}" title="${safeTitle}" aria-label="${safeTitle}">` +
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67V7z"/>' +
      '</svg>' +
      countBadge +
    '</button>'
  );
}

function buildVerseUserNoteBtnHtml(verseNum, notesList) {
  if (!Array.isArray(notesList) || !notesList.length) return '';

  const preview = notesList.slice(0, 3).map((n) => n.title).filter(Boolean).join(' • ');
  const tooltip = preview ? `Notas: ${preview}` : `Notas (${notesList.length})`;
  const safeTitle = escapeHtml(tooltip);
  const countBadge = notesList.length > 1 ? `<span>${notesList.length}</span>` : '';

  return (
    `<button type="button" class="verse-note-btn" data-user-note-verse="${Number(verseNum)}" title="${safeTitle}" aria-label="${safeTitle}">` +
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm1 7V3.5L19.5 9H15zM8 13h8v2H8v-2zm0 4h5v2H8v-2z"/>' +
      '</svg>' +
      countBadge +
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

export async function loadBooksForBible(bible) {
  if (!bible) return [];
  const cached = store.getCachedBooks(bible.path);
  if (cached) return cached;

  const adapter = getAdapterForModule(bible);
  if (!adapter) return [];
  const books = await adapter.getAvailableBooks(bible.path);
  store.setCachedBooks(bible.path, books);
  return books;
}

export async function loadChaptersForBible(bible, bookId) {
  if (!bible) return [];
  const cached = store.getCachedChapters(bible.path, bookId);
  if (cached) return cached;

  const adapter = getAdapterForModule(bible);
  if (!adapter) return [];
  const chapters = await adapter.getChaptersForBook(bible.path, bookId);
  store.setCachedChapters(bible.path, bookId, chapters);
  return chapters;
}

async function resolveMergedBooksForBible(bible) {
  const nativeBooks = await loadBooksForBible(bible);
  if (!nativeBooks.length) return [];
  const extraDc = await getSupplementalBooksForBible(bible, nativeBooks).catch(() => []);
  return sortBooksCanonicalOrder([...nativeBooks, ...extraDc], {
    integrateDeuterocanon: true
  });
}

async function resolveMergedChaptersForBible(bible, bookId) {
  const nativeChapters = await loadChaptersForBible(bible, bookId).catch(() => []);
  const extraChapters = await getSupplementalChaptersForBook(bible, bookId, nativeChapters).catch(() => []);
  return Array.from(new Set([...nativeChapters, ...extraChapters]))
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
}

// === FIM DA PARTE 1 DE 2 — COLE A PARTE 2 DE 2 IMEDIATAMENTE ABAIXO ===

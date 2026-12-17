/**
 * Réplica da Bíblia para a Mesa Exegética (v4.1 — Paridade Completa + Ações de Nota
 * + Sincronização de Exclusão + Navegação Segura por Gestos).
 * - Sem barra extra abaixo da barra superior (controlada pela 1ª e 2ª caixa da barra superior).
 * - Todas as etiquetas ativas (Pessoas, Locais, Eventos, Referências, Medidas, Companheiros,
 *   Notas e Texto Original) + botão dos três pontos (⋮) ao final de cada versículo.
 * - Qualquer toque em ícone de nota (1 ou mais notas, livro ou capítulo) abre as opções
 *   "Ir para área de Notas", "Editar aqui" e "Apagar nota".
 * - Camadas de marcação e traço reto livre da caneta Lenovo integradas ao texto e ao capítulo.
 */

import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import { getAdapterForModule } from '../formats/format-registry.js';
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
import {
  getChapterEventsMap,
  hasEventsDataset
} from '../formats/events-service.js';
import {
  getChapterXrefsMap,
  hasXrefDataset,
  buildVerseXrefBtnHtml
} from '../formats/xref-service.js';
import {
  detectMeasuresInChapter,
  ensureBibleMeasuresStyles,
  buildVerseMeasureBtnHtml,
  openVerseMeasuresModal
} from '../formats/bible-measures.js';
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
  buildExegesisTargetKey,
  getMarksByTargetKeys,
  getNotesForBibleChapter,
  getReplicaEditsByTargetKeys,
  onExegesisAnnotationsChanged
} from '../formats/exegesis-annotations-store.js';
import { getChapterVerseEdits } from '../formats/verse-user-data.js';
import {
  ensureBookIntroStyles,
  buildBookIntroCardHtml,
  handleBookIntroClick
} from './book-intro-card.js';
import {
  ensureMaculaPanelStyles,
  openMaculaVersePanel
} from './macula-verse-panel.js';
import { openModalShell, closeModal, openFootnoteModal } from './nav-modal.js';
import { openStudyNotesModal } from './study-notes-modal.js';
import {
  ensureVerseActionsMenuStyles,
  closeVerseActionsMenu,
  openVerseActionsMenu
} from './verse-actions-menu.js';
import { openXrefModal, ensureXrefStyles } from './xref-modal.js';
import { openPeopleTreeModal, ensurePeopleStyles } from './people-tree-modal.js';
import { openEventsTimelineModal, ensureEventsStyles } from './events-timeline-modal.js';
import { openMapViewerModal } from './map-viewer-modal.js';
import { openExegesisNoteEditor } from './exegesis-notes-panel.js';
import { getReplicaModuleLabel } from './exegesis-replica-filter.js';
import {
  applyExegesisMarksToElement,
  renderFreehandStrokesForContainer
} from './exegesis-markup-engine.js';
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

const RE_HEBREW_CHARS = /[\u0590-\u05FF\uFB1D-\uFB4F]/;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stripHebrewMarks(str) {
  return String(str || '').replace(/[\u0591-\u05C7]/g, '').trim();
}

function formatCustomTextHtml(customText) {
  return escapeHtml(customText).replace(/\n/g, '<br>');
}

function extractPlainVerseText(verseObj) {
  if (!verseObj) return '';
  if (typeof verseObj.editedText === 'string' && verseObj.editedText.trim()) {
    return verseObj.editedText.trim();
  }
  const rawHtml = String(verseObj.html || '').trim();
  if (!rawHtml) return '';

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

  const withoutLex = rawHtml.replace(
    /<(?:span|a|button)\b[^>]*\bdata-(?:strong|morph|ln|bdb|twot|gk|hgk)\b[^>]*>[\s\S]*?<\/(?:span|a|button)>/gi,
    ' '
  );
  const clean = stripTagsOnly(withoutLex);
  return clean.length >= 6 ? clean : stripTagsOnly(rawHtml);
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
    const m = /\b(FS\d+[A-Z0-9]*)\b/i.exec(raw);
    if (m && m[1]) return normalizeFsCode(m[1]);
  }
  return '';
}

function buildChapterStudyBarHtml(chapterNotes) {
  if (!Array.isArray(chapterNotes) || !chapterNotes.length) return '';
  const chipsHtml = chapterNotes.map((note) => (
    `<button type="button" class="sn-chip sn-chip--chapter" data-sn-chapter-idx="${Number(note.idx)}">` +
      `${escapeHtml(note.label || 'Recurso')}` +
    '</button>'
  )).join('');

  return (
    '<div class="chapter-study-bar" data-exg-skip-markup="1">' +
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
  return `<div class="verse-study-tray" data-exg-skip-markup="1">${chipsHtml}</div>`;
}

function buildVersePeopleBtnHtml(verseNum, peopleList) {
  if (!Array.isArray(peopleList) || !peopleList.length) return '';
  const preview = peopleList.slice(0, 4).map((p) => p.name).filter(Boolean).join(', ');
  const tooltip = preview ? `Personagens: ${preview}` : `Personagens (${peopleList.length})`;
  const labelHtml = `<span>Personagens</span><span>${peopleList.length}</span>`;
  return (
    `<button type="button" class="verse-people-btn" data-exg-skip-markup="1" data-people-verse="${Number(verseNum)}" title="${escapeHtml(tooltip)}" aria-label="${escapeHtml(tooltip)}">` +
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="M12 12c2.7 0 4.8-2.1 4.8-4.8S14.7 2.4 12 2.4 7.2 4.5 7.2 7.2 9.3 12 12 12zm0 2.4c-3.2 0-9.6 1.6-9.6 4.8v2.4h19.2v-2.4c0-3.2-6.4-4.8-9.6-4.8z"/>' +
      '</svg>' +
      labelHtml +
    '</button>'
  );
}

function buildVerseEventsBtnHtml(verseNum, eventsList) {
  if (!Array.isArray(eventsList) || !eventsList.length) return '';
  const preview = eventsList.slice(0, 3).map((ev) => ev.title).filter(Boolean).join(' • ');
  const tooltip = preview ? `Eventos: ${preview}` : `Eventos (${eventsList.length})`;
  const labelHtml = `<span>Eventos</span><span>${eventsList.length}</span>`;
  return (
    `<button type="button" class="verse-event-btn" data-exg-skip-markup="1" data-event-verse="${Number(verseNum)}" title="${escapeHtml(tooltip)}" aria-label="${escapeHtml(tooltip)}">` +
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67V7z"/>' +
      '</svg>' +
      labelHtml +
    '</button>'
  );
}

function buildVerseNoteBtnHtml(verseNum, notesList) {
  if (!Array.isArray(notesList) || !notesList.length) return '';
  const preview = notesList.slice(0, 3).map((n) => n.title).filter(Boolean).join(' • ');
  const tooltip = preview ? `Notas: ${preview}` : `Notas (${notesList.length})`;
  const labelHtml = `<span>Notas</span><span>${notesList.length}</span>`;
  return (
    `<button type="button" class="verse-note-btn" data-exg-skip-markup="1" data-exg-note-verse="${Number(verseNum)}" title="${escapeHtml(tooltip)}" aria-label="${escapeHtml(tooltip)}">` +
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm1 7V3.5L19.5 9H15zM8 13h8v2H8v-2zm0 4h5v2H8v-2z"/>' +
      '</svg>' +
      labelHtml +
    '</button>'
  );
}

function buildVerseMoreBtnHtml(verseNum) {
  return (
    `<button type="button" class="verse-more-btn" data-exg-skip-markup="1" data-verse-more="${Number(verseNum)}" title="Opções do versículo" aria-label="Opções do versículo">` +
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        '<circle cx="12" cy="5" r="2"/>' +
        '<circle cx="12" cy="12" r="2"/>' +
        '<circle cx="12" cy="19" r="2"/>' +
      '</svg>' +
    '</button>'
  );
}

function openOptionsListModal({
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

export function mountExegesisBibleReplica({
  containerEl,
  state,
  onStateChange = () => {},
  onOpenDictTerm = null,
  onNotesUpdated = () => {},
  onOpenVerseNotesList = null,
  onOpenNoteInNotesArea = null,
  onToast = () => {}
} = {}) {
  if (!containerEl) {
    return {
      refresh() {},
      navigateTo() {},
      stepChapter() {},
      selectModule() {},
      getTopbarInfo: () => ({}),
      destroy() {}
    };
  }

  ensureCompanionStyles();
  ensurePeopleStyles();
  ensureEventsStyles();
  ensureXrefStyles();
  ensureBibleMeasuresStyles();
  ensureBookIntroStyles();
  ensureMaculaPanelStyles();
  ensureOriginalSourceBadgesStyles();
  ensureVerseActionsMenuStyles();

  let destroyed = false;
  let seq = 0;
  let availBooks = [];
  let availChapters = [];
  let verses = [];
  let chapterStudyNotes = [];
  let companionMap = new Map();
  let mapMarkers = new Map();
  let peopleMap = new Map();
  let eventsMap = new Map();
  let xrefsMap = new Map();
  let measuresMap = new Map();
  let chapterNotesState = { bookNotes: [], chapterNotes: [], byVerse: new Map() };
  let chapterOrigSummary = null;
  let chapterMaculaMarkers = null;
  let canPrevChap = false;
  let canNextChap = false;

  function resolveBibleMod() {
    const list = store.getBibles();
    if (!list.length) return null;
    if (state.biblePath) {
      const found = list.find((m) => m.path === state.biblePath);
      if (found) return found;
    }
    const fallback = store.getActiveBible() || list[0];
    if (fallback) state.biblePath = fallback.path;
    return fallback;
  }

  function lookupInDictionaryOrReplica(term, opts = {}) {
    if (!term) return;
    if (typeof onOpenDictTerm === 'function') {
      onOpenDictTerm(term, (opts && opts.moduleHint) || '');
      return;
    }
    openDictionaryResource({
      term,
      modulePath: (opts && opts.modulePath) || '',
      moduleHint: (opts && opts.moduleHint) || '',
      onToast
    });
  }

  function openMaculaInExegesis(vNum, opts = {}) {
    const cfg = typeof opts === 'string' ? { initialTab: opts } : (opts || {});
    openMaculaVersePanel({
      book: state.book,
      chapter: state.chapter,
      verse: Number(vNum) || 1,
      initialTab: cfg.initialTab || 'interlinear',
      initialFunction: cfg.initialFunction || '',
    initialSubFunction: cfg.initialSubFunction || '',
      initialSourceId: cfg.initialSourceId || 'clear_bible',
      initialSubTab: cfg.initialSubTab || '',
      initialRecension: cfg.initialRecension || '',
      focusSection: cfg.focusSection || '',
      onLookupDictionary: (term, lookupOpts) => lookupInDictionaryOrReplica(term, lookupOpts),
      onNavigateVerse: (parsed) => {
        if (parsed && parsed.book) {
          openBibleResource({
            book: parsed.book,
            chapter: parsed.chapter || 1,
            verse: parsed.verse || 1,
            onToast
          });
        }
      },
      onAskAiWithGrounding: (prompt) => {
        window.dispatchEvent(new CustomEvent('app:open-gemini-with-prompt', { detail: { prompt } }));
      },
      onOpenInboxSetup: () => {
        window.dispatchEvent(new CustomEvent('app:open-download-inbox', { detail: {} }));
      }
    });
  }

  async function render({ scrollToVerse = 0, preserveScroll = false, goToLastChapter = false } = {}) {
    if (destroyed) return;
    const mySeq = ++seq;
    const prevScroll = preserveScroll
      ? (containerEl.querySelector('.exg-rep-scroll')?.scrollTop || 0)
      : 0;

    const mod = resolveBibleMod();
    if (!mod) {
      containerEl.innerHTML = '<div class="exg-empty-box">Nenhuma Bíblia instalada. Adicione fontes em Configurações → Fontes.</div>';
      onStateChange({ book: state.book, chapter: state.chapter, verse: state.verse, biblePath: '' });
      return;
    }

    const adapter = getAdapterForModule(mod);
    if (!adapter) {
      containerEl.innerHTML = '<div class="exg-empty-box">Formato de Bíblia não suportado.</div>';
      return;
    }

    try {
      availBooks = store.getCachedBooks(mod.path) || await adapter.getAvailableBooks(mod.path);
      if (availBooks.length) store.setCachedBooks(mod.path, availBooks);
      if (destroyed || mySeq !== seq) return;

      if (!availBooks.length) {
        containerEl.innerHTML = '<div class="exg-empty-box">Esta Bíblia não possui livros legíveis.</div>';
        return;
      }

      if (!availBooks.includes(state.book)) {
        state.book = availBooks.includes(1) ? 1 : availBooks[0];
        state.chapter = 1;
        state.verse = 1;
      }

      availChapters = store.getCachedChapters(mod.path, state.book) || await adapter.getChaptersForBook(mod.path, state.book);
      if (availChapters.length) store.setCachedChapters(mod.path, state.book, availChapters);
      if (destroyed || mySeq !== seq) return;

      if (goToLastChapter && availChapters.length) {
        state.chapter = availChapters[availChapters.length - 1];
        state.verse = 1;
      } else if (!availChapters.includes(state.chapter)) {
        const genesisBook = availBooks.includes(1) ? 1 : availBooks[0];
        if (state.book !== genesisBook) {
          state.book = genesisBook;
          availChapters = store.getCachedChapters(mod.path, state.book) || await adapter.getChaptersForBook(mod.path, state.book);
          if (availChapters.length) store.setCachedChapters(mod.path, state.book, availChapters);
          if (destroyed || mySeq !== seq) return;
        }
        state.chapter = availChapters[0] || 1;
        state.verse = 1;
      }

      const prefs = store.getPrefs();
      const showStudyNotes = prefs.showFootnotes !== false;

      const [
        loadedVerses,
        compMap,
        pplMap,
        evMap,
        xrMap,
        notesInfo,
        origSummary
      ] = await Promise.all([
        adapter.getChapterVerses(mod.path, state.book, state.chapter, {
          showStrongs: Boolean(prefs.showStrongs),
          showMorph: Boolean(prefs.showMorph),
          showLemma: prefs.showLemma !== false,
          showTranslit: prefs.showTranslit !== false,
          showGloss: prefs.showGloss !== false,
          showLexCodes: prefs.showLexCodes !== false,
          showFootnotes: showStudyNotes
        }),
        loadCompanionRefsForChapter(store.getDictionaries(), state.book, state.chapter).catch(() => new Map()),
        hasPeopleDb() ? getChapterPeopleMap(state.book, state.chapter).catch(() => new Map()) : Promise.resolve(new Map()),
        hasEventsDataset() ? getChapterEventsMap(state.book, state.chapter).catch(() => new Map()) : Promise.resolve(new Map()),
        hasXrefDataset() ? getChapterXrefsMap(state.book, state.chapter).catch(() => new Map()) : Promise.resolve(new Map()),
        getNotesForBibleChapter(state.book, state.chapter).catch(() => ({ bookNotes: [], chapterNotes: [], byVerse: new Map() })),
        loadOriginalSourcesChapterSummary(state.book, state.chapter).catch(() => null)
      ]);
      if (destroyed || mySeq !== seq) return;

      verses = Array.isArray(loadedVerses) ? loadedVerses : [];
      companionMap = compMap || new Map();
      peopleMap = pplMap || new Map();
      eventsMap = evMap || new Map();
      xrefsMap = xrMap || new Map();
      measuresMap = detectMeasuresInChapter(verses, state.book, state.chapter);
      chapterNotesState = notesInfo || { bookNotes: [], chapterNotes: [], byVerse: new Map() };
      chapterOrigSummary = (origSummary && origSummary.hasAnySource) ? origSummary : null;
      chapterMaculaMarkers = (origSummary && origSummary.maculaMarkers && origSummary.maculaMarkers.available)
        ? origSummary.maculaMarkers
        : null;

      mapMarkers = await loadMapMarkersForChapter(state.book, state.chapter, verses).catch(() => new Map());
      if (destroyed || mySeq !== seq) return;

      const targetKeys = verses.map((v) => buildExegesisTargetKey({
        resourceKind: 'bible',
        modulePath: mod.path,
        book: v.book,
        chapter: v.chapter,
        verse: v.verse
      }));

      const [marksMap, replicaEditsMap] = await Promise.all([
        getMarksByTargetKeys(targetKeys),
        getReplicaEditsByTargetKeys(targetKeys)
      ]);
      if (destroyed || mySeq !== seq) return;

      const readerEditsMap = getChapterVerseEdits(mod.path, state.book, state.chapter);

      chapterStudyNotes = [];
      if (showStudyNotes) {
        for (const v of verses) {
          const list = Array.isArray(v.studyNotes) ? v.studyNotes : [];
          for (const n of list) {
            if (n.placement === 'chapter') {
              chapterStudyNotes.push({ ...n, verse: v.verse, idx: chapterStudyNotes.length });
            }
          }
        }
      }

      const modLabel = getReplicaModuleLabel(mod, 'Bíblia');
      const bookIdx = availBooks.indexOf(state.book);
      const chapIdx = availChapters.indexOf(state.chapter);
      canPrevChap = chapIdx > 0 || bookIdx > 0;
      canNextChap = (chapIdx >= 0 && chapIdx + 1 < availChapters.length) || (bookIdx >= 0 && bookIdx + 1 < availBooks.length);

      const hasInterlinear = verses.some((v) => v.html.includes('il-block'));
      const hasOrigSources = Boolean(chapterOrigSummary && chapterOrigSummary.hasAnySource);
      const hasMacula = Boolean(chapterMaculaMarkers && chapterMaculaMarkers.available);
      const showSpeakers = Boolean(prefs.showSpeakers);
      const showSpeakerNames = Boolean(prefs.showSpeakerNames);

      const topNotesChips = [
        ...chapterNotesState.bookNotes.map((n) => (
          `<button type="button" class="exg-note-pill" data-exg-open-note="${escapeHtml(n.id)}" title="Nota do livro inteiro">Livro: ${escapeHtml(n.title)}</button>`
        )),
        ...chapterNotesState.chapterNotes.map((n) => (
          `<button type="button" class="exg-note-pill" data-exg-open-note="${escapeHtml(n.id)}" title="Nota do capítulo inteiro">Cap.: ${escapeHtml(n.title)}</button>`
        ))
      ].join('');

      const versesHtml = verses.map((v) => {
        const tk = buildExegesisTargetKey({
          resourceKind: 'bible',
          modulePath: mod.path,
          book: v.book,
          chapter: v.chapter,
          verse: v.verse
        });

        const replicaEdit = replicaEditsMap.get(tk);
        const localEdit = readerEditsMap.get(v.verse) || null;
        const customText = replicaEdit ? replicaEdit.customText : (localEdit ? localEdit.text : '');
        if (customText) v.editedText = customText;
        else delete v.editedText;

        const bodyHtml = customText
          ? `${formatCustomTextHtml(customText)}<span class="v-edited-badge" data-exg-skip-markup="1">Editado</span>`
          : v.html;

        const isInterlinear = !customText && v.html.includes('il-block');
        const isQInterlinear = !customText && v.html.includes('il-q-flow');
        const hasMultiVersion = !customText && v.html.includes('mv-stack');
        const hasBlockContent =
          isInterlinear ||
          hasMultiVersion ||
          (!customText && (v.html.includes('v-rtl') || v.html.includes('v-parallel-sep') || v.html.includes('ucrt-')));
        const hasRtlContent =
          !customText && !isInterlinear && !hasMultiVersion &&
          v.html.includes('v-rtl') && !v.html.includes('v-ltr');

        const vSpeakers = (showSpeakers && hasMacula)
          ? chapterMaculaMarkers.getSpeakersForVerse(v.verse)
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
          'exg-verse-item',
          isInterlinear ? 'is-interlinear' : '',
          isQInterlinear ? 'is-q-interlinear' : '',
          hasBlockContent ? 'has-block-content' : '',
          hasRtlContent ? 'has-rtl-content' : '',
          deepestSpk ? 'has-speaker-stripe' : ''
        ].filter(Boolean).join(' ');

        const itemStyle = deepestSpk
          ? ` style="--v-spk-col:${escapeHtml(deepestSpk.speakerColor || '#2563eb')};"`
          : '';

        const compHtml = buildCompanionBarHtml(v.verse, companionMap.get(v.verse) || []);
        const measureHtml = buildVerseMeasureBtnHtml(v.verse, measuresMap.get(v.verse) || []);
        const xrefHtml = buildVerseXrefBtnHtml(v.verse, xrefsMap.get(v.verse) || []);
        const mapHtml = buildVerseMapPinHtml(v.verse, mapMarkers.get(v.verse) || null);
        const pplHtml = buildVersePeopleBtnHtml(v.verse, peopleMap.get(v.verse) || []);
        const evHtml = buildVerseEventsBtnHtml(v.verse, eventsMap.get(v.verse) || []);
        const noteHtml = buildVerseNoteBtnHtml(v.verse, chapterNotesState.byVerse.get(v.verse) || []);
        const origHtml = hasOrigSources ? buildVerseOriginalSourcePillsHtml(chapterOrigSummary, v.verse) : '';
        const moreHtml = buildVerseMoreBtnHtml(v.verse);
        const verseTrayNotes = showStudyNotes && Array.isArray(v.studyNotes)
          ? v.studyNotes.filter((n) => n.placement === 'tray')
          : [];
        const trayHtml = buildVerseStudyTrayHtml(v.verse, verseTrayNotes);

        const headingHtml = Array.isArray(v.headings) && v.headings.length
          ? v.headings.map((h) => `<h2 class="section-heading">${escapeHtml(h)}</h2>`).join('')
          : '';
        const verseHasOrig = Boolean(origHtml);

        return (
          headingHtml +
          `<div class="${itemClasses}"${itemStyle} data-book="${v.book}" data-chapter="${v.chapter}" data-verse="${v.verse}">` +
            `<span class="verse-num${verseHasOrig ? ' has-macula' : ''}"${verseHasOrig ? ' title="Toque no número para abrir o Texto Original"' : ''}>${v.verse}</span>` +
            speakerNameHtml +
            `<span class="verse-text exg-markup-root" ` +
              `data-exg-target-key="${escapeHtml(tk)}" ` +
              `data-exg-kind="bible" ` +
              `data-exg-mod-path="${escapeHtml(mod.path)}" ` +
              `data-exg-mod-label="${escapeHtml(modLabel)}" ` +
              `data-exg-book="${v.book}" ` +
              `data-exg-chapter="${v.chapter}" ` +
              `data-exg-verse="${v.verse}">${bodyHtml}</span>` +
            compHtml +
            measureHtml +
            xrefHtml +
            mapHtml +
            pplHtml +
            evHtml +
            noteHtml +
            (origHtml ? `<span data-exg-skip-markup="1">${origHtml}</span>` : '') +
            moreHtml +
            trayHtml +
          '</div>'
        );
      }).join('');

      const canvasKey = `bible::${mod.path}::${state.book}::${state.chapter}`;

      containerEl.innerHTML = `
        <div class="exg-rep-scroll exg-reader-surface${hasInterlinear ? ' has-interlinear' : ''}">
          <div class="exg-canvas-inner" data-exg-canvas-key="${escapeHtml(canvasKey)}" style="position:relative;">
            <header class="chapter-header">
              <h1 class="chapter-title">${escapeHtml(getBookName(state.book))} ${state.chapter}</h1>
            </header>
            ${buildBookIntroCardHtml(state.book, state.chapter)}
            ${buildChapterStudyBarHtml(chapterStudyNotes)}
            ${topNotesChips ? `<div class="exg-top-notes-bar" data-exg-skip-markup="1">${topNotesChips}</div>` : ''}
            <div class="verse-list" id="exg-b-verses">${versesHtml}</div>
          </div>
        </div>
      `;

      containerEl.querySelectorAll('.verse-text.exg-markup-root').forEach((el) => {
        const tk = el.getAttribute('data-exg-target-key') || '';
        applyExegesisMarksToElement(el, marksMap.get(tk) || []);
      });
      const canvasHost = containerEl.querySelector('[data-exg-canvas-key]');
      if (canvasHost) {
        renderFreehandStrokesForContainer(canvasHost, canvasKey);
      }

      bindEvents(mod, modLabel);

      const scrollEl = containerEl.querySelector('.exg-rep-scroll');
      if (scrollToVerse > 0) {
        const targetEl = containerEl.querySelector(`.verse-item[data-verse="${scrollToVerse}"]`);
        if (targetEl) targetEl.scrollIntoView({ behavior: 'auto', block: 'center' });
      } else if (preserveScroll && scrollEl) {
        scrollEl.scrollTop = prevScroll;
      }

      onStateChange({
        book: state.book,
        chapter: state.chapter,
        verse: state.verse,
        biblePath: mod.path
      });
    } catch (err) {
      if (destroyed || mySeq !== seq) return;
      containerEl.innerHTML = `<div class="exg-empty-box">Erro ao abrir Bíblia na Exegese: ${escapeHtml((err && err.message) || err)}</div>`;
    }
  }

  function stepChapter(delta) {
    const bIdx = availBooks.indexOf(state.book);
    const cIdx = availChapters.indexOf(state.chapter);
    if (delta > 0) {
      if (cIdx >= 0 && cIdx + 1 < availChapters.length) {
        state.chapter = availChapters[cIdx + 1];
        state.verse = 1;
        render();
      } else if (bIdx >= 0 && bIdx + 1 < availBooks.length) {
        state.book = availBooks[bIdx + 1];
        state.chapter = 1;
        state.verse = 1;
        render();
      }
    } else if (delta < 0) {
      if (cIdx > 0) {
        state.chapter = availChapters[cIdx - 1];
        state.verse = 1;
        render();
      } else if (bIdx > 0) {
        state.book = availBooks[bIdx - 1];
        state.verse = 1;
        render({ goToLastChapter: true });
      }
    }
  }

  function bindEvents(mod, modLabel) {
    const scrollEl = containerEl.querySelector('.exg-rep-scroll');
    if (!scrollEl) return;

    scrollEl.addEventListener('click', (ev) => {
      // Botão ⋮ ao final de cada versículo
      const moreBtn = ev.target.closest('.verse-more-btn');
      if (moreBtn) {
        ev.stopPropagation();
        const vNum = Number(moreBtn.dataset.verseMore) || 1;
        const verseObj = verses.find((v) => v.verse === vNum) || null;
        const chapterVersesList = verses.map((v) => ({
          verse: v.verse,
          plainText: extractPlainVerseText(v)
        }));

        openVerseActionsMenu({
          anchorEl: moreBtn,
          book: state.book,
          chapter: state.chapter,
          verse: vNum,
          modulePath: mod.path,
          bibleLabel: modLabel,
          verseText: extractPlainVerseText(verseObj),
          chapterVerses: chapterVersesList,
          onVerseEdited: () => render({ preserveScroll: true }),
          onNotesChanged: () => {
            onNotesUpdated();
            render({ preserveScroll: true });
          },
          onOpenCommentary: (payload) => {
            openCommentaryResource({
              book: (payload && payload.book) || state.book,
              chapter: (payload && payload.chapter) || state.chapter,
              verse: (payload && payload.verse) || vNum,
              onToast
            });
          },
          onOpenReferences: ({ book: rb, chapter: rc, verse: rv }) => {
            const vObj = verses.find((x) => x.verse === rv) || null;
            openXrefModal({
              book: rb,
              chapter: rc,
              verse: rv,
              xrefsList: xrefsMap.get(rv) || [],
              originText: extractPlainVerseText(vObj),
              originBibleLabel: modLabel,
              onNavigateBible: (parsed) => openBibleResource({ ...parsed, onToast })
            });
          },
          onOpenSources: () => {}
        });
        return;
      }

      // Notas de livro/capítulo no topo (abre ações: Ir para área de Notas, Editar, Apagar)
      const topNoteBtn = ev.target.closest('[data-exg-open-note]');
      if (topNoteBtn) {
        ev.stopPropagation();
        const nid = topNoteBtn.getAttribute('data-exg-open-note');
        const note = [...chapterNotesState.bookNotes, ...chapterNotesState.chapterNotes].find((n) => n.id === nid);
        if (note) {
          if (typeof onOpenVerseNotesList === 'function') {
            onOpenVerseNotesList(0, [note], { customTitle: note.title || 'Nota de Exegese' });
          } else {
            openExegesisNoteEditor({
              note,
              contextHints: { activeResource: 'bible', book: state.book, chapter: state.chapter, verse: state.verse },
              onSaved: () => { onNotesUpdated(); render({ preserveScroll: true }); },
              onDeleted: () => { onNotesUpdated(); render({ preserveScroll: true }); },
              onToast
            });
          }
        }
        return;
      }

      // Ícone de nota no versículo (1 ou mais notas -> Ir para área de Notas / Editar / Apagar)
      const noteBadge = ev.target.closest('.verse-note-btn[data-exg-note-verse]');
      if (noteBadge) {
        ev.stopPropagation();
        const vNum = Number(noteBadge.getAttribute('data-exg-note-verse'));
        const list = chapterNotesState.byVerse.get(vNum) || [];
        if (!list.length) return;

        if (typeof onOpenVerseNotesList === 'function') {
          onOpenVerseNotesList(vNum, list);
        } else if (list.length === 1 && typeof onOpenNoteInNotesArea === 'function') {
          onOpenNoteInNotesArea(list[0].id);
        } else {
          openExegesisNoteEditor({
            note: list[0],
            contextHints: { activeResource: 'bible', book: state.book, chapter: state.chapter, verse: vNum },
            onSaved: () => { onNotesUpdated(); render({ preserveScroll: true }); },
            onDeleted: () => { onNotesUpdated(); render({ preserveScroll: true }); },
            onToast
          });
        }
        return;
      }

      // Etiquetas de Texto Original
      const origSrcPill = ev.target.closest('[data-orig-src-pill]');
      if (origSrcPill) {
        ev.stopPropagation();
        const vNum = Number(origSrcPill.getAttribute('data-orig-verse')) || 1;
        const sourceId = origSrcPill.getAttribute('data-orig-source-id') || 'clear_bible';
        const sourceEntry = chapterOrigSummary ? chapterOrigSummary.getSourceEntryForVerse(vNum, sourceId) : null;
        if (sourceEntry) {
          openOriginalSourceResourcePicker({
            book: state.book,
            chapter: state.chapter,
            verse: vNum,
            sourceEntry,
            onSelectResource: (chosen) => {
              if (!chosen) return;
              if (chosen.destination === 'visual_studio_sacrifices' || chosen.sourceId === 'biblical_sacrifices') {
                window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
                  detail: {
                    initialTab: 'sacrifices',
                    initialBook: state.book,
                    initialChapter: state.chapter,
                    initialVerse: vNum,
                    initialSacrificesSection: chosen.subTab || 'verse'
                  }
                }));
                return;
              }
              openMaculaInExegesis(vNum, {
                initialSourceId: chosen.sourceId || sourceId || 'clear_bible',
                initialTab: chosen.tab || 'interlinear',
                initialFunction: chosen.functionId || '',
              initialSubFunction: chosen.subFunctionId || '',
                initialSubTab: chosen.subTab || '',
                initialRecension: chosen.recension || '',
                focusSection: chosen.focusSection || ''
              });
            }
          });
        } else if (sourceId === 'biblical_sacrifices') {
          window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
            detail: { initialTab: 'sacrifices', initialBook: state.book, initialChapter: state.chapter, initialVerse: vNum, initialSacrificesSection: 'verse' }
          }));
        } else {
          openMaculaInExegesis(vNum, { initialSourceId: sourceId });
        }
        return;
      }

      // Toque no número do versículo -> Texto Original
      const verseNumMacula = ev.target.closest('.verse-num.has-macula');
      if (verseNumMacula && chapterOrigSummary && chapterOrigSummary.hasAnySource) {
        const parentVerse = verseNumMacula.closest('.exg-verse-item');
        const vNum = Number(parentVerse && parentVerse.getAttribute('data-verse')) || 0;
        if (vNum > 0) {
          ev.stopPropagation();
          openMaculaInExegesis(vNum, { initialTab: 'interlinear' });
          return;
        }
      }

      // Cartão de introdução do livro
      const handledIntro = handleBookIntroClick(ev.target, {
        onNavigateChapterVerse: ({ chapter: targetChap, verse: targetVer }) => {
          state.chapter = Number(targetChap) || state.chapter;
          state.verse = Number(targetVer) || 1;
          render({ scrollToVerse: state.verse });
        }
      });
      if (handledIntro) {
        ev.stopPropagation();
        return;
      }

      // Barra de recursos do capítulo / bandeja do versículo / notas de rodapé
      const chStudyBtn = ev.target.closest('[data-sn-chapter-idx]');
      if (chStudyBtn && chapterStudyNotes.length) {
        ev.stopPropagation();
        openStudyNotesModal({
          title: `Recursos — ${formatReference(state.book, state.chapter)}`,
          notes: chapterStudyNotes,
          initialNoteIdx: Number(chStudyBtn.dataset.snChapterIdx) || 0,
          onNavigateRef: (parsed) => openBibleResource({ ...parsed, onToast }),
          onLookupDictionary: (term, opts) => lookupInDictionaryOrReplica(term, opts)
        });
        return;
      }

      const verseStudyBtn = ev.target.closest('[data-sn-verse]');
      if (verseStudyBtn) {
        ev.stopPropagation();
        const vNum = Number(verseStudyBtn.dataset.snVerse);
        const vObj = verses.find((v) => v.verse === vNum);
        const trayNotes = Array.isArray(vObj && vObj.studyNotes)
          ? vObj.studyNotes.filter((n) => n.placement === 'tray')
          : [];
        if (trayNotes.length) {
          openStudyNotesModal({
            title: `Comentários — ${formatReference(state.book, state.chapter, vNum)}`,
            notes: trayNotes,
            initialNoteIdx: Number(verseStudyBtn.dataset.snIdx) || 0,
            onNavigateRef: (parsed) => openBibleResource({ ...parsed, onToast }),
            onLookupDictionary: (term, opts) => lookupInDictionaryOrReplica(term, opts)
          });
        }
        return;
      }

      const fnBtn = ev.target.closest('.v-fn-btn');
      if (fnBtn) {
        ev.stopPropagation();
        const verseEl = fnBtn.closest('.verse-item');
        const vNum = Number(verseEl && verseEl.dataset.verse);
        const fnIdx = Number(fnBtn.dataset.fnIdx);
        const vObj = verses.find((v) => v.verse === vNum);
        if (vObj && vObj.footnotes && vObj.footnotes[fnIdx]) {
          openFootnoteModal(formatReference(vObj.book, vObj.chapter, vObj.verse), vObj.footnotes[fnIdx]);
        }
        return;
      }

      // Medidas
      const measureBtn = ev.target.closest('.verse-measure-btn');
      if (measureBtn) {
        ev.stopPropagation();
        const vNum = Number(measureBtn.dataset.measureVerse);
        const hits = measuresMap.get(vNum) || [];
        if (hits.length) {
          openVerseMeasuresModal({ refLabel: formatReference(state.book, state.chapter, vNum), hits });
        }
        return;
      }

      // Referências Cruzadas
      const xrefBtn = ev.target.closest('.verse-xref-btn');
      if (xrefBtn) {
        ev.stopPropagation();
        const vNum = Number(xrefBtn.dataset.xrefVerse);
        const list = xrefsMap.get(vNum) || [];
        if (list.length) {
          const vObj = verses.find((x) => x.verse === vNum) || null;
          openXrefModal({
            book: state.book,
            chapter: state.chapter,
            verse: vNum,
            xrefsList: list,
            originText: extractPlainVerseText(vObj),
            originBibleLabel: modLabel,
            onNavigateBible: (parsed) => openBibleResource({ ...parsed, onToast })
          });
        }
        return;
      }

      // Eventos
      const evBtn = ev.target.closest('.verse-event-btn');
      if (evBtn) {
        ev.stopPropagation();
        const vNum = Number(evBtn.dataset.eventVerse);
        const list = eventsMap.get(vNum) || [];
        if (list.length) {
          openEventsTimelineModal({
            book: state.book,
            chapter: state.chapter,
            verse: vNum,
            eventsList: list,
            initialEventId: list[0].id,
            docked: false,
            onNavigateBible: (parsed) => openBibleResource({ ...parsed, onToast })
          });
        }
        return;
      }

      // Pessoas
      const pplBtn = ev.target.closest('.verse-people-btn');
      if (pplBtn) {
        ev.stopPropagation();
        const vNum = Number(pplBtn.dataset.peopleVerse);
        const list = peopleMap.get(vNum) || [];
        if (list.length) {
          openPeopleTreeModal({
            book: state.book,
            chapter: state.chapter,
            verse: vNum,
            peopleList: list,
            initialPersonId: list[0].id,
            docked: false,
            onNavigateBible: (parsed) => openBibleResource({ ...parsed, onToast }),
            onLookupDictionary: (term, opts) => lookupInDictionaryOrReplica(term, opts)
          });
        }
        return;
      }

      // Mapa
      const mapBtn = ev.target.closest('.v-map-pin-btn');
      if (mapBtn) {
        ev.stopPropagation();
        const vNum = Number(mapBtn.dataset.mapVerse);
        const markerInfo = mapMarkers.get(vNum);
        if (markerInfo) {
          openMapViewerModal({
            markerInfo,
            docked: false,
            onNavigateBible: (parsed) => openBibleResource({ ...parsed, onToast })
          });
        }
        return;
      }

      // Companheiros (_br: Animais, Plantas, Objetos)
      const cmpBtn = ev.target.closest('.v-companion-btn');
      if (cmpBtn) {
        ev.stopPropagation();
        const vNum = Number(cmpBtn.dataset.cmpVerse);
        const cat = cmpBtn.dataset.cmpCat || '';
        const groups = companionMap.get(vNum) || [];
        const group = groups.find((g) => g.category === cat);
        if (group && Array.isArray(group.entries) && group.entries.length) {
          if (group.entries.length === 1) {
            openDictionaryResource({
              term: group.entries[0],
              modulePath: group.module ? group.module.path : '',
              onToast
            });
          } else {
            openOptionsListModal({
              title: `${group.label} — ${formatReference(state.book, state.chapter, vNum)}`,
              items: group.entries.map((entry) => ({ label: entry, raw: entry })),
              onSelect: (chosen) => {
                openDictionaryResource({
                  term: chosen.raw,
                  modulePath: group.module ? group.module.path : '',
                  onToast
                });
              }
            });
          }
        }
        return;
      }

      // Figuras de linguagem FS..., Strong, Morfologia, Lema, Louw-Nida, BDB, TWOT, GK
      const fsCode = resolveTappedFsCode(ev.target);
      if (fsCode) {
        ev.stopPropagation();
        lookupInDictionaryOrReplica(fsCode, { moduleHint: 'fs' });
        return;
      }

      const lexEl = ev.target.closest('[data-strong], [data-morph], [data-lemma-lookup], [data-ln], [data-bdb], [data-twot], [data-gk], [data-hgk]');
      if (lexEl) {
        ev.stopPropagation();
        if (lexEl.dataset.strong) {
          lookupInDictionaryOrReplica(lexEl.dataset.strong, { moduleHint: 'strong' });
        } else if (lexEl.dataset.morph) {
          lookupInDictionaryOrReplica(lexEl.dataset.morph, { moduleHint: 'morph' });
        } else if (lexEl.dataset.lemmaLookup) {
          const primary = String(lexEl.dataset.lemmaLookup || '').trim();
          const isHeb = RE_HEBREW_CHARS.test(primary);
          lookupInDictionaryOrReplica(primary || stripHebrewMarks(primary), { moduleHint: isHeb ? 'hebr' : '' });
        } else if (lexEl.dataset.ln) {
          lookupInDictionaryOrReplica(String(lexEl.dataset.ln).split(',')[0].trim(), { moduleHint: 'louw' });
        } else if (lexEl.dataset.bdb) {
          lookupInDictionaryOrReplica(lexEl.dataset.bdb, { moduleHint: 'bdb' });
        } else if (lexEl.dataset.twot) {
          lookupInDictionaryOrReplica(lexEl.dataset.twot, { moduleHint: 'twot' });
        } else if (lexEl.dataset.gk || lexEl.dataset.hgk) {
          lookupInDictionaryOrReplica(lexEl.dataset.gk || lexEl.dataset.hgk, { moduleHint: 'gk' });
        }
        return;
      }

      // Atualiza versículo ativo discretamente ao tocar
      const sel = window.getSelection && window.getSelection();
      if (sel && !sel.isCollapsed && String(sel.toString() || '').trim()) return;

      const verseEl = ev.target.closest('.exg-verse-item');
      if (!verseEl) return;
      const vNum = Number(verseEl.getAttribute('data-verse')) || 1;
      if (vNum !== state.verse) {
        state.verse = vNum;
        onStateChange({ book: state.book, chapter: state.chapter, verse: state.verse, biblePath: mod.path });
      }
    });
  }

  const unsubAnnotations = onExegesisAnnotationsChanged((detail) => {
    if (destroyed) return;
    if (detail && detail.kind === 'notes') {
      render({ preserveScroll: true });
    }
  });

  render({ scrollToVerse: state.verse || 0 });

  return {
    refresh: (opts = {}) => render({ preserveScroll: true, ...opts }),
    navigateTo(book, chapter, verse = 1) {
      state.book = Number(book) || state.book;
      state.chapter = Number(chapter) || 1;
      state.verse = Number(verse) || 1;
      render({ scrollToVerse: state.verse });
    },
    stepChapter,
    selectModule(path) {
      if (!path) return;
      state.biblePath = path;
      render({ preserveScroll: false });
    },
    getTopbarInfo() {
      const mod = resolveBibleMod();
      return {
        module: mod,
        moduleLabel: mod ? getReplicaModuleLabel(mod, 'Bíblia') : 'Bíblia',
        book: state.book,
        chapter: state.chapter,
        verse: state.verse || 1,
        canPrev: canPrevChap,
        canNext: canNextChap
      };
    },
    destroy() {
      destroyed = true;
      if (typeof unsubAnnotations === 'function') unsubAnnotations();
      closeVerseActionsMenu();
      containerEl.innerHTML = '';
    }
  };
}

// FIM exegesis-bible-replica.js

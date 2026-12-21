/**
 * Aplicação "Notas" dentro da Exegese (v1.2).
 * - Exclusão permanente sincronizada entre o cache local de HTML rico e o IndexedDB
 *   compartilhado (`deleteExegesisNote`), impedindo que notas excluídas voltem na lista
 *   ou permaneçam visíveis na Bíblia.
 * - Suporte a `openNoteById(noteId)` para abertura direta a partir dos ícones de nota.
 */

import {
  listAllExegesisNotes,
  saveExegesisNote,
  getOpenNoteId,
  setOpenNoteId
} from '../formats/verse-user-data.js';
import {
  deleteExegesisNote,
  isExegesisAnnotationDeleted,
  onExegesisAnnotationsChanged
} from '../formats/exegesis-annotations-store.js';
import { openResourceInsertDialog } from './exegesis-resource-insert-dialog.js';
import {
  openVoiceDictationDialog,
  openVisionOcrScannerDialog,
  openYouTubeStudyVideosDialog
} from './google-cloud-tools-ui.js';
import { analyzeEntitiesWithCloudNl } from '../ai/google-cloud-services.js';
import { registerMenuCloser } from './menu-coordinator.js';
import { sanitizeHtmlAllowlist } from './word-editor/word-engine.js';
import { openPulpitMode } from './pulpit-mode-view.js';
import { formatReference, getChapterMaxVerse } from '../core/canon.js';

const LOCAL_NOTES_KEY = 'estudo_biblico_exegesis_simple_notes_v1';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function genId() {
  return `note_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function loadLocalNotes() {
  try {
    const raw = window.localStorage.getItem(LOCAL_NOTES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function saveLocalNotes(list) {
  try {
    const clean = (Array.isArray(list) ? list : []).filter((n) => n && n.id && !n.isUnsavedDraft);
    window.localStorage.setItem(LOCAL_NOTES_KEY, JSON.stringify(clean));
  } catch (err) { /* noop */ }
}

function formatDateShort(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
  } catch (err) {
    return '';
  }
}

function formatDateLong(ts) {
  if (!ts) return '';
  try {
    const d = new Date(ts);
    const dia = d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
    const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return `${dia} \u00b7 ${hora}`;
  } catch (err) {
    return '';
  }
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toDateInputValue(ts) {
  const d = new Date(Number(ts) || Date.now());
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function toTimeInputValue(ts) {
  const d = new Date(Number(ts) || Date.now());
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function parseDateTimeInputs(dateValue, timeValue, fallbackTs) {
  const when = new Date(`${dateValue}T${timeValue || '00:00'}`);
  return Number.isNaN(when.getTime()) ? (Number(fallbackTs) || Date.now()) : when.getTime();
}

function verseAnchorOf(note) {
  const anchors = note && Array.isArray(note.anchors) ? note.anchors : [];
  return anchors.find((a) => a && (a.type === 'verse' || a.type === 'verse_range') && a.book && a.chapter && a.verse) || null;
}

function plainTextToHtml(txt) {
  const clean = String(txt || '');
  if (!clean) return '';
  return escapeHtml(clean).replace(/\n/g, '<br>');
}

function htmlToPlainText(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|blockquote|h[1-6])>/gi, '\n');
  return String(tpl.content.textContent || '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function ensureExegesisNotesAppStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('exg-notes-app-styles')) return;
  const st = document.createElement('style');
  st.id = 'exg-notes-app-styles';
  st.textContent = `
    .ena-shell {
      display: flex;
      height: 100%;
      width: 100%;
      min-height: 0;
      background: var(--bg-app);
      color: var(--text-main);
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .ena-sidebar {
      width: 256px;
      min-width: 220px;
      max-width: 82vw;
      border-right: 1px solid var(--border);
      background: var(--bg-surface);
      display: flex;
      flex-direction: column;
      min-height: 0;
      flex-shrink: 0;
    }
    .ena-sidebar.is-hidden {
      display: none;
    }
    @media (max-width: 720px) {
      .ena-shell {
        position: relative;
      }
      .ena-sidebar {
        position: absolute;
        top: 0;
        bottom: 0;
        left: 0;
        z-index: 20;
        width: min(295px, 84vw);
        box-shadow: 10px 0 32px rgba(0, 0, 0, 0.24);
      }
    }
    .ena-side-head {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 8px 10px;
      border-bottom: 1px solid var(--border);
    }
    .ena-search {
      flex: 1;
      min-width: 0;
      height: 44px;
      padding: 0 9px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-size: 12.8px;
      font-family: inherit;
    }
    .ena-list {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ena-card {
      width: 100%;
      padding: 9px 10px;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      text-align: left;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 3px;
      font-family: inherit;
    }
    .ena-card.is-active {
      border-color: var(--accent);
      background: var(--accent-soft);
    }
    .ena-card-title {
      font-size: 13.2px;
      font-weight: 700;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ena-card-snippet {
      font-size: 12px;
      color: var(--text-muted);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      line-height: 1.35;
    }
    .ena-card-meta {
      font-size: 12px;
      color: var(--text-muted);
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
    }
    .ena-card-del {
      min-height: 36px;
      padding: 0 10px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: transparent;
      color: #c62828;
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      flex-shrink: 0;
    }
    .ena-delete-btn {
      margin-left: auto;
      min-height: 36px;
      padding: 0 12px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: transparent;
      color: #c62828;
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
      flex-shrink: 0;
    }
    .ena-main {
      flex: 1 1 auto;
      min-width: 0;
      min-height: 0;
      display: flex;
      flex-direction: column;
    }
    .ena-main { position: relative; }
    .ena-tool-btn {
      min-height: 36px;
      padding: 0 12px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-family: inherit;
      font-size: 12.2px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .ena-tool-btn.is-primary {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--accent-text, #fff);
    }
    .ena-editor-scroll {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 26px 28px 48px;
    }
    .ena-editor-inner {
      max-width: 760px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .ena-note-date {
      font-size: 14.5px;
      color: var(--text-muted);
    }
    .ena-note-datetime {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .ena-note-datetime label {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--text-muted);
    }
    .ena-note-datetime input {
      min-height: 36px;
      padding: 2px 8px;
      border: 1px solid var(--border);
      border-radius: 999px;
      background: var(--bg-surface);
      color: var(--text-main);
      font-family: inherit;
      font-size: 13px;
    }
    .ena-range-row {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--text-muted);
    }
    .ena-range-row label {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .ena-range-row input {
      width: 72px;
      min-height: 36px;
      padding: 2px 8px;
      border: 1px solid var(--border);
      border-radius: 999px;
      background: var(--bg-surface);
      color: var(--text-main);
      font-family: inherit;
      font-size: 13px;
      box-sizing: border-box;
    }
    .ena-range-quote {
      flex: 1 1 220px;
      font-weight: 400;
      line-height: 1.4;
    }
    .ena-title-input {
      width: 100%;
      border: 0;
      background: transparent;
      color: var(--text-main);
      font-family: var(--font-ui, system-ui, sans-serif);
      font-size: 30px;
      font-weight: 800;
      line-height: 1.2;
      padding: 0;
      box-sizing: border-box;
    }
    .ena-title-input:focus { outline: none; }
    .ena-title-input::placeholder { color: var(--text-muted); opacity: .55; }
    .ena-tags-row {
      display: flex;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--border);
      font-size: 15px;
    }
    .ena-tag-hash {
      border: 0; background: transparent; padding: 8px 2px; min-height: 36px;
      color: var(--accent); font: inherit; cursor: pointer;
    }
    .ena-tag-add {
      border: 0; background: transparent; padding: 8px 2px; min-height: 36px;
      color: var(--accent); font: inherit; cursor: pointer;
    }
    .ena-tags-edit {
      display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
      padding-bottom: 14px; border-bottom: 1px solid var(--border);
    }
    .ena-tags-input {
      flex: 1 1 220px;
      min-height: 44px;
      padding: 4px 14px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-main);
      font-family: inherit;
      font-size: 13px;
      min-width: 0;
    }
    .ena-editor-area {
      min-height: 360px;
      padding: 6px 0;
      border: 0;
      background: transparent;
      color: var(--text-main);
      font-family: var(--font-ui, system-ui, sans-serif);
      font-size: 19px;
      line-height: 1.65;
      outline: none;
      word-break: break-word;
    }
    .ena-editor-area:empty::before {
      content: attr(data-placeholder);
      color: var(--text-muted);
      pointer-events: none;
    }
    .ena-bottom-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 18px calc(6px + env(safe-area-inset-bottom, 0px));
      border-top: 1px solid var(--border);
      background: var(--bg-surface);
      flex-shrink: 0;
    }
    .ena-icon-btn {
      width: 48px; height: 44px;
      display: inline-flex; align-items: center; justify-content: center;
      border: 0; background: transparent; border-radius: 10px;
      color: var(--text-main); cursor: pointer; font-family: inherit;
      font-size: 17px; font-weight: 700; flex-shrink: 0;
    }
    .ena-icon-btn:active { background: var(--accent-soft); }
    .ena-icon-btn svg { width: 23px; height: 23px; }
    .ena-menu-backdrop {
      position: absolute; inset: 0; z-index: 30; background: transparent;
    }
    .ena-menu {
      position: absolute; bottom: 64px; z-index: 31;
      min-width: 250px; max-width: min(320px, 86vw);
      background: var(--bg-surface); color: var(--text-main);
      border: 1px solid var(--border); border-radius: 14px;
      box-shadow: 0 14px 38px rgba(0,0,0,.22);
      padding: 6px; display: flex; flex-direction: column;
    }
    .ena-menu.is-left { left: 14px; }
    .ena-menu.is-right { right: 14px; }
    .ena-menu-item {
      display: flex; align-items: center; gap: 10px;
      width: 100%; padding: 12px 12px; border: 0; border-radius: 9px;
      background: transparent; color: var(--text-main);
      font-family: inherit; font-size: 14.5px; text-align: left; cursor: pointer;
    }
    .ena-menu-item:active { background: var(--accent-soft); }
    .ena-menu-item.is-danger { color: #c62828; }
    .ena-menu-sep { height: 1px; background: var(--border); margin: 5px 8px; }
    .ena-status-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 6px 12px;
      border-top: 1px solid var(--border);
      background: var(--bg-surface);
      font-size: 12px;
      color: var(--text-muted);
      flex-shrink: 0;
    }
  `;
  document.head.appendChild(st);
}

function downloadTextFile(fileName, content, mimeType = 'text/plain;charset=utf-8') {
  try {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch (err) {
    return false;
  }
}

const ENA_ICONS = {
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 4v16M4 12h16"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1" fill="currentColor" stroke="none"/></svg>',
  ordered: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M10 6h10M10 12h10M10 18h10"/><path d="M4 4v4M3 6.5 4 4l1 1" stroke-width="1.4"/><path d="M3.2 11h2l-2 2h2.2" stroke-width="1.4"/><path d="M3.4 16.2c.3-.7 2-.8 2 .2 0 1-1.8 1-2 .1M3.4 19.4c.2.7 2 .8 2-.2 0-1-1.8-1-2-.1" stroke-width="1.4"/></svg>',
  task: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="13" height="13" rx="2.5"/><path d="m6.8 11.8 2.2 2.2 3.8-4.2M20 12h1.5"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 5.5 4.8 9.2l3.7 3.7"/><path d="M5 9.2h8.2a5.3 5.3 0 0 1 0 10.6H9"/></svg>',
  redo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m15.5 5.5 3.7 3.7-3.7 3.7"/><path d="M19 9.2h-8.2a5.3 5.3 0 0 0 0 10.6H15"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>'
};

export function mountExegesisNotesApp({
  containerEl,
  state = {},
  onStateChange = () => {},
  onNotesUpdated = () => {},
  onToast = () => {}
} = {}) {
  if (!containerEl) {
    return {
      refresh() {},
      destroy() {},
      openNoteById() {},
      createNewNote() {},
      toggleNotesList() {},
      getTopbarInfo: () => ({})
    };
  }
  ensureExegesisNotesAppStyles();

  let destroyed = false;
  let notes = [];
  let activeNoteId = String(state.activeNoteId || '');
  let searchQuery = '';
  let sidebarOpen = false;
  let openMenu = null; // 'insert' | 'more' | null

  registerMenuCloser('exegesis-notes', () => {
    openMenu = null;
    containerEl.querySelector('#ena-menu')?.remove();
    containerEl.querySelector('#ena-menu-backdrop')?.remove();
  }, () => containerEl, { pruneWhenDisconnected: true });
  let tagsEditing = false;
  let saveTimer = null;
  let savedRange = null;
  // A5: contador (não booleano) de gravações locais em voo — um booleano
  // era desligado pela 1.ª gravação e deixava o evento da 2.ª recarregar
  // a lista por cima do texto ainda não salvo.
  let pendingLocalSaves = 0;
  let externalSyncTimer = null;
  // Notas excluídas nesta sessão: nenhuma gravação (auto-save, destroy,
  // gravação em voo) pode regravá-las no banco compartilhado.
  const deletedNoteIds = new Set();
  const inFlightSaves = new Map(); // id -> Promise da gravação em voo
  let saveToken = 0;

  function createBlankNoteObject(title = '', isUnsavedDraft = true) {
    const now = Date.now();
    return {
      id: genId(),
      title,
      html: '',
      body: '',
      tags: [],
      pinned: false,
      anchors: [],
      createdAt: now,
      updatedAt: now,
      isUnsavedDraft
    };
  }

  async function loadAllNotes() {
    const localList = loadLocalNotes();
    const sharedList = await listAllExegesisNotes().catch(() => []);
    const localById = new Map();

    for (const n of localList) {
      if (n && n.id) localById.set(n.id, n);
    }

    // União banco compartilhado × cache local: nota só no cache (criada
    // numa falha do IndexedDB) não some nem é purgada — ela entra na
    // lista e é regravada no banco. Só sai quem tem lápide de exclusão.
    // Do cache local aproveitamos também o HTML formatado e "fixada".
    const merged = [];
    const normalizeBody = (txt) => String(txt || '').replace(/\s+/g, ' ').trim();
    for (const s of (Array.isArray(sharedList) ? sharedList : [])) {
      if (!s || !s.id || deletedNoteIds.has(s.id)) continue;
      const prev = localById.get(s.id);
      const prevTs = prev ? (Number(prev.updatedAt) || 0) : 0;
      const sharedTs = Number(s.updatedAt) || 0;
      // A5: o HTML rico local vale se for mais novo OU se o texto puro
      // for o mesmo do banco (a gravação compartilhada carimbava
      // Date.now() alguns ms depois e o HTML formatado era descartado).
      const sameBody = Boolean(prev && prev.html
        && normalizeBody(htmlToPlainText(prev.html)) === normalizeBody(s.body));
      const usePrevHtml = Boolean(prev && prev.html && (prevTs >= sharedTs || sameBody));
      merged.push({
        id: s.id,
        title: s.title || 'Nota',
        html: usePrevHtml ? prev.html : plainTextToHtml(s.body || ''),
        body: s.body || '',
        tags: Array.isArray(s.tags) ? s.tags : [],
        pinned: Boolean(prev && prev.pinned),
        anchors: Array.isArray(s.anchors) ? s.anchors : [],
        createdAt: s.createdAt || Date.now(),
        updatedAt: Math.max(prevTs, sharedTs) || Date.now(),
        isUnsavedDraft: false
      });
    }

    notes = merged.sort((a, b) => {
      const pDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (pDiff !== 0) return pDiff;
      return (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0);
    });

    const sharedIds = new Set(merged.map((n) => n.id));
    for (const prev of localList) {
      if (!prev || !prev.id || sharedIds.has(prev.id) || deletedNoteIds.has(prev.id)) continue;
      if (isExegesisAnnotationDeleted('notes', prev.id)) continue;
      const localOnly = {
        id: prev.id,
        title: prev.title || 'Nota',
        html: prev.html || plainTextToHtml(prev.body || ''),
        body: prev.body || htmlToPlainText(prev.html || ''),
        tags: Array.isArray(prev.tags) ? prev.tags : [],
        pinned: Boolean(prev.pinned),
        anchors: Array.isArray(prev.anchors) ? prev.anchors : [],
        createdAt: prev.createdAt || Date.now(),
        updatedAt: Number(prev.updatedAt) || Date.now(),
        isUnsavedDraft: false
      };
      merged.push(localOnly);
      // Migra de volta ao banco compartilhado sem trocar o carimbo.
      saveExegesisNote({
        id: localOnly.id,
        title: localOnly.title,
        body: localOnly.body,
        tags: localOnly.tags,
        anchors: localOnly.anchors,
        createdAt: localOnly.createdAt,
        updatedAt: localOnly.updatedAt
      }).catch(() => {});
    }
    notes = merged.sort((a, b) => {
      const pDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (pDiff !== 0) return pDiff;
      return (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0);
    });
    saveLocalNotes(notes);

    if (!notes.length) {
      notes.push(createBlankNoteObject('', true));
    }

    if (!activeNoteId || !notes.some((n) => n.id === activeNoteId)) {
      const openReaderNoteId = getOpenNoteId();
      activeNoteId = (openReaderNoteId && notes.some((n) => n.id === openReaderNoteId))
        ? openReaderNoteId
        : notes[0].id;
    }
  }

  function getActiveNote() {
    return notes.find((n) => n.id === activeNoteId) || notes[0] || null;
  }

  function persistActiveNoteNow(statusEl = null) {
    const cur = getActiveNote();
    if (!cur || deletedNoteIds.has(cur.id)) return;
    const plainBody = cur.body || htmlToPlainText(cur.html);
    if (cur.isUnsavedDraft && !plainBody.trim() && !String(cur.title || '').trim()) {
      return;
    }
    cur.isUnsavedDraft = false;
    cur.updatedAt = Date.now();
    saveLocalNotes(notes.filter((n) => !deletedNoteIds.has(n.id)));

    // Mesmo updatedAt no cache local e no banco: sem isso o banco fica
    // "mais novo" por milissegundos e o HTML rico some na recarga.
    const token = ++saveToken;
    pendingLocalSaves += 1;
    const savePromise = saveExegesisNote({
      id: cur.id,
      title: String(cur.title || '').trim() || 'Nova Nota',
      body: plainBody,
      tags: Array.isArray(cur.tags) ? cur.tags : [],
      anchors: Array.isArray(cur.anchors) ? cur.anchors : [],
      createdAt: Number(cur.createdAt) > 0 ? Number(cur.createdAt) : undefined,
      updatedAt: cur.updatedAt
    })
      .catch(() => {})
      .finally(() => {
        pendingLocalSaves = Math.max(0, pendingLocalSaves - 1);
        if (inFlightSaves.get(cur.id) === savePromise) inFlightSaves.delete(cur.id);
        void token;
      });
    inFlightSaves.set(cur.id, savePromise);

    if (statusEl) {
      statusEl.textContent = 'Salvo automaticamente';
    }
    onStateChange({ activeNoteId: cur.id, activeNoteTitle: String(cur.title || '').trim() || 'Nova Nota' });
  }

  function scheduleAutoSave(statusEl) {
    if (statusEl) statusEl.textContent = 'Salvando...';
    if (saveTimer) window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      saveTimer = null;
      persistActiveNoteNow(statusEl);
      renderListOnly();
    }, 420);
  }

  function captureEditorOffset(editorEl) {
    const sel = window.getSelection && window.getSelection();
    if (!sel || !sel.rangeCount || !editorEl || !editorEl.contains(sel.anchorNode)) return null;
    const range = sel.getRangeAt(0);
    const pre = range.cloneRange();
    pre.selectNodeContents(editorEl);
    pre.setEnd(range.startContainer, range.startOffset);
    return pre.toString().length;
  }

  function restoreEditorOffset(editorEl, offset) {
    if (!editorEl || offset === null || offset === undefined) return;
    const walker = document.createTreeWalker(editorEl, NodeFilter.SHOW_TEXT);
    let remaining = offset;
    let node = walker.nextNode();
    let last = null;
    while (node) {
      last = node;
      if (remaining <= node.textContent.length) {
        const range = document.createRange();
        range.setStart(node, remaining);
        range.collapse(true);
        savedRange = range;
        return;
      }
      remaining -= node.textContent.length;
      node = walker.nextNode();
    }
    if (last) {
      const range = document.createRange();
      range.setStart(last, last.textContent.length);
      range.collapse(true);
      savedRange = range;
    }
  }

  function captureEditorSelection(editorEl) {
    const sel = window.getSelection && window.getSelection();
    if (sel && sel.rangeCount > 0 && editorEl && editorEl.contains(sel.anchorNode)) {
      savedRange = sel.getRangeAt(0).cloneRange();
    }
  }

  function insertHtmlAtCursor(editorEl, htmlStr) {
    if (!editorEl || !htmlStr) return;
    editorEl.focus();
    const sel = window.getSelection && window.getSelection();
    if (sel && savedRange && editorEl.contains(savedRange.startContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedRange);
    }
    try {
      document.execCommand('insertHTML', false, htmlStr);
    } catch (err) {
      editorEl.insertAdjacentHTML('beforeend', htmlStr);
    }
    captureEditorSelection(editorEl);
  }

  function updateWordCount(editorEl, countEl) {
    if (!editorEl || !countEl) return;
    const txt = htmlToPlainText(editorEl.innerHTML);
    const words = txt ? txt.split(/\s+/).filter(Boolean).length : 0;
    countEl.textContent = `${words} ${words === 1 ? 'palavra' : 'palavras'} • ${txt.length} ${txt.length === 1 ? 'caractere' : 'caracteres'}`;
  }

  function buildListHtml() {
    const q = searchQuery.trim().toLowerCase();
    const filtered = notes.filter((n) => {
      if (!q) return true;
      const hay = `${n.title || ''} ${n.body || ''} ${(n.tags || []).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
    if (!filtered.length) {
      return '<div style="padding:14px;font-size:12.5px;color:var(--text-muted);text-align:center;">Nenhuma nota encontrada.</div>';
    }
    return filtered.map((n) => {
      const isAct = n.id === activeNoteId;
      const preview = (n.body || htmlToPlainText(n.html) || 'Sem conteúdo...').slice(0, 90);
      const cardTitle = String(n.title || '').trim() || (n.isUnsavedDraft ? 'Nova Nota' : 'Sem título');
      return `
        <div class="ena-card${isAct ? ' is-active' : ''}" data-ena-pick="${escapeHtml(n.id)}" role="button" tabindex="0" aria-label="Abrir nota ${escapeHtml(cardTitle)}">
          <div class="ena-card-title">${escapeHtml(cardTitle)}</div>
          <div class="ena-card-snippet">${escapeHtml(preview)}</div>
          <div class="ena-card-meta">
            <span>${escapeHtml([n.pinned ? 'Fixada' : '', ...(n.tags || []).slice(0, 2)].filter(Boolean).join(', '))}</span>
            <span>${escapeHtml(formatDateShort(n.updatedAt))}</span>
            <button type="button" class="ena-card-del" data-ena-del="${escapeHtml(n.id)}" aria-label="Excluir nota ${escapeHtml(cardTitle)}">Excluir</button>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderListOnly() {
    const listEl = containerEl.querySelector('#ena-list');
    if (listEl) listEl.innerHTML = buildListHtml();
  }

  function render() {
    if (destroyed) return;
    const cur = getActiveNote();
    const savedCount = notes.filter((n) => !n.isUnsavedDraft).length;
    const isReaderOpen = cur && !cur.isUnsavedDraft && getOpenNoteId() === cur.id;

    containerEl.innerHTML = `
      <div class="ena-shell">
        <aside class="ena-sidebar${sidebarOpen ? '' : ' is-hidden'}" id="ena-sidebar" data-bref-skip="1">
          <div class="ena-side-head">
            <input type="search" class="ena-search" id="ena-search" value="${escapeHtml(searchQuery)}" placeholder="Buscar notas..." autocomplete="off" />
            <button type="button" class="ena-tool-btn is-primary" id="ena-new-note" title="Nova nota">+ Nova</button>
          </div>
          <div class="ena-list" id="ena-list">${buildListHtml()}</div>
        </aside>

        <section class="ena-main">
          <div class="ena-editor-scroll">
            <div class="ena-editor-inner">
              <div class="ena-note-datetime" title="${escapeHtml(formatDateLong(cur && cur.createdAt))}">
                <label>Data <input type="date" id="ena-note-date" value="${toDateInputValue(cur && cur.createdAt)}" aria-label="Data da nota" /></label>
                <label>Hora <input type="time" id="ena-note-time" value="${toTimeInputValue(cur && cur.createdAt)}" aria-label="Hora da nota" /></label>
                <button type="button" class="ena-delete-btn" id="ena-delete-note-visible">Excluir nota</button>
              </div>
              ${(() => {
                const anchor = verseAnchorOf(cur);
                if (!anchor) return '';
                const fromV = Math.max(1, Number(anchor.verse) || 1);
                const toV = Math.max(fromV, Number(anchor.verseEnd) || fromV);
                const maxV = Math.max(toV, getChapterMaxVerse(anchor.book, anchor.chapter) || toV);
                const ref = toV > fromV
                  ? `${formatReference(anchor.book, anchor.chapter, fromV)}-${toV}`
                  : formatReference(anchor.book, anchor.chapter, fromV);
                return `<div class="ena-range-row">
                  <label>De <input type="number" id="ena-range-from" min="1" max="${maxV}" value="${fromV}" aria-label="Versículo inicial" /></label>
                  <label>Até <input type="number" id="ena-range-to" min="1" max="${maxV}" value="${toV}" aria-label="Versículo final" /></label>
                  <span class="ena-range-quote">${escapeHtml(ref)}${anchor.quote ? ` — ${escapeHtml(anchor.quote)}` : ''}</span>
                </div>`;
              })()}
              <input
                type="text"
                class="ena-title-input"
                id="ena-title"
                value="${escapeHtml((cur && cur.title) || '')}"
                placeholder="Título da nota"
              />
              ${tagsEditing ? `
              <div class="ena-tags-edit">
                <input
                  type="text"
                  class="ena-tags-input"
                  id="ena-tags"
                  value="${escapeHtml(cur && Array.isArray(cur.tags) ? cur.tags.join(', ') : '')}"
                  placeholder="Etiquetas separadas por vírgula (ex.: sermão, romanos, graça)..."
                />
                <button type="button" class="ena-tool-btn" id="ena-suggest-tags" title="Sugerir etiquetas automaticamente pelo texto">Sugerir etiquetas</button>
                <button type="button" class="ena-tool-btn is-primary" id="ena-tags-done">Pronto</button>
              </div>` : `
              <div class="ena-tags-row">
                ${(cur && Array.isArray(cur.tags) ? cur.tags : []).map((t) => `<button type="button" class="ena-tag-hash" data-ena-tags-edit="1">#${escapeHtml(t)}</button>`).join('')}
                <button type="button" class="ena-tag-add" data-ena-tags-edit="1">+ etiqueta</button>
                <input type="hidden" id="ena-tags" value="${escapeHtml(cur && Array.isArray(cur.tags) ? cur.tags.join(', ') : '')}" />
              </div>`}
              <div
                class="ena-editor-area"
                id="ena-editor"
                contenteditable="true"
                spellcheck="true"
                data-placeholder="Escreva suas anotações aqui..."
              >${sanitizeHtmlAllowlist((cur && cur.html) || '')}</div>
            </div>
          </div>

          ${openMenu ? `<div class="ena-menu-backdrop" id="ena-menu-backdrop"></div>` : ''}
          ${openMenu === 'insert' ? `
          <div class="ena-menu is-left" id="ena-menu" data-ai-no-translate="1">
            <button type="button" class="ena-menu-item" id="ena-insert-resource">+ Bíblia / Comentário / Dicionário</button>
            <button type="button" class="ena-menu-item" id="ena-voice-dictate">Ditar</button>
            <button type="button" class="ena-menu-item" id="ena-vision-ocr">OCR Foto</button>
            <button type="button" class="ena-menu-item" id="ena-youtube-videos">Vídeos</button>
            <div class="ena-menu-sep"></div>
            <button type="button" class="ena-menu-item" id="ena-pin-note">${cur && cur.pinned ? 'Desfixar nota' : 'Fixar nota'}</button>
          </div>` : ''}
          ${openMenu === 'more' ? `
          <div class="ena-menu is-right" id="ena-menu" data-ai-no-translate="1">
            <button type="button" class="ena-menu-item" id="ena-toggle-list">${sidebarOpen ? 'Ocultar lista de notas' : `Lista de notas (${savedCount})`}</button>
            <button type="button" class="ena-menu-item" id="ena-set-open">${isReaderOpen ? '✓ Recebendo versículos' : 'Receber versículos nesta nota'}</button>
            <div class="ena-menu-sep"></div>
            <button type="button" class="ena-menu-item" id="ena-pulpit-mode">Modo púlpito</button>
            <button type="button" class="ena-menu-item" id="ena-copy-note">Copiar nota</button>
            <button type="button" class="ena-menu-item" id="ena-export-txt">Exportar TXT</button>
            <div class="ena-menu-sep"></div>
            <button type="button" class="ena-menu-item is-danger" id="ena-delete-note">Excluir nota</button>
          </div>` : ''}

          <div class="ena-bottom-bar" data-bref-skip="1" data-ai-no-translate="1">
            <button type="button" class="ena-icon-btn" id="ena-open-insert" title="Inserir" aria-label="Inserir">${ENA_ICONS.plus}</button>
            <button type="button" class="ena-icon-btn" data-ena-cmd="bold" title="Negrito" aria-label="Negrito"><strong>B</strong></button>
            <button type="button" class="ena-icon-btn" data-ena-cmd="italic" title="Itálico" aria-label="Itálico"><em>I</em></button>
            <button type="button" class="ena-icon-btn" data-ena-cmd="underline" title="Sublinhado" aria-label="Sublinhado"><u>U</u></button>
            <button type="button" class="ena-icon-btn" data-ena-cmd="insertUnorderedList" title="Lista" aria-label="Lista">${ENA_ICONS.list}</button>
            <button type="button" class="ena-icon-btn" data-ena-cmd="insertOrderedList" title="Lista numerada" aria-label="Lista numerada">${ENA_ICONS.ordered}</button>
            <button type="button" class="ena-icon-btn" id="ena-add-check" title="Tarefa" aria-label="Tarefa">${ENA_ICONS.task}</button>
            <button type="button" class="ena-icon-btn" data-ena-cmd="undo" title="Desfazer" aria-label="Desfazer">${ENA_ICONS.undo}</button>
            <button type="button" class="ena-icon-btn" data-ena-cmd="redo" title="Refazer" aria-label="Refazer">${ENA_ICONS.redo}</button>
            <button type="button" class="ena-icon-btn" id="ena-open-more" title="Mais opções" aria-label="Mais opções">${ENA_ICONS.more}</button>
          </div>

          <div class="ena-status-bar">
            <span id="ena-save-status">Pronto</span>
            <span id="ena-word-count"></span>
          </div>
        </section>
      </div>
    `;

    const titleInp = containerEl.querySelector('#ena-title');
    const tagsInp = containerEl.querySelector('#ena-tags');
    const editorEl = containerEl.querySelector('#ena-editor');
    const statusEl = containerEl.querySelector('#ena-save-status');
    const countEl = containerEl.querySelector('#ena-word-count');
    const searchInp = containerEl.querySelector('#ena-search');

    updateWordCount(editorEl, countEl);

    const syncFromDom = () => {
      const active = getActiveNote();
      if (!active || !editorEl) return;
      active.title = titleInp ? titleInp.value : active.title;
      active.tags = (tagsInp ? tagsInp.value : '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      active.html = editorEl.innerHTML;
      active.body = htmlToPlainText(active.html);
      active.isUnsavedDraft = false;
      updateWordCount(editorEl, countEl);
      scheduleAutoSave(statusEl);
    };

    const noteDateInp = containerEl.querySelector('#ena-note-date');
    const noteTimeInp = containerEl.querySelector('#ena-note-time');
    const syncDateTime = () => {
      const active = getActiveNote();
      if (!active) return;
      active.createdAt = parseDateTimeInputs(
        noteDateInp ? noteDateInp.value : toDateInputValue(active.createdAt),
        noteTimeInp ? noteTimeInp.value : toTimeInputValue(active.createdAt),
        active.createdAt
      );
      scheduleAutoSave(statusEl);
    };
    noteDateInp?.addEventListener('change', syncDateTime);
    noteTimeInp?.addEventListener('change', syncDateTime);

    const rangeFromInp = containerEl.querySelector('#ena-range-from');
    const rangeToInp = containerEl.querySelector('#ena-range-to');
    const syncRange = () => {
      const active = getActiveNote();
      const anchor = verseAnchorOf(active);
      if (!active || !anchor) return;
      const maxV = Math.max(1, getChapterMaxVerse(anchor.book, anchor.chapter) || 1);
      const clamp = (v, fallback) => Math.min(Math.max(maxV, fallback), Math.max(1, Math.trunc(Number(v) || fallback)));
      const fromV = Math.min(
        clamp(rangeFromInp ? rangeFromInp.value : anchor.verse, anchor.verse),
        clamp(rangeToInp ? rangeToInp.value : anchor.verse, anchor.verse)
      );
      const toV = Math.max(
        clamp(rangeFromInp ? rangeFromInp.value : anchor.verse, anchor.verse),
        clamp(rangeToInp ? rangeToInp.value : anchor.verse, anchor.verse)
      );
      anchor.verse = fromV;
      anchor.verseEnd = toV > fromV ? toV : 0;
      anchor.type = toV > fromV ? 'verse_range' : 'verse';
      anchor.label = toV > fromV
        ? `${formatReference(anchor.book, anchor.chapter, fromV)}-${toV}`
        : formatReference(anchor.book, anchor.chapter, fromV);
      scheduleAutoSave(statusEl);
      const quoteEl = containerEl.querySelector('.ena-range-quote');
      if (quoteEl) quoteEl.textContent = anchor.quote ? `${anchor.label} — ${anchor.quote}` : anchor.label;
    };
    rangeFromInp?.addEventListener('change', syncRange);
    rangeToInp?.addEventListener('change', syncRange);

    titleInp?.addEventListener('input', syncFromDom);
    tagsInp?.addEventListener('input', syncFromDom);
    editorEl?.addEventListener('input', syncFromDom);
    editorEl?.addEventListener('keyup', () => captureEditorSelection(editorEl));
    editorEl?.addEventListener('mouseup', () => captureEditorSelection(editorEl));
    editorEl?.addEventListener('touchend', () => captureEditorSelection(editorEl));

    searchInp?.addEventListener('input', () => {
      searchQuery = searchInp.value || '';
      renderListOnly();
    });

    const closeMenuDom = () => {
      openMenu = null;
      containerEl.querySelector('#ena-menu')?.remove();
      containerEl.querySelector('#ena-menu-backdrop')?.remove();
    };
    containerEl.querySelector('#ena-open-insert')?.addEventListener('mousedown', (ev) => ev.preventDefault());
    containerEl.querySelector('#ena-open-more')?.addEventListener('mousedown', (ev) => ev.preventDefault());
    containerEl.querySelector('#ena-open-insert')?.addEventListener('click', () => {
      const offset = captureEditorOffset(editorEl);
      openMenu = openMenu === 'insert' ? null : 'insert';
      render();
      restoreEditorOffset(containerEl.querySelector('#ena-editor'), offset);
    });
    containerEl.querySelector('#ena-open-more')?.addEventListener('click', () => {
      const offset = captureEditorOffset(editorEl);
      openMenu = openMenu === 'more' ? null : 'more';
      render();
      restoreEditorOffset(containerEl.querySelector('#ena-editor'), offset);
    });
    containerEl.querySelector('#ena-menu-backdrop')?.addEventListener('click', closeMenuDom);
    containerEl.querySelector('#ena-menu')?.addEventListener('click', (ev) => {
      if (ev.target.closest('button')) closeMenuDom();
    });
    containerEl.querySelectorAll('[data-ena-tags-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const offset = captureEditorOffset(editorEl);
        tagsEditing = true;
        render();
        restoreEditorOffset(containerEl.querySelector('#ena-editor'), offset);
        containerEl.querySelector('#ena-tags')?.focus();
      });
    });
    containerEl.querySelector('#ena-tags-done')?.addEventListener('click', () => {
      syncFromDom();
      tagsEditing = false;
      render();
    });

    containerEl.querySelector('#ena-toggle-list')?.addEventListener('click', () => {
      sidebarOpen = !sidebarOpen;
      render();
    });

    containerEl.querySelector('#ena-new-note')?.addEventListener('click', () => {
      persistActiveNoteNow();
      const fresh = createBlankNoteObject('', true);
      notes.unshift(fresh);
      activeNoteId = fresh.id;
      tagsEditing = false;
      openMenu = null;
      if (window.innerWidth < 720) sidebarOpen = false;
      render();
      containerEl.querySelector('#ena-title')?.focus();
    });

    containerEl.querySelector('#ena-list')?.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const card = ev.target.closest('[data-ena-pick]');
      if (!card || ev.target.closest('[data-ena-del]')) return;
      ev.preventDefault();
      card.click();
    });
    containerEl.querySelector('#ena-list')?.addEventListener('click', (ev) => {
      const delBtn = ev.target.closest('[data-ena-del]');
      if (delBtn) {
        ev.stopPropagation();
        const target = notes.find((n) => n.id === delBtn.getAttribute('data-ena-del'));
        if (target && target.id !== activeNoteId) persistActiveNoteNow();
        deleteNoteById(target);
        return;
      }
      const btn = ev.target.closest('[data-ena-pick]');
      if (!btn) return;
      persistActiveNoteNow();
      activeNoteId = btn.getAttribute('data-ena-pick') || activeNoteId;
      tagsEditing = false;
      openMenu = null;
      if (window.innerWidth < 720) sidebarOpen = false;
      render();
    });

    containerEl.querySelectorAll('[data-ena-cmd]').forEach((btn) => {
      btn.addEventListener('mousedown', (ev) => ev.preventDefault());
      btn.addEventListener('click', () => {
        const cmd = btn.getAttribute('data-ena-cmd');
        if (!cmd || !editorEl) return;
        editorEl.focus();
        document.execCommand(cmd, false, null);
        syncFromDom();
      });
    });

    containerEl.querySelector('#ena-add-check')?.addEventListener('click', () => {
      insertHtmlAtCursor(editorEl, '<div><input type="checkbox" /> <span>Item</span></div>');
      syncFromDom();
    });

    containerEl.querySelector('#ena-insert-resource')?.addEventListener('click', () => {
      captureEditorSelection(editorEl);
      openResourceInsertDialog({
        initialKind: 'bible',
        initialLocation: {
          book: state.book || 1,
          chapter: state.chapter || 1,
          verse: state.verse || 1
        },
        onInsert: (payload) => {
          if (!payload || !payload.htmlBlock) return;
          insertHtmlAtCursor(editorEl, payload.htmlBlock);
          syncFromDom();
          onToast(`${payload.title} inserido na nota.`);
        }
      });
    });

    containerEl.querySelector('#ena-voice-dictate')?.addEventListener('click', () => {
      captureEditorSelection(editorEl);
      openVoiceDictationDialog({
        title: 'Ditar na Nota (Voz → Texto)',
        insertLabel: 'Inserir na nota',
        onInsertText: (txt) => {
          insertHtmlAtCursor(editorEl, `<p>${escapeHtml(txt)}</p>`);
          syncFromDom();
          onToast('Texto ditado inserido na nota.');
        }
      });
    });

    containerEl.querySelector('#ena-vision-ocr')?.addEventListener('click', () => {
      captureEditorSelection(editorEl);
      openVisionOcrScannerDialog({
        title: 'Digitalizar Página / Foto (OCR)',
        insertLabel: 'Inserir na nota',
        onInsertText: (txt) => {
          const safeParas = String(txt || '').split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('');
          insertHtmlAtCursor(editorEl, safeParas || `<p>${escapeHtml(txt)}</p>`);
          syncFromDom();
          onToast('Texto da imagem inserido na nota.');
        }
      });
    });

    containerEl.querySelector('#ena-youtube-videos')?.addEventListener('click', () => {
      captureEditorSelection(editorEl);
      const active = getActiveNote();
      const seed = (active && active.title && active.title !== 'Nova Nota' && active.title !== 'Nova nota') ? active.title : 'estudo bíblico';
      openYouTubeStudyVideosDialog({
        initialQuery: seed,
        title: 'Pesquisar Vídeos de Estudo (YouTube)',
        onInsertLink: (vid) => {
          const block = `<p><strong>Vídeo:</strong> <a href="${escapeHtml(vid.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(vid.title)}</a> (${escapeHtml(vid.channelTitle)})</p>`;
          insertHtmlAtCursor(editorEl, block);
          syncFromDom();
          onToast('Link do vídeo anexado à nota.');
        }
      });
    });

    containerEl.querySelector('#ena-suggest-tags')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      const active = getActiveNote();
      const plain = `${(titleInp && titleInp.value) || ''} ${htmlToPlainText(editorEl ? editorEl.innerHTML : '')}`.trim();
      if (plain.length < 15) {
        onToast('Escreva um pouco mais na nota para sugerir etiquetas.');
        return;
      }
      const prevLabel = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Analisando...';
      try {
        const res = await analyzeEntitiesWithCloudNl(plain, { maxTags: 6 });
        if (res.ok && res.tags.length) {
          const curTags = String((tagsInp && tagsInp.value) || '').split(',').map((t) => t.trim()).filter(Boolean);
          const merged = [...curTags];
          for (const t of res.tags) {
            if (!merged.some((x) => x.toLowerCase() === t.name.toLowerCase())) {
              merged.push(t.name);
            }
          }
          if (tagsInp) tagsInp.value = merged.join(', ');
          if (active) {
            active.tags = merged;
            syncFromDom();
          }
          onToast(res.tags.length === 1 ? '1 etiqueta sugerida pelo Google Cloud Natural Language.' : `${res.tags.length} etiquetas sugeridas pelo Google Cloud Natural Language.`);
        } else {
          onToast((res && res.reason) || 'Não foi possível sugerir etiquetas.');
        }
      } finally {
        btn.disabled = false;
        btn.textContent = prevLabel;
      }
    });

    containerEl.querySelector('#ena-pin-note')?.addEventListener('click', () => {
      const active = getActiveNote();
      if (!active) return;
      active.pinned = !active.pinned;
      notes.sort((a, b) => {
        const p = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
        return p !== 0 ? p : (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0);
      });
      openMenu = null;
      persistActiveNoteNow();
      render();
    });

    containerEl.querySelector('#ena-set-open')?.addEventListener('click', () => {
      const active = getActiveNote();
      if (!active) return;
      persistActiveNoteNow();
      if (getOpenNoteId() === active.id) {
        setOpenNoteId('');
        onToast('Nota desmarcada como nota aberta.');
      } else {
        setOpenNoteId(active.id);
        onToast(`"${active.title}" definida como nota aberta para receber versículos.`);
      }
      render();
    });

    containerEl.querySelector('#ena-pulpit-mode')?.addEventListener('click', () => {
      // Modo Púlpito (Item 62, opção B): apresenta a nota aberta em
      // blocos grandes com roteiro ao lado, a partir do texto atual
      // do editor (mesmo antes do salvamento automático).
      const active = getActiveNote();
      if (!active) return;
      openMenu = null;
      containerEl.querySelector('#ena-menu')?.remove();
      containerEl.querySelector('#ena-menu-backdrop')?.remove();
      openPulpitMode({
        title: (titleInp && titleInp.value) || active.title || 'Nota',
        html: (editorEl && editorEl.innerHTML) || active.html || '',
        plainText: active.body || '',
        sourceLabel: 'Notas',
        onToast
      });
    });

    containerEl.querySelector('#ena-copy-note')?.addEventListener('click', async () => {
      const active = getActiveNote();
      if (!active) return;
      const full = `${active.title || 'Nota'}\n\n${htmlToPlainText(active.html)}`;
      try {
        await navigator.clipboard.writeText(full);
        onToast('Nota copiada.');
      } catch (err) {
        onToast('Não foi possível copiar automaticamente.');
      }
    });

    containerEl.querySelector('#ena-export-txt')?.addEventListener('click', () => {
      const active = getActiveNote();
      if (!active) return;
      const safeName = (active.title || 'nota').replace(/[^\wÀ-ÿ-]+/g, '_').slice(0, 48);
      const full = `${active.title || 'Nota'}\n${'='.repeat(32)}\n\n${htmlToPlainText(active.html)}`;
      downloadTextFile(`${safeName}.txt`, full);
      onToast(`Exportado: ${safeName}.txt`);
    });

    const deleteNoteById = async (target) => {
      if (!target) return;
      const title = String(target.title || '').trim() || 'Sem título';
      if (!window.confirm(`Excluir permanentemente a nota "${title}"?`)) return;

      const wasActive = target.id === activeNoteId;
      if (wasActive && saveTimer) {
        window.clearTimeout(saveTimer);
        saveTimer = null;
      }

      const deletedId = target.id;
      deletedNoteIds.add(deletedId);
      notes = notes.filter((n) => n.id !== deletedId);
      if (getOpenNoteId() === deletedId) setOpenNoteId('');
      saveLocalNotes(notes);

      pendingLocalSaves += 1;
      try {
        const inFlight = inFlightSaves.get(deletedId);
        if (inFlight) await inFlight.catch(() => {});
        await deleteExegesisNote(deletedId);
      } catch (err) {
        // ignora se era apenas rascunho não gravado
      } finally {
        pendingLocalSaves = Math.max(0, pendingLocalSaves - 1);
      }

      if (!notes.length) {
        notes.push(createBlankNoteObject('', true));
      }
      if (wasActive || !notes.some((n) => n.id === activeNoteId)) {
        activeNoteId = notes[0].id;
        onStateChange({ activeNoteId, activeNoteTitle: notes[0].title });
      }
      onNotesUpdated();
      render();
      onToast('Nota excluída permanentemente.');
    };

    containerEl.querySelector('#ena-delete-note')?.addEventListener('click', () => deleteNoteById(getActiveNote()));
    containerEl.querySelector('#ena-delete-note-visible')?.addEventListener('click', () => deleteNoteById(getActiveNote()));
  }

  const unsubAnnotations = onExegesisAnnotationsChanged((detail) => {
    if (destroyed) return;
    if (!detail || detail.kind !== 'notes') return;
    // Exclusão vinda de outra tela vale na hora, mesmo com texto em
    // edição: cancela o auto-save para não regravar a nota excluída.
    if (detail.deletedId) {
      deletedNoteIds.add(detail.deletedId);
      if (activeNoteId === detail.deletedId && saveTimer) {
        window.clearTimeout(saveTimer);
        saveTimer = null;
      }
      notes = notes.filter((n) => n.id !== detail.deletedId);
      saveLocalNotes(notes);
    }
    // Não recarrega por cima de gravação local em voo nem de texto
    // ainda aguardando o auto-save; adia até ficar ocioso.
    const trySync = () => {
      externalSyncTimer = null;
      if (destroyed) return;
      if (pendingLocalSaves > 0 || saveTimer) {
        externalSyncTimer = window.setTimeout(trySync, 450);
        return;
      }
      loadAllNotes().then(() => { if (!destroyed) render(); });
    };
    if (externalSyncTimer) window.clearTimeout(externalSyncTimer);
    externalSyncTimer = window.setTimeout(trySync, 60);
  });

  loadAllNotes().then(() => {
    if (!destroyed) render();
  });

  return {
    refresh: () => loadAllNotes().then(() => { if (!destroyed) render(); }),
    openNoteById(noteId) {
      const cleanId = String(noteId || '').trim();
      if (!cleanId) return;
      activeNoteId = cleanId;
      loadAllNotes().then(() => {
        if (destroyed) return;
        if (notes.some((n) => n.id === cleanId)) {
          activeNoteId = cleanId;
        }
        render();
      });
    },
    createNewNote() {
      persistActiveNoteNow();
      const fresh = createBlankNoteObject('', true);
      notes.unshift(fresh);
      activeNoteId = fresh.id;
      tagsEditing = false;
      openMenu = null;
      render();
      containerEl.querySelector('#ena-title')?.focus();
    },
    toggleNotesList() {
      sidebarOpen = !sidebarOpen;
      render();
    },
    getTopbarInfo() {
      const cur = getActiveNote();
      return {
        noteTitle: String((cur && cur.title) || '').trim() || 'Nova Nota',
        totalNotes: notes.filter((n) => !n.isUnsavedDraft).length
      };
    },
    destroy() {
      destroyed = true;
      if (externalSyncTimer) window.clearTimeout(externalSyncTimer);
      if (typeof unsubAnnotations === 'function') unsubAnnotations();
      if (saveTimer) {
        window.clearTimeout(saveTimer);
        saveTimer = null;
      }
      persistActiveNoteNow();
      containerEl.innerHTML = '';
    }
  };
}

// FIM exegesis-notes-app.js

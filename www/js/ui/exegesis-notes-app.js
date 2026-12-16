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
  onExegesisAnnotationsChanged
} from '../formats/exegesis-annotations-store.js';
import { openResourceInsertDialog } from './exegesis-resource-insert-dialog.js';
import {
  openVoiceDictationDialog,
  openVisionOcrScannerDialog,
  openYouTubeStudyVideosDialog
} from './google-cloud-tools-ui.js';
import { analyzeEntitiesWithCloudNl } from '../ai/google-cloud-services.js';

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
      height: 33px;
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
      font-size: 11.8px;
      color: var(--text-muted);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      line-height: 1.35;
    }
    .ena-card-meta {
      font-size: 10.8px;
      color: var(--text-muted);
      display: flex;
      justify-content: space-between;
      gap: 6px;
    }
    .ena-main {
      flex: 1 1 auto;
      min-width: 0;
      min-height: 0;
      display: flex;
      flex-direction: column;
    }
    .ena-toolbar {
      display: flex;
      align-items: center;
      gap: 5px;
      padding: 7px 10px;
      border-bottom: 1px solid var(--border);
      background: var(--bg-surface);
      overflow-x: auto;
      flex-shrink: 0;
      -webkit-overflow-scrolling: touch;
    }
    .ena-tool-btn {
      min-height: 31px;
      padding: 0 9px;
      border-radius: 7px;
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
    .ena-tool-sep {
      width: 1px;
      height: 20px;
      background: var(--border);
      flex-shrink: 0;
      margin: 0 2px;
    }
    .ena-editor-scroll {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 14px 16px 36px;
    }
    .ena-editor-inner {
      max-width: 760px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .ena-title-input {
      width: 100%;
      border: 0;
      border-bottom: 1.5px solid var(--border);
      background: transparent;
      color: var(--text-main);
      font-family: var(--reader-font-family, Georgia, serif);
      font-size: 22px;
      font-weight: 800;
      padding: 4px 2px 8px;
      box-sizing: border-box;
    }
    .ena-title-input:focus {
      outline: none;
      border-bottom-color: var(--accent);
    }
    .ena-tags-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ena-tags-input {
      flex: 1 1 180px;
      min-height: 30px;
      padding: 3px 9px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-main);
      font-family: inherit;
      font-size: 12.2px;
    }
    .ena-editor-area {
      min-height: 360px;
      padding: 12px 14px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-main);
      font-family: var(--reader-font-family, Georgia, serif);
      font-size: var(--reader-font-size, 18px);
      line-height: var(--reader-line-height, 1.7);
      outline: none;
      word-break: break-word;
    }
    .ena-editor-area:focus {
      border-color: var(--accent);
    }
    .ena-editor-area:empty::before {
      content: attr(data-placeholder);
      color: var(--text-muted);
      pointer-events: none;
    }
    .ena-status-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 6px 12px;
      border-top: 1px solid var(--border);
      background: var(--bg-surface);
      font-size: 11.6px;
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
  let sidebarOpen = window.innerWidth >= 720;
  let saveTimer = null;
  let savedRange = null;
  let suppressNextSync = false;

  function createBlankNoteObject(title = 'Nova Nota', isUnsavedDraft = true) {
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

    // O banco compartilhado (IndexedDB) é a fonte única de verdade sobre quais notas existem.
    // Do cache local aproveitamos apenas o HTML formatado e o estado "fixada" (pinned).
    const merged = [];
    for (const s of (Array.isArray(sharedList) ? sharedList : [])) {
      if (!s || !s.id) continue;
      const prev = localById.get(s.id);
      const prevTs = prev ? (Number(prev.updatedAt) || 0) : 0;
      const sharedTs = Number(s.updatedAt) || 0;
      const usePrevHtml = Boolean(prev && prev.html && prevTs >= sharedTs);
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

    // Purga do localStorage qualquer nota que já foi removida do IndexedDB
    saveLocalNotes(notes);

    if (!notes.length) {
      notes.push(createBlankNoteObject('Nova Nota', true));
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
    if (!cur) return;
    const plainBody = cur.body || htmlToPlainText(cur.html);
    if (cur.isUnsavedDraft && !plainBody.trim() && (!cur.title || cur.title === 'Nova Nota')) {
      return;
    }
    cur.isUnsavedDraft = false;
    cur.updatedAt = Date.now();
    saveLocalNotes(notes);

    suppressNextSync = true;
    saveExegesisNote({
      id: cur.id,
      title: cur.title || 'Nota',
      body: plainBody,
      tags: Array.isArray(cur.tags) ? cur.tags : [],
      anchors: Array.isArray(cur.anchors) ? cur.anchors : []
    })
      .catch(() => {})
      .finally(() => {
        suppressNextSync = false;
      });

    if (statusEl) {
      statusEl.textContent = 'Salvo automaticamente';
    }
    onStateChange({ activeNoteId: cur.id, activeNoteTitle: cur.title });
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
    countEl.textContent = `${words} palavra(s) • ${txt.length} car.`;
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
      return `
        <button type="button" class="ena-card${isAct ? ' is-active' : ''}" data-ena-pick="${escapeHtml(n.id)}">
          <div class="ena-card-title">${n.pinned ? '' : ''}${escapeHtml(n.title || 'Sem título')}</div>
          <div class="ena-card-snippet">${escapeHtml(preview)}</div>
          <div class="ena-card-meta">
            <span>${escapeHtml((n.tags || []).slice(0, 2).join(', '))}</span>
            <span>${escapeHtml(formatDateShort(n.updatedAt))}</span>
          </div>
        </button>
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
          <div class="ena-toolbar" data-bref-skip="1" data-ai-no-translate="1">
            <button type="button" class="ena-tool-btn" id="ena-toggle-list" title="Mostrar/ocultar lista de notas">
              ${sidebarOpen ? 'Ocultar lista' : `Notas (${savedCount})`}
            </button>
            <button type="button" class="ena-tool-btn is-primary" id="ena-insert-resource" title="Incluir trecho de Bíblia, Comentário ou Dicionário">
              + Bíblia / Com. / Dic.
            </button>
            <button type="button" class="ena-tool-btn" id="ena-voice-dictate" title="Ditar nota por voz ou transcrever áudio (Google Cloud Speech-to-Text)">
              Ditar
            </button>
            <button type="button" class="ena-tool-btn" id="ena-vision-ocr" title="Extrair texto de foto de livro ou caderno (Google Cloud Vision OCR)">
              OCR Foto
            </button>
            <button type="button" class="ena-tool-btn" id="ena-youtube-videos" title="Pesquisar vídeos e estudos bíblicos no YouTube">
              Vídeos
            </button>
            <span class="ena-tool-sep"></span>
            <button type="button" class="ena-tool-btn" data-ena-cmd="bold" title="Negrito"><strong>B</strong></button>
            <button type="button" class="ena-tool-btn" data-ena-cmd="italic" title="Itálico"><em>I</em></button>
            <button type="button" class="ena-tool-btn" data-ena-cmd="underline" title="Sublinhado"><u>U</u></button>
            <button type="button" class="ena-tool-btn" data-ena-cmd="insertUnorderedList" title="Lista">&bull; Lista</button>
            <button type="button" class="ena-tool-btn" data-ena-cmd="insertOrderedList" title="Lista numerada">1. Lista</button>
            <button type="button" class="ena-tool-btn" id="ena-add-check" title="Adicionar item de checklist">&#9744; Tarefa</button>
            <button type="button" class="ena-tool-btn" data-ena-cmd="undo" title="Desfazer">&#8630;</button>
            <button type="button" class="ena-tool-btn" data-ena-cmd="redo" title="Refazer">&#8631;</button>
            <span class="ena-tool-sep"></span>
            <button type="button" class="ena-tool-btn" id="ena-pin-note" title="Fixar no topo">${cur && cur.pinned ? 'Fixada' : 'Fixar'}</button>
            <button type="button" class="ena-tool-btn" id="ena-set-open" title="Definir como nota aberta para receber versículos da Bíblia">${isReaderOpen ? '✓ Nota aberta' : 'Receber vers.'}</button>
            <button type="button" class="ena-tool-btn" id="ena-copy-note" title="Copiar nota">Copiar</button>
            <button type="button" class="ena-tool-btn" id="ena-export-txt" title="Exportar TXT">TXT</button>
            <button type="button" class="ena-tool-btn" id="ena-delete-note" title="Excluir nota" style="color:#c62828;">Excluir</button>
          </div>

          <div class="ena-editor-scroll">
            <div class="ena-editor-inner">
              <input
                type="text"
                class="ena-title-input"
                id="ena-title"
                value="${escapeHtml((cur && cur.title) || '')}"
                placeholder="Título da nota..."
              />
              <div class="ena-tags-row" style="display:flex;align-items:center;gap:6px;">
                <input
                  type="text"
                  class="ena-tags-input"
                  id="ena-tags"
                  value="${escapeHtml(cur && Array.isArray(cur.tags) ? cur.tags.join(', ') : '')}"
                  placeholder="Etiquetas separadas por vírgula (ex.: sermão, romanos, graça)..."
                  style="flex:1;min-width:0;"
                />
                <button type="button" class="ena-tool-btn" id="ena-suggest-tags" title="Sugerir etiquetas automaticamente pelo texto (Google Cloud Natural Language)">
                  Sugerir etiquetas
                </button>
              </div>
              <div
                class="ena-editor-area"
                id="ena-editor"
                contenteditable="true"
                spellcheck="true"
                data-placeholder="Escreva suas anotações aqui ou toque em '+ Bíblia / Com. / Dic.' na barra acima para incluir passagens, comentários ou verbetes..."
              >${(cur && cur.html) || ''}</div>
            </div>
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
      active.title = (titleInp ? titleInp.value : active.title) || 'Sem título';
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

    containerEl.querySelector('#ena-toggle-list')?.addEventListener('click', () => {
      sidebarOpen = !sidebarOpen;
      render();
    });

    containerEl.querySelector('#ena-new-note')?.addEventListener('click', () => {
      persistActiveNoteNow();
      const fresh = createBlankNoteObject('Nova Nota', true);
      notes.unshift(fresh);
      activeNoteId = fresh.id;
      if (window.innerWidth < 720) sidebarOpen = false;
      render();
      containerEl.querySelector('#ena-title')?.focus();
    });

    containerEl.querySelector('#ena-list')?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-ena-pick]');
      if (!btn) return;
      persistActiveNoteNow();
      activeNoteId = btn.getAttribute('data-ena-pick') || activeNoteId;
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
      const seed = (active && active.title && active.title !== 'Nova nota') ? active.title : 'estudo bíblico';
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
          onToast(`${res.tags.length} etiqueta(s) sugerida(s) pelo Google Cloud Natural Language.`);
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

    containerEl.querySelector('#ena-delete-note')?.addEventListener('click', async () => {
      const active = getActiveNote();
      if (!active) return;
      if (!window.confirm(`Excluir permanentemente a nota "${active.title || 'Sem título'}"?`)) return;

      // 1. Cancela qualquer auto-save agendado para evitar regravação
      if (saveTimer) {
        window.clearTimeout(saveTimer);
        saveTimer = null;
      }

      // 2. Remove da lista em memória e do localStorage
      const deletedId = active.id;
      notes = notes.filter((n) => n.id !== deletedId);
      if (getOpenNoteId() === deletedId) setOpenNoteId('');
      saveLocalNotes(notes);

      // 3. Remove definitivamente do IndexedDB compartilhado com Bíblia e Exegese
      suppressNextSync = true;
      try {
        await deleteExegesisNote(deletedId);
      } catch (err) {
        // ignora se era apenas rascunho não gravado
      } finally {
        suppressNextSync = false;
      }

      if (!notes.length) {
        notes.push(createBlankNoteObject('Nova Nota', true));
      }
      activeNoteId = notes[0].id;
      onStateChange({ activeNoteId, activeNoteTitle: notes[0].title });
      onNotesUpdated();
      render();
      onToast('Nota excluída permanentemente.');
    });
  }

  const unsubAnnotations = onExegesisAnnotationsChanged((detail) => {
    if (destroyed || suppressNextSync) return;
    if (detail && detail.kind === 'notes') {
      loadAllNotes().then(() => { if (!destroyed) render(); });
    }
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
      const fresh = createBlankNoteObject('Nova Nota', true);
      notes.unshift(fresh);
      activeNoteId = fresh.id;
      render();
    },
    toggleNotesList() {
      sidebarOpen = !sidebarOpen;
      render();
    },
    getTopbarInfo() {
      const cur = getActiveNote();
      return {
        noteTitle: (cur && cur.title) || 'Notas',
        totalNotes: notes.filter((n) => !n.isUnsavedDraft).length
      };
    },
    destroy() {
      destroyed = true;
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

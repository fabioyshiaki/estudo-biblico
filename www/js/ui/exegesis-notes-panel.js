/**
 * Sistema de Notas Multi-Âncora + 8º Selo Magenta Editorial + Painel de Anotações da Exegese (v1).
 * - 100% isolado dentro da área Exegese (usa `exegesis-annotations-store.js`).
 * - Gera o 8º selo no final do versículo (`.verse-note-btn`) no padrão exato dos 7 selos
 *   oficiais, com cor exclusiva Magenta Editorial.
 * - Uma mesma nota pode ser vinculada simultaneamente a: versículo, intervalo de versículos,
 *   porção exata de versículo, capítulo inteiro, livro inteiro, termo de dicionário, código
 *   Strong/Lema, qualquer palavra/trecho no texto, seção de comentário, livro/página/capítulo
 *   da Biblioteca e outra nota (`Nota ↔ Nota`).
 */

import { getBookName, formatReference } from '../core/canon.js';
import {
  NOTE_ANCHOR_TYPES,
  listAllExegesisNotes,
  listAllExegesisMarks,
  saveExegesisNote,
  deleteExegesisNote,
  deleteExegesisMark,
  getNotesForBibleChapter,
  getNotesForContext,
  exportExegesisAnnotationsSnapshot,
  importExegesisAnnotationsSnapshot
} from '../formats/exegesis-annotations-store.js';
import { getOpenNoteId, setOpenNoteId } from '../formats/verse-user-data.js';
import { claimMenu, registerMenuCloser } from './menu-coordinator.js';

// Cache local do HTML rico das notas (área Notas). Ao excluir pelo
// painel/editor, purgar também daqui e limpar a nota aberta — senão
// ela volta pela lista local ou fica "aberta" sem existir (A5).
const LOCAL_SIMPLE_NOTES_KEY = 'estudo_biblico_exegesis_simple_notes_v1';
function purgeLocalNoteCache(noteId) {
  const id = String(noteId || '').trim();
  if (!id) return;
  try {
    const raw = window.localStorage.getItem(LOCAL_SIMPLE_NOTES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      window.localStorage.setItem(
        LOCAL_SIMPLE_NOTES_KEY,
        JSON.stringify(parsed.filter((n) => n && n.id !== id))
      );
    }
  } catch (err) { /* cache local é só espelho; o banco já excluiu */ }
  if (getOpenNoteId() === id) setOpenNoteId('');
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeSearch(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function formatDateShort(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch (err) {
    return '';
  }
}

/**
 * Gera o rótulo legível de qualquer âncora de nota.
 */
export function formatAnchorBadgeLabel(anchor) {
  if (!anchor || typeof anchor !== 'object') return 'Vínculo';
  if (anchor.label) return anchor.label;

  const bName = anchor.book > 0 ? getBookName(anchor.book) : '';
  switch (anchor.type) {
    case 'verse':
      return anchor.book > 0 ? formatReference(anchor.book, anchor.chapter || 1, anchor.verse || 1) : 'Versículo';
    case 'verse_range': {
      if (anchor.book <= 0) return 'Intervalo';
      const v1 = anchor.verse || 1;
      const v2 = Math.max(v1, anchor.verseEnd || v1);
      return `${bName} ${anchor.chapter || 1}:${v1}-${v2}`;
    }
    case 'verse_portion': {
      const ref = anchor.book > 0 ? formatReference(anchor.book, anchor.chapter || 1, anchor.verse || 1) : 'Porção';
      const snip = anchor.quote ? ` "${anchor.quote.slice(0, 24)}${anchor.quote.length > 24 ? '…' : ''}"` : '';
      return `${ref}${snip}`;
    }
    case 'chapter':
      return anchor.book > 0 ? `${bName} ${anchor.chapter || 1} (Capítulo)` : 'Capítulo';
    case 'book':
      return bName ? `${bName} (Livro)` : 'Livro';
    case 'dictionary_term':
      return `Dic: ${anchor.word || 'Termo'}`;
    case 'strong':
      return `Strong: ${anchor.strongCode || anchor.word || ''}`;
    case 'word': {
      const q = anchor.word || anchor.quote || 'Palavra';
      return `Trecho: "${q.slice(0, 26)}${q.length > 26 ? '…' : ''}"`;
    }
    case 'commentary': {
      const ref = anchor.book > 0 ? formatReference(anchor.book, anchor.chapter || 1, anchor.verse || 1) : '';
      return `Com: ${ref || anchor.moduleLabel || 'Seção'}`;
    }
    case 'library_book': {
      const loc = anchor.pageNumber > 0
        ? ` • pág. ${anchor.pageNumber}`
        : (anchor.chapterIndex >= 0 ? ` • cap. ${anchor.chapterIndex + 1}` : '');
      return `Livro: ${(anchor.bookTitle || 'Biblioteca').slice(0, 28)}${loc}`;
    }
    case 'note_link':
      return `Nota: ${anchor.label || anchor.linkedNoteId || 'Vínculo'}`;
    default:
      return anchor.word || anchor.quote || 'Vínculo';
  }
}

/**
 * Gera o 8º selo no final do versículo (`.verse-note-btn` — Magenta Editorial),
 * seguindo exatamente o padrão dos 7 selos oficiais do aplicativo.
 */
export function buildVerseExegesisNoteBtnHtml(verseNum, notesList) {
  if (!Array.isArray(notesList) || !notesList.length) return '';

  const previewTitles = notesList.slice(0, 3).map((n) => n.title || 'Nota').filter(Boolean);
  const extra = Math.max(0, notesList.length - previewTitles.length);
  const tooltip = `Notas de Exegese: ${previewTitles.join(' • ')}${extra > 0 ? ` (+${extra})` : ''}`;
  const safeTitle = escapeHtml(tooltip);
  const countBadge = notesList.length > 1 ? `<span>${notesList.length}</span>` : '';

  return (
    `<button type="button" class="verse-note-btn" data-exg-note-verse="${Number(verseNum)}" title="${safeTitle}" aria-label="${safeTitle}">` +
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="M5 3h10l4 4v14H5V3zm9 1.5V8h3.5L14 4.5zM8 11v1.8h8V11H8zm0 4v1.8h6V15H8z"/>' +
      '</svg>' +
      countBadge +
    '</button>'
  );
}

/**
 * Converte uma seleção feita na réplica da Exegese em uma âncora pronta para o Editor de Notas.
 */
export function buildAnchorFromSelection(sel) {
  if (!sel) return null;
  const rk = String(sel.resourceKind || 'bible');
  const q = String(sel.quote || '').trim();

  if (rk === 'bible' && sel.book > 0) {
    const ref = formatReference(sel.book, sel.chapter || 1, sel.verse || 1);
    const shortQ = q.length > 26 ? `${q.slice(0, 24).trim()}…` : q;
    return {
      type: 'verse_portion',
      label: `${ref} — "${shortQ}"`,
      resourceKind: 'bible',
      modulePath: sel.modulePath || '',
      moduleLabel: sel.moduleLabel || '',
      book: sel.book,
      chapter: sel.chapter || 1,
      verse: sel.verse || 1,
      startOffset: sel.startOffset || 0,
      endOffset: sel.endOffset || 0,
      quote: q,
      word: q.length <= 40 ? q : ''
    };
  }

  if (rk === 'dictionary') {
    const term = sel.entryWord || q.slice(0, 40);
    return {
      type: 'dictionary_term',
      label: `Dic: ${term}${q && q !== term ? ` ("${q.slice(0, 20)}")` : ''}`,
      resourceKind: 'dictionary',
      modulePath: sel.modulePath || '',
      moduleLabel: sel.moduleLabel || '',
      word: term,
      quote: q
    };
  }

  if (rk === 'commentary') {
    const ref = sel.book > 0 ? formatReference(sel.book, sel.chapter || 1, sel.verse || 1) : '';
    return {
      type: 'commentary',
      label: `Com: ${ref || sel.moduleLabel || 'Comentário'}${q ? ` ("${q.slice(0, 20)}")` : ''}`,
      resourceKind: 'commentary',
      modulePath: sel.modulePath || '',
      moduleLabel: sel.moduleLabel || '',
      book: sel.book || 0,
      chapter: sel.chapter || 0,
      verse: sel.verse || 0,
      quote: q
    };
  }

  if (rk === 'library_pdf' || rk === 'library_epub') {
    const loc = sel.pageNumber > 0
      ? `pág. ${sel.pageNumber}`
      : (sel.chapterIndex >= 0 ? `cap. ${sel.chapterIndex + 1}` : '');
    return {
      type: 'library_book',
      label: `${(sel.moduleLabel || 'Biblioteca').slice(0, 26)}${loc ? ` • ${loc}` : ''}`,
      resourceKind: rk,
      modulePath: sel.modulePath || '',
      moduleLabel: sel.moduleLabel || '',
      bookPath: sel.modulePath || '',
      bookTitle: sel.moduleLabel || '',
      pageNumber: sel.pageNumber || 0,
      chapterIndex: sel.chapterIndex ?? -1,
      quote: q
    };
  }

  return {
    type: 'word',
    label: `Trecho: "${q.slice(0, 26)}"`,
    resourceKind: rk,
    modulePath: sel.modulePath || '',
    moduleLabel: sel.moduleLabel || '',
    word: q.slice(0, 60),
    quote: q
  };
}

// ============================================================================
// EDITOR MODAL DE NOTA MULTI-ÂNCORA
// ============================================================================

let activeNoteEditorClose = null;
let activeNoteEditorBackdrop = null;
// Folha do editor de nota no coordenador: abrir fecha menus, menu
// novo fecha a folha e o Voltar do Android fecha a folha antes de
// voltar de tela (antes ela escapava dos três).
registerMenuCloser('exegesis-note-editor', () => {
  if (typeof activeNoteEditorClose === 'function') activeNoteEditorClose();
}, () => activeNoteEditorBackdrop);
let noteEditorOpenSeq = 0;

export async function openExegesisNoteEditor({
  note = null,
  initialAnchor = null,
  contextHints = {},
  onSaved = () => {},
  onDeleted = () => {},
  onNavigateAnchor = null,
  onToast = () => {}
} = {}) {
  if (typeof activeNoteEditorClose === 'function') {
    try { activeNoteEditorClose(); } catch (err) { /* noop */ }
    activeNoteEditorClose = null;
  }
  // Trava de reentrância: duas aberturas durante o await abaixo não
  // podem montar dois modais (o 2.º vazava o listener de keydown).
  const openSeq = ++noteEditorOpenSeq;

  const allNotes = await listAllExegesisNotes().catch(() => []);
  if (openSeq !== noteEditorOpenSeq) return;
  const editing = note && note.id ? note : null;

  const draft = {
    id: editing ? editing.id : '',
    title: editing ? (editing.title || '') : (initialAnchor && initialAnchor.label ? `Nota — ${initialAnchor.label}` : ''),
    body: editing ? (editing.body || '') : (initialAnchor && initialAnchor.quote ? `> "${initialAnchor.quote}"\n\n` : ''),
    tags: editing && Array.isArray(editing.tags) ? editing.tags.join('; ') : '',
    anchors: editing && Array.isArray(editing.anchors)
      ? editing.anchors.map((a) => ({ ...a }))
      : (initialAnchor ? [{ ...initialAnchor }] : [])
  };

  let addType = 'verse';
  let showAddForm = !draft.anchors.length;

  const ctxBook = Number(contextHints.book) || 1;
  const ctxChap = Number(contextHints.chapter) || 1;
  const ctxVerse = Number(contextHints.verse) || 1;
  const ctxDictWord = String(contextHints.dictWord || '').trim();
  const ctxLibBook = contextHints.libraryBook || null;

  const backdrop = document.createElement('div');
  backdrop.className = 'exg-note-backdrop';
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', editing ? 'Editar Nota de Estudo' : 'Nova Nota de Estudo');

  claimMenu('exegesis-note-editor');
  document.body.appendChild(backdrop);
  activeNoteEditorBackdrop = backdrop;

  function closeEditor() {
    window.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
    if (activeNoteEditorClose === closeEditor) activeNoteEditorClose = null;
    if (activeNoteEditorBackdrop === backdrop) activeNoteEditorBackdrop = null;
  }

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') closeEditor();
  };
  window.addEventListener('keydown', onKeyDown);
  activeNoteEditorClose = closeEditor;

  function buildBooksOptionsHtml(selectedBook) {
    const opts = [];
    // 66 protocanônicos + 7 deuterocanônicos principais (67–73).
    for (const b of [...Array.from({ length: 66 }, (_, i) => i + 1), 67, 68, 69, 70, 71, 72, 73]) {
      opts.push(`<option value="${b}"${b === selectedBook ? ' selected' : ''}>${escapeHtml(getBookName(b))}</option>`);
    }
    return opts.join('');
  }

  function buildAddAnchorFieldsHtml() {
    if (addType === 'verse' || addType === 'verse_range' || addType === 'verse_portion' || addType === 'chapter' || addType === 'book' || addType === 'commentary') {
      return `
        <div class="exg-anc-grid">
          <select class="exg-inp" id="exg-anc-book">${buildBooksOptionsHtml(ctxBook)}</select>
          ${addType !== 'book' ? `<input type="number" min="1" max="150" class="exg-inp" id="exg-anc-chap" value="${ctxChap}" placeholder="Cap." />` : ''}
          ${(addType === 'verse' || addType === 'verse_range' || addType === 'verse_portion' || addType === 'commentary')
            ? `<input type="number" min="1" max="176" class="exg-inp" id="exg-anc-v1" value="${ctxVerse}" placeholder="Vers." />`
            : ''}
          ${addType === 'verse_range'
            ? `<input type="number" min="1" max="176" class="exg-inp" id="exg-anc-v2" value="${ctxVerse + 1}" placeholder="Até vers." />`
            : ''}
        </div>
        ${addType === 'verse_portion' ? '<input type="text" class="exg-inp" id="exg-anc-quote" placeholder="Trecho ou palavras exatas do versículo..." />' : ''}
      `;
    }

    if (addType === 'dictionary_term') {
      return `<input type="text" class="exg-inp" id="exg-anc-word" value="${escapeHtml(ctxDictWord)}" placeholder="Termo do dicionário (ex.: 1.103, Ágape, Aliança)..." />`;
    }

    if (addType === 'strong') {
      return '<input type="text" class="exg-inp" id="exg-anc-strong" placeholder="Código Strong ou lema (ex.: G3056, H430, λόγος)..." />';
    }

    if (addType === 'word') {
      return '<input type="text" class="exg-inp" id="exg-anc-word" placeholder="Palavra ou expressão no texto..." />';
    }

    if (addType === 'library_book') {
      const libTitle = ctxLibBook ? (ctxLibBook.title || ctxLibBook.fileName || '') : '';
      const libPage = ctxLibBook ? (Number(ctxLibBook.currentPage) || 1) : 1;
      return `
        <div class="exg-anc-grid">
          <input type="text" class="exg-inp" id="exg-anc-lib-title" value="${escapeHtml(libTitle)}" placeholder="Título do livro da Biblioteca..." style="grid-column:span 2;" />
          <input type="number" min="0" class="exg-inp" id="exg-anc-lib-page" value="${libPage}" placeholder="Página" />
        </div>
      `;
    }

    if (addType === 'note_link') {
      const otherNotes = allNotes.filter((n) => n.id !== draft.id);
      if (!otherNotes.length) {
        return '<div class="exg-mod-sub">Ainda não há outras notas salvas para vincular.</div>';
      }
      return `
        <select class="exg-inp" id="exg-anc-note-id">
          ${otherNotes.map((n) => `<option value="${escapeHtml(n.id)}">${escapeHtml(n.title || 'Nota')}</option>`).join('')}
        </select>
      `;
    }

    return '';
  }

  function render() {
    backdrop.innerHTML = `
      <div class="exg-note-sheet">
        <div class="exg-note-head">
          <h3 class="exg-note-title">${editing ? 'Editar Nota de Estudo' : 'Nova Nota de Estudo'}</h3>
          <button type="button" class="vs-chip-btn" id="exg-ne-close">&times;</button>
        </div>

        <div class="exg-note-body">
          <div class="exg-ne-field">
            <label class="exg-editor-sec-lbl" for="exg-ne-title">Título da Nota</label>
            <input type="text" class="exg-inp" id="exg-ne-title" value="${escapeHtml(draft.title)}" placeholder="Ex.: Silêncio de Jesus diante de Herodes (Lc 23:9)" />
          </div>

          <div class="exg-ne-field">
            <div class="vs-card-head" style="margin-bottom:4px;">
              <span class="exg-editor-sec-lbl" style="margin:0;">Vínculos / Âncoras (${draft.anchors.length})</span>
              <button type="button" class="vs-chip-btn${showAddForm ? ' is-active' : ''}" id="exg-ne-toggle-anc">
                ${showAddForm ? 'Fechar vínculo' : '+ Vincular a outro local'}
              </button>
            </div>

            <div class="exg-anc-chips">
              ${draft.anchors.length
                ? draft.anchors.map((a, idx) => `
                  <span class="exg-anc-chip">
                    <button type="button" class="exg-anc-chip-go" data-ne-go-anc="${idx}" title="Ir para este vínculo no Estudo">${escapeHtml(formatAnchorBadgeLabel(a))}</button>
                    <button type="button" class="exg-anc-chip-rm" data-ne-rm-anc="${idx}" aria-label="Remover vínculo">&times;</button>
                  </span>
                `).join('')
                : '<span class="exg-mod-sub">Nenhum vínculo ainda — adicione versículos, porções, capítulos, livros, dicionários, Strongs ou livros da Biblioteca.</span>'}
            </div>

            ${showAddForm ? `
              <div class="exg-anc-builder">
                <div class="exg-anc-grid">
                  <select class="exg-inp" id="exg-anc-type" style="grid-column:span 2;">
                    ${NOTE_ANCHOR_TYPES.map((t) => `<option value="${t.id}"${addType === t.id ? ' selected' : ''}>${escapeHtml(t.label)}</option>`).join('')}
                  </select>
                  <button type="button" class="vs-chip-btn is-active" id="exg-anc-add-btn">Adicionar vínculo</button>
                </div>
                ${buildAddAnchorFieldsHtml()}
              </div>
            ` : ''}
          </div>

          <div class="exg-ne-field">
            <label class="exg-editor-sec-lbl" for="exg-ne-body">Conteúdo da Nota</label>
            <textarea class="exg-textarea" id="exg-ne-body" rows="8" placeholder="Escreva sua exegese, observações gramaticais, paralelos, citações de comentários ou esboço...">${escapeHtml(draft.body)}</textarea>
          </div>

          <div class="exg-ne-field">
            <label class="exg-editor-sec-lbl" for="exg-ne-tags">Etiquetas / Tags (separadas por ponto e vírgula)</label>
            <input type="text" class="exg-inp" id="exg-ne-tags" value="${escapeHtml(draft.tags)}" placeholder="Ex.: Cristologia; Paixão; Isaías 53; Sermão" />
          </div>
        </div>

        <div class="exg-note-foot">
          ${editing ? '<button type="button" class="vs-chip-btn exg-btn-danger" id="exg-ne-delete">Excluir nota</button>' : '<span></span>'}
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn" id="exg-ne-cancel">Cancelar</button>
            <button type="button" class="vs-chip-btn is-active" id="exg-ne-save">Salvar nota</button>
          </div>
        </div>
      </div>
    `;

    bindEditorEvents();
  }

  function syncTextFieldsFromDom() {
    const tEl = backdrop.querySelector('#exg-ne-title');
    const bEl = backdrop.querySelector('#exg-ne-body');
    const gEl = backdrop.querySelector('#exg-ne-tags');
    if (tEl) draft.title = tEl.value || '';
    if (bEl) draft.body = bEl.value || '';
    if (gEl) draft.tags = gEl.value || '';
  }

  function bindEditorEvents() {
    backdrop.onclick = (ev) => {
      if (ev.target === backdrop) closeEditor();
    };

    backdrop.querySelector('#exg-ne-close')?.addEventListener('click', closeEditor);
    backdrop.querySelector('#exg-ne-cancel')?.addEventListener('click', closeEditor);

    backdrop.querySelector('#exg-ne-toggle-anc')?.addEventListener('click', () => {
      syncTextFieldsFromDom();
      showAddForm = !showAddForm;
      render();
    });

    backdrop.querySelector('#exg-anc-type')?.addEventListener('change', (ev) => {
      syncTextFieldsFromDom();
      addType = ev.target.value || 'verse';
      render();
    });

    backdrop.querySelectorAll('[data-ne-rm-anc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncTextFieldsFromDom();
        const idx = Number(btn.getAttribute('data-ne-rm-anc'));
        if (idx >= 0 && idx < draft.anchors.length) {
          draft.anchors.splice(idx, 1);
          render();
        }
      });
    });

    backdrop.querySelectorAll('[data-ne-go-anc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-ne-go-anc'));
        const anc = draft.anchors[idx];
        if (anc && typeof onNavigateAnchor === 'function') {
          closeEditor();
          onNavigateAnchor(anc);
        }
      });
    });

    backdrop.querySelector('#exg-anc-add-btn')?.addEventListener('click', () => {
      syncTextFieldsFromDom();
      let newAnc = null;

      if (addType === 'verse' || addType === 'verse_range' || addType === 'verse_portion' || addType === 'chapter' || addType === 'book' || addType === 'commentary') {
        const book = Number(backdrop.querySelector('#exg-anc-book')?.value) || ctxBook;
        const chapter = addType === 'book' ? 0 : (Number(backdrop.querySelector('#exg-anc-chap')?.value) || 1);
        const v1 = (addType === 'book' || addType === 'chapter') ? 0 : (Number(backdrop.querySelector('#exg-anc-v1')?.value) || 1);
        const v2 = addType === 'verse_range' ? Math.max(v1, Number(backdrop.querySelector('#exg-anc-v2')?.value) || v1) : 0;
        const quote = addType === 'verse_portion' ? String(backdrop.querySelector('#exg-anc-quote')?.value || '').trim() : '';

        newAnc = {
          type: addType,
          resourceKind: addType === 'commentary' ? 'commentary' : 'bible',
          modulePath: addType === 'commentary' ? String(contextHints.commentaryPath || '') : '',
          moduleLabel: addType === 'commentary' ? String(contextHints.commentaryLabel || '') : '',
          book,
          chapter,
          verse: v1,
          verseEnd: v2,
          quote
        };
        newAnc.label = formatAnchorBadgeLabel(newAnc);
      } else if (addType === 'dictionary_term') {
        const w = String(backdrop.querySelector('#exg-anc-word')?.value || '').trim();
        if (!w) { onToast('Digite o termo do dicionário.'); return; }
        newAnc = {
          type: 'dictionary_term',
          resourceKind: 'dictionary',
          modulePath: String(contextHints.dictPath || ''),
          moduleLabel: String(contextHints.dictLabel || ''),
          word: w,
          label: `Dic: ${w}`
        };
      } else if (addType === 'strong') {
        const rawS = String(backdrop.querySelector('#exg-anc-strong')?.value || '').trim();
        if (!rawS) { onToast('Digite o código Strong ou lema.'); return; }
        newAnc = {
          type: 'strong',
          strongCode: rawS.toUpperCase(),
          word: rawS,
          label: `Strong: ${rawS.toUpperCase()}`
        };
      } else if (addType === 'word') {
        const w = String(backdrop.querySelector('#exg-anc-word')?.value || '').trim();
        if (!w) { onToast('Digite a palavra ou expressão.'); return; }
        newAnc = {
          type: 'word',
          resourceKind: String(contextHints.activeResource || 'bible'),
          book: ctxBook,
          chapter: ctxChap,
          verse: ctxVerse,
          word: w,
          quote: w,
          label: `Palavra: "${w}"`
        };
      } else if (addType === 'library_book') {
        const title = String(backdrop.querySelector('#exg-anc-lib-title')?.value || '').trim();
        const page = Number(backdrop.querySelector('#exg-anc-lib-page')?.value) || 0;
        if (!title) { onToast('Informe o título do livro.'); return; }
        newAnc = {
          type: 'library_book',
          resourceKind: 'library',
          bookPath: ctxLibBook ? String(ctxLibBook.path || '') : '',
          bookTitle: title,
          pageNumber: page,
          label: `${title.slice(0, 26)}${page > 0 ? ` • pág. ${page}` : ''}`
        };
      } else if (addType === 'note_link') {
        const targetId = String(backdrop.querySelector('#exg-anc-note-id')?.value || '').trim();
        const targetNote = allNotes.find((n) => n.id === targetId);
        if (!targetNote) { onToast('Selecione uma nota válida.'); return; }
        newAnc = {
          type: 'note_link',
          linkedNoteId: targetNote.id,
          label: `Nota: ${targetNote.title || 'Nota'}`
        };
      }

      if (newAnc) {
        draft.anchors.push(newAnc);
        showAddForm = false;
        render();
      }
    });

    backdrop.querySelector('#exg-ne-delete')?.addEventListener('click', async () => {
      if (!editing) return;
      if (!window.confirm(`Excluir permanentemente a nota "${editing.title}"?`)) return;
      await deleteExegesisNote(editing.id);
      purgeLocalNoteCache(editing.id);
      closeEditor();
      onDeleted(editing.id);
      onToast('Nota excluída.');
    });

    backdrop.querySelector('#exg-ne-save')?.addEventListener('click', async () => {
      syncTextFieldsFromDom();
      if (!draft.title.trim() && !draft.body.trim()) {
        onToast('Preencha o título ou o texto da nota.');
        return;
      }
      const saved = await saveExegesisNote({
        id: draft.id || undefined,
        title: draft.title.trim() || 'Nota de Estudo',
        body: draft.body,
        tags: draft.tags,
        anchors: draft.anchors
      });
      closeEditor();
      onSaved(saved);
      onToast('Nota salva no Estudo.');
    });
  }

  render();
}

// ============================================================================
// PAINEL LATERAL DE NOTAS & MARCAÇÕES DA EXEGESE
// ============================================================================

export function mountExegesisNotesPanel({
  containerEl,
  getContext = () => ({}),
  onNavigateAnchor = () => {},
  onMarksChanged = () => {},
  onNotesChanged = () => {},
  onClose = () => {},
  onToast = () => {}
} = {}) {
  if (!containerEl) return { refresh() {}, destroy() {} };

  let tab = 'context'; // 'context' | 'all' | 'marks'
  let query = '';
  let anchorFilter = 'all';
  let contextNotes = [];
  let allNotes = [];
  let allMarks = [];
  let destroyed = false;

  async function loadData() {
    if (destroyed) return;
    const ctx = getContext() || {};
    const [notesList, marksList] = await Promise.all([
      listAllExegesisNotes().catch(() => []),
      listAllExegesisMarks().catch(() => [])
    ]);
    if (destroyed) return;
    allNotes = notesList;
    allMarks = marksList;

    if (ctx.activeResource === 'bible' && ctx.book > 0) {
      const chData = await getNotesForBibleChapter(ctx.book, ctx.chapter || 1).catch(() => null);
      const map = new Map();
      if (chData) {
        for (const n of chData.bookNotes) map.set(n.id, n);
        for (const n of chData.chapterNotes) map.set(n.id, n);
        for (const arr of chData.byVerse.values()) {
          for (const n of arr) map.set(n.id, n);
        }
      }
      contextNotes = Array.from(map.values());
    } else {
      contextNotes = await getNotesForContext({
        resourceKind: ctx.activeResource || '',
        modulePath: ctx.modulePath || '',
        book: ctx.book || 0,
        chapter: ctx.chapter || 0,
        verse: ctx.verse || 0,
        word: ctx.dictWord || '',
        bookPath: ctx.libraryBook ? ctx.libraryBook.path : '',
        pageNumber: ctx.libraryBook ? ctx.libraryBook.currentPage : 0,
        chapterIndex: ctx.libraryBook ? ctx.libraryBook.currentChapter : -1
      }).catch(() => []);
    }

    render();
  }

  function buildNotesListHtml(notes) {
    const qNorm = normalizeSearch(query);
    const filtered = notes.filter((n) => {
      if (anchorFilter !== 'all') {
        const hasType = Array.isArray(n.anchors) && n.anchors.some((a) => a && a.type === anchorFilter);
        if (!hasType) return false;
      }
      if (!qNorm) return true;
      const hay = normalizeSearch([
        n.title,
        n.body,
        Array.isArray(n.tags) ? n.tags.join(' ') : '',
        Array.isArray(n.anchors) ? n.anchors.map(formatAnchorBadgeLabel).join(' ') : ''
      ].join(' '));
      return hay.includes(qNorm);
    });

    if (!filtered.length) {
      return '<div class="exg-empty-box">Nenhuma nota encontrada aqui. Toque em "+ Nova Nota" ou selecione um trecho do texto.</div>';
    }

    return filtered.map((n) => `
      <article class="exg-note-card">
        <div class="exg-note-card-head">
          <strong class="exg-note-card-title">${escapeHtml(n.title || 'Nota de Estudo')}</strong>
          <span class="exg-mod-sub">${escapeHtml(formatDateShort(n.updatedAt))}</span>
        </div>
        ${Array.isArray(n.anchors) && n.anchors.length ? `
          <div class="exg-anc-chips">
            ${n.anchors.map((a, idx) => `
              <button type="button" class="exg-anc-chip-btn" data-np-go-note="${escapeHtml(n.id)}" data-np-go-anc="${idx}">
                ${escapeHtml(formatAnchorBadgeLabel(a))}
              </button>
            `).join('')}
          </div>
        ` : ''}
        ${n.body ? `<div class="exg-note-card-body">${escapeHtml(n.body.slice(0, 260))}${n.body.length > 260 ? '…' : ''}</div>` : ''}
        ${Array.isArray(n.tags) && n.tags.length ? `
          <div class="exg-tags-wrap">
            ${n.tags.map((t) => `<span class="exg-cap-tag">${escapeHtml(t)}</span>`).join('')}
          </div>
        ` : ''}
        <div class="exg-note-card-actions">
          <button type="button" class="vs-chip-btn" data-np-edit="${escapeHtml(n.id)}">Editar</button>
          <button type="button" class="vs-chip-btn" data-np-del="${escapeHtml(n.id)}">Excluir</button>
        </div>
      </article>
    `).join('');
  }

  function buildMarksListHtml() {
    const qNorm = normalizeSearch(query);
    const filtered = allMarks.filter((m) => {
      if (!qNorm) return true;
      const hay = normalizeSearch(`${m.quote || ''} ${m.moduleLabel || ''} ${m.entryWord || ''}`);
      return hay.includes(qNorm);
    });

    if (!filtered.length) {
      return '<div class="exg-empty-box">Nenhuma marcação salva ainda. Marque com a caneta em Bíblia, Comentários, Dicionário, Biblioteca ou Estudo (menu ⋮ → Marcações (Caneta)).</div>';
    }

    return filtered.slice(0, 80).map((m) => {
      const refLbl = m.resourceKind === 'bible' && m.book > 0
        ? formatReference(m.book, m.chapter || 1, m.verse || 1)
        : (m.resourceKind === 'dictionary'
            ? `Dic: ${m.entryWord || ''}`
            : (m.resourceKind === 'library_pdf'
                ? `${m.moduleLabel || 'PDF'} • pág. ${m.pageNumber || 1}`
                : (m.moduleLabel || m.resourceKind)));
      const st = m.styles || {};
      const attrs = [
        st.highlightColor ? `data-mk-hl="${st.highlightColor}"` : '',
        st.textColor ? `data-mk-txt="${st.textColor}"` : '',
        st.boxColor ? `data-mk-box="${st.boxColor}" data-mk-box-st="${st.boxStyle || 'solid'}" data-mk-box-s="1" data-mk-box-e="1"` : '',
        st.underlineColor ? `data-mk-und="${st.underlineColor}" data-mk-und-st="${st.underlineStyle || 'solid'}"` : ''
      ].filter(Boolean).join(' ');

      return `
        <article class="exg-note-card">
          <div class="exg-note-card-head">
            <strong class="exg-note-card-title">${escapeHtml(refLbl)}</strong>
            <span class="exg-mod-sub">${escapeHtml(m.moduleLabel || '')}</span>
          </div>
          <div style="margin:4px 0;"><span class="exg-mk" ${attrs}>${escapeHtml((m.quote || '').slice(0, 140))}</span></div>
          <div class="exg-note-card-actions">
            <button type="button" class="vs-chip-btn" data-np-jump-mk="${escapeHtml(m.id)}">Ir ao local</button>
            <button type="button" class="vs-chip-btn" data-np-del-mk="${escapeHtml(m.id)}">Remover</button>
          </div>
        </article>
      `;
    }).join('');
  }

  function render() {
    if (destroyed) return;
    containerEl.innerHTML = `
      <div class="exg-drawer-head">
        <strong style="font-size:14.5px;">Notas &amp; Marcações (Estudo)</strong>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn is-active" id="exg-np-new">+ Nova Nota</button>
          <button type="button" class="vs-chip-btn" id="exg-np-close">&times;</button>
        </div>
      </div>

      <div class="exg-drawer-tabs">
        <button type="button" class="vs-chip-btn${tab === 'context' ? ' is-active' : ''}" data-np-tab="context">Nesta Tela (${contextNotes.length})</button>
        <button type="button" class="vs-chip-btn${tab === 'all' ? ' is-active' : ''}" data-np-tab="all">Todas (${allNotes.length})</button>
        <button type="button" class="vs-chip-btn${tab === 'marks' ? ' is-active' : ''}" data-np-tab="marks">Marcações (${allMarks.length})</button>
      </div>

      <div class="exg-drawer-filters">
        <input type="search" class="exg-inp" id="exg-np-search" value="${escapeHtml(query)}" placeholder="Buscar em notas, tags ou marcações..." autocomplete="off" />
        ${tab !== 'marks' ? `
          <select class="exg-inp" id="exg-np-anc-flt">
            <option value="all">Todos os tipos de vínculo</option>
            ${NOTE_ANCHOR_TYPES.map((t) => `<option value="${t.id}"${anchorFilter === t.id ? ' selected' : ''}>${escapeHtml(t.label)}</option>`).join('')}
          </select>
        ` : ''}
      </div>

      <div class="exg-drawer-list" id="exg-np-list">
        ${tab === 'marks'
          ? buildMarksListHtml()
          : buildNotesListHtml(tab === 'context' ? contextNotes : allNotes)}
      </div>

      <div class="exg-drawer-foot">
        <button type="button" class="vs-chip-btn" id="exg-np-export-md">Exportar .md</button>
      </div>
    `;

    bindPanelEvents();
  }

  function updateListOnly() {
    const listEl = containerEl.querySelector('#exg-np-list');
    if (!listEl) return;
    listEl.innerHTML = tab === 'marks'
      ? buildMarksListHtml()
      : buildNotesListHtml(tab === 'context' ? contextNotes : allNotes);
  }

  function downloadFile(filename, content, mimeType) {
    try {
      const blob = new Blob([content], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      onToast('Não foi possível baixar o arquivo.');
    }
  }

  function bindPanelEvents() {
    containerEl.querySelector('#exg-np-close')?.addEventListener('click', onClose);

    containerEl.querySelector('#exg-np-new')?.addEventListener('click', () => {
      const ctx = getContext() || {};
      let defaultAnchor = null;
      if (ctx.activeResource === 'bible' && ctx.book > 0) {
        defaultAnchor = {
          type: 'verse',
          resourceKind: 'bible',
          book: ctx.book,
          chapter: ctx.chapter || 1,
          verse: ctx.verse || 1,
          label: formatReference(ctx.book, ctx.chapter || 1, ctx.verse || 1)
        };
      } else if (ctx.activeResource === 'dictionary' && ctx.dictWord) {
        defaultAnchor = {
          type: 'dictionary_term',
          resourceKind: 'dictionary',
          modulePath: ctx.dictPath || '',
          moduleLabel: ctx.dictLabel || '',
          word: ctx.dictWord,
          label: `Dic: ${ctx.dictWord}`
        };
      } else if (ctx.activeResource === 'commentary' && ctx.book > 0) {
        defaultAnchor = {
          type: 'commentary',
          resourceKind: 'commentary',
          modulePath: ctx.commentaryPath || '',
          moduleLabel: ctx.commentaryLabel || '',
          book: ctx.book,
          chapter: ctx.chapter || 1,
          verse: ctx.verse || 1,
          label: `Com: ${formatReference(ctx.book, ctx.chapter || 1, ctx.verse || 1)}`
        };
      } else if (ctx.activeResource === 'library' && ctx.libraryBook) {
        const pg = Number(ctx.libraryBook.currentPage) || 0;
        defaultAnchor = {
          type: 'library_book',
          resourceKind: 'library',
          bookPath: ctx.libraryBook.path || '',
          bookTitle: ctx.libraryBook.title || ctx.libraryBook.fileName || '',
          pageNumber: pg,
          label: `${(ctx.libraryBook.title || 'Livro').slice(0, 26)}${pg > 0 ? ` • pág. ${pg}` : ''}`
        };
      }

      openExegesisNoteEditor({
        initialAnchor: defaultAnchor,
        contextHints: ctx,
        onSaved: () => { onNotesChanged(); loadData(); },
        onDeleted: () => { onNotesChanged(); loadData(); },
        onNavigateAnchor,
        onToast
      });
    });

    containerEl.querySelectorAll('[data-np-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        tab = btn.getAttribute('data-np-tab') || 'context';
        render();
      });
    });

    containerEl.querySelector('#exg-np-search')?.addEventListener('input', (ev) => {
      query = ev.target.value || '';
      updateListOnly();
    });

    containerEl.querySelector('#exg-np-anc-flt')?.addEventListener('change', (ev) => {
      anchorFilter = ev.target.value || 'all';
      updateListOnly();
    });

    containerEl.querySelector('#exg-np-list')?.addEventListener('click', async (ev) => {
      const goBtn = ev.target.closest('[data-np-go-note]');
      if (goBtn) {
        const nid = goBtn.getAttribute('data-np-go-note');
        const idx = Number(goBtn.getAttribute('data-np-go-anc'));
        const note = allNotes.find((n) => n.id === nid);
        const anc = note && Array.isArray(note.anchors) ? note.anchors[idx] : null;
        if (anc) onNavigateAnchor(anc);
        return;
      }

      const editBtn = ev.target.closest('[data-np-edit]');
      if (editBtn) {
        const nid = editBtn.getAttribute('data-np-edit');
        const note = allNotes.find((n) => n.id === nid);
        if (note) {
          openExegesisNoteEditor({
            note,
            contextHints: getContext() || {},
            onSaved: () => { onNotesChanged(); loadData(); },
            onDeleted: () => { onNotesChanged(); loadData(); },
            onNavigateAnchor,
            onToast
          });
        }
        return;
      }

      const delBtn = ev.target.closest('[data-np-del]');
      if (delBtn) {
        const nid = delBtn.getAttribute('data-np-del');
        const delNote = allNotes.find((n) => n.id === nid);
        if (!window.confirm(`Excluir permanentemente a nota "${(delNote && delNote.title) || 'Sem título'}"?`)) return;
        await deleteExegesisNote(nid);
        purgeLocalNoteCache(nid);
        onNotesChanged();
        await loadData();
        onToast('Nota excluída.');
        return;
      }

      const jumpMk = ev.target.closest('[data-np-jump-mk]');
      if (jumpMk) {
        const mid = jumpMk.getAttribute('data-np-jump-mk');
        const mk = allMarks.find((m) => m.id === mid);
        if (!mk) return;
        if (mk.resourceKind === 'bible' && mk.book > 0) {
          onNavigateAnchor({ type: 'verse', resourceKind: 'bible', modulePath: mk.modulePath, book: mk.book, chapter: mk.chapter, verse: mk.verse });
        } else if (mk.resourceKind === 'commentary') {
          onNavigateAnchor({ type: 'commentary', resourceKind: 'commentary', modulePath: mk.modulePath, book: mk.book, chapter: mk.chapter, verse: mk.verse });
        } else if (mk.resourceKind === 'dictionary') {
          onNavigateAnchor({ type: 'dictionary_term', resourceKind: 'dictionary', modulePath: mk.modulePath, word: mk.entryWord });
        } else if (mk.resourceKind === 'library_pdf' || mk.resourceKind === 'library_epub') {
          onNavigateAnchor({ type: 'library_book', resourceKind: mk.resourceKind, bookPath: mk.modulePath, bookTitle: mk.moduleLabel, pageNumber: mk.pageNumber, chapterIndex: mk.chapterIndex });
        }
        return;
      }

      const delMk = ev.target.closest('[data-np-del-mk]');
      if (delMk) {
        const mid = delMk.getAttribute('data-np-del-mk');
        const mk = allMarks.find((m) => m.id === mid);
        await deleteExegesisMark(mid);
        onMarksChanged(mk ? mk.targetKey : '');
        await loadData();
        onToast('Marcação removida.');
      }
    });

    containerEl.querySelector('#exg-np-export-md')?.addEventListener('click', () => {
      const md = [
        '# Notas de Exegese — Estudo Bíblico Digital',
        '',
        ...allNotes.map((n) => [
          `## ${n.title || 'Nota de Estudo'}`,
          Array.isArray(n.anchors) && n.anchors.length
            ? `**Vínculos:** ${n.anchors.map(formatAnchorBadgeLabel).join(' | ')}`
            : '',
          Array.isArray(n.tags) && n.tags.length ? `**Tags:** ${n.tags.join(', ')}` : '',
          '',
          n.body || '',
          '\n---'
        ].filter(Boolean).join('\n'))
      ].join('\n');
      downloadFile(`notas-exegese-${new Date().toISOString().slice(0, 10)}.md`, md, 'text/markdown;charset=utf-8');
      onToast('Notas exportadas em Markdown (.md).');
    });



  }

  loadData();

  return {
    refresh: loadData,
    destroy() {
      destroyed = true;
      containerEl.innerHTML = '';
    }
  };
}

// FIM exegesis-notes-panel.js

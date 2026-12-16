/**
 * Diálogo de Inserção de Informações da Bíblia, Comentários e Dicionários (v1.0).
 * Compartilhado pelas aplicações "Notas" e "Estudo" dentro da Exegese.
 * Permite escolher o módulo, navegar até a passagem ou verbete, pré-visualizar e
 * inserir no documento (em texto simples ou HTML formatado).
 */

import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import { nativeBridge } from '../bridge/native-bridge.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import { myswordCommentaryAdapter } from '../formats/mysword-commentary.js';
import { myswordDictionaryAdapter } from '../formats/mysword-dictionary.js';
import { loadBooksForBible, loadChaptersForBible } from './reader-view.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stripHtmlToPlain(rawHtml) {
  if (!rawHtml) return '';
  const tpl = document.createElement('template');
  tpl.innerHTML = String(rawHtml);
  tpl.content.querySelectorAll('.v-fn-btn, sup, script, style, .verse-study-tray').forEach((n) => n.remove());
  return String(tpl.content.textContent || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function getModLabel(mod, area, fallback = '') {
  if (!mod) return fallback;
  const sortBy = store.getAreaModuleDisplay(area);
  return sortBy === 'title'
    ? (mod.title || mod.abbr || mod.fileName || fallback)
    : (mod.abbr || mod.title || mod.fileName || fallback);
}

function isInternalDict(mod) {
  return Boolean(mod && (mod.isInternalDictionary || mod.resourceKind !== 'dictionary'));
}

function extractRows(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.rows)) return res.rows;
  if (res && Array.isArray(res.results)) return res.results;
  return [];
}

function ensureInsertDialogStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('exg-res-insert-styles')) return;
  const st = document.createElement('style');
  st.id = 'exg-res-insert-styles';
  st.textContent = `
    .eri-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1620;
      background: rgba(12, 16, 22, 0.56);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 12px;
      box-sizing: border-box;
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .eri-sheet {
      width: min(640px, 100%);
      max-height: min(86dvh, 720px);
      display: flex;
      flex-direction: column;
      border-radius: 14px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-main);
      box-shadow: 0 22px 54px rgba(0, 0, 0, 0.34);
      overflow: hidden;
    }
    .eri-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 11px 14px;
      border-bottom: 1px solid var(--border);
      background: var(--bg-app);
      flex-shrink: 0;
    }
    .eri-title {
      margin: 0;
      font-size: 15px;
      font-weight: 700;
    }
    .eri-tabs {
      display: flex;
      gap: 6px;
      padding: 8px 12px;
      border-bottom: 1px solid var(--border);
      background: var(--bg-surface);
      flex-shrink: 0;
    }
    .eri-tab {
      flex: 1;
      min-height: 34px;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-family: inherit;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
    }
    .eri-tab.is-active {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--accent-text, #fff);
    }
    .eri-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .eri-row {
      display: flex;
      align-items: center;
      gap: 7px;
      flex-wrap: wrap;
    }
    .eri-select,
    .eri-input {
      min-height: 35px;
      padding: 4px 10px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-family: inherit;
      font-size: 13px;
      box-sizing: border-box;
    }
    .eri-select--grow,
    .eri-input--grow {
      flex: 1 1 160px;
      min-width: 120px;
    }
    .eri-btn {
      min-height: 34px;
      padding: 0 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-family: inherit;
      font-size: 12.8px;
      font-weight: 700;
      cursor: pointer;
    }
    .eri-btn--primary {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--accent-text, #fff);
    }
    .eri-preview {
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      padding: 10px 12px;
      max-height: 260px;
      overflow-y: auto;
      font-size: 13.4px;
      line-height: 1.55;
      color: var(--text-main);
    }
    .eri-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: 185px;
      overflow-y: auto;
    }
    .eri-list-item {
      width: 100%;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      text-align: left;
      cursor: pointer;
      font-family: inherit;
      font-size: 13px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .eri-list-item.is-active {
      border-color: var(--accent);
      background: var(--accent-soft);
      color: var(--accent);
      font-weight: 700;
    }
    .eri-foot {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      padding: 10px 14px;
      border-top: 1px solid var(--border);
      background: var(--bg-app);
      flex-shrink: 0;
    }
  `;
  document.head.appendChild(st);
}

/**
 * Abre o seletor de inserção de Bíblia, Comentário ou Dicionário.
 * Callback `onInsert({ kind, title, sourceLabel, plainText, htmlBlock })`.
 */
export function openResourceInsertDialog({
  initialKind = 'bible', // 'bible' | 'commentary' | 'dictionary'
  initialLocation = null,
  onInsert = () => {}
} = {}) {
  ensureInsertDialogStyles();

  const globalSt = store.getState();
  const bibles = store.getBibles();
  const commentaries = store.getCommentaries();
  const dictionaries = store.getDictionaries();

  const activeBible = store.getActiveBible() || bibles[0] || null;
  const activeCmt = store.getActiveCommentary() || commentaries[0] || null;
  const activeDict = store.getActiveDictionary() || dictionaries[0] || null;

  const state = {
    kind: ['bible', 'commentary', 'dictionary'].includes(initialKind) ? initialKind : 'bible',
    book: Number(initialLocation && initialLocation.book) || Number(globalSt.book) || 1,
    chapter: Number(initialLocation && initialLocation.chapter) || Number(globalSt.chapter) || 1,
    verseStart: Number(initialLocation && initialLocation.verse) || Number(globalSt.verse) || 1,
    verseEnd: Number(initialLocation && initialLocation.verse) || Number(globalSt.verse) || 1,
    biblePath: activeBible ? activeBible.path : '',
    cmtPath: activeCmt ? activeCmt.path : '',
    dictPath: activeDict ? activeDict.path : '',
    dictQuery: '',
    dictHits: [],
    selectedDictWord: '',
    bibleBooks: [],
    bibleChapters: [],
    bibleVerses: [],
    cmtEntries: [],
    selectedCmtIdx: 0,
    dictEntry: null,
    loading: false,
    readyPayload: null
  };

  let closed = false;
  let loadSeq = 0;

  const backdrop = document.createElement('div');
  backdrop.className = 'eri-backdrop';
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Inserir da Bíblia, Comentário ou Dicionário');

  backdrop.innerHTML = `
    <div class="eri-sheet">
      <div class="eri-head">
        <h3 class="eri-title">Inserir recurso bíblico</h3>
        <button type="button" class="eri-btn" id="eri-close" aria-label="Fechar">&times;</button>
      </div>
      <div class="eri-tabs" id="eri-tabs">
        <button type="button" class="eri-tab" data-eri-kind="bible">Bíblia</button>
        <button type="button" class="eri-tab" data-eri-kind="commentary">Comentário</button>
        <button type="button" class="eri-tab" data-eri-kind="dictionary">Dicionário</button>
      </div>
      <div class="eri-body" id="eri-body"></div>
      <div class="eri-foot">
        <button type="button" class="eri-btn" id="eri-cancel">Cancelar</button>
        <button type="button" class="eri-btn eri-btn--primary" id="eri-confirm" disabled>Inserir no texto</button>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const bodyEl = backdrop.querySelector('#eri-body');
  const confirmBtn = backdrop.querySelector('#eri-confirm');

  function close() {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
  }

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') close();
  };
  window.addEventListener('keydown', onKeyDown);

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) close();
  });
  backdrop.querySelector('#eri-close')?.addEventListener('click', close);
  backdrop.querySelector('#eri-cancel')?.addEventListener('click', close);

  confirmBtn?.addEventListener('click', () => {
    if (!state.readyPayload) return;
    const payload = { ...state.readyPayload };
    close();
    onInsert(payload);
  });

  function syncTabsAndConfirm() {
    backdrop.querySelectorAll('[data-eri-kind]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-eri-kind') === state.kind);
    });
    if (confirmBtn) {
      confirmBtn.disabled = !state.readyPayload;
    }
  }

  function buildBiblePayload() {
    const mod = bibles.find((m) => m.path === state.biblePath) || activeBible;
    const modLabel = getModLabel(mod, 'bible', 'Bíblia');
    const vStart = Math.min(state.verseStart, state.verseEnd);
    const vEnd = Math.max(state.verseStart, state.verseEnd);
    const picked = state.bibleVerses.filter((v) => v.verse >= vStart && v.verse <= vEnd);
    if (!picked.length) return null;

    const refTitle = vEnd > vStart
      ? `${formatReference(state.book, state.chapter, vStart)}–${vEnd}`
      : formatReference(state.book, state.chapter, vStart);

    const linesPlain = picked.map((v) => {
      const txt = stripHtmlToPlain(v.html);
      return picked.length > 1 ? `${v.verse} ${txt}` : txt;
    });
    const plainBody = linesPlain.join(' ');
    const plainText = `${refTitle} (${modLabel})\n"${plainBody}"`;
    const htmlBlock =
      `<blockquote style="margin:10px 0;padding:8px 12px;border-left:3.5px solid var(--accent, #274c77);background:var(--bg-app, #f5f1e8);border-radius:6px;">` +
        `<div style="font-weight:700;font-size:0.92em;margin-bottom:4px;">${escapeHtml(refTitle)} (${escapeHtml(modLabel)})</div>` +
        `<div>${escapeHtml(plainBody)}</div>` +
      '</blockquote><p><br></p>';

    return {
      kind: 'bible',
      title: refTitle,
      sourceLabel: modLabel,
      plainText,
      htmlBlock
    };
  }

  function buildCommentaryPayload() {
    const mod = commentaries.find((m) => m.path === state.cmtPath) || activeCmt;
    const modLabel = getModLabel(mod, 'commentary', 'Comentário');
    const entry = state.cmtEntries[state.selectedCmtIdx] || state.cmtEntries[0] || null;
    if (!entry) return null;

    const refTitle = entry.label || formatReference(state.book, state.chapter, state.verseStart);
    const plainBody = stripHtmlToPlain(entry.html || entry.raw || '');
    if (!plainBody) return null;

    const plainText = `[Comentário: ${modLabel} — ${refTitle}]\n${plainBody}`;
    const htmlBlock =
      `<blockquote style="margin:10px 0;padding:8px 12px;border-left:3.5px solid #0f766e;background:var(--bg-app, #f5f1e8);border-radius:6px;">` +
        `<div style="font-weight:700;font-size:0.92em;margin-bottom:4px;">Comentário: ${escapeHtml(modLabel)} — ${escapeHtml(refTitle)}</div>` +
        `<div>${escapeHtml(plainBody).replace(/\n/g, '<br>')}</div>` +
      '</blockquote><p><br></p>';

    return {
      kind: 'commentary',
      title: refTitle,
      sourceLabel: modLabel,
      plainText,
      htmlBlock
    };
  }

  function buildDictionaryPayload() {
    const mod = dictionaries.find((m) => m.path === state.dictPath) || activeDict;
    const modLabel = getModLabel(mod, 'dictionary', 'Dicionário');
    const entry = state.dictEntry;
    if (!entry) return null;

    const word = entry.word || state.selectedDictWord || 'Verbete';
    const plainBody = stripHtmlToPlain(entry.html || '');
    if (!plainBody) return null;

    const plainText = `[Dicionário: ${modLabel} — ${word}]\n${plainBody}`;
    const htmlBlock =
      `<blockquote style="margin:10px 0;padding:8px 12px;border-left:3.5px solid #7c3aed;background:var(--bg-app, #f5f1e8);border-radius:6px;">` +
        `<div style="font-weight:700;font-size:0.92em;margin-bottom:4px;">Dicionário: ${escapeHtml(modLabel)} — ${escapeHtml(word)}</div>` +
        `<div>${escapeHtml(plainBody).replace(/\n/g, '<br>')}</div>` +
      '</blockquote><p><br></p>';

    return {
      kind: 'dictionary',
      title: word,
      sourceLabel: modLabel,
      plainText,
      htmlBlock
    };
  }

  async function loadBibleData() {
    const seq = ++loadSeq;
    const mod = bibles.find((m) => m.path === state.biblePath) || activeBible;
    state.readyPayload = null;
    if (!mod) {
      renderBody();
      return;
    }
    state.loading = true;
    renderBody();
    try {
      const books = await loadBooksForBible(mod);
      if (closed || seq !== loadSeq) return;
      state.bibleBooks = books;
      if (books.length && !books.includes(state.book)) state.book = books[0];

      const chaps = await loadChaptersForBible(mod, state.book);
      if (closed || seq !== loadSeq) return;
      state.bibleChapters = chaps;
      if (chaps.length && !chaps.includes(state.chapter)) state.chapter = chaps[0];

      const adapter = getAdapterForModule(mod);
      const verses = adapter
        ? await adapter.getChapterVerses(mod.path, state.book, state.chapter, {
            showStrongs: false,
            showMorph: false,
            showLemma: false,
            showTranslit: false,
            showGloss: false,
            showLexCodes: false,
            showFootnotes: false
          })
        : [];
      if (closed || seq !== loadSeq) return;

      state.bibleVerses = Array.isArray(verses) ? verses : [];
      if (state.bibleVerses.length) {
        const nums = state.bibleVerses.map((v) => v.verse);
        if (!nums.includes(state.verseStart)) state.verseStart = nums[0];
        if (!nums.includes(state.verseEnd) || state.verseEnd < state.verseStart) {
          state.verseEnd = state.verseStart;
        }
      }
      state.readyPayload = buildBiblePayload();
    } finally {
      if (!closed && seq === loadSeq) {
        state.loading = false;
        renderBody();
      }
    }
  }

  async function loadCommentaryData() {
    const seq = ++loadSeq;
    const mod = commentaries.find((m) => m.path === state.cmtPath) || activeCmt;
    state.readyPayload = null;
    if (!mod) {
      renderBody();
      return;
    }
    state.loading = true;
    renderBody();
    try {
      if (!state.bibleBooks.length && activeBible) {
        state.bibleBooks = await loadBooksForBible(activeBible).catch(() => []);
      }
      if (!state.bibleBooks.length) {
        state.bibleBooks = await myswordCommentaryAdapter.getAvailableBooks(mod.path).catch(() => []);
      }
      if (activeBible) {
        state.bibleChapters = await loadChaptersForBible(activeBible, state.book).catch(() => []);
      }
      if (!state.bibleChapters.length) {
        state.bibleChapters = await myswordCommentaryAdapter.getChaptersForBook(mod.path, state.book).catch(() => []);
      }

      const entries = await myswordCommentaryAdapter.getEntriesForPassage(
        mod.path,
        state.book,
        state.chapter,
        state.verseStart
      ).catch(() => []);
      if (closed || seq !== loadSeq) return;

      state.cmtEntries = Array.isArray(entries) ? entries : [];
      state.selectedCmtIdx = 0;
      state.readyPayload = buildCommentaryPayload();
    } finally {
      if (!closed && seq === loadSeq) {
        state.loading = false;
        renderBody();
      }
    }
  }

  async function searchDictHits() {
    const seq = ++loadSeq;
    const mod = dictionaries.find((m) => m.path === state.dictPath) || activeDict;
    if (!mod) {
      state.dictHits = [];
      state.dictEntry = null;
      state.readyPayload = null;
      renderBody();
      return;
    }

    state.loading = true;
    renderBody();

    try {
      const q = String(state.dictQuery || '').trim();
      let words = [];
      if (isInternalDict(mod)) {
        const up = q.toUpperCase();
        const sql = q
          ? 'SELECT word FROM dictionary WHERE UPPER(TRIM(word)) LIKE ? ORDER BY CASE WHEN UPPER(TRIM(word)) LIKE ? THEN 0 ELSE 1 END, LENGTH(word) ASC LIMIT 40'
          : 'SELECT word FROM dictionary ORDER BY UPPER(TRIM(word)) ASC LIMIT 40';
        const rows = extractRows(await nativeBridge.queryModule(mod.path, sql, q ? [`%${up}%`, `${up}%`] : []));
        words = rows.map((r) => String(r.word || r.WORD || '').trim()).filter(Boolean);
      } else {
        const res = await myswordDictionaryAdapter.searchEntries(mod.path, q || 'a', { limit: 40 }).catch(() => []);
        words = (Array.isArray(res) ? res : [])
          .map((it) => (typeof it === 'string' ? it : String((it && it.word) || '')).trim())
          .filter(Boolean);
      }
      if (closed || seq !== loadSeq) return;
      state.dictHits = words;
      if (words.length && !words.includes(state.selectedDictWord)) {
        await loadSingleDictEntry(words[0], seq);
        return;
      }
      if (!words.length) {
        state.dictEntry = null;
        state.readyPayload = null;
      }
    } finally {
      if (!closed && seq === loadSeq) {
        state.loading = false;
        renderBody();
      }
    }
  }

  async function loadSingleDictEntry(word, parentSeq = 0) {
    const seq = parentSeq || ++loadSeq;
    const mod = dictionaries.find((m) => m.path === state.dictPath) || activeDict;
    if (!mod || !word) return;
    state.selectedDictWord = word;
    state.loading = true;
    renderBody();

    try {
      let entry = null;
      if (isInternalDict(mod)) {
        const rows = extractRows(await nativeBridge.queryModule(
          mod.path,
          'SELECT word, data FROM dictionary WHERE UPPER(TRIM(word)) = ? LIMIT 1',
          [word.toUpperCase()]
        ));
        if (rows.length) {
          entry = {
            word: String(rows[0].word || rows[0].WORD || word).trim(),
            html: String(rows[0].data || rows[0].DATA || '').trim()
          };
        }
      } else {
        entry = await myswordDictionaryAdapter.getEntry(mod.path, word).catch(() => null);
      }
      if (closed || seq !== loadSeq) return;
      state.dictEntry = entry;
      state.readyPayload = buildDictionaryPayload();
    } finally {
      if (!closed && seq === loadSeq) {
        state.loading = false;
        renderBody();
      }
    }
  }

  function renderBody() {
    if (closed || !bodyEl) return;
    syncTabsAndConfirm();

    if (state.kind === 'bible') {
      if (!bibles.length) {
        bodyEl.innerHTML = '<div class="eri-preview">Nenhuma Bíblia instalada em Configurações → Fontes.</div>';
        return;
      }
      const booksList = state.bibleBooks.length ? state.bibleBooks : [state.book];
      const chapsList = state.bibleChapters.length ? state.bibleChapters : [state.chapter];
      const vNums = state.bibleVerses.length ? state.bibleVerses.map((v) => v.verse) : [state.verseStart];

      bodyEl.innerHTML = `
        <div class="eri-row">
          <select class="eri-select eri-select--grow" id="eri-b-mod">
            ${bibles.map((m) => `<option value="${escapeHtml(m.path)}"${m.path === state.biblePath ? ' selected' : ''}>${escapeHtml(getModLabel(m, 'bible', 'Bíblia'))}</option>`).join('')}
          </select>
        </div>
        <div class="eri-row">
          <select class="eri-select eri-select--grow" id="eri-b-book">
            ${booksList.map((b) => `<option value="${b}"${b === state.book ? ' selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}
          </select>
          <select class="eri-select" id="eri-b-chap">
            ${chapsList.map((c) => `<option value="${c}"${c === state.chapter ? ' selected' : ''}>Cap. ${c}</option>`).join('')}
          </select>
          <select class="eri-select" id="eri-b-v1">
            ${vNums.map((v) => `<option value="${v}"${v === state.verseStart ? ' selected' : ''}>v. ${v}</option>`).join('')}
          </select>
          <span style="font-size:12px;color:var(--text-muted);">até</span>
          <select class="eri-select" id="eri-b-v2">
            ${vNums.filter((v) => v >= state.verseStart).map((v) => `<option value="${v}"${v === state.verseEnd ? ' selected' : ''}>v. ${v}</option>`).join('')}
          </select>
        </div>
        <div class="eri-preview">
          ${state.loading
            ? 'Carregando versículos...'
            : (state.readyPayload
                ? `<strong>${escapeHtml(state.readyPayload.title)} (${escapeHtml(state.readyPayload.sourceLabel)})</strong><div style="margin-top:6px;">${escapeHtml(state.readyPayload.plainText.split('\n').slice(1).join('\n'))}</div>`
                : 'Selecione uma passagem.')}
        </div>
      `;

      bodyEl.querySelector('#eri-b-mod')?.addEventListener('change', (ev) => {
        state.biblePath = ev.target.value;
        loadBibleData();
      });
      bodyEl.querySelector('#eri-b-book')?.addEventListener('change', (ev) => {
        state.book = Number(ev.target.value) || 1;
        state.chapter = 1;
        state.verseStart = 1;
        state.verseEnd = 1;
        loadBibleData();
      });
      bodyEl.querySelector('#eri-b-chap')?.addEventListener('change', (ev) => {
        state.chapter = Number(ev.target.value) || 1;
        state.verseStart = 1;
        state.verseEnd = 1;
        loadBibleData();
      });
      bodyEl.querySelector('#eri-b-v1')?.addEventListener('change', (ev) => {
        state.verseStart = Number(ev.target.value) || 1;
        if (state.verseEnd < state.verseStart) state.verseEnd = state.verseStart;
        state.readyPayload = buildBiblePayload();
        renderBody();
      });
      bodyEl.querySelector('#eri-b-v2')?.addEventListener('change', (ev) => {
        state.verseEnd = Math.max(state.verseStart, Number(ev.target.value) || state.verseStart);
        state.readyPayload = buildBiblePayload();
        renderBody();
      });
      return;
    }

    if (state.kind === 'commentary') {
      if (!commentaries.length) {
        bodyEl.innerHTML = '<div class="eri-preview">Nenhum comentário instalado em Configurações → Fontes.</div>';
        return;
      }
      const booksList = state.bibleBooks.length ? state.bibleBooks : [state.book];
      const chapsList = state.bibleChapters.length ? state.bibleChapters : [state.chapter];

      bodyEl.innerHTML = `
        <div class="eri-row">
          <select class="eri-select eri-select--grow" id="eri-c-mod">
            ${commentaries.map((m) => `<option value="${escapeHtml(m.path)}"${m.path === state.cmtPath ? ' selected' : ''}>${escapeHtml(getModLabel(m, 'commentary', 'Comentário'))}</option>`).join('')}
          </select>
        </div>
        <div class="eri-row">
          <select class="eri-select eri-select--grow" id="eri-c-book">
            ${booksList.map((b) => `<option value="${b}"${b === state.book ? ' selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}
          </select>
          <select class="eri-select" id="eri-c-chap">
            ${chapsList.map((c) => `<option value="${c}"${c === state.chapter ? ' selected' : ''}>Cap. ${c}</option>`).join('')}
          </select>
          <input type="number" min="1" max="176" class="eri-input" id="eri-c-v" value="${state.verseStart}" style="width:76px;" aria-label="Versículo" />
          <button type="button" class="eri-btn" id="eri-c-go">Buscar</button>
        </div>
        ${state.cmtEntries.length > 1 ? `
          <div class="eri-row">
            ${state.cmtEntries.map((e, idx) => `
              <button type="button" class="eri-btn${idx === state.selectedCmtIdx ? ' eri-btn--primary' : ''}" data-eri-cmt-idx="${idx}">
                ${escapeHtml(e.shortLabel || e.label)}
              </button>
            `).join('')}
          </div>
        ` : ''}
        <div class="eri-preview">
          ${state.loading
            ? 'Consultando comentário...'
            : (state.readyPayload
                ? `<strong>${escapeHtml(state.readyPayload.sourceLabel)} — ${escapeHtml(state.readyPayload.title)}</strong><div style="margin-top:6px;white-space:pre-wrap;">${escapeHtml(state.readyPayload.plainText.split('\n').slice(1).join('\n'))}</div>`
                : `Este módulo não possui comentário para ${escapeHtml(formatReference(state.book, state.chapter, state.verseStart))}.`)}
        </div>
      `;

      bodyEl.querySelector('#eri-c-mod')?.addEventListener('change', (ev) => {
        state.cmtPath = ev.target.value;
        loadCommentaryData();
      });
      bodyEl.querySelector('#eri-c-book')?.addEventListener('change', (ev) => {
        state.book = Number(ev.target.value) || 1;
        state.chapter = 1;
        state.verseStart = 1;
        loadCommentaryData();
      });
      bodyEl.querySelector('#eri-c-chap')?.addEventListener('change', (ev) => {
        state.chapter = Number(ev.target.value) || 1;
        state.verseStart = 1;
        loadCommentaryData();
      });
      const goCmt = () => {
        const vInp = bodyEl.querySelector('#eri-c-v');
        state.verseStart = Math.max(1, Number(vInp ? vInp.value : 1) || 1);
        loadCommentaryData();
      };
      bodyEl.querySelector('#eri-c-go')?.addEventListener('click', goCmt);
      bodyEl.querySelectorAll('[data-eri-cmt-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.selectedCmtIdx = Number(btn.getAttribute('data-eri-cmt-idx')) || 0;
          state.readyPayload = buildCommentaryPayload();
          renderBody();
        });
      });
      return;
    }

    // Dicionário
    if (!dictionaries.length) {
      bodyEl.innerHTML = '<div class="eri-preview">Nenhum dicionário instalado em Configurações → Fontes.</div>';
      return;
    }

    bodyEl.innerHTML = `
      <div class="eri-row">
        <select class="eri-select eri-select--grow" id="eri-d-mod">
          ${dictionaries.map((m) => `<option value="${escapeHtml(m.path)}"${m.path === state.dictPath ? ' selected' : ''}>${escapeHtml(getModLabel(m, 'dictionary', 'Dicionário'))}</option>`).join('')}
        </select>
      </div>
      <form class="eri-row" id="eri-d-form">
        <input type="search" class="eri-input eri-input--grow" id="eri-d-q" value="${escapeHtml(state.dictQuery)}" placeholder="Buscar verbete ou código Strong (ex.: G26, H430, Fé)..." autocomplete="off" />
        <button type="submit" class="eri-btn eri-btn--primary">Buscar</button>
      </form>
      ${state.dictHits.length ? `
        <div class="eri-list" id="eri-d-hits">
          ${state.dictHits.map((w) => `
            <button type="button" class="eri-list-item${w === state.selectedDictWord ? ' is-active' : ''}" data-eri-d-word="${escapeHtml(w)}">
              <span>${escapeHtml(w)}</span>
              <span>&rsaquo;</span>
            </button>
          `).join('')}
        </div>
      ` : ''}
      <div class="eri-preview">
        ${state.loading
          ? 'Consultando dicionário...'
          : (state.readyPayload
              ? `<strong>${escapeHtml(state.readyPayload.sourceLabel)} — ${escapeHtml(state.readyPayload.title)}</strong><div style="margin-top:6px;white-space:pre-wrap;">${escapeHtml(state.readyPayload.plainText.split('\n').slice(1).join('\n'))}</div>`
              : 'Busque e selecione um verbete acima.')}
      </div>
    `;

    bodyEl.querySelector('#eri-d-mod')?.addEventListener('change', (ev) => {
      state.dictPath = ev.target.value;
      state.selectedDictWord = '';
      searchDictHits();
    });
    bodyEl.querySelector('#eri-d-form')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      state.dictQuery = bodyEl.querySelector('#eri-d-q')?.value || '';
      state.selectedDictWord = '';
      searchDictHits();
    });
    bodyEl.querySelectorAll('[data-eri-d-word]').forEach((btn) => {
      btn.addEventListener('click', () => {
        loadSingleDictEntry(btn.getAttribute('data-eri-d-word') || '');
      });
    });
  }

  backdrop.querySelectorAll('[data-eri-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-eri-kind') || 'bible';
      if (next === state.kind) return;
      state.kind = next;
      state.readyPayload = null;
      if (next === 'bible') loadBibleData();
      else if (next === 'commentary') loadCommentaryData();
      else searchDictHits();
    });
  });

  if (state.kind === 'commentary') loadCommentaryData();
  else if (state.kind === 'dictionary') searchDictHits();
  else loadBibleData();
}

// FIM exegesis-resource-insert-dialog.js

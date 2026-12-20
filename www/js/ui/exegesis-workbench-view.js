/**
 * EXCLUSÃO PENDENTE (lote A22b, 19/12/2026): arquivo órfão confirmado —
 * 0 importadores ativos (estático, dinâmico e por string) no aplicativo.
 * A publicação por snapshot não exclui arquivo, então ele fica marcado
 * aqui e no registro do lote até haver rota de exclusão; não religar
 * nem importar sem o Fabio pedir. A Mesa Exegética dividida foi substituída pela divisão global; o export é stub inerte e o corpo legado abaixo não roda.
 */
/**
 * DESATIVADO em 17/12/2026 (pedido de Fabio): a antiga Mesa Exegética
 * dividida (Bíblia + Dicionário em 2 painéis) foi substituída pela
 * divisão de tela global (global-split-screen.js), que funciona para
 * qualquer aplicação em qualquer lugar. Este arquivo fica preservado,
 * mas não é montado nem importado; a função exportada é um stub inerte
 * para nenhuma superfície antiga voltar a dividir a tela por aqui.
 */
import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import { getBookName, formatReference } from '../core/canon.js';
import { parseBibleReference } from '../core/bible-refs.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import { resolveDictionaryImageUrl } from '../formats/media-cache.js';
import { ensureCompanionStyles } from '../formats/companion-dicts.js';
import { appLogger } from '../core/logger.js';
import {
  CONTENT_LANGUAGES,
  BIBLE_FEATURES,
  getModuleProfile,
  filterCompatibleDictionaries,
  sortDictionariesByPriority,
  listExegesisPresets,
  setLinguisticSupportSettings,
  getLanguageMeta,
  getDictKeyMeta
} from '../core/module-capabilities.js';
import {
  classifyManualQueryToken,
  extractExegesisTokensFromTap,
  loadSupportTokensForVerse,
  findExegesisDictionaryHits,
  loadExegesisDictionaryEntry,
  clearExegesisInspectorCache
} from './exegesis-token-inspector.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getModuleDisplayName(mod) {
  if (!mod) return '';
  const sortBy = store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
  return sortBy === 'title'
    ? (mod.title || mod.abbr || mod.fileName || '')
    : (mod.abbr || mod.title || mod.fileName || '');
}

async function loadBooksForBibleSafe(bible) {
  if (!bible) return [];
  const cached = store.getCachedBooks(bible.path);
  if (Array.isArray(cached) && cached.length) return cached;
  const adapter = getAdapterForModule(bible);
  if (!adapter) return [];
  try {
    const books = await adapter.getAvailableBooks(bible.path);
    if (Array.isArray(books) && books.length) store.setCachedBooks(bible.path, books);
    return Array.isArray(books) ? books : [];
  } catch (err) {
    return [];
  }
}

async function loadChaptersForBibleSafe(bible, bookId) {
  if (!bible || !bookId) return [1];
  const cached = store.getCachedChapters(bible.path, bookId);
  if (Array.isArray(cached) && cached.length) return cached;
  const adapter = getAdapterForModule(bible);
  if (!adapter) return [1];
  try {
    const chs = await adapter.getChaptersForBook(bible.path, bookId);
    if (Array.isArray(chs) && chs.length) store.setCachedChapters(bible.path, bookId, chs);
    return Array.isArray(chs) && chs.length ? chs : [1];
  } catch (err) {
    return [1];
  }
}

function ensureExegesisDarkFontStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('exg-dark-font-styles')) return;
  const style = document.createElement('style');
  style.id = 'exg-dark-font-styles';
  style.textContent = `
    html[data-theme="dark"] .exg-dict-card font[color="#008000"],
    html[data-theme="dark"] .exg-dict-card font[color="green"] { color: #6ee7b7 !important; }
    html[data-theme="dark"] .exg-dict-card font[color="#800080"],
    html[data-theme="dark"] .exg-dict-card font[color="purple"] { color: #c4b5fd !important; }
    html[data-theme="dark"] .exg-dict-card font[color="#cd5c5c"] { color: #fca5a5 !important; }
    html[data-theme="dark"] .exg-dict-card font[color="#000000"],
    html[data-theme="dark"] .exg-dict-card font[color="black"] { color: var(--text-main) !important; }
    .exg-compact-sel {
      height: 34px !important;
      min-height: 34px !important;
      padding: 0 10px !important;
      font-size: 13px !important;
      border-radius: 8px !important;
      border: 1px solid var(--border) !important;
      background: var(--bg-app) !important;
      color: var(--text-main) !important;
      max-width: 100%;
    }
    .exg-bible-filter-strip {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      padding: 6px 12px;
      background: var(--bg-subtle);
      border-bottom: 1px solid var(--border);
      flex-shrink: 0;
    }
    .exg-bible-filter-strip.hidden { display: none; }
    .exg-dict-search-row {
      display: flex;
      align-items: center;
      gap: 6px;
      width: 100%;
    }
  `;
  document.head.appendChild(style);
}

export function createExegesisWorkbenchView() {
  // Desativado: ver cabeçalho do arquivo. Divisão agora é global.
  return { destroy: () => {}, getState: () => ({}) };
}

function createExegesisWorkbenchViewLegacy(containerEl, {
  initialState = {},
  onStateChange = () => {},
  onOpenCatalog = null
} = {}) {
  if (!containerEl) return { destroy: () => {}, getState: () => ({}) };

  ensureCompanionStyles();
  ensureExegesisDarkFontStyles();

  const curStore = store.getState();
  const prefs = store.getPrefs();
  const allBibles = store.getBibles();
  const allDicts = store.getDictionaries();
  const defaultBible = store.getActiveBible() || allBibles[0] || null;
  const defaultDict = store.getActiveDictionary() || allDicts[0] || null;

  const state = {
    biblePath: (initialState.biblePath && allBibles.some((b) => b.path === initialState.biblePath))
      ? initialState.biblePath
      : (defaultBible ? defaultBible.path : ''),
    dictPath: (initialState.dictPath && allDicts.some((d) => d.path === initialState.dictPath))
      ? initialState.dictPath
      : (defaultDict ? defaultDict.path : ''),
    book: Number(initialState.book) || Number(curStore.book) || 1,
    chapter: Number(initialState.chapter) || Number(curStore.chapter) || 1,
    verse: Number(initialState.verse) || Number(curStore.verse) || 1,
    layoutMode: ['auto', 'horizontal', 'vertical'].includes(initialState.layoutMode) ? initialState.layoutMode : 'auto',
    swapped: Boolean(initialState.swapped),
    ratioMode: ['52', '65', '35', 'bible', 'dict'].includes(initialState.ratioMode) ? initialState.ratioMode : '52',
    showStrongs: initialState.showStrongs !== undefined ? Boolean(initialState.showStrongs) : true,
    showMorph: initialState.showMorph !== undefined ? Boolean(initialState.showMorph) : Boolean(prefs.showMorph),
    bibleLangFilter: initialState.bibleLangFilter || 'all',
    bibleFeatFilter: initialState.bibleFeatFilter || 'all',
    showBibleFilters: false,
    dictLangFilter: initialState.dictLangFilter || 'all',
    dictCompatibleOnly: initialState.dictCompatibleOnly !== undefined ? Boolean(initialState.dictCompatibleOnly) : true,
    manualQuery: ''
  };

  let availableBooks = [];
  let availableChapters = [state.chapter];
  let versesList = [];
  let bibleLoading = false;
  let bibleError = '';
  let bibleJumpBack = null;

  // Estado do Inspetor & Dicionário
  let inspection = null; // { book, chapter, verse, surfaceTitle, tokens, activeTokenId, supportLabel }
  let supportLoading = false;
  let supportError = '';
  let hitsScanning = false;
  let dictHits = []; // [{ module, entry }]
  let activeDictEntry = null;
  let activeDictModule = null;
  let dictLoading = false;
  let dictEmptyMsg = '';

  let chapterSeq = 0;
  let hitsSeq = 0;
  let entrySeq = 0;
  let imgSeq = 0;
  let hitsAbort = null;
  let destroyed = false;

  function emitState() {
    onStateChange({ ...state });
  }

  function getActiveBibleObj() {
    const bibles = store.getBibles();
    return bibles.find((b) => b.path === state.biblePath) || bibles[0] || null;
  }

  function getFilteredBibles() {
    return store.getBibles().filter((b) => {
      const p = getModuleProfile(b);
      if (state.bibleLangFilter !== 'all' && (!p || p.language !== state.bibleLangFilter)) return false;
      if (state.bibleFeatFilter !== 'all' && (!p || !Array.isArray(p.features) || !p.features.includes(state.bibleFeatFilter))) {
        return false;
      }
      return true;
    });
  }

  function getActiveToken() {
    if (!inspection || !Array.isArray(inspection.tokens) || !inspection.tokens.length) return null;
    return inspection.tokens.find((t) => t.id === inspection.activeTokenId) || inspection.tokens[0];
  }

  function getFilteredDictionaries() {
    const all = store.getDictionaries();
    const tok = getActiveToken();
    if (tok && state.dictCompatibleOnly) {
      const comp = filterCompatibleDictionaries(all, tok.keyType, { languageFilter: state.dictLangFilter });
      if (comp.length) return comp;
    }
    return sortDictionariesByPriority(
      all.filter((d) => {
        if (state.dictLangFilter === 'all') return true;
        const p = getModuleProfile(d);
        return p && p.language === state.dictLangFilter;
      }),
      tok ? tok.keyType : ''
    );
  }

  function isVerticalLayoutNow() {
    if (state.layoutMode === 'vertical') return true;
    if (state.layoutMode === 'horizontal') return false;
    return (window.innerWidth || 800) < 720;
  }

  function applySplitClasses() {
    const splitEl = containerEl.querySelector('#exg-split-container');
    if (!splitEl) return;
    splitEl.classList.toggle('is-vertical', isVerticalLayoutNow());
    splitEl.classList.toggle('is-swapped', Boolean(state.swapped));
    splitEl.classList.toggle('is-focus-bible', state.ratioMode === 'bible');
    splitEl.classList.toggle('is-focus-dict', state.ratioMode === 'dict');

    if (state.ratioMode === '65') {
      splitEl.style.setProperty('--exg-pane-a', '65%');
      splitEl.style.setProperty('--exg-pane-b', '35%');
    } else if (state.ratioMode === '35') {
      splitEl.style.setProperty('--exg-pane-a', '35%');
      splitEl.style.setProperty('--exg-pane-b', '65%');
    } else {
      splitEl.style.setProperty('--exg-pane-a', '52%');
      splitEl.style.setProperty('--exg-pane-b', '48%');
    }
  }

  function abortHitsScan() {
    if (hitsAbort) {
      try { hitsAbort.abort(); } catch (err) { /* noop */ }
      hitsAbort = null;
    }
    hitsScanning = false;
  }

  async function loadCurrentChapter({ scrollToVerse = 0 } = {}) {
    const bible = getActiveBibleObj();
    if (!bible) {
      versesList = [];
      bibleError = 'Nenhuma Bíblia instalada. Adicione módulos em Configurações → Fontes.';
      renderBibleContentOnly();
      return;
    }

    const seq = ++chapterSeq;
    bibleLoading = true;
    bibleError = '';
    renderBibleContentOnly();

    try {
      availableBooks = await loadBooksForBibleSafe(bible);
      if (destroyed || seq !== chapterSeq) return;

      if (!availableBooks.length) {
        bibleLoading = false;
        versesList = [];
        bibleError = `Nenhum livro encontrado em ${getModuleDisplayName(bible)}.`;
        renderBibleHeaderOnly();
        renderBibleContentOnly();
        return;
      }

      if (!availableBooks.includes(state.book)) {
        state.book = availableBooks[0];
        state.chapter = 1;
        state.verse = 1;
        eventBus.emit(EVENTS.TOAST, `${getModuleDisplayName(bible)} ajustada para ${getBookName(state.book)} 1.`);
      }

      availableChapters = await loadChaptersForBibleSafe(bible, state.book);
      if (destroyed || seq !== chapterSeq) return;

      if (!availableChapters.includes(state.chapter)) {
        state.chapter = availableChapters[0] || 1;
        state.verse = 1;
      }

      const adapter = getAdapterForModule(bible);
      if (!adapter) {
        bibleLoading = false;
        bibleError = 'Adaptador indisponível para esta Bíblia.';
        renderBibleHeaderOnly();
        renderBibleContentOnly();
        return;
      }

      const verses = await adapter.getChapterVerses(bible.path, state.book, state.chapter, {
        showStrongs: state.showStrongs,
        showMorph: state.showMorph
      });
      if (destroyed || seq !== chapterSeq) return;

      versesList = Array.isArray(verses) ? verses : [];
      if (scrollToVerse > 0 && versesList.some((v) => Number(v.verse) === Number(scrollToVerse))) {
        state.verse = Number(scrollToVerse);
      } else if (versesList.length && !versesList.some((v) => Number(v.verse) === Number(state.verse))) {
        state.verse = Number(versesList[0].verse) || 1;
      }

      bibleLoading = false;
      emitState();
      renderBibleHeaderOnly();
      renderBibleContentOnly({ scrollToActive: scrollToVerse > 0 });
    } catch (err) {
      if (destroyed || seq !== chapterSeq) return;
      bibleLoading = false;
      bibleError = (err && err.message) || 'Erro ao carregar capítulo.';
      appLogger.error('EXEGESIS_BIBLE', 'Falha ao carregar capítulo no Estudo', err);
      renderBibleContentOnly();
    }
  }

  async function stepChapter(delta) {
    if (!availableBooks.length || !availableChapters.length) return;
    const bIdx = availableBooks.indexOf(state.book);
    const cIdx = availableChapters.indexOf(state.chapter);

    if (delta > 0) {
      if (cIdx >= 0 && cIdx + 1 < availableChapters.length) {
        state.chapter = availableChapters[cIdx + 1];
        state.verse = 1;
        await loadCurrentChapter({ scrollToVerse: 1 });
        return;
      }
      if (bIdx >= 0 && bIdx + 1 < availableBooks.length) {
        state.book = availableBooks[bIdx + 1];
        state.chapter = 1;
        state.verse = 1;
        await loadCurrentChapter({ scrollToVerse: 1 });
      }
      return;
    }

    if (delta < 0) {
      if (cIdx > 0) {
        state.chapter = availableChapters[cIdx - 1];
        state.verse = 1;
        await loadCurrentChapter({ scrollToVerse: 1 });
        return;
      }
      if (bIdx > 0) {
        const bible = getActiveBibleObj();
        const prevBook = availableBooks[bIdx - 1];
        const prevChs = await loadChaptersForBibleSafe(bible, prevBook);
        state.book = prevBook;
        state.chapter = prevChs.length ? prevChs[prevChs.length - 1] : 1;
        state.verse = 1;
        await loadCurrentChapter({ scrollToVerse: 1 });
      }
    }
  }

  async function runDictionaryLookupForActiveToken({ keepSelectedDict = false } = {}) {
    const tok = getActiveToken();
    abortHitsScan();

    if (!tok) {
      dictHits = [];
      activeDictEntry = null;
      activeDictModule = null;
      dictEmptyMsg = 'Toque em qualquer palavra ou código na Bíblia (ou digite acima) para cruzar nos dicionários.';
      renderInspectorAndHits();
      renderDictBodyOnly();
      return;
    }

    const seq = ++hitsSeq;
    hitsAbort = new AbortController();
    hitsScanning = true;
    dictHits = [];
    dictEmptyMsg = '';
    renderInspectorAndHits();
    renderDictHeaderOnly();

    try {
      const res = await findExegesisDictionaryHits(tok, {
        languageFilter: state.dictLangFilter,
        compatibleOnly: state.dictCompatibleOnly,
        maxScan: 45,
        signal: hitsAbort.signal,
        onProgress: (prog) => {
          if (destroyed || seq !== hitsSeq) return;
          dictHits = prog.hits || [];
          renderHitsStripOnly();
        }
      });

      if (destroyed || seq !== hitsSeq) return;
      hitsScanning = false;
      hitsAbort = null;
      dictHits = res.hits || [];

      if (dictHits.length) {
        const preferred = keepSelectedDict && state.dictPath
          ? dictHits.find((h) => h.module.path === state.dictPath)
          : null;
        const chosen = preferred || dictHits[0];
        state.dictPath = chosen.module.path;
        activeDictModule = chosen.module;
        activeDictEntry = chosen.entry;
        dictEmptyMsg = '';
        emitState();
      } else if (res.syntheticEntry) {
        activeDictModule = null;
        activeDictEntry = res.syntheticEntry;
        dictEmptyMsg = '';
      } else {
        activeDictModule = null;
        activeDictEntry = null;
        dictEmptyMsg = `Nenhum dicionário ${state.dictCompatibleOnly ? 'compatível ' : ''}retornou verbete para "${tok.display}". Experimente desligar o filtro "Compatíveis" ou ajustar o idioma.`;
      }

      renderDictHeaderOnly();
      renderHitsStripOnly();
      renderDictBodyOnly();
    } catch (err) {
      if (destroyed || seq !== hitsSeq) return;
      hitsScanning = false;
      hitsAbort = null;
      dictEmptyMsg = 'Erro ao consultar dicionários.';
      renderHitsStripOnly();
      renderDictBodyOnly();
    }
  }

  async function openSpecificDictionaryForToken(modPath) {
    const mod = store.getDictionaries().find((d) => d.path === modPath);
    if (!mod) return;
    state.dictPath = mod.path;
    emitState();

    const hit = dictHits.find((h) => h.module.path === mod.path);
    if (hit) {
      activeDictModule = hit.module;
      activeDictEntry = hit.entry;
      dictEmptyMsg = '';
      renderDictHeaderOnly();
      renderHitsStripOnly();
      renderDictBodyOnly();
      return;
    }

    const tok = getActiveToken();
    if (!tok) {
      activeDictModule = mod;
      activeDictEntry = null;
      dictEmptyMsg = `Dicionário ${getModuleDisplayName(mod)} pronto. Toque em uma palavra na Bíblia ou digite um termo acima.`;
      renderDictHeaderOnly();
      renderDictBodyOnly();
      return;
    }

    const seq = ++entrySeq;
    dictLoading = true;
    renderDictBodyOnly();
    const entry = await loadExegesisDictionaryEntry(mod, tok);
    if (destroyed || seq !== entrySeq) return;
    dictLoading = false;

    activeDictModule = mod;
    activeDictEntry = entry;
    dictEmptyMsg = entry
      ? ''
      : `"${tok.display}" não encontrado em ${getModuleDisplayName(mod)}.`;
    renderDictHeaderOnly();
    renderHitsStripOnly();
    renderDictBodyOnly();
  }

  async function triggerSupportBridgeForCurrentVerse() {
    if (supportLoading) return;
    supportLoading = true;
    supportError = '';
    renderInspectorAndHits();

    const res = await loadSupportTokensForVerse({
      book: state.book,
      chapter: state.chapter,
      verse: state.verse,
      currentBiblePath: state.biblePath
    });
    if (destroyed) return;
    supportLoading = false;

    if (!res.tokens.length) {
      supportError = res.error || 'Nenhum código encontrado na Bíblia de apoio.';
      eventBus.emit(EVENTS.TOAST, supportError);
      renderInspectorAndHits();
      return;
    }

    const supportLabel = res.supportBible ? getModuleDisplayName(res.supportBible) : 'Apoio';
    const existingTokens = (inspection && inspection.book === state.book && inspection.chapter === state.chapter && inspection.verse === state.verse)
      ? inspection.tokens.slice()
      : [];
    const seen = new Set(existingTokens.map((t) => t.id));
    for (const tk of res.tokens) {
      if (!seen.has(tk.id)) {
        seen.add(tk.id);
        existingTokens.push(tk);
      }
    }

    const bestFirst =
      res.tokens.find((t) => t.keyType === 'strong_h' || t.keyType === 'strong_g') ||
      res.tokens[0];

    inspection = {
      book: state.book,
      chapter: state.chapter,
      verse: state.verse,
      surfaceTitle: (inspection && inspection.surfaceTitle) || formatReference(state.book, state.chapter, state.verse),
      tokens: existingTokens,
      activeTokenId: bestFirst ? bestFirst.id : (existingTokens[0] ? existingTokens[0].id : ''),
      supportLabel
    };

    renderInspectorAndHits();
    runDictionaryLookupForActiveToken({ keepSelectedDict: false });
  }

  async function hydrateEntryImages(cardEl, modulePath, entry, seq) {
    if (!cardEl || !modulePath) return;
    const imgs = Array.from(cardEl.querySelectorAll('img[data-dct-img-src]'));
    if (!imgs.length) return;
    const contextRaw = (entry && (entry.raw || entry.html)) || '';
    for (const img of imgs) {
      if (destroyed || seq !== imgSeq) return;
      const rawSrc = img.getAttribute('data-dct-img-src') || '';
      const fallbackUrl = img.getAttribute('data-dct-img-fallback') || '';
      try {
        const res = await resolveDictionaryImageUrl(modulePath, rawSrc, { contextRaw, fallbackUrl });
        if (destroyed || seq !== imgSeq) return;
        const url = typeof res === 'string' ? res : (res && res.url ? res.url : '');
        if (url) {
          img.onload = () => img.classList.remove('is-loading');
          img.src = url;
        }
      } catch (err) {
        // Ignora imagem com falha
      }
    }
  }

  // ==========================================================================
  // RENDERIZAÇÃO POR SUB-REGIÕES (EVITA PISCAR OU PERDER ROLAGEM)
  // ==========================================================================

  function renderToolbarOnly() {
    const bar = containerEl.querySelector('#exg-wb-toolbar');
    if (!bar) return;

    const presets = listExegesisPresets();
    const layoutLabel = state.layoutMode === 'horizontal'
      ? 'Lado a Lado'
      : (state.layoutMode === 'vertical' ? 'Empilhado' : 'Auto');

    bar.innerHTML = `
      <div class="exg-wb-group">
        <button type="button" class="exg-ctrl-btn" id="exg-btn-layout" title="Alternar entre Automático, Lado a Lado (paisagem) e Empilhado (retrato)">
          Layout: ${escapeHtml(layoutLabel)}
        </button>
        <button type="button" class="exg-ctrl-btn${state.swapped ? ' is-active' : ''}" id="exg-btn-swap" title="Trocar Bíblia e Dicionário de lado">
          &#8644; Inverter
        </button>
        <button type="button" class="exg-ctrl-btn${state.ratioMode === '52' ? ' is-active' : ''}" data-exg-ratio="52">50/50</button>
        <button type="button" class="exg-ctrl-btn${state.ratioMode === '65' ? ' is-active' : ''}" data-exg-ratio="65">65/35</button>
        <button type="button" class="exg-ctrl-btn${state.ratioMode === '35' ? ' is-active' : ''}" data-exg-ratio="35">35/65</button>
        <button type="button" class="exg-ctrl-btn${state.ratioMode === 'bible' ? ' is-active' : ''}" data-exg-ratio="bible">Só Bíblia</button>
        <button type="button" class="exg-ctrl-btn${state.ratioMode === 'dict' ? ' is-active' : ''}" data-exg-ratio="dict">Só Dic.</button>
      </div>
      <div class="exg-wb-group">
        <button type="button" class="exg-ctrl-btn${state.showStrongs ? ' is-active' : ''}" id="exg-btn-strongs">Strong</button>
        <button type="button" class="exg-ctrl-btn${state.showMorph ? ' is-active' : ''}" id="exg-btn-morph">Morf.</button>
        ${presets.length ? `
          <select class="exg-compact-sel" id="exg-sel-preset" aria-label="Aplicar conjunto salvo">
            <option value="">Conjunto salvo...</option>
            ${presets.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('')}
          </select>
        ` : ''}
      </div>
    `;

    bar.querySelector('#exg-btn-layout')?.addEventListener('click', () => {
      const order = ['auto', 'horizontal', 'vertical'];
      const next = order[(order.indexOf(state.layoutMode) + 1) % order.length];
      state.layoutMode = next;
      if (state.ratioMode === 'bible' || state.ratioMode === 'dict') state.ratioMode = '52';
      emitState();
      applySplitClasses();
      renderToolbarOnly();
    });

    bar.querySelector('#exg-btn-swap')?.addEventListener('click', () => {
      state.swapped = !state.swapped;
      emitState();
      applySplitClasses();
      renderToolbarOnly();
    });

    bar.querySelectorAll('[data-exg-ratio]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.ratioMode = btn.getAttribute('data-exg-ratio') || '52';
        emitState();
        applySplitClasses();
        renderToolbarOnly();
      });
    });

    bar.querySelector('#exg-btn-strongs')?.addEventListener('click', () => {
      state.showStrongs = !state.showStrongs;
      emitState();
      renderToolbarOnly();
      loadCurrentChapter({ scrollToVerse: state.verse });
    });

    bar.querySelector('#exg-btn-morph')?.addEventListener('click', () => {
      state.showMorph = !state.showMorph;
      emitState();
      renderToolbarOnly();
      loadCurrentChapter({ scrollToVerse: state.verse });
    });

    bar.querySelector('#exg-sel-preset')?.addEventListener('change', (ev) => {
      const pid = ev.target.value;
      if (!pid) return;
      const found = listExegesisPresets().find((p) => p.id === pid);
      if (found) applyPreset(found);
      ev.target.value = '';
    });
  }

  function renderBibleHeaderOnly() {
    const head = containerEl.querySelector('#exg-bible-head');
    const filterBar = containerEl.querySelector('#exg-bible-filter-strip');
    if (!head) return;

    const filteredBibles = getFilteredBibles();
    const activeBible = getActiveBibleObj();
    const biblesToShow = (activeBible && !filteredBibles.some((b) => b.path === activeBible.path))
      ? [activeBible, ...filteredBibles]
      : filteredBibles;

    const hasActiveFilter = state.bibleLangFilter !== 'all' || state.bibleFeatFilter !== 'all';

    head.innerHTML = `
      <div class="exg-wb-group">
        ${bibleJumpBack ? `<button type="button" class="exg-ctrl-btn is-active" id="exg-bible-jump-back">&larr; ${escapeHtml(bibleJumpBack.label)}</button>` : ''}
        <button type="button" class="exg-ctrl-btn" id="exg-prev-ch" aria-label="Capítulo anterior">&lsaquo;</button>
        <select class="exg-compact-sel" id="exg-sel-book" aria-label="Livro" style="max-width:130px;">
          ${(availableBooks.length ? availableBooks : [state.book]).map((b) => `<option value="${b}" ${b === state.book ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}
        </select>
        <select class="exg-compact-sel" id="exg-sel-ch" aria-label="Capítulo" style="max-width:74px;">
          ${(availableChapters.length ? availableChapters : [state.chapter]).map((c) => `<option value="${c}" ${c === state.chapter ? 'selected' : ''}>${c}</option>`).join('')}
        </select>
        <button type="button" class="exg-ctrl-btn" id="exg-next-ch" aria-label="Próximo capítulo">&rsaquo;</button>
      </div>
      <div class="exg-wb-group" style="flex:1;justify-content:flex-end;">
        <select class="exg-compact-sel" id="exg-sel-bible" aria-label="Selecionar Bíblia" style="flex:1;min-width:120px;max-width:250px;">
          ${biblesToShow.map((b) => {
            const p = getModuleProfile(b);
            const langTag = p && p.language ? ` [${getLanguageMeta(p.language).shortLabel}]` : '';
            return `<option value="${escapeHtml(b.path)}" ${b.path === state.biblePath ? 'selected' : ''}>${escapeHtml(getModuleDisplayName(b))}${escapeHtml(langTag)}</option>`;
          }).join('')}
        </select>
        <button type="button" class="exg-ctrl-btn${state.showBibleFilters || hasActiveFilter ? ' is-active' : ''}" id="exg-toggle-bfilters" title="Filtrar Bíblias por idioma ou recursos embutidos">
          Filtros${hasActiveFilter ? ' •' : ''}
        </button>
      </div>
    `;

    if (filterBar) {
      filterBar.classList.toggle('hidden', !state.showBibleFilters);
      if (state.showBibleFilters) {
        filterBar.innerHTML = `
          <select class="exg-compact-sel" id="exg-bf-lang" aria-label="Filtrar Bíblia por idioma">
            <option value="all" ${state.bibleLangFilter === 'all' ? 'selected' : ''}>Idioma: Todos</option>
            ${CONTENT_LANGUAGES.map((l) => `<option value="${l.id}" ${state.bibleLangFilter === l.id ? 'selected' : ''}>${escapeHtml(l.label)}</option>`).join('')}
          </select>
          <select class="exg-compact-sel" id="exg-bf-feat" aria-label="Filtrar Bíblia por recurso">
            <option value="all" ${state.bibleFeatFilter === 'all' ? 'selected' : ''}>Recurso: Todos</option>
            ${BIBLE_FEATURES.map((f) => `<option value="${f.id}" ${state.bibleFeatFilter === f.id ? 'selected' : ''}>${escapeHtml(f.label)}</option>`).join('')}
          </select>
          ${hasActiveFilter ? '<button type="button" class="exg-ctrl-btn" id="exg-bf-clear">Limpar</button>' : ''}
          <span style="font-size:12px;color:var(--text-muted);">${filteredBibles.length} ${Number(filteredBibles.length)===1?'Bíblia':'Bíblias'}</span>
        `;

        filterBar.querySelector('#exg-bf-lang')?.addEventListener('change', (ev) => {
          state.bibleLangFilter = ev.target.value || 'all';
          emitState();
          renderBibleHeaderOnly();
        });
        filterBar.querySelector('#exg-bf-feat')?.addEventListener('change', (ev) => {
          state.bibleFeatFilter = ev.target.value || 'all';
          emitState();
          renderBibleHeaderOnly();
        });
        filterBar.querySelector('#exg-bf-clear')?.addEventListener('click', () => {
          state.bibleLangFilter = 'all';
          state.bibleFeatFilter = 'all';
          emitState();
          renderBibleHeaderOnly();
        });
      }
    }

    head.querySelector('#exg-bible-jump-back')?.addEventListener('click', () => {
      if (!bibleJumpBack) return;
      const target = bibleJumpBack;
      bibleJumpBack = null;
      state.book = target.book;
      state.chapter = target.chapter;
      state.verse = target.verse;
      loadCurrentChapter({ scrollToVerse: target.verse });
    });

    head.querySelector('#exg-prev-ch')?.addEventListener('click', () => stepChapter(-1));
    head.querySelector('#exg-next-ch')?.addEventListener('click', () => stepChapter(1));

    head.querySelector('#exg-sel-book')?.addEventListener('change', (ev) => {
      state.book = Number(ev.target.value) || 1;
      state.chapter = 1;
      state.verse = 1;
      loadCurrentChapter({ scrollToVerse: 1 });
    });

    head.querySelector('#exg-sel-ch')?.addEventListener('change', (ev) => {
      state.chapter = Number(ev.target.value) || 1;
      state.verse = 1;
      loadCurrentChapter({ scrollToVerse: 1 });
    });

    head.querySelector('#exg-sel-bible')?.addEventListener('change', (ev) => {
      state.biblePath = ev.target.value || '';
      emitState();
      loadCurrentChapter({ scrollToVerse: state.verse });
    });

    head.querySelector('#exg-toggle-bfilters')?.addEventListener('click', () => {
      state.showBibleFilters = !state.showBibleFilters;
      renderBibleHeaderOnly();
    });
  }

  function renderBibleContentOnly({ scrollToActive = false } = {}) {
    const body = containerEl.querySelector('#exg-bible-scroll');
    if (!body) return;

    if (bibleLoading) {
      body.innerHTML = '<div style="padding:18px;font-size:14px;color:var(--text-muted);">Carregando texto bíblico...</div>';
      return;
    }
    if (bibleError) {
      body.innerHTML = `<div style="padding:18px;font-size:14px;color:var(--text-muted);">${escapeHtml(bibleError)}</div>`;
      return;
    }

    const activeBible = getActiveBibleObj();
    const prof = getModuleProfile(activeBible);
    const featTags = prof && Array.isArray(prof.features) && prof.features.length
      ? prof.features.slice(0, 6).map((f) => `<span class="exg-cap-tag">${escapeHtml(f.replace('_', ' ').toUpperCase())}</span>`).join('')
      : '';

    body.innerHTML = `
      <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-bottom:10px;margin-bottom:10px;border-bottom:1px solid var(--border);">
        <h2 style="margin:0;font-family:var(--font-serif);font-size:22px;">${escapeHtml(getBookName(state.book))} ${state.chapter}</h2>
        ${featTags ? `<div class="exg-tags-wrap">${featTags}</div>` : ''}
      </div>
      <div id="exg-verse-list">
        ${versesList.map((v) => {
          const isAct = Number(v.verse) === Number(state.verse);
          const headingsHtml = Array.isArray(v.headings) && v.headings.length
            ? v.headings.map((h) => `<h3 class="section-heading">${escapeHtml(h)}</h3>`).join('')
            : '';
          return (
            headingsHtml +
            `<div class="exg-verse-row verse-item${isAct ? ' is-active' : ''}" data-verse="${v.verse}">` +
              `<span class="verse-num">${v.verse}</span>` +
              `<span class="verse-text">${v.html || escapeHtml(v.text || '')}</span>` +
            '</div>'
          );
        }).join('')}
      </div>
    `;

    if (scrollToActive) {
      window.requestAnimationFrame(() => {
        const targetEl = body.querySelector(`.exg-verse-row[data-verse="${state.verse}"]`);
        if (targetEl) targetEl.scrollIntoView({ behavior: 'auto', block: 'center' });
      });
    }
  }

  function renderDictHeaderOnly() {
    const head = containerEl.querySelector('#exg-dict-head');
    if (!head) return;

    const filteredDicts = getFilteredDictionaries();
    const activeMod = store.getDictionaries().find((d) => d.path === state.dictPath) || null;
    const dictsToShow = (activeMod && !filteredDicts.some((d) => d.path === activeMod.path))
      ? [activeMod, ...filteredDicts]
      : filteredDicts;

    head.innerHTML = `
      <form class="exg-dict-search-row" id="exg-dict-manual-form">
        <input
          type="search"
          class="exg-compact-sel"
          id="exg-dict-manual-input"
          value="${escapeHtml(state.manualQuery)}"
          placeholder="Buscar palavra, Strong (H430/G26), lema, TWOT, morf..."
          autocomplete="off"
          style="flex:1;min-width:130px;"
        />
        <button type="submit" class="exg-ctrl-btn is-active">Buscar</button>
      </form>
      <div class="exg-wb-group" style="width:100%;justify-content:space-between;">
        <div class="exg-wb-group">
          <select class="exg-compact-sel" id="exg-df-lang" aria-label="Idioma dos dicionários">
            <option value="all" ${state.dictLangFilter === 'all' ? 'selected' : ''}>Dic.: Todos idiomas</option>
            <option value="pt" ${state.dictLangFilter === 'pt' ? 'selected' : ''}>Só PT</option>
            <option value="en" ${state.dictLangFilter === 'en' ? 'selected' : ''}>Só EN</option>
            <option value="es" ${state.dictLangFilter === 'es' ? 'selected' : ''}>Só ES</option>
          </select>
          <button type="button" class="exg-ctrl-btn${state.dictCompatibleOnly ? ' is-active' : ''}" id="exg-df-compat" title="Mostrar apenas dicionários marcados como compatíveis com a chave selecionada">
            Compatíveis
          </button>
        </div>
        <select class="exg-compact-sel" id="exg-sel-dict" aria-label="Escolher dicionário" style="flex:1;min-width:120px;max-width:240px;">
          ${dictsToShow.map((d) => {
            const p = getModuleProfile(d);
            const langTag = p && p.language ? ` [${getLanguageMeta(p.language).shortLabel}]` : '';
            return `<option value="${escapeHtml(d.path)}" ${d.path === state.dictPath ? 'selected' : ''}>${escapeHtml(getModuleDisplayName(d))}${escapeHtml(langTag)}</option>`;
          }).join('')}
        </select>
      </div>
    `;

    const manualInp = head.querySelector('#exg-dict-manual-input');
    manualInp?.addEventListener('input', () => {
      state.manualQuery = manualInp.value || '';
    });

    head.querySelector('#exg-dict-manual-form')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const term = String(state.manualQuery || '').trim();
      if (!term) return;
      const defaultLang = state.dictLangFilter !== 'all' ? state.dictLangFilter : 'pt';
      const tok = classifyManualQueryToken(term, defaultLang);
      if (!tok) return;
      inspection = {
        book: state.book,
        chapter: state.chapter,
        verse: state.verse,
        surfaceTitle: tok.display,
        tokens: [tok],
        activeTokenId: tok.id,
        supportLabel: ''
      };
      renderInspectorAndHits();
      runDictionaryLookupForActiveToken({ keepSelectedDict: false });
    });

    head.querySelector('#exg-df-lang')?.addEventListener('change', (ev) => {
      state.dictLangFilter = ev.target.value || 'all';
      emitState();
      renderDictHeaderOnly();
      if (getActiveToken()) runDictionaryLookupForActiveToken({ keepSelectedDict: true });
    });

    head.querySelector('#exg-df-compat')?.addEventListener('click', () => {
      state.dictCompatibleOnly = !state.dictCompatibleOnly;
      emitState();
      renderDictHeaderOnly();
      if (getActiveToken()) runDictionaryLookupForActiveToken({ keepSelectedDict: true });
    });

    head.querySelector('#exg-sel-dict')?.addEventListener('change', (ev) => {
      const nextPath = ev.target.value || '';
      if (nextPath) openSpecificDictionaryForToken(nextPath);
    });
  }

  function renderHitsStripOnly() {
    const strip = containerEl.querySelector('#exg-hits-strip');
    if (!strip) return;

    const tok = getActiveToken();
    if (!tok) {
      strip.classList.add('hidden');
      strip.innerHTML = '';
      return;
    }

    strip.classList.remove('hidden');

    if (hitsScanning && !dictHits.length) {
      strip.innerHTML = `<span style="font-size:12.5px;color:var(--text-muted);">Verificando dicionários compatíveis para ${escapeHtml(tok.display)}...</span>`;
      return;
    }

    if (!dictHits.length) {
      strip.innerHTML = `<span style="font-size:12.5px;color:var(--text-muted);">Nenhum dicionário com verbete para <strong>${escapeHtml(tok.display)}</strong> (${escapeHtml(getDictKeyMeta(tok.keyType).shortLabel)}).</span>`;
      return;
    }

    strip.innerHTML =
      `<span style="font-size:12px;font-weight:700;color:var(--text-muted);flex-shrink:0;">Acertos (${dictHits.length}${hitsScanning ? '+' : ''}):</span>` +
      dictHits.map((h) => {
        const isAct = activeDictModule && activeDictModule.path === h.module.path;
        const p = getModuleProfile(h.module);
        const lang = p && p.language ? ` · ${getLanguageMeta(p.language).shortLabel}` : '';
        return `
          <button type="button" class="exg-hit-dict-chip${isAct ? ' is-active' : ''}" data-exg-hit-path="${escapeHtml(h.module.path)}">
            ${escapeHtml(getModuleDisplayName(h.module))}${escapeHtml(lang)}
          </button>
        `;
      }).join('');

    strip.querySelectorAll('[data-exg-hit-path]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const path = btn.getAttribute('data-exg-hit-path') || '';
        if (path) openSpecificDictionaryForToken(path);
      });
    });
  }

  function renderInspectorAndHits() {
    const box = containerEl.querySelector('#exg-inspector-box');
    if (!box) return;

    const refLabel = formatReference(state.book, state.chapter, state.verse);

    if (!inspection || !inspection.tokens.length) {
      box.innerHTML = `
        <div class="exg-inspector-top">
          <span class="exg-inspector-ref">Raio-X da Palavra • ${escapeHtml(refLabel)}</span>
          <button type="button" class="exg-ctrl-btn" id="exg-btn-pull-support" ${supportLoading ? 'disabled' : ''}>
            ${supportLoading ? 'Buscando apoio...' : 'Puxar códigos (Apoio AT/NT)'}
          </button>
        </div>
        <div style="font-size:12.8px;color:var(--text-muted);">
          Toque em qualquer palavra, Strong ou morfologia na Bíblia para inspecionar e cruzar automaticamente com os dicionários compatíveis.
        </div>
      `;
    } else {
      const activeTok = getActiveToken();
      box.innerHTML = `
        <div class="exg-inspector-top">
          <div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;min-width:0;">
            <span class="exg-inspector-word">${escapeHtml(inspection.surfaceTitle || (activeTok ? activeTok.display : ''))}</span>
            <span class="exg-inspector-ref">${escapeHtml(refLabel)}${inspection.supportLabel ? ` • Apoio: ${escapeHtml(inspection.supportLabel)}` : ''}</span>
          </div>
          <button type="button" class="exg-ctrl-btn" id="exg-btn-pull-support" ${supportLoading ? 'disabled' : ''} title="Cruzar este versículo com a Bíblia de apoio linguístico AT/NT">
            ${supportLoading ? 'Carregando...' : '+ Apoio AT/NT'}
          </button>
        </div>
        <div class="exg-token-chips">
          ${inspection.tokens.map((t) => {
            const isAct = activeTok && activeTok.id === t.id;
            return `
              <button type="button" class="exg-token-chip${isAct ? ' is-active' : ''}" data-exg-tok-id="${escapeHtml(t.id)}">
                <span class="exg-token-chip-kind">${escapeHtml(t.kindLabel)}</span>
                <span>${escapeHtml(t.display)}</span>
              </button>
            `;
          }).join('')}
        </div>
      `;
    }

    box.querySelector('#exg-btn-pull-support')?.addEventListener('click', triggerSupportBridgeForCurrentVerse);

    box.querySelectorAll('[data-exg-tok-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tid = btn.getAttribute('data-exg-tok-id') || '';
        if (!inspection || !tid || inspection.activeTokenId === tid) return;
        inspection.activeTokenId = tid;
        renderInspectorAndHits();
        runDictionaryLookupForActiveToken({ keepSelectedDict: false });
      });
    });

    renderHitsStripOnly();
  }

  function renderDictBodyOnly() {
    const body = containerEl.querySelector('#exg-dict-scroll');
    if (!body) return;

    if (dictLoading) {
      body.innerHTML = '<div style="padding:14px;font-size:14px;color:var(--text-muted);">Consultando verbete...</div>';
      return;
    }

    if (!activeDictEntry) {
      const msg = dictEmptyMsg || 'Toque em qualquer palavra ou código na Bíblia ao lado para abrir os dicionários compatíveis aqui.';
      body.innerHTML = `
        <div style="padding:14px;border-radius:10px;border:1px solid var(--border);background:var(--bg-surface);display:flex;flex-direction:column;gap:10px;">
          <div style="font-size:14px;color:var(--text-muted);line-height:1.5;">${escapeHtml(msg)}</div>
          ${typeof onOpenCatalog === 'function' ? '<div><button type="button" class="exg-ctrl-btn" id="exg-empty-go-cat">Abrir Catálogo &amp; Etiquetas</button></div>' : ''}
        </div>
      `;
      body.querySelector('#exg-empty-go-cat')?.addEventListener('click', () => {
        if (typeof onOpenCatalog === 'function') onOpenCatalog();
      });
      return;
    }

    const modName = activeDictEntry.isSyntheticMorph
      ? (activeDictEntry.sourceFileName || 'Decodificador Morfológico (UGNT)')
      : (activeDictModule ? getModuleDisplayName(activeDictModule) : 'Dicionário');
    const dirAttr = activeDictEntry.isRtl ? ' dir="rtl"' : '';
    const myImgSeq = ++imgSeq;

    body.innerHTML = `
      <article class="exg-dict-card">
        <header class="exg-dict-head">
          <div class="exg-dict-mod">${escapeHtml(modName)}</div>
          <h3 class="exg-dict-word">${escapeHtml(activeDictEntry.word || '')}</h3>
        </header>
        <div class="dict-entry-body"${dirAttr}>${activeDictEntry.html || ''}</div>
      </article>
    `;

    body.scrollTop = 0;

    const cardEl = body.querySelector('.exg-dict-card');
    const modPath = activeDictEntry.modulePath || (activeDictModule && activeDictModule.path) || '';
    if (cardEl && modPath && !activeDictEntry.isSyntheticMorph) {
      hydrateEntryImages(cardEl, modPath, activeDictEntry, myImgSeq);
    }
  }

  function renderShell() {
    containerEl.innerHTML = `
      <div class="exg-workbench-shell">
        <div class="exg-wb-toolbar" id="exg-wb-toolbar"></div>
        <div class="exg-split-container" id="exg-split-container">
          <section class="exg-pane exg-pane--bible" aria-label="Painel Bíblia">
            <div class="exg-pane-head" id="exg-bible-head"></div>
            <div class="exg-bible-filter-strip hidden" id="exg-bible-filter-strip"></div>
            <div class="exg-pane-scroll" id="exg-bible-scroll"></div>
          </section>

          <section class="exg-pane exg-pane--dict" aria-label="Painel Inspeção e Dicionários">
            <div class="exg-pane-head" id="exg-dict-head"></div>
            <div class="exg-inspector-box" id="exg-inspector-box"></div>
            <div class="exg-hits-strip hidden" id="exg-hits-strip"></div>
            <div class="exg-pane-scroll" id="exg-dict-scroll"></div>
          </section>
        </div>
      </div>
    `;

    applySplitClasses();
    renderToolbarOnly();
    renderBibleHeaderOnly();
    renderDictHeaderOnly();
    renderInspectorAndHits();
    renderDictBodyOnly();

    // Eventos de toque no texto bíblico (extração completa de tokens)
    const bibleScroll = containerEl.querySelector('#exg-bible-scroll');
    bibleScroll?.addEventListener('click', (ev) => {
      const verseEl = ev.target.closest('.exg-verse-row');
      if (!verseEl) return;
      const vNum = Number(verseEl.getAttribute('data-verse')) || 1;
      state.verse = vNum;
      emitState();

      bibleScroll.querySelectorAll('.exg-verse-row.is-active').forEach((el) => el.classList.remove('is-active'));
      verseEl.classList.add('is-active');

      const activeBible = getActiveBibleObj();
      const prof = getModuleProfile(activeBible);
      const extracted = extractExegesisTokensFromTap(ev, verseEl, {
        book: state.book,
        chapter: state.chapter,
        verse: vNum,
        bibleLanguage: (prof && prof.language) || 'pt'
      });

      if (extracted && extracted.tokens.length) {
        inspection = {
          book: extracted.book,
          chapter: extracted.chapter,
          verse: extracted.verse,
          surfaceTitle: extracted.surfaceTitle,
          tokens: extracted.tokens,
          activeTokenId: extracted.primaryTokenId,
          supportLabel: ''
        };
        if (state.ratioMode === 'bible') {
          state.ratioMode = '52';
          applySplitClasses();
          renderToolbarOnly();
        }
        renderInspectorAndHits();
        runDictionaryLookupForActiveToken({ keepSelectedDict: false });
      } else {
        inspection = null;
        renderInspectorAndHits();
      }
    });

    // Eventos de links dentro do verbete do dicionário (referências bíblicas e cruzamentos léxicos)
    const dictScroll = containerEl.querySelector('#exg-dict-scroll');
    dictScroll?.addEventListener('click', (ev) => {
      const bibleLink = ev.target.closest('[data-bible-ref]');
      if (bibleLink) {
        ev.preventDefault();
        ev.stopPropagation();
        const attrRaw = bibleLink.getAttribute('data-bible-ref') || '';
        const textRaw = (bibleLink.textContent || '').trim();
        const parsed =
          parseBibleReference(attrRaw, { allowChapterOnly: true }) ||
          parseBibleReference(textRaw, { allowChapterOnly: false, allowNumeric: false });
        if (parsed && parsed.book) {
          bibleJumpBack = {
            book: state.book,
            chapter: state.chapter,
            verse: state.verse,
            label: formatReference(state.book, state.chapter, state.verse)
          };
          state.book = parsed.book;
          state.chapter = parsed.chapter || 1;
          state.verse = parsed.verse || 1;
          loadCurrentChapter({ scrollToVerse: state.verse });
        }
        return;
      }

      const dctLink = ev.target.closest('[data-dct-lookup], [data-strong], [data-morph], [data-twot], [data-bdb], [data-ln], [data-gk], [data-hgk]');
      if (dctLink) {
        ev.preventDefault();
        ev.stopPropagation();
        const rawTerm =
          dctLink.getAttribute('data-dct-lookup') ||
          dctLink.getAttribute('data-strong') ||
          dctLink.getAttribute('data-morph') ||
          dctLink.getAttribute('data-twot') ||
          dctLink.getAttribute('data-bdb') ||
          dctLink.getAttribute('data-ln') ||
          dctLink.getAttribute('data-gk') ||
          dctLink.getAttribute('data-hgk') ||
          '';
        const cleanTerm = String(rawTerm).trim();
        if (!cleanTerm) return;

        // Verifica se é referência bíblica disfarçada em link de dicionário
        if (/^#?(?:rx|b|v)[\s.:_-]*(?:\d|[A-Za-zÀ-ÿ])|^tw:\/\/bible|^bible:/i.test(cleanTerm)) {
          const parsed = parseBibleReference(cleanTerm, { allowChapterOnly: true });
          if (parsed && parsed.book) {
            bibleJumpBack = {
              book: state.book,
              chapter: state.chapter,
              verse: state.verse,
              label: formatReference(state.book, state.chapter, state.verse)
            };
            state.book = parsed.book;
            state.chapter = parsed.chapter || 1;
            state.verse = parsed.verse || 1;
            loadCurrentChapter({ scrollToVerse: state.verse });
            return;
          }
        }

        const tok = classifyManualQueryToken(cleanTerm, state.dictLangFilter !== 'all' ? state.dictLangFilter : 'pt');
        if (tok) {
          inspection = {
            book: state.book,
            chapter: state.chapter,
            verse: state.verse,
            surfaceTitle: tok.display,
            tokens: [tok],
            activeTokenId: tok.id,
            supportLabel: ''
          };
          renderInspectorAndHits();
          runDictionaryLookupForActiveToken({ keepSelectedDict: false });
        }
      }
    });
  }

  function applyPreset(preset) {
    if (!preset) return;
    if (preset.biblePath && store.getBibles().some((b) => b.path === preset.biblePath)) {
      state.biblePath = preset.biblePath;
    }
    if (Array.isArray(preset.dictPaths) && preset.dictPaths[0] && store.getDictionaries().some((d) => d.path === preset.dictPaths[0])) {
      state.dictPath = preset.dictPaths[0];
    }
    if (preset.dictLanguageFilter) state.dictLangFilter = preset.dictLanguageFilter;
    if (preset.layoutMode) state.layoutMode = preset.layoutMode;
    state.swapped = Boolean(preset.swapped);

    if (preset.supportBibleOtPath !== undefined || preset.supportBibleNtPath !== undefined) {
      setLinguisticSupportSettings({
        supportBibleOtPath: preset.supportBibleOtPath || '',
        supportBibleNtPath: preset.supportBibleNtPath || ''
      });
    }

    emitState();
    applySplitClasses();
    renderToolbarOnly();
    renderBibleHeaderOnly();
    renderDictHeaderOnly();
    loadCurrentChapter({ scrollToVerse: state.verse });
    eventBus.emit(EVENTS.TOAST, `Conjunto "${preset.name}" aplicado.`);
  }

  function onResize() {
    if (!destroyed && state.layoutMode === 'auto') {
      applySplitClasses();
    }
  }
  window.addEventListener('resize', onResize, { passive: true });

  renderShell();
  loadCurrentChapter({ scrollToVerse: state.verse });

  return {
    getState() {
      return { ...state };
    },
    selectBible(path) {
      if (!path) return;
      state.biblePath = path;
      emitState();
      renderBibleHeaderOnly();
      loadCurrentChapter({ scrollToVerse: state.verse });
    },
    selectDictionary(path) {
      if (!path) return;
      openSpecificDictionaryForToken(path);
    },
    applyPreset,
    refreshCatalog() {
      clearExegesisInspectorCache();
      renderToolbarOnly();
      renderBibleHeaderOnly();
      renderDictHeaderOnly();
      if (getActiveToken()) {
        runDictionaryLookupForActiveToken({ keepSelectedDict: true });
      }
    },
    destroy() {
      destroyed = true;
      abortHitsScan();
      window.removeEventListener('resize', onResize);
    }
  };
}

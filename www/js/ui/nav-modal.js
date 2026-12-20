import { nativeBridge } from '../bridge/native-bridge.js';
import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import {
  getBookMeta,
  isDeuterocanonicalBook,
  isDeuterocanonicalChapter,
  isDeuterocanonicalVerse,
  sortBooksCanonicalOrder
} from '../core/canon.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import { myswordCommentaryAdapter } from '../formats/mysword-commentary.js';
import { isWikipediaModule } from '../formats/wikipedia-service.js';
import { detectModuleMixedDeuterocanon } from '../formats/deuterocanon-service.js';
import { escapeHtml, normalizeAsciiFold as normalizeSearch } from '../core/html-utils.js';

// Lote A19: quebra do ciclo nav-modal <-> reader-view. Quem conhece o
// leitor (app.js) registra o carregador de livros/capítulos; sem registro
// (entrada fora do app), o import dinâmico preserva o comportamento.
let bibleNavigationLoader = null;
export function registerBibleNavigationLoader(loader) {
  if (loader && typeof loader.loadBooksForBible === 'function'
      && typeof loader.loadChaptersForBible === 'function') {
    bibleNavigationLoader = loader;
  }
}
async function loadBooksForBible(bible) {
  if (bibleNavigationLoader) return bibleNavigationLoader.loadBooksForBible(bible);
  const mod = await import('./reader-view.js');
  return mod.loadBooksForBible(bible);
}
async function loadChaptersForBible(bible, bookId) {
  if (bibleNavigationLoader) return bibleNavigationLoader.loadChaptersForBible(bible, bookId);
  const mod = await import('./reader-view.js');
  return mod.loadChaptersForBible(bible, bookId);
}
import {
  normalizeLookupTerm,
  normalizeDictSearchOptions
} from '../formats/mysword-dictionary.js';
import {
  findDictionariesWithTerm,
  getCachedDictionariesWithTerm,
  parseBibleReference
} from '../formats/dictionary-lookup.js';

let activeKeyHandler = null;
let activeCleanup = null;
let modalAiQuickHandler = null;

export function setModalAiQuickHandler(fn) {
  modalAiQuickHandler = typeof fn === 'function' ? fn : null;
}

function ensureNavModalStyles() {
  if (typeof document === 'undefined') return;
  let st = document.getElementById('nav-modal-deuterocanon-styles');
  if (!st) {
    st = document.createElement('style');
    st.id = 'nav-modal-deuterocanon-styles';
    document.head.appendChild(st);
  }

  st.textContent = `
    :root {
      --dc-color: #8b2f4b;
      --dc-bg: rgba(139, 47, 75, 0.09);
      --dc-border: rgba(139, 47, 75, 0.36);
      --dc-active-bg: #8b2f4b;
      --dc-active-text: #ffffff;
    }
    [data-theme="dark"],
    [data-theme="midnight"],
    [data-theme="oled"] {
      --dc-color: #f0a3bc;
      --dc-bg: rgba(240, 163, 188, 0.14);
      --dc-border: rgba(240, 163, 188, 0.4);
      --dc-active-bg: #c44d73;
      --dc-active-text: #ffffff;
    }
    .grid-chip.is-deuterocanonical {
      position: relative;
      color: var(--dc-color);
      background: var(--dc-bg);
      border-color: var(--dc-border);
      font-weight: 600;
    }
    .grid-chip.is-deuterocanonical::after {
      content: '';
      position: absolute;
      top: 5px;
      right: 5px;
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--dc-color);
    }
    .grid-chip.is-deuterocanonical.active {
      color: var(--dc-active-text);
      background: var(--dc-active-bg);
      border-color: var(--dc-active-bg);
    }
    .grid-chip.is-deuterocanonical.active::after {
      background: var(--dc-active-text);
    }
    .cmt-loc-tools {
      position: sticky;
      top: 0;
      z-index: 4;
      background: var(--bg-surface);
      padding: 2px 0 10px;
      margin-bottom: 6px;
      border-bottom: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .cmt-loc-jump-row {
      display: grid;
      grid-template-columns: minmax(0, 1.45fr) minmax(0, 0.85fr);
      gap: 7px;
    }
    .cmt-loc-select {
      width: 100%;
      height: 36px;
      padding: 0 9px;
      border-radius: 9px;
      border: 1px solid var(--border);
      background-color: var(--bg-app);
      color: var(--text-main);
      font-family: var(--font-ui);
      font-size: 13px;
      font-weight: 600;
      box-sizing: border-box;
    }
    .cmt-loc-select option {
      background-color: var(--bg-surface);
      color: var(--text-main);
    }
    .cmt-loc-search-row {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .cmt-loc-search-input {
      flex: 1 1 auto;
      min-width: 0;
      height: 36px;
      padding: 0 11px;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      color: var(--text-main);
      font-family: var(--font-ui);
      font-size: 13.5px;
      font-weight: 500;
      box-sizing: border-box;
      outline: none;
    }
    .cmt-loc-search-input:focus {
      border-color: var(--accent);
      background: var(--bg-surface);
    }
    .cmt-loc-go-btn {
      height: 36px;
      padding: 0 12px;
      border-radius: 9px;
      border: 1px solid var(--accent);
      background: var(--accent);
      color: var(--accent-text, #ffffff);
      font-family: var(--font-ui);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      flex-shrink: 0;
    }
    .nav-mode-row { display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:10px; }
    .nav-mode-label { font-size:12.5px; font-weight:700; letter-spacing:.04em;
      text-transform:uppercase; color:var(--text-muted); }
    .nav-mode-pill { border:1.5px solid var(--border); background:var(--bg-surface);
      color:var(--text-main); border-radius:999px; padding:9px 15px; font-size:14.5px;
      cursor:pointer; min-height:44px; }
    .nav-mode-pill.is-active { background:var(--accent); border-color:var(--accent);
      color:#fff; font-weight:700; }
    .modal-sheet.nav-cols-sheet { width:min(96vw, 880px) !important; max-width:min(96vw, 880px) !important; }
    .nav-loc-cols { display:grid; grid-template-columns:1.25fr .8fr .8fr; gap:12px; }
    .nav-loc-col { border-left:1px solid var(--border); padding-left:10px; min-width:0; }
    .nav-loc-col:first-child { border-left:0; padding-left:0; }
    .nav-loc-col h3 { font-size:12.5px; letter-spacing:.06em; text-transform:uppercase;
      color:var(--text-muted); margin:4px 0 8px; display:flex; justify-content:space-between; }
    .nav-loc-col-scroll { max-height:min(44dvh, 460px); overflow-y:auto; padding-right:4px;
      -webkit-overflow-scrolling:touch; }
    .nav-loc-item { display:block; width:100%; text-align:left; border:0; background:none;
      color:var(--text-main); padding:10px 8px; border-radius:10px; font-size:15px;
      cursor:pointer; min-height:44px; box-sizing:border-box; }
    .nav-loc-item.is-active { background:var(--accent); color:#fff; font-weight:700; }
    .nav-loc-item.is-deuterocanonical { color:var(--dc-color); font-weight:600; }
    .nav-loc-item.is-deuterocanonical.is-active { background:var(--dc-active-bg); color:var(--dc-active-text); }
    .nav-loc-selref { margin-top:14px; background:var(--accent-soft, var(--bg-soft));
      border-radius:14px; padding:14px 16px; font-size:16px; color:var(--text-main); }
    .nav-loc-go { width:100%; margin-top:12px; min-height:56px; border:0; border-radius:999px;
      background:var(--accent); color:#fff; font-size:17px; font-weight:700; cursor:pointer; }
    @media (max-width:560px) {
      .nav-loc-cols { grid-template-columns:1.15fr .75fr .75fr; gap:8px; }
      .nav-loc-item { font-size:13.5px; padding:9px 5px; }
    }
  `;
}

function matchesModuleQuery(mod, terms) {
  if (!terms.length) return true;
  const haystack = normalizeSearch(
    `${mod.abbr || ''} ${mod.title || ''} ${mod.originalAbbr || ''} ${mod.originalTitle || ''} ${mod.language || ''} ${mod.fileName || ''}`
  );
  return terms.every((term) => haystack.includes(term));
}

function buildCompactFilterSummary(opts) {
  const tags = [];
  if (opts.matchMode === 'exact') tags.push('Exata');
  else if (opts.matchMode === 'startsWith') tags.push('Início');
  if (opts.accentSensitive) tags.push('Acento');
  if (opts.caseSensitive) tags.push('Aa');
  if (opts.searchBody) tags.push('No texto');
  if (!opts.searchAltWords) tags.push('Sem sinôn.');
  if (opts.exactPhrase) tags.push('Frase');
  if (opts.favoritesOnly) tags.push('Favoritos ★');
  return tags.join(' · ');
}

function scrollChildToTop(scrollContainer, targetEl, extraTopOffset = 12) {
  if (!scrollContainer || !targetEl) return;
  const containerRect = scrollContainer.getBoundingClientRect();
  const targetRect = targetEl.getBoundingClientRect();
  const nextTop = scrollContainer.scrollTop + (targetRect.top - containerRect.top) - extraTopOffset;
  scrollContainer.scrollTop = Math.max(0, Math.round(nextTop));
}

function buildCommentarySectionKey(sec) {
  if (!sec) return '';
  return `${sec.book || 0}:${sec.chapter || 0}:${sec.chapterEnd || 0}:${sec.fromVerse || 0}:${sec.toVerse || 0}`;
}

export function closeModal() {
  if (typeof activeCleanup === 'function') {
    try {
      activeCleanup();
    } catch (err) {
      // Ignora erro na limpeza do modal anterior
    }
    activeCleanup = null;
  }

  const root = document.getElementById('modal-root');
  if (root) {
    root.classList.remove('is-open');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
  }
  if (activeKeyHandler) {
    window.removeEventListener('keydown', activeKeyHandler);
    activeKeyHandler = null;
  }
}

export function openModalShell({ title, tabsHtml = '' }) {
  closeModal();

  const root = document.getElementById('modal-root');
  if (!root) return null;

  root.innerHTML = `
    <div class="modal-backdrop" data-close-backdrop="true">
      <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <div class="modal-header">
          <h2 class="modal-title">${escapeHtml(title)}</h2>
          <div style="display:inline-flex;align-items:center;gap:6px;flex-shrink:0;">
            <button type="button" class="modal-close" data-modal-ai-quick="true" aria-label="Assistente IA e Tradutor" title="Assistente IA • Traduzir ou Ajuda desta tela" style="color:var(--accent) !important;display:inline-flex;align-items:center;justify-content:center;">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z"></path>
              </svg>
            </button>
            <button type="button" class="modal-close" data-close-modal="true" aria-label="Fechar">&times;</button>
          </div>
        </div>
        ${tabsHtml ? `<div class="modal-tabs">${tabsHtml}</div>` : ''}
        <div class="modal-body" id="modal-body"></div>
      </div>
    </div>
  `;

  root.classList.add('is-open');
  root.setAttribute('aria-hidden', 'false');

  root.querySelector('[data-close-backdrop]')?.addEventListener('click', (ev) => {
    if (ev.target && ev.target.dataset && ev.target.dataset.closeBackdrop) {
      closeModal();
    }
  });
  root.querySelector('[data-close-modal]')?.addEventListener('click', closeModal);
  root.querySelector('[data-modal-ai-quick]')?.addEventListener('click', () => {
    if (typeof modalAiQuickHandler === 'function') {
      modalAiQuickHandler();
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('app:open-ai-quick-assistant'));
    }
  });

  activeKeyHandler = (ev) => {
    if (ev.key === 'Escape') {
      if (document.getElementById('ai-quick-overlay')) return;
      closeModal();
    }
  };
  window.addEventListener('keydown', activeKeyHandler);

  return {
    root,
    sheet: root.querySelector('.modal-sheet'),
    body: root.querySelector('#modal-body')
  };
}

export function openFootnoteModal(refLabel, text) {
  const modal = openModalShell({ title: `Nota — ${refLabel}` });
  if (!modal || !modal.body) return;

  modal.body.innerHTML = `<div class="footnote-box">${escapeHtml(text)}</div>`;
}

function openModulePickerModal({
  title,
  emptyTitle,
  emptyDesc,
  unitLabel,
  areaKey = 'bible',
  getList,
  getActive,
  onSelect,
  onOpenSources
}) {
  const modal = openModalShell({ title });
  if (!modal || !modal.body) return;

  if (!getList().length) {
    modal.body.innerHTML = `
      <div class="empty-state">
        <h2>${escapeHtml(emptyTitle)}</h2>
        <p>${escapeHtml(emptyDesc)}</p>
        <button type="button" class="primary-btn" id="btn-go-sources">Configurar Fontes</button>
      </div>
    `;
    modal.body.querySelector('#btn-go-sources')?.addEventListener('click', () => {
      closeModal();
      if (onOpenSources) onOpenSources();
    });
    return;
  }

  let searchQuery = '';

  modal.body.innerHTML = `
    <div class="picker-search-wrap" id="mod-search-wrap">
      <div class="search-input-box">
        <input
          type="search"
          id="mod-search-input"
          class="search-input"
          placeholder="Buscar por abreviação, descrição ou arquivo..."
          autocomplete="off"
          autocorrect="off"
          spellcheck="false"
        />
        <button type="button" id="mod-search-clear" class="search-clear-btn hidden" aria-label="Limpar busca">&times;</button>
      </div>
      <div class="picker-meta" id="mod-picker-meta"></div>
    </div>
    <div class="module-list" id="mod-picker-list"></div>
    <div style="margin-top: 14px; display: flex; justify-content: flex-end;">
      <button type="button" class="secondary-btn" id="btn-manage-sources">Gerenciar fontes</button>
    </div>
  `;

  const searchWrap = modal.body.querySelector('#mod-search-wrap');
  const inputEl = modal.body.querySelector('#mod-search-input');
  const clearBtn = modal.body.querySelector('#mod-search-clear');
  const metaEl = modal.body.querySelector('#mod-picker-meta');
  const listEl = modal.body.querySelector('#mod-picker-list');

  function scrollActiveToTop() {
    window.requestAnimationFrame(() => {
      const activeRow = listEl && listEl.querySelector('.module-row.active');
      if (!activeRow) return;
      const stickyOffset = (searchWrap ? searchWrap.offsetHeight : 0) + 8;
      scrollChildToTop(modal.body, activeRow, stickyOffset);
    });
  }

  function renderRows() {
    const items = getList();
    const active = getActive();
    const sortBy = store.getAreaModuleDisplay(areaKey);
    const sortLabel = sortBy === 'title' ? 'Descrição' : 'Abreviação';

    const norm = normalizeSearch(searchQuery);
    const terms = norm ? norm.split(/\s+/).filter(Boolean) : [];
    const filtered = items.filter((m) => matchesModuleQuery(m, terms));

    clearBtn?.classList.toggle('hidden', !searchQuery.length);

    if (metaEl) {
      metaEl.textContent = terms.length
        ? `${filtered.length} de ${items.length} ${unitLabel} • Ordem: ${sortLabel}`
        : `${items.length} ${unitLabel} • Ordem: ${sortLabel}`;
    }

    if (!listEl) return;

    if (!filtered.length) {
      listEl.innerHTML = `<div class="picker-empty">Nenhum módulo encontrado para "${escapeHtml(searchQuery.trim())}".</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((m) => {
      const isActive = active && active.path === m.path;
      const mainLabel = sortBy === 'title' ? (m.title || m.abbr) : (m.abbr || m.title);
      const secondaryLabel = sortBy === 'title' ? (m.abbr || '') : (m.title || '');
      const extraMeta = isWikipediaModule(m)
        ? 'Online • Pesquisa livre'
        : [m.language, m.hasStrongs ? 'Strong' : ''].filter(Boolean).join(' • ');
      const fileLine = isWikipediaModule(m)
        ? extraMeta
        : [m.fileName, extraMeta].filter(Boolean).join(' • ');

      return `
        <div class="module-row ${isActive ? 'active' : ''}">
          <button type="button" class="row-main" data-select-path="${escapeHtml(m.path)}">
            <div class="row-title">${escapeHtml(mainLabel)}</div>
            ${secondaryLabel ? `<div class="row-sub">${escapeHtml(secondaryLabel)}</div>` : ''}
            ${fileLine ? `<div class="row-file">${escapeHtml(fileLine)}</div>` : ''}
          </button>
          <button
            type="button"
            class="fav-btn ${m.isFavorite ? 'is-fav' : ''}"
            data-fav-id="${m.id}"
            data-fav-path="${escapeHtml(m.path)}"
            data-fav-next="${m.isFavorite ? '0' : '1'}"
            aria-label="Favoritar módulo"
          >${m.isFavorite ? '&#9733;' : '&#9734;'}</button>
        </div>
      `;
    }).join('');
  }

  inputEl?.addEventListener('input', (ev) => {
    searchQuery = ev.target.value || '';
    renderRows();
    if (searchQuery.trim()) {
      modal.body.scrollTop = 0;
    } else {
      scrollActiveToTop();
    }
  });

  clearBtn?.addEventListener('click', () => {
    searchQuery = '';
    if (inputEl) {
      inputEl.value = '';
      inputEl.focus();
    }
    renderRows();
    scrollActiveToTop();
  });

  listEl?.addEventListener('click', async (ev) => {
    const favBtn = ev.target.closest('[data-fav-id]');
    if (favBtn) {
      const favPath = favBtn.getAttribute('data-fav-path') || '';
      const nextFav = favBtn.dataset.favNext === '1';
      if (isWikipediaModule(favPath)) {
        store.setWikipediaFavorite(nextFav);
        renderRows();
        return;
      }
      try {
        const res = await nativeBridge.setModuleFavorite(
          Number(favBtn.dataset.favId),
          nextFav
        );
        if (res && Array.isArray(res.modules)) {
          store.setModulesOnly(res.modules);
        }
        renderRows();
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, err.message || 'Erro ao favoritar módulo.');
      }
      return;
    }

    const selectBtn = ev.target.closest('[data-select-path]');
    if (selectBtn) {
      onSelect(selectBtn.dataset.selectPath);
      closeModal();
    }
  });

  modal.body.querySelector('#btn-manage-sources')?.addEventListener('click', () => {
    closeModal();
    if (onOpenSources) onOpenSources();
  });

  renderRows();
  scrollActiveToTop();
}

export function openBiblePickerModal({ onOpenSources } = {}) {
  openModulePickerModal({
    title: 'Selecionar Bíblia',
    emptyTitle: 'Nenhuma Bíblia registrada',
    emptyDesc: 'Adicione um arquivo .bbl.mybible ou uma pasta em Configurações → Fontes.',
    unitLabel: 'Bíblia(s)',
    areaKey: 'bible',
    getList: () => store.getBibles(),
    getActive: () => store.getActiveBible(),
    onSelect: (path) => store.setActiveModule(path),
    onOpenSources
  });
}

export function openDictionaryPickerModal({
  onOpenSources,
  filterTerm = '',
  searchBody = false,
  searchOptions = null,
  onSelectDictionary = null
} = {}) {
  const cleanFilter = normalizeLookupTerm(filterTerm);
  const effectiveSearchOpts = normalizeDictSearchOptions(
    searchOptions ? searchOptions : { searchBody }
  );

  if (!cleanFilter) {
    openModulePickerModal({
      title: 'Selecionar Dicionário',
      emptyTitle: 'Nenhum Dicionário registrado',
      emptyDesc: 'Adicione um arquivo .dct.mybible ou uma pasta em Configurações → Fontes.',
      unitLabel: 'Dicionário(s)',
      areaKey: 'dictionary',
      getList: () => store.getDictionaries(),
      getActive: () => store.getActiveDictionary(),
      onSelect: (path) => {
        if (typeof onSelectDictionary === 'function') {
          onSelectDictionary(path, { matchedWord: '', keepFilterTerm: false });
        } else {
          store.setActiveDictionary(path, { explicit: true });
        }
      },
      onOpenSources
    });
    return;
  }

  const allDictsInitial = store.getDictionaries();
  const localDictsInitial = allDictsInitial.filter((m) => !isWikipediaModule(m));
  const modal = openModalShell({ title: `Dicionários — "${cleanFilter}"` });
  if (!modal || !modal.body) return;

  if (!allDictsInitial.length) {
    modal.body.innerHTML = `
      <div class="empty-state">
        <h2>Nenhum Dicionário registrado</h2>
        <p>Adicione um arquivo .dct.mybible ou uma pasta em Configurações → Fontes.</p>
        <button type="button" class="primary-btn" id="btn-go-sources">Configurar Fontes</button>
      </div>
    `;
    modal.body.querySelector('#btn-go-sources')?.addEventListener('click', () => {
      closeModal();
      if (onOpenSources) onOpenSources();
    });
    return;
  }

  const targetPoolInitial = effectiveSearchOpts.favoritesOnly
    ? localDictsInitial.filter((m) => m.isFavorite)
    : localDictsInitial;
  const activeFilterSummary = buildCompactFilterSummary(effectiveSearchOpts);

  let searchQuery = '';
  let filterEnabled = true;
  let scanController = null;
  let scanDone = 0;
  let scanTotal = targetPoolInitial.length;
  let isScanning = false;
  let matchedEntries = [];

  const cachedMatches = getCachedDictionariesWithTerm(
    localDictsInitial,
    cleanFilter,
    effectiveSearchOpts
  );
  if (cachedMatches) {
    matchedEntries = cachedMatches;
    scanDone = scanTotal;
    isScanning = false;
  } else if (scanTotal === 0) {
    matchedEntries = [];
    scanDone = 0;
    isScanning = false;
  } else {
    isScanning = true;
  }

  modal.body.innerHTML = `
    <div class="picker-search-wrap" id="mod-search-wrap">
      <div class="search-input-box">
        <input
          type="search"
          id="mod-search-input"
          class="search-input"
          placeholder="Filtrar nome do dicionário..."
          autocomplete="off"
          autocorrect="off"
          spellcheck="false"
        />
        <button type="button" id="mod-search-clear" class="search-clear-btn hidden" aria-label="Limpar busca">&times;</button>
      </div>
      <div class="picker-meta" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <span id="mod-picker-meta"></span>
        <button type="button" class="secondary-btn" id="btn-toggle-dict-filter" style="padding:3px 10px;font-size:12px;min-height:28px;">
          Ver todos (${allDictsInitial.length})
        </button>
      </div>
      ${activeFilterSummary ? `<div class="picker-meta" id="mod-filter-summary" style="margin-top:2px;color:var(--accent);">Filtros: ${escapeHtml(activeFilterSummary)}</div>` : ''}
    </div>
    <div class="module-list" id="mod-picker-list"></div>
    <div style="margin-top: 14px; display: flex; justify-content: flex-end;">
      <button type="button" class="secondary-btn" id="btn-manage-sources">Gerenciar fontes</button>
    </div>
  `;

  const searchWrap = modal.body.querySelector('#mod-search-wrap');
  const inputEl = modal.body.querySelector('#mod-search-input');
  const clearBtn = modal.body.querySelector('#mod-search-clear');
  const metaEl = modal.body.querySelector('#mod-picker-meta');
  const summaryEl = modal.body.querySelector('#mod-filter-summary');
  const toggleFilterBtn = modal.body.querySelector('#btn-toggle-dict-filter');
  const listEl = modal.body.querySelector('#mod-picker-list');

  function scrollActiveToTop() {
    window.requestAnimationFrame(() => {
      const activeRow = listEl && listEl.querySelector('.module-row.active');
      if (!activeRow) return;
      const stickyOffset = (searchWrap ? searchWrap.offsetHeight : 0) + 8;
      scrollChildToTop(modal.body, activeRow, stickyOffset);
    });
  }

  function getFreshMatchedEntries() {
    const allDicts = store.getDictionaries();
    const byPath = new Map(allDicts.map((m) => [m.path, m]));
    const origOrder = new Map(allDicts.map((m, idx) => [m.path, idx]));
    const matchPriority = { exact: 0, prefix: 1, title: 2, body: 3 };

    return matchedEntries
      .map((item) => {
        const freshMod = byPath.get(item.module.path);
        if (!freshMod) return null;
        return {
          module: freshMod,
          word: item.word,
          matchType: item.matchType
        };
      })
      .filter(Boolean)
      .sort((a, b) => {
        const favDiff = Number(Boolean(b.module.isFavorite)) - Number(Boolean(a.module.isFavorite));
        if (favDiff !== 0) return favDiff;
        const pa = matchPriority[a.matchType] ?? 9;
        const pb = matchPriority[b.matchType] ?? 9;
        if (pa !== pb) return pa - pb;
        return (origOrder.get(a.module.path) ?? 999999) - (origOrder.get(b.module.path) ?? 999999);
      });
  }

  function renderRows() {
    const allDicts = store.getDictionaries();
    const active = store.getActiveDictionary();
    const sortBy = store.getAreaModuleDisplay('dictionary');
    const sortLabel = sortBy === 'title' ? 'Descrição' : 'Abreviação';

    const freshMatches = getFreshMatchedEntries();
    const matchByPath = new Map(freshMatches.map((item) => [item.module.path, item]));
    const baseItems = filterEnabled ? freshMatches.map((item) => item.module) : allDicts;

    const norm = normalizeSearch(searchQuery);
    const terms = norm ? norm.split(/\s+/).filter(Boolean) : [];
    const filtered = baseItems.filter((m) => matchesModuleQuery(m, terms));

    clearBtn?.classList.toggle('hidden', !searchQuery.length);

    if (summaryEl) {
      summaryEl.classList.toggle('hidden', !filterEnabled);
    }

    if (toggleFilterBtn) {
      toggleFilterBtn.textContent = filterEnabled
        ? `Ver todos (${allDicts.length})`
        : `Só com "${cleanFilter}"`;
    }

    if (metaEl) {
      if (filterEnabled) {
        if (isScanning) {
          metaEl.textContent = `Verificando ${scanDone}/${scanTotal} • ${freshMatches.length} com "${cleanFilter}"`;
        } else {
          const hiddenCount = Math.max(0, allDicts.length - freshMatches.length);
          metaEl.textContent = terms.length
            ? `${filtered.length} de ${freshMatches.length} com "${cleanFilter}"`
            : `${freshMatches.length} com "${cleanFilter}" (${hiddenCount} ${Number(hiddenCount)===1?'oculto':'ocultos'})`;
        }
      } else {
        metaEl.textContent = terms.length
          ? `${filtered.length} de ${allDicts.length} ${Number(allDicts.length)===1?'Dicionário':'Dicionários'} • Ordem: ${sortLabel}`
          : `${allDicts.length} ${Number(allDicts.length)===1?'Dicionário':'Dicionários'} • Ordem: ${sortLabel}`;
      }
    }

    if (!listEl) return;

    if (!filtered.length) {
      if (filterEnabled && isScanning) {
        listEl.innerHTML = `<div class="picker-empty">Procurando "${escapeHtml(cleanFilter)}" nos dicionários (${scanDone}/${scanTotal})...</div>`;
        return;
      }
      if (filterEnabled && !terms.length) {
        const emptyMsg = effectiveSearchOpts.favoritesOnly && scanTotal === 0
          ? 'Nenhum dicionário marcado como favorito.'
          : `Nenhum dicionário possui "${escapeHtml(cleanFilter)}" com os filtros ativos.`;
        listEl.innerHTML = `
          <div class="picker-empty">
            <p style="margin:0 0 10px;">${emptyMsg}</p>
            <button type="button" class="secondary-btn" id="btn-show-all-empty">Mostrar todos os dicionários</button>
          </div>
        `;
        listEl.querySelector('#btn-show-all-empty')?.addEventListener('click', () => {
          filterEnabled = false;
          renderRows();
          scrollActiveToTop();
        });
        return;
      }
      listEl.innerHTML = `<div class="picker-empty">Nenhum dicionário encontrado para "${escapeHtml(searchQuery.trim())}".</div>`;
      return;
    }

    const matchLabels = {
      exact: 'Exato',
      prefix: 'Início',
      title: 'Título',
      body: 'No texto'
    };

    listEl.innerHTML = filtered.map((m) => {
      const isActive = active && active.path === m.path;
      const mainLabel = sortBy === 'title' ? (m.title || m.abbr) : (m.abbr || m.title);
      const secondaryLabel = sortBy === 'title' ? (m.abbr || '') : (m.title || '');
      const matchInfo = filterEnabled ? matchByPath.get(m.path) : null;
      const matchLine = matchInfo
        ? `Verbete: ${matchInfo.word} (${matchLabels[matchInfo.matchType] || 'Encontrado'})`
        : '';
      const extraMeta = isWikipediaModule(m)
        ? 'Online • Pesquisa livre'
        : [m.language, m.hasStrongs ? 'Strong' : ''].filter(Boolean).join(' • ');
      const fileLine = isWikipediaModule(m)
        ? extraMeta
        : [m.fileName, extraMeta].filter(Boolean).join(' • ');

      return `
        <div class="module-row ${isActive ? 'active' : ''}">
          <button type="button" class="row-main" data-select-path="${escapeHtml(m.path)}">
            <div class="row-title">${escapeHtml(mainLabel)}</div>
            ${secondaryLabel ? `<div class="row-sub">${escapeHtml(secondaryLabel)}</div>` : ''}
            ${matchLine ? `<div class="row-file" style="color:var(--accent);font-weight:600;">${escapeHtml(matchLine)}</div>` : ''}
            ${fileLine ? `<div class="row-file">${escapeHtml(fileLine)}</div>` : ''}
          </button>
          <button
            type="button"
            class="fav-btn ${m.isFavorite ? 'is-fav' : ''}"
            data-fav-id="${m.id}"
            data-fav-path="${escapeHtml(m.path)}"
            data-fav-next="${m.isFavorite ? '0' : '1'}"
            aria-label="Favoritar módulo"
          >${m.isFavorite ? '&#9733;' : '&#9734;'}</button>
        </div>
      `;
    }).join('');
  }

  function startScanIfNeeded() {
    if (!isScanning) return;
    if (scanController) scanController.abort();
    scanController = new AbortController();
    const signal = scanController.signal;
    const active = store.getActiveDictionary();

    activeCleanup = () => {
      if (scanController) {
        scanController.abort();
        scanController = null;
      }
    };

    findDictionariesWithTerm(store.getDictionaries().filter((m) => !isWikipediaModule(m)), cleanFilter, {
      ...effectiveSearchOpts,
      activePath: active ? active.path : '',
      concurrency: 4,
      signal,
      onProgress: (done, total, partial) => {
        if (signal.aborted) return;
        scanDone = done;
        scanTotal = total;
        matchedEntries = partial;
        renderRows();
      }
    })
      .then((finalList) => {
        if (signal.aborted) return;
        isScanning = false;
        scanDone = scanTotal;
        matchedEntries = finalList;
        renderRows();
        if (!searchQuery.trim() && filterEnabled) {
          scrollActiveToTop();
        }
      })
      .catch(() => {
        if (signal.aborted) return;
        isScanning = false;
        renderRows();
      });
  }

  toggleFilterBtn?.addEventListener('click', () => {
    filterEnabled = !filterEnabled;
    renderRows();
    if (!searchQuery.trim()) {
      scrollActiveToTop();
    }
  });

  inputEl?.addEventListener('input', (ev) => {
    searchQuery = ev.target.value || '';
    renderRows();
    if (searchQuery.trim()) {
      modal.body.scrollTop = 0;
    } else {
      scrollActiveToTop();
    }
  });

  clearBtn?.addEventListener('click', () => {
    searchQuery = '';
    if (inputEl) {
      inputEl.value = '';
      inputEl.focus();
    }
    renderRows();
    scrollActiveToTop();
  });

  listEl?.addEventListener('click', async (ev) => {
    const favBtn = ev.target.closest('[data-fav-id]');
    if (favBtn) {
      const favPath = favBtn.getAttribute('data-fav-path') || '';
      const nextFav = favBtn.dataset.favNext === '1';
      if (isWikipediaModule(favPath)) {
        store.setWikipediaFavorite(nextFav);
        renderRows();
        return;
      }
      try {
        const res = await nativeBridge.setModuleFavorite(
          Number(favBtn.dataset.favId),
          nextFav
        );
        if (res && Array.isArray(res.modules)) {
          store.setModulesOnly(res.modules);
        }
        renderRows();
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, err.message || 'Erro ao favoritar módulo.');
      }
      return;
    }

    const selectBtn = ev.target.closest('[data-select-path]');
    if (selectBtn) {
      const selectedPath = selectBtn.dataset.selectPath;
      const freshMatches = getFreshMatchedEntries();
      const matchInfo = filterEnabled
        ? freshMatches.find((item) => item.module.path === selectedPath)
        : null;

      if (typeof onSelectDictionary === 'function') {
        onSelectDictionary(selectedPath, {
          matchedWord: matchInfo ? matchInfo.word : '',
          keepFilterTerm: Boolean(filterEnabled && matchInfo)
        });
      } else {
        store.setActiveDictionary(selectedPath, { explicit: true });
      }
      closeModal();
    }
  });

  modal.body.querySelector('#btn-manage-sources')?.addEventListener('click', () => {
    closeModal();
    if (onOpenSources) onOpenSources();
  });

  renderRows();
  if (!isScanning) {
    scrollActiveToTop();
  } else {
    startScanIfNeeded();
  }
}

export async function openLocationPickerModal({
  mode = '',
  initialTab = 'books',
  bibleModule = null,
  commentaryModule = null,
  currentLocation = null,
  onSelectLocation = null,
  onSelectCommentarySection = null
} = {}) {
  ensureNavModalStyles();

  const isCommentaryMode = mode === 'commentary' || (!mode && store.getActiveMode() === 'commentary');
  const bible = bibleModule || store.getActiveBible();
  const commentary = commentaryModule || store.getActiveCommentary();

  if (!bible && !(isCommentaryMode && commentary)) {
    eventBus.emit(EVENTS.TOAST, 'Adicione uma Bíblia antes de navegar.');
    return;
  }

  const globalState = store.getState();
  const startBook = Number(currentLocation && currentLocation.book) || Number(globalState.book) || 1;
  const startChapter = Number(currentLocation && currentLocation.chapter) || Number(globalState.chapter) || 1;
  const startVerse = Number(currentLocation && currentLocation.verse) || Number(globalState.verse) || 1;

  const validTabs = isCommentaryMode
    ? ['books', 'chapters', 'verses', 'commentaries']
    : ['books', 'chapters', 'verses'];
  let activeTab = validTabs.includes(initialTab) ? initialTab : 'books';
  let chosenBook = startBook;
  let chosenChapter = startChapter;
  let chosenVerse = startVerse;
  // Exemplo 2 escolhido pelo Fabio (19/12/2026) com a condição de
  // alternar entre os dois modos no próprio menu: 'colunas' (três
  // colunas Livros/Capítulos/Versículos) e 'pilulas' (modo atual).
  // A escolha fica salva no aparelho.
  const NAV_MODE_KEY = 'gobible_ir_passagem_modo_v1';
  let navMode = 'colunas';
  try {
    const savedMode = window.localStorage.getItem(NAV_MODE_KEY);
    if (savedMode === 'pilulas' || savedMode === 'colunas') navMode = savedMode;
  } catch (err) { /* sem persistência: fica o padrão escolhido */ }
  let colChapters = [];
  let colVerses = [];
  let tabRenderSeq = 0;
  let cmtScrollListener = null;

  const modal = openModalShell({
    title: 'Ir para passagem',
    tabsHtml: `
      <button type="button" class="modal-tab${activeTab === 'books' ? ' active' : ''}" data-loc-tab="books">Livros</button>
      <button type="button" class="modal-tab${activeTab === 'chapters' ? ' active' : ''}" data-loc-tab="chapters">Capítulos</button>
      <button type="button" class="modal-tab${activeTab === 'verses' ? ' active' : ''}" data-loc-tab="verses">Versículos</button>
      ${isCommentaryMode ? `<button type="button" class="modal-tab${activeTab === 'commentaries' ? ' active' : ''}" data-loc-tab="commentaries">Comentários</button>` : ''}
    `
  });
  if (!modal || !modal.body) return;

  function detachCmtScroll() {
    if (cmtScrollListener && modal.body) {
      modal.body.removeEventListener('scroll', cmtScrollListener);
      cmtScrollListener = null;
    }
  }

  activeCleanup = () => {
    tabRenderSeq++;
    detachCmtScroll();
  };

  function commitLocation(bookId, chapterNum, verseNum = 1) {
    const b = Number(bookId) || 1;
    const c = Number(chapterNum) || 1;
    const v = Number(verseNum) > 0 ? Number(verseNum) : 1;
    closeModal();
    if (typeof onSelectLocation === 'function') {
      onSelectLocation({ book: b, chapter: c, verse: v });
    } else {
      store.setLocation(b, c, v);
    }
  }

  async function resolveAvailableBooks() {
    if (bible) {
      const nativeList = await loadBooksForBible(bible).catch(() => []);
      if (nativeList.length) {
        return sortBooksCanonicalOrder(nativeList, { integrateDeuterocanon: true });
      }
    }
    if (isCommentaryMode && commentary) {
      const cmtBooks = await myswordCommentaryAdapter.getAvailableBooks(commentary.path).catch(() => []);
      return sortBooksCanonicalOrder(cmtBooks, { integrateDeuterocanon: true });
    }
    return [];
  }

  async function resolveAvailableChapters(bookId) {
    if (bible) {
      const nativeChaps = await loadChaptersForBible(bible, bookId).catch(() => []);
      if (nativeChaps.length) return nativeChaps;
    }
    if (isCommentaryMode && commentary) {
      return myswordCommentaryAdapter.getChaptersForBook(commentary.path, bookId).catch(() => []);
    }
    return [];
  }

  const books = await resolveAvailableBooks();
  if (!modal.body.isConnected) return;

  const mixedDc = bible ? await detectModuleMixedDeuterocanon(bible, books) : { hasDanielDc: false, hasEstherDc: false };
  if (!modal.body.isConnected) return;

  if (!books.length && !isCommentaryMode) {
    modal.body.innerHTML = '<p>Nenhum livro encontrado neste módulo.</p>';
    return;
  }
  if (books.length && !books.includes(chosenBook)) {
    chosenBook = books.includes(1) ? 1 : books[0];
  }

  function syncTabs() {
    modal.sheet.querySelectorAll('[data-loc-tab]').forEach((el) => {
      el.classList.toggle('active', el.dataset.locTab === activeTab);
    });
  }

  function modeSelectorHtml() {
    return `<div class="nav-mode-row" role="group" aria-label="Modo de navegação">
      <span class="nav-mode-label">Navegação</span>
      <button type="button" class="nav-mode-pill${navMode === 'pilulas' ? ' is-active' : ''}" data-nav-mode="pilulas">Pílulas</button>
      <button type="button" class="nav-mode-pill${navMode === 'colunas' ? ' is-active' : ''}" data-nav-mode="colunas">Três colunas</button>
    </div>`;
  }

  function syncModeChrome() {
    modal.sheet.classList.toggle('nav-cols-sheet', navMode === 'colunas');
    modal.sheet.querySelectorAll('[data-loc-tab]').forEach((el) => {
      const tab = el.dataset.locTab;
      el.style.display = (navMode === 'colunas' && tab !== 'commentaries') ? 'none' : '';
    });
  }

  function renderCurrentNav() {
    syncModeChrome();
    syncTabs();
    if (navMode === 'colunas' && activeTab !== 'commentaries') {
      renderColumns();
    } else if (activeTab === 'chapters') renderChapters();
    else if (activeTab === 'verses') renderVerses();
    else if (activeTab === 'commentaries') renderCommentariesTab();
    else renderBooks();
  }

  modal.body.addEventListener('click', (ev) => {
    const modeBtn = ev.target.closest('[data-nav-mode]');
    if (!modeBtn) return;
    const nextMode = modeBtn.getAttribute('data-nav-mode');
    if (nextMode !== 'pilulas' && nextMode !== 'colunas') return;
    if (nextMode === navMode && activeTab !== 'commentaries') return;
    navMode = nextMode;
    try { window.localStorage.setItem(NAV_MODE_KEY, navMode); } catch (err) { /* noop */ }
    if (activeTab === 'commentaries') activeTab = 'books';
    renderCurrentNav();
  });

  function scrollActiveChipToTop() {
    window.requestAnimationFrame(() => {
      const activeChip = modal.body.querySelector('.grid-chip.active');
      if (activeChip) {
        scrollChildToTop(modal.body, activeChip, 12);
      } else {
        modal.body.scrollTop = 0;
      }
    });
  }

  let bookFilterQuery = '';

  function renderBooks() {
    detachCmtScroll();
    tabRenderSeq++;

    if (!books.length) {
      modal.body.innerHTML = '<div class="picker-empty">Nenhum livro encontrado neste módulo.</div>';
      return;
    }

    const groups = [
      { key: 'AT', label: 'Antigo Testamento', items: [] },
      { key: 'NT', label: 'Novo Testamento', items: [] },
      { key: 'OUTRO', label: 'Outros livros', items: [] }
    ];

    const normQ = normalizeSearch(bookFilterQuery);
    const parsedDirect = bookFilterQuery.trim()
      ? parseBibleReference(bookFilterQuery.trim(), { allowChapterOnly: true, allowNumeric: false })
      : null;

    for (const bookId of books) {
      const meta = getBookMeta(bookId);
      if (normQ) {
        const hay = normalizeSearch(`${meta.name} ${meta.abbr || ''}`);
        if (!hay.includes(normQ) && !(parsedDirect && parsedDirect.book === meta.id)) {
          continue;
        }
      }
      const isDc = Boolean(
        isDeuterocanonicalBook(meta.id) ||
        (meta.id === 27 && mixedDc.hasDanielDc) ||
        (meta.id === 17 && mixedDc.hasEstherDc)
      );

      let targetKey = 'OUTRO';
      if (meta.testament === 'AT' || (meta.id >= 67 && meta.id <= 73)) {
        targetKey = 'AT';
      } else if (meta.testament === 'NT') {
        targetKey = 'NT';
      }

      const group = groups.find((g) => g.key === targetKey) || groups[2];
      group.items.push({ ...meta, isDc });
    }

    const groupsHtml = groups
      .filter((g) => g.items.length > 0)
      .map((g) => `
        <section class="ds-surface-group">
          <div class="nav-loc-head-row">
            <span class="ds-surface-title">${escapeHtml(g.label)}</span>
            <span class="ds-count-pill">${g.items.length}</span>
          </div>
          <div class="book-grid">
            ${g.items.map((b) => `
              <button
                type="button"
                class="grid-chip${b.isDc ? ' is-deuterocanonical' : ''}${b.id === chosenBook ? ' active' : ''}"
                data-pick-book="${b.id}"
              >
                ${escapeHtml(b.name)}
              </button>
            `).join('')}
          </div>
        </section>
      `).join('');

    modal.body.innerHTML = `
      ${modeSelectorHtml()}
      <div class="nav-loc-stack">
        <section class="ds-surface-group">
          <div class="nav-loc-search-row">
            <input
              type="search"
              class="nav-loc-search-input"
              id="nav-loc-book-search"
              value="${escapeHtml(bookFilterQuery)}"
              placeholder="Filtrar livro ou ir direto (ex.: Salmos 23, Jo 3:16)..."
              autocomplete="off"
              autocorrect="off"
              spellcheck="false"
            />
            ${bookFilterQuery.trim() ? '<button type="button" class="secondary-btn" id="nav-loc-book-clear" style="min-height:38px;padding:0 12px !important;">Limpar</button>' : ''}
            ${parsedDirect && parsedDirect.book > 0 && books.includes(parsedDirect.book) ? `<button type="button" class="primary-btn" id="nav-loc-book-go" style="min-height:38px;padding:0 14px !important;">Ir</button>` : ''}
          </div>
        </section>
        <div id="nav-loc-books-groups" class="nav-loc-stack">
          ${groupsHtml || '<div class="picker-empty">Nenhum livro corresponde ao filtro.</div>'}
        </div>
      </div>
    `;

    const bindBookPickers = () => {
      modal.body.querySelectorAll('[data-pick-book]').forEach((btn) => {
        btn.addEventListener('click', () => {
          chosenBook = Number(btn.dataset.pickBook);
          chosenChapter = 1;
          chosenVerse = 1;
          activeTab = 'chapters';
          syncTabs();
          renderChapters();
        });
      });
    };
    bindBookPickers();

    const searchInp = modal.body.querySelector('#nav-loc-book-search');
    searchInp?.addEventListener('input', () => {
      bookFilterQuery = searchInp.value || '';
      const pos = searchInp.selectionStart || bookFilterQuery.length;
      renderBooks();
      const nextInp = modal.body.querySelector('#nav-loc-book-search');
      if (nextInp) {
        nextInp.focus();
        try { nextInp.setSelectionRange(pos, pos); } catch {}
      }
    });
    searchInp?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        const direct = parseBibleReference((searchInp.value || '').trim(), { allowChapterOnly: true, allowNumeric: false });
        if (direct && direct.book > 0 && books.includes(direct.book)) {
          ev.preventDefault();
          commitLocation(direct.book, direct.chapter || 1, direct.verse || 1);
        }
      }
    });
    modal.body.querySelector('#nav-loc-book-clear')?.addEventListener('click', () => {
      bookFilterQuery = '';
      renderBooks();
      modal.body.querySelector('#nav-loc-book-search')?.focus();
    });
    modal.body.querySelector('#nav-loc-book-go')?.addEventListener('click', () => {
      if (parsedDirect && parsedDirect.book > 0) {
        commitLocation(parsedDirect.book, parsedDirect.chapter || 1, parsedDirect.verse || 1);
      }
    });

    if (!bookFilterQuery.trim()) {
      scrollActiveChipToTop();
    }
  }

  async function renderChapters() {
    detachCmtScroll();
    const mySeq = ++tabRenderSeq;
    modal.body.innerHTML = '<div class="picker-empty">Carregando capítulos...</div>';

    const chapters = await resolveAvailableChapters(chosenBook);
    if (mySeq !== tabRenderSeq || !modal.body.isConnected) return;

    if (chapters.length && !chapters.includes(chosenChapter)) {
      chosenChapter = chapters[0];
    }
    const meta = getBookMeta(chosenBook);

    modal.body.innerHTML = `
      ${modeSelectorHtml()}
      <div class="nav-loc-stack">
        <section class="ds-surface-group">
          <div class="nav-loc-head-row">
            <div class="nav-loc-head-title">
              <span>${escapeHtml(meta.name)}</span>
              <span class="ds-count-pill">${chapters.length} ${chapters.length === 1 ? 'capítulo' : 'capítulos'}</span>
            </div>
            <button type="button" class="secondary-btn" id="nav-loc-back-books" style="min-height:34px;padding:0 12px !important;font-size:12.5px !important;">
              Trocar livro
            </button>
          </div>
          <div class="chapter-grid">
            ${chapters.map((ch) => {
              const isDc = isDeuterocanonicalChapter(chosenBook, ch);
              const isActive = chosenBook === startBook && ch === startChapter;
              return `
                <button
                  type="button"
                  class="grid-chip${isDc ? ' is-deuterocanonical' : ''}${isActive ? ' active' : ''}"
                  data-pick-chapter="${ch}"
                >
                  ${ch}
                </button>
              `;
            }).join('')}
          </div>
        </section>
      </div>
    `;

    modal.body.querySelector('#nav-loc-back-books')?.addEventListener('click', () => {
      activeTab = 'books';
      syncTabs();
      renderBooks();
    });

    modal.body.querySelectorAll('[data-pick-chapter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chosenChapter = Number(btn.dataset.pickChapter);
        chosenVerse = 1;
        activeTab = 'verses';
        syncTabs();
        renderVerses();
      });
    });

    scrollActiveChipToTop();
  }

  async function renderVerses() {
    detachCmtScroll();
    const mySeq = ++tabRenderSeq;
    modal.body.innerHTML = '<div class="picker-empty">Carregando versículos...</div>';

    const chapters = await resolveAvailableChapters(chosenBook);
    if (mySeq !== tabRenderSeq || !modal.body.isConnected) return;

    if (chapters.length && !chapters.includes(chosenChapter)) {
      chosenChapter = chapters[0];
    }

    const meta = getBookMeta(chosenBook);
    let verseItems = [];

    if (bible) {
      try {
        const adapter = getAdapterForModule(bible);
        const queryOpts = {
          showStrongs: false,
          showMorph: false,
          showLemma: false,
          showTranslit: false,
          showGloss: false,
          showLexCodes: false,
          showFootnotes: false
        };
        let rows = [];
        if (adapter && typeof adapter.getChapterVerses === 'function') {
          rows = await adapter.getChapterVerses(bible.path, chosenBook, chosenChapter, queryOpts).catch(() => []);
        }
        if (mySeq !== tabRenderSeq || !modal.body.isConnected) return;

        const maxV = rows.reduce((acc, r) => Math.max(acc, Number(r && r.verse) || 0), 0);
        const byNum = new Map();
        for (const r of rows) {
          const vn = Number(r && r.verse);
          if (!Number.isFinite(vn) || vn <= 0) continue;
          const isDc = isDeuterocanonicalVerse(chosenBook, chosenChapter, vn, maxV);
          if (!byNum.has(vn)) {
            byNum.set(vn, { verse: vn, isDc });
          } else if (isDc) {
            byNum.get(vn).isDc = true;
          }
        }
        verseItems = Array.from(byNum.values()).sort((a, b) => a.verse - b.verse);
      } catch (err) {
        verseItems = [];
      }
    }

    if (!verseItems.length && isCommentaryMode && commentary) {
      const secs = await myswordCommentaryAdapter.getChapterSections(commentary.path, chosenBook, chosenChapter).catch(() => []);
      if (mySeq !== tabRenderSeq || !modal.body.isConnected) return;
      const vSet = new Set();
      for (const s of secs) {
        if (s.fromVerse > 0) vSet.add(s.fromVerse);
      }
      const nums = Array.from(vSet).sort((a, b) => a - b);
      const maxV = nums.length ? nums[nums.length - 1] : 0;
      verseItems = nums.map((vn) => ({
        verse: vn,
        isDc: isDeuterocanonicalVerse(chosenBook, chosenChapter, vn, maxV)
      }));
    }

    if (!verseItems.length) {
      commitLocation(chosenBook, chosenChapter, 1);
      return;
    }

    modal.body.innerHTML = `
      ${modeSelectorHtml()}
      <div class="nav-loc-stack">
        <section class="ds-surface-group">
          <div class="nav-loc-head-row">
            <div class="nav-loc-head-title">
              <span>${escapeHtml(meta.name)} ${chosenChapter}</span>
              <span class="ds-count-pill">${verseItems.length} ${verseItems.length === 1 ? 'versículo' : 'versículos'}</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <button type="button" class="secondary-btn" id="nav-loc-back-chaps" style="min-height:34px;padding:0 12px !important;font-size:12.5px !important;">
                Capítulos
              </button>
              <button type="button" class="primary-btn" id="btn-open-full-chapter" style="min-height:34px;padding:0 12px !important;font-size:12.5px !important;">
                Abrir capítulo inteiro
              </button>
            </div>
          </div>
          <div class="chapter-grid">
            ${verseItems.map((it) => {
              const isActive = chosenBook === startBook && chosenChapter === startChapter && it.verse === startVerse;
              return `
                <button
                  type="button"
                  class="grid-chip${it.isDc ? ' is-deuterocanonical' : ''}${isActive ? ' active' : ''}"
                  data-pick-verse="${it.verse}"
                >
                  ${it.verse}
                </button>
              `;
            }).join('')}
          </div>
        </section>
      </div>
    `;

    modal.body.querySelector('#nav-loc-back-chaps')?.addEventListener('click', () => {
      activeTab = 'chapters';
      syncTabs();
      renderChapters();
    });

    modal.body.querySelector('#btn-open-full-chapter')?.addEventListener('click', () => {
      commitLocation(chosenBook, chosenChapter, 1);
    });

    modal.body.querySelectorAll('[data-pick-verse]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetVerse = Number(btn.dataset.pickVerse) || 1;
        commitLocation(chosenBook, chosenChapter, targetVerse);
      });
    });

    scrollActiveChipToTop();
  }


  async function loadColumnVerses() {
    let items = [];
    if (bible) {
      try {
        const adapter = getAdapterForModule(bible);
        if (adapter && typeof adapter.getChapterVerses === 'function') {
          const rows = await adapter.getChapterVerses(bible.path, chosenBook, chosenChapter, {
            showStrongs: false, showMorph: false, showLemma: false, showTranslit: false,
            showGloss: false, showLexCodes: false, showFootnotes: false
          }).catch(() => []);
          const maxV = rows.reduce((acc, r) => Math.max(acc, Number(r && r.verse) || 0), 0);
          const byNum = new Map();
          for (const r of rows) {
            const vn = Number(r && r.verse);
            if (!Number.isFinite(vn) || vn <= 0) continue;
            const isDc = isDeuterocanonicalVerse(chosenBook, chosenChapter, vn, maxV);
            if (!byNum.has(vn)) byNum.set(vn, { verse: vn, isDc });
            else if (isDc) byNum.get(vn).isDc = true;
          }
          items = Array.from(byNum.values()).sort((a, b) => a.verse - b.verse);
        }
      } catch (err) { items = []; }
    }
    if (!items.length && isCommentaryMode && commentary) {
      const secs = await myswordCommentaryAdapter.getChapterSections(commentary.path, chosenBook, chosenChapter).catch(() => []);
      const vSet = new Set();
      for (const sec of secs) if (sec.fromVerse > 0) vSet.add(sec.fromVerse);
      const nums = Array.from(vSet).sort((a, b) => a - b);
      const maxV = nums.length ? nums[nums.length - 1] : 0;
      items = nums.map((vn) => ({ verse: vn, isDc: isDeuterocanonicalVerse(chosenBook, chosenChapter, vn, maxV) }));
    }
    return items;
  }

  async function renderColumns({ preserveScrolls = null } = {}) {
    detachCmtScroll();
    const mySeq = ++tabRenderSeq;
    if (!books.length) {
      modal.body.innerHTML = modeSelectorHtml() + '<div class="picker-empty">Nenhum livro encontrado neste módulo.</div>';
      return;
    }
    colChapters = await resolveAvailableChapters(chosenBook);
    if (mySeq !== tabRenderSeq || !modal.body.isConnected) return;
    if (colChapters.length && !colChapters.includes(chosenChapter)) chosenChapter = colChapters[0];
    colVerses = await loadColumnVerses();
    if (mySeq !== tabRenderSeq || !modal.body.isConnected) return;
    if (colVerses.length && !colVerses.some((it) => it.verse === chosenVerse)) {
      chosenVerse = colVerses[0].verse;
    }

    const normQ = normalizeSearch(bookFilterQuery);
    const parsedDirect = bookFilterQuery.trim()
      ? parseBibleReference(bookFilterQuery.trim(), { allowChapterOnly: true, allowNumeric: false })
      : null;
    const visibleBooks = books.filter((bookId) => {
      if (!normQ) return true;
      const meta = getBookMeta(bookId);
      const hay = normalizeSearch(`${meta.name} ${meta.abbr || ''}`);
      return hay.includes(normQ) || (parsedDirect && parsedDirect.book === meta.id);
    });
    const bookItemHtml = (bookId) => {
      const meta = getBookMeta(bookId);
      const isDc = Boolean(isDeuterocanonicalBook(meta.id)
        || (meta.id === 27 && mixedDc.hasDanielDc)
        || (meta.id === 17 && mixedDc.hasEstherDc));
      return `<button type="button" class="nav-loc-item${isDc ? ' is-deuterocanonical' : ''}${bookId === chosenBook ? ' is-active' : ''}" data-col-book="${bookId}">${escapeHtml(meta.name)}</button>`;
    };
    const atBooks = visibleBooks.filter((id) => { const m = getBookMeta(id); return m.testament === 'AT' || (id >= 67 && id <= 73); });
    const ntBooks = visibleBooks.filter((id) => getBookMeta(id).testament === 'NT');
    const otherBooks = visibleBooks.filter((id) => !atBooks.includes(id) && !ntBooks.includes(id));
    const bookGroupHtml = (label, items) => (items.length
      ? `<h3><span>${label}</span><span>${items.length}</span></h3>${items.map(bookItemHtml).join('')}` : '');
    const meta = getBookMeta(chosenBook);

    modal.body.innerHTML = `
      ${modeSelectorHtml()}
      <div class="nav-loc-search-row" style="margin-bottom:10px;">
        <input type="search" class="nav-loc-search-input" id="nav-loc-book-search"
          value="${escapeHtml(bookFilterQuery)}"
          placeholder="Filtrar livro ou ir direto (ex.: Salmos 23, Jo 3:16)..."
          autocomplete="off" autocorrect="off" spellcheck="false" />
        ${bookFilterQuery.trim() ? '<button type="button" class="secondary-btn" id="nav-loc-book-clear" style="min-height:38px;padding:0 12px !important;">Limpar</button>' : ''}
        ${parsedDirect && parsedDirect.book > 0 && books.includes(parsedDirect.book) ? '<button type="button" class="primary-btn" id="nav-loc-book-go" style="min-height:38px;padding:0 14px !important;">Ir</button>' : ''}
      </div>
      <div class="nav-loc-cols">
        <div class="nav-loc-col">
          <div class="nav-loc-col-scroll" data-col-scroll="books">
            ${bookGroupHtml('Antigo Testamento', atBooks)}
            ${bookGroupHtml('Novo Testamento', ntBooks)}
            ${bookGroupHtml('Outros livros', otherBooks)}
            ${visibleBooks.length ? '' : '<div class="picker-empty">Nenhum livro corresponde ao filtro.</div>'}
          </div>
        </div>
        <div class="nav-loc-col">
          <h3><span>Capítulos</span><span>${colChapters.length}</span></h3>
          <div class="nav-loc-col-scroll" data-col-scroll="chapters">
            ${colChapters.map((ch) => `<button type="button" class="nav-loc-item${isDeuterocanonicalChapter(chosenBook, ch) ? ' is-deuterocanonical' : ''}${ch === chosenChapter ? ' is-active' : ''}" data-col-chapter="${ch}">${ch}</button>`).join('') || '<div class="picker-empty">Sem capítulos.</div>'}
          </div>
        </div>
        <div class="nav-loc-col">
          <h3><span>Versículos</span><span>${colVerses.length}</span></h3>
          <div class="nav-loc-col-scroll" data-col-scroll="verses">
            ${colVerses.map((it) => `<button type="button" class="nav-loc-item${it.isDc ? ' is-deuterocanonical' : ''}${it.verse === chosenVerse ? ' is-active' : ''}" data-col-verse="${it.verse}">${it.verse}</button>`).join('') || '<div class="picker-empty">Capítulo inteiro.</div>'}
          </div>
        </div>
      </div>
      <div class="nav-loc-selref">Passagem escolhida: <strong>${escapeHtml(meta.name)} ${chosenChapter}:${chosenVerse}</strong></div>
      <button type="button" class="nav-loc-go" id="nav-loc-col-go">Ir para a passagem</button>
    `;

    const scrolls = {};
    modal.body.querySelectorAll('[data-col-scroll]').forEach((el) => { scrolls[el.dataset.colScroll] = el; });
    if (preserveScrolls) {
      for (const [key, top] of Object.entries(preserveScrolls)) {
        if (scrolls[key]) scrolls[key].scrollTop = top;
      }
    } else {
      for (const el of Object.values(scrolls)) {
        const active = el.querySelector('.nav-loc-item.is-active');
        if (active) scrollChildToTop(el, active, 8);
      }
    }
    const currentScrolls = () => Object.fromEntries(
      Object.entries(scrolls).map(([key, el]) => [key, el.scrollTop]));

    modal.body.querySelectorAll('[data-col-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chosenBook = Number(btn.dataset.colBook);
        chosenChapter = 1;
        chosenVerse = 1;
        renderColumns({ preserveScrolls: { books: scrolls.books?.scrollTop || 0 } });
      });
    });
    modal.body.querySelectorAll('[data-col-chapter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chosenChapter = Number(btn.dataset.colChapter);
        chosenVerse = 1;
        renderColumns({ preserveScrolls: currentScrolls() });
      });
    });
    modal.body.querySelectorAll('[data-col-verse]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chosenVerse = Number(btn.dataset.colVerse) || 1;
        renderColumns({ preserveScrolls: currentScrolls() });
      });
      btn.addEventListener('dblclick', () => {
        commitLocation(chosenBook, chosenChapter, Number(btn.dataset.colVerse) || 1);
      });
    });
    modal.body.querySelector('#nav-loc-col-go')?.addEventListener('click', () => {
      commitLocation(chosenBook, chosenChapter, chosenVerse);
    });

    const searchInp = modal.body.querySelector('#nav-loc-book-search');
    searchInp?.addEventListener('input', () => {
      bookFilterQuery = searchInp.value || '';
      const pos = searchInp.selectionStart || bookFilterQuery.length;
      renderColumns({ preserveScrolls: currentScrolls() }).then(() => {
        const nextInp = modal.body.querySelector('#nav-loc-book-search');
        if (nextInp) {
          nextInp.focus();
          try { nextInp.setSelectionRange(pos, pos); } catch (err) { /* noop */ }
        }
      });
    });
    searchInp?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        const direct = parseBibleReference((searchInp.value || '').trim(), { allowChapterOnly: true, allowNumeric: false });
        if (direct && direct.book > 0 && books.includes(direct.book)) {
          ev.preventDefault();
          commitLocation(direct.book, direct.chapter || 1, direct.verse || 1);
        }
      }
    });
    modal.body.querySelector('#nav-loc-book-clear')?.addEventListener('click', () => {
      bookFilterQuery = '';
      renderColumns().then(() => modal.body.querySelector('#nav-loc-book-search')?.focus());
    });
    modal.body.querySelector('#nav-loc-book-go')?.addEventListener('click', () => {
      if (parsedDirect && parsedDirect.book > 0) {
        commitLocation(parsedDirect.book, parsedDirect.chapter || 1, parsedDirect.verse || 1);
      }
    });
  }

  async function renderCommentariesTab() {
    detachCmtScroll();
    const mySeq = ++tabRenderSeq;

    if (!commentary || !commentary.path) {
      modal.body.innerHTML = '<div class="picker-empty">Nenhum comentário selecionado no momento.</div>';
      return;
    }

    modal.body.innerHTML = '<div class="picker-empty">Carregando lista de comentários...</div>';

    try {
      const cmtBooksRaw = await myswordCommentaryAdapter.getAvailableBooks(commentary.path).catch(() => []);
      if (mySeq !== tabRenderSeq || !modal.body.isConnected) return;

      const cmtBooks = sortBooksCanonicalOrder(cmtBooksRaw, { integrateDeuterocanon: true });
      let jumpBook = cmtBooks.includes(chosenBook) ? chosenBook : (cmtBooks[0] || chosenBook);
      let jumpChapter = chosenChapter || 1;
      let jumpVerse = chosenVerse || 1;
      let filterText = '';

      const modName = store.getAreaModuleDisplay('commentary') === 'title'
        ? (commentary.title || commentary.abbr || 'Comentário')
        : (commentary.abbr || commentary.title || 'Comentário');

      modal.body.innerHTML = `
        ${modeSelectorHtml()}
        <div class="cmt-loc-tools" id="cmt-loc-tools">
          <div class="picker-meta" style="margin:0;">
            ${escapeHtml(modName)} — Selecione livro/capítulo ou digite uma passagem
          </div>
          ${cmtBooks.length ? `
            <div class="cmt-loc-jump-row">
              <select id="cmt-loc-book-sel" class="cmt-loc-select" aria-label="Livro do comentário">
                ${cmtBooks.map((bId) => `
                  <option value="${bId}" ${bId === jumpBook ? 'selected' : ''}>${escapeHtml(getBookMeta(bId).name)}</option>
                `).join('')}
              </select>
              <select id="cmt-loc-chap-sel" class="cmt-loc-select" aria-label="Capítulo do comentário">
                <option value="${jumpChapter}">Cap. ${jumpChapter}</option>
              </select>
            </div>
          ` : ''}
          <div class="cmt-loc-search-row">
            <input
              type="search"
              id="cmt-loc-search-inp"
              class="cmt-loc-search-input"
              placeholder="Ir para ref. (ex.: Rm 8, Jo 3:16) ou filtrar..."
              autocomplete="off"
              autocorrect="off"
              spellcheck="false"
            />
            <button type="button" id="cmt-loc-go-btn" class="cmt-loc-go-btn">Ir</button>
          </div>
        </div>
        <div id="cmt-loc-top-wrap" style="text-align:center;margin-bottom:8px;display:none;">
          <button type="button" class="secondary-btn" id="cmt-loc-load-prev" style="min-height:32px;padding:0 12px;font-size:12.5px;">
            Carregar comentários anteriores
          </button>
        </div>
        <div class="module-list" id="cmt-loc-list">
          <div class="picker-empty">Carregando comentários...</div>
        </div>
        <div id="cmt-loc-bot-wrap" style="text-align:center;margin-top:8px;display:none;">
          <button type="button" class="secondary-btn" id="cmt-loc-load-next" style="min-height:32px;padding:0 12px;font-size:12.5px;">
            Carregar próximos comentários
          </button>
        </div>
      `;

      const toolsEl = modal.body.querySelector('#cmt-loc-tools');
      const bookSel = modal.body.querySelector('#cmt-loc-book-sel');
      const chapSel = modal.body.querySelector('#cmt-loc-chap-sel');
      const searchInp = modal.body.querySelector('#cmt-loc-search-inp');
      const goBtn = modal.body.querySelector('#cmt-loc-go-btn');
      const listEl = modal.body.querySelector('#cmt-loc-list');
      const topWrap = modal.body.querySelector('#cmt-loc-top-wrap');
      const topBtn = modal.body.querySelector('#cmt-loc-load-prev');
      const botWrap = modal.body.querySelector('#cmt-loc-bot-wrap');
      const botBtn = modal.body.querySelector('#cmt-loc-load-next');

      let items = [];
      const itemByKey = new Map();
      let anchorKey = '';
      let hasMoreBefore = false;
      let hasMoreAfter = false;
      let loadingBefore = false;
      let loadingAfter = false;
      let windowSeq = 0;

      const buildRowHtml = (sec) => {
        const key = buildCommentarySectionKey(sec);
        const isAnchor = key === anchorKey;
        const badgeText = sec.badge || '';
        return `
          <div class="module-row${isAnchor ? ' active' : ''}" data-cmt-row-key="${escapeHtml(key)}">
            <button type="button" class="row-main" data-pick-cmt-key="${escapeHtml(key)}">
              <div class="row-title">${escapeHtml(sec.label)}</div>
              <div class="row-sub">${escapeHtml(badgeText)}${isAnchor ? ' • Seleção atual' : ''}</div>
            </button>
          </div>
        `;
      };

      function applyTextFilterToList() {
        if (!listEl) return;
        const norm = normalizeSearch(filterText);
        const terms = norm ? norm.split(/\s+/).filter(Boolean) : [];
        const visibleItems = terms.length
          ? items.filter((sec) => {
              const hay = normalizeSearch(`${sec.label || ''} ${sec.badge || ''}`);
              return terms.every((t) => hay.includes(t));
            })
          : items;

        if (!visibleItems.length) {
          listEl.innerHTML = `<div class="picker-empty">Nenhum comentário visível para "${escapeHtml(filterText.trim())}". Toque em "Ir" para saltar pela referência.</div>`;
        } else {
          listEl.innerHTML = visibleItems.map(buildRowHtml).join('');
        }

        if (topWrap) topWrap.style.display = (!terms.length && hasMoreBefore) ? '' : 'none';
        if (botWrap) botWrap.style.display = (!terms.length && hasMoreAfter) ? '' : 'none';
      }

      async function syncChaptersDropdown(targetBookId, preferredChapter = 0) {
        if (!chapSel) return preferredChapter || 1;
        const chaps = await myswordCommentaryAdapter.getChaptersForBook(commentary.path, targetBookId).catch(() => []);
        if (mySeq !== tabRenderSeq || !modal.body.isConnected) return preferredChapter || 1;

        const cleanChaps = Array.isArray(chaps) ? chaps.filter((n) => Number.isFinite(Number(n)) && Number(n) >= 0) : [];
        if (!cleanChaps.length) {
          chapSel.innerHTML = '<option value="1">Cap. 1</option>';
          return 1;
        }
        const chosen = cleanChaps.includes(preferredChapter) ? preferredChapter : cleanChaps[0];
        chapSel.innerHTML = cleanChaps.map((ch) => `
          <option value="${ch}" ${ch === chosen ? 'selected' : ''}>${ch === 0 ? 'Introdução' : `Cap. ${ch}`}</option>
        `).join('');
        return chosen;
      }

      async function loadWindowAt(bId, chNum, vNum = 1) {
        const wSeq = ++windowSeq;
        loadingBefore = false;
        loadingAfter = false;
        if (listEl) listEl.innerHTML = '<div class="picker-empty">Carregando comentários...</div>';

        const win = await myswordCommentaryAdapter.getSectionsWindowAround(
          commentary.path,
          bId,
          chNum,
          vNum,
          { before: 50, after: 70 }
        );
        if (mySeq !== tabRenderSeq || wSeq !== windowSeq || !modal.body.isConnected) return;

        items = Array.isArray(win && win.items) ? win.items.slice() : [];
        itemByKey.clear();
        for (const it of items) {
          itemByKey.set(buildCommentarySectionKey(it), it);
        }

        if (!items.length) {
          hasMoreBefore = false;
          hasMoreAfter = false;
          if (topWrap) topWrap.style.display = 'none';
          if (botWrap) botWrap.style.display = 'none';
          if (listEl) listEl.innerHTML = '<div class="picker-empty">Este módulo não possui comentários indexados.</div>';
          return;
        }

        const anchorIdx = Math.max(0, Math.min(items.length - 1, Number(win.anchorIndex) || 0));
        anchorKey = buildCommentarySectionKey(items[anchorIdx]);
        hasMoreBefore = Boolean(win.hasMoreBefore);
        hasMoreAfter = Boolean(win.hasMoreAfter);

        applyTextFilterToList();

        window.requestAnimationFrame(() => {
          if (mySeq !== tabRenderSeq || wSeq !== windowSeq || !modal.body.isConnected || !listEl) return;
          const anchorRow = listEl.querySelector('.module-row.active');
          if (anchorRow) {
            const stickyOffset = (toolsEl ? toolsEl.offsetHeight : 0) + 8;
            scrollChildToTop(modal.body, anchorRow, stickyOffset);
          }
        });
      }

      const loadMoreBefore = async () => {
        if (filterText.trim() || loadingBefore || !hasMoreBefore || !items.length || mySeq !== tabRenderSeq) return;
        loadingBefore = true;
        if (topBtn) {
          topBtn.disabled = true;
          topBtn.textContent = 'Carregando anteriores...';
        }
        try {
          const res = await myswordCommentaryAdapter.getSectionsBeyond(
            commentary.path,
            items[0],
            'before',
            { limit: 65 }
          );
          if (mySeq !== tabRenderSeq || !modal.body.isConnected || !listEl) return;

          const incoming = (Array.isArray(res && res.items) ? res.items : [])
            .filter((sec) => !itemByKey.has(buildCommentarySectionKey(sec)));
          hasMoreBefore = Boolean(res && res.hasMore && incoming.length > 0);

          if (incoming.length) {
            const prevHeight = modal.body.scrollHeight;
            const prevScrollTop = modal.body.scrollTop;

            for (const sec of incoming) {
              itemByKey.set(buildCommentarySectionKey(sec), sec);
            }
            items.unshift(...incoming);

            const tpl = document.createElement('template');
            tpl.innerHTML = incoming.map(buildRowHtml).join('');
            listEl.insertBefore(tpl.content, listEl.firstChild);

            const deltaH = modal.body.scrollHeight - prevHeight;
            if (deltaH > 0) {
              modal.body.scrollTop = prevScrollTop + deltaH;
            }
          }
        } finally {
          loadingBefore = false;
          if (topWrap) topWrap.style.display = (!filterText.trim() && hasMoreBefore) ? '' : 'none';
          if (topBtn) {
            topBtn.disabled = false;
            topBtn.textContent = 'Carregar comentários anteriores';
          }
        }
      };

      const loadMoreAfter = async () => {
        if (filterText.trim() || loadingAfter || !hasMoreAfter || !items.length || mySeq !== tabRenderSeq) return;
        loadingAfter = true;
        if (botBtn) {
          botBtn.disabled = true;
          botBtn.textContent = 'Carregando próximos...';
        }
        try {
          const res = await myswordCommentaryAdapter.getSectionsBeyond(
            commentary.path,
            items[items.length - 1],
            'after',
            { limit: 65 }
          );
          if (mySeq !== tabRenderSeq || !modal.body.isConnected || !listEl) return;

          const incoming = (Array.isArray(res && res.items) ? res.items : [])
            .filter((sec) => !itemByKey.has(buildCommentarySectionKey(sec)));
          hasMoreAfter = Boolean(res && res.hasMore && incoming.length > 0);

          if (incoming.length) {
            for (const sec of incoming) {
              itemByKey.set(buildCommentarySectionKey(sec), sec);
            }
            items.push(...incoming);

            const tpl = document.createElement('template');
            tpl.innerHTML = incoming.map(buildRowHtml).join('');
            listEl.appendChild(tpl.content);
          }
        } finally {
          loadingAfter = false;
          if (botWrap) botWrap.style.display = (!filterText.trim() && hasMoreAfter) ? '' : 'none';
          if (botBtn) {
            botBtn.disabled = false;
            botBtn.textContent = 'Carregar próximos comentários';
          }
        }
      };

      async function handleQuickJump() {
        const raw = String((searchInp && searchInp.value) || '').trim();
        if (!raw) return;

        const parsed = parseBibleReference(raw);
        if (parsed && parsed.book > 0) {
          jumpBook = parsed.book;
          jumpChapter = parsed.chapter || 1;
          jumpVerse = parsed.verse || 1;
          filterText = '';
          if (searchInp) searchInp.value = '';
          if (bookSel && cmtBooks.includes(jumpBook)) {
            bookSel.value = String(jumpBook);
          }
          await syncChaptersDropdown(jumpBook, jumpChapter);
          await loadWindowAt(jumpBook, jumpChapter, jumpVerse);
          return;
        }

        const normQ = normalizeSearch(raw);
        const matchedBookId = cmtBooks.find((bId) => {
          const m = getBookMeta(bId);
          return normalizeSearch(m.name).startsWith(normQ) || normalizeSearch(m.abbr) === normQ;
        });
        if (matchedBookId) {
          jumpBook = matchedBookId;
          jumpChapter = 1;
          jumpVerse = 1;
          filterText = '';
          if (searchInp) searchInp.value = '';
          if (bookSel) bookSel.value = String(jumpBook);
          const resolvedCh = await syncChaptersDropdown(jumpBook, 1);
          await loadWindowAt(jumpBook, resolvedCh, 1);
          return;
        }

        filterText = raw;
        applyTextFilterToList();
      }

      bookSel?.addEventListener('change', async () => {
        jumpBook = Number(bookSel.value) || 1;
        filterText = '';
        if (searchInp) searchInp.value = '';
        jumpChapter = await syncChaptersDropdown(jumpBook, 1);
        jumpVerse = 1;
        await loadWindowAt(jumpBook, jumpChapter, 1);
      });

      chapSel?.addEventListener('change', async () => {
        jumpChapter = Number(chapSel.value);
        if (!Number.isFinite(jumpChapter)) jumpChapter = 1;
        filterText = '';
        if (searchInp) searchInp.value = '';
        jumpVerse = 1;
        await loadWindowAt(jumpBook, jumpChapter, 1);
      });

      searchInp?.addEventListener('input', () => {
        filterText = searchInp.value || '';
        applyTextFilterToList();
      });

      searchInp?.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          handleQuickJump();
        }
      });

      goBtn?.addEventListener('click', handleQuickJump);
      topBtn?.addEventListener('click', loadMoreBefore);
      botBtn?.addEventListener('click', loadMoreAfter);

      listEl?.addEventListener('click', (ev) => {
        const pickBtn = ev.target.closest('[data-pick-cmt-key]');
        if (!pickBtn) return;
        const key = pickBtn.getAttribute('data-pick-cmt-key') || '';
        const chosen = itemByKey.get(key);
        if (!chosen) return;
        closeModal();
        if (typeof onSelectCommentarySection === 'function') {
          onSelectCommentarySection(chosen);
        } else {
          const nextChap = chosen.chapter > 0 ? chosen.chapter : 1;
          const nextVerse = chosen.fromVerse > 0 ? chosen.fromVerse : 1;
          if (typeof onSelectLocation === 'function') {
            onSelectLocation({ book: chosen.book, chapter: nextChap, verse: nextVerse });
          } else {
            store.setLocation(chosen.book, nextChap, nextVerse);
          }
        }
      });

      cmtScrollListener = () => {
        if (filterText.trim() || mySeq !== tabRenderSeq || !modal.body.isConnected) return;
        if (hasMoreBefore && !loadingBefore && modal.body.scrollTop < 140) {
          loadMoreBefore();
        }
        const distBottom = modal.body.scrollHeight - (modal.body.scrollTop + modal.body.clientHeight);
        if (hasMoreAfter && !loadingAfter && distBottom < 220) {
          loadMoreAfter();
        }
      };
      modal.body.addEventListener('scroll', cmtScrollListener, { passive: true });

      const resolvedInitChap = await syncChaptersDropdown(jumpBook, jumpChapter);
      await loadWindowAt(jumpBook, resolvedInitChap, jumpVerse);
    } catch (err) {
      if (mySeq !== tabRenderSeq || !modal.body.isConnected) return;
      modal.body.innerHTML = `<div class="picker-empty">Erro ao listar comentários: ${escapeHtml((err && err.message) || err)}</div>`;
    }
  }

  modal.sheet.querySelectorAll('[data-loc-tab]').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      activeTab = tabBtn.dataset.locTab || 'books';
      renderCurrentNav();
    });
  });

  renderCurrentNav();
}

// FIM nav-modal.js

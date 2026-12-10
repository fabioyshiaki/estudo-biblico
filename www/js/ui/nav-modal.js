import { nativeBridge } from '../bridge/native-bridge.js';
import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import { getBookMeta } from '../core/canon.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import { myswordCommentaryAdapter } from '../formats/mysword-commentary.js';
import { loadBooksForBible, loadChaptersForBible } from './reader-view.js';
import {
  normalizeLookupTerm,
  normalizeDictSearchOptions
} from '../formats/mysword-dictionary.js';
import {
  findDictionariesWithTerm,
  getCachedDictionariesWithTerm
} from '../formats/dictionary-lookup.js';

let activeKeyHandler = null;
let activeCleanup = null;
let modalAiQuickHandler = null;

export function setModalAiQuickHandler(fn) {
  modalAiQuickHandler = typeof fn === 'function' ? fn : null;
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

function scrollChildToCenter(scrollContainer, targetEl) {
  if (!scrollContainer || !targetEl) return;
  const containerRect = scrollContainer.getBoundingClientRect();
  const targetRect = targetEl.getBoundingClientRect();
  const offsetInside = scrollContainer.scrollTop + (targetRect.top - containerRect.top);
  const centered = offsetInside - (scrollContainer.clientHeight / 2) + (targetRect.height / 2);
  scrollContainer.scrollTop = Math.max(0, Math.round(centered));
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
      const extraMeta = [m.language, m.hasStrongs ? 'Strong' : ''].filter(Boolean).join(' • ');
      const fileLine = [m.fileName, extraMeta].filter(Boolean).join(' • ');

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
      try {
        const res = await nativeBridge.setModuleFavorite(
          Number(favBtn.dataset.favId),
          favBtn.dataset.favNext === '1'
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
          store.setActiveDictionary(path);
        }
      },
      onOpenSources
    });
    return;
  }

  const allDictsInitial = store.getDictionaries();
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
    ? allDictsInitial.filter((m) => m.isFavorite)
    : allDictsInitial;
  const activeFilterSummary = buildCompactFilterSummary(effectiveSearchOpts);

  let searchQuery = '';
  let filterEnabled = true;
  let scanController = null;
  let scanDone = 0;
  let scanTotal = targetPoolInitial.length;
  let isScanning = false;
  let matchedEntries = [];

  const cachedMatches = getCachedDictionariesWithTerm(
    allDictsInitial,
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
            : `${freshMatches.length} com "${cleanFilter}" (${hiddenCount} oculto(s))`;
        }
      } else {
        metaEl.textContent = terms.length
          ? `${filtered.length} de ${allDicts.length} Dicionário(s) • Ordem: ${sortLabel}`
          : `${allDicts.length} Dicionário(s) • Ordem: ${sortLabel}`;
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
      const extraMeta = [m.language, m.hasStrongs ? 'Strong' : ''].filter(Boolean).join(' • ');
      const fileLine = [m.fileName, extraMeta].filter(Boolean).join(' • ');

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

    findDictionariesWithTerm(store.getDictionaries(), cleanFilter, {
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
      try {
        const res = await nativeBridge.setModuleFavorite(
          Number(favBtn.dataset.favId),
          favBtn.dataset.favNext === '1'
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
        store.setActiveDictionary(selectedPath);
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
      const list = await loadBooksForBible(bible).catch(() => []);
      if (list.length) return list;
    }
    if (isCommentaryMode && commentary) {
      return myswordCommentaryAdapter.getAvailableBooks(commentary.path).catch(() => []);
    }
    return [];
  }

  async function resolveAvailableChapters(bookId) {
    if (bible) {
      const list = await loadChaptersForBible(bible, bookId).catch(() => []);
      if (list.length) return list;
    }
    if (isCommentaryMode && commentary) {
      return myswordCommentaryAdapter.getChaptersForBook(commentary.path, bookId).catch(() => []);
    }
    return [];
  }

  const books = await resolveAvailableBooks();
  if (!modal.body.isConnected) return;

  if (!books.length && !isCommentaryMode) {
    modal.body.innerHTML = '<p>Nenhum livro encontrado neste módulo.</p>';
    return;
  }
  if (books.length && !books.includes(chosenBook)) {
    chosenBook = books[0];
  }

  function syncTabs() {
    modal.sheet.querySelectorAll('[data-loc-tab]').forEach((el) => {
      el.classList.toggle('active', el.dataset.locTab === activeTab);
    });
  }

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
      { key: 'DC', label: 'Deuterocanônicos', items: [] },
      { key: 'OUTRO', label: 'Outros livros', items: [] }
    ];

    for (const bookId of books) {
      const meta = getBookMeta(bookId);
      const group = groups.find((g) => g.key === meta.testament) || groups[3];
      group.items.push(meta);
    }

    const html = groups
      .filter((g) => g.items.length > 0)
      .map((g) => `
        <div class="section-label">${escapeHtml(g.label)}</div>
        <div class="book-grid">
          ${g.items.map((b) => `
            <button type="button" class="grid-chip ${b.id === chosenBook ? 'active' : ''}" data-pick-book="${b.id}">
              ${escapeHtml(b.name)}
            </button>
          `).join('')}
        </div>
      `).join('');

    modal.body.innerHTML = html;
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

    scrollActiveChipToTop();
  }

  async function renderChapters() {
    detachCmtScroll();
    const mySeq = ++tabRenderSeq;
    modal.body.innerHTML = '<p>Carregando capítulos...</p>';

    const chapters = await resolveAvailableChapters(chosenBook);
    if (mySeq !== tabRenderSeq || !modal.body.isConnected) return;

    if (chapters.length && !chapters.includes(chosenChapter)) {
      chosenChapter = chapters[0];
    }
    const meta = getBookMeta(chosenBook);

    modal.body.innerHTML = `
      <div class="section-label">${escapeHtml(meta.name)} (${chapters.length} capítulos)</div>
      <div class="chapter-grid">
        ${chapters.map((ch) => `
          <button type="button" class="grid-chip ${chosenBook === startBook && ch === startChapter ? 'active' : ''}" data-pick-chapter="${ch}">
            ${ch}
          </button>
        `).join('')}
      </div>
    `;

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
    modal.body.innerHTML = '<p>Carregando versículos...</p>';

    const chapters = await resolveAvailableChapters(chosenBook);
    if (mySeq !== tabRenderSeq || !modal.body.isConnected) return;

    if (chapters.length && !chapters.includes(chosenChapter)) {
      chosenChapter = chapters[0];
    }

    const meta = getBookMeta(chosenBook);
    let verseNums = [];

    if (bible) {
      try {
        const adapter = getAdapterForModule(bible);
        if (adapter && typeof adapter.getChapterVerses === 'function') {
          const rows = await adapter.getChapterVerses(bible.path, chosenBook, chosenChapter, {
            showStrongs: false,
            showMorph: false,
            showLemma: false,
            showTranslit: false,
            showGloss: false,
            showLexCodes: false,
            showFootnotes: false
          });
          if (mySeq !== tabRenderSeq || !modal.body.isConnected) return;
          verseNums = (Array.isArray(rows) ? rows : [])
            .map((r) => Number(r.verse))
            .filter((n) => Number.isFinite(n) && n > 0);
        }
      } catch (err) {
        verseNums = [];
      }
    }

    if (!verseNums.length && isCommentaryMode && commentary) {
      const secs = await myswordCommentaryAdapter.getChapterSections(commentary.path, chosenBook, chosenChapter).catch(() => []);
      if (mySeq !== tabRenderSeq || !modal.body.isConnected) return;
      const vSet = new Set();
      for (const s of secs) {
        if (s.fromVerse > 0) vSet.add(s.fromVerse);
      }
      verseNums = Array.from(vSet).sort((a, b) => a - b);
    }

    if (!verseNums.length) {
      commitLocation(chosenBook, chosenChapter, 1);
      return;
    }

    modal.body.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
        <div class="section-label" style="margin:0;">${escapeHtml(meta.name)} ${chosenChapter} (${verseNums.length} versículos)</div>
        <button type="button" class="secondary-btn" id="btn-open-full-chapter" style="min-height:34px;padding:0 12px;font-size:13px;">
          Abrir capítulo inteiro
        </button>
      </div>
      <div class="chapter-grid">
        ${verseNums.map((vn) => `
          <button type="button" class="grid-chip ${chosenBook === startBook && chosenChapter === startChapter && vn === startVerse ? 'active' : ''}" data-pick-verse="${vn}">
            ${vn}
          </button>
        `).join('')}
      </div>
    `;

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

  async function renderCommentariesTab() {
    detachCmtScroll();
    const mySeq = ++tabRenderSeq;

    if (!commentary || !commentary.path) {
      modal.body.innerHTML = '<div class="picker-empty">Nenhum comentário selecionado no momento.</div>';
      return;
    }

    modal.body.innerHTML = '<div class="picker-empty">Carregando lista de comentários...</div>';

    try {
      const win = await myswordCommentaryAdapter.getSectionsWindowAround(
        commentary.path,
        chosenBook,
        chosenChapter,
        chosenVerse,
        { before: 55, after: 75 }
      );
      if (mySeq !== tabRenderSeq || !modal.body.isConnected) return;

      const items = Array.isArray(win && win.items) ? win.items.slice() : [];
      if (!items.length) {
        modal.body.innerHTML = '<div class="picker-empty">Este módulo não possui comentários indexados.</div>';
        return;
      }

      const itemByKey = new Map();
      for (const it of items) {
        itemByKey.set(buildCommentarySectionKey(it), it);
      }

      const anchorIdx = Math.max(0, Math.min(items.length - 1, Number(win.anchorIndex) || 0));
      const anchorKey = buildCommentarySectionKey(items[anchorIdx]);
      let hasMoreBefore = Boolean(win.hasMoreBefore);
      let hasMoreAfter = Boolean(win.hasMoreAfter);
      let loadingBefore = false;
      let loadingAfter = false;

      const buildRowHtml = (sec) => {
        const key = buildCommentarySectionKey(sec);
        const isAnchor = key === anchorKey;
        const badgeText = sec.badge || '';
        return `
          <div class="module-row${isAnchor ? ' active' : ''}" data-cmt-row-key="${escapeHtml(key)}">
            <button type="button" class="row-main" data-pick-cmt-key="${escapeHtml(key)}">
              <div class="row-title">${escapeHtml(sec.label)}</div>
              <div class="row-sub">${escapeHtml(badgeText)}${isAnchor ? ' • Mais próximo da seleção atual' : ''}</div>
            </button>
          </div>
        `;
      };

      const modName = store.getAreaModuleDisplay('commentary') === 'title'
        ? (commentary.title || commentary.abbr || 'Comentário')
        : (commentary.abbr || commentary.title || 'Comentário');

      modal.body.innerHTML = `
        <div class="picker-meta" style="margin-bottom:8px;">
          ${escapeHtml(modName)} — Role para cima ou para baixo para percorrer todos os comentários
        </div>
        <div id="cmt-loc-top-wrap" style="text-align:center;margin-bottom:8px;${hasMoreBefore ? '' : 'display:none;'}">
          <button type="button" class="secondary-btn" id="cmt-loc-load-prev" style="min-height:32px;padding:0 12px;font-size:12.5px;">
            Carregar comentários anteriores
          </button>
        </div>
        <div class="module-list" id="cmt-loc-list">
          ${items.map(buildRowHtml).join('')}
        </div>
        <div id="cmt-loc-bot-wrap" style="text-align:center;margin-top:8px;${hasMoreAfter ? '' : 'display:none;'}">
          <button type="button" class="secondary-btn" id="cmt-loc-load-next" style="min-height:32px;padding:0 12px;font-size:12.5px;">
            Carregar próximos comentários
          </button>
        </div>
      `;

      const listEl = modal.body.querySelector('#cmt-loc-list');
      const topWrap = modal.body.querySelector('#cmt-loc-top-wrap');
      const topBtn = modal.body.querySelector('#cmt-loc-load-prev');
      const botWrap = modal.body.querySelector('#cmt-loc-bot-wrap');
      const botBtn = modal.body.querySelector('#cmt-loc-load-next');

      const loadMoreBefore = async () => {
        if (loadingBefore || !hasMoreBefore || !items.length || mySeq !== tabRenderSeq) return;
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
          if (topWrap) topWrap.style.display = hasMoreBefore ? '' : 'none';
          if (topBtn) {
            topBtn.disabled = false;
            topBtn.textContent = 'Carregar comentários anteriores';
          }
        }
      };

      const loadMoreAfter = async () => {
        if (loadingAfter || !hasMoreAfter || !items.length || mySeq !== tabRenderSeq) return;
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
          if (botWrap) botWrap.style.display = hasMoreAfter ? '' : 'none';
          if (botBtn) {
            botBtn.disabled = false;
            botBtn.textContent = 'Carregar próximos comentários';
          }
        }
      };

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
        if (mySeq !== tabRenderSeq || !modal.body.isConnected) return;
        if (hasMoreBefore && !loadingBefore && modal.body.scrollTop < 140) {
          loadMoreBefore();
        }
        const distBottom = modal.body.scrollHeight - (modal.body.scrollTop + modal.body.clientHeight);
        if (hasMoreAfter && !loadingAfter && distBottom < 220) {
          loadMoreAfter();
        }
      };
      modal.body.addEventListener('scroll', cmtScrollListener, { passive: true });

      window.requestAnimationFrame(() => {
        if (mySeq !== tabRenderSeq || !modal.body.isConnected || !listEl) return;
        const anchorRow = listEl.querySelector('.module-row.active');
        if (anchorRow) {
          scrollChildToCenter(modal.body, anchorRow);
        }
      });
    } catch (err) {
      if (mySeq !== tabRenderSeq || !modal.body.isConnected) return;
      modal.body.innerHTML = `<div class="picker-empty">Erro ao listar comentários: ${escapeHtml((err && err.message) || err)}</div>`;
    }
  }

  modal.sheet.querySelectorAll('[data-loc-tab]').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      activeTab = tabBtn.dataset.locTab || 'books';
      syncTabs();
      if (activeTab === 'books') renderBooks();
      else if (activeTab === 'chapters') renderChapters();
      else if (activeTab === 'verses') renderVerses();
      else if (activeTab === 'commentaries') renderCommentariesTab();
    });
  });

  if (activeTab === 'chapters') renderChapters();
  else if (activeTab === 'verses') renderVerses();
  else if (activeTab === 'commentaries') renderCommentariesTab();
  else renderBooks();
}

// FIM nav-modal.js

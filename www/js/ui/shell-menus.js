import { nativeBridge } from '../bridge/native-bridge.js';
import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import { formatReference } from '../core/canon.js';
import {
  normalizeLookupTerm,
  normalizeDictSearchOptions
} from '../formats/mysword-dictionary.js';
import {
  findDictionariesWithTerm,
  getCachedDictionariesWithTerm,
  queryNativeDictionariesWithTerm
} from '../formats/dictionary-lookup.js';
import {
  findCommentariesForPassage,
  getCachedCommentariesForPassage,
  queryNativeCommentariesForPassage
} from '../formats/mysword-commentary.js';

const RECENT_STORAGE_KEY = 'estudo_biblico_recent_mods_v1';
const MAX_RECENT = 14;

let recentMap = loadRecents();
let activePopoverCleanup = null;
let dropdownOpenSeq = 0;

function ensureActiveFolderStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('ms-active-folder-styles')) return;

  const style = document.createElement('style');
  style.id = 'ms-active-folder-styles';
  style.textContent = `
    .ms-active-folder-bar {
      padding: 8px 12px 10px;
      background: var(--bg-subtle, rgba(0, 0, 0, 0.04));
      border-bottom: 1px solid var(--border-color, rgba(0, 0, 0, 0.09));
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .ms-active-folder-path {
      font-size: 11px;
      line-height: 1.35;
      color: var(--ms-bar-muted, #606a75);
      word-break: break-all;
      user-select: text;
    }
    .ms-active-folder-file {
      font-weight: 600;
      color: var(--text-main, #1f242b);
    }
    .ms-active-folder-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .ms-active-folder-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 5px 10px;
      border-radius: 7px;
      border: 1px solid var(--border-color, rgba(0, 0, 0, 0.16));
      background: var(--bg-main, #ffffff);
      color: var(--text-main, #1f242b);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .ms-active-folder-btn--primary {
      border-color: rgba(31, 122, 90, 0.42);
      background: rgba(31, 122, 90, 0.11);
      color: #166534;
    }
    [data-theme="dark"] .ms-active-folder-btn--primary {
      border-color: rgba(123, 216, 180, 0.42);
      background: rgba(123, 216, 180, 0.15);
      color: #84e4be;
    }
    .ms-active-folder-btn:active {
      transform: scale(0.97);
    }
  `;
  document.head.appendChild(style);
}

function normalizeKind(kind) {
  if (kind === 'dictionary' || kind === 'commentary') return kind;
  return 'bible';
}

function loadRecents() {
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return { bible: [], commentary: [], dictionary: [] };
    const parsed = JSON.parse(raw);
    return {
      bible: Array.isArray(parsed && parsed.bible) ? parsed.bible.slice(0, MAX_RECENT) : [],
      commentary: Array.isArray(parsed && parsed.commentary) ? parsed.commentary.slice(0, MAX_RECENT) : [],
      dictionary: Array.isArray(parsed && parsed.dictionary) ? parsed.dictionary.slice(0, MAX_RECENT) : []
    };
  } catch (err) {
    return { bible: [], commentary: [], dictionary: [] };
  }
}

function saveRecents() {
  try {
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(recentMap));
  } catch (err) {
    // Ignora se localStorage estiver indisponível
  }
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

function resolveModuleRealPath(mod) {
  if (!mod) return '';
  const raw = String(mod.sourceModulePath || mod.sourcePath || mod.path || '').trim();
  const sepIdx = raw.indexOf('::/');
  if (sepIdx >= 0) return raw.slice(sepIdx + 2);
  return raw;
}

function extractFolderAndFile(fullPath) {
  const clean = String(fullPath || '').trim().replace(/[\\/]+$/, '');
  const idx = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
  if (idx <= 0) {
    return { folder: clean, fileName: clean };
  }
  return {
    folder: clean.slice(0, idx),
    fileName: clean.slice(idx + 1)
  };
}

async function copyTextToClipboard(text) {
  const val = String(text || '').trim();
  if (!val) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(val);
      return true;
    }
  } catch (err) {
    // Continua para fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = val;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch (err) {
    return false;
  }
}

function matchesModuleQuery(mod, terms) {
  if (!terms.length) return true;
  const hay = normalizeSearch(
    `${mod.abbr || ''} ${mod.title || ''} ${mod.language || ''} ${mod.fileName || ''}`
  );
  return terms.every((t) => hay.includes(t));
}

function getModuleSortBy() {
  return store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
}

function getModulePrimaryLabel(mod) {
  if (!mod) return '';
  if (getModuleSortBy() === 'title') {
    return mod.title || mod.abbr || mod.fileName || '';
  }
  return mod.abbr || mod.title || mod.fileName || '';
}

function getModuleSecondaryLabel(mod) {
  if (!mod) return '';
  const primary = getModulePrimaryLabel(mod);
  const other = getModuleSortBy() === 'title' ? (mod.abbr || '') : (mod.title || '');
  return other && other !== primary ? other : '';
}

function getModuleTooltip(mod) {
  if (!mod) return '';
  const primary = getModulePrimaryLabel(mod);
  const secondary = getModuleSecondaryLabel(mod);
  return secondary ? `${primary} — ${secondary}` : primary;
}

export function recordRecentModule(kind, modulePath) {
  const k = normalizeKind(kind);
  const p = String(modulePath || '').trim();
  if (!p) return;
  const current = Array.isArray(recentMap[k]) ? recentMap[k] : [];
  recentMap[k] = [p, ...current.filter((x) => x !== p)].slice(0, MAX_RECENT);
  saveRecents();
}

export function getQuickModulesList(kind, modules, activePath = '', maxItems = 8) {
  const k = normalizeKind(kind);
  const list = Array.isArray(modules) ? modules : [];
  if (!list.length) return [];

  const byPath = new Map(list.map((m) => [m.path, m]));
  const picked = [];
  const seen = new Set();
  if (activePath) seen.add(activePath);

  const pushIfNew = (mod) => {
    if (!mod || !mod.path || seen.has(mod.path)) return;
    seen.add(mod.path);
    picked.push(mod);
  };

  // 1. Favoritos primeiro
  for (const mod of list) {
    if (picked.length >= maxItems) break;
    if (mod.isFavorite) pushIfNew(mod);
  }

  // 2. Recentes usados
  for (const p of recentMap[k] || []) {
    if (picked.length >= maxItems) break;
    pushIfNew(byPath.get(p));
  }

  // 3. Completa com os primeiros da lista
  for (const mod of list) {
    if (picked.length >= maxItems) break;
    pushIfNew(mod);
  }

  return picked;
}

export function renderQuickTabs(containerEl, kind, modules, activePath, onSelect) {
  if (!containerEl) return;
  const quick = getQuickModulesList(kind, modules, activePath, 8);
  if (!quick.length) {
    containerEl.innerHTML = '';
    return;
  }

  containerEl.innerHTML = quick.map((m) => {
    const label = getModulePrimaryLabel(m);
    return (
      `<button type="button" class="ms-quick-tab" data-quick-path="${escapeHtml(m.path)}" title="${escapeHtml(getModuleTooltip(m))}">` +
        escapeHtml(label) +
      '</button>'
    );
  }).join('');

  containerEl.onclick = (ev) => {
    const btn = ev.target.closest('[data-quick-path]');
    if (!btn) return;
    const path = btn.getAttribute('data-quick-path') || '';
    if (path && typeof onSelect === 'function') {
      onSelect(path);
    }
  };
}

export function closeShellPopover() {
  dropdownOpenSeq++;
  if (typeof activePopoverCleanup === 'function') {
    try {
      activePopoverCleanup();
    } catch (err) {
      // Ignora erro na limpeza
    }
    activePopoverCleanup = null;
  }
}

function createAnchoredPopover({ anchorEl, align = 'left', width = 320, maxHeightRatio = 0.84 }) {
  closeShellPopover();

  const backdrop = document.createElement('div');
  backdrop.className = 'ms-popover-backdrop';
  backdrop.setAttribute('data-bref-skip', '1');

  const panel = document.createElement('div');
  panel.className = 'ms-popover-panel';
  panel.setAttribute('role', 'menu');
  panel.setAttribute('data-bref-skip', '1');

  const vw = window.innerWidth || 360;
  const vh = window.innerHeight || 640;
  const topbar = document.getElementById('topbar');
  const topRect = topbar ? topbar.getBoundingClientRect() : null;
  const anchorRect = anchorEl ? anchorEl.getBoundingClientRect() : null;

  const panelW = Math.min(width, vw - 12);
  const top = Math.max(44, Math.round(topRect ? topRect.bottom : (anchorRect ? anchorRect.bottom : 48)));
  const maxH = Math.max(200, Math.min(Math.round(vh * maxHeightRatio), vh - top - 10));

  let left = 6;
  if (align === 'right') {
    left = Math.max(6, vw - panelW - 6);
  } else if (anchorRect) {
    left = Math.max(6, Math.min(Math.round(anchorRect.left), vw - panelW - 6));
  }

  panel.style.top = `${top}px`;
  panel.style.left = `${left}px`;
  panel.style.width = `${panelW}px`;
  panel.style.maxHeight = `${maxH}px`;

  document.body.appendChild(backdrop);
  document.body.appendChild(panel);

  let extraCleanup = null;

  const close = () => {
    if (typeof extraCleanup === 'function') {
      try {
        extraCleanup();
      } catch (err) {
        // Ignora erro
      }
      extraCleanup = null;
    }
    backdrop.remove();
    panel.remove();
    window.removeEventListener('keydown', onKey);
    activePopoverCleanup = null;
  };

  const onKey = (ev) => {
    if (ev.key === 'Escape') close();
  };

  backdrop.addEventListener('click', close);
  window.addEventListener('keydown', onKey);
  activePopoverCleanup = close;

  return {
    panel,
    close,
    setCleanup(fn) {
      extraCleanup = fn;
    }
  };
}

export function openViewsDropdown({
  anchorEl,
  onSelectMode,
  onOpenMaps,
  onOpenPhotos,
  onOpenTimeline,
  onOpenVisualStudio,
  onOpenGeminiAi,
  onOpenUnifiedSearch,
  onOpenBibleSearch,
  onOpenDictTerms,
  onOpenSettings,
  onOpenLogs,
  onQuickSelectBible,
  onQuickSelectCommentary,
  onQuickSelectDict
} = {}) {
  const pop = createAnchoredPopover({ anchorEl, align: 'left', width: 290 });
  const mode = store.getActiveMode();
  const isBible = mode === 'bible';
  const isCmt = mode === 'commentary';
  const isDict = mode === 'dictionary';

  const activeBible = store.getActiveBible();
  const activeCmt = store.getActiveCommentary();
  const activeDict = store.getActiveDictionary();

  let quickList = [];
  let quickActivePath = '';
  let quickTitle = '';

  if (isDict) {
    quickList = getQuickModulesList('dictionary', store.getDictionaries(), '', 7);
    quickActivePath = activeDict ? activeDict.path : '';
    quickTitle = 'Dicionários rápidos';
  } else if (isCmt) {
    quickList = getQuickModulesList('commentary', store.getCommentaries(), '', 7);
    quickActivePath = activeCmt ? activeCmt.path : '';
    quickTitle = 'Comentários rápidos';
  } else {
    quickList = getQuickModulesList('bible', store.getBibles(), '', 7);
    quickActivePath = activeBible ? activeBible.path : '';
    quickTitle = 'Bíblias rápidas';
  }

  const quickRowsHtml = quickList.map((m) => {
    const isAct = m.path === quickActivePath;
    const primary = getModulePrimaryLabel(m);
    const secondary = getModuleSecondaryLabel(m);
    return `
      <div class="ms-dropdown-row${isAct ? ' is-active' : ''}">
        <button type="button" class="ms-dropdown-btn" data-drawer-mod="${escapeHtml(m.path)}">
          <span class="ms-dropdown-text">
            <span class="ms-dropdown-title">${escapeHtml(primary)}</span>
            ${secondary ? `<span class="ms-dropdown-sub">${escapeHtml(secondary)}</span>` : ''}
          </span>
        </button>
      </div>
    `;
  }).join('');

  pop.panel.innerHTML = `
    <div class="ms-popover-list">
      <div class="ms-dropdown-row${isBible ? ' is-active' : ''}">
        <button type="button" class="ms-dropdown-btn" data-drawer-act="bible">
          <span class="ms-res-badge ms-res-badge--bible">&#10013;</span>
          <span class="ms-dropdown-title">Bíblias</span>
        </button>
      </div>
      <div class="ms-dropdown-row${isCmt ? ' is-active' : ''}">
        <button type="button" class="ms-dropdown-btn" data-drawer-act="commentary">
          <span class="ms-res-badge ms-res-badge--commentary">C</span>
          <span class="ms-dropdown-title">Comentários</span>
        </button>
      </div>
      <div class="ms-dropdown-row${isDict ? ' is-active' : ''}">
        <button type="button" class="ms-dropdown-btn" data-drawer-act="dictionary">
          <span class="ms-res-badge ms-res-badge--dict">D</span>
          <span class="ms-dropdown-title">Dicionários</span>
        </button>
      </div>
      <div class="ms-dropdown-row">
        <button type="button" class="ms-dropdown-btn" data-drawer-act="maps">
          <span class="ms-res-badge ms-res-badge--map">M</span>
          <span class="ms-dropdown-title">Mapas e Atlas</span>
        </button>
      </div>
      <div class="ms-dropdown-row">
        <button type="button" class="ms-dropdown-btn" data-drawer-act="photos">
          <span class="ms-res-badge ms-res-badge--photo">F</span>
          <span class="ms-dropdown-title">Fotos e Ilustrações</span>
        </button>
      </div>
      ${typeof onOpenTimeline === 'function' ? `
        <div class="ms-dropdown-row">
          <button type="button" class="ms-dropdown-btn" data-drawer-act="timeline">
            <span class="ms-res-badge" style="background:var(--bg-subtle);color:var(--ms-bar-fg);">&#128337;</span>
            <span class="ms-dropdown-title">Linha do Tempo</span>
          </button>
        </div>
      ` : ''}
      ${typeof onOpenVisualStudio === 'function' ? `
        <div class="ms-dropdown-row">
          <button type="button" class="ms-dropdown-btn" data-drawer-act="visual-studio">
            <span class="ms-res-badge" style="background:var(--bg-subtle);color:var(--accent, #2561a0);">&#128202;</span>
            <span class="ms-dropdown-title">Estúdio Visual</span>
          </button>
        </div>
      ` : ''}
      ${typeof onOpenGeminiAi === 'function' ? `
        <div class="ms-dropdown-row">
          <button type="button" class="ms-dropdown-btn" data-drawer-act="gemini-ai">
            <span class="ms-res-badge" style="background:linear-gradient(135deg,#2563eb,#7c3aed);color:#ffffff;">&#10024;</span>
            <span class="ms-dropdown-title">IA Gemini (Orquestrador)</span>
          </button>
        </div>
      ` : ''}
      <div class="ms-dropdown-row">
        <button type="button" class="ms-dropdown-btn" data-drawer-act="unified-search">
          <span class="ms-res-badge" style="background:var(--bg-subtle);color:var(--ms-arrow-blue);">&#128269;</span>
          <span class="ms-dropdown-title">Pesquisa Unificada</span>
        </button>
      </div>
      <div class="ms-dropdown-row">
        <button type="button" class="ms-dropdown-btn" data-drawer-act="dict-terms">
          <span class="ms-res-badge" style="background:var(--bg-subtle);color:var(--ms-bar-fg);">&#9776;</span>
          <span class="ms-dropdown-title">Termos do Dicionário</span>
        </button>
      </div>
      <div class="ms-dropdown-row">
        <button type="button" class="ms-dropdown-btn" data-drawer-act="settings">
          <span class="ms-res-badge" style="background:var(--bg-subtle);color:var(--ms-bar-fg);">&#9881;</span>
          <span class="ms-dropdown-title">Configurações e Fontes</span>
        </button>
      </div>
      <div class="ms-dropdown-row">
        <button type="button" class="ms-dropdown-btn" data-drawer-act="logs">
          <span class="ms-res-badge" style="background:var(--bg-subtle);color:var(--ms-bar-muted);">!</span>
          <span class="ms-dropdown-title">Logs de Diagnóstico</span>
        </button>
      </div>

      ${quickList.length ? `<div class="ms-drawer-sep"></div><div class="ms-drawer-section-label">${escapeHtml(quickTitle)}</div>${quickRowsHtml}` : ''}
    </div>
  `;

  pop.panel.addEventListener('click', (ev) => {
    const actBtn = ev.target.closest('[data-drawer-act]');
    if (actBtn) {
      const act = actBtn.getAttribute('data-drawer-act');
      pop.close();
      if (act === 'bible' && onSelectMode) onSelectMode('bible');
      if (act === 'commentary' && onSelectMode) onSelectMode('commentary');
      if (act === 'dictionary' && onSelectMode) onSelectMode('dictionary');
      if (act === 'maps' && typeof onOpenMaps === 'function') onOpenMaps();
      if (act === 'photos' && typeof onOpenPhotos === 'function') onOpenPhotos();
      if (act === 'timeline' && typeof onOpenTimeline === 'function') onOpenTimeline();
      if (act === 'visual-studio' && typeof onOpenVisualStudio === 'function') onOpenVisualStudio();
      if (act === 'gemini-ai' && typeof onOpenGeminiAi === 'function') onOpenGeminiAi();
      if (act === 'unified-search') {
        if (typeof onOpenUnifiedSearch === 'function') onOpenUnifiedSearch(mode);
        else if (typeof onOpenBibleSearch === 'function') onOpenBibleSearch();
      }
      if (act === 'dict-terms' && onOpenDictTerms) onOpenDictTerms();
      if (act === 'settings' && onOpenSettings) onOpenSettings();
      if (act === 'logs' && onOpenLogs) onOpenLogs();
      return;
    }

    const modBtn = ev.target.closest('[data-drawer-mod]');
    if (modBtn) {
      const path = modBtn.getAttribute('data-drawer-mod') || '';
      pop.close();
      if (isDict && onQuickSelectDict) onQuickSelectDict(path);
      else if (isCmt && onQuickSelectCommentary) onQuickSelectCommentary(path);
      else if (onQuickSelectBible) onQuickSelectBible(path);
    }
  });
}

export async function openModuleDropdown({
  kind = 'bible',
  anchorEl,
  filterTerm = '',
  searchOptions = null,
  passage = null,
  onSelect,
  onOpenSources
} = {}) {
  ensureActiveFolderStyles();
  const openSeq = ++dropdownOpenSeq;
  const normKind = normalizeKind(kind);
  const isDict = normKind === 'dictionary';
  const isCmt = normKind === 'commentary';

  const cleanFilter = isDict ? normalizeLookupTerm(filterTerm) : '';
  const effectiveOpts = isDict
    ? normalizeDictSearchOptions(searchOptions || {})
    : null;

  const hasPassageFilter = Boolean(
    isCmt &&
    passage &&
    Number(passage.book) > 0 &&
    Number(passage.chapter) > 0
  );
  const pBook = hasPassageFilter ? Number(passage.book) : 1;
  const pChapter = hasPassageFilter ? Number(passage.chapter) : 1;
  const pVerse = hasPassageFilter ? (Number(passage.verse) || 1) : 1;
  const passageLabel = hasPassageFilter ? formatReference(pBook, pChapter, pVerse) : '';

  const getAll = () => {
    if (isDict) return store.getDictionaries();
    if (isCmt) return store.getCommentaries();
    return store.getBibles();
  };
  const getActive = () => {
    if (isDict) return store.getActiveDictionary();
    if (isCmt) return store.getActiveCommentary();
    return store.getActiveBible();
  };

  const singularLabel = isDict ? 'dicionário' : (isCmt ? 'comentário' : 'Bíblia');
  const pluralLabel = isDict ? 'dicionário(s)' : (isCmt ? 'comentário(s)' : 'Bíblia(s)');

  const initialList = getAll();
  if (!initialList.length) {
    const emptyPop = createAnchoredPopover({ anchorEl, align: 'left', width: 340, maxHeightRatio: 0.86 });
    emptyPop.panel.innerHTML = `
      <div class="ms-popover-empty">
        <p style="margin:0 0 10px;">Nenhum ${isDict ? 'dicionário' : (isCmt ? 'comentário' : 'módulo bíblico')} registrado.</p>
        <button type="button" class="primary-btn" id="ms-pop-go-sources">Configurar Fontes</button>
      </div>
    `;
    emptyPop.panel.querySelector('#ms-pop-go-sources')?.addEventListener('click', () => {
      emptyPop.close();
      if (onOpenSources) onOpenSources();
    });
    return;
  }

  let searchQuery = '';
  let expandedActivePath = '';
  const hasContextLookup = Boolean(cleanFilter || hasPassageFilter);
  let scanController = null;
  let scanDone = 0;
  let scanTotal = initialList.length;
  let isScanning = false;
  let nativeIndexBuilding = false;
  let matchedEntries = [];

  if (hasContextLookup && isDict) {
    const targetPool = effectiveOpts.favoritesOnly
      ? initialList.filter((m) => m.isFavorite)
      : initialList;
    scanTotal = targetPool.length;
    const cached = getCachedDictionariesWithTerm(initialList, cleanFilter, effectiveOpts);
    if (cached) {
      matchedEntries = cached;
      scanDone = scanTotal;
      isScanning = false;
    } else if (scanTotal > 0) {
      const nativeRes = await queryNativeDictionariesWithTerm(initialList, cleanFilter, effectiveOpts);
      if (openSeq !== dropdownOpenSeq) return;

      if (nativeRes && nativeRes.supported) {
        scanTotal = nativeRes.totalCount || scanTotal;
        matchedEntries = nativeRes.matches || [];
        if (nativeRes.ready) {
          scanDone = scanTotal;
          isScanning = false;
          nativeIndexBuilding = false;
        } else {
          scanDone = nativeRes.indexedCount || 0;
          isScanning = true;
          nativeIndexBuilding = true;
        }
      } else {
        isScanning = true;
      }
    }
  } else if (hasContextLookup && hasPassageFilter) {
    scanTotal = initialList.length;
    const cached = getCachedCommentariesForPassage(initialList, pBook, pChapter, pVerse);
    if (cached) {
      matchedEntries = cached;
      scanDone = scanTotal;
      isScanning = false;
    } else if (scanTotal > 0) {
      const nativeRes = await queryNativeCommentariesForPassage(initialList, pBook, pChapter, pVerse);
      if (openSeq !== dropdownOpenSeq) return;

      if (nativeRes && nativeRes.supported) {
        scanTotal = nativeRes.totalCount || initialList.length;
        matchedEntries = nativeRes.matches || [];
        if (nativeRes.ready) {
          scanDone = scanTotal;
          isScanning = false;
          nativeIndexBuilding = false;
        } else {
          scanDone = nativeRes.indexedCount || 0;
          isScanning = true;
          nativeIndexBuilding = true;
        }
      } else {
        isScanning = true;
      }
    }
  }

  const pop = createAnchoredPopover({ anchorEl, align: 'left', width: 340, maxHeightRatio: 0.86 });

  pop.panel.innerHTML = `
    <div class="ms-popover-search">
      <div class="ms-popover-input-box">
        <input
          type="search"
          class="ms-popover-input"
          id="ms-pop-input"
          placeholder="Filtrar ${singularLabel}..."
          autocomplete="off"
          autocorrect="off"
          spellcheck="false"
        />
        <button type="button" class="ms-popover-clear hidden" id="ms-pop-clear" aria-label="Limpar">&times;</button>
      </div>
      <div class="ms-popover-meta">
        <span id="ms-pop-meta"></span>
      </div>
    </div>
    <div class="ms-popover-list" id="ms-pop-list"></div>
    <div class="ms-popover-footer">
      <span style="font-size:11.5px;color:var(--ms-bar-muted);">★ fixa no topo • toque no ativo p/ abrir pasta</span>
      <button type="button" class="ms-popover-toggle-btn" id="ms-pop-sources">Fontes</button>
    </div>
  `;

  const inputEl = pop.panel.querySelector('#ms-pop-input');
  const clearBtn = pop.panel.querySelector('#ms-pop-clear');
  const metaEl = pop.panel.querySelector('#ms-pop-meta');
  const listEl = pop.panel.querySelector('#ms-pop-list');

  function getFreshMatches() {
    const all = getAll();
    const byPath = new Map(all.map((m) => [m.path, m]));
    const origOrder = new Map(all.map((m, idx) => [m.path, idx]));
    const pri = isCmt
      ? { verse: 0, range: 1, chapter: 2, multiChapter: 3, bookIntro: 4 }
      : { exact: 0, prefix: 1, title: 2, body: 3 };

    return matchedEntries
      .map((item) => {
        const fresh = byPath.get(item.module.path);
        if (!fresh) return null;
        return { ...item, module: fresh };
      })
      .filter(Boolean)
      .sort((a, b) => {
        const favDiff = Number(Boolean(b.module.isFavorite)) - Number(Boolean(a.module.isFavorite));
        if (favDiff !== 0) return favDiff;
        const ka = isCmt ? a.scopeKind : a.matchType;
        const kb = isCmt ? b.scopeKind : b.matchType;
        const pDiff = (pri[ka] ?? 9) - (pri[kb] ?? 9);
        if (pDiff !== 0) return pDiff;
        return (origOrder.get(a.module.path) ?? 999999) - (origOrder.get(b.module.path) ?? 999999);
      });
  }

  function scrollActiveIntoView() {
    window.requestAnimationFrame(() => {
      const actRow = listEl && listEl.querySelector('.ms-dropdown-row.is-active');
      if (actRow) {
        actRow.scrollIntoView({ behavior: 'auto', block: 'center' });
      }
    });
  }

  function buildActiveFolderBarHtml(mod) {
    const realPath = resolveModuleRealPath(mod);
    const { folder, fileName } = extractFolderAndFile(realPath);
    const hasFile = Boolean(realPath);

    return `
      <div class="ms-active-folder-bar">
        <div class="ms-active-folder-path">
          <div class="ms-active-folder-file">${escapeHtml(fileName || mod.fileName || getModulePrimaryLabel(mod))}</div>
          ${folder ? `<div>${escapeHtml(folder)}</div>` : ''}
        </div>
        <div class="ms-active-folder-actions">
          ${hasFile ? `
            <button type="button" class="ms-active-folder-btn ms-active-folder-btn--primary" data-pop-open-folder="${escapeHtml(realPath)}">
              <span>&#128193; Abrir pasta no celular</span>
            </button>
            <button type="button" class="ms-active-folder-btn" data-pop-copy-folder="${escapeHtml(folder || realPath)}">
              <span>Copiar caminho</span>
            </button>
          ` : '<span class="ms-active-folder-path">Módulo interno sem arquivo externo.</span>'}
        </div>
      </div>
    `;
  }

  function buildModuleRowHtml(m, active, hitInfo) {
    const isAct = Boolean(active && active.path === m.path);
    const isExpanded = isAct && expandedActivePath === m.path;
    const primary = getModulePrimaryLabel(m);
    const secondary = getModuleSecondaryLabel(m);
    const extraMeta = [m.language, m.hasStrongs ? 'Strong' : ''].filter(Boolean).join(' • ');

    let hitLineHtml = '';
    if (hitInfo) {
      hitLineHtml = isCmt
        ? `<span class="ms-dropdown-hit">${escapeHtml(hitInfo.badge)} • ${escapeHtml(hitInfo.label)}</span>`
        : `<span class="ms-dropdown-hit">Verbete • ${escapeHtml(hitInfo.word)}</span>`;
    }

    return `
      <div class="ms-dropdown-row${isAct ? ' is-active' : ''}">
        <button type="button" class="ms-dropdown-btn" data-pop-select="${escapeHtml(m.path)}"${isAct ? ' data-pop-is-active="1"' : ''}>
          <span class="ms-dropdown-text">
            <span class="ms-dropdown-title">${escapeHtml(primary)}</span>
            ${hitLineHtml}
            ${secondary ? `<span class="ms-dropdown-sub">${escapeHtml(secondary)}</span>` : ''}
            ${extraMeta ? `<span class="ms-dropdown-sub" style="opacity:0.78;">${escapeHtml(extraMeta)}</span>` : ''}
          </span>
        </button>
        <button
          type="button"
          class="ms-dropdown-star${m.isFavorite ? ' is-fav' : ''}"
          data-pop-fav-id="${m.id}"
          data-pop-fav-next="${m.isFavorite ? '0' : '1'}"
          aria-label="Favoritar módulo"
        >${m.isFavorite ? '&#9733;' : '&#9734;'}</button>
      </div>
      ${isExpanded ? buildActiveFolderBarHtml(m) : ''}
    `;
  }

  function renderRows() {
    const all = getAll();
    const active = getActive();
    const sortLabel = getModuleSortBy() === 'title' ? 'Descrição' : 'Abreviação';
    const freshMatches = hasContextLookup ? getFreshMatches() : [];
    const matchByPath = new Map(freshMatches.map((it) => [it.module.path, it]));
    const matchedMods = freshMatches.map((it) => it.module);
    const otherMods = all.filter((m) => !matchByPath.has(m.path));

    const norm = normalizeSearch(searchQuery);
    const terms = norm ? norm.split(/\s+/).filter(Boolean) : [];
    const matchedFiltered = matchedMods.filter((m) => matchesModuleQuery(m, terms));
    const otherFiltered = otherMods.filter((m) => matchesModuleQuery(m, terms));
    const totalFiltered = matchedFiltered.length + otherFiltered.length;

    clearBtn?.classList.toggle('hidden', !searchQuery.length);

    if (metaEl) {
      if (hasContextLookup) {
        const targetLabel = isCmt ? passageLabel : `"${cleanFilter}"`;
        if (isScanning) {
          if (nativeIndexBuilding) {
            metaEl.textContent = isCmt
              ? `Indexando (${scanDone}/${scanTotal}) • ${freshMatches.length} em ${targetLabel} • Todos (${all.length})`
              : `Indexando (${scanDone}/${scanTotal}) • ${freshMatches.length} com ${targetLabel} • Todos (${all.length})`;
          } else {
            metaEl.textContent = `Verificando ${scanDone}/${scanTotal} • ${freshMatches.length} ${isCmt ? 'em' : 'com'} ${targetLabel} • Todos (${all.length})`;
          }
        } else if (terms.length) {
          metaEl.textContent = `${totalFiltered} de ${all.length} • ${matchedFiltered.length} ${isCmt ? 'em' : 'com'} ${targetLabel}`;
        } else if (freshMatches.length > 0) {
          metaEl.textContent = isCmt
            ? `${freshMatches.length} cobrem ${passageLabel} • Todos (${all.length})`
            : `${freshMatches.length} têm "${cleanFilter}" • Todos (${all.length})`;
        } else {
          metaEl.textContent = `${all.length} ${pluralLabel} • Ordem: ${sortLabel}`;
        }
      } else {
        metaEl.textContent = terms.length
          ? `${totalFiltered} de ${all.length} • Ordem: ${sortLabel}`
          : `${all.length} ${pluralLabel} • Ordem: ${sortLabel}`;
      }
    }

    if (!listEl) return;

    if (!totalFiltered) {
      listEl.innerHTML = '<div class="ms-popover-empty">Nenhum módulo encontrado.</div>';
      return;
    }

    const htmlParts = [];

    if (matchedFiltered.length > 0) {
      const hitHeader = isCmt
        ? `Cobrem ${passageLabel} (${matchedFiltered.length})`
        : `Contêm "${cleanFilter}" (${matchedFiltered.length})`;
      htmlParts.push(`<div class="ms-drawer-section-label">${escapeHtml(hitHeader)}</div>`);
      for (const m of matchedFiltered) {
        htmlParts.push(buildModuleRowHtml(m, active, matchByPath.get(m.path)));
      }
    }

    if (otherFiltered.length > 0) {
      if (matchedFiltered.length > 0) {
        const otherHeader = isCmt
          ? `Outros comentários (${otherFiltered.length})`
          : `Outros dicionários (${otherFiltered.length})`;
        htmlParts.push('<div class="ms-drawer-sep"></div>');
        htmlParts.push(`<div class="ms-drawer-section-label">${escapeHtml(otherHeader)}</div>`);
      }
      for (const m of otherFiltered) {
        htmlParts.push(buildModuleRowHtml(m, active, null));
      }
    }

    listEl.innerHTML = htmlParts.join('');
  }

  if (isScanning) {
    scanController = new AbortController();
    const signal = scanController.signal;
    pop.setCleanup(() => {
      if (scanController) {
        scanController.abort();
        scanController = null;
      }
    });

    const active = getActive();
    const scanPromise = isCmt
      ? findCommentariesForPassage(getAll(), pBook, pChapter, pVerse, {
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
      : findDictionariesWithTerm(getAll(), cleanFilter, {
          ...effectiveOpts,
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
        });

    scanPromise
      .then((finalList) => {
        if (signal.aborted) return;
        isScanning = false;
        nativeIndexBuilding = false;
        scanDone = scanTotal;
        matchedEntries = finalList;
        renderRows();
      })
      .catch(() => {
        if (signal.aborted) return;
        isScanning = false;
        nativeIndexBuilding = false;
        renderRows();
      });
  }

  inputEl?.addEventListener('input', () => {
    searchQuery = inputEl.value || '';
    renderRows();
    if (listEl) listEl.scrollTop = 0;
  });

  clearBtn?.addEventListener('click', () => {
    searchQuery = '';
    if (inputEl) {
      inputEl.value = '';
      inputEl.focus();
    }
    renderRows();
    scrollActiveIntoView();
  });

  pop.panel.querySelector('#ms-pop-sources')?.addEventListener('click', () => {
    pop.close();
    if (onOpenSources) onOpenSources();
  });

  listEl?.addEventListener('click', async (ev) => {
    const openFolderBtn = ev.target.closest('[data-pop-open-folder]');
    if (openFolderBtn) {
      const targetPath = openFolderBtn.getAttribute('data-pop-open-folder') || '';
      if (!targetPath) return;
      try {
        const res = await nativeBridge.openModuleFolder(targetPath);
        if (res && res.opened) {
          pop.close();
        } else {
          const folder = (res && res.folderPath) || extractFolderAndFile(targetPath).folder;
          await copyTextToClipboard(folder);
          eventBus.emit(
            EVENTS.TOAST,
            `Nenhum gerenciador abriu a pasta automaticamente. Caminho copiado: ${folder}`
          );
        }
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, err.message || 'Erro ao abrir pasta do arquivo.');
      }
      return;
    }

    const copyFolderBtn = ev.target.closest('[data-pop-copy-folder]');
    if (copyFolderBtn) {
      const folderText = copyFolderBtn.getAttribute('data-pop-copy-folder') || '';
      const copied = await copyTextToClipboard(folderText);
      eventBus.emit(
        EVENTS.TOAST,
        copied ? `Caminho copiado: ${folderText}` : folderText
      );
      return;
    }

    const favBtn = ev.target.closest('[data-pop-fav-id]');
    if (favBtn) {
      try {
        const res = await nativeBridge.setModuleFavorite(
          Number(favBtn.dataset.popFavId),
          favBtn.dataset.popFavNext === '1'
        );
        if (res && Array.isArray(res.modules)) {
          const internalDicts = store.getDictionaries().filter((m) => m && m.isInternalDictionary);
          const merged = internalDicts.length ? [...res.modules, ...internalDicts] : res.modules;
          store.setModulesOnly(merged);
        }
        renderRows();
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, err.message || 'Erro ao favoritar módulo.');
      }
      return;
    }

    const selBtn = ev.target.closest('[data-pop-select]');
    if (selBtn) {
      const selectedPath = selBtn.getAttribute('data-pop-select') || '';
      const isActiveItem = selBtn.getAttribute('data-pop-is-active') === '1';

      if (isActiveItem) {
        expandedActivePath = expandedActivePath === selectedPath ? '' : selectedPath;
        renderRows();
        if (expandedActivePath) {
          window.requestAnimationFrame(() => {
            const bar = listEl && listEl.querySelector('.ms-active-folder-bar');
            if (bar) bar.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          });
        }
        return;
      }

      const freshMatches = hasContextLookup ? getFreshMatches() : [];
      const matchInfo = hasContextLookup
        ? freshMatches.find((item) => item.module.path === selectedPath)
        : null;

      pop.close();
      if (typeof onSelect === 'function') {
        onSelect(selectedPath, {
          matchedWord: isDict && matchInfo ? matchInfo.word : '',
          keepFilterTerm: Boolean(isDict && hasContextLookup && matchInfo),
          matchInfo: matchInfo || null
        });
      }
    }
  });

  renderRows();
  const initialActive = getActive();
  const activeInMatches = Boolean(
    hasContextLookup &&
    initialActive &&
    matchedEntries.some((it) => it && it.module && it.module.path === initialActive.path)
  );
  if (!hasContextLookup || !matchedEntries.length || activeInMatches) {
    scrollActiveIntoView();
  }
}

export function openOverflowDropdown({ anchorEl, onOpenSettings, onOpenLogs } = {}) {
  const pop = createAnchoredPopover({ anchorEl, align: 'right', width: 260 });

  function render() {
    const prefs = store.getPrefs();
    const sortBy = prefs.bibleSortBy === 'title' ? 'title' : 'abbr';
    const themes = [
      { id: 'paper', label: 'Papel' },
      { id: 'light', label: 'Claro' },
      { id: 'sepia', label: 'Sépia' },
      { id: 'dark', label: 'Noturno' }
    ];

    pop.panel.innerHTML = `
      <div class="ms-popover-list">
        <div class="ms-drawer-section-label">Tema rápido</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;padding:4px 12px 10px;">
          ${themes.map((t) => (
            `<button type="button" class="ms-popover-toggle-btn" data-ov-theme="${t.id}" style="${prefs.theme === t.id ? 'background:var(--accent);color:#fff;border-color:var(--accent);' : ''}">${t.label}</button>`
          )).join('')}
        </div>

        <div class="ms-drawer-sep"></div>
        <div class="ms-drawer-section-label">Exibir módulos por</div>
        <div style="display:flex;gap:6px;padding:4px 12px 10px;">
          <button type="button" class="ms-popover-toggle-btn" data-ov-sort="abbr" style="${sortBy === 'abbr' ? 'background:var(--accent);color:#fff;border-color:var(--accent);' : ''}">Abreviação</button>
          <button type="button" class="ms-popover-toggle-btn" data-ov-sort="title" style="${sortBy === 'title' ? 'background:var(--accent);color:#fff;border-color:var(--accent);' : ''}">Descrição</button>
        </div>

        <div class="ms-drawer-sep"></div>
        <div class="ms-dropdown-row">
          <div style="display:flex;align-items:center;justify-content:space-between;width:100%;padding:8px 12px;font-size:13.5px;">
            <span>Fonte (${prefs.fontSize}px)</span>
            <span style="display:inline-flex;gap:6px;">
              <button type="button" class="ms-popover-toggle-btn" id="ov-font-dec">A-</button>
              <button type="button" class="ms-popover-toggle-btn" id="ov-font-inc">A+</button>
            </span>
          </div>
        </div>

        <div class="ms-dropdown-row">
          <button type="button" class="ms-dropdown-btn" data-ov-toggle="showStrongs">
            <span class="ms-dropdown-title">${prefs.showStrongs ? '&#10003; ' : ''}Códigos Strong</span>
          </button>
        </div>
        <div class="ms-dropdown-row">
          <button type="button" class="ms-dropdown-btn" data-ov-toggle="showMorph">
            <span class="ms-dropdown-title">${prefs.showMorph ? '&#10003; ' : ''}Morfologia</span>
          </button>
        </div>
        <div class="ms-dropdown-row">
          <button type="button" class="ms-dropdown-btn" data-ov-toggle="justifyText">
            <span class="ms-dropdown-title">${prefs.justifyText ? '&#10003; ' : ''}Texto justificado</span>
          </button>
        </div>

        <div class="ms-drawer-sep"></div>
        <div class="ms-dropdown-row">
          <button type="button" class="ms-dropdown-btn" id="ov-open-sources">
            <span class="ms-dropdown-title">Configurações e Fontes</span>
          </button>
        </div>
        <div class="ms-dropdown-row">
          <button type="button" class="ms-dropdown-btn" id="ov-open-logs">
            <span class="ms-dropdown-title">Logs de Diagnóstico</span>
          </button>
        </div>
      </div>
    `;

    pop.panel.querySelectorAll('[data-ov-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.updatePrefs({ theme: btn.getAttribute('data-ov-theme') });
        render();
      });
    });

    pop.panel.querySelectorAll('[data-ov-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.updatePrefs({ bibleSortBy: btn.getAttribute('data-ov-sort') });
        render();
      });
    });

    pop.panel.querySelector('#ov-font-dec')?.addEventListener('click', () => {
      store.updatePrefs({ fontSize: Math.max(14, store.getPrefs().fontSize - 1) });
      render();
    });

    pop.panel.querySelector('#ov-font-inc')?.addEventListener('click', () => {
      store.updatePrefs({ fontSize: Math.min(32, store.getPrefs().fontSize + 1) });
      render();
    });

    pop.panel.querySelectorAll('[data-ov-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-ov-toggle');
        const cur = store.getPrefs();
        store.updatePrefs({ [key]: !cur[key] });
        render();
      });
    });

    pop.panel.querySelector('#ov-open-sources')?.addEventListener('click', () => {
      pop.close();
      if (onOpenSettings) onOpenSettings();
    });

    pop.panel.querySelector('#ov-open-logs')?.addEventListener('click', () => {
      pop.close();
      if (onOpenLogs) onOpenLogs();
    });
  }

  render();
}

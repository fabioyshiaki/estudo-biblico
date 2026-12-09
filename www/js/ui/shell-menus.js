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
import {
  ensureSavedTranslationsIndexLoaded,
  hasSavedTranslationForModule
} from '../ai/gemini-screen-translator.js';
import { renderUiIcon } from './ui-icons.js';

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
      border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.09));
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
      border: 1px solid var(--border, rgba(0, 0, 0, 0.16));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f242b);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .ms-active-folder-btn--primary {
      border-color: var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
      color: var(--accent, #274c77);
    }
    .ms-active-folder-btn:active {
      transform: scale(0.97);
    }
    .ms-dropdown-tr-wrap {
      display: flex;
      align-items: center;
      margin-top: 3px;
    }
    .ms-dropdown-tr-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 7px;
      border-radius: var(--v3-radius-tag, 6px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--accent-soft, rgba(39, 76, 119, 0.11));
      color: var(--accent, #274c77);
      font-family: var(--font-ui, system-ui, sans-serif);
      font-size: 11.2px;
      font-weight: 600;
      line-height: 1.3;
      white-space: nowrap;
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

  for (const mod of list) {
    if (picked.length >= maxItems) break;
    if (mod.isFavorite) pushIfNew(mod);
  }
  for (const p of recentMap[k] || []) {
    if (picked.length >= maxItems) break;
    pushIfNew(byPath.get(p));
  }
  for (const mod of list) {
    if (picked.length >= maxItems) break;
    pushIfNew(mod);
  }
  return picked;
}

export function renderQuickTabs(containerEl) {
  if (containerEl) containerEl.innerHTML = '';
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

function createAnchoredPopover({ anchorEl, align = 'left', width = 300, maxHeightRatio = 0.84 }) {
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

  const panelW = Math.min(width, vw - 16);
  const top = Math.max(48, Math.round(topRect ? topRect.bottom + 4 : (anchorRect ? anchorRect.bottom + 4 : 52)));
  const maxH = Math.max(200, Math.min(Math.round(vh * maxHeightRatio), vh - top - 12));

  let left = 8;
  if (align === 'right') {
    left = Math.max(8, vw - panelW - 8);
  } else if (anchorRect) {
    left = Math.max(8, Math.min(Math.round(anchorRect.left), vw - panelW - 8));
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
  activeWorkspace = '',
  onSelectMode,
  onOpenLibrary,
  onOpenExegesis,
  onOpenMaps,
  onOpenTimeline,
  onOpenPeople,
  onOpenVisualStudio,
  onOpenSacrifices,
  onOpenGeminiAi,
  onOpenUnifiedSearch,
  onOpenBibleSearch,
  onOpenSettings
} = {}) {
  const pop = createAnchoredPopover({ anchorEl, align: 'left', width: 272 });
  const currentWs = activeWorkspace || store.getActiveMode();

  const menuItem = (id, label, iconName, isActive) => `
    <div class="ms-dropdown-row${isActive ? ' is-active' : ''}">
      <button type="button" class="ms-dropdown-btn" data-drawer-act="${id}">
        <span class="ms-menu-ic">${renderUiIcon(iconName, { size: 17 })}</span>
        <span class="ms-dropdown-title">${escapeHtml(label)}</span>
      </button>
    </div>
  `;

  pop.panel.innerHTML = `
    <div class="ms-popover-list ms-popover-list--menu">
      ${menuItem('bible', 'Bíblias', 'bible', currentWs === 'bible')}
      ${menuItem('commentary', 'Comentários', 'commentary', currentWs === 'commentary')}
      ${menuItem('dictionary', 'Dicionários', 'dictionary', currentWs === 'dictionary')}
      ${typeof onOpenLibrary === 'function' ? menuItem('library', 'Biblioteca', 'library', currentWs === 'library') : ''}

      <div class="ms-drawer-sep"></div>

      ${typeof onOpenExegesis === 'function' ? menuItem('exegesis', 'Exegese', 'exegesis', currentWs === 'exegesis') : ''}
      ${menuItem('maps', 'Mapas e Fotos', 'maps', currentWs === 'maps' || currentWs === 'photos')}
      ${typeof onOpenTimeline === 'function' ? menuItem('timeline', 'Linha do Tempo', 'timeline', currentWs === 'timeline') : ''}
      ${typeof onOpenPeople === 'function' ? menuItem('people', 'Personagens', 'people', currentWs === 'people') : ''}
      ${typeof onOpenVisualStudio === 'function' ? menuItem('visual-studio', 'Estúdio Visual', 'visualStudio', currentWs === 'visual_studio') : ''}
      ${typeof onOpenSacrifices === 'function' ? menuItem('sacrifices', 'Sistema Sacrificial', 'sacrifices', currentWs === 'sacrifices') : ''}
      ${typeof onOpenGeminiAi === 'function' ? menuItem('gemini-ai', 'IA', 'geminiAi', currentWs === 'gemini_ai') : ''}
      ${menuItem('unified-search', 'Pesquisa Unificada', 'search', currentWs === 'search')}

      <div class="ms-drawer-sep"></div>

      ${menuItem('settings', 'Configurações', 'settings', false)}
    </div>
  `;

  pop.panel.addEventListener('click', (ev) => {
    const actBtn = ev.target.closest('[data-drawer-act]');
    if (!actBtn) return;
    const act = actBtn.getAttribute('data-drawer-act');
    pop.close();

    if (act === 'bible' && onSelectMode) onSelectMode('bible');
    else if (act === 'commentary' && onSelectMode) onSelectMode('commentary');
    else if (act === 'dictionary' && onSelectMode) onSelectMode('dictionary');
    else if (act === 'library' && typeof onOpenLibrary === 'function') onOpenLibrary();
    else if (act === 'exegesis' && typeof onOpenExegesis === 'function') onOpenExegesis();
    else if (act === 'maps' && typeof onOpenMaps === 'function') onOpenMaps();
    else if (act === 'timeline' && typeof onOpenTimeline === 'function') onOpenTimeline();
    else if (act === 'people' && typeof onOpenPeople === 'function') onOpenPeople();
    else if (act === 'visual-studio' && typeof onOpenVisualStudio === 'function') onOpenVisualStudio();
    else if (act === 'sacrifices' && typeof onOpenSacrifices === 'function') onOpenSacrifices();
    else if (act === 'gemini-ai' && typeof onOpenGeminiAi === 'function') onOpenGeminiAi();
    else if (act === 'unified-search') {
      if (typeof onOpenUnifiedSearch === 'function') onOpenUnifiedSearch(store.getActiveMode());
      else if (typeof onOpenBibleSearch === 'function') onOpenBibleSearch();
    } else if (act === 'settings' && onOpenSettings) {
      onOpenSettings();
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

  const curState = store.getState();
  const hasPassageFilter = Boolean(
    isCmt &&
    passage &&
    Number(passage.book) > 0 &&
    Number(passage.chapter) > 0
  );
  const pBook = hasPassageFilter ? Number(passage.book) : (Number(curState.book) || 1);
  const pChapter = hasPassageFilter ? Number(passage.chapter) : (Number(curState.chapter) || 1);
  const pVerse = hasPassageFilter ? (Number(passage.verse) || 1) : (Number(curState.verse) || 1);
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
              ${renderUiIcon('folder', { size: 14 })}
              <span>Abrir pasta</span>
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

    const hasSavedTr = hasSavedTranslationForModule({
      kind: normKind,
      modulePath: m.path,
      book: pBook,
      chapter: pChapter,
      verse: pVerse,
      word: isDict ? ((hitInfo && hitInfo.word) || cleanFilter || '') : ''
    });

    const savedTrHtml = hasSavedTr
      ? `<span class="ms-dropdown-tr-wrap"><span class="ms-dropdown-tr-badge">${renderUiIcon('geminiAi', { size: 11 })}<span>Tradução PT-BR</span></span></span>`
      : '';

    return `
      <div class="ms-dropdown-row${isAct ? ' is-active' : ''}">
        <button type="button" class="ms-dropdown-btn" data-pop-select="${escapeHtml(m.path)}"${isAct ? ' data-pop-is-active="1"' : ''}>
          <span class="ms-dropdown-text">
            <span class="ms-dropdown-title">${escapeHtml(primary)}</span>
            ${savedTrHtml}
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
          metaEl.textContent = nativeIndexBuilding
            ? `Indexando (${scanDone}/${scanTotal}) • ${freshMatches.length} ${isCmt ? 'em' : 'com'} ${targetLabel}`
            : `Verificando ${scanDone}/${scanTotal} • ${freshMatches.length} ${isCmt ? 'em' : 'com'} ${targetLabel}`;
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

  ensureSavedTranslationsIndexLoaded()
    .then(() => {
      if (openSeq === dropdownOpenSeq && pop && pop.panel && pop.panel.isConnected) {
        const prevTop = listEl ? listEl.scrollTop : 0;
        renderRows();
        if (listEl) listEl.scrollTop = prevTop;
      }
    })
    .catch(() => {});
}

export function openOverflowDropdown({ anchorEl, onOpenSettings, onOpenLogs } = {}) {
  const pop = createAnchoredPopover({ anchorEl, align: 'right', width: 276 });

  function render() {
    const prefs = store.getPrefs();
    const sortBy = prefs.bibleSortBy === 'title' ? 'title' : 'abbr';
    const themes = [
      { id: 'paper', label: 'Papel' },
      { id: 'light', label: 'Claro' },
      { id: 'sepia', label: 'Sépia' },
      { id: 'dark', label: 'Noturno' }
    ];

    const toggleRow = (key, label, defaultTrue = false) => {
      const active = defaultTrue ? prefs[key] !== false : Boolean(prefs[key]);
      return `
        <div class="ms-dropdown-row">
          <button type="button" class="ms-dropdown-btn" data-ov-toggle="${key}" data-ov-def="${defaultTrue ? '1' : '0'}">
            <span class="ms-dropdown-title">${active ? '&#10003; ' : ''}${escapeHtml(label)}</span>
          </button>
        </div>
      `;
    };

    pop.panel.innerHTML = `
      <div class="ms-popover-list">
        <div class="ms-drawer-section-label">Tema</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;padding:4px 12px 10px;">
          ${themes.map((t) => (
            `<button type="button" class="ms-popover-toggle-btn" data-ov-theme="${t.id}" style="${prefs.theme === t.id ? 'background:var(--accent);color:var(--accent-text);border-color:var(--accent);' : ''}">${t.label}</button>`
          )).join('')}
        </div>

        <div class="ms-drawer-sep"></div>
        <div class="ms-drawer-section-label">Exibir módulos por</div>
        <div style="display:flex;gap:6px;padding:4px 12px 10px;">
          <button type="button" class="ms-popover-toggle-btn" data-ov-sort="abbr" style="${sortBy === 'abbr' ? 'background:var(--accent);color:var(--accent-text);border-color:var(--accent);' : ''}">Abreviação</button>
          <button type="button" class="ms-popover-toggle-btn" data-ov-sort="title" style="${sortBy === 'title' ? 'background:var(--accent);color:var(--accent-text);border-color:var(--accent);' : ''}">Descrição</button>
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

        <div class="ms-drawer-sep"></div>
        <div class="ms-drawer-section-label">Informações nas palavras</div>
        ${toggleRow('showStrongs', 'Códigos Strong', false)}
        ${toggleRow('showMorph', 'Morfologia', false)}
        ${toggleRow('showLemma', 'Lema / Raiz', true)}
        ${toggleRow('showTranslit', 'Transliteração / Fonética', true)}
        ${toggleRow('showGloss', 'Tradução / Glosa', true)}
        ${toggleRow('showLexCodes', 'Outros códigos (LN, BDB, TWOT, GK, Freq.)', true)}
        ${toggleRow('showFootnotes', 'Notas de rodapé', true)}

        <div class="ms-drawer-sep"></div>
        ${toggleRow('justifyText', 'Texto justificado', false)}

        <div class="ms-drawer-sep"></div>
        <div class="ms-dropdown-row">
          <button type="button" class="ms-dropdown-btn" id="ov-open-sources">
            <span class="ms-dropdown-title">Configurações</span>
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
        const defTrue = btn.getAttribute('data-ov-def') === '1';
        const cur = store.getPrefs();
        const curVal = defTrue ? cur[key] !== false : Boolean(cur[key]);
        store.updatePrefs({ [key]: !curVal });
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

// FIM shell-menus.js

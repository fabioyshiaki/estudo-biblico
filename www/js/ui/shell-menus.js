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
  getCachedDictionariesWithTerm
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
let quickDictScanController = null;
let quickDictScanSeq = 0;

function ensureDictPresenceStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('ms-dict-presence-styles')) return;

  const style = document.createElement('style');
  style.id = 'ms-dict-presence-styles';
  style.textContent = `
    .ms-dict-section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 6px 12px 5px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      background: var(--bg-subtle, rgba(0, 0, 0, 0.045));
      border-top: 1px solid var(--border-color, rgba(0, 0, 0, 0.08));
      border-bottom: 1px solid var(--border-color, rgba(0, 0, 0, 0.08));
      color: var(--text-muted, #5c6672);
    }
    .ms-dict-section-head--has {
      color: #166534;
      background: rgba(22, 163, 74, 0.09);
    }
    [data-theme="dark"] .ms-dict-section-head--has {
      color: #7ee2a8;
      background: rgba(74, 222, 128, 0.12);
    }
    .ms-dropdown-row.ms-dict-row--has {
      border-left: 3.5px solid #1e8e4e;
    }
    .ms-dropdown-row.ms-dict-row--missing {
      opacity: 0.56;
      border-left: 3.5px solid transparent;
    }
    .ms-dropdown-row.ms-dict-row--missing:hover,
    .ms-dropdown-row.ms-dict-row--missing:active {
      opacity: 0.85;
    }
    .ms-dropdown-row.ms-dict-row--pending {
      border-left: 3.5px solid transparent;
    }
    .ms-dropdown-row.ms-dict-row--active {
      opacity: 1 !important;
      border-left: 3.5px solid #2561a0 !important;
      background: rgba(37, 97, 160, 0.11) !important;
    }
    [data-theme="dark"] .ms-dropdown-row.ms-dict-row--active {
      border-left-color: #7cb8ff !important;
      background: rgba(124, 184, 255, 0.16) !important;
    }
    .ms-dropdown-row.ms-dict-row--active .ms-dropdown-title {
      color: #1d4f85 !important;
      font-weight: 700;
    }
    [data-theme="dark"] .ms-dropdown-row.ms-dict-row--active .ms-dropdown-title {
      color: #96c7ff !important;
    }
    .ms-dropdown-row.ms-dict-row--has:not(.ms-dict-row--active) .ms-dropdown-title {
      font-weight: 600;
    }
    .ms-dict-title-line {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      width: 100%;
    }
    .ms-dict-title-line .ms-dropdown-title {
      min-width: 0;
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ms-dict-badges {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }
    .ms-dict-pill {
      display: inline-flex;
      align-items: center;
      padding: 1px 6px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 700;
      line-height: 1.45;
      white-space: nowrap;
      border: 1px solid transparent;
    }
    .ms-dict-pill--active {
      background: #2561a0;
      color: #ffffff;
    }
    [data-theme="dark"] .ms-dict-pill--active {
      background: #4e8fd8;
      color: #0b1624;
    }
    .ms-dict-pill--has {
      background: rgba(22, 163, 74, 0.14);
      border-color: rgba(22, 163, 74, 0.36);
      color: #156e3a;
    }
    [data-theme="dark"] .ms-dict-pill--has {
      background: rgba(74, 222, 128, 0.18);
      border-color: rgba(74, 222, 128, 0.42);
      color: #82e8ab;
    }
    .ms-dict-pill--missing {
      background: transparent;
      border-color: var(--border-color, rgba(0, 0, 0, 0.15));
      color: var(--text-muted, #6c7682);
      font-weight: 600;
    }
    .ms-dict-pill--pending {
      background: transparent;
      border-color: var(--border-color, rgba(0, 0, 0, 0.12));
      color: var(--text-muted, #7a8490);
      font-weight: 500;
    }
    .ms-quick-tab.is-dict-has-term {
      font-weight: 600;
    }
    .ms-quick-tab.is-dict-has-term::before {
      content: "";
      display: inline-block;
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #1e8e4e;
      margin-right: 5px;
      vertical-align: middle;
    }
    [data-theme="dark"] .ms-quick-tab.is-dict-has-term::before {
      background: #6be29b;
    }
    .ms-quick-tab.is-dict-no-term {
      opacity: 0.48;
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

function applyQuickDictPresenceClasses(containerEl, quickModules, matchByPath, termLabel) {
  if (!containerEl) return;
  const byPath = new Map(quickModules.map((m) => [m.path, m]));
  containerEl.querySelectorAll('[data-quick-path]').forEach((btn) => {
    const path = btn.getAttribute('data-quick-path') || '';
    const mod = byPath.get(path);
    const baseTip = mod ? getModuleTooltip(mod) : '';
    const hit = matchByPath.get(path);
    if (hit) {
      btn.classList.add('is-dict-has-term');
      btn.classList.remove('is-dict-no-term');
      btn.title = baseTip ? `${baseTip} — Contém "${hit.word || termLabel}"` : `Contém "${hit.word || termLabel}"`;
    } else {
      btn.classList.remove('is-dict-has-term');
      btn.classList.add('is-dict-no-term');
      btn.title = baseTip ? `${baseTip} — Sem "${termLabel}"` : `Sem "${termLabel}"`;
    }
  });
}

export function renderQuickTabs(containerEl, kind, modules, activePath, onSelect, options = {}) {
  if (!containerEl) return;
  const k = normalizeKind(kind);
  const quick = getQuickModulesList(k, modules, activePath, 8);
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

  if (k === 'dictionary') {
    ensureDictPresenceStyles();
    if (quickDictScanController) {
      quickDictScanController.abort();
      quickDictScanController = null;
    }

    const cleanTerm = normalizeLookupTerm(options && options.term ? options.term : '');
    if (!cleanTerm) return;

    const presenceOpts = {
      ...normalizeDictSearchOptions((options && options.searchOptions) || {}),
      favoritesOnly: false
    };

    const fullCached = getCachedDictionariesWithTerm(modules, cleanTerm, presenceOpts);
    if (fullCached) {
      const hitMap = new Map(fullCached.map((it) => [it.module.path, it]));
      applyQuickDictPresenceClasses(containerEl, quick, hitMap, cleanTerm);
      return;
    }

    const quickCached = getCachedDictionariesWithTerm(quick, cleanTerm, presenceOpts);
    if (quickCached) {
      const hitMap = new Map(quickCached.map((it) => [it.module.path, it]));
      applyQuickDictPresenceClasses(containerEl, quick, hitMap, cleanTerm);
      return;
    }

    const seq = ++quickDictScanSeq;
    quickDictScanController = new AbortController();
    const signal = quickDictScanController.signal;

    findDictionariesWithTerm(quick, cleanTerm, {
      ...presenceOpts,
      activePath: activePath || '',
      concurrency: 4,
      signal
    })
      .then((matches) => {
        if (signal.aborted || seq !== quickDictScanSeq) return;
        const hitMap = new Map((matches || []).map((it) => [it.module.path, it]));
        applyQuickDictPresenceClasses(containerEl, quick, hitMap, cleanTerm);
      })
      .catch(() => {});
  }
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
  activeDictTerm = '',
  dictSearchOptions = null,
  onSelectMode,
  onOpenMaps,
  onOpenPhotos,
  onOpenTimeline,
  onOpenUnifiedSearch,
  onOpenBibleSearch,
  onOpenDictTerms,
  onOpenSettings,
  onOpenLogs,
  onQuickSelectBible,
  onQuickSelectCommentary,
  onQuickSelectDict
} = {}) {
  ensureDictPresenceStyles();
  const pop = createAnchoredPopover({ anchorEl, align: 'left', width: 296 });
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

  const cleanDictTerm = isDict ? normalizeLookupTerm(activeDictTerm) : '';
  const presenceOpts = isDict
    ? { ...normalizeDictSearchOptions(dictSearchOptions || {}), favoritesOnly: false }
    : null;

  let drawerMatchMap = null;
  let drawerScanning = false;

  if (isDict && cleanDictTerm && quickList.length) {
    const allDicts = store.getDictionaries();
    const cachedFull = getCachedDictionariesWithTerm(allDicts, cleanDictTerm, presenceOpts);
    const cachedQuick = cachedFull || getCachedDictionariesWithTerm(quickList, cleanDictTerm, presenceOpts);
    if (cachedQuick) {
      drawerMatchMap = new Map(cachedQuick.map((it) => [it.module.path, it]));
    } else {
      drawerScanning = true;
    }
  }

  function buildQuickRowsHtml() {
    return quickList.map((m) => {
      const isAct = m.path === quickActivePath;
      const primary = getModulePrimaryLabel(m);
      const secondary = getModuleSecondaryLabel(m);

      if (!isDict) {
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
      }

      const hit = drawerMatchMap ? drawerMatchMap.get(m.path) : null;
      const rowClasses = ['ms-dropdown-row'];
      if (isAct) rowClasses.push('is-active', 'ms-dict-row--active');
      if (cleanDictTerm) {
        if (hit) rowClasses.push('ms-dict-row--has');
        else if (drawerScanning) rowClasses.push('ms-dict-row--pending');
        else rowClasses.push('ms-dict-row--missing');
      }

      const pills = [];
      if (isAct) pills.push('<span class="ms-dict-pill ms-dict-pill--active">ATIVO</span>');
      if (cleanDictTerm) {
        if (hit) pills.push('<span class="ms-dict-pill ms-dict-pill--has">&#10003; Tem</span>');
        else if (drawerScanning) pills.push('<span class="ms-dict-pill ms-dict-pill--pending">...</span>');
        else pills.push('<span class="ms-dict-pill ms-dict-pill--missing">Sem</span>');
      }

      return `
        <div class="${rowClasses.join(' ')}">
          <button type="button" class="ms-dropdown-btn" data-drawer-mod="${escapeHtml(m.path)}">
            <span class="ms-dropdown-text">
              <span class="ms-dict-title-line">
                <span class="ms-dropdown-title">${escapeHtml(primary)}</span>
                ${pills.length ? `<span class="ms-dict-badges">${pills.join('')}</span>` : ''}
              </span>
              ${secondary ? `<span class="ms-dropdown-sub">${escapeHtml(secondary)}</span>` : ''}
            </span>
          </button>
        </div>
      `;
    }).join('');
  }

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

      ${quickList.length ? `<div class="ms-drawer-sep"></div><div class="ms-drawer-section-label">${escapeHtml(cleanDictTerm ? `${quickTitle} • "${cleanDictTerm}"` : quickTitle)}</div><div id="ms-drawer-quick-box">${buildQuickRowsHtml()}</div>` : ''}
    </div>
  `;

  if (drawerScanning && cleanDictTerm) {
    const ctrl = new AbortController();
    pop.setCleanup(() => ctrl.abort());
    findDictionariesWithTerm(quickList, cleanDictTerm, {
      ...presenceOpts,
      activePath: quickActivePath,
      concurrency: 4,
      signal: ctrl.signal
    })
      .then((matches) => {
        if (ctrl.signal.aborted) return;
        drawerScanning = false;
        drawerMatchMap = new Map((matches || []).map((it) => [it.module.path, it]));
        const box = pop.panel.querySelector('#ms-drawer-quick-box');
        if (box) box.innerHTML = buildQuickRowsHtml();
      })
      .catch(() => {
        if (ctrl.signal.aborted) return;
        drawerScanning = false;
        drawerMatchMap = new Map();
        const box = pop.panel.querySelector('#ms-drawer-quick-box');
        if (box) box.innerHTML = buildQuickRowsHtml();
      });
  }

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
  onPresenceReady,
  onOpenSources
} = {}) {
  ensureDictPresenceStyles();
  const openSeq = ++dropdownOpenSeq;
  const normKind = normalizeKind(kind);
  const isDict = normKind === 'dictionary';
  const isCmt = normKind === 'commentary';

  const cleanFilter = isDict ? normalizeLookupTerm(filterTerm) : '';
  const hasDictTerm = Boolean(isDict && cleanFilter);
  const effectiveOpts = isDict
    ? { ...normalizeDictSearchOptions(searchOptions || {}), favoritesOnly: false }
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
  const hasAutoFilter = Boolean(hasDictTerm || hasPassageFilter);
  // Nos dicionários: abre mostrando TODOS divididos em "Com o termo" e "Sem o termo" para leitura imediata.
  // Nos comentários: mantém o comportamento atual (só os que cobrem a passagem).
  let filterEnabled = hasPassageFilter;
  let scanController = null;
  let scanDone = 0;
  let scanTotal = initialList.length;
  let isScanning = false;
  let nativeIndexBuilding = false;
  let matchedEntries = [];

  if (hasDictTerm) {
    scanTotal = initialList.length;
    const cached = getCachedDictionariesWithTerm(initialList, cleanFilter, effectiveOpts);
    if (cached) {
      matchedEntries = cached;
      scanDone = scanTotal;
      isScanning = false;
    } else if (scanTotal > 0) {
      isScanning = true;
    }
  } else if (filterEnabled && hasPassageFilter) {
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

  const pop = createAnchoredPopover({ anchorEl, align: 'left', width: 356, maxHeightRatio: 0.86 });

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
        ${hasAutoFilter ? '<button type="button" class="ms-popover-toggle-btn" id="ms-pop-toggle-filter"></button>' : ''}
      </div>
    </div>
    <div class="ms-popover-list" id="ms-pop-list"></div>
    <div class="ms-popover-footer">
      <span style="font-size:11.5px;color:var(--ms-bar-muted);">★ fixa no topo e nas abas rápidas</span>
      <button type="button" class="ms-popover-toggle-btn" id="ms-pop-sources">Fontes</button>
    </div>
  `;

  const inputEl = pop.panel.querySelector('#ms-pop-input');
  const clearBtn = pop.panel.querySelector('#ms-pop-clear');
  const metaEl = pop.panel.querySelector('#ms-pop-meta');
  const toggleBtn = pop.panel.querySelector('#ms-pop-toggle-filter');
  const listEl = pop.panel.querySelector('#ms-pop-list');

  function getFreshMatches() {
    const all = getAll();
    const active = getActive();
    const activePath = active ? active.path : '';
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
        if (isDict && activePath) {
          const aAct = a.module.path === activePath ? 1 : 0;
          const bAct = b.module.path === activePath ? 1 : 0;
          if (aAct !== bAct) return bAct - aAct;
        }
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

  function buildDictionaryRowHtml(m, { isAct, hitInfo, pending = false } = {}) {
    const primary = getModulePrimaryLabel(m);
    const secondary = getModuleSecondaryLabel(m);
    const extraMeta = [m.language, m.hasStrongs ? 'Strong' : ''].filter(Boolean).join(' • ');

    const rowClasses = ['ms-dropdown-row'];
    if (isAct) rowClasses.push('is-active', 'ms-dict-row--active');
    if (hasDictTerm) {
      if (hitInfo) rowClasses.push('ms-dict-row--has');
      else if (pending) rowClasses.push('ms-dict-row--pending');
      else rowClasses.push('ms-dict-row--missing');
    }

    const pills = [];
    if (isAct) {
      pills.push('<span class="ms-dict-pill ms-dict-pill--active">ATIVO</span>');
    }
    if (hasDictTerm) {
      if (hitInfo) {
        pills.push('<span class="ms-dict-pill ms-dict-pill--has">&#10003; Tem</span>');
      } else if (pending) {
        pills.push('<span class="ms-dict-pill ms-dict-pill--pending">Verificando...</span>');
      } else {
        pills.push('<span class="ms-dict-pill ms-dict-pill--missing">Sem termo</span>');
      }
    }

    const showVariantWord = Boolean(
      hitInfo &&
      hitInfo.word &&
      normalizeSearch(hitInfo.word) !== normalizeSearch(cleanFilter)
    );

    return `
      <div class="${rowClasses.join(' ')}">
        <button type="button" class="ms-dropdown-btn" data-pop-select="${escapeHtml(m.path)}">
          <span class="ms-dropdown-text">
            <span class="ms-dict-title-line">
              <span class="ms-dropdown-title">${escapeHtml(primary)}</span>
              ${pills.length ? `<span class="ms-dict-badges">${pills.join('')}</span>` : ''}
            </span>
            ${showVariantWord ? `<span class="ms-dropdown-hit">Verbete: ${escapeHtml(hitInfo.word)}</span>` : ''}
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
    `;
  }

  function renderDictionaryRows() {
    const all = getAll();
    const active = getActive();
    const activePath = active ? active.path : '';
    const sortLabel = getModuleSortBy() === 'title' ? 'Descrição' : 'Abreviação';
    const norm = normalizeSearch(searchQuery);
    const terms = norm ? norm.split(/\s+/).filter(Boolean) : [];

    clearBtn?.classList.toggle('hidden', !searchQuery.length);

    if (!hasDictTerm) {
      const filtered = all.filter((m) => matchesModuleQuery(m, terms));
      if (metaEl) {
        metaEl.textContent = terms.length
          ? `${filtered.length} de ${all.length} • Ordem: ${sortLabel}`
          : `${all.length} ${pluralLabel} • Ordem: ${sortLabel}`;
      }
      if (!listEl) return;
      if (!filtered.length) {
        listEl.innerHTML = '<div class="ms-popover-empty">Nenhum dicionário encontrado.</div>';
        return;
      }
      listEl.innerHTML = filtered.map((m) => buildDictionaryRowHtml(m, {
        isAct: m.path === activePath,
        hitInfo: null,
        pending: false
      })).join('');
      return;
    }

    const freshMatches = getFreshMatches();
    const matchByPath = new Map(freshMatches.map((it) => [it.module.path, it]));
    const matchedMods = freshMatches
      .map((it) => it.module)
      .filter((m) => matchesModuleQuery(m, terms));

    const unmatchedMods = all
      .filter((m) => !matchByPath.has(m.path) && matchesModuleQuery(m, terms))
      .sort((a, b) => {
        const aAct = a.path === activePath ? 1 : 0;
        const bAct = b.path === activePath ? 1 : 0;
        if (aAct !== bAct) return bAct - aAct;
        return 0;
      });

    const totalWithTerm = freshMatches.length;
    const totalWithoutTerm = Math.max(0, all.length - totalWithTerm);

    if (toggleBtn) {
      toggleBtn.textContent = filterEnabled
        ? `Mostrar todos (${all.length})`
        : `Só com "${cleanFilter}" (${totalWithTerm})`;
    }

    if (metaEl) {
      if (isScanning) {
        metaEl.textContent = `Verificando "${cleanFilter}" (${scanDone}/${scanTotal}) • ${totalWithTerm} encontrado(s)`;
      } else {
        metaEl.textContent = `"${cleanFilter}": ${totalWithTerm} com termo • ${totalWithoutTerm} sem`;
      }
    }

    if (!listEl) return;

    if (filterEnabled) {
      if (!matchedMods.length) {
        if (isScanning) {
          listEl.innerHTML = `<div class="ms-popover-empty">Procurando "${escapeHtml(cleanFilter)}" (${scanDone}/${scanTotal})...</div>`;
          return;
        }
        listEl.innerHTML = `
          <div class="ms-popover-empty">
            <p style="margin:0 0 8px;">${terms.length ? 'Nenhum dicionário com o termo corresponde ao filtro.' : `Nenhum dicionário contém "${escapeHtml(cleanFilter)}".`}</p>
            ${!terms.length ? `<button type="button" class="ms-popover-toggle-btn" id="ms-pop-show-all">Mostrar todos (${all.length})</button>` : ''}
          </div>
        `;
        listEl.querySelector('#ms-pop-show-all')?.addEventListener('click', () => {
          filterEnabled = false;
          renderRows();
        });
        return;
      }

      listEl.innerHTML =
        `<div class="ms-dict-section-head ms-dict-section-head--has">` +
          `<span>&#10003; Com "${escapeHtml(cleanFilter)}"</span>` +
          `<span>${matchedMods.length}</span>` +
        '</div>' +
        matchedMods.map((m) => buildDictionaryRowHtml(m, {
          isAct: m.path === activePath,
          hitInfo: matchByPath.get(m.path),
          pending: false
        })).join('');
      return;
    }

    if (!matchedMods.length && !unmatchedMods.length) {
      listEl.innerHTML = '<div class="ms-popover-empty">Nenhum dicionário encontrado.</div>';
      return;
    }

    const parts = [];

    if (matchedMods.length) {
      parts.push(
        `<div class="ms-dict-section-head ms-dict-section-head--has">` +
          `<span>&#10003; Com "${escapeHtml(cleanFilter)}"</span>` +
          `<span>${matchedMods.length}</span>` +
        '</div>'
      );
      for (const m of matchedMods) {
        parts.push(buildDictionaryRowHtml(m, {
          isAct: m.path === activePath,
          hitInfo: matchByPath.get(m.path),
          pending: false
        }));
      }
    } else if (!isScanning && !terms.length) {
      parts.push(
        `<div class="ms-dict-section-head">` +
          `<span>Nenhum dicionário contém "${escapeHtml(cleanFilter)}"</span>` +
          '<span>0</span>' +
        '</div>'
      );
    }

    if (unmatchedMods.length) {
      const restLabel = isScanning
        ? `Ainda verificando (${scanDone}/${scanTotal})`
        : `Sem "${cleanFilter}"`;
      parts.push(
        `<div class="ms-dict-section-head">` +
          `<span>${escapeHtml(restLabel)}</span>` +
          `<span>${unmatchedMods.length}</span>` +
        '</div>'
      );
      for (const m of unmatchedMods) {
        parts.push(buildDictionaryRowHtml(m, {
          isAct: m.path === activePath,
          hitInfo: null,
          pending: isScanning
        }));
      }
    }

    listEl.innerHTML = parts.join('');
  }

  function renderRows() {
    if (isDict) {
      renderDictionaryRows();
      return;
    }

    const all = getAll();
    const active = getActive();
    const sortLabel = getModuleSortBy() === 'title' ? 'Descrição' : 'Abreviação';
    const freshMatches = filterEnabled ? getFreshMatches() : [];
    const matchByPath = new Map(freshMatches.map((it) => [it.module.path, it]));
    const baseItems = filterEnabled ? freshMatches.map((it) => it.module) : all;

    const norm = normalizeSearch(searchQuery);
    const terms = norm ? norm.split(/\s+/).filter(Boolean) : [];
    const filtered = baseItems.filter((m) => matchesModuleQuery(m, terms));

    clearBtn?.classList.toggle('hidden', !searchQuery.length);

    if (toggleBtn) {
      toggleBtn.textContent = filterEnabled
        ? `Ver todos (${all.length})`
        : `Só ${passageLabel}`;
    }

    if (metaEl) {
      if (filterEnabled) {
        if (isScanning) {
          metaEl.textContent = nativeIndexBuilding
            ? `Indexando comentários (${scanDone}/${scanTotal}) • ${freshMatches.length} em ${passageLabel}`
            : `Verificando ${scanDone}/${scanTotal} • ${freshMatches.length} em ${passageLabel}`;
        } else {
          const hiddenCount = Math.max(0, all.length - freshMatches.length);
          metaEl.textContent = `${freshMatches.length} cobrem ${passageLabel} (${hiddenCount} oculto(s))`;
        }
      } else {
        metaEl.textContent = terms.length
          ? `${filtered.length} de ${all.length} • Ordem: ${sortLabel}`
          : `${all.length} ${pluralLabel} • Ordem: ${sortLabel}`;
      }
    }

    if (!listEl) return;

    if (!filtered.length) {
      if (filterEnabled && isScanning) {
        const scanningMsg = nativeIndexBuilding
          ? `Indexando comentários pela 1ª vez (${scanDone}/${scanTotal})... Depois disso, a lista abrirá instantaneamente em qualquer versículo.`
          : `Verificando comentários em ${escapeHtml(passageLabel)} (${scanDone}/${scanTotal})...`;
        listEl.innerHTML = `<div class="ms-popover-empty">${scanningMsg}</div>`;
        return;
      }
      if (filterEnabled && !terms.length) {
        listEl.innerHTML = `
          <div class="ms-popover-empty">
            <p style="margin:0 0 8px;">Nenhum comentário cobre ${escapeHtml(passageLabel)}.</p>
            <button type="button" class="ms-popover-toggle-btn" id="ms-pop-show-all">Ver todos (${all.length})</button>
          </div>
        `;
        listEl.querySelector('#ms-pop-show-all')?.addEventListener('click', () => {
          filterEnabled = false;
          renderRows();
          scrollActiveIntoView();
        });
        return;
      }
      listEl.innerHTML = '<div class="ms-popover-empty">Nenhum módulo encontrado.</div>';
      return;
    }

    listEl.innerHTML = filtered.map((m) => {
      const isAct = active && active.path === m.path;
      const primary = getModulePrimaryLabel(m);
      const secondary = getModuleSecondaryLabel(m);
      const hitInfo = filterEnabled ? matchByPath.get(m.path) : null;
      const extraMeta = [m.language, m.hasStrongs ? 'Strong' : ''].filter(Boolean).join(' • ');
      const hitLineHtml = hitInfo
        ? `<span class="ms-dropdown-hit">${escapeHtml(hitInfo.badge)} • ${escapeHtml(hitInfo.label)}</span>`
        : '';

      return `
        <div class="ms-dropdown-row${isAct ? ' is-active' : ''}">
          <button type="button" class="ms-dropdown-btn" data-pop-select="${escapeHtml(m.path)}">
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
      `;
    }).join('');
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
        if (isDict && typeof onPresenceReady === 'function') {
          onPresenceReady(finalList);
        }
        if (!isDict && !searchQuery.trim() && filterEnabled) scrollActiveIntoView();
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
    if (!hasDictTerm) scrollActiveIntoView();
    else if (listEl) listEl.scrollTop = 0;
  });

  toggleBtn?.addEventListener('click', () => {
    filterEnabled = !filterEnabled;
    renderRows();
    if (listEl) listEl.scrollTop = 0;
    if (!hasDictTerm && !searchQuery.trim()) scrollActiveIntoView();
  });

  pop.panel.querySelector('#ms-pop-sources')?.addEventListener('click', () => {
    pop.close();
    if (onOpenSources) onOpenSources();
  });

  listEl?.addEventListener('click', async (ev) => {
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
      const freshMatches = (hasDictTerm || filterEnabled) ? getFreshMatches() : [];
      const matchInfo = freshMatches.find((item) => item.module.path === selectedPath) || null;

      pop.close();
      if (typeof onSelect === 'function') {
        onSelect(selectedPath, {
          matchedWord: isDict && matchInfo ? matchInfo.word : '',
          keepFilterTerm: Boolean(isDict && hasDictTerm && matchInfo),
          matchInfo
        });
      }
    }
  });

  renderRows();
  if (!isScanning && !hasDictTerm) scrollActiveIntoView();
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

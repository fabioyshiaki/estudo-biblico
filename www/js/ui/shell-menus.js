import { nativeBridge } from '../bridge/native-bridge.js';
import {
  store,
  READER_THEMES,
  READER_FONTS,
  isSpecialCommentaryModule
} from '../core/store.js';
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
import {
  getDeuterocanonSourceOptions,
  getDeuterocanonDiagnosticSummary
} from '../formats/deuterocanon-service.js';
import {
  getEpigraphSourceOptions,
  openEpigraphsBrowserModal
} from '../formats/epigraphs-service.js';
import { isWikipediaModule } from '../formats/wikipedia-service.js';
import { renderUiIcon } from './ui-icons.js';
import { claimMenu, registerMenuCloser } from './menu-coordinator.js';
import {
  isInSplitPane,
  isSplitActive,
  toggleSplitScreen
} from './global-split-screen.js';
import { openStudyDesksPanel } from './study-desks-panel.js';
import {
  renderExegesisMarkupMenuSection,
  getPenMarkupState
} from './exegesis-markup-engine.js';

const RECENT_STORAGE_KEY = 'estudo_biblico_recent_mods_v1';
const MAX_RECENT = 14;

const CONTEXT_BADGE_OPTIONS = Object.freeze([
  { key: 'people', label: 'Pessoas' },
  { key: 'places', label: 'Locais' },
  { key: 'events', label: 'Linha do Tempo' },
  { key: 'xrefs', label: 'Referências' },
  { key: 'plants', label: 'Plantas' },
  { key: 'animals', label: 'Animais' },
  { key: 'objects', label: 'Objetos' },
  { key: 'measures', label: 'Medidas' }
]);

const ORIGINAL_BADGE_OPTIONS = Object.freeze([
  { key: 'palavra', label: 'Texto Original' },
  { key: 'frase', label: 'Frase e Discurso' },
  { key: 'variantes', label: 'Variantes e Versões' },
  { key: 'biblical_sacrifices', label: 'Sacrifícios' }
]);

// Fornecedores dinâmicos de secções exclusivas no menu dos três pontos por área
// (usados por Exegese, Mapas, Fotos, Ferramentas, etc.)
const overflowAreaProviders = new Map();

let recentMap = loadRecents();
let activePopoverCleanup = null;
let dropdownOpenSeq = 0;

function ensureGlobalTypographyStyles() {
  if (typeof document === 'undefined') return;
  let st = document.getElementById('ms-global-title-epigraph-styles');
  if (!st) {
    st = document.createElement('style');
    st.id = 'ms-global-title-epigraph-styles';
  }

  st.textContent = `
    /* Tamanho do título: Bíblia (livro/capítulo), Dicionário (nome do verbete), Comentário, Exegese e Biblioteca */
    html[data-theme] body #app-shell #reader-content .chapter-title,
    html[data-theme] body #app-shell #reader-content .dict-entry-card .dict-entry-word,
    html[data-theme] body #app-shell #reader-content .dict-entry-header .dict-entry-word,
    html[data-theme] body #app-shell #reader-content .dict-entry-header h1,
    html[data-theme] body #app-shell #reader-content .dct-entry-title,
    html[data-theme] body #app-shell #reader-content .cmt-entry-ref,
    html[data-theme] body #commentary-content .chapter-title,
    html[data-theme] body #commentary-content .cmt-entry-ref,
    html[data-theme] body #commentary-content .cmt-entry-title,
    html[data-theme] body #commentary-content h1,
    html[data-theme] body #dict-content .dict-entry-word,
    html[data-theme] body #dict-content .dict-entry-title,
    html[data-theme] body #dict-content .dict-word-title,
    html[data-theme] body #dict-content .entry-title,
    html[data-theme] body #dict-content h1,
    html[data-theme] body .app-popup-body .chapter-title,
    html[data-theme] body .app-popup-body .dict-entry-word,
    html[data-theme] body .app-popup-body .dict-entry-header h1,
    html[data-theme] body .app-popup-body .dct-entry-title,
    html[data-theme] body .app-popup-body .cmt-entry-ref,
    html[data-theme] body #exegesis-overlay .chapter-title,
    html[data-theme] body #exegesis-overlay .dict-entry-word,
    html[data-theme] body #exegesis-overlay .dict-entry-header h1,
    html[data-theme] body #exegesis-overlay .dct-entry-title,
    html[data-theme] body #exegesis-overlay .exg-dict-word,
    html[data-theme] body #lib-reader-view .lib-epub-content h1 {
      font-size: var(--reader-title-size, 26px) !important;
      line-height: 1.26 !important;
    }

    /* Tamanho da epígrafe / subtítulo: Bíblia (epígrafes), Dicionário (título do dicionário e subtítulos internos), Comentário, Exegese e Biblioteca */
    html[data-theme] body #app-shell #reader-content .section-heading,
    html[data-theme] body #app-shell #reader-content .v-epigraph,
    html[data-theme] body #app-shell #reader-content .dict-entry-card .dict-entry-mod,
    html[data-theme] body #app-shell #reader-content .dict-entry-header .dict-entry-mod,
    html[data-theme] body #app-shell #reader-content .dct-entry-source,
    html[data-theme] body #app-shell #reader-content .dict-entry-subtitle,
    html[data-theme] body #app-shell #reader-content .dict-entry-body h1,
    html[data-theme] body #app-shell #reader-content .dict-entry-body h2,
    html[data-theme] body #app-shell #reader-content .dict-entry-body h3,
    html[data-theme] body #app-shell #reader-content .dict-entry-body h4,
    html[data-theme] body #app-shell #reader-content .dict-entry-body h5,
    html[data-theme] body #app-shell #reader-content .dict-entry-body h6,
    html[data-theme] body #app-shell #reader-content .dict-entry-body .section-heading,
    html[data-theme] body #app-shell #reader-content .dict-entry-body .wiki-subtitle,
    html[data-theme] body #app-shell #reader-content .dict-entry-body .dct-heading,
    html[data-theme] body #app-shell #reader-content .dict-entry-body .dct-subtitle,
    html[data-theme] body #app-shell #reader-content .dict-entry-body .dct-subhead,
    html[data-theme] body #app-shell #reader-content .dict-entry-body .dct-section,
    html[data-theme] body #app-shell #reader-content .cmt-entry-body h2,
    html[data-theme] body #app-shell #reader-content .cmt-entry-body h3,
    html[data-theme] body #app-shell #reader-content .cmt-entry-body .section-heading,
    html[data-theme] body #commentary-content .section-heading,
    html[data-theme] body #commentary-content h2,
    html[data-theme] body #commentary-content h3,
    html[data-theme] body #dict-content .dict-entry-mod,
    html[data-theme] body #dict-content .dct-entry-source,
    html[data-theme] body #dict-content .section-heading,
    html[data-theme] body #dict-content .wiki-subtitle,
    html[data-theme] body #dict-content .dct-subhead,
    html[data-theme] body #dict-content h2,
    html[data-theme] body #dict-content h3,
    html[data-theme] body .app-popup-body .section-heading,
    html[data-theme] body .app-popup-body .v-epigraph,
    html[data-theme] body .app-popup-body .dict-entry-mod,
    html[data-theme] body .app-popup-body .dct-entry-source,
    html[data-theme] body .app-popup-body .dict-entry-body h1,
    html[data-theme] body .app-popup-body .dict-entry-body h2,
    html[data-theme] body .app-popup-body .dict-entry-body h3,
    html[data-theme] body .app-popup-body .dict-entry-body h4,
    html[data-theme] body .app-popup-body .dict-entry-body h5,
    html[data-theme] body .app-popup-body .dict-entry-body h6,
    html[data-theme] body .app-popup-body .dict-entry-body .dct-subhead,
    html[data-theme] body .app-popup-body .wiki-subtitle,
    html[data-theme] body #exegesis-overlay .section-heading,
    html[data-theme] body #exegesis-overlay .dict-entry-mod,
    html[data-theme] body #exegesis-overlay .exg-dict-mod,
    html[data-theme] body #exegesis-overlay .dct-entry-source,
    html[data-theme] body #exegesis-overlay .dict-entry-body h1,
    html[data-theme] body #exegesis-overlay .dict-entry-body h2,
    html[data-theme] body #exegesis-overlay .dict-entry-body h3,
    html[data-theme] body #exegesis-overlay .dict-entry-body h4,
    html[data-theme] body #exegesis-overlay .dict-entry-body .dct-subhead,
    html[data-theme] body #lib-reader-view .lib-epub-content h2 {
      font-size: var(--reader-epigraph-size, 18px) !important;
      line-height: 1.38 !important;
    }

    .ms-ov-select {
      background-color: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f242b);
    }
    .ms-ov-select option {
      background-color: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f242b);
    }
    .ms-ov-diag-box {
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.14));
      background: var(--bg-app, rgba(0, 0, 0, 0.03));
      color: var(--text-muted, #5a616a);
      font-size: 11.8px;
      line-height: 1.45;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .ms-ov-action-full {
      width: 100%;
      min-height: 36px;
      padding: 7px 12px;
      border-radius: 9px;
      border: 1px solid var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
      color: var(--accent, #274c77);
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
    }
    .ms-ov-action-full:active {
      transform: scale(0.985);
    }
  `;

  // Mantém sempre no final do <head> para prevalecer sobre folhas carregadas depois
  document.head.appendChild(st);
}

export function applyGlobalTypographyPrefs(prefsInput = null) {
  if (typeof document === 'undefined') return;
  ensureGlobalTypographyStyles();
  const p = prefsInput || store.getPrefs();
  const titleSize = Number(p && p.titleFontSize) || 26;
  const epigraphSize = Number(p && p.epigraphFontSize) || 18;
  document.documentElement.style.setProperty('--reader-title-size', `${titleSize}px`);
  document.documentElement.style.setProperty('--reader-epigraph-size', `${epigraphSize}px`);
  const tagSize = Math.max(8, Math.min(16, Number(p && p.tagFontSize) || 11));
  document.documentElement.style.setProperty('--etiqueta-fonte', `${tagSize}px`);
}

if (typeof document !== 'undefined') {
  applyGlobalTypographyPrefs(store.getPrefs());
  if (eventBus && typeof eventBus.on === 'function') {
    eventBus.on(EVENTS.PREFS_CHANGED, (nextPrefs) => {
      applyGlobalTypographyPrefs(nextPrefs);
    });
  }
}

export function registerOverflowAreaProvider(workspaceId, providerFn) {
  const key = String(workspaceId || '').trim().toLowerCase();
  if (!key || typeof providerFn !== 'function') return;
  overflowAreaProviders.set(key, providerFn);
}

export function unregisterOverflowAreaProvider(workspaceId, providerFn = null) {
  const key = String(workspaceId || '').trim().toLowerCase();
  if (!key) return;
  if (!providerFn || overflowAreaProviders.get(key) === providerFn) {
    overflowAreaProviders.delete(key);
  }
}

function ensureActiveFolderStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('ms-active-folder-styles')) return;

  const style = document.createElement('style');
  style.id = 'ms-active-folder-styles';
  style.textContent = `
    .ms-active-folder-bar {
      padding: 9px 12px 11px;
      background: var(--bg-subtle, rgba(0, 0, 0, 0.04));
      border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.09));
      display: flex;
      flex-direction: column;
      gap: 8px;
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
    .ms-active-folder-btn--danger {
      border-color: var(--danger, #b42318);
      color: var(--danger, #b42318);
    }
    .ms-active-folder-btn:disabled {
      opacity: 0.55;
      cursor: default;
    }
    .ms-active-folder-btn:active {
      transform: scale(0.97);
    }
    .ms-mod-rename-box {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding-top: 6px;
      border-top: 1px dashed var(--border, rgba(0, 0, 0, 0.16));
    }
    .ms-mod-rename-title {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--ms-bar-muted, #606a75);
    }
    .ms-mod-rename-grid {
      display: grid;
      grid-template-columns: 96px minmax(0, 1fr);
      gap: 6px;
    }
    .ms-mod-rename-input {
      width: 100%;
      height: 32px;
      padding: 0 8px;
      border-radius: 7px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.18));
      background: var(--bg-surface, #ffffff);
      color: var(--text-main, #1f242b);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
      box-sizing: border-box;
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
  if (!mod || isWikipediaModule(mod) || mod.isVirtualDictionary) return '';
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
    `${mod.abbr || ''} ${mod.title || ''} ${mod.originalAbbr || ''} ${mod.originalTitle || ''} ${mod.language || ''} ${mod.fileName || ''}`
  );
  return terms.every((t) => hay.includes(t));
}

function getModuleSortBy(kind = 'bible') {
  return store.getAreaModuleDisplay(normalizeKind(kind));
}

function getModulePrimaryLabel(mod, kind = 'bible') {
  if (!mod) return '';
  if (getModuleSortBy(kind) === 'title') {
    return mod.title || mod.abbr || mod.fileName || '';
  }
  return mod.abbr || mod.title || mod.fileName || '';
}

function getModuleSecondaryLabel(mod, kind = 'bible') {
  if (!mod) return '';
  const primary = getModulePrimaryLabel(mod, kind);
  const other = getModuleSortBy(kind) === 'title' ? (mod.abbr || '') : (mod.title || '');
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

// Menu único: o menu principal/módulos/folha ⋮ fecham qualquer menu
// das áreas (e são fechados quando outro menu abre).
registerMenuCloser('shell', closeShellPopover, () =>
  document.querySelector('.ms-popover-panel, .ms-bottom-sheet'));

function createAnchoredPopover({ anchorEl, align = 'left', width = 300, maxHeightRatio = 0.84 }) {
  claimMenu('shell', anchorEl);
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
  onOpenGeminiAi,
  onOpenTools,
  onOpenHarpa,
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
      <div class="ms-menu-sec-label">Leitura</div>
      ${menuItem('bible', 'Bíblias', 'bible', currentWs === 'bible')}
      ${menuItem('commentary', 'Comentários', 'commentary', currentWs === 'commentary')}
      ${menuItem('dictionary', 'Dicionários', 'dictionary', currentWs === 'dictionary')}
      ${typeof onOpenLibrary === 'function' ? menuItem('library', 'Biblioteca', 'library', currentWs === 'library') : ''}

      <div class="ms-drawer-sep"></div>
      <div class="ms-menu-sec-label">Estudo e Pesquisa</div>

      ${typeof onOpenExegesis === 'function' ? menuItem('exegesis', 'Estudo', 'exegesis', currentWs === 'exegesis') : ''}
      ${menuItem('maps', 'Mapas e Fotos', 'maps', currentWs === 'maps' || currentWs === 'photos')}
      ${typeof onOpenTimeline === 'function' ? menuItem('timeline', 'Linha do Tempo', 'timeline', currentWs === 'timeline') : ''}
      ${typeof onOpenPeople === 'function' ? menuItem('people', 'Personagens', 'people', currentWs === 'people') : ''}
      ${typeof onOpenVisualStudio === 'function' ? menuItem('visual-studio', 'Estúdio Visual', 'visualStudio', currentWs === 'visual_studio') : ''}
      ${typeof onOpenGeminiAi === 'function' ? menuItem('gemini-ai', 'Assistente IA', 'geminiAi', currentWs === 'gemini_ai') : ''}
      ${typeof onOpenTools === 'function' ? menuItem('tools', 'Ferramentas', 'tools', currentWs === 'tools') : ''}
      ${typeof onOpenHarpa === 'function' ? menuItem('harpa', 'Harpa Cristã', 'harpa', currentWs === 'harpa') : ''}
      ${menuItem('unified-search', 'Busca Global', 'search', currentWs === 'search')}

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
    else if (act === 'gemini-ai' && typeof onOpenGeminiAi === 'function') onOpenGeminiAi();
    else if (act === 'tools' && typeof onOpenTools === 'function') onOpenTools();
    else if (act === 'harpa' && typeof onOpenHarpa === 'function') onOpenHarpa();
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
    // Fontes especiais (Catena Patrística, unfoldingWord) no topo
    // do seletor: são comentário selecionável, não cartão anexado
    // a outro comentário (Fabio, 20/12/2026 22:17).
    if (isCmt) return [...store.getSpecialCommentaries(), ...store.getCommentaries()];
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
    const localInitial = initialList.filter((m) => !isWikipediaModule(m));
    const targetPool = effectiveOpts.favoritesOnly
      ? localInitial.filter((m) => m.isFavorite)
      : localInitial;
    scanTotal = targetPool.length;
    const cached = getCachedDictionariesWithTerm(localInitial, cleanFilter, effectiveOpts);
    if (cached) {
      matchedEntries = cached;
      scanDone = scanTotal;
      isScanning = false;
    } else if (scanTotal > 0) {
      const nativeRes = await queryNativeDictionariesWithTerm(localInitial, cleanFilter, effectiveOpts);
      if (openSeq !== dropdownOpenSeq) return;

      if (nativeRes && nativeRes.supported) {
        scanTotal = Math.min(nativeRes.totalCount || scanTotal, scanTotal);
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
    // Varredura por passagem só nos arquivos reais: fonte especial
    // não é MySword e segue o versículo quando selecionada.
    const realCommentaries = initialList.filter((m) => !isSpecialCommentaryModule(m));
    scanTotal = realCommentaries.length;
    const cached = getCachedCommentariesForPassage(realCommentaries, pBook, pChapter, pVerse);
    if (cached) {
      matchedEntries = cached;
      scanDone = scanTotal;
      isScanning = false;
    } else if (scanTotal > 0) {
      const nativeRes = await queryNativeCommentariesForPassage(realCommentaries, pBook, pChapter, pVerse);
      if (openSeq !== dropdownOpenSeq) return;

      if (nativeRes && nativeRes.supported) {
        scanTotal = Math.min(nativeRes.totalCount || realCommentaries.length, realCommentaries.length);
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

  const pop = createAnchoredPopover({ anchorEl, align: 'left', width: 410, maxHeightRatio: 0.86 });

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
      <span style="font-size:11.5px;color:var(--ms-bar-muted);line-height:1.3;">Estrela fixa no topo &bull; Toque no ativo para detalhes</span>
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

    // O índice nativo conhece todos os arquivos, inclusive a cópia
    // escondida de módulo repetido: ela aponta para o módulo
    // mostrado (duplicatePaths) e o grupo lista um só, sem contar
    // duas vezes (AquiferPT no seletor, Fabio 19/12/2026).
    const representativeByPath = new Map();
    for (const mod of all) {
      representativeByPath.set(mod.path, mod);
      for (const dupPath of mod.duplicatePaths || []) {
        representativeByPath.set(dupPath, mod);
      }
    }
    const seenPaths = new Set();
    return matchedEntries
      .map((item) => {
        const fresh = byPath.get(item.module.path)
          || representativeByPath.get(item.module.path);
        if (!fresh || seenPaths.has(fresh.path)) return null;
        seenPaths.add(fresh.path);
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
    const isWiki = isWikipediaModule(mod);
    const isSpecial = isSpecialCommentaryModule(mod);
    const realPath = isSpecial ? '' : resolveModuleRealPath(mod);
    const { folder, fileName } = extractFolderAndFile(realPath);
    const hasFile = Boolean(realPath);
    // Excluir módulo (Fabio, 21/12/2026): junto da renomeação, só
    // para módulo com arquivo próprio. Wikipédia (online), fonte
    // especial e dicionário interno (tabela dentro do arquivo de
    // outro módulo) não têm arquivo próprio para apagar.
    const canDelete = hasFile && !isWiki && !isSpecial && !mod.isInternalDictionary;
    const duplicateCount = Array.isArray(mod.duplicatePaths)
      ? mod.duplicatePaths.filter(Boolean).length
      : 0;

    return `
      <div class="ms-active-folder-bar">
        <div class="ms-active-folder-path">
          <div class="ms-active-folder-file">${escapeHtml(isWiki ? 'Wikipédia em Português (Online)' : (fileName || mod.fileName || getModulePrimaryLabel(mod, normKind)))}</div>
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
          ` : `<span class="ms-active-folder-path">${isWiki ? 'Enciclopédia online integrada — pesquise na primeira caixa da barra superior.' : (isSpecial ? 'Fonte especial do aplicativo — aparece só quando selecionada neste seletor, seguindo o versículo.' : 'Módulo interno sem arquivo externo.')}</span>`}
        </div>

        <div class="ms-mod-rename-box">
          <div class="ms-mod-rename-title">Alterar Abreviação ou Descrição</div>
          <div class="ms-mod-rename-grid">
            <input
              type="text"
              class="ms-mod-rename-input"
              data-pop-edit-abbr="1"
              value="${escapeHtml(mod.abbr || '')}"
              placeholder="Abreviação"
              maxlength="24"
            />
            <input
              type="text"
              class="ms-mod-rename-input"
              data-pop-edit-title="1"
              value="${escapeHtml(mod.title || '')}"
              placeholder="Descrição completa do módulo"
              maxlength="120"
            />
          </div>
          <div class="ms-active-folder-actions">
            <button type="button" class="ms-active-folder-btn ms-active-folder-btn--primary" data-pop-save-meta="${escapeHtml(mod.path)}">
              Salvar nome
            </button>
            ${mod.hasCustomLabel ? `
              <button type="button" class="ms-active-folder-btn" data-pop-reset-meta="${escapeHtml(mod.path)}">
                Restaurar original
              </button>
            ` : ''}
            ${canDelete ? `
              <button type="button" class="ms-active-folder-btn ms-active-folder-btn--danger" data-pop-delete-module="${escapeHtml(mod.path)}">
                Excluir módulo
              </button>
            ` : ''}
          </div>
          ${canDelete && duplicateCount > 0 ? `
            <div class="ms-active-folder-path">Cópias/versões repetidas escondidas: ${duplicateCount} arquivo(s). Excluir apaga todos.</div>
          ` : ''}
        </div>
      </div>
    `;
  }

  function buildModuleRowHtml(m, active, hitInfo) {
    const isAct = Boolean(active && active.path === m.path);
    const isExpanded = isAct && expandedActivePath === m.path;
    const isWiki = isWikipediaModule(m);
    const isSpecial = isSpecialCommentaryModule(m);
    const primary = getModulePrimaryLabel(m, normKind);
    const secondary = getModuleSecondaryLabel(m, normKind);
    const extraMeta = isWiki
      ? 'Online • Pesquisa livre'
      : (isSpecial
        ? 'Fonte especial • segue o versículo'
        : [m.language, m.hasStrongs ? 'Strong' : ''].filter(Boolean).join(' • '));

    let hitLineHtml = '';
    if (hitInfo) {
      hitLineHtml = isCmt
        ? `<span class="ms-dropdown-hit">${escapeHtml(hitInfo.badge)} • ${escapeHtml(hitInfo.label)}</span>`
        : `<span class="ms-dropdown-hit">Verbete • ${escapeHtml(hitInfo.word)}</span>`;
    }

    const hasSavedTr = !isWiki && !isSpecial && hasSavedTranslationForModule({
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
        ${isSpecial ? '' : `<button
          type="button"
          class="ms-dropdown-star${m.isFavorite ? ' is-fav' : ''}"
          data-pop-fav-id="${m.id}"
          data-pop-fav-path="${escapeHtml(m.path)}"
          data-pop-fav-next="${m.isFavorite ? '0' : '1'}"
          aria-label="Favoritar módulo"
        >${m.isFavorite ? '&#9733;' : '&#9734;'}</button>`}
      </div>
      ${isExpanded ? buildActiveFolderBarHtml(m) : ''}
    `;
  }

  function renderRows() {
    const all = getAll();
    const active = getActive();
    const sortLabel = getModuleSortBy(normKind) === 'title' ? 'Descrição' : 'Abreviação';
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
      ? findCommentariesForPassage(
        getAll().filter((m) => !isSpecialCommentaryModule(m)),
        pBook, pChapter, pVerse, {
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
      : findDictionariesWithTerm(getAll().filter((m) => !isWikipediaModule(m)), cleanFilter, {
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
    const saveMetaBtn = ev.target.closest('[data-pop-save-meta]');
    if (saveMetaBtn) {
      const targetPath = saveMetaBtn.getAttribute('data-pop-save-meta') || '';
      const bar = saveMetaBtn.closest('.ms-active-folder-bar');
      const abbrInp = bar?.querySelector('[data-pop-edit-abbr]');
      const titleInp = bar?.querySelector('[data-pop-edit-title]');
      store.setModuleOverride(targetPath, {
        abbr: abbrInp ? abbrInp.value : '',
        title: titleInp ? titleInp.value : ''
      });
      renderRows();
      eventBus.emit(EVENTS.TOAST, 'Nome do módulo atualizado.');
      return;
    }

    const resetMetaBtn = ev.target.closest('[data-pop-reset-meta]');
    if (resetMetaBtn) {
      const targetPath = resetMetaBtn.getAttribute('data-pop-reset-meta') || '';
      store.clearModuleOverride(targetPath);
      renderRows();
      eventBus.emit(EVENTS.TOAST, 'Nome original do módulo restaurado.');
      return;
    }

    const deleteModuleBtn = ev.target.closest('[data-pop-delete-module]');
    if (deleteModuleBtn) {
      const targetPath = deleteModuleBtn.getAttribute('data-pop-delete-module') || '';
      const mod = getAll().find((m) => m.path === targetPath);
      if (!mod) {
        renderRows();
        return;
      }
      const moduleName = mod.title || mod.abbr || mod.fileName || 'módulo';
      const duplicatePaths = (Array.isArray(mod.duplicatePaths) ? mod.duplicatePaths : [])
        .map((p) => String(p || '').trim())
        .filter((p) => p && p !== targetPath);
      const paths = [targetPath, ...duplicatePaths];
      const confirmLines = [
        `Excluir o módulo "${moduleName}"?`,
        '',
        `Arquivo: ${mod.fileName || extractFolderAndFile(targetPath).fileName}`
      ];
      if (duplicatePaths.length > 0) {
        confirmLines.push(
          `Cópias/versões repetidas escondidas: ${duplicatePaths.length} arquivo(s) também serão apagados.`
        );
      }
      confirmLines.push(
        '',
        'Ele sai do aplicativo e o arquivo é apagado do aparelho. Não dá para desfazer.'
      );
      if (!window.confirm(confirmLines.join('\n'))) return;

      deleteModuleBtn.disabled = true;
      deleteModuleBtn.textContent = 'Excluindo...';
      try {
        const res = await nativeBridge.deleteModule(paths);
        const deletedPaths = Array.isArray(res && res.deletedPaths)
          ? res.deletedPaths.map(String)
          : [];
        const failedCount = Number(res && res.failedCount) || 0;

        if (res && Array.isArray(res.modules)) {
          // Dicionário interno derivado do arquivo excluído não
          // pode ressuscitar apontando para arquivo apagado.
          const internalDicts = store.getDictionaries().filter(
            (m) => m && m.isInternalDictionary && !isWikipediaModule(m)
              && !deletedPaths.includes(m.path)
          );
          const merged = internalDicts.length ? [...res.modules, ...internalDicts] : res.modules;
          store.setModulesOnly(merged);
        }
        for (const deletedPath of deletedPaths) {
          store.clearModuleOverride(deletedPath);
        }
        if (deletedPaths.length > 0) {
          for (const kindKey of Object.keys(recentMap)) {
            recentMap[kindKey] = (recentMap[kindKey] || [])
              .filter((p) => !deletedPaths.includes(p));
          }
          saveRecents();
        }

        if (!deletedPaths.includes(targetPath)) {
          renderRows();
          eventBus.emit(
            EVENTS.TOAST,
            `Não foi possível excluir "${moduleName}": o arquivo não pôde ser apagado.`
          );
          return;
        }

        expandedActivePath = '';
        pop.close();
        eventBus.emit(
          EVENTS.TOAST,
          failedCount > 0
            ? `Módulo "${moduleName}" excluído, mas ${failedCount} arquivo(s) repetido(s) não puderam ser apagados e continuam no aparelho.`
            : `Módulo "${moduleName}" excluído.`
        );
      } catch (err) {
        renderRows();
        eventBus.emit(EVENTS.TOAST, err.message || 'Erro ao excluir módulo.');
      }
      return;
    }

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
      const favPath = favBtn.getAttribute('data-pop-fav-path') || '';
      const nextFav = favBtn.dataset.popFavNext === '1';

      if (isWikipediaModule(favPath)) {
        store.setWikipediaFavorite(nextFav);
        renderRows();
        return;
      }

      try {
        const res = await nativeBridge.setModuleFavorite(
          Number(favBtn.dataset.popFavId),
          nextFav
        );
        if (res && Array.isArray(res.modules)) {
          const internalDicts = store.getDictionaries().filter(
            (m) => m && m.isInternalDictionary && !isWikipediaModule(m)
          );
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

function ensureOverflowTwoColumnStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('ms-ov-two-col-styles')) return;
  const style = document.createElement('style');
  style.id = 'ms-ov-two-col-styles';
  style.textContent = `
    /* Exemplo 2 escolhido pelo Fabio (19/12/2026): folha do menu
       da Bíblia em duas colunas no tablet — Texto à esquerda,
       Informações à direita; Configurações e demais seções abaixo
       em largura cheia, sem perder nenhuma opção. */
    .ms-bottom-sheet.ms-ov-two-col-sheet { max-width:min(96vw, 1080px); }
    .ms-ov-cols { display:grid; grid-template-columns:1fr; gap:0 22px; align-items:start; }
    .ms-ov-col { min-width:0; }
    @media (min-width:720px) {
      .ms-ov-cols { grid-template-columns:1fr 1fr; }
    }
  `;
  document.head.appendChild(style);
}

export function openOverflowDropdown({ activeWorkspace = '', subArea = '' } = {}) {
  claimMenu('shell');
  closeShellPopover();
  ensureGlobalTypographyStyles();
  ensureOverflowTwoColumnStyles();

  const currentWs = String(activeWorkspace || store.getActiveMode() || 'bible').trim().toLowerCase();
  const currentSubArea = String(subArea || '').trim().toLowerCase();

  const backdrop = document.createElement('div');
  backdrop.className = 'ms-sheet-backdrop';
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');

  const sheet = document.createElement('div');
  sheet.className = 'ms-bottom-sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', 'Opções de leitura e exibição');
  sheet.setAttribute('data-bref-skip', '1');

  sheet.innerHTML = `
    <div class="ms-sheet-grip-bar" id="ov-sheet-grip" title="Arraste para baixo para fechar">
      <span class="ms-sheet-pill" aria-hidden="true"></span>
    </div>
    <div class="ms-sheet-body" id="ov-sheet-body"></div>
  `;

  backdrop.appendChild(sheet);
  document.body.appendChild(backdrop);

  const bodyEl = sheet.querySelector('#ov-sheet-body');
  let textExpanded = currentWs !== 'maps' && currentWs !== 'photos';
  let infoExpanded = true;
  let configExpanded = true;
  let libraryExpanded = true;
  let libraryCoversExpanded = true;
  let markupExpanded = true;
  let ctxBadgesOpen = false;
  let origBadgesOpen = false;
  let dcDiagOpen = false;
  let dcDiagLoading = false;
  let dcDiagLines = null;
  let dcOptions = [{ id: 'auto', label: 'Automático (carregando fontes...)' }];
  let epigraphOptions = [{ id: 'auto', label: 'Automático (carregando bancos...)' }];
  let bibleExtrasRequested = false;
  let closed = false;

  let closeTimer = 0;
  const close = () => {
    if (closed) return;
    closed = true;
    if (closeTimer) window.clearTimeout(closeTimer);
    backdrop.remove();
    window.removeEventListener('keydown', onKey);
    activePopoverCleanup = null;
  };
  const onKey = (ev) => {
    if (ev.key === 'Escape') close();
  };

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) close();
  });

  // Fechar puxando a folha para baixo pela alça (risquinho no topo),
  // a pedido de Fabio em 16/12/2026. O gesto só começa na alça: a
  // rolagem interna e os controles do corpo não são afetados.
  // Toque simples na alça continua fechando, como antes.
  const gripEl = sheet.querySelector('#ov-sheet-grip');
  let drag = null;
  let suppressGripClick = false;
  const reducedMotion = () =>
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const endDrag = (ev) => {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const dy = drag.dy;
    const heldStill = (ev.timeStamp || performance.now()) - drag.lastTime > 80;
    const velocity = heldStill ? 0 : drag.velocity;
    drag = null;
    try { gripEl.releasePointerCapture(ev.pointerId); } catch (err) { /* já liberado */ }
    if (dy > 6) suppressGripClick = true;
    const shouldClose = dy > 80 || (dy > 24 && velocity > 0.5);
    if (shouldClose) {
      if (reducedMotion()) {
        close();
        return;
      }
      sheet.style.transition = 'transform 220ms ease-in';
      sheet.style.transform = `translateY(${sheet.offsetHeight || dy}px)`;
      closeTimer = window.setTimeout(close, 230);
      return;
    }
    if (dy <= 0) {
      sheet.style.transition = '';
      sheet.style.transform = '';
      return;
    }
    if (reducedMotion()) {
      sheet.style.transition = '';
      sheet.style.transform = '';
      return;
    }
    sheet.style.transition = 'transform 200ms ease-out';
    sheet.style.transform = 'translateY(0px)';
    closeTimer = window.setTimeout(() => {
      sheet.style.transition = '';
      sheet.style.transform = '';
    }, 210);
  };

  gripEl?.addEventListener('pointerdown', (ev) => {
    if (closed || drag) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    drag = {
      pointerId: ev.pointerId,
      startY: ev.clientY,
      lastY: ev.clientY,
      lastTime: ev.timeStamp || performance.now(),
      dy: 0,
      velocity: 0
    };
    try { gripEl.setPointerCapture(ev.pointerId); } catch (err) { /* sem captura, segue no elemento */ }
    if (closeTimer) window.clearTimeout(closeTimer);
    sheet.style.transition = 'none';
  });
  gripEl?.addEventListener('pointermove', (ev) => {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const now = ev.timeStamp || performance.now();
    const dt = now - drag.lastTime;
    if (dt > 0) {
      const instant = (ev.clientY - drag.lastY) / dt;
      drag.velocity = drag.velocity * 0.7 + instant * 0.3;
    }
    drag.lastY = ev.clientY;
    drag.lastTime = now;
    drag.dy = Math.max(0, ev.clientY - drag.startY);
    sheet.style.transform = `translateY(${drag.dy}px)`;
    if (drag.dy > 6) ev.preventDefault();
  });
  gripEl?.addEventListener('pointerup', endDrag);
  gripEl?.addEventListener('pointercancel', endDrag);
  gripEl?.addEventListener('click', () => {
    if (suppressGripClick) {
      suppressGripClick = false;
      return;
    }
    close();
  });
  window.addEventListener('keydown', onKey);
  activePopoverCleanup = close;

  function loadBibleExtrasOnce() {
    if (bibleExtrasRequested) return;
    bibleExtrasRequested = true;

    Promise.all([
      getDeuterocanonSourceOptions().catch(() => ({ options: [{ id: 'auto', label: 'Automático' }] })),
      getEpigraphSourceOptions().catch(() => ({ options: [{ id: 'auto', label: 'Automático' }] }))
    ]).then(([dcRes, epgRes]) => {
      if (closed) return;
      if (dcRes && Array.isArray(dcRes.options) && dcRes.options.length) {
        dcOptions = dcRes.options;
      } else {
        dcOptions = [{ id: 'auto', label: 'Automático' }];
      }
      if (epgRes && Array.isArray(epgRes.options) && epgRes.options.length) {
        epigraphOptions = epgRes.options;
      } else {
        epigraphOptions = [{ id: 'auto', label: 'Automático' }];
      }
      render({ preserveScroll: true });
    });
  }

  // Divisão de tela global: mora aqui dentro do ⋮, sem botão na barra
  // superior (pedido de Fabio, 17/12/2026). No segundo lado aparece
  // desabilitada — nada de divisão dentro da divisão.
  function buildSplitSectionHtml() {
    const inPane = isInSplitPane();
    const active = !inPane && isSplitActive();
    return `
      <section class="ms-ov-group">
        <div class="ms-ov-group-body">
          <div class="ms-ov-row">
            <span class="ms-ov-label">Dividir a tela${inPane ? '<span class="ms-ov-label-muted">já está no segundo lado</span>' : ''}</span>
            <button type="button" class="ms-ov-pill ms-ov-pill--soft${active ? ' is-active' : ''}" id="ov-toggle-split-screen" aria-pressed="${active ? 'true' : 'false'}"${inPane ? ' disabled' : ''}>
              ${active ? 'Ligado' : 'Desligado'}
            </button>
          </div>
          <div class="ms-ov-row">
            <span class="ms-ov-label">Mesas de Estudo<span class="ms-ov-label-muted">trocar de projeto em 1 toque</span></span>
            <button type="button" class="ms-ov-pill ms-ov-pill--soft" id="ov-open-study-desks">Abrir</button>
          </div>
        </div>
      </section>
    `;
  }

  function bindSplitEvents() {
    bodyEl.querySelector('#ov-open-study-desks')?.addEventListener('click', () => {
      close();
      openStudyDesksPanel({
        onToast: (message) => window.dispatchEvent(
          new CustomEvent('app:toast', { detail: { message } }))
      });
    });
    bodyEl.querySelector('#ov-toggle-split-screen')?.addEventListener('click', () => {
      if (isInSplitPane()) return;
      toggleSplitScreen();
      // Fecha o menu: a divisão abre/fecha atrás da folha e Fabio vê o
      // resultado na hora. Reabrir o ⋮ mostra o estado novo.
      close();
    });
  }

  function buildTextSectionHtml(prefs) {
    const curFont = prefs.fontFamily || 'serif';
    const curTheme = prefs.theme || 'paper';
    const curAlign = prefs.justifyText ? 'justify' : 'left';
    const curTitleAlign = prefs.titleAlign === 'center' ? 'center' : 'left';
    const curMargin = prefs.readerMargin || 'medium';
    const curSpacing = prefs.lineSpacing || 'normal';
    const curGap = Number.isFinite(Number(prefs.verseGap)) ? Number(prefs.verseGap) : 6;
    const curTitleSize = Number.isFinite(Number(prefs.titleFontSize)) ? Number(prefs.titleFontSize) : 26;
    const curEpigraphSize = Number.isFinite(Number(prefs.epigraphFontSize)) ? Number(prefs.epigraphFontSize) : 18;
    const curTagSize = Number.isFinite(Number(prefs.tagFontSize)) ? Number(prefs.tagFontSize) : 11;
    const isDictContext = currentWs === 'dictionary';
    const titleLabel = isDictContext ? 'Tamanho do título (verbete)' : 'Tamanho do título';
    const epigraphLabel = isDictContext ? 'Tamanho da epígrafe (dicionário/subtítulo)' : 'Tamanho da epígrafe / subtítulo';

    return `
      <!-- 1. TEXTO (disponível em todas as áreas) -->
      <section class="ms-ov-group">
        <button type="button" class="ms-ov-group-head" id="ov-toggle-sec-text">
          <span>Texto</span>
          <span class="ms-ov-group-chevron">${textExpanded ? '▾' : '▸'}</span>
        </button>
        ${textExpanded ? `
          <div class="ms-ov-group-body">
            <div class="ms-ov-row">
              <span class="ms-ov-label">Tamanho do texto<span class="ms-ov-label-muted">${prefs.fontSize} px</span></span>
              <div class="ms-ov-seg">
                <button type="button" class="ms-ov-pill" id="ov-font-dec">A-</button>
                <button type="button" class="ms-ov-pill" id="ov-font-inc">A+</button>
              </div>
            </div>

            <div class="ms-ov-row">
              <span class="ms-ov-label">${escapeHtml(titleLabel)}<span class="ms-ov-label-muted">${curTitleSize} px</span></span>
              <div class="ms-ov-seg">
                <button type="button" class="ms-ov-pill" id="ov-title-font-dec">A-</button>
                <button type="button" class="ms-ov-pill" id="ov-title-font-inc">A+</button>
              </div>
            </div>

            <div class="ms-ov-row">
              <span class="ms-ov-label">${escapeHtml(epigraphLabel)}<span class="ms-ov-label-muted">${curEpigraphSize} px</span></span>
              <div class="ms-ov-seg">
                <button type="button" class="ms-ov-pill" id="ov-epigraph-font-dec">A-</button>
                <button type="button" class="ms-ov-pill" id="ov-epigraph-font-inc">A+</button>
              </div>
            </div>

            <div class="ms-ov-row">
              <span class="ms-ov-label">Tamanho da etiqueta<span class="ms-ov-label-muted">${curTagSize} px</span></span>
              <div class="ms-ov-seg">
                <button type="button" class="ms-ov-pill" id="ov-tag-font-dec">A-</button>
                <button type="button" class="ms-ov-pill" id="ov-tag-font-inc">A+</button>
              </div>
            </div>

            <div class="ms-ov-row">
              <label class="ms-ov-label" for="ov-font-select">Fonte</label>
              <select class="ms-ov-select" id="ov-font-select">
                ${READER_FONTS.map((f) => `
                  <option value="${escapeHtml(f.id)}" ${curFont === f.id ? 'selected' : ''}>${escapeHtml(f.label)}</option>
                `).join('')}
              </select>
            </div>

            <div class="ms-ov-row">
              <span class="ms-ov-label">Espaçamento</span>
              <div class="ms-ov-seg">
                <button type="button" class="ms-ov-pill${curSpacing === 'compact' ? ' is-active' : ''}" data-ov-spacing="compact">Compacto</button>
                <button type="button" class="ms-ov-pill${curSpacing === 'normal' ? ' is-active' : ''}" data-ov-spacing="normal">Normal</button>
                <button type="button" class="ms-ov-pill${curSpacing === 'wide' ? ' is-active' : ''}" data-ov-spacing="wide">Amplo</button>
              </div>
            </div>

            <div class="ms-ov-row">
              <span class="ms-ov-label">Alinhamento</span>
              <div class="ms-ov-seg">
                <button type="button" class="ms-ov-pill${curAlign === 'justify' ? ' is-active' : ''}" data-ov-align="justify">Justificado</button>
                <button type="button" class="ms-ov-pill${curAlign === 'left' ? ' is-active' : ''}" data-ov-align="left">Esquerda</button>
              </div>
            </div>

            <div class="ms-ov-row">
              <span class="ms-ov-label">Alinhamento do título</span>
              <div class="ms-ov-seg">
                <button type="button" class="ms-ov-pill${curTitleAlign === 'center' ? ' is-active' : ''}" data-ov-title-align="center">Centralizado</button>
                <button type="button" class="ms-ov-pill${curTitleAlign === 'left' ? ' is-active' : ''}" data-ov-title-align="left">Esquerda</button>
              </div>
            </div>

            <div class="ms-ov-row">
              <span class="ms-ov-label">Margem</span>
              <div class="ms-ov-seg">
                <button type="button" class="ms-ov-pill${curMargin === 'narrow' ? ' is-active' : ''}" data-ov-margin="narrow">Estreita</button>
                <button type="button" class="ms-ov-pill${curMargin === 'medium' ? ' is-active' : ''}" data-ov-margin="medium">Média</button>
                <button type="button" class="ms-ov-pill${curMargin === 'wide' ? ' is-active' : ''}" data-ov-margin="wide">Larga</button>
              </div>
            </div>

            <div class="ms-ov-row ms-ov-row--col">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span class="ms-ov-label">Espaçamento entre versículos</span>
                <span id="ov-verse-gap-val" class="ms-ov-label-muted">${curGap} px</span>
              </div>
              <div class="ms-ov-slider-wrap">
                <span style="font-size:11.5px;color:var(--text-muted);">0</span>
                <input type="range" id="ov-verse-gap-range" class="ms-ov-slider" min="0" max="28" step="1" value="${curGap}" />
                <span style="font-size:11.5px;color:var(--text-muted);">28</span>
              </div>
            </div>

            ${currentWs === 'bible' ? `
            <div class="ms-ov-row">
              <span class="ms-ov-label">Introdução do livro (Ficha Introdutória no cap. 1)</span>
              <button type="button" class="ms-ov-pill ms-ov-pill--soft${prefs.showBookIntro !== false ? ' is-active' : ''}" data-ov-toggle="showBookIntro" data-ov-def="1">
                ${prefs.showBookIntro !== false ? 'Mostrar' : 'Ocultar'}
              </button>
            </div>` : ''}

            <div class="ms-ov-row">
              <label class="ms-ov-label" for="ov-theme-select">Tema</label>
              <select class="ms-ov-select" id="ov-theme-select">
                ${READER_THEMES.map((t) => `
                  <option value="${escapeHtml(t.id)}" ${curTheme === t.id ? 'selected' : ''}>${escapeHtml(t.label)}</option>
                `).join('')}
              </select>
            </div>
          </div>
        ` : ''}
      </section>
    `;
  }

  function buildBibleSectionsHtml(prefs) {
    const bibleDisplay = store.getAreaModuleDisplay('bible');
    const ctxFilters = prefs.verseBadgeFilters || {};
    const origFilters = prefs.originalBadgeFilters || {};
    const showDc = prefs.showDeuterocanon !== false;
    const curDcSrc = prefs.deuterocanonSource || 'auto';
    const fillEpigraphs = prefs.fillMissingEpigraphs !== false;
    const curEpgSrc = prefs.epigraphSource || 'auto';

    const boolToggleRow = (key, label, defaultTrue = false) => {
      const active = defaultTrue ? prefs[key] !== false : Boolean(prefs[key]);
      return `
        <div class="ms-ov-row">
          <span class="ms-ov-label">${escapeHtml(label)}</span>
          <button type="button" class="ms-ov-pill ms-ov-pill--soft${active ? ' is-active' : ''}" data-ov-toggle="${key}" data-ov-def="${defaultTrue ? '1' : '0'}">
            ${active ? 'Mostrar' : 'Ocultar'}
          </button>
        </div>
      `;
    };

    const ctxActiveCount = CONTEXT_BADGE_OPTIONS.filter((o) => ctxFilters[o.key] !== false).length;
    const origActiveCount = ORIGINAL_BADGE_OPTIONS.filter((o) => origFilters[o.key] !== false).length;

    const dcSrcList = dcOptions.some((o) => o.id === curDcSrc)
      ? dcOptions
      : [{ id: curDcSrc, label: curDcSrc }, ...dcOptions];

    const epgSrcList = epigraphOptions.some((o) => o.id === curEpgSrc)
      ? epigraphOptions
      : [{ id: curEpgSrc, label: curEpgSrc }, ...epigraphOptions];

    const infoHtml = `
      <!-- INFORMAÇÕES (Bíblia e Exegese/Bíblia) -->
      <section class="ms-ov-group">
        <button type="button" class="ms-ov-group-head" id="ov-toggle-sec-info">
          <span>Informações</span>
          <span class="ms-ov-group-chevron">${infoExpanded ? '▾' : '▸'}</span>
        </button>
        ${infoExpanded ? `
          <div class="ms-ov-group-body">
            ${boolToggleRow('showStrongs', 'Códigos Strong', false)}
            ${boolToggleRow('showMorph', 'Morfologia', false)}
            ${boolToggleRow('showLemma', 'Lema / Raiz', true)}
            ${boolToggleRow('showTranslit', 'Transliteração / Fonética', true)}
            ${boolToggleRow('showGloss', 'Tradução / Glosa', true)}
            ${boolToggleRow('showLexLn', 'Código Louw-Nida (LN)', true)}
            ${boolToggleRow('showLexBdb', 'Código BDB', true)}
            ${boolToggleRow('showLexTwot', 'Código TWOT', true)}
            ${boolToggleRow('showLexGk', 'Código GK / HGK', true)}
            ${boolToggleRow('showLexFreq', 'Frequência no original', true)}
            ${boolToggleRow('showJesusWords', 'Palavras de Jesus', true)}
            ${boolToggleRow('showSpeakers', 'Falantes', false)}
            ${boolToggleRow('showSpeakerNames', 'Nome do falante', false)}
            ${boolToggleRow('showFootnotes', 'Notas do módulo', true)}
            ${boolToggleRow('showUserNotes', 'Notas', true)}
            ${boolToggleRow('showMarkupMarks', 'Marcações', true)}

            <div class="ms-ov-row">
              <button type="button" class="ms-ov-expand-btn" id="ov-open-ctx-badges">
                <span>Etiquetas</span>
                <span class="ms-ov-label-muted">(${ctxActiveCount}/${CONTEXT_BADGE_OPTIONS.length}) ${ctxBadgesOpen ? '▾' : '▸'}</span>
              </button>
              <button type="button" class="ms-ov-pill ms-ov-pill--soft${prefs.showVerseBadges !== false ? ' is-active' : ''}" data-ov-toggle="showVerseBadges" data-ov-def="1">
                ${prefs.showVerseBadges !== false ? 'Mostrar' : 'Ocultar'}
              </button>
            </div>
            ${ctxBadgesOpen ? `
              <div class="ms-ov-sublist">
                ${CONTEXT_BADGE_OPTIONS.map((opt) => {
                  const active = ctxFilters[opt.key] !== false;
                  return `
                    <div class="ms-ov-row">
                      <span class="ms-ov-label">${escapeHtml(opt.label)}</span>
                      <button type="button" class="ms-ov-pill ms-ov-pill--soft${active ? ' is-active' : ''}" data-ov-ctx-badge="${opt.key}">
                        ${active ? 'Mostrar' : 'Ocultar'}
                      </button>
                    </div>
                  `;
                }).join('')}
              </div>
            ` : ''}

            <div class="ms-ov-row">
              <button type="button" class="ms-ov-expand-btn" id="ov-open-orig-badges">
                <span>Etiquetas de função</span>
                <span class="ms-ov-label-muted">(${origActiveCount}/${ORIGINAL_BADGE_OPTIONS.length}) ${origBadgesOpen ? '▾' : '▸'}</span>
              </button>
              <button type="button" class="ms-ov-pill ms-ov-pill--soft${prefs.showOriginalBadges !== false ? ' is-active' : ''}" data-ov-toggle="showOriginalBadges" data-ov-def="1">
                ${prefs.showOriginalBadges !== false ? 'Mostrar' : 'Ocultar'}
              </button>
            </div>
            ${origBadgesOpen ? `
              <div class="ms-ov-sublist">
                ${ORIGINAL_BADGE_OPTIONS.map((opt) => {
                  const active = origFilters[opt.key] !== false;
                  return `
                    <div class="ms-ov-row">
                      <span class="ms-ov-label">${escapeHtml(opt.label)}</span>
                      <button type="button" class="ms-ov-pill ms-ov-pill--soft${active ? ' is-active' : ''}" data-ov-orig-badge="${opt.key}">
                        ${active ? 'Mostrar' : 'Ocultar'}
                      </button>
                    </div>
                  `;
                }).join('')}
              </div>
            ` : ''}
          </div>
        ` : ''}
      </section>

    `;
    const restHtml = `
      <!-- CONFIGURAÇÕES (Bíblia e Exegese/Bíblia) -->
      <section class="ms-ov-group">
        <button type="button" class="ms-ov-group-head" id="ov-toggle-sec-config">
          <span>Configurações</span>
          <span class="ms-ov-group-chevron">${configExpanded ? '▾' : '▸'}</span>
        </button>
        ${configExpanded ? `
          <div class="ms-ov-group-body">
            <div class="ms-ov-row">
              <span class="ms-ov-label">Exibição do módulo</span>
              <div class="ms-ov-seg">
                <button type="button" class="ms-ov-pill${bibleDisplay === 'abbr' ? ' is-active' : ''}" data-ov-area-display="abbr">Abreviação</button>
                <button type="button" class="ms-ov-pill${bibleDisplay === 'title' ? ' is-active' : ''}" data-ov-area-display="title">Descrição</button>
              </div>
            </div>

            <div class="ms-ov-row">
              <span class="ms-ov-label">Deuterocanônicos (Católica)</span>
              <button type="button" class="ms-ov-pill ms-ov-pill--soft${showDc ? ' is-active' : ''}" id="ov-toggle-deuterocanon">
                ${showDc ? 'Mostrar' : 'Ocultar'}
              </button>
            </div>

            ${showDc ? `
              <div class="ms-ov-row">
                <label class="ms-ov-label" for="ov-dc-source-select">Fonte deuterocanônica</label>
                <select class="ms-ov-select" id="ov-dc-source-select">
                  ${dcSrcList.map((opt) => `
                    <option value="${escapeHtml(opt.id)}" ${curDcSrc === opt.id ? 'selected' : ''}>${escapeHtml(opt.label)}</option>
                  `).join('')}
                </select>
              </div>

              <div class="ms-ov-row ms-ov-row--col">
                <button type="button" class="ms-ov-expand-btn" id="ov-toggle-dc-diag" style="width:100%;justify-content:space-between;">
                  <span>Verificar livros, Daniel e Ester instalados</span>
                  <span class="ms-ov-label-muted">${dcDiagOpen ? '▾' : '▸'}</span>
                </button>
                ${dcDiagOpen ? `
                  <div class="ms-ov-diag-box">
                    ${dcDiagLoading
                      ? '<span>Verificando Bíblias instaladas no dispositivo...</span>'
                      : (Array.isArray(dcDiagLines) && dcDiagLines.length
                          ? dcDiagLines.map((line) => `<span>• ${escapeHtml(line)}</span>`).join('')
                          : '<span>Nenhuma informação encontrada.</span>')}
                  </div>
                ` : ''}
              </div>
            ` : ''}

            <!-- EPÍGRAFES (no final das configurações da Bíblia) -->
            <div class="ms-ov-row">
              <span class="ms-ov-label">Incluir epígrafes quando ausentes</span>
              <button type="button" class="ms-ov-pill ms-ov-pill--soft${fillEpigraphs ? ' is-active' : ''}" id="ov-toggle-fill-epigraphs">
                ${fillEpigraphs ? 'Ativado' : 'Desativado'}
              </button>
            </div>

            <div class="ms-ov-row">
              <label class="ms-ov-label" for="ov-epigraph-source-select">Banco de epígrafes</label>
              <select class="ms-ov-select" id="ov-epigraph-source-select">
                ${epgSrcList.map((opt) => `
                  <option value="${escapeHtml(opt.id)}" ${curEpgSrc === opt.id ? 'selected' : ''}>${escapeHtml(opt.label)}</option>
                `).join('')}
              </select>
            </div>

            <div class="ms-ov-row">
              <button type="button" class="ms-ov-action-full" id="ov-open-epigraphs-list">
                <span>Abrir lista de epígrafes</span>
              </button>
            </div>
          </div>
        ` : ''}
      </section>

      <!-- LEITURA (N19): atalho para a ferramenta de planos; abre a
           tela dos planos, sem faixa nem cartão de leitura na Bíblia. -->
      <section class="ms-ov-group">
        <div class="ms-ov-group-body">
          <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" id="ov-open-reading-plans">
            <span class="ms-ov-label">Planos de Leitura</span>
            <span style="color:var(--text-muted);display:inline-flex;">${renderUiIcon('notebook', { size: 16 })}</span>
          </button>
        </div>
      </section>
    `;
    return { infoHtml, restHtml };
  }

  // Marcações (caneta) fora do Estudo (Fabio, 20/12/2026): mesma seção
  // do ⋮ do Estudo, nas quatro áreas, com mostrar/ocultar no topo.
  function buildMarkupSectionHtml(prefs) {
    const show = prefs.showMarkupMarks !== false;
    return `
      <section class="ms-ov-group">
        <button type="button" class="ms-ov-group-head" id="ov-toggle-sec-markup">
          <span>Marcações (Caneta)</span>
          <span class="ms-ov-group-chevron">${markupExpanded ? '▾' : '▸'}</span>
        </button>
        ${markupExpanded ? `
          <div class="ms-ov-group-body">
            <div class="ms-ov-row">
              <span class="ms-ov-label">Marcações no texto</span>
              <button type="button" class="ms-ov-pill ms-ov-pill--soft${show ? ' is-active' : ''}" id="ov-toggle-markup-marks" aria-pressed="${show ? 'true' : 'false'}">
                ${show ? 'Mostrar' : 'Ocultar'}
              </button>
            </div>
            <div id="ov-markup-menu-host"></div>
          </div>
        ` : ''}
      </section>
    `;
  }

  function bindMarkupEvents() {
    bodyEl.querySelector('#ov-toggle-sec-markup')?.addEventListener('click', () => {
      markupExpanded = !markupExpanded;
      render({ preserveScroll: true });
    });
    bodyEl.querySelector('#ov-toggle-markup-marks')?.addEventListener('click', () => {
      const show = store.getPrefs().showMarkupMarks === false;
      store.updatePrefs({ showMarkupMarks: show });
      render({ preserveScroll: true });
    });
    const host = bodyEl.querySelector('#ov-markup-menu-host');
    if (host) {
      renderExegesisMarkupMenuSection(host, {
        onChanged: () => {
          // Escolher ferramenta/cor com marcações ocultas mostra de novo:
          // marcar sem ver o traço não faz sentido.
          if (getPenMarkupState().active && store.getPrefs().showMarkupMarks === false) {
            store.updatePrefs({ showMarkupMarks: true });
            render({ preserveScroll: true });
          }
        }
      });
    }
  }

  function buildLibrarySectionsHtml() {
    const rowBtn = (act, label, iconHtml) => `
      <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" data-ov-lib-act="${act}">
        <span class="ms-ov-label">${escapeHtml(label)}</span>
        <span style="color:var(--text-muted);display:inline-flex;">${iconHtml}</span>
      </button>
    `;

    return `
      <!-- AÇÕES PRÓPRIAS DA BIBLIOTECA (abaixo de Texto) -->
      <section class="ms-ov-group">
        <button type="button" class="ms-ov-group-head" id="ov-toggle-sec-library">
          <span>Biblioteca</span>
          <span class="ms-ov-group-chevron">${libraryExpanded ? '▾' : '▸'}</span>
        </button>
        ${libraryExpanded ? `
          <div class="ms-ov-group-body">
            <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" data-ov-lib-act="ai_organizer">
              <span class="ms-ov-label">Organizador IA</span>
              <span style="color:var(--accent);display:inline-flex;">${renderUiIcon('geminiAi', { size: 16 })}</span>
            </button>
            ${rowBtn('add_book', 'Pastas da Biblioteca', renderUiIcon('folder', { size: 16 }))}
            ${rowBtn('select_remove_books', 'Selecionar / Remover livros', renderUiIcon('notebook', { size: 16 }))}
            ${rowBtn('library_health', 'Saúde da Biblioteca', renderUiIcon('library', { size: 16 }))}
          </div>
        ` : ''}
      </section>

      <!-- CAPAS DA BIBLIOTECA EM LOTE (exclusivo da Biblioteca, sobre os livros da página principal) -->
      <section class="ms-ov-group">
        <button type="button" class="ms-ov-group-head" id="ov-toggle-sec-lib-covers">
          <span>Capas da Biblioteca (Página atual)</span>
          <span class="ms-ov-group-chevron">${libraryCoversExpanded ? '▾' : '▸'}</span>
        </button>
        ${libraryCoversExpanded ? `
          <div class="ms-ov-group-body">
            ${rowBtn('covers_overview', 'Gerenciador de capas em lote', renderUiIcon('library', { size: 16 }))}
            ${rowBtn('covers_detect', 'Identificar livros e textos sem capa', renderUiIcon('search', { size: 16 }))}
            ${rowBtn('covers_extract_pdf', 'Extrair capas do PDF em lote', renderUiIcon('exportDoc', { size: 16 }))}
            ${rowBtn('covers_download_internet', 'Baixar capas da Internet em lote', renderUiIcon('photos', { size: 16 }))}
            ${rowBtn('covers_clear_cache', 'Recarregar capas em alta qualidade', renderUiIcon('settings', { size: 16 }))}
          </div>
        ` : ''}
      </section>
    `;
  }

  function buildCommentarySectionsHtml() {
    return `
      <section class="ms-ov-group">
        <div class="ms-ov-group-body">
          <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" id="ov-open-commentary-compare">
            <span class="ms-ov-label">Comparar comentários lado a lado</span>
            <span style="color:var(--text-muted);display:inline-flex;">${renderUiIcon('commentary', { size: 16 })}</span>
          </button>
        </div>
      </section>
    `;
  }

  function buildStaticSectionsForWorkspace(ws, prefs) {
    if (ws === 'bible') {
      loadBibleExtrasOnce();
      return buildBibleSectionsHtml(prefs);
    }
    if (ws === 'library') {
      return buildLibrarySectionsHtml() + buildMarkupSectionHtml(prefs);
    }
    if (ws === 'commentary') {
      return buildCommentarySectionsHtml() + buildMarkupSectionHtml(prefs);
    }
    if (ws === 'dictionary') {
      return buildDictionarySectionsHtml() + buildMarkupSectionHtml(prefs);
    }
    return '';
  }

  function bindTextEvents() {
    bodyEl.querySelector('#ov-toggle-sec-text')?.addEventListener('click', () => {
      textExpanded = !textExpanded;
      render({ preserveScroll: true });
    });

    bodyEl.querySelector('#ov-font-dec')?.addEventListener('click', () => {
      store.updatePrefs({ fontSize: Math.max(13, store.getPrefs().fontSize - 1) });
      render({ preserveScroll: true });
    });
    bodyEl.querySelector('#ov-font-inc')?.addEventListener('click', () => {
      store.updatePrefs({ fontSize: Math.min(34, store.getPrefs().fontSize + 1) });
      render({ preserveScroll: true });
    });

    bodyEl.querySelector('#ov-title-font-dec')?.addEventListener('click', () => {
      const cur = Number(store.getPrefs().titleFontSize) || 26;
      store.updatePrefs({ titleFontSize: Math.max(16, cur - 1) });
      applyGlobalTypographyPrefs();
      render({ preserveScroll: true });
    });
    bodyEl.querySelector('#ov-title-font-inc')?.addEventListener('click', () => {
      const cur = Number(store.getPrefs().titleFontSize) || 26;
      store.updatePrefs({ titleFontSize: Math.min(44, cur + 1) });
      applyGlobalTypographyPrefs();
      render({ preserveScroll: true });
    });

    bodyEl.querySelector('#ov-epigraph-font-dec')?.addEventListener('click', () => {
      const cur = Number(store.getPrefs().epigraphFontSize) || 18;
      store.updatePrefs({ epigraphFontSize: Math.max(12, cur - 1) });
      applyGlobalTypographyPrefs();
      render({ preserveScroll: true });
    });
    bodyEl.querySelector('#ov-epigraph-font-inc')?.addEventListener('click', () => {
      const cur = Number(store.getPrefs().epigraphFontSize) || 18;
      store.updatePrefs({ epigraphFontSize: Math.min(34, cur + 1) });
      applyGlobalTypographyPrefs();
      render({ preserveScroll: true });
    });

    bodyEl.querySelector('#ov-tag-font-dec')?.addEventListener('click', () => {
      const cur = Number(store.getPrefs().tagFontSize) || 11;
      store.updatePrefs({ tagFontSize: Math.max(8, cur - 1) });
      applyGlobalTypographyPrefs();
      render({ preserveScroll: true });
    });
    bodyEl.querySelector('#ov-tag-font-inc')?.addEventListener('click', () => {
      const cur = Number(store.getPrefs().tagFontSize) || 11;
      store.updatePrefs({ tagFontSize: Math.min(16, cur + 1) });
      applyGlobalTypographyPrefs();
      render({ preserveScroll: true });
    });

    bodyEl.querySelector('#ov-font-select')?.addEventListener('change', (ev) => {
      const nextFont = ev.target && ev.target.value ? ev.target.value : 'serif';
      store.updatePrefs({ fontFamily: nextFont });
      render({ preserveScroll: true });
    });

    bodyEl.querySelector('#ov-theme-select')?.addEventListener('change', (ev) => {
      const nextTheme = ev.target && ev.target.value ? ev.target.value : 'paper';
      store.updatePrefs({ theme: nextTheme });
      render({ preserveScroll: true });
    });

    bodyEl.querySelectorAll('[data-ov-align]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.updatePrefs({ justifyText: btn.getAttribute('data-ov-align') === 'justify' });
        render({ preserveScroll: true });
      });
    });

    bodyEl.querySelectorAll('[data-ov-title-align]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.updatePrefs({ titleAlign: btn.getAttribute('data-ov-title-align') === 'center' ? 'center' : 'left' });
        render({ preserveScroll: true });
      });
    });

    bodyEl.querySelectorAll('[data-ov-margin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.updatePrefs({ readerMargin: btn.getAttribute('data-ov-margin') || 'medium' });
        render({ preserveScroll: true });
      });
    });

    bodyEl.querySelectorAll('[data-ov-spacing]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.updatePrefs({ lineSpacing: btn.getAttribute('data-ov-spacing') || 'normal' });
        render({ preserveScroll: true });
      });
    });

    const gapRange = bodyEl.querySelector('#ov-verse-gap-range');
    const gapValEl = bodyEl.querySelector('#ov-verse-gap-val');
    gapRange?.addEventListener('input', () => {
      const val = Math.max(0, Math.min(28, Number(gapRange.value) || 0));
      if (gapValEl) gapValEl.textContent = `${val} px`;
      document.documentElement.style.setProperty('--reader-verse-gap', `${val}px`);
    });
    gapRange?.addEventListener('change', () => {
      const val = Math.max(0, Math.min(28, Number(gapRange.value) || 0));
      store.updatePrefs({ verseGap: val });
    });
  }

  function bindBibleEvents() {
    bodyEl.querySelector('#ov-open-reading-plans')?.addEventListener('click', () => {
      close();
      window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
        detail: { initialTab: 'planos-leitura' }
      }));
    });
    bodyEl.querySelector('#ov-toggle-sec-info')?.addEventListener('click', () => {
      infoExpanded = !infoExpanded;
      render({ preserveScroll: true });
    });
    bodyEl.querySelector('#ov-toggle-sec-config')?.addEventListener('click', () => {
      configExpanded = !configExpanded;
      render({ preserveScroll: true });
    });

    bodyEl.querySelectorAll('[data-ov-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-ov-toggle');
        const defTrue = btn.getAttribute('data-ov-def') === '1';
        const cur = store.getPrefs();
        const curVal = defTrue ? cur[key] !== false : Boolean(cur[key]);
        store.updatePrefs({ [key]: !curVal });
        render({ preserveScroll: true });
      });
    });

    bodyEl.querySelector('#ov-open-ctx-badges')?.addEventListener('click', () => {
      ctxBadgesOpen = !ctxBadgesOpen;
      render({ preserveScroll: true });
    });

    bodyEl.querySelector('#ov-open-orig-badges')?.addEventListener('click', () => {
      origBadgesOpen = !origBadgesOpen;
      render({ preserveScroll: true });
    });

    bodyEl.querySelectorAll('[data-ov-ctx-badge]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bKey = btn.getAttribute('data-ov-ctx-badge');
        const cur = store.getPrefs();
        const curVal = cur.verseBadgeFilters[bKey] !== false;
        store.updatePrefs({
          verseBadgeFilters: { [bKey]: !curVal }
        });
        render({ preserveScroll: true });
      });
    });

    bodyEl.querySelectorAll('[data-ov-orig-badge]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const oKey = btn.getAttribute('data-ov-orig-badge');
        const cur = store.getPrefs();
        const curVal = cur.originalBadgeFilters[oKey] !== false;
        store.updatePrefs({
          originalBadgeFilters: { [oKey]: !curVal }
        });
        render({ preserveScroll: true });
      });
    });

    bodyEl.querySelectorAll('[data-ov-area-display]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-ov-area-display') === 'title' ? 'title' : 'abbr';
        store.setAreaModuleDisplay('bible', val);
        render({ preserveScroll: true });
      });
    });

    bodyEl.querySelector('#ov-toggle-deuterocanon')?.addEventListener('click', () => {
      const next = store.getPrefs().showDeuterocanon === false;
      store.clearStructureCache();
      store.updatePrefs({ showDeuterocanon: next });
      render({ preserveScroll: true });
    });

    bodyEl.querySelector('#ov-dc-source-select')?.addEventListener('change', (ev) => {
      const nextSrc = (ev.target && ev.target.value) || 'auto';
      store.clearStructureCache();
      store.updatePrefs({ deuterocanonSource: nextSrc });
      render({ preserveScroll: true });
    });

    bodyEl.querySelector('#ov-toggle-dc-diag')?.addEventListener('click', () => {
      dcDiagOpen = !dcDiagOpen;
      if (dcDiagOpen && dcDiagLines === null && !dcDiagLoading) {
        dcDiagLoading = true;
        render({ preserveScroll: true });
        getDeuterocanonDiagnosticSummary()
          .then((lines) => {
            if (closed) return;
            dcDiagLoading = false;
            dcDiagLines = Array.isArray(lines) ? lines : [];
            render({ preserveScroll: true });
          })
          .catch(() => {
            if (closed) return;
            dcDiagLoading = false;
            dcDiagLines = ['Não foi possível consultar as Bíblias instaladas.'];
            render({ preserveScroll: true });
          });
        return;
      }
      render({ preserveScroll: true });
    });

    bodyEl.querySelector('#ov-toggle-fill-epigraphs')?.addEventListener('click', () => {
      const next = store.getPrefs().fillMissingEpigraphs === false;
      store.updatePrefs({ fillMissingEpigraphs: next });
      render({ preserveScroll: true });
    });

    bodyEl.querySelector('#ov-epigraph-source-select')?.addEventListener('change', (ev) => {
      const nextSrc = (ev.target && ev.target.value) || 'auto';
      store.updatePrefs({
        fillMissingEpigraphs: true,
        epigraphSource: nextSrc
      });
      render({ preserveScroll: true });
    });

    bodyEl.querySelector('#ov-open-epigraphs-list')?.addEventListener('click', () => {
      const st = store.getState();
      close();
      openEpigraphsBrowserModal({
        book: Number(st && st.book) || 0,
        onNavigate: ({ book, chapter, verse }) => {
          store.setLocation(book, chapter, verse);
        }
      });
    });
  }

  function bindLibraryEvents() {
    bodyEl.querySelector('#ov-toggle-sec-library')?.addEventListener('click', () => {
      libraryExpanded = !libraryExpanded;
      render({ preserveScroll: true });
    });
    bodyEl.querySelector('#ov-toggle-sec-lib-covers')?.addEventListener('click', () => {
      libraryCoversExpanded = !libraryCoversExpanded;
      render({ preserveScroll: true });
    });

    bodyEl.querySelectorAll('[data-ov-lib-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.getAttribute('data-ov-lib-act') || '';
        close();
        if (action && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('app:library-menu-action', { detail: { action } }));
        }
      });
    });
  }

  function buildDictionarySectionsHtml() {
    return `
      <section class="ms-ov-group">
        <div class="ms-ov-group-body">
          <button type="button" class="ms-ov-row" style="width:100%;border-left:0;border-right:0;border-top:0;background:transparent;cursor:pointer;text-align:left;" id="ov-open-dictionary-hub">
            <span class="ms-ov-label">Buscar em todos os dicionários</span>
            <span style="color:var(--text-muted);display:inline-flex;">${renderUiIcon('dictionary', { size: 16 })}</span>
          </button>
        </div>
      </section>
    `;
  }

  function bindDictionaryEvents() {
    bodyEl.querySelector('#ov-open-dictionary-hub')?.addEventListener('click', () => {
      close();
      window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
        detail: { initialTab: 'todos-dicionarios' }
      }));
    });
  }

  function bindCommentaryEvents() {
    bodyEl.querySelector('#ov-open-commentary-compare')?.addEventListener('click', () => {
      const st = store.getState();
      close();
      window.dispatchEvent(new CustomEvent('app:open-visual-studio', {
        detail: {
          initialTab: 'comentarios-paralelos',
          initialBook: Number(st && st.book) || 0,
          initialChapter: Number(st && st.chapter) || 0,
          initialVerse: Number(st && st.verse) || 0
        }
      }));
    });
  }

  function bindStaticEventsForWorkspace(ws) {
    if (ws === 'bible') bindBibleEvents();
    else if (ws === 'library') bindLibraryEvents();
    else if (ws === 'commentary') bindCommentaryEvents();
    else if (ws === 'dictionary') bindDictionaryEvents();
    if (['bible', 'library', 'commentary', 'dictionary'].includes(ws)) {
      bindMarkupEvents();
    }
  }

  function render({ preserveScroll = true } = {}) {
    if (closed || !bodyEl) return;

    const targetScroll = preserveScroll ? Math.max(0, bodyEl.scrollTop) : 0;
    const prefs = store.getPrefs();

    // Exegese não tem cópias de Bíblia/Comentário/Dicionário/Biblioteca
    // (17/12/2026): não herda seções dessas áreas; só as próprias + provedor.
    const inheritedWs = currentWs === 'exegesis' ? 'exegesis' : currentWs;

    const staticSections = buildStaticSectionsForWorkspace(inheritedWs, prefs);
    if (inheritedWs === 'bible' && staticSections && typeof staticSections === 'object') {
      sheet.classList.add('ms-ov-two-col-sheet');
      bodyEl.innerHTML =
        '<div class="ms-ov-cols">' +
          '<div class="ms-ov-col">' + buildSplitSectionHtml() + buildTextSectionHtml(prefs) + '</div>' +
          '<div class="ms-ov-col">' + staticSections.infoHtml + buildMarkupSectionHtml(prefs) + '</div>' +
        '</div>' +
        staticSections.restHtml +
        '<div id="ov-dynamic-provider-host"></div>';
    } else {
      sheet.classList.remove('ms-ov-two-col-sheet');
      bodyEl.innerHTML =
        buildSplitSectionHtml() +
        buildTextSectionHtml(prefs) +
        staticSections +
        '<div id="ov-dynamic-provider-host"></div>';
    }

    bindSplitEvents();
    bindTextEvents();
    bindStaticEventsForWorkspace(inheritedWs);

    // Injeta secções dinâmicas registadas pela área ativa (Exegese, Mapas, Fotos, Ferramentas, etc.)
    const dynHost = bodyEl.querySelector('#ov-dynamic-provider-host');
    const provider = overflowAreaProviders.get(currentWs);
    if (dynHost && typeof provider === 'function') {
      try {
        provider(dynHost, {
          activeWorkspace: currentWs,
          subArea: currentSubArea,
          close,
          rerender: () => render({ preserveScroll: true })
        });
      } catch (err) {
        // ignora erro no fornecedor dinâmico
      }
    }

    if (preserveScroll) {
      bodyEl.scrollTop = targetScroll;
      window.requestAnimationFrame(() => {
        if (closed || !bodyEl) return;
        const maxScroll = Math.max(0, bodyEl.scrollHeight - bodyEl.clientHeight);
        bodyEl.scrollTop = Math.min(targetScroll, maxScroll);
      });
    } else {
      bodyEl.scrollTop = 0;
    }
  }

  render({ preserveScroll: false });
}

// FIM shell-menus.js

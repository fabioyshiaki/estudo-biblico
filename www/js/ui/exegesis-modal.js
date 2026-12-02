import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import { formatReference } from '../core/canon.js';
import {
  getWorkspaceState,
  patchWorkspaceState
} from '../core/workspace-state.js';
import { createExegesisWorkbenchView } from './exegesis-workbench-view.js';
import { renderExegesisCatalogView } from './exegesis-catalog-view.js';
import {
  openFeatureHelpPopup,
  closeFeatureHelpPopup
} from './feature-help-popover.js';
import { renderUiIcon } from './ui-icons.js';

const EXEGESIS_LOCAL_MEM_KEY = 'estudo_biblico_exegesis_mem_v1';

let activeExegesisClose = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function readLocalExegesisMem() {
  try {
    const raw = window.localStorage.getItem(EXEGESIS_LOCAL_MEM_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (err) {
    return null;
  }
}

function writeLocalExegesisMem(payload) {
  try {
    window.localStorage.setItem(EXEGESIS_LOCAL_MEM_KEY, JSON.stringify(payload));
  } catch (err) {
    // Ignora se localStorage estiver indisponível
  }
}

function readSavedExegesisState() {
  let wsMem = null;
  try {
    wsMem = getWorkspaceState('exegesis');
  } catch (err) {
    wsMem = null;
  }
  const localMem = readLocalExegesisMem();
  if (wsMem && typeof wsMem === 'object' && Object.keys(wsMem).length > 0) {
    return { ...(localMem || {}), ...wsMem };
  }
  return localMem;
}

function persistExegesisState(payload) {
  writeLocalExegesisMem(payload);
  try {
    patchWorkspaceState('exegesis', payload);
  } catch (err) {
    // Fallback localStorage já gravado acima
  }
}

function getModuleShortName(mod) {
  if (!mod) return '';
  const sortBy = store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
  return sortBy === 'title'
    ? (mod.title || mod.abbr || mod.fileName || '')
    : (mod.abbr || mod.title || mod.fileName || '');
}

export function ensureExegesisStyles() {
  if (typeof document === 'undefined') return;
  if (
    document.getElementById('exegesis-stylesheet') ||
    document.querySelector('link[href*="exegesis.css"]')
  ) {
    return;
  }
  const link = document.createElement('link');
  link.id = 'exegesis-stylesheet';
  link.rel = 'stylesheet';
  link.href = 'css/exegesis.css';
  document.head.appendChild(link);
}

export function closeExegesisModal() {
  if (typeof activeExegesisClose === 'function') {
    const fn = activeExegesisClose;
    activeExegesisClose = null;
    fn();
  }
}

export function openExegesisModal({
  initialSubMode = '',
  initialBook = 0,
  initialChapter = 0,
  initialVerse = 0,
  docked = false,
  restoreMemory = false
} = {}) {
  closeExegesisModal();
  ensureExegesisStyles();

  const savedMem = restoreMemory ? readSavedExegesisState() : null;
  const savedWb = (savedMem && savedMem.workbench && typeof savedMem.workbench === 'object')
    ? savedMem.workbench
    : {};

  let activeSubMode = (initialSubMode === 'catalog' || initialSubMode === 'workbench')
    ? initialSubMode
    : (savedMem && (savedMem.subMode === 'catalog' || savedMem.subMode === 'workbench')
        ? savedMem.subMode
        : 'workbench');

  const curStore = store.getState();
  let workbenchState = {
    ...savedWb,
    book: Number(initialBook) || Number(savedWb.book) || Number(curStore.book) || 1,
    chapter: Number(initialChapter) || Number(savedWb.chapter) || Number(curStore.chapter) || 1,
    verse: Number(initialVerse) || Number(savedWb.verse) || Number(curStore.verse) || 1
  };

  let workbenchCtrl = null;
  let catalogCleanup = null;
  let destroyed = false;

  const overlay = document.createElement('div');
  overlay.id = 'exegesis-overlay';
  overlay.className = docked ? 'exg-overlay ws-docked-overlay' : 'exg-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', docked ? 'false' : 'true');
  overlay.setAttribute('aria-label', 'Exegese Bíblica');
  overlay.setAttribute('data-bref-skip', '1');

  const modeHint = 'Toque novamente quando ativo para ver a explicação';

  overlay.innerHTML = `
    <header class="exg-header">
      <div class="exg-header-left">
        ${!docked ? `
          <button type="button" class="vs-back-btn" id="exg-btn-close" aria-label="Fechar Exegese">
            ${renderUiIcon('chevronLeft', { size: 18 })}
          </button>
        ` : ''}
        <div class="exg-title-wrap">
          <div class="exg-title" id="exg-hdr-title">Exegese</div>
          <div class="exg-subtitle" id="exg-hdr-sub">Bancada Bíblia + Dicionários</div>
        </div>
      </div>

      <div class="exg-header-right">
        <div class="exg-mode-switch" role="tablist" aria-label="Submodos da Exegese">
          <button
            type="button"
            class="exg-mode-btn${activeSubMode === 'workbench' ? ' is-active' : ''}"
            data-exg-submode="workbench"
            title="${modeHint}"
          >Bancada</button>
          <button
            type="button"
            class="exg-mode-btn${activeSubMode === 'catalog' ? ' is-active' : ''}"
            data-exg-submode="catalog"
            title="${modeHint}"
          >Catálogo</button>
        </div>
      </div>
    </header>

    <div
      id="exg-workbench-host"
      style="flex:1 1 auto;min-height:0;display:${activeSubMode === 'workbench' ? 'flex' : 'none'};flex-direction:column;overflow:hidden;"
    ></div>

    <div
      id="exg-catalog-host"
      style="flex:1 1 auto;min-height:0;display:${activeSubMode === 'catalog' ? 'flex' : 'none'};flex-direction:column;overflow:hidden;"
    ></div>
  `;

  document.body.appendChild(overlay);

  const subEl = overlay.querySelector('#exg-hdr-sub');
  const wbHost = overlay.querySelector('#exg-workbench-host');
  const catHost = overlay.querySelector('#exg-catalog-host');

  function saveSnapshot() {
    if (workbenchCtrl) {
      workbenchState = workbenchCtrl.getState();
    }
    persistExegesisState({
      subMode: activeSubMode,
      workbench: workbenchState
    });
  }

  function updateHeaderSubtitle() {
    if (!subEl) return;
    if (activeSubMode === 'catalog') {
      const bCount = store.getBibles().length;
      const dCount = store.getDictionaries().length;
      subEl.textContent = `Catálogo & Etiquetas • ${bCount} Bíblia(s) • ${dCount} Dicionário(s)`;
      return;
    }

    const st = workbenchCtrl ? workbenchCtrl.getState() : workbenchState;
    const bible = store.getBibles().find((b) => b.path === st.biblePath) || store.getActiveBible();
    const refTxt = formatReference(st.book || 1, st.chapter || 1, st.verse || 1);
    const bLabel = bible ? getModuleShortName(bible) : 'Sem Bíblia';
    subEl.textContent = `${bLabel} • ${refTxt}`;
  }

  function syncSubmodeButtons() {
    overlay.querySelectorAll('[data-exg-submode]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-exg-submode') === activeSubMode);
    });
  }

  function ensureWorkbenchMounted() {
    if (workbenchCtrl || !wbHost) return;
    workbenchCtrl = createExegesisWorkbenchView(wbHost, {
      initialState: workbenchState,
      onStateChange: (nextWbState) => {
        workbenchState = nextWbState;
        saveSnapshot();
        updateHeaderSubtitle();
      },
      onOpenCatalog: () => {
        switchSubMode('catalog');
      }
    });
  }

  function destroyCatalogView() {
    if (typeof catalogCleanup === 'function') {
      try { catalogCleanup(); } catch (err) { /* noop */ }
      catalogCleanup = null;
    }
    if (catHost) catHost.innerHTML = '';
  }

  function mountCatalogView() {
    destroyCatalogView();
    if (!catHost) return;
    const currentWb = workbenchCtrl ? workbenchCtrl.getState() : workbenchState;
    catalogCleanup = renderExegesisCatalogView(catHost, {
      currentWorkbenchState: currentWb,
      onUseBibleInWorkbench: (biblePath) => {
        switchSubMode('workbench');
        if (workbenchCtrl) workbenchCtrl.selectBible(biblePath);
      },
      onUseDictInWorkbench: (dictPath) => {
        switchSubMode('workbench');
        if (workbenchCtrl) workbenchCtrl.selectDictionary(dictPath);
      },
      onApplyPresetInWorkbench: (preset) => {
        switchSubMode('workbench');
        if (workbenchCtrl) workbenchCtrl.applyPreset(preset);
      },
      onCatalogUpdated: () => {
        if (workbenchCtrl) workbenchCtrl.refreshCatalog();
      }
    });
  }

  function switchSubMode(nextMode) {
    const valid = nextMode === 'catalog' ? 'catalog' : 'workbench';
    activeSubMode = valid;
    syncSubmodeButtons();

    if (valid === 'workbench') {
      destroyCatalogView();
      if (catHost) catHost.style.display = 'none';
      if (wbHost) wbHost.style.display = 'flex';
      ensureWorkbenchMounted();
    } else {
      if (wbHost) wbHost.style.display = 'none';
      if (catHost) catHost.style.display = 'flex';
      mountCatalogView();
    }

    updateHeaderSubtitle();
    saveSnapshot();
  }

  const onSourcesUpdated = () => {
    if (destroyed) return;
    if (workbenchCtrl) workbenchCtrl.refreshCatalog();
    if (activeSubMode === 'catalog') mountCatalogView();
    updateHeaderSubtitle();
  };

  const unsubSources = eventBus.on(EVENTS.SOURCES_UPDATED, onSourcesUpdated);

  const onKeyDown = (ev) => {
    if (ev.key !== 'Escape') return;
    if (docked) {
      if (activeSubMode === 'catalog') {
        switchSubMode('workbench');
      }
      return;
    }
    closeModal();
  };

  function closeModal() {
    if (destroyed) return;
    destroyed = true;
    closeFeatureHelpPopup();
    saveSnapshot();
    destroyCatalogView();
    if (workbenchCtrl) {
      try { workbenchCtrl.destroy(); } catch (err) { /* noop */ }
      workbenchCtrl = null;
    }
    if (typeof unsubSources === 'function') unsubSources();
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
    if (activeExegesisClose === closeModal) activeExegesisClose = null;
  }

  activeExegesisClose = closeModal;
  window.addEventListener('keydown', onKeyDown);

  overlay.querySelector('#exg-btn-close')?.addEventListener('click', closeModal);

  overlay.querySelectorAll('[data-exg-submode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-exg-submode') || 'workbench';
      if (next === activeSubMode) {
        openFeatureHelpPopup(next === 'catalog' ? 'exegesis_catalog' : 'exegesis_workbench');
        return;
      }
      switchSubMode(next);
    });
  });

  // Inicialização do submodo escolhido
  switchSubMode(activeSubMode);
}

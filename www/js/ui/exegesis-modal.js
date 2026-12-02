import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import {
  getWorkspaceState,
  patchWorkspaceState
} from '../core/workspace-state.js';
import { renderExegesisCatalogView } from './exegesis-catalog-view.js';
import {
  openFeatureHelpPopup,
  closeFeatureHelpPopup
} from './feature-help-popover.js';
import { renderUiIcon } from './ui-icons.js';

const EXEGESIS_LOCAL_MEM_KEY = 'estudo_biblico_exegesis_mem_v2';

let activeExegesisClose = null;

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
  initialTab = '',
  docked = false,
  restoreMemory = false,
  onOpenBible = null,
  onOpenDictionary = null
} = {}) {
  closeExegesisModal();
  ensureExegesisStyles();

  const savedMem = restoreMemory ? readSavedExegesisState() : null;
  let activeCatalogTab = (initialTab === 'bibles' || initialTab === 'dictionaries')
    ? initialTab
    : (savedMem && (savedMem.catalogTab === 'bibles' || savedMem.catalogTab === 'dictionaries')
        ? savedMem.catalogTab
        : 'dictionaries');

  let catalogCleanup = null;
  let destroyed = false;

  const overlay = document.createElement('div');
  overlay.id = 'exegesis-overlay';
  overlay.className = docked ? 'exg-overlay ws-docked-overlay' : 'exg-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', docked ? 'false' : 'true');
  overlay.setAttribute('aria-label', 'Exegese — Catálogo de Módulos');
  overlay.setAttribute('data-bref-skip', '1');

  overlay.innerHTML = `
    <header class="exg-header">
      <div class="exg-header-left">
        ${!docked ? `
          <button type="button" class="vs-back-btn" id="exg-btn-close" aria-label="Fechar Exegese">
            ${renderUiIcon('chevronLeft', { size: 18 })}
          </button>
        ` : ''}
        <div class="exg-title-wrap">
          <div class="exg-title">Exegese</div>
          <div class="exg-subtitle" id="exg-hdr-sub">Catálogo &amp; Etiquetas</div>
        </div>
      </div>

      <div class="exg-header-right">
        <button
          type="button"
          class="exg-help-pill"
          id="exg-btn-help"
          title="Toque para ver a explicação do Catálogo"
        >Catálogo</button>
      </div>
    </header>

    <div
      id="exg-catalog-host"
      style="flex:1 1 auto;min-height:0;display:flex;flex-direction:column;overflow:hidden;"
    ></div>
  `;

  document.body.appendChild(overlay);

  const subEl = overlay.querySelector('#exg-hdr-sub');
  const catHost = overlay.querySelector('#exg-catalog-host');

  function updateHeaderSubtitle() {
    if (!subEl) return;
    const bCount = store.getBibles().length;
    const dCount = store.getDictionaries().length;
    subEl.textContent = `Catálogo & Etiquetas • ${bCount} Bíblia(s) • ${dCount} Dicionário(s)`;
  }

  function destroyCatalogView() {
    if (typeof catalogCleanup === 'function') {
      try { catalogCleanup(); } catch (err) { /* noop */ }
      catalogCleanup = null;
    }
    if (catHost) catHost.innerHTML = '';
  }

  function handleOpenBible(biblePath) {
    if (!biblePath) return;
    closeModal();
    if (typeof onOpenBible === 'function') {
      onOpenBible(biblePath);
    } else {
      store.setActiveModule(biblePath);
      store.setActiveMode('bible');
    }
  }

  function handleOpenDictionary(dictPath) {
    if (!dictPath) return;
    closeModal();
    if (typeof onOpenDictionary === 'function') {
      onOpenDictionary(dictPath);
    } else {
      store.setActiveDictionary(dictPath);
      store.setActiveMode('dictionary');
    }
  }

  function mountCatalogView() {
    destroyCatalogView();
    if (!catHost) return;
    catalogCleanup = renderExegesisCatalogView(catHost, {
      initialTab: activeCatalogTab,
      onTabChange: (nextTab) => {
        activeCatalogTab = nextTab;
        persistExegesisState({ catalogTab: activeCatalogTab });
      },
      onOpenBible: handleOpenBible,
      onOpenDictionary: handleOpenDictionary
    });
  }

  const onSourcesUpdated = () => {
    if (destroyed) return;
    updateHeaderSubtitle();
    mountCatalogView();
  };

  const unsubSources = eventBus.on(EVENTS.SOURCES_UPDATED, onSourcesUpdated);

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape' && !docked) {
      closeModal();
    }
  };

  function closeModal() {
    if (destroyed) return;
    destroyed = true;
    closeFeatureHelpPopup();
    persistExegesisState({ catalogTab: activeCatalogTab });
    destroyCatalogView();
    if (typeof unsubSources === 'function') unsubSources();
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
    if (activeExegesisClose === closeModal) activeExegesisClose = null;
  }

  activeExegesisClose = closeModal;
  window.addEventListener('keydown', onKeyDown);

  overlay.querySelector('#exg-btn-close')?.addEventListener('click', closeModal);
  overlay.querySelector('#exg-btn-help')?.addEventListener('click', () => {
    openFeatureHelpPopup('exegesis_catalog');
  });

  updateHeaderSubtitle();
  persistExegesisState({ catalogTab: activeCatalogTab });
  mountCatalogView();
}

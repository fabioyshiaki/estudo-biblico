/**
 * Ponte central do Gerenciador de Abas em Segundo Plano, Tecla Voltar do Android
 * e abertura de Bíblia, Comentário, Dicionário e Biblioteca (sem popup,
 * pedido de Fabio em 17/12/2026: clique abre na tela/painel pela regra da
 * divisão — ver global-split-screen.js, getResourceOpenTarget).
 * - Mantém todas as aplicações e painéis internos (Organizador IA, Texto Original,
 *   Configurações, Assistente IA, Referências, etc.) como abas únicas.
 * - Observa automaticamente o fechamento de modais/painéis para remover abas fechadas
 *   sem interferir quando o painel é apenas minimizado para segundo plano.
 */

import { store, getSpecialCommentaryModule } from './store.js';
import { formatReference } from './canon.js';
import { WORKSPACE_META } from '../ui/ui-icons.js';
import {
  initAppTabsManager,
  registerOrActivateTab,
  removeTab,
  updateTabMeta,
  getOpenTabs,
  snapshotOpenTabIds,
  pruneTabsToSnapshot,
  captureActiveTabSnapshot
} from '../ui/app-tabs-manager.js';

// Abertura limpa: o pré-voo visita todas as áreas atrás da imagem de
// abertura e cada visita registra uma aba; ao fim, podam-se as abas que
// ele criou, preservando a área restaurada e tarefas fixas (ver
// app-tabs-manager.js). IDs são únicos no mapa, então não há duplicata
// nem pilha antiga restaurada — a contagem era só o inventário do pré-voo.
export { snapshotOpenTabIds, pruneTabsToSnapshot, captureActiveTabSnapshot };
import {
  getResourceOpenTarget,
  sendResourceToOtherPane,
  isSplitActive,
  setSplitActive,
  isSplitSyncLocked,
  setSplitSyncLocked
} from '../ui/global-split-screen.js';
import {
  getWorkspaceState,
  patchWorkspaceState
} from './workspace-state.js';
import { normalizeDeskSnapshot } from '../formats/study-desks-store.js';
import { VS_TABS } from '../ui/visual-studio-registry.js';
import { closeModal } from '../ui/nav-modal.js';
import { closeMaculaVersePanel } from '../ui/macula-verse-panel.js';
import { closeAiQuickAssistant } from '../ui/ai-quick-assistant.js';
import { closeLibraryAiOrganizerModal } from '../ui/library-ai-organizer.js';

// Referências não é mais painel solto: é aplicação da Exegese
// (18/12/2026), então não tem aba própria para limpar aqui.
const MODAL_ROOT_PANEL_IDS = ['panel:settings', 'panel:shebanq'];

let bridgeHandlers = {
  getCurrentWorkspace: () => 'bible',
  getWorkspaceSubtitle: () => '',
  openWorkspace: () => {},
  closeWorkspace: () => {},
  navigateFullBible: () => {},
  navigateFullCommentary: () => {},
  navigateFullDictionary: () => {},
  navigateFullLibrary: () => {},
  onBeforeOpenResource: () => {},
  showToast: () => {}
};

let observersInstalled = false;

function getWorkspacePreviewEl(ws) {
  if (ws === 'bible' || ws === 'commentary' || ws === 'dictionary') {
    return document.getElementById('reader-scroll');
  }
  if (ws === 'library') {
    return document.querySelector('.lib-overlay');
  }
  if (ws === 'exegesis') {
    return document.getElementById('exegesis-overlay');
  }
  if (ws === 'maps') {
    return document.getElementById('map-viewer-backdrop');
  }
  if (ws === 'photos') {
    return document.getElementById('photo-viewer-backdrop');
  }
  if (ws === 'search') {
    return document.getElementById('ms-search-backdrop');
  }
  if (ws === 'sacrifices') {
    return document.querySelector('.sac-overlay');
  }
  if (ws === 'timeline') {
    return document.querySelector('.ev-overlay');
  }
  if (ws === 'people') {
    return document.querySelector('.pt-overlay');
  }
  if (ws === 'visual_studio') {
    return document.querySelector('.vs-overlay, #visual-studio-overlay');
  }
  if (ws === 'harpa') {
    return document.querySelector('.harpa-overlay, #harpa-overlay');
  }
  if (ws === 'tools') {
    return document.getElementById('tools-workspace-overlay');
  }
  if (ws === 'gemini_ai') {
    return document.querySelector('.ai-overlay, #gemini-studio-overlay');
  }
  return document.getElementById('reader-scroll');
}

function hideElementForTab(el) {
  if (!el || !el.isConnected) return;
  el.setAttribute('data-tab-hidden', '1');
  el.style.display = 'none';
}

function unhideElementForTab(el) {
  if (!el || !el.isConnected) return false;
  if (el.getAttribute('data-tab-hidden') === '1' || el.style.display === 'none') {
    el.removeAttribute('data-tab-hidden');
    el.style.display = '';
  }
  return true;
}

function installDynamicPanelObservers() {
  if (observersInstalled || typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
    return;
  }
  observersInstalled = true;

  const isTabPinned = (id) => getOpenTabs().some((t) => t.id === id && t.pinned);

  const syncSubPanels = () => {
    // Organizador da Biblioteca (Metadados IA / OCR)
    const libAiEl = document.querySelector('.lib-ai-backdrop[aria-label="Organizador da Biblioteca"]');
    if (libAiEl && libAiEl.dataset.tabBound !== '1') {
      libAiEl.dataset.tabBound = '1';
      registerOrActivateTab({
        id: 'panel:lib-ai-organizer',
        kind: 'panel',
        title: 'Organizador da Biblioteca',
        subtitle: 'Metadados IA • OCR & PDFs',
        icon: 'geminiAi',
        activate: true,
        onActivate: () => {
          const cur = document.querySelector('.lib-ai-backdrop[aria-label="Organizador da Biblioteca"]');
          if (cur) unhideElementForTab(cur);
        },
        onClose: ({ keepTab = false } = {}) => {
          const cur = document.querySelector('.lib-ai-backdrop[aria-label="Organizador da Biblioteca"]');
          if (keepTab && cur) {
            hideElementForTab(cur);
          } else {
            closeLibraryAiOrganizerModal();
          }
        },
        getPreviewEl: () => document.querySelector('.lib-ai-backdrop[aria-label="Organizador da Biblioteca"] .lib-ai-sheet')
      });
    } else if (!libAiEl && !isTabPinned('panel:lib-ai-organizer')) {
      removeTab('panel:lib-ai-organizer', { invokeOnClose: false, activatePrevious: false });
    }

    // Organizador de Downloads (EstudoBiblico/Download)
    const inboxEl = document.querySelector('.ibox-backdrop');
    if (inboxEl && inboxEl.dataset.tabBound !== '1') {
      inboxEl.dataset.tabBound = '1';
      registerOrActivateTab({
        id: 'panel:download-inbox',
        kind: 'panel',
        title: 'Organizador de Downloads',
        subtitle: 'EstudoBiblico/Download',
        icon: 'inbox',
        activate: true,
        onActivate: () => {
          const cur = document.querySelector('.ibox-backdrop');
          if (cur) unhideElementForTab(cur);
        },
        onClose: ({ keepTab = false } = {}) => {
          const cur = document.querySelector('.ibox-backdrop');
          if (keepTab && cur) {
            hideElementForTab(cur);
          } else if (cur) {
            cur.querySelector('#ibox-close-btn, .ibox-close-btn, [data-ibox-close]')?.click();
            if (cur.isConnected) cur.remove();
          }
        },
        getPreviewEl: () => document.querySelector('.ibox-backdrop .ibox-sheet') || document.querySelector('.ibox-backdrop')
      });
    } else if (!inboxEl) {
      removeTab('panel:download-inbox', { invokeOnClose: false, activatePrevious: false });
    }

    // Configurações internas da Biblioteca (#lib-dlg-bg, #lib-dup-bg, #lib-health-bg: Backup, Fontes, Grupos, Duplicatas, Saúde da Biblioteca)
    const libDlgEl = document.querySelector('#lib-dlg-bg, #lib-dup-bg, #lib-health-bg');
    if (libDlgEl && libDlgEl.dataset.tabBound !== '1') {
      libDlgEl.dataset.tabBound = '1';
      const titleText =
        libDlgEl.querySelector('.lib-dialog-title, h3')?.textContent?.trim() ||
        'Configuração da Biblioteca';
      registerOrActivateTab({
        id: 'panel:lib-internal-dialog',
        kind: 'panel',
        title: titleText,
        subtitle: 'Configuração interna • Biblioteca',
        icon: 'library',
        activate: true,
        onActivate: () => {
          const cur = document.querySelector('#lib-dlg-bg, #lib-dup-bg, #lib-health-bg');
          if (cur) unhideElementForTab(cur);
        },
        onClose: ({ keepTab = false } = {}) => {
          const cur = document.querySelector('#lib-dlg-bg, #lib-dup-bg, #lib-health-bg');
          if (keepTab && cur) {
            hideElementForTab(cur);
          } else if (cur) {
            const closeBtn = cur.querySelector('.lib-dialog-close, #lib-dlg-close, #lib-dup-close, #lib-health-close');
            if (closeBtn) closeBtn.click();
            else cur.remove();
          }
        },
        getPreviewEl: () => document.querySelector('#lib-dlg-bg .lib-dialog-sheet, #lib-dup-bg .lib-dialog-sheet, #lib-health-bg .lib-dialog-sheet')
      });
    } else if (!libDlgEl) {
      removeTab('panel:lib-internal-dialog', { invokeOnClose: false, activatePrevious: false });
    }

    // Painel Texto Original (MACULA / Bancos Externos)
    const macEl = document.querySelector('#macula-verse-overlay, .mac-backdrop, .mac-overlay');
    if (!macEl) {
      removeTab('panel:macula', { invokeOnClose: false, activatePrevious: false });
    }

    // Assistente Rápido IA
    const aiQuickEl = document.getElementById('ai-quick-overlay');
    if (!aiQuickEl) {
      removeTab('panel:ai-quick', { invokeOnClose: false, activatePrevious: false });
    }
  };

  // 1. Observa #modal-root para limpar abas de Configurações / Referências / Frequência ao fechar
  const modalRoot = document.getElementById('modal-root');
  if (modalRoot) {
    const modalObs = new MutationObserver(() => {
      if (modalRoot.getAttribute('data-tab-hidden') === '1') return;
      if (!modalRoot.classList.contains('is-open')) {
        for (const pid of MODAL_ROOT_PANEL_IDS) {
          removeTab(pid, { invokeOnClose: false, activatePrevious: false });
        }
      }
    });
    modalObs.observe(modalRoot, { attributes: true, attributeFilter: ['class'] });
  }

  // 2. Observa painéis anexados ao body e ao #lib-dialog-host.
  // A12: rajadas de mutação (render de capítulo, listas grandes)
  // viram uma sincronização por quadro, não uma por mutação.
  let syncScheduled = false;
  const scheduleSyncSubPanels = () => {
    if (syncScheduled) return;
    syncScheduled = true;
    const run = () => { syncScheduled = false; syncSubPanels(); };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(run);
    } else {
      setTimeout(run, 16);
    }
  };
  const bodyObs = new MutationObserver(scheduleSyncSubPanels);
  bodyObs.observe(document.body, { childList: true, subtree: true });
}

export function syncWorkspaceTab(ws, { activate = true, subtitle = '' } = {}) {
  const cleanWs = String(ws || 'bible').trim().toLowerCase();
  const meta = WORKSPACE_META[cleanWs] || { label: cleanWs, icon: 'bible' };
  const tabId = `ws:${cleanWs}`;
  const resolvedSub = subtitle || (typeof bridgeHandlers.getWorkspaceSubtitle === 'function'
    ? bridgeHandlers.getWorkspaceSubtitle(cleanWs)
    : '');

  registerOrActivateTab({
    id: tabId,
    kind: 'workspace',
    title: meta.label || 'Go Bible',
    subtitle: resolvedSub,
    icon: meta.icon || 'bible',
    closable: true,
    activate: Boolean(activate),
    onActivate: () => {
      if (typeof bridgeHandlers.openWorkspace === 'function') {
        bridgeHandlers.openWorkspace(cleanWs);
      }
    },
    onClose: ({ keepTab = false } = {}) => {
      if (typeof bridgeHandlers.closeWorkspace === 'function') {
        bridgeHandlers.closeWorkspace(cleanWs, { keepTab });
      }
    },
    getPreviewEl: () => getWorkspacePreviewEl(cleanWs),
    getSubtitle: () => (typeof bridgeHandlers.getWorkspaceSubtitle === 'function'
      ? bridgeHandlers.getWorkspaceSubtitle(cleanWs)
      : resolvedSub)
  });
}

export function refreshWorkspaceTabSubtitle(ws, subtitle = '') {
  const cleanWs = String(ws || '').trim().toLowerCase();
  if (!cleanWs) return;
  const sub = subtitle || (typeof bridgeHandlers.getWorkspaceSubtitle === 'function'
    ? bridgeHandlers.getWorkspaceSubtitle(cleanWs)
    : '');
  updateTabMeta(`ws:${cleanWs}`, { subtitle: sub });
}

export function registerInternalPanelTab({
  id,
  title,
  subtitle = '',
  icon = 'settings',
  getEl = null,
  onReopen = null,
  onDismiss = null
} = {}) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return;

  registerOrActivateTab({
    id: cleanId,
    kind: 'panel',
    title: String(title || 'Painel'),
    subtitle: String(subtitle || ''),
    icon,
    closable: true,
    activate: true,
    onActivate: () => {
      const el = typeof getEl === 'function' ? getEl() : null;
      if (el && el.isConnected) {
        unhideElementForTab(el);
        return;
      }
      if (typeof onReopen === 'function') {
        onReopen();
      }
    },
    onClose: ({ keepTab = false } = {}) => {
      const el = typeof getEl === 'function' ? getEl() : null;
      if (keepTab && el && el.isConnected) {
        hideElementForTab(el);
        return;
      }
      if (typeof onDismiss === 'function') {
        onDismiss();
      }
    },
    getPreviewEl: () => {
      const el = typeof getEl === 'function' ? getEl() : null;
      return (el && el.isConnected) ? el : null;
    },
    getSubtitle: () => String(subtitle || '')
  });
}

export function registerModalRootPanelTab({
  id = 'panel:settings',
  title = 'Configurações',
  subtitle = '',
  icon = 'settings',
  onReopen = null
} = {}) {
  registerInternalPanelTab({
    id,
    title,
    subtitle,
    icon,
    getEl: () => {
      const root = document.getElementById('modal-root');
      return (root && root.classList.contains('is-open') && !root.classList.contains('is-ws-docked'))
        ? root
        : null;
    },
    onReopen,
    onDismiss: () => closeModal()
  });
}

export function registerMaculaPanelTab({ book = 1, chapter = 1, verse = 1, onReopen = null } = {}) {
  registerInternalPanelTab({
    id: 'panel:macula',
    title: 'Texto Original',
    subtitle: formatReference(book, chapter, verse),
    icon: 'exegesis',
    getEl: () => document.querySelector('#macula-verse-overlay, .mac-backdrop, .mac-overlay'),
    onReopen,
    onDismiss: () => closeMaculaVersePanel()
  });
}

export function registerQuickAiPanelTab({ onReopen = null } = {}) {
  registerInternalPanelTab({
    id: 'panel:ai-quick',
    title: 'Assistente IA',
    subtitle: 'Tradução e ajuda rápida',
    icon: 'geminiAi',
    getEl: () => document.getElementById('ai-quick-overlay'),
    onReopen,
    onDismiss: () => closeAiQuickAssistant()
  });
}

// ============================================================================
// ABERTURA DE BÍBLIA / COMENTÁRIO / DICIONÁRIO / BIBLIOTECA (SEM POPUP)
// Regra de Fabio (17/12/2026): sem divisão, abre nela mesma; com divisão,
// clique no painel de cima/esquerda abre no outro painel (sem mexer onde
// clicou) e clique no painel debaixo/direita muda o próprio painel.
// ============================================================================

function routeResourceOpen(kind, payload, openHere) {
  if (getResourceOpenTarget() === 'other' && sendResourceToOtherPane(kind, payload)) {
    return true;
  }
  if (typeof bridgeHandlers.onBeforeOpenResource === 'function') {
    bridgeHandlers.onBeforeOpenResource();
  }
  openHere(payload);
  return true;
}

export function openBibleFromApp(parsed = {}) {
  if (!parsed || !parsed.book) return null;
  const payload = {
    book: Number(parsed.book) || 1,
    chapter: Number(parsed.chapter) || 1,
    verse: Number(parsed.verse) || 1,
    preferredModulePath: parsed.preferredModulePath || parsed.modulePath || ''
  };
  return routeResourceOpen('bible', payload, (target) => {
    if (typeof bridgeHandlers.navigateFullBible === 'function') {
      bridgeHandlers.navigateFullBible(target);
    }
  });
}

export function openCommentaryFromApp(payload = {}) {
  const st = store.getState();
  const target = {
    book: Number(payload.book) || st.book || 1,
    chapter: Number(payload.chapter) || st.chapter || 1,
    verse: Number(payload.verse) || st.verse || 1,
    modulePath: payload.modulePath || '',
    showIntro: Boolean(payload.showIntro),
    scopeKind: payload.scopeKind || (payload.showIntro ? 'bookIntro' : 'verse'),
    fromVerse: Number(payload.fromVerse) || 0,
    toVerse: Number(payload.toVerse) || 0
  };
  return routeResourceOpen('commentary', target, (t) => {
    if (typeof bridgeHandlers.navigateFullCommentary === 'function') {
      bridgeHandlers.navigateFullCommentary(t);
    }
  });
}

export function openDictionaryFromApp(term = '', opts = {}) {
  const target = {
    word: String(term || (opts && opts.word) || '').trim(),
    modulePath: (opts && opts.modulePath) || '',
    moduleHint: (opts && opts.moduleHint) || ''
  };
  if (!target.word) return null;
  return routeResourceOpen('dictionary', target, (t) => {
    if (typeof bridgeHandlers.navigateFullDictionary === 'function') {
      bridgeHandlers.navigateFullDictionary(t);
    }
  });
}

export function openLibraryFromApp(payload = {}) {
  const target = {
    bookPath: String(payload.bookPath || payload.path || ''),
    bookTitle: String(payload.bookTitle || payload.title || ''),
    pageNumber: Number(payload.pageNumber) || 0,
    chapterIndex: Number(payload.chapterIndex) || 0
  };
  return routeResourceOpen('library', target, (t) => {
    if (typeof bridgeHandlers.navigateFullLibrary === 'function') {
      bridgeHandlers.navigateFullLibrary(t);
    }
  });
}

function openResourceHere(kind, payload = {}) {
  // Chegou do outro painel: abre NESTE painel, sem rotear de novo.
  if (typeof bridgeHandlers.onBeforeOpenResource === 'function') {
    bridgeHandlers.onBeforeOpenResource();
  }
  if (kind === 'bible' && typeof bridgeHandlers.navigateFullBible === 'function') {
    bridgeHandlers.navigateFullBible(payload);
  } else if (kind === 'commentary' && typeof bridgeHandlers.navigateFullCommentary === 'function') {
    bridgeHandlers.navigateFullCommentary(payload);
  } else if (kind === 'dictionary' && typeof bridgeHandlers.navigateFullDictionary === 'function') {
    bridgeHandlers.navigateFullDictionary(payload);
  } else if (kind === 'library' && typeof bridgeHandlers.navigateFullLibrary === 'function') {
    bridgeHandlers.navigateFullLibrary(payload);
  }
}


// ============================================================================
// MESAS DE ESTUDO SALVAS (Fase 3, lote F3-10)
// Fotografia da sessão e restauração em 1 toque. Abrir uma mesa NUNCA
// fecha aba/tarefa fixa em segundo plano (OCR, Tradutor, Criador
// MySword): só restaura áreas, passagem, módulos, tela dividida e o
// registro das abas de área guardadas.
// ============================================================================

const EXEGESIS_RESOURCE_LABELS = {
  macula: 'Texto Original', 'fontes-originais': 'Fontes Originais',
  renderizacoes: 'Renderizações', 'frase-discurso': 'Frase e Discurso',
  'construcoes-gramaticais': 'Construções Gramaticais',
  conectivos: 'Conectivos', 'sintaxe-pontuacao': 'Sintaxe e Pontuação',
  'variantes-impacto': 'Variantes e Impacto',
  'historia-leitura': 'História da Leitura',
  'leitor-manuscrito': 'Leitor de Manuscrito',
  'biografia-palavra': 'Biografia da Palavra',
  'perguntas-traducao': 'Perguntas de Tradução',
  'variantes-versoes': 'Variantes e Versões', referencias: 'Referências',
  notes: 'Notas', study: 'Editor de Texto', 'lousa-caneta': 'Lousa Caneta',
  'mural-visual': 'Mural Visual', 'raizes-jogos': 'Raízes e Jogos',
  'tempos-aspecto': 'Tempos e Aspecto', 'at-lxx-nt': 'AT × LXX × NT',
  'perfil-traducao': 'Perfil da Tradução', 'dossie-passagem': 'Dossiê da Passagem'
};

function moduleLabelByPath(path) {
  if (!path) return '';
  const special = getSpecialCommentaryModule(path);
  if (special) return String(special.title || special.abbr || '');
  try {
    const mods = store.getState().modules || [];
    const found = mods.find((m) => m && m.path === path);
    if (!found) return '';
    return String(found.abbr || found.title || found.fileName || '');
  } catch (err) {
    return '';
  }
}

function studyTitleById(studyId) {
  if (!studyId) return '';
  try {
    const raw = window.localStorage.getItem('estudo_biblico_exegesis_studies_rich_v1');
    const list = raw ? JSON.parse(raw) : [];
    const found = (Array.isArray(list) ? list : []).find((d) => d && d.id === studyId);
    return found ? String(found.title || '') : '';
  } catch (err) {
    return '';
  }
}

function readSplitSnapshot() {
  let ratio = 0.5;
  let swapped = false;
  try {
    ratio = Number(window.localStorage.getItem('estudo_biblico_split_ratio_v1')) || 0.5;
    const state = JSON.parse(
      window.localStorage.getItem('estudo_biblico_split_state_v1') || '{}');
    swapped = Boolean(state && state.swapped);
  } catch (err) { /* proporção/lados são preferência opcional */ }
  return {
    active: isSplitActive(), swapped, ratio, syncLocked: isSplitSyncLocked()
  };
}

/** Fotografia atual da sessão para salvar numa mesa. */
export function captureStudyDeskSnapshot() {
  const st = store.getState() || {};
  const activeWorkspace = (typeof bridgeHandlers.getCurrentWorkspace === 'function'
    ? bridgeHandlers.getCurrentWorkspace() : '') || 'bible';
  const exg = getWorkspaceState('exegesis') || {};
  const vs = getWorkspaceState('visual_studio') || {};
  const lib = getWorkspaceState('library') || {};
  const dict = getWorkspaceState('dictionary') || {};
  const openBook = lib.openBook && lib.openBook.path ? lib.openBook : null;
  const vsTab = VS_TABS.find((t) => t.id === vs.tab);
  return normalizeDeskSnapshot({
    activeWorkspace,
    activeWorkspaceLabel: (WORKSPACE_META[activeWorkspace] || {}).label || activeWorkspace,
    bible: {
      path: st.activeModulePath || '',
      label: moduleLabelByPath(st.activeModulePath),
      book: st.book, chapter: st.chapter, verse: st.verse,
      refLabel: formatReference(st.book || 1, st.chapter || 1, st.verse || 1)
    },
    commentary: {
      path: st.activeCommentaryPath || '',
      label: moduleLabelByPath(st.activeCommentaryPath)
    },
    dictionary: {
      path: st.activeDictionaryPath || '',
      label: moduleLabelByPath(st.activeDictionaryPath),
      term: dict.lastWord || ''
    },
    exegesis: {
      activeResource: exg.activeResource || '',
      activeResourceLabel: EXEGESIS_RESOURCE_LABELS[exg.activeResource] || '',
      book: exg.book, chapter: exg.chapter, verse: exg.verse,
      activeNoteId: exg.activeNoteId || '',
      activeStudyId: exg.activeStudyId || '',
      activeStudyTitle: studyTitleById(exg.activeStudyId)
    },
    visualStudio: {
      activeTab: vs.tab || '',
      activeTabLabel: vsTab ? vsTab.label : ''
    },
    library: {
      bookPath: openBook ? openBook.path : '',
      bookTitle: openBook ? (openBook.title || openBook.fileName || '') : '',
      pageOrChapter: openBook
        ? (Number(openBook.currentPage) || Number(openBook.currentChapter) || 0) : 0,
      openBook
    },
    split: readSplitSnapshot(),
    openTabIds: getOpenTabs().map((t) => t.id)
  });
}

/**
 * Restaura a mesa: memória das áreas (Estudo, Estúdio Visual,
 * Biblioteca, Dicionário), tela dividida e a área ativa com a
 * passagem/módulo guardados. Nenhuma aba é fechada.
 */
export function restoreStudyDeskSnapshot(rawSnapshot) {
  const s = normalizeDeskSnapshot(rawSnapshot);

  if (s.exegesis.activeResource || s.exegesis.activeStudyId || s.exegesis.activeNoteId) {
    const patch = {
      activeResource: s.exegesis.activeResource || 'macula',
      book: s.exegesis.book || s.bible.book,
      chapter: s.exegesis.chapter || s.bible.chapter,
      verse: s.exegesis.verse || s.bible.verse,
      activeNoteId: s.exegesis.activeNoteId,
      activeStudyId: s.exegesis.activeStudyId
    };
    patchWorkspaceState('exegesis', patch, { immediate: true });
    try {
      const key = 'estudo_biblico_exegesis_mem_v3';
      const current = JSON.parse(window.localStorage.getItem(key) || '{}');
      window.localStorage.setItem(key, JSON.stringify({ ...current, ...patch }));
    } catch (err) { /* memória da área já foi gravada acima */ }
  }
  if (s.visualStudio.activeTab) {
    patchWorkspaceState('visual_studio', { tab: s.visualStudio.activeTab },
      { immediate: true });
  }
  if (s.library.openBook) {
    patchWorkspaceState('library', { openBook: s.library.openBook },
      { immediate: true });
  }
  if (s.dictionary.term || s.dictionary.path) {
    patchWorkspaceState('dictionary', {
      lastWord: s.dictionary.term, lastModulePath: s.dictionary.path
    }, { immediate: true });
  }

  // Tela dividida: proporção/lados ficam gravados para o próximo
  // arranque; ligado/desligado e o cadeado valem na hora.
  try {
    window.localStorage.setItem('estudo_biblico_split_ratio_v1', String(s.split.ratio));
    window.localStorage.setItem('estudo_biblico_split_state_v1', JSON.stringify({
      active: s.split.active, swapped: s.split.swapped,
      syncLocked: s.split.syncLocked
    }));
  } catch (err) { /* preferência opcional */ }
  setSplitSyncLocked(s.split.syncLocked);
  if (s.split.active !== isSplitActive()) setSplitActive(s.split.active);

  // Abas de área guardadas voltam ao gerenciador (sem fechar nenhuma).
  for (const tabId of s.openTabIds) {
    if (tabId.startsWith('ws:') && tabId !== `ws:${s.activeWorkspace}`) {
      syncWorkspaceTab(tabId.slice(3), { activate: false });
    }
  }

  const ws = s.activeWorkspace;
  if (ws === 'bible' && typeof bridgeHandlers.navigateFullBible === 'function') {
    bridgeHandlers.navigateFullBible({
      book: s.bible.book, chapter: s.bible.chapter, verse: s.bible.verse,
      preferredModulePath: s.bible.path
    });
  } else if (ws === 'commentary'
    && typeof bridgeHandlers.navigateFullCommentary === 'function') {
    bridgeHandlers.navigateFullCommentary({
      book: s.bible.book, chapter: s.bible.chapter, verse: s.bible.verse,
      modulePath: s.commentary.path
    });
  } else if (ws === 'dictionary' && s.dictionary.term
    && typeof bridgeHandlers.navigateFullDictionary === 'function') {
    bridgeHandlers.navigateFullDictionary({
      word: s.dictionary.term, modulePath: s.dictionary.path
    });
  } else if (ws === 'library' && s.library.bookPath
    && typeof bridgeHandlers.navigateFullLibrary === 'function') {
    bridgeHandlers.navigateFullLibrary({
      bookPath: s.library.bookPath,
      bookTitle: s.library.bookTitle,
      pageNumber: s.library.pageOrChapter
    });
  } else if (typeof bridgeHandlers.openWorkspace === 'function') {
    bridgeHandlers.openWorkspace(ws);
  }
  return s;
}

let bridgeInitialized = false;

export function initAppTabsAndResources(handlers = {}) {
  bridgeHandlers = { ...bridgeHandlers, ...(handlers || {}) };

  initAppTabsManager();
  installDynamicPanelObservers();

  // A12: inicializar de novo atualiza os handlers, mas não duplica
  // os ouvintes globais (cada evento abriria a área duas vezes).
  if (bridgeInitialized) return;
  bridgeInitialized = true;

  // Escuta eventos globais para reativação de abas e abertura das 4 áreas
  // (Bíblia, Comentário, Dicionário, Biblioteca) de qualquer tela, sem popup
  window.addEventListener('app:activate-workspace-tab', (ev) => {
    const ws = ev && ev.detail && ev.detail.workspace ? String(ev.detail.workspace) : '';
    if (!ws || ws === bridgeHandlers.getCurrentWorkspace()) return;
    if (typeof bridgeHandlers.openWorkspace === 'function') {
      bridgeHandlers.openWorkspace(ws);
    }
  });

  window.addEventListener('app:open-bible', (ev) => {
    const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : {};
    openBibleFromApp(detail);
  });

  window.addEventListener('app:open-commentary', (ev) => {
    const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : {};
    openCommentaryFromApp(detail);
  });

  window.addEventListener('app:open-dictionary', (ev) => {
    const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : {};
    openDictionaryFromApp(detail.term || detail.word || '', detail);
  });

  window.addEventListener('app:open-library', (ev) => {
    const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : {};
    openLibraryFromApp(detail);
  });

  // Abertura roteada do outro painel da divisão: abre neste painel.
  window.addEventListener('app:open-resource-here', (ev) => {
    const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : {};
    openResourceHere(detail.kind, detail.payload || {});
  });
}

// FIM app-tabs-bridge.js

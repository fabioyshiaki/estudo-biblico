import { nativeBridge } from '../bridge/native-bridge.js';
import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import { appLogger } from '../core/logger.js';
import {
  setActiveWorkspace,
  setWorkspaceScroll,
  patchWorkspaceState,
  flushWorkspaceState
} from '../core/workspace-state.js';
import {
  ROUTING_CATEGORIES,
  getAllRoutingPreferences,
  setRoutingPreference,
  doesDictionaryMatchRoutingCategory,
  getModuleProfile,
  getLanguageMeta,
  getDictProfileMeta
} from '../core/module-capabilities.js';
import {
  APP_MANUAL_SECTIONS,
  searchManualSections
} from '../core/app-manual-content.js';
import {
  resolvePeopleDbPath,
  setPeopleDbPath,
  clearPeopleCache,
  getPeopleDatasetInfo
} from '../formats/people-service.js';
import { getEventsDatasetInfo } from '../formats/events-service.js';
import { getXrefDatasetInfo } from '../formats/xref-service.js';
import { getBiblePlacesStats } from '../formats/map-gazetteer.js';
import {
  getGeoLayersStats,
  getOfflinePackagesStatus,
  clearAllOfflineGeoData
} from '../formats/geo-layers-service.js';
import { getAerialPhotosStats } from '../formats/aerial-photos-service.js';
import {
  isMapReaderAvailable,
  getMapDirectory,
  pickMapDirectory,
  setMapDirectory,
  clearMapServiceCache
} from '../formats/map-service.js';
import {
  FREE_TIER_MODELS,
  getGeminiConfig,
  updateGeminiConfig,
  hasGeminiApiKey,
  getDailyUsageSnapshot
} from '../ai/gemini-config.js';
import { testGeminiConnection } from '../ai/gemini-client.js';
import {
  listSavedAiSessions,
  deleteSavedAiSession
} from '../ai/gemini-orchestrator.js';
import {
  loadUnifiedHistory,
  clearUnifiedHistory
} from './unified-search-config.js';
import { openModalShell } from './nav-modal.js';

const MANUAL_CATEGORIES = Object.freeze([
  'Todas',
  'Navegação',
  'Leitura',
  'Ferramentas',
  'Inteligência Artificial',
  'Sistema'
]);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

function shortFileName(filePath) {
  const raw = String(filePath || '').trim();
  if (!raw) return '';
  const parts = raw.split(/[\\/]/);
  return parts[parts.length - 1] || raw;
}

function formatLogClock(ts) {
  try {
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  } catch (err) {
    return '';
  }
}

function formatVersionBadge(rawVer) {
  const clean = String(rawVer || '').trim();
  if (!clean || clean === '__legacy__') return 'v. anterior';
  if (clean === 'local') return 'v. local';
  return clean.startsWith('v') ? clean : `v${clean}`;
}

function getDictSelectLabel(mod) {
  if (!mod) return '';
  const sortBy = store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
  const base = sortBy === 'title'
    ? (mod.title || mod.abbr || mod.fileName || '')
    : (mod.abbr || mod.title || mod.fileName || '');
  const prof = getModuleProfile(mod);
  const metaBits = [];
  if (prof && prof.language) metaBits.push(getLanguageMeta(prof.language).shortLabel);
  if (prof && prof.profile) metaBits.push(getDictProfileMeta(prof.profile).label);
  return metaBits.length ? `${base} (${metaBits.join(' • ')})` : base;
}

async function copyTextSafe(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) {
    // Segue para fallback de textarea no WebView
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'readonly');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return Boolean(ok);
  } catch (err) {
    return false;
  }
}

function getKindMeta(kind) {
  if (kind === 'people') {
    return {
      resourceKind: 'people',
      formatId: 'people_db',
      extLabel: 'peopledata.mybible',
      pluralLabel: 'Banco de Pessoas',
      browserTitle: 'Navegador manual (Pessoas e Genealogia — peopledata.mybible)',
      iconChar: '&#128101;'
    };
  }
  if (kind === 'dictionary') {
    return {
      resourceKind: 'dictionary',
      formatId: 'mysword_dct',
      extLabel: '.dct.mybible',
      pluralLabel: 'Dicionário(s)',
      browserTitle: 'Navegador manual (Dicionários MySword .dct.mybible)',
      iconChar: '&#128213;'
    };
  }
  if (kind === 'commentary') {
    return {
      resourceKind: 'commentary',
      formatId: 'mysword_cmt',
      extLabel: '.cmt.mybible',
      pluralLabel: 'Comentário(s)',
      browserTitle: 'Navegador manual (Comentários MySword .cmt.mybible)',
      iconChar: '&#128216;'
    };
  }
  return {
    resourceKind: 'bible',
    formatId: 'mysword_bbl',
    extLabel: '.bbl.mybible',
    pluralLabel: 'Bíblia(s)',
    browserTitle: 'Navegador manual (Bíblias MySword .bbl.mybible)',
    iconChar: '&#128214;'
  };
}

function resolveInitialKind(initialKind) {
  if (
    initialKind === 'people' ||
    initialKind === 'dictionary' ||
    initialKind === 'commentary' ||
    initialKind === 'bible'
  ) {
    return initialKind;
  }
  const activeMode = store.getActiveMode();
  if (activeMode === 'dictionary' || activeMode === 'commentary') {
    return activeMode;
  }
  return 'bible';
}

function normalizeSettingsTab(rawTab) {
  if (rawTab === 'logs' || rawTab === 'system') return 'system';
  if (
    rawTab === 'reading' ||
    rawTab === 'sources' ||
    rawTab === 'priorities' ||
    rawTab === 'gemini' ||
    rawTab === 'data' ||
    rawTab === 'manual'
  ) {
    return rawTab;
  }
  return 'sources';
}

export function openSettingsModal({ initialTab = 'sources', initialKind = null } = {}) {
  let activeTab = normalizeSettingsTab(initialTab);
  let browserKind = resolveInitialKind(initialKind);
  let browserOpen = false;
  let browserRoots = [];
  let browserDir = null;
  let recursiveFlag = false;
  let busy = false;
  let reindexing = false;

  // Estado de Mapas/Fotos dentro da aba Fontes
  let mapDirPath = '';
  let mapDirLoaded = false;

  // Estado da aba IA Gemini
  let showKeyPlain = false;
  let isTestingKey = false;
  let testResultMsg = '';

  // Estado da aba Dados & Offline
  let offlineStatus = null;
  let offlineStatusLoaded = false;
  let clearingOffline = false;

  // Estado da aba Sistema / Logs
  let logFilter = 'all'; // 'all' | 'error' | 'warn'
  let logVersionFilter = 'all';
  let checkingLogs = false;
  let showVersionHistory = false;
  let peopleDbPath = resolvePeopleDbPath();

  // Estado da aba Manual
  let manualQuery = '';
  let manualCategory = 'Todas';
  const manualExpanded = new Set(['topbar_menu', 'bible_reader']);

  const initStats = appLogger.getStats();
  const errLabel = initStats.errors > 0 ? ` (${initStats.errors})` : '';

  const modal = openModalShell({
    title: 'Configurações',
    tabsHtml: `
      <button type="button" class="modal-tab ${activeTab === 'reading' ? 'active' : ''}" data-cfg-tab="reading">Leitura</button>
      <button type="button" class="modal-tab ${activeTab === 'sources' ? 'active' : ''}" data-cfg-tab="sources">Fontes</button>
      <button type="button" class="modal-tab ${activeTab === 'priorities' ? 'active' : ''}" data-cfg-tab="priorities">Prioridades</button>
      <button type="button" class="modal-tab ${activeTab === 'gemini' ? 'active' : ''}" data-cfg-tab="gemini">IA Gemini</button>
      <button type="button" class="modal-tab ${activeTab === 'data' ? 'active' : ''}" data-cfg-tab="data">Dados &amp; Offline</button>
      <button type="button" class="modal-tab ${activeTab === 'system' ? 'active' : ''}" data-cfg-tab="system" id="cfg-tab-system">Sistema${errLabel}</button>
      <button type="button" class="modal-tab ${activeTab === 'manual' ? 'active' : ''}" data-cfg-tab="manual">Manual</button>
    `
  });
  if (!modal || !modal.body) return;

  function isModalOpen() {
    return Boolean(modal && modal.sheet && modal.sheet.isConnected);
  }

  function syncTabs() {
    modal.sheet.querySelectorAll('[data-cfg-tab]').forEach((btn) => {
      const isAct = btn.dataset.cfgTab === activeTab;
      btn.classList.toggle('active', isAct);
      if (isAct && typeof btn.scrollIntoView === 'function') {
        window.requestAnimationFrame(() => {
          btn.scrollIntoView({ behavior: 'auto', inline: 'center', block: 'nearest' });
        });
      }
    });
    const sysTabBtn = modal.sheet.querySelector('#cfg-tab-system');
    if (sysTabBtn) {
      const st = appLogger.getStats();
      sysTabBtn.textContent = st.errors > 0 ? `Sistema (${st.errors})` : 'Sistema';
    }
  }

  async function ensureMapDirLoaded() {
    if (mapDirLoaded || !isMapReaderAvailable()) return;
    mapDirLoaded = true;
    try {
      const info = await getMapDirectory();
      if (!isModalOpen()) return;
      mapDirPath = (info && info.path) || '';
      if (activeTab === 'sources' && !browserOpen) {
        renderSourcesTab();
      }
    } catch (err) {
      mapDirPath = '';
    }
  }

  async function ensureOfflineStatusLoaded(force = false) {
    if (offlineStatusLoaded && !force) return;
    offlineStatusLoaded = true;
    try {
      const res = await getOfflinePackagesStatus();
      if (!isModalOpen()) return;
      offlineStatus = res || null;
      if (activeTab === 'data') {
        renderDataTab();
      }
    } catch (err) {
      offlineStatus = null;
    }
  }

  async function openBrowserAt(path, forcedKind = null) {
    if (forcedKind) {
      browserKind = forcedKind;
    }
    const meta = getKindMeta(browserKind);
    busy = true;
    renderCurrentTab();
    try {
      if (!browserRoots.length) {
        const resRoots = await nativeBridge.getStorageRoots();
        browserRoots = Array.isArray(resRoots && resRoots.roots) ? resRoots.roots : [];
      }
      const targetPath = path || (browserRoots[0] && browserRoots[0].path) || '/storage/emulated/0';
      if (browserKind === 'people' && typeof nativeBridge.listPeopleDirectory === 'function') {
        browserDir = await nativeBridge.listPeopleDirectory(targetPath);
      } else {
        browserDir = await nativeBridge.listDirectory(targetPath, meta.formatId);
      }
      browserOpen = true;
    } catch (err) {
      eventBus.emit(EVENTS.TOAST, err.message || 'Não foi possível abrir a pasta.');
    } finally {
      busy = false;
      if (isModalOpen()) renderCurrentTab();
    }
  }

  async function authorizeSource(path, mode) {
    const meta = getKindMeta(browserKind);
    busy = true;
    renderCurrentTab();
    try {
      if (browserKind === 'people') {
        const res = await nativeBridge.setPeopleDb(path);
        const finalPath = (res && res.path) || path;
        peopleDbPath = finalPath;
        setPeopleDbPath(finalPath);
        clearPeopleCache();
        eventBus.emit(EVENTS.SOURCES_UPDATED);

        const pCount = Number(res && res.peopleCount) || 0;
        const tCount = Number(res && res.treesCount) || 0;
        const statsMsg = pCount > 0 ? ` (${pCount} pessoas • ${tCount} árvores)` : '';
        eventBus.emit(EVENTS.TOAST, `Banco de pessoas ativado em modo somente leitura${statsMsg}.`);
        browserOpen = false;
        return;
      }

      const res = await nativeBridge.addSource({
        path,
        mode,
        recursive: mode === 'folder' ? recursiveFlag : false,
        resourceKind: meta.resourceKind,
        formatId: meta.formatId
      });
      store.clearStructureCache();
      store.setSourcesAndModules(res.sources, res.modules);
      const count = Number(res.addedCount) || 0;
      eventBus.emit(EVENTS.TOAST, count > 0
        ? `${count} ${meta.pluralLabel} autorizado(s) em modo somente leitura.`
        : `Fonte salva, mas nenhum ${meta.extLabel} válido foi encontrado nela.`);
      browserOpen = false;
    } catch (err) {
      eventBus.emit(EVENTS.TOAST, err.message || 'Falha ao adicionar fonte.');
    } finally {
      busy = false;
      if (isModalOpen()) renderCurrentTab();
    }
  }

  // ==========================================================================
  // ABA 1: LEITURA
  // ==========================================================================
  function renderReadingTab() {
    const prefs = store.getPrefs();
    const sortBy = prefs.bibleSortBy === 'title' ? 'title' : 'abbr';
    const curLineHeight = Number(prefs.lineHeight) || 1.72;
    const showLemma = prefs.showLemma !== false;
    const showTranslit = prefs.showTranslit !== false;
    const showGloss = prefs.showGloss !== false;
    const showLexCodes = prefs.showLexCodes !== false;
    const showFootnotes = prefs.showFootnotes !== false;
    const showBookIntro = prefs.showBookIntro !== false;
    const showVerseBadges = prefs.showVerseBadges !== false;

    const themes = [
      { id: 'paper', label: 'Papel' },
      { id: 'light', label: 'Claro' },
      { id: 'sepia', label: 'Sépia' },
      { id: 'dark', label: 'Noturno' }
    ];

    const lineHeights = [
      { val: 1.55, label: 'Compacto' },
      { val: 1.72, label: 'Confortável' },
      { val: 1.95, label: 'Amplo' }
    ];

    const isLhSelected = (v) => Math.abs(curLineHeight - v) < 0.08;

    modal.body.innerHTML = `
      <div class="settings-card">
        <div class="row-title">Tema de leitura</div>
        <div class="theme-grid">
          ${themes.map((t) => `
            <button type="button" class="theme-chip ${prefs.theme === t.id ? 'active' : ''}" data-set-theme="${t.id}">
              ${t.label}
            </button>
          `).join('')}
        </div>
      </div>

      <div class="settings-card">
        <div class="section-label">Tipografia e proporção</div>
        <div class="setting-row">
          <span>Tamanho da fonte (${prefs.fontSize}px)</span>
          <div class="browser-actions" style="margin: 0;">
            <button type="button" class="secondary-btn" id="btn-font-dec">A-</button>
            <button type="button" class="secondary-btn" id="btn-font-inc">A+</button>
          </div>
        </div>
        <div class="setting-row">
          <span>Família da fonte</span>
          <div class="browser-actions" style="margin: 0;">
            <button type="button" class="${prefs.fontFamily === 'serif' ? 'primary-btn' : 'secondary-btn'}" data-set-font="serif">Serifa</button>
            <button type="button" class="${prefs.fontFamily === 'sans' ? 'primary-btn' : 'secondary-btn'}" data-set-font="sans">Sem serifa</button>
          </div>
        </div>
        <div class="setting-row">
          <span>Espaçamento entre linhas</span>
          <div class="browser-actions" style="margin: 0;">
            ${lineHeights.map((lh) => `
              <button type="button" class="${isLhSelected(lh.val) ? 'primary-btn' : 'secondary-btn'}" data-set-lh="${lh.val}">
                ${lh.label}
              </button>
            `).join('')}
          </div>
        </div>
        <div class="setting-row">
          <label for="chk-justify">Texto justificado</label>
          <input type="checkbox" id="chk-justify" ${prefs.justifyText ? 'checked' : ''} />
        </div>
      </div>

      <div class="settings-card">
        <div class="section-label">Informações nas palavras (empilhadas abaixo)</div>
        <div class="setting-row">
          <label for="chk-strongs">Códigos Strong</label>
          <input type="checkbox" id="chk-strongs" ${prefs.showStrongs ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <label for="chk-morph">Morfologia</label>
          <input type="checkbox" id="chk-morph" ${prefs.showMorph ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <label for="chk-lemma">Lema / Raiz</label>
          <input type="checkbox" id="chk-lemma" ${showLemma ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <label for="chk-translit">Transliteração / Fonética</label>
          <input type="checkbox" id="chk-translit" ${showTranslit ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <label for="chk-gloss">Tradução / Glosa</label>
          <input type="checkbox" id="chk-gloss" ${showGloss ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <label for="chk-lex-codes">Outros códigos (LN, BDB, TWOT, GK, Freq.)</label>
          <input type="checkbox" id="chk-lex-codes" ${showLexCodes ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <label for="chk-footnotes">Notas de rodapé</label>
          <input type="checkbox" id="chk-footnotes" ${showFootnotes ? 'checked' : ''} />
        </div>
      </div>

      <div class="settings-card">
        <div class="section-label">Estudo e exibição do texto</div>
        <div class="setting-row">
          <span>Organizar módulos por</span>
          <div class="browser-actions" style="margin: 0;">
            <button type="button" class="${sortBy === 'abbr' ? 'primary-btn' : 'secondary-btn'}" data-set-bible-sort="abbr">Abreviação</button>
            <button type="button" class="${sortBy === 'title' ? 'primary-btn' : 'secondary-btn'}" data-set-bible-sort="title">Descrição</button>
          </div>
        </div>
        <div class="setting-row">
          <label for="chk-book-intro">Exibir Ficha Introdutória do Livro no cap. 1</label>
          <input type="checkbox" id="chk-book-intro" ${showBookIntro ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <label for="chk-verse-badges">Exibir selos no final do versículo (Ref., Mapa, Pessoas, Eventos)</label>
          <input type="checkbox" id="chk-verse-badges" ${showVerseBadges ? 'checked' : ''} />
        </div>
      </div>
    `;

    modal.body.querySelectorAll('[data-set-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.updatePrefs({ theme: btn.dataset.setTheme });
        renderReadingTab();
      });
    });

    modal.body.querySelectorAll('[data-set-bible-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.updatePrefs({ bibleSortBy: btn.dataset.setBibleSort });
        renderReadingTab();
      });
    });

    modal.body.querySelector('#btn-font-dec')?.addEventListener('click', () => {
      store.updatePrefs({ fontSize: Math.max(14, prefs.fontSize - 1) });
      renderReadingTab();
    });

    modal.body.querySelector('#btn-font-inc')?.addEventListener('click', () => {
      store.updatePrefs({ fontSize: Math.min(32, prefs.fontSize + 1) });
      renderReadingTab();
    });

    modal.body.querySelectorAll('[data-set-font]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.updatePrefs({ fontFamily: btn.dataset.setFont });
        renderReadingTab();
      });
    });

    modal.body.querySelectorAll('[data-set-lh]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextLh = Number(btn.dataset.setLh) || 1.72;
        store.updatePrefs({ lineHeight: nextLh });
        renderReadingTab();
      });
    });

    modal.body.querySelector('#chk-justify')?.addEventListener('change', (ev) => {
      store.updatePrefs({ justifyText: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-strongs')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showStrongs: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-morph')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showMorph: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-lemma')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showLemma: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-translit')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showTranslit: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-gloss')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showGloss: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-lex-codes')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showLexCodes: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-footnotes')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showFootnotes: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-book-intro')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showBookIntro: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-verse-badges')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showVerseBadges: Boolean(ev.target.checked) });
    });
  }

  // ==========================================================================
  // ABA 2: FONTES (Bíblias, Comentários, Dicionários, Pessoas, Mapas/Fotos)
  // ==========================================================================
  function renderSourcesTab() {
    ensureMapDirLoaded();

    const state = store.getState();
    const isNative = nativeBridge.isNative();
    const meta = getKindMeta(browserKind);
    const isPeopleBrowser = browserKind === 'people';
    const parts = [];

    if (isNative && !state.hasStoragePermission) {
      parts.push(`
        <div class="settings-card">
          <div class="row-title">Permissão de acesso aos arquivos</div>
          <p class="row-sub" style="margin: 6px 0 12px;">
            Necessária apenas para abrir suas Bíblias, Comentários, Dicionários, Mapas e banco de Pessoas diretamente em modo somente leitura, sem duplicar arquivos.
          </p>
          <div class="browser-actions">
            <button type="button" class="primary-btn" id="btn-req-perm">Conceder permissão</button>
            <button type="button" class="secondary-btn" id="btn-recheck-perm">Verificar agora</button>
          </div>
        </div>
      `);
    }

    parts.push(`
      <div class="settings-card">
        <div class="row-title">Fontes autorizadas (Lista Branca)</div>
        <p class="row-sub" style="margin: 4px 0 12px;">
          O aplicativo lê apenas arquivos e pastas listados abaixo. Nenhum arquivo original é alterado.
        </p>
        <div class="browser-actions">
          <button type="button" class="${browserOpen && browserKind === 'bible' ? 'primary-btn' : 'secondary-btn'}" id="btn-browse-bibles" ${busy ? 'disabled' : ''}>
            + Bíblias (.bbl)
          </button>
          <button type="button" class="${browserOpen && browserKind === 'commentary' ? 'primary-btn' : 'secondary-btn'}" id="btn-browse-cmts" ${busy ? 'disabled' : ''}>
            + Comentários (.cmt)
          </button>
          <button type="button" class="${browserOpen && browserKind === 'dictionary' ? 'primary-btn' : 'secondary-btn'}" id="btn-browse-dicts" ${busy ? 'disabled' : ''}>
            + Dicionários (.dct)
          </button>
          <button type="button" class="${browserOpen && browserKind === 'people' ? 'primary-btn' : 'secondary-btn'}" id="btn-browse-people" ${busy ? 'disabled' : ''}>
            + Pessoas (peopledata)
          </button>
          ${browserOpen ? `<button type="button" class="secondary-btn" id="btn-close-browser" ${busy ? 'disabled' : ''}>Fechar</button>` : ''}
          ${state.sources.length ? `<button type="button" class="secondary-btn" id="btn-refresh-sources" ${busy ? 'disabled' : ''}>Reverificar</button>` : ''}
          ${isNative ? `<button type="button" class="secondary-btn" id="btn-reindex-search" ${reindexing ? 'disabled' : ''}>${reindexing ? 'Reindexando...' : 'Reindexar busca'}</button>` : ''}
        </div>
      </div>
    `);

    if (browserOpen) {
      const rootBtns = browserRoots.map((r) => `
        <button type="button" class="secondary-btn" data-root-path="${escapeHtml(r.path)}">
          ${escapeHtml(r.name)}
        </button>
      `).join('');

      const dirsHtml = (browserDir && browserDir.directories || []).map((d) => `
        <button type="button" class="browser-item" data-open-dir="${escapeHtml(d.path)}">
          <span class="row-main">
            <span class="row-title">&#128193; ${escapeHtml(d.name)}</span>
          </span>
          <span class="row-sub">Abrir &rsaquo;</span>
        </button>
      `).join('');

      const filesHtml = (browserDir && browserDir.files || []).map((f) => `
        <div class="browser-item">
          <div class="row-main">
            <div class="row-title">${meta.iconChar} ${escapeHtml(f.name)}</div>
            <div class="row-sub">${formatBytes(f.sizeBytes)} • Somente leitura</div>
          </div>
          <button type="button" class="primary-btn" data-add-file="${escapeHtml(f.path)}" ${busy ? 'disabled' : ''}>
            ${isPeopleBrowser ? 'Selecionar' : 'Adicionar'}
          </button>
        </div>
      `).join('');

      const curPath = (browserDir && browserDir.currentPath) || '';
      const parentPath = (browserDir && browserDir.parentPath) || '';

      parts.push(`
        <div class="settings-card">
          <div class="section-label">${escapeHtml(meta.browserTitle)}</div>
          <div class="browser-roots">${rootBtns}</div>
          <div class="browser-path">${escapeHtml(curPath)}</div>
          ${!isPeopleBrowser ? `
            <label class="browser-check">
              <input type="checkbox" id="chk-recursive" ${recursiveFlag ? 'checked' : ''} />
              <span>Incluir subpastas ao autorizar a pasta inteira</span>
            </label>
          ` : ''}
          <div class="browser-actions">
            ${parentPath && parentPath !== curPath ? `<button type="button" class="secondary-btn" id="btn-dir-up">&uarr; Subir pasta</button>` : ''}
            ${!isPeopleBrowser ? `
              <button type="button" class="primary-btn" id="btn-add-folder" ${busy ? 'disabled' : ''}>
                Autorizar esta pasta
              </button>
            ` : ''}
          </div>
          ${busy ? '<p class="row-sub">Carregando...</p>' : ''}
          <div class="browser-list">
            ${dirsHtml}
            ${filesHtml}
            ${!dirsHtml && !filesHtml && !busy ? `<p class="row-sub">Nenhuma subpasta ou arquivo ${escapeHtml(meta.extLabel)} neste diretório.</p>` : ''}
          </div>
        </div>
      `);
    }

    if (isMapReaderAvailable()) {
      parts.push(`
        <div class="settings-card">
          <div class="row-title">Pasta de Mapas e Fotos (.bok.mybible)</div>
          <p class="row-sub" style="margin: 4px 0 10px;">
            Usada por Mapas e Atlas e pelas coleções locais de Fotos e Ilustrações.
          </p>
          <div class="browser-path">${escapeHtml(mapDirPath || 'Nenhuma pasta configurada')}</div>
          <div class="browser-actions">
            <button type="button" class="primary-btn" id="btn-cfg-pick-map-dir">Escolher pasta (Android)</button>
          </div>
          <form id="cfg-map-dir-form" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <input
              type="text"
              class="map-text-input"
              id="cfg-map-dir-input"
              value="${escapeHtml(mapDirPath)}"
              placeholder="/storage/emulated/0/mysword/books"
              autocomplete="off"
              spellcheck="false"
              style="flex:1;min-width:190px;"
            />
            <button type="submit" class="secondary-btn">Salvar caminho</button>
          </form>
        </div>
      `);
    }

    if (peopleDbPath) {
      parts.push(`
        <div class="section-label">Pessoas e Genealogia</div>
        <div class="source-list" style="margin-bottom: 12px;">
          <div class="source-card">
            <div class="row-main">
              <div class="row-title">${escapeHtml(shortFileName(peopleDbPath))}</div>
              <div class="row-sub">Arquivo único • Marca pessoas no final dos versículos e exibe árvore genealógica</div>
              <div class="row-file">${escapeHtml(peopleDbPath)}</div>
            </div>
            <button type="button" class="danger-btn" id="btn-remove-people-db" ${busy ? 'disabled' : ''}>
              Remover
            </button>
          </div>
        </div>
      `);
    }

    if (state.sources.length) {
      const listHtml = state.sources.map((s) => {
        const unitLabel = s.resourceKind === 'dictionary'
          ? 'Dicionário(s)'
          : (s.resourceKind === 'commentary'
            ? 'Comentário(s)'
            : (s.resourceKind === 'mixed' ? 'Módulo(s)' : 'Bíblia(s)'));
        return `
          <div class="source-card">
            <div class="row-main">
              <div class="row-title">${escapeHtml(s.label)}</div>
              <div class="row-sub">
                ${s.sourceMode === 'folder' ? (s.recursive ? 'Pasta (+ subpastas)' : 'Pasta única') : 'Arquivo único'}
                • ${s.moduleCount} ${unitLabel}
              </div>
              <div class="row-file">${escapeHtml(s.path)}</div>
            </div>
            <button type="button" class="danger-btn" data-remove-source="${s.id}" ${busy ? 'disabled' : ''}>
              Remover
            </button>
          </div>
        `;
      }).join('');
      parts.push(`<div class="section-label">Fontes ativas (${state.sources.length})</div><div class="source-list">${listHtml}</div>`);
    } else if (!peopleDbPath) {
      parts.push('<p class="row-sub">Nenhuma fonte adicionada ainda.</p>');
    }

    modal.body.innerHTML = parts.join('');
    bindSourcesEvents();
  }

  function bindSourcesEvents() {
    modal.body.querySelector('#btn-req-perm')?.addEventListener('click', async () => {
      await nativeBridge.requestStoragePermission();
      eventBus.emit(EVENTS.TOAST, 'Ative a permissão nas configurações do Android e volte ao app.');
    });

    modal.body.querySelector('#btn-recheck-perm')?.addEventListener('click', async () => {
      const res = await nativeBridge.checkStoragePermission();
      store.setPermission(Boolean(res && res.granted));
      eventBus.emit(EVENTS.TOAST, res && res.granted ? 'Permissão confirmada.' : 'Permissão ainda não concedida.');
      renderSourcesTab();
    });

    modal.body.querySelector('#btn-browse-bibles')?.addEventListener('click', () => {
      openBrowserAt(browserDir ? browserDir.currentPath : '', 'bible');
    });

    modal.body.querySelector('#btn-browse-cmts')?.addEventListener('click', () => {
      openBrowserAt(browserDir ? browserDir.currentPath : '', 'commentary');
    });

    modal.body.querySelector('#btn-browse-dicts')?.addEventListener('click', () => {
      openBrowserAt(browserDir ? browserDir.currentPath : '', 'dictionary');
    });

    modal.body.querySelector('#btn-browse-people')?.addEventListener('click', () => {
      openBrowserAt(browserDir ? browserDir.currentPath : '', 'people');
    });

    modal.body.querySelector('#btn-close-browser')?.addEventListener('click', () => {
      browserOpen = false;
      renderSourcesTab();
    });

    modal.body.querySelector('#btn-reindex-search')?.addEventListener('click', async () => {
      if (reindexing) return;
      reindexing = true;
      renderSourcesTab();
      try {
        const tasks = [];
        if (typeof nativeBridge.syncCommentaryIndex === 'function') {
          tasks.push(nativeBridge.syncCommentaryIndex().catch(() => {}));
        }
        if (typeof nativeBridge.syncDictionaryIndex === 'function') {
          tasks.push(nativeBridge.syncDictionaryIndex().catch(() => {}));
        }
        await Promise.all(tasks);
        eventBus.emit(EVENTS.TOAST, 'Reindexação de busca rápida iniciada em segundo plano.');
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Falha ao reindexar busca.');
      } finally {
        reindexing = false;
        if (isModalOpen() && activeTab === 'sources') renderSourcesTab();
      }
    });

    modal.body.querySelector('#btn-cfg-pick-map-dir')?.addEventListener('click', async () => {
      try {
        const res = await pickMapDirectory();
        if (res && res.path) {
          mapDirPath = res.path;
          clearMapServiceCache();
          eventBus.emit(EVENTS.TOAST, `Pasta de mapas e fotos definida: ${mapDirPath}`);
          if (isModalOpen() && activeTab === 'sources') renderSourcesTab();
        }
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Seleção de pasta cancelada.');
      }
    });

    modal.body.querySelector('#cfg-map-dir-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const inp = modal.body.querySelector('#cfg-map-dir-input');
      const nextPath = inp ? inp.value.trim() : '';
      if (!nextPath) return;
      try {
        const res = await setMapDirectory(nextPath);
        mapDirPath = (res && res.path) || nextPath;
        clearMapServiceCache();
        eventBus.emit(EVENTS.TOAST, 'Pasta de mapas e fotos atualizada.');
        if (isModalOpen() && activeTab === 'sources') renderSourcesTab();
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Caminho inválido.');
      }
    });

    modal.body.querySelector('#btn-remove-people-db')?.addEventListener('click', async () => {
      busy = true;
      renderSourcesTab();
      try {
        if (typeof nativeBridge.setPeopleDb === 'function') {
          await nativeBridge.setPeopleDb('');
        }
        peopleDbPath = '';
        setPeopleDbPath('');
        clearPeopleCache();
        eventBus.emit(EVENTS.SOURCES_UPDATED);
        eventBus.emit(EVENTS.TOAST, 'Banco de pessoas removido da lista (arquivo original preservado).');
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, err.message || 'Erro ao remover banco de pessoas.');
      } finally {
        busy = false;
        if (isModalOpen()) renderSourcesTab();
      }
    });

    modal.body.querySelector('#btn-refresh-sources')?.addEventListener('click', async () => {
      busy = true;
      renderSourcesTab();
      try {
        const res = await nativeBridge.refreshSources();
        store.clearStructureCache();
        store.setSourcesAndModules(res.sources, res.modules);
        eventBus.emit(EVENTS.TOAST, 'Fontes autorizadas reverificadas.');
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, err.message || 'Erro ao reverificar fontes.');
      } finally {
        busy = false;
        if (isModalOpen()) renderSourcesTab();
      }
    });

    modal.body.querySelectorAll('[data-root-path]').forEach((btn) => {
      btn.addEventListener('click', () => openBrowserAt(btn.dataset.rootPath));
    });

    modal.body.querySelector('#btn-dir-up')?.addEventListener('click', () => {
      if (browserDir && browserDir.parentPath) openBrowserAt(browserDir.parentPath);
    });

    modal.body.querySelector('#chk-recursive')?.addEventListener('change', (ev) => {
      recursiveFlag = Boolean(ev.target.checked);
    });

    modal.body.querySelector('#btn-add-folder')?.addEventListener('click', () => {
      if (browserDir && browserDir.currentPath) {
        authorizeSource(browserDir.currentPath, 'folder');
      }
    });

    modal.body.querySelectorAll('[data-open-dir]').forEach((btn) => {
      btn.addEventListener('click', () => openBrowserAt(btn.dataset.openDir));
    });

    modal.body.querySelectorAll('[data-add-file]').forEach((btn) => {
      btn.addEventListener('click', () => authorizeSource(btn.dataset.addFile, 'file'));
    });

    modal.body.querySelectorAll('[data-remove-source]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        busy = true;
        renderSourcesTab();
        try {
          const res = await nativeBridge.removeSource(Number(btn.dataset.removeSource));
          store.clearStructureCache();
          store.setSourcesAndModules(res.sources, res.modules);
          eventBus.emit(EVENTS.TOAST, 'Fonte removida da lista (arquivos originais preservados).');
        } catch (err) {
          eventBus.emit(EVENTS.TOAST, err.message || 'Erro ao remover fonte.');
        } finally {
          busy = false;
          if (isModalOpen()) renderSourcesTab();
        }
      });
    });
  }

  // ==========================================================================
  // ABA 3: PRIORIDADES (Principal e Secundário por Tipo de Dicionário)
  // ==========================================================================
  function renderPrioritiesTab() {
    const allDicts = store.getDictionaries();
    if (!allDicts.length) {
      modal.body.innerHTML = `
        <div class="settings-card">
          <div class="row-title">Nenhum dicionário instalado</div>
          <p class="row-sub" style="margin: 6px 0 12px;">
            Adicione arquivos .dct.mybible na aba Fontes para definir os dicionários principais e secundários de cada categoria.
          </p>
          <button type="button" class="primary-btn" id="cfg-prio-go-sources">Ir para Fontes</button>
        </div>
      `;
      modal.body.querySelector('#cfg-prio-go-sources')?.addEventListener('click', () => {
        activeTab = 'sources';
        renderCurrentTab();
      });
      return;
    }

    const prefsMap = getAllRoutingPreferences();
    const configuredCount = ROUTING_CATEGORIES.filter((c) => {
      const p = prefsMap[c.id];
      return Boolean(p && (p.primary || p.secondary));
    }).length;

    const buildDictOptions = (catId, selectedPath, excludePath = '') => {
      const compatible = [];
      const others = [];
      for (const mod of allDicts) {
        if (excludePath && mod.path === excludePath) continue;
        if (doesDictionaryMatchRoutingCategory(mod, catId)) compatible.push(mod);
        else others.push(mod);
      }

      const renderOpt = (m) => (
        `<option value="${escapeHtml(m.path)}"${m.path === selectedPath ? ' selected' : ''}>${escapeHtml(getDictSelectLabel(m))}</option>`
      );

      let html = `<option value=""${!selectedPath ? ' selected' : ''}>Automático (qualquer compatível)</option>`;
      if (compatible.length) {
        html += `<optgroup label="Compatíveis (${compatible.length})">${compatible.map(renderOpt).join('')}</optgroup>`;
      }
      if (others.length) {
        html += `<optgroup label="Outros dicionários (${others.length})">${others.map(renderOpt).join('')}</optgroup>`;
      }
      return html;
    };

    const cardsHtml = ROUTING_CATEGORIES.map((cat) => {
      const rec = prefsMap[cat.id] || { primary: '', secondary: '' };
      return `
        <div class="settings-card">
          <div class="row-title">${escapeHtml(cat.label)}</div>
          <p class="row-sub" style="margin: 3px 0 10px;">${escapeHtml(cat.description)}</p>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;">
            <label style="display:flex;flex-direction:column;gap:4px;">
              <span class="section-label" style="margin:0;">Principal</span>
              <select class="map-select" data-prio-primary="${escapeHtml(cat.id)}" aria-label="Dicionário principal para ${escapeHtml(cat.label)}">
                ${buildDictOptions(cat.id, rec.primary, '')}
              </select>
            </label>
            <label style="display:flex;flex-direction:column;gap:4px;">
              <span class="section-label" style="margin:0;">Secundário</span>
              <select class="map-select" data-prio-secondary="${escapeHtml(cat.id)}" aria-label="Dicionário secundário para ${escapeHtml(cat.label)}">
                ${buildDictOptions(cat.id, rec.secondary, rec.primary)}
              </select>
            </label>
          </div>
        </div>
      `;
    }).join('');

    modal.body.innerHTML = `
      <div class="settings-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div class="row-title">Direcionamento ao clicar na Bíblia</div>
          ${configuredCount > 0 ? `<button type="button" class="danger-btn" id="cfg-prio-clear-all">Limpar (${configuredCount})</button>` : ''}
        </div>
        <p class="row-sub" style="margin: 5px 0 0;">
          Ao tocar em uma palavra ou código na Bíblia, o aplicativo consulta primeiro o <strong>Principal</strong>; não encontrando verbete, tenta o <strong>Secundário</strong>; se ainda não houver, busca automaticamente em qualquer outro dicionário compatível.
        </p>
      </div>
      ${cardsHtml}
    `;

    modal.body.querySelector('#cfg-prio-clear-all')?.addEventListener('click', () => {
      for (const cat of ROUTING_CATEGORIES) {
        setRoutingPreference(cat.id, { primary: '', secondary: '' });
      }
      eventBus.emit(EVENTS.TOAST, 'Prioridades de dicionários restauradas para automático.');
      renderPrioritiesTab();
    });

    modal.body.querySelectorAll('[data-prio-primary]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const catId = sel.getAttribute('data-prio-primary');
        if (!catId) return;
        setRoutingPreference(catId, { primary: sel.value || '' });
        renderPrioritiesTab();
      });
    });

    modal.body.querySelectorAll('[data-prio-secondary]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const catId = sel.getAttribute('data-prio-secondary');
        if (!catId) return;
        setRoutingPreference(catId, { secondary: sel.value || '' });
        renderPrioritiesTab();
      });
    });
  }

  // ==========================================================================
  // ABA 4: IA GEMINI (Chave de API, Teste de Conexão, Consumo e Sessões)
  // ==========================================================================
  function renderGeminiTab() {
    const cfg = getGeminiConfig();
    const usage = getDailyUsageSnapshot();
    const sessions = listSavedAiSessions();
    const hasKey = hasGeminiApiKey();

    modal.body.innerHTML = `
      <div class="settings-card">
        <div class="row-title">Chave de API Gratuita (Google AI Studio)</div>
        <p class="row-sub" style="margin: 5px 0 12px;">
          Gere sua chave gratuita (<strong>Free tier</strong>, sem vincular faturamento) em <strong>aistudio.google.com</strong>. Ela fica armazenada exclusivamente na memória local deste aparelho.
        </p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px;">
          <input
            type="${showKeyPlain ? 'text' : 'password'}"
            class="map-text-input"
            id="cfg-ai-key"
            value="${escapeHtml(cfg.apiKey)}"
            placeholder="Cole aqui sua chave AIza..."
            autocomplete="off"
            spellcheck="false"
            style="flex:1;min-width:200px;"
          />
          <button type="button" class="secondary-btn" id="cfg-ai-toggle-eye">${showKeyPlain ? 'Ocultar' : 'Mostrar'}</button>
        </div>
        <div class="browser-actions" style="margin-bottom:0;">
          <button type="button" class="primary-btn" id="cfg-ai-save">Salvar Chave</button>
          <button type="button" class="secondary-btn" id="cfg-ai-test" ${isTestingKey ? 'disabled' : ''}>${isTestingKey ? 'Testando...' : 'Testar Conexão'}</button>
          ${hasKey ? '<button type="button" class="danger-btn" id="cfg-ai-remove">Remover Chave</button>' : ''}
        </div>
        ${testResultMsg ? `
          <div style="margin-top:10px;font-size:13px;font-weight:600;color:${testResultMsg.startsWith('Erro') ? '#c62828' : 'var(--accent)'};">
            ${escapeHtml(testResultMsg)}
          </div>
        ` : ''}
      </div>

      <div class="settings-card">
        <div class="row-title">Consumo Hoje no Free Tier (${escapeHtml(usage.date)})</div>
        <p class="row-sub" style="margin: 4px 0 10px;">
          Referência local aproximada das requisições enviadas hoje. As preferências de motor e comportamento continuam acessíveis dentro da tela da IA Gemini.
        </p>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px;">
          ${FREE_TIER_MODELS.map((m) => {
            const u = usage.byModel[m.id] || { requests: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
            return `
              <div style="padding:10px 12px;border-radius:var(--v3-radius-card, 10px);border:1px solid var(--border);background:var(--bg-app);font-size:13px;">
                <strong style="color:var(--accent);">${escapeHtml(m.id)}</strong>
                <div style="margin-top:4px;">Requisições: <strong>${u.requests}</strong> (~${m.estDailyLimit}/dia)</div>
                <div class="row-sub">Tokens: ${(u.inputTokens + u.outputTokens).toLocaleString('pt-BR')}${u.cachedTokens ? ` • Cache: ${u.cachedTokens.toLocaleString('pt-BR')}` : ''}</div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="settings-card">
        <div class="setting-row" style="padding:0;">
          <div>
            <div class="row-title">Estudos salvos da IA Gemini</div>
            <div class="row-sub">${sessions.length} conversa(s) salva(s) neste aparelho</div>
          </div>
          <button type="button" class="danger-btn" id="cfg-ai-clear-sessions" ${sessions.length ? '' : 'disabled'}>
            Limpar salvos
          </button>
        </div>
      </div>
    `;

    modal.body.querySelector('#cfg-ai-toggle-eye')?.addEventListener('click', () => {
      const inp = modal.body.querySelector('#cfg-ai-key');
      if (inp) updateGeminiConfig({ apiKey: inp.value });
      showKeyPlain = !showKeyPlain;
      renderGeminiTab();
    });

    modal.body.querySelector('#cfg-ai-save')?.addEventListener('click', () => {
      const inp = modal.body.querySelector('#cfg-ai-key');
      const val = inp ? inp.value.trim() : '';
      updateGeminiConfig({ apiKey: val });
      testResultMsg = val ? 'Chave salva localmente neste aparelho.' : 'Chave removida.';
      eventBus.emit(EVENTS.TOAST, testResultMsg);
      renderGeminiTab();
    });

    modal.body.querySelector('#cfg-ai-remove')?.addEventListener('click', () => {
      updateGeminiConfig({ apiKey: '' });
      testResultMsg = 'Chave removida deste aparelho.';
      eventBus.emit(EVENTS.TOAST, testResultMsg);
      renderGeminiTab();
    });

    modal.body.querySelector('#cfg-ai-test')?.addEventListener('click', async () => {
      const inp = modal.body.querySelector('#cfg-ai-key');
      if (inp) updateGeminiConfig({ apiKey: inp.value.trim() });
      isTestingKey = true;
      testResultMsg = 'Testando conexão gratuita com gemini-3.5-flash-lite...';
      renderGeminiTab();
      try {
        const res = await testGeminiConnection();
        if (!isModalOpen()) return;
        isTestingKey = false;
        testResultMsg = `Conexão OK (${res.modelId}): resposta "${res.reply}".`;
      } catch (err) {
        if (!isModalOpen()) return;
        isTestingKey = false;
        testResultMsg = `Erro: ${(err && err.message) || 'Falha na conexão.'}`;
      }
      if (isModalOpen() && activeTab === 'gemini') renderGeminiTab();
    });

    modal.body.querySelector('#cfg-ai-clear-sessions')?.addEventListener('click', () => {
      const all = listSavedAiSessions();
      for (const s of all) {
        if (s && s.id) deleteSavedAiSession(s.id);
      }
      patchWorkspaceState('gemini_ai', { sessionId: '', view: 'chat', scrollTop: 0 });
      flushWorkspaceState();
      eventBus.emit(EVENTS.TOAST, `${all.length} estudo(s) da IA removido(s).`);
      renderGeminiTab();
    });
  }

  // ==========================================================================
  // ABA 5: DADOS & OFFLINE (Cache de Mapas/Fotos, Históricos, Memória)
  // ==========================================================================
  function renderDataTab() {
    ensureOfflineStatusLoaded(false);

    const histBible = loadUnifiedHistory('bible').length;
    const histCmt = loadUnifiedHistory('commentary').length;
    const histDict = loadUnifiedHistory('dictionary').length;
    const totalHist = histBible + histCmt + histDict;

    let offlineCardHtml = '<p class="row-sub" style="margin:6px 0 0;">Verificando armazenamento offline...</p>';
    if (offlineStatus) {
      if (!offlineStatus.supported) {
        offlineCardHtml = '<p class="row-sub" style="margin:6px 0 0;">Armazenamento IndexedDB indisponível neste ambiente.</p>';
      } else {
        const downloadedPkgs = (offlineStatus.packages || []).filter((p) => p.downloaded).length;
        const customCount = (offlineStatus.customGeoLayers || []).length;
        offlineCardHtml = `
          <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px;">
            <div class="browser-path" style="margin:0;">
              <strong>Total salvo offline:</strong> ${escapeHtml(offlineStatus.formattedTotal || '0 B')}
              • ${downloadedPkgs} pacote(s) GeoJSON
              ${customCount > 0 ? ` • ${customCount} camada(s) importada(s)` : ''}
              ${offlineStatus.cachedMediaCount > 0 ? ` • ${offlineStatus.cachedMediaCount} foto(s) aérea(s) (${escapeHtml(offlineStatus.cachedMediaFormatted)})` : ''}
            </div>
            <div class="browser-actions" style="margin:0;">
              <button type="button" class="secondary-btn" id="cfg-refresh-offline">Atualizar uso</button>
              <button type="button" class="danger-btn" id="cfg-clear-offline" ${offlineStatus.totalBytes > 0 && !clearingOffline ? '' : 'disabled'}>
                ${clearingOffline ? 'Limpando...' : 'Limpar cache offline'}
              </button>
            </div>
          </div>
        `;
      }
    }

    modal.body.innerHTML = `
      <div class="settings-card">
        <div class="row-title">Armazenamento offline (Mapas e Fotos Aéreas)</div>
        <p class="row-sub" style="margin: 4px 0 6px;">
          Reúne pacotes geográficos baixados e pranchas das Fotos Aéreas de 1917–1925 salvas localmente.
        </p>
        ${offlineCardHtml}
      </div>

      <div class="settings-card">
        <div class="row-title">Históricos da Pesquisa Unificada</div>
        <p class="row-sub" style="margin: 4px 0 10px;">
          Termos recentes salvos para sugestão rápida: <strong>${histBible}</strong> em Bíblias • <strong>${histCmt}</strong> em Comentários • <strong>${histDict}</strong> em Dicionários.
        </p>
        <div class="browser-actions" style="margin:0;">
          <button type="button" class="danger-btn" id="cfg-clear-search-hist" ${totalHist > 0 ? '' : 'disabled'}>
            Limpar todos os históricos (${totalHist})
          </button>
        </div>
      </div>

      <div class="settings-card">
        <div class="row-title">Memória de telas e posição de rolagem</div>
        <p class="row-sub" style="margin: 4px 0 10px;">
          Restaura a memória das telas abertas (Exegese, Mapas, Fotos, Linha do Tempo, Personagens, Estúdio Visual, Pesquisa e IA) sem apagar suas fontes, prioridades, favoritos nem chave de API.
        </p>
        <div class="browser-actions" style="margin:0;">
          <button type="button" class="secondary-btn" id="cfg-reset-workspace">Restaurar memória de telas</button>
        </div>
      </div>
    `;

    modal.body.querySelector('#cfg-refresh-offline')?.addEventListener('click', () => {
      ensureOfflineStatusLoaded(true);
    });

    modal.body.querySelector('#cfg-clear-offline')?.addEventListener('click', async () => {
      if (clearingOffline) return;
      clearingOffline = true;
      renderDataTab();
      try {
        await clearAllOfflineGeoData();
        eventBus.emit(EVENTS.TOAST, 'Cache offline de mapas e fotos limpo.');
        await ensureOfflineStatusLoaded(true);
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Erro ao limpar cache offline.');
      } finally {
        clearingOffline = false;
        if (isModalOpen() && activeTab === 'data') renderDataTab();
      }
    });

    modal.body.querySelector('#cfg-clear-search-hist')?.addEventListener('click', () => {
      clearUnifiedHistory('bible');
      clearUnifiedHistory('commentary');
      clearUnifiedHistory('dictionary');
      eventBus.emit(EVENTS.TOAST, 'Históricos de pesquisa limpos.');
      renderDataTab();
    });

    modal.body.querySelector('#cfg-reset-workspace')?.addEventListener('click', () => {
      setActiveWorkspace('bible');
      setWorkspaceScroll('bible', 0);
      setWorkspaceScroll('commentary', 0);
      setWorkspaceScroll('dictionary', 0);
      patchWorkspaceState('maps', { lat: null, lng: null, zoom: null, placeName: '', pinScopeMode: 'verse', viewMode: 'geo', overlayCleared: false, overlayRowid: 0 });
      patchWorkspaceState('photos', { tab: 'local', query: '', plateId: '', entryRowid: 0 });
      patchWorkspaceState('timeline', { mode: 'timeline', eventId: 0, era: 'all', query: '', scrollTop: 0 });
      patchWorkspaceState('people', { mode: 'search', personId: 0, groupIndex: -1, groupCategory: 'all', groupQuery: '', searchQuery: '', selectedGroupIdx: -1, filterGender: '', filterProper: 'all', timelineEra: 'all', scrollTop: 0 });
      patchWorkspaceState('visual_studio', { tab: 'words', scrollTop: 0, sub: {} });
      patchWorkspaceState('gemini_ai', { view: 'chat', scrollTop: 0 });
      patchWorkspaceState('search', { query: '', refineQuery: '', selectedGroupVal: '', scrollTop: 0 });
      patchWorkspaceState('exegesis', { catalogTab: 'dictionaries' });
      flushWorkspaceState();
      eventBus.emit(EVENTS.TOAST, 'Memória de telas restaurada.');
    });
  }

  // ==========================================================================
  // ABA 6: SISTEMA (Bancos Embutidos, Versão e Logs de Diagnóstico)
  // ==========================================================================
  function renderSystemTab() {
    const stats = appLogger.getStats();
    const buildInfo = appLogger.getBuildInfo();
    const versionHistory = appLogger.getVersionHistory();
    const loggedVersions = appLogger.getLoggedVersions();
    const diag = appLogger.getLastDiagnosticResult();

    const peopleInfo = getPeopleDatasetInfo();
    const eventsInfo = getEventsDatasetInfo();
    const xrefInfo = getXrefDatasetInfo();
    const placesInfo = getBiblePlacesStats();
    const geoInfo = getGeoLayersStats();
    const aerialInfo = getAerialPhotosStats();

    if (logVersionFilter !== 'all' && !loggedVersions.includes(logVersionFilter)) {
      logVersionFilter = 'all';
    }

    const items = appLogger.getLogs({ level: logFilter, version: logVersionFilter });

    const levelColor = (lvl) => {
      if (lvl === 'error') return 'var(--text-red-letter, #c62828)';
      if (lvl === 'warn') return '#b26a00';
      return 'var(--accent)';
    };

    const currentVerBadge = formatVersionBadge(buildInfo.version);
    const metaSubBits = [];
    if (buildInfo.buildDate) metaSubBits.push(`Compilado em ${buildInfo.buildDate}`);
    if (buildInfo.commitSha) metaSubBits.push(`#${buildInfo.commitSha}`);

    const currentChangesHtml = Array.isArray(buildInfo.changes) && buildInfo.changes.length
      ? `
        <div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border);">
          <div style="font-size:12px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.03em;margin-bottom:5px;">
            O que mudou nesta versão
          </div>
          <ul style="margin:0;padding-left:18px;font-family:var(--font-ui);font-size:13px;line-height:1.45;color:var(--text-main);">
            ${buildInfo.changes.slice(0, 6).map((ch) => `
              <li style="margin-bottom:3px;">
                ${escapeHtml(ch.message)}
                ${ch.date ? `<span style="color:var(--text-muted);font-size:11.5px;"> (${escapeHtml(ch.date)})</span>` : ''}
              </li>
            `).join('')}
          </ul>
        </div>
      `
      : '<p class="row-sub" style="margin:6px 0 0;">As notas de alteração são gravadas automaticamente em cada compilação no GitHub Actions.</p>';

    const prevVersions = versionHistory.filter((h) => h && h.version && h.version !== buildInfo.version);
    const historyPanelHtml = showVersionHistory && prevVersions.length
      ? `
        <div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:8px;">
          ${prevVersions.map((verItem) => {
            const chList = Array.isArray(verItem.changes) ? verItem.changes.slice(0, 4) : [];
            return `
              <div style="padding:8px 10px;border-radius:var(--v3-radius-ctrl, 8px);border:1px solid var(--border);background:var(--bg-app);">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-family:var(--font-ui);font-size:12.5px;">
                  <strong>${escapeHtml(formatVersionBadge(verItem.version))}</strong>
                  <span style="color:var(--text-muted);font-size:11.5px;">${escapeHtml(verItem.buildDate || (verItem.installedAt ? formatLogClock(verItem.installedAt) : ''))}</span>
                </div>
                ${chList.length ? `
                  <ul style="margin:5px 0 0;padding-left:16px;font-family:var(--font-ui);font-size:12.5px;line-height:1.4;color:var(--text-muted);">
                    ${chList.map((c) => `<li>${escapeHtml(c.message)}</li>`).join('')}
                  </ul>
                ` : '<div style="margin-top:4px;font-size:12px;color:var(--text-muted);">Sem notas detalhadas registradas.</div>'}
              </div>
            `;
          }).join('')}
        </div>
      `
      : '';

    const datasetsSummaryHtml = `
      <div class="settings-card">
        <div class="row-title">Acervo e bancos embutidos</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(195px,1fr));gap:8px;margin-top:10px;">
          <div style="padding:9px 11px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);font-size:13px;">
            <strong>Módulos locais</strong>
            <div class="row-sub">${store.getBibles().length} Bíblia(s) • ${store.getCommentaries().length} Comentário(s) • ${store.getDictionaries().length} Dicionário(s)</div>
          </div>
          <div style="padding:9px 11px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);font-size:13px;">
            <strong>Pessoas &amp; Grupos</strong>
            <div class="row-sub">${peopleInfo.count ? `${peopleInfo.count} pessoas • ${peopleInfo.groupCount || 0} grupos` : 'Carregado sob demanda'}</div>
          </div>
          <div style="padding:9px 11px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);font-size:13px;">
            <strong>Linha do Tempo</strong>
            <div class="row-sub">${eventsInfo.loaded ? `${eventsInfo.count} eventos cronológicos` : 'Carregado sob demanda'}</div>
          </div>
          <div style="padding:9px 11px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);font-size:13px;">
            <strong>Referências Cruzadas</strong>
            <div class="row-sub">${xrefInfo.loaded ? `${xrefInfo.totalLinks} ligações em ${xrefInfo.totalVerses} vers.` : 'Carregado sob demanda'}</div>
          </div>
          <div style="padding:9px 11px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);font-size:13px;">
            <strong>Geografia &amp; Rotas</strong>
            <div class="row-sub">${placesInfo.totalPlaces || 0} locais • ${geoInfo.journeysCount || 0} rotas bíblicas</div>
          </div>
          <div style="padding:9px 11px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);font-size:13px;">
            <strong>Fotos Aéreas 1925</strong>
            <div class="row-sub">${aerialInfo.loaded ? `${aerialInfo.totalPlates} pranchas (Dalman)` : 'Carregado sob demanda'}</div>
          </div>
        </div>
      </div>
    `;

    const versionCardHtml = `
      <div class="settings-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="row-title">Versão instalada</span>
            <span style="display:inline-flex;align-items:center;padding:2px 9px;border-radius:6px;background:var(--accent);color:var(--accent-text);font-family:var(--font-ui);font-size:12px;font-weight:700;">
              ${escapeHtml(currentVerBadge)}
            </span>
          </div>
          ${prevVersions.length ? `
            <button type="button" class="secondary-btn" id="btn-toggle-ver-history">
              ${showVersionHistory ? 'Ocultar histórico' : `Histórico (${prevVersions.length})`}
            </button>
          ` : ''}
        </div>
        ${metaSubBits.length ? `<div class="row-sub" style="margin-top:4px;">${escapeHtml(metaSubBits.join(' • '))}</div>` : ''}
        ${currentChangesHtml}
        ${historyPanelHtml}
      </div>
    `;

    const diagBoxHtml = diag
      ? `
        <div style="margin-top:10px;padding:10px 12px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-family:var(--font-ui);font-size:13px;margin-bottom:6px;">
            <strong>Verificação: ${diag.passedChecks}/${diag.totalChecks} módulos OK</strong>
            <span style="color:var(--text-muted);font-size:12px;">${escapeHtml(formatLogClock(diag.checkedAt))}</span>
          </div>
          <div style="font-family:var(--font-ui);font-size:12.5px;color:var(--text-muted);margin-bottom:6px;">
            ${diag.removedCount > 0
              ? `${diag.removedCount} erro(s) já resolvido(s) foram removidos automaticamente.`
              : (diag.remainingErrors === 0
                ? 'Nenhum erro pendente encontrado.'
                : `${diag.remainingErrors} erro(s) ainda permanecem registrados.`)}
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            ${(diag.checks || []).map((chk) => `
              <span
                style="display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:6px;font-family:var(--font-ui);font-size:12px;font-weight:600;border:1px solid ${chk.ok ? 'rgba(31,122,90,0.35)' : 'rgba(198,40,40,0.38)'};background:${chk.ok ? 'rgba(31,122,90,0.1)' : 'rgba(198,40,40,0.1)'};color:${chk.ok ? '#186349' : '#b71c1c'};"
                title="${escapeHtml(chk.detail || '')}"
              >
                ${chk.ok ? '&#10003;' : '&#10005;'} ${escapeHtml(chk.label)}
              </span>
            `).join('')}
          </div>
        </div>
      `
      : '';

    const versionFilterHtml = loggedVersions.length
      ? `
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px;">
          <span style="font-family:var(--font-ui);font-size:13px;color:var(--text-muted);">Versão do erro:</span>
          <select id="select-log-version" class="map-select" style="width:auto;min-width:150px;">
            <option value="all" ${logVersionFilter === 'all' ? 'selected' : ''}>Todas as versões</option>
            ${loggedVersions.map((v) => `
              <option value="${escapeHtml(v)}" ${logVersionFilter === v ? 'selected' : ''}>${escapeHtml(formatVersionBadge(v))}</option>
            `).join('')}
          </select>
        </div>
      `
      : '';

    const listHtml = items.length
      ? items.map((it) => {
          const itemVer = formatVersionBadge(it.version);
          return `
            <div style="padding:10px 12px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);margin-bottom:8px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:4px;font-family:var(--font-ui);font-size:12px;">
                <span style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <span style="font-weight:700;color:${levelColor(it.level)};">[${escapeHtml(it.level.toUpperCase())}] ${escapeHtml(it.scope)}</span>
                  <span style="padding:1px 7px;border-radius:6px;background:var(--bg-surface);border:1px solid var(--border);color:var(--text-muted);font-size:11px;font-weight:700;">${escapeHtml(itemVer)}</span>
                </span>
                <span style="color:var(--text-muted);">${escapeHtml(formatLogClock(it.ts))}</span>
              </div>
              <div style="font-family:var(--font-ui);font-size:13.5px;font-weight:600;color:var(--text-main);word-break:break-word;">
                ${escapeHtml(it.message)}
              </div>
              ${it.detail ? `<pre style="margin:6px 0 0;padding:8px;border-radius:6px;background:var(--bg-surface);border:1px solid var(--border);font-size:12px;line-height:1.45;white-space:pre-wrap;word-break:break-word;color:var(--text-muted);max-height:220px;overflow:auto;">${escapeHtml(it.detail)}</pre>` : ''}
            </div>
          `;
        }).join('')
      : '<p class="row-sub" style="margin:8px 0;">Nenhum log registrado neste filtro. Quando ocorrer um erro no app, ele aparecerá salvo aqui com a versão correspondente.</p>';

    modal.body.innerHTML = `
      ${versionCardHtml}
      ${datasetsSummaryHtml}

      <div class="settings-card">
        <div class="row-title">Registro de erros e diagnóstico</div>
        <p class="row-sub" style="margin: 4px 0 10px;">
          Salvo automaticamente no dispositivo (${stats.total} registro(s) • ${stats.errors} erro(s) • ${stats.warns} aviso(s)).
        </p>
        <div class="browser-actions" style="margin-bottom:8px;">
          <button type="button" class="primary-btn" id="btn-copy-logs" ${items.length ? '' : 'disabled'}>Copiar logs</button>
          <button type="button" class="secondary-btn" id="btn-refresh-logs" ${checkingLogs ? 'disabled' : ''}>
            ${checkingLogs ? 'Verificando...' : 'Atualizar'}
          </button>
          <button type="button" class="danger-btn" id="btn-clear-logs" ${stats.total && !checkingLogs ? '' : 'disabled'}>Limpar</button>
        </div>
        <div class="browser-actions" style="margin:0;">
          <button type="button" class="${logFilter === 'all' ? 'primary-btn' : 'secondary-btn'}" data-log-filter="all">Todos (${stats.total})</button>
          <button type="button" class="${logFilter === 'error' ? 'primary-btn' : 'secondary-btn'}" data-log-filter="error">Erros (${stats.errors})</button>
          <button type="button" class="${logFilter === 'warn' ? 'primary-btn' : 'secondary-btn'}" data-log-filter="warn">Avisos (${stats.warns})</button>
        </div>
        ${versionFilterHtml}
        ${diagBoxHtml}
      </div>

      <div id="logs-list-box">${listHtml}</div>
    `;

    modal.body.querySelector('#btn-toggle-ver-history')?.addEventListener('click', () => {
      showVersionHistory = !showVersionHistory;
      renderSystemTab();
    });

    modal.body.querySelector('#select-log-version')?.addEventListener('change', (ev) => {
      logVersionFilter = ev.target.value || 'all';
      renderSystemTab();
    });

    modal.body.querySelector('#btn-copy-logs')?.addEventListener('click', async () => {
      const report = appLogger.formatLogsForShare({
        level: logFilter,
        version: logVersionFilter,
        maxItems: 80
      });
      const ok = await copyTextSafe(report);
      if (ok) {
        eventBus.emit(EVENTS.TOAST, 'Logs copiados! Agora é só colar na conversa.');
      } else {
        const box = modal.body.querySelector('#logs-list-box');
        if (box) {
          box.innerHTML =
            '<p class="row-sub" style="margin:0 0 6px;">Selecione e copie o texto abaixo:</p>' +
            `<textarea style="width:100%;min-height:260px;padding:8px;border-radius:8px;border:1px solid var(--border);background:var(--bg-app);color:var(--text-main);font-family:monospace;font-size:12px;" readonly>${escapeHtml(report)}</textarea>`;
        }
      }
    });

    modal.body.querySelector('#btn-refresh-logs')?.addEventListener('click', async () => {
      if (checkingLogs) return;
      checkingLogs = true;
      renderSystemTab();
      try {
        const res = await appLogger.verifyAndPruneResolvedLogs();
        if (res.removedCount > 0) {
          eventBus.emit(
            EVENTS.TOAST,
            `Verificado (${res.passedChecks}/${res.totalChecks} OK): ${res.removedCount} erro(s) já resolvido(s) apagado(s).`
          );
        } else if (res.remainingErrors === 0) {
          eventBus.emit(
            EVENTS.TOAST,
            `Tudo OK (${res.passedChecks}/${res.totalChecks} módulos verificados). Nenhum erro pendente.`
          );
        } else {
          eventBus.emit(
            EVENTS.TOAST,
            `Verificado (${res.passedChecks}/${res.totalChecks} OK): ${res.remainingErrors} erro(s) ainda pendente(s).`
          );
        }
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, err && err.message ? err.message : 'Falha ao verificar logs.');
      } finally {
        checkingLogs = false;
        if (isModalOpen()) {
          syncTabs();
          renderSystemTab();
        }
      }
    });

    modal.body.querySelector('#btn-clear-logs')?.addEventListener('click', () => {
      appLogger.clearLogs();
      logVersionFilter = 'all';
      syncTabs();
      renderSystemTab();
      eventBus.emit(EVENTS.TOAST, 'Logs limpos.');
    });

    modal.body.querySelectorAll('[data-log-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        logFilter = btn.dataset.logFilter || 'all';
        renderSystemTab();
      });
    });
  }

  // ==========================================================================
  // ABA 7: MANUAL COMPLETO (Offline • Blueprint Técnico Oculto fica em app-ai-blueprint.js)
  // ==========================================================================
  function renderManualTab() {
    const totalTopicsAll = APP_MANUAL_SECTIONS.reduce((acc, s) => acc + (s.items ? s.items.length : 0), 0);

    modal.body.innerHTML = `
      <div class="settings-card">
        <div class="row-title">Manual Completo do Aplicativo</div>
        <p class="row-sub" style="margin: 4px 0 10px;">
          Guia ponto a ponto de todas as funcionalidades (${APP_MANUAL_SECTIONS.length} seções • ${totalTopicsAll} tópicos • consulta 100% offline).
        </p>

        <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;">
          <input
            type="search"
            id="cfg-manual-search"
            class="map-text-input"
            value="${escapeHtml(manualQuery)}"
            placeholder="Buscar recurso, aba, botão ou dúvida (ex.: Strong, tradução, mapa, Payne)..."
            autocomplete="off"
            spellcheck="false"
            style="flex:1;min-width:0;"
          />
          <button type="button" class="secondary-btn${manualQuery ? '' : ' hidden'}" id="cfg-manual-clear">Limpar</button>
        </div>

        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;" id="cfg-manual-cats">
          ${MANUAL_CATEGORIES.map((cat) => `
            <button type="button" class="${manualCategory === cat ? 'primary-btn' : 'secondary-btn'}" data-manual-cat="${escapeHtml(cat)}">
              ${escapeHtml(cat)}
            </button>
          `).join('')}
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <span class="row-sub" id="cfg-manual-meta"></span>
          <div style="display:inline-flex;gap:6px;">
            <button type="button" class="secondary-btn" id="cfg-manual-expand-all">Expandir tudo</button>
            <button type="button" class="secondary-btn" id="cfg-manual-collapse-all">Recolher tudo</button>
          </div>
        </div>
      </div>

      <div id="cfg-manual-list"></div>
    `;

    const searchInput = modal.body.querySelector('#cfg-manual-search');
    const clearBtn = modal.body.querySelector('#cfg-manual-clear');
    const metaEl = modal.body.querySelector('#cfg-manual-meta');
    const catsWrap = modal.body.querySelector('#cfg-manual-cats');
    const listBox = modal.body.querySelector('#cfg-manual-list');

    function syncCatButtons() {
      catsWrap?.querySelectorAll('[data-manual-cat]').forEach((btn) => {
        const isAct = btn.getAttribute('data-manual-cat') === manualCategory;
        btn.className = isAct ? 'primary-btn' : 'secondary-btn';
      });
    }

    function renderManualListOnly() {
      const hasQuery = Boolean(manualQuery.trim());
      clearBtn?.classList.toggle('hidden', !manualQuery.length);

      let matched = searchManualSections(manualQuery);
      if (manualCategory !== 'Todas') {
        matched = matched.filter((sec) => sec.category === manualCategory);
      }

      const shownTopics = matched.reduce((acc, s) => acc + (s.items ? s.items.length : 0), 0);
      if (metaEl) {
        metaEl.textContent = hasQuery || manualCategory !== 'Todas'
          ? `Exibindo ${matched.length} seção(ões) • ${shownTopics} tópico(s) encontrado(s)`
          : `${matched.length} seções • ${shownTopics} tópicos detalhados`;
      }

      if (!listBox) return;
      if (!matched.length) {
        listBox.innerHTML = `
          <div class="settings-card">
            <p class="row-sub" style="margin:0;">Nenhum tópico encontrado para "${escapeHtml(manualQuery.trim())}" nesta categoria.</p>
          </div>
        `;
        return;
      }

      listBox.innerHTML = matched.map((sec) => {
        const isOpen = hasQuery || manualExpanded.has(sec.id);
        return `
          <div class="settings-card" style="padding:13px 15px;">
            <button
              type="button"
              data-manual-toggle="${escapeHtml(sec.id)}"
              style="width:100%;display:flex;align-items:flex-start;justify-content:space-between;gap:10px;border:0;background:transparent;padding:0;text-align:left;cursor:pointer;color:var(--text-main);"
            >
              <span style="display:flex;flex-direction:column;gap:4px;min-width:0;flex:1;">
                <span style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                  <span class="row-title">${escapeHtml(sec.title)}</span>
                  <span style="display:inline-flex;align-items:center;padding:2px 7px;border-radius:var(--v3-radius-tag, 6px);background:var(--accent-soft);color:var(--accent);border:1px solid var(--border);font-size:11.5px;font-weight:600;">
                    ${escapeHtml(sec.category)}
                  </span>
                  <span style="font-size:12px;color:var(--text-muted);font-weight:600;">
                    (${sec.items.length})
                  </span>
                </span>
                <span class="row-sub">${escapeHtml(sec.summary)}</span>
              </span>
              <span style="font-size:16px;color:var(--text-muted);line-height:1.2;flex-shrink:0;padding-top:2px;" aria-hidden="true">
                ${isOpen ? '&#9662;' : '&#9656;'}
              </span>
            </button>

            ${isOpen ? `
              <div style="margin-top:11px;padding-top:11px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:8px;">
                ${sec.items.map((item) => `
                  <div style="padding:10px 12px;border-radius:var(--v3-radius-ctrl, 8px);border:1px solid var(--border);background:var(--bg-app);">
                    <div style="font-size:14px;font-weight:700;color:var(--accent);margin-bottom:4px;">
                      ${escapeHtml(item.name)}
                    </div>
                    <div style="font-size:13.8px;line-height:1.52;color:var(--text-main);">
                      ${escapeHtml(item.desc)}
                    </div>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>
        `;
      }).join('');
    }

    searchInput?.addEventListener('input', () => {
      manualQuery = searchInput.value || '';
      renderManualListOnly();
    });

    clearBtn?.addEventListener('click', () => {
      manualQuery = '';
      if (searchInput) {
        searchInput.value = '';
        searchInput.focus();
      }
      renderManualListOnly();
    });

    catsWrap?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-manual-cat]');
      if (!btn) return;
      manualCategory = btn.getAttribute('data-manual-cat') || 'Todas';
      syncCatButtons();
      renderManualListOnly();
    });

    modal.body.querySelector('#cfg-manual-expand-all')?.addEventListener('click', () => {
      for (const sec of APP_MANUAL_SECTIONS) manualExpanded.add(sec.id);
      renderManualListOnly();
    });

    modal.body.querySelector('#cfg-manual-collapse-all')?.addEventListener('click', () => {
      manualExpanded.clear();
      renderManualListOnly();
    });

    listBox?.addEventListener('click', (ev) => {
      const toggleBtn = ev.target.closest('[data-manual-toggle]');
      if (!toggleBtn) return;
      const sid = toggleBtn.getAttribute('data-manual-toggle');
      if (!sid) return;
      if (manualExpanded.has(sid)) manualExpanded.delete(sid);
      else manualExpanded.add(sid);
      renderManualListOnly();
    });

    renderManualListOnly();
  }

  function renderCurrentTab() {
    syncTabs();
    if (activeTab === 'reading') renderReadingTab();
    else if (activeTab === 'sources') renderSourcesTab();
    else if (activeTab === 'priorities') renderPrioritiesTab();
    else if (activeTab === 'gemini') renderGeminiTab();
    else if (activeTab === 'data') renderDataTab();
    else if (activeTab === 'manual') renderManualTab();
    else renderSystemTab();
  }

  modal.sheet.querySelectorAll('[data-cfg-tab]').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      activeTab = tabBtn.dataset.cfgTab;
      renderCurrentTab();
    });
  });

  renderCurrentTab();

  // Sincroniza o caminho nativo salvo em SharedPreferences caso ainda não esteja no cache local
  if (typeof nativeBridge.getPeopleDb === 'function') {
    nativeBridge.getPeopleDb()
      .then((res) => {
        if (!isModalOpen()) return;
        const nativePath = (res && res.exists && res.path) ? String(res.path).trim() : '';
        if (nativePath && nativePath !== peopleDbPath) {
          peopleDbPath = nativePath;
          setPeopleDbPath(nativePath);
          if (activeTab === 'sources' && !browserOpen) {
            renderSourcesTab();
          }
        }
      })
      .catch(() => {});
  }

  if (activeTab === 'sources' && initialKind === 'people') {
    openBrowserAt('', 'people');
  }
}

// FIM sources-modal.js

import { eventBus, EVENTS } from './events.js';
import {
  WIKIPEDIA_DICT_PATH,
  WIKIPEDIA_DICT_MODULE
} from '../formats/wikipedia-service.js';
import {
  DEFAULT_PREFS,
  mergePrefs,
  normalizeMode
} from './store-catalog.js';
import {
  isBlockedDictionaryModule,
  pickDefaultDictionary,
  compareModules,
  dedupeRepeatedModules,
  representativeModulePath,
  moduleIdentitySnapshot,
  findModuleByIdentity,
  applyModuleOverride,
  sourcesSignature,
  createAreaModulesCache
} from './store-module-index.js';
import {
  SPLIT_PANE_NAV_KEY,
  IN_SPLIT_PANE,
  SPLIT_INSTANCE_ID,
  splitSyncChannel,
  broadcastSplitSync
} from './store-split-sync.js';

// API pública de catálogo reexportada (mesmos nomes de sempre).
export {
  READER_THEMES,
  READER_FONTS,
  LINE_SPACING_MAP,
  DEFAULT_VERSE_BADGE_FILTERS,
  DEFAULT_ORIGINAL_BADGE_FILTERS,
  DEFAULT_AREA_CONFIG
} from './store-catalog.js';

const STORAGE_KEY = 'estudo_biblico_v1_state';
// Retrato de identidade dos módulos escolhidos (Fabio, 25/12/2026):
// versão nova substitui a antiga no lugar dela; se o caminho salvo
// sumiu com a antiga, a escolha reaponta para a nova do mesmo
// módulo em vez de cair no padrão.
const ACTIVE_IDENTITY_KEY = 'go_bible_active_module_identity_v1';

function loadActiveIdentities() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(ACTIVE_IDENTITY_KEY) || 'null');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    return {};
  }
}

function saveActiveIdentity(area, mod) {
  const snapshot = moduleIdentitySnapshot(mod);
  if (!snapshot) return;
  try {
    const all = loadActiveIdentities();
    all[area] = snapshot;
    window.localStorage.setItem(ACTIVE_IDENTITY_KEY, JSON.stringify(all));
  } catch (err) { /* retrato é conveniência de escolha */ }
}

// Fonte especial de Comentários (unfoldingWord): módulo .ebapp
// próprio, sem arquivo MySword. É selecionável no seletor de
// comentários como qualquer outro comentário e só aparece quando
// selecionada — nunca anexada abaixo de outro comentário (relato
// do Fabio, 20/12/2026 22:17). Não entra em getCommentaries()
// (lista de arquivos reais: contagens, busca, comparação e
// varreduras por passagem continuam só com MySword); a seleção
// vive em activeCommentaryPath com caminho virtual, como a
// Wikipédia no Dicionário.
//
// A Catena Patrística NÃO é mais fonte especial (Fabio,
// 22/12/2026 às 22:55: "deixa só o catena do módulo mysword"):
// ela é o comentário MySword real CatenaPatristicaPT, listado e
// lido como qualquer comentário instalado. Seleção antiga
// salva no caminho virtual migra para esse comentário em
// setSourcesAndModules().
export const CATENA_LEGACY_VIRTUAL_PATH =
  'virtual://commentary/catena-patristica';

export const SPECIAL_COMMENTARY_MODULES = Object.freeze([
  Object.freeze({
    id: -9102,
    path: 'virtual://commentary/unfoldingword-notas',
    fileName: 'UnfoldingWordNotas.ebapp',
    abbr: 'unfoldingWord',
    title: 'Notas e perguntas unfoldingWord',
    description: 'Notas de tradução e perguntas de compreensão do versículo',
    language: 'pt',
    resourceKind: 'commentary',
    formatId: 'ebapp_special',
    hasStrongs: false,
    isFavorite: false,
    isSpecialCommentary: true,
    specialKind: 'unfoldingword'
  })
]);

export function getSpecialCommentaryModule(modOrPath) {
  if (!modOrPath) return null;
  const path = typeof modOrPath === 'string'
    ? modOrPath.trim()
    : String(modOrPath.path || '').trim();
  if (!path) return null;
  return SPECIAL_COMMENTARY_MODULES.find((m) => m.path === path) || null;
}

export function isSpecialCommentaryModule(modOrPath) {
  return Boolean(getSpecialCommentaryModule(modOrPath));
}

function catenaModuleVersion(fileName) {
  const match = String(fileName || '').match(/_v(\d+(?:\.\d+)*)/i);
  return match ? match[1].split('.').map((n) => Number(n) || 0) : [0];
}

function findCatenaMySwordCommentary(commentaries) {
  const candidates = (commentaries || []).filter((mod) => {
    if (!mod || !mod.path) return false;
    const file = String(mod.fileName || String(mod.path).split('/').pop() || '');
    const abbr = String(mod.abbr || mod.abbreviation || '');
    const title = String(mod.title || '');
    return abbr.toLowerCase() === 'catenapatristicapt'
      || /^comentario[_ ]catena[_ ]patristica.*\.cmt\.mybible$/i.test(file)
      || (/catena/i.test(title) && /patr[ií]stica/i.test(title));
  });
  candidates.sort((a, b) => {
    const va = catenaModuleVersion(a.fileName || a.path);
    const vb = catenaModuleVersion(b.fileName || b.path);
    const len = Math.max(va.length, vb.length);
    for (let i = 0; i < len; i++) {
      const diff = (vb[i] || 0) - (va[i] || 0);
      if (diff) return diff;
    }
    return (Number(b.lastModified) || 0) - (Number(a.lastModified) || 0);
  });
  return candidates[0] || null;
}

function loadPersisted() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    return {};
  }
}


const persisted = loadPersisted();

const areaModulesCache = createAreaModulesCache(() => state.prefs);

// Navegação inicial: no segundo lado, retoma a navegação dele nesta
// sessão (fechar/reabrir a divisão); na primeira abertura, começa onde
// o lado principal está. Configurações vêm sempre do estado compartilhado.
const paneNav = (() => {
  if (!IN_SPLIT_PANE) return null;
  try {
    const raw = window.sessionStorage.getItem(SPLIT_PANE_NAV_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (err) {
    return null;
  }
})();
const initialNav = paneNav || persisted;

const state = {
  hasStoragePermission: false,
  sources: [],
  modules: [],
  moduleOverrides: (persisted.moduleOverrides && typeof persisted.moduleOverrides === 'object')
    ? { ...persisted.moduleOverrides }
    : {},
  activeMode: normalizeMode(initialNav.activeMode),
  activeModulePath: typeof initialNav.activeModulePath === 'string' ? initialNav.activeModulePath : '',
  activeDictionaryPath: typeof initialNav.activeDictionaryPath === 'string' ? initialNav.activeDictionaryPath : '',
  activeCommentaryPath: typeof initialNav.activeCommentaryPath === 'string' ? initialNav.activeCommentaryPath : '',
  book: Number(initialNav.book) > 0 ? Number(initialNav.book) : 1,
  chapter: Number(initialNav.chapter) > 0 ? Number(initialNav.chapter) : 1,
  verse: Number(initialNav.verse) > 0 ? Number(initialNav.verse) : 1,
  prefs: mergePrefs(DEFAULT_PREFS, persisted.prefs || {}),
  booksCache: new Map(),
  chaptersCache: new Map()
};

// Último estado compartilhado conhecido (base do merge fresco):
// ao gravar prefs/overrides, só as chaves mudadas localmente desde
// esta base são aplicadas sobre o disco atual — mudança feita no
// outro painel nesse meio-tempo não é revertida.
let lastSharedSnapshot = {
  prefs: JSON.parse(JSON.stringify(state.prefs)),
  moduleOverrides: JSON.parse(JSON.stringify(state.moduleOverrides))
};



function navigationSnapshot() {
  return {
    activeMode: state.activeMode,
    activeModulePath: state.activeModulePath,
    activeDictionaryPath: state.activeDictionaryPath,
    activeCommentaryPath: state.activeCommentaryPath,
    book: state.book,
    chapter: state.chapter,
    verse: state.verse
  };
}

/**
 * Persistência separada por tipo (lote A1):
 * - persistNavigationOnly(): navegação. No 2.º painel grava SÓ na
 *   sessão dele e nunca toca o estado compartilhado; no painel
 *   principal grava a navegação preservando prefs/overrides frescos
 *   do disco (navegar não reverte configuração feita no outro lado).
 * - persistSharedPrefs(): só quando prefs/overrides mudam de forma
 *   explícita (updatePrefs, overrides, dicionário escolhido). Faz
 *   merge fresco: preserva a navegação do painel principal como
 *   está no disco e grava as prefs/overrides locais.
 * Entrada: estado em memória. Saída: nenhuma. Erro: armazenamento
 * indisponível é ignorado (estado continua em memória), como antes.
 */
function persistNavigationOnly() {
  try {
    if (IN_SPLIT_PANE) {
      try {
        window.sessionStorage.setItem(
          SPLIT_PANE_NAV_KEY,
          JSON.stringify(navigationSnapshot())
        );
      } catch (err) { /* sessão indisponível: navegação só em memória */ }
      return;
    }
    const shared = loadPersisted();
    const payload = {
      ...navigationSnapshot(),
      prefs: (shared.prefs && typeof shared.prefs === 'object') ? shared.prefs : state.prefs,
      moduleOverrides: (shared.moduleOverrides && typeof shared.moduleOverrides === 'object')
        ? shared.moduleOverrides
        : state.moduleOverrides
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (err) {
    // Ignora caso storage esteja indisponível
  }
}

// A12: listas de módulos por área memoizadas por versão de estado.
// getBibles/getDictionaries/getCommentaries filtram, aplicam
// personalizações, agrupam repetidos e ordenam centenas de módulos;
// sem memoização isso rodava a cada chamada (seletores, contagens,
// chrome). A chave junta a versão da lista de módulos, a das
// personalizações e as preferências que afetam ordem/favorito.

function mergeSharedFresh() {
  const shared = loadPersisted();
  const freshPrefs = (shared.prefs && typeof shared.prefs === 'object')
    ? mergePrefs(DEFAULT_PREFS, shared.prefs)
    : null;
  const mergedPrefs = freshPrefs ? { ...freshPrefs } : { ...state.prefs };
  if (freshPrefs) {
    for (const key of Object.keys(state.prefs)) {
      if (JSON.stringify(state.prefs[key]) !== JSON.stringify(lastSharedSnapshot.prefs[key])) {
        mergedPrefs[key] = state.prefs[key];
      }
    }
  }
  const freshOverrides = (shared.moduleOverrides && typeof shared.moduleOverrides === 'object')
    ? { ...shared.moduleOverrides }
    : null;
  const mergedOverrides = freshOverrides ? { ...freshOverrides } : { ...state.moduleOverrides };
  if (freshOverrides) {
    const keys = new Set([
      ...Object.keys(state.moduleOverrides),
      ...Object.keys(lastSharedSnapshot.moduleOverrides)
    ]);
    for (const key of keys) {
      const local = state.moduleOverrides[key];
      const base = lastSharedSnapshot.moduleOverrides[key];
      if (JSON.stringify(local) === JSON.stringify(base)) continue;
      if (local === undefined) delete mergedOverrides[key];
      else mergedOverrides[key] = local;
    }
  }
  const prevOverridesJson = JSON.stringify(state.moduleOverrides);
  state.prefs = mergePrefs(DEFAULT_PREFS, mergedPrefs);
  state.moduleOverrides = mergedOverrides;
  if (JSON.stringify(state.moduleOverrides) !== prevOverridesJson) {
    areaModulesCache.bumpOverrides();
  }
  lastSharedSnapshot = {
    prefs: JSON.parse(JSON.stringify(state.prefs)),
    moduleOverrides: JSON.parse(JSON.stringify(state.moduleOverrides))
  };
  return shared;
}

function persistSharedPrefs() {
  try {
    const shared = mergeSharedFresh();
    if (IN_SPLIT_PANE) {
      try {
        window.sessionStorage.setItem(
          SPLIT_PANE_NAV_KEY,
          JSON.stringify(navigationSnapshot())
        );
      } catch (err) { /* sessão indisponível: navegação só em memória */ }
      const payload = {
        activeMode: shared.activeMode,
        activeModulePath: shared.activeModulePath,
        activeDictionaryPath: shared.activeDictionaryPath,
        activeCommentaryPath: shared.activeCommentaryPath,
        book: shared.book,
        chapter: shared.chapter,
        verse: shared.verse,
        prefs: state.prefs,
        moduleOverrides: state.moduleOverrides
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      return;
    }
    const payload = {
      ...navigationSnapshot(),
      prefs: state.prefs,
      moduleOverrides: state.moduleOverrides
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (err) {
    // Ignora caso storage esteja indisponível
  }
}

// Configuração mudada num lado vale para o outro: aplica prefs/overrides
// vindos do outro lado sem tocar na navegação deste lado e sem ecoar.
let applyingRemotePrefs = false;
function applyRemoteSharedState(shared) {
  if (!shared || typeof shared !== 'object') return;
  const nextPrefs = mergePrefs(DEFAULT_PREFS, shared.prefs || {});
  const nextOverrides = (shared.moduleOverrides && typeof shared.moduleOverrides === 'object')
    ? { ...shared.moduleOverrides }
    : {};
  const prefsChanged = JSON.stringify(nextPrefs) !== JSON.stringify(state.prefs);
  const overridesChanged =
    JSON.stringify(nextOverrides) !== JSON.stringify(state.moduleOverrides);
  if (!prefsChanged && !overridesChanged) return;
  applyingRemotePrefs = true;
  try {
    state.prefs = nextPrefs;
    state.moduleOverrides = nextOverrides;
    areaModulesCache.bumpOverrides();
    lastSharedSnapshot = {
      prefs: JSON.parse(JSON.stringify(nextPrefs)),
      moduleOverrides: JSON.parse(JSON.stringify(nextOverrides))
    };
    eventBus.emit(EVENTS.PREFS_CHANGED, store.getPrefs());
  } finally {
    applyingRemotePrefs = false;
  }
}


function announceSharedStateChanged() {
  if (applyingRemotePrefs) return;
  broadcastSplitSync({
    type: 'shared-state',
    prefs: state.prefs,
    moduleOverrides: state.moduleOverrides
  });
}

if (splitSyncChannel) {
  splitSyncChannel.onmessage = (ev) => {
    const data = ev && ev.data;
    if (!data || data.from === SPLIT_INSTANCE_ID) return;
    if (data.type === 'shared-state') {
      applyRemoteSharedState(data);
    }
  };
}

try {
  window.addEventListener('storage', (ev) => {
    if (!ev || ev.key !== STORAGE_KEY || !ev.newValue) return;
    try {
      applyRemoteSharedState(JSON.parse(ev.newValue));
    } catch (err) { /* valor ilegível: mantém o estado atual */ }
  });
} catch (err) { /* sem evento de storage neste ambiente */ }

export const store = {
  getState() {
    return state;
  },

  getPrefs() {
    return {
      ...state.prefs,
      verseBadgeFilters: { ...state.prefs.verseBadgeFilters },
      originalBadgeFilters: { ...state.prefs.originalBadgeFilters },
      areaConfig: {
        bible: { ...state.prefs.areaConfig.bible },
        commentary: { ...state.prefs.areaConfig.commentary },
        dictionary: { ...state.prefs.areaConfig.dictionary }
      }
    };
  },

  getAreaModuleDisplay(area = '') {
    const key = area === 'commentary' || area === 'dictionary' ? area : 'bible';
    const cfg = state.prefs.areaConfig && state.prefs.areaConfig[key];
    if (cfg && (cfg.moduleDisplay === 'title' || cfg.moduleDisplay === 'abbr')) {
      return cfg.moduleDisplay;
    }
    return state.prefs.bibleSortBy === 'title' ? 'title' : 'abbr';
  },

  setAreaModuleDisplay(area = 'bible', display = 'abbr') {
    const key = area === 'commentary' || area === 'dictionary' ? area : 'bible';
    const nextVal = display === 'title' ? 'title' : 'abbr';
    const partial = {
      areaConfig: {
        [key]: { moduleDisplay: nextVal }
      }
    };
    if (key === 'bible') {
      partial.bibleSortBy = nextVal;
    }
    this.updatePrefs(partial);
  },

  getModuleOverride(modulePath) {
    const p = String(modulePath || '').trim();
    if (!p || !state.moduleOverrides[p]) return null;
    return { ...state.moduleOverrides[p] };
  },

  setModuleOverride(modulePath, { abbr = '', title = '' } = {}) {
    const p = String(modulePath || '').trim();
    if (!p) return;
    const cleanAbbr = String(abbr || '').trim();
    const cleanTitle = String(title || '').trim();
    if (!cleanAbbr && !cleanTitle) {
      delete state.moduleOverrides[p];
    } else {
      state.moduleOverrides[p] = { abbr: cleanAbbr, title: cleanTitle };
    }
    areaModulesCache.bumpOverrides();
    persistSharedPrefs();
    announceSharedStateChanged();
    eventBus.emit(EVENTS.PREFS_CHANGED, this.getPrefs());
  },

  clearModuleOverride(modulePath) {
    const p = String(modulePath || '').trim();
    if (!p || !state.moduleOverrides[p]) return;
    delete state.moduleOverrides[p];
    areaModulesCache.bumpOverrides();
    persistSharedPrefs();
    announceSharedStateChanged();
    eventBus.emit(EVENTS.PREFS_CHANGED, this.getPrefs());
  },

  setWikipediaFavorite(isFav) {
    this.updatePrefs({ wikipediaFavorite: Boolean(isFav) });
  },

  setPermission(granted) {
    state.hasStoragePermission = Boolean(granted);
  },

  getActiveMode() {
    return state.activeMode;
  },

  setActiveMode(mode) {
    const next = normalizeMode(mode);
    if (next === state.activeMode) return;
    state.activeMode = next;
    persistNavigationOnly();
    eventBus.emit(EVENTS.MODE_CHANGED, next);
  },

  updatePrefs(partial) {
    state.prefs = mergePrefs(state.prefs, partial);
    persistSharedPrefs();
    announceSharedStateChanged();
    eventBus.emit(EVENTS.PREFS_CHANGED, this.getPrefs());
  },

  setSourcesAndModules(sources, modules) {
    const prevSignature = sourcesSignature(state.sources, state.modules);
    state.sources = Array.isArray(sources) ? sources : [];
    state.modules = Array.isArray(modules) ? modules : [];
    areaModulesCache.bumpModules();
    const nextSignature = sourcesSignature(state.sources, state.modules);

    let changed = false;

    const bibles = this.getBibles();
    // Ativo era a cópia repetida escondida: migra para a versão
    // mostrada do mesmo módulo, sem trocar de Bíblia.
    const bibleRepresentative = representativeModulePath(bibles, state.activeModulePath);
    if (bibleRepresentative && bibleRepresentative !== state.activeModulePath) {
      state.activeModulePath = bibleRepresentative;
      changed = true;
    }
    const bibleExists = bibles.some((m) => m.path === state.activeModulePath);
    if (!bibleExists) {
      // A antiga saiu ao ser atualizada: mesma Bíblia, arquivo novo.
      const sameBible = findModuleByIdentity(bibles, loadActiveIdentities().bible);
      state.activeModulePath = sameBible
        ? sameBible.path
        : (bibles.length > 0 ? bibles[0].path : '');
      changed = true;
    }
    // Só grava o retrato com o módulo presente: carga parcial sem
    // ele não apaga a identidade da escolha guardada.
    if (bibleExists || bibles.some((m) => m.path === state.activeModulePath
        && findModuleByIdentity([m], loadActiveIdentities().bible))) {
      saveActiveIdentity('bible',
        bibles.find((m) => m.path === state.activeModulePath));
    }

    const dicts = this.getDictionaries();
    const dictRepresentative = representativeModulePath(dicts, state.activeDictionaryPath);
    if (dictRepresentative && dictRepresentative !== state.activeDictionaryPath) {
      state.activeDictionaryPath = dictRepresentative;
      changed = true;
    }
    const dictExists = dicts.some((m) => m.path === state.activeDictionaryPath);
    const chosenPath = representativeModulePath(
      dicts,
      String(state.prefs.dictionaryChosenPath || '')
    );
    const chosenExists = chosenPath && dicts.some((m) => m.path === chosenPath);
    if (!dictExists) {
      const sameDict = findModuleByIdentity(
        dicts, loadActiveIdentities().dictionary);
      const fallback = sameDict || (chosenExists
        ? dicts.find((m) => m.path === chosenPath)
        : pickDefaultDictionary(dicts));
      state.activeDictionaryPath = fallback ? fallback.path : '';
      changed = true;
    } else if (!chosenExists && state.activeDictionaryPath === WIKIPEDIA_DICT_PATH) {
      // Migração do defeito: Wikipédia ativa sem escolha explícita do
      // usuário (gravada numa carga parcial) não é escolha dele —
      // volta para o padrão (Aulete, se instalado).
      const fallback = pickDefaultDictionary(dicts);
      if (fallback && fallback.path !== state.activeDictionaryPath) {
        state.activeDictionaryPath = fallback.path;
        changed = true;
      }
    }
    if (dictExists || dicts.some((m) => m.path === state.activeDictionaryPath
        && findModuleByIdentity([m], loadActiveIdentities().dictionary))) {
      saveActiveIdentity('dictionary',
        dicts.find((m) => m.path === state.activeDictionaryPath));
    }

    const commentaries = this.getCommentaries();
    // Seleção antiga da Catena especial em inglês migra para o
    // comentário MySword Catena Patrística instalado (maior
    // versão); sem ele, cai para outro comentário real, sem
    // manter fonte fantasma (Fabio, 22/12/2026 às 22:55).
    if (state.activeCommentaryPath === CATENA_LEGACY_VIRTUAL_PATH) {
      const catena = findCatenaMySwordCommentary(commentaries);
      state.activeCommentaryPath = catena
        ? catena.path
        : (commentaries.length > 0 ? commentaries[0].path : '');
      changed = true;
    }
    // Fonte especial selecionada (unfoldingWord) não é arquivo
    // da lista: recarregar as fontes não desfaz a escolha.
    const cmtIsSpecial = isSpecialCommentaryModule(state.activeCommentaryPath);
    const cmtRepresentative = cmtIsSpecial
      ? ''
      : representativeModulePath(commentaries, state.activeCommentaryPath);
    if (cmtRepresentative && cmtRepresentative !== state.activeCommentaryPath) {
      state.activeCommentaryPath = cmtRepresentative;
      changed = true;
    }
    const cmtExists = cmtIsSpecial
      || commentaries.some((m) => m.path === state.activeCommentaryPath);
    if (!cmtExists) {
      const sameCmt = findModuleByIdentity(
        commentaries, loadActiveIdentities().commentary);
      state.activeCommentaryPath = sameCmt
        ? sameCmt.path
        : (commentaries.length > 0 ? commentaries[0].path : '');
      changed = true;
    }
    if (!cmtIsSpecial && (cmtExists || commentaries.some(
        (m) => m.path === state.activeCommentaryPath
          && findModuleByIdentity([m], loadActiveIdentities().commentary)))) {
      saveActiveIdentity('commentary',
        commentaries.find((m) => m.path === state.activeCommentaryPath));
    }

    if (changed) {
      persistNavigationOnly();
    }

    eventBus.emit(EVENTS.SOURCES_UPDATED, {
      sources: state.sources,
      modules: state.modules
    });

    // Fonte configurada num lado aparece no outro: avisa só quando a
    // lista muda de verdade (o outro lado relê do nativo; ao reler a
    // mesma lista, a assinatura não muda e não há eco/laço).
    if (nextSignature !== prevSignature && prevSignature !== '') {
      broadcastSplitSync({ type: 'sources-changed' });
    }
  },

  setModulesOnly(modules) {
    this.setSourcesAndModules(state.sources, modules);
  },

  getBibles() {
    const sortBy = this.getAreaModuleDisplay('bible');
    return areaModulesCache.memoized('bible', sortBy, () =>
      dedupeRepeatedModules(state.modules
        .filter((m) => m.resourceKind === 'bible')
        .map((m) => applyModuleOverride(m, state.moduleOverrides)))
        .sort((a, b) => compareModules(a, b, sortBy)));
  },

  getActiveBible() {
    const bibles = this.getBibles();
    if (!bibles.length) return null;
    return bibles.find((m) => m.path === state.activeModulePath) || bibles[0];
  },

  setActiveModule(modulePath) {
    if (!modulePath || modulePath === state.activeModulePath) return;
    state.activeModulePath = modulePath;
    persistNavigationOnly();
    eventBus.emit(EVENTS.MODULE_CHANGED, this.getActiveBible());
  },

  getDictionaries() {
    const sortBy = this.getAreaModuleDisplay('dictionary');
    return areaModulesCache.memoized('dictionary', sortBy, () => {
    const localDicts = state.modules
      .filter((m) => m && m.resourceKind === 'dictionary' && !m.isWikipedia && !isBlockedDictionaryModule(m))
      .map((m) => applyModuleOverride(m, state.moduleOverrides));

    const wikiMod = applyModuleOverride({
      ...WIKIPEDIA_DICT_MODULE,
      isFavorite: Boolean(state.prefs && state.prefs.wikipediaFavorite)
    }, state.moduleOverrides);

    return dedupeRepeatedModules([...localDicts, wikiMod])
      .sort((a, b) => compareModules(a, b, sortBy));
    });
  },

  getActiveDictionary() {
    const dicts = this.getDictionaries();
    if (!dicts.length) return null;
    return dicts.find((m) => m.path === state.activeDictionaryPath)
      || pickDefaultDictionary(dicts);
  },

  /**
   * Abertura da área Dicionário: volta para o recurso que o usuário
   * escolheu (persistido); sem escolha, para o padrão (Aulete se
   * instalado, senão primeiro local; Wikipédia só sem nenhum local).
   */
  applyDictionaryOpeningDefault() {
    const dicts = this.getDictionaries();
    if (!dicts.length) return null;
    const chosenPath = representativeModulePath(
      dicts,
      String(state.prefs.dictionaryChosenPath || '')
    );
    // Escolha antiga substituída por versão nova: mesmo dicionário.
    const target = (chosenPath && dicts.find((m) => m.path === chosenPath))
      || findModuleByIdentity(dicts, loadActiveIdentities().dictionary)
      || pickDefaultDictionary(dicts);
    if (target && target.path !== state.activeDictionaryPath) {
      state.activeDictionaryPath = target.path;
      persistNavigationOnly();
      eventBus.emit(EVENTS.DICT_CHANGED, target);
    }
    return target;
  },

  setActiveDictionary(modulePath, { silent = false, explicit = false } = {}) {
    if (!modulePath) return;
    const explicitChoice = Boolean(explicit
      && state.prefs.dictionaryChosenPath !== modulePath);
    if (explicitChoice) {
      // Escolha do usuário no seletor: é o recurso em que o
      // Dicionário abre nas próximas vezes (preferência compartilhada:
      // grava e anuncia para o outro lado na hora).
      state.prefs = { ...state.prefs, dictionaryChosenPath: modulePath };
      if (modulePath === state.activeDictionaryPath) {
        persistSharedPrefs();
        announceSharedStateChanged();
      }
    }
    if (modulePath === state.activeDictionaryPath) return;
    state.activeDictionaryPath = modulePath;
    if (explicitChoice) {
      persistSharedPrefs();
      announceSharedStateChanged();
    } else {
      persistNavigationOnly();
    }
    if (!silent) {
      eventBus.emit(EVENTS.DICT_CHANGED, this.getActiveDictionary());
    }
  },

  getCommentaries() {
    const sortBy = this.getAreaModuleDisplay('commentary');
    return areaModulesCache.memoized('commentary', sortBy, () =>
      dedupeRepeatedModules(state.modules
        .filter((m) => m.resourceKind === 'commentary')
        .map((m) => applyModuleOverride(m, state.moduleOverrides)))
        .sort((a, b) => compareModules(a, b, sortBy)));
  },

  // Fontes especiais com personalização de nome aplicada, para o
  // seletor de comentários listar junto dos arquivos reais.
  getSpecialCommentaries() {
    return SPECIAL_COMMENTARY_MODULES
      .map((m) => applyModuleOverride(m, state.moduleOverrides));
  },

  getActiveCommentary() {
    const special = getSpecialCommentaryModule(state.activeCommentaryPath);
    if (special) return applyModuleOverride(special, state.moduleOverrides);
    const list = this.getCommentaries();
    if (!list.length) return null;
    if (state.activeCommentaryPath === CATENA_LEGACY_VIRTUAL_PATH) {
      return findCatenaMySwordCommentary(list) || list[0];
    }
    return list.find((m) => m.path === state.activeCommentaryPath) || list[0];
  },

  setActiveCommentary(modulePath, { silent = false } = {}) {
    if (!modulePath || modulePath === state.activeCommentaryPath) return;
    state.activeCommentaryPath = modulePath;
    persistNavigationOnly();
    if (!silent) {
      eventBus.emit(EVENTS.COMMENTARY_CHANGED, this.getActiveCommentary());
    }
  },

  setLocation(book, chapter, verse = 1, { source = '' } = {}) {
    const nextBook = Number(book) || 1;
    const nextChapter = Number(chapter) || 1;
    const nextVerse = Number(verse) > 0 ? Math.trunc(Number(verse)) : 1;
    state.book = nextBook;
    state.chapter = nextChapter;
    state.verse = nextVerse;
    persistNavigationOnly();
    eventBus.emit(EVENTS.LOCATION_CHANGED, {
      book: nextBook,
      chapter: nextChapter,
      verse: nextVerse,
      source
    });
  },

  setActiveVerse(verse, { silent = false, source = '' } = {}) {
    const nextVerse = Number(verse) > 0 ? Math.trunc(Number(verse)) : 1;
    if (nextVerse === state.verse) return;
    state.verse = nextVerse;
    persistNavigationOnly();
    if (!silent) {
      eventBus.emit(EVENTS.VERSE_CHANGED, {
        book: state.book,
        chapter: state.chapter,
        verse: nextVerse,
        source
      });
    }
  },

  getCachedBooks(modulePath) {
    return state.booksCache.get(modulePath) || null;
  },

  setCachedBooks(modulePath, books) {
    state.booksCache.set(modulePath, books);
  },

  getCachedChapters(modulePath, bookId) {
    return state.chaptersCache.get(`${modulePath}::${bookId}`) || null;
  },

  setCachedChapters(modulePath, bookId, chapters) {
    state.chaptersCache.set(`${modulePath}::${bookId}`, chapters);
  },

  clearStructureCache() {
    state.booksCache.clear();
    state.chaptersCache.clear();
  }
};

// FIM store.js

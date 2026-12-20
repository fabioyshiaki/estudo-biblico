/**
 * Memória persistente unificada para todos os workspaces do aplicativo.
 * Mantém a última tela ativa, filtros, sub-abas e posições de scroll entre
 * trocas de módulo e reinícios do aplicativo, preservando o vínculo Bíblia -> Comentário.
 */

const WORKSPACE_STORAGE_KEY = 'estudo_biblico_workspace_mem_v1';

// Divisão de tela: o segundo lado compartilha fontes/configurações/dados,
// mas a memória de telas (tela ativa, filtros, rolagens) é dele — fica na
// sessionStorage do quadro, sem arrastar nem ser arrastada pelo principal.
const IN_SPLIT_PANE = (() => {
  try {
    return typeof window !== 'undefined' &&
      window.parent && window.parent !== window;
  } catch (err) {
    return false;
  }
})();

function workspaceStorage() {
  try {
    return IN_SPLIT_PANE ? window.sessionStorage : window.localStorage;
  } catch (err) {
    return window.localStorage;
  }
}

export const VALID_WORKSPACES = Object.freeze([
  'bible',
  'commentary',
  'dictionary',
  'library',
  'maps',
  'photos',
  'timeline',
  'people',
  'visual_studio',
  'sacrifices',
  'gemini_ai',
  'search',
  'harpa',
  'tools',
  'exegesis'
]);

const DEFAULT_WORKSPACE_DATA = Object.freeze({
  activeWorkspace: 'bible',
  lastBibleRefKey: '',
  scroll: {
    bible: 0,
    commentary: 0,
    dictionary: 0
  },
  commentary: {
    syncedBibleRefKey: '',
    showIntro: false,
    explicitSection: null
  },
  dictionary: {
    lastWord: '',
    lastModulePath: ''
  },
  library: {
    tab: 'all',
    categoryPath: '',
    includeSubgroups: true,
    format: 'all',
    sortBy: 'shelf',
    viewMode: 'grid',
    query: '',
    scrollTop: 0
  },
  maps: {
    lat: null,
    lng: null,
    zoom: null,
    drawer: '',
    routeId: '',
    placeName: '',
    scrollTop: 0
  },
  photos: {
    tab: '',
    region: 'all',
    query: '',
    plateId: '',
    scrollTop: 0
  },
  timeline: {
    mode: 'timeline',
    era: 'all',
    query: '',
    eventId: 0,
    scrollTop: 0
  },
  people: {
    mode: 'search',
    personId: 0,
    groupIndex: -1,
    groupCategory: 'all',
    groupQuery: '',
    searchQuery: '',
    selectedGroupIdx: -1,
    filterGender: '',
    filterProper: 'all',
    timelineEra: 'all',
    scrollTop: 0
  },
  visual_studio: {
    tab: 'words',
    scopeType: 'book',
    book: 0,
    chapter: 0,
    groupId: 'gospels',
    scrollTop: 0,
    sub: {}
  },
  sacrifices: {
    tab: 'types',
    calcScope: 'lunar_year_common',
    calcPentecostMode: 'numbers28',
    histPeriod: 'all',
    contextSub: 'mishnah',
    scrollTop: 0
  },
  search: {
    kind: 'bible',
    query: '',
    searchAll: false,
    scrollTop: 0
  },
  gemini_ai: {
    sessionId: '',
    view: 'chat',
    scrollTop: 0
  },
  harpa: {
    query: '',
    numero: 0,
    aba: 'letra',
    scrollTop: 0
  },
  tools: {},
  exegesis: {}
});

let saveTimer = null;
let mem = loadInitialState();
// Suspensão de persistência durante o pré-voo (lote A2): a verificação
// navega por todas as áreas e suja `mem`; sem suspender, o flush
// (imediato ou 180 ms depois) sobrescrevia a memória restaurada do
// Fabio com a última tela de teste.
let persistenceSuspended = false;

/**
 * Suspende/retoma a gravação da memória de áreas.
 * Entrada: booleano. Saída: nenhuma. Ao suspender, cancela o save
 * agendado; `mem` continua mudando em memória (as telas de teste
 * funcionam), só não grava.
 */
export function setWorkspacePersistenceSuspended(next) {
  persistenceSuspended = Boolean(next);
  if (persistenceSuspended && saveTimer) {
    window.clearTimeout(saveTimer);
    saveTimer = null;
  }
}

/**
 * Recarrega `mem` do armazenamento (após restaurar o snapshot do
 * pré-voo), descartando o estado sujo das telas de teste.
 * Entrada: nenhuma. Saída: nenhuma. Erro de leitura: volta ao padrão
 * (loadInitialState já trata), sem exceção para quem chamou.
 */
export function reloadWorkspaceStateFromStorage() {
  if (saveTimer) {
    window.clearTimeout(saveTimer);
    saveTimer = null;
  }
  mem = loadInitialState();
}

function deepClone(obj) {
  try {
    return JSON.parse(JSON.stringify(obj));
  } catch (err) {
    return { ...obj };
  }
}

function mergeSection(defObj, savedObj) {
  if (!savedObj || typeof savedObj !== 'object') return deepClone(defObj);
  return { ...deepClone(defObj), ...savedObj };
}

function loadInitialState() {
  const base = deepClone(DEFAULT_WORKSPACE_DATA);
  try {
    let raw = workspaceStorage().getItem(WORKSPACE_STORAGE_KEY);
    if (!raw && IN_SPLIT_PANE) {
      // Primeira abertura do segundo lado: parte da memória do principal.
      raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    }
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return base;

    if (VALID_WORKSPACES.includes(parsed.activeWorkspace)) {
      base.activeWorkspace = parsed.activeWorkspace;
    }
    if (typeof parsed.lastBibleRefKey === 'string') {
      base.lastBibleRefKey = parsed.lastBibleRefKey;
    }

    for (const key of [
      'scroll', 'commentary', 'dictionary', 'library', 'maps', 'photos',
      'timeline', 'people', 'visual_studio', 'sacrifices', 'search', 'gemini_ai', 'harpa',
      'tools', 'exegesis'
    ]) {
      base[key] = mergeSection(DEFAULT_WORKSPACE_DATA[key], parsed[key]);
    }
    // Aba removida do Estúdio Visual (ex.: Aquifer/ACAI e Pseudoepígrafos,
    // 18/12/2026) não
    // ressuscita pelo estado salvo: volta para Palavras & Nuvem na carga.
    const VALID_VISUAL_TABS = [
      'words', 'macula', 'translations', 'atlas', 'arcs', 'compare', 'xray',
      'cooc', 'numq', 'harmony', 'parables', 'miracles', 'prophecies',
      'feasts', 'converter', 'semantic', 'sacrifices', 'mandamentos', 'marmorto', 'consulta', 'sankey',
      'moedas-fotos', 'estradas', 'christian-pure', 'lexicos-ubs',
      'grafo', 'concordancia-biblioteca', 'sentido-citacao',
      'busca-construcao', 'estrutura-retorica', 'mapa-argumento',
      'rede-catena', 'rede-pessoas', 'genealogia-comentarios', 'agricultura-calendario', 'demografia-estimada', 'dinheiro-poder-compra', 'templo-camadas', 'hapax-exclusivos', 'ecos-lexicais', 'radar-divergencia', 'comentarios-paralelos', 'todos-dicionarios', 'mapa-estudos', 'planos-leitura', 'pessoas-lugares', 'cronologia-paralela', 'realia-capitulo',
      'harmonia-at', 'linha-teologica', 'oracoes-canticos'
    ];
    // Busca por Sentido e Citação Disfarçada viraram uma tela só
    // (Sentido e Citação, 19/12/2026): estado salvo antigo cai nela.
    if (base.visual_studio.tab === 'busca-sentido' || base.visual_studio.tab === 'citacao-disfarcada') {
      base.visual_studio.tab = 'sentido-citacao';
    }
    if (!VALID_VISUAL_TABS.includes(base.visual_studio.tab)) {
      base.visual_studio.tab = 'words';
    }
    return base;
  } catch (err) {
    return base;
  }
}

export function flushWorkspaceState() {
  if (persistenceSuspended) return;
  if (saveTimer) {
    window.clearTimeout(saveTimer);
    saveTimer = null;
  }
  try {
    workspaceStorage().setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(mem));
  } catch (err) {
    // Ignora falha de cota no storage
  }
}

function scheduleSave() {
  if (persistenceSuspended || saveTimer) return;
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    flushWorkspaceState();
  }, 180);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushWorkspaceState);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushWorkspaceState();
  });
}

export function getActiveWorkspace() {
  return VALID_WORKSPACES.includes(mem.activeWorkspace) ? mem.activeWorkspace : 'bible';
}

export function setActiveWorkspace(wsId) {
  const next = VALID_WORKSPACES.includes(wsId) ? wsId : 'bible';
  if (mem.activeWorkspace === next) return next;
  mem.activeWorkspace = next;
  flushWorkspaceState();
  return next;
}

export function getWorkspaceState(section) {
  if (!section || !Object.prototype.hasOwnProperty.call(mem, section)) return {};
  return { ...mem[section] };
}

export function patchWorkspaceState(section, partial = {}, { immediate = false } = {}) {
  if (!section || !Object.prototype.hasOwnProperty.call(mem, section)) return {};
  if (!partial || typeof partial !== 'object') return { ...mem[section] };
  mem[section] = {
    ...mem[section],
    ...partial
  };
  if (immediate) flushWorkspaceState();
  else scheduleSave();
  return { ...mem[section] };
}

export function getWorkspaceScroll(key) {
  return Number(mem.scroll && mem.scroll[key]) || 0;
}

export function setWorkspaceScroll(key, top) {
  if (!key) return;
  const val = Math.max(0, Math.round(Number(top) || 0));
  if (!mem.scroll) mem.scroll = {};
  if (mem.scroll[key] === val) return;
  mem.scroll[key] = val;
  scheduleSave();
}

export function buildBibleRefKey(book, chapter, verse = 1) {
  return `${Number(book) || 1}:${Number(chapter) || 1}:${Number(verse) || 1}`;
}

export function updateLastBibleRef(book, chapter, verse = 1) {
  const key = buildBibleRefKey(book, chapter, verse);
  if (mem.lastBibleRefKey === key) return key;
  mem.lastBibleRefKey = key;
  scheduleSave();
  return key;
}

/**
 * Regra de vínculo Bíblia -> Comentário:
 * Retorna true apenas se a passagem da Bíblia mudou desde a última vez que o Comentário sincronizou.
 */
export function shouldCommentaryFollowBible(book, chapter, verse = 1) {
  const curKey = buildBibleRefKey(book, chapter, verse);
  const syncedKey = (mem.commentary && mem.commentary.syncedBibleRefKey) || '';
  return curKey !== syncedKey;
}

export function markCommentarySynced(book, chapter, verse = 1) {
  const key = buildBibleRefKey(book, chapter, verse);
  patchWorkspaceState('commentary', { syncedBibleRefKey: key }, { immediate: false });
}

// FIM workspace-state.js

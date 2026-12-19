import { eventBus, EVENTS } from './events.js';
import {
  WIKIPEDIA_DICT_PATH,
  WIKIPEDIA_DICT_MODULE
} from '../formats/wikipedia-service.js';

const STORAGE_KEY = 'estudo_biblico_v1_state';
// Divisão de tela: o segundo lado é o mesmo aplicativo (mesmas fontes,
// configurações e dados), mas navega por conta própria. A navegação dele
// (modo, módulo ativo de cada área, livro/capítulo/versículo) fica na
// sessionStorage do próprio quadro; preferências e overrides de módulo
// são compartilhados e sincronizados entre os lados.
const SPLIT_PANE_NAV_KEY = 'estudo_biblico_split_pane_nav_v1';
const SPLIT_SYNC_CHANNEL = 'estudo_biblico_split_sync_v1';

function isInSplitPane() {
  try {
    return typeof window !== 'undefined' &&
      window.parent && window.parent !== window;
  } catch (err) {
    return false;
  }
}

const IN_SPLIT_PANE = isInSplitPane();
const SPLIT_INSTANCE_ID = IN_SPLIT_PANE ? 'pane' : 'main';

let splitSyncChannel = null;
try {
  if (typeof BroadcastChannel !== 'undefined') {
    splitSyncChannel = new BroadcastChannel(SPLIT_SYNC_CHANNEL);
  }
} catch (err) {
  splitSyncChannel = null;
}

function broadcastSplitSync(message) {
  try {
    if (splitSyncChannel) {
      splitSyncChannel.postMessage({ ...message, from: SPLIT_INSTANCE_ID });
    }
  } catch (err) { /* sincronização é reforço; o storage compartilhado vale */ }
}

export const READER_THEMES = Object.freeze([
  { id: 'light', label: 'Claro', isDark: false },
  { id: 'paper', label: 'Papel', isDark: false },
  { id: 'sepia', label: 'Sépia', isDark: false },
  { id: 'parchment', label: 'Pergaminho', isDark: false },
  { id: 'classic', label: 'Clássico', isDark: false },
  { id: 'blue', label: 'Azul', isDark: false },
  { id: 'green', label: 'Verde', isDark: false },
  { id: 'midnight', label: 'Azul-noite', isDark: true },
  { id: 'dark', label: 'Noturno', isDark: true },
  { id: 'oled', label: 'Preto', isDark: true }
]);

export const READER_FONTS = Object.freeze([
  { id: 'serif', label: 'Literata / Georgia (Serifa)', css: "'Literata', 'Newsreader', 'Noto Serif', Georgia, serif" },
  { id: 'classic_serif', label: 'Clássica (Times / Garamond)', css: "'Times New Roman', 'Noto Serif', Garamond, Georgia, serif" },
  { id: 'palatino', label: 'Editorial (Palatino / Book)', css: "'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif" },
  { id: 'merriweather', label: 'Merriweather (Livro)', css: "'Merriweather', 'Noto Serif', Georgia, serif" },
  { id: 'crimson', label: 'Crimson / Baskerville (Clássico)', css: "'Crimson Pro', 'Crimson Text', Baskerville, Georgia, serif" },
  { id: 'gentium', label: 'Gentium / Acadêmica (Grego & Hebraico)', css: "'Gentium Plus', 'SBL BibLit', Cardo, 'Noto Serif', serif" },
  { id: 'charter', label: 'Charter / Droid Serif (Leitura longa)', css: "Charter, 'Bitstream Charter', 'Droid Serif', Georgia, serif" },
  { id: 'lora', label: 'Lora (Literária)', css: "'Lora', 'Noto Serif', Georgia, serif" },
  { id: 'cambria', label: 'Cambria (Bíblia de Estudo)', css: "Cambria, 'Liberation Serif', 'Noto Serif', Georgia, serif" },
  { id: 'sans', label: 'Inter / Sistema (Sem serifa)', css: "'Inter', 'Roboto', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" },
  { id: 'roboto', label: 'Roboto (Android Nativa)', css: "Roboto, 'Noto Sans', 'Segoe UI', Arial, sans-serif" },
  { id: 'noto_sans', label: 'Noto Sans (Multilíngue)', css: "'Noto Sans', Roboto, 'Droid Sans', sans-serif" },
  { id: 'humanist', label: 'Humanista (Suave)', css: "'Trebuchet MS', 'Segoe UI', 'Noto Sans', sans-serif" },
  { id: 'open_sans', label: 'Open Sans (Alta legibilidade)', css: "'Open Sans', 'Noto Sans', Roboto, sans-serif" },
  { id: 'verdana', label: 'Verdana (Letras largas)', css: "Verdana, Geneva, 'Noto Sans', sans-serif" },
  { id: 'source_sans', label: 'Source Sans (Editorial limpa)', css: "'Source Sans 3', 'Source Sans Pro', 'Noto Sans', sans-serif" },
  { id: 'condensed', label: 'Roboto Condensed (Compacta)', css: "'Roboto Condensed', 'Arial Narrow', sans-serif" },
  { id: 'mono', label: 'Monoespaçada (Estudo)', css: "'JetBrains Mono', 'Roboto Mono', 'Courier New', monospace" }
]);

export const LINE_SPACING_MAP = Object.freeze({
  compact: 1.46,
  normal: 1.72,
  wide: 2.04
});

export const DEFAULT_VERSE_BADGE_FILTERS = Object.freeze({
  people: true,
  places: true,
  events: true,
  xrefs: true,
  plants: true,
  animals: true,
  objects: true,
  measures: true
});

export const DEFAULT_ORIGINAL_BADGE_FILTERS = Object.freeze({
  palavra: true,
  frase: true,
  variantes: true,
  biblical_sacrifices: true
});

// Migração das preferências antigas por fonte (18/12/2026): a função só
// nasce oculta se TODAS as fontes que a alimentavam estavam ocultas.
// Ocultar uma fonte isolada não esconde a função inteira, e nenhuma
// etiqueta de fonte ressuscita — só as quatro funções são gravadas.
const ORIGINAL_BADGE_FUNCTION_SOURCES = Object.freeze({
  palavra: [
    'clear_bible', 'centerblc_lxx', 'stepbible_data', 'etcbc_peshitta',
    'etcbc_bhsa', 'opentext_nt', 'openscriptures_hebrew_lexicon',
    'centerblc_n1904'
  ],
  frase: [
    'clear_bible', 'stepbible_data', 'etcbc_bhsa', 'opentext_nt',
    'chjensen_semantic_roles', 'centerblc_n1904'
  ],
  variantes: [
    'clear_bible', 'centerblc_lxx', 'stepbible_data', 'bibcrit',
    'centerblc_n1904'
  ],
  biblical_sacrifices: ['biblical_sacrifices']
});

function normalizeOriginalBadgeFilters(baseFilters, incomingFilters) {
  const base = baseFilters && typeof baseFilters === 'object' ? baseFilters : {};
  const incoming = incomingFilters && typeof incomingFilters === 'object' ? incomingFilters : {};
  const normalized = {};
  for (const [functionId, sourceIds] of Object.entries(ORIGINAL_BADGE_FUNCTION_SOURCES)) {
    if (typeof incoming[functionId] === 'boolean') {
      normalized[functionId] = incoming[functionId];
    } else if (sourceIds.some((sourceId) => typeof incoming[sourceId] === 'boolean')) {
      normalized[functionId] = !sourceIds.every((sourceId) => incoming[sourceId] === false);
    } else if (typeof base[functionId] === 'boolean') {
      normalized[functionId] = base[functionId];
    } else {
      normalized[functionId] = true;
    }
  }
  return normalized;
}

export const DEFAULT_AREA_CONFIG = Object.freeze({
  bible: { moduleDisplay: 'abbr' },
  commentary: { moduleDisplay: 'abbr' },
  dictionary: { moduleDisplay: 'abbr' }
});

const DEFAULT_PREFS = Object.freeze({
  theme: 'paper',
  fontSize: 19,
  titleFontSize: 26,
  epigraphFontSize: 18,
  tagFontSize: 11,
  lineHeight: 1.72,
  lineSpacing: 'normal',
  verseGap: 6,
  fontFamily: 'serif',
  justifyText: false,
  titleAlign: 'left',
  readerMargin: 'medium',
  showDeuterocanon: true,
  deuterocanonSource: 'auto',
  fillMissingEpigraphs: true,
  epigraphSource: 'auto',
  wikipediaFavorite: false,
  dictionaryChosenPath: '', // recurso de dicionário escolhido pelo usuário (padrão de abertura)
  showStrongs: false,
  showMorph: false,
  showLemma: true,
  showTranslit: true,
  showGloss: true,
  showLexCodes: true,
  showLexLn: true,
  showLexBdb: true,
  showLexTwot: true,
  showLexGk: true,
  showLexFreq: true,
  showJesusWords: true,
  showSpeakers: false,
  showSpeakerNames: false,
  showFootnotes: true,
  showUserNotes: true,
  showBookIntro: true,
  showVerseBadges: true,
  verseBadgeFilters: DEFAULT_VERSE_BADGE_FILTERS,
  showOriginalBadges: true,
  originalBadgeFilters: DEFAULT_ORIGINAL_BADGE_FILTERS,
  bibleSortBy: 'abbr',
  areaConfig: DEFAULT_AREA_CONFIG
});

function isBlockedDictionaryModule(mod) {
  if (!mod) return false;
  const hay = `${mod.abbr || ''} ${mod.title || ''} ${mod.originalAbbr || ''} ${mod.originalTitle || ''} ${mod.fileName || ''} ${mod.path || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return hay.includes('5catolicas') || hay.includes('5catolica');
}

function isAuleteDictionary(mod) {
  if (!mod) return false;
  const hay = `${mod.abbr || ''} ${mod.title || ''} ${mod.originalAbbr || ''} ${mod.originalTitle || ''} ${mod.fileName || ''} ${mod.path || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return hay.includes('aulete');
}

/**
 * Dicionário padrão de abertura (pedido do Fabio, 19/12/2026): o
 * Aulete quando instalado; sem ele, o primeiro dicionário local;
 * a Wikipédia virtual só entra se não houver nenhum local. Antes,
 * como a Wikipédia sempre existe na lista, uma carga parcial de
 * módulos gravava ela como ativa e o Dicionário abria nela.
 */
function pickDefaultDictionary(dicts) {
  const list = Array.isArray(dicts) ? dicts : [];
  return list.find(isAuleteDictionary)
    || list.find((m) => m && m.path !== WIKIPEDIA_DICT_PATH)
    || list[0]
    || null;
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

function normalizeMode(mode) {
  if (mode === 'dictionary' || mode === 'commentary') return mode;
  return 'bible';
}

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function mergePrefs(basePrefs, incoming = {}) {
  const src = incoming && typeof incoming === 'object' ? incoming : {};
  const merged = {
    ...basePrefs,
    ...src,
    verseBadgeFilters: {
      ...DEFAULT_VERSE_BADGE_FILTERS,
      ...(basePrefs.verseBadgeFilters || {}),
      ...(src.verseBadgeFilters && typeof src.verseBadgeFilters === 'object' ? src.verseBadgeFilters : {})
    },
    originalBadgeFilters: normalizeOriginalBadgeFilters(
      basePrefs.originalBadgeFilters,
      src.originalBadgeFilters
    ),
    areaConfig: {
      bible: {
        ...DEFAULT_AREA_CONFIG.bible,
        ...((basePrefs.areaConfig && basePrefs.areaConfig.bible) || {}),
        ...((src.areaConfig && src.areaConfig.bible) || {})
      },
      commentary: {
        ...DEFAULT_AREA_CONFIG.commentary,
        ...((basePrefs.areaConfig && basePrefs.areaConfig.commentary) || {}),
        ...((src.areaConfig && src.areaConfig.commentary) || {})
      },
      dictionary: {
        ...DEFAULT_AREA_CONFIG.dictionary,
        ...((basePrefs.areaConfig && basePrefs.areaConfig.dictionary) || {}),
        ...((src.areaConfig && src.areaConfig.dictionary) || {})
      }
    }
  };

  merged.fontSize = clampInt(merged.fontSize, 13, 34, 19);
  merged.titleFontSize = clampInt(merged.titleFontSize, 16, 44, 26);
  merged.epigraphFontSize = clampInt(merged.epigraphFontSize, 12, 34, 18);
  merged.tagFontSize = clampInt(merged.tagFontSize, 8, 16, 11);
  merged.verseGap = clampInt(merged.verseGap, 0, 28, 6);
  merged.showDeuterocanon = merged.showDeuterocanon !== false;
  merged.deuterocanonSource = typeof merged.deuterocanonSource === 'string' && merged.deuterocanonSource.trim()
    ? merged.deuterocanonSource.trim()
    : 'auto';
  merged.fillMissingEpigraphs = merged.fillMissingEpigraphs !== false;
  merged.epigraphSource = typeof merged.epigraphSource === 'string' && merged.epigraphSource.trim()
    ? merged.epigraphSource.trim()
    : 'auto';
  merged.wikipediaFavorite = Boolean(merged.wikipediaFavorite);
  merged.dictionaryChosenPath = typeof merged.dictionaryChosenPath === 'string'
    ? merged.dictionaryChosenPath.trim()
    : '';

  if (src.lineSpacing && LINE_SPACING_MAP[src.lineSpacing]) {
    merged.lineHeight = LINE_SPACING_MAP[src.lineSpacing];
  } else if (!LINE_SPACING_MAP[merged.lineSpacing]) {
    const lh = Number(merged.lineHeight) || 1.72;
    merged.lineSpacing = lh <= 1.55 ? 'compact' : (lh >= 1.9 ? 'wide' : 'normal');
  }

  if (
    Object.prototype.hasOwnProperty.call(src, 'showLexLn') ||
    Object.prototype.hasOwnProperty.call(src, 'showLexBdb') ||
    Object.prototype.hasOwnProperty.call(src, 'showLexTwot') ||
    Object.prototype.hasOwnProperty.call(src, 'showLexGk') ||
    Object.prototype.hasOwnProperty.call(src, 'showLexFreq')
  ) {
    merged.showLexCodes = Boolean(
      merged.showLexLn ||
      merged.showLexBdb ||
      merged.showLexTwot ||
      merged.showLexGk ||
      merged.showLexFreq
    );
  } else if (Object.prototype.hasOwnProperty.call(src, 'showLexCodes') && src.showLexCodes === false) {
    merged.showLexLn = false;
    merged.showLexBdb = false;
    merged.showLexTwot = false;
    merged.showLexGk = false;
    merged.showLexFreq = false;
  }

  if (src.bibleSortBy === 'title' || src.bibleSortBy === 'abbr') {
    if (!src.areaConfig || !src.areaConfig.bible) {
      merged.areaConfig.bible.moduleDisplay = src.bibleSortBy;
    }
  } else {
    merged.bibleSortBy = merged.areaConfig.bible.moduleDisplay === 'title' ? 'title' : 'abbr';
  }

  return merged;
}

function compareModules(a, b, sortBy) {
  const favDiff = Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite));
  if (favDiff !== 0) return favDiff;

  const primaryA = sortBy === 'title' ? (a.title || a.abbr || '') : (a.abbr || a.title || '');
  const primaryB = sortBy === 'title' ? (b.title || b.abbr || '') : (b.abbr || b.title || '');
  const primaryDiff = String(primaryA).localeCompare(String(primaryB), 'pt-BR', {
    sensitivity: 'base',
    numeric: true
  });
  if (primaryDiff !== 0) return primaryDiff;

  const secondaryA = sortBy === 'title' ? (a.abbr || '') : (a.title || '');
  const secondaryB = sortBy === 'title' ? (b.abbr || '') : (b.title || '');
  return String(secondaryA).localeCompare(String(secondaryB), 'pt-BR', {
    sensitivity: 'base',
    numeric: true
  });
}

function normalizeModuleIdentityText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    // Versão no nome não faz módulo diferente: "AquiferPT 1.1" e
    // "AquiferPT" são o mesmo módulo em versões diferentes.
    .replace(/\bv?\d+(?:\.\d+){1,3}\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Módulo repetido aparece uma vez só (pedido do Fabio, 19/12/2026:
 * AquiferPT duas vezes idêntico no seletor, contando 166 com a
 * repetição). O registro nativo já esconde cópia de conteúdo
 * idêntico (mesmo SHA-256); o que sobrava eram versões diferentes
 * do mesmo módulo (mesma abreviação e mesmo título originais, ex.:
 * Aquifer v1.0 e v1.1 no tablet) e qualquer repetição que o nativo
 * não alcançou. Aqui a lista de cada área (Bíblias, Comentários,
 * Dicionários — seletor e contagens saem dela) agrupa:
 *   1. mesmo conteúdo (contentHash igual), ou
 *   2. mesmo módulo (formato + abreviação + título originais +
 *      idioma + Strong iguais),
 * e mostra um só: o arquivo mais recente (a versão mais nova, pois
 * o registro não expõe a versão do módulo); empatando a data,
 * favorito e nome sem sufixo de download repetido. Favorito e nome
 * personalizado da cópia escondida são herdados pelo mostrado.
 * Nenhum arquivo é apagado nem o registro é mexido: os caminhos
 * escondidos ficam anotados em duplicatePaths do módulo mostrado,
 * e Configurações → Módulos continua listando os arquivos.
 */
function dedupeRepeatedModules(modules) {
  const list = Array.isArray(modules) ? modules : [];
  const keptByKey = new Map();
  const orderedIndexByKey = new Map();
  const ordered = [];

  const identityKey = (mod) => {
    if (!mod || !mod.path || mod.path === WIKIPEDIA_DICT_PATH) return '';
    const hash = String(mod.contentHash || '').trim();
    if (hash) return `hash|${mod.resourceKind || ''}|${mod.formatId || ''}|${hash}`;
    const abbr = normalizeModuleIdentityText(mod.originalAbbr || mod.abbr);
    const title = normalizeModuleIdentityText(mod.originalTitle || mod.title);
    if (!abbr || !title) return '';
    return [
      'modulo',
      mod.resourceKind || '',
      mod.formatId || '',
      abbr,
      title,
      String(mod.language || '').toLowerCase(),
      mod.hasStrongs ? 'strong' : ''
    ].join('|');
  };

  const preference = (mod) => {
    let score = 0;
    if (mod.isFavorite) score += 100;
    const fileName = String(mod.fileName || mod.path || '');
    if (!/\(\d+\)(\.[a-z0-9]+)+$/i.test(fileName)
        && !/[_ -]\d+(\.[a-z0-9]+)+$/i.test(fileName)) score += 1;
    return score;
  };

  const isPreferred = (candidate, current) => {
    // Versão mais nova primeiro: a v1.1 baixada depois costuma vir
    // com sufixo "(1)" no nome e mesmo assim é a que fica.
    const modifiedDiff = (Number(candidate.lastModified) || 0)
      - (Number(current.lastModified) || 0);
    if (modifiedDiff !== 0) return modifiedDiff > 0;
    const scoreDiff = preference(candidate) - preference(current);
    if (scoreDiff !== 0) return scoreDiff > 0;
    return String(candidate.path || '').length < String(current.path || '').length;
  };

  for (const mod of list) {
    const key = identityKey(mod);
    if (!key) {
      ordered.push(mod);
      continue;
    }
    const kept = keptByKey.get(key);
    if (!kept) {
      const entry = { ...mod, duplicatePaths: [...(mod.duplicatePaths || [])] };
      keptByKey.set(key, entry);
      orderedIndexByKey.set(key, ordered.length);
      ordered.push(entry);
      continue;
    }
    const winner = isPreferred(mod, kept) ? mod : kept;
    const loser = winner === mod ? kept : mod;
    const duplicatePaths = [
      ...(kept.duplicatePaths || []),
      ...(mod.duplicatePaths || []),
      loser.path
    ].filter((path, idx, arr) => path && path !== winner.path && arr.indexOf(path) === idx);
    const entry = {
      ...winner,
      isFavorite: Boolean(winner.isFavorite || loser.isFavorite),
      ...(loser.hasCustomLabel && !winner.hasCustomLabel
        ? { abbr: loser.abbr, title: loser.title, hasCustomLabel: true }
        : {}),
      duplicatePaths
    };
    keptByKey.set(key, entry);
    ordered[orderedIndexByKey.get(key)] = entry;
  }

  return ordered;
}

/** Caminho mostrado que representa um caminho escondido como repetido. */
function representativeModulePath(modules, path) {
  if (!path) return '';
  const list = Array.isArray(modules) ? modules : [];
  if (list.some((m) => m && m.path === path)) return path;
  const kept = list.find((m) => m && Array.isArray(m.duplicatePaths)
    && m.duplicatePaths.includes(path));
  return kept ? kept.path : '';
}

const persisted = loadPersisted();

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

function applyModuleOverride(mod) {
  if (!mod || !mod.path) return mod;
  const ov = state.moduleOverrides[mod.path];
  if (!ov || typeof ov !== 'object') {
    return {
      ...mod,
      originalAbbr: mod.abbr || '',
      originalTitle: mod.title || '',
      hasCustomLabel: false
    };
  }
  const customAbbr = typeof ov.abbr === 'string' ? ov.abbr.trim() : '';
  const customTitle = typeof ov.title === 'string' ? ov.title.trim() : '';
  return {
    ...mod,
    originalAbbr: mod.abbr || '',
    originalTitle: mod.title || '',
    abbr: customAbbr || mod.abbr || '',
    title: customTitle || mod.title || '',
    hasCustomLabel: Boolean(customAbbr || customTitle)
  };
}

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
let modulesListVersion = 0;
let moduleOverridesVersion = 0;
const areaModulesCache = new Map();

function areaModulesCacheKey(area, sortBy) {
  const prefs = state.prefs || {};
  return [
    area, modulesListVersion, moduleOverridesVersion, sortBy,
    JSON.stringify(prefs.moduleDisplay || {}),
    prefs.bibleSortBy || '',
    prefs.wikipediaFavorite ? 1 : 0
  ].join('|');
}

function memoizedAreaModules(area, sortBy, build) {
  const key = areaModulesCacheKey(area, sortBy);
  const hit = areaModulesCache.get(key);
  if (hit) return hit.slice();
  const built = build();
  for (const oldKey of [...areaModulesCache.keys()]) {
    if (oldKey.startsWith(`${area}|`)) areaModulesCache.delete(oldKey);
  }
  areaModulesCache.set(key, built);
  return built.slice();
}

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
    moduleOverridesVersion++;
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
    moduleOverridesVersion++;
    lastSharedSnapshot = {
      prefs: JSON.parse(JSON.stringify(nextPrefs)),
      moduleOverrides: JSON.parse(JSON.stringify(nextOverrides))
    };
    eventBus.emit(EVENTS.PREFS_CHANGED, store.getPrefs());
  } finally {
    applyingRemotePrefs = false;
  }
}

function sourcesSignature(sources, modules) {
  const src = Array.isArray(sources) ? sources : [];
  const mods = Array.isArray(modules) ? modules : [];
  if (!src.length && !mods.length) return '';
  const srcPart = src.map((s) => String((s && (s.path || s.id)) || '')).join('|');
  const modPart = mods
    .map((m) => `${(m && m.path) || ''}:${(m && m.isFavorite) ? 1 : 0}`)
    .join('|');
  return `${srcPart}#${modPart}`;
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
    moduleOverridesVersion++;
    persistSharedPrefs();
    announceSharedStateChanged();
    eventBus.emit(EVENTS.PREFS_CHANGED, this.getPrefs());
  },

  clearModuleOverride(modulePath) {
    const p = String(modulePath || '').trim();
    if (!p || !state.moduleOverrides[p]) return;
    delete state.moduleOverrides[p];
    moduleOverridesVersion++;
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
    modulesListVersion++;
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
      state.activeModulePath = bibles.length > 0 ? bibles[0].path : '';
      changed = true;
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
      const fallback = chosenExists
        ? dicts.find((m) => m.path === chosenPath)
        : pickDefaultDictionary(dicts);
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

    const commentaries = this.getCommentaries();
    const cmtRepresentative = representativeModulePath(commentaries, state.activeCommentaryPath);
    if (cmtRepresentative && cmtRepresentative !== state.activeCommentaryPath) {
      state.activeCommentaryPath = cmtRepresentative;
      changed = true;
    }
    const cmtExists = commentaries.some((m) => m.path === state.activeCommentaryPath);
    if (!cmtExists) {
      state.activeCommentaryPath = commentaries.length > 0 ? commentaries[0].path : '';
      changed = true;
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
    return memoizedAreaModules('bible', sortBy, () =>
      dedupeRepeatedModules(state.modules
        .filter((m) => m.resourceKind === 'bible')
        .map(applyModuleOverride))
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
    return memoizedAreaModules('dictionary', sortBy, () => {
    const localDicts = state.modules
      .filter((m) => m && m.resourceKind === 'dictionary' && !m.isWikipedia && !isBlockedDictionaryModule(m))
      .map(applyModuleOverride);

    const wikiMod = applyModuleOverride({
      ...WIKIPEDIA_DICT_MODULE,
      isFavorite: Boolean(state.prefs && state.prefs.wikipediaFavorite)
    });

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
    const target = (chosenPath && dicts.find((m) => m.path === chosenPath))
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
    return memoizedAreaModules('commentary', sortBy, () =>
      dedupeRepeatedModules(state.modules
        .filter((m) => m.resourceKind === 'commentary')
        .map(applyModuleOverride))
        .sort((a, b) => compareModules(a, b, sortBy)));
  },

  getActiveCommentary() {
    const list = this.getCommentaries();
    if (!list.length) return null;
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

import { eventBus, EVENTS } from './events.js';
import {
  WIKIPEDIA_DICT_PATH,
  WIKIPEDIA_DICT_MODULE
} from '../formats/wikipedia-service.js';

const STORAGE_KEY = 'estudo_biblico_v1_state';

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
  { id: 'serif', label: 'Literata (Serifa)', css: "'Literata', Georgia, 'Noto Serif', serif" },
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
  { id: 'source_sans', label: 'Source Sans (Editorial limpa)', css: "'Source Sans 3', 'Source Sans Pro', 'Inter', 'Noto Sans', sans-serif" },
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
  clear_bible: true,
  centerblc_lxx: true,
  stepbible_data: true,
  etcbc_peshitta: true,
  bibcrit: true,
  etcbc_bhsa: true,
  opentext_nt: true,
  openscriptures_hebrew_lexicon: true,
  chjensen_semantic_roles: true,
  centerblc_n1904: true,
  nuberea_unified_grammar: true,
  biblical_sacrifices: true
});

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
  lineHeight: 1.72,
  lineSpacing: 'normal',
  verseGap: 6,
  // Padrão do documento de design: leitura em Literata, alinhada à esquerda.
  // Justificado é só opção do usuário (com hifenização pt-BR na leitura).
  fontFamily: 'serif',
  justifyText: false,
  titleAlign: 'left',
  readerMargin: 'medium',
  showDeuterocanon: true,
  deuterocanonSource: 'auto',
  fillMissingEpigraphs: true,
  epigraphSource: 'auto',
  wikipediaFavorite: false,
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
    originalBadgeFilters: {
      ...DEFAULT_ORIGINAL_BADGE_FILTERS,
      ...(basePrefs.originalBadgeFilters || {}),
      ...(src.originalBadgeFilters && typeof src.originalBadgeFilters === 'object' ? src.originalBadgeFilters : {})
    },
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

  if (!READER_FONTS.some((f) => f.id === merged.fontFamily)) {
    merged.fontFamily = DEFAULT_PREFS.fontFamily;
  }
  merged.justifyText = Boolean(merged.justifyText);

  merged.fontSize = clampInt(merged.fontSize, 13, 34, 19);
  merged.titleFontSize = clampInt(merged.titleFontSize, 16, 44, 26);
  merged.epigraphFontSize = clampInt(merged.epigraphFontSize, 12, 34, 18);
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

const persisted = loadPersisted();

const state = {
  hasStoragePermission: false,
  sources: [],
  modules: [],
  moduleOverrides: (persisted.moduleOverrides && typeof persisted.moduleOverrides === 'object')
    ? { ...persisted.moduleOverrides }
    : {},
  activeMode: normalizeMode(persisted.activeMode),
  activeModulePath: typeof persisted.activeModulePath === 'string' ? persisted.activeModulePath : '',
  activeDictionaryPath: typeof persisted.activeDictionaryPath === 'string' ? persisted.activeDictionaryPath : '',
  activeCommentaryPath: typeof persisted.activeCommentaryPath === 'string' ? persisted.activeCommentaryPath : '',
  book: Number(persisted.book) > 0 ? Number(persisted.book) : 1,
  chapter: Number(persisted.chapter) > 0 ? Number(persisted.chapter) : 1,
  verse: Number(persisted.verse) > 0 ? Number(persisted.verse) : 1,
  prefs: mergePrefs(DEFAULT_PREFS, persisted.prefs || {}),
  booksCache: new Map(),
  chaptersCache: new Map()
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

function persistNow() {
  try {
    const payload = {
      activeMode: state.activeMode,
      activeModulePath: state.activeModulePath,
      activeDictionaryPath: state.activeDictionaryPath,
      activeCommentaryPath: state.activeCommentaryPath,
      book: state.book,
      chapter: state.chapter,
      verse: state.verse,
      prefs: state.prefs,
      moduleOverrides: state.moduleOverrides
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (err) {
    // Ignora caso storage esteja indisponível
  }
}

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
    persistNow();
    eventBus.emit(EVENTS.PREFS_CHANGED, this.getPrefs());
  },

  clearModuleOverride(modulePath) {
    const p = String(modulePath || '').trim();
    if (!p || !state.moduleOverrides[p]) return;
    delete state.moduleOverrides[p];
    persistNow();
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
    persistNow();
    eventBus.emit(EVENTS.MODE_CHANGED, next);
  },

  updatePrefs(partial) {
    state.prefs = mergePrefs(state.prefs, partial);
    persistNow();
    eventBus.emit(EVENTS.PREFS_CHANGED, this.getPrefs());
  },

  setSourcesAndModules(sources, modules) {
    state.sources = Array.isArray(sources) ? sources : [];
    state.modules = Array.isArray(modules) ? modules : [];

    let changed = false;

    const bibles = this.getBibles();
    const bibleExists = bibles.some((m) => m.path === state.activeModulePath);
    if (!bibleExists) {
      state.activeModulePath = bibles.length > 0 ? bibles[0].path : '';
      changed = true;
    }

    const dicts = this.getDictionaries();
    const dictExists = dicts.some((m) => m.path === state.activeDictionaryPath);
    if (!dictExists) {
      state.activeDictionaryPath = dicts.length > 0 ? dicts[0].path : '';
      changed = true;
    }

    const commentaries = this.getCommentaries();
    const cmtExists = commentaries.some((m) => m.path === state.activeCommentaryPath);
    if (!cmtExists) {
      state.activeCommentaryPath = commentaries.length > 0 ? commentaries[0].path : '';
      changed = true;
    }

    if (changed) {
      persistNow();
    }

    eventBus.emit(EVENTS.SOURCES_UPDATED, {
      sources: state.sources,
      modules: state.modules
    });
  },

  setModulesOnly(modules) {
    this.setSourcesAndModules(state.sources, modules);
  },

  getBibles() {
    const sortBy = this.getAreaModuleDisplay('bible');
    return state.modules
      .filter((m) => m.resourceKind === 'bible')
      .map(applyModuleOverride)
      .sort((a, b) => compareModules(a, b, sortBy));
  },

  getActiveBible() {
    const bibles = this.getBibles();
    if (!bibles.length) return null;
    return bibles.find((m) => m.path === state.activeModulePath) || bibles[0];
  },

  setActiveModule(modulePath) {
    if (!modulePath || modulePath === state.activeModulePath) return;
    state.activeModulePath = modulePath;
    persistNow();
    eventBus.emit(EVENTS.MODULE_CHANGED, this.getActiveBible());
  },

  getDictionaries() {
    const sortBy = this.getAreaModuleDisplay('dictionary');
    const localDicts = state.modules
      .filter((m) => m && m.resourceKind === 'dictionary' && !m.isWikipedia && !isBlockedDictionaryModule(m))
      .map(applyModuleOverride);

    const wikiMod = applyModuleOverride({
      ...WIKIPEDIA_DICT_MODULE,
      isFavorite: Boolean(state.prefs && state.prefs.wikipediaFavorite)
    });

    return [...localDicts, wikiMod].sort((a, b) => compareModules(a, b, sortBy));
  },

  getActiveDictionary() {
    const dicts = this.getDictionaries();
    if (!dicts.length) return null;
    if (state.activeDictionaryPath === WIKIPEDIA_DICT_PATH) {
      return dicts.find((m) => m.path === WIKIPEDIA_DICT_PATH) || dicts[0];
    }
    return dicts.find((m) => m.path === state.activeDictionaryPath) || dicts[0];
  },

  setActiveDictionary(modulePath, { silent = false } = {}) {
    if (!modulePath || modulePath === state.activeDictionaryPath) return;
    state.activeDictionaryPath = modulePath;
    persistNow();
    if (!silent) {
      eventBus.emit(EVENTS.DICT_CHANGED, this.getActiveDictionary());
    }
  },

  getCommentaries() {
    const sortBy = this.getAreaModuleDisplay('commentary');
    return state.modules
      .filter((m) => m.resourceKind === 'commentary')
      .map(applyModuleOverride)
      .sort((a, b) => compareModules(a, b, sortBy));
  },

  getActiveCommentary() {
    const list = this.getCommentaries();
    if (!list.length) return null;
    return list.find((m) => m.path === state.activeCommentaryPath) || list[0];
  },

  setActiveCommentary(modulePath, { silent = false } = {}) {
    if (!modulePath || modulePath === state.activeCommentaryPath) return;
    state.activeCommentaryPath = modulePath;
    persistNow();
    if (!silent) {
      eventBus.emit(EVENTS.COMMENTARY_CHANGED, this.getActiveCommentary());
    }
  },

  setLocation(book, chapter, verse = 1) {
    const nextBook = Number(book) || 1;
    const nextChapter = Number(chapter) || 1;
    const nextVerse = Number(verse) > 0 ? Math.trunc(Number(verse)) : 1;
    state.book = nextBook;
    state.chapter = nextChapter;
    state.verse = nextVerse;
    persistNow();
    eventBus.emit(EVENTS.LOCATION_CHANGED, {
      book: nextBook,
      chapter: nextChapter,
      verse: nextVerse
    });
  },

  setActiveVerse(verse, { silent = false } = {}) {
    const nextVerse = Number(verse) > 0 ? Math.trunc(Number(verse)) : 1;
    if (nextVerse === state.verse) return;
    state.verse = nextVerse;
    persistNow();
    if (!silent) {
      eventBus.emit(EVENTS.VERSE_CHANGED, {
        book: state.book,
        chapter: state.chapter,
        verse: nextVerse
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

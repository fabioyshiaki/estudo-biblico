/**
 * Catálogo de preferências do leitor (lote A23a): temas, fontes,
 * espaçamentos, filtros de etiquetas, padrões e a fusão/migração de
 * preferências salvas. Funções puras: entrada é o objeto salvo (ou
 * parcial), saída é preferência completa e válida; nenhuma chave de
 * preferência muda — os padrões são os mesmos de antes do fatiamento.
 */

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

export const DEFAULT_PREFS = Object.freeze({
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


export function normalizeMode(mode) {
  if (mode === 'dictionary' || mode === 'commentary') return mode;
  return 'bible';
}

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function mergePrefs(basePrefs, incoming = {}) {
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

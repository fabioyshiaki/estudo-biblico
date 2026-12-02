/**
 * Catálogo Central de Capacidades dos Módulos (Bíblias e Dicionários).
 * Armazena detecção automática por amostragem, sobrescritas manuais travadas,
 * prioridades de dicionários por tipo de chave, Bíblias de apoio linguístico (AT/NT)
 * e Conjuntos Salvos (Presets) de Exegese.
 */

import { classifyCompanionDictionary } from '../formats/companion-dicts.js';

const CAPS_STORAGE_KEY = 'estudo_biblico_module_caps_v1';

export const CONTENT_LANGUAGES = Object.freeze([
  { id: 'pt', label: 'Português', shortLabel: 'PT' },
  { id: 'en', label: 'Inglês', shortLabel: 'EN' },
  { id: 'es', label: 'Espanhol', shortLabel: 'ES' },
  { id: 'el', label: 'Grego', shortLabel: 'GR' },
  { id: 'he', label: 'Hebraico / Aramaico', shortLabel: 'HB' },
  { id: 'la', label: 'Latim', shortLabel: 'LA' },
  { id: 'other', label: 'Outro idioma', shortLabel: 'Outro' }
]);

export const BIBLE_FEATURES = Object.freeze([
  { id: 'strong_h', label: 'Strong Hebraico (H)', shortLabel: 'Strong H', group: 'lex' },
  { id: 'strong_g', label: 'Strong Grego (G)', shortLabel: 'Strong G', group: 'lex' },
  { id: 'morph', label: 'Morfologia', shortLabel: 'Morf.', group: 'ling' },
  { id: 'lemma', label: 'Lema Original', shortLabel: 'Lema', group: 'lex' },
  { id: 'interlinear', label: 'Interlinear', shortLabel: 'Interlinear', group: 'ling' },
  { id: 'louw_nida', label: 'Louw-Nida (LN)', shortLabel: 'Louw-Nida', group: 'lex' },
  { id: 'twot', label: 'TWOT', shortLabel: 'TWOT', group: 'lex' },
  { id: 'bdb', label: 'BDB', shortLabel: 'BDB', group: 'lex' },
  { id: 'gk', label: 'GK / HGK', shortLabel: 'GK/HGK', group: 'lex' },
  { id: 'fs', label: 'Figuras de Linguagem (FS)', shortLabel: 'Figuras FS', group: 'lex' },
  { id: 'shebanq', label: 'ETCBC / SHEBANQ', shortLabel: 'SHEBANQ', group: 'ling' },
  { id: 'footnotes', label: 'Notas de Rodapé', shortLabel: 'Notas', group: 'study' },
  { id: 'red_letter', label: 'Palavras de Jesus', shortLabel: 'Pal. Jesus', group: 'study' },
  { id: 'headings', label: 'Títulos de Seção', shortLabel: 'Títulos', group: 'study' }
]);

export const BIBLE_SCOPES = Object.freeze([
  { id: 'full', label: 'Bíblia Completa (AT + NT)', shortLabel: 'AT + NT' },
  { id: 'ot', label: 'Somente Antigo Testamento', shortLabel: 'Só AT' },
  { id: 'nt', label: 'Somente Novo Testamento', shortLabel: 'Só NT' },
  { id: 'partial', label: 'Parcial / Seleto', shortLabel: 'Parcial' }
]);

export const DICT_KEYS = Object.freeze([
  { id: 'word_pt', label: 'Palavras em Português', shortLabel: 'Pal. PT', group: 'lang' },
  { id: 'word_en', label: 'Palavras em Inglês', shortLabel: 'Pal. EN', group: 'lang' },
  { id: 'word_es', label: 'Palavras em Espanhol', shortLabel: 'Pal. ES', group: 'lang' },
  { id: 'strong_h', label: 'Strong Hebraico (H)', shortLabel: 'Strong H', group: 'code' },
  { id: 'strong_g', label: 'Strong Grego (G)', shortLabel: 'Strong G', group: 'code' },
  { id: 'lemma_grk', label: 'Lema Grego', shortLabel: 'Grego', group: 'orig' },
  { id: 'lemma_heb', label: 'Lema Hebraico / Aramaico', shortLabel: 'Hebraico', group: 'orig' },
  { id: 'morph_grk', label: 'Morfologia Grega', shortLabel: 'Morf. GR', group: 'morph' },
  { id: 'morph_heb', label: 'Morfologia Hebraica', shortLabel: 'Morf. HB', group: 'morph' },
  { id: 'louw_nida', label: 'Louw-Nida (LN)', shortLabel: 'Louw-Nida', group: 'code' },
  { id: 'twot', label: 'TWOT', shortLabel: 'TWOT', group: 'code' },
  { id: 'bdb', label: 'BDB', shortLabel: 'BDB', group: 'code' },
  { id: 'gk', label: 'GK / HGK', shortLabel: 'GK/HGK', group: 'code' },
  { id: 'fs', label: 'Figuras de Linguagem (FS)', shortLabel: 'Figuras FS', group: 'code' },
  { id: 'verse_ref', label: 'Indexado por Versículo', shortLabel: 'Por Vers.', group: 'other' }
]);

export const DICT_PROFILES = Object.freeze([
  { id: 'lexicon', label: 'Léxico Original (Grego/Hebraico)' },
  { id: 'bible_dict', label: 'Dicionário Bíblico / Enciclopédia' },
  { id: 'theological', label: 'Dicionário Teológico' },
  { id: 'grammar', label: 'Gramática / Morfologia' },
  { id: 'language_dict', label: 'Dicionário da Língua' },
  { id: 'illustrated', label: 'Ilustrado por Versículo (_br)' },
  { id: 'internal', label: 'Dicionário Interno de Módulo' }
]);

export const PRIORITY_KEY_TYPES = Object.freeze([
  { id: 'strong_h', label: 'Strong Hebraico (H)' },
  { id: 'strong_g', label: 'Strong Grego (G)' },
  { id: 'lemma_heb', label: 'Lema Hebraico / Aramaico' },
  { id: 'lemma_grk', label: 'Lema Grego' },
  { id: 'morph_grk', label: 'Morfologia Grega' },
  { id: 'morph_heb', label: 'Morfologia Hebraica' },
  { id: 'louw_nida', label: 'Louw-Nida (LN)' },
  { id: 'twot', label: 'TWOT' },
  { id: 'bdb', label: 'BDB' },
  { id: 'gk', label: 'GK / HGK' },
  { id: 'fs', label: 'Figuras de Linguagem (FS)' },
  { id: 'word_pt', label: 'Palavras em Português' },
  { id: 'word_en', label: 'Palavras em Inglês' },
  { id: 'word_es', label: 'Palavras em Espanhol' }
]);

const VALID_LANG_IDS = new Set(CONTENT_LANGUAGES.map((l) => l.id));
const VALID_BIBLE_FEAT_IDS = new Set(BIBLE_FEATURES.map((f) => f.id));
const VALID_BIBLE_SCOPE_IDS = new Set(BIBLE_SCOPES.map((s) => s.id));
const VALID_DICT_KEY_IDS = new Set(DICT_KEYS.map((k) => k.id));
const VALID_DICT_PROFILE_IDS = new Set(DICT_PROFILES.map((p) => p.id));

let memoryStore = null;
const changeListeners = new Set();

function createEmptyStore() {
  return {
    version: 1,
    profiles: {}, // modulePath -> profile object
    priorities: {}, // keyType -> [modulePath, ...]
    presets: [], // [{ id, name, biblePath, supportOtPath, supportNtPath, dictPaths, layoutMode, swapped, updatedAt }]
    settings: {
      supportBibleOtPath: '',
      supportBibleNtPath: ''
    }
  };
}

function loadStore() {
  if (memoryStore) return memoryStore;
  try {
    const raw = window.localStorage.getItem(CAPS_STORAGE_KEY);
    if (!raw) {
      memoryStore = createEmptyStore();
      return memoryStore;
    }
    const parsed = JSON.parse(raw);
    memoryStore = {
      version: 1,
      profiles: parsed && parsed.profiles && typeof parsed.profiles === 'object' ? parsed.profiles : {},
      priorities: parsed && parsed.priorities && typeof parsed.priorities === 'object' ? parsed.priorities : {},
      presets: Array.isArray(parsed && parsed.presets) ? parsed.presets : [],
      settings: {
        supportBibleOtPath: (parsed && parsed.settings && typeof parsed.settings.supportBibleOtPath === 'string')
          ? parsed.settings.supportBibleOtPath
          : '',
        supportBibleNtPath: (parsed && parsed.settings && typeof parsed.settings.supportBibleNtPath === 'string')
          ? parsed.settings.supportBibleNtPath
          : ''
      }
    };
    return memoryStore;
  } catch (err) {
    memoryStore = createEmptyStore();
    return memoryStore;
  }
}

function saveStore() {
  const st = loadStore();
  try {
    window.localStorage.setItem(CAPS_STORAGE_KEY, JSON.stringify(st));
  } catch (err) {
    // Ignora se localStorage estiver cheio ou indisponível
  }
  for (const fn of changeListeners) {
    try { fn(); } catch (err) { /* noop */ }
  }
}

export function onCapabilitiesChanged(listener) {
  if (typeof listener !== 'function') return () => {};
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

function normText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function normalizeLangCode(rawLang, fallbackHaystack = '') {
  const raw = normText(rawLang).trim();
  if (/^(pt|por|portug|bra)/.test(raw)) return 'pt';
  if (/^(en|eng|ingl)/.test(raw)) return 'en';
  if (/^(es|spa|esp)/.test(raw)) return 'es';
  if (/^(el|gr|gre|grc|grec)/.test(raw)) return 'el';
  if (/^(he|heb|iw|arc|aram)/.test(raw)) return 'he';
  if (/^(la|lat)/.test(raw)) return 'la';

  const hay = normText(fallbackHaystack);
  if (/\b(pt|pt-br|portugues|almeida|ara|arc|acf|nvi|ntlh|naa|nvt|kjf|blt|tb|vfl|champlin|priberam|aurelio|houaiss|dicionario)\b|_br\b/.test(hay)) {
    return 'pt';
  }
  if (/\b(esp|rvr|rv60|rv1960|nbla|lbla|dhh|nvi-es|espanol|diccionario)\b/.test(hay)) {
    return 'es';
  }
  if (/\b(ugnt|sblgnt|na28|na27|ubs4|ubs5|byz|tr|tisch|lxx|septuagint|greek|grego)\b/.test(hay)) {
    return 'el';
  }
  if (/\b(bhs|wlc|wtt|oshb|masoret|hebrew|hebraico|tanakh)\b/.test(hay)) {
    return 'he';
  }
  if (/\b(vulg|vulgate|vulgata|latin)\b/.test(hay)) {
    return 'la';
  }
  if (/\b(kjv|esv|nasb|niv|nkjv|asv|rsv|nrsv|net|csb|web|ylt|amp|english|strongs?|thayer|bdb|easton|smith|vine|fausset|hitchcock|isbe|twot|louw)\b/.test(hay)) {
    return 'en';
  }
  return '';
}

export function inferQuickProfile(mod) {
  if (!mod || !mod.path) return null;
  const isDict = mod.resourceKind === 'dictionary' || Boolean(mod.isInternalDictionary);
  const hay = `${mod.abbr || ''} ${mod.title || ''} ${mod.fileName || ''} ${mod.description || ''}`;
  const nHay = normText(hay);
  const lang = normalizeLangCode(mod.language, hay);

  if (!isDict) {
    const features = new Set();
    if (mod.hasStrongs || /\b(strong|str|\+s|\+str)\b/.test(nHay)) {
      if (!/\b(nt|ugnt|gnt|na28|tr|byz)\b/.test(nHay)) features.add('strong_h');
      if (!/\b(at|ot|bhs|wlc|wtt|lxx)\b/.test(nHay)) features.add('strong_g');
      if (!features.size) {
        features.add('strong_h');
        features.add('strong_g');
      }
    }
    if (/\b(morph|morf|rmac|robinson|etcbc|shebanq|ugnt|bhs|wlc)\b/.test(nHay)) features.add('morph');
    if (/\b(interlinear|int|etcbc|shebanq)\b/.test(nHay)) features.add('interlinear');
    if (/\b(shebanq|etcbc)\b/.test(nHay)) features.add('shebanq');
    if (/\b(louw|nida)\b/.test(nHay)) features.add('louw_nida');
    if (/\btwot\b/.test(nHay)) features.add('twot');
    if (/\bbdb\b/.test(nHay)) features.add('bdb');
    if (/\b(gk|hgk)\b/.test(nHay)) features.add('gk');
    if (/\b(fs|bullinger|figuras)\b/.test(nHay)) features.add('fs');

    let scope = 'full';
    if (/\b(nt|ugnt|sblgnt|na28|na27|ubs[45]|byz|textus|novo testamento|new testament)\b/.test(nHay) && !/\b(at|ot|antigo)\b/.test(nHay)) {
      scope = 'nt';
    } else if (/\b(at|ot|bhs|wlc|wtt|oshb|lxx|septuagint|antigo testamento|old testament)\b/.test(nHay) && !/\b(nt|novo)\b/.test(nHay)) {
      scope = 'ot';
    }

    return {
      kind: 'bible',
      path: mod.path,
      language: lang,
      scope,
      features: Array.from(features),
      source: 'heuristic',
      manual: false,
      samples: [],
      scannedAt: 0,
      updatedAt: 0
    };
  }

  // Heurística para Dicionários
  const keys = new Set();
  let profile = 'bible_dict';

  const compCat = classifyCompanionDictionary(mod);
  if (compCat) {
    profile = 'illustrated';
    keys.add('verse_ref');
    keys.add('word_pt');
  } else if (mod.isInternalDictionary) {
    profile = 'internal';
    if (/\b(fs|figur)/.test(nHay)) keys.add('fs');
  }

  if (mod.hasStrongs || /\b(strongs?|sec)\b/.test(nHay)) {
    keys.add('strong_h');
    keys.add('strong_g');
    profile = 'lexicon';
  }
  if (/\btwot\b/.test(nHay)) {
    keys.add('twot');
    keys.add('strong_h');
    profile = 'theological';
  }
  if (/\bbdb\b/.test(nHay)) {
    keys.add('bdb');
    keys.add('strong_h');
    keys.add('lemma_heb');
    profile = 'lexicon';
  }
  if (/\b(louw|nida)\b/.test(nHay)) {
    keys.add('louw_nida');
    keys.add('lemma_grk');
    profile = 'lexicon';
  }
  if (/\b(thayer|bdag|abbott|mounce|friberg|gingrich|lsj|liddell|greek|grego|rusconi|vine)\b/.test(nHay)) {
    keys.add('lemma_grk');
    if (/\b(strong|thayer|vine)\b/.test(nHay)) keys.add('strong_g');
    profile = 'lexicon';
  }
  if (/\b(gesenius|halot|hebrew|hebraico|kirst|aramaic|aramaico)\b/.test(nHay)) {
    keys.add('lemma_heb');
    if (/\b(strong|gesenius)\b/.test(nHay)) keys.add('strong_h');
    profile = 'lexicon';
  }
  if (/\b(morph|morf|rmac|robinson|gramat|grammar)\b/.test(nHay)) {
    if (/\b(heb|bhs|wlc|ot|at)\b/.test(nHay)) keys.add('morph_heb');
    else keys.add('morph_grk');
    profile = 'grammar';
  }
  if (/\b(priberam|aurelio|houaiss|michaelis|dicio|webster|oxford|merriam|rae)\b/.test(nHay)) {
    profile = 'language_dict';
  }
  if (/\b(gk|hgk|goodrick|kohlenberger)\b/.test(nHay)) {
    keys.add('gk');
    profile = 'lexicon';
  }
  if (/\b(fs|bullinger|figuras)\b/.test(nHay)) {
    keys.add('fs');
  }

  if (!keys.size) {
    if (lang === 'pt') keys.add('word_pt');
    else if (lang === 'es') keys.add('word_es');
    else if (lang === 'en') keys.add('word_en');
  }

  return {
    kind: 'dictionary',
    path: mod.path,
    language: lang,
    profile,
    keys: Array.from(keys),
    source: 'heuristic',
    manual: false,
    samples: [],
    scannedAt: 0,
    updatedAt: 0
  };
}

export function getModuleProfile(modOrPath) {
  const path = typeof modOrPath === 'string' ? modOrPath : (modOrPath && modOrPath.path) || '';
  if (!path) return null;

  const st = loadStore();
  const saved = st.profiles[path];
  if (saved) {
    return {
      ...saved,
      features: Array.isArray(saved.features) ? saved.features.slice() : [],
      keys: Array.isArray(saved.keys) ? saved.keys.slice() : [],
      samples: Array.isArray(saved.samples) ? saved.samples.slice() : []
    };
  }

  if (typeof modOrPath === 'object' && modOrPath) {
    return inferQuickProfile(modOrPath);
  }
  return null;
}

export function hasScannedProfile(modulePath) {
  if (!modulePath) return false;
  const st = loadStore();
  const rec = st.profiles[modulePath];
  return Boolean(rec && (rec.source === 'auto' || rec.source === 'manual'));
}

export function saveAutoModuleProfile(modulePath, detected, { forceOverwriteManual = false } = {}) {
  if (!modulePath || !detected) return null;
  const st = loadStore();
  const existing = st.profiles[modulePath];

  if (existing && existing.manual && !forceOverwriteManual) {
    // Preserva 100% das marcações manuais do usuário, atualizando apenas amostras e carimbo de varredura
    st.profiles[modulePath] = {
      ...existing,
      samples: Array.isArray(detected.samples) && detected.samples.length ? detected.samples.slice(0, 8) : (existing.samples || []),
      scannedAt: Date.now()
    };
    saveStore();
    return st.profiles[modulePath];
  }

  const isDict = detected.kind === 'dictionary';
  const cleanLang = VALID_LANG_IDS.has(detected.language) ? detected.language : '';

  st.profiles[modulePath] = isDict
    ? {
        kind: 'dictionary',
        path: modulePath,
        language: cleanLang,
        profile: VALID_DICT_PROFILE_IDS.has(detected.profile) ? detected.profile : 'bible_dict',
        keys: Array.from(new Set((detected.keys || []).filter((k) => VALID_DICT_KEY_IDS.has(k)))),
        source: 'auto',
        manual: false,
        samples: Array.isArray(detected.samples) ? detected.samples.slice(0, 8) : [],
        scannedAt: Date.now(),
        updatedAt: Date.now()
      }
    : {
        kind: 'bible',
        path: modulePath,
        language: cleanLang,
        scope: VALID_BIBLE_SCOPE_IDS.has(detected.scope) ? detected.scope : 'full',
        features: Array.from(new Set((detected.features || []).filter((f) => VALID_BIBLE_FEAT_IDS.has(f)))),
        source: 'auto',
        manual: false,
        samples: Array.isArray(detected.samples) ? detected.samples.slice(0, 8) : [],
        scannedAt: Date.now(),
        updatedAt: Date.now()
      };

  saveStore();
  return st.profiles[modulePath];
}

export function saveManualModuleProfile(mod, patch = {}) {
  if (!mod || !mod.path) return null;
  const st = loadStore();
  const current = getModuleProfile(mod) || inferQuickProfile(mod);
  const isDict = current.kind === 'dictionary';

  const cleanLang = patch.language === ''
    ? ''
    : (VALID_LANG_IDS.has(patch.language) ? patch.language : current.language);

  st.profiles[mod.path] = isDict
    ? {
        kind: 'dictionary',
        path: mod.path,
        language: cleanLang,
        profile: VALID_DICT_PROFILE_IDS.has(patch.profile) ? patch.profile : (current.profile || 'bible_dict'),
        keys: Array.isArray(patch.keys)
          ? Array.from(new Set(patch.keys.filter((k) => VALID_DICT_KEY_IDS.has(k))))
          : (current.keys || []),
        source: 'manual',
        manual: true,
        samples: Array.isArray(patch.samples) ? patch.samples.slice(0, 8) : (current.samples || []),
        scannedAt: current.scannedAt || 0,
        updatedAt: Date.now()
      }
    : {
        kind: 'bible',
        path: mod.path,
        language: cleanLang,
        scope: VALID_BIBLE_SCOPE_IDS.has(patch.scope) ? patch.scope : (current.scope || 'full'),
        features: Array.isArray(patch.features)
          ? Array.from(new Set(patch.features.filter((f) => VALID_BIBLE_FEAT_IDS.has(f))))
          : (current.features || []),
        source: 'manual',
        manual: true,
        samples: Array.isArray(patch.samples) ? patch.samples.slice(0, 8) : (current.samples || []),
        scannedAt: current.scannedAt || 0,
        updatedAt: Date.now()
      };

  saveStore();
  return st.profiles[mod.path];
}

export function clearManualOverride(modulePath) {
  if (!modulePath) return;
  const st = loadStore();
  if (st.profiles[modulePath]) {
    delete st.profiles[modulePath];
    saveStore();
  }
}

// ============================================================================
// PRIORIZAÇÃO DE DICIONÁRIOS POR TIPO DE CHAVE
// ============================================================================

export function getPriorityListForKey(keyType) {
  const st = loadStore();
  const list = st.priorities[keyType];
  return Array.isArray(list) ? list.slice() : [];
}

export function setPriorityListForKey(keyType, paths) {
  if (!keyType) return;
  const st = loadStore();
  st.priorities[keyType] = Array.from(new Set((Array.isArray(paths) ? paths : []).filter(Boolean)));
  saveStore();
}

export function addPriorityItem(keyType, modulePath) {
  if (!keyType || !modulePath) return;
  const list = getPriorityListForKey(keyType);
  if (!list.includes(modulePath)) {
    list.push(modulePath);
    setPriorityListForKey(keyType, list);
  }
}

export function removePriorityItem(keyType, modulePath) {
  if (!keyType || !modulePath) return;
  const list = getPriorityListForKey(keyType).filter((p) => p !== modulePath);
  setPriorityListForKey(keyType, list);
}

export function movePriorityItem(keyType, modulePath, delta) {
  const list = getPriorityListForKey(keyType);
  const idx = list.indexOf(modulePath);
  if (idx < 0) return;
  const nextIdx = Math.max(0, Math.min(list.length - 1, idx + Number(delta || 0)));
  if (nextIdx === idx) return;
  const [item] = list.splice(idx, 1);
  list.splice(nextIdx, 0, item);
  setPriorityListForKey(keyType, list);
}

export function sortDictionariesByPriority(dictionaries, keyType, { preferLanguage = '' } = {}) {
  const list = Array.isArray(dictionaries) ? dictionaries.slice() : [];
  const prioList = keyType ? getPriorityListForKey(keyType) : [];
  const prioRank = new Map(prioList.map((p, i) => [p, i]));

  return list.sort((a, b) => {
    const ra = prioRank.has(a.path) ? prioRank.get(a.path) : 999999;
    const rb = prioRank.has(b.path) ? prioRank.get(b.path) : 999999;
    if (ra !== rb) return ra - rb;

    if (preferLanguage) {
      const pa = getModuleProfile(a);
      const pb = getModuleProfile(b);
      const la = pa && pa.language === preferLanguage ? 0 : 1;
      const lb = pb && pb.language === preferLanguage ? 0 : 1;
      if (la !== lb) return la - lb;
    }

    const favDiff = Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite));
    if (favDiff !== 0) return favDiff;
    return String(a.abbr || a.title || '').localeCompare(String(b.abbr || b.title || ''), 'pt-BR');
  });
}

export function filterCompatibleDictionaries(dictionaries, keyType, { languageFilter = 'all' } = {}) {
  const list = Array.isArray(dictionaries) ? dictionaries : [];
  const filtered = list.filter((mod) => {
    const prof = getModuleProfile(mod);
    if (!prof) return false;
    if (languageFilter && languageFilter !== 'all' && prof.language !== languageFilter) {
      return false;
    }
    if (!keyType || keyType === 'all') return true;
    return Array.isArray(prof.keys) && prof.keys.includes(keyType);
  });
  return sortDictionariesByPriority(filtered, keyType);
}

// ============================================================================
// BÍBLIAS DE APOIO LINGUÍSTICO (PONTE PARA BÍBLIAS SEM CÓDIGOS EMBUTIDOS)
// ============================================================================

export function getLinguisticSupportSettings() {
  const st = loadStore();
  return {
    supportBibleOtPath: st.settings.supportBibleOtPath || '',
    supportBibleNtPath: st.settings.supportBibleNtPath || ''
  };
}

export function setLinguisticSupportSettings({ supportBibleOtPath, supportBibleNtPath } = {}) {
  const st = loadStore();
  if (typeof supportBibleOtPath === 'string') st.settings.supportBibleOtPath = supportBibleOtPath;
  if (typeof supportBibleNtPath === 'string') st.settings.supportBibleNtPath = supportBibleNtPath;
  saveStore();
}

export function resolveSupportBibleForBook(bookId, bibles = [], excludePath = '') {
  const list = Array.isArray(bibles) ? bibles : [];
  if (!list.length) return null;

  const isOt = Number(bookId) <= 39;
  const cfg = getLinguisticSupportSettings();
  const wantedPath = isOt ? cfg.supportBibleOtPath : cfg.supportBibleNtPath;

  if (wantedPath && wantedPath !== excludePath) {
    const explicit = list.find((b) => b.path === wantedPath);
    if (explicit) return explicit;
  }

  // Fallback inteligente: escolhe automaticamente uma Bíblia compatível com o testamento que tenha Strong/Morfologia
  const scored = list
    .filter((b) => b.path !== excludePath)
    .map((b) => {
      const p = getModuleProfile(b);
      if (!p) return { mod: b, score: -1 };
      if (isOt && p.scope === 'nt') return { mod: b, score: -1 };
      if (!isOt && p.scope === 'ot') return { mod: b, score: -1 };
      const feats = new Set(p.features || []);
      let score = 0;
      if (isOt && feats.has('strong_h')) score += 40;
      if (!isOt && feats.has('strong_g')) score += 40;
      if (feats.has('morph')) score += 20;
      if (feats.has('interlinear')) score += 15;
      if (feats.has('lemma')) score += 10;
      if (b.isFavorite) score += 8;
      if (p.language === 'pt') score += 5;
      return { mod: b, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.length ? scored[0].mod : null;
}

// ============================================================================
// CONJUNTOS SALVOS (PRESETS DE EXEGESE)
// ============================================================================

export function listExegesisPresets() {
  const st = loadStore();
  return st.presets.slice().sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
}

export function saveExegesisPreset(preset) {
  if (!preset || !String(preset.name || '').trim()) return null;
  const st = loadStore();
  const id = preset.id || `exg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const record = {
    id,
    name: String(preset.name).trim().slice(0, 64),
    biblePath: String(preset.biblePath || ''),
    supportBibleOtPath: String(preset.supportBibleOtPath || ''),
    supportBibleNtPath: String(preset.supportBibleNtPath || ''),
    dictPaths: Array.from(new Set((Array.isArray(preset.dictPaths) ? preset.dictPaths : []).filter(Boolean))),
    dictLanguageFilter: String(preset.dictLanguageFilter || 'all'),
    layoutMode: String(preset.layoutMode || 'auto'),
    swapped: Boolean(preset.swapped),
    updatedAt: Date.now()
  };

  const idx = st.presets.findIndex((p) => p.id === id);
  if (idx >= 0) st.presets[idx] = record;
  else st.presets.unshift(record);

  saveStore();
  return record;
}

export function deleteExegesisPreset(presetId) {
  if (!presetId) return;
  const st = loadStore();
  st.presets = st.presets.filter((p) => p.id !== presetId);
  saveStore();
}

export function getLanguageMeta(langId) {
  return CONTENT_LANGUAGES.find((l) => l.id === langId) || { id: '', label: 'Não definido', shortLabel: '?' };
}

export function getBibleFeatureMeta(featId) {
  return BIBLE_FEATURES.find((f) => f.id === featId) || { id: featId, label: featId, shortLabel: featId };
}

export function getDictKeyMeta(keyId) {
  return DICT_KEYS.find((k) => k.id === keyId) || { id: keyId, label: keyId, shortLabel: keyId };
}

export function getDictProfileMeta(profileId) {
  return DICT_PROFILES.find((p) => p.id === profileId) || { id: profileId, label: 'Dicionário' };
}

export function getBibleScopeMeta(scopeId) {
  return BIBLE_SCOPES.find((s) => s.id === scopeId) || BIBLE_SCOPES[0];
}
